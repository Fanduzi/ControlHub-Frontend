"use client";

import {
  ArrowDown,
  ArrowUp,
  Copy,
  GitCompareArrows,
  Hash,
  Pin,
  PinOff,
  ShieldAlert,
  WrapText,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  CellStructuralHint,
  CellTextStats,
} from "@/lib/query-result-cell-diff";

export type PinnedCellSnapshot = {
  readonly name: string;
  readonly value: string;
};

export type ComparableCellOption = {
  readonly id: string;
  readonly label: string;
  readonly name: string;
  readonly value: string;
};

export type CellInspectorToolbarProps = {
  stats: CellTextStats;
  hints: readonly CellStructuralHint[];
  hasFormattedJson: boolean;
  hasMinifiedJson: boolean;
  copyAllowed: boolean;
  truncated: boolean;
  canCopyValue: boolean;
  isTextMode: boolean;
  showLineNumbers: boolean;
  wordWrap: boolean;
  searchQuery: string;
  activeMatchCount: number;
  activeMatchIndex: number;
  pinnedCell: PinnedCellSnapshot | null;
  comparableCells?: readonly ComparableCellOption[];
  diffMode: boolean;
  onToggleLineNumbers: () => void;
  onToggleWordWrap: () => void;
  onPrevMatch: () => void;
  onNextMatch: () => void;
  onCopyPrettyJson: () => void;
  onCopyMinifiedJson: () => void;
  onPinCurrentCell: () => void;
  onSelectComparableCell?: (option: ComparableCellOption) => void;
  onToggleDiffMode: () => void;
  onClearPinnedCell: () => void;
};

const HINT_KEY_MAP: Record<CellStructuralHint, string> = {
  json_object: "cellHintJsonObject",
  json_array: "cellHintJsonArray",
  uuid: "cellHintUuid",
  iso8601: "cellHintIso8601",
};

