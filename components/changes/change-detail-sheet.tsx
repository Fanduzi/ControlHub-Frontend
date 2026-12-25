"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Pencil,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { ApprovalWorkflowStepper } from "@/components/approvals/approval-workflow-stepper";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { PENDING_APPROVALS_QUERY_KEY } from "@/components/providers/pending-approvals-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  approveChange,
  cancelChange,
  completeChange,
  getChange,
  rejectChange,
  startChange,
  submitChange,
  withdrawChange,
} from "@/services/changes";
import {
  listChangeSQLExecutionPlans,
  sqlExecutionQueryKeys,
} from "@/services/sql-execution";
import type { ChangeCompleteOutcome, ChangeRequest } from "@/types/change";
import {
  ChangeExecutionKindBadge,
  ChangeRiskBadge,
  ChangeStatusBadge,
  ChangeTypeBadge,
  formatChangeActor,
  getScheduledExecutionPollIntervalMs,
} from "./change-badges";
import { ChangeApproveControls } from "./change-approve-controls";
import { ChangeSqlPrecheckPanel } from "./change-sql-precheck-panel";
import {
  ChangeSqlReviewCard,
  resolveCurrentExecutionPlan,
} from "./change-sql-review-card";

export type ChangeDetailSheetProps = {
  changeId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canMutate: boolean;
  isAdmin: boolean;
  onEditDraft: (change: ChangeRequest) => void;
  onUpdated: (change: ChangeRequest, message: string) => void;
};

