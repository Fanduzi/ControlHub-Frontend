"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "use-intl";
import { AlertCircle, Loader2, ShieldAlert } from "lucide-react";

import { ApprovalWorkflowStepper } from "@/components/approvals/approval-workflow-stepper";
import { AccessRequestScopeChips } from "@/components/query/access-request-scope-chips";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  approveQueryAccessRequest,
  MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH,
  rejectQueryAccessRequest,
  revokeQueryAccessRequest,
} from "@/services/query-access-requests";
import {
  QUERY_ACCESS_DURATION_OPTIONS,
  QUERY_DISCLOSURE_REVEAL_DURATION_OPTIONS,
  type QueryAccessDurationMinutes,
  type QueryAccessRequest,
} from "@/types/query-access-request";
import { SELECT_CLASSNAME, type ActiveDecision, type DecisionMode } from "./types";

export function DecisionDialogForm({
  decision,
  onCancel,
  onCompleted,
}: {
  decision: ActiveDecision;
  onCancel: () => void;
  onCompleted: (mode: DecisionMode, updated: QueryAccessRequest) => void;
}) {
  const t = useTranslations("queryApprovals");
  const tErrors = useTranslations("errors");
  const durationFieldId = useId();
  const noteFieldId = useId();

  const approvalDurationOptions: readonly QueryAccessDurationMinutes[] =
    decision.request.kind === "disclosure_reveal"
      ? (() => {
          const bounded = QUERY_DISCLOSURE_REVEAL_DURATION_OPTIONS.filter(
            (minutes) => minutes <= decision.request.requestedDurationMinutes,
          );
          return bounded.length > 0
            ? bounded
            : QUERY_DISCLOSURE_REVEAL_DURATION_OPTIONS;
        })()
      : QUERY_ACCESS_DURATION_OPTIONS;

  const [approvedDurationMinutes, setApprovedDurationMinutes] =
    useState<QueryAccessDurationMinutes>(() =>
      approvalDurationOptions.includes(decision.request.requestedDurationMinutes)
        ? decision.request.requestedDurationMinutes
        : approvalDurationOptions[approvalDurationOptions.length - 1]!,
    );
  const [decisionNote, setDecisionNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const noteRequired = decision.mode === "reject";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const trimmedNote = decisionNote.trim();
    if (noteRequired && !trimmedNote) {
      setErrorMessage(t("decisionDialog.noteRequiredError"));
      return;
    }

    const expectedStageOrder =
      decision.request.approvalWorkflow?.currentStageOrder ?? undefined;
    const rawWorkflowRound =
      decision.request.approvalWorkflow?.workflowRound ?? undefined;
    const expectedWorkflowRound =
      expectedStageOrder &&
      typeof rawWorkflowRound === "number" &&
      rawWorkflowRound > 0
        ? rawWorkflowRound
        : undefined;

    setSubmitting(true);
    setErrorMessage(null);
    try {
      let updated: QueryAccessRequest;
      if (decision.mode === "approve") {
        updated = await approveQueryAccessRequest(decision.request.id, {
          approvedDurationMinutes,
          decisionNote: trimmedNote || undefined,
          ...(expectedStageOrder ? { expectedStageOrder } : {}),
          ...(expectedWorkflowRound ? { expectedWorkflowRound } : {}),
        });
      } else if (decision.mode === "reject") {
        updated = await rejectQueryAccessRequest(decision.request.id, {
          decisionNote: trimmedNote,
          ...(expectedStageOrder ? { expectedStageOrder } : {}),
          ...(expectedWorkflowRound ? { expectedWorkflowRound } : {}),
        });
      } else {
        updated = await revokeQueryAccessRequest(decision.request.id, {
          decisionNote: trimmedNote || undefined,
        });
      }
      if (!mountedRef.current) return;
      setSubmitting(false);
      onCompleted(decision.mode, updated);
    } catch (error) {
      if (!mountedRef.current) return;
      setSubmitting(false);
      if (error instanceof ApiError) {
        setErrorMessage(
          controlledErrorCopy(tErrors, {
            code: error.code,
            status: error.status,
          }),
        );
      } else {
        setErrorMessage(controlledErrorCopy(tErrors, {}));
      }
    }
  };

  const confirmLabel =
    decision.mode === "approve"
      ? t("decisionDialog.confirmApprove")
      : decision.mode === "reject"
        ? t("decisionDialog.confirmReject")
        : t("decisionDialog.confirmRevoke");

  const notePlaceholder =
    decision.mode === "approve"
      ? t("decisionDialog.notePlaceholderApprove")
      : decision.mode === "reject"
        ? t("decisionDialog.notePlaceholderReject")
        : t("decisionDialog.notePlaceholderRevoke");

  const isPiiReveal = decision.request.kind === "disclosure_reveal";
  const isProduction =
    (decision.request.targetTier ?? "").trim().toLowerCase() === "production";

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {isPiiReveal && decision.mode === "approve" ? (
        <div
          role="alert"
          data-testid="query-approval-pii-warning"
          className="flex items-start gap-2 rounded-lg border border-amber-500/45 bg-amber-500/12 px-3 py-2.5 text-xs text-amber-950 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{t("decisionDialog.piiRevealWarning")}</span>
        </div>
      ) : null}

      <div className="space-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
          <span>{decision.request.targetDisplayName}</span>
          {isProduction ? (
            <Badge variant="destructive" className="text-[11px]">
              {t("prodBadge")}
            </Badge>
          ) : null}
          {decision.request.targetEnvironment ? (
            <Badge variant="outline" className="text-[11px]">
              {decision.request.targetEnvironment}
            </Badge>
          ) : null}
          <Badge variant="outline" className="text-[11px]">
            {t(`kind.${decision.request.kind}`)}
          </Badge>
          {decision.request.actorMachinePrincipalId ? (
            <Badge
              variant="outline"
              data-testid="query-approval-decision-agent-origin"
              className="border-amber-500/50 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-200"
            >
              {t("agentOriginBadge")}
            </Badge>
          ) : null}
          <AccessRequestScopeChips
            databaseName={decision.request.databaseName}
            schemaName={decision.request.schemaName}
            objectName={decision.request.objectName}
            columnName={decision.request.columnName}
            testId="query-approval-decision-scope"
          />
        </div>
        <p className="text-muted-foreground">
          {t("fields.requester")}:{" "}
          {decision.request.requesterDisplayName
            ? `${decision.request.requesterDisplayName} (${decision.request.requesterEmail})`
            : decision.request.requesterEmail}
        </p>
        <p className="break-words text-foreground/90">
          {t("fields.reason")}: {decision.request.reason}
        </p>
      </div>

      {decision.request.approvalWorkflow ? (
        <ApprovalWorkflowStepper
          workflow={decision.request.approvalWorkflow}
          compact
        />
      ) : null}

      {decision.mode === "approve" ? (
        <div className="space-y-1.5">
          <label
            htmlFor={durationFieldId}
            className="text-xs font-medium text-foreground"
          >
            {t("decisionDialog.durationLabel")}
          </label>
          <select
            id={durationFieldId}
            data-testid="query-approval-duration"
            value={String(approvedDurationMinutes)}
            disabled={submitting}
            onChange={(event) =>
              setApprovedDurationMinutes(
                Number(event.target.value) as QueryAccessDurationMinutes,
              )
            }
            className={SELECT_CLASSNAME}
          >
            {approvalDurationOptions.map((minutes) => (
              <option key={minutes} value={String(minutes)}>
                {t(`duration.${minutes}`)}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={noteFieldId}
            className="text-xs font-medium text-foreground"
          >
            {noteRequired
              ? t("decisionDialog.noteLabelRequired")
              : t("decisionDialog.noteLabelOptional")}
          </label>
          <span className="text-xs tabular-nums text-muted-foreground">
            {Array.from(decisionNote).length}/
            {MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH}
          </span>
        </div>
        <Textarea
          id={noteFieldId}
          data-testid="query-approval-decision-note"
          value={decisionNote}
          onChange={(event) => {
            setDecisionNote(event.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder={notePlaceholder}
          maxLength={MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH}
          rows={3}
          disabled={submitting}
          aria-invalid={errorMessage ? true : undefined}
        />
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={submitting}
        >
          {t("decisionDialog.cancel")}
        </Button>
        <Button
          type="submit"
          data-testid="query-approval-confirm"
          variant={decision.mode === "approve" ? "default" : "destructive"}
          disabled={submitting || (noteRequired && decisionNote.trim().length === 0)}
        >
          {submitting ? (
            <>
              <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
              {t("decisionDialog.submitting")}
            </>
          ) : (
            confirmLabel
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
