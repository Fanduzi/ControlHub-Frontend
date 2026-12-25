"use client";

import { useEffect, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldBan,
  XCircle,
} from "lucide-react";
import { useTranslations } from "use-intl";

import {
  ApprovalWorkflowStepper,
  localizeWorkflowBlockedReason,
} from "@/components/approvals/approval-workflow-stepper";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { copyToClipboard } from "@/lib/clipboard";
import type {
  ChangeRequest,
  ChangeRequestApproveRequest,
} from "@/types/change";
import type { ChangeSQLExecutionPlan } from "@/types/sql-execution";

export type ChangeApproveControlsProps = {
  change: ChangeRequest;
  isAdmin: boolean;
  currentUserId?: number;
  currentUserEmail?: string;
  busyAction: string | null;
  latestExecutionPlan?: ChangeSQLExecutionPlan | null;
  planLoading?: boolean;
  planError?: boolean;
  onRetryPlan?: () => void;
  onApprove: (input: ChangeRequestApproveRequest) => void;
  onReject: (
    reason?: string,
    expectedStageOrder?: number,
    expectedWorkflowRound?: number,
  ) => void;
};

/**
 * Shared pending-approval action panel for both ChangeDetailSheet and the
 * dedicated `/changes/:id` page. Enforces fail-closed Admin critical-SQL
 * acknowledgement and surfaces Separation-of-Duties notices clearly.
 */
