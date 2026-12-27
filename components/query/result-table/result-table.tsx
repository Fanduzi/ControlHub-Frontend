"use client";

import type * as React from "react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import {
  QueryResultTransposedView,
  RESULT_DENSITY_CELL_CLASSES,
} from "@/components/query/query-result-transposed-view";
import type {
  ComparableCellOption,
  PinnedCellSnapshot,
} from "@/components/query/cell-inspector-toolbar";
import type { ResultDiffContext } from "./result-diff-dialog";
import { copyToClipboard } from "@/lib/clipboard";
import {
  getResultDensity,
  type QueryResultDensity,
} from "@/lib/query-editor-preferences";
import { canRenderResultChart } from "@/lib/query-result-chart";
import { serializeQueryResultCsv } from "@/lib/query-result-csv";
import {
  hasTemporaryRevealGrant,
  isQueryResultExportable,
  serializeQueryResultJson,
  serializeQueryResultMarkdown,
} from "@/lib/query-result-export";
import {
  isResultPageFilterActive,
  RESULT_FILTER_ALL_COLUMNS,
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
import type { QueryExecuteResponse } from "@/types/query-execution";
import { ResultCell, ResultGridTable } from "./result-grid-table";
import {
  computeEligibleForeignKeys,
  downloadTextFile,
  extractDisclosureRevealTarget,
  getCellCopyText,
  RESULT_COLUMN_KEY_STEP,
  RESULT_ROW_ESTIMATED_HEIGHT,
  RESULT_TABLE_VIRTUALIZATION_THRESHOLD,
  RESULT_VIRTUAL_DEFAULT_VIEWPORT_HEIGHT,
  RESULT_VIRTUAL_OVERSCAN,
  type DisclosureRevealTarget,
  type NavigationCapability,
  type ResultCopyFeedback,
  type ResultCopyFormat,
} from "./result-helpers";
import {
  ResultPageFilterBar,
  ResultSelectionStatsBar,
  ResultTableToolbar,
  type ResultViewMode,
} from "./result-toolbar";
import { useResultColumnLayout } from "./use-result-column-layout";

const ResultChartView = lazy(() =>
  import("./result-chart-view").then((mod) => ({
    default: mod.ResultChartView,
  })),
);

/**
 * Roving-focus grid for a single delivered result page. Arrow keys move focus
 * and Enter/Space select a cell or header; Shift extends a data-cell range.
 * Execution-keyed remounts reset transient selection while restoring any saved
 * per-target column width/visibility layout for the same column signature.
 */
export function ResultTable({
  targetId,
  columns,
  rows: deliveredRows,
  cellTruncated: deliveredTruncation,
  navigationCapability,
  relatedRecordsTriggerRef,
  onRelatedRecordsIneligible,
  exportEnabled,
  pageViewEnabled = false,
  resultDiffContext,
  onRequestDisclosureReveal,
}: {
  targetId?: number;
  columns: QueryExecuteResponse["columns"];
  rows: QueryExecuteResponse["rows"];
  cellTruncated: readonly (readonly boolean[])[];
  navigationCapability?: NavigationCapability;
  relatedRecordsTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  onRelatedRecordsIneligible?: () => void;
  exportEnabled: boolean;
  pageViewEnabled?: boolean;
  resultDiffContext?: ResultDiffContext;
  onRequestDisclosureReveal?: (target: DisclosureRevealTarget) => void;
}) {
  const t = useTranslations("queryWorkbench");
  const nullMarkerLabel = t("result.nullMarker");
  const cellTruncatedLabel = t("result.cellTruncated");

  const columnNames = useMemo(() => columns.map((column) => column.name), [columns]);

  // Display-only page view: sort/filter reorder and hide *aligned* view rows;
  // the delivered page stays the source of truth for export and paging.
  const [sort, setSort] = useState<ResultPageSort | null>(null);
  const [filter, setFilter] = useState<ResultPageFilter | null>(null);
  const [freezeFirst, setFreezeFirst] = useState(false);
  const [viewMode, setViewMode] = useState<ResultViewMode>("table");
  const [density, setDensity] = useState<QueryResultDensity>(() =>
    pageViewEnabled ? getResultDensity() : "default",
  );

  const scrollportRef = useRef<HTMLDivElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const filterOperatorRef = useRef<HTMLSelectElement>(null);
  const chartViewButtonRef = useRef<HTMLButtonElement>(null);
  const pendingFilterFocusRef = useRef<"input" | "operator" | null>(null);
  const pendingChartToggleFocusRef = useRef(false);
  const [scrollportWidth, setScrollportWidth] = useState(0);
  const [scrollportHeight, setScrollportHeight] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const pendingFocusRef = useRef<ResultCellPoint | null>(null);

  const layout = useResultColumnLayout({
    targetId,
    columns,
    columnNames,
    deliveredRows,
    deliveredTruncation,
    pageViewEnabled,
    nullMarkerLabel,
    scrollportWidth,
    freezeFirst,
  });
  const {
    canPersistLayout,
    hiddenColumns,
    visibleColumns,
    frozenColumn,
    hideableAllNullColumns,
    toggleableAllNullCount,
    hideAllNullActive,
    hasCustomLayout,
    hasSavedLayout,
    isLayoutDirty,
    displayedWidth,
    adjustColumnWidth,
    autoFitColumn,
    autoFitVisibleColumns,
    saveColumnLayout,
  } = layout;

  const { rows, cellTruncated } = useMemo(
    () =>
      viewQueryResultPage(
        { columns, rows: deliveredRows, cellTruncated: deliveredTruncation, hiddenColumns },
        sort,
        filter,
      ),
    [columns, deliveredRows, deliveredTruncation, hiddenColumns, sort, filter],
  );

  const filterableColumns = pageViewEnabled
    ? visibleColumns.filter((index) => isColumnCopyable(columns[index]))
    : [];
  const densityClass = RESULT_DENSITY_CELL_CLASSES[density];

  const hasDuplicateNames = new Set(columnNames).size !== columns.length;
  function columnLabel(index: number) {
    const name = columnNames[index]!;
    return hasDuplicateNames ? `${name} (${index + 1})` : name;
  }

  // Roving-tabindex active cell. row = -1 means the header row.
  // Initialized to the first visible data cell so Tab can enter the grid.
  const [activeCell, setActiveCell] = useState<ResultCellPoint>(() => ({
    row: 0,
    col: layout.initialFirstVisibleCol,
  }));
  // Ref map for programmatic focus during arrow-key navigation.
  const cellRefs = useRef<Map<string, HTMLElement>>(new Map());

  const rowCount = rows.length;
  const virtualized = viewMode === "table" && rowCount > RESULT_TABLE_VIRTUALIZATION_THRESHOLD;
  const estimatedRowHeight = RESULT_ROW_ESTIMATED_HEIGHT[density];
  const effectiveViewportHeight =
    scrollportHeight > 0 ? scrollportHeight : RESULT_VIRTUAL_DEFAULT_VIEWPORT_HEIGHT;
  const maxVirtualScrollTop = Math.max(0, rowCount * estimatedRowHeight - effectiveViewportHeight);
  const clampedScrollTop = virtualized ? Math.max(0, Math.min(scrollTop, maxVirtualScrollTop)) : 0;
  const rawStartRow = virtualized ? Math.floor(clampedScrollTop / estimatedRowHeight) : 0;
  const visibleRowSpan = virtualized
    ? Math.max(1, Math.ceil(effectiveViewportHeight / estimatedRowHeight))
    : rowCount;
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
    if (!scrollport || (!pageViewEnabled && !virtualized) || viewMode !== "table" || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      setScrollportWidth(scrollport.clientWidth);
      setScrollportHeight(scrollport.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scrollport);
    return () => observer.disconnect();
  }, [pageViewEnabled, virtualized, viewMode, deliveredRows.length]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    const el = cellRefs.current.get(`${pending.row},${pending.col}`);
    if (el) {
      pendingFocusRef.current = null;
      el.focus();
    }
  }, [virtualStartRow, virtualEndRow, activeCell]);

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
  const [selectedWholeColumn, setSelectedWholeColumn] = useState<number | null>(null);
  const [selectedHeader, setSelectedHeader] = useState<{
    colIndex: number;
    name: string;
  } | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pinnedCell, setPinnedCell] = useState<PinnedCellSnapshot | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<ResultCopyFeedback | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear the feedback timer on unmount. Selection state resets automatically
  // via the key={executionId} prop on ResultTable which forces a remount.
  useEffect(() => {
    setPinnedCell(null);
  }, [targetId]);

  useEffect(() => {
    return () => {
      setPinnedCell(null);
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
  // column, temporary reveal grant, or corrupt matrix disables the control,
  // not only truncation. The gate and download use the delivered page, never
  // the sorted/filtered view.
  const pageHasRevealGrant = hasTemporaryRevealGrant(columns);
  const pageExportable = isQueryResultExportable(columns, deliveredRows, deliveredTruncation);
  const chartEligible = useMemo(
    () => canRenderResultChart(columns, rows, hiddenColumns, cellTruncated),
    [columns, rows, hiddenColumns, cellTruncated],
  );
  const filterBarVisible =
    filterableColumns.length > 0 && (viewMode !== "chart" || filter !== null);

  useEffect(() => {
    const pending = pendingFilterFocusRef.current;
    if (!pending || !filterBarVisible) return;
    pendingFilterFocusRef.current = null;
    if (pending === "operator") {
      filterOperatorRef.current?.focus();
      return;
    }
    const input = filterInputRef.current;
    if (input && !input.disabled) {
      input.focus();
      input.select();
    }
  }, [filterBarVisible, filter]);

  useEffect(() => {
    if (!pendingChartToggleFocusRef.current || filterBarVisible) return;
    pendingChartToggleFocusRef.current = false;
    const chartBtn = chartViewButtonRef.current;
    if (chartBtn && !chartBtn.disabled) {
      chartBtn.focus();
    }
  }, [filterBarVisible, chartEligible]);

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
    () =>
      pageViewEnabled && (isMultiCell || selectedWholeColumn !== null) && range
        ? computeResultRangeStats(resultPage, range)
        : null,
    [pageViewEnabled, isMultiCell, selectedWholeColumn, range, resultPage],
  );

  const eligibleFKs = useMemo(
    () =>
      computeEligibleForeignKeys(
        navigationCapability,
        selectedCell,
        Boolean(selectedHeader),
        columns,
        rows,
        hiddenColumns,
      ),
    [navigationCapability, selectedCell, selectedHeader, columns, rows, hiddenColumns],
  );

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

  function selectCellAt(point: ResultCellPoint, extendFrom?: ResultCellPoint) {
    setSelection((current) => ({ anchor: extendFrom ? current?.anchor ?? extendFrom : point, end: point }));
    setSelectedWholeColumn(null);
    setSelectedHeader(null);
  }

  function selectHeaderAt(colIndex: number) {
    setSelectedHeader({ colIndex, name: columns[colIndex]?.name ?? "" });
    setSelection(null);
    setSelectedWholeColumn(null);
  }

  function handleCellClick(row: number, col: number, extend: boolean) {
    const point = { row, col };
    setActiveCell(point);
    selectCellAt(point, extend ? point : undefined);
    if (extend) focusCell(row, col);
  }

  function handleCellDragStart(row: number, col: number) {
    const point = { row, col };
    setActiveCell(point);
    setSelection({ anchor: point, end: point });
    setSelectedWholeColumn(null);
    setSelectedHeader(null);
  }

  function handleCellDragMove(row: number, col: number) {
    const point = { row, col };
    setActiveCell(point);
    setSelection((current) => (current ? { anchor: current.anchor, end: point } : { anchor: point, end: point }));
    setSelectedWholeColumn(null);
    setSelectedHeader(null);
  }

  function handleHeaderClick(col: number) {
    setActiveCell({ row: -1, col });
    selectHeaderAt(col);
  }

  function handleSelectColumn(col: number) {
    if (rows.length === 0) {
      handleHeaderClick(col);
      focusCell(-1, col);
      return;
    }
    setActiveCell({ row: 0, col });
    setSelectedHeader(null);
    setSelection({
      anchor: { row: 0, col },
      end: { row: rows.length - 1, col },
    });
    setSelectedWholeColumn(col);
    ensureRowVisible(0);
    focusCell(0, col);
  }

  function handleOpenColumnProfile(col: number) {
    setActiveCell({ row: -1, col });
    selectHeaderAt(col);
    setProfileOpen(true);
  }

  function resetViewSelection(active: ResultCellPoint = { row: 0, col: visibleColumns[0] ?? 0 }) {
    setSelection(null);
    setSelectedWholeColumn(null);
    setSelectedHeader(null);
    setProfileOpen(false);
    setActiveCell(active);
    resetScrollPosition();
  }

  function toggleColumn(index: number) {
    const outcome = layout.toggleColumn(index);
    if (!outcome.changed) return;
    if (outcome.hiddenColumn !== undefined) {
      setSort((current) => (current?.column === outcome.hiddenColumn ? null : current));
      setFilter((current) =>
        current && typeof current.column === "number" && current.column === outcome.hiddenColumn
          ? null
          : current,
      );
    }
    resetViewSelection({ row: 0, col: outcome.firstVisible });
  }

  function toggleHideAllNull() {
    const outcome = layout.toggleHideAllNull();
    if (!outcome.changed) return;
    setSort((current) => (current && outcome.nextHidden.has(current.column) ? null : current));
    setFilter((current) =>
      current && typeof current.column === "number" && outcome.nextHidden.has(current.column)
        ? null
        : current,
    );
    resetViewSelection({ row: 0, col: outcome.firstVisible });
  }

  function hideAllNullColumns() {
    const outcome = layout.hideAllNullColumns();
    if (!outcome.changed) return;
    setSort((current) => (current && outcome.nextHidden.has(current.column) ? null : current));
    setFilter((current) =>
      current && typeof current.column === "number" && outcome.nextHidden.has(current.column)
        ? null
        : current,
    );
    resetViewSelection({ row: 0, col: outcome.firstVisible });
  }

  function resetColumnLayout() {
    layout.resetColumnLayout();
    resetViewSelection({ row: 0, col: 0 });
  }

  function cycleSort(column: number) {
    if (!pageViewEnabled || hiddenColumns.has(column) || !isColumnCopyable(columns[column])) return;
    setSort((current) =>
      current?.column !== column
        ? { column, direction: "ascending" }
        : current.direction === "ascending"
          ? { column, direction: "descending" }
          : null,
    );
    resetViewSelection({ row: -1, col: column });
    focusCell(-1, column);
  }

  function handleGridKeyDown(event: React.KeyboardEvent) {
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === "c" &&
      (isMultiCell || selectedWholeColumn !== null)
    ) {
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
        row: Math.max(
          event.shiftKey && row >= 0 ? 0 : -1,
          Math.min(rowCount - 1, row + (key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0)),
        ),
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
    if (
      pageViewEnabled &&
      event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      (key === " " || event.code === "Space")
    ) {
      event.preventDefault();
      handleSelectColumn(col);
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (row === -1) selectHeaderAt(col);
      else selectCellAt(activeCell);
    } else if (key === "Escape" && (isMultiCell || selectedWholeColumn !== null)) {
      event.preventDefault();
      setSelection(null);
      setSelectedWholeColumn(null);
    }
  }

  function handleResultContainerKeyDown(event: React.KeyboardEvent) {
    if (
      pageViewEnabled &&
      filterableColumns.length > 0 &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "f"
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (filter === null) {
        setFilter({
          column: RESULT_FILTER_ALL_COLUMNS,
          operator: "contains",
          text: "",
        });
        if (!filterBarVisible) {
          pendingFilterFocusRef.current = "input";
          return;
        }
      }
      // Keep active nullary operators (IS NULL / IS NOT NULL) untouched so
      // Ctrl/Cmd+F never silently alters visible rows or invalidates row selection.
      const isNullaryFilter =
        filter?.operator === "is_null" || filter?.operator === "is_not_null";
      if (isNullaryFilter) {
        if (!filterBarVisible) {
          pendingFilterFocusRef.current = "operator";
          return;
        }
        filterOperatorRef.current?.focus();
        return;
      }
      const input = filterInputRef.current;
      if (input && !input.disabled) {
        input.focus();
        input.select();
      } else {
        pendingFilterFocusRef.current = "input";
      }
    }
  }

  function handleExport(format: "csv" | "json" | "markdown") {
    if (!exportEnabled || !pageExportable) return;
    let text: string;
    try {
      const serialize =
        format === "csv"
          ? serializeQueryResultCsv
          : format === "json"
            ? serializeQueryResultJson
            : serializeQueryResultMarkdown;
      text = serialize(columns, deliveredRows, deliveredTruncation);
    } catch {
      const blockedKey =
        format === "csv"
          ? pageHasRevealGrant
            ? "result.exportCsvBlockedReveal"
            : "result.exportCsvBlocked"
          : format === "json"
            ? pageHasRevealGrant
              ? "result.exportJsonBlockedReveal"
              : "result.exportJsonBlocked"
            : pageHasRevealGrant
              ? "result.exportMarkdownBlockedReveal"
              : "result.exportMarkdownBlocked";
      showFeedback(t(blockedKey), "error");
      return;
    }
    const mime =
      format === "csv"
        ? "text/csv;charset=utf-8"
        : format === "json"
          ? "application/json;charset=utf-8"
          : "text/markdown;charset=utf-8";
    const ext = format === "markdown" ? "md" : format;
    downloadTextFile(text, `query-results.${ext}`, mime);
  }

  async function handleCopy(format: ResultCopyFormat = "tsv") {
    if (format !== "tsv" && (!pageViewEnabled || !range)) return;
    let text: string;
    if (range) {
      const refusal = resultRangeCopyRefusal(resultPage, range);
      if (refusal) {
        showFeedback(
          t(
            isMultiCell
              ? "result.copyRangeBlocked"
              : refusal === "truncated"
                ? "result.copyTruncatedBlocked"
                : "result.copyNotAllowed",
          ),
          "error",
        );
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
        text = getCellCopyText(rows[range.top]?.[range.left] ?? null, nullMarkerLabel);
      }
    } else if (selectedHeader) {
      text = selectedHeader.name;
    } else {
      return;
    }
    const success = await copyToClipboard(text);
    showFeedback(success ? t("result.copySuccess") : t("result.copyFailed"), success ? "success" : "error");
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
      return t("result.copyCellAriaLabel", {
        value: getCellCopyText(rows[range.top]?.[range.left] ?? null, nullMarkerLabel),
      });
    }
    if (selectedHeader) {
      return t("result.copyColumnNameAriaLabel", { name: selectedHeader.name });
    }
    return t("result.copyCellValue");
  }

  const viewerValue = selectedCell ? rows[selectedCell.row]?.[selectedCell.col] : undefined;
  const viewerColumn = selectedCell ? columns[selectedCell.col] : undefined;
  const viewableCell = useMemo(
    () =>
      selectedCell &&
      viewerColumn &&
      isColumnCopyable(viewerColumn) &&
      cellTruncated[selectedCell.row]?.[selectedCell.col] === false &&
      typeof viewerValue === "string" &&
      viewerValue.length > 0
        ? {
            name: viewerColumn.name,
            value: viewerValue,
            copyAllowed: isColumnCopyable(viewerColumn),
            truncated: false,
          }
        : null,
    [selectedCell, viewerColumn, cellTruncated, viewerValue],
  );

  const comparableCells = useMemo<ComparableCellOption[]>(() => {
    if (!viewableCell || !selectedCell) return [];
    const options: ComparableCellOption[] = [];
    for (let r = 0; r < rows.length && options.length < 40; r++) {
      for (let c = 0; c < columns.length && options.length < 40; c++) {
        if (r === selectedCell.row && c === selectedCell.col) continue;
        if (hiddenColumns.has(c) || !isColumnCopyable(columns[c])) continue;
        if (cellTruncated[r]?.[c] !== false) continue;
        const val = rows[r]?.[c];
        if (typeof val !== "string" || val.length === 0) continue;
        options.push({
          id: `${r}:${c}`,
          label: `R${r + 1} · ${columns[c]!.name}`,
          name: `${columns[c]!.name} (R${r + 1})`,
          value: val,
        });
      }
    }
    return options;
  }, [viewableCell, selectedCell, rows, columns, hiddenColumns, cellTruncated]);

  const profileColumnIndex =
    selectedHeader?.colIndex ??
    selectedCell?.col ??
    (range && range.left === range.right ? range.left : null);

  const handleDisclosureReveal = onRequestDisclosureReveal
    ? (target: DisclosureRevealTarget) =>
        onRequestDisclosureReveal({
          ...(targetId !== undefined ? { targetResourceId: targetId } : {}),
          ...target,
        })
    : undefined;

  if (deliveredRows.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("result.noRows")}</p>;
  }

  return (
    <div
      className="space-y-1.5"
      data-density={density}
      onKeyDown={handleResultContainerKeyDown}
    >
      <ResultTableToolbar
        columns={columns}
        deliveredRows={deliveredRows}
        columnNames={columnNames}
        columnLabel={columnLabel}
        visibleColumns={visibleColumns}
        hiddenColumns={hiddenColumns}
        hideableAllNullColumns={hideableAllNullColumns}
        toggleableAllNullCount={toggleableAllNullCount}
        hideAllNullActive={hideAllNullActive}
        canPersistLayout={canPersistLayout}
        hasCustomLayout={hasCustomLayout}
        hasSavedLayout={hasSavedLayout}
        isLayoutDirty={isLayoutDirty}
        range={range}
        isMultiCell={isMultiCell}
        selectedCell={selectedCell}
        selectedHeader={selectedHeader}
        profileColumnIndex={profileColumnIndex}
        profileOpen={profileOpen && profileColumnIndex !== null}
        onProfileOpenChange={setProfileOpen}
        copyRefusal={copyRefusal}
        sqlInText={sqlInText}
        copyButtonAriaLabel={copyButtonLabel()}
        copyFeedback={copyFeedback}
        viewableCell={viewableCell}
        pinnedCell={pinnedCell}
        comparableCells={comparableCells}
        onPinCell={setPinnedCell}
        onClearPinnedCell={() => setPinnedCell(null)}
        resultDiffContext={resultDiffContext}
        exportEnabled={exportEnabled}
        pageExportable={pageExportable}
        pageExportBlockedByReveal={pageHasRevealGrant}
        pageViewEnabled={pageViewEnabled}
        freezeFirst={freezeFirst}
        viewMode={viewMode}
        chartEligible={chartEligible}
        density={density}
        eligibleFKs={eligibleFKs}
        navigationCapability={navigationCapability}
        relatedRecordsTriggerRef={relatedRecordsTriggerRef}
        chartViewButtonRef={chartViewButtonRef}
        onCopy={(format) => void handleCopy(format)}
        onExport={handleExport}
        onToggleFreezeFirst={() => setFreezeFirst((current) => !current)}
        onToggleColumn={toggleColumn}
        onToggleHideAllNull={toggleHideAllNull}
        onHideAllNullColumns={hideAllNullColumns}
        onAutoFitVisibleColumns={() => autoFitVisibleColumns(rows, cellTruncated)}
        onSaveColumnLayout={saveColumnLayout}
        onResetColumnLayout={resetColumnLayout}
        onShowAllColumns={() => {
          layout.showAllColumns();
          resetViewSelection({ row: 0, col: 0 });
        }}
        onViewModeChange={(nextMode) => {
          if (
            nextMode === "chart" &&
            filter !== null &&
            !isResultPageFilterActive(filter)
          ) {
            setFilter(null);
          }
          setViewMode(nextMode);
          resetViewSelection();
        }}
        onDensityChange={setDensity}
      />
      {exportEnabled && pageHasRevealGrant ? (
        <p
          role="status"
          data-testid="reveal-export-blocked-notice"
          className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-900 dark:text-amber-200"
        >
          {t("result.revealExportBlockedNotice")}
        </p>
      ) : null}
      {filterBarVisible && (
        <ResultPageFilterBar
          filterableColumns={filterableColumns}
          columnLabel={columnLabel}
          filter={filter}
          visibleRowCount={rows.length}
          deliveredRowCount={deliveredRows.length}
          filterInputRef={filterInputRef}
          filterOperatorRef={filterOperatorRef}
          onFilterChange={(next) => {
            if (viewMode === "chart" && next === null) {
              pendingChartToggleFocusRef.current = true;
            }
            setFilter(next);
            resetViewSelection();
          }}
          onResetPageView={() => {
            if (viewMode === "chart") {
              pendingChartToggleFocusRef.current = true;
            }
            setSort(null);
            setFilter(null);
            resetViewSelection();
          }}
        />
      )}
      {pageViewEnabled && viewMode === "chart" ? (
        <Suspense
          fallback={
            <div
              role="status"
              className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground"
            >
              {t("result.chartLoading")}
            </div>
          }
        >
          <ResultChartView
            columns={columns}
            rows={rows}
            cellTruncated={cellTruncated}
            hiddenColumns={hiddenColumns}
            columnLabel={columnLabel}
          />
        </Suspense>
      ) : pageViewEnabled && viewMode === "transposed" ? (
        <QueryResultTransposedView
          columns={columns}
          visibleColumns={visibleColumns}
          rows={rows}
          cellTruncated={cellTruncated}
          sort={sort}
          density={density}
          selectedRange={range}
          onSelectCell={(rowIndex, colIndex) => handleCellClick(rowIndex, colIndex, false)}
          renderCell={(value, truncated, column) => {
            const revealTarget = handleDisclosureReveal
              ? extractDisclosureRevealTarget(column)
              : null;
            return (
              <ResultCell
                value={value}
                truncated={truncated}
                displayMode={column.displayMode}
                nullMarkerLabel={nullMarkerLabel}
                cellTruncatedLabel={cellTruncatedLabel}
                onRequestReveal={
                  revealTarget ? () => handleDisclosureReveal?.(revealTarget) : undefined
                }
                requestRevealLabel={
                  revealTarget ? t("result.requestReveal") : undefined
                }
                requestRevealAriaLabel={
                  revealTarget ? t("result.requestRevealFor", { name: column.name }) : undefined
                }
              />
            );
          }}
        />
      ) : (
        <ResultGridTable
          scrollportRef={scrollportRef}
          columns={columns}
          rows={rows}
          visibleColumns={visibleColumns}
          frozenColumn={frozenColumn}
          displayedWidth={displayedWidth}
          densityClass={densityClass}
          pageViewEnabled={pageViewEnabled}
          sort={sort}
          activeCell={activeCell}
          selectedHeader={selectedHeader}
          selectedWholeColumn={selectedWholeColumn}
          range={range}
          isMultiCell={isMultiCell}
          virtualized={virtualized}
          virtualStartRow={virtualStartRow}
          virtualEndRow={virtualEndRow}
          topSpacerHeight={topSpacerHeight}
          bottomSpacerHeight={bottomSpacerHeight}
          fallbackTabRow={fallbackTabRow}
          nullMarkerLabel={nullMarkerLabel}
          cellTruncatedLabel={cellTruncatedLabel}
          isCellTruncated={isCellTruncated}
          setCellRef={setCellRef}
          onScrollTopChange={setScrollTop}
          onGridKeyDown={handleGridKeyDown}
          onHeaderClick={handleHeaderClick}
          onSelectColumn={handleSelectColumn}
          onCellClick={handleCellClick}
          onCellDragStart={handleCellDragStart}
          onCellDragMove={handleCellDragMove}
          onCellFocus={setActiveCell}
          onCycleSort={cycleSort}
          onOpenColumnProfile={handleOpenColumnProfile}
          onAutoFitColumn={(colIndex) => autoFitColumn(colIndex, rows, cellTruncated)}
          onAdjustColumnWidth={adjustColumnWidth}
          onRequestDisclosureReveal={handleDisclosureReveal}
        />
      )}
      {rangeStats && <ResultSelectionStatsBar rangeStats={rangeStats} />}
      {rowCount === 0 ? (
        <p className="text-sm text-muted-foreground">{t("result.pageNoMatches")}</p>
      ) : null}
    </div>
  );
}
