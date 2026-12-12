"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Check, TriangleAlert } from "lucide-react";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
import {
  CellInspectorToolbar,
  type ComparableCellOption,
  type PinnedCellSnapshot,
} from "@/components/query/cell-inspector-toolbar";
import { QueryResultJsonTree } from "@/components/query/query-result-json-tree";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { copyToClipboard } from "@/lib/clipboard";
import {
  computeCellTextDiff,
  computeCellTextStats,
  detectCellStructuralHints,
  minifyResultJson,
} from "@/lib/query-result-cell-diff";
import {
  formatResultJson,
  splitCellViewerMatches,
} from "@/lib/query-result-cell-json";
import {
  parseResultJsonTree,
  searchJsonTree,
} from "@/lib/query-result-json-tree";
import { cn } from "@/lib/utils";

type CellViewerMode = "formatted" | "tree" | "raw";

const EMPTY_TREE_SEARCH = {
  matchingPaths: new Set<string>(),
  autoExpandPaths: new Set<string>(),
  totalMatchCount: 0,
} as const;

/**
 * Read-only viewer for a delivered string cell: pretty-printed JSON and
 * collapsible JSON tree when the text parses as a JSON object/array, exact raw
 * text otherwise. Supports stats/hints, optional line-number gutter & word-wrap,
 * stepped in-dialog search highlight (preserving exact `.textContent`), copy
 * controls strictly gated by `copyAllowed`, and ephemeral in-memory cell diff.
 */
