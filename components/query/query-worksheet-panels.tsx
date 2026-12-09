"use client";

import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useTranslations } from "use-intl";
import { ChevronDown, ChevronUp, Loader2, Lock, Play, SearchCode, TriangleAlert } from "lucide-react";
import type { EditorView } from "@codemirror/view";

import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { IconMorph } from "@/components/motion/icon-morph";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { ExplainPanel } from "@/components/query/query-explain-panel";
import {
  ExecuteResult,
  RelatedRecordsPanel,
  WorksheetBatchPanel,
  executeErrorCopyCode,
} from "@/components/query/query-result-table";
import { SqlCodeEditor } from "@/components/query/sql-code-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { buildQueryErrorContext } from "@/lib/agent-context";
import {
  parseMaxRowsDraft,
  QUERY_RESULT_PAGE_SIZES,
  type QueryEditorThemePreference,
} from "@/lib/query-editor-preferences";
import type { SchemaNamespace } from "@/lib/query-sql-completion";
import type { SchemaCatalog } from "@/lib/schema-catalog";
import {
  jumpToAdjacentSqlStatement,
  type SqlStatementPosition,
  type WorksheetRunScope,
} from "@/lib/sql-run-scope";
import { useWorksheetSchemaAdapter } from "@/lib/use-worksheet-schema-adapter";
import { cn } from "@/lib/utils";
import type {
  CancellationState,
  ExplainState,
  PreviewProvenance,
  RelatedRecordsState,
  Worksheet,
  WorksheetBatchResult,
} from "@/lib/worksheet-session";
import { QueryExecuteError, isRetryableControlledErrorCode } from "@/services/query-executions";
import type { QueryExecutePaginationResponse, QueryExecuteResponse } from "@/types/query-execution";
import type { QuerySavedStatementParameterDefinition } from "@/types/query-saved-statement";

export type EngineQuickSnippet = {
  id: string;
  labelKey: string;
  statement: string;
};

const ENGINE_QUICK_SNIPPETS: Readonly<Record<string, readonly EngineQuickSnippet[]>> = {
  redis: [
    {
      id: "redis-lrange",
      labelKey: "redis.lrange",
      statement: "LRANGE <key> 0 19",
    },
    {
      id: "redis-hgetall",
      labelKey: "redis.hgetall",
      statement: "HGETALL <key>",
    },
    {
      id: "redis-smembers",
      labelKey: "redis.smembers",
      statement: "SMEMBERS <key>",
    },
    {
      id: "redis-zrange",
      labelKey: "redis.zrange",
      statement: "ZRANGE <key> 0 19 WITHSCORES",
    },
    {
      id: "redis-slowlog",
      labelKey: "redis.slowlog",
      statement: "SLOWLOG GET 10",
    },
  ],
  clickhouse: [
    {
      id: "clickhouse-filter",
      labelKey: "clickhouse.filter",
      statement:
        "SELECT *\nFROM <table>\nWHERE <column> IN ('value_a', 'value_b')\n  AND <column> IS NOT NULL\nLIMIT 50",
    },
    {
      id: "clickhouse-aggregate",
      labelKey: "clickhouse.aggregate",
      statement:
        "SELECT\n  <group_col>,\n  count() AS row_count,\n  sum(<metric_col>) AS total_val,\n  avg(<metric_col>) AS avg_val,\n  min(<metric_col>) AS min_val,\n  max(<metric_col>) AS max_val,\n  uniqExact(<id_col>) AS unique_ids\nFROM <table>\nGROUP BY <group_col>\nLIMIT 50",
    },
  ],
  mongodb: [
    {
      id: "mongodb-aggregate",
      labelKey: "mongodb.aggregate",
      statement:
        'db.<collection>.aggregate([{"$match": {"<field>": {"$eq": "<value>"}}}, {"$group": {"_id": "$<group_field>", "count": {"$sum": 1}}}, {"$limit": 10}])',
    },
  ],
};

