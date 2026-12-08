"use client";

import type * as React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowDownUp, ArrowUp, Check, ChevronDown, Download, ListTree, TriangleAlert } from "lucide-react";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { QueryResultCellViewer } from "@/components/query/query-result-cell-viewer";
import {
  QueryResultTransposedView,
  RESULT_DENSITY_CELL_CLASSES,
} from "@/components/query/query-result-transposed-view";
import { copyToClipboard } from "@/lib/clipboard";
import {
  getResultDensity,
  normalizeResultDensity,
  setResultDensity,
  type QueryResultDensity,
} from "@/lib/query-editor-preferences";
import { serializeQueryResultCsv } from "@/lib/query-result-csv";
import { normalizeExecuteResponse } from "@/lib/query-result-envelope";
import { isQueryResultExportable, serializeQueryResultJson } from "@/lib/query-result-export";
import {
  estimateAutoFitColumnWidth,
  findAllNullHideableColumns,
  viewQueryResultPage,
  type ResultPageFilter,
  type ResultPageSort,
} from "@/lib/query-result-page-view";
import {
  computeResultRangeStats,
  isColumnCopyable,
  resultRangeBetween,
  resultRangeCopyRefusal,
  serializeResultRangeCsv,
  serializeResultRangeJson,
  serializeResultRangeMarkdown,
  serializeResultRangeSqlIn,
  serializeResultRangeTsv,
  type ResultCellPoint,
} from "@/lib/query-result-range";
import { cn } from "@/lib/utils";
import type { RelatedRecordsState, WorksheetBatchResult } from "@/lib/worksheet-session";
import type { QueryExecuteResponse, QueryResultCellValue } from "@/types/query-execution";
import type { ForeignKeyDetail } from "@/types/query-schema";

