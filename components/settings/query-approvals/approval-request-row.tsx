"use client";

import { useTranslations } from "use-intl";
import {
  Clock,
  Database,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  formatAccessRequestScope,
  type QueryAccessRequest,
} from "@/types/query-access-request";
import { STATUS_BADGE_CLASSES, type ActiveDecision, type ApprovalTab } from "./types";

export function ApprovalRequestRow({
  request: req,
  isAdmin,
  activeTab,
  locale,
  cancelingId,
  onStartDecision,
  onCancelRequest,
}: {
  request: QueryAccessRequest;
  isAdmin: boolean;
  activeTab: ApprovalTab;
  locale: AppLocale;
  cancelingId: number | null;
  onStartDecision: (decision: ActiveDecision) => void;
  onCancelRequest: (request: QueryAccessRequest) => void;
}) {
  const t = useTranslations("queryApprovals");
  const isQueueView = isAdmin && activeTab === "queue";
  const canReview = isQueueView && req.effectiveStatus === "pending";
  const canRevoke = isQueueView && req.effectiveStatus === "active";
  const canCancel = activeTab === "mine" && req.effectiveStatus === "pending";
  const scopeBadge = formatAccessRequestScope(req);

  return (
    <li
      data-testid={`query-approval-row-${req.id}`}
      className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-start lg:justify-between"
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <Database
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden
            />
            {req.targetDisplayName}
          </span>
          <Badge variant="outline" className="font-mono text-xs">
            {req.targetEngine}
          </Badge>
          <Badge
            variant={req.kind === "disclosure_reveal" ? "outline" : "secondary"}
            className={cn(
              "text-xs",
              req.kind === "disclosure_reveal" &&
                "border-amber-500/45 bg-amber-500/10 text-amber-900 dark:text-amber-200",
            )}
          >
            {t(`kind.${req.kind}`)}
          </Badge>
          <Badge
            variant="outline"
            className={cn(
              "text-xs",
              STATUS_BADGE_CLASSES[req.effectiveStatus],
            )}
          >
            {t(`status.${req.effectiveStatus}`)}
          </Badge>
          {scopeBadge ? (
            <span
              data-testid={`query-approval-scope-${req.id}`}
              className="rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-xs text-muted-foreground"
            >
              {scopeBadge}
            </span>
          ) : null}
          {req.actorMachinePrincipalId ? (
            <Badge
              variant="outline"
              data-testid={`query-approval-agent-origin-${req.id}`}
              className="border-amber-500/50 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200"
            >
              {t("agentOriginBadge")}
            </Badge>
          ) : null}
        </div>

        <p className="break-words text-sm text-foreground">{req.reason}</p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>
            {t("fields.requester")}:{" "}
            <span className="font-medium text-foreground">
              {req.requesterEmail}
            </span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3" aria-hidden />
            {t("fields.requestedDuration")}:{" "}
            {t(`duration.${req.requestedDurationMinutes}`)}
          </span>
          {req.approvedDurationMinutes ? (
            <span>
              {t("fields.approvedDuration")}:{" "}
              {t(`duration.${req.approvedDurationMinutes}`)}
            </span>
          ) : null}
          <span suppressHydrationWarning>
            {t("fields.createdAt")}: {formatDateTime(req.createdAt, locale)}
          </span>
          {req.expiresAt ? (
            <span suppressHydrationWarning>
              {t("fields.expiresAt")}: {formatDateTime(req.expiresAt, locale)}
            </span>
          ) : null}
          {req.revokedAt ? (
            <span suppressHydrationWarning>
              {t("fields.revokedAt")}: {formatDateTime(req.revokedAt, locale)}
            </span>
          ) : null}
        </div>

        {req.reviewerEmail || req.decisionNote ? (
          <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
            {req.reviewerEmail ? (
              <span className="mr-3">
                {t("fields.reviewer")}:{" "}
                <span className="font-medium text-foreground">
                  {req.reviewerEmail}
                </span>
              </span>
            ) : null}
            {req.decisionNote ? (
              <span className="break-words">
                {t("fields.decisionNote")}:{" "}
                <span className="text-foreground">{req.decisionNote}</span>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {canReview ? (
          <>
            <Button
              type="button"
              size="sm"
              data-testid={`query-approval-approve-${req.id}`}
              onClick={() => onStartDecision({ mode: "approve", request: req })}
            >
              <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.approve")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid={`query-approval-reject-${req.id}`}
              onClick={() => onStartDecision({ mode: "reject", request: req })}
            >
              <XCircle className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.reject")}
            </Button>
          </>
        ) : null}

        {canRevoke ? (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            data-testid={`query-approval-revoke-${req.id}`}
            onClick={() => onStartDecision({ mode: "revoke", request: req })}
          >
            <ShieldAlert className="mr-1.5 size-3.5" aria-hidden />
            {t("actions.revoke")}
          </Button>
        ) : null}

        {canCancel ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid={`query-approval-cancel-${req.id}`}
            disabled={cancelingId === req.id}
            onClick={() => onCancelRequest(req)}
          >
            {cancelingId === req.id ? (
              <>
                <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
                {t("actions.canceling")}
              </>
            ) : (
              t("actions.cancel")
            )}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
