"use client";

import type * as React from "react";
import { useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { BarChart3, Check, ChevronDown, Download, ListTree, RotateCcw, Save, Table2, TriangleAlert } from "lucide-react";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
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
import type {
  ComparableCellOption,
  PinnedCellSnapshot,
} from "@/components/query/cell-inspector-toolbar";
import { ColumnProfilePopover } from "./column-profile-popover";
import {
  ResultDiffControls,
  type ResultDiffContext,
} from "./result-diff-dialog";
import {
  normalizeResultDensity,
  setResultDensity,
  type QueryResultDensity,
} from "@/lib/query-editor-preferences";
import {
  isResultPageFilterActive,
  RESULT_FILTER_ALL_COLUMNS,
  type ResultPageFilter,
  type ResultPageFilterOperator,
} from "@/lib/query-result-page-view";
import type {
  ResultCellPoint,
  ResultRange,
  ResultRangeStats,
  resultRangeCopyRefusal,
} from "@/lib/query-result-range";
import { cn } from "@/lib/utils";
import type { QueryExecuteResponse } from "@/types/query-execution";
import {
  formatStatNumber,
  type EligibleForeignKey,
  type NavigationCapability,
  type ResultCopyFeedback,
  type ResultCopyFormat,
} from "./result-helpers";

export type ResultViewMode = "table" | "transposed" | "chart";

export type ResultTableToolbarProps = {
  columns: QueryExecuteResponse["columns"];
  deliveredRows: QueryExecuteResponse["rows"];
  columnNames: readonly string[];
  columnLabel: (index: number) => string;
  visibleColumns: readonly number[];
  hiddenColumns: ReadonlySet<number>;
  hideableAllNullColumns: readonly number[];
  toggleableAllNullCount: number;
  hideAllNullActive: boolean;
  canPersistLayout: boolean;
  hasCustomLayout: boolean;
  hasSavedLayout: boolean;
  isLayoutDirty: boolean;
  range: ResultRange | null;
  isMultiCell: boolean;
  selectedCell: ResultCellPoint | null;
  selectedHeader: { colIndex: number; name: string } | null;
  profileColumnIndex: number | null;
  profileOpen: boolean;
  onProfileOpenChange: (open: boolean) => void;
  copyRefusal: ReturnType<typeof resultRangeCopyRefusal>;
  sqlInText: string | null;
  copyButtonAriaLabel: string;
  copyFeedback: ResultCopyFeedback | null;
  viewableCell: { name: string; value: string; copyAllowed?: boolean; truncated?: boolean } | null;
  pinnedCell?: PinnedCellSnapshot | null;
  comparableCells?: readonly ComparableCellOption[];
  onPinCell?: (snapshot: PinnedCellSnapshot) => void;
  onClearPinnedCell?: () => void;
  resultDiffContext?: ResultDiffContext;
  exportEnabled: boolean;
  pageExportable: boolean;
  pageExportBlockedByReveal?: boolean;
  pageViewEnabled: boolean;
  freezeFirst: boolean;
  viewMode: ResultViewMode;
  chartEligible: boolean;
  density: QueryResultDensity;
  eligibleFKs: readonly EligibleForeignKey[];
  navigationCapability?: NavigationCapability;
  relatedRecordsTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  chartViewButtonRef?: React.RefObject<HTMLButtonElement | null>;
  onCopy: (format?: ResultCopyFormat) => void;
  onExport: (format: "csv" | "json" | "markdown") => void;
  onToggleFreezeFirst: () => void;
  onToggleColumn: (index: number) => void;
  onToggleHideAllNull: () => void;
  onHideAllNullColumns: () => void;
  onAutoFitVisibleColumns: () => void;
  onSaveColumnLayout: () => void;
  onResetColumnLayout: () => void;
  onShowAllColumns: () => void;
  onViewModeChange: (next: ResultViewMode) => void;
  onDensityChange: (next: QueryResultDensity) => void;
};

export function ResultTableToolbar({
  columns,
  deliveredRows,
  columnNames,
  columnLabel,
  visibleColumns,
  hiddenColumns,
  hideableAllNullColumns,
  toggleableAllNullCount,
  hideAllNullActive,
  canPersistLayout,
  hasCustomLayout,
  hasSavedLayout,
  isLayoutDirty,
  range,
  isMultiCell,
  selectedCell,
  selectedHeader,
  profileColumnIndex,
  profileOpen,
  onProfileOpenChange,
  copyRefusal,
  sqlInText,
  copyButtonAriaLabel,
  copyFeedback,
  viewableCell,
  pinnedCell,
  comparableCells,
  onPinCell,
  onClearPinnedCell,
  resultDiffContext,
  exportEnabled,
  pageExportable,
  pageExportBlockedByReveal = false,
  pageViewEnabled,
  freezeFirst,
  viewMode,
  chartEligible,
  density,
  eligibleFKs,
  navigationCapability,
  relatedRecordsTriggerRef,
  chartViewButtonRef,
  onCopy,
  onExport,
  onToggleFreezeFirst,
  onToggleColumn,
  onToggleHideAllNull,
  onHideAllNullColumns,
  onAutoFitVisibleColumns,
  onSaveColumnLayout,
  onResetColumnLayout,
  onShowAllColumns,
  onViewModeChange,
  onDensityChange,
}: ResultTableToolbarProps) {
  const t = useTranslations("queryWorkbench");
  const [columnSearch, setColumnSearch] = useState("");
  const [columnPickerOpen, setColumnPickerOpen] = useState(false);
  const columnSearchRef = useRef<HTMLInputElement>(null);

  const columnNeedle = columnSearch.trim().toLowerCase();
  const matchingColumns = columnNames.flatMap((name, index) =>
    name.toLowerCase().includes(columnNeedle) ? [index] : [],
  );

  const copyButtonTitle = (() => {
    if (copyRefusal) {
      if (isMultiCell) return t("result.copyRangeBlocked");
      return copyRefusal === "truncated"
        ? t("result.copyCellTruncatedBlocked")
        : t("result.copyCellDisclosureBlocked");
    }
    return t("result.gridSelectionHelp");
  })();

  const isChartView = viewMode === "chart";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {!isChartView && (
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={(!range && !selectedHeader) || copyRefusal !== null}
            onClick={() => onCopy()}
            title={copyButtonTitle}
            aria-label={copyButtonAriaLabel}
            data-testid="copy-selection"
            className="h-7 px-2 text-xs"
          >
            <CopyMorphIcon copied={copyFeedback?.type === "success"} />
            {t(isMultiCell ? "result.copyRange" : "result.copyCellValue")}
          </Button>
          {pageViewEnabled && isMultiCell && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={copyRefusal !== null}
              title={copyRefusal ? t("result.copyRangeBlocked") : undefined}
              onClick={() => onCopy("markdown")}
              className="h-7 px-2 text-xs"
            >
              {t("result.copyRangeMarkdown")}
            </Button>
          )}
          {pageViewEnabled && range && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={copyRefusal !== null}
              title={copyRefusal ? t("result.copyRangeBlocked") : undefined}
              onClick={() => onCopy("csv")}
              className="h-7 px-2 text-xs"
            >
              {t("result.copyRangeCsv")}
            </Button>
          )}
          {pageViewEnabled && range && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={copyRefusal !== null}
              title={copyRefusal ? t("result.copyRangeBlocked") : undefined}
              onClick={() => onCopy("json")}
              className="h-7 px-2 text-xs"
            >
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
              onClick={() => onCopy("sqlIn")}
              className="h-7 px-2 text-xs"
            >
              {t("result.copyRangeSqlIn")}
            </Button>
          )}
          <QueryResultCellViewer
            key={viewableCell && selectedCell ? `${selectedCell.row}:${selectedCell.col}` : "unavailable"}
            cell={viewableCell}
            pinnedCell={pinnedCell}
            comparableCells={comparableCells}
            onPinCell={onPinCell}
            onClearPinnedCell={onClearPinnedCell}
          />
        </>
      )}
      {pageViewEnabled && resultDiffContext ? (
        <ResultDiffControls context={resultDiffContext} />
      ) : null}
      {pageViewEnabled && (
        <ColumnProfilePopover
          column={profileColumnIndex !== null ? (columns[profileColumnIndex] ?? null) : null}
          columnIndex={profileColumnIndex}
          rows={deliveredRows}
          open={profileOpen}
          onOpenChange={onProfileOpenChange}
        />
      )}
      {exportEnabled && (
        <div className="inline-flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onExport("csv")}
            disabled={!pageExportable}
            title={
              !pageExportable
                ? t(
                    pageExportBlockedByReveal
                      ? "result.exportCsvBlockedReveal"
                      : "result.exportCsvBlocked",
                  )
                : undefined
            }
            aria-label={
              !pageExportable
                ? t(
                    pageExportBlockedByReveal
                      ? "result.exportCsvBlockedReveal"
                      : "result.exportCsvBlocked",
                  )
                : undefined
            }
            data-testid="export-csv"
            className="h-7 px-2 text-xs"
          >
            <Download className="size-3" aria-hidden />
            {t("result.exportCsv")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onExport("json")}
            disabled={!pageExportable}
            title={
              !pageExportable
                ? t(
                    pageExportBlockedByReveal
                      ? "result.exportJsonBlockedReveal"
                      : "result.exportJsonBlocked",
                  )
                : undefined
            }
            aria-label={
              !pageExportable
                ? t(
                    pageExportBlockedByReveal
                      ? "result.exportJsonBlockedReveal"
                      : "result.exportJsonBlocked",
                  )
                : undefined
            }
            data-testid="export-json"
            className="h-7 px-2 text-xs"
          >
            <Download className="size-3" aria-hidden />
            {t("result.exportJson")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onExport("markdown")}
            disabled={!pageExportable}
            title={
              !pageExportable
                ? t(
                    pageExportBlockedByReveal
                      ? "result.exportMarkdownBlockedReveal"
                      : "result.exportMarkdownBlocked",
                  )
                : undefined
            }
            aria-label={
              !pageExportable
                ? t(
                    pageExportBlockedByReveal
                      ? "result.exportMarkdownBlockedReveal"
                      : "result.exportMarkdownBlocked",
                  )
                : undefined
            }
            data-testid="export-markdown"
            className="h-7 px-2 text-xs"
          >
            <Download className="size-3" aria-hidden />
            {t("result.exportMarkdown")}
          </Button>
        </div>
      )}
      {pageViewEnabled && columns.length > 1 && (
        <>
          {!isChartView && (
            <Button
              type="button"
              size="sm"
              variant={freezeFirst ? "secondary" : "outline"}
              disabled={viewMode !== "table"}
              aria-pressed={freezeFirst}
              onClick={onToggleFreezeFirst}
              className="h-7 px-2 text-xs"
            >
              {t("result.freezeFirstColumn")}
            </Button>
          )}
          {toggleableAllNullCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant={hideAllNullActive ? "secondary" : "outline"}
              aria-pressed={hideAllNullActive}
              data-testid="toggle-hide-all-null"
              onClick={onToggleHideAllNull}
              className="h-7 px-2 text-xs"
            >
              {t("result.hideAllNullToggle", { count: toggleableAllNullCount })}
            </Button>
          )}
          <Popover
            open={columnPickerOpen}
            onOpenChange={(open) => {
              setColumnPickerOpen(open);
              if (open) setColumnSearch("");
            }}
          >
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                />
              }
            >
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
              <Input
                ref={columnSearchRef}
                type="search"
                aria-label={t("result.searchColumns")}
                placeholder={t("result.searchColumns")}
                value={columnSearch}
                onChange={(event) => setColumnSearch(event.target.value)}
              />
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {matchingColumns.length === 0 ? (
                  <p role="status" className="text-muted-foreground">
                    {t("result.noMatchingColumns")}
                  </p>
                ) : (
                  matchingColumns.map((index) => (
                    <label
                      key={index}
                      className="flex min-h-7 items-center gap-2 rounded px-1 has-[:disabled]:opacity-50"
                    >
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-primary"
                        checked={!hiddenColumns.has(index)}
                        disabled={visibleColumns.length === 1 && !hiddenColumns.has(index)}
                        onChange={() => onToggleColumn(index)}
                      />
                      <span className="truncate" title={columnLabel(index)}>
                        {columnLabel(index)}
                      </span>
                    </label>
                  ))
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1 border-t border-border pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-testid="hide-all-null-columns"
                  disabled={hideableAllNullColumns.length === 0}
                  onClick={() => {
                    onHideAllNullColumns();
                    setColumnPickerOpen(false);
                  }}
                >
                  {t("result.hideAllNullColumns")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-testid="auto-fit-columns"
                  onClick={() => {
                    onAutoFitVisibleColumns();
                    setColumnPickerOpen(false);
                  }}
                >
                  {t("result.autoFitColumns")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={hiddenColumns.size === 0}
                  onClick={() => {
                    onShowAllColumns();
                    setColumnPickerOpen(false);
                  }}
                >
                  {t("result.showAllColumns")}
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        </>
      )}
      {pageViewEnabled && canPersistLayout && isLayoutDirty && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="save-column-layout"
          onClick={onSaveColumnLayout}
        >
          <Save className="size-3.5" aria-hidden="true" />
          {t("result.saveColumnLayout")}
        </Button>
      )}
      {pageViewEnabled && canPersistLayout && hasSavedLayout && !isLayoutDirty && (
        <span
          role="status"
          aria-live="polite"
          data-testid="column-layout-saved"
          className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-600/30 bg-emerald-500/10 px-2 text-xs font-medium text-emerald-800 dark:text-emerald-300"
        >
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
          {t("result.columnLayoutSaved")}
        </span>
      )}
      {pageViewEnabled && (hasCustomLayout || hasSavedLayout) && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-testid="reset-column-layout"
          onClick={onResetColumnLayout}
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          {t("result.resetColumnLayout")}
        </Button>
      )}
      {pageViewEnabled && (
        <>
          <div
            role="group"
            aria-label={t("result.viewModeGroup")}
            className="inline-flex items-center rounded-md border border-border bg-muted/25 p-0.5"
          >
            <Button
              type="button"
              size="sm"
              variant={viewMode === "table" ? "secondary" : "ghost"}
              aria-pressed={viewMode === "table"}
              data-testid="toggle-table-view"
              onClick={() => onViewModeChange("table")}
              className="h-6 gap-1 px-2 text-xs"
            >
              <Table2 className="size-3" aria-hidden />
              {t("result.tableView")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === "transposed" ? "secondary" : "ghost"}
              aria-pressed={viewMode === "transposed"}
              data-testid="toggle-transpose-view"
              onClick={() =>
                onViewModeChange(viewMode === "transposed" ? "table" : "transposed")
              }
              className="h-6 px-2 text-xs"
            >
              {t("result.transposeView")}
            </Button>
            <span
              title={!chartEligible ? t("result.chartUnavailable") : undefined}
              data-testid="toggle-chart-view-wrapper"
              className="inline-flex"
            >
              <Button
                ref={chartViewButtonRef}
                type="button"
                size="sm"
                variant={viewMode === "chart" ? "secondary" : "ghost"}
                aria-pressed={viewMode === "chart"}
                disabled={!chartEligible}
                data-testid="toggle-chart-view"
                onClick={() => onViewModeChange("chart")}
                className="h-6 gap-1 px-2 text-xs"
              >
                <BarChart3 className="size-3" aria-hidden />
                {t("result.chartView")}
              </Button>
            </span>
          </div>
          {!isChartView && (
            <select
              aria-label={t("result.densityLabel")}
              data-testid="result-density-select"
              value={density}
              onChange={(event) => {
                const next = normalizeResultDensity(event.target.value);
                onDensityChange(next);
                setResultDensity(next);
              }}
              className="h-7 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="compact">{t("result.densityCompact")}</option>
              <option value="default">{t("result.densityDefault")}</option>
              <option value="comfortable">{t("result.densityComfortable")}</option>
            </select>
          )}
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
  );
}

