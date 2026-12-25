"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  DatabaseZap,
  ExternalLink,
  Pencil,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
} from "lucide-react";
import { useParams } from "react-router";
import { useLocale, useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import NotFound from "@/app/not-found";
import { ApprovalWorkflowStepper } from "@/components/approvals/approval-workflow-stepper";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { PENDING_APPROVALS_QUERY_KEY } from "@/components/providers/pending-approvals-provider";
import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { useSearchParams } from "@/lib/router";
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
import { listResources } from "@/services/resources";
import { listEnvironments } from "@/services/settings";
import {
  listChangeSQLExecutionPlans,
  sqlExecutionQueryKeys,
} from "@/services/sql-execution";
import { listPublicTeams } from "@/services/teams";
import type { ChangeCompleteOutcome, ChangeRequest } from "@/types/change";
import { ChangeApproveControls } from "./change-approve-controls";
import {
  ChangeExecutionKindBadge,
  ChangeRiskBadge,
  ChangeStatusBadge,
  ChangeTypeBadge,
  formatChangeActor,
  getScheduledExecutionPollIntervalMs,
} from "./change-badges";
import { ChangeFormDialog } from "./change-form-dialog";
import { ChangeSqlPrecheckPanel } from "./change-sql-precheck-panel";
import {
  ChangeSqlReviewCard,
  resolveCurrentExecutionPlan,
} from "./change-sql-review-card";

const ChangeSqlExecutionPanel = lazy(
  () => import("./sql-execution/change-sql-execution-panel"),
);

export function ChangeDetailView() {
  const t = useTranslations("changes.detail");
  const tChanges = useTranslations("changes");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const { id = "" } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const session = useOperatorSession();

  const isPositiveInt = /^[1-9]\d*$/.test(id);
  const changeId = isPositiveInt ? Number(id) : NaN;
  const validId = isPositiveInt && Number.isSafeInteger(changeId);

  const role = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = role === "admin" || role === "editor";
  const isAdmin = role === "admin";
  const currentUserId = session.identity?.userId;
  const currentUserEmail = session.identity?.email;

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [freezeOverride, setFreezeOverride] = useState(false);
  const [freezeOverrideReason, setFreezeOverrideReason] = useState("");
  const [freezeBlockedHint, setFreezeBlockedHint] = useState(false);
  const [completeOutcome, setCompleteOutcome] =
    useState<ChangeCompleteOutcome>("completed");
  const [outcomeSummary, setOutcomeSummary] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [managedSqlOptIn, setManagedSqlOptIn] = useState(
    searchParams.get("managedSql") === "1",
  );
  const actionCycleRef = useRef(0);

  useEffect(() => {
    actionCycleRef.current += 1;
    setBusyAction(null);
    setActionError(null);
    setFeedback(null);
    setEditOpen(false);
    setFreezeOverride(false);
    setFreezeOverrideReason("");
    setFreezeBlockedHint(false);
    setCompleteOutcome("completed");
    setOutcomeSummary("");
    setCancelReason("");
    setManagedSqlOptIn(searchParams.get("managedSql") === "1");
  }, [changeId, searchParams]);

  useEffect(() => {
    return () => {
      actionCycleRef.current += 1;
    };
  }, []);

  const query = useQuery({
    queryKey: ["change-detail", changeId],
    enabled: validId,
    queryFn: ({ signal }) => getChange(changeId, { signal }),
    refetchInterval: (q) => getScheduledExecutionPollIntervalMs(q.state.data),
  });

  const shouldLoadPlans =
    query.data?.executionKind === "managed_sql" &&
    (query.data.status === "draft" ||
      query.data.status === "pending_approval" ||
      query.data.status === "approved");

  const approvalPlanQuery = useQuery({
    queryKey: sqlExecutionQueryKeys.plans(changeId, 1, 20),
    enabled: validId && shouldLoadPlans,
    queryFn: ({ signal }) =>
      listChangeSQLExecutionPlans(
        changeId,
        { page: 1, pageSize: 20 },
        { signal },
      ),
    retry: false,
  });

  const refsQuery = useQuery({
    queryKey: ["changes-reference-data"],
    enabled: editOpen,
    queryFn: async () => {
      const [environments, teamsRes, resourcesRes] = await Promise.all([
        listEnvironments().catch(() => []),
        listPublicTeams().catch(() => ({ items: [] })),
        listResources({ page: 1, pageSize: 100 }).catch(() => ({
          items: [],
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        })),
      ]);
      return {
        environments,
        teams: teamsRes.items,
        resources: resourcesRes.items,
      };
    },
  });

  if (!validId) return <NotFound />;
  if (query.isError) throw query.error;
  if (query.isPending) return <ConsoleLoading />;
  if (!query.data) return <NotFound />;

  const change = query.data;
  const isManagedSql = change.executionKind === "managed_sql";
  const isSqlChangeType =
    change.changeType === "database_ddl" ||
    change.changeType === "database_dml";
  const showManagedSqlPanel = isManagedSql || managedSqlOptIn || isSqlChangeType;
  const latestApprovalPlan = approvalPlanQuery.data?.items[0] ?? null;
  const hasAttachedPrecheck = Boolean(
    change.latestSqlPrecheck && change.latestSqlPrecheck.id > 0,
  );
  const sqlPlanState = resolveCurrentExecutionPlan(change, latestApprovalPlan);
  const submitBlockedReason =
    change.status === "draft" && isSqlChangeType
      ? !hasAttachedPrecheck
        ? t("submitGuardNoPrecheck")
        : isManagedSql && !sqlPlanState.hasCurrentPlan
          ? sqlPlanState.isPlanSuperseded
            ? t("submitGuardPlanSuperseded")
            : t("submitGuardNoPlan")
          : null
      : null;
  const normalizedUserEmail = currentUserEmail?.trim().toLowerCase() || "";
  const normalizedRequesterEmail =
    change.requesterEmail?.trim().toLowerCase() || "";
  const isRequesterSelf =
    (currentUserId !== undefined && change.requesterUserId === currentUserId) ||
    (normalizedUserEmail.length > 0 &&
      normalizedRequesterEmail.length > 0 &&
      normalizedUserEmail === normalizedRequesterEmail);
  const canWithdraw =
    change.status === "pending_approval" &&
    canMutate &&
    (isAdmin || isRequesterSelf);

  async function runAction(
    targetChangeId: number,
    actionKey: string,
    fn: () => Promise<ChangeRequest>,
    feedbackKeyOrBuilder: string | ((updated: ChangeRequest) => string),
  ) {
    const cycle = ++actionCycleRef.current;
    setActionError(null);
    setFeedback(null);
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
      setFeedback(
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
    <div className="space-y-6" data-testid="change-detail-page">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <Link
              href="/changes"
              data-testid="change-back-link"
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToChanges")}
            </Link>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <span className="font-mono text-sm text-foreground">
              {change.changeKey}
            </span>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHeader
        eyebrow={tChanges("eyebrow")}
        title={`${change.changeKey} · ${change.title}`}
        description={
          <span className="whitespace-pre-wrap">{change.description}</span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ChangeStatusBadge status={change.status} />
            <ChangeRiskBadge riskLevel={change.riskLevel} />
            <ChangeTypeBadge changeType={change.changeType} />
            <ChangeExecutionKindBadge executionKind={change.executionKind} />
            {change.actorMachinePrincipalId ? (
              <Badge
                variant="outline"
                data-testid="change-agent-origin-badge"
                className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200"
              >
                {tChanges("agentOriginBadge")}
              </Badge>
            ) : null}
          </div>
        }
      />

      {feedback ? (
        <div
          role="status"
          data-testid="change-detail-feedback"
          className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300"
        >
          {feedback}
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

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="space-y-4">
          <ChangeSqlReviewCard
            change={change}
            latestExecutionPlan={latestApprovalPlan}
            canMutate={canMutate}
          />

          {change.approvalWorkflow &&
          (!canMutate || change.status !== "pending_approval") ? (
            <ApprovalWorkflowStepper workflow={change.approvalWorkflow} />
          ) : null}

          {change.rollbackPlan ? (
            <div className="space-y-1 rounded-lg border border-border bg-card p-3.5 text-xs">
              <p className="font-semibold text-foreground">
                {t("fields.rollbackPlan")}
              </p>
              <p className="whitespace-pre-wrap font-mono text-muted-foreground">
                {change.rollbackPlan}
              </p>
            </div>
          ) : null}

          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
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
              {change.approvalExpiresAt ? (
                <div data-testid="change-approval-expires-at">
                  <span className="font-medium text-foreground">
                    {t("fields.approvalExpires")}:{" "}
                  </span>
                  {formatDateTime(change.approvalExpiresAt, locale)}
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
              {change.approvedSqlExecutionPlanId ? (
                <div>
                  <span className="font-medium text-foreground">
                    {t("approvedSqlExecutionPlanLabel")}:{" "}
                  </span>
                  #{change.approvedSqlExecutionPlanId}
                </div>
              ) : null}
              {change.linkedIncidentId ? (
                <div>
                  <span className="font-medium text-foreground">
                    {t("fields.linkedIncident")}:{" "}
                  </span>
                  <Link
                    href={`/incidents/${change.linkedIncidentId}`}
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

          {change.rejectionReason ? (
            <div
              data-testid="change-rejection-reason"
              className="rounded-lg border border-rose-500/35 bg-rose-500/5 p-3 text-xs"
            >
              <p className="font-semibold text-destructive">
                {t("fields.rejectionReason")}
                {change.rejectedByDisplayName || change.rejectedByEmail
                  ? ` · ${change.rejectedByDisplayName || change.rejectedByEmail}`
                  : ""}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap text-foreground">
                {change.rejectionReason}
              </p>
            </div>
          ) : null}

          {change.outcomeSummary ? (
            <div
              data-testid="change-outcome-summary"
              className="rounded-lg border border-border bg-muted/30 p-3 text-xs"
            >
              <p className="font-semibold text-foreground">
                {t("fields.outcomeSummary")}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
                {change.outcomeSummary}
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

          {canMutate ? (
            <div className="space-y-4">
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
                      onClick={() => setEditOpen(true)}
                    >
                      <Pencil className="mr-1.5 size-3.5" aria-hidden />
                      {t("actions.editDraft")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      data-testid="change-action-submit"
                      disabled={busyAction !== null || Boolean(submitBlockedReason)}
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
                    isAdmin={isAdmin}
                    currentUserId={currentUserId}
                    currentUserEmail={currentUserEmail}
                    busyAction={busyAction}
                    latestExecutionPlan={latestApprovalPlan}
                    planLoading={
                      isManagedSql &&
                      (approvalPlanQuery.isPending || approvalPlanQuery.isFetching)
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
                              (updated.approvalWorkflow?.currentStageOrder &&
                              updated.approvalWorkflow.currentStageOrder > 1
                                ? updated.approvalWorkflow.currentStageOrder - 1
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
                <div
                  data-testid="change-managed-sql-controls-replaced"
                  className="flex items-start gap-2 rounded-lg border border-primary/35 bg-primary/5 p-3 text-xs text-foreground"
                >
                  <DatabaseZap
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    aria-hidden
                  />
                  <span>{t("managedSqlConsoleHint")}</span>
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
                  {isAdmin ? (
                    <div className="space-y-2 rounded-md border border-border/80 bg-muted/20 p-2.5">
                      <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <input
                          type="checkbox"
                          data-testid="change-freeze-override-toggle"
                          checked={freezeOverride}
                          onChange={(e) => setFreezeOverride(e.target.checked)}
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
                          placeholder={t("placeholders.freezeOverrideReason")}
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
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label={t("fields.cancelReason")}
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
        </div>

        <div className="space-y-4">
          <ChangeSqlPrecheckPanel
            key={change.id}
            change={change}
            canMutate={canMutate}
            onPrecheckAttached={() => {
              void query.refetch();
            }}
          />

          {showManagedSqlPanel ? (
            <Suspense fallback={<Skeleton className="h-44 w-full" />}>
              <ChangeSqlExecutionPanel
                key={`exec-${change.id}`}
                change={change}
                canMutate={canMutate}
                isAdmin={isAdmin}
                onChangeMutated={() => {
                  void query.refetch();
                }}
              />
            </Suspense>
          ) : null}
        </div>
      </div>

      {editOpen ? (
        <ChangeFormDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          editing={change}
          environments={refsQuery.data?.environments ?? []}
          teams={refsQuery.data?.teams ?? []}
          resources={refsQuery.data?.resources ?? []}
          onSaved={async (updated) => {
            setEditOpen(false);
            setFeedback(
              tChanges("feedback.updated", { key: updated.changeKey }),
            );
            await queryClient.invalidateQueries({
              queryKey: ["change-detail", change.id],
            });
          }}
        />
      ) : null}
    </div>
  );
}
