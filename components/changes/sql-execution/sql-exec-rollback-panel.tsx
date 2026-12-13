"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { AlertTriangle, History, RotateCcw, Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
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
import { ApiError } from "@/services/api-client";
import {
  requestChangeSQLFlashbackPlan,
  rollbackChangeSQLExecution,
} from "@/services/sql-execution";
import {
  isDmlExecutionMode,
  type ChangeSQLExecution,
  type SQLExecFlashbackPlanSummary,
  type SQLExecRollbackTelemetry,
} from "@/types/sql-execution";
import { SqlExecFlashbackPlanCard } from "./sql-exec-telemetry-views";

export type SqlExecRollbackPanelProps = {
  changeId: number;
  execution: ChangeSQLExecution;
  canMutate: boolean;
  stepUpRequired: boolean;
  onExecutionUpdated: (execution: ChangeSQLExecution, feedback: string) => void;
  onAmbiguousCommit?: () => void;
  onFlashbackPollingChange?: (polling: boolean) => void;
};

type SubmitErrorState = {
  message: string;
  code?: string;
};

type PendingPreviewState = {
  status: "queued" | "running";
  baselinePlanSha256: string | null;
  baselineGeneratedAtUtc: string | null;
  baselineWouldRefuse: boolean | null;
};

type LocalReadyPlanState = {
  plan: SQLExecFlashbackPlanSummary;
  baselineCoordsSha: string | null;
  baselineCoordsGenAt: string | null;
};

