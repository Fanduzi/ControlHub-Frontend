"use client";

import { useMemo } from "react";
import { Columns2, History, Rows3 } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import Link from "@/lib/link";
import {
  computeSqlCodeDiff,
  type InlineDiffSegment,
  type SplitDiffRow,
  type UnifiedDiffRow,
} from "@/lib/sql-line-diff";
import type {
  SchemaDiffColumnMeta,
  SchemaDiffTableDiff,
} from "@/types/v110-schema-diff";

export type SqlDiffDisplayMode = "split" | "unified";

type SqlCodeDiffViewProps = {
  tableDiff: SchemaDiffTableDiff;
  sourceLabel: string;
  targetLabel: string;
  displayMode: SqlDiffDisplayMode;
  onlyChanges: boolean;
  lifecycleHref?: string;
  onDisplayModeChange: (mode: SqlDiffDisplayMode) => void;
  onOnlyChangesChange: (next: boolean) => void;
};

function formatColType(meta?: SchemaDiffColumnMeta): string {
  if (!meta) return "";
  return meta.columnType || meta.dataType || "";
}

function dedupeColumnChanges(
  changes: readonly string[] | undefined,
  dstType: string,
  srcType: string,
): string[] {
  if (!changes || changes.length === 0) return [];
  const hasTypeArrow = Boolean(dstType && srcType && dstType !== srcType);
  const normDst = dstType.trim().toLowerCase();
  const normSrc = srcType.trim().toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of changes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const lowered = trimmed.toLowerCase();
    // Skip duplicate type-change summaries when dstType → srcType is already shown
    if (
      hasTypeArrow &&
      (lowered.startsWith("type:") || lowered.startsWith("columntype:")) &&
      lowered.includes(normDst) &&
      lowered.includes(normSrc)
    ) {
      continue;
    }
    if (seen.has(lowered)) continue;
    seen.add(lowered);
    out.push(trimmed);
  }
  return out;
}

function renderSegments(
  segments: InlineDiffSegment[],
  tone: "add" | "del",
) {
  const hiClass =
    tone === "add"
      ? "rounded-[2px] bg-emerald-500/30 px-0.5 text-foreground"
      : "rounded-[2px] bg-rose-500/30 px-0.5 text-foreground";
  return segments.map((seg, i) =>
    seg.changed ? (
      <span key={i} className={hiClass}>
        {seg.text}
      </span>
    ) : (
      <span key={i}>{seg.text}</span>
    ),
  );
}

