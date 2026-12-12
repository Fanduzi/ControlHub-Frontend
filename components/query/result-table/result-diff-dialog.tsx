"use client";

import { useMemo, useState } from "react";
import { GitCompareArrows, Pin, PinOff, ShieldAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  computeQueryResultDiff,
  getComparableKeyColumns,
  type ResultDiffSnapshot,
} from "@/lib/query-result-diff";
import { cn } from "@/lib/utils";
import type { QueryResultCellValue } from "@/types/query-execution";

export type ResultDiffContext = {
  readonly currentSnapshot: ResultDiffSnapshot;
  readonly pinnedSnapshot: ResultDiffSnapshot | null;
  readonly otherSnapshots: readonly ResultDiffSnapshot[];
  readonly onPinSnapshot: (snapshot: ResultDiffSnapshot) => void;
  readonly onClearPinnedSnapshot: () => void;
};

function formatDiffScalar(
  value: QueryResultCellValue | undefined,
  nullLabel: string,
): string {
  if (value === undefined) return "—";
  if (value === null) return nullLabel;
  return String(value);
}

/**
 * Ephemeral in-memory Side-by-Side Result Diff controls and modal dialog.
 * Never persists delivered row values to web storage and never issues extra
 * database queries. Strictly excludes masked/disclosure-blocked columns and
 * truncated cells.
 */
export function ResultDiffControls({
  context,
}: {
  context: ResultDiffContext;
}) {
  const t = useTranslations("queryWorkbench.result");
  const [open, setOpen] = useState(false);

  const isCurrentPinned =
    context.pinnedSnapshot?.id === context.currentSnapshot.id;
  const hasAnyTarget =
    context.pinnedSnapshot !== null || context.otherSnapshots.length > 0;

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={isCurrentPinned ? "secondary" : "outline"}
        data-testid="result-pin-snapshot"
        onClick={() => context.onPinSnapshot(context.currentSnapshot)}
      >
        <Pin className="size-3.5" aria-hidden />
        {isCurrentPinned ? t("snapshotPinned") : t("pinSnapshot")}
      </Button>
      {context.pinnedSnapshot ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-testid="result-clear-pinned-snapshot"
          onClick={context.onClearPinnedSnapshot}
        >
          <PinOff className="size-3.5" aria-hidden />
          {t("clearPinnedSnapshot")}
        </Button>
      ) : null}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!hasAnyTarget}
        title={!hasAnyTarget ? t("diffNoTargets") : undefined}
        data-testid="result-compare-open"
        onClick={() => setOpen(true)}
      >
        <GitCompareArrows className="size-3.5" aria-hidden />
        {t("compareResults")}
      </Button>
      {open ? (
        <ResultDiffDialog
          open={open}
          onOpenChange={setOpen}
          currentSnapshot={context.currentSnapshot}
          pinnedSnapshot={context.pinnedSnapshot}
          otherSnapshots={context.otherSnapshots}
        />
      ) : null}
    </>
  );
}