export function ResultPageFilterBar({
  filterableColumns,
  columnLabel,
  filter,
  visibleRowCount,
  deliveredRowCount,
  filterInputRef,
  filterOperatorRef,
  onFilterChange,
  onResetPageView,
}: {
  filterableColumns: readonly number[];
  columnLabel: (index: number) => string;
  filter: ResultPageFilter | null;
  visibleRowCount: number;
  deliveredRowCount: number;
  filterInputRef?: React.RefObject<HTMLInputElement | null>;
  filterOperatorRef?: React.RefObject<HTMLSelectElement | null>;
  onFilterChange: (next: ResultPageFilter | null) => void;
  onResetPageView: () => void;
}) {
  const t = useTranslations("queryWorkbench");
  const operator: ResultPageFilterOperator = filter?.operator ?? "contains";
  const isNullaryOp = operator === "is_null" || operator === "is_not_null";
  const filterActive = isResultPageFilterActive(filter);

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-muted/20 px-2 py-1">
      <span
        className="text-xs font-medium text-muted-foreground"
        title={t("result.pageViewHelp")}
      >
        {t("result.pageView")}
      </span>
      <select
        aria-label={t("result.filterColumn")}
        data-testid="result-filter-column"
        value={filter === null ? "" : String(filter.column)}
        onChange={(event) => {
          const value = event.target.value;
          if (value === "") {
            onFilterChange(null);
            return;
          }
          const nextColumn =
            value === RESULT_FILTER_ALL_COLUMNS
              ? RESULT_FILTER_ALL_COLUMNS
              : Number(value);
          onFilterChange({
            column: nextColumn,
            operator,
            text: isNullaryOp ? "" : (filter?.text ?? ""),
          });
        }}
        className="h-7 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-xs"
      >
        <option value="">{t("result.filterColumn")}</option>
        <option value={RESULT_FILTER_ALL_COLUMNS}>{t("result.filterAllColumns")}</option>
        {filterableColumns.map((index) => (
          <option key={index} value={index}>
            {columnLabel(index)}
          </option>
        ))}
      </select>
      <select
        ref={filterOperatorRef}
        aria-label={t("result.filterOperator")}
        data-testid="result-filter-operator"
        value={operator}
        onChange={(event) => {
          const nextOperator = event.target.value as ResultPageFilterOperator;
          const nextNullary = nextOperator === "is_null" || nextOperator === "is_not_null";
          onFilterChange({
            column: filter ? filter.column : RESULT_FILTER_ALL_COLUMNS,
            operator: nextOperator,
            text: nextNullary ? "" : (filter?.text ?? ""),
          });
        }}
        className="h-7 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-xs"
      >
        <option value="contains">{t("result.filterOpContains")}</option>
        <option value="equals">{t("result.filterOpEquals")}</option>
        <option value="is_null">{t("result.filterOpIsNull")}</option>
        <option value="is_not_null">{t("result.filterOpIsNotNull")}</option>
      </select>
      <Input
        ref={filterInputRef}
        aria-label={t("result.filterContains")}
        data-testid="result-filter-input"
        placeholder={
          operator === "equals"
            ? t("result.filterEqualsPlaceholder")
            : t("result.filterContains")
        }
        disabled={isNullaryOp}
        value={isNullaryOp ? "" : (filter?.text ?? "")}
        onChange={(event) => {
          const nextText = event.target.value;
          if (!filter) {
            if (nextText === "") {
              onFilterChange(null);
            } else {
              onFilterChange({
                column: RESULT_FILTER_ALL_COLUMNS,
                operator: "contains",
                text: nextText,
              });
            }
            return;
          }
          onFilterChange({ ...filter, operator, text: nextText });
        }}
        className="h-7 w-44 max-w-full text-xs"
      />
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={onResetPageView}
        className="h-7 px-2 text-xs"
      >
        {t("result.resetPageView")}
      </Button>
      {filterActive ? (
        <span
          role="status"
          data-testid="result-filter-match-count"
          className="text-xs tabular-nums text-muted-foreground"
        >
          {t("result.pageMatchCount", { visible: visibleRowCount, delivered: deliveredRowCount })}
        </span>
      ) : null}
    </div>
  );
}

export function ResultSelectionStatsBar({ rangeStats }: { rangeStats: ResultRangeStats }) {
  const t = useTranslations("queryWorkbench");

  return (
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
  );
}