export function QueryResultCellViewer({
  cell,
  pinnedCell: controlledPinnedCell,
  comparableCells,
  onPinCell,
  onClearPinnedCell,
}: {
  cell: {
    name: string;
    value: string;
    copyAllowed?: boolean;
    truncated?: boolean;
  } | null;
  pinnedCell?: PinnedCellSnapshot | null;
  comparableCells?: readonly ComparableCellOption[];
  onPinCell?: (snapshot: PinnedCellSnapshot) => void;
  onClearPinnedCell?: () => void;
}) {
  const t = useTranslations("queryWorkbench.result");
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<CellViewerMode | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [showLineNumbers, setShowLineNumbers] = useState(false);
  const [wordWrap, setWordWrap] = useState(true);
  const [diffMode, setDiffMode] = useState(false);
  const [localPinnedCell, setLocalPinnedCell] =
    useState<PinnedCellSnapshot | null>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(
    null,
  );
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pinnedCell =
    onPinCell !== undefined ? (controlledPinnedCell ?? null) : localPinnedCell;

  const value = cell?.value;
  const copyAllowed = cell?.copyAllowed === true;
  const truncated = cell?.truncated !== false;
  const canCopyValue = Boolean(cell) && copyAllowed && !truncated;

  const formatted = useMemo(
    () => (open && value !== undefined ? formatResultJson(value) : null),
    [open, value],
  );
  const minified = useMemo(
    () => (open && value !== undefined ? minifyResultJson(value) : null),
    [open, value],
  );
  const jsonTree = useMemo(
    () => (open && value !== undefined ? parseResultJsonTree(value) : null),
    [open, value],
  );

  const effectiveMode: CellViewerMode =
    mode === "tree" && jsonTree !== null
      ? "tree"
      : mode === "raw"
        ? "raw"
        : mode === "formatted" && formatted !== null
          ? "formatted"
          : formatted !== null
            ? "formatted"
            : "raw";

  const displayedText = cell
    ? effectiveMode !== "raw" && formatted !== null
      ? formatted
      : cell.value
    : "";

  const stats = useMemo(
    () => (open && value !== undefined ? computeCellTextStats(value) : { bytes: 0, chars: 0, lines: 0 }),
    [open, value],
  );
  const hints = useMemo(
    () => (open && value !== undefined ? detectCellStructuralHints(value) : []),
    [open, value],
  );

  const searchMatches = useMemo(
    () =>
      open && effectiveMode !== "tree"
        ? splitCellViewerMatches(displayedText, searchQuery)
        : { segments: [], matchCount: 0 },
    [open, effectiveMode, displayedText, searchQuery],
  );
  const treeSearch = useMemo(
    () =>
      open && effectiveMode === "tree" && jsonTree !== null
        ? searchJsonTree(jsonTree.root, searchQuery)
        : EMPTY_TREE_SEARCH,
    [open, effectiveMode, jsonTree, searchQuery],
  );
  const activeMatchCount =
    effectiveMode === "tree"
      ? treeSearch.totalMatchCount
      : searchMatches.matchCount;
  const clampedMatchIndex =
    activeMatchCount > 0 ? activeMatchIndex % activeMatchCount : 0;

  const cellDiff = useMemo(() => {
    if (!open || !diffMode || !pinnedCell || !cell || !canCopyValue) {
      return null;
    }
    const leftFormatted = formatResultJson(pinnedCell.value) ?? pinnedCell.value;
    const rightFormatted = formatted ?? cell.value;
    return computeCellTextDiff(leftFormatted, rightFormatted);
  }, [open, diffMode, pinnedCell, cell, canCopyValue, formatted]);

  const lineCount = useMemo(
    () => (displayedText.length === 0 ? 1 : displayedText.split(/\r\n?|\n/).length),
    [displayedText],
  );

  function clearCopyTimer() {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  function showCopyFeedback(ok: boolean) {
    clearCopyTimer();
    setCopyStatus(ok ? "copied" : "failed");
    copyTimerRef.current = setTimeout(() => {
      setCopyStatus(null);
      copyTimerRef.current = null;
    }, 2000);
  }

  useEffect(() => {
    return () => {
      clearCopyTimer();
    };
  }, []);

  async function handleCopyText(text: string) {
    if (!cell || !canCopyValue) return;
    const ok = await copyToClipboard(text);
    showCopyFeedback(ok);
  }

  if (!cell) {
    return (
      <Button type="button" size="sm" variant="outline" disabled>
        {t("viewCellValue")}
      </Button>
    );
  }

  const hasModeSwitch = formatted !== null || jsonTree !== null;

  let seenMatchCounter = 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setMode(null);
        setSearchQuery("");
        setActiveMatchIndex(0);
        setDiffMode(false);
        setCopyStatus(null);
        clearCopyTimer();
        if (!next) {
          setLocalPinnedCell(null);
          onClearPinnedCell?.();
        }
      }}
    >
      <DialogTrigger
        render={<Button type="button" size="sm" variant="outline" />}
      >
        {t("viewCellValue")}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] min-w-0 grid-rows-[auto_1fr] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("viewCellValue")}</DialogTitle>
          <DialogDescription className="break-all pr-8">
            {cell.name}
            {!hasModeSwitch ? (
              <span className="text-muted-foreground">
                {" "}
                · {t("cellViewerText")}
              </span>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 min-w-0 flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {hasModeSwitch && !diffMode ? (
              <div className="inline-flex items-center gap-1" role="group">
                {formatted !== null ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      effectiveMode === "formatted" ? "secondary" : "ghost"
                    }
                    aria-pressed={effectiveMode === "formatted"}
                    onClick={() => setMode("formatted")}
                  >
                    {t("cellViewerFormattedJson")}
                  </Button>
                ) : null}
                {jsonTree !== null ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={effectiveMode === "tree" ? "secondary" : "ghost"}
                    aria-pressed={effectiveMode === "tree"}
                    data-testid="result-cell-mode-tree"
                    onClick={() => setMode("tree")}
                  >
                    {t("cellViewerTree")}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant={effectiveMode === "raw" ? "secondary" : "ghost"}
                  aria-pressed={effectiveMode === "raw"}
                  onClick={() => setMode("raw")}
                >
                  {t("cellViewerRawText")}
                </Button>
              </div>
            ) : null}
            {!diffMode ? (
              <Input
                type="search"
                aria-label={t("cellViewerSearch")}
                placeholder={t("cellViewerSearch")}
                data-testid="result-cell-search"
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setActiveMatchIndex(0);
                }}
                className="h-7 w-44 max-w-full text-xs"
              />
            ) : null}
            {!diffMode && searchQuery.length > 0 ? (
              <span
                role="status"
                aria-live="polite"
                data-testid="result-cell-match-count"
                className="text-xs tabular-nums text-muted-foreground"
              >
                {t("cellViewerMatchCount", { count: activeMatchCount })}
              </span>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              {copyStatus !== null ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-1 text-xs font-medium text-foreground"
                >
                  {copyStatus === "copied" ? (
                    <Check
                      className="size-3 text-[var(--status-success)]"
                      aria-hidden
                    />
                  ) : (
                    <TriangleAlert
                      className="size-3 text-[var(--status-danger)]"
                      aria-hidden
                    />
                  )}
                  {t(copyStatus === "copied" ? "copySuccess" : "copyFailed")}
                </span>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canCopyValue}
                title={
                  !copyAllowed
                    ? t("copyNotAllowed")
                    : truncated
                      ? t("copyTruncatedBlocked")
                      : undefined
                }
                data-testid="result-cell-copy"
                onClick={() => void handleCopyText(displayedText)}
              >
                <CopyMorphIcon copied={copyStatus === "copied"} />
                {t("cellViewerCopy")}
              </Button>
            </div>
          </div>

          <CellInspectorToolbar
            stats={stats}
            hints={hints}
            hasFormattedJson={formatted !== null}
            hasMinifiedJson={minified !== null}
            copyAllowed={copyAllowed}
            truncated={truncated}
            canCopyValue={canCopyValue}
            isTextMode={effectiveMode !== "tree"}
            showLineNumbers={showLineNumbers}
            wordWrap={wordWrap}
            searchQuery={searchQuery}
            activeMatchCount={activeMatchCount}
            activeMatchIndex={clampedMatchIndex}
            pinnedCell={pinnedCell}
            comparableCells={comparableCells}
            diffMode={diffMode}
            onToggleLineNumbers={() => setShowLineNumbers((prev) => !prev)}
            onToggleWordWrap={() => setWordWrap((prev) => !prev)}
            onPrevMatch={() => {
              if (activeMatchCount <= 0) return;
              setActiveMatchIndex(
                (prev) => (prev - 1 + activeMatchCount) % activeMatchCount,
              );
            }}
            onNextMatch={() => {
              if (activeMatchCount <= 0) return;
              setActiveMatchIndex((prev) => (prev + 1) % activeMatchCount);
            }}
            onCopyPrettyJson={() => {
              if (canCopyValue && formatted !== null) {
                void handleCopyText(formatted);
              }
            }}
            onCopyMinifiedJson={() => {
              if (canCopyValue && minified !== null) {
                void handleCopyText(minified);
              }
            }}
            onPinCurrentCell={() => {
              if (!canCopyValue) return;
              const snapshot = { name: cell.name, value: cell.value };
              if (onPinCell) {
                onPinCell(snapshot);
              } else {
                setLocalPinnedCell(snapshot);
              }
            }}
            onSelectComparableCell={(option) => {
              if (!canCopyValue) return;
              const snapshot = { name: option.name, value: option.value };
              if (onPinCell) {
                onPinCell(snapshot);
              } else {
                setLocalPinnedCell(snapshot);
              }
              setDiffMode(true);
            }}
            onToggleDiffMode={() => setDiffMode((prev) => !prev)}
            onClearPinnedCell={() => {
              setDiffMode(false);
              setLocalPinnedCell(null);
              onClearPinnedCell?.();
            }}
          />

          {diffMode && cellDiff && pinnedCell ? (
            <div
              data-testid="result-cell-diff-view"
              className="flex min-h-0 flex-col gap-2 overflow-hidden rounded-md border border-border bg-muted/20 p-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  {t("cellDiffTitle")}: {pinnedCell.name} → {cell.name}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {t("cellDiffSummary", {
                    added: cellDiff.added,
                    removed: cellDiff.removed,
                    unchanged: cellDiff.unchanged,
                  })}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {t("cellDiffEphemeralNote")}
              </p>
              {cellDiff.identical ? (
                <p className="rounded border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-2 text-emerald-800 dark:text-emerald-300">
                  {t("cellDiffIdentical")}
                </p>
              ) : (
                <div className="min-h-0 overflow-auto rounded border border-border bg-background font-mono text-xs">
                  {cellDiff.lines.map((line, idx) => (
                    <div
                      key={idx}
                      data-diff-kind={line.kind}
                      className={cn(
                        "flex gap-2 px-2 py-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]",
                        line.kind === "added" &&
                          "bg-emerald-500/12 text-emerald-900 dark:text-emerald-200",
                        line.kind === "removed" &&
                          "bg-rose-500/12 text-rose-900 dark:text-rose-200",
                      )}
                    >
                      <span className="w-4 shrink-0 select-none font-bold">
                        {line.kind === "added"
                          ? "+"
                          : line.kind === "removed"
                            ? "-"
                            : " "}
                      </span>
                      <span className="min-w-0 flex-1">{line.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : effectiveMode === "tree" && jsonTree !== null ? (
            <QueryResultJsonTree
              tree={jsonTree}
              searchQuery={searchQuery}
              searchResult={treeSearch}
              copyAllowed={canCopyValue}
              onCopyFeedback={showCopyFeedback}
            />
          ) : (
            <div className="flex min-h-0 min-w-0 overflow-auto rounded-md border border-border bg-muted/30">
              {showLineNumbers ? (
                <div
                  aria-hidden="true"
                  data-testid="result-cell-line-gutter"
                  className="select-none border-r border-border bg-muted/40 px-2 py-3 text-right font-mono text-xs leading-relaxed tabular-nums text-muted-foreground"
                >
                  {Array.from({ length: lineCount }, (_, index) => (
                    <div key={index}>{index + 1}</div>
                  ))}
                </div>
              ) : null}
              <pre
                tabIndex={0}
                className={cn(
                  "min-h-0 min-w-0 flex-1 p-3 font-mono text-xs leading-relaxed",
                  wordWrap
                    ? "whitespace-pre-wrap [overflow-wrap:anywhere]"
                    : "whitespace-pre overflow-x-auto",
                )}
                aria-label={t("cellViewerContent")}
                data-testid="result-cell-content"
              >
                {searchQuery.length === 0 || searchMatches.matchCount === 0
                  ? displayedText
                  : searchMatches.segments.map((segment, index) => {
                      if (!segment.match) return segment.text;
                      const matchIdx = seenMatchCounter;
                      seenMatchCounter += 1;
                      const isActive = matchIdx === clampedMatchIndex;
                      return (
                        <mark
                          key={index}
                          data-active-match={isActive ? "true" : undefined}
                          className={cn(
                            "rounded-xs text-inherit",
                            isActive
                              ? "bg-amber-400/90 ring-1 ring-amber-600 dark:bg-amber-400/70"
                              : "bg-amber-300/60 dark:bg-amber-400/35",
                          )}
                        >
                          {segment.text}
                        </mark>
                      );
                    })}
              </pre>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
