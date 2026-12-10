"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Check, TriangleAlert } from "lucide-react";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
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
import { formatResultJson, splitCellViewerMatches } from "@/lib/query-result-cell-json";
import { parseResultJsonTree, searchJsonTree } from "@/lib/query-result-json-tree";

type CellViewerMode = "formatted" | "tree" | "raw";

const EMPTY_TREE_SEARCH = {
  matchingPaths: new Set<string>(),
  autoExpandPaths: new Set<string>(),
  totalMatchCount: 0,
} as const;

/**
 * Read-only viewer for a delivered string cell: pretty-printed JSON and
 * collapsible JSON tree when the text parses as a JSON object/array, exact raw
 * text otherwise. Supports in-dialog search highlight (preserving exact
 * `.textContent`) and copying the displayed value when permitted. Disabled when
 * the selected cell is not inspectable — nothing is fetched or persisted.
 */
export function QueryResultCellViewer({
  cell,
}: {
  cell: { name: string; value: string; copyAllowed?: boolean } | null;
}) {
  const t = useTranslations("queryWorkbench.result");
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<CellViewerMode | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const value = cell?.value;
  const copyAllowed = cell?.copyAllowed !== false;
  const formatted = useMemo(
    () => (open && value !== undefined ? formatResultJson(value) : null),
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
    effectiveMode === "tree" ? treeSearch.totalMatchCount : searchMatches.matchCount;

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

  async function handleCopy() {
    if (!cell || !copyAllowed) return;
    const ok = await copyToClipboard(displayedText);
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

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setMode(null);
        setSearchQuery("");
        setCopyStatus(null);
        clearCopyTimer();
      }}
    >
      <DialogTrigger render={<Button type="button" size="sm" variant="outline" />}>
        {t("viewCellValue")}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] min-w-0 grid-rows-[auto_1fr] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("viewCellValue")}</DialogTitle>
          <DialogDescription className="break-all pr-8">
            {cell.name}
            {!hasModeSwitch ? (
              <span className="text-muted-foreground"> · {t("cellViewerText")}</span>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {hasModeSwitch ? (
              <div className="inline-flex items-center gap-1" role="group">
                {formatted !== null ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={effectiveMode === "formatted" ? "secondary" : "ghost"}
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
            <Input
              type="search"
              aria-label={t("cellViewerSearch")}
              placeholder={t("cellViewerSearch")}
              data-testid="result-cell-search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="h-7 w-44 max-w-full text-xs"
            />
            {searchQuery.length > 0 ? (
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
                    <Check className="size-3 text-[var(--status-success)]" aria-hidden />
                  ) : (
                    <TriangleAlert className="size-3 text-[var(--status-danger)]" aria-hidden />
                  )}
                  {t(copyStatus === "copied" ? "copySuccess" : "copyFailed")}
                </span>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!copyAllowed}
                title={!copyAllowed ? t("copyNotAllowed") : undefined}
                data-testid="result-cell-copy"
                onClick={() => void handleCopy()}
              >
                <CopyMorphIcon copied={copyStatus === "copied"} />
                {t("cellViewerCopy")}
              </Button>
            </div>
          </div>
          {effectiveMode === "tree" && jsonTree !== null ? (
            <QueryResultJsonTree
              tree={jsonTree}
              searchQuery={searchQuery}
              searchResult={treeSearch}
              copyAllowed={copyAllowed}
              onCopyFeedback={showCopyFeedback}
            />
          ) : (
            <pre
              tabIndex={0}
              className="min-h-0 min-w-0 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-relaxed"
              aria-label={t("cellViewerContent")}
              data-testid="result-cell-content"
            >
              {searchQuery.length === 0 || searchMatches.matchCount === 0
                ? displayedText
                : searchMatches.segments.map((segment, index) =>
                    segment.match ? (
                      <mark
                        key={index}
                        className="rounded-xs bg-amber-300/60 text-inherit dark:bg-amber-400/35"
                      >
                        {segment.text}
                      </mark>
                    ) : (
                      segment.text
                    ),
                  )}
            </pre>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
