"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "use-intl";
import { AlertCircle, Database, Loader2 } from "lucide-react";

import { AccessRequestScopeChips } from "@/components/query/access-request-scope-chips";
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
  MAX_QUERY_ACCESS_IDENTIFIER_LENGTH,
  MAX_QUERY_ACCESS_REASON_LENGTH,
} from "@/services/query-access-requests";
import { ApiError } from "@/services/api-client";
import {
  durationOptionsForKind,
  getAccessRequestScopeSegments,
  type QueryAccessDurationMinutes,
  type QueryAccessRequest,
  type QueryAccessRequestKind,
  type QueryAccessStandardDurationMinutes,
  type QueryDisclosureRevealDurationMinutes,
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
  defaultSchemaName?: string;
  defaultObjectName?: string;
  defaultColumnName?: string;
  lockKind?: boolean;
  onSubmitted?: (request: QueryAccessRequest) => void;
};

const SELECT_CLASSNAME =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none transition-[color,background-color,border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

function defaultDurationForKind(
  kind: QueryAccessRequestKind,
): QueryAccessDurationMinutes {
  return kind === "disclosure_reveal" ? 30 : 60;
}

function QueryAccessRequestForm({
  fixedTarget,
  targets,
  targetsLoading,
  defaultKind = "target_access",
  defaultDatabaseName = "",
  defaultSchemaName = "",
  defaultObjectName = "",
  defaultColumnName = "",
  lockKind = false,
  onCancel,
  onSubmitted,
}: {
  fixedTarget?: QueryAccessTargetOption;
  targets?: readonly QueryAccessTargetOption[];
  targetsLoading?: boolean;
  defaultKind?: QueryAccessRequestKind;
  defaultDatabaseName?: string;
  defaultSchemaName?: string;
  defaultObjectName?: string;
  defaultColumnName?: string;
  lockKind?: boolean;
  onCancel: () => void;
  onSubmitted?: (request: QueryAccessRequest) => void;
}) {
  const t = useTranslations("queryApprovals");
  const tErrors = useTranslations("errors");
  const invalidatePendingApprovals = useInvalidatePendingApprovals();
  const targetFieldId = useId();
  const kindFieldId = useId();
  const databaseFieldId = useId();
  const schemaFieldId = useId();
  const objectFieldId = useId();
  const columnFieldId = useId();
  const durationFieldId = useId();
  const reasonFieldId = useId();

  const [selectedTargetId, setSelectedTargetId] = useState<string>(() => {
    if (fixedTarget) return String(fixedTarget.resourceId);
    const first = targets?.[0];
    return first ? String(first.resourceId) : "";
  });
  const [kind, setKind] = useState<QueryAccessRequestKind>(defaultKind);
  const [databaseName, setDatabaseName] = useState(defaultDatabaseName);
  const [schemaName, setSchemaName] = useState(defaultSchemaName);
  const [objectName, setObjectName] = useState(defaultObjectName);
  const [columnName, setColumnName] = useState(defaultColumnName);
  const [durationMinutes, setDurationMinutes] =
    useState<QueryAccessDurationMinutes>(() => defaultDurationForKind(defaultKind));
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isReveal = kind === "disclosure_reveal";
  const durationOptions = durationOptionsForKind(kind);
  const hasRevealScope =
    isReveal &&
    getAccessRequestScopeSegments({
      databaseName,
      schemaName,
      objectName,
      columnName,
    }).length > 0;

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

  const handleKindChange = (nextKind: QueryAccessRequestKind) => {
    setKind(nextKind);
    setErrorMessage(null);
    const allowed = durationOptionsForKind(nextKind);
    if (!allowed.includes(durationMinutes)) {
      setDurationMinutes(defaultDurationForKind(nextKind));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const targetIdNum = Number(effectiveTargetId);
    if (!Number.isSafeInteger(targetIdNum) || targetIdNum <= 0) {
      setErrorMessage(t("requestDialog.targetRequired"));
      return;
    }

    if (isReveal && databaseName.length === 0) {
      setErrorMessage(t("requestDialog.revealDatabaseRequired"));
      return;
    }

    if (isReveal && (objectName.length === 0 || columnName.length === 0)) {
      setErrorMessage(t("requestDialog.revealColumnRequired"));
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
      const created = await createQueryAccessRequest(
        isReveal
          ? {
              targetResourceId: targetIdNum,
              kind: "disclosure_reveal",
              databaseName,
              schemaName,
              objectName,
              columnName,
              reason: trimmedReason,
              requestedDurationMinutes:
                durationMinutes as QueryDisclosureRevealDurationMinutes,
            }
          : {
              targetResourceId: targetIdNum,
              kind,
              databaseName: databaseName.trim() || undefined,
              reason: trimmedReason,
              requestedDurationMinutes:
                durationMinutes as QueryAccessStandardDurationMinutes,
            },
      );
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
            disabled={submitting || lockKind}
            onChange={(event) =>
              handleKindChange(event.target.value as QueryAccessRequestKind)
            }
            className={SELECT_CLASSNAME}
          >
            <option value="target_access">{t("kind.target_access")}</option>
            <option value="export_exception">{t("kind.export_exception")}</option>
            <option value="disclosure_reveal">{t("kind.disclosure_reveal")}</option>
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
            {durationOptions.map((minutes) => (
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
          {isReveal
            ? t("requestDialog.revealDatabaseLabel")
            : t("requestDialog.databaseLabel")}
        </label>
        <Input
          id={databaseFieldId}
          data-testid="query-access-database"
          value={databaseName}
          onChange={(event) => {
            setDatabaseName(event.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder={
            isReveal
              ? t("requestDialog.revealDatabasePlaceholder")
              : t("requestDialog.databasePlaceholder")
          }
          maxLength={MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH}
          disabled={submitting}
        />
      </div>

      {isReveal ? (
        <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
          {hasRevealScope ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-amber-900 dark:text-amber-200">
                {t("requestDialog.revealScopeLabel")}
              </span>
              <AccessRequestScopeChips
                databaseName={databaseName}
                schemaName={schemaName}
                objectName={objectName}
                columnName={columnName}
                tone="amber"
                testId="query-access-reveal-scope"
              />
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor={schemaFieldId}
                className="text-xs font-medium text-foreground"
              >
                {t("requestDialog.schemaLabel")}
              </label>
              <Input
                id={schemaFieldId}
                data-testid="query-access-schema"
                value={schemaName}
                onChange={(event) => setSchemaName(event.target.value)}
                placeholder={t("requestDialog.schemaPlaceholder")}
                maxLength={MAX_QUERY_ACCESS_IDENTIFIER_LENGTH}
                disabled={submitting}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor={objectFieldId}
                className="text-xs font-medium text-foreground"
              >
                {t("requestDialog.objectLabel")}
              </label>
              <Input
                id={objectFieldId}
                data-testid="query-access-object"
                value={objectName}
                onChange={(event) => {
                  setObjectName(event.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder={t("requestDialog.objectPlaceholder")}
                maxLength={MAX_QUERY_ACCESS_IDENTIFIER_LENGTH}
                disabled={submitting}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor={columnFieldId}
                className="text-xs font-medium text-foreground"
              >
                {t("requestDialog.columnLabel")}
              </label>
              <Input
                id={columnFieldId}
                data-testid="query-access-column"
                value={columnName}
                onChange={(event) => {
                  setColumnName(event.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder={t("requestDialog.columnPlaceholder")}
                maxLength={MAX_QUERY_ACCESS_IDENTIFIER_LENGTH}
                disabled={submitting}
              />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t("requestDialog.revealDurationHint")}
          </p>
        </div>
      ) : null}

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
            reason.trim().length === 0 ||
            (isReveal &&
              (databaseName.length === 0 ||
                objectName.length === 0 ||
                columnName.length === 0))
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
  defaultSchemaName,
  defaultObjectName,
  defaultColumnName,
  lockKind,
  onSubmitted,
}: QueryAccessRequestDialogProps) {
  const t = useTranslations("queryApprovals");
  const isRevealDialog = defaultKind === "disclosure_reveal";
  const formKey = JSON.stringify([
    fixedTarget ? `fixed-${fixedTarget.resourceId}` : "select",
    defaultKind ?? "target_access",
    defaultDatabaseName ?? "",
    defaultSchemaName ?? "",
    defaultObjectName ?? "",
    defaultColumnName ?? "",
  ]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        data-testid="query-access-request-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {isRevealDialog
              ? t("requestDialog.revealTitle")
              : t("requestDialog.title")}
          </DialogTitle>
          <DialogDescription>
            {isRevealDialog
              ? t("requestDialog.revealDescription")
              : t("requestDialog.description")}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <QueryAccessRequestForm
            key={formKey}
            fixedTarget={fixedTarget}
            targets={targets}
            targetsLoading={targetsLoading}
            defaultKind={defaultKind}
            defaultDatabaseName={defaultDatabaseName}
            defaultSchemaName={defaultSchemaName}
            defaultObjectName={defaultObjectName}
            defaultColumnName={defaultColumnName}
            lockKind={lockKind}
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