export function downloadTextFile(text: string, filename: string, mime: string): void {
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  try {
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}

export type NavigationCapability = {
  readonly sourceDatabase: string;
  readonly sourceObject: string;
  readonly foreignKeys: readonly ForeignKeyDetail[];
  readonly foreignKeysTruncated: boolean;
  readonly onNavigate: (foreignKey: string, localValues: readonly string[]) => void;
};

const QUERY_EXECUTE_ERROR_COPY_CODES = new Set([
  "validation_failed",
  "query_not_allowed",
  "query_target_not_found",
  "query_explain_not_supported",
  "query_index_required",
  "query_result_disclosure_blocked",
  "query_binding_mismatch",
  "query_dependency_not_approved",
  "result_contract_upgrade_required",
  "query_timeout",
  "query_backend_error",
  "query_rate_limited",
  "internal_error",
  "service_unavailable",
  "forbidden",
  "not_found",
  "saved_statement_not_found",
]);


export function executeErrorCopyCode(code: string): string {
  return QUERY_EXECUTE_ERROR_COPY_CODES.has(code) ? code : "unavailable";
}

export function WorksheetBatchPanel({ batch, exportEnabled, postgres }: { batch: WorksheetBatchResult; exportEnabled: boolean; postgres: boolean }) {
  const t = useTranslations("queryWorkbench");
  const id = useId();
  const [selected, setSelected] = useState(0);
  const result = batch.results[selected];
  return (
    <section aria-label={t("batch.results")} className="min-w-0 space-y-2">
      <p role="status" className="text-sm tabular-nums text-muted-foreground">
        {t(batch.phase === "cancelled" && postgres ? "batch.cancelledPostgres" : `batch.${batch.phase}`,
          { done: batch.results.length, total: batch.total })}
      </p>
      {batch.phase === "failed" && (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">
          {t(`error.${executeErrorCopyCode(batch.errorCode ?? "internal_error")}`)}
        </p>
      )}
      {result && (
        <>
          <div role="tablist" aria-label={t("batch.results")} className="flex flex-wrap gap-1">
            {batch.results.map((_, index) => (
              <Button type="button" role="tab" key={index} id={`${id}-tab-${index}`}
                aria-controls={`${id}-panel`} aria-selected={selected === index} tabIndex={selected === index ? 0 : -1}
                size="sm" variant={selected === index ? "secondary" : "outline"} onClick={() => setSelected(index)}
                onKeyDown={(event) => {
                  const count = batch.results.length;
                  const next = event.key === "Home" ? 0 : event.key === "End" ? count - 1
                    : event.key === "ArrowLeft" ? (index + count - 1) % count
                    : event.key === "ArrowRight" ? (index + 1) % count : null;
                  if (next === null) return;
                  event.preventDefault();
                  setSelected(next);
                  (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                }}>
                {t("batch.statement", { number: index + 1 })}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("batch.firstPage")}</p>
          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${selected}`}>
            <ExecuteResult key={selected} result={result} exportEnabled={exportEnabled} />
          </div>
        </>
      )}
    </section>
  );
}

export function ExecuteResult({ result, navigationCapability, relatedRecordsTriggerRef, onRelatedRecordsIneligible, exportEnabled }: { result: QueryExecuteResponse; navigationCapability?: NavigationCapability; relatedRecordsTriggerRef?: React.RefObject<HTMLButtonElement | null>; onRelatedRecordsIneligible?: () => void; exportEnabled: boolean }) {
  const t = useTranslations("queryWorkbench");

  const normalized = normalizeExecuteResponse(result);
  if (!normalized.ok) {
    return (
      <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/5 p-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300">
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
    <div className="space-y-3">
      <dl
        key={`result-meta-${safeResult.executionId}`}
        className="ch-result-fresh flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-1 py-0.5 text-xs tabular-nums text-muted-foreground"
      >
        <dd>{t("result.rowCount", { count: safeResult.rowCount })}</dd>
        <dd>{t("result.durationMs", { count: safeResult.durationMs })}</dd>
        <dd>{t("result.limitApplied", { limit: safeResult.limitApplied })}</dd>
        {safeResult.truncated ? <dd className="font-medium text-amber-700 dark:text-amber-400">{t("result.truncated")}</dd> : null}
        <dd>
          {t("result.executionIdLabel")} {safeResult.executionId}
        </dd>
        <dd>
          {t("result.executedAtLabel")} {safeResult.executedAt}
        </dd>
      </dl>

      {safeResult.cellTruncated.some((row) => row.some((flag) => flag)) ? (
        <p
          className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs font-medium text-amber-700 dark:text-amber-300"
          data-testid="truncated-page-notice"
        >
          {t("result.truncatedPageNotice")}
        </p>
      ) : null}

      <ResultTable key={safeResult.executionId} columns={safeResult.columns} rows={safeResult.rows} cellTruncated={safeResult.cellTruncated} navigationCapability={navigationCapability} relatedRecordsTriggerRef={relatedRecordsTriggerRef} onRelatedRecordsIneligible={onRelatedRecordsIneligible} exportEnabled={exportEnabled} pageViewEnabled />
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
    <div className="mt-3 rounded-lg border border-border bg-muted/20 p-3" role="region" aria-label={t("result.relatedRecords")}>
      <div className="flex items-center justify-between mb-2">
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
      {state.status === "ready" && (() => {
        const normalized = normalizeExecuteResponse(state.response);
        if (!normalized.ok) {
          return <p className="text-sm text-rose-700 dark:text-rose-300">{t("result.relatedRecordsError")}</p>;
        }
        const safeResponse = normalized.response;
        if (safeResponse.rowCount === 0) {
          return <p className="text-sm text-muted-foreground">{t("result.relatedRecordsEmpty")}</p>;
        }
        return (
          <>
            <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground mb-2">
              <dd>{t("result.rowCount", { count: safeResponse.rowCount })}</dd>
              <dd>{t("result.durationMs", { count: safeResponse.durationMs })}</dd>
              {safeResponse.truncated ? <dd className="font-medium text-amber-700 dark:text-amber-400">{t("result.relatedRecordsTruncated")}</dd> : null}
            </dl>
            <ResultTable key={safeResponse.executionId} columns={safeResponse.columns} rows={safeResponse.rows} cellTruncated={safeResponse.cellTruncated} exportEnabled={false} />
          </>
        );
      })()}
      {state.status === "error" && (
        <p className="text-sm text-rose-700 dark:text-rose-300">{t("result.relatedRecordsError")}</p>
      )}
    </div>
  );
}

const RESULT_COLUMN_MIN_WIDTH = 104;
const RESULT_COLUMN_MAX_WIDTH = 640;
const RESULT_COLUMN_DEFAULT_WIDTH = 160;
const RESULT_COLUMN_KEY_STEP = 16;

export const RESULT_TABLE_VIRTUALIZATION_THRESHOLD = 60;
const RESULT_ROW_ESTIMATED_HEIGHT: Record<QueryResultDensity, number> = {
  compact: 28,
  default: 36,
  comfortable: 44,
};
const RESULT_VIRTUAL_DEFAULT_VIEWPORT_HEIGHT = 480;
const RESULT_VIRTUAL_OVERSCAN = 10;

function formatStatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  if (Math.abs(value) < 1e-6 && value !== 0) {
    return String(Number(value.toPrecision(6)));
  }
  return String(Number(value.toFixed(6)));
}

/**
 * Roving-focus grid for a single delivered result page. Arrow keys move focus
 * and Enter/Space select a cell or header; Shift extends a data-cell range.
 * Execution-keyed remounts reset selection and column widths together.
 */
export function ResultTable({
  columns,
  rows: deliveredRows,
  cellTruncated: deliveredTruncation,
  navigationCapability,
  relatedRecordsTriggerRef,
  onRelatedRecordsIneligible,
  exportEnabled,
  pageViewEnabled = false,
}: {
  columns: QueryExecuteResponse["columns"];
  rows: QueryExecuteResponse["rows"];
  cellTruncated: readonly (readonly boolean[])[];
  navigationCapability?: NavigationCapability;
  relatedRecordsTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  onRelatedRecordsIneligible?: () => void;
  exportEnabled: boolean;
  pageViewEnabled?: boolean;
}) {
  const t = useTranslations("queryWorkbench");
  const nullMarkerLabel = t("result.nullMarker");
  const cellTruncatedLabel = t("result.cellTruncated");
  const gridDescriptionId = useId();

  // Display-only page view: sort/filter reorder and hide *aligned* view rows;
  // the delivered page stays the source of truth for export and paging.
  const [sort, setSort] = useState<ResultPageSort | null>(null);
  const [filter, setFilter] = useState<ResultPageFilter | null>(null);
  const [hiddenColumns, setHiddenColumns] = useState<ReadonlySet<number>>(() => new Set());
  const [freezeFirst, setFreezeFirst] = useState(false);
  const [transposed, setTransposed] = useState(false);
  const [density, setDensity] = useState<QueryResultDensity>(() =>
    pageViewEnabled ? getResultDensity() : "default",
  );
  const [columnSearch, setColumnSearch] = useState("");
  const [columnPickerOpen, setColumnPickerOpen] = useState(false);
  const columnSearchRef = useRef<HTMLInputElement>(null);
  // Keep the delivered column indices for selection, flags, and copy refusal.
  const visibleColumns = columns.flatMap((_, index) => hiddenColumns.has(index) ? [] : [index]);
  const filterableColumns = pageViewEnabled
    ? visibleColumns.filter((index) => isColumnCopyable(columns[index]))
    : [];
  const frozenColumn = freezeFirst ? visibleColumns[0] : undefined;
  const densityClass = RESULT_DENSITY_CELL_CLASSES[density];

  const allNullColumns = useMemo(
    () => (pageViewEnabled ? findAllNullHideableColumns(columns, deliveredRows, deliveredTruncation) : []),
    [pageViewEnabled, columns, deliveredRows, deliveredTruncation],
  );
  const visibleAllNull = allNullColumns.filter((index) => !hiddenColumns.has(index));
  const hideableAllNullColumns =
    visibleAllNull.length >= visibleColumns.length ? visibleAllNull.slice(1) : visibleAllNull;

  const columnNames = columns.map((column) => column.name);
  const hasDuplicateNames = new Set(columnNames).size !== columns.length;
  const columnNeedle = columnSearch.trim().toLowerCase();
  const matchingColumns = columnNames.flatMap((name, index) => name.toLowerCase().includes(columnNeedle) ? [index] : []);
  function columnLabel(index: number) {
    const name = columnNames[index]!;
    return hasDuplicateNames ? `${name} (${index + 1})` : name;
  }
  const { rows, cellTruncated } = useMemo(
    () => viewQueryResultPage({ columns, rows: deliveredRows, cellTruncated: deliveredTruncation }, sort, filter),
    [columns, deliveredRows, deliveredTruncation, sort, filter],
  );

  // Roving-tabindex active cell. row = -1 means the header row.
  // Initialized to the first data cell so Tab can enter the grid.
  const [activeCell, setActiveCell] = useState<ResultCellPoint>({ row: 0, col: 0 });
  // Ref map for programmatic focus during arrow-key navigation.
  const cellRefs = useRef<Map<string, HTMLElement>>(new Map());

  // Per-column widths are presentation-only: never persisted, never part of
  // the governed payload, and reset on each executionId-keyed remount.
  const [columnWidths, setColumnWidths] = useState(() => columns.map(() => RESULT_COLUMN_DEFAULT_WIDTH));
  const resizeDrag = useRef<{ pointerId: number; column: number; startX: number; width: number } | null>(null);
  const scrollportRef = useRef<HTMLDivElement>(null);
  const [scrollportWidth, setScrollportWidth] = useState(0);
  const [scrollportHeight, setScrollportHeight] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const pendingFocusRef = useRef<ResultCellPoint | null>(null);

  const rowCount = rows.length;
  const virtualized = !transposed && rowCount > RESULT_TABLE_VIRTUALIZATION_THRESHOLD;
  const estimatedRowHeight = RESULT_ROW_ESTIMATED_HEIGHT[density];
  const effectiveViewportHeight =
    scrollportHeight > 0 ? scrollportHeight : RESULT_VIRTUAL_DEFAULT_VIEWPORT_HEIGHT;
  const maxVirtualScrollTop = Math.max(0, rowCount * estimatedRowHeight - effectiveViewportHeight);
  const clampedScrollTop = virtualized ? Math.max(0, Math.min(scrollTop, maxVirtualScrollTop)) : 0;
  const rawStartRow = virtualized ? Math.floor(clampedScrollTop / estimatedRowHeight) : 0;
  const visibleRowSpan = virtualized ? Math.max(1, Math.ceil(effectiveViewportHeight / estimatedRowHeight)) : rowCount;
  const virtualStartRow = virtualized ? Math.max(0, rawStartRow - RESULT_VIRTUAL_OVERSCAN) : 0;
  const virtualEndRow = virtualized
    ? Math.min(rowCount, rawStartRow + visibleRowSpan + RESULT_VIRTUAL_OVERSCAN)
    : rowCount;
  const topSpacerHeight = virtualized ? virtualStartRow * estimatedRowHeight : 0;
  const bottomSpacerHeight = virtualized ? Math.max(0, (rowCount - virtualEndRow) * estimatedRowHeight) : 0;
  const fallbackTabRow =
    virtualized && activeCell.row >= 0 && (activeCell.row < virtualStartRow || activeCell.row >= virtualEndRow)
      ? Math.min(rowCount - 1, Math.max(virtualStartRow, rawStartRow))
      : null;

  useEffect(() => {
    const scrollport = scrollportRef.current;
    if (!scrollport || (!pageViewEnabled && !virtualized) || transposed || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      setScrollportWidth(scrollport.clientWidth);
      setScrollportHeight(scrollport.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scrollport);
    return () => observer.disconnect();
  }, [pageViewEnabled, virtualized, transposed, deliveredRows.length]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    const el = cellRefs.current.get(`${pending.row},${pending.col}`);
    if (el) {
      pendingFocusRef.current = null;
      el.focus();
    }
  }, [virtualStartRow, virtualEndRow, activeCell]);

  // Reserve room for scrolling columns where possible without shrinking below the minimum.
  const frozenMaxWidth = visibleColumns.length > 1 && scrollportWidth > 0
    ? Math.min(RESULT_COLUMN_MAX_WIDTH, Math.max(RESULT_COLUMN_MIN_WIDTH, scrollportWidth - RESULT_COLUMN_MIN_WIDTH))
    : RESULT_COLUMN_MAX_WIDTH;
  function displayedWidth(index: number) {
    return Math.min(columnWidths[index]!, index === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH);
  }

  function adjustColumnWidth(column: number, delta: number, startWidth?: number) {
    const maxWidth = column === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH;
    setColumnWidths((widths) => widths.map((width, index) => index === column
      ? Math.min(maxWidth, Math.max(RESULT_COLUMN_MIN_WIDTH, (startWidth ?? Math.min(width, maxWidth)) + delta))
      : width));
  }

  function computeAutoFitWidth(column: number): number {
    const maxWidth = column === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH;
    const values = rows.map((row) => row[column] ?? null);
    const flags = cellTruncated.map((row) => row[column] === true);
    return estimateAutoFitColumnWidth(
      columns[column]?.name ?? "",
      values,
      t("result.nullMarker"),
      flags,
      RESULT_COLUMN_MIN_WIDTH,
      maxWidth,
    );
  }

  function autoFitColumn(column: number) {
    const nextWidth = computeAutoFitWidth(column);
    setColumnWidths((widths) => widths.map((width, index) => (index === column ? nextWidth : width)));
  }

  function autoFitVisibleColumns() {
    setColumnWidths((widths) =>
      widths.map((width, index) => (hiddenColumns.has(index) ? width : computeAutoFitWidth(index))),
    );
    setColumnPickerOpen(false);
  }

  function setCellRef(row: number, col: number, el: HTMLElement | null) {
    const key = `${row},${col}`;
    if (el) {
      cellRefs.current.set(key, el);
    } else {
      cellRefs.current.delete(key);
    }
  }

  function focusCell(row: number, col: number) {
    const el = cellRefs.current.get(`${row},${col}`);
    if (el) {
      pendingFocusRef.current = null;
      el.focus();
      return;
    }
    pendingFocusRef.current = { row, col };
  }

  function ensureRowVisible(targetRow: number) {
    if (!virtualized || targetRow < 0) return;
    const rowTop = targetRow * estimatedRowHeight;
    const rowBottom = rowTop + estimatedRowHeight;
    let nextScrollTop = clampedScrollTop;
    if (rowTop < clampedScrollTop) {
      nextScrollTop = rowTop;
    } else if (rowBottom > clampedScrollTop + effectiveViewportHeight) {
      nextScrollTop = Math.min(maxVirtualScrollTop, rowBottom - effectiveViewportHeight);
    }
    if (nextScrollTop !== clampedScrollTop) {
      if (scrollportRef.current) {
        scrollportRef.current.scrollTop = nextScrollTop;
      }
      setScrollTop(nextScrollTop);
    }
  }

  function resetScrollPosition() {
    if (scrollportRef.current) {
      scrollportRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }

  // Selection for copy (distinct from keyboard focus): an anchor/end pair
  // describing one rectangular range; single-cell selection is a 1x1 range.
  const [selection, setSelection] = useState<{ anchor: ResultCellPoint; end: ResultCellPoint } | null>(null);
  const [selectedHeader, setSelectedHeader] = useState<{
    colIndex: number;
    name: string;
  } | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear the feedback timer on unmount. Selection state resets automatically
  // via the key={executionId} prop on ResultTable which forces a remount.
  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Per-cell truncation flags follow the validated matrix positionally — the
  // grid never re-derives them from value length or column names.
  function isCellTruncated(rowIndex: number, colIndex: number): boolean {
    return cellTruncated[rowIndex]?.[colIndex] === true;
  }

  // Whole-page eligibility mirrors the serializer boundary: a non-copyable
  // column or corrupt matrix disables the control, not only truncation. The
  // gate and download use the delivered page, never the sorted/filtered view.
  const pageExportable = isQueryResultExportable(columns, deliveredRows, deliveredTruncation);

  // The current selection normalized to one rectangle. Multi-cell ranges are
  // copy-only: single-cell affordances (viewer, related records) stay bound to
  // a 1x1 selection so they never act on a rectangle.
  const range = useMemo(
    () => (selection ? resultRangeBetween(selection.anchor, selection.end) : null),
    [selection],
  );
  const isMultiCell = !!range && (range.top !== range.bottom || range.left !== range.right);
  const selectedCell = isMultiCell ? null : selection?.end ?? null;
  const resultPage = useMemo(
    () => ({ columns, rows, cellTruncated, hiddenColumns }),
    [columns, rows, cellTruncated, hiddenColumns],
  );
  const copyRefusal = range ? resultRangeCopyRefusal(resultPage, range) : null;
  const sqlInText = useMemo(
    () =>
      pageViewEnabled && range && range.left === range.right && copyRefusal === null
        ? serializeResultRangeSqlIn(resultPage, range)
        : null,
    [pageViewEnabled, range, copyRefusal, resultPage],
  );
  const rangeStats = useMemo(
    () => (pageViewEnabled && isMultiCell && range ? computeResultRangeStats(resultPage, range) : null),
    [pageViewEnabled, isMultiCell, range, resultPage],
  );

  // Compute eligible FKs for the current selected data row.
  const eligibleFKs = useMemo(() => {
    if (!navigationCapability || !selectedCell || selectedHeader) {
      return [];
    }
    if (navigationCapability.foreignKeysTruncated) {
      return [];
    }
    const columnNames = columns.map((col) => col.name);
    const result: Array<{ foreignKey: string; localValues: readonly string[]; referencedDatabase: string; referencedObject: string; referencedColumns: readonly string[] }> = [];
    for (const fk of navigationCapability.foreignKeys) {
      // Fail-closed: skip empty or duplicate FK column lists.
      if (fk.columns.length === 0) continue;
      if (new Set(fk.columns).size !== fk.columns.length) continue;

      const localValues: string[] = [];
      let eligible = true;
      for (const fkCol of fk.columns) {
        const colIndex = columnNames.indexOf(fkCol);
        if (colIndex === -1 || hiddenColumns.has(colIndex) || columnNames.filter((n) => n === fkCol).length !== 1) {
          eligible = false;
          break;
        }
        // Exclude FK columns whose values are masked — never send masked
        // raw-protected values to construct a related-record request.
        if (!isColumnCopyable(columns[colIndex]!)) {
          eligible = false;
          break;
        }
        const cellValue = rows[selectedCell.row]?.[colIndex];
        if (cellValue === null || cellValue === undefined) {
          eligible = false;
          break;
        }
        localValues.push(String(cellValue));
      }
      if (eligible && localValues.length === fk.columns.length) {
        result.push({
          foreignKey: fk.name,
          localValues,
          referencedDatabase: fk.referencedDatabase,
          referencedObject: fk.referencedObject,
          referencedColumns: fk.referencedColumns,
        });
      }
    }
    return result;
  }, [navigationCapability, selectedCell, selectedHeader, columns, rows, hiddenColumns]);

  const prevEligibleCountRef = useRef(eligibleFKs.length);
  useEffect(() => {
    if (prevEligibleCountRef.current > 0 && eligibleFKs.length === 0 && onRelatedRecordsIneligible) {
      onRelatedRecordsIneligible();
    }
    prevEligibleCountRef.current = eligibleFKs.length;
  }, [eligibleFKs.length, onRelatedRecordsIneligible]);

  function showFeedback(message: string, type: "success" | "error") {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    setCopyFeedback({ message, type });
    feedbackTimerRef.current = setTimeout(() => {
      setCopyFeedback(null);
    }, 2000);
  }

  function getCellCopyText(value: QueryResultCellValue): string {
    if (value === null) return t("result.nullMarker");
    if (typeof value === "boolean") return value ? "true" : "false";
    return String(value);
  }

  function selectCellAt(point: ResultCellPoint, extendFrom?: ResultCellPoint) {
    setSelection((current) => ({ anchor: extendFrom ? current?.anchor ?? extendFrom : point, end: point }));
    setSelectedHeader(null);
  }

  function selectHeaderAt(colIndex: number) {
    setSelectedHeader({ colIndex, name: columns[colIndex]?.name ?? "" });
    setSelection(null);
  }

  function handleCellClick(row: number, col: number, extend: boolean) {
    const point = { row, col };
    setActiveCell(point);
    selectCellAt(point, extend ? point : undefined);
    if (extend) focusCell(row, col);
  }

  function handleHeaderClick(col: number) {
    setActiveCell({ row: -1, col });
    selectHeaderAt(col);
  }

  function resetViewSelection(active: ResultCellPoint = { row: 0, col: visibleColumns[0] ?? 0 }) {
    setSelection(null);
    setSelectedHeader(null);
    setActiveCell(active);
    resetScrollPosition();
  }

  function toggleColumn(index: number) {
    const next = new Set(hiddenColumns);
    if (!next.delete(index)) {
      if (visibleColumns.length === 1) return;
      next.add(index);
      setSort((current) => current?.column === index ? null : current);
      setFilter((current) => current?.column === index ? null : current);
    }
    setHiddenColumns(next);
    resetViewSelection({ row: 0, col: columns.findIndex((_, column) => !next.has(column)) });
  }

  function hideAllNullColumns() {
    if (hideableAllNullColumns.length === 0) return;
    const next = new Set(hiddenColumns);
    for (const index of hideableAllNullColumns) {
      next.add(index);
    }
    setSort((current) => (current && next.has(current.column) ? null : current));
    setFilter((current) => (current && next.has(current.column) ? null : current));
    setHiddenColumns(next);
    const firstVisible = columns.findIndex((_, column) => !next.has(column));
    resetViewSelection({ row: 0, col: firstVisible === -1 ? 0 : firstVisible });
    setColumnPickerOpen(false);
  }

  function cycleSort(column: number) {
    if (!pageViewEnabled || hiddenColumns.has(column) || !isColumnCopyable(columns[column])) return;
    setSort((current) => current?.column !== column ? { column, direction: "ascending" }
      : current.direction === "ascending" ? { column, direction: "descending" } : null);
    resetViewSelection({ row: -1, col: column });
    focusCell(-1, column);
  }

  function handleGridKeyDown(event: React.KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "c" && isMultiCell) {
      event.preventDefault();
      void handleCopy();
      return;
    }
    const { row, col } = activeCell;
    const key = event.key;
    if (key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown") {
      event.preventDefault();
      const horizontal = key === "ArrowLeft" || key === "ArrowRight";
      if (event.shiftKey && row === -1 && horizontal) {
        adjustColumnWidth(col, (key === "ArrowRight" ? 1 : -1) * RESULT_COLUMN_KEY_STEP);
        return;
      }
      const position = visibleColumns.indexOf(col) + (key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0);
      const next = {
        row: Math.max(event.shiftKey && row >= 0 ? 0 : -1, Math.min(rowCount - 1, row + (key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0))),
        col: visibleColumns[Math.max(0, Math.min(visibleColumns.length - 1, position))] ?? col,
      };
      if (event.shiftKey && row >= 0) selectCellAt(next, activeCell);
      setActiveCell(next);
      ensureRowVisible(next.row);
      focusCell(next.row, next.col);
      return;
    }
    if (key === "Enter" && event.shiftKey && row === -1 && pageViewEnabled && isColumnCopyable(columns[col])) {
      event.preventDefault();
      cycleSort(col);
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (row === -1) selectHeaderAt(col);
      else selectCellAt(activeCell);
    } else if (key === "Escape" && isMultiCell) {
      event.preventDefault();
      setSelection(null);
    }
  }

  function handleExport(format: "csv" | "json") {
    if (!exportEnabled || !pageExportable) return;
    let text: string;
    try {
      const serialize = format === "csv" ? serializeQueryResultCsv : serializeQueryResultJson;
      text = serialize(columns, deliveredRows, deliveredTruncation);
    } catch {
      showFeedback(t(format === "csv" ? "result.exportCsvBlocked" : "result.exportJsonBlocked"), "error");
      return;
    }
    const mime = format === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8";
    downloadTextFile(text, `query-results.${format}`, mime);
  }

  async function handleCopy(format: "tsv" | "markdown" | "csv" | "json" | "sqlIn" = "tsv") {
    if (format !== "tsv" && (!pageViewEnabled || !range)) return;
    let text: string;
    if (range) {
      const refusal = resultRangeCopyRefusal(resultPage, range);
      if (refusal) {
        showFeedback(t(isMultiCell ? "result.copyRangeBlocked" : refusal === "truncated" ? "result.copyTruncatedBlocked" : "result.copyNotAllowed"), "error");
        return;
      }
      if (isMultiCell || format !== "tsv") {
        const serialize = {
          csv: serializeResultRangeCsv,
          markdown: serializeResultRangeMarkdown,
          tsv: serializeResultRangeTsv,
          json: serializeResultRangeJson,
          sqlIn: serializeResultRangeSqlIn,
        }[format];
        const serialized = serialize(resultPage, range);
        if (serialized === null) return;
        text = serialized;
      } else {
        text = getCellCopyText(rows[range.top]?.[range.left] ?? null);
      }
    } else if (selectedHeader) {
      text = selectedHeader.name;
    } else {
      return;
    }
    const success = await copyToClipboard(text);
    showFeedback(
      success ? t("result.copySuccess") : t("result.copyFailed"),
      success ? "success" : "error",
    );
  }

  function copyButtonLabel(): string {
    if (isMultiCell) {
      return t(copyRefusal ? "result.copyRangeBlocked" : "result.copyRange");
    }
    if (range) {
      if (copyRefusal === "truncated") {
        return t("result.copyTruncatedBlocked");
      }
      if (copyRefusal !== null) {
        return t("result.copyNotAllowed");
      }
      return t("result.copyCellAriaLabel", { value: getCellCopyText(rows[range.top]?.[range.left] ?? null) });
    }
    if (selectedHeader) {
      return t("result.copyColumnNameAriaLabel", { name: selectedHeader.name });
    }
    return t("result.copyCellValue");
  }

  const viewerValue = selectedCell ? rows[selectedCell.row]?.[selectedCell.col] : undefined;
  const viewerColumn = selectedCell ? columns[selectedCell.col] : undefined;
  const viewableCell = selectedCell && viewerColumn && isColumnCopyable(viewerColumn) &&
    cellTruncated[selectedCell.row]?.[selectedCell.col] === false &&
    typeof viewerValue === "string" && viewerValue.length > 0
    ? { name: viewerColumn.name, value: viewerValue }
    : null;

  if (deliveredRows.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("result.noRows")}</p>;
  }

  return (
    <div className="space-y-2" data-density={density}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={(!range && !selectedHeader) || copyRefusal !== null}
          onClick={() => void handleCopy()}
          title={t(isMultiCell && copyRefusal ? "result.copyRangeBlocked" : "result.gridSelectionHelp")}
          aria-label={copyButtonLabel()}
          data-testid="copy-selection"
        >
          <CopyMorphIcon copied={copyFeedback?.type === "success"} />
          {t(isMultiCell ? "result.copyRange" : "result.copyCellValue")}
        </Button>
        {pageViewEnabled && isMultiCell && (
          <Button type="button" size="sm" variant="outline" disabled={copyRefusal !== null}
            title={copyRefusal ? t("result.copyRangeBlocked") : undefined}
            onClick={() => void handleCopy("markdown")}>
            {t("result.copyRangeMarkdown")}
          </Button>
        )}
        {pageViewEnabled && range && (
          <Button type="button" size="sm" variant="outline" disabled={copyRefusal !== null}
            title={copyRefusal ? t("result.copyRangeBlocked") : undefined}
            onClick={() => void handleCopy("csv")}>
            {t("result.copyRangeCsv")}
          </Button>
        )}
        {pageViewEnabled && range && (
          <Button type="button" size="sm" variant="outline" disabled={copyRefusal !== null}
            title={copyRefusal ? t("result.copyRangeBlocked") : undefined}
            onClick={() => void handleCopy("json")}>
            {t("result.copyRangeJson")}
          </Button>
        )}
        {pageViewEnabled && range && range.left === range.right && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={copyRefusal !== null || sqlInText === null}
            title={
              copyRefusal
                ? t("result.copyRangeBlocked")
                : sqlInText === null
                  ? t("result.copyRangeSqlInUnavailable")
                  : undefined
            }
            onClick={() => void handleCopy("sqlIn")}
          >
            {t("result.copyRangeSqlIn")}
          </Button>
        )}
        <QueryResultCellViewer
          key={viewableCell && selectedCell ? `${selectedCell.row}:${selectedCell.col}` : "unavailable"}
          cell={viewableCell}
        />
        {exportEnabled && <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => handleExport("csv")}
          disabled={!pageExportable}
          title={!pageExportable ? t("result.exportCsvBlocked") : undefined}
          aria-label={!pageExportable ? t("result.exportCsvBlocked") : undefined}
          data-testid="export-csv"
        >
          <Download className="size-3.5" aria-hidden />
          {t("result.exportCsv")}
        </Button>}
        {exportEnabled && <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => handleExport("json")}
          disabled={!pageExportable}
          title={!pageExportable ? t("result.exportJsonBlocked") : undefined}
          aria-label={!pageExportable ? t("result.exportJsonBlocked") : undefined}
          data-testid="export-json"
        >
          <Download className="size-3.5" aria-hidden />
          {t("result.exportJson")}
        </Button>}
        {pageViewEnabled && columns.length > 1 && (
          <>
            <Button type="button" size="sm" variant={freezeFirst ? "secondary" : "outline"}
              disabled={transposed}
              aria-pressed={freezeFirst} onClick={() => setFreezeFirst((current) => !current)}>
              {t("result.freezeFirstColumn")}
            </Button>
            <Popover open={columnPickerOpen} onOpenChange={(open) => {
              setColumnPickerOpen(open);
              if (open) setColumnSearch("");
            }}>
              <PopoverTrigger render={<Button type="button" size="sm" variant="outline" />}>
                {t("result.visibleColumns")}
                <ChevronDown
                  className={cn(
                    "size-3 transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
                    columnPickerOpen && "rotate-180",
                  )}
                  aria-hidden
                />
              </PopoverTrigger>
              <PopoverContent align="start" initialFocus={columnSearchRef} className="max-w-[calc(100vw-2rem)]">
                <PopoverTitle>{t("result.visibleColumns")}</PopoverTitle>
                <Input ref={columnSearchRef} type="search" aria-label={t("result.searchColumns")}
                  placeholder={t("result.searchColumns")} value={columnSearch}
                  onChange={(event) => setColumnSearch(event.target.value)} />
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {matchingColumns.length === 0 ? (
                    <p role="status" className="text-muted-foreground">{t("result.noMatchingColumns")}</p>
                  ) : matchingColumns.map((index) => (
                    <label key={index} className="flex min-h-7 items-center gap-2 rounded px-1 has-[:disabled]:opacity-50">
                      <input type="checkbox" className="size-4 shrink-0 accent-primary"
                        checked={!hiddenColumns.has(index)}
                        disabled={visibleColumns.length === 1 && !hiddenColumns.has(index)}
                        onChange={() => toggleColumn(index)} />
                      <span className="truncate" title={columnLabel(index)}>{columnLabel(index)}</span>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1 border-t border-border pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-testid="hide-all-null-columns"
                    disabled={hideableAllNullColumns.length === 0}
                    onClick={hideAllNullColumns}
                  >
                    {t("result.hideAllNullColumns")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-testid="auto-fit-columns"
                    onClick={autoFitVisibleColumns}
                  >
                    {t("result.autoFitColumns")}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={hiddenColumns.size === 0} onClick={() => {
                    setHiddenColumns(new Set());
                    resetViewSelection({ row: 0, col: 0 });
                    setColumnPickerOpen(false);
                  }}>
                    {t("result.showAllColumns")}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          </>
        )}
        {pageViewEnabled && (
          <>
            <Button
              type="button"
              size="sm"
              variant={transposed ? "secondary" : "outline"}
              aria-pressed={transposed}
              data-testid="toggle-transpose-view"
              onClick={() => {
                setTransposed((current) => !current);
                resetViewSelection();
              }}
            >
              {t("result.transposeView")}
            </Button>
            <select
              aria-label={t("result.densityLabel")}
              data-testid="result-density-select"
              value={density}
              onChange={(event) => {
                const next = normalizeResultDensity(event.target.value);
                setDensity(next);
                setResultDensity(next);
              }}
              className="h-7 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="compact">{t("result.densityCompact")}</option>
              <option value="default">{t("result.densityDefault")}</option>
              <option value="comfortable">{t("result.densityComfortable")}</option>
            </select>
          </>
        )}
        {eligibleFKs.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  ref={relatedRecordsTriggerRef}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="group/related-trigger"
                  data-testid="related-records"
                />
              }
            >
              <ListTree className="size-3.5" aria-hidden />
              {t("result.relatedRecords")}
              <ChevronDown
                className="size-3 transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] group-data-[popup-open]/related-trigger:rotate-180 motion-reduce:transition-none"
                aria-hidden
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {eligibleFKs.map((fk) => (
                <DropdownMenuItem
                  key={fk.foreignKey}
                  onClick={() => navigationCapability?.onNavigate(fk.foreignKey, fk.localValues)}
                >
                  {t("result.relatedRecordsFor", {
                    foreignKey: fk.foreignKey,
                    referencedTable: `${fk.referencedDatabase}.${fk.referencedObject}`,
                  })}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {copyFeedback && (
          <span
            role="status"
            aria-live="polite"
            className="ch-arrival inline-flex items-center gap-1 text-xs font-medium text-foreground"
          >
            {copyFeedback.type === "success" ? (
              <Check className="size-3 text-[var(--status-success)]" aria-hidden />
            ) : (
              <TriangleAlert className="size-3 text-[var(--status-danger)]" aria-hidden />
            )}
            {copyFeedback.message}
          </span>
        )}
      </div>
      {filterableColumns.length > 0 && (
        <div className="space-y-1.5 rounded-md border border-border bg-muted/20 px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium">{t("result.pageView")}</span>
            <select
              aria-label={t("result.filterColumn")}
              value={filter?.column ?? ""}
              onChange={(event) => {
                const value = event.target.value;
                setFilter(value === "" ? null : { column: Number(value), text: "" });
                resetViewSelection();
              }}
              className="h-8 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">{t("result.filterColumn")}</option>
              {filterableColumns.map((index) => (
                <option key={index} value={index}>{columnLabel(index)}</option>
              ))}
            </select>
            <Input
              aria-label={t("result.filterContains")}
              placeholder={t("result.filterContains")}
              disabled={filter === null}
              value={filter?.text ?? ""}
              onChange={(event) => {
                if (!filter) return;
                setFilter({ ...filter, text: event.target.value });
                resetViewSelection();
              }}
              className="w-44 max-w-full"
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setSort(null);
                setFilter(null);
                resetViewSelection();
              }}
            >
              {t("result.resetPageView")}
            </Button>
            {filter?.text ? (
              <span role="status" className="text-xs tabular-nums text-muted-foreground">
                {t("result.pageMatchCount", { visible: rows.length, delivered: deliveredRows.length })}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">{t("result.pageViewHelp")}</p>
        </div>
      )}
      {pageViewEnabled && transposed ? (
        <QueryResultTransposedView
          columns={columns}
          visibleColumns={visibleColumns}
          rows={rows}
          cellTruncated={cellTruncated}
          sort={sort}
          density={density}
          selectedRange={range}
          onSelectCell={(rowIndex, colIndex) => handleCellClick(rowIndex, colIndex, false)}
          renderCell={(value, truncated) => (
            <ResultCell
              value={value}
              truncated={truncated}
              nullMarkerLabel={nullMarkerLabel}
              cellTruncatedLabel={cellTruncatedLabel}
            />
          )}
        />
      ) : (
        <div
          ref={scrollportRef}
          data-testid="result-table-scrollport"
          data-virtualized={virtualized ? "true" : undefined}
          onScroll={virtualized ? (event) => setScrollTop(event.currentTarget.scrollTop) : undefined}
          className={cn(
            "rounded-lg border border-border",
            virtualized ? "max-h-[60vh] overflow-auto" : "overflow-x-auto",
          )}
          style={frozenColumn === undefined ? undefined : { scrollPaddingInlineStart: displayedWidth(frozenColumn) }}>
          <span id={gridDescriptionId} className="sr-only">
            {t("result.gridSelectionHelp")}{pageViewEnabled ? ` ${t("result.sortKeyboardHelp")}` : ""}
          </span>
          <table
            role="grid"
            className="table-fixed border-collapse text-sm"
            style={{ width: visibleColumns.reduce((sum, index) => sum + displayedWidth(index), 0) }}
            aria-multiselectable="true"
            aria-describedby={gridDescriptionId}
            aria-rowcount={virtualized ? rowCount + 1 : undefined}
            onKeyDown={handleGridKeyDown}
          >
            <colgroup>
              {visibleColumns.map((index) => (
                <col key={index} style={{ width: displayedWidth(index) }} />
              ))}
            </colgroup>
            <thead className={virtualized ? "sticky top-0 z-20 bg-background" : undefined}>
              <tr
                aria-rowindex={virtualized ? 1 : undefined}
                className="border-b border-border bg-muted/30 text-left text-xs uppercase tracking-wide text-muted-foreground"
              >
                {visibleColumns.map((colIndex) => {
                  const column = columns[colIndex]!;
                  const isActive =
                    (rowCount === 0 && colIndex === Math.max(0, activeCell.col)) ||
                    (activeCell?.row === -1 && activeCell.col === colIndex);
                  const isSelected = selectedHeader?.colIndex === colIndex;
                  const frozen = colIndex === frozenColumn;
                  const sortable = pageViewEnabled && isColumnCopyable(column);
                  const direction = sort?.column === colIndex ? sort.direction : undefined;
                  const SortIcon = direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ArrowDownUp;
                  const sortLabel = direction === "ascending"
                    ? t("result.sortDescending", { name: column.name })
                    : direction === "descending"
                      ? t("result.sortOriginal", { name: column.name })
                      : t("result.sortAscending", { name: column.name });
                  return (
                    <th
                      key={colIndex}
                      ref={(el) => setCellRef(-1, colIndex, el)}
                      scope="col"
                      tabIndex={isActive ? 0 : -1}
                      onClick={() => handleHeaderClick(colIndex)}
                      onFocus={() => setActiveCell({ row: -1, col: colIndex })}
                      data-selected={isSelected ? "" : undefined}
                      aria-selected={isSelected}
                      aria-label={column.name}
                      aria-sort={direction}
                      aria-keyshortcuts={sortable ? "Shift+ArrowLeft Shift+ArrowRight Shift+Enter" : "Shift+ArrowLeft Shift+ArrowRight"}
                      aria-description={t("result.columnWidth", { width: displayedWidth(colIndex) })}
                      data-frozen-column={frozen ? "" : undefined}
                      className={cn(
                        "cursor-default select-none font-medium focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring",
                        densityClass,
                        "pr-5",
                        frozen
                          ? cn("sticky start-0 bg-background shadow-[1px_0_var(--border)]", virtualized ? "z-30" : "z-20")
                          : "relative",
                        isSelected && "ring-2 ring-inset ring-ring",
                      )}
                    >
                      <div className="flex min-w-0 items-center justify-between gap-1">
                        <span className="truncate">{column.name}</span>
                        {sortable && (
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-label={sortLabel}
                            title={sortLabel}
                            className={cn("ch-interactive inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring", direction && "bg-primary/10 text-primary")}
                            onClick={(event) => { event.stopPropagation(); cycleSort(colIndex); }}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            <SortIcon className="size-3.5" aria-hidden />
                          </button>
                        )}
                      </div>
                      <span
                        aria-hidden="true"
                        title={t("result.resizeColumn", { name: column.name })}
                        data-testid="result-column-resize"
                        className="absolute inset-y-0 right-0 w-3 cursor-col-resize touch-none border-r border-border transition-colors duration-[var(--motion-micro)] hover:border-primary hover:bg-primary/15 active:border-primary active:bg-primary/25"
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => {
                          event.stopPropagation();
                          autoFitColumn(colIndex);
                        }}
                        onPointerDown={(event) => {
                          if (event.button !== 0 || !event.isPrimary) return;
                          event.preventDefault();
                          event.currentTarget.setPointerCapture(event.pointerId);
                          resizeDrag.current = { pointerId: event.pointerId, column: colIndex, startX: event.clientX, width: displayedWidth(colIndex) };
                        }}
                        onPointerMove={(event) => {
                          const drag = resizeDrag.current;
                          if (drag?.pointerId === event.pointerId && drag.column === colIndex) {
                            adjustColumnWidth(colIndex, event.clientX - drag.startX, drag.width);
                          }
                        }}
                        onLostPointerCapture={(event) => {
                          if (resizeDrag.current?.pointerId === event.pointerId) resizeDrag.current = null;
                        }}
                      />
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {topSpacerHeight > 0 ? (
                <tr aria-hidden="true" data-testid="result-virtual-spacer-top">
                  <td
                    colSpan={visibleColumns.length}
                    className="border-0 p-0"
                    style={{ height: topSpacerHeight }}
                  />
                </tr>
              ) : null}
              {rows.slice(virtualStartRow, virtualEndRow).map((row, sliceOffset) => {
                const rowIndex = virtualStartRow + sliceOffset;
                return (
                  <tr
                    key={rowIndex}
                    aria-rowindex={virtualized ? rowIndex + 2 : undefined}
                    data-row-index={virtualized ? rowIndex : undefined}
                    className="border-b border-border/60"
                  >
                    {visibleColumns.map((cellIndex) => {
                      const cell = row[cellIndex]!;
                      const frozen = cellIndex === frozenColumn;
                      const isActive =
                        (activeCell?.row === rowIndex && activeCell.col === cellIndex) ||
                        (fallbackTabRow === rowIndex && activeCell.col === cellIndex);
                      const isSelected = !!range &&
                        rowIndex >= range.top && rowIndex <= range.bottom &&
                        cellIndex >= range.left && cellIndex <= range.right;
                      return (
                        <td
                          key={cellIndex}
                          ref={(el) => setCellRef(rowIndex, cellIndex, el)}
                          tabIndex={isActive ? 0 : -1}
                          onMouseDown={(event) => { if (event.shiftKey) event.preventDefault(); }}
                          onClick={(event) => handleCellClick(rowIndex, cellIndex, event.shiftKey)}
                          onFocus={() => setActiveCell({ row: rowIndex, col: cellIndex })}
                          data-selected={isSelected ? "" : undefined}
                          aria-selected={isSelected}
                          data-frozen-column={frozen ? "" : undefined}
                          className={cn(
                            "cursor-default focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring",
                            densityClass,
                            frozen && "sticky start-0 z-10 bg-background shadow-[1px_0_var(--border)]",
                            isSelected && isMultiCell && !frozen && "bg-primary/10",
                            isSelected && (isMultiCell
                              ? "ring-1 ring-inset ring-primary/40"
                              : "ring-2 ring-inset ring-ring"),
                          )}
                        >
                          <ResultCell
                            value={cell}
                            truncated={isCellTruncated(rowIndex, cellIndex)}
                            nullMarkerLabel={nullMarkerLabel}
                            cellTruncatedLabel={cellTruncatedLabel}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {bottomSpacerHeight > 0 ? (
                <tr aria-hidden="true" data-testid="result-virtual-spacer-bottom">
                  <td
                    colSpan={visibleColumns.length}
                    className="border-0 p-0"
                    style={{ height: bottomSpacerHeight }}
                  />
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
      {rangeStats && (
        <div
          role="status"
          aria-live="polite"
          data-testid="result-selection-stats"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-muted/20 px-2.5 py-1.5 text-xs tabular-nums text-muted-foreground"
        >
          <span className="font-medium text-foreground">
            {t("result.selectionStatsCells", {
              cells: rangeStats.cellCount,
              rows: rangeStats.rowCount,
              cols: rangeStats.colCount,
            })}
          </span>
          {rangeStats.statsEligible ? (
            <>
              <span>{t("result.selectionStatsNonNull", { count: rangeStats.nonNullCount })}</span>
              <span>{t("result.selectionStatsDistinct", { count: rangeStats.distinctCount })}</span>
              {rangeStats.numericCount > 0 &&
              rangeStats.sum !== null &&
              rangeStats.avg !== null &&
              rangeStats.min !== null &&
              rangeStats.max !== null ? (
                <>
                  <span>{t("result.selectionStatsSum", { value: formatStatNumber(rangeStats.sum) })}</span>
                  <span>{t("result.selectionStatsAvg", { value: formatStatNumber(rangeStats.avg) })}</span>
                  <span>{t("result.selectionStatsMin", { value: formatStatNumber(rangeStats.min) })}</span>
                  <span>{t("result.selectionStatsMax", { value: formatStatNumber(rangeStats.max) })}</span>
                </>
              ) : null}
            </>
          ) : (
            <span>{t("result.selectionStatsUnavailable")}</span>
          )}
        </div>
      )}
      {rowCount === 0 ? (
        <p className="text-sm text-muted-foreground">{t("result.pageNoMatches")}</p>
      ) : null}
    </div>
  );
}

/**
 * Render one JSON-safe cell. SQL NULL is preserved as an explicit, localized
 * marker — never coerced to 0, empty string, or "undefined". A truncated cell
 * keeps the backend's safe prefix value unchanged and gains a separate
 * accessible badge; the flag never becomes part of the rendered value.
 */
function ResultCell({
  value,
  truncated,
  nullMarkerLabel,
  cellTruncatedLabel,
}: {
  value: QueryResultCellValue;
  truncated?: boolean;
  nullMarkerLabel: string;
  cellTruncatedLabel: string;
}) {
  const rendered =
    value === null ? (
      <span className="min-w-0 truncate font-mono italic text-muted-foreground">{nullMarkerLabel}</span>
    ) : typeof value === "boolean" ? (
      <span className="min-w-0 truncate font-mono text-foreground">{value ? "true" : "false"}</span>
    ) : (
      <span className="min-w-0 truncate font-mono text-foreground">{String(value)}</span>
    );

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {rendered}
      {truncated ? (
        <Badge
          variant="outline"
          className="shrink-0 border-amber-500/50 px-1 py-0 text-[10px] font-medium text-amber-700 transition-none dark:text-amber-300"
          title={cellTruncatedLabel}
          aria-label={cellTruncatedLabel}
          data-testid="cell-truncated-badge"
        >
          {cellTruncatedLabel}
        </Badge>
      ) : null}
    </span>
  );
}
