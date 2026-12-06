"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, TriangleAlert } from "lucide-react";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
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

/**
 * Read-only viewer for a delivered string cell: pretty-printed JSON when the
 * text parses, exact raw text otherwise. Supports in-dialog search highlight
 * (preserving exact `.textContent`) and copying the displayed value. Disabled
 * when the selected cell is not inspectable — nothing is fetched or persisted.
 */
export function QueryResultCellViewer({
  cell,
}: {
  cell: { name: string; value: string } | null;
}) {
  const t = useTranslations("queryWorkbench.result");
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const value = cell?.value;
  const formatted = useMemo(
    () => (open && value !== undefined ? formatResultJson(value) : null),
    [open, value],
  );
  const displayedText = cell ? (!raw && formatted !== null ? formatted : cell.value) : "";
  const searchMatches = useMemo(
    () => (open ? splitCellViewerMatches(displayedText, searchQuery) : { segments: [], matchCount: 0 }),
    [open, displayedText, searchQuery],
  );

  function clearCopyTimer() {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  useEffect(() => {
    return () => {
      clearCopyTimer();
    };
  }, []);

  async function handleCopy() {
    if (!cell) return;
    const ok = await copyToClipboard(displayedText);
    clearCopyTimer();
    setCopyStatus(ok ? "copied" : "failed");
    copyTimerRef.current = setTimeout(() => {
      setCopyStatus(null);
      copyTimerRef.current = null;
    }, 2000);
  }

  if (!cell) {
    return (
      <Button type="button" size="sm" variant="outline" disabled>
        {t("viewCellValue")}
      </Button>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setRaw(false);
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
            {formatted === null ? (
              <span className="text-muted-foreground"> · {t("cellViewerText")}</span>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {formatted !== null ? (
              <div className="inline-flex items-center gap-1" role="group">
                <Button
                  type="button"
                  size="sm"
                  variant={!raw ? "secondary" : "ghost"}
                  aria-pressed={!raw}
                  onClick={() => setRaw(false)}
                >
                  {t("cellViewerFormattedJson")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={raw ? "secondary" : "ghost"}
                  aria-pressed={raw}
                  onClick={() => setRaw(true)}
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
                {t("cellViewerMatchCount", { count: searchMatches.matchCount })}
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
                data-testid="result-cell-copy"
                onClick={() => void handleCopy()}
              >
                <CopyMorphIcon copied={copyStatus === "copied"} />
                {t("cellViewerCopy")}
              </Button>
            </div>
          </div>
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