export function SqlExecRollbackPanel({
  changeId,
  execution,
  canMutate,
  stepUpRequired,
  onExecutionUpdated,
  onAmbiguousCommit,
  onFlashbackPollingChange,
}: SqlExecRollbackPanelProps) {
  const t = useTranslations("sqlExecution.rollback");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const coords = execution.recoveryCoords ?? null;
  const isSettledEligible =
    execution.status === "succeeded" ||
    execution.status === "failed" ||
    execution.status === "cancelled";

  const hasPgLocalRollback =
    execution.engine === "postgresql" &&
    execution.executionMode === "dml_batched" &&
    coords?.pgRollbackSchema === "_controlhub_rollback" &&
    Boolean(coords.pgRollbackTable);

  const hasMysqlFlashback =
    execution.engine === "mysql" &&
    isDmlExecutionMode(execution.executionMode) &&
    Boolean(coords?.mysqlGtidExecuted || coords?.preBinlogFile);

  const hasTidbRecovery =
    execution.engine === "tidb" &&
    isDmlExecutionMode(execution.executionMode) &&
    Boolean(coords?.tidbStartTso);

  const [pendingPreview, setPendingPreview] =
    useState<PendingPreviewState | null>(null);
  const [localReadyPlan, setLocalReadyPlan] =
    useState<LocalReadyPlanState | null>(null);
  const [previewFailedReason, setPreviewFailedReason] = useState<string | null>(
    null,
  );
  const [requestingPreview, setRequestingPreview] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<SQLExecRollbackTelemetry | null>(
    null,
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [reviewedFlashbackPlanSha, setReviewedFlashbackPlanSha] = useState<
    string | null
  >(null);
  const [ambiguousLocked, setAmbiguousLocked] = useState(false);
  const [reason, setReason] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<SubmitErrorState | null>(null);
  const openTokenRef = useRef(0);
  const previewTokenRef = useRef(0);

  const coordsPlan = coords?.flashbackPlan ?? null;
  const coordsUpdatedBeyondLocal =
    localReadyPlan !== null &&
    coordsPlan !== null &&
    (coordsPlan.planSha256 !== localReadyPlan.baselineCoordsSha ||
      (Boolean(coordsPlan.generatedAtUtc) &&
        coordsPlan.generatedAtUtc !== localReadyPlan.baselineCoordsGenAt));

  const activeFlashbackPlan: SQLExecFlashbackPlanSummary | null =
    localReadyPlan && !coordsUpdatedBeyondLocal
      ? localReadyPlan.plan
      : coordsPlan;

  const pendingPreviewResolved =
    pendingPreview !== null &&
    (!isSettledEligible ||
      (coordsPlan !== null &&
        (pendingPreview.baselinePlanSha256 === null ||
          coordsPlan.planSha256 !== pendingPreview.baselinePlanSha256 ||
          (Boolean(coordsPlan.generatedAtUtc) &&
            coordsPlan.generatedAtUtc !==
              pendingPreview.baselineGeneratedAtUtc) ||
          coordsPlan.wouldRefuse !== pendingPreview.baselineWouldRefuse)));

  const flashbackWaiting = pendingPreview !== null && !pendingPreviewResolved;

  useEffect(() => {
    if (pendingPreviewResolved) {
      setPendingPreview(null);
    }
  }, [pendingPreviewResolved]);

  useEffect(() => {
    previewTokenRef.current += 1;
    setPendingPreview(null);
    setLocalReadyPlan(null);
    setPreviewFailedReason(null);
    setRequestingPreview(false);
    setPanelError(null);
    setTelemetry(null);
    return () => {
      previewTokenRef.current += 1;
    };
  }, [changeId, execution.id]);

  useEffect(() => {
    onFlashbackPollingChange?.(flashbackWaiting);
    return () => {
      onFlashbackPollingChange?.(false);
    };
  }, [flashbackWaiting, onFlashbackPollingChange]);

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    setAmbiguousLocked(false);
    setReason("");
    setTotpCode("");
    setModalError(null);
    if (!modalOpen) {
      setReviewedFlashbackPlanSha(null);
    }
    return () => {
      openTokenRef.current += 1;
    };
  }, [modalOpen, changeId, execution.id]);

  const livePlanRefused = Boolean(
    hasMysqlFlashback && activeFlashbackPlan?.wouldRefuse,
  );
  const flashbackPlanDrifted =
    hasMysqlFlashback &&
    modalOpen &&
    (reviewedFlashbackPlanSha === null ||
      requestingPreview ||
      flashbackWaiting ||
      !activeFlashbackPlan ||
      activeFlashbackPlan.planSha256 !== reviewedFlashbackPlanSha ||
      activeFlashbackPlan.wouldRefuse);
  const submitBlocked = submitting || flashbackPlanDrifted || ambiguousLocked;

  if (
    !hasPgLocalRollback &&
    !hasMysqlFlashback &&
    !hasTidbRecovery &&
    !telemetry
  ) {
    return null;
  }

  function openRollbackModal() {
    if (hasMysqlFlashback) {
      if (
        requestingPreview ||
        flashbackWaiting ||
        !activeFlashbackPlan ||
        activeFlashbackPlan.wouldRefuse
      ) {
        return;
      }
      setReviewedFlashbackPlanSha(activeFlashbackPlan.planSha256);
    } else {
      setReviewedFlashbackPlanSha(null);
    }
    setAmbiguousLocked(false);
    setModalOpen(true);
  }

  function handleModalOpenChange(
    nextOpen: boolean,
    eventDetails?: { cancel?: () => void },
  ) {
    if (!nextOpen && submitting) {
      eventDetails?.cancel?.();
      return;
    }
    if (!nextOpen) {
      setTotpCode("");
      setReviewedFlashbackPlanSha(null);
      setAmbiguousLocked(false);
    }
    setModalOpen(nextOpen);
  }

  async function handleRequestFlashbackPlan() {
    if (!canMutate || requestingPreview) return;
    setPanelError(null);
    setPreviewFailedReason(null);
    const baselinePlan = activeFlashbackPlan;
    const baselinePlanSha256 = baselinePlan?.planSha256 ?? null;
    const baselineGeneratedAtUtc = baselinePlan?.generatedAtUtc ?? null;
    const baselineWouldRefuse = baselinePlan?.wouldRefuse ?? null;
    const attemptToken = (previewTokenRef.current += 1);
    setRequestingPreview(true);
    try {
      const resp = await requestChangeSQLFlashbackPlan(changeId);
      if (previewTokenRef.current !== attemptToken) return;
      if (resp.status === "queued" || resp.status === "running") {
        setLocalReadyPlan(null);
        setPendingPreview({
          status: resp.status,
          baselinePlanSha256,
          baselineGeneratedAtUtc,
          baselineWouldRefuse,
        });
      } else if (resp.status === "ready" && resp.flashbackPlan) {
        setPendingPreview(null);
        setLocalReadyPlan({
          plan: resp.flashbackPlan,
          baselineCoordsSha: coordsPlan?.planSha256 ?? null,
          baselineCoordsGenAt: coordsPlan?.generatedAtUtc ?? null,
        });
      } else if (resp.status === "failed") {
        setPendingPreview(null);
        setPreviewFailedReason(resp.errorSummary || tErrors("unexpected"));
      }
    } catch (err) {
      if (previewTokenRef.current !== attemptToken) return;
      setPanelError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (previewTokenRef.current === attemptToken) {
        setRequestingPreview(false);
      }
    }
  }

  async function handleConfirmRollback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitBlocked) return;
    setModalError(null);

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5 || trimmedReason.length > 500) {
      setModalError({ message: t("validation.reasonLength") });
      return;
    }
    const trimmedTotp = totpCode.trim();
    if (stepUpRequired && trimmedTotp.length === 0) {
      setModalError({ message: t("validation.totpRequired") });
      return;
    }
    if (trimmedTotp.length > 0 && !/^\d{6}$/.test(trimmedTotp)) {
      setModalError({ message: t("validation.totpFormat") });
      return;
    }

    const pinnedSha = reviewedFlashbackPlanSha;
    const attemptToken = openTokenRef.current;
    setSubmitting(true);
    try {
      const resp = await rollbackChangeSQLExecution(changeId, {
        reason: trimmedReason,
        ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
        ...(hasMysqlFlashback && pinnedSha
          ? { expectedFlashbackPlanSha256: pinnedSha }
          : {}),
      });
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      setTelemetry(resp.rollback);
      setModalOpen(false);
      const feedbackMsg =
        resp.execution.status === "queued"
          ? t("feedbackQueued", { key: resp.execution.executionKey })
          : t("feedbackCompleted", {
              key: resp.execution.executionKey,
              restored: resp.rollback.restoredRows,
              skipped: resp.rollback.skippedDriftedRows,
            });
      onExecutionUpdated(resp.execution, feedbackMsg);
    } catch (err) {
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      if (err instanceof ApiError) {
        if (err.code === "sql_exec_commit_ambiguous") {
          setAmbiguousLocked(true);
          setModalError({
            message: controlledErrorCopy(tErrors, err),
            code: err.code,
          });
          onAmbiguousCommit?.();
        } else {
          setModalError({
            message: controlledErrorCopy(tErrors, err),
            code: err.code,
          });
        }
      } else {
        setModalError({ message: tErrors("unexpected") });
      }
    } finally {
      if (openTokenRef.current === attemptToken) {
        setSubmitting(false);
      }
    }
  }

  return (
    <div
      data-testid="sql-exec-rollback-panel"
      className="space-y-3 rounded-lg border border-border bg-muted/15 p-3.5 text-xs"
    >
      <div className="flex items-center gap-2">
        <RotateCcw className="size-4 text-primary" aria-hidden />
        <h5 className="font-semibold text-foreground">{t("title")}</h5>
      </div>

      {panelError ? (
        <p
          role="alert"
          data-testid="sql-exec-rollback-panel-error"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-destructive"
        >
          {panelError}
        </p>
      ) : null}

      {hasPgLocalRollback && coords ? (
        <div
          data-testid="sql-exec-pg-rollback-section"
          className="space-y-2 rounded-md border border-border bg-background p-3"
        >
          <p className="font-semibold text-foreground">{t("pgTitle")}</p>
          <p className="text-muted-foreground">
            {t("pgDescription", {
              schema: coords.pgRollbackSchema ?? "_controlhub_rollback",
              table: coords.pgRollbackTable ?? "",
            })}
          </p>
          {coords.pgRollbackExpiresAt ? (
            <p className="font-mono text-[11px] text-muted-foreground">
              {t("pgExpiresLabel")}:{" "}
              {formatDateTime(coords.pgRollbackExpiresAt, locale)}
            </p>
          ) : null}
          {canMutate && isSettledEligible ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              data-testid="sql-exec-pg-rollback-button"
              onClick={openRollbackModal}
            >
              <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
              {t("pgTriggerButton")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {hasMysqlFlashback ? (
        <div
          data-testid="sql-exec-mysql-flashback-section"
          className="space-y-2.5 rounded-md border border-border bg-background p-3"
        >
          <p className="font-semibold text-foreground">{t("mysqlTitle")}</p>
          <p className="text-muted-foreground">{t("mysqlDescription")}</p>

          {canMutate && isSettledEligible ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="sql-exec-flashback-preview-button"
                disabled={requestingPreview}
                onClick={() => void handleRequestFlashbackPlan()}
              >
                <Sparkles className="mr-1.5 size-3.5" aria-hidden />
                <StablePendingLabel
                  pending={requestingPreview}
                  idle={t("previewButton")}
                  pendingLabel={t("previewing")}
                />
              </Button>
              {activeFlashbackPlan && !activeFlashbackPlan.wouldRefuse ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  data-testid="sql-exec-flashback-apply-button"
                  disabled={requestingPreview || flashbackWaiting}
                  onClick={openRollbackModal}
                >
                  <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
                  {t("applyFlashbackButton")}
                </Button>
              ) : null}
            </div>
          ) : null}

          {activeFlashbackPlan && (requestingPreview || flashbackWaiting) ? (
            <p
              data-testid="sql-exec-flashback-refresh-lock"
              className="text-[11px] text-muted-foreground"
            >
              {t("previewRefreshingDisableHint")}
            </p>
          ) : null}

          {flashbackWaiting && pendingPreview ? (
            <p
              role="status"
              data-testid="sql-exec-flashback-polling"
              className="rounded border border-blue-500/40 bg-blue-500/10 px-2.5 py-1.5 text-blue-800 dark:text-blue-200"
            >
              {t("previewQueuedNotice", { status: pendingPreview.status })}
            </p>
          ) : null}

          {previewFailedReason ? (
            <p
              role="alert"
              data-testid="sql-exec-flashback-preview-failed"
              className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-destructive"
            >
              {t("previewFailedNotice", { reason: previewFailedReason })}
            </p>
          ) : null}

          {activeFlashbackPlan ? (
            <SqlExecFlashbackPlanCard plan={activeFlashbackPlan} />
          ) : null}
        </div>
      ) : null}

      {hasTidbRecovery && coords ? (
        <div
          data-testid="sql-exec-tidb-recovery-card"
          className="space-y-1.5 rounded-md border border-violet-500/35 bg-violet-500/10 p-3 text-violet-950 dark:text-violet-200"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <History className="size-3.5 shrink-0" aria-hidden />
            {t("tidbTitle")}
          </p>
          <p>{t("tidbDescription")}</p>
          <p className="font-mono text-[11px]">
            {t("tidbGcReminder", {
              gc: coords.tidbGcLifeTime || "10m",
              tso: coords.tidbStartTso ?? "",
            })}
          </p>
          {coords.tidbRecoveryHint ? (
            <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-background/70 p-2 font-mono text-[11px] text-foreground">
              {coords.tidbRecoveryHint}
            </pre>
          ) : null}
        </div>
      ) : null}

      {telemetry ? (
        <div
          data-testid="sql-exec-rollback-telemetry"
          className="space-y-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-emerald-900 dark:text-emerald-200"
        >
          <p className="font-semibold">{t("telemetryTitle")}</p>
          <dl className="grid gap-1 font-mono text-[11px] sm:grid-cols-2">
            <div>
              <dt className="inline font-sans">{t("telemetryRestored")}: </dt>
              <dd data-testid="sql-exec-rollback-restored" className="inline">
                {telemetry.restoredRows}
              </dd>
            </div>
            <div>
              <dt className="inline font-sans">{t("telemetrySkipped")}: </dt>
              <dd data-testid="sql-exec-rollback-skipped" className="inline">
                {telemetry.skippedDriftedRows}
              </dd>
            </div>
            <div>
              <dt className="inline font-sans">{t("telemetryFailed")}: </dt>
              <dd className="inline">{telemetry.failedRows}</dd>
            </div>
            <div>
              <dt className="inline font-sans">{t("telemetryTable")}: </dt>
              <dd className="inline">{telemetry.rollbackTable}</dd>
            </div>
          </dl>
        </div>
      ) : null}

      <Dialog open={modalOpen} onOpenChange={handleModalOpenChange}>
        <DialogContent
          data-testid="sql-exec-rollback-modal"
          className="sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>{t("modalTitle")}</DialogTitle>
            <DialogDescription>{t("modalDescription")}</DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={(e) => void handleConfirmRollback(e)}
          >
            {hasMysqlFlashback && reviewedFlashbackPlanSha ? (
              <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
                <span className="font-medium text-foreground">
                  {t("planShaLabel")}:{" "}
                </span>
                <code
                  data-testid="sql-exec-rollback-pinned-sha"
                  className="break-all font-mono text-[11px]"
                >
                  {reviewedFlashbackPlanSha}
                </code>
              </div>
            ) : null}

            {flashbackPlanDrifted ? (
              <div
                role="alert"
                data-testid="sql-exec-rollback-plan-drifted"
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  {livePlanRefused
                    ? t("planRefusedModalAlert", {
                        reason: activeFlashbackPlan?.refusalReason ?? "",
                      })
                    : t("planDriftedAlert")}
                </span>
              </div>
            ) : null}

            {ambiguousLocked ? (
              <div
                role="alert"
                data-testid="sql-exec-rollback-ambiguous-warning"
                className="flex items-start gap-2 rounded-md border border-rose-600/50 bg-rose-600/12 px-3 py-2 text-xs font-medium text-rose-950 dark:text-rose-200"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>{t("ambiguousCommitWarning")}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="sql-exec-rollback-reason"
                className="text-sm font-medium text-foreground"
              >
                {t("reasonLabel")}
              </label>
              <Textarea
                id="sql-exec-rollback-reason"
                data-testid="sql-exec-rollback-reason-input"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("reasonPlaceholder")}
                disabled={submitting || ambiguousLocked}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sql-exec-rollback-totp"
                className="text-sm font-medium text-foreground"
              >
                {t("totpLabel")}
              </label>
              <Input
                id="sql-exec-rollback-totp"
                data-testid="sql-exec-rollback-totp-input"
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
                disabled={submitting || ambiguousLocked}
              />
            </div>

            {modalError ? (
              <div
                role="alert"
                data-testid="sql-exec-rollback-modal-error"
                data-error-code={modalError.code ?? ""}
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {modalError.message}
              </div>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleModalOpenChange(false)}
                disabled={submitting}
              >
                {t("cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                data-testid="sql-exec-rollback-submit"
                disabled={submitBlocked}
              >
                <StablePendingLabel
                  pending={submitting}
                  idle={t("submit")}
                  pendingLabel={t("submitting")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
