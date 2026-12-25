"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  ExternalLink,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import {
  getBrowserTimeZoneLabel,
  isoToLocalDateTimeInput,
  resolveLocalDateTimeCandidates,
} from "@/components/changes/change-badges";
import { formatBytes } from "@/components/db-diagnostics/db-diag-badges";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { listGovernanceWindows } from "@/services/changes";
import {
  admitChangeSQLExecution,
  scheduleChangeSQLExecution,
} from "@/services/sql-execution";
import type { ChangeRequest, GovernanceWindow } from "@/types/change";
import type {
  ChangeSQLExecution,
  ChangeSQLExecutionPlan,
} from "@/types/sql-execution";
import { SqlExecModeBadge } from "./sql-exec-badges";

export type SqlExecAdmitMode = "now" | "schedule";

export type SqlExecAdmitModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  changeId: number;
  environmentTier: string | null | undefined;
  scopeEnvironmentId?: number | null;
  scopeOwnerId?: number | null;
  owningTeamId?: number | null;
  resourceId?: number | null;
  rolloutRunId?: number | null;
  approvalExpiresAt?: string | null;
  plan: ChangeSQLExecutionPlan | null;
  expectedApprovedPlanId?: number | null;
  isAdmin: boolean;
  initialMode?: SqlExecAdmitMode;
  onAdmitted: (execution: ChangeSQLExecution) => void;
  onScheduled?: (updatedChange: ChangeRequest) => void;
};

type SubmitErrorState = {
  message: string;
  code?: string;
};

const MAX_SCHEDULE_HORIZON_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Fail-closed step-up TOTP check: requires TOTP whenever EITHER the parent
 * change environment tier OR the compiled plan's target environment tier is
 * missing/empty or `"production"`.
 */
export function requiresStepUpTotpForTiers(
  parentTier: string | null | undefined,
  targetTier: string | null | undefined,
): boolean {
  const parent = (parentTier ?? "").trim().toLowerCase();
  const target = (targetTier ?? "").trim().toLowerCase();
  return !parent || parent === "production" || !target || target === "production";
}

function isMaintenanceWindowCompatibleWithChange(
  win: GovernanceWindow,
  scope: {
    scopeEnvironmentId?: number | null;
    scopeOwnerId?: number | null;
    owningTeamId?: number | null;
    resourceId?: number | null;
    targetResourceId?: number | null;
  },
): boolean {
  if (
    win.scopeEnvironmentId != null &&
    scope.scopeEnvironmentId != null &&
    win.scopeEnvironmentId !== scope.scopeEnvironmentId
  ) {
    return false;
  }
  if (
    win.scopeOwnerId != null &&
    scope.scopeOwnerId != null &&
    win.scopeOwnerId !== scope.scopeOwnerId
  ) {
    return false;
  }
  if (
    win.teamId != null &&
    scope.owningTeamId != null &&
    win.teamId !== scope.owningTeamId
  ) {
    return false;
  }
  if (
    win.resourceId != null &&
    scope.resourceId != null &&
    win.resourceId !== scope.resourceId
  ) {
    return false;
  }
  if (
    win.resourceId != null &&
    scope.targetResourceId != null &&
    win.resourceId !== scope.targetResourceId
  ) {
    return false;
  }
  return true;
}

function computeDefaultWindowExecutionIso(win: GovernanceWindow): string {
  const startMs = Date.parse(win.startsAt);
  const endMs = Date.parse(win.endsAt);
  const soonMs = Date.now() + 2 * 60 * 1000;
  let targetMs = Number.isFinite(startMs) ? Math.max(startMs, soonMs) : soonMs;
  // Round up to minute boundaries so the instant never precedes startsAt or now.
  targetMs = Math.ceil(targetMs / 60_000) * 60_000;
  if (Number.isFinite(endMs) && targetMs >= endMs) {
    targetMs = Math.floor((endMs - 60_000) / 60_000) * 60_000;
  }
  return new Date(targetMs).toISOString();
}