export function ChangeApproveControls({
  change,
  isAdmin,
  currentUserId,
  currentUserEmail,
  busyAction,
  latestExecutionPlan = null,
  planLoading = false,
  planError = false,
  onRetryPlan,
  onApprove,
  onReject,
}: ChangeApproveControlsProps) {
  const t = useTranslations("changes.detail");
  const tSqlModes = useTranslations("sqlExecution.modes");
  const tWorkflow = useTranslations("approvalWorkflows.stepper");

  const isManagedSql = change.executionKind === "managed_sql";
  const latestPrecheck = change.latestSqlPrecheck ?? null;
  const latestPrecheckId = latestPrecheck?.id ?? null;
  const hasCriticalSql = Boolean(latestPrecheck?.hasCriticalFindings);
  const planRejected = latestExecutionPlan?.externalAudit?.verdict === "reject";
  const workflow = change.approvalWorkflow ?? null;
  const hasWorkflowStages = Boolean(workflow && workflow.steps.length > 0);
  const isFinalStage =
    !hasWorkflowStages ||
    workflow?.currentStageOrder === null ||
    workflow?.currentStageOrder === undefined ||
    workflow.currentStageOrder >= workflow.totalStages;

  const [approvalTtlHours, setApprovalTtlHours] = useState("24");
  const [ackCriticalSql, setAckCriticalSql] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [copyFailedUrl, setCopyFailedUrl] = useState<string | null>(null);

  // Reset acknowledgement whenever the record or latest precheck ID changes
  // so an acknowledgement for an older precheck can never bleed into a newer one.
  useEffect(() => {
    setAckCriticalSql(false);
    setRejectReason("");
    setApprovalTtlHours("24");
    setCopiedLink(false);
    setCopyFailedUrl(null);
  }, [change.id, latestPrecheckId]);

  const normalizedUserEmail = currentUserEmail?.trim().toLowerCase() || "";
  const normalizedRequesterEmail =
    change.requesterEmail?.trim().toLowerCase() || "";
  const isRequesterSelfByEmail =
    normalizedUserEmail.length > 0 &&
    normalizedRequesterEmail.length > 0 &&
    normalizedUserEmail === normalizedRequesterEmail;

  const isRequesterSelf =
    (currentUserId !== undefined && change.requesterUserId === currentUserId) ||
    isRequesterSelfByEmail;
  const isPrecheckAuthorSelf =
    currentUserId !== undefined &&
    latestPrecheck !== null &&
    latestPrecheck.createdByUserId === currentUserId;
  const isPlanAuthorSelf =
    currentUserId !== undefined &&
    isManagedSql &&
    latestExecutionPlan !== null &&
    latestExecutionPlan.createdByUserId === currentUserId;
  const sodBlocked =
    isRequesterSelf || isPrecheckAuthorSelf || isPlanAuthorSelf;

  // Fail-closed SoD gating: never expose Approve OR Reject while Managed SQL
  // plan authorship is still loading, failed to load, or when numeric operator
  // identity is unavailable to verify precheck/plan authorship.
  const planAuthorshipLoading = isManagedSql && planLoading;
  const planAuthorshipError = isManagedSql && !planLoading && planError;
  const actorEligible = hasWorkflowStages
    ? Boolean(workflow?.canApproveCurrentStage)
    : isAdmin;
  const authorshipUnverified =
    actorEligible &&
    !sodBlocked &&
    currentUserId === undefined &&
    (isManagedSql || latestPrecheck !== null || latestExecutionPlan !== null);

  const canActOnApproval =
    actorEligible &&
    !sodBlocked &&
    !planAuthorshipLoading &&
    !planAuthorshipError &&
    !authorshipUnverified;

  const managedSqlPlanBlocked =
    isManagedSql &&
    (planLoading || planError || !latestExecutionPlan || planRejected);

  const criticalSqlAckRequired = hasCriticalSql && isFinalStage;
  const approveDisabled =
    busyAction !== null ||
    !canActOnApproval ||
    managedSqlPlanBlocked ||
    (criticalSqlAckRequired && (!isAdmin || !ackCriticalSql));

  async function handleCopyChangeLink() {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/changes/${change.id}`;
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopyFailedUrl(null);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } else {
      setCopiedLink(false);
      setCopyFailedUrl(url);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
      {workflow ? <ApprovalWorkflowStepper workflow={workflow} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t("twoPersonNotice")}</p>
        {isManagedSql ? (
          <Badge
            variant="outline"
            data-testid="change-managed-sql-im-disabled-badge"
            className="border-amber-500/50 bg-amber-500/12 text-[11px] text-amber-900 dark:text-amber-200"
          >
            <ShieldBan className="mr-1 size-3" aria-hidden />
            {t("managedSqlImApprovalDisabled")}
          </Badge>
        ) : null}
      </div>

      {isManagedSql ? (
        planLoading ? (
          <p
            data-testid="change-approval-authorship-loading"
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            {t("managedSqlApprovalPlanLoading")}
          </p>
        ) : planError ? (
          <div
            role="alert"
            data-testid="change-approval-authorship-error"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs font-medium text-destructive"
          >
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
              {t("managedSqlApprovalPlanLoadError")}
            </span>
            {onRetryPlan ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="change-approval-authorship-retry"
                onClick={onRetryPlan}
              >
                <RefreshCw className="mr-1 size-3" aria-hidden />
                {t("retryAuthorshipCheck")}
              </Button>
            ) : null}
          </div>
        ) : !latestExecutionPlan ? (
          <div
            role="alert"
            data-testid="change-managed-sql-plan-missing"
            className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs font-medium text-destructive"
          >
            {t("managedSqlApprovalPlanMissing")}
          </div>
        ) : planRejected ? (
          <div
            role="alert"
            data-testid="change-managed-sql-plan-rejected"
            className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs font-medium text-destructive"
          >
            {t("managedSqlApprovalPlanRejected")}
          </div>
        ) : (
          <p
            data-testid="change-managed-sql-plan-binding"
            className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-2 font-mono text-[11px] text-foreground"
          >
            {t("managedSqlApprovalPlanBinding", {
              precheckId: latestExecutionPlan.precheckId,
              planId: latestExecutionPlan.id,
              mode: tSqlModes(latestExecutionPlan.executionMode),
              sha: latestExecutionPlan.planSha256.slice(0, 12),
            })}
          </p>
        )
      ) : null}

      {isRequesterSelf ? (
        <div
          role="status"
          data-testid="change-sod-requester-notice"
          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{t("sodSelfApproveRequester")}</span>
        </div>
      ) : null}

      {isPrecheckAuthorSelf && latestPrecheck ? (
        <div
          role="status"
          data-testid="change-sod-precheck-author-notice"
          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {t("sodSelfApprovePrecheckAuthor", { id: latestPrecheck.id })}
          </span>
        </div>
      ) : null}

      {isPlanAuthorSelf && latestExecutionPlan ? (
        <div
          role="status"
          data-testid="change-sod-plan-author-notice"
          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {t("sodSelfApprovePlanAuthor", { id: latestExecutionPlan.id })}
          </span>
        </div>
      ) : null}

      {hasCriticalSql && latestPrecheck ? (
        !isFinalStage ? (
          <div
            role="status"
            data-testid="change-critical-sql-final-stage-notice"
            className="flex items-start gap-2 rounded-md border border-amber-500/45 bg-amber-500/10 p-2.5 text-xs font-medium text-amber-900 dark:text-amber-200"
          >
            <AlertOctagon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t("criticalSqlFinalStageNotice")}</span>
          </div>
        ) : isAdmin ? (
          <div
            data-testid="change-critical-sql-ack-box"
            className="space-y-2 rounded-md border border-rose-500/45 bg-rose-500/10 p-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertOctagon className="size-4 shrink-0" aria-hidden />
              {t("criticalSqlAckTitle")}
            </p>
            <label className="flex items-start gap-2 font-medium">
              <input
                type="checkbox"
                data-testid="change-critical-sql-ack-checkbox"
                checked={ackCriticalSql}
                onChange={(e) => setAckCriticalSql(e.target.checked)}
                disabled={busyAction !== null || sodBlocked}
                className="mt-0.5"
              />
              <span>
                {t("criticalSqlAckCheckbox", { id: latestPrecheck.id })}
              </span>
            </label>
          </div>
        ) : (
          <div
            role="alert"
            data-testid="change-critical-sql-admin-required"
            className="flex items-start gap-2 rounded-md border border-rose-500/45 bg-rose-500/10 p-2.5 text-xs font-medium text-rose-800 dark:text-rose-200"
          >
            <AlertOctagon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {t("criticalSqlAdminRequired", { id: latestPrecheck.id })}
            </span>
          </div>
        )
      ) : null}

      {canActOnApproval ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <label
                htmlFor={`change-approval-ttl-${change.id}`}
                className="text-[11px] font-medium text-muted-foreground"
              >
                {t("fields.approvalTtlHours")}
              </label>
              <Input
                id={`change-approval-ttl-${change.id}`}
                type="number"
                min={1}
                max={168}
                value={approvalTtlHours}
                onChange={(e) => setApprovalTtlHours(e.target.value)}
                className="h-8 w-28"
                disabled={busyAction !== null}
              />
            </div>
            <Button
              type="button"
              size="sm"
              data-testid="change-action-approve"
              disabled={approveDisabled}
              onClick={() => {
                const ttl = Number.parseInt(approvalTtlHours, 10);
                onApprove({
                  ...(Number.isInteger(ttl) && ttl >= 1 && ttl <= 168
                    ? { approvalTtlHours: ttl }
                    : {}),
                  ...(criticalSqlAckRequired &&
                  isAdmin &&
                  ackCriticalSql &&
                  latestPrecheck
                    ? {
                        acknowledgeCriticalSql: true,
                        criticalPrecheckId: latestPrecheck.id,
                      }
                    : {}),
                  ...(isManagedSql && latestExecutionPlan
                    ? {
                        expectedPrecheckId: latestExecutionPlan.precheckId,
                        expectedPlanSha256: latestExecutionPlan.planSha256,
                      }
                    : {}),
                  ...(workflow?.currentStageOrder
                    ? {
                        expectedStageOrder: workflow.currentStageOrder,
                        ...(typeof workflow.workflowRound === "number" &&
                        workflow.workflowRound > 0
                          ? { expectedWorkflowRound: workflow.workflowRound }
                          : {}),
                      }
                    : {}),
                });
              }}
            >
              <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={busyAction === "approve"}
                idle={t("actions.approve")}
                pendingLabel={t("actions.approving")}
              />
            </Button>
          </div>

          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <Input
              aria-label={t("fields.rejectionReason")}
              data-testid="change-reject-reason-input"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={t("placeholders.rejectionReason")}
              className="h-8 min-w-[200px] flex-1"
              disabled={busyAction !== null}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="change-action-reject"
              disabled={busyAction !== null}
              onClick={() => {
                const trimmed = rejectReason.trim() || undefined;
                if (workflow?.currentStageOrder) {
                  const round =
                    typeof workflow.workflowRound === "number" &&
                    workflow.workflowRound > 0
                      ? workflow.workflowRound
                      : undefined;
                  onReject(trimmed, workflow.currentStageOrder, round);
                } else {
                  onReject(trimmed);
                }
              }}
            >
              <XCircle className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={busyAction === "reject"}
                idle={t("actions.reject")}
                pendingLabel={t("actions.rejecting")}
              />
            </Button>
          </div>
        </>
      ) : planAuthorshipLoading || planAuthorshipError ? null : (
        <div
          role="status"
          data-testid="change-approval-readonly-notice"
          className="space-y-2 rounded-md border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {sodBlocked
                ? t("approvalWaitingSodNotice")
                : authorshipUnverified
                  ? t("approvalAuthorshipUnverifiedNotice")
                  : hasWorkflowStages && workflow?.cannotApproveReason
                    ? localizeWorkflowBlockedReason(
                        tWorkflow,
                        workflow.cannotApproveReason,
                      )
                    : hasWorkflowStages
                      ? t("approvalStageBlockedNotice")
                      : t("approvalWaitingAdminNotice")}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="change-copy-approval-link"
              onClick={() => void handleCopyChangeLink()}
            >
              {copiedLink ? (
                <Check className="mr-1 size-3 text-emerald-600" aria-hidden />
              ) : (
                <Copy className="mr-1 size-3" aria-hidden />
              )}
              {copiedLink ? t("copiedChangeLink") : t("copyChangeLink")}
            </Button>
          </div>
          {copyFailedUrl ? (
            <div className="space-y-1">
              <p className="text-[11px] text-amber-800 dark:text-amber-200">
                {t("copyChangeLinkFallback")}
              </p>
              <Input
                readOnly
                value={copyFailedUrl}
                aria-label={t("copyChangeLink")}
                data-testid="change-copy-approval-link-fallback"
                onFocus={(e) => e.currentTarget.select()}
                className="h-7 font-mono text-[11px]"
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
