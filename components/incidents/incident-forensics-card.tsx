"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Database,
  FilePlus2,
  Flame,
  GitBranch,
  History,
  Lock,
  RefreshCw,
  Shield,
  Sparkles,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  captureIncidentForensics,
  getIncidentForensics,
} from "@/services/incidents";
import type {
  IncidentForensicsCaptureStatus,
  IncidentForensicsRCASeverity,
  IncidentForensicsResponse,
  IncidentForensicsSnapshot,
  IncidentForensicsSummary,
  PostmortemDraftPrefillPayload,
} from "@/types/incident";

export type IncidentForensicsCardProps = {
  incidentId: number;
  incidentKey: string;
  incidentResourceType?: string | null;
  canMutate: boolean;
  injectDisabled?: boolean;
  onCaptured?: () => void | Promise<void>;
  onInjectIntoPostmortemDraft?: (payload: PostmortemDraftPrefillPayload) => void;
};

type ForensicsSceneTab = "locks" | "writeStorm" | "replication" | "changes";

const SCENE_TABS: readonly ForensicsSceneTab[] = [
  "locks",
  "writeStorm",
  "replication",
  "changes",
];

function normalizeSafeInternalPath(
  href: string | null | undefined,
): string | null {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\")
  ) {
    return null;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  try {
    const parsed = new URL(trimmed, "https://controlhub.local");
    if (parsed.origin !== "https://controlhub.local") return null;
    if (parsed.pathname === "/governance-windows") {
      const nextParams = new URLSearchParams(parsed.search);
      nextParams.set("tab", "windows");
      return `/changes?${nextParams.toString()}${parsed.hash}`;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function formatMsShort(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(value >= 10_000 ? 1 : 2)} s`;
  }
  return `${Math.round(value)} ms`;
}

function formatSecShort(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (value >= 3600) {
    return `${(value / 3600).toFixed(1)} h`;
  }
  if (value >= 60) {
    return `${Math.floor(value / 60)}m ${Math.round(value % 60)}s`;
  }
  return `${Math.round(value)} s`;
}

function captureStatusToneClass(status: IncidentForensicsCaptureStatus): string {
  switch (status) {
    case "succeeded":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "partial":
    case "timeout":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "permission_denied":
    case "unreachable":
    case "drift":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "unconfigured":
    case "unsupported":
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function rcaSeverityToneClass(severity: IncidentForensicsRCASeverity): string {
  switch (severity) {
    case "critical":
      return "border-destructive/50 bg-destructive/15 text-destructive";
    case "warning":
      return "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300";
    case "info":
    default:
      return "border-primary/35 bg-primary/10 text-primary";
  }
}

function confidenceBarColorClass(severity: IncidentForensicsRCASeverity): string {
  switch (severity) {
    case "critical":
      return "bg-destructive";
    case "warning":
      return "bg-amber-500";
    case "info":
    default:
      return "bg-primary";
  }
}

export function IncidentForensicsCard({
  incidentId,
  incidentKey,
  incidentResourceType = null,
  canMutate,
  injectDisabled = false,
  onCaptured,
  onInjectIntoPostmortemDraft,
}: IncidentForensicsCardProps) {
  const t = useTranslations("incidents.forensics");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(
    null,
  );
  const [activeSceneTab, setActiveSceneTab] =
    useState<ForensicsSceneTab>("locks");
  const [capturing, setCapturing] = useState(false);
  const [captureFeedbackState, setCaptureFeedbackState] = useState<{
    kind: "captured" | "reused";
    snapshotId: number;
  } | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [reusedSnapshotId, setReusedSnapshotId] = useState<number | null>(null);
  const [captureCooldownExpiresAtMs, setCaptureCooldownExpiresAtMs] = useState<
    number | null
  >(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [injectedFeedback, setInjectedFeedback] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeIncidentIdRef = useRef(incidentId);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeIncidentIdRef.current = incidentId;
    setSelectedSnapshotId(null);
    setActiveSceneTab("locks");
    setCapturing(false);
    setCaptureFeedbackState(null);
    setCaptureError(null);
    setReusedSnapshotId(null);
    setCaptureCooldownExpiresAtMs(null);
    setNowMs(Date.now());
    setInjectedFeedback(null);
  }, [incidentId]);

  const forensicsQuery = useQuery({
    queryKey: ["incident-forensics", incidentId, selectedSnapshotId] as const,
    queryFn: ({ signal }) =>
      getIncidentForensics(incidentId, selectedSnapshotId, { signal }),
    retry: false,
  });

  // Guard against stale data from a previous incident during rapid navigation.
  const data =
    forensicsQuery.data && forensicsQuery.data.incidentId === incidentId
      ? forensicsQuery.data
      : null;

  // Anchor query-derived cooldown expiry to React Query's response dataUpdatedAt
  // so revisiting a cached entry within staleTime never restarts an elapsed timer.
  const serverCooldownExpiresAtMs =
    data && data.cooldownRemainingSec > 0 && forensicsQuery.dataUpdatedAt > 0
      ? forensicsQuery.dataUpdatedAt + data.cooldownRemainingSec * 1000
      : null;

  useEffect(() => {
    if (forensicsQuery.dataUpdatedAt > 0) {
      setNowMs(Date.now());
    }
  }, [forensicsQuery.dataUpdatedAt]);

  const activeCooldownExpiresAtMs = Math.max(
    captureCooldownExpiresAtMs ?? 0,
    serverCooldownExpiresAtMs ?? 0,
  );
  const effectiveNowMs = Math.max(nowMs, forensicsQuery.dataUpdatedAt);
  const remainingCooldownSec =
    activeCooldownExpiresAtMs > effectiveNowMs
      ? Math.ceil((activeCooldownExpiresAtMs - effectiveNowMs) / 1000)
      : 0;

  useEffect(() => {
    if (activeCooldownExpiresAtMs <= Date.now()) {
      return;
    }
    const intervalId = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= activeCooldownExpiresAtMs) {
        window.clearInterval(intervalId);
      }
    }, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeCooldownExpiresAtMs]);

  const latest: IncidentForensicsSnapshot | null = data?.latest ?? null;
  const history = data?.history ?? [];
  const effectiveResourceId = latest?.resourceId ?? data?.resourceId ?? null;
  const effectiveResourceType = data?.resourceType ?? incidentResourceType;
  // Strictly gate database workload diagnostics links on database_instance resources only.
  const isDatabaseInstance = data?.resourceType === "database_instance";
  const databaseDiagnosticsResourceId =
    isDatabaseInstance && effectiveResourceId ? effectiveResourceId : null;

  const isDisplayedSnapshotSynced =
    latest !== null &&
    (selectedSnapshotId === null || latest.id === selectedSnapshotId);

  const captureFeedback =
    captureFeedbackState && latest && captureFeedbackState.snapshotId === latest.id
      ? captureFeedbackState.kind === "captured"
        ? t("captureSucceeded", { id: captureFeedbackState.snapshotId })
        : remainingCooldownSec > 0
          ? t("cooldownReusedFeedback", {
              id: captureFeedbackState.snapshotId,
              seconds: remainingCooldownSec,
            })
          : t("cooldownReusedExpiredFeedback", {
              id: captureFeedbackState.snapshotId,
            })
      : null;

  async function handleCapture() {
    if (!canMutate || capturing) return;
    const reqIncidentId = incidentId;
    const prevSelectedSnapshotId = selectedSnapshotId;
    setCapturing(true);
    setCaptureError(null);
    setCaptureFeedbackState(null);
    setInjectedFeedback(null);
    try {
      const res = await captureIncidentForensics(reqIncidentId);
      if (!mountedRef.current || activeIncidentIdRef.current !== reqIncidentId) {
        return;
      }

      const targetSnapshotId = res.snapshot.id;
      const now = Date.now();
      setNowMs(now);
      setCaptureCooldownExpiresAtMs(
        res.cooldownRemainingSec > 0
          ? now + res.cooldownRemainingSec * 1000
          : null,
      );

      // Mark all cached snapshot entries for this incident stale without triggering
      // a refetch of an older selected snapshot (e.g. #100 when cooldown reuses #101).
      await queryClient.invalidateQueries({
        queryKey: ["incident-forensics", reqIncidentId],
        refetchType: "none",
      });

      const baseData =
        queryClient.getQueryData<IncidentForensicsResponse>([
          "incident-forensics",
          reqIncidentId,
          targetSnapshotId,
        ]) ??
        queryClient.getQueryData<IncidentForensicsResponse>([
          "incident-forensics",
          reqIncidentId,
          null,
        ]) ??
        data;

      if (baseData && baseData.incidentId === reqIncidentId) {
        const nextSummary: IncidentForensicsSummary = {
          id: res.snapshot.id,
          triggerSource: res.snapshot.triggerSource,
          captureStatus: res.snapshot.captureStatus,
          capturedAt: res.snapshot.capturedAt,
          captureDurationMs: res.snapshot.captureDurationMs,
          summaryHeadline: res.snapshot.summaryHeadline,
          primaryRootCauseCode: res.snapshot.primaryRootCauseCode,
          primaryConfidence: res.snapshot.primaryConfidence,
        };
        const existingHistory = baseData.history ?? [];
        const nextHistory = existingHistory.some(
          (item) => item.id === targetSnapshotId,
        )
          ? existingHistory.map((item) =>
              item.id === targetSnapshotId ? nextSummary : item,
            )
          : [nextSummary, ...existingHistory];
        const nextCached: IncidentForensicsResponse = {
          ...baseData,
          cooldownRemainingSec: res.cooldownRemainingSec,
          latest: res.snapshot,
          history: nextHistory,
        };
        queryClient.setQueryData(
          ["incident-forensics", reqIncidentId, targetSnapshotId],
          nextCached,
        );
        // Mark the newly seeded target snapshot key stale so the observer refetches
        // server-authoritative history & metadata for targetSnapshotId immediately.
        await queryClient.invalidateQueries({
          queryKey: ["incident-forensics", reqIncidentId, targetSnapshotId],
          exact: true,
          refetchType: "none",
        });
      }

      setSelectedSnapshotId(targetSnapshotId);
      if (res.reusedExisting) {
        setReusedSnapshotId(targetSnapshotId);
        setCaptureFeedbackState({ kind: "reused", snapshotId: targetSnapshotId });
      } else {
        setReusedSnapshotId(null);
        setCaptureFeedbackState({
          kind: "captured",
          snapshotId: targetSnapshotId,
        });
      }

      const postTasks: Promise<unknown>[] = [Promise.resolve(onCaptured?.())];
      if (prevSelectedSnapshotId === targetSnapshotId) {
        postTasks.push(
          queryClient.refetchQueries({
            queryKey: ["incident-forensics", reqIncidentId, targetSnapshotId],
            exact: true,
          }),
        );
      }
      await Promise.all(postTasks);
    } catch (err) {
      if (!mountedRef.current || activeIncidentIdRef.current !== reqIncidentId) {
        return;
      }
      setCaptureError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (mountedRef.current && activeIncidentIdRef.current === reqIncidentId) {
        setCapturing(false);
      }
    }
  }

  function handleInjectDraft() {
    if (
      !canMutate ||
      injectDisabled ||
      !latest ||
      !isDisplayedSnapshotSynced ||
      !onInjectIntoPostmortemDraft
    ) {
      return;
    }
    const snap = latest.snapshot;
    const formattedTime = formatDateTime(latest.capturedAt, locale);
    const statusLabel = t.has(`captureStatuses.${latest.captureStatus}`)
      ? t(`captureStatuses.${latest.captureStatus}`)
      : latest.captureStatus;

    const summaryLines: string[] = [
      t("draftTemplate.summaryHeader", {
        id: latest.id,
        time: formattedTime,
        status: statusLabel,
        headline: latest.summaryHeadline || incidentKey,
      }),
      t("draftTemplate.metricsLine", {
        active: snap.activeSessions ?? "—",
        blocked: snap.blockedSessions ?? "—",
        lockWait: formatMsShort(snap.maxLockWaitMs),
        trxAge: formatSecShort(snap.maxTrxAgeSec),
        lag: formatMsShort(snap.replicationLagMs),
      }),
    ];

    if (snap.writeStormTables.length > 0) {
      summaryLines.push(
        t("draftTemplate.writeStormLine", {
          tables: snap.writeStormTables
            .slice(0, 5)
            .map(
              (tbl) =>
                `${tbl.tableKey} (${tbl.dominantOp}, ${tbl.surgeRatio !== null ? `${tbl.surgeRatio.toFixed(1)}×` : `${tbl.writeSharePct.toFixed(1)}%`})`,
            )
            .join(", "),
        }),
      );
    }

    if (snap.correlatedChanges.length > 0) {
      summaryLines.push(
        t("draftTemplate.changesLine", {
          changes: snap.correlatedChanges
            .slice(0, 5)
            .map((ch) => `${ch.key} (${ch.title})`)
            .join(", "),
        }),
      );
    }

    const rcaItems = latest.rcaConclusions ?? [];
    const rootCause =
      rcaItems.length > 0
        ? rcaItems
            .map((item) =>
              t("draftTemplate.rootCauseItem", {
                severity: t.has(`rca.severities.${item.severity}`)
                  ? t(`rca.severities.${item.severity}`)
                  : item.severity,
                confidence: item.confidence,
                title: item.title,
                summary: item.summary,
              }),
            )
            .join("\n")
        : t("draftTemplate.noRootCause");

    const uniqueActions = Array.from(
      new Set(
        rcaItems
          .map((item) => item.recommendedAction.trim())
          .filter((action) => action.length > 0),
      ),
    );
    const actionItems =
      uniqueActions.length > 0
        ? uniqueActions.map((act) => `- ${act}`).join("\n")
        : "";

    // Strictly sanitized structured evidence (zero raw SQL literals or PII)
    const evidence: Record<string, unknown> = {
      source: "alert_auto_forensics",
      snapshotId: latest.id,
      incidentId: latest.incidentId,
      resourceId: effectiveResourceId,
      engine: latest.engine,
      triggerSource: latest.triggerSource,
      captureStatus: latest.captureStatus,
      capturedAt: latest.capturedAt,
      primaryRootCauseCode: latest.primaryRootCauseCode,
      primaryConfidence: latest.primaryConfidence,
      rcaCodes: rcaItems.map((item) => ({
        code: item.code,
        severity: item.severity,
        confidence: item.confidence,
      })),
      writeStormTableKeys: snap.writeStormTables.map((tbl) => tbl.tableKey),
      correlatedChangeKeys: snap.correlatedChanges.map((ch) => ch.key),
      wholeInstanceRedacted: data?.wholeInstanceRedacted ?? false,
    };

    onInjectIntoPostmortemDraft({
      summary: summaryLines.join("\n"),
      rootCause,
      actionItems,
      evidence,
    });
    setInjectedFeedback(t("injectedFeedback"));
  }

  return (
    <DetailPanel
      title={t("title")}
      description={t("description")}
      actions={
        data && !data.resourceRestricted ? (
          <div className="flex flex-wrap items-center gap-2">
            {databaseDiagnosticsResourceId ? (
              <Link
                href={`/databases/${databaseDiagnosticsResourceId}/diagnostics?tab=workload`}
                data-testid="incident-forensics-diagnostics-link"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-accent"
              >
                <Database className="size-3.5" aria-hidden />
                {t("openDiagnostics")}
                <ArrowUpRight className="size-3" aria-hidden />
              </Link>
            ) : null}
            {canMutate && latest && onInjectIntoPostmortemDraft ? (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={injectDisabled || !isDisplayedSnapshotSynced}
                data-testid="incident-forensics-inject-draft-btn"
                onClick={handleInjectDraft}
              >
                <FilePlus2 className="mr-1.5 size-3.5" aria-hidden />
                {t("injectDraft")}
              </Button>
            ) : null}
            {canMutate && data.canManualCapture && latest ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={capturing}
                data-testid="incident-forensics-recapture-btn"
                onClick={() => void handleCapture()}
              >
                <RefreshCw
                  className={cn(
                    "mr-1.5 size-3.5",
                    capturing && "animate-spin",
                  )}
                  aria-hidden
                />
                <StablePendingLabel
                  pending={capturing}
                  idle={t("recapture")}
                  pendingLabel={t("capturing")}
                />
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      <div className="space-y-4" data-testid="incident-forensics-card">
        {forensicsQuery.isPending && !data ? (
          <div className="space-y-3" data-testid="incident-forensics-loading">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : forensicsQuery.isError && !data ? (
          <div
            role="alert"
            data-testid="incident-forensics-error"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0" aria-hidden />
              {forensicsQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, forensicsQuery.error)
                : tErrors("unexpected")}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void forensicsQuery.refetch()}
            >
              {t("retry")}
            </Button>
          </div>
        ) : !data ? null : data.resourceRestricted ? (
          <div
            data-testid="incident-forensics-restricted"
            className="flex items-start gap-2.5 rounded-lg border border-dashed border-border bg-muted/35 p-4 text-sm text-muted-foreground"
          >
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div>
              <p className="font-medium text-foreground">
                {t("restrictedTitle")}
              </p>
              <p className="mt-0.5 text-xs">{t("restrictedDescription")}</p>
            </div>
          </div>
        ) : !latest ? (
          <div
            data-testid="incident-forensics-empty"
            className="space-y-3 rounded-lg border border-dashed border-border bg-muted/20 p-4"
          >
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                {t("emptyTitle")}
              </p>
              <p className="text-xs text-muted-foreground">
                {effectiveResourceType === "database_instance" ||
                data.canManualCapture
                  ? t("emptyDatabaseDescription")
                  : t("emptyNonDatabaseDescription")}
              </p>
            </div>

            {captureError ? (
              <p
                role="alert"
                data-testid="incident-forensics-capture-error"
                className="text-xs text-destructive"
              >
                {captureError}
              </p>
            ) : null}

            {canMutate && data.canManualCapture ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={capturing}
                data-testid="incident-forensics-capture-btn"
                onClick={() => void handleCapture()}
              >
                <Activity
                  className={cn(
                    "mr-1.5 size-3.5",
                    capturing && "animate-spin",
                  )}
                  aria-hidden
                />
                <StablePendingLabel
                  pending={capturing}
                  idle={t("captureNow")}
                  pendingLabel={t("capturing")}
                />
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Feedback & Error Notices */}
            {captureFeedback ? (
              <p
                role="status"
                data-testid="incident-forensics-capture-feedback"
                className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
              >
                {captureFeedback}
              </p>
            ) : null}
            {injectedFeedback ? (
              <p
                role="status"
                data-testid="incident-forensics-injected-feedback"
                className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300"
              >
                {injectedFeedback}
              </p>
            ) : null}
            {captureError ? (
              <p
                role="alert"
                data-testid="incident-forensics-capture-error"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {captureError}
              </p>
            ) : null}

            {/* Snapshot Metadata & History Selector */}
            <div
              data-testid="incident-forensics-meta-bar"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  data-testid="incident-forensics-status-badge"
                  data-capture-status={latest.captureStatus}
                  className={cn(
                    "font-medium",
                    captureStatusToneClass(latest.captureStatus),
                  )}
                >
                  {t.has(`captureStatuses.${latest.captureStatus}`)
                    ? t(`captureStatuses.${latest.captureStatus}`)
                    : latest.captureStatus}
                </Badge>
                <Badge
                  variant="outline"
                  data-testid="incident-forensics-trigger-badge"
                >
                  {t.has(`triggerSources.${latest.triggerSource}`)
                    ? t(`triggerSources.${latest.triggerSource}`)
                    : latest.triggerSource}
                </Badge>
                {latest.engine ? (
                  <Badge variant="secondary" className="font-mono uppercase">
                    {latest.engine}
                  </Badge>
                ) : null}
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <Clock className="size-3" aria-hidden />
                  {t("capturedAt", {
                    time: formatDateTime(latest.capturedAt, locale),
                  })}
                </span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {t("duration", { ms: latest.captureDurationMs })}
                </span>
                {reusedSnapshotId !== null &&
                latest.id === reusedSnapshotId &&
                remainingCooldownSec > 0 ? (
                  <Badge
                    variant="outline"
                    data-testid="incident-forensics-cooldown-notice"
                    className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  >
                    {t("cooldownActiveHint", { seconds: remainingCooldownSec })}
                  </Badge>
                ) : latest.snapshot.cooldownReused ? (
                  <Badge
                    variant="outline"
                    data-testid="incident-forensics-cooldown-notice"
                    className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  >
                    {t("cooldownReusedBadge")}
                  </Badge>
                ) : remainingCooldownSec > 0 ? (
                  <Badge
                    variant="outline"
                    data-testid="incident-forensics-cooldown-active"
                    className="font-mono text-[11px] text-muted-foreground"
                  >
                    {t("cooldownActiveHint", {
                      seconds: remainingCooldownSec,
                    })}
                  </Badge>
                ) : null}
              </div>

              {history.length > 1 ? (
                <div className="flex items-center gap-1.5">
                  <History className="size-3.5 text-muted-foreground" aria-hidden />
                  <span className="text-muted-foreground">
                    {t("historyLabel")}
                  </span>
                  <Select
                    value={String(selectedSnapshotId ?? latest.id)}
                    onValueChange={(val) => {
                      const parsed = Number(val);
                      if (Number.isSafeInteger(parsed) && parsed > 0) {
                        setSelectedSnapshotId(parsed);
                        setCaptureFeedbackState(null);
                        setCaptureError(null);
                        setInjectedFeedback(null);
                        setReusedSnapshotId(null);
                      }
                    }}
                  >
                    <SelectTrigger
                      className="h-7 w-[250px] text-xs"
                      data-testid="incident-forensics-history-select"
                      aria-label={t("historyLabel")}
                    >
                      <SelectValue>
                        {`#${selectedSnapshotId ?? latest.id}`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {history.map((item) => (
                        <SelectItem key={item.id} value={String(item.id)}>
                          {t("historyOption", {
                            id: item.id,
                            time: formatDateTime(item.capturedAt, locale),
                            source: t.has(`triggerSources.${item.triggerSource}`)
                              ? t(`triggerSources.${item.triggerSource}`)
                              : item.triggerSource,
                            status: t.has(`captureStatuses.${item.captureStatus}`)
                              ? t(`captureStatuses.${item.captureStatus}`)
                              : item.captureStatus,
                          })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>

            {/* Honest Non-Succeeded Capture Warning Banner */}
            {latest.captureStatus !== "succeeded" || latest.errorSummary ? (
              <div
                role="status"
                data-testid="incident-forensics-status-banner"
                data-capture-status={latest.captureStatus}
                className={cn(
                  "flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs",
                  captureStatusToneClass(latest.captureStatus),
                )}
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {latest.summaryHeadline ||
                      (t.has(`captureStatuses.${latest.captureStatus}`)
                        ? t(`captureStatuses.${latest.captureStatus}`)
                        : latest.captureStatus)}
                  </p>
                  {t.has(`statusHints.${latest.captureStatus}`) ? (
                    <p>{t(`statusHints.${latest.captureStatus}`)}</p>
                  ) : null}
                  {latest.errorSummary ? <p>{latest.errorSummary}</p> : null}
                  {latest.errorCode ? (
                    <p className="font-mono text-[11px] opacity-85">
                      {t("errorCodeLabel", { code: latest.errorCode })}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Ranked Deterministic RCA Conclusions */}
            <section className="space-y-2.5" data-testid="incident-forensics-rca-section">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Sparkles className="size-4 text-primary" aria-hidden />
                {t("rca.title")}
              </h4>

              {latest.rcaConclusions.length === 0 ? (
                <p
                  data-testid="incident-forensics-rca-empty"
                  className="rounded-lg border border-dashed border-border bg-muted/20 px-3.5 py-3 text-xs text-muted-foreground"
                >
                  {t("rca.empty")}
                </p>
              ) : (
                <div
                  data-testid="incident-forensics-rca-list"
                  className="space-y-2.5"
                >
                  {latest.rcaConclusions.map((item, idx) => {
                    const confidence = Math.max(
                      0,
                      Math.min(100, Math.round(item.confidence)),
                    );
                    const diagHref =
                      normalizeSafeInternalPath(item.diagnosticsPath) ??
                      (databaseDiagnosticsResourceId
                        ? `/databases/${databaseDiagnosticsResourceId}/diagnostics?tab=workload`
                        : null);

                    return (
                      <div
                        key={`${item.code}-${idx}`}
                        data-testid={`incident-forensics-rca-${item.code}`}
                        className="space-y-2 rounded-lg border border-border bg-background p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] font-semibold uppercase",
                                rcaSeverityToneClass(item.severity),
                              )}
                            >
                              {t.has(`rca.severities.${item.severity}`)
                                ? t(`rca.severities.${item.severity}`)
                                : item.severity}
                            </Badge>
                            <span className="text-sm font-semibold text-foreground">
                              {item.title}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              data-testid={`rca-confidence-label-${item.code}`}
                              className="font-mono text-[11px] font-medium text-foreground tabular-nums"
                            >
                              {t("rca.confidence", { pct: confidence })}
                            </span>
                            <div
                              role="progressbar"
                              aria-label={t("rca.confidence", {
                                pct: confidence,
                              })}
                              aria-valuenow={confidence}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              data-testid={`rca-confidence-bar-${item.code}`}
                              className="h-2 w-24 overflow-hidden rounded-full bg-muted"
                            >
                              <div
                                className={cn(
                                  "h-full rounded-full transition-all",
                                  confidenceBarColorClass(item.severity),
                                )}
                                style={{ width: `${confidence}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        <p className="text-muted-foreground">{item.summary}</p>

                        {item.evidence.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {item.evidence.map((ev, evIdx) => (
                              <Badge
                                key={`${ev.label}-${evIdx}`}
                                variant="secondary"
                                className="font-mono text-[11px] font-normal"
                              >
                                <span className="text-muted-foreground">
                                  {ev.label}:
                                </span>{" "}
                                <span className="font-semibold text-foreground">
                                  {ev.value}
                                </span>
                              </Badge>
                            ))}
                          </div>
                        ) : null}

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                          <p className="text-foreground">
                            <span className="font-medium text-muted-foreground">
                              {t("rca.recommendedAction")}:{" "}
                            </span>
                            {item.recommendedAction}
                          </p>
                          {diagHref ? (
                            <Link
                              href={diagHref}
                              data-testid={`rca-diagnostics-link-${item.code}`}
                              className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
                            >
                              {t("rca.inspectDiagnostics")}
                              <ArrowUpRight className="size-3" aria-hidden />
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Compact Inner Scene Tabs */}
            <div className="space-y-3" data-testid="incident-forensics-scene-tabs">
              <div
                role="tablist"
                aria-label={t("title")}
                className="flex flex-wrap gap-1.5 border-b border-border pb-2.5"
              >
                {SCENE_TABS.map((tabId) => {
                  const selected = activeSceneTab === tabId;
                  return (
                    <button
                      key={tabId}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      data-testid={`forensics-scene-tab-${tabId}`}
                      onClick={() => setActiveSceneTab(tabId)}
                      className={cn(
                        "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        selected
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {t(`tabs.${tabId}`)}
                    </button>
                  );
                })}
              </div>

              {/* Scene 1: Locks & Long Tx */}
              {activeSceneTab === "locks" ? (
                <div
                  role="tabpanel"
                  data-testid="forensics-scene-panel-locks"
                  className="space-y-3"
                >
                  <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-lg border border-border bg-background p-2.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("locks.overviewStatus")}
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-semibold uppercase text-foreground">
                        {latest.snapshot.overviewStatus ?? "—"}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-background p-2.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("locks.activeSessions")}
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                        {latest.snapshot.activeSessions ?? "—"}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-background p-2.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("locks.blockedSessions")}
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                        {latest.snapshot.blockedSessions ?? "—"}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-background p-2.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("locks.maxLockWait")}
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                        {formatMsShort(latest.snapshot.maxLockWaitMs)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-background p-2.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("locks.maxTrxAge")}
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                        {formatSecShort(latest.snapshot.maxTrxAgeSec)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-background p-2.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("locks.deadlockDelta")}
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                        {latest.snapshot.deadlockDelta ?? "—"}
                      </p>
                    </div>
                  </div>

                  {data.wholeInstanceRedacted ? (
                    <div
                      role="status"
                      data-testid="incident-forensics-redacted-banner"
                      className="flex items-start gap-2 rounded-lg border border-primary/35 bg-primary/5 px-3 py-2.5 text-xs text-foreground"
                    >
                      <Shield
                        className="mt-0.5 size-4 shrink-0 text-primary"
                        aria-hidden
                      />
                      <span>{t("locks.redactedNotice")}</span>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <h5 className="text-xs font-semibold text-foreground">
                          {t("locks.rootBlockersTitle")}
                        </h5>
                        {latest.snapshot.rootBlockers.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {t("locks.noRootBlockers")}
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-lg border border-border">
                            <Table data-testid="forensics-root-blockers-table">
                              <TableHeader>
                                <TableRow className="bg-muted/20">
                                  <TableHead>
                                    {t("locks.columns.sessionId")}
                                  </TableHead>
                                  <TableHead>
                                    {t("locks.columns.command")}
                                  </TableHead>
                                  <TableHead>
                                    {t("locks.columns.state")}
                                  </TableHead>
                                  <TableHead className="text-right">
                                    {t("locks.columns.duration")}
                                  </TableHead>
                                  <TableHead className="text-right">
                                    {t("locks.columns.blockedCount")}
                                  </TableHead>
                                  <TableHead>
                                    {t("locks.columns.sqlDigest")}
                                  </TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {latest.snapshot.rootBlockers.map((b, idx) => (
                                  <TableRow key={`${b.sessionId}-${idx}`}>
                                    <TableCell className="font-mono text-xs">
                                      {b.sessionId}
                                    </TableCell>
                                    <TableCell className="text-xs">
                                      {b.command || "—"}
                                    </TableCell>
                                    <TableCell className="text-xs">
                                      {b.state || "—"}
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                      {formatSecShort(b.durationSec)}
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs tabular-nums">
                                      {b.blockedCount}
                                    </TableCell>
                                    <TableCell className="max-w-md font-mono text-[11px] break-all">
                                      {b.sqlDigestText || "—"}
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <h5 className="text-xs font-semibold text-foreground">
                          {t("locks.longTxTitle")}
                        </h5>
                        {latest.snapshot.longTransactions.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {t("locks.noLongTx")}
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-lg border border-border">
                            <Table data-testid="forensics-long-tx-table">
                              <TableHeader>
                                <TableRow className="bg-muted/20">
                                  <TableHead>{t("locks.columns.trxId")}</TableHead>
                                  <TableHead>
                                    {t("locks.columns.sessionId")}
                                  </TableHead>
                                  <TableHead className="text-right">
                                    {t("locks.columns.duration")}
                                  </TableHead>
                                  <TableHead>{t("locks.columns.state")}</TableHead>
                                  <TableHead>
                                    {t("locks.columns.sqlDigest")}
                                  </TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {latest.snapshot.longTransactions.map(
                                  (tx, idx) => (
                                    <TableRow
                                      key={`${tx.trxId}-${tx.sessionId}-${idx}`}
                                    >
                                      <TableCell className="font-mono text-xs">
                                        {tx.trxId}
                                      </TableCell>
                                      <TableCell className="font-mono text-xs">
                                        {tx.sessionId}
                                      </TableCell>
                                      <TableCell className="text-right font-mono text-xs tabular-nums">
                                        {formatSecShort(tx.ageSec)}
                                      </TableCell>
                                      <TableCell className="text-xs">
                                        {tx.state || "—"}
                                      </TableCell>
                                      <TableCell className="max-w-md font-mono text-[11px] break-all">
                                        {tx.sqlDigestText || "—"}
                                      </TableCell>
                                    </TableRow>
                                  ),
                                )}
                              </TableBody>
                            </Table>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Scene 2: Write Storm */}
              {activeSceneTab === "writeStorm" ? (
                <div
                  role="tabpanel"
                  data-testid="forensics-scene-panel-writeStorm"
                  className="space-y-2.5"
                >
                  {latest.snapshot.writeStormTables.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {t("writeStorm.empty")}
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-border">
                      <Table data-testid="forensics-write-storm-table">
                        <TableHeader>
                          <TableRow className="bg-muted/20">
                            <TableHead>{t("writeStorm.columns.table")}</TableHead>
                            <TableHead>
                              {t("writeStorm.columns.dominantOp")}
                            </TableHead>
                            <TableHead className="text-right">
                              {t("writeStorm.columns.rowsAffected")}
                            </TableHead>
                            <TableHead className="text-right">
                              {t("writeStorm.columns.writeShare")}
                            </TableHead>
                            <TableHead>
                              {t("writeStorm.columns.surgeRatio")}
                            </TableHead>
                            <TableHead>{t("writeStorm.columns.action")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {latest.snapshot.writeStormTables.map((tbl) => {
                            const highSurge =
                              tbl.surgeRatio !== null && tbl.surgeRatio >= 2;
                            return (
                              <TableRow key={tbl.tableKey}>
                                <TableCell className="font-mono text-xs font-medium">
                                  <span className="inline-flex items-center gap-1.5">
                                    {highSurge ? (
                                      <Flame
                                        className="size-3.5 text-destructive"
                                        aria-hidden
                                      />
                                    ) : null}
                                    {tbl.tableKey}
                                  </span>
                                </TableCell>
                                <TableCell>
                                  <Badge
                                    variant="outline"
                                    className="font-mono text-[10px] uppercase"
                                  >
                                    {tbl.dominantOp}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                  {tbl.rowsAffected.toLocaleString()}
                                </TableCell>
                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                  {tbl.writeSharePct.toFixed(1)}%
                                </TableCell>
                                <TableCell>
                                  {tbl.surgeRatio !== null ? (
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        "font-mono text-[11px] tabular-nums",
                                        highSurge
                                          ? "border-destructive/50 bg-destructive/15 font-semibold text-destructive"
                                          : "border-border bg-muted text-muted-foreground",
                                      )}
                                    >
                                      {tbl.surgeRatio.toFixed(1)}×
                                    </Badge>
                                  ) : (
                                    "—"
                                  )}
                                </TableCell>
                                <TableCell>
                                  {databaseDiagnosticsResourceId ? (
                                    <Link
                                      href={`/databases/${databaseDiagnosticsResourceId}/diagnostics?tab=workload&table=${encodeURIComponent(tbl.tableKey)}`}
                                      data-testid={`forensics-write-storm-link-${tbl.tableKey}`}
                                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                    >
                                      {t("writeStorm.inspectTable")}
                                      <ArrowUpRight className="size-3" aria-hidden />
                                    </Link>
                                  ) : (
                                    "—"
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Scene 3: Replication & Sessions */}
              {activeSceneTab === "replication" ? (
                <div
                  role="tabpanel"
                  data-testid="forensics-scene-panel-replication"
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <h5 className="text-xs font-semibold text-foreground">
                      {t("replication.title")}
                    </h5>
                    {!latest.snapshot.replication ? (
                      <p className="text-xs text-muted-foreground">
                        {t("replication.noReplication")}
                      </p>
                    ) : (
                      <dl className="grid gap-2.5 text-xs sm:grid-cols-3 lg:grid-cols-5">
                        <div className="rounded-lg border border-border bg-background p-2.5">
                          <dt className="text-[11px] text-muted-foreground">
                            {t("replication.role")}
                          </dt>
                          <dd className="mt-0.5 font-mono font-semibold text-foreground">
                            {latest.snapshot.replication.role || "—"}
                          </dd>
                        </div>
                        <div className="rounded-lg border border-border bg-background p-2.5">
                          <dt className="text-[11px] text-muted-foreground">
                            {t("replication.status")}
                          </dt>
                          <dd className="mt-0.5 font-mono font-semibold text-foreground">
                            {latest.snapshot.replication.status || "—"}
                          </dd>
                        </div>
                        <div className="rounded-lg border border-border bg-background p-2.5">
                          <dt className="text-[11px] text-muted-foreground">
                            {t("replication.maxLag")}
                          </dt>
                          <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                            {formatMsShort(latest.snapshot.replication.maxLagMs)}
                          </dd>
                        </div>
                        {latest.snapshot.replication.pgInactiveSlotCount !==
                        null ? (
                          <div className="rounded-lg border border-border bg-background p-2.5">
                            <dt className="text-[11px] text-muted-foreground">
                              {t("replication.pgInactiveSlots")}
                            </dt>
                            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                              {latest.snapshot.replication.pgInactiveSlotCount}
                            </dd>
                          </div>
                        ) : null}
                        {latest.snapshot.replication.pgMaxXidFreezeRatioPct !==
                        null ? (
                          <div className="rounded-lg border border-border bg-background p-2.5">
                            <dt className="text-[11px] text-muted-foreground">
                              {t("replication.pgXidFreeze")}
                            </dt>
                            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                              {latest.snapshot.replication.pgMaxXidFreezeRatioPct.toFixed(
                                1,
                              )}
                              %
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                    )}
                  </div>

                  <div className="space-y-2">
                    <h5 className="text-xs font-semibold text-foreground">
                      {t("replication.sessionStatesTitle")}
                    </h5>
                    {data.wholeInstanceRedacted ? (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Shield className="size-3.5 shrink-0" aria-hidden />
                        {t("replication.sessionStatesRedacted")}
                      </p>
                    ) : latest.snapshot.sessionStates.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t("replication.noSessionStates")}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {latest.snapshot.sessionStates.map((st, idx) => (
                          <div
                            key={`${st.state}-${idx}`}
                            className="inline-flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                          >
                            <span className="text-foreground">
                              {st.state || "—"}
                            </span>
                            <Badge
                              variant="secondary"
                              className="font-mono text-[11px] tabular-nums"
                            >
                              {st.count}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : null}

              {/* Scene 4: Correlated 24h Changes */}
              {activeSceneTab === "changes" ? (
                <div
                  role="tabpanel"
                  data-testid="forensics-scene-panel-changes"
                  className="space-y-2"
                >
                  {latest.snapshot.correlatedChanges.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {t("changes.empty")}
                    </p>
                  ) : (
                    <ul
                      data-testid="forensics-correlated-changes-list"
                      className="divide-y divide-border rounded-lg border border-border bg-background"
                    >
                      {latest.snapshot.correlatedChanges.map((ch) => {
                        const changeHref = normalizeSafeInternalPath(ch.href);
                        return (
                        <li
                          key={`${ch.kind}-${ch.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <GitBranch
                              className="size-3.5 shrink-0 text-primary"
                              aria-hidden
                            />
                            <Badge variant="outline" className="text-[10px] uppercase">
                              {ch.kind}
                            </Badge>
                            <span className="font-mono font-semibold text-foreground">
                              {ch.key}
                            </span>
                            <span className="truncate text-foreground">
                              {ch.title}
                            </span>
                            <Badge variant="secondary" className="text-[10px]">
                              {ch.status}
                            </Badge>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {formatDateTime(ch.occurredAt, locale)}
                            </span>
                          </div>
                          {changeHref ? (
                            <Link
                              href={changeHref}
                              data-testid={`forensics-change-link-${ch.kind}-${ch.id}`}
                              className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
                            >
                              {t("changes.openLink")}
                              <ArrowUpRight className="size-3" aria-hidden />
                            </Link>
                          ) : null}
                        </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
    </DetailPanel>
  );
}