export function ResultDiffDialog({
  open,
  onOpenChange,
  currentSnapshot,
  pinnedSnapshot,
  otherSnapshots,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentSnapshot: ResultDiffSnapshot;
  pinnedSnapshot: ResultDiffSnapshot | null;
  otherSnapshots: readonly ResultDiffSnapshot[];
}) {
  const t = useTranslations("queryWorkbench.result");
  const nullLabel = t("nullMarker");

  const sources = useMemo(() => {
    const items: Array<{ id: string; label: string; snapshot: ResultDiffSnapshot }> = [];
    if (pinnedSnapshot) {
      items.push({
        id: `pinned:${pinnedSnapshot.id}`,
        label: t("diffSourcePinned", { label: pinnedSnapshot.label }),
        snapshot: pinnedSnapshot,
      });
    }
    for (const other of otherSnapshots) {
      items.push({
        id: `ws:${other.id}`,
        label: t("diffSourceWorksheet", { name: other.label }),
        snapshot: other,
      });
    }
    return items;
  }, [pinnedSnapshot, otherSnapshots, t]);

  const [selectedSourceId, setSelectedSourceId] = useState<string>(
    sources[0]?.id ?? "",
  );
  const [selectedKeyColumn, setSelectedKeyColumn] = useState<string>("");
  const [differencesOnly, setDifferencesOnly] = useState(false);

  const baselineSource =
    sources.find((item) => item.id === selectedSourceId) ?? sources[0] ?? null;

  const comparableKeys = useMemo(
    () =>
      baselineSource
        ? getComparableKeyColumns(baselineSource.snapshot, currentSnapshot)
        : [],
    [baselineSource, currentSnapshot],
  );

  const effectiveKeyColumn = comparableKeys.includes(selectedKeyColumn)
    ? selectedKeyColumn
    : null;

  const report = useMemo(() => {
    if (!baselineSource) return null;
    return computeQueryResultDiff(baselineSource.snapshot, currentSnapshot, {
      keyColumn: effectiveKeyColumn,
    });
  }, [baselineSource, currentSnapshot, effectiveKeyColumn]);

  const visibleRows = useMemo(() => {
    if (!report) return [];
    return differencesOnly
      ? report.rows.filter((row) => row.status !== "unchanged")
      : report.rows;
  }, [report, differencesOnly]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="result-diff-dialog"
        className="max-h-[88dvh] min-w-0 grid-rows-[auto_1fr] sm:max-w-5xl"
      >
        <DialogHeader>
          <DialogTitle>{t("diffDialogTitle")}</DialogTitle>
          <DialogDescription>{t("diffDialogDescription")}</DialogDescription>
        </DialogHeader>

        {!baselineSource || !report ? (
          <p className="text-sm text-muted-foreground">{t("diffNoTargets")}</p>
        ) : (
          <div className="flex min-h-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5">
                <span className="font-medium text-muted-foreground">
                  {t("diffSourceLabel")}
                </span>
                <select
                  data-testid="result-diff-source-select"
                  aria-label={t("diffSourceLabel")}
                  value={baselineSource.id}
                  onChange={(e) => setSelectedSourceId(e.target.value)}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  {sources.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5">
                <span className="font-medium text-muted-foreground">
                  {t("diffAlignmentLabel")}
                </span>
                <select
                  data-testid="result-diff-alignment-select"
                  aria-label={t("diffAlignmentLabel")}
                  value={effectiveKeyColumn ?? ""}
                  onChange={(e) => setSelectedKeyColumn(e.target.value)}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="">{t("diffAlignmentPositional")}</option>
                  {comparableKeys.map((colName) => (
                    <option key={colName} value={colName}>
                      {t("diffAlignmentKeyColumn", { column: colName })}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 font-medium text-foreground">
                <input
                  type="checkbox"
                  data-testid="result-diff-only-toggle"
                  checked={differencesOnly}
                  onChange={(e) => setDifferencesOnly(e.target.checked)}
                />
                <span>{t("diffDifferencesOnly")}</span>
              </label>
            </div>

            <div
              data-testid="result-diff-summary"
              className="flex flex-wrap items-center gap-2 text-xs tabular-nums"
            >
              <Badge
                variant="outline"
                className="border-emerald-500/40 bg-emerald-500/10 font-mono text-emerald-700 dark:text-emerald-300"
              >
                {t("diffSummaryAdded", { count: report.summary.added })}
              </Badge>
              <Badge
                variant="outline"
                className="border-rose-500/40 bg-rose-500/10 font-mono text-rose-700 dark:text-rose-300"
              >
                {t("diffSummaryRemoved", { count: report.summary.removed })}
              </Badge>
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 font-mono text-amber-800 dark:text-amber-300"
              >
                {t("diffSummaryModified", { count: report.summary.modified })}
              </Badge>
              <Badge variant="outline" className="font-mono text-muted-foreground">
                {t("diffSummaryUnchanged", { count: report.summary.unchanged })}
              </Badge>
            </div>

            {report.summary.excludedColumnCount > 0 ||
            report.summary.hasExcludedTruncatedCells ? (
              <div
                role="status"
                data-testid="result-diff-exclusion-notice"
                className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200"
              >
                <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                {report.summary.excludedColumnCount > 0 ? (
                  <span>
                    {t("diffExcludedColumnsNotice", {
                      count: report.summary.excludedColumnCount,
                    })}
                  </span>
                ) : null}
                {report.summary.hasExcludedTruncatedCells ? (
                  <span>{t("diffExcludedTruncatedNotice")}</span>
                ) : null}
              </div>
            ) : null}

            {visibleRows.length === 0 ? (
              <p
                data-testid="result-diff-empty"
                className="rounded-md border border-border bg-muted/20 px-3 py-4 text-center text-xs text-muted-foreground"
              >
                {t("diffNoDifferences")}
              </p>
            ) : (
              <div className="min-h-0 overflow-auto rounded-md border border-border">
                <table
                  data-testid="result-diff-table"
                  className="w-full border-collapse text-left font-mono text-xs"
                >
                  <thead className="sticky top-0 border-b border-border bg-muted text-[11px] text-muted-foreground">
                    <tr>
                      <th className="w-10 px-2 py-1.5 text-center font-semibold">
                        Δ
                      </th>
                      <th className="px-2 py-1.5 font-semibold">
                        {t("diffRowHeader")}
                      </th>
                      {report.columns.map((col) => (
                        <th key={col.key} className="px-2 py-1.5 font-semibold">
                          <span>{col.displayName}</span>
                          {!col.comparable ? (
                            <span className="ml-1 font-sans text-[10px] text-amber-800 dark:text-amber-300">
                              ({t("diffExcludedLabel")})
                            </span>
                          ) : null}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleRows.map((row) => (
                      <tr
                        key={row.key}
                        data-diff-row-status={row.status}
                        className={cn(
                          row.status === "added" &&
                            "bg-emerald-500/10 text-emerald-950 dark:text-emerald-200",
                          row.status === "removed" &&
                            "bg-rose-500/10 text-rose-950 dark:text-rose-200",
                          row.status === "modified" &&
                            "bg-amber-500/8",
                        )}
                      >
                        <td
                          data-testid="result-diff-row-marker"
                          className="px-2 py-1.5 text-center font-bold"
                        >
                          {row.marker}
                        </td>
                        <td className="px-2 py-1.5 text-muted-foreground">
                          {row.rowLabel}
                        </td>
                        {row.cells.map((cell, colIdx) => (
                          <td
                            key={`${row.key}-${colIdx}`}
                            data-diff-cell-status={cell.status}
                            className="max-w-xs truncate px-2 py-1.5 align-top"
                          >
                            {cell.status === "excluded" ? (
                              <span
                                data-testid="result-diff-excluded-cell"
                                className="inline-block rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-sans text-[10px] text-amber-800 dark:text-amber-200"
                              >
                                {t("diffExcludedLabel")}
                              </span>
                            ) : cell.status === "modified" ? (
                              <div className="space-y-0.5">
                                <div className="text-rose-700 line-through dark:text-rose-300">
                                  - {formatDiffScalar(cell.leftValue, nullLabel)}
                                </div>
                                <div className="text-emerald-700 dark:text-emerald-300">
                                  + {formatDiffScalar(cell.rightValue, nullLabel)}
                                </div>
                              </div>
                            ) : cell.status === "removed" ? (
                              <span>
                                - {formatDiffScalar(cell.leftValue, nullLabel)}
                              </span>
                            ) : cell.status === "added" ? (
                              <span>
                                + {formatDiffScalar(cell.rightValue, nullLabel)}
                              </span>
                            ) : (
                              <span>
                                {formatDiffScalar(cell.rightValue, nullLabel)}
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