export function ChangeDetailSheet({
  changeId,
  open,
  onOpenChange,
  canMutate,
  isAdmin,
  onEditDraft,
  onUpdated,
}: ChangeDetailSheetProps) {
  const t = useTranslations("changes.detail");
  const tScheduledStatuses = useTranslations("sqlExecution.console.scheduled.statuses");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();
  const session = useOperatorSession();
  const currentUserId = session.identity?.userId;
  const currentUserEmail = session.identity?.email;
  const effectiveCanMutate = canMutate && !session.loading;
  const effectiveIsAdmin = isAdmin && !session.loading;

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [freezeOverride, setFreezeOverride] = useState(false);
  const [freezeOverrideReason, setFreezeOverrideReason] = useState("");
  const [freezeBlockedHint, setFreezeBlockedHint] = useState(false);
  const [completeOutcome, setCompleteOutcome] =
    useState<ChangeCompleteOutcome>("completed");
  const [outcomeSummary, setOutcomeSummary] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const actionCycleRef = useRef(0);

  useEffect(() => {
    actionCycleRef.current += 1;
    setBusyAction(null);
    setActionError(null);
    setFreezeOverride(false);
    setFreezeOverrideReason("");
    setFreezeBlockedHint(false);
    setCompleteOutcome("completed");
    setOutcomeSummary("");
    setCancelReason("");
  }, [changeId, open]);

  useEffect(() => {
    return () => {
      actionCycleRef.current += 1;
    };
  }, []);

  const query = useQuery({
    queryKey: ["change-detail", changeId],
    enabled: open && changeId !== null,
    queryFn: ({ signal }) => getChange(changeId!, { signal }),
    refetchInterval: (q) =>
      open ? getScheduledExecutionPollIntervalMs(q.state.data) : false,
  });

  const change = query.data ?? null;
  const isManagedSql = change?.executionKind === "managed_sql";
  const isSqlChangeType =
    change?.changeType === "database_ddl" ||
    change?.changeType === "database_dml";

  const approvalPlanQuery = useQuery({
    queryKey: sqlExecutionQueryKeys.plans(changeId ?? 0, 1, 20),
    enabled:
      open &&
      changeId !== null &&
      isManagedSql &&
      (change?.status === "draft" ||
        change?.status === "pending_approval" ||
        change?.status === "approved"),
    queryFn: ({ signal }) =>
      listChangeSQLExecutionPlans(
        changeId!,
        { page: 1, pageSize: 20 },
        { signal },
      ),
    retry: false,
  });
  const latestApprovalPlan = approvalPlanQuery.data?.items[0] ?? null;
  const hasAttachedPrecheck = Boolean(
    change?.latestSqlPrecheck && change.latestSqlPrecheck.id > 0,
  );
  const sqlPlanState = change
    ? resolveCurrentExecutionPlan(change, latestApprovalPlan)
    : null;
  const submitBlockedReason =
    change?.status === "draft" && isSqlChangeType
      ? !hasAttachedPrecheck
        ? t("submitGuardNoPrecheck")
        : isManagedSql && !sqlPlanState?.hasCurrentPlan
          ? sqlPlanState?.isPlanSuperseded
            ? t("submitGuardPlanSuperseded")
            : t("submitGuardNoPlan")
          : null
      : null;
  const normalizedUserEmail = currentUserEmail?.trim().toLowerCase() || "";
  const normalizedRequesterEmail =
    change?.requesterEmail?.trim().toLowerCase() || "";
  const isRequesterSelf =
    change !== null &&
    ((currentUserId !== undefined && change.requesterUserId === currentUserId) ||
      (normalizedUserEmail.length > 0 &&
        normalizedRequesterEmail.length > 0 &&
        normalizedUserEmail === normalizedRequesterEmail));
  const canWithdraw =
    change?.status === "pending_approval" &&
    effectiveCanMutate &&
    (effectiveIsAdmin || isRequesterSelf);

  async function runAction(
    targetChangeId: number,
    actionKey: string,
    fn: () => Promise<ChangeRequest>,
    feedbackKeyOrBuilder: string | ((updated: ChangeRequest) => string),
  ) {
    const cycle = ++actionCycleRef.current;
    setActionError(null);
    setBusyAction(actionKey);
    try {
      const updated = await fn();
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["change-detail", targetChangeId],
        }),
        queryClient.invalidateQueries({ queryKey: ["changes"] }),
        queryClient.invalidateQueries({ queryKey: PENDING_APPROVALS_QUERY_KEY }),
      ]);
      if (cycle !== actionCycleRef.current) return;
      setFreezeBlockedHint(false);
      onUpdated(
        updated,
        typeof feedbackKeyOrBuilder === "function"
          ? feedbackKeyOrBuilder(updated)
          : t(`feedback.${feedbackKeyOrBuilder}`, { key: updated.changeKey }),
      );
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "change_sql_critical_ack_required"
      ) {
        void queryClient.invalidateQueries({
          queryKey: ["change-detail", targetChangeId],
        });
        void queryClient.invalidateQueries({
          queryKey: ["change-sql-prechecks", targetChangeId],
        });
      }
      if (cycle !== actionCycleRef.current) return;
      if (err instanceof ApiError) {
        if (err.code === "change_freeze_active") {
          setFreezeBlockedHint(true);
        }
        setActionError(controlledErrorCopy(tErrors, err));
      } else {
        setActionError(tErrors("unexpected"));
      }
    } finally {
      if (cycle === actionCycleRef.current) {
        setBusyAction(null);
      }
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        data-testid="change-detail-sheet"
        className="overflow-y-auto sm:max-w-2xl"
      >
        <SheetHeader>
          <SheetTitle className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm text-muted-foreground">
              {change ? change.changeKey : t("loadingTitle")}
            </span>
            {change ? <ChangeStatusBadge status={change.status} /> : null}
            {change ? <ChangeRiskBadge riskLevel={change.riskLevel} /> : null}
            {change ? (
              <Link
                href={`/changes/${change.id}`}
                data-testid="change-open-full-page-link"
                onClick={() => onOpenChange(false)}
                className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                {t("openFullWorkspace")}
                <ExternalLink className="size-3" aria-hidden />
              </Link>
            ) : null}
          </SheetTitle>
          <SheetDescription>
            {change ? change.title : t("loadingDescription")}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5 px-4 pb-6">
          {query.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : !change ? (
            <p className="text-sm text-muted-foreground">{t("notFound")}</p>
          ) : (
            <>
              <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <ChangeTypeBadge changeType={change.changeType} />
                  <ChangeExecutionKindBadge
                    executionKind={change.executionKind}
                  />
                  {change.environmentName ? (
                    <Badge variant="outline">{change.environmentName}</Badge>
                  ) : null}
                  {change.owningTeamName ? (
                    <Badge variant="outline">{change.owningTeamName}</Badge>
                  ) : null}
                  <span className="font-mono text-[11px] text-muted-foreground">
                    SHA-256: {change.specSha256.slice(0, 12)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-sm text-foreground">
                  {change.description}
                </p>
                <div className="grid gap-2 pt-2 text-muted-foreground sm:grid-cols-2">
                  <div>
                    <span className="font-medium text-foreground">
                      {t("fields.plannedWindow")}:{" "}
                    </span>
                    {change.plannedStartAt || change.plannedEndAt
                      ? `${change.plannedStartAt ? formatDateTime(change.plannedStartAt, locale) : "—"} → ${change.plannedEndAt ? formatDateTime(change.plannedEndAt, locale) : "—"}`
                      : "—"}
                  </div>
                  <div>
                    <span className="font-medium text-foreground">
                      {t("fields.requester")}:{" "}
                    </span>
                    {formatChangeActor(
                      change.requesterUserId,
                      change.requesterDisplayName,
                      change.requesterEmail,
                    )}
                  </div>
                  {change.approvedAt ? (
                    <div>
                      <span className="font-medium text-foreground">
                        {t("fields.approved")}:{" "}
                      </span>
                      {formatChangeActor(
                        change.approvedByUserId,
                        change.approverDisplayName,
                        change.approverEmail,
                      )}{" "}
                      · {formatDateTime(change.approvedAt, locale)}
                    </div>
                  ) : null}
                  {change.approvedSqlPrecheckId ? (
                    <div>
                      <span className="font-medium text-foreground">
                        {t("approvedSqlPrecheckLabel")}:{" "}
                      </span>
                      #{change.approvedSqlPrecheckId}
                    </div>
                  ) : null}
                  {change.approvalExpiresAt ? (
                    <div>
                      <span className="font-medium text-foreground">
                        {t("fields.approvalExpires")}:{" "}
                      </span>
                      {formatDateTime(change.approvalExpiresAt, locale)}
                    </div>
                  ) : null}
                  {change.linkedIncidentId ? (
                    <div>
                      <span className="font-medium text-foreground">
                        {t("fields.linkedIncident")}:{" "}
                      </span>
                      <Link
                        href={`/incidents/${change.linkedIncidentId}`}
                        data-testid="change-linked-incident-link"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        #{change.linkedIncidentId}
                        <ExternalLink className="size-3" aria-hidden />
                      </Link>
                    </div>
                  ) : null}
                  {change.resourceId ? (
                    <div>
                      <span className="font-medium text-foreground">
                        {t("fields.resource")}:{" "}
                      </span>
                      <Link
                        href={`/resources/${change.resourceId}`}
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        {change.resourceDisplayName ||
                          change.resourceName ||
                          `#${change.resourceId}`}
                        <ExternalLink className="size-3" aria-hidden />
                      </Link>
                    </div>
                  ) : null}
                </div>
              </div>

              <ChangeSqlReviewCard
                change={change}
                latestExecutionPlan={latestApprovalPlan}
                canMutate={effectiveCanMutate}
              />

              {change.approvalWorkflow &&
              (!effectiveCanMutate || change.status !== "pending_approval") ? (
                <ApprovalWorkflowStepper workflow={change.approvalWorkflow} />
              ) : null}

              {change.rollbackPlan ? (
                <div className="space-y-1 rounded-lg border border-border p-3 text-xs">
                  <p className="font-semibold text-foreground">
                    {t("fields.rollbackPlan")}
                  </p>
                  <p className="whitespace-pre-wrap font-mono text-muted-foreground">
                    {change.rollbackPlan}
                  </p>
                </div>
              ) : null}

              {change.freezeOverride ? (
                <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <div>
                    <p className="font-semibold">{t("freezeOverrideApplied")}</p>
                    {change.freezeOverrideReason ? (
                      <p className="mt-0.5">{change.freezeOverrideReason}</p>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {change.rejectionReason ? (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/5 p-3 text-xs">
                  <p className="font-semibold text-destructive">
                    {t("fields.rejectionReason")}
                  </p>
                  <p className="mt-0.5 text-foreground">
                    {change.rejectionReason}
                  </p>
                </div>
              ) : null}

              {change.outcomeSummary ? (
                <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                  <p className="font-semibold text-foreground">
                    {t("fields.outcomeSummary")}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {change.outcomeSummary}
                  </p>
                </div>
              ) : null}

              {actionError ? (
                <div
                  role="alert"
                  data-testid="change-detail-error"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                >
                  {actionError}
                </div>
              ) : null}

              {effectiveCanMutate ? (
                <div className="space-y-4 border-t border-border pt-4">
                  <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {t("actionsTitle")}
                  </h4>

                  {change.status === "draft" ? (
                    <div className="space-y-2.5">
                      {submitBlockedReason ? (
                        <div
                          role="status"
                          data-testid="change-submit-readiness-guard"
                          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
                        >
                          <AlertTriangle
                            className="mt-0.5 size-3.5 shrink-0"
                            aria-hidden
                          />
                          <span>{submitBlockedReason}</span>
                        </div>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="change-action-edit"
                          disabled={busyAction !== null}
                          onClick={() => onEditDraft(change)}
                        >
                          <Pencil className="mr-1.5 size-3.5" aria-hidden />
                          {t("actions.editDraft")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          data-testid="change-action-submit"
                          disabled={
                            busyAction !== null || Boolean(submitBlockedReason)
                          }
                          onClick={() =>
                            void runAction(
                              change.id,
                              "submit",
                              () => submitChange(change.id),
                              "submitted",
                            )
                          }
                        >
                          <Send className="mr-1.5 size-3.5" aria-hidden />
                          <StablePendingLabel
                            pending={busyAction === "submit"}
                            idle={t("actions.submit")}
                            pendingLabel={t("actions.submitting")}
                          />
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {change.status === "pending_approval" ? (
                    <div className="space-y-3">
                      <ChangeApproveControls
                        key={`${change.id}-${change.latestSqlPrecheck?.id ?? "none"}`}
                        change={change}
                        isAdmin={effectiveIsAdmin}
                        currentUserId={currentUserId}
                        currentUserEmail={currentUserEmail}
                        busyAction={busyAction}
                        latestExecutionPlan={latestApprovalPlan}
                        planLoading={
                          isManagedSql &&
                          (approvalPlanQuery.isPending ||
                            approvalPlanQuery.isFetching)
                        }
                        planError={isManagedSql && approvalPlanQuery.isError}
                        onRetryPlan={() => void approvalPlanQuery.refetch()}
                        onApprove={(input) =>
                          void runAction(
                            change.id,
                            "approve",
                            () => approveChange(change.id, input),
                            (updated) => {
                              if (updated.status === "pending_approval") {
                                const approvedStage =
                                  input.expectedStageOrder ??
                                  (updated.approvalWorkflow
                                    ?.currentStageOrder &&
                                  updated.approvalWorkflow.currentStageOrder > 1
                                    ? updated.approvalWorkflow
                                        .currentStageOrder - 1
                                    : 1);
                                return t("feedback.stageApproved", {
                                  key: updated.changeKey,
                                  stage: approvedStage,
                                });
                              }
                              return t("feedback.approved", {
                                key: updated.changeKey,
                              });
                            },
                          )
                        }
                        onReject={(
                          reason,
                          expectedStageOrder,
                          expectedWorkflowRound,
                        ) =>
                          void runAction(
                            change.id,
                            "reject",
                            () =>
                              rejectChange(change.id, {
                                reason,
                                ...(expectedStageOrder
                                  ? { expectedStageOrder }
                                  : {}),
                                ...(expectedWorkflowRound
                                  ? { expectedWorkflowRound }
                                  : {}),
                              }),
                            "rejected",
                          )
                        }
                      />
                      {canWithdraw ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs">
                          <span className="text-muted-foreground">
                            {t("withdrawHint")}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="change-action-withdraw"
                            disabled={busyAction !== null}
                            onClick={() =>
                              void runAction(
                                change.id,
                                "withdraw",
                                () => withdrawChange(change.id),
                                "withdrawn",
                              )
                            }
                          >
                            <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
                            <StablePendingLabel
                              pending={busyAction === "withdraw"}
                              idle={t("actions.withdraw")}
                              pendingLabel={t("actions.withdrawing")}
                            />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {isManagedSql &&
                  (change.status === "approved" ||
                    change.status === "executing") ? (
                    <div className="space-y-2 rounded-lg border border-primary/35 bg-primary/5 p-3 text-xs">
                      {change.scheduledExecution &&
                      (change.scheduledExecution.status === "armed" ||
                        change.scheduledExecution.status === "held_freeze" ||
                        change.scheduledExecution.status === "held_lag" ||
                        change.scheduledExecution.status === "held_busy") ? (
                        <p
                          data-testid="change-sheet-scheduled-hint"
                          className="font-medium text-primary"
                        >
                          {t("scheduledStatusHint", {
                            status: tScheduledStatuses(
                              change.scheduledExecution.status,
                            ),
                          })}
                        </p>
                      ) : null}
                      <p className="text-foreground">
                        {t("managedSqlOpenConsoleToExecute")}
                      </p>
                      <Link
                        href={`/changes/${change.id}`}
                        onClick={() => onOpenChange(false)}
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        {t("openFullWorkspace")}
                        <ExternalLink className="size-3" aria-hidden />
                      </Link>
                    </div>
                  ) : null}

                  {!isManagedSql && change.status === "approved" ? (
                    <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
                      {freezeBlockedHint ? (
                        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                          <AlertTriangle
                            className="mt-0.5 size-4 shrink-0"
                            aria-hidden
                          />
                          <span>{t("freezeBlockedGuidance")}</span>
                        </div>
                      ) : null}

                      {effectiveIsAdmin ? (
                        <div className="space-y-2 rounded-md border border-border/80 bg-muted/20 p-2.5">
                          <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                            <input
                              type="checkbox"
                              data-testid="change-freeze-override-toggle"
                              checked={freezeOverride}
                              onChange={(e) =>
                                setFreezeOverride(e.target.checked)
                              }
                              disabled={busyAction !== null}
                            />
                            <span>{t("actions.emergencyFreezeOverride")}</span>
                          </label>
                          {freezeOverride ? (
                            <Textarea
                              data-testid="change-freeze-override-reason"
                              value={freezeOverrideReason}
                              onChange={(e) =>
                                setFreezeOverrideReason(e.target.value)
                              }
                              placeholder={t(
                                "placeholders.freezeOverrideReason",
                              )}
                              rows={2}
                              disabled={busyAction !== null}
                            />
                          ) : null}
                        </div>
                      ) : null}

                      <Button
                        type="button"
                        size="sm"
                        data-testid="change-action-start"
                        disabled={
                          busyAction !== null ||
                          (freezeOverride &&
                            freezeOverrideReason.trim().length < 10)
                        }
                        onClick={() =>
                          void runAction(
                            change.id,
                            "start",
                            () =>
                              startChange(change.id, {
                                ...(freezeOverride
                                  ? {
                                      freezeOverride: true,
                                      freezeOverrideReason:
                                        freezeOverrideReason.trim(),
                                    }
                                  : {}),
                              }),
                            "started",
                          )
                        }
                      >
                        <Play className="mr-1.5 size-3.5" aria-hidden />
                        <StablePendingLabel
                          pending={busyAction === "start"}
                          idle={t("actions.start")}
                          pendingLabel={t("actions.starting")}
                        />
                      </Button>
                    </div>
                  ) : null}

                  {!isManagedSql && change.status === "executing" ? (
                    <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <select
                          aria-label={t("fields.completeOutcome")}
                          data-testid="change-complete-outcome-select"
                          value={completeOutcome}
                          onChange={(e) =>
                            setCompleteOutcome(
                              e.target.value as ChangeCompleteOutcome,
                            )
                          }
                          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                          disabled={busyAction !== null}
                        >
                          <option value="completed">
                            {t("outcomes.completed")}
                          </option>
                          <option value="failed">{t("outcomes.failed")}</option>
                          <option value="rolled_back">
                            {t("outcomes.rolled_back")}
                          </option>
                        </select>
                        <Button
                          type="button"
                          size="sm"
                          data-testid="change-action-complete"
                          disabled={busyAction !== null}
                          onClick={() =>
                            void runAction(
                              change.id,
                              "complete",
                              () =>
                                completeChange(change.id, {
                                  outcome: completeOutcome,
                                  outcomeSummary:
                                    outcomeSummary.trim() || undefined,
                                }),
                              "completed",
                            )
                          }
                        >
                          <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden />
                          <StablePendingLabel
                            pending={busyAction === "complete"}
                            idle={t("actions.complete")}
                            pendingLabel={t("actions.completing")}
                          />
                        </Button>
                      </div>
                      <Textarea
                        data-testid="change-outcome-summary-input"
                        value={outcomeSummary}
                        onChange={(e) => setOutcomeSummary(e.target.value)}
                        placeholder={t("placeholders.outcomeSummary")}
                        rows={2}
                        disabled={busyAction !== null}
                      />
                    </div>
                  ) : null}

                  {change.status === "draft" ||
                  change.status === "pending_approval" ||
                  change.status === "approved" ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      <Input
                        aria-label={t("fields.cancelReason")}
                        data-testid="change-cancel-reason-input"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder={t("placeholders.cancelReason")}
                        className="h-8 min-w-[200px] flex-1"
                        disabled={busyAction !== null}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="change-action-cancel"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void runAction(
                            change.id,
                            "cancel",
                            () =>
                              cancelChange(change.id, {
                                reason: cancelReason.trim() || undefined,
                              }),
                            "cancelled",
                          )
                        }
                      >
                        <StablePendingLabel
                          pending={busyAction === "cancel"}
                          idle={t("actions.cancel")}
                          pendingLabel={t("actions.cancelling")}
                        />
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <ChangeSqlPrecheckPanel
                key={change.id}
                change={change}
                canMutate={effectiveCanMutate}
                onPrecheckAttached={() => {
                  void query.refetch();
                }}
              />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
