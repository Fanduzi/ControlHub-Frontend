"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { useParams } from "react-router";
import { useTranslations } from "use-intl";

import NotFound from "@/app/not-found";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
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
import type { SQLRolloutRun, SQLRolloutStageView } from "@/types/v110-gitops-rollouts";

export function SqlRolloutDetailView() {
  const t = useTranslations("sqlRollouts");
  const tErrors = useTranslations("errors");
  const { id = "" } = useParams<{ id: string }>();
  const session = useOperatorSession();

  const isPositiveInt = /^[1-9]\d*$/.test(id);
  const rolloutId = isPositiveInt ? Number(id) : NaN;
  const validId = isPositiveInt && Number.isSafeInteger(rolloutId);

  const role = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = role === "admin" || role === "editor";
  const isAdmin = role === "admin";

  const [run, setRun] = useState<SQLRolloutRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [pauseReason, setPauseReason] = useState("");
  const [ackCriticalByStage, setAckCriticalByStage] = useState<
    Record<number, boolean>
  >({});
  const [approveCommentByStage, setApproveCommentByStage] = useState<
    Record<number, string>
  >({});
  const [totpByStage, setTotpByStage] = useState<Record<number, string>>({});
  const [confirmCanaryByStage, setConfirmCanaryByStage] = useState<
    Record<number, boolean>
  >({});
  const [freezeOverrideByStage, setFreezeOverrideByStage] = useState<
    Record<number, boolean>
  >({});
  const [freezeReasonByStage, setFreezeReasonByStage] = useState<
    Record<number, string>
  >({});

  const loadAttemptRef = useRef(0);

  const fetchRun = useCallback(async () => {
    if (!validId) return;
    const attempt = ++loadAttemptRef.current;
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const detail = await getSQLRollout(rolloutId);
      if (attempt !== loadAttemptRef.current) return;
      setRun(detail);
    } catch (err: unknown) {
      if (attempt !== loadAttemptRef.current) return;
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
      if (attempt === loadAttemptRef.current) {
        setLoading(false);
      }
    }
  }, [rolloutId, tErrors, validId]);

  useEffect(() => {
    void fetchRun();
  }, [fetchRun]);

  if (!validId || notFound) {
    return <NotFound />;
  }

  async function runAction(
    actionKey: string,
    fn: () => Promise<SQLRolloutRun>,
    successMsg?: string,
  ) {
    if (busyAction !== null) return;
    setBusyAction(actionKey);
    setError(null);
    setFeedback(null);
    try {
      const updated = await fn();
      setRun(updated);
      if (successMsg) setFeedback(successMsg);
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExecuteNext(stage: SQLRolloutStageView) {
    if (!run || !stage.stagePlansDigestSha256 || busyAction !== null) return;
    setBusyAction(`execute-${stage.stageOrdinal}`);
    setError(null);
    setFeedback(null);
    try {
      const totp = (totpByStage[stage.stageOrdinal] ?? "").trim();
      const response = await executeSQLRolloutStage(run.id, stage.stageOrdinal, {
        expectedStagePlansDigestSha256: stage.stagePlansDigestSha256,
        ...(totp ? { totpCode: totp } : {}),
        ...(stage.awaitingCanaryConfirm
          ? { confirmCanary: Boolean(confirmCanaryByStage[stage.stageOrdinal]) }
          : {}),
        ...(isAdmin && freezeOverrideByStage[stage.stageOrdinal]
          ? {
              freezeOverride: true,
              freezeOverrideReason:
                (freezeReasonByStage[stage.stageOrdinal] ?? "").trim() ||
                undefined,
            }
          : {}),
      });
      setRun(response.rolloutRun);
      setTotpByStage((prev) => ({ ...prev, [stage.stageOrdinal]: "" }));
      setConfirmCanaryByStage((prev) => ({
        ...prev,
        [stage.stageOrdinal]: false,
      }));
      setFeedback(
        t("stageExecuted", {
          ordinal: response.stageOrdinal,
          targetOrdinal: response.targetOrdinal,
        }),
      );
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  const isTerminal =
    run?.status === "completed" ||
    run?.status === "failed" ||
    run?.status === "cancelled";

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
          disabled={loading}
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
            eyebrow={`${run.runKey} · ${run.changeType}`}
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
                  {run.status}
                </Badge>
                <Badge variant="outline">
                  {run.sourceKind === "gitops_pr"
                    ? t("sourceGitops")
                    : t("sourceManual")}
                </Badge>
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
                            pauseSQLRollout(run.id, pauseReason.trim() || undefined),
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
                    onClick={() =>
                      void runAction("cancel", () => cancelSQLRollout(run.id))
                    }
                  >
                    <XCircle className="mr-1 size-3.5" aria-hidden />
                    {t("cancelButton")}
                  </Button>
                </div>
              ) : null}
            </div>

            {run.sqlText ? (
              <pre className="max-h-44 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
                <code>{run.sqlText}</code>
              </pre>
            ) : null}
          </div>

          <div className="space-y-4" data-testid="rollout-stages-stepper">
            {(run.stages ?? []).map((stage) => {
              const canOperateStage =
                canMutate && !isTerminal && run.status !== "paused";
              const totpValue = totpByStage[stage.stageOrdinal] ?? "";
              const canaryChecked = Boolean(
                confirmCanaryByStage[stage.stageOrdinal],
              );
              const executeDisabled =
                !canOperateStage ||
                busyAction !== null ||
                !stage.allApproved ||
                stage.allSucceeded ||
                !stage.stagePlansDigestSha256 ||
                (stage.touchesProduction && totpValue.trim().length < 6) ||
                (stage.awaitingCanaryConfirm && !canaryChecked);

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

                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">#</th>
                          <th className="px-3 py-2 font-medium">Target</th>
                          <th className="px-3 py-2 font-medium">Mode</th>
                          <th className="px-3 py-2 font-medium">Change</th>
                          <th className="px-3 py-2 font-medium">Execution</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {stage.targets.map((target) => (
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
                            </td>
                            <td className="px-3 py-2 font-mono text-muted-foreground">
                              {target.executionMode}
                            </td>
                            <td className="px-3 py-2">
                              <Link
                                href={`/changes/${target.changeRequestId}`}
                                className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
                              >
                                {t("openChildChange", { key: target.changeKey })}
                                <ExternalLink className="size-3" aria-hidden />
                              </Link>{" "}
                              <Badge variant="outline" className="ml-1">
                                {target.changeStatus}
                              </Badge>
                            </td>
                            <td className="px-3 py-2 font-mono">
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
                                  {target.executionStatus}
                                </Badge>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        ))}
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
                          disabled={busyAction !== null}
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
                          disabled={busyAction !== null || !stage.allCompiled}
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

                      {stage.allCompiled && !stage.allApproved && stage.stagePlansDigestSha256 ? (
                        <div className="space-y-2 border-t border-border pt-3">
                          <label className="flex items-center gap-2 text-xs text-foreground">
                            <input
                              type="checkbox"
                              checked={Boolean(
                                ackCriticalByStage[stage.stageOrdinal],
                              )}
                              onChange={(e) =>
                                setAckCriticalByStage((prev) => ({
                                  ...prev,
                                  [stage.stageOrdinal]: e.target.checked,
                                }))
                              }
                              className="accent-primary"
                            />
                            <span>{t("ackCriticalLabel")}</span>
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              value={
                                approveCommentByStage[stage.stageOrdinal] ?? ""
                              }
                              onChange={(e) =>
                                setApproveCommentByStage((prev) => ({
                                  ...prev,
                                  [stage.stageOrdinal]: e.target.value,
                                }))
                              }
                              placeholder={t("approvalCommentPlaceholder")}
                              className="h-8 max-w-xs text-xs"
                            />
                            <Button
                              type="button"
                              size="sm"
                              data-testid={`rollout-stage-approve-${stage.stageOrdinal}`}
                              disabled={busyAction !== null}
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
                                        acknowledgeCriticalRisk: Boolean(
                                          ackCriticalByStage[
                                            stage.stageOrdinal
                                          ],
                                        ),
                                        ...(approveCommentByStage[
                                          stage.stageOrdinal
                                        ]?.trim()
                                          ? {
                                              comment:
                                                approveCommentByStage[
                                                  stage.stageOrdinal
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
                              {busyAction === `approve-${stage.stageOrdinal}`
                                ? t("approving")
                                : t("approveStage")}
                            </Button>
                          </div>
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
                                  setConfirmCanaryByStage((prev) => ({
                                    ...prev,
                                    [stage.stageOrdinal]: e.target.checked,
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
                                  setTotpByStage((prev) => ({
                                    ...prev,
                                    [stage.stageOrdinal]: e.target.value,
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
                                  checked={Boolean(
                                    freezeOverrideByStage[stage.stageOrdinal],
                                  )}
                                  onChange={(e) =>
                                    setFreezeOverrideByStage((prev) => ({
                                      ...prev,
                                      [stage.stageOrdinal]: e.target.checked,
                                    }))
                                  }
                                  className="accent-primary"
                                />
                                <span>{t("freezeOverrideLabel")}</span>
                              </label>
                              {freezeOverrideByStage[stage.stageOrdinal] ? (
                                <Input
                                  value={
                                    freezeReasonByStage[stage.stageOrdinal] ??
                                    ""
                                  }
                                  onChange={(e) =>
                                    setFreezeReasonByStage((prev) => ({
                                      ...prev,
                                      [stage.stageOrdinal]: e.target.value,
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

                          <Button
                            type="button"
                            size="sm"
                            data-testid={`rollout-stage-execute-${stage.stageOrdinal}`}
                            disabled={executeDisabled}
                            onClick={() => void handleExecuteNext(stage)}
                          >
                            {busyAction === `execute-${stage.stageOrdinal}`
                              ? t("executing")
                              : t("executeNext")}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}
