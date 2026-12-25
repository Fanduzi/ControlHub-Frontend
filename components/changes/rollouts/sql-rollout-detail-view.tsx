"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useParams } from "react-router";
import { useLocale, useTranslations } from "use-intl";

import NotFound from "@/app/not-found";
import { PageHeader } from "@/components/blocks/page-header";
import {
  ChangeRiskBadge,
  ChangeStatusBadge,
  ChangeTypeBadge,
} from "@/components/changes/change-badges";
import { SqlPrecheckRiskBadge } from "@/components/changes/change-sql-precheck-views";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { useInvalidatePendingApprovals } from "@/components/providers/pending-approvals-provider";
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
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { getRolloutStagePreflight } from "@/services/change-preflight";
import { getChange } from "@/services/changes";
import {
  approveSQLRolloutStage,
  cancelSQLRollout,
  compileSQLRolloutStage,
  executeSQLRolloutStage,
  getSQLRollout,
  pauseSQLRollout,
  resumeSQLRollout,
  submitSQLRolloutStage,
} from "@/services/v110-gitops-rollouts";
import type { ChangeRequest, ChangeRequestStatus, ChangeRiskLevel } from "@/types/change";
import type {
  ChangePreflightStatus,
  RolloutStagePreflightSummary,
} from "@/types/change-preflight";
import type {
  SQLRolloutRun,
  SQLRolloutStageView,
} from "@/types/v110-gitops-rollouts";

const ROLLOUT_PREFLIGHT_PILL_STYLE: Record<ChangePreflightStatus, string> = {
  green:
    "border-emerald-500/45 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
  yellow:
    "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-200",
  red: "border-rose-500/50 bg-rose-500/15 text-rose-800 dark:text-rose-200",
  gray: "border-border bg-muted/60 text-muted-foreground",
};

const ACTIVE_EXEC_STATUSES = new Set([
  "queued",
  "running",
  "paused",
  "awaiting_cutover",
]);

function stageStateKey(runId: number, stage: SQLRolloutStageView): string {
  return `${runId}:${stage.stageOrdinal}:${stage.stagePlansDigestSha256 ?? ""}`;
}

