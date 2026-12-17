"use client";

import type * as React from "react";
import { useLocale, useTranslations } from "use-intl";
import { ArrowDown, ArrowUp, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { QueryResultDensity } from "@/lib/query-editor-preferences";
import type { ResultPageSort } from "@/lib/query-result-page-view";
import type { ResultRange } from "@/lib/query-result-range";
import { cn } from "@/lib/utils";
import type {
  QueryExecuteResponse,
  QueryResultCellValue,
  QueryResultColumn,
} from "@/types/query-execution";
import { isColumnRevealGranted } from "@/components/query/result-table/result-helpers";

export const RESULT_DENSITY_CELL_CLASSES: Record<QueryResultDensity, string> = {
  compact: "px-2 py-1 text-[11px]",
  default: "px-3 py-2 text-xs",
  comfortable: "px-3.5 py-2.5 text-sm",
};

export type QueryResultTransposedViewProps = {
  columns: QueryExecuteResponse["columns"];
  visibleColumns: readonly number[];
  rows: readonly (readonly QueryResultCellValue[])[];
  cellTruncated: readonly (readonly boolean[])[];
  sort: ResultPageSort | null;
  density: QueryResultDensity;
  selectedRange: ResultRange | null;
  onSelectCell: (rowIndex: number, colIndex: number) => void;
  renderCell: (
    value: QueryResultCellValue,
    truncated: boolean,
    column: QueryResultColumn,
    colIndex: number,
  ) => React.ReactNode;
};

/**
 * Transposed record view for the current delivered result page: each visible
 * column becomes a row led by a sticky Field header, and each displayed row
 * becomes a column (`Row 1`, `Row 2`, …). Clicking or activating a value cell
 * routes single-cell selection back to `ResultTable` so governed copy, viewer,
 * and FK navigation stay identical to standard table mode.
 */
export function QueryResultTransposedView({
  columns,
  visibleColumns,
  rows,
  cellTruncated,
  sort,
  density,
  selectedRange,
  onSelectCell,
  renderCell,
}: QueryResultTransposedViewProps) {
  const t = useTranslations("queryWorkbench");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const densityClass = RESULT_DENSITY_CELL_CLASSES[density];

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table
        role="grid"
        data-testid="result-transposed-grid"
        className="w-full border-collapse text-left"
      >
        <thead>
          <tr className="border-b border-border bg-muted/30 text-left uppercase tracking-wide text-muted-foreground">
            <th
              scope="col"
              className={cn(
                "sticky start-0 z-20 min-w-36 max-w-64 border-r border-border bg-background font-medium shadow-[1px_0_var(--border)]",
                densityClass,
              )}
            >
              {t("result.transposedFieldColumn")}
            </th>
            {rows.map((_, rowIndex) => (
              <th
                key={rowIndex}
                scope="col"
                className={cn("min-w-40 font-medium tabular-nums", densityClass)}
              >
                {t("result.transposedRowHeader", { index: rowIndex + 1 })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleColumns.map((colIndex) => {
            const column = columns[colIndex]!;
            const direction = sort?.column === colIndex ? sort.direction : undefined;
            const hasRevealGrant = isColumnRevealGranted(column);
            const revealGrantTooltip = hasRevealGrant
              ? column.revealGrantExpiresAt
                ? t("result.revealGrantExpiresTooltip", {
                    expiresAt: formatDateTime(column.revealGrantExpiresAt, locale),
                  })
                : t("result.revealGrantActiveTooltip")
              : undefined;
            return (
              <tr key={colIndex} className="border-b border-border/60">
                <th
                  scope="row"
                  aria-sort={direction}
                  className={cn(
                    "sticky start-0 z-10 min-w-36 max-w-64 border-r border-border bg-background align-top font-medium text-foreground shadow-[1px_0_var(--border)]",
                    densityClass,
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex min-w-0 items-center justify-between gap-1.5">
                      <span className="min-w-0 flex-1 truncate" title={column.name}>
                        {column.name}
                      </span>
                      {direction === "ascending" ? (
                        <ArrowUp className="size-3 shrink-0 text-primary" aria-hidden />
                      ) : direction === "descending" ? (
                        <ArrowDown className="size-3 shrink-0 text-primary" aria-hidden />
                      ) : null}
                    </div>
                    {hasRevealGrant ? (
                      <Badge
                        variant="outline"
                        data-testid={`column-reveal-grant-badge-${colIndex}`}
                        title={revealGrantTooltip}
                        className="w-fit max-w-full gap-1 overflow-hidden border-amber-500/50 bg-amber-500/15 px-1.5 py-0 text-[10px] font-medium normal-case tracking-normal text-amber-900 dark:text-amber-200"
                      >
                        <ShieldCheck className="size-2.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t("result.revealGrantActiveBadge")}</span>
                      </Badge>
                    ) : null}
                  </div>
                </th>
                {rows.map((row, rowIndex) => {
                  const value = row[colIndex] ?? null;
                  const truncated = cellTruncated[rowIndex]?.[colIndex] === true;
                  const isSelected =
                    !!selectedRange &&
                    rowIndex >= selectedRange.top &&
                    rowIndex <= selectedRange.bottom &&
                    colIndex >= selectedRange.left &&
                    colIndex <= selectedRange.right;
                  return (
                    <td
                      key={rowIndex}
                      tabIndex={0}
                      onClick={() => onSelectCell(rowIndex, colIndex)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onSelectCell(rowIndex, colIndex);
                        }
                      }}
                      data-selected={isSelected ? "" : undefined}
                      aria-selected={isSelected}
                      aria-label={
                        column.displayMode === "masked_no_copy" && value !== null
                          ? String(value)
                          : undefined
                      }
                      className={cn(
                        "max-w-md cursor-default focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring",
                        densityClass,
                        isSelected && "bg-primary/5 ring-2 ring-inset ring-ring",
                      )}
                    >
                      {renderCell(value, truncated, column, colIndex)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
