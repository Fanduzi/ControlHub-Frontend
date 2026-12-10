"use client";

import type * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import {
  QueryResultTransposedView,
  RESULT_DENSITY_CELL_CLASSES,
} from "@/components/query/query-result-transposed-view";
import { copyToClipboard } from "@/lib/clipboard";
import {
  getResultDensity,
  type QueryResultDensity,
} from "@/lib/query-editor-preferences";
import { serializeQueryResultCsv } from "@/lib/query-result-csv";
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
import type { QueryExecuteResponse } from "@/types/query-execution";
import { ResultCell, ResultGridTable } from "./result-grid-table";
import {
  computeEligibleForeignKeys,
  downloadTextFile,
  getCellCopyText,
  RESULT_COLUMN_DEFAULT_WIDTH,
  RESULT_COLUMN_KEY_STEP,
  RESULT_COLUMN_MAX_WIDTH,
  RESULT_COLUMN_MIN_WIDTH,
  RESULT_ROW_ESTIMATED_HEIGHT,
  RESULT_TABLE_VIRTUALIZATION_THRESHOLD,
  RESULT_VIRTUAL_DEFAULT_VIEWPORT_HEIGHT,
  RESULT_VIRTUAL_OVERSCAN,
  type NavigationCapability,
  type ResultCopyFeedback,
  type ResultCopyFormat,
} from "./result-helpers";
import {
  ResultPageFilterBar,
  ResultSelectionStatsBar,
  ResultTableToolbar,
} from "./result-toolbar";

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
  // Keep the delivered column indices for selection, flags, and copy refusal.
  const visibleColumns = columns.flatMap((_, index) => (hiddenColumns.has(index) ? [] : [index]));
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
  const frozenMaxWidth =
    visibleColumns.length > 1 && scrollportWidth > 0
      ? Math.min(RESULT_COLUMN_MAX_WIDTH, Math.max(RESULT_COLUMN_MIN_WIDTH, scrollportWidth - RESULT_COLUMN_MIN_WIDTH))
      : RESULT_COLUMN_MAX_WIDTH;
  function displayedWidth(index: number) {
    return Math.min(columnWidths[index]!, index === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH);
  }

  function adjustColumnWidth(column: number, delta: number, startWidth?: number) {
    const maxWidth = column === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH;
    setColumnWidths((widths) =>
      widths.map((width, index) =>
        index === column
          ? Math.min(maxWidth, Math.max(RESULT_COLUMN_MIN_WIDTH, (startWidth ?? Math.min(width, maxWidth)) + delta))
          : width,
      ),
    );
  }

  function computeAutoFitWidth(column: number): number {
    const maxWidth = column === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH;
    const values = rows.map((row) => row[column] ?? null);
    const flags = cellTruncated.map((row) => row[column] === true);
    return estimateAutoFitColumnWidth(
      columns[column]?.name ?? "",
      values,
      nullMarkerLabel,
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
  const [profileOpen, setProfileOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<ResultCopyFeedback | null>(null);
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

  function handleOpenColumnProfile(col: number) {
    setActiveCell({ row: -1, col });
    selectHeaderAt(col);
    setProfileOpen(true);
  }

  function resetViewSelection(active: ResultCellPoint = { row: 0, col: visibleColumns[0] ?? 0 }) {
    setSelection(null);
    setSelectedHeader(null);
    setProfileOpen(false);
    setActiveCell(active);
    resetScrollPosition();
  }

  function toggleColumn(index: number) {
    const next = new Set(hiddenColumns);
    if (!next.delete(index)) {
      if (visibleColumns.length === 1) return;
      next.add(index);
      setSort((current) => (current?.column === index ? null : current));
      setFilter((current) => (current?.column === index ? null : current));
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
  const viewableCell =
    selectedCell &&
    viewerColumn &&
    isColumnCopyable(viewerColumn) &&
    cellTruncated[selectedCell.row]?.[selectedCell.col] === false &&
    typeof viewerValue === "string" &&
    viewerValue.length > 0
      ? { name: viewerColumn.name, value: viewerValue, copyAllowed: isColumnCopyable(viewerColumn) }
      : null;

  const profileColumnIndex =
    selectedHeader?.colIndex ??
    selectedCell?.col ??
    (range && range.left === range.right ? range.left : null);

  if (deliveredRows.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("result.noRows")}</p>;
  }

  return (
    <div className="space-y-2" data-density={density}>
      <ResultTableToolbar
        columns={columns}
        deliveredRows={deliveredRows}
        columnNames={columnNames}
        columnLabel={columnLabel}
        visibleColumns={visibleColumns}
        hiddenColumns={hiddenColumns}
        hideableAllNullColumns={hideableAllNullColumns}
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
        exportEnabled={exportEnabled}
        pageExportable={pageExportable}
        pageViewEnabled={pageViewEnabled}
        freezeFirst={freezeFirst}
        transposed={transposed}
        density={density}
        eligibleFKs={eligibleFKs}
        navigationCapability={navigationCapability}
        relatedRecordsTriggerRef={relatedRecordsTriggerRef}
        onCopy={(format) => void handleCopy(format)}
        onExport={handleExport}
        onToggleFreezeFirst={() => setFreezeFirst((current) => !current)}
        onToggleColumn={toggleColumn}
        onHideAllNullColumns={hideAllNullColumns}
        onAutoFitVisibleColumns={autoFitVisibleColumns}
        onShowAllColumns={() => {
          setHiddenColumns(new Set());
          resetViewSelection({ row: 0, col: 0 });
        }}
        onToggleTransposed={() => {
          setTransposed((current) => !current);
          resetViewSelection();
        }}
        onDensityChange={setDensity}
      />
      {filterableColumns.length > 0 && (
        <ResultPageFilterBar
          filterableColumns={filterableColumns}
          columnLabel={columnLabel}
          filter={filter}
          visibleRowCount={rows.length}
          deliveredRowCount={deliveredRows.length}
          onFilterChange={(next) => {
            setFilter(next);
            resetViewSelection();
          }}
          onResetPageView={() => {
            setSort(null);
            setFilter(null);
            resetViewSelection();
          }}
        />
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
          onCellClick={handleCellClick}
          onCellFocus={setActiveCell}
          onCycleSort={cycleSort}
          onOpenColumnProfile={handleOpenColumnProfile}
          onAutoFitColumn={autoFitColumn}
          onAdjustColumnWidth={adjustColumnWidth}
        />
      )}
      {rangeStats && <ResultSelectionStatsBar rangeStats={rangeStats} />}
      {rowCount === 0 ? (
        <p className="text-sm text-muted-foreground">{t("result.pageNoMatches")}</p>
      ) : null}
    </div>
  );
}