export function getEngineQuickSnippets(engine?: string): readonly EngineQuickSnippet[] {
  if (!engine) return [];
  return ENGINE_QUICK_SNIPPETS[engine.trim().toLowerCase()] ?? [];
}

export function WorksheetParameterInputs({
  worksheetId,
  parameters,
  parameterValues,
  fieldErrors,
  onParameterValueChange,
  t,
}: {
  worksheetId: string;
  parameters: readonly QuerySavedStatementParameterDefinition[];
  parameterValues: Record<string, string>;
  fieldErrors: Record<string, string>;
  onParameterValueChange: (name: string, value: string) => void;
  t: (key: string, values?: Record<string, string>) => string;
}) {
  if (parameters.length === 0) return null;

  function fieldErrorText(name: string): string | null {
    const code = fieldErrors[name];
    if (!code) return null;
    switch (code) {
      case "missing":
        return t("savedStatements.templateValueMissing");
      case "unknown":
        return t("savedStatements.templateValueUnknown");
      case "oversized":
        return t("savedStatements.templateValueOversized");
      default:
        return t("savedStatements.templateValueInvalid");
    }
  }

  return (
    <div className="border-b border-border bg-muted/20 p-3">
      <label className="mb-2 block font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {t("savedStatements.parametersLabel")}
      </label>
      <div className="space-y-2">
        {parameters.map((param) => {
          const errorText = fieldErrorText(param.name);
          const errorId = `param-error-${worksheetId}-${param.name}`;
          return (
            <div key={param.name} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <label
                  htmlFor={`param-value-${worksheetId}-${param.name}`}
                  className="w-32 shrink-0 truncate text-xs font-medium text-foreground"
                >
                  {param.name}
                  <span className="ml-1 text-muted-foreground">
                    ({t(`savedStatements.parameterType${param.type.charAt(0).toUpperCase()}${param.type.slice(1)}`)})
                  </span>
                </label>
                {param.type === "boolean" ? (
                  <select
                    id={`param-value-${worksheetId}-${param.name}`}
                    value={parameterValues[param.name] ?? ""}
                    onChange={(e) => onParameterValueChange(param.name, e.target.value)}
                    aria-label={t("savedStatements.parameterValueAriaLabel", { name: param.name })}
                    aria-invalid={errorText ? true : undefined}
                    aria-describedby={errorText ? errorId : undefined}
                    className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-xs ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">—</option>
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </select>
                ) : (
                  <Input
                    id={`param-value-${worksheetId}-${param.name}`}
                    type={param.type === "integer" || param.type === "decimal" ? "number" : "text"}
                    step={param.type === "integer" ? "1" : param.type === "decimal" ? "any" : undefined}
                    value={parameterValues[param.name] ?? ""}
                    onChange={(e) => onParameterValueChange(param.name, e.target.value)}
                    placeholder={param.type === "string" ? "" : param.type === "integer" ? "0" : "0.0"}
                    aria-label={t("savedStatements.parameterValueAriaLabel", { name: param.name })}
                    aria-invalid={errorText ? true : undefined}
                    aria-describedby={errorText ? errorId : undefined}
                    className="h-8 flex-1 text-xs"
                  />
                )}
              </div>
              {errorText ? (
                <p id={errorId} role="alert" className="pl-[8.5rem] text-xs text-rose-700 dark:text-rose-400">
                  {errorText}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ReadyWorksheet({
  worksheetId,
  statement,
  onStatementChange,
  parameters,
  parameterValues,
  onParameterValueChange,
  templateMode,
  templateFieldErrors,
  maxRows,
  onMaxRowsChange,
  onMaxRowsDraftValidityChange,
  runEnabled,
  isExecuting,
  onRun,
  onRunBatch,
  batch,
  onCancel,
  onRefreshCancellation,
  cancellation,
  explainEnabled,
  explainState,
  onExplain,
  onCloseExplain,
  onFormat,
  onEditorView,
  formatError,
  engine,
  clickHouseNamespace,
  themePreference,
  editorHeight,
  isResizingEditor = false,
  onEditorResizePointerDown,
  onEditorResizeHandleRef,
  onEditorResizeCommit,
  result,
  error,
  errorScope,
  isSqlInsertTarget,
  schemaStore,
  targetId,
  activeDatabase,
  completionDatabase,
  activeSchema,
  metadataError,
  onRetryMetadata,
  previewProvenance,
  relatedRecords,
  onRelatedRecordsNavigate,
  onCloseRelatedRecords,
  currentPage,
  resultPagination,
  pageSize,
  onNextPage,
  onPreviousPage,
  onPageSizeChange,
  exportEnabled,
}: {
  worksheetId: string;
  statement: string;
  onStatementChange: (value: string) => void;
  parameters: readonly QuerySavedStatementParameterDefinition[];
  parameterValues: Record<string, string>;
  onParameterValueChange: (name: string, value: string) => void;
  templateMode: boolean;
  templateFieldErrors: Record<string, string>;
  maxRows: number;
  onMaxRowsChange: (value: number) => void;
  onMaxRowsDraftValidityChange: (valid: boolean) => void;
  runEnabled: boolean;
  isExecuting: boolean;
  onRun: () => void;
  onRunBatch: () => Promise<boolean>;
  batch: WorksheetBatchResult | null;
  onCancel: () => void;
  onRefreshCancellation: () => void;
  cancellation: CancellationState;
  explainEnabled: boolean;
  explainState: ExplainState;
  onExplain: () => void;
  onCloseExplain: () => void;
  onFormat?: () => void;
  onEditorView?: (view: EditorView) => void;
  formatError: string | null;
  engine?: string;
  clickHouseNamespace?: SchemaNamespace;
  themePreference: QueryEditorThemePreference;
  editorHeight: number;
  isResizingEditor?: boolean;
  onEditorResizePointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onEditorResizeHandleRef: (node: HTMLButtonElement | null) => void;
  onEditorResizeCommit: (height: number) => void;
  result: QueryExecuteResponse | null;
  error: QueryExecuteError | null;
  errorScope: Worksheet["errorScope"];
  isSqlInsertTarget: boolean;
  schemaStore: SchemaCatalog;
  targetId: number;
  activeDatabase: string | null;
  completionDatabase: string | null;
  activeSchema: string | null;
  metadataError: boolean;
  onRetryMetadata: () => void;
  previewProvenance: PreviewProvenance | null;
  relatedRecords: RelatedRecordsState;
  onRelatedRecordsNavigate: (foreignKey: string, localValues: readonly string[]) => void;
  onCloseRelatedRecords: () => void;
  currentPage: number;
  resultPagination: QueryExecutePaginationResponse | null;
  pageSize: number;
  onNextPage: () => void;
  onPreviousPage: () => void;
  onPageSizeChange: (value: number) => void;
  exportEnabled: boolean;
}) {
  const t = useTranslations("queryWorkbench");
  const { namespace, columnFetcher } = useWorksheetSchemaAdapter(
    schemaStore,
    targetId,
    completionDatabase ?? undefined,
    activeSchema ?? undefined,
    engine === "postgresql",
  );

  // Ref for the Related records trigger button, used for focus restoration
  // when the RelatedRecordsPanel closes. Avoids global querySelector.
  const relatedRecordsTriggerRef = useRef<HTMLButtonElement>(null);
  const explainTriggerRef = useRef<HTMLButtonElement>(null);
  const runButtonRef = useRef<HTMLButtonElement>(null);
  const localEditorViewRef = useRef<EditorView | null>(null);
  const explainLoading = explainState.status === "loading";
  const explainButtonDisabled = !explainEnabled || isExecuting || explainLoading;

  // The input shows a raw draft so users can clear/retype freely; only valid
  // values are committed upward, so worksheet state never holds an invalid cap.
  // Render-time adjustment (not an effect) resyncs the draft when the
  // committed value or worksheet changes.
  const [maxRowsDraft, setMaxRowsDraft] = useState(() => String(maxRows));
  const [draftSource, setDraftSource] = useState({ worksheetId, maxRows });
  const [statementPosition, setStatementPosition] = useState<SqlStatementPosition | null>(null);
  if (draftSource.worksheetId !== worksheetId || draftSource.maxRows !== maxRows) {
    if (draftSource.worksheetId !== worksheetId) {
      setStatementPosition(null);
    }
    setDraftSource({ worksheetId, maxRows });
    setMaxRowsDraft(String(maxRows));
  }

  const draftResult = parseMaxRowsDraft(maxRowsDraft);
  const redis = engine === "redis";
  const mongo = engine === "mongodb";
  const quickSnippets = getEngineQuickSnippets(engine);
  const canRun = runEnabled && (redis || draftResult.valid);
  const statementLabel = t(redis ? "editor.redisCommandLabel" : "editor.statementLabel");
  const [runScope, setRunScope] = useState<WorksheetRunScope>("document");
  const [invalidBatch, setInvalidBatch] = useState<{ worksheetId: string; statement: string } | null>(null);
  const batchAvailable = (engine === "mysql" || engine === "postgresql" || engine === "tidb" || engine === "clickhouse") &&
    !templateMode && parameters.length === 0 && !previewProvenance;
  const batchSelectionHint = t(engine === "clickhouse" ? "batch.clickHouseSelectionHint" : "batch.selectionHint");
  // Template-bound runs ignore selection/cursor and send the draft as before,
  // so the Run description stays the unscoped one in that mode.
  const effectiveScope = templateMode ? "document" : runScope;
  const runScopeLabel = t(
    effectiveScope === "selection"
      ? "editor.runScopeSelection"
      : effectiveScope === "statement"
        ? "editor.runScopeStatement"
        : "editor.runScopeDocument",
  );

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border p-3">
        <Button
          ref={runButtonRef}
          type="button"
          size="sm"
          disabled={!canRun}
          aria-busy={isExecuting}
          onClick={onRun}
          title={runScopeLabel}
          aria-description={runScopeLabel}
        >
          <IconMorph
            active={isExecuting}
            className="size-3.5"
            idleIcon={<Play className="size-3.5" />}
            activeIcon={<Loader2 className="size-3.5 animate-spin" />}
          />
          {t("editor.runReady")}
        </Button>
        {batchAvailable && (
          <Button type="button" size="sm" variant="outline"
            disabled={!canRun || explainLoading || effectiveScope !== "selection"}
            title={batchSelectionHint}
            onClick={async () => {
              setInvalidBatch(null);
              if (!(await onRunBatch())) setInvalidBatch({ worksheetId, statement });
            }}>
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
        {!redis && <label className="ml-1 flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{t("editor.maxRowsLabel")}</span>
          <Input
            type="number"
            min={1}
            max={500}
            step={1}
            value={maxRowsDraft}
            onChange={(event) => {
              setMaxRowsDraft(event.target.value);
              const result = parseMaxRowsDraft(event.target.value);
              onMaxRowsDraftValidityChange(result.valid);
              if (result.valid) {
                onMaxRowsChange(result.value);
              }
            }}
            aria-label={t("editor.maxRowsLabel")}
            disabled={batch?.phase === "running"}
            aria-invalid={!draftResult.valid || undefined}
            aria-describedby={!draftResult.valid ? "max-rows-range-error" : undefined}
            className="h-8 w-20 tabular-nums"
          />
          {!draftResult.valid && (
            <p id="max-rows-range-error" role="alert" className="ch-arrival ml-1 text-xs text-rose-700 dark:text-rose-400">
              {t("editor.maxRowsRangeError")}
            </p>
          )}
        </label>}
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

      {cancellation.phase === "resolved" ? (
        <div
          role="status"
          data-testid="cancel-outcome"
          className="flex items-center gap-2 border-b border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
        >
          {cancellation.outcome.kind === "terminal" && cancellation.outcome.remoteState === "stopped"
            ? t("editor.cancelOutcomeStopped")
            : cancellation.outcome.kind === "terminal"
              ? t("editor.cancelOutcomeTerminal", { status: cancellation.outcome.status })
              : cancellation.outcome.kind === "running"
                ? t("editor.cancelOutcomeRunning")
                : t("editor.cancelOutcomeUnknown")}
          {cancellation.outcome.kind !== "terminal" ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onRefreshCancellation}
              data-testid="cancel-outcome-refresh"
            >
              {t("editor.cancelOutcomeRefresh")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {batchAvailable && invalidBatch?.worksheetId === worksheetId && invalidBatch.statement === statement && (
        <p role="alert" className="border-b border-border px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
          {batchSelectionHint}
        </p>
      )}
      <div className="border-b border-border bg-muted/20 p-3">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {statementLabel}
          </label>
          {!templateMode && quickSnippets.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={t("editor.quickSnippets.label")}
              data-testid="engine-quick-snippets"
            >
              <span className="text-[11px] text-muted-foreground">
                {t("editor.quickSnippets.label")}:
              </span>
              {quickSnippets.map((snippet) => {
                const snippetLabel = t(`editor.quickSnippets.${snippet.labelKey}`);
                return (
                  <button
                    key={snippet.id}
                    type="button"
                    disabled={isExecuting || explainLoading}
                    aria-label={t("editor.quickSnippets.insertAriaLabel", {
                      name: snippetLabel,
                    })}
                    title={snippet.statement}
                    onClick={() => onStatementChange(snippet.statement)}
                    className="ch-interactive rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                  >
                    {snippetLabel}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {metadataError ? (
          <div
            role="alert"
            data-testid="metadata-warning"
            className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <span>{t("editor.metadataWarning")}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRetryMetadata}
              aria-label={t("editor.metadataRetry")}
            >
              {t("editor.metadataRetry")}
            </Button>
          </div>
        ) : null}
        <SqlCodeEditor
          key={worksheetId}
          value={statement}
          onChange={onStatementChange}
          engine={engine}
          onRun={canRun ? onRun : undefined}
          onFormat={onFormat}
          onEditorView={(view) => {
            localEditorViewRef.current = view;
            onEditorView?.(view);
          }}
          ariaLabel={statementLabel}
          disabled={isExecuting || explainLoading}
          themePreference={themePreference}
          height={editorHeight}
          schemaNamespace={engine === "clickhouse" ? clickHouseNamespace : namespace}
          columnFetcher={engine === "clickhouse" ? undefined : columnFetcher}
          onRunScopeChange={setRunScope}
          onStatementPositionChange={setStatementPosition}
        />
        <button
          ref={onEditorResizeHandleRef}
          type="button"
          role="separator"
          aria-label={t("editor.resizeEditor")}
          aria-orientation="horizontal"
          aria-valuenow={editorHeight}
          aria-valuemin={180}
          aria-valuemax={640}
          aria-valuetext={`${editorHeight}px`}
          onKeyDown={(e) => {
            const STEP = 20;
            const MIN = 180;
            const MAX = 640;
            let nextHeight = editorHeight;
            if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
              e.preventDefault();
              nextHeight = Math.max(MIN, editorHeight - STEP);
            } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
              e.preventDefault();
              nextHeight = Math.min(MAX, editorHeight + STEP);
            } else if (e.key === "Home") {
              e.preventDefault();
              nextHeight = MIN;
            } else if (e.key === "End") {
              e.preventDefault();
              nextHeight = MAX;
            }
            if (nextHeight !== editorHeight) {
              onEditorResizeCommit(nextHeight);
            }
          }}
          onPointerDown={onEditorResizePointerDown}
          data-dragging={isResizingEditor ? "true" : undefined}
          className="group mt-2 flex h-3 w-full cursor-row-resize touch-none items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors duration-[var(--motion-micro)] hover:border-border hover:bg-primary/15 data-[dragging=true]:border-primary/40 data-[dragging=true]:bg-primary/20 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <span className="h-1 w-12 rounded-full bg-border transition-colors duration-[var(--motion-micro)] group-hover:bg-primary/60 group-data-[dragging=true]:bg-primary" aria-hidden />
        </button>
        {formatError && (
          <div role="alert" className="ch-arrival mt-2 rounded-lg border border-rose-500/40 bg-rose-500/5 p-3">
            <p className="text-sm text-rose-700 dark:text-rose-300">
              {formatError}
            </p>
          </div>
        )}
      </div>

      <WorksheetParameterInputs
        worksheetId={worksheetId}
        parameters={parameters}
        parameterValues={parameterValues}
        fieldErrors={templateFieldErrors}
        onParameterValueChange={onParameterValueChange}
        t={t}
      />
      {templateMode && (
        <div
          className="flex flex-wrap items-center gap-2 border-b border-border bg-emerald-500/5 px-3 py-2"
          role="status"
        >
          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {t("savedStatements.templateModeBanner")}
          </span>
          <span className="text-xs text-muted-foreground">
            {t("savedStatements.templateModeHint")}
          </span>
        </div>
      )}

      <div className="relative p-3">
        {isExecuting && (
          <div
            aria-hidden="true"
            className="ch-progress-indeterminate absolute inset-x-0 top-0 h-0.5 bg-primary/15"
          />
        )}
        <div className={cn("transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]", isExecuting && "opacity-65")}>
        {batch ? (
          <WorksheetBatchPanel key={batch.id} batch={batch} exportEnabled={exportEnabled} postgres={engine === "postgresql"} />
        ) : error ? (
          <ExecuteErrorPanel
            error={error}
            onRetry={onRun}
            engine={mongo ? "mongo" : redis ? "redis" : undefined}
            targetId={targetId}
            targetEngine={engine}
            isSqlInsertTarget={isSqlInsertTarget}
            database={errorScope ? errorScope.database : activeDatabase}
            schema={errorScope ? errorScope.schema : activeSchema}
            templateMode={templateMode}
          />
        ) : result ? (
          <>
            <ExecuteResult
              result={result}
              exportEnabled={exportEnabled}
              navigationCapability={
                previewProvenance && !isExecuting
                  ? {
                      sourceDatabase: previewProvenance.database,
                      sourceObject: previewProvenance.table,
                      foreignKeys: previewProvenance.foreignKeys,
                      foreignKeysTruncated: previewProvenance.foreignKeysTruncated,
                      onNavigate: (foreignKey, localValues) =>
                        onRelatedRecordsNavigate(foreignKey, localValues),
                    }
                  : undefined
              }
              relatedRecordsTriggerRef={relatedRecordsTriggerRef}
              onRelatedRecordsIneligible={onCloseRelatedRecords}
            />
            {resultPagination && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3" data-testid="result-paging">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={t("paging.previousPage")}
                  disabled={!draftResult.valid || isExecuting || currentPage <= 1 || !resultPagination.hasPreviousPage}
                  onClick={onPreviousPage}
                >
                  {t("paging.previousPage")}
                </Button>
                <span className="min-w-16 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
                  {t("paging.page", { page: currentPage })}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={t("paging.nextPage")}
                  disabled={!draftResult.valid || isExecuting || !resultPagination.hasNextPage}
                  onClick={onNextPage}
                >
                  {t("paging.nextPage")}
                </Button>
                <Select
                  value={String(pageSize)}
                  onValueChange={(value) => onPageSizeChange(Number(value))}
                  disabled={!draftResult.valid || isExecuting}
                >
                  <SelectTrigger size="sm" aria-label={t("paging.pageSize")} className="w-24 tabular-nums">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUERY_RESULT_PAGE_SIZES.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {relatedRecords.status !== "idle" && (
              <RelatedRecordsPanel
                state={relatedRecords}
                onClose={onCloseRelatedRecords}
                triggerRef={relatedRecordsTriggerRef}
              />
            )}
          </>
        ) : explainState.status === "idle" ? (
          <p className="text-sm text-muted-foreground">{t("result.notExecuted")}</p>
        ) : null}
        {explainState.status !== "idle" && (
          <ExplainPanel
            state={explainState}
            onClose={onCloseExplain}
            onRetry={onExplain}
            triggerRef={explainTriggerRef}
            fallbackFocusRef={runButtonRef}
            targetId={targetId}
            targetEngine={engine}
            isSqlInsertTarget={isSqlInsertTarget}
            database={activeDatabase}
            schema={activeSchema}
          />
        )}
        </div>
      </div>
    </div>
  );
}

export function ExecuteErrorPanel({
  error,
  onRetry,
  engine,
  targetId,
  targetEngine,
  isSqlInsertTarget,
  database,
  schema,
  templateMode,
}: {
  error: QueryExecuteError;
  onRetry: () => void;
  engine?: "redis" | "mongo";
  targetId: number;
  targetEngine?: string;
  isSqlInsertTarget: boolean;
  database: string | null;
  schema: string | null;
  templateMode?: boolean;
}) {
  const t = useTranslations("queryWorkbench");
  const copyCode = executeErrorCopyCode(error.code);
  const showRetry = isRetryableControlledErrorCode(error.code);
  const validationCopy =
    engine === "redis" ? "editor.redisValidationFailed" : engine === "mongo" ? "editor.mongoValidationFailed" : null;

  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-rose-500/40 bg-rose-500/5 p-3"
    >
      <p className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {validationCopy !== null && copyCode === "validation_failed" ? t(validationCopy) : t(`error.${copyCode}`)}
      </p>
      <div className="flex flex-wrap items-start gap-2">
        {showRetry ? (
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            {t("error.retry")}
          </Button>
        ) : null}
        <CopyAgentContextButton
          contextKey={`query_error:${targetId}:${targetEngine ?? ""}:${database ?? ""}:${schema ?? ""}:${error.code}:${templateMode ? "1" : "0"}`}
          buildEnvelope={() =>
            buildQueryErrorContext({
              targetId,
              engine: targetEngine,
              database,
              schema,
              errorCode: error.code,
              templateMode,
            })
          }
          data-testid="query-error-copy-agent-context"
        />
        <ByoaTriggerButton
          action="query_assist"
          localQueryBinding={isSqlInsertTarget ? { targetId, engine: targetEngine, database, schema } : undefined}
          buildEnvelope={() =>
            buildQueryErrorContext({
              targetId,
              engine: targetEngine,
              database,
              schema,
              errorCode: error.code,
              templateMode,
            })
          }
          data-testid="query-error-byoa-trigger"
        />
      </div>
    </div>
  );
}

export function LockedActionBar({ blockerLabelKey }: { blockerLabelKey: string }) {
  const t = useTranslations("queryWorkbench");

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
      <Badge variant="outline" className="gap-1.5 border-rose-500/30 text-rose-700 dark:text-rose-300">
        <Lock className="size-3" aria-hidden />
        {t(blockerLabelKey)}
      </Badge>
    </div>
  );
}

export function LockedResult() {
  const t = useTranslations("queryWorkbench");

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-sm font-medium text-foreground">{t("result.grid")}</span>
        <span className="text-xs text-muted-foreground">{t("result.notExecuted")}</span>
      </div>

      <div
        role="tabpanel"
        aria-label={t("result.lockTitle")}
        className="relative m-3 overflow-hidden rounded-lg border border-amber-500/40 bg-amber-500/5 p-5"
      >
        <div className="space-y-3">
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
            {t("result.lockTitle")}
          </p>
          <p className="text-sm text-muted-foreground">{t("result.lockDescription")}</p>
        </div>
      </div>
    </div>
  );
}
