"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  ExternalLink,
  Gauge,
  Lock,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { formatChangeActor } from "@/components/changes/change-badges";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  cancelChangeSQLExecutionSchedule,
  controlChangeSQLExecution,
  getChangeSQLExecution,
  sqlExecutionQueryKeys,
} from "@/services/sql-execution";
import type { ChangeRequest, ChangeScheduleStatus } from "@/types/change";
import {
  isActiveSQLExecStatus,
  type ChangeSQLExecution,
  type ChangeSQLExecutionPlan,
  type SQLExecControlAction,
} from "@/types/sql-execution";
import {
  requiresStepUpTotpForTiers,
  SqlExecAdmitModal,
  type SqlExecAdmitMode,
} from "./sql-exec-admit-modal";
import { SqlExecModeBadge, SqlExecStatusBadge } from "./sql-exec-badges";
import { SqlExecCutoverModal } from "./sql-exec-cutover-modal";
import { SqlExecReconcileModal } from "./sql-exec-reconcile-modal";
import { SqlExecRollbackPanel } from "./sql-exec-rollback-panel";
import {
  buildThrottleUpdatePayload,
  resolveThrottleBatchBounds,
  SqlExecRecoveryCoordsCard,
  SqlExecStepsList,
  SqlExecThrottleCard,
  type ThrottleDraftValues,
} from "./sql-exec-telemetry-views";

const ACTIVE_SCHEDULE_STATUSES = new Set<ChangeScheduleStatus>([
  "armed",
  "held_freeze",
  "held_lag",
  "held_busy",
]);

const SCHEDULE_BANNER_STYLE: Record<
  "armed" | "held_freeze" | "held_lag" | "held_busy",
  string
> = {
  armed:
    "border-indigo-500/45 bg-indigo-500/10 text-indigo-950 dark:text-indigo-100",
  held_freeze:
    "border-rose-500/45 bg-rose-500/10 text-rose-950 dark:text-rose-100",
  held_lag:
    "border-amber-500/45 bg-amber-500/10 text-amber-950 dark:text-amber-100",
  held_busy:
    "border-amber-500/45 bg-amber-500/10 text-amber-950 dark:text-amber-100",
};

const SCHEDULE_STATUS_BADGE_STYLE: Record<
  "armed" | "held_freeze" | "held_lag" | "held_busy",
  string
> = {
  armed:
    "border-indigo-500/45 bg-indigo-500/15 text-indigo-800 dark:text-indigo-200",
  held_freeze:
    "border-rose-500/50 bg-rose-500/15 text-rose-800 dark:text-rose-200",
  held_lag:
    "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  held_busy:
    "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200",
};

export type SqlExecLiveConsoleProps = {
  change: ChangeRequest;
  latestPlan: ChangeSQLExecutionPlan | null;
  plans?: readonly ChangeSQLExecutionPlan[];
  plansLoading?: boolean;
  onRefetchPlans?: () => void;
  canMutate: boolean;
  isAdmin: boolean;
  onChangeMutated: () => void;
};

