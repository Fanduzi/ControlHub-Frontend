"use client";

import { lazy, Suspense, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslations } from "use-intl";
import type { EditorView } from "@codemirror/view";

import { ExplainPanel } from "@/components/query/query-explain-panel";
import {
  ExecuteResult,
  RelatedRecordsPanel,
  WorksheetBatchPanel,
  type DisclosureRevealTarget,
} from "@/components/query/query-result-table";
import type { ResultDiffContext } from "@/components/query/result-table/result-diff-dialog";
import { SqlCodeEditor } from "@/components/query/sql-code-editor";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MAX_QUERY_EDITOR_HEIGHT,
  MIN_QUERY_EDITOR_HEIGHT,
  parseMaxRowsDraft,
  QUERY_RESULT_PAGE_SIZES,
  type QueryEditorThemePreference,
} from "@/lib/query-editor-preferences";
import {
  normalizeExecuteResponse,
  type NormalizedExecuteResponse,
} from "@/lib/query-result-envelope";
import type { SchemaNamespace } from "@/lib/query-sql-completion";
import type { SchemaCatalog } from "@/lib/schema-catalog";
import type { SqlStatementPosition, WorksheetRunScope } from "@/lib/sql-run-scope";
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
import type { QueryExecuteError } from "@/services/query-executions";
import type { QueryExecutePaginationResponse, QueryExecuteResponse } from "@/types/query-execution";
import type { QuerySavedStatementParameterDefinition } from "@/types/query-saved-statement";
import type { RedisKeyObservation } from "./redis-workbench-helper";
import {
  getEngineQuickSnippets,
  type EngineQuickSnippet,
} from "./worksheet-panels/engine-quick-snippets";
import { WorksheetActionToolbar } from "./worksheet-panels/worksheet-action-toolbar";
import {
  ExecuteErrorPanel,
  LockedActionBar,
  LockedResult,
} from "./worksheet-panels/worksheet-feedback-panels";
import { WorksheetParameterInputs } from "./worksheet-panels/worksheet-parameter-inputs";

const RedisWorkbenchHelper = lazy(() =>
  import("./redis-workbench-helper").then((mod) => ({
    default: mod.RedisWorkbenchHelper,
  })),
);
const MongoWorkbenchHelper = lazy(() =>
  import("./mongo-workbench-helper").then((mod) => ({
    default: mod.MongoWorkbenchHelper,
  })),
);
const ClickHouseWorkbenchHelper = lazy(() =>
  import("./clickhouse-workbench-helper").then((mod) => ({
    default: mod.ClickHouseWorkbenchHelper,
  })),
);

function hasRedisStructuredShape(result: NormalizedExecuteResponse): boolean {
  const colNames = result.columns.map((c) => c.name.toLowerCase());
  if (colNames.includes("field") && colNames.includes("value")) return true;
  if (colNames.includes("index") && colNames.includes("value")) return true;
  if (colNames.includes("rank") && colNames.includes("member")) return true;
  if (colNames.length === 1 && colNames[0] === "member") return true;
  if (colNames.includes("duration_us") && colNames.includes("command_name")) {
    return false;
  }
  return colNames.includes("value");
}

export {
  ExecuteErrorPanel,
  getEngineQuickSnippets,
  LockedActionBar,
  LockedResult,
  WorksheetParameterInputs,
  type EngineQuickSnippet,
};

