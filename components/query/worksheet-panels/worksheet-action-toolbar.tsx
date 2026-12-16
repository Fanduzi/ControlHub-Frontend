"use client";

import type { RefObject } from "react";
import { useTranslations } from "use-intl";
import { ChevronDown, ChevronUp, Download, Loader2, Play, SearchCode } from "lucide-react";
import type { EditorView } from "@codemirror/view";

import { IconMorph } from "@/components/motion/icon-morph";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseMaxRowsDraft, type MaxRowsDraftResult } from "@/lib/query-editor-preferences";
import {
  jumpToAdjacentSqlStatement,
  type SqlStatementPosition,
} from "@/lib/sql-run-scope";
import { cn } from "@/lib/utils";
import type {
  CancellationState,
  ExplainState,
  PreviewProvenance,
  WorksheetBatchResult,
} from "@/lib/worksheet-session";

export function WorksheetActionToolbar({
  runButtonRef,
  explainTriggerRef,
  localEditorViewRef,
  canRun,
  isExecuting,
  runScopeLabel,
  onRun,
  batchAvailable,
  batch,
  explainLoading,
  effectiveScope,
  batchSelectionHint,
  onRunBatchClick,
  explainEnabled,
  explainState,
  explainButtonDisabled,
  onExplain,
  onFormat,
  onRequestExport,
  templateMode,
  statementPosition,
  engine,
  redis,
  maxRowsDraft,
  draftResult,
  onMaxRowsDraftChange,
  onCancel,
  cancellation,
  previewProvenance,
  pgDatabaseUnselected = false,
}: {
  runButtonRef: RefObject<HTMLButtonElement | null>;
  explainTriggerRef: RefObject<HTMLButtonElement | null>;
  localEditorViewRef: RefObject<EditorView | null>;
  canRun: boolean;
  isExecuting: boolean;
  runScopeLabel: string;
  onRun: () => void;
  batchAvailable: boolean;
  batch: WorksheetBatchResult | null;
  explainLoading: boolean;
  effectiveScope: string;
  batchSelectionHint: string;
  onRunBatchClick: () => Promise<void>;
  explainEnabled: boolean;
  explainState: ExplainState;
  explainButtonDisabled: boolean;
  onExplain: () => void;
  onFormat?: () => void;
  onRequestExport?: () => void;
  templateMode: boolean;
  statementPosition: SqlStatementPosition | null;
  engine?: string;
  redis: boolean;
  maxRowsDraft: string;
  draftResult: MaxRowsDraftResult;
  onMaxRowsDraftChange: (rawValue: string, parsed: MaxRowsDraftResult) => void;
  onCancel: () => void;
  cancellation: CancellationState;
  previewProvenance: PreviewProvenance | null;
  pgDatabaseUnselected?: boolean;
}) {
  const t = useTranslations("queryWorkbench");
  const runTooltip = pgDatabaseUnselected
    ? t("editor.selectPgDatabaseHint")
    : runScopeLabel;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 border-b border-border px-3 py-1.5">
      <span
        className="inline-flex items-center gap-1.5"
        title={pgDatabaseUnselected ? runTooltip : undefined}
      >
        <Button
          ref={runButtonRef}
          type="button"
          size="sm"
          disabled={!canRun}
          aria-busy={isExecuting}
          onClick={onRun}
          title={runTooltip}
          aria-description={runTooltip}
        >
          <IconMorph
            active={isExecuting}
            className="size-3.5"
            idleIcon={<Play className="size-3.5" />}
            activeIcon={<Loader2 className="size-3.5 animate-spin" />}
          />
          {t("editor.runReady")}
        </Button>
        {pgDatabaseUnselected && !isExecuting ? (
          <span
            data-testid="pg-select-db-hint"
            className="text-xs font-medium text-amber-700 dark:text-amber-300"
          >
            {t("editor.selectPgDatabaseHint")}
          </span>
        ) : null}
      </span>
      {batchAvailable && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!canRun || explainLoading || effectiveScope !== "selection"}
          title={batchSelectionHint}
          onClick={() => void onRunBatchClick()}
        >
          {t("batch.run")}
        </Button>
      )}
      {explainEnabled || explainState.status !== "idle" ? (
        <Button
          ref={explainTriggerRef}
          type="button"
          size="sm"
          variant="outline"
          disabled={explainButtonDisabled}
          aria-busy={explainLoading}
          onClick={onExplain}
          aria-label={t("explain.trigger")}
          data-testid="explain-trigger"
        >
          <IconMorph
            active={explainLoading}
            className="size-3.5"
            idleIcon={<SearchCode className="size-3.5" />}
            activeIcon={<Loader2 className="size-3.5 animate-spin" />}
          />
          <StablePendingLabel
            pending={explainLoading}
            showSpinner={false}
            idle={t("explain.trigger")}
            pendingLabel={t("explain.loading")}
          />
        </Button>
      ) : null}
      {onFormat && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onFormat}
          disabled={isExecuting || explainLoading}
        >
          {t("editor.format")}
        </Button>
      )}
      {onRequestExport && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onRequestExport}
          disabled={isExecuting || explainLoading}
          data-testid="request-data-export"
        >
          <Download className="size-3.5" aria-hidden />
          {t("editor.requestExport")}
        </Button>
      )}
      {!templateMode && statementPosition !== null && statementPosition.total >= 2 && (
        <div
          className="inline-flex items-center gap-1"
          role="group"
          aria-label={t("editor.statementNavigation")}
        >
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label={t("editor.previousStatement")}
            title={t("editor.previousStatement")}
            disabled={isExecuting || explainLoading || statementPosition.index <= 1}
            onClick={() => {
              const view = localEditorViewRef.current;
              if (view?.dom.isConnected) {
                jumpToAdjacentSqlStatement(view, engine, "previous");
              }
            }}
          >
            <ChevronUp className="size-3.5" aria-hidden />
          </Button>
          <span
            data-testid="sql-statement-counter"
            aria-live="polite"
            className="px-1 text-xs tabular-nums text-muted-foreground"
          >
            {t("editor.statementCounter", {
              current: statementPosition.index,
              total: statementPosition.total,
            })}
          </span>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label={t("editor.nextStatement")}
            title={t("editor.nextStatement")}
            disabled={
              isExecuting ||
              explainLoading ||
              statementPosition.index >= statementPosition.total
            }
            onClick={() => {
              const view = localEditorViewRef.current;
              if (view?.dom.isConnected) {
                jumpToAdjacentSqlStatement(view, engine, "next");
              }
            }}
          >
            <ChevronDown className="size-3.5" aria-hidden />
          </Button>
        </div>
      )}
      {!redis && (
        <label className="ml-1 flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{t("editor.maxRowsLabel")}</span>
          <Input
            type="number"
            min={1}
            max={500}
            step={1}
            value={maxRowsDraft}
            onChange={(event) => {
              const parsed = parseMaxRowsDraft(event.target.value);
              onMaxRowsDraftChange(event.target.value, parsed);
            }}
            aria-label={t("editor.maxRowsLabel")}
            disabled={batch?.phase === "running"}
            aria-invalid={!draftResult.valid || undefined}
            aria-describedby={!draftResult.valid ? "max-rows-range-error" : undefined}
            className="h-7 w-20 tabular-nums"
          />
          {!draftResult.valid && (
            <p id="max-rows-range-error" role="alert" className="ch-arrival ml-1 text-xs text-rose-800 dark:text-rose-300">
              {t("editor.maxRowsRangeError")}
            </p>
          )}
        </label>
      )}
      <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
        <div className="inline-flex min-h-7 items-center justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onCancel}
            disabled={!isExecuting || cancellation.phase !== "idle"}
            aria-hidden={!isExecuting || undefined}
            tabIndex={isExecuting ? undefined : -1}
            data-testid={isExecuting ? "cancel-execution" : undefined}
            className={cn(
              !isExecuting && "invisible pointer-events-none opacity-0",
            )}
          >
            <StablePendingLabel
              pending={isExecuting && cancellation.phase === "requested"}
              idle={t("editor.cancel")}
              pendingLabel={t("editor.cancelling")}
            />
          </Button>
        </div>
        <span className="inline-flex items-center text-xs text-muted-foreground">
          <StablePendingLabel
            pending={isExecuting}
            showSpinner={false}
            idle={t("editor.ready")}
            pendingLabel={
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-primary animate-pulse motion-reduce:animate-none"
                />
                {t("editor.running")}
              </span>
            }
          />
        </span>
      </div>
      <span data-testid="provenance-state" data-has-provenance={!!previewProvenance} className="sr-only" />
    </div>
  );
}
