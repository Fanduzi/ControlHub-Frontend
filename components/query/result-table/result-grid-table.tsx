"use client";

import type * as React from "react";
import { useId, useRef } from "react";
import { useTranslations } from "use-intl";
import { ArrowDown, ArrowDownUp, ArrowUp, BarChart3, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { ResultPageSort } from "@/lib/query-result-page-view";
import {
  isColumnCopyable,
  type ResultCellPoint,
  type ResultRange,
} from "@/lib/query-result-range";
import { cn } from "@/lib/utils";
import type { QueryExecuteResponse, QueryResultCellValue } from "@/types/query-execution";

/**
 * Render one JSON-safe cell. SQL NULL is preserved as an explicit, localized
 * marker — never coerced to 0, empty string, or "undefined". A truncated cell
 * keeps the backend's safe prefix value unchanged and gains a separate
 * accessible badge; the flag never becomes part of the rendered value.
 */
export function ResultCell({
  value,
  truncated,
  displayMode,
  nullMarkerLabel,
  cellTruncatedLabel,
}: {
  value: QueryResultCellValue;
  truncated?: boolean;
  displayMode?: "raw_copy_allowed" | "masked_no_copy" | "blocked";
  nullMarkerLabel: string;
  cellTruncatedLabel: string;
}) {
  const isMasked = displayMode === "masked_no_copy" || displayMode === "blocked";
  const rendered =
    value === null ? (
      <span className="min-w-0 truncate font-mono italic text-muted-foreground">{nullMarkerLabel}</span>
    ) : isMasked ? (
      <span
        data-testid="cell-masked-badge"
        className="inline-flex min-w-0 max-w-full items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0 font-mono text-[11px] text-amber-900 dark:text-amber-200"
      >
        <Lock className="size-2.5 shrink-0 opacity-75" aria-hidden="true" />
        <span className="truncate">{String(value)}</span>
      </span>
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
          className="shrink-0 border-amber-600/50 bg-amber-500/10 px-1 py-0 text-[10px] font-medium text-amber-800 transition-none dark:text-amber-300"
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

export type ResultGridTableProps = {
  scrollportRef: React.RefObject<HTMLDivElement | null>;
  columns: QueryExecuteResponse["columns"];
  rows: QueryExecuteResponse["rows"];
  visibleColumns: readonly number[];
  frozenColumn: number | undefined;
  displayedWidth: (index: number) => number;
  densityClass: string;
  pageViewEnabled: boolean;
  sort: ResultPageSort | null;
  activeCell: ResultCellPoint;
  selectedHeader: { colIndex: number; name: string } | null;
  range: ResultRange | null;
  isMultiCell: boolean;
  virtualized: boolean;
  virtualStartRow: number;
  virtualEndRow: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  fallbackTabRow: number | null;
  nullMarkerLabel: string;
  cellTruncatedLabel: string;
  isCellTruncated: (rowIndex: number, colIndex: number) => boolean;
  setCellRef: (row: number, col: number, el: HTMLElement | null) => void;
  onScrollTopChange: (scrollTop: number) => void;
  onGridKeyDown: (event: React.KeyboardEvent) => void;
  onHeaderClick: (colIndex: number) => void;
  onCellClick: (rowIndex: number, colIndex: number, extend: boolean) => void;
  onCellFocus: (point: ResultCellPoint) => void;
  onCycleSort: (colIndex: number) => void;
  onOpenColumnProfile?: (colIndex: number) => void;
  onAutoFitColumn: (colIndex: number) => void;
  onAdjustColumnWidth: (colIndex: number, delta: number, startWidth?: number) => void;
};

export function ResultGridTable({
  scrollportRef,
  columns,
  rows,
  visibleColumns,
  frozenColumn,
  displayedWidth,
  densityClass,
  pageViewEnabled,
  sort,
  activeCell,
  selectedHeader,
  range,
  isMultiCell,
  virtualized,
  virtualStartRow,
  virtualEndRow,
  topSpacerHeight,
  bottomSpacerHeight,
  fallbackTabRow,
  nullMarkerLabel,
  cellTruncatedLabel,
  isCellTruncated,
  setCellRef,
  onScrollTopChange,
  onGridKeyDown,
  onHeaderClick,
  onCellClick,
  onCellFocus,
  onCycleSort,
  onOpenColumnProfile,
  onAutoFitColumn,
  onAdjustColumnWidth,
}: ResultGridTableProps) {
  const t = useTranslations("queryWorkbench");
  const gridDescriptionId = useId();
  const resizeDrag = useRef<{
    pointerId: number;
    column: number;
    startX: number;
    width: number;
  } | null>(null);
  const rowCount = rows.length;

  return (
    <div
      ref={scrollportRef}
      data-testid="result-table-scrollport"
      data-virtualized={virtualized ? "true" : undefined}
      onScroll={virtualized ? (event) => onScrollTopChange(event.currentTarget.scrollTop) : undefined}
      className={cn(
        "rounded-lg border border-border",
        virtualized ? "max-h-[60vh] overflow-auto" : "overflow-x-auto",
      )}
      style={frozenColumn === undefined ? undefined : { scrollPaddingInlineStart: displayedWidth(frozenColumn) }}
    >
      <span id={gridDescriptionId} className="sr-only">
        {t("result.gridSelectionHelp")}
        {pageViewEnabled ? ` ${t("result.sortKeyboardHelp")}` : ""}
      </span>
      <table
        role="grid"
        className="table-fixed border-collapse text-sm"
        style={{ width: visibleColumns.reduce((sum, index) => sum + displayedWidth(index), 0) }}
        aria-multiselectable="true"
        aria-describedby={gridDescriptionId}
        aria-rowcount={virtualized ? rowCount + 1 : undefined}
        onKeyDown={onGridKeyDown}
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
              const SortIcon =
                direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ArrowDownUp;
              const sortLabel =
                direction === "ascending"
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
                  onClick={() => onHeaderClick(colIndex)}
                  onFocus={() => onCellFocus({ row: -1, col: colIndex })}
                  data-selected={isSelected ? "" : undefined}
                  aria-selected={isSelected}
                  aria-label={column.name}
                  aria-sort={direction}
                  aria-keyshortcuts={
                    sortable ? "Shift+ArrowLeft Shift+ArrowRight Shift+Enter" : "Shift+ArrowLeft Shift+ArrowRight"
                  }
                  aria-description={t("result.columnWidth", { width: displayedWidth(colIndex) })}
                  data-frozen-column={frozen ? "" : undefined}
                  className={cn(
                    "group/th cursor-default select-none font-medium focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring",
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
                    <div className="flex shrink-0 items-center gap-0.5">
                      {pageViewEnabled && onOpenColumnProfile && (
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={t("result.columnProfileFor", { name: column.name })}
                          title={t("result.columnProfileFor", { name: column.name })}
                          data-testid={`column-profile-header-${colIndex}`}
                          className={cn(
                            "ch-interactive inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring",
                            !(isSelected || isActive) &&
                              "opacity-0 group-hover/th:opacity-100 group-focus-within/th:opacity-100",
                          )}
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenColumnProfile(colIndex);
                          }}
                          onKeyDown={(event) => event.stopPropagation()}
                        >
                          <BarChart3 className="size-3.5" aria-hidden />
                        </button>
                      )}
                      {sortable && (
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={sortLabel}
                          title={sortLabel}
                          className={cn(
                            "ch-interactive inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                            direction && "bg-primary/10 text-primary",
                          )}
                          onClick={(event) => {
                            event.stopPropagation();
                            onCycleSort(colIndex);
                          }}
                          onKeyDown={(event) => event.stopPropagation()}
                        >
                          <SortIcon className="size-3.5" aria-hidden />
                        </button>
                      )}
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    title={t("result.resizeColumn", { name: column.name })}
                    data-testid="result-column-resize"
                    className="absolute inset-y-0 right-0 w-3 cursor-col-resize touch-none border-r border-border transition-colors duration-[var(--motion-micro)] hover:border-primary hover:bg-primary/15 active:border-primary active:bg-primary/25"
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      onAutoFitColumn(colIndex);
                    }}
                    onPointerDown={(event) => {
                      if (event.button !== 0 || !event.isPrimary) return;
                      event.preventDefault();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      resizeDrag.current = {
                        pointerId: event.pointerId,
                        column: colIndex,
                        startX: event.clientX,
                        width: displayedWidth(colIndex),
                      };
                    }}
                    onPointerMove={(event) => {
                      const drag = resizeDrag.current;
                      if (drag?.pointerId === event.pointerId && drag.column === colIndex) {
                        onAdjustColumnWidth(colIndex, event.clientX - drag.startX, drag.width);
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
                  const isSelected =
                    !!range &&
                    rowIndex >= range.top &&
                    rowIndex <= range.bottom &&
                    cellIndex >= range.left &&
                    cellIndex <= range.right;
                  return (
                    <td
                      key={cellIndex}
                      ref={(el) => setCellRef(rowIndex, cellIndex, el)}
                      tabIndex={isActive ? 0 : -1}
                      onMouseDown={(event) => {
                        if (event.shiftKey) event.preventDefault();
                      }}
                      onClick={(event) => onCellClick(rowIndex, cellIndex, event.shiftKey)}
                      onFocus={() => onCellFocus({ row: rowIndex, col: cellIndex })}
                      data-selected={isSelected ? "" : undefined}
                      aria-selected={isSelected}
                      data-frozen-column={frozen ? "" : undefined}
                      className={cn(
                        "cursor-default focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring",
                        densityClass,
                        frozen && "sticky start-0 z-10 bg-background shadow-[1px_0_var(--border)]",
                        isSelected && isMultiCell && !frozen && "bg-primary/10",
                        isSelected &&
                          (isMultiCell ? "ring-1 ring-inset ring-primary/40" : "ring-2 ring-inset ring-ring"),
                      )}
                    >
                      <ResultCell
                        value={cell}
                        truncated={isCellTruncated(rowIndex, cellIndex)}
                        displayMode={columns[cellIndex]?.displayMode}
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
  );
}
