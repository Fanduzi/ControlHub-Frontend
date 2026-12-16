"use client";

import { ArrowLeftRight, Columns2, Maximize2, TriangleAlert, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { executeErrorCopyCode } from "@/components/query/result-table/result-helpers";
import { SqlCodeEditor } from "@/components/query/sql-code-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { QueryEditorThemePreference } from "@/lib/query-editor-preferences";
import { normalizeExecuteResponse } from "@/lib/query-result-envelope";
import type { Worksheet } from "@/lib/worksheet-session";
import type { QueryTarget } from "@/types/query-target";

const MAX_PREVIEW_ROWS = 25;

export type SplitWorksheetPaneProps = {
  readonly secondaryWorksheet: Worksheet;
  readonly candidateWorksheets: readonly Worksheet[];
  readonly secondaryTarget: QueryTarget | null;
  readonly themePreference: QueryEditorThemePreference;
  readonly editorHeight: number;
  readonly onSelectSecondary: (worksheetId: string) => void;
  readonly onEditStatement: (worksheetId: string, statement: string) => void;
  readonly onSwapPanes: () => void;
  readonly onPromoteToPrimary: () => void;
  readonly onCloseSplit: () => void;
};

export function SplitWorksheetPane({
  secondaryWorksheet,
  candidateWorksheets,
  secondaryTarget,
  themePreference,
  editorHeight,
  onSelectSecondary,
  onEditStatement,
  onSwapPanes,
  onPromoteToPrimary,
  onCloseSplit,
}: SplitWorksheetPaneProps) {
  const t = useTranslations("queryWorkbench");
  const engine = secondaryTarget?.connectionContext.engine ?? "mysql";
  const normalizedResult = secondaryWorksheet.result
    ? normalizeExecuteResponse(secondaryWorksheet.result)
    : null;
  const safeResult =
    normalizedResult && normalizedResult.ok ? normalizedResult.response : null;
  const previewRows = safeResult ? safeResult.rows.slice(0, MAX_PREVIEW_ROWS) : [];
  const hasTruncatedCells = safeResult
    ? safeResult.cellTruncated.some((row) => row.some((flag) => flag))
    : false;

  return (
    <aside
      data-testid="split-worksheet-pane"
      aria-label={t("split.paneLabel")}
      className="flex min-w-0 flex-col rounded-lg border border-border bg-muted/10"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-2.5 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Columns2 className="size-3.5 shrink-0 text-primary" aria-hidden />
          <select
            aria-label={t("split.selectWorksheet")}
            data-testid="split-pane-worksheet-select"
            value={secondaryWorksheet.id}
            onChange={(e) => onSelectSecondary(e.target.value)}
            className="h-7 min-w-0 max-w-[180px] truncate rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground"
          >
            {candidateWorksheets.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
          {secondaryTarget ? (
            <Badge
              variant="outline"
              className="hidden max-w-[150px] truncate font-mono text-[10px] sm:inline-flex"
            >
              {engine} · {secondaryTarget.displayName}
            </Badge>
          ) : null}
          {secondaryWorksheet.activeDatabase ? (
            <Badge variant="secondary" className="font-mono text-[10px]">
              {secondaryWorksheet.activeDatabase}
            </Badge>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={onSwapPanes}
            data-testid="split-pane-swap"
            title={t("split.swap")}
          >
            <ArrowLeftRight className="size-3.5" aria-hidden />
            <span className="hidden xl:inline">{t("split.swap")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={onPromoteToPrimary}
            data-testid="split-pane-activate"
            title={t("split.activate")}
          >
            <Maximize2 className="size-3.5" aria-hidden />
            <span className="hidden xl:inline">{t("split.activate")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-1.5 text-xs"
            onClick={onCloseSplit}
            aria-label={t("split.close")}
            data-testid="split-pane-close"
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        </div>
      </div>

      <div className="min-w-0 p-2.5 space-y-2.5">
        <SqlCodeEditor
          key={`split:${secondaryWorksheet.id}:${engine}`}
          value={secondaryWorksheet.statement}
          onChange={(next) => onEditStatement(secondaryWorksheet.id, next)}
          engine={engine}
          themePreference={themePreference}
          height={editorHeight}
          ariaLabel={t("split.editorLabel", { name: secondaryWorksheet.name })}
        />

        {secondaryWorksheet.error ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive"
          >
            {t("split.errorStatus", {
              code: executeErrorCopyCode(secondaryWorksheet.error.code),
            })}
          </p>
        ) : normalizedResult && !normalizedResult.ok ? (
          <div
            role="alert"
            data-testid="split-pane-invalid-result"
            className="rounded-md border border-rose-500/40 bg-rose-500/5 px-2.5 py-2 text-xs"
          >
            <p className="flex items-center gap-1.5 font-semibold text-rose-800 dark:text-rose-300">
              <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
              {t("error.internal_error")}
            </p>
            <p className="mt-0.5 text-muted-foreground">
              {normalizedResult.error}
            </p>
          </div>
        ) : safeResult ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {t("split.resultSummary", {
                  rows: safeResult.rowCount,
                  durationMs: safeResult.durationMs,
                })}
              </span>
              {safeResult.rows.length > MAX_PREVIEW_ROWS ? (
                <span className="text-[11px]">
                  {t("split.previewCapped", { shown: MAX_PREVIEW_ROWS })}
                </span>
              ) : null}
            </div>
            {hasTruncatedCells ? (
              <p
                data-testid="split-pane-truncated-notice"
                className="rounded-md border border-amber-600/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300"
              >
                {t("result.truncatedPageNotice")}
              </p>
            ) : null}
            {safeResult.columns.length > 0 && previewRows.length > 0 ? (
              <div className="max-h-56 overflow-auto rounded-md border border-border bg-background">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="bg-muted/20">
                      {safeResult.columns.map((col, idx) => (
                        <TableHead
                          key={`${col.name}:${idx}`}
                          className="whitespace-nowrap font-mono text-[11px]"
                        >
                          {col.name}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewRows.map((row, rIdx) => (
                      <TableRow key={rIdx}>
                        {safeResult.columns.map((col, cIdx) => {
                          const rawVal = row[cIdx];
                          const isRestricted =
                            col.displayMode !== "raw_copy_allowed" ||
                            !col.copyAllowed;
                          const isCellTruncated =
                            safeResult.cellTruncated[rIdx]?.[cIdx] === true;
                          return (
                            <TableCell
                              key={cIdx}
                              className={
                                isRestricted
                                  ? "max-w-[180px] select-none truncate font-mono text-[11px]"
                                  : "max-w-[180px] truncate font-mono text-[11px]"
                              }
                            >
                              {isRestricted ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px]"
                                >
                                  {col.displayMode === "blocked"
                                    ? t("result.blockedBadge")
                                    : t("result.maskedBadge")}
                                </Badge>
                              ) : rawVal === null || rawVal === undefined ? (
                                <span className="text-muted-foreground">
                                  NULL
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  <span>{String(rawVal)}</span>
                                  {isCellTruncated ? (
                                    <Badge
                                      variant="outline"
                                      data-testid={`split-cell-truncated-${rIdx}-${cIdx}`}
                                      className="border-amber-500/40 bg-amber-500/10 px-1 py-0 text-[9px] text-amber-800 dark:text-amber-300"
                                    >
                                      {t("result.cellTruncated")}
                                    </Badge>
                                  ) : null}
                                </span>
                              )}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t("split.noResult")}</p>
        )}
      </div>
    </aside>
  );
}
