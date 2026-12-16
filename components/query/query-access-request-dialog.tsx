"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "use-intl";
import { AlertCircle, Database, Loader2 } from "lucide-react";

import { useInvalidatePendingApprovals } from "@/components/providers/pending-approvals-provider";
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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import {
  createQueryAccessRequest,
  MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH,
  MAX_QUERY_ACCESS_REASON_LENGTH,
} from "@/services/query-access-requests";
import { ApiError } from "@/services/api-client";
import {
  QUERY_ACCESS_DURATION_OPTIONS,
  type QueryAccessDurationMinutes,
  type QueryAccessRequest,
  type QueryAccessRequestKind,
} from "@/types/query-access-request";
import type { QueryTarget } from "@/types/query-target";

export type QueryAccessTargetOption = Pick<
  QueryTarget,
  "resourceId" | "displayName" | "connectionContext"
>;

export type QueryAccessRequestDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fixedTarget?: QueryAccessTargetOption;
  targets?: readonly QueryAccessTargetOption[];
  targetsLoading?: boolean;
  defaultKind?: QueryAccessRequestKind;
  defaultDatabaseName?: string;
  onSubmitted?: (request: QueryAccessRequest) => void;
};

const SELECT_CLASSNAME =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none transition-[color,background-color,border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

function QueryAccessRequestForm({
  fixedTarget,
  targets,
  targetsLoading,
  defaultKind = "target_access",
  defaultDatabaseName = "",
  onCancel,
  onSubmitted,
}: {
  fixedTarget?: QueryAccessTargetOption;
  targets?: readonly QueryAccessTargetOption[];
  targetsLoading?: boolean;
  defaultKind?: QueryAccessRequestKind;
  defaultDatabaseName?: string;
  onCancel: () => void;
  onSubmitted?: (request: QueryAccessRequest) => void;
}) {
  const t = useTranslations("queryApprovals");
  const tErrors = useTranslations("errors");
  const invalidatePendingApprovals = useInvalidatePendingApprovals();
  const targetFieldId = useId();
  const kindFieldId = useId();
  const databaseFieldId = useId();
  const durationFieldId = useId();
  const reasonFieldId = useId();

  const [selectedTargetId, setSelectedTargetId] = useState<string>(() => {
    if (fixedTarget) return String(fixedTarget.resourceId);
    const first = targets?.[0];
    return first ? String(first.resourceId) : "";
  });
  const [kind, setKind] = useState<QueryAccessRequestKind>(defaultKind);
  const [databaseName, setDatabaseName] = useState(defaultDatabaseName);
  const [durationMinutes, setDurationMinutes] =
    useState<QueryAccessDurationMinutes>(60);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const effectiveTargetId = fixedTarget
    ? String(fixedTarget.resourceId)
    : selectedTargetId || (targets?.[0] ? String(targets[0].resourceId) : "");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const targetIdNum = Number(effectiveTargetId);
    if (!Number.isSafeInteger(targetIdNum) || targetIdNum <= 0) {
      setErrorMessage(t("requestDialog.targetRequired"));
      return;
    }

    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setErrorMessage(t("requestDialog.reasonRequired"));
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const created = await createQueryAccessRequest({
        targetResourceId: targetIdNum,
        kind,
        databaseName: databaseName.trim() || undefined,
        reason: trimmedReason,
        requestedDurationMinutes: durationMinutes,
      });
      if (!mountedRef.current) return;
      setSubmitting(false);
      invalidatePendingApprovals();
      onSubmitted?.(created);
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

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <label
          htmlFor={targetFieldId}
          className="text-xs font-medium text-foreground"
        >
          {t("requestDialog.targetLabel")}
        </label>
        {fixedTarget ? (
          <div
            id={targetFieldId}
            data-testid="query-access-target"
            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm"
          >
            <span className="inline-flex min-w-0 items-center gap-2 font-medium text-foreground">
              <Database className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{fixedTarget.displayName}</span>
            </span>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {fixedTarget.connectionContext.engine}
            </span>
          </div>
        ) : (
          <select
            id={targetFieldId}
            data-testid="query-access-target"
            value={effectiveTargetId}
            disabled={submitting || targetsLoading || !targets?.length}
            onChange={(event) => {
              setSelectedTargetId(event.target.value);
              setErrorMessage(null);
            }}
            className={SELECT_CLASSNAME}
          >
            {!targets?.length ? (
              <option value="">
                {targetsLoading
                  ? t("requestDialog.targetPlaceholder")
                  : t("requestDialog.noTargets")}
              </option>
            ) : (
              targets.map((target) => (
                <option key={target.resourceId} value={String(target.resourceId)}>
                  {target.displayName} ({target.connectionContext.engine})
                </option>
              ))
            )}
          </select>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor={kindFieldId}
            className="text-xs font-medium text-foreground"
          >
            {t("requestDialog.kindLabel")}
          </label>
          <select
            id={kindFieldId}
            data-testid="query-access-kind"
            value={kind}
            disabled={submitting}
            onChange={(event) =>
              setKind(event.target.value as QueryAccessRequestKind)
            }
            className={SELECT_CLASSNAME}
          >
            <option value="target_access">{t("kind.target_access")}</option>
            <option value="export_exception">{t("kind.export_exception")}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={durationFieldId}
            className="text-xs font-medium text-foreground"
          >
            {t("requestDialog.durationLabel")}
          </label>
          <select
            id={durationFieldId}
            data-testid="query-access-duration"
            value={String(durationMinutes)}
            disabled={submitting}
            onChange={(event) =>
              setDurationMinutes(
                Number(event.target.value) as QueryAccessDurationMinutes,
              )
            }
            className={SELECT_CLASSNAME}
          >
            {QUERY_ACCESS_DURATION_OPTIONS.map((minutes) => (
              <option key={minutes} value={String(minutes)}>
                {t(`duration.${minutes}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor={databaseFieldId}
          className="text-xs font-medium text-foreground"
        >
          {t("requestDialog.databaseLabel")}
        </label>
        <Input
          id={databaseFieldId}
          data-testid="query-access-database"
          value={databaseName}
          onChange={(event) => setDatabaseName(event.target.value)}
          placeholder={t("requestDialog.databasePlaceholder")}
          maxLength={MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH}
          disabled={submitting}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={reasonFieldId}
            className="text-xs font-medium text-foreground"
          >
            {t("requestDialog.reasonLabel")}
          </label>
          <span className="text-xs tabular-nums text-muted-foreground">
            {Array.from(reason).length}/{MAX_QUERY_ACCESS_REASON_LENGTH}
          </span>
        </div>
        <Textarea
          id={reasonFieldId}
          data-testid="query-access-reason"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder={t("requestDialog.reasonPlaceholder")}
          maxLength={MAX_QUERY_ACCESS_REASON_LENGTH}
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
          {t("requestDialog.cancel")}
        </Button>
        <Button
          type="submit"
          data-testid="query-access-submit"
          disabled={
            submitting ||
            !effectiveTargetId ||
            reason.trim().length === 0
          }
        >
          {submitting ? (
            <>
              <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
              {t("requestDialog.submitting")}
            </>
          ) : (
            t("requestDialog.submit")
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function QueryAccessRequestDialog({
  open,
  onOpenChange,
  fixedTarget,
  targets,
  targetsLoading,
  defaultKind,
  defaultDatabaseName,
  onSubmitted,
}: QueryAccessRequestDialogProps) {
  const t = useTranslations("queryApprovals");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        data-testid="query-access-request-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t("requestDialog.title")}</DialogTitle>
          <DialogDescription>{t("requestDialog.description")}</DialogDescription>
        </DialogHeader>
        {open ? (
          <QueryAccessRequestForm
            key={fixedTarget ? `fixed-${fixedTarget.resourceId}` : "select"}
            fixedTarget={fixedTarget}
            targets={targets}
            targetsLoading={targetsLoading}
            defaultKind={defaultKind}
            defaultDatabaseName={defaultDatabaseName}
            onCancel={() => onOpenChange(false)}
            onSubmitted={(created) => {
              onSubmitted?.(created);
              onOpenChange(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