export function ReadyWorksheet({
  worksheetId,
  statement,
  executedStatement,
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
  onRequestExport,
  onEditorView,
  onEditorDocumentSync,
  formatError,
  engine,
  clickHouseNamespace,
  clickHouseGeneration,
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
  resultDiffContext,
  onRequestDisclosureReveal,
}: {
  worksheetId: string;
  statement: string;
  executedStatement?: string | null;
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
  onRequestExport?: () => void;
  onEditorView?: (view: EditorView | null) => void;
  onEditorDocumentSync?: (view: EditorView) => void;
  formatError: string | null;
  engine?: string;
  clickHouseNamespace?: SchemaNamespace;
  clickHouseGeneration?: string;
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
  resultDiffContext?: ResultDiffContext;
  onRequestDisclosureReveal?: (target: DisclosureRevealTarget) => void;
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
  const [helperScope, setHelperScope] = useState({ worksheetId, targetId, engine });
  const [redisStructuredView, setRedisStructuredView] = useState(false);
  const [mongoViewMode, setMongoViewMode] = useState<"table" | "tree">("table");
  // Lifted above the conditional `result &&` unmount boundary so observed Redis
  // TYPE/TTL snapshots survive the loading transition within the same worksheet
  // and target, without ever leaking across worksheets or targets.
  const redisObservationStoreRef = useRef<Map<string, RedisKeyObservation>>(
    new Map(),
  );
  const recordedRedisExecsRef = useRef<Set<string>>(new Set());
  if (
    helperScope.worksheetId !== worksheetId ||
    helperScope.targetId !== targetId ||
    helperScope.engine !== engine
  ) {
    setHelperScope({ worksheetId, targetId, engine });
    setRedisStructuredView(false);
    setMongoViewMode("table");
  }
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
  const clickhouse = engine === "clickhouse";
  const normalizedResultEnvelope = useMemo(
    () => (result ? normalizeExecuteResponse(result) : null),
    [result],
  );
  const safeResult = normalizedResultEnvelope?.ok
    ? normalizedResultEnvelope.response
    : null;
  const redisShowingStructured =
    redis &&
    redisStructuredView &&
    Boolean(safeResult && hasRedisStructuredShape(safeResult));
  const quickSnippets = getEngineQuickSnippets(engine);
  const canRun = runEnabled && (redis || draftResult.valid);
  const statementLabel = t(redis ? "editor.redisCommandLabel" : "editor.statementLabel");
  const [runScope, setRunScope] = useState<WorksheetRunScope>("document");
  const [invalidBatch, setInvalidBatch] = useState<{ worksheetId: string; statement: string } | null>(null);
  const batchAvailable =
    (engine === "mysql" || engine === "postgresql" || engine === "tidb" || engine === "clickhouse") &&
    !templateMode &&
    parameters.length === 0 &&
    !previewProvenance;
  const batchSelectionHint = t(
    engine === "clickhouse" ? "batch.clickHouseSelectionHint" : "batch.selectionHint",
  );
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
      <WorksheetActionToolbar
        runButtonRef={runButtonRef}
        explainTriggerRef={explainTriggerRef}
        localEditorViewRef={localEditorViewRef}
        canRun={canRun}
        isExecuting={isExecuting}
        runScopeLabel={runScopeLabel}
        onRun={onRun}
        batchAvailable={batchAvailable}
        batch={batch}
        explainLoading={explainLoading}
        effectiveScope={effectiveScope}
        batchSelectionHint={batchSelectionHint}
        onRunBatchClick={async () => {
          setInvalidBatch(null);
          if (!(await onRunBatch())) setInvalidBatch({ worksheetId, statement });
        }}
        explainEnabled={explainEnabled}
        explainState={explainState}
        explainButtonDisabled={explainButtonDisabled}
        onExplain={onExplain}
        onFormat={onFormat}
        onRequestExport={onRequestExport}
        templateMode={templateMode}
        statementPosition={statementPosition}
        engine={engine}
        redis={redis}
        maxRowsDraft={maxRowsDraft}
        draftResult={draftResult}
        onMaxRowsDraftChange={(rawValue, parsed) => {
          setMaxRowsDraft(rawValue);
          onMaxRowsDraftValidityChange(parsed.valid);
          if (parsed.valid) {
            onMaxRowsChange(parsed.value);
          }
        }}
        onCancel={onCancel}
        cancellation={cancellation}
        previewProvenance={previewProvenance}
        pgDatabaseUnselected={engine === "postgresql" && activeDatabase === null}
      />

      {cancellation.phase !== "idle" &&
      cancellation.reason === "duplicate_submission" ? (
        <div
          role="status"
          data-testid="duplicate-execution-notice"
          className="flex flex-wrap items-center gap-2 border-b border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-950 dark:text-amber-200"
        >
          <span>{t("error.execution_already_exists")}</span>
        </div>
      ) : null}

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

      {batchAvailable &&
        invalidBatch?.worksheetId === worksheetId &&
        invalidBatch.statement === statement && (
          <p role="alert" className="border-b border-border px-3 py-2 text-sm text-rose-800 dark:text-rose-300">
            {batchSelectionHint}
          </p>
        )}
      <div className="min-w-0 border-b border-border bg-muted/20 p-3">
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
        {!templateMode && redis ? (
          <Suspense fallback={null}>
            <div className="mb-2">
              <RedisWorkbenchHelper
                section="toolbar"
                statement={statement}
                onStatementChange={onStatementChange}
                disabled={isExecuting || explainLoading}
                targetId={targetId}
              />
            </div>
          </Suspense>
        ) : !templateMode && mongo ? (
          <Suspense fallback={null}>
            <div className="mb-2">
              <MongoWorkbenchHelper
                section="toolbar"
                statement={statement}
                onStatementChange={onStatementChange}
                disabled={isExecuting || explainLoading}
              />
            </div>
          </Suspense>
        ) : !templateMode && clickhouse ? (
          <Suspense fallback={null}>
            <div className="mb-2">
              <ClickHouseWorkbenchHelper
                section="toolbar"
                onStatementChange={onStatementChange}
                disabled={isExecuting || explainLoading}
              />
            </div>
          </Suspense>
        ) : null}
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
          onDocumentSync={onEditorDocumentSync}
          ariaLabel={statementLabel}
          disabled={isExecuting || explainLoading}
          themePreference={themePreference}
          height={editorHeight}
          schemaNamespace={engine === "clickhouse" ? clickHouseNamespace : namespace}
          columnFetcher={engine === "clickhouse" ? undefined : columnFetcher}
          completionScopeKey={JSON.stringify([
            targetId,
            engine ?? "",
            completionDatabase ?? "",
            engine === "postgresql" ? (activeSchema ?? "") : "",
            engine === "clickhouse" ? (clickHouseGeneration ?? "") : "",
          ])}
          businessNotePrefix={t("editor.completionBusinessNotePrefix")}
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
          aria-valuemin={MIN_QUERY_EDITOR_HEIGHT}
          aria-valuemax={MAX_QUERY_EDITOR_HEIGHT}
          aria-valuetext={`${editorHeight}px`}
          onKeyDown={(e) => {
            const STEP = 20;
            const MIN = MIN_QUERY_EDITOR_HEIGHT;
            const MAX = MAX_QUERY_EDITOR_HEIGHT;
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
          <span
            className="h-1 w-12 rounded-full bg-border transition-colors duration-[var(--motion-micro)] group-hover:bg-primary/60 group-data-[dragging=true]:bg-primary"
            aria-hidden
          />
        </button>
        {formatError && (
          <div role="alert" className="ch-arrival mt-2 rounded-lg border border-rose-500/40 bg-rose-500/5 p-3">
            <p className="text-sm text-rose-800 dark:text-rose-300">{formatError}</p>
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
          <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
            {t("savedStatements.templateModeBanner")}
          </span>
          <span className="text-xs text-muted-foreground">
            {t("savedStatements.templateModeHint")}
          </span>
        </div>
      )}

      <div className="relative min-w-0 p-3">
        {isExecuting && (
          <div
            aria-hidden="true"
            className="ch-progress-indeterminate absolute inset-x-0 top-0 h-0.5 bg-primary/15"
          />
        )}
        <div
          className={cn(
            "min-w-0 transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
            isExecuting && "opacity-65",
          )}
        >
          {batch ? (
            <WorksheetBatchPanel
              key={batch.id}
              batch={batch}
              exportEnabled={exportEnabled}
              postgres={engine === "postgresql"}
              onRequestDisclosureReveal={onRequestDisclosureReveal}
            />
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
              statement={executedStatement ?? statement}
              onRequestDisclosureReveal={onRequestDisclosureReveal}
            />
          ) : result && normalizedResultEnvelope && !normalizedResultEnvelope.ok ? (
            <div
              role="alert"
              data-testid="result-envelope-error"
              className="rounded-lg border border-rose-500/40 bg-rose-500/5 p-3"
            >
              <p className="flex items-center gap-2 text-sm font-semibold text-rose-800 dark:text-rose-300">
                <TriangleAlert className="size-4 shrink-0" aria-hidden />
                {t("error.internal_error")}
              </p>
              <p className="text-sm text-muted-foreground">
                <span className="font-medium">{t("error.detailLabel")}: </span>
                {normalizedResultEnvelope.error}
              </p>
            </div>
          ) : safeResult ? (
            <>
              {redis ? (
                <Suspense fallback={null}>
                  <div className="mb-2">
                    <RedisWorkbenchHelper
                      section="result"
                      worksheetId={worksheetId}
                      statement={statement}
                      executedStatement={executedStatement ?? null}
                      onStatementChange={onStatementChange}
                      result={safeResult}
                      targetId={targetId}
                      observationStore={redisObservationStoreRef.current}
                      recordedExecutions={recordedRedisExecsRef.current}
                      structuredViewOpen={redisShowingStructured}
                      onStructuredViewOpenChange={setRedisStructuredView}
                    />
                  </div>
                </Suspense>
              ) : mongo ? (
                <Suspense fallback={null}>
                  <div className="mb-2">
                    <MongoWorkbenchHelper
                      section="result"
                      statement={statement}
                      onStatementChange={onStatementChange}
                      result={safeResult}
                      viewMode={mongoViewMode}
                      onViewModeChange={setMongoViewMode}
                    />
                  </div>
                </Suspense>
              ) : clickhouse ? (
                <Suspense fallback={null}>
                  <div className="mb-2">
                    <ClickHouseWorkbenchHelper
                      section="profile"
                      onStatementChange={onStatementChange}
                      result={safeResult}
                      resultPagination={resultPagination ?? safeResult.pagination ?? null}
                      clickHouseGeneration={clickHouseGeneration}
                    />
                  </div>
                </Suspense>
              ) : null}
              {!redisShowingStructured && !(mongo && mongoViewMode === "tree") ? (
                <ExecuteResult
                  result={safeResult}
                  exportEnabled={exportEnabled}
                  resultDiffContext={resultDiffContext}
                  onRequestDisclosureReveal={onRequestDisclosureReveal}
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
              ) : null}
              {resultPagination && (
                <div
                  className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3"
                  data-testid="result-paging"
                  data-pagination-controls="true"
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={t("paging.previousPage")}
                    disabled={
                      !draftResult.valid ||
                      isExecuting ||
                      currentPage <= 1 ||
                      !resultPagination.hasPreviousPage
                    }
                    onClick={onPreviousPage}
                  >
                    {t("paging.previousPage")}
                  </Button>
                  <span
                    className="min-w-16 text-center text-xs tabular-nums text-muted-foreground"
                    aria-live="polite"
                  >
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
                    <SelectTrigger
                      size="sm"
                      aria-label={t("paging.pageSize")}
                      className="w-24 tabular-nums"
                    >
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