export function SqlExecLiveConsole({
  change,
  latestPlan,
  plans,
  plansLoading = false,
  onRefetchPlans,
  canMutate,
  isAdmin,
  onChangeMutated,
}: SqlExecLiveConsoleProps) {
  const t = useTranslations("sqlExecution.console");
  const tPlan = useTranslations("sqlExecution.plan");
  const tCutover = useTranslations("sqlExecution.cutover");
  const tReconcile = useTranslations("sqlExecution.reconcile");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [admittedLocal, setAdmittedLocal] = useState(false);
  const [flashbackPolling, setFlashbackPolling] = useState(false);
  const [admitOpen, setAdmitOpen] = useState(false);
  const [admitInitialMode, setAdmitInitialMode] =
    useState<SqlExecAdmitMode>("now");
  const [cutoverOpen, setCutoverOpen] = useState(false);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [cancellingSchedule, setCancellingSchedule] = useState(false);

  const [controlBusy, setControlBusy] = useState<SQLExecControlAction | null>(
    null,
  );
  const [throttleDraft, setThrottleDraft] = useState<ThrottleDraftValues>({});
  const [consoleError, setConsoleError] = useState<string | null>(null);
  const [consoleFeedback, setConsoleFeedback] = useState<string | null>(null);
  const feedbackScheduleStatusRef = useRef<ChangeScheduleStatus | null>(null);

  const scheduledExecution = change.scheduledExecution ?? null;
  const isRolloutChild =
    typeof change.rolloutRunId === "number" && change.rolloutRunId > 0;
  const activeScheduleStatus =
    scheduledExecution &&
    ACTIVE_SCHEDULE_STATUSES.has(scheduledExecution.status)
      ? (scheduledExecution.status as
          | "armed"
          | "held_freeze"
          | "held_lag"
          | "held_busy")
      : null;

  const prevScheduleStatusRef = useRef<ChangeScheduleStatus | undefined>(
    scheduledExecution?.status,
  );
  const prevChangeStatusRef = useRef(change.status);

  useEffect(() => {
    setAdmittedLocal(false);
    setConsoleError(null);
    setConsoleFeedback(null);
    feedbackScheduleStatusRef.current = null;
    prevScheduleStatusRef.current = scheduledExecution?.status;
    prevChangeStatusRef.current = change.status;
    // Reset only when switching to a different change record.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change.id]);

  useEffect(() => {
    const currentSched = scheduledExecution?.status;
    const schedChanged = prevScheduleStatusRef.current !== currentSched;
    const changeStatusChanged = prevChangeStatusRef.current !== change.status;
    prevScheduleStatusRef.current = currentSched;
    prevChangeStatusRef.current = change.status;

    if (
      (schedChanged &&
        feedbackScheduleStatusRef.current !== null &&
        feedbackScheduleStatusRef.current !== currentSched) ||
      (changeStatusChanged &&
        feedbackScheduleStatusRef.current !== null &&
        change.status !== "approved")
    ) {
      feedbackScheduleStatusRef.current = null;
      setConsoleFeedback(null);
    }
  }, [scheduledExecution?.status, change.status]);

  const hasExecutionRecord =
    change.executionKind === "managed_sql" &&
    (change.status === "executing" ||
      change.status === "completed" ||
      change.status === "failed" ||
      change.status === "rolled_back" ||
      scheduledExecution?.status === "dispatched" ||
      Boolean(change.startedAt) ||
      admittedLocal);

  const executionKey = sqlExecutionQueryKeys.execution(change.id);

  const executionQuery = useQuery({
    queryKey: executionKey,
    enabled: hasExecutionRecord,
    queryFn: async ({ signal }) => {
      const fetched = await getChangeSQLExecution(change.id, { signal });
      const cached =
        queryClient.getQueryData<ChangeSQLExecution>(executionKey);
      if (
        cached &&
        cached.id === fetched.id &&
        fetched.version < cached.version
      ) {
        return cached;
      }
      return fetched;
    },
    retry: false,
    refetchInterval: (query) => {
      if (flashbackPolling) return 3000;
      const status = query.state.data?.status;
      if (status && isActiveSQLExecStatus(status)) return 3000;
      return false;
    },
  });

  const execution = executionQuery.data ?? null;
  const approvedPlanId = change.approvedSqlExecutionPlanId ?? null;
  const approvedPlan: ChangeSQLExecutionPlan | null = approvedPlanId
    ? (plans?.find((p) => p.id === approvedPlanId) ??
      (latestPlan && latestPlan.id === approvedPlanId ? latestPlan : null))
    : latestPlan;
  const waitingForApprovedPlan =
    change.status === "approved" &&
    approvedPlanId !== null &&
    approvedPlan === null;

  const executionPlan = execution?.planId
    ? (plans?.find((p) => p.id === execution.planId) ??
      (latestPlan && latestPlan.id === execution.planId ? latestPlan : null))
    : null;
  const activePlan = executionPlan ?? approvedPlan ?? latestPlan;

  const stepUpRequired = requiresStepUpTotpForTiers(
    change.environmentTier,
    activePlan?.targetEnvironmentTier,
  );
  const lagCheckRequired = activePlan?.bounds.lagCheckMode === "required";

  const liveBatchSize =
    execution?.throttleState?.batchSize ?? activePlan?.bounds.batchSize ?? null;
  const liveSleepMs =
    execution?.throttleState?.sleepMs ?? activePlan?.bounds.sleepMs ?? null;
  const liveMaxLagMs =
    execution?.throttleState?.maxLagMs ?? activePlan?.bounds.maxLagMs ?? null;

  const throttleBatchSize =
    throttleDraft.batchSize ??
    (liveBatchSize !== null ? String(liveBatchSize) : "");
  const throttleSleepMs =
    throttleDraft.sleepMs ?? (liveSleepMs !== null ? String(liveSleepMs) : "");
  const throttleMaxLagMs =
    throttleDraft.maxLagMs ??
    (liveMaxLagMs !== null ? String(liveMaxLagMs) : "");

  useEffect(() => {
    setThrottleDraft({});
  }, [change.id, execution?.id]);

  async function commitExecutionUpdate(
    updated: ChangeSQLExecution,
    msg?: string,
    options?: { markAdmitted?: boolean },
  ) {
    await queryClient.cancelQueries({ queryKey: executionKey });
    queryClient.setQueryData<ChangeSQLExecution>(executionKey, (prev) => {
      if (prev && prev.id === updated.id && updated.version < prev.version) {
        return prev;
      }
      return updated;
    });
    if (options?.markAdmitted) {
      setAdmittedLocal(true);
    }
    setConsoleError(null);
    if (msg) setConsoleFeedback(msg);
    onChangeMutated();
  }

  async function handleControlAction(action: SQLExecControlAction) {
    if (!canMutate || !execution || controlBusy) return;
    setConsoleError(null);
    setConsoleFeedback(null);
    setControlBusy(action);
    try {
      const updated = await controlChangeSQLExecution(change.id, { action });
      await commitExecutionUpdate(
        updated,
        t("controlSentFeedback", { action, key: updated.executionKey }),
      );
    } catch (err) {
      setConsoleError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setControlBusy(null);
    }
  }

  const throttleBatchBounds = resolveThrottleBatchBounds(
    execution?.executionMode,
    activePlan?.bounds.archiveOptions,
  );

  async function handleThrottleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canMutate || !execution || controlBusy) return;
    setConsoleError(null);
    setConsoleFeedback(null);

    const built = buildThrottleUpdatePayload(
      throttleDraft,
      {
        batchSize: liveBatchSize,
        sleepMs: liveSleepMs,
        maxLagMs: liveMaxLagMs,
      },
      lagCheckRequired,
      execution.executionMode,
      activePlan?.bounds.archiveOptions,
    );
    if (!built.ok) {
      setConsoleError(
        built.errorKey === "throttleValidationError"
          ? t(built.errorKey, {
              min: throttleBatchBounds.minBatch,
              max: throttleBatchBounds.maxBatch,
            })
          : t(built.errorKey),
      );
      return;
    }

    setControlBusy("throttle_update");
    try {
      const updated = await controlChangeSQLExecution(change.id, built.payload);
      setThrottleDraft({});
      await commitExecutionUpdate(
        updated,
        t("controlSentFeedback", {
          action: "throttle_update",
          key: updated.executionKey,
        }),
      );
    } catch (err) {
      setConsoleError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setControlBusy(null);
    }
  }

  async function handleCancelSchedule() {
    if (!canMutate || cancellingSchedule) return;
    setConsoleError(null);
    setConsoleFeedback(null);
    setCancellingSchedule(true);
    try {
      await cancelChangeSQLExecutionSchedule(change.id);
      void queryClient.invalidateQueries({
        queryKey: ["change-detail", change.id],
      });
      feedbackScheduleStatusRef.current = "cancelled";
      setConsoleFeedback(t("scheduled.cancelledFeedback"));
      onChangeMutated();
    } catch (err) {
      setConsoleError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setCancellingSchedule(false);
    }
  }

  function localizeScheduleReason(
    status: "armed" | "held_freeze" | "held_lag" | "held_busy",
    reason: string | null | undefined,
  ): string | null {
    const trimmed = reason?.trim();
    if (!trimmed) return null;
    const codeKey = `scheduled.reasonCodes.${trimmed}`;
    if (t.has(codeKey)) {
      return t(codeKey);
    }
    const lagMatch = trimmed.match(
      /replication lag\s*\((\d+)\s*ms\)\s*exceeded threshold\s*\((\d+)\s*ms\)/i,
    );
    if (lagMatch) {
      return t("scheduled.reasonTemplates.replicationLagExceeded", {
        observedMs: lagMatch[1]!,
        thresholdMs: lagMatch[2]!,
      });
    }
    const lockMatch = trimmed.match(
      /lock contention\s*\((\d+)\s*blocked sessions?\)/i,
    );
    if (lockMatch) {
      return t("scheduled.reasonTemplates.lockContention", {
        count: Number(lockMatch[1]!),
      });
    }
    if (/diagnostic status is critical/i.test(trimmed)) {
      return t("scheduled.reasonTemplates.diagnosticCritical");
    }
    if (/change freeze window/i.test(trimmed)) {
      return t("scheduled.reasonCodes.change_freeze_active");
    }
    if (/active or unreconciled sql execution/i.test(trimmed)) {
      return t("scheduled.reasonCodes.cluster_execution_busy");
    }
    if (/replication lag|lock contention/i.test(trimmed)) {
      return t("scheduled.reasonCodes.replication_lag_exceeded");
    }
    if (/approval expired/i.test(trimmed)) {
      return t("scheduled.reasonCodes.approval_expired");
    }
    if (/window.*cancelled/i.test(trimmed)) {
      return t("scheduled.reasonCodes.window_cancelled");
    }
    if (/window.*ended|window.*expired/i.test(trimmed)) {
      return t("scheduled.reasonCodes.window_expired");
    }
    if (/plan.*changed|plan.*mismatch/i.test(trimmed)) {
      return t("scheduled.reasonCodes.plan_changed");
    }
    // Fail closed against raw English backend prose leaks in non-English locales.
    return t(`scheduled.holdDescriptions.${status}`);
  }

  const isPolling =
    flashbackPolling ||
    (execution !== null && isActiveSQLExecStatus(execution.status)) ||
    (change.status === "approved" && activeScheduleStatus !== null);
  const orphan = execution?.recoveryCoords?.orphanGuidance ?? null;
  const coords = execution?.recoveryCoords ?? null;
  const isPgRepackExecution = execution?.executionMode === "pg_repack";
  const isGhostOrphanCleanupExecution =
    execution?.executionMode === "ghost_orphan_cleanup";
  const canPauseExecution =
    !isPgRepackExecution &&
    !isGhostOrphanCleanupExecution &&
    (execution?.status === "queued" || execution?.status === "running");
  const canResumeExecution =
    !isPgRepackExecution && execution?.status === "paused";
  const canThrottleExecution =
    !isPgRepackExecution && !isGhostOrphanCleanupExecution;
  const livePgRepackVersion = isPgRepackExecution
    ? (execution?.runnerToolVersion?.trim() || null)
    : null;
  const exactPgRepackBounds =
    isPgRepackExecution && executionPlan
      ? (executionPlan.bounds.pgRepackOptions ?? null)
      : null;

  return (
    <div
      data-testid="sql-exec-live-console"
      className="space-y-4 rounded-lg border border-border bg-card p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gauge className="size-4 text-primary" aria-hidden />
          <h4 className="text-sm font-semibold text-foreground">{t("title")}</h4>
          {isPolling ? (
            <Badge
              variant="secondary"
              data-testid="sql-exec-polling-badge"
              className="text-[10px]"
            >
              {t("pollingActive")}
            </Badge>
          ) : null}
        </div>
        {hasExecutionRecord ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="sql-exec-refresh-button"
            onClick={() => void executionQuery.refetch()}
          >
            <RefreshCw className="mr-1 size-3" aria-hidden />
            {t("refreshButton")}
          </Button>
        ) : null}
      </div>

      {consoleFeedback ? (
        <p
          role="status"
          data-testid="sql-exec-console-feedback"
          className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300"
        >
          {consoleFeedback}
        </p>
      ) : null}

      {consoleError ? (
        <p
          role="alert"
          data-testid="sql-exec-console-error"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs font-medium text-destructive"
        >
          {consoleError}
        </p>
      ) : null}

      {!hasExecutionRecord ? (
        change.status === "approved" && activeScheduleStatus && scheduledExecution ? (
          <div
            data-testid="sql-exec-scheduled-banner"
            data-schedule-status={activeScheduleStatus}
            className={`space-y-3 rounded-md border p-3 text-xs ${SCHEDULE_BANNER_STYLE[activeScheduleStatus]}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {activeScheduleStatus === "armed" ? (
                  <CalendarClock className="size-4 shrink-0" aria-hidden />
                ) : activeScheduleStatus === "held_freeze" ? (
                  <ShieldAlert className="size-4 shrink-0" aria-hidden />
                ) : (
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                )}
                <span className="font-semibold">{t("scheduled.title")}</span>
                <Badge
                  variant="outline"
                  data-testid="sql-exec-scheduled-status"
                  className={SCHEDULE_STATUS_BADGE_STYLE[activeScheduleStatus]}
                >
                  {t(`scheduled.statuses.${activeScheduleStatus}`)}
                </Badge>
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="sql-exec-scheduled-refresh-button"
                onClick={() => {
                  void queryClient.invalidateQueries({
                    queryKey: ["change-detail", change.id],
                  });
                  onChangeMutated();
                }}
              >
                <RefreshCw className="mr-1 size-3" aria-hidden />
                {t("refreshButton")}
              </Button>
            </div>

            <p className="text-xs opacity-90">
              {t(`scheduled.holdDescriptions.${activeScheduleStatus}`)}
            </p>

            <dl className="grid gap-2 rounded border border-border/60 bg-background/70 p-2.5 text-foreground sm:grid-cols-2">
              {scheduledExecution.scheduledExecuteAt ? (
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t("scheduled.targetTimeLabel")}
                  </dt>
                  <dd
                    data-testid="sql-exec-scheduled-time"
                    className="font-mono font-semibold"
                    title={scheduledExecution.scheduledExecuteAt}
                  >
                    {formatDateTime(
                      scheduledExecution.scheduledExecuteAt,
                      locale,
                    )}
                  </dd>
                </div>
              ) : null}
              {scheduledExecution.scheduledWindowName ||
              scheduledExecution.scheduledWindowId ? (
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t("scheduled.windowLabel")}
                  </dt>
                  <dd
                    data-testid="sql-exec-scheduled-window"
                    className="font-medium"
                  >
                    {scheduledExecution.scheduledWindowName ||
                      `#${scheduledExecution.scheduledWindowId}`}
                  </dd>
                </div>
              ) : null}
              {scheduledExecution.scheduledByUserId ||
              scheduledExecution.scheduledByDisplayName ||
              scheduledExecution.scheduledByEmail ? (
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t("scheduled.armedByLabel")}
                  </dt>
                  <dd className="font-medium">
                    {formatChangeActor(
                      scheduledExecution.scheduledByUserId,
                      scheduledExecution.scheduledByDisplayName,
                      scheduledExecution.scheduledByEmail,
                    )}
                  </dd>
                </div>
              ) : null}
              {localizeScheduleReason(
                activeScheduleStatus,
                scheduledExecution.statusReason,
              ) ? (
                <div className="sm:col-span-2">
                  <dt className="text-[11px] text-muted-foreground">
                    {t("scheduled.reasonLabel")}
                  </dt>
                  <dd
                    data-testid="sql-exec-scheduled-reason"
                    className="font-medium"
                  >
                    {localizeScheduleReason(
                      activeScheduleStatus,
                      scheduledExecution.statusReason,
                    )}
                  </dd>
                </div>
              ) : null}
            </dl>

            {canMutate ? (
              <div className="flex flex-wrap items-center gap-2">
                {approvedPlan ? (
                  <Button
                    type="button"
                    size="sm"
                    data-testid="sql-exec-scheduled-execute-now-button"
                    disabled={cancellingSchedule}
                    onClick={() => {
                      setAdmitInitialMode("now");
                      setAdmitOpen(true);
                    }}
                  >
                    <Play className="mr-1.5 size-3.5" aria-hidden />
                    {t("scheduled.executeNowButton")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="sql-exec-cancel-schedule-button"
                  disabled={cancellingSchedule}
                  onClick={() => void handleCancelSchedule()}
                >
                  <XCircle className="mr-1.5 size-3.5" aria-hidden />
                  <StablePendingLabel
                    pending={cancellingSchedule}
                    idle={t("scheduled.cancelButton")}
                    pendingLabel={t("scheduled.cancelling")}
                  />
                </Button>
              </div>
            ) : null}
          </div>
        ) : change.status === "approved" && approvedPlan ? (
          <div
            data-testid="sql-exec-ready-to-admit"
            className="space-y-2.5 rounded-md border border-primary/35 bg-primary/5 p-3 text-xs"
          >
            <p className="font-semibold text-foreground">
              {t("readyToAdmitTitle")}
            </p>
            <p className="text-muted-foreground">
              {t("readyToAdmitDescription", {
                planId: approvedPlan.id,
                sha: approvedPlan.planSha256.slice(0, 12),
              })}
            </p>
            {canMutate ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    data-testid="sql-exec-admit-button"
                    onClick={() => {
                      setAdmitInitialMode("now");
                      setAdmitOpen(true);
                    }}
                  >
                    <Play className="mr-1.5 size-3.5" aria-hidden />
                    {t("admitButton")}
                  </Button>
                  {!isRolloutChild ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="sql-exec-schedule-open-button"
                      onClick={() => {
                        setAdmitInitialMode("schedule");
                        setAdmitOpen(true);
                      }}
                    >
                      <CalendarClock className="mr-1.5 size-3.5" aria-hidden />
                      {t("scheduleOpenButton")}
                    </Button>
                  ) : null}
                </div>
                {isRolloutChild ? (
                  <p
                    data-testid="sql-exec-rollout-schedule-disabled-note"
                    className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground"
                  >
                    <span>{t("scheduled.rolloutChildNote")}</span>
                    <Link
                      href={`/changes/rollouts/${change.rolloutRunId}`}
                      data-testid="sql-exec-rollout-child-link"
                      className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
                    >
                      {t("scheduled.openRolloutLink", {
                        id: change.rolloutRunId!,
                      })}
                      <ExternalLink className="size-3" aria-hidden />
                    </Link>
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : waitingForApprovedPlan && approvedPlanId !== null ? (
          <div
            data-testid="sql-exec-approved-plan-missing"
            className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200"
          >
            <p>
              {plansLoading
                ? t("approvedPlanLoading", { planId: approvedPlanId })
                : t("approvedPlanMissing", { planId: approvedPlanId })}
            </p>
            {!plansLoading && onRefetchPlans ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="sql-exec-refresh-plans-button"
                onClick={onRefetchPlans}
              >
                <RefreshCw className="mr-1 size-3" aria-hidden />
                {t("refreshPlansButton")}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {change.status === "pending_approval"
              ? t("pendingApprovalWaitingNotice")
              : t("waitingApprovalNotice")}
          </p>
        )
      ) : executionQuery.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : executionQuery.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {executionQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, executionQuery.error)
            : tErrors("unexpected")}
        </p>
      ) : execution ? (
        <div className="space-y-4 text-xs">
          <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-foreground">
                {t("executionKeyLabel")}: {execution.executionKey}
              </span>
              <SqlExecStatusBadge status={execution.status} />
              <SqlExecModeBadge mode={execution.executionMode} />
              {livePgRepackVersion ? (
                <Badge
                  variant="outline"
                  data-testid="sql-exec-pg-repack-version-badge"
                  className="font-mono text-[10px]"
                >
                  {livePgRepackVersion.startsWith("pg_repack")
                    ? livePgRepackVersion
                    : `pg_repack ${livePgRepackVersion}`}
                </Badge>
              ) : null}
              {execution.runnerId ? (
                <Badge
                  variant="secondary"
                  data-testid="sql-exec-runner-id-badge"
                  className="font-mono text-[10px]"
                >
                  {t("runnerIdBadge", { id: execution.runnerId })}
                </Badge>
              ) : null}
            </div>

            {isPgRepackExecution ? (
              <div
                data-testid="sql-exec-pg-repack-summary"
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-cyan-500/30 bg-cyan-500/5 px-2.5 py-1.5 font-mono text-[11px] text-foreground"
              >
                {exactPgRepackBounds ? (
                  <>
                    <span data-testid="sql-exec-pg-repack-bounds-text">
                      {tPlan("boundsSummaryPgRepack", {
                        waitTimeout: exactPgRepackBounds.waitTimeoutSec,
                        jobs: exactPgRepackBounds.jobs,
                        scope: exactPgRepackBounds.onlyIndexes
                          ? tPlan("repackScopeOnlyIndexes")
                          : tPlan("repackScopeTableAndIndexes"),
                      })}
                    </span>
                    <Badge
                      variant="outline"
                      data-testid="sql-exec-live-repack-no-kill-badge"
                      className="gap-1 border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-800 dark:text-emerald-300"
                    >
                      <Lock className="size-3" aria-hidden />
                      {tPlan("repackNoKillBackendLockedBadge")}
                    </Badge>
                  </>
                ) : plansLoading ? (
                  <span
                    data-testid="sql-exec-pg-repack-bounds-loading"
                    className="font-sans text-muted-foreground"
                  >
                    {t("pgRepackPlanLoading", { planId: execution.planId })}
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 font-sans text-amber-900 dark:text-amber-200">
                    <span data-testid="sql-exec-pg-repack-bounds-unavailable">
                      {t("pgRepackPlanUnavailable", {
                        planId: execution.planId,
                      })}
                    </span>
                    {onRefetchPlans ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="sql-exec-refresh-repack-plan-button"
                        onClick={onRefetchPlans}
                      >
                        <RefreshCw className="mr-1 size-3" aria-hidden />
                        {t("refreshPlansButton")}
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>{t("progressLabel")}</span>
                <span className="font-mono tabular-nums text-foreground">
                  {Math.round(execution.progressPercent)}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={Math.round(execution.progressPercent)}
                aria-valuemin={0}
                aria-valuemax={100}
                data-testid="sql-exec-progress-bar"
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full bg-primary transition-all"
                  style={{
                    width: `${Math.min(100, Math.max(0, execution.progressPercent))}%`,
                  }}
                />
              </div>
            </div>

            <dl className="grid gap-2 pt-1 sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">{t("rowsMatchedLabel")}</dt>
                <dd className="font-mono font-semibold text-foreground">
                  {execution.rowsMatched}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("rowsAffectedLabel")}
                </dt>
                <dd className="font-mono font-semibold text-foreground">
                  {execution.rowsAffected}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("currentBatchLabel")}
                </dt>
                <dd className="font-mono font-semibold text-foreground">
                  #{execution.currentBatch}
                </dd>
              </div>
            </dl>

            {execution.errorSummary ? (
              <p className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-destructive">
                {execution.errorSummary}
              </p>
            ) : null}
          </div>

          {execution.status === "awaiting_cutover" ? (
            <div
              data-testid="sql-exec-cutover-banner"
              className="space-y-2 rounded-md border border-orange-500/50 bg-orange-500/12 p-3 text-orange-950 dark:text-orange-200"
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <ArrowLeftRight className="size-4 shrink-0" aria-hidden />
                {t("cutoverBannerTitle")}
              </p>
              <p>{t("cutoverBannerDescription")}</p>
              {canMutate ? (
                <Button
                  type="button"
                  size="sm"
                  data-testid="sql-exec-cutover-open-button"
                  onClick={() => setCutoverOpen(true)}
                >
                  <ArrowLeftRight className="mr-1.5 size-3.5" aria-hidden />
                  {t("cutoverButton")}
                </Button>
              ) : null}
            </div>
          ) : null}

          {execution.status === "unknown" ? (
            <div
              data-testid="sql-exec-unknown-banner"
              className="space-y-2.5 rounded-md border border-rose-600/50 bg-rose-600/12 p-3 text-rose-950 dark:text-rose-200"
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertOctagon className="size-4 shrink-0" aria-hidden />
                {t("unknownBannerTitle")}
              </p>
              <p>{t("unknownBannerDescription")}</p>
              <p
                data-testid="sql-exec-unknown-cluster-lock-notice"
                className="flex items-start gap-1.5 rounded border border-rose-600/40 bg-rose-600/10 px-2.5 py-1.5 font-medium"
              >
                <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>{t("unknownClusterLockHeldWarning")}</span>
              </p>
              {orphan ? (
                <div
                  data-testid="sql-exec-orphan-guidance"
                  className="space-y-1 rounded border border-rose-600/35 bg-background/80 p-2.5 text-foreground"
                >
                  <p className="font-semibold">{t("orphanTitle")}</p>
                  <p className="font-mono text-[11px]">
                    {t("orphanGhostTable")}: {orphan.ghostTable} ·{" "}
                    {t("orphanChangelogTable")}: {orphan.changelogTable} ·{" "}
                    {t("orphanOldTable")}: {orphan.oldTable}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {orphan.inspectionHint}
                  </p>
                </div>
              ) : null}
              {isAdmin ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  data-testid="sql-exec-reconcile-open-button"
                  onClick={() => setReconcileOpen(true)}
                >
                  <ShieldAlert className="mr-1.5 size-3.5" aria-hidden />
                  {t("reconcileButton")}
                </Button>
              ) : (
                <p className="font-medium">{t("unknownAdminOnlyNotice")}</p>
              )}
            </div>
          ) : null}

          {execution.reconciledByUserId && execution.reconciliationNote ? (
            <div
              data-testid="sql-exec-reconciled-summary"
              className="rounded-md border border-border bg-muted/25 p-2.5"
            >
              <p className="font-semibold text-foreground">
                {t("reconciledTitle", {
                  userId: execution.reconciledByUserId,
                })}
                {execution.reconciledAt
                  ? ` · ${formatDateTime(execution.reconciledAt, locale)}`
                  : ""}
              </p>
              <p className="mt-1 text-muted-foreground">
                {execution.reconciliationNote}
              </p>
            </div>
          ) : null}

          {execution.throttleState ? (
            <SqlExecThrottleCard throttleState={execution.throttleState} />
          ) : null}

          {canMutate && isActiveSQLExecStatus(execution.status) ? (
            <div
              data-testid="sql-exec-live-controls"
              className="space-y-3 rounded-md border border-border p-3"
            >
              <p className="font-semibold text-foreground">
                {t("controlsTitle")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {canPauseExecution ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="sql-exec-control-pause"
                    disabled={controlBusy !== null}
                    onClick={() => void handleControlAction("pause")}
                  >
                    <Pause className="mr-1.5 size-3.5" aria-hidden />
                    {t("pauseButton")}
                  </Button>
                ) : null}
                {canResumeExecution ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="sql-exec-control-resume"
                    disabled={controlBusy !== null}
                    onClick={() => void handleControlAction("resume")}
                  >
                    <Play className="mr-1.5 size-3.5" aria-hidden />
                    {t("resumeButton")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  data-testid="sql-exec-control-cancel"
                  disabled={controlBusy !== null}
                  onClick={() => void handleControlAction("cancel")}
                >
                  <Square className="mr-1.5 size-3.5" aria-hidden />
                  {t("cancelButton")}
                </Button>
              </div>

              {canThrottleExecution ? (
                <form
                  noValidate
                  onSubmit={(e) => void handleThrottleSubmit(e)}
                  className="space-y-2 border-t border-border pt-2.5"
                >
                  <p className="font-medium text-foreground">
                    {t("updateThrottleTitle")}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <Input
                      aria-label={t("batchSizeLabel")}
                      data-testid="sql-exec-throttle-batch-input"
                      type="number"
                      min={throttleBatchBounds.minBatch}
                      max={throttleBatchBounds.maxBatch}
                      value={throttleBatchSize}
                      onChange={(e) =>
                        setThrottleDraft((prev) => ({
                          ...prev,
                          batchSize: e.target.value,
                        }))
                      }
                      disabled={controlBusy !== null}
                      className="h-8 text-xs"
                    />
                    <Input
                      aria-label={t("sleepMsLabel")}
                      data-testid="sql-exec-throttle-sleep-input"
                      type="number"
                      min={0}
                      max={10000}
                      value={throttleSleepMs}
                      onChange={(e) =>
                        setThrottleDraft((prev) => ({
                          ...prev,
                          sleepMs: e.target.value,
                        }))
                      }
                      disabled={controlBusy !== null}
                      className="h-8 text-xs"
                    />
                    <Input
                      aria-label={t("maxLagLabel")}
                      data-testid="sql-exec-throttle-lag-input"
                      type="number"
                      min={0}
                      max={60000}
                      value={throttleMaxLagMs}
                      onChange={(e) =>
                        setThrottleDraft((prev) => ({
                          ...prev,
                          maxLagMs: e.target.value,
                        }))
                      }
                      disabled={controlBusy !== null}
                      className="h-8 text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      data-testid="sql-exec-control-throttle-submit"
                      disabled={controlBusy !== null}
                    >
                      <StablePendingLabel
                        pending={controlBusy === "throttle_update"}
                        idle={t("applyThrottleButton")}
                        pendingLabel={t("applyingThrottle")}
                      />
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}

          <SqlExecStepsList steps={execution.steps} />

          {coords ? <SqlExecRecoveryCoordsCard coords={coords} /> : null}

          <SqlExecRollbackPanel
            changeId={change.id}
            execution={execution}
            canMutate={canMutate}
            stepUpRequired={stepUpRequired}
            onExecutionUpdated={(updated, msg) => {
              void commitExecutionUpdate(updated, msg);
            }}
            onAmbiguousCommit={() => {
              void queryClient.invalidateQueries({ queryKey: executionKey });
              void queryClient.invalidateQueries({
                queryKey: ["change-detail", change.id],
              });
              onChangeMutated();
            }}
            onFlashbackPollingChange={setFlashbackPolling}
          />
        </div>
      ) : null}

      <SqlExecAdmitModal
        open={admitOpen}
        onOpenChange={setAdmitOpen}
        changeId={change.id}
        environmentTier={change.environmentTier}
        scopeEnvironmentId={change.scopeEnvironmentId}
        scopeOwnerId={change.scopeOwnerId}
        owningTeamId={change.owningTeamId}
        resourceId={change.resourceId}
        rolloutRunId={change.rolloutRunId ?? null}
        approvalExpiresAt={change.approvalExpiresAt}
        plan={approvedPlan}
        expectedApprovedPlanId={approvedPlanId}
        isAdmin={isAdmin}
        initialMode={admitInitialMode}
        onAdmitted={(created) => {
          feedbackScheduleStatusRef.current = null;
          void commitExecutionUpdate(created, undefined, {
            markAdmitted: true,
          });
        }}
        onScheduled={(updatedChange) => {
          void queryClient.invalidateQueries({
            queryKey: ["change-detail", change.id],
          });
          const targetTime = updatedChange.scheduledExecution?.scheduledExecuteAt
            ? formatDateTime(
                updatedChange.scheduledExecution.scheduledExecuteAt,
                locale,
              )
            : "—";
          feedbackScheduleStatusRef.current =
            updatedChange.scheduledExecution?.status ?? "armed";
          setConsoleError(null);
          setConsoleFeedback(
            t("scheduled.scheduledFeedback", { time: targetTime }),
          );
          onChangeMutated();
        }}
      />

      {execution ? (
        <>
          <SqlExecCutoverModal
            open={cutoverOpen}
            onOpenChange={setCutoverOpen}
            changeId={change.id}
            execution={execution}
            stepUpRequired={stepUpRequired}
            onAuthorized={(updated) => {
              void commitExecutionUpdate(
                updated,
                tCutover("feedback", { key: updated.executionKey }),
              );
            }}
          />

          <SqlExecReconcileModal
            open={reconcileOpen}
            onOpenChange={setReconcileOpen}
            changeId={change.id}
            execution={execution}
            stepUpRequired={stepUpRequired}
            onReconciled={(updated, outcome) => {
              void commitExecutionUpdate(
                updated,
                tReconcile("feedback", {
                  key: updated.executionKey,
                  outcome,
                }),
              );
            }}
          />
        </>
      ) : null}
    </div>
  );
}
