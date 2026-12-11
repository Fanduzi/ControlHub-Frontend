"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Pencil,
  Play,
  Send,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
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
} from "@/services/changes";
import type { ChangeCompleteOutcome, ChangeRequest } from "@/types/change";
import {
  ChangeRiskBadge,
  ChangeStatusBadge,
  ChangeTypeBadge,
} from "./change-badges";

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
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [approvalTtlHours, setApprovalTtlHours] = useState("24");
  const [rejectReason, setRejectReason] = useState("");
  const [freezeOverride, setFreezeOverride] = useState(false);
  const [freezeOverrideReason, setFreezeOverrideReason] = useState("");
  const [freezeBlockedHint, setFreezeBlockedHint] = useState(false);
  const [completeOutcome, setCompleteOutcome] =
    useState<ChangeCompleteOutcome>("completed");
  const [outcomeSummary, setOutcomeSummary] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  useEffect(() => {
    setActionError(null);
    setRejectReason("");
    setFreezeOverride(false);
    setFreezeOverrideReason("");
    setFreezeBlockedHint(false);
    setCompleteOutcome("completed");
    setOutcomeSummary("");
    setCancelReason("");
    setApprovalTtlHours("24");
  }, [changeId, open]);

  const query = useQuery({
    queryKey: ["change-detail", changeId],
    enabled: open && changeId !== null,
    queryFn: ({ signal }) => getChange(changeId!, { signal }),
  });

  const change = query.data ?? null;

  async function runAction(
    actionKey: string,
    fn: () => Promise<ChangeRequest>,
    feedbackKey: string,
  ) {
    setActionError(null);
    setBusyAction(actionKey);
    try {
      const updated = await fn();
      setFreezeBlockedHint(false);
      onUpdated(updated, t(`feedback.${feedbackKey}`, { key: updated.changeKey }));
      await query.refetch();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "change_freeze_active") {
          setFreezeBlockedHint(true);
        }
        setActionError(controlledErrorCopy(tErrors, err));
      } else {
        setActionError(tErrors("unexpected"));
      }
    } finally {
      setBusyAction(null);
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
                    #{change.requesterUserId}
                  </div>
                  {change.approvedAt ? (
                    <div>
                      <span className="font-medium text-foreground">
                        {t("fields.approved")}:{" "}
                      </span>
                      #{change.approvedByUserId} ·{" "}
                      {formatDateTime(change.approvedAt, locale)}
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
                        #{change.resourceId}
                        <ExternalLink className="size-3" aria-hidden />
                      </Link>
                    </div>
                  ) : null}
                </div>
              </div>

              {change.rollbackPlan ? (
                <div className="space-y-1 rounded-lg border border-border p-3 text-xs">
                  <p className="font-semibold text-foreground">
                    {t("fields.rollbackPlan")}
                  </p>
                  <p className="whitespace-pre-wrap text-muted-foreground">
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

              {canMutate ? (
                <div className="space-y-4 border-t border-border pt-4">
                  <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {t("actionsTitle")}
                  </h4>

                  {change.status === "draft" ? (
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
                        disabled={busyAction !== null}
                        onClick={() =>
                          void runAction(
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
                  ) : null}

                  {change.status === "pending_approval" ? (
                    <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
                      <p className="text-xs text-muted-foreground">
                        {t("twoPersonNotice")}
                      </p>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="space-y-1">
                          <label
                            htmlFor="change-approval-ttl"
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            {t("fields.approvalTtlHours")}
                          </label>
                          <Input
                            id="change-approval-ttl"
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
                          disabled={busyAction !== null}
                          onClick={() => {
                            const ttl = Number.parseInt(approvalTtlHours, 10);
                            void runAction(
                              "approve",
                              () =>
                                approveChange(change.id, {
                                  ...(Number.isInteger(ttl) && ttl >= 1 && ttl <= 168
                                    ? { approvalTtlHours: ttl }
                                    : {}),
                                }),
                              "approved",
                            );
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
                          onClick={() =>
                            void runAction(
                              "reject",
                              () =>
                                rejectChange(change.id, {
                                  reason: rejectReason.trim() || undefined,
                                }),
                              "rejected",
                            )
                          }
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
                  ) : null}

                  {change.status === "approved" ? (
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

                  {change.status === "executing" ? (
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
                  change.status === "approved" ||
                  change.status === "executing" ? (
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
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
