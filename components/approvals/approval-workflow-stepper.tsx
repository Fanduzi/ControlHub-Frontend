"use client";

import {
  CheckCircle2,
  Clock,
  FastForward,
  GitMerge,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  ApprovalWorkflowProgress,
  ApprovalWorkflowStepStatus,
} from "@/types/approval-workflow";

const STEP_STATUS_STYLE: Record<ApprovalWorkflowStepStatus, string> = {
  pending:
    "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
  approved:
    "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
  rejected:
    "border-rose-500/45 bg-rose-500/10 text-rose-800 dark:text-rose-200",
  skipped: "border-border bg-muted/50 text-muted-foreground",
};

function StepIcon({ status }: { status: ApprovalWorkflowStepStatus }) {
  switch (status) {
    case "approved":
      return (
        <CheckCircle2
          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden
        />
      );
    case "rejected":
      return (
        <XCircle
          className="size-3.5 shrink-0 text-rose-600 dark:text-rose-400"
          aria-hidden
        />
      );
    case "skipped":
      return (
        <FastForward
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-hidden
        />
      );
    case "pending":
    default:
      return (
        <Clock
          className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden
        />
      );
  }
}

export function localizeWorkflowBlockedReason(
  t: ReturnType<typeof useTranslations<"approvalWorkflows.stepper">>,
  reason?: string | null,
): string {
  const code = (reason ?? "").trim();
  if (code && t.has(`blockedReasons.${code}`)) {
    return t(`blockedReasons.${code}`);
  }
  return t("blockedReasons.fallback");
}

export type ApprovalWorkflowStepperProps = {
  workflow: ApprovalWorkflowProgress | null | undefined;
  compact?: boolean;
  className?: string;
};

export function ApprovalWorkflowStepper({
  workflow,
  compact = false,
  className,
}: ApprovalWorkflowStepperProps) {
  const t = useTranslations("approvalWorkflows.stepper");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  if (!workflow || (workflow.steps.length === 0 && !workflow.autoApproved)) {
    return null;
  }

  const orderedSteps = [...workflow.steps].sort(
    (a, b) => a.stageOrder - b.stageOrder,
  );
  const totalStages =
    typeof workflow.totalStages === "number" && workflow.totalStages > 0
      ? workflow.totalStages
      : orderedSteps.length;
  const completedStages = orderedSteps.filter(
    (step) =>
      step.status === "approved" ||
      (step.status === "skipped" &&
        step.decisionNote === "auto_approved_by_policy"),
  ).length;

  return (
    <div
      data-testid="approval-workflow-stepper"
      className={cn(
        "space-y-2 rounded-lg border border-border bg-muted/20",
        compact ? "p-2.5 text-[11px]" : "p-3 text-xs",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <GitMerge className="size-3.5 text-primary" aria-hidden />
          <span className="font-semibold text-foreground">
            {workflow.policyName || t("title")}
          </span>
          {workflow.autoApproved ? (
            <Badge
              variant="outline"
              data-testid="approval-workflow-auto-approved-badge"
              className="gap-1 border-emerald-500/45 bg-emerald-500/12 text-[10px] text-emerald-800 dark:text-emerald-300"
            >
              <Sparkles className="size-2.5" aria-hidden />
              {t("autoApprovedBadge")}
            </Badge>
          ) : (
            <Badge
              variant="outline"
              data-testid="approval-workflow-stage-fraction"
              className="font-mono text-[10px]"
            >
              {t("stageFraction", {
                completed: completedStages,
                total: totalStages,
              })}
            </Badge>
          )}
        </div>
      </div>

      {orderedSteps.length > 0 ? (
        <ol
          className={cn(
            "grid gap-2",
            orderedSteps.length === 1
              ? "grid-cols-1"
              : orderedSteps.length === 2
                ? "sm:grid-cols-2"
                : "sm:grid-cols-3",
          )}
        >
          {orderedSteps.map((step) => {
            const isCurrent =
              step.status === "pending" &&
              workflow.currentStageOrder === step.stageOrder;
            const deciderLabel =
              step.decidedByDisplayName ||
              step.decidedByEmail ||
              (step.decidedByUserId ? `#${step.decidedByUserId}` : null);
            const isAutoApprovedStep =
              step.decisionNote === "auto_approved_by_policy" ||
              (workflow.autoApproved && step.status === "skipped");
            const trimmedLabel = (step.stageLabel ?? "").trim();
            const displayStageLabel =
              isAutoApprovedStep &&
              (!trimmedLabel || trimmedLabel === "Auto-Approved")
                ? t("autoApprovedStepLabel")
                : step.stageLabel;
            const localizedNote =
              step.decisionNote === "auto_approved_by_policy"
                ? t("autoApprovedNote")
                : step.decisionNote;
            const approverKindLabel = t.has(`approverKinds.${step.approverKind}`)
              ? t(`approverKinds.${step.approverKind}`)
              : step.approverKind;

            return (
              <li
                key={`${step.stageOrder}-${step.id ?? step.stageLabel}`}
                data-testid={`approval-workflow-step-${step.stageOrder}`}
                data-step-status={step.status}
                data-current-stage={isCurrent ? "true" : "false"}
                className={cn(
                  "space-y-1 rounded-md border bg-background p-2",
                  isCurrent
                    ? "border-primary/60 bg-primary/[0.04] ring-1 ring-primary/35"
                    : "border-border",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                    <StepIcon status={step.status} />
                    <span>
                      {step.stageOrder}. {displayStageLabel}
                    </span>
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px]",
                      STEP_STATUS_STYLE[step.status],
                    )}
                  >
                    {t(`statuses.${step.status}`)}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                  <Badge variant="secondary" className="text-[10px]">
                    {approverKindLabel}
                  </Badge>
                  {step.approverKind !== "admin" ? (
                    <span>
                      {step.approverTeamName
                        ? step.approverTeamName
                        : step.approverTeamId
                          ? `#${step.approverTeamId}`
                          : t("owningTeamFallback")}
                    </span>
                  ) : null}
                  {isCurrent ? (
                    <Badge
                      variant="outline"
                      className="ml-auto border-primary/50 bg-primary/10 text-[10px] text-primary"
                    >
                      {t("currentStageBadge")}
                    </Badge>
                  ) : null}
                </div>

                {deciderLabel || step.decidedAt ? (
                  <p className="text-[10px] text-muted-foreground">
                    {deciderLabel
                      ? t("decidedBy", { actor: deciderLabel })
                      : null}
                    {deciderLabel && step.decidedAt ? " · " : null}
                    {step.decidedAt
                      ? formatDateTime(step.decidedAt, locale)
                      : null}
                  </p>
                ) : null}

                {localizedNote ? (
                  <p className="break-words text-[10px] text-foreground/85">
                    {localizedNote}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}

      {!workflow.autoApproved &&
      workflow.currentStageOrder &&
      !workflow.canApproveCurrentStage &&
      workflow.cannotApproveReason ? (
        <div
          role="status"
          data-testid="approval-workflow-blocked-reason"
          className="flex items-start gap-1.5 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-900 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            {localizeWorkflowBlockedReason(t, workflow.cannotApproveReason)}
          </span>
        </div>
      ) : null}
    </div>
  );
}
