"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { AlertTriangle, History, RotateCcw, Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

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
import { ApiError } from "@/services/api-client";
import {
  requestChangeSQLFlashbackPlan,
  rollbackChangeSQLExecution,
} from "@/services/sql-execution";
import {
  isDmlExecutionMode,
  type ChangeSQLExecution,
  type ChangeSQLExecutionFlashbackPlanResponse,
  type SQLExecFlashbackPlanSummary,
  type SQLExecRollbackTelemetry,
} from "@/types/sql-execution";

export type SqlExecRollbackPanelProps = {
  changeId: number;
  execution: ChangeSQLExecution;
  canMutate: boolean;
  stepUpRequired: boolean;
  onExecutionUpdated: (execution: ChangeSQLExecution, feedback: string) => void;
  onFlashbackPollingChange?: (polling: boolean) => void;
};

type SubmitErrorState = {
  message: string;
  code?: string;
};

export function SqlExecRollbackPanel({
  changeId,
  execution,
  canMutate,
  stepUpRequired,
  onExecutionUpdated,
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

  const [previewState, setPreviewState] =
    useState<ChangeSQLExecutionFlashbackPlanResponse | null>(null);
  const [requestingPreview, setRequestingPreview] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<SQLExecRollbackTelemetry | null>(
    null,
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<SubmitErrorState | null>(null);
  const openTokenRef = useRef(0);

  const activeFlashbackPlan: SQLExecFlashbackPlanSummary | null =
    coords?.flashbackPlan ?? previewState?.flashbackPlan ?? null;

  const flashbackWaiting =
    !activeFlashbackPlan &&
    (previewState?.status === "queued" || previewState?.status === "running");

  useEffect(() => {
    onFlashbackPollingChange?.(flashbackWaiting);
    return () => {
      onFlashbackPollingChange?.(false);
    };
  }, [flashbackWaiting, onFlashbackPollingChange]);

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    setReason("");
    setTotpCode("");
    setModalError(null);
    return () => {
      openTokenRef.current += 1;
    };
  }, [modalOpen, changeId, execution.id]);

  if (
    !hasPgLocalRollback &&
    !hasMysqlFlashback &&
    !hasTidbRecovery &&
    !telemetry
  ) {
    return null;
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
    }
    setModalOpen(nextOpen);
  }

  async function handleRequestFlashbackPlan() {
    if (!canMutate || requestingPreview) return;
    setPanelError(null);
    setRequestingPreview(true);
    try {
      const resp = await requestChangeSQLFlashbackPlan(changeId);
      setPreviewState(resp);
    } catch (err) {
      setPanelError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setRequestingPreview(false);
    }
  }

  async function handleConfirmRollback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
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

    const attemptToken = openTokenRef.current;
    setSubmitting(true);
    try {
      const resp = await rollbackChangeSQLExecution(changeId, {
        reason: trimmedReason,
        ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
        ...(hasMysqlFlashback && activeFlashbackPlan
          ? { expectedFlashbackPlanSha256: activeFlashbackPlan.planSha256 }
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
        setModalError({
          message: controlledErrorCopy(tErrors, err),
          code: err.code,
        });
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
              onClick={() => setModalOpen(true)}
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
                  onClick={() => setModalOpen(true)}
                >
                  <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
                  {t("applyFlashbackButton")}
                </Button>
              ) : null}
            </div>
          ) : null}

          {flashbackWaiting && previewState ? (
            <p
              role="status"
              data-testid="sql-exec-flashback-polling"
              className="rounded border border-blue-500/40 bg-blue-500/10 px-2.5 py-1.5 text-blue-800 dark:text-blue-200"
            >
              {t("previewQueuedNotice", { status: previewState.status })}
            </p>
          ) : null}

          {activeFlashbackPlan ? (
            <div
              data-testid="sql-exec-flashback-plan-card"
              className="space-y-2 rounded-md border border-border/80 bg-muted/20 p-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {t("previewReadyBadge", {
                    version: activeFlashbackPlan.planVersion,
                  })}
                </Badge>
                <Badge variant="outline" className="text-[10px]">
                  {t("sourceTypeLabel")}:{" "}
                  {t(`sourceTypes.${activeFlashbackPlan.sourceType}`)}
                </Badge>
              </div>
              <dl className="grid gap-1.5 font-mono text-[11px] sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <dt className="inline font-sans font-medium text-foreground">
                    {t("planShaLabel")}:{" "}
                  </dt>
                  <dd
                    data-testid="sql-exec-flashback-plan-sha"
                    className="inline break-all text-muted-foreground"
                  >
                    {activeFlashbackPlan.planSha256}
                  </dd>
                </div>
                {activeFlashbackPlan.artifactSha256 ? (
                  <div className="sm:col-span-2">
                    <dt className="inline font-sans font-medium text-foreground">
                      {t("artifactShaLabel")}:{" "}
                    </dt>
                    <dd className="inline break-all text-muted-foreground">
                      {activeFlashbackPlan.artifactSha256}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt className="inline font-sans font-medium text-foreground">
                    {t("estimatedRowsLabel")}:{" "}
                  </dt>
                  <dd className="inline">
                    {activeFlashbackPlan.estimatedRows}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-sans font-medium text-foreground">
                    {t("transactionsLabel")}:{" "}
                  </dt>
                  <dd className="inline">{activeFlashbackPlan.transactions}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="inline font-sans font-medium text-foreground">
                    {t("dmlCountsLabel")}:{" "}
                  </dt>
                  <dd className="inline">
                    {t("dmlCountsSummary", {
                      insert: activeFlashbackPlan.dmlCounts.insert,
                      update: activeFlashbackPlan.dmlCounts.update,
                      delete: activeFlashbackPlan.dmlCounts.delete,
                    })}
                  </dd>
                </div>
              </dl>
              <p className="text-[11px] text-muted-foreground">
                {t("conflictSummary", {
                  mode: activeFlashbackPlan.conflictMode,
                  conflicts: activeFlashbackPlan.conflictCount,
                  guarded: activeFlashbackPlan.guardedStatements,
                })}
              </p>
              {activeFlashbackPlan.wouldRefuse ? (
                <div
                  role="alert"
                  data-testid="sql-exec-flashback-refused"
                  className="flex items-start gap-2 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-destructive"
                >
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span>
                    {t("wouldRefuseBanner", {
                      reason: activeFlashbackPlan.refusalReason ?? "",
                    })}
                  </span>
                </div>
              ) : null}
              {activeFlashbackPlan.warnings.length > 0 ? (
                <div className="space-y-1 text-[11px] text-amber-800 dark:text-amber-300">
                  <p className="font-medium">{t("warningsTitle")}</p>
                  <ul className="list-disc pl-4">
                    {activeFlashbackPlan.warnings.map((w, idx) => (
                      <li key={`${w.code}-${idx}`}>
                        [{w.code}] {w.message}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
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
            {hasMysqlFlashback && activeFlashbackPlan ? (
              <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
                <span className="font-medium text-foreground">
                  {t("planShaLabel")}:{" "}
                </span>
                <code className="break-all font-mono text-[11px]">
                  {activeFlashbackPlan.planSha256}
                </code>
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
                disabled={submitting}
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
                disabled={submitting}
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
                disabled={submitting}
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