export function SqlExecAdmitModal({
  open,
  onOpenChange,
  changeId,
  environmentTier,
  scopeEnvironmentId = null,
  scopeOwnerId = null,
  owningTeamId = null,
  resourceId = null,
  rolloutRunId = null,
  approvalExpiresAt = null,
  plan,
  expectedApprovedPlanId,
  isAdmin,
  initialMode = "now",
  onAdmitted,
  onScheduled,
}: SqlExecAdmitModalProps) {
  const t = useTranslations("sqlExecution.admit");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const isRolloutChild =
    typeof rolloutRunId === "number" && rolloutRunId > 0;
  const stepUpRequired = requiresStepUpTotpForTiers(
    environmentTier,
    plan?.targetEnvironmentTier,
  );
  const displayTier =
    plan?.targetEnvironmentTier && environmentTier && plan.targetEnvironmentTier !== environmentTier
      ? `${environmentTier} / ${plan.targetEnvironmentTier}`
      : plan?.targetEnvironmentTier || environmentTier || "production";

  const [mode, setMode] = useState<SqlExecAdmitMode>(
    isRolloutChild ? "now" : initialMode,
  );
  const [selectedWindowId, setSelectedWindowId] = useState<string>("");
  const [selectedWindowLabel, setSelectedWindowLabel] = useState<string>("");
  const [scheduledAtLocal, setScheduledAtLocal] = useState<string>("");
  const [pinnedExactIso, setPinnedExactIso] = useState<string | null>(null);
  const [selectedAmbiguousIso, setSelectedAmbiguousIso] = useState<string>("");
  const [totpCode, setTotpCode] = useState("");
  const [freezeOverride, setFreezeOverride] = useState(false);
  const [freezeOverrideReason, setFreezeOverrideReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<SubmitErrorState | null>(null);
  const openTokenRef = useRef(0);

  const effectiveMode: SqlExecAdmitMode = isRolloutChild ? "now" : mode;
  const planKey = plan ? `${changeId}:${plan.id}:${plan.planSha256}` : "";

  useEffect(() => {
    openTokenRef.current += 1;
    setMode(isRolloutChild ? "now" : initialMode);
    setSelectedWindowId("");
    setSelectedWindowLabel("");
    setScheduledAtLocal("");
    setPinnedExactIso(null);
    setSelectedAmbiguousIso("");
    setSubmitting(false);
    setTotpCode("");
    setFreezeOverride(false);
    setFreezeOverrideReason("");
    setErrorState(null);
    return () => {
      openTokenRef.current += 1;
    };
  }, [open, planKey, initialMode, isRolloutChild]);

  const windowsQuery = useQuery({
    queryKey: ["governance-windows", "maintenance_window", "schedule-picker"],
    enabled: open && effectiveMode === "schedule" && !isRolloutChild,
    queryFn: ({ signal }) =>
      listGovernanceWindows({ windowKind: "maintenance_window" }, { signal }),
    retry: false,
  });

  const upcomingWindows = useMemo(() => {
    const nowMs = Date.now();
    return (windowsQuery.data?.items ?? [])
      .filter((w) => {
        if (w.cancelledAt) return false;
        const endMs = Date.parse(w.endsAt);
        if (!Number.isFinite(endMs) || endMs <= nowMs) return false;
        return isMaintenanceWindowCompatibleWithChange(w, {
          scopeEnvironmentId,
          scopeOwnerId,
          owningTeamId,
          resourceId,
          targetResourceId: plan?.targetResourceId ?? null,
        });
      })
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  }, [
    windowsQuery.data?.items,
    scopeEnvironmentId,
    scopeOwnerId,
    owningTeamId,
    resourceId,
    plan?.targetResourceId,
  ]);

  const selectedWindow = useMemo(() => {
    if (!selectedWindowId) return null;
    const numericId = Number(selectedWindowId);
    return upcomingWindows.find((w) => w.id === numericId) ?? null;
  }, [selectedWindowId, upcomingWindows]);

  const selectedWindowUnavailable = Boolean(
    selectedWindowId !== "" &&
      !windowsQuery.isPending &&
      !selectedWindow,
  );

  const localCandidates = useMemo(
    () =>
      pinnedExactIso !== null
        ? []
        : resolveLocalDateTimeCandidates(scheduledAtLocal),
    [pinnedExactIso, scheduledAtLocal],
  );
  const isAmbiguousDstTime =
    pinnedExactIso === null && localCandidates.length > 1;

  if (!plan || (expectedApprovedPlanId && plan.id !== expectedApprovedPlanId)) {
    return null;
  }

  function handleDialogOpenChange(
    nextOpen: boolean,
    eventDetails?: { cancel?: () => void },
  ) {
    if (!nextOpen && submitting) {
      eventDetails?.cancel?.();
      return;
    }
    if (!nextOpen) {
      setTotpCode("");
    }
    onOpenChange(nextOpen);
  }

  function handleWindowSelectionChange(nextWindowId: string) {
    setSelectedWindowId(nextWindowId);
    setSelectedAmbiguousIso("");
    setErrorState(null);
    if (!nextWindowId) {
      setSelectedWindowLabel("");
      setPinnedExactIso(null);
      return;
    }
    const found = upcomingWindows.find((w) => String(w.id) === nextWindowId);
    if (found) {
      setSelectedWindowLabel(found.name);
      const exactIso = computeDefaultWindowExecutionIso(found);
      setPinnedExactIso(exactIso);
      setScheduledAtLocal(isoToLocalDateTimeInput(exactIso));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !plan ||
      (expectedApprovedPlanId && plan.id !== expectedApprovedPlanId) ||
      submitting
    ) {
      return;
    }
    setErrorState(null);

    const trimmedTotp = totpCode.trim();
    if (stepUpRequired && trimmedTotp.length === 0) {
      setErrorState({ message: t("validation.totpRequired") });
      return;
    }
    if (trimmedTotp.length > 0 && !/^\d{6}$/.test(trimmedTotp)) {
      setErrorState({ message: t("validation.totpFormat") });
      return;
    }

    if (effectiveMode === "schedule") {
      if (selectedWindowId !== "") {
        if (windowsQuery.isPending) {
          setErrorState({ message: t("validation.scheduleWindowsStillLoading") });
          return;
        }
        if (!selectedWindow) {
          setErrorState({ message: t("validation.scheduleWindowUnavailable") });
          return;
        }
      }

      let scheduledIso: string | null = null;
      if (pinnedExactIso !== null) {
        scheduledIso = pinnedExactIso;
      } else {
        const candidates = resolveLocalDateTimeCandidates(scheduledAtLocal);
        if (candidates.length === 0) {
          setErrorState({ message: t("validation.scheduleTimeRequired") });
          return;
        }
        if (candidates.length > 1) {
          const chosen = candidates.find((c) => c.iso === selectedAmbiguousIso);
          if (!chosen) {
            setErrorState({
              message: t("validation.scheduleAmbiguousDstTime"),
            });
            return;
          }
          scheduledIso = chosen.iso;
        } else {
          scheduledIso = candidates[0]!.iso;
        }
      }

      const targetMs = Date.parse(scheduledIso);
      const nowMs = Date.now();
      if (!Number.isFinite(targetMs) || targetMs <= nowMs) {
        setErrorState({ message: t("validation.scheduleTimeFuture") });
        return;
      }
      if (targetMs > nowMs + MAX_SCHEDULE_HORIZON_MS) {
        setErrorState({ message: t("validation.scheduleTimeMaxRange") });
        return;
      }
      if (approvalExpiresAt) {
        const expMs = Date.parse(approvalExpiresAt);
        if (Number.isFinite(expMs) && targetMs >= expMs) {
          setErrorState({
            message: t("validation.scheduleAfterApprovalExpiry"),
          });
          return;
        }
      }
      if (selectedWindow) {
        const winStart = Date.parse(selectedWindow.startsAt);
        const winEnd = Date.parse(selectedWindow.endsAt);
        if (
          (Number.isFinite(winStart) && targetMs < winStart) ||
          (Number.isFinite(winEnd) && targetMs >= winEnd)
        ) {
          setErrorState({ message: t("validation.scheduleOutsideWindow") });
          return;
        }
      }

      const attemptToken = openTokenRef.current;
      setSubmitting(true);
      try {
        const updatedChange = await scheduleChangeSQLExecution(changeId, {
          scheduledExecuteAt: scheduledIso,
          ...(selectedWindow ? { scheduledWindowId: selectedWindow.id } : {}),
          expectedPlanSha256: plan.planSha256,
          ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
        });
        if (openTokenRef.current !== attemptToken) return;
        setTotpCode("");
        onScheduled?.(updatedChange);
        onOpenChange(false);
      } catch (err) {
        if (openTokenRef.current !== attemptToken) return;
        setTotpCode("");
        if (err instanceof ApiError) {
          setErrorState({
            message: controlledErrorCopy(tErrors, err),
            code: err.code,
          });
        } else {
          setErrorState({ message: tErrors("unexpected") });
        }
      } finally {
        if (openTokenRef.current === attemptToken) {
          setSubmitting(false);
        }
      }
      return;
    }

    const trimmedFreezeReason = freezeOverrideReason.trim();
    if (
      freezeOverride &&
      (trimmedFreezeReason.length < 10 || trimmedFreezeReason.length > 500)
    ) {
      setErrorState({ message: t("validation.freezeReasonLength") });
      return;
    }

    const attemptToken = openTokenRef.current;
    setSubmitting(true);
    try {
      const created = await admitChangeSQLExecution(changeId, {
        expectedPlanSha256: plan.planSha256,
        ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
        ...(freezeOverride && isAdmin
          ? {
              freezeOverride: true,
              freezeOverrideReason: trimmedFreezeReason,
            }
          : {}),
      });
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      onAdmitted(created);
      onOpenChange(false);
    } catch (err) {
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      if (err instanceof ApiError) {
        setErrorState({
          message: controlledErrorCopy(tErrors, err),
          code: err.code,
        });
      } else {
        setErrorState({ message: tErrors("unexpected") });
      }
    } finally {
      if (openTokenRef.current === attemptToken) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        data-testid="sql-exec-admit-modal"
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {isRolloutChild ? (
          <div
            data-testid="sql-exec-admit-rollout-note"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-200"
          >
            <span>{t("rolloutScheduleDisabledNote")}</span>
            <Link
              href={`/changes/rollouts/${rolloutRunId}`}
              data-testid="sql-exec-admit-rollout-link"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {t("openRolloutRunLink", { id: rolloutRunId! })}
              <ExternalLink className="size-3" aria-hidden />
            </Link>
          </div>
        ) : (
          <div
            role="tablist"
            aria-label={t("modeLabelSwitch")}
            data-testid="sql-exec-admit-mode-switch"
            className="grid grid-cols-2 rounded-lg border border-border bg-muted/40 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveMode === "now"}
              data-testid="sql-exec-admit-mode-now"
              disabled={submitting}
              onClick={() => {
                setMode("now");
                setErrorState(null);
              }}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                effectiveMode === "now"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Play className="size-3.5" aria-hidden />
              {t("modeExecuteNow")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveMode === "schedule"}
              data-testid="sql-exec-admit-mode-schedule"
              disabled={submitting}
              onClick={() => {
                setMode("schedule");
                setErrorState(null);
              }}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                effectiveMode === "schedule"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <CalendarClock className="size-3.5" aria-hidden />
              {t("modeSchedule")}
            </button>
          </div>
        )}

        <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-muted-foreground">
              {t("modeLabel")}:
            </span>
            <SqlExecModeBadge mode={plan.executionMode} />
            <span className="font-medium text-muted-foreground">
              {t("tierLabel")}:
            </span>
            <Badge
              variant={stepUpRequired ? "destructive" : "secondary"}
              className="text-[10px]"
            >
              {displayTier}
            </Badge>
          </div>
          <div>
            <span className="font-medium text-muted-foreground">
              {t("planPinLabel")}:{" "}
            </span>
            <code
              data-testid="sql-exec-admit-plan-sha"
              className="break-all font-mono text-[11px] text-foreground"
            >
              {plan.planSha256}
            </code>
          </div>
          {plan.executionMode === "throttled_archive" &&
          plan.bounds.archiveOptions ? (
            <div
              data-testid="sql-exec-admit-mode-summary"
              className="space-y-1 rounded-md border border-purple-500/35 bg-purple-500/10 px-2.5 py-2 text-[11px] text-foreground"
            >
              <p className="font-semibold">
                {plan.bounds.archiveOptions.archiveAction === "purge"
                  ? t("archivePurgeSummary", {
                      table: plan.bounds.archiveOptions.tableName,
                      rows: plan.bounds.archiveOptions.estimatedRows.toLocaleString(),
                    })
                  : t("archiveCopySummary", {
                      table: plan.bounds.archiveOptions.tableName,
                      target:
                        plan.bounds.archiveOptions.archiveTargetTable || "—",
                      rows: plan.bounds.archiveOptions.estimatedRows.toLocaleString(),
                    })}
              </p>
              {plan.bounds.archiveOptions.indexUsed ? (
                <p className="font-mono text-muted-foreground">
                  {t("archiveIndexLine", {
                    index: plan.bounds.archiveOptions.indexUsed,
                    minBatch: plan.bounds.archiveOptions.minBatchSize,
                    maxBatch: plan.bounds.archiveOptions.maxBatchSize,
                  })}
                </p>
              ) : null}
            </div>
          ) : plan.executionMode === "ghost_orphan_cleanup" &&
            plan.bounds.ghostOrphanCleanupOptions ? (
            <div
              data-testid="sql-exec-admit-mode-summary"
              className="space-y-1 rounded-md border border-rose-500/35 bg-rose-500/10 px-2.5 py-2 text-[11px] text-foreground"
            >
              <p className="font-semibold">
                {t("ghostCleanupSummary", {
                  count: plan.bounds.ghostOrphanCleanupOptions.tables.length,
                  bytes: formatBytes(
                    plan.bounds.ghostOrphanCleanupOptions.totalReclaimableBytes,
                  ),
                })}
              </p>
              <p className="font-mono text-muted-foreground">
                {t("ghostCleanupDetailLine", {
                  hours:
                    plan.bounds.ghostOrphanCleanupOptions.minCooldownHours,
                  tables: plan.bounds.ghostOrphanCleanupOptions.tables
                    .slice(0, 4)
                    .map((tbl) => `${tbl.databaseName}.${tbl.tableName}`)
                    .join(", "),
                })}
              </p>
            </div>
          ) : null}
          <p
            data-testid="sql-exec-admit-cluster-mutex-notice"
            className="flex items-start gap-1.5 text-[11px] text-muted-foreground"
          >
            <Lock className="mt-0.5 size-3 shrink-0 text-primary" aria-hidden />
            <span>{t("clusterMutexNotice")}</span>
          </p>
        </div>

        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          {effectiveMode === "schedule" ? (
            <div
              data-testid="sql-exec-schedule-fields"
              className="space-y-3 rounded-lg border border-primary/25 bg-primary/[0.03] p-3"
            >
              <div className="space-y-1.5">
                <label
                  htmlFor="sql-exec-schedule-window"
                  className="text-xs font-medium text-foreground"
                >
                  {t("scheduleWindowLabel")}
                </label>
                {windowsQuery.isPending ? (
                  <p className="text-[11px] text-muted-foreground">
                    {t("scheduleWindowsLoading")}
                  </p>
                ) : windowsQuery.isError ? (
                  <div
                    role="alert"
                    data-testid="sql-exec-schedule-windows-error"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
                  >
                    <span>
                      {windowsQuery.error instanceof ApiError
                        ? controlledErrorCopy(tErrors, windowsQuery.error)
                        : t("scheduleWindowsError")}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="sql-exec-schedule-windows-retry"
                      onClick={() => void windowsQuery.refetch()}
                    >
                      <RefreshCw className="mr-1 size-3" aria-hidden />
                      {t("scheduleWindowsRetry")}
                    </Button>
                  </div>
                ) : (
                  <select
                    id="sql-exec-schedule-window"
                    data-testid="sql-exec-schedule-window-select"
                    value={selectedWindowId}
                    onChange={(e) =>
                      handleWindowSelectionChange(e.target.value)
                    }
                    disabled={submitting}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                  >
                    <option value="">{t("scheduleWindowCustom")}</option>
                    {selectedWindowUnavailable ? (
                      <option value={selectedWindowId} disabled>
                        {t("scheduleWindowUnavailableOption", {
                          window:
                            selectedWindowLabel || `#${selectedWindowId}`,
                        })}
                      </option>
                    ) : null}
                    {upcomingWindows.map((win) => (
                      <option key={win.id} value={String(win.id)}>
                        {win.name} ({formatDateTime(win.startsAt, locale)} →{" "}
                        {formatDateTime(win.endsAt, locale)})
                      </option>
                    ))}
                  </select>
                )}
                {selectedWindowUnavailable ? (
                  <div
                    role="alert"
                    data-testid="sql-exec-schedule-window-missing"
                    className="flex items-start gap-1.5 rounded-md border border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-950 dark:text-amber-200"
                  >
                    <AlertTriangle
                      className="mt-0.5 size-3.5 shrink-0"
                      aria-hidden
                    />
                    <span>{t("validation.scheduleWindowUnavailable")}</span>
                  </div>
                ) : null}
                {!windowsQuery.isPending &&
                !windowsQuery.isError &&
                upcomingWindows.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    {t("scheduleNoWindows")}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="sql-exec-schedule-datetime"
                  className="text-xs font-medium text-foreground"
                >
                  {t("scheduleDatetimeLabel", {
                    tz: getBrowserTimeZoneLabel(),
                  })}
                </label>
                <Input
                  id="sql-exec-schedule-datetime"
                  data-testid="sql-exec-schedule-datetime-input"
                  type="datetime-local"
                  value={scheduledAtLocal}
                  onChange={(e) => {
                    setScheduledAtLocal(e.target.value);
                    setPinnedExactIso(null);
                    setSelectedAmbiguousIso("");
                    setErrorState(null);
                  }}
                  disabled={submitting}
                  className="font-mono text-xs"
                />
                {isAmbiguousDstTime ? (
                  <div
                    data-testid="sql-exec-schedule-dst-disambiguation"
                    className="space-y-1.5 rounded-md border border-amber-500/45 bg-amber-500/10 p-2.5 text-[11px] text-amber-950 dark:text-amber-200"
                  >
                    <p className="font-medium">{t("scheduleDstAmbiguousHint")}</p>
                    <select
                      aria-label={t("scheduleDstOffsetLabel")}
                      data-testid="sql-exec-schedule-dst-offset-select"
                      value={selectedAmbiguousIso}
                      onChange={(e) => {
                        setSelectedAmbiguousIso(e.target.value);
                        setErrorState(null);
                      }}
                      disabled={submitting}
                      className="h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground"
                    >
                      <option value="">{t("scheduleDstSelectPrompt")}</option>
                      {localCandidates.map((cand, idx) => (
                        <option key={cand.iso} value={cand.iso}>
                          {idx === 0
                            ? t("scheduleDstEarlierOption", {
                                offset: cand.offsetLabel,
                                utc: cand.iso,
                              })
                            : t("scheduleDstLaterOption", {
                                offset: cand.offsetLabel,
                                utc: cand.iso,
                              })}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <p className="text-[11px] text-muted-foreground">
                  {t("scheduleTimezoneHint")}
                </p>
                {approvalExpiresAt ? (
                  <p className="text-[11px] text-amber-800 dark:text-amber-200">
                    {t("scheduleApprovalExpiryHint", {
                      time: formatDateTime(approvalExpiresAt, locale),
                    })}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <label
                htmlFor="sql-exec-admit-totp"
                className="text-sm font-medium text-foreground"
              >
                {t("totpLabel")}
              </label>
              <Badge
                variant={stepUpRequired ? "destructive" : "outline"}
                className="text-[10px]"
              >
                {stepUpRequired
                  ? t("totpRequiredBadge")
                  : t("totpOptionalBadge")}
              </Badge>
            </div>
            <Input
              id="sql-exec-admit-totp"
              data-testid="sql-exec-admit-totp-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totpCode}
              onChange={(e) =>
                setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder={t("totpPlaceholder")}
              className="font-mono tracking-widest"
              disabled={submitting}
            />
            <p className="text-[11px] text-muted-foreground">{t("totpHint")}</p>
          </div>

          {effectiveMode === "now" && isAdmin ? (
            <div className="space-y-2 rounded-md border border-border/80 bg-muted/20 p-2.5">
              <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  data-testid="sql-exec-admit-freeze-toggle"
                  checked={freezeOverride}
                  onChange={(e) => setFreezeOverride(e.target.checked)}
                  disabled={submitting}
                />
                <span>{t("freezeOverrideLabel")}</span>
              </label>
              {freezeOverride ? (
                <Textarea
                  data-testid="sql-exec-admit-freeze-reason"
                  rows={2}
                  maxLength={500}
                  value={freezeOverrideReason}
                  onChange={(e) => setFreezeOverrideReason(e.target.value)}
                  placeholder={t("freezeOverridePlaceholder")}
                  disabled={submitting}
                />
              ) : null}
            </div>
          ) : null}

          {errorState ? (
            <div
              role="alert"
              data-testid="sql-exec-admit-error"
              data-error-code={errorState.code ?? ""}
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorState.message}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDialogOpenChange(false)}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              data-testid="sql-exec-admit-submit"
              disabled={submitting}
            >
              <StablePendingLabel
                pending={submitting}
                idle={
                  effectiveMode === "schedule"
                    ? t("scheduleSubmit")
                    : t("submit")
                }
                pendingLabel={
                  effectiveMode === "schedule"
                    ? t("scheduleSubmitting")
                    : t("submitting")
                }
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