export function SqlRolloutDetailView() {
  const t = useTranslations("sqlRollouts");
  const tPreflight = useTranslations("changePreflight");
  const tChanges = useTranslations("changes");
  const tSqlModes = useTranslations("sqlExecution.modes");
  const tSqlStatuses = useTranslations("sqlExecution.statuses");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const { id = "" } = useParams<{ id: string }>();
  const session = useOperatorSession();
  const invalidatePendingApprovals = useInvalidatePendingApprovals();

  const isPositiveInt = /^[1-9]\d*$/.test(id);
  const rolloutId = isPositiveInt ? Number(id) : NaN;
  const validId = isPositiveInt && Number.isSafeInteger(rolloutId);

  const role = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = role === "admin" || role === "editor";
  const isAdmin = role === "admin";
  const currentUserId = session.identity?.userId;

  const [run, setRun] = useState<SQLRolloutRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [childChangesById, setChildChangesById] = useState<
    Record<number, ChangeRequest>
  >({});

  const [pauseReason, setPauseReason] = useState("");
  const [ackCriticalByKey, setAckCriticalByKey] = useState<
    Record<string, boolean>
  >({});
  const [approveCommentByKey, setApproveCommentByKey] = useState<
    Record<string, string>
  >({});
  const [totpByKey, setTotpByKey] = useState<Record<string, string>>({});
  const [confirmCanaryByKey, setConfirmCanaryByKey] = useState<
    Record<string, boolean>
  >({});
  const [freezeOverrideByKey, setFreezeOverrideByKey] = useState<
    Record<string, boolean>
  >({});
  const [freezeReasonByKey, setFreezeReasonByKey] = useState<
    Record<string, string>
  >({});
  const [stagePreflightByKey, setStagePreflightByKey] = useState<
    Record<string, RolloutStagePreflightSummary>
  >({});
  const [stagePreflightLoadingByKey, setStagePreflightLoadingByKey] = useState<
    Record<string, boolean>
  >({});
  const [stagePreflightErrorByKey, setStagePreflightErrorByKey] = useState<
    Record<string, string | null>
  >({});
  const [stagePreflightExpandedByKey, setStagePreflightExpandedByKey] =
    useState<Record<string, boolean>>({});

  const mountedRef = useRef(true);
  const loadAttemptRef = useRef(0);
  const actionCycleRef = useRef(0);
  const mutationInFlightRef = useRef(false);
  const runEpochRef = useRef(0);
  const stagePreflightReqGenRef = useRef<Record<string, number>>({});
  const stagePreflightAbortRef = useRef<Record<string, AbortController>>({});

  const abortAllStagePreflights = useCallback(() => {
    for (const controller of Object.values(stagePreflightAbortRef.current)) {
      controller.abort();
    }
    stagePreflightAbortRef.current = {};
    stagePreflightReqGenRef.current = {};
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      mutationInFlightRef.current = false;
      loadAttemptRef.current += 1;
      actionCycleRef.current += 1;
      runEpochRef.current += 1;
      abortAllStagePreflights();
    };
  }, [abortAllStagePreflights]);

  // Reset all run-scoped state immediately when navigating to a different rollout ID.
  useEffect(() => {
    loadAttemptRef.current += 1;
    actionCycleRef.current += 1;
    runEpochRef.current += 1;
    mutationInFlightRef.current = false;
    abortAllStagePreflights();
    setRun(null);
    setNotFound(false);
    setError(null);
    setFeedback(null);
    setBusyAction(null);
    setPauseReason("");
    setAckCriticalByKey({});
    setApproveCommentByKey({});
    setTotpByKey({});
    setConfirmCanaryByKey({});
    setFreezeOverrideByKey({});
    setFreezeReasonByKey({});
    setStagePreflightByKey({});
    setStagePreflightLoadingByKey({});
    setStagePreflightErrorByKey({});
    setStagePreflightExpandedByKey({});
  }, [rolloutId, abortAllStagePreflights]);

  const fetchRun = useCallback(async () => {
    if (!validId) return;
    const attempt = ++loadAttemptRef.current;
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const detail = await getSQLRollout(rolloutId);
      if (!mountedRef.current || attempt !== loadAttemptRef.current) return;
      setRun(detail);
    } catch (err: unknown) {
      if (!mountedRef.current || attempt !== loadAttemptRef.current) return;
      if (
        err instanceof ApiError &&
        (err.status === 404 || err.code === "sql_rollout_run_not_found")
      ) {
        setNotFound(true);
      } else {
        setError(
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : tErrors("unavailable"),
        );
      }
    } finally {
      if (mountedRef.current && attempt === loadAttemptRef.current) {
        setLoading(false);
      }
    }
  }, [rolloutId, tErrors, validId]);

  useEffect(() => {
    void fetchRun();
  }, [fetchRun]);

  // Poll every 3 seconds while any target execution is actively progressing.
  const hasAnyActiveTarget = useMemo(
    () =>
      Boolean(
        run?.stages?.some((stage) =>
          stage.targets.some(
            (tg) =>
              tg.executionStatus !== undefined &&
              ACTIVE_EXEC_STATUSES.has(tg.executionStatus),
          ),
        ),
      ),
    [run],
  );

  useEffect(() => {
    if (!validId || !hasAnyActiveTarget) return;
    let cancelled = false;
    let timerId: number | null = null;
    const schedule = () => {
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        const hidden =
          typeof document !== "undefined" &&
          document.visibilityState === "hidden";
        if (hidden || mutationInFlightRef.current) {
          if (!cancelled) schedule();
          return;
        }
        const pollGen = ++loadAttemptRef.current;
        try {
          const fresh = await getSQLRollout(rolloutId);
          if (
            !cancelled &&
            mountedRef.current &&
            !mutationInFlightRef.current &&
            pollGen === loadAttemptRef.current
          ) {
            setRun((prev) =>
              prev &&
              prev.id === fresh.id &&
              typeof prev.version === "number" &&
              typeof fresh.version === "number" &&
              fresh.version < prev.version
                ? prev
                : fresh,
            );
          }
        } catch {
          // Keep polling quietly on transient errors.
        }
        if (!cancelled) schedule();
      }, 3000);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [validId, hasAnyActiveTarget, rolloutId]);

  // Fetch child change precheck context for pending-approval stage targets so
  // reviewers see risk levels & critical findings before approving a stage.
  const pendingApprovalChildIdsKey = useMemo(() => {
    if (!run?.stages) return "";
    const ids: number[] = [];
    for (const stage of run.stages) {
      if (
        stage.allCompiled &&
        !stage.allApproved &&
        stage.targets.some((tg) => tg.changeStatus === "pending_approval")
      ) {
        for (const tg of stage.targets) {
          if (tg.changeRequestId > 0) ids.push(tg.changeRequestId);
        }
      }
    }
    return [...new Set(ids)].sort((a, b) => a - b).join(",");
  }, [run]);

  useEffect(() => {
    if (!pendingApprovalChildIdsKey) return;
    const ids = pendingApprovalChildIdsKey
      .split(",")
      .map((s) => Number(s))
      .filter((n) => Number.isSafeInteger(n) && n > 0);
    if (ids.length === 0) return;
    const controller = new AbortController();
    void Promise.all(
      ids.map((cid) => getChange(cid, { signal: controller.signal }).catch(() => null)),
    ).then((results) => {
      if (controller.signal.aborted || !mountedRef.current) return;
      const next: Record<number, ChangeRequest> = {};
      for (const item of results) {
        if (item) next[item.id] = item;
      }
      setChildChangesById((prev) => ({ ...prev, ...next }));
    });
    return () => controller.abort();
  }, [pendingApprovalChildIdsKey]);

  if (!validId || notFound) {
    return <NotFound />;
  }

  async function runAction(
    actionKey: string,
    fn: () => Promise<SQLRolloutRun>,
    successMsg?: string,
  ) {
    if (busyAction !== null) return;
    const cycle = ++actionCycleRef.current;
    // Suspend polling and supersede any in-flight GET so it cannot overwrite the mutation outcome.
    mutationInFlightRef.current = true;
    const mutationToken = ++loadAttemptRef.current;
    setBusyAction(actionKey);
    setError(null);
    setFeedback(null);
    try {
      const updated = await fn();
      if (
        !mountedRef.current ||
        cycle !== actionCycleRef.current ||
        mutationToken !== loadAttemptRef.current
      ) {
        return;
      }
      setRun(updated);
      invalidatePendingApprovals();
      if (successMsg) setFeedback(successMsg);
    } catch (err: unknown) {
      if (!mountedRef.current || cycle !== actionCycleRef.current) return;
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (cycle === actionCycleRef.current) {
        mutationInFlightRef.current = false;
        if (mountedRef.current) {
          setBusyAction(null);
        }
      }
    }
  }

  async function handleExecuteNext(stage: SQLRolloutStageView) {
    if (!run || !stage.stagePlansDigestSha256 || busyAction !== null) return;
    const key = stageStateKey(run.id, stage);
    const cycle = ++actionCycleRef.current;
    mutationInFlightRef.current = true;
    const mutationToken = ++loadAttemptRef.current;
    setBusyAction(`execute-${stage.stageOrdinal}`);
    setError(null);
    setFeedback(null);
    try {
      const totp = (totpByKey[key] ?? "").trim();
      const response = await executeSQLRolloutStage(run.id, stage.stageOrdinal, {
        expectedStagePlansDigestSha256: stage.stagePlansDigestSha256,
        ...(totp ? { totpCode: totp } : {}),
        ...(stage.awaitingCanaryConfirm
          ? { confirmCanary: Boolean(confirmCanaryByKey[key]) }
          : {}),
        ...(isAdmin && freezeOverrideByKey[key]
          ? {
              freezeOverride: true,
              freezeOverrideReason:
                (freezeReasonByKey[key] ?? "").trim() || undefined,
            }
          : {}),
      });
      if (
        !mountedRef.current ||
        cycle !== actionCycleRef.current ||
        mutationToken !== loadAttemptRef.current
      ) {
        return;
      }
      setRun(response.rolloutRun);
      invalidatePendingApprovals();
      setTotpByKey((prev) => ({ ...prev, [key]: "" }));
      setConfirmCanaryByKey((prev) => ({ ...prev, [key]: false }));
      setFreezeOverrideByKey((prev) => ({ ...prev, [key]: false }));
      setFreezeReasonByKey((prev) => ({ ...prev, [key]: "" }));
      setFeedback(
        t("stageExecuted", {
          ordinal: response.stageOrdinal,
          targetOrdinal: response.targetOrdinal,
        }),
      );
    } catch (err: unknown) {
      if (!mountedRef.current || cycle !== actionCycleRef.current) return;
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (cycle === actionCycleRef.current) {
        mutationInFlightRef.current = false;
        if (mountedRef.current) {
          setBusyAction(null);
        }
      }
    }
  }

  const isTerminal =
    run?.status === "completed" ||
    run?.status === "failed" ||
    run?.status === "cancelled";

  const stages = run?.stages ?? [];
  const isCreatorSelf = Boolean(
    run && currentUserId !== undefined && run.createdByUserId === currentUserId,
  );
  const authorshipUnverified = Boolean(
    run && isAdmin && currentUserId === undefined,
  );
  const canAdminApproveStage =
    isAdmin && !isCreatorSelf && !authorshipUnverified;

  const localizeMode = (mode: string) =>
    tSqlModes.has(mode) ? tSqlModes(mode) : mode;
  const localizeExecStatus = (status: string) =>
    tSqlStatuses.has(status) ? tSqlStatuses(status) : status;
  const localizeRunStatus = (status: string) => {
    const key = `status.${status}`;
    return t.has(key) ? t(key) : status;
  };
  const validChangeStatuses = new Set<string>([
    "draft",
    "pending_approval",
    "approved",
    "executing",
    "completed",
    "failed",
    "rolled_back",
    "rejected",
    "cancelled",
  ]);
  const validRiskLevels = new Set<string>(["low", "medium", "high", "critical"]);

  async function handleCopyRolloutLink() {
    if (typeof window === "undefined" || !run) return;
    const ok = await copyToClipboard(
      `${window.location.origin}/changes/rollouts/${run.id}`,
    );
    if (!ok) return;
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2500);
  }

  async function handleRunStagePreflight(stage: SQLRolloutStageView) {
    if (!run) return;
    const stageKey = stageStateKey(run.id, stage);
    if (stagePreflightLoadingByKey[stageKey]) return;

    const targetRunId = run.id;
    const epoch = runEpochRef.current;
    stagePreflightAbortRef.current[stageKey]?.abort();
    const controller = new AbortController();
    stagePreflightAbortRef.current[stageKey] = controller;
    const reqGen = (stagePreflightReqGenRef.current[stageKey] ?? 0) + 1;
    stagePreflightReqGenRef.current[stageKey] = reqGen;

    setStagePreflightLoadingByKey((prev) => ({
      ...prev,
      [stageKey]: true,
    }));
    setStagePreflightErrorByKey((prev) => ({
      ...prev,
      [stageKey]: null,
    }));
    try {
      const summary = await getRolloutStagePreflight(
        targetRunId,
        stage.stageOrdinal,
        { signal: controller.signal },
      );
      if (
        !mountedRef.current ||
        epoch !== runEpochRef.current ||
        stagePreflightReqGenRef.current[stageKey] !== reqGen ||
        controller.signal.aborted
      ) {
        return;
      }
      setStagePreflightByKey((prev) => ({
        ...prev,
        [stageKey]: summary,
      }));
      setStagePreflightExpandedByKey((prev) => ({
        ...prev,
        [stageKey]:
          summary.verdict === "red" ||
          summary.verdict === "yellow" ||
          summary.timedOut,
      }));
    } catch (err: unknown) {
      if (
        !mountedRef.current ||
        epoch !== runEpochRef.current ||
        stagePreflightReqGenRef.current[stageKey] !== reqGen ||
        controller.signal.aborted
      ) {
        return;
      }
      setStagePreflightErrorByKey((prev) => ({
        ...prev,
        [stageKey]:
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : tErrors("unavailable"),
      }));
    } finally {
      if (
        mountedRef.current &&
        epoch === runEpochRef.current &&
        stagePreflightReqGenRef.current[stageKey] === reqGen
      ) {
        setStagePreflightLoadingByKey((prev) => ({
          ...prev,
          [stageKey]: false,
        }));
      }
    }
  }

  return (
    <div className="space-y-6" data-testid="sql-rollout-detail">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/changes/rollouts"
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {t("detailBack")}
        </Link>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || busyAction !== null}
          onClick={() => void fetchRun()}
        >
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
          {t("refresh")}
        </Button>
      </div>

      {loading && !run ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-card">
          <Loader2
            className="size-5 animate-spin text-muted-foreground"
            aria-hidden
          />
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          data-testid="rollout-detail-error"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          data-testid="rollout-detail-feedback"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          {feedback}
        </div>
      ) : null}

      {run ? (
        <>
          <PageHeader
            eyebrow={`${run.runKey} · ${tChanges(`types.${run.changeType}`)}`}
            title={run.title}
            description={run.description || undefined}
          />

          {run.status === "failed" ? (
            <div
              role="alert"
              data-testid="rollout-failstop-banner"
              className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
            >
              <ShieldAlert className="size-4 shrink-0" aria-hidden />
              <span>{t("failStopBanner")}</span>
            </div>
          ) : null}

          {run.status === "paused" ? (
            <div
              role="status"
              data-testid="rollout-paused-banner"
              className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
            >
              <AlertTriangle className="size-4 shrink-0" aria-hidden />
              <span>
                {t("pausedBanner", { reason: run.pausedReason || "—" })}
              </span>
            </div>
          ) : null}

          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={run.status === "failed" ? "destructive" : "secondary"}
                  data-testid="rollout-detail-status"
                >
                  {localizeRunStatus(run.status)}
                </Badge>
                {validRiskLevels.has(run.riskLevel) ? (
                  <ChangeRiskBadge riskLevel={run.riskLevel as ChangeRiskLevel} />
                ) : null}
                <ChangeTypeBadge changeType={run.changeType} />
                <Badge variant="outline">
                  {run.sourceKind === "gitops_pr"
                    ? t("sourceGitops")
                    : t("sourceManual")}
                </Badge>
                {hasAnyActiveTarget ? (
                  <Badge variant="secondary" className="text-[10px]">
                    {t("pollingActive")}
                  </Badge>
                ) : null}
                <span className="font-mono text-xs text-muted-foreground">
                  SHA: {run.sqlSha256.slice(0, 16)}…
                </span>
              </div>
              {canMutate && !isTerminal ? (
                <div className="flex flex-wrap items-center gap-2">
                  {run.status !== "paused" ? (
                    <>
                      <Input
                        value={pauseReason}
                        onChange={(e) => setPauseReason(e.target.value)}
                        placeholder={t("pauseReasonPlaceholder")}
                        className="h-8 w-44 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid="rollout-pause-button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void runAction("pause", () =>
                            pauseSQLRollout(
                              run.id,
                              pauseReason.trim() || undefined,
                            ),
                          )
                        }
                      >
                        <PauseCircle className="mr-1 size-3.5" aria-hidden />
                        {t("pauseButton")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="rollout-resume-button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction("resume", () => resumeSQLRollout(run.id))
                      }
                    >
                      <Play className="mr-1 size-3.5" aria-hidden />
                      {t("resumeButton")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    data-testid="rollout-cancel-button"
                    disabled={busyAction !== null}
                    onClick={() => setCancelConfirmOpen(true)}
                  >
                    <XCircle className="mr-1 size-3.5" aria-hidden />
                    {t("cancelButton")}
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                <span className="font-medium text-foreground">
                  {t("requesterLabel")}:{" "}
                </span>
                {run.createdByDisplayName || `#${run.createdByUserId}`}
              </span>
              {run.pipelineName ? (
                <span>
                  <span className="font-medium text-foreground">
                    {t("pipelineLabel")}:{" "}
                  </span>
                  {run.pipelineName}
                </span>
              ) : null}
              {run.owningTeamName ? (
                <span>
                  <span className="font-medium text-foreground">
                    {t("owningTeamLabel")}:{" "}
                  </span>
                  {run.owningTeamName}
                </span>
              ) : null}
              {run.gitRepo ? (
                <span className="inline-flex items-center gap-1 font-mono">
                  <GitBranch className="size-3" aria-hidden />
                  {run.gitRepo}
                  {run.gitBranch ? ` (${run.gitBranch})` : ""}
                  {run.gitCommitSha ? `@${run.gitCommitSha.slice(0, 10)}` : ""}
                  {run.gitFilePath ? ` · ${run.gitFilePath}` : ""}
                  {run.gitPrUrl ? (
                    <a
                      href={run.gitPrUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-1 inline-flex items-center gap-0.5 font-sans text-primary hover:underline"
                    >
                      PR #{run.gitPrNumber ?? ""}
                      <ExternalLink className="size-3" aria-hidden />
                    </a>
                  ) : null}
                </span>
              ) : null}
            </div>

            {run.rollbackPlan ? (
              <div
                data-testid="rollout-rollback-plan"
                className="space-y-1 rounded-md border border-border bg-muted/20 p-3 text-xs"
              >
                <p className="font-semibold text-foreground">
                  {t("rollbackPlanLabel")}
                </p>
                <p className="whitespace-pre-wrap font-mono text-muted-foreground">
                  {run.rollbackPlan}
                </p>
              </div>
            ) : null}

            {run.sqlText ? (
              <pre className="max-h-44 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
                <code>{run.sqlText}</code>
              </pre>
            ) : null}
          </div>

          <div className="space-y-4" data-testid="rollout-stages-stepper">
            {stages.map((stage) => {
              const key = stageStateKey(run.id, stage);
              const canOperateStage =
                canMutate && !isTerminal && run.status !== "paused";
              const priorStagesSucceeded = stages
                .filter((s) => s.stageOrdinal < stage.stageOrdinal)
                .every((s) => s.allSucceeded);
              const hasActiveExecution = stage.targets.some(
                (tg) =>
                  tg.executionStatus !== undefined &&
                  ACTIVE_EXEC_STATUSES.has(tg.executionStatus),
              );
              const hasDraftTargets = stage.targets.some(
                (tg) => tg.changeStatus === "draft",
              );
              const allTargetsPendingApproval =
                stage.targets.length > 0 &&
                stage.targets.every(
                  (tg) => tg.changeStatus === "pending_approval",
                );
              const hasApprovedPendingTarget = stage.targets.some(
                (tg) =>
                  tg.changeStatus === "approved" &&
                  tg.executionStatus !== "succeeded",
              );

              const totpValue = totpByKey[key] ?? "";
              const canaryChecked = Boolean(confirmCanaryByKey[key]);
              const canCompile =
                canOperateStage && busyAction === null && hasDraftTargets;
              const canSubmit =
                canOperateStage &&
                busyAction === null &&
                stage.allCompiled &&
                !stage.allApproved &&
                hasDraftTargets;
              const stagePrechecks = stage.targets
                .map((tg) => childChangesById[tg.changeRequestId]?.latestSqlPrecheck ?? null)
                .filter((p): p is NonNullable<typeof p> => p !== null);
              const stageHasCriticalFindings =
                stagePrechecks.some((p) => p.hasCriticalFindings) ||
                (stagePrechecks.length === 0 && run.riskLevel === "critical");
              const totalStageFindings = stagePrechecks.reduce(
                (acc, p) => acc + p.findingCount,
                0,
              );
              const stageHasMixedChildStates =
                !stage.allSucceeded &&
                !hasDraftTargets &&
                !allTargetsPendingApproval &&
                !stage.allApproved;
              const canApprove =
                canOperateStage &&
                canAdminApproveStage &&
                busyAction === null &&
                stage.allCompiled &&
                !stage.allApproved &&
                Boolean(stage.stagePlansDigestSha256) &&
                allTargetsPendingApproval &&
                (!stageHasCriticalFindings || Boolean(ackCriticalByKey[key]));
              const executeBlockedReason = !priorStagesSucceeded
                ? t("executeDisabledPriorStages")
                : hasActiveExecution
                  ? t("executeDisabledActiveExecution")
                  : stage.awaitingCanaryConfirm && !canaryChecked
                    ? t("executeDisabledCanary")
                    : stage.touchesProduction && totpValue.trim().length < 6
                      ? t("executeDisabledTotp")
                      : null;
              const executeDisabled =
                !canOperateStage ||
                busyAction !== null ||
                !priorStagesSucceeded ||
                hasActiveExecution ||
                !stage.allApproved ||
                stage.allSucceeded ||
                !hasApprovedPendingTarget ||
                !stage.stagePlansDigestSha256 ||
                (stage.touchesProduction && totpValue.trim().length < 6) ||
                (stage.awaitingCanaryConfirm && !canaryChecked);

              const stagePreflightSummary = stagePreflightByKey[key] ?? null;
              const stagePreflightLoading = Boolean(
                stagePreflightLoadingByKey[key],
              );
              const stagePreflightError = stagePreflightErrorByKey[key] ?? null;
              const stagePreflightExpanded = Boolean(
                stagePreflightExpandedByKey[key],
              );
              const stagePreflightDisplayVerdict: ChangePreflightStatus | null =
                stagePreflightSummary
                  ? stagePreflightError
                    ? "gray"
                    : stagePreflightSummary.verdict
                  : null;

              return (
                <section
                  key={stage.stageOrdinal}
                  data-testid={`rollout-stage-${stage.stageOrdinal}`}
                  className="rounded-xl border border-border bg-card p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-foreground">
                        {t("stageHeader", {
                          ordinal: stage.stageOrdinal,
                          name: stage.stageName,
                        })}
                      </h2>
                      <Badge
                        variant={
                          stage.touchesProduction ? "destructive" : "outline"
                        }
                      >
                        {stage.touchesProduction
                          ? t("prodBadge")
                          : t("nonProdBadge")}
                      </Badge>
                      {stage.stageMode === "canary_then_rest" ? (
                        <Badge variant="secondary">{t("canaryBadge")}</Badge>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid={`rollout-stage-preflight-btn-${stage.stageOrdinal}`}
                        disabled={stagePreflightLoading}
                        onClick={() => void handleRunStagePreflight(stage)}
                      >
                        {stagePreflightLoading ? (
                          <Loader2
                            className="mr-1 size-3 animate-spin"
                            aria-hidden
                          />
                        ) : (
                          <ShieldCheck className="mr-1 size-3" aria-hidden />
                        )}
                        {stagePreflightLoading
                          ? tPreflight("rollout.checking")
                          : tPreflight("rollout.checkButton")}
                      </Button>
                      {stagePreflightSummary && stagePreflightDisplayVerdict ? (
                        <>
                          <Badge
                            variant="outline"
                            data-testid={`rollout-stage-preflight-badge-${stage.stageOrdinal}`}
                            data-verdict={stagePreflightDisplayVerdict}
                            className={
                              ROLLOUT_PREFLIGHT_PILL_STYLE[
                                stagePreflightDisplayVerdict
                              ]
                            }
                          >
                            {stagePreflightError
                              ? tPreflight("verdicts.gray")
                              : tPreflight("rollout.summaryBadge", {
                                  verdict: tPreflight(
                                    `verdicts.${stagePreflightSummary.verdict}`,
                                  ),
                                  blocks: stagePreflightSummary.hardBlockCount,
                                  warnings: stagePreflightSummary.warningCount,
                                  unknowns: stagePreflightSummary.unknownCount,
                                })}
                          </Badge>
                          {stagePreflightSummary.timedOut ? (
                            <Badge
                              variant="outline"
                              className="gap-1 border-amber-500/45 bg-amber-500/12 text-[10px] text-amber-800 dark:text-amber-200"
                            >
                              <Clock className="size-2.5" aria-hidden />
                              {tPreflight("timeoutBadge")}
                            </Badge>
                          ) : null}
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            data-testid={`rollout-stage-preflight-toggle-${stage.stageOrdinal}`}
                            onClick={() =>
                              setStagePreflightExpandedByKey((prev) => ({
                                ...prev,
                                [key]: !prev[key],
                              }))
                            }
                          >
                            {stagePreflightExpanded ? (
                              <>
                                {tPreflight("rollout.collapseDetails")}
                                <ChevronUp
                                  className="ml-0.5 size-3"
                                  aria-hidden
                                />
                              </>
                            ) : (
                              <>
                                {tPreflight("rollout.expandDetails")}
                                <ChevronDown
                                  className="ml-0.5 size-3"
                                  aria-hidden
                                />
                              </>
                            )}
                          </Button>
                        </>
                      ) : null}
                      {stage.stagePlansDigestSha256 ? (
                        <span
                          data-testid={`rollout-stage-digest-${stage.stageOrdinal}`}
                          className="font-mono text-xs text-muted-foreground"
                          title={stage.stagePlansDigestSha256}
                        >
                          {t("digestLabel")}:{" "}
                          {stage.stagePlansDigestSha256.slice(0, 16)}…
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {stagePreflightError ? (
                    <div
                      role="alert"
                      data-testid={`rollout-stage-preflight-error-${stage.stageOrdinal}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      <span>
                        {stagePreflightSummary
                          ? tPreflight("errors.refreshFailedStaleEvidence", {
                              error: stagePreflightError,
                              time: stagePreflightSummary.evaluatedAt
                                ? formatDateTime(
                                    stagePreflightSummary.evaluatedAt,
                                    locale,
                                  )
                                : "—",
                            })
                          : stagePreflightError}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid={`rollout-stage-preflight-retry-${stage.stageOrdinal}`}
                        disabled={stagePreflightLoading}
                        onClick={() => void handleRunStagePreflight(stage)}
                      >
                        {tPreflight("actions.retry")}
                      </Button>
                    </div>
                  ) : null}

                  {stagePreflightSummary && stagePreflightExpanded ? (
                    <div
                      data-testid={`rollout-stage-preflight-details-${stage.stageOrdinal}`}
                      className="overflow-x-auto rounded-lg border border-border bg-muted/15"
                    >
                      {stagePreflightSummary.evaluatedAt ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                          <span
                            data-testid={`rollout-stage-preflight-evaluated-at-${stage.stageOrdinal}`}
                          >
                            {tPreflight("evaluatedAt", {
                              time: formatDateTime(
                                stagePreflightSummary.evaluatedAt,
                                locale,
                              ),
                            })}
                          </span>
                          <span className="font-mono tabular-nums">
                            {tPreflight("counters.elapsedMs", {
                              ms: stagePreflightSummary.durationMs,
                            })}
                          </span>
                        </div>
                      ) : null}
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                          <tr>
                            <th className="px-3 py-1.5 font-medium">
                              {tPreflight("rollout.targetColumn")}
                            </th>
                            <th className="px-3 py-1.5 font-medium">
                              {tPreflight("rollout.verdictColumn")}
                            </th>
                            <th className="px-3 py-1.5 font-medium">
                              {tPreflight("rollout.issuesColumn")}
                            </th>
                            <th className="px-3 py-1.5 font-medium">
                              {tPreflight("rollout.topReasonsColumn")}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {stagePreflightSummary.targets.map((pt) => {
                            const detailCodes = pt.topDetailCodes ?? [];
                            return (
                              <tr
                                key={`${pt.changeRequestId}-${pt.targetOrdinal}`}
                                data-testid={`rollout-stage-preflight-target-${stage.stageOrdinal}-${pt.targetOrdinal}`}
                              >
                                <td className="px-3 py-1.5 font-mono">
                                  <Link
                                    href={`/changes/${pt.changeRequestId}`}
                                    className="text-primary hover:underline"
                                  >
                                    {pt.changeKey}
                                  </Link>{" "}
                                  ·{" "}
                                  {pt.targetDisplayName ||
                                    `#${pt.targetResourceId}`}
                                </td>
                                <td className="px-3 py-1.5">
                                  <Badge
                                    variant="outline"
                                    className={
                                      ROLLOUT_PREFLIGHT_PILL_STYLE[pt.verdict]
                                    }
                                  >
                                    {tPreflight(`verdicts.${pt.verdict}`)}
                                  </Badge>
                                </td>
                                <td className="px-3 py-1.5 tabular-nums text-muted-foreground">
                                  {tPreflight("counters.hardBlocks", {
                                    count: pt.hardBlockCount,
                                  })}{" "}
                                  ·{" "}
                                  {tPreflight("counters.warnings", {
                                    count: pt.warningCount,
                                  })}{" "}
                                  ·{" "}
                                  {tPreflight("counters.unknowns", {
                                    count: pt.unknownCount,
                                  })}
                                </td>
                                <td className="px-3 py-1.5 text-[11px] text-muted-foreground">
                                  {detailCodes.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {detailCodes.map((code) => {
                                        const codeKey = `detailCodes.${code}`;
                                        return (
                                          <Badge
                                            key={code}
                                            variant="outline"
                                            className="text-[10px] font-normal"
                                          >
                                            {tPreflight.has(codeKey)
                                              ? tPreflight(codeKey)
                                              : tPreflight(
                                                  "detailCodes.unknownFallback",
                                                )}
                                          </Badge>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : null}

                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">#</th>
                          <th className="px-3 py-2 font-medium">
                            {t("columns.target")}
                          </th>
                          <th className="px-3 py-2 font-medium">
                            {t("columns.mode")}
                          </th>
                          <th className="px-3 py-2 font-medium">
                            {t("columns.change")}
                          </th>
                          <th className="px-3 py-2 font-medium">
                            {t("columns.execution")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {stage.targets.map((target) => {
                          const childPrecheck =
                            childChangesById[target.changeRequestId]
                              ?.latestSqlPrecheck ?? null;
                          return (
                            <tr
                              key={target.id}
                              data-testid={`rollout-target-${stage.stageOrdinal}-${target.targetOrdinal}`}
                            >
                              <td className="px-3 py-2 font-mono">
                                {target.targetOrdinal}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                <span className="font-semibold text-foreground">
                                  {target.targetDisplayName ||
                                    `#${target.targetResourceId}`}
                                </span>{" "}
                                · {target.databaseName}
                                {target.schemaName ? `.${target.schemaName}` : ""}
                                {childPrecheck ? (
                                  <span className="ml-2 inline-flex items-center gap-1 font-sans">
                                    <SqlPrecheckRiskBadge
                                      riskLevel={childPrecheck.riskLevel}
                                    />
                                    <span className="text-[11px] text-muted-foreground">
                                      ({childPrecheck.findingCount})
                                    </span>
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 text-muted-foreground">
                                {localizeMode(target.executionMode)}
                              </td>
                              <td className="px-3 py-2">
                                <Link
                                  href={`/changes/${target.changeRequestId}`}
                                  className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
                                >
                                  {t("openChildChange", {
                                    key: target.changeKey,
                                  })}
                                  <ExternalLink className="size-3" aria-hidden />
                                </Link>{" "}
                                {validChangeStatuses.has(target.changeStatus) ? (
                                  <ChangeStatusBadge
                                    status={
                                      target.changeStatus as ChangeRequestStatus
                                    }
                                    className="ml-1"
                                  />
                                ) : (
                                  <Badge variant="outline" className="ml-1">
                                    {target.changeStatus}
                                  </Badge>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                {target.executionStatus ? (
                                  <Badge
                                    variant={
                                      target.executionStatus === "failed" ||
                                      target.executionStatus === "unknown"
                                        ? "destructive"
                                        : target.executionStatus === "succeeded"
                                          ? "secondary"
                                          : "outline"
                                    }
                                  >
                                    {localizeExecStatus(target.executionStatus)}
                                  </Badge>
                                ) : (
                                  "—"
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {canOperateStage && !stage.allSucceeded ? (
                    <div className="space-y-3 rounded-lg border border-border bg-background p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`rollout-stage-compile-${stage.stageOrdinal}`}
                          disabled={!canCompile}
                          onClick={() =>
                            void runAction(
                              `compile-${stage.stageOrdinal}`,
                              () =>
                                compileSQLRolloutStage(
                                  run.id,
                                  stage.stageOrdinal,
                                  {},
                                ),
                              t("stageCompiled", {
                                ordinal: stage.stageOrdinal,
                              }),
                            )
                          }
                        >
                          {busyAction === `compile-${stage.stageOrdinal}`
                            ? t("compiling")
                            : t("compileStage")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`rollout-stage-submit-${stage.stageOrdinal}`}
                          disabled={!canSubmit}
                          onClick={() =>
                            void runAction(
                              `submit-${stage.stageOrdinal}`,
                              () =>
                                submitSQLRolloutStage(
                                  run.id,
                                  stage.stageOrdinal,
                                ),
                              t("stageSubmitted", {
                                ordinal: stage.stageOrdinal,
                              }),
                            )
                          }
                        >
                          {busyAction === `submit-${stage.stageOrdinal}`
                            ? t("submitting")
                            : t("submitStage")}
                        </Button>
                      </div>

                      {stageHasMixedChildStates ? (
                        <div
                          role="status"
                          data-testid={`rollout-stage-mixed-state-${stage.stageOrdinal}`}
                          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
                        >
                          <AlertTriangle
                            className="mt-0.5 size-3.5 shrink-0"
                            aria-hidden
                          />
                          <span>{t("mixedChildStatesNotice")}</span>
                        </div>
                      ) : null}

                      {stage.allCompiled &&
                      !stage.allApproved &&
                      stage.stagePlansDigestSha256 &&
                      allTargetsPendingApproval ? (
                        <div className="space-y-2.5 border-t border-border pt-3">
                          {stagePrechecks.length > 0 ? (
                            <div
                              data-testid={`rollout-stage-precheck-summary-${stage.stageOrdinal}`}
                              className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/20 px-2.5 py-2 text-xs"
                            >
                              <span className="font-medium text-foreground">
                                {t("stagePrecheckSummary", {
                                  checked: stagePrechecks.length,
                                  total: stage.targets.length,
                                  findings: totalStageFindings,
                                })}
                              </span>
                            </div>
                          ) : null}

                          {canAdminApproveStage ? (
                            <>
                              {stageHasCriticalFindings ? (
                                <label
                                  data-testid={`rollout-stage-ack-critical-${stage.stageOrdinal}`}
                                  className="flex items-start gap-2 rounded-md border border-rose-500/45 bg-rose-500/10 px-2.5 py-2 text-xs font-medium text-rose-900 dark:text-rose-200"
                                >
                                  <input
                                    type="checkbox"
                                    checked={Boolean(ackCriticalByKey[key])}
                                    onChange={(e) =>
                                      setAckCriticalByKey((prev) => ({
                                        ...prev,
                                        [key]: e.target.checked,
                                      }))
                                    }
                                    className="mt-0.5 accent-primary"
                                  />
                                  <AlertOctagon
                                    className="mt-0.5 size-3.5 shrink-0"
                                    aria-hidden
                                  />
                                  <span>{t("ackCriticalLabel")}</span>
                                </label>
                              ) : null}
                              <div className="flex flex-wrap items-center gap-2">
                                <Input
                                  value={approveCommentByKey[key] ?? ""}
                                  onChange={(e) =>
                                    setApproveCommentByKey((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  placeholder={t("approvalCommentPlaceholder")}
                                  className="h-8 max-w-xs text-xs"
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  data-testid={`rollout-stage-approve-${stage.stageOrdinal}`}
                                  disabled={!canApprove}
                                  onClick={() =>
                                    void runAction(
                                      `approve-${stage.stageOrdinal}`,
                                      () =>
                                        approveSQLRolloutStage(
                                          run.id,
                                          stage.stageOrdinal,
                                          {
                                            expectedStagePlansDigestSha256:
                                              stage.stagePlansDigestSha256!,
                                            ...(stageHasCriticalFindings
                                              ? {
                                                  acknowledgeCriticalRisk:
                                                    Boolean(
                                                      ackCriticalByKey[key],
                                                    ),
                                                }
                                              : {}),
                                            ...(approveCommentByKey[key]?.trim()
                                              ? {
                                                  comment:
                                                    approveCommentByKey[
                                                      key
                                                    ].trim(),
                                                }
                                              : {}),
                                          },
                                        ),
                                      t("stageApproved", {
                                        ordinal: stage.stageOrdinal,
                                      }),
                                    )
                                  }
                                >
                                  {busyAction ===
                                  `approve-${stage.stageOrdinal}`
                                    ? t("approving")
                                    : t("approveStage")}
                                </Button>
                              </div>
                            </>
                          ) : (
                            <div
                              role="status"
                              data-testid={`rollout-stage-sod-notice-${stage.stageOrdinal}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
                            >
                              <span className="flex items-center gap-1.5">
                                <ShieldAlert
                                  className="size-3.5 shrink-0"
                                  aria-hidden
                                />
                                {isCreatorSelf
                                  ? t("sodSelfApproveNotice")
                                  : authorshipUnverified
                                    ? t("sodAuthorshipUnverifiedNotice")
                                    : t("adminOnlyApproveNotice")}
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                data-testid={`rollout-stage-copy-link-${stage.stageOrdinal}`}
                                onClick={() => void handleCopyRolloutLink()}
                              >
                                {copiedLink ? (
                                  <Check
                                    className="mr-1 size-3 text-emerald-600"
                                    aria-hidden
                                  />
                                ) : (
                                  <Copy className="mr-1 size-3" aria-hidden />
                                )}
                                {copiedLink
                                  ? t("copiedRolloutLink")
                                  : t("copyRolloutLink")}
                              </Button>
                            </div>
                          )}
                        </div>
                      ) : null}

                      {stage.allApproved ? (
                        <div className="space-y-2.5 border-t border-border pt-3">
                          {stage.awaitingCanaryConfirm ? (
                            <label className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                              <input
                                type="checkbox"
                                data-testid={`rollout-stage-canary-confirm-${stage.stageOrdinal}`}
                                checked={canaryChecked}
                                onChange={(e) =>
                                  setConfirmCanaryByKey((prev) => ({
                                    ...prev,
                                    [key]: e.target.checked,
                                  }))
                                }
                                className="mt-0.5 accent-primary"
                              />
                              <span>{t("confirmCanaryLabel")}</span>
                            </label>
                          ) : null}

                          {stage.touchesProduction ? (
                            <label className="block space-y-1 text-xs font-medium text-foreground">
                              <span>{t("totpLabel")}</span>
                              <Input
                                data-testid={`rollout-stage-totp-${stage.stageOrdinal}`}
                                inputMode="numeric"
                                maxLength={12}
                                value={totpValue}
                                onChange={(e) =>
                                  setTotpByKey((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                placeholder={t("totpPlaceholder")}
                                className="h-8 w-44 font-mono"
                              />
                            </label>
                          ) : null}

                          {isAdmin ? (
                            <div className="space-y-1.5">
                              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                <input
                                  type="checkbox"
                                  checked={Boolean(freezeOverrideByKey[key])}
                                  onChange={(e) =>
                                    setFreezeOverrideByKey((prev) => ({
                                      ...prev,
                                      [key]: e.target.checked,
                                    }))
                                  }
                                  className="accent-primary"
                                />
                                <span>{t("freezeOverrideLabel")}</span>
                              </label>
                              {freezeOverrideByKey[key] ? (
                                <Input
                                  value={freezeReasonByKey[key] ?? ""}
                                  onChange={(e) =>
                                    setFreezeReasonByKey((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  placeholder={t(
                                    "freezeOverrideReasonPlaceholder",
                                  )}
                                  className="h-8 max-w-sm text-xs"
                                />
                              ) : null}
                            </div>
                          ) : null}

                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              data-testid={`rollout-stage-execute-${stage.stageOrdinal}`}
                              disabled={executeDisabled}
                              title={executeBlockedReason ?? undefined}
                              onClick={() => void handleExecuteNext(stage)}
                            >
                              {busyAction === `execute-${stage.stageOrdinal}`
                                ? t("executing")
                                : t("executeNext")}
                            </Button>
                            {executeDisabled && executeBlockedReason ? (
                              <span className="text-xs text-muted-foreground">
                                {executeBlockedReason}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>

          <Dialog
            open={cancelConfirmOpen}
            onOpenChange={(open) => {
              if (!open && busyAction !== "cancel") setCancelConfirmOpen(false);
            }}
          >
            <DialogContent data-testid="rollout-cancel-confirm-dialog">
              <DialogHeader>
                <DialogTitle>{t("cancelConfirmTitle")}</DialogTitle>
                <DialogDescription>
                  {t("cancelConfirmDescription", { key: run.runKey })}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction === "cancel"}
                  onClick={() => setCancelConfirmOpen(false)}
                >
                  {t("cancel")}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  data-testid="rollout-cancel-confirm-submit"
                  disabled={busyAction !== null}
                  onClick={() => {
                    setCancelConfirmOpen(false);
                    void runAction("cancel", () => cancelSQLRollout(run.id));
                  }}
                >
                  {t("cancelButton")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}
