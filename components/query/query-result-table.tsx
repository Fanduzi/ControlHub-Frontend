"use client";

import type * as React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { normalizeExecuteResponse } from "@/lib/query-result-envelope";
import type { RelatedRecordsState, WorksheetBatchResult } from "@/lib/worksheet-session";
import type { QueryExecuteResponse } from "@/types/query-execution";
import {
  downloadTextFile,
  executeErrorCopyCode,
  RESULT_TABLE_VIRTUALIZATION_THRESHOLD,
  type DisclosureRevealTarget,
  type NavigationCapability,
} from "./result-table/result-helpers";
import { ResultTable } from "./result-table/result-table";
import type { ResultDiffContext } from "./result-table/result-diff-dialog";

export {
  downloadTextFile,
  executeErrorCopyCode,
  RESULT_TABLE_VIRTUALIZATION_THRESHOLD,
  ResultTable,
  type DisclosureRevealTarget,
  type NavigationCapability,
};

export function WorksheetBatchPanel({
  batch,
  exportEnabled,
  postgres,
  onRequestDisclosureReveal,
}: {
  batch: WorksheetBatchResult;
  exportEnabled: boolean;
  postgres: boolean;
  onRequestDisclosureReveal?: (target: DisclosureRevealTarget) => void;
}) {
  const t = useTranslations("queryWorkbench");
  const id = useId();
  const [selected, setSelected] = useState(0);
  const result = batch.results[selected];
  return (
    <section aria-label={t("batch.results")} className="min-w-0 space-y-2">
      <p role="status" className="text-sm tabular-nums text-muted-foreground">
        {t(
          batch.phase === "cancelled" && postgres ? "batch.cancelledPostgres" : `batch.${batch.phase}`,
          { done: batch.results.length, total: batch.total },
        )}
      </p>
      {batch.phase === "failed" && (
        <p role="alert" className="text-sm text-rose-800 dark:text-rose-300">
          {t(`error.${executeErrorCopyCode(batch.errorCode ?? "internal_error")}`)}
        </p>
      )}
      {result && (
        <>
          <div role="tablist" aria-label={t("batch.results")} className="flex flex-wrap gap-1">
            {batch.results.map((_, index) => (
              <Button
                type="button"
                role="tab"
                key={index}
                id={`${id}-tab-${index}`}
                aria-controls={selected === index ? `${id}-panel` : undefined}
                aria-selected={selected === index}
                tabIndex={selected === index ? 0 : -1}
                size="sm"
                variant={selected === index ? "secondary" : "outline"}
                onClick={() => setSelected(index)}
                onKeyDown={(event) => {
                  const count = batch.results.length;
                  const next =
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? count - 1
                        : event.key === "ArrowLeft"
                          ? (index + count - 1) % count
                          : event.key === "ArrowRight"
                            ? (index + 1) % count
                            : null;
                  if (next === null) return;
                  event.preventDefault();
                  setSelected(next);
                  (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                }}
              >
                {t("batch.statement", { number: index + 1 })}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("batch.firstPage")}</p>
          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${selected}`}>
            <ExecuteResult
              key={selected}
              result={result}
              exportEnabled={exportEnabled}
              onRequestDisclosureReveal={onRequestDisclosureReveal}
            />
          </div>
        </>
      )}
    </section>
  );
}

export function ExecuteResult({
  result,
  navigationCapability,
  relatedRecordsTriggerRef,
  onRelatedRecordsIneligible,
  exportEnabled,
  resultDiffContext,
  onRequestDisclosureReveal,
}: {
  result: QueryExecuteResponse;
  navigationCapability?: NavigationCapability;
  relatedRecordsTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  onRelatedRecordsIneligible?: () => void;
  exportEnabled: boolean;
  resultDiffContext?: ResultDiffContext;
  onRequestDisclosureReveal?: (target: DisclosureRevealTarget) => void;
}) {
  const t = useTranslations("queryWorkbench");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const normalized = normalizeExecuteResponse(result);
  if (!normalized.ok) {
    return (
      <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/5 p-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-rose-800 dark:text-rose-300">
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          {t("error.internal_error")}
        </p>
        <p className="text-sm text-muted-foreground">
          <span className="font-medium">{t("error.detailLabel")}: </span>
          {normalized.error}
        </p>
      </div>
    );
  }

  const safeResult = normalized.response;

  return (
    <div className="space-y-1.5">
      <dl
        key={`result-meta-${safeResult.executionId}`}
        className="ch-result-fresh flex flex-wrap items-center gap-x-4 gap-y-0.5 rounded-md px-1 py-0.5 text-xs tabular-nums text-muted-foreground"
      >
        <dd>{t("result.rowCount", { count: safeResult.rowCount })}</dd>
        <dd>{t("result.durationMs", { count: safeResult.durationMs })}</dd>
        <dd>{t("result.limitApplied", { limit: safeResult.limitApplied })}</dd>
        {safeResult.truncated ? (
          <dd className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300">
            <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
            {t("result.truncated")}
          </dd>
        ) : null}
        <dd>
          {t("result.executionIdLabel")} {safeResult.executionId}
        </dd>
        <dd title={safeResult.executedAt} data-testid="result-executed-at">
          {t("result.executedAtLabel")} {formatDateTime(safeResult.executedAt, locale)}
        </dd>
      </dl>

      {safeResult.cellTruncated.some((row) => row.some((flag) => flag)) ? (
        <p
          className="rounded-lg border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300"
          data-testid="truncated-page-notice"
        >
          {t("result.truncatedPageNotice")}
        </p>
      ) : null}

      <ResultTable
        key={safeResult.executionId}
        targetId={safeResult.targetResourceId}
        columns={safeResult.columns}
        rows={safeResult.rows}
        cellTruncated={safeResult.cellTruncated}
        navigationCapability={navigationCapability}
        relatedRecordsTriggerRef={relatedRecordsTriggerRef}
        onRelatedRecordsIneligible={onRelatedRecordsIneligible}
        exportEnabled={exportEnabled}
        pageViewEnabled
        resultDiffContext={resultDiffContext}
        onRequestDisclosureReveal={
          onRequestDisclosureReveal
            ? (target) =>
                onRequestDisclosureReveal({
                  targetResourceId: safeResult.targetResourceId,
                  ...(safeResult.context?.database && safeResult.context.database.length > 0
                    ? { databaseName: safeResult.context.database }
                    : {}),
                  ...(safeResult.context?.schema && safeResult.context.schema.length > 0
                    ? { schemaName: safeResult.context.schema }
                    : {}),
                  ...target,
                })
            : undefined
        }
      />
    </div>
  );
}

export function RelatedRecordsPanel({
  state,
  onClose,
  triggerRef,
}: {
  state: RelatedRecordsState;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations("queryWorkbench");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (state.status === "ready" || state.status === "error") {
      closeRef.current?.focus();
    }
  }, [state.status]);

  function handleClose() {
    onClose();
    requestAnimationFrame(() => {
      triggerRef?.current?.focus();
    });
  }

  return (
    <div
      className="mt-3 rounded-lg border border-border bg-muted/20 p-3"
      role="region"
      aria-label={t("result.relatedRecords")}
    >
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-medium text-foreground">{t("result.relatedRecords")}</h3>
        <Button
          ref={closeRef}
          type="button"
          size="sm"
          variant="ghost"
          onClick={handleClose}
          aria-label={t("result.closeRelatedRecords")}
        >
          {t("result.closeRelatedRecords")}
        </Button>
      </div>
      {state.status === "loading" && (
        <p className="text-sm text-muted-foreground">{t("result.relatedRecordsLoading")}</p>
      )}
      {state.status === "ready" &&
        (() => {
          const normalized = normalizeExecuteResponse(state.response);
          if (!normalized.ok) {
            return <p className="text-sm text-rose-800 dark:text-rose-300">{t("result.relatedRecordsError")}</p>;
          }
          const safeResponse = normalized.response;
          if (safeResponse.rowCount === 0) {
            return <p className="text-sm text-muted-foreground">{t("result.relatedRecordsEmpty")}</p>;
          }
          return (
            <>
              <dl className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <dd>{t("result.rowCount", { count: safeResponse.rowCount })}</dd>
                <dd>{t("result.durationMs", { count: safeResponse.durationMs })}</dd>
                {safeResponse.truncated ? (
                  <dd className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300">
                    <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                    {t("result.relatedRecordsTruncated")}
                  </dd>
                ) : null}
              </dl>
              <ResultTable
                key={safeResponse.executionId}
                columns={safeResponse.columns}
                rows={safeResponse.rows}
                cellTruncated={safeResponse.cellTruncated}
                exportEnabled={false}
              />
            </>
          );
        })()}
      {state.status === "error" && (
        <p className="text-sm text-rose-800 dark:text-rose-300">{t("result.relatedRecordsError")}</p>
      )}
    </div>
  );
}
