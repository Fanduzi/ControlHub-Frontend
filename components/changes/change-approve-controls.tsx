"use client";

import { useEffect, useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  ChangeRequest,
  ChangeRequestApproveRequest,
} from "@/types/change";

export type ChangeApproveControlsProps = {
  change: ChangeRequest;
  isAdmin: boolean;
  currentUserId?: number;
  busyAction: string | null;
  onApprove: (input: ChangeRequestApproveRequest) => void;
  onReject: (reason?: string) => void;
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
  busyAction,
  onApprove,
  onReject,
}: ChangeApproveControlsProps) {
  const t = useTranslations("changes.detail");

  const latestPrecheck = change.latestSqlPrecheck ?? null;
  const latestPrecheckId = latestPrecheck?.id ?? null;
  const hasCriticalSql = Boolean(latestPrecheck?.hasCriticalFindings);

  const [approvalTtlHours, setApprovalTtlHours] = useState("24");
  const [ackCriticalSql, setAckCriticalSql] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  // Reset acknowledgement whenever the record or latest precheck ID changes
  // so an acknowledgement for an older precheck can never bleed into a newer one.
  useEffect(() => {
    setAckCriticalSql(false);
    setRejectReason("");
    setApprovalTtlHours("24");
  }, [change.id, latestPrecheckId]);

  const isRequesterSelf =
    currentUserId !== undefined && change.requesterUserId === currentUserId;
  const isPrecheckAuthorSelf =
    currentUserId !== undefined &&
    latestPrecheck !== null &&
    latestPrecheck.createdByUserId === currentUserId;
  const sodBlocked = isRequesterSelf || isPrecheckAuthorSelf;

  const approveDisabled =
    busyAction !== null ||
    sodBlocked ||
    (hasCriticalSql && (!isAdmin || !ackCriticalSql));

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
      <p className="text-xs text-muted-foreground">{t("twoPersonNotice")}</p>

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

      {hasCriticalSql && latestPrecheck ? (
        isAdmin ? (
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
              ...(hasCriticalSql && isAdmin && ackCriticalSql && latestPrecheck
                ? {
                    acknowledgeCriticalSql: true,
                    criticalPrecheckId: latestPrecheck.id,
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
          onClick={() => onReject(rejectReason.trim() || undefined)}
        >
          <XCircle className="mr-1.5 size-3.5" aria-hidden />
          <StablePendingLabel
            pending={busyAction === "reject"}
            idle={t("actions.reject")}
            pendingLabel={t("actions.rejecting")}
          />
        </Button>
      </div>
    </div>
  );
}