export function CellInspectorToolbar({
  stats,
  hints,
  hasFormattedJson,
  hasMinifiedJson,
  copyAllowed,
  truncated,
  canCopyValue,
  isTextMode,
  showLineNumbers,
  wordWrap,
  searchQuery,
  activeMatchCount,
  activeMatchIndex,
  pinnedCell,
  comparableCells = [],
  diffMode,
  onToggleLineNumbers,
  onToggleWordWrap,
  onPrevMatch,
  onNextMatch,
  onCopyPrettyJson,
  onCopyMinifiedJson,
  onPinCurrentCell,
  onSelectComparableCell,
  onToggleDiffMode,
  onClearPinnedCell,
}: CellInspectorToolbarProps) {
  const t = useTranslations("queryWorkbench.result");
  const showJsonCopyButtons = hasFormattedJson || hasMinifiedJson;

  return (
    <div className="space-y-2" data-testid="cell-inspector-toolbar">
      {!copyAllowed ? (
        <div
          role="alert"
          data-testid="result-cell-disclosure-refusal"
          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{t("cellDisclosureRefusalBanner")}</span>
        </div>
      ) : null}

      {truncated ? (
        <div
          role="status"
          data-testid="result-cell-truncated-refusal"
          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{t("cellTruncatedRefusalBanner")}</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <div
          className="flex flex-wrap items-center gap-1.5"
          data-testid="result-cell-stats"
        >
          <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
            {t("cellStatsBytes", { bytes: stats.bytes.toLocaleString() })}
          </Badge>
          <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
            {t("cellStatsChars", { chars: stats.chars.toLocaleString() })}
          </Badge>
          <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
            {t("cellStatsLines", { lines: stats.lines.toLocaleString() })}
          </Badge>
          {hints.map((hint) => (
            <Badge
              key={hint}
              variant="secondary"
              data-testid={`result-cell-hint-${hint}`}
              className="text-[10px]"
            >
              {t(HINT_KEY_MAP[hint])}
            </Badge>
          ))}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1">
          {isTextMode && !diffMode ? (
            <>
              <Button
                type="button"
                size="sm"
                variant={showLineNumbers ? "secondary" : "ghost"}
                aria-pressed={showLineNumbers}
                data-testid="result-cell-toggle-line-numbers"
                className="h-7 px-2 text-xs"
                onClick={onToggleLineNumbers}
              >
                <Hash className="size-3" aria-hidden />
                {t("cellToggleLineNumbers")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={wordWrap ? "secondary" : "ghost"}
                aria-pressed={wordWrap}
                data-testid="result-cell-toggle-word-wrap"
                className="h-7 px-2 text-xs"
                onClick={onToggleWordWrap}
              >
                <WrapText className="size-3" aria-hidden />
                {t("cellToggleWordWrap")}
              </Button>
            </>
          ) : null}

          {isTextMode && !diffMode && searchQuery.length > 0 && activeMatchCount > 0 ? (
            <div className="inline-flex items-center gap-1">
              <span
                data-testid="result-cell-match-position"
                className="px-1 font-mono text-[11px] tabular-nums text-muted-foreground"
              >
                {t("cellSearchPosition", {
                  current: activeMatchIndex + 1,
                  total: activeMatchCount,
                })}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={t("cellSearchPrev")}
                data-testid="result-cell-match-prev"
                className="h-7 px-1.5"
                onClick={onPrevMatch}
              >
                <ArrowUp className="size-3" aria-hidden />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={t("cellSearchNext")}
                data-testid="result-cell-match-next"
                className="h-7 px-1.5"
                onClick={onNextMatch}
              >
                <ArrowDown className="size-3" aria-hidden />
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {showJsonCopyButtons ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canCopyValue || !hasFormattedJson}
              title={!canCopyValue ? t("copyNotAllowed") : undefined}
              data-testid="result-cell-copy-pretty"
              className="h-7 px-2 text-xs"
              onClick={onCopyPrettyJson}
            >
              <Copy className="mr-1 size-3" aria-hidden />
              {t("cellCopyPrettyJson")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canCopyValue || !hasMinifiedJson}
              title={!canCopyValue ? t("copyNotAllowed") : undefined}
              data-testid="result-cell-copy-minified"
              className="h-7 px-2 text-xs"
              onClick={onCopyMinifiedJson}
            >
              <Copy className="mr-1 size-3" aria-hidden />
              {t("cellCopyMinifiedJson")}
            </Button>
          </>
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
                ? t("cellTruncatedRefusalBanner")
                : undefined
          }
          data-testid="result-cell-pin-diff"
          className="h-7 px-2 text-xs"
          onClick={onPinCurrentCell}
        >
          <Pin className="mr-1 size-3" aria-hidden />
          {t("cellPinToDiff")}
        </Button>

        {canCopyValue && comparableCells.length > 0 && onSelectComparableCell ? (
          <select
            aria-label={t("cellCompareSelectLabel")}
            data-testid="result-cell-compare-select"
            value=""
            onChange={(e) => {
              const found = comparableCells.find((item) => item.id === e.target.value);
              if (found) onSelectComparableCell(found);
            }}
            className="h-7 max-w-52 truncate rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            <option value="">{t("cellCompareSelectPlaceholder")}</option>
            {comparableCells.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        ) : null}

        {pinnedCell ? (
          <>
            <Badge
              variant="outline"
              data-testid="result-cell-pinned-badge"
              className="text-[11px]"
            >
              {t("cellPinnedActive", { name: pinnedCell.name })}
            </Badge>
            <Button
              type="button"
              size="sm"
              variant={diffMode ? "secondary" : "outline"}
              disabled={!canCopyValue}
              data-testid="result-cell-compare-pinned"
              className="h-7 px-2 text-xs"
              onClick={onToggleDiffMode}
            >
              <GitCompareArrows className="mr-1 size-3" aria-hidden />
              {diffMode ? t("cellDiffBack") : t("cellCompareWithPinned")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-testid="result-cell-clear-pin"
              className="h-7 px-2 text-xs"
              onClick={onClearPinnedCell}
            >
              <PinOff className="mr-1 size-3" aria-hidden />
              {t("cellClearPin")}
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