export function SqlCodeDiffView({
  tableDiff,
  sourceLabel,
  targetLabel,
  displayMode,
  onlyChanges,
  lifecycleHref,
  onDisplayModeChange,
  onOnlyChangesChange,
}: SqlCodeDiffViewProps) {
  const t = useTranslations("schemaDiff");

  const hasCodeSql = Boolean(
    tableDiff.sourceCreateSql?.trim() || tableDiff.targetCreateSql?.trim(),
  );

  const diffModel = useMemo(
    () =>
      hasCodeSql
        ? computeSqlCodeDiff(
            tableDiff.targetCreateSql ?? "",
            tableDiff.sourceCreateSql ?? "",
          )
        : null,
    [hasCodeSql, tableDiff.sourceCreateSql, tableDiff.targetCreateSql],
  );

  const visibleSplitRows: SplitDiffRow[] = useMemo(() => {
    if (!diffModel) return [];
    if (!onlyChanges) return diffModel.splitRows;
    return diffModel.splitRows.filter((r) => r.rowKind !== "context");
  }, [diffModel, onlyChanges]);

  const visibleUnifiedRows: UnifiedDiffRow[] = useMemo(() => {
    if (!diffModel) return [];
    if (!onlyChanges) return diffModel.unifiedRows;
    return diffModel.unifiedRows.filter((r) => r.kind !== "context");
  }, [diffModel, onlyChanges]);

  const statusBadge =
    tableDiff.status === "missing_in_target" ? (
      <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
        {t("statusMissingInTarget")}
      </Badge>
    ) : tableDiff.status === "extra_in_target" ? (
      <Badge variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300">
        {t("statusExtraInTarget")}
      </Badge>
    ) : (
      <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
        {t("statusModified")}
      </Badge>
    );

  return (
    <div
      data-testid={`schema-diff-table-${tableDiff.tableName}`}
      className="overflow-hidden rounded-lg border border-border bg-card"
    >
      {/* Clean GitHub-style file header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-foreground">
            {tableDiff.tableName}
          </span>
          {statusBadge}
          {tableDiff.destructive ? (
            <Badge variant="destructive" className="text-[11px]">
              {t("badgeDestructive")}
            </Badge>
          ) : null}
          {diffModel ? (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold">
              <span className="text-emerald-600 dark:text-emerald-400">
                +{diffModel.additions}
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                -{diffModel.deletions}
              </span>
            </span>
          ) : null}
          {lifecycleHref ? (
            <Link
              href={lifecycleHref}
              data-testid={`schema-diff-lifecycle-${tableDiff.tableName}`}
              title={t("lifecycleTitle", { table: tableDiff.tableName })}
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
            >
              <History className="size-3" aria-hidden />
              {t("lifecycleLink")}
            </Link>
          ) : null}
        </div>

        {hasCodeSql ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none">
              <input
                type="checkbox"
                checked={onlyChanges}
                onChange={(e) => onOnlyChangesChange(e.target.checked)}
                data-testid="schema-diff-only-changes"
                className="size-3.5 rounded border-input accent-primary"
              />
              {t("onlyChangesToggle")}
            </label>

            <div
              role="group"
              aria-label={t("diffModeLabel")}
              className="inline-flex rounded-md border border-border bg-muted/60 p-0.5 text-xs"
            >
              <button
                type="button"
                data-testid="schema-diff-mode-split"
                aria-pressed={displayMode === "split"}
                onClick={() => onDisplayModeChange("split")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                  displayMode === "split"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Columns2 className="size-3" aria-hidden />
                {t("diffModeSplit")}
              </button>
              <button
                type="button"
                data-testid="schema-diff-mode-unified"
                aria-pressed={displayMode === "unified"}
                onClick={() => onDisplayModeChange("unified")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                  displayMode === "unified"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Rows3 className="size-3" aria-hidden />
                {t("diffModeUnified")}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Code Diff Body */}
      {diffModel ? (
        <div>
          {displayMode === "split" ? (
            <>
              <div className="grid grid-cols-1 border-b border-border bg-background/80 text-[11px] text-muted-foreground sm:grid-cols-2">
                <div className="border-b border-border px-3 py-1.5 sm:border-r sm:border-b-0">
                  {t("diffSideTarget", { label: targetLabel })}
                </div>
                <div className="px-3 py-1.5">
                  {t("diffSideSource", { label: sourceLabel })}
                </div>
              </div>

              {tableDiff.status === "missing_in_target" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2">
                  <div
                    data-testid={`schema-diff-missing-empty-${tableDiff.tableName}`}
                    className="flex items-center justify-center border-b border-border bg-muted/25 px-4 py-8 text-center text-xs text-muted-foreground sm:border-r sm:border-b-0"
                  >
                    {t("missingInTargetEmptyState", {
                      table: tableDiff.tableName,
                    })}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full table-fixed border-collapse font-mono text-xs leading-5">
                      <tbody>
                        {visibleSplitRows.map((row, idx) =>
                          row.rowKind === "added" ? (
                            <tr key={idx} className="bg-emerald-500/10">
                              <td className="w-10 select-none border-r border-border bg-emerald-500/15 px-2 py-0.5 text-right text-[11px] text-emerald-800 dark:text-emerald-300">
                                {row.rightLineNo}
                              </td>
                              <td className="w-5 select-none px-1 py-0.5 text-center font-semibold text-emerald-700 dark:text-emerald-300">
                                +
                              </td>
                              <td className="break-words whitespace-pre-wrap px-2 py-0.5 text-foreground">
                                {row.text}
                              </td>
                            </tr>
                          ) : null,
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : tableDiff.status === "extra_in_target" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2">
                  <div className="overflow-x-auto border-b border-border sm:border-r sm:border-b-0">
                    <table className="w-full table-fixed border-collapse font-mono text-xs leading-5">
                      <tbody>
                        {visibleSplitRows.map((row, idx) =>
                          row.rowKind === "removed" ? (
                            <tr key={idx} className="bg-rose-500/10">
                              <td className="w-10 select-none border-r border-border bg-rose-500/15 px-2 py-0.5 text-right text-[11px] text-rose-800 dark:text-rose-300">
                                {row.leftLineNo}
                              </td>
                              <td className="w-5 select-none px-1 py-0.5 text-center font-semibold text-rose-700 dark:text-rose-300">
                                -
                              </td>
                              <td className="break-words whitespace-pre-wrap px-2 py-0.5 text-foreground">
                                {row.text}
                              </td>
                            </tr>
                          ) : null,
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div
                    data-testid={`schema-diff-extra-empty-${tableDiff.tableName}`}
                    className="flex items-center justify-center bg-muted/25 px-4 py-8 text-center text-xs text-muted-foreground"
                  >
                    {t("extraInTargetEmptyState", {
                      table: tableDiff.tableName,
                    })}
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] table-fixed border-collapse font-mono text-xs leading-5">
                    <tbody>
                      {visibleSplitRows.map((row, idx) => {
                        if (row.rowKind === "context") {
                          return (
                            <tr key={idx}>
                              <td className="w-10 select-none border-r border-border px-2 py-0.5 text-right text-[11px] text-muted-foreground">
                                {row.leftLineNo}
                              </td>
                              <td className="w-5 select-none px-1 py-0.5 text-center text-muted-foreground" />
                              <td className="break-words whitespace-pre-wrap border-r border-border px-2 py-0.5 text-foreground/90">
                                {row.text}
                              </td>
                              <td className="w-10 select-none border-r border-border px-2 py-0.5 text-right text-[11px] text-muted-foreground">
                                {row.rightLineNo}
                              </td>
                              <td className="w-5 select-none px-1 py-0.5 text-center text-muted-foreground" />
                              <td className="break-words whitespace-pre-wrap px-2 py-0.5 text-foreground/90">
                                {row.text}
                              </td>
                            </tr>
                          );
                        }
                        if (row.rowKind === "modified") {
                          return (
                            <tr key={idx}>
                              <td className="w-10 select-none border-r border-border bg-rose-500/15 px-2 py-0.5 text-right text-[11px] text-rose-800 dark:text-rose-300">
                                {row.leftLineNo}
                              </td>
                              <td className="w-5 select-none bg-rose-500/10 px-1 py-0.5 text-center font-semibold text-rose-700 dark:text-rose-300">
                                -
                              </td>
                              <td className="break-words whitespace-pre-wrap border-r border-border bg-rose-500/10 px-2 py-0.5 text-foreground">
                                {renderSegments(row.leftSegments, "del")}
                              </td>
                              <td className="w-10 select-none border-r border-border bg-emerald-500/15 px-2 py-0.5 text-right text-[11px] text-emerald-800 dark:text-emerald-300">
                                {row.rightLineNo}
                              </td>
                              <td className="w-5 select-none bg-emerald-500/10 px-1 py-0.5 text-center font-semibold text-emerald-700 dark:text-emerald-300">
                                +
                              </td>
                              <td className="break-words whitespace-pre-wrap bg-emerald-500/10 px-2 py-0.5 text-foreground">
                                {renderSegments(row.rightSegments, "add")}
                              </td>
                            </tr>
                          );
                        }
                        if (row.rowKind === "removed") {
                          return (
                            <tr key={idx}>
                              <td className="w-10 select-none border-r border-border bg-rose-500/15 px-2 py-0.5 text-right text-[11px] text-rose-800 dark:text-rose-300">
                                {row.leftLineNo}
                              </td>
                              <td className="w-5 select-none bg-rose-500/10 px-1 py-0.5 text-center font-semibold text-rose-700 dark:text-rose-300">
                                -
                              </td>
                              <td className="break-words whitespace-pre-wrap border-r border-border bg-rose-500/10 px-2 py-0.5 text-foreground">
                                {row.text}
                              </td>
                              <td className="w-10 select-none border-r border-border bg-muted/35 px-2 py-0.5" />
                              <td className="w-5 select-none bg-muted/35 px-1 py-0.5" />
                              <td className="bg-muted/35 px-2 py-0.5" />
                            </tr>
                          );
                        }
                        return (
                          <tr key={idx}>
                            <td className="w-10 select-none border-r border-border bg-muted/35 px-2 py-0.5" />
                            <td className="w-5 select-none bg-muted/35 px-1 py-0.5" />
                            <td className="border-r border-border bg-muted/35 px-2 py-0.5" />
                            <td className="w-10 select-none border-r border-border bg-emerald-500/15 px-2 py-0.5 text-right text-[11px] text-emerald-800 dark:text-emerald-300">
                              {row.rightLineNo}
                            </td>
                            <td className="w-5 select-none bg-emerald-500/10 px-1 py-0.5 text-center font-semibold text-emerald-700 dark:text-emerald-300">
                              +
                            </td>
                            <td className="break-words whitespace-pre-wrap bg-emerald-500/10 px-2 py-0.5 text-foreground">
                              {row.text}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse font-mono text-xs leading-5">
                <tbody>
                  {visibleUnifiedRows.map((row, idx) => {
                    if (row.kind === "context") {
                      return (
                        <tr key={idx}>
                          <td className="w-10 select-none border-r border-border px-2 py-0.5 text-right text-[11px] text-muted-foreground">
                            {row.leftLineNo}
                          </td>
                          <td className="w-10 select-none border-r border-border px-2 py-0.5 text-right text-[11px] text-muted-foreground">
                            {row.rightLineNo}
                          </td>
                          <td className="w-5 select-none px-1 py-0.5 text-center text-muted-foreground" />
                          <td className="break-words whitespace-pre-wrap px-2 py-0.5 text-foreground/90">
                            {row.text}
                          </td>
                        </tr>
                      );
                    }
                    if (row.kind === "removed") {
                      return (
                        <tr key={idx} className="bg-rose-500/10">
                          <td className="w-10 select-none border-r border-border bg-rose-500/15 px-2 py-0.5 text-right text-[11px] text-rose-800 dark:text-rose-300">
                            {row.leftLineNo}
                          </td>
                          <td className="w-10 select-none border-r border-border bg-rose-500/15 px-2 py-0.5 text-right text-[11px]" />
                          <td className="w-5 select-none px-1 py-0.5 text-center font-semibold text-rose-700 dark:text-rose-300">
                            -
                          </td>
                          <td className="break-words whitespace-pre-wrap px-2 py-0.5 text-foreground">
                            {renderSegments(row.segments, "del")}
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={idx} className="bg-emerald-500/10">
                        <td className="w-10 select-none border-r border-border bg-emerald-500/15 px-2 py-0.5 text-right text-[11px]" />
                        <td className="w-10 select-none border-r border-border bg-emerald-500/15 px-2 py-0.5 text-right text-[11px] text-emerald-800 dark:text-emerald-300">
                          {row.rightLineNo}
                        </td>
                        <td className="w-5 select-none px-1 py-0.5 text-center font-semibold text-emerald-700 dark:text-emerald-300">
                          +
                        </td>
                        <td className="break-words whitespace-pre-wrap px-2 py-0.5 text-foreground">
                          {renderSegments(row.segments, "add")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* Compact structural change metadata strip (always available as semantic audit summary & fallback) */}
      {(tableDiff.columnDiffs?.length ||
        tableDiff.indexDiffs?.length ||
        (!hasCodeSql && tableDiff.summaryMessages?.length)) ? (
        <div className="space-y-2 border-t border-border bg-muted/15 px-4 py-3 text-xs">
          {tableDiff.columnDiffs && tableDiff.columnDiffs.length > 0 ? (
            <div className="space-y-1">
              <div className="font-medium text-muted-foreground">
                {t("columnsLabel")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tableDiff.columnDiffs.map((col) => {
                  const srcType = formatColType(col.source);
                  const dstType = formatColType(col.target);
                  const extraChanges = dedupeColumnChanges(
                    col.changes,
                    dstType,
                    srcType,
                  );
                  const statusLabel = t.has(`itemStatuses.${col.status}`)
                    ? t(`itemStatuses.${col.status}`)
                    : col.status;
                  return (
                    <span
                      key={col.columnName}
                      className="inline-flex flex-wrap items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px]"
                    >
                      <span className="font-semibold text-foreground">
                        {col.columnName}
                      </span>
                      <span className="font-sans text-muted-foreground">
                        [{statusLabel}]
                      </span>
                      {srcType || dstType ? (
                        <span className="text-muted-foreground">
                          {dstType && srcType && dstType !== srcType
                            ? `${dstType} → ${srcType}`
                            : srcType || dstType}
                        </span>
                      ) : null}
                      {extraChanges.length > 0 ? (
                        <span className="text-muted-foreground">
                          · {extraChanges.join(", ")}
                        </span>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}

          {tableDiff.indexDiffs && tableDiff.indexDiffs.length > 0 ? (
            <div className="space-y-1">
              <div className="font-medium text-muted-foreground">
                {t("indexesLabel")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tableDiff.indexDiffs.map((idx) => {
                  const idxStatusLabel = t.has(`itemStatuses.${idx.status}`)
                    ? t(`itemStatuses.${idx.status}`)
                    : idx.status;
                  return (
                    <span
                      key={idx.indexName}
                      className="inline-flex flex-wrap items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px]"
                    >
                      <span className="font-semibold text-foreground">
                        {idx.indexName}
                      </span>
                      <span className="font-sans text-muted-foreground">
                        [{idxStatusLabel}]
                      </span>
                      {idx.changes && idx.changes.length > 0 ? (
                        <span className="text-muted-foreground">
                          · {idx.changes.join(", ")}
                        </span>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}

          {!hasCodeSql &&
          tableDiff.summaryMessages &&
          tableDiff.summaryMessages.length > 0 ? (
            <ul className="space-y-0.5 text-muted-foreground">
              {tableDiff.summaryMessages.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
