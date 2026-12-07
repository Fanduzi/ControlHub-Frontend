"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Download, FileUp, Loader2, Lock } from "lucide-react";
import type { EditorView } from "@codemirror/view";

import { useByoaCopilotActions } from "@/components/byoa/byoa-copilot-provider";
import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { PersonalQueryHistory } from "@/components/query/personal-query-history";
import { QueryGovernancePanel } from "@/components/query/query-governance-panel";
import { QueryHistoryPanel } from "@/components/query/query-history-panel";
import { QueryObjectQuickNavigator } from "@/components/query/query-object-quick-navigator";
import { downloadTextFile } from "@/components/query/query-result-table";
import { QuerySavedStatements } from "@/components/query/query-saved-statements";
import { LockedActionBar, LockedResult, ReadyWorksheet } from "@/components/query/query-worksheet-panels";
import { RedisKeySearch } from "@/components/query/redis-key-search";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { buildQueryErrorContext } from "@/lib/agent-context";
import {
  clampEditorHeight,
  DEFAULT_QUERY_EDITOR_HEIGHT,
  getMaxRows,
  getPageSize,
  normalizeEditorTheme,
  normalizeMaxRows,
  parseStoredEditorHeight,
  QUERY_EDITOR_HEIGHT_STORAGE_KEY,
  QUERY_RESULT_PAGE_SIZES,
  setMaxRows as persistMaxRows,
  setPageSize as persistPageSize,
} from "@/lib/query-editor-preferences";
import { insertIdentifierAtSelection, objectIdentifier } from "@/lib/query-identifiers";
import {
  COMPLETION_PAGE_SIZE,
  useSchemaCatalogVersion,
  type SchemaCatalog,
} from "@/lib/schema-catalog";
import { resolveWorksheetRunScope } from "@/lib/sql-run-scope";
import type { ClickHouseWorksheetCatalog } from "@/lib/use-clickhouse-worksheet-catalog";
import { cn } from "@/lib/utils";
import {
  DEFAULT_STATEMENT,
  INITIAL_WORKSHEET_ID,
  MAX_WORKSHEETS,
  WorksheetSession,
  useWorksheetSessionVersion,
  type Worksheet,
} from "@/lib/worksheet-session";
import {
  canDownloadWorksheetSql,
  normalizeWorkspaceWorksheetsForPersistence,
  readWorksheetSqlFile,
  type SqlFileError,
} from "@/lib/worksheet-sql-file";
import { ApiError } from "@/services/api-client";
import { QueryExecuteError, getQueryExecutionStatement, isAbortError } from "@/services/query-executions";
import { getQueryWorkspace, putQueryWorkspace } from "@/services/query-workspace";
import type {
  PersonalExecutionSummary,
  QueryExecutionFilter,
  QueryExecutionHistoryExecution,
  QueryExecutionRecord,
  QueryExecutionStatus,
  TablePreviewRequest,
} from "@/types/query-execution";
import type { QuerySavedStatementRecord } from "@/types/query-saved-statement";
import type { ObjectSummary } from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";
import type { QueryWorkspaceWorksheet } from "@/types/query-workspace";

type SqlFileNotice = SqlFileError | "context" | "capacity" | "opened" | "downloadUnavailable";

function focusHistoryPanel(panel: HTMLElement) {
  (panel.querySelector<HTMLElement>("[data-history-focus-target]") ?? panel).focus();
}

function isOrdinarySqlDraft(worksheet: Worksheet): boolean {
  return worksheet.templateStatementId === null && worksheet.parameters.length === 0 && worksheet.previewProvenance === null;
}

function sqlFileScope(worksheet: Worksheet): string {
  const { id, targetResourceId, activeDatabase, activeSchema } = worksheet;
  return JSON.stringify([id, targetResourceId, activeDatabase, activeSchema]);
}

function serializeWorkspaceWorksheets(worksheets: readonly QueryWorkspaceWorksheet[]): string {
  // Match the server's U+FFFD round-trip byte-for-byte, or every save looks foreign.
  return JSON.stringify(normalizeWorkspaceWorksheetsForPersistence(worksheets));
}

type QueryEditorShellProps = {
  aiExecutionId?: string;
  clickHouseCatalog?: ClickHouseWorksheetCatalog;
  targets: QueryTarget[];
  activeTarget: QueryTarget;
  catalogLocation?: (Pick<ObjectSummary, "database" | "schema"> & { targetId: number }) | null;
  onCatalogOpened?: (opened: boolean) => void;
  targetSelectionVersion: number;
  /** The pin came from an explicit ?targetId= deep link — hydrate must honor it over restore order. */
  explicitActiveTarget?: boolean;
  onActiveTargetChange: (resourceId: number) => void;
  onActiveDatabaseChange?: (database: string | null) => void;
  schemaStore: SchemaCatalog;
  pendingPreviewEvent?: { id: number; request: TablePreviewRequest } | null;
  onPreviewConsumed?: () => void;
  /** Opens the connection drawer so the user can pick a runnable target. */
  onChooseTarget?: () => void;
  /** Object-tree insert-name requests routed through the workbench. */
  pendingInsertEvent?: { id: number; object: ObjectSummary } | null;
  onInsertConsumed?: () => void;
};

type WorksheetTab = "worksheet" | "history" | "savedStatements";

const WORKSHEET_TABS: { id: WorksheetTab; labelKey: string }[] = [
  { id: "worksheet", labelKey: "editor.worksheetTab" },
  { id: "history", labelKey: "editor.historyTab" },
  { id: "savedStatements", labelKey: "editor.savedSheetsTab" },
];

const HISTORY_STATUS_OPTIONS: readonly QueryExecutionStatus[] = [
  "success",
  "rejected",
  "failed",
  "timeout",
  "cancelled",
];

export function QueryEditorShell({ aiExecutionId, clickHouseCatalog, targets, activeTarget, catalogLocation, onCatalogOpened, targetSelectionVersion, explicitActiveTarget = false, onActiveTargetChange, onActiveDatabaseChange, schemaStore, pendingPreviewEvent, onPreviewConsumed, onChooseTarget, pendingInsertEvent, onInsertConsumed }: QueryEditorShellProps) {
  const t = useTranslations("queryWorkbench");
  const { resolvedTheme, theme } = useTheme();
  const [activeTab, setActiveTab] = useState<WorksheetTab>("worksheet");
  const [mongoPagedWorksheet, setMongoPagedWorksheet] = useState<Pick<Worksheet, "id" | "targetResourceId"> | null>(null);
  const [renamingWorksheetId, setRenamingWorksheetId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [editorHeight, setEditorHeight] = useState(DEFAULT_QUERY_EDITOR_HEIGHT);
  const [isResizingEditor, setIsResizingEditor] = useState(false);
  const [metadataRetryKey, setMetadataRetryKey] = useState(0);
  const catalogVersion = useSchemaCatalogVersion(schemaStore);
  const [retargetDialog, setRetargetDialog] = useState<{
    open: boolean;
    worksheetId: string;
    newTargetId: number;
  } | null>(null);
  const [latchedRetargetDialog, clearLatchedRetargetDialog] = useLatchedValue(
    retargetDialog,
    Boolean(retargetDialog?.open),
  );
  const [closeConfirmDialog, setCloseConfirmDialog] = useState<{
    open: boolean;
    worksheetId: string;
  } | null>(null);

  const targetsById = useMemo(
    () => new Map(targets.map((t) => [t.resourceId, t])),
    [targets],
  );
  const targetsByIdRef = useRef(targetsById);
  useEffect(() => {
    targetsByIdRef.current = targetsById;
  }, [targetsById]);
  const pagingTargetsRef = useRef(new Set<number>());
  const generationByTargetRef = useRef(new Map<number, string | undefined>());
  const engineByTargetRef = useRef(new Map([[activeTarget.resourceId, activeTarget.connectionContext.engine]]));
  const tRef = useRef(t);
  tRef.current = t;
  const [session] = useState(
    () =>
      new WorksheetSession({
        initialTargetId: activeTarget.resourceId,
        clickHousePagingFor: (targetId) => pagingTargetsRef.current.has(targetId),
        generationFor: (targetId) => generationByTargetRef.current.get(targetId),
        engineFor: (targetId) => engineByTargetRef.current.get(targetId),
        defaultSchemaFor: (targetId, database) => targetsByIdRef.current.get(targetId)?.connections?.find(
          (row) => row.database === database,
        )?.defaultSchema ?? null,
        worksheetName: (index) => tRef.current("editor.worksheetName", { index }),
        previewName: (table) => tRef.current("editor.previewName", { table }),
      }),
  );
  useWorksheetSessionVersion(session);
  const worksheets = session.list;
  const activeWorksheetId = session.activeId;

  const focusActiveTabAfterCloseRef = useRef(false);
  useEffect(() => {
    if (!focusActiveTabAfterCloseRef.current) return;
    focusActiveTabAfterCloseRef.current = false;
    document.getElementById(`ws-tab-${session.activeId}`)?.focus();
  });
  const activeWorksheet = session.active;
  const [workspaceVersion, setWorkspaceVersion] = useState<number | null>(null);
  const [workspaceProblem, setWorkspaceProblem] = useState<"load" | "save" | null>(null);
  const [workspaceConflict, setWorkspaceConflict] = useState(false);
  // Copilot drafts must never land in pre-hydration state a later GET would discard.
  const workspaceHydrated = workspaceVersion !== null || workspaceProblem === "load";
  const workspaceHydratedRef = useRef(workspaceHydrated);
  workspaceHydratedRef.current = workspaceHydrated;
  const [worksheetLimitReached, setWorksheetLimitReached] = useState(false);
  const [sqlFileNotice, setSqlFileNotice] = useState<{ kind: SqlFileNotice; scope: string } | null>(null);
  const [isReadingSqlFile, setIsReadingSqlFile] = useState(false);
  const sqlFileInputRef = useRef<HTMLInputElement>(null);
  const sqlFileRequestRef = useRef<{ scope: string; invalidated: boolean; reading: boolean; review?: PersonalExecutionSummary } | null>(null);
  useEffect(() => session.subscribe(() => {
    const request = sqlFileRequestRef.current;
    const scope = sqlFileScope(session.active);
    if (request && request.scope !== scope) request.invalidated = true;
    setSqlFileNotice((notice) => notice?.scope === scope ? notice : null);
  }), [session]);
  const [historyRestoreError, setHistoryRestoreError] = useState<string | null>(null);
  const [isRestoringHistoryStatement, setIsRestoringHistoryStatement] = useState(false);
  const savedWorkspaceSignatureRef = useRef<string | null>(null);
  const workspaceSaveInFlightRef = useRef(false);
  const queuedWorkspaceSaveRef = useRef<{
    signature: string;
    worksheets: readonly QueryWorkspaceWorksheet[];
  } | null>(null);
  const localWorkspaceChangedRef = useRef(false);
  const activeTargetRef = useRef(activeTarget);
  activeTargetRef.current = activeTarget;
  const activeWorksheetRef = useRef(session.active);
  activeWorksheetRef.current = session.active;
  // Whether THIS mount was a deep link is fixed at mount time: the URL's
  // targetId param later flips on user-driven target switches (router.replace
  // re-renders the server page), which must not re-arm deep-link hydration.
  const explicitActiveTargetRef = useRef(explicitActiveTarget);
  const workspaceWorksheets = session.persistedSnapshot();
  const workspaceWorksheetsRef = useRef(workspaceWorksheets);
  workspaceWorksheetsRef.current = workspaceWorksheets;
  const workspaceSignature = serializeWorkspaceWorksheets(workspaceWorksheets);
  // Authoritative workspace version: the server only ever increases the OCC
  // version, so a late GET response or a stale debounce closure must never move
  // it backwards — a regressed version is how self-inflicted 409s happen.
  const workspaceVersionRef = useRef<number | null>(null);
  // Only the newest load may publish its snapshot: an older GET settling late
  // would clear a conflict raised by a newer Retry and let autosave overwrite it.
  const loadWorkspaceSeqRef = useRef(0);
  const latestWorkspaceSignatureRef = useRef(workspaceSignature);
  latestWorkspaceSignatureRef.current = workspaceSignature;
  const applyWorkspaceVersion = useCallback((version: number | null) => {
    if (version === null) {
      workspaceVersionRef.current = null;
      setWorkspaceVersion(null);
      return;
    }
    const next = Math.max(workspaceVersionRef.current ?? 0, version);
    workspaceVersionRef.current = next;
    setWorkspaceVersion(next);
  }, []);

  const { registerQueryInsertHandler } = useByoaCopilotActions();

  const loadWorkspace = useCallback(async (replaceEmpty = false) => {
    const loadSeq = ++loadWorkspaceSeqRef.current;
    try {
      const workspace = await getQueryWorkspace();
      if (!persistAliveRef.current || loadSeq !== loadWorkspaceSeqRef.current) return;
      if (!replaceEmpty && workspace.worksheets.length > 0 && localWorkspaceChangedRef.current) {
        applyWorkspaceVersion(workspace.version);
        setWorkspaceProblem(null);
        setWorkspaceConflict(true);
        return;
      }
      if (workspace.worksheets.length > 0 || replaceEmpty) {
        session.hydrate(
          workspace.worksheets,
          activeTargetRef.current.resourceId,
          explicitActiveTargetRef.current,
        );
        savedWorkspaceSignatureRef.current = serializeWorkspaceWorksheets(session.persistedSnapshot());
        // No restored worksheet binds the deep-linked target: open a fresh one
        // so the explicit pin survives instead of snapping to items[0]'s target.
        if (
          explicitActiveTargetRef.current &&
          session.active.targetResourceId !== activeTargetRef.current.resourceId
        ) {
          session.add(activeTargetRef.current.resourceId);
        }
      } else {
        savedWorkspaceSignatureRef.current = serializeWorkspaceWorksheets(workspace.worksheets);
      }
      applyWorkspaceVersion(workspace.version);
      setWorkspaceProblem(null);
      setWorkspaceConflict(false);
      localWorkspaceChangedRef.current = false;
    } catch {
      if (!persistAliveRef.current || loadSeq !== loadWorkspaceSeqRef.current) return;
      setWorkspaceProblem("load");
    }
  }, [session, applyWorkspaceVersion]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const persistAliveRef = useRef(true);
  const persistAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    persistAliveRef.current = true;
    const controller = new AbortController();
    persistAbortRef.current = controller;
    return () => {
      persistAliveRef.current = false;
      queuedWorkspaceSaveRef.current = null;
      // Do not abort an in-flight save: the request may already have committed
      // server-side, and dropping the response desyncs the OCC version. Let it
      // settle; persistAliveRef already suppresses state writes on the dead
      // component, and a committed snapshot is the user's own work.
      persistAbortRef.current = null;
      workspaceSaveInFlightRef.current = false;
    };
  }, []);

  // Unmount/logout: release every request the session still owns — in-flight
  // executions, navigation attempts, and pending cancellation probes.
  useEffect(() => () => {
    loadWorkspaceSeqRef.current += 1;
    session.dispose();
  }, [session]);

  // A failed persist may still have committed server-side (a dropped response
  // does not roll back the write), and a stale-version 409 tells us the server
  // moved ahead. Re-read the authoritative workspace and reconcile: adopt the
  // server version when our attempted snapshot (or the current local one) is
  // what the server already stores; let the signature effect resend with a
  // fresh version when the server still holds our last save; only surface the
  // conflict UX when the server content is genuinely foreign.
  const reconcileWorkspaceSaveFailure = useCallback(
    async (attemptedSignature: string) => {
      try {
        const workspace = await getQueryWorkspace();
        if (!persistAliveRef.current) return;
        const serverSignature = serializeWorkspaceWorksheets(workspace.worksheets);
        if (
          serverSignature === attemptedSignature ||
          serverSignature === latestWorkspaceSignatureRef.current ||
          serverSignature === savedWorkspaceSignatureRef.current
        ) {
          applyWorkspaceVersion(workspace.version);
          savedWorkspaceSignatureRef.current = serverSignature;
          setWorkspaceProblem(null);
          return;
        }
        // Foreign server content: keep our version stale so any already-
        // scheduled send still 409s instead of overwriting another writer.
        setWorkspaceConflict(true);
      } catch {
        if (persistAliveRef.current) setWorkspaceProblem("save");
      }
    },
    [applyWorkspaceVersion],
  );

  const saveWorkspace = useCallback(function persistWorkspace(
    signature: string,
    snapshot: readonly QueryWorkspaceWorksheet[],
  ): void {
    if (!persistAliveRef.current) return;
    const version = workspaceVersionRef.current;
    if (version === null) return;
    if (workspaceSaveInFlightRef.current) {
      queuedWorkspaceSaveRef.current = { signature, worksheets: snapshot };
      return;
    }

    workspaceSaveInFlightRef.current = true;
    void putQueryWorkspace(version, snapshot, persistAbortRef.current?.signal).then(
      (workspace) => {
        // The backend re-reads the workspace after committing, so this response
        // can carry another tab's newer snapshot. Never adopt its OCC version
        // then: a later save against it would overwrite that writer.
        const serverSignature = serializeWorkspaceWorksheets(workspace.worksheets);
        if (serverSignature !== signature) {
          queuedWorkspaceSaveRef.current = null;
          workspaceSaveInFlightRef.current = false;
          if (!persistAliveRef.current) return;
          setWorkspaceConflict(true);
          setWorkspaceProblem(null);
          return;
        }
        if (!persistAliveRef.current) {
          workspaceSaveInFlightRef.current = false;
          queuedWorkspaceSaveRef.current = null;
          return;
        }
        savedWorkspaceSignatureRef.current = signature;
        applyWorkspaceVersion(workspace.version);
        setWorkspaceProblem(null);

        const queued = queuedWorkspaceSaveRef.current;
        queuedWorkspaceSaveRef.current = null;
        workspaceSaveInFlightRef.current = false;
        if (queued && queued.signature !== signature) {
          persistWorkspace(queued.signature, queued.worksheets);
        }
      },
      (error: unknown) => {
        queuedWorkspaceSaveRef.current = null;
        workspaceSaveInFlightRef.current = false;
        if (!persistAliveRef.current) return;
        // A re-read can only help when the outcome is genuinely unknown (a
        // dropped response or a 409). An aborted save was deliberately torn
        // down, and a 401 means the session is gone: the reconcile GET would
        // be a second unauthenticated request failing identically, which the
        // logout race surfaces as a stray 401 before navigation finishes.
        if (isAbortError(error)) return;
        if (
          (error instanceof ApiError || error instanceof QueryExecuteError) &&
          error.status === 401
        ) {
          return;
        }
        void reconcileWorkspaceSaveFailure(signature);
      },
    );
  }, [applyWorkspaceVersion, reconcileWorkspaceSaveFailure]);

  useEffect(() => {
    if (
      workspaceVersion === null ||
      workspaceProblem !== null ||
      workspaceConflict ||
      savedWorkspaceSignatureRef.current === workspaceSignature
    ) return;

    const timer = window.setTimeout(() => {
      saveWorkspace(workspaceSignature, workspaceWorksheetsRef.current);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [saveWorkspace, workspaceConflict, workspaceProblem, workspaceSignature, workspaceVersion]);
  const activeMaxRowsDraftValidityRef = useRef({
    worksheetId: INITIAL_WORKSHEET_ID,
    valid: true,
  });
  const editorViewRef = useRef<EditorView | null>(null);
  const editorHeightRef = useRef(editorHeight);
  useEffect(() => {
    editorHeightRef.current = editorHeight;
  }, [editorHeight]);

  useEffect(() => {
    activeMaxRowsDraftValidityRef.current = {
      worksheetId: activeWorksheetId,
      valid: true,
    };
  }, [activeWorksheetId]);

  useEffect(() => {
    pagingTargetsRef.current = new Set(targets.filter(t => t.availableActions.clickHousePaging).map(t => t.resourceId));
    generationByTargetRef.current = new Map(targets.map(t => [t.resourceId, t.clickHouseGeneration]));
    engineByTargetRef.current = new Map(
      targets.map((t) => [t.resourceId, t.connectionContext.engine]),
    );
  }, [targets]);

  // Derive execution permissions from the worksheet's own target, not the
  // parent's activeTarget. This prevents a race where switching worksheets
  // briefly uses the wrong target's availableActions.
  const worksheetTarget = targetsById.get(activeWorksheet.targetResourceId) ?? null;
  const actions = worksheetTarget?.availableActions;
  const canExecute = actions?.run === true;
  const worksheetEngine = worksheetTarget?.connectionContext.engine;
  const showSqlFilePicker = worksheetEngine === "mysql" || worksheetEngine === "postgresql" ||
    worksheetEngine === "tidb" || worksheetEngine === "clickhouse";
  const canOpenSqlFile = showSqlFilePicker && workspaceVersion !== null && !workspaceProblem && !workspaceConflict;
  const sqlFileAllowedRef = useRef(canOpenSqlFile);
  sqlFileAllowedRef.current = canOpenSqlFile;
  const sqlFileHintId = useId();
  const isRedisTarget = worksheetTarget?.capability.editorMode === "redis";
  const canPageMongo = worksheetTarget?.availableActions.mongoPaging === true;
  if (mongoPagedWorksheet?.id === activeWorksheet.id &&
      (mongoPagedWorksheet.targetResourceId !== activeWorksheet.targetResourceId || !canPageMongo)) {
    setMongoPagedWorksheet(null);
  }
  const mongoPagingEnabled = canPageMongo && mongoPagedWorksheet?.id === activeWorksheet.id &&
    mongoPagedWorksheet.targetResourceId === activeWorksheet.targetResourceId;
  const isSqlInsertTarget = worksheetTarget?.capability.queryKind === "sql";
  const isNativeCommandTarget = isRedisTarget || worksheetTarget?.capability.editorMode === "mongo";
  const worksheetTabs = isNativeCommandTarget ? WORKSHEET_TABS.filter((tab) => tab.id !== "savedStatements") : WORKSHEET_TABS;
  const displayedTab = isNativeCommandTarget && activeTab === "savedStatements" ? "worksheet" : activeTab;
  // Saving the visible draft is independent of server availability and result export.
  const showSqlDraftDownload = showSqlFilePicker && displayedTab === "worksheet" && isOrdinarySqlDraft(activeWorksheet);

  function activeMaxRowsDraftIsValid(): boolean {
    if (isRedisTarget) return true;
    const tracked = activeMaxRowsDraftValidityRef.current;
    return tracked.worksheetId !== activeWorksheetId || tracked.valid;
  }

  const activateWorksheet = useCallback((worksheetId: string) => {
    session.activate(worksheetId);
  }, [session]);

  function editActiveStatement(statement: string) {
    localWorkspaceChangedRef.current = true;
    session.editStatement(statement);
  }

  function loadSavedStatement(item: QuerySavedStatementRecord) {
    if (item.targetResourceId !== session.active.targetResourceId) return;
    localWorkspaceChangedRef.current = true;
    session.loadSavedStatement(item);
    if (worksheetTarget?.connectionContext.engine === "clickhouse") setActiveTab("worksheet");
  }

  function showSqlFileNotice(kind: SqlFileNotice) {
    setSqlFileNotice({ kind, scope: sqlFileScope(session.active) });
  }

  function downloadSqlDraft() {
    const worksheet = session.active;
    const view = editorViewRef.current;
    if (!showSqlDraftDownload || worksheet.id !== activeWorksheetId || !isOrdinarySqlDraft(worksheet)) return;
    const text = view?.dom.isConnected ? view.state.doc.toString() : null;
    if (text === null || text !== worksheet.statement || !canDownloadWorksheetSql(text)) {
      showSqlFileNotice("downloadUnavailable");
      return;
    }
    try {
      downloadTextFile(text, "worksheet.sql", "text/plain;charset=utf-8");
    } catch {
      showSqlFileNotice("downloadUnavailable");
    }
  }

  function canImportReview(record: PersonalExecutionSummary) {
    if (!canOpenSqlFile || !canExecute || isReadingSqlFile || record.status !== "success" ||
        record.targetId !== session.active.targetResourceId || record.engine !== worksheetEngine) return false;
    return record.engine !== "postgresql" || Boolean(record.schema && worksheetTarget?.connections?.some(
      (connection) => connection.database === record.database && connection.enabled && connection.runtime === "secret_resolved",
    ));
  }

  function chooseSqlFile(review?: PersonalExecutionSummary) {
    if (!canOpenSqlFile || sqlFileRequestRef.current?.reading || (review && !canImportReview(review))) return;
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    sqlFileRequestRef.current = { scope: sqlFileScope(session.active), invalidated: false, reading: false, review };
    setSqlFileNotice(null);
    sqlFileInputRef.current?.click();
  }

  async function openSqlFile(file: File) {
    const request = sqlFileRequestRef.current;
    if (!request || request.reading) return;
    const source = session.active;
    const scopeUnchanged = () => sqlFileAllowedRef.current && !request.invalidated && request.scope === sqlFileScope(session.active);
    if (!scopeUnchanged()) {
      sqlFileRequestRef.current = null;
      showSqlFileNotice("context");
      return;
    }
    request.reading = true;
    setIsReadingSqlFile(true);
    const result = await readWorksheetSqlFile(file);
    if (!persistAliveRef.current) return;
    sqlFileRequestRef.current = null;
    setIsReadingSqlFile(false);
    if (!scopeUnchanged()) {
      showSqlFileNotice("context");
      return;
    }
    if ("error" in result) {
      showSqlFileNotice(result.error);
      return;
    }
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    const pg = request.review?.engine === "postgresql" ? request.review : undefined;
    if (pg && !targetsByIdRef.current.get(source.targetResourceId)?.connections?.some(
      (row) => row.database === pg.database && row.enabled && row.runtime === "secret_resolved",
    )) {
      showSqlFileNotice("context");
      return;
    }
    if (!session.restoreDraft({ targetId: source.targetResourceId, statement: result.statement,
      activeDatabase: pg?.database ?? source.activeDatabase, activeSchema: pg?.schema ?? source.activeSchema }, { enforceWorkspaceBudget: true })) {
      showSqlFileNotice("capacity");
      return;
    }
    localWorkspaceChangedRef.current = true;
    setActiveTab("worksheet");
    showSqlFileNotice("opened");
  }

  function addWorksheet() {
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    localWorkspaceChangedRef.current = true;
    // The active worksheet's target is authoritative: the provider's selected
    // target can still be mid-sync when a palette command fires.
    session.add(session.active.targetResourceId);
  }

  function executeRetarget(worksheetId: string, newTargetId: number) {
    localWorkspaceChangedRef.current = true;
    session.retarget(worksheetId, newTargetId);
    setRetargetDialog(null);
  }

  function closeWorksheet(id: string) {
    if (worksheets.length <= 1) return;
    const worksheet = worksheets.find((ws) => ws.id === id);
    if (!worksheet) return;
    const editorMode = targetsById.get(worksheet.targetResourceId)?.capability.editorMode;
    const nativeCommand = editorMode === "redis" || editorMode === "mongo";
    if (worksheet.statement.trim() !== (nativeCommand ? "" : DEFAULT_STATEMENT) || worksheet.isDirty) {
      setCloseConfirmDialog({ open: true, worksheetId: id });
    } else {
      executeCloseWorksheet(id);
    }
  }

  function executeCloseWorksheet(id: string) {
    localWorkspaceChangedRef.current = true;
    session.close(id);
    setCloseConfirmDialog(null);
    setRenamingWorksheetId((current) => (current === id ? null : current));
    focusActiveTabAfterCloseRef.current = true;
  }

  function renameWorksheet(id: string, newName: string) {
    localWorkspaceChangedRef.current = true;
    session.rename(id, newName);
    setRenamingWorksheetId(null);
  }

  function startRename(id: string, currentName: string) {
    setRenamingWorksheetId(id);
    setRenameValue(currentName);
  }

  useEffect(() => {
    return registerQueryInsertHandler(({ sql, targetId, engine, database, schema }) => {
      if (!workspaceHydratedRef.current) return { ok: false, reason: "unavailable" };
      const source = session.active;
      const target = targetsByIdRef.current.get(source.targetResourceId);
      if (target?.capability.queryKind !== "sql") return { ok: false, reason: "unavailable" };
      const targetEngine = target.connectionContext.engine;
      const bindingDb = database?.trim() || null;
      const bindingSchema = schema?.trim() || null;
      const sourceDb = source.activeDatabase?.trim() || null;
      if (targetId !== source.targetResourceId || (engine != null && engine !== targetEngine)) {
        return { ok: false, reason: "target_mismatch" };
      }
      if (bindingDb !== null && sourceDb !== null && bindingDb !== sourceDb) {
        return { ok: false, reason: "target_mismatch" };
      }
      if (targetEngine === "postgresql") {
        const expectedSchema = (source.activeSchema ?? target.connections?.find(
          (row) => row.database === source.activeDatabase,
        )?.defaultSchema)?.trim() || null;
        if (bindingDb !== sourceDb || bindingSchema !== expectedSchema) {
          return { ok: false, reason: "target_mismatch" };
        }
      }
      if (session.list.length >= MAX_WORKSHEETS) {
        setWorksheetLimitReached(true);
        return { ok: false, reason: "limit" };
      }
      const restored = session.restoreDraft(
        {
          targetId,
          statement: sql,
          activeDatabase: targetEngine === "clickhouse" ? source.activeDatabase : (database || source.activeDatabase),
          activeSchema: targetEngine === "postgresql" ? (schema || source.activeSchema) : null,
        },
        { enforceWorkspaceBudget: true },
      );
      if (!restored) return { ok: false, reason: "capacity" };
      localWorkspaceChangedRef.current = true;
      setActiveTab("worksheet");
      return { ok: true };
    }, { sqlSupported: isSqlInsertTarget && workspaceHydrated });
  }, [registerQueryInsertHandler, session, isSqlInsertTarget, workspaceHydrated]);

  const refreshHistory = useCallback(async (worksheetId?: string, requestedFilters?: QueryExecutionFilter) => {
    const worksheet = session.list.find((ws) => ws.id === (worksheetId ?? session.activeId));
    if (!worksheet) return;
    const target = targetsByIdRef.current.get(worksheet.targetResourceId);
    if (!target?.availableActions.run) return;
    await session.refreshHistory(worksheet.id, requestedFilters);
  }, [session]);

  const loadMoreHistory = useCallback(async (worksheetId?: string) => {
    const worksheet = session.list.find((ws) => ws.id === (worksheetId ?? session.activeId));
    if (!worksheet) return;
    const target = targetsByIdRef.current.get(worksheet.targetResourceId);
    if (!target?.availableActions.run) return;
    await session.loadMoreHistory(worksheet.id);
  }, [session]);

  function applyFilters(filters: QueryExecutionFilter) {
    session.applyFilters(filters);
  }

  function clearFilters() {
    session.applyFilters({});
  }

  function openHistoryDetail(record: QueryExecutionRecord) {
    // Claim occupancy rows have no persisted id — they are non-interactive.
    if (record.kind !== "execution") return;
    session.openHistoryDetail(record.id);
  }

  function closeHistoryDetail() {
    setHistoryRestoreError(null);
    session.closeHistoryDetail();
  }

  async function restoreHistoryStatement(record: QueryExecutionRecord) {
    if (record.kind !== "execution" || !record.canRestore || isRestoringHistoryStatement) return;
    const sourceWorksheet = session.active;
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    setHistoryRestoreError(null);
    setIsRestoringHistoryStatement(true);
    try {
      const response = await getQueryExecutionStatement(
        record.targetResourceId,
        record.id,
      );
      if (
        !persistAliveRef.current ||
        session.active.targetResourceId !== sourceWorksheet.targetResourceId
      ) {
        return;
      }
      if (session.list.length >= MAX_WORKSHEETS) {
        setWorksheetLimitReached(true);
        return;
      }
      localWorkspaceChangedRef.current = true;
      const restored = session.restoreDraft({
        targetId: sourceWorksheet.targetResourceId,
        statement: response.statement,
        activeDatabase: record.database || sourceWorksheet.activeDatabase,
        activeSchema: record.schema || sourceWorksheet.activeSchema,
      });
      if (!restored) {
        setWorksheetLimitReached(true);
        return;
      }
      setActiveTab("worksheet");
    } catch (error) {
      if (!persistAliveRef.current) return;
      setHistoryRestoreError(
        error instanceof QueryExecuteError ? error.code : "internal_error",
      );
    } finally {
      if (persistAliveRef.current) {
        setIsRestoringHistoryStatement(false);
      }
    }
  }

  function selectWorksheetTab(tab: WorksheetTab) {
    setActiveTab(tab);
    if (tab !== "history") return;
    const worksheet = session.active;
    const target = targetsByIdRef.current.get(worksheet.targetResourceId);
    if (!target?.availableActions.run) return;
    if (worksheet.history.replaceStatus === "idle" || worksheet.history.replaceStatus === "error") {
      void refreshHistory(worksheet.id);
    }
  }

  const lastSeenVersionRef = useRef(targetSelectionVersion);

  // Palette commands act on the active worksheet only; the palette never runs SQL.
  const pendingEditorFocusRef = useRef(false);
  const historyPanelRef = useRef<HTMLDivElement>(null);
  const [historyFocusRequest, setHistoryFocusRequest] = useState(0);
  const worksheetCommandRef = useRef<(command: "new" | "history") => void>(() => undefined);
  useEffect(() => {
    worksheetCommandRef.current = (command) => {
      if (command === "new") {
        const before = session.list.length;
        addWorksheet();
        // A new draft belongs on the worksheet surface even when the history
        // tab is showing; otherwise the command appears to do nothing.
        setActiveTab("worksheet");
        if (before < MAX_WORKSHEETS) pendingEditorFocusRef.current = true;
        return;
      }
      selectWorksheetTab("history");
      setHistoryFocusRequest((request) => request + 1);
    };
  });
  useEffect(() => {
    function handleCommand(event: Event) {
      const command = (event as CustomEvent<{ command?: string }>).detail?.command;
      if (command === "new" || command === "history") worksheetCommandRef.current(command);
    }
    window.addEventListener("query-worksheet-command", handleCommand);
    return () => window.removeEventListener("query-worksheet-command", handleCommand);
  }, []);
  // A fresh worksheet mounts its own editor after this render, so focus then.
  useEffect(() => {
    if (!pendingEditorFocusRef.current) return;
    pendingEditorFocusRef.current = false;
    // The editor view ref still points at the previous worksheet here, so focus
    // the committed DOM node. Radix restores palette focus from a zero-delay
    // timer scheduled during unmount; registering ours afterwards keeps order.
    const timer = setTimeout(() => {
      document.querySelector<HTMLElement>("#worksheet-content .cm-content")?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [activeWorksheetId]);
  useEffect(() => {
    if (!historyFocusRequest) return;
    const surface = historyPanelRef.current ?? document.getElementById("section-tab-history");
    if (!surface) return;
    // Let the command dialog finish restoring focus before handing it to History.
    const timer = setTimeout(() => focusHistoryPanel(surface), 0);
    return () => clearTimeout(timer);
  }, [historyFocusRequest]);
  useEffect(() => {
    const panel = historyPanelRef.current;
    // While loading, the panel holds focus. A user who has moved away keeps it.
    if (panel && document.activeElement === panel) focusHistoryPanel(panel);
  }, [activeWorksheet.history.replaceStatus]);

  useEffect(() => {
    if (targetSelectionVersion === lastSeenVersionRef.current) {
      return;
    }
    lastSeenVersionRef.current = targetSelectionVersion;
    if (session.active.targetResourceId === activeTarget.resourceId) return;
    const canActivateBound = session.list.some((ws) => ws.targetResourceId === activeTarget.resourceId);
    if (!canActivateBound && session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    localWorkspaceChangedRef.current = true;
    if (!session.openForTarget(activeTarget.resourceId)) setWorksheetLimitReached(true);
  }, [targetSelectionVersion, activeTarget.resourceId, session]);

  const openedCatalogLocation = useRef<typeof catalogLocation>(null);
  useEffect(() => {
    if (!catalogLocation) {
      openedCatalogLocation.current = null;
      return;
    }
    if (openedCatalogLocation.current !== null) return;
    openedCatalogLocation.current = catalogLocation;
    const worksheet = session.add(catalogLocation.targetId);
    if (!worksheet) {
      setWorksheetLimitReached(true);
      onCatalogOpened?.(false);
      return;
    }
    localWorkspaceChangedRef.current = true;
    if (catalogLocation.schema) {
      session.selectConnection(worksheet.id, catalogLocation.database);
      session.selectSchema(worksheet.id, catalogLocation.schema);
    } else {
      session.setActiveDatabase(catalogLocation.database);
    }
    setActiveTab("worksheet");
    onActiveTargetChange(catalogLocation.targetId);
    onCatalogOpened?.(true);
  }, [catalogLocation, onActiveTargetChange, onCatalogOpened, session]);

  const lastPreviewIdRef = useRef(0);
  useEffect(() => {
    if (!pendingPreviewEvent || pendingPreviewEvent.id === lastPreviewIdRef.current) {
      return;
    }
    lastPreviewIdRef.current = pendingPreviewEvent.id;
    onPreviewConsumed?.();
    const { request } = pendingPreviewEvent;
    if (request.targetId !== activeTarget.resourceId) {
      return;
    }
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    localWorkspaceChangedRef.current = true;
    session.openPreview({
      targetId: request.targetId,
      database: request.database,
      ...(request.schema !== undefined ? { schema: request.schema } : {}),
      table: request.table,
      foreignKeys: request.foreignKeys,
      foreignKeysTruncated: request.foreignKeysTruncated,
    });
  }, [pendingPreviewEvent, onPreviewConsumed, activeTarget.resourceId, session]);

  useEffect(() => {
    if (activeWorksheet.targetResourceId !== activeTarget.resourceId) {
      onActiveTargetChange(activeWorksheet.targetResourceId);
    }
  }, [activeWorksheet.targetResourceId, activeTarget.resourceId, onActiveTargetChange]);

  const applyDefaultToNullWorksheets = useCallback((targetId: number, defaultDb: string | null): void => {
    session.applyDefaultDatabase(targetId, defaultDb);
  }, [session]);

  const completionTargetId = activeWorksheet.targetResourceId;
  const completionDatabase = activeWorksheet.activeDatabase;
  const isPostgresTarget =
    worksheetTarget?.connectionContext.engine === "postgresql";
  const pgConnections = useMemo(
    () => (isPostgresTarget ? (worksheetTarget?.connections ?? []) : []),
    [isPostgresTarget, worksheetTarget?.connections],
  );
  const activeConnection = useMemo(
    () => pgConnections.find((row) => row.database === activeWorksheet.activeDatabase) ?? null,
    [pgConnections, activeWorksheet.activeDatabase],
  );
  // Resolved schema: explicit pin, otherwise the connection's default schema.
  const resolvedSchema =
    activeWorksheet.activeSchema ?? activeConnection?.defaultSchema ?? null;

  const lastInsertIdRef = useRef(0);
  useEffect(() => {
    if (!pendingInsertEvent || pendingInsertEvent.id === lastInsertIdRef.current) {
      return;
    }
    lastInsertIdRef.current = pendingInsertEvent.id;
    onInsertConsumed?.();
    const view = editorViewRef.current;
    if (!view) return;
    const { database, name, schema } = pendingInsertEvent.object;
    const text = objectIdentifier({
      database,
      name,
      activeDatabase: activeWorksheet.activeDatabase,
      schema,
      activeSchema: resolvedSchema,
      dialect: isPostgresTarget ? "postgresql" : "mysql",
    });
    insertIdentifierAtSelection(view, text);
  }, [
    pendingInsertEvent,
    onInsertConsumed,
    activeWorksheet.activeDatabase,
    resolvedSchema,
    isPostgresTarget,
  ]);
  const activeSchemaListing =
    isPostgresTarget && activeWorksheet.activeDatabase
      ? schemaStore.getSchemas(activeWorksheet.targetResourceId, activeWorksheet.activeDatabase)
      : { items: [], pageInfo: null, status: "idle" as const };
  const databaseListing = schemaStore.getDatabases(completionTargetId, COMPLETION_PAGE_SIZE);
  const objectListing = completionDatabase
    ? schemaStore.getObjects(
        completionTargetId,
        completionDatabase,
        COMPLETION_PAGE_SIZE,
        "",
        isPostgresTarget ? (resolvedSchema ?? "") : "",
      )
    : { items: [], pageInfo: null, status: "idle" as const };
  const metadataError =
    (!isPostgresTarget && databaseListing.status === "error") ||
    objectListing.status === "error" ||
    (isPostgresTarget && activeWorksheet.activeDatabase !== null && activeSchemaListing.status === "error");

  useEffect(() => {
    const targetId = activeWorksheet.targetResourceId;
    if (!worksheetTarget?.availableActions.run || worksheetTarget.capability.queryKind !== "sql" || worksheetTarget.connectionContext.engine === "clickhouse") return;
    if (isPostgresTarget) {
      // Composite targets enumerate connections from the target row; schemas
      // load lazily once a connection is selected.
      if (activeWorksheet.activeDatabase) {
        const listing = schemaStore.getSchemas(targetId, activeWorksheet.activeDatabase);
        if (listing.status === "idle" || listing.status === "error") {
          const controller = new AbortController();
          void schemaStore.ensureSchemas(targetId, activeWorksheet.activeDatabase, {
            signal: controller.signal,
          });
          return () => controller.abort();
        }
      }
      return;
    }
    const controller = new AbortController();
    const databases = schemaStore.getDatabases(targetId, COMPLETION_PAGE_SIZE);
    if (databases.status === "idle" || databases.status === "error") {
      void schemaStore.ensureDatabases(targetId, {
        page: 1,
        pageSize: COMPLETION_PAGE_SIZE,
        replace: true,
        signal: controller.signal,
      });
    }
    return () => controller.abort();
  }, [
    activeWorksheet.activeDatabase,
    activeWorksheet.targetResourceId,
    isPostgresTarget,
    metadataRetryKey,
    schemaStore,
    worksheetTarget?.capability.queryKind,
    worksheetTarget?.connectionContext.engine,
    worksheetTarget?.availableActions.run,
  ]);

  // Restored/persisted PostgreSQL context is revalidated against the live
  // connection enumeration: a vanished or disabled connection stops the
  // worksheet's context instead of silently falling back.
  useEffect(() => {
    if (!isPostgresTarget || pgConnections.length === 0) return;
    session.reconcileConnection(
      activeWorksheet.id,
      pgConnections.map((row) => row.database),
    );
  }, [activeWorksheet.id, isPostgresTarget, pgConnections, session]);

  useEffect(() => {
    if (isPostgresTarget) return;
    const targetId = activeWorksheet.targetResourceId;
    const defaultDb = schemaStore.getDefaultDatabase(targetId);
    if (activeWorksheet.activeDatabase === null && defaultDb) {
      applyDefaultToNullWorksheets(targetId, defaultDb);
    }
  }, [
    activeWorksheet.activeDatabase,
    activeWorksheet.targetResourceId,
    applyDefaultToNullWorksheets,
    catalogVersion,
    isPostgresTarget,
    schemaStore,
  ]);

  const effectiveCompletionDatabase = isNativeCommandTarget || worksheetTarget?.connectionContext.engine === "clickhouse" ? null : isPostgresTarget
    ? activeWorksheet.activeDatabase
    : activeWorksheet.activeDatabase ?? schemaStore.getDefaultDatabase(activeWorksheet.targetResourceId);

  useEffect(() => {
    const targetId = activeWorksheet.targetResourceId;
    if (!worksheetTarget?.availableActions.run || !effectiveCompletionDatabase) return;
    const controller = new AbortController();
    const objects = schemaStore.getObjects(
      targetId,
      effectiveCompletionDatabase,
      COMPLETION_PAGE_SIZE,
      "",
      isPostgresTarget ? (resolvedSchema ?? "") : "",
    );
    if (objects.status === "idle" || objects.status === "error") {
      void schemaStore.ensureObjects(targetId, effectiveCompletionDatabase, {
        page: 1,
        pageSize: COMPLETION_PAGE_SIZE,
        replace: true,
        ...(isPostgresTarget && resolvedSchema ? { schema: resolvedSchema } : {}),
        signal: controller.signal,
      });
    }
    return () => controller.abort();
  }, [
    activeWorksheet.targetResourceId,
    effectiveCompletionDatabase,
    isPostgresTarget,
    metadataRetryKey,
    resolvedSchema,
    schemaStore,
    worksheetTarget?.availableActions.run,
  ]);

  function retryMetadata() {
    const targetId = activeWorksheet.targetResourceId;
    if (isPostgresTarget) {
      if (activeWorksheet.activeDatabase) {
        schemaStore.invalidateSchemas(targetId, activeWorksheet.activeDatabase);
        schemaStore.invalidateObjects(
          targetId,
          activeWorksheet.activeDatabase,
          COMPLETION_PAGE_SIZE,
          "",
          resolvedSchema ?? "",
        );
      }
    } else {
      schemaStore.invalidateDatabases(targetId, COMPLETION_PAGE_SIZE);
      if (activeWorksheet.activeDatabase) {
        schemaStore.invalidateObjects(targetId, activeWorksheet.activeDatabase, COMPLETION_PAGE_SIZE, "");
      }
    }
    setMetadataRetryKey((key) => key + 1);
  }

  useEffect(() => {
    onActiveDatabaseChange?.(activeWorksheet.activeDatabase);
  }, [activeWorksheet.activeDatabase, onActiveDatabaseChange]);

  const templateMode = activeWorksheet.templateStatementId !== null;
  const templateValuesReady =
    !templateMode ||
    worksheetTarget?.connectionContext.engine === "clickhouse" ||
    activeWorksheet.parameters.every(
      (parameter) => (activeWorksheet.parameterValues[parameter.name] ?? "").trim() !== "",
    );
  const runEnabled =
    canExecute &&
    !activeWorksheet.isExecuting &&
    activeWorksheet.statement.trim() !== "" &&
    templateValuesReady &&
    (!isPostgresTarget || activeWorksheet.activeDatabase !== null);

  function handleParameterValueChange(name: string, value: string) {
    session.setParameterValue(name, value);
  }

  const editorThemePreference = normalizeEditorTheme(
    theme === "system" ? resolvedTheme ?? "system" : theme,
  );

  // Hydration: read persisted editor height after mount (cannot read localStorage during SSR).
  useEffect(() => {
    try {
      const storedHeight = parseStoredEditorHeight(
        window.localStorage.getItem(QUERY_EDITOR_HEIGHT_STORAGE_KEY),
      );
      if (storedHeight !== null) {
        setEditorHeight(storedHeight);
      }
    } catch {
      // ignore storage failure
    }
  }, []);

  // Restore the persisted paging preferences after hydration, before any
  // execution can happen. Both are per-worksheet state seeded from storage.
  useEffect(() => {
    session.setPageSizeAll(getPageSize());
  }, [session]);

  useEffect(() => {
    session.setMaxRowsAll(getMaxRows());
  }, [session]);

  const editorDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    editorDragCleanupRef.current?.();
  }, []);

  const handleEditorResizeHandleRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node) {
      editorDragCleanupRef.current?.();
    }
  }, []);

  function handleEditorResizePointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
  ) {
    event.preventDefault();
    editorDragCleanupRef.current?.();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    handle.setPointerCapture?.(pointerId);
    setIsResizingEditor(true);
    document.body.classList.add("select-none", "cursor-row-resize");

    const startY = event.clientY;
    const startHeight = editorHeightRef.current;
    let finished = false;

    function handlePointerMove(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== pointerId) return;
      const nextHeight = clampEditorHeight(
        startHeight + moveEvent.clientY - startY,
      );
      editorHeightRef.current = nextHeight;
      setEditorHeight(nextHeight);
    }

    function cleanup(persist: boolean) {
      if (finished) return;
      finished = true;
      editorDragCleanupRef.current = null;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      handle.removeEventListener("lostpointercapture", handleLostCapture);
      if (handle.hasPointerCapture?.(pointerId)) {
        handle.releasePointerCapture?.(pointerId);
      }
      setIsResizingEditor(false);
      document.body.classList.remove("select-none", "cursor-row-resize");
      if (persist) {
        try {
          window.localStorage.setItem(
            QUERY_EDITOR_HEIGHT_STORAGE_KEY,
            String(editorHeightRef.current),
          );
        } catch {
          // ignore storage failure
        }
      }
    }

    function handlePointerEnd(endEvent: PointerEvent) {
      if (endEvent.pointerId !== pointerId) return;
      cleanup(true);
    }

    function handleLostCapture(captureEvent: PointerEvent) {
      if (captureEvent.pointerId !== pointerId) return;
      cleanup(true);
    }

    editorDragCleanupRef.current = () => cleanup(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    handle.addEventListener("lostpointercapture", handleLostCapture);
  }

  function handleEditorResizeCommit(nextHeight: number) {
    const clamped = clampEditorHeight(nextHeight);
    setEditorHeight(clamped);
    try {
      window.localStorage.setItem(QUERY_EDITOR_HEIGHT_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage failure
    }
  }

  function handleRelatedRecordsNavigate(foreignKey: string, localValues: readonly string[]) {
    session.navigateRelated(foreignKey, localValues);
  }

  function handleCloseRelatedRecords() {
    session.closeRelatedRecords();
  }

  function handleCancel() {
    session.cancel();
  }

  function handleRefreshCancellation() {
    session.refreshCancellation();
  }

  // Run/Explain share one scope: an editor selection, else the statement
  // under the cursor for SQL engines (whole document for native commands).
  // Template-bound worksheets ignore editor scope and run as before.
  function editorRunScopeText(): string | undefined {
    if (templateMode) return undefined;
    const view = editorViewRef.current;
    if (!view) return undefined;
    return resolveWorksheetRunScope(view.state, worksheetTarget?.connectionContext.engine).text;
  }

  async function handleRun() {
    if (!runEnabled || !activeMaxRowsDraftIsValid()) {
      return;
    }
    await session.run(editorRunScopeText(), mongoPagingEnabled);
    void refreshHistory(session.activeId);
  }

  async function handleRunBatch() {
    const view = editorViewRef.current;
    if (!view || !runEnabled || !activeMaxRowsDraftIsValid()) return false;
    const worksheetId = session.activeId;
    const request = session.runSelectedSqlBatch(view.state);
    const batchId = session.activeBatch?.id;
    const accepted = await request;
    if (accepted && batchId && session.activeBatch?.id === batchId) void refreshHistory(worksheetId);
    return accepted;
  }

  async function handleNextPage() {
    if (!activeMaxRowsDraftIsValid()) return;
    await session.nextPage();
  }

  async function handlePreviousPage() {
    if (!activeMaxRowsDraftIsValid()) return;
    await session.previousPage();
  }

  async function handlePageSizeChange(newSize: number) {
    if (!activeMaxRowsDraftIsValid()) return;
    const validPageSize = QUERY_RESULT_PAGE_SIZES.find((value) => value === newSize);
    if (validPageSize === undefined) return;
    persistPageSize(validPageSize);
    await session.changePageSize(validPageSize);
  }

  async function handleExplain() {
    if (actions?.explain !== true) return;
    await session.explain(editorRunScopeText());
  }

  function handleCloseExplain() {
    session.closeExplain();
  }

  async function handleFormat() {
    localWorkspaceChangedRef.current = true;
    const worksheet = session.active;
    const target = targetsById.get(worksheet.targetResourceId);
    const { formatQueryStatement } = await import("@/lib/query-sql-format");
    if (
      !persistAliveRef.current ||
      activeWorksheetRef.current.id !== worksheet.id ||
      activeWorksheetRef.current.statement !== worksheet.statement
    ) {
      return;
    }
    const result = formatQueryStatement(
      target?.connectionContext.engine ?? "sql",
      worksheet.statement,
    );
    if (result.ok) {
      session.applyFormat(result.formatted, null);
      const view = editorViewRef.current;
      if (view) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: result.formatted },
        });
      }
    } else {
      session.applyFormat(worksheet.statement, result.error);
    }
  }


  return (
    <section
      aria-label={t("editor.worksheetTab")}
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card"
    >
      {workspaceConflict ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          <span>{t("error.query_workspace_conflict")}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadWorkspace(true)}>
            {t("workspace.reload")}
          </Button>
        </div>
      ) : workspaceProblem ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-rose-500/40 bg-rose-500/5 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
          <span>{t(`workspace.${workspaceProblem}Error`)}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => workspaceProblem === "load" ? void loadWorkspace() : setWorkspaceProblem(null)}
          >
            {t("workspace.retry")}
          </Button>
        </div>
      ) : null}
      {worksheetLimitReached ? (
        <p role="alert" className="border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          {t("workspace.limitReached")}
        </p>
      ) : null}
      {sqlFileNotice?.scope === sqlFileScope(activeWorksheet) && (
        <p role={sqlFileNotice.kind === "opened" ? "status" : "alert"} className="border-b border-border px-3 py-2 text-sm text-muted-foreground">
          {t(`sqlFile.${sqlFileNotice.kind}`)}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1 border-b border-border bg-muted/30 px-2 py-1">
        <div className="flex min-w-0 flex-1 basis-32 items-center gap-1 overflow-x-auto" role="tablist" aria-label={t("editor.worksheetTab")}>
          {worksheets.map((ws) => (
            <button
              key={ws.id}
              type="button"
              id={`ws-tab-${ws.id}`}
              role="tab"
              aria-selected={ws.id === activeWorksheetId}
              aria-controls="worksheet-content"
              tabIndex={ws.id === activeWorksheetId ? 0 : -1}
              className={cn(
                "cursor-pointer rounded-t-md border px-3 py-1.5 text-sm transition-colors duration-[var(--motion-tactile)] ease-[var(--ease-tactile)]",
                ws.id === activeWorksheetId
                  ? "border-border border-b-transparent bg-background text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("[data-close-worksheet]")) {
                  closeWorksheet(ws.id);
                  return;
                }
                if (ws.id !== activeWorksheetId) {
                  activateWorksheet(ws.id);
                }
              }}
              onKeyDown={(e) => {
                const tabs = worksheets.map((w) => w.id);
                const currentIndex = tabs.indexOf(ws.id);
                const focusTab = (id: string) => {
                  activateWorksheet(id);
                  document.getElementById(`ws-tab-${id}`)?.focus();
                };
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  focusTab(tabs[(currentIndex + 1) % tabs.length]!);
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  focusTab(tabs[(currentIndex - 1 + tabs.length) % tabs.length]!);
                } else if (e.key === "Home") {
                  e.preventDefault();
                  focusTab(tabs[0]!);
                } else if (e.key === "End") {
                  e.preventDefault();
                  focusTab(tabs[tabs.length - 1]!);
                } else if (e.key === "Delete") {
                  e.preventDefault();
                  closeWorksheet(ws.id);
                } else if (e.key === "F2") {
                  e.preventDefault();
                  if (ws.id !== activeWorksheetId) {
                    activateWorksheet(ws.id);
                  }
                  startRename(ws.id, ws.name);
                }
              }}
              onDoubleClick={() => {
                if (ws.id !== activeWorksheetId) {
                  activateWorksheet(ws.id);
                }
                startRename(ws.id, ws.name);
              }}
            >
              {ws.name}
              {ws.isDirty && (
                <span className="ml-1 text-muted-foreground" aria-label={t("editor.unsavedChanges")}>•</span>
              )}
              {worksheets.length > 1 && (
                <span data-close-worksheet aria-hidden="true" className="ml-1 rounded px-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">×</span>
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={addWorksheet}
          className="ch-interactive ml-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={t("editor.addWorksheet")}
        >
          +
        </button>
        {showSqlFilePicker && (
          <>
            <span id={sqlFileHintId} className="sr-only">{t("sqlFile.hint")}</span>
            <Button type="button" variant="ghost" size="sm" className="shrink-0"
              aria-label={t("sqlFile.open")} aria-describedby={sqlFileHintId} title={t("sqlFile.hint")}
              disabled={!canOpenSqlFile || isReadingSqlFile} onClick={() => chooseSqlFile()}>
              {isReadingSqlFile ? <Loader2 className="animate-spin" aria-hidden="true" /> : <FileUp aria-hidden="true" />}
              <span className="hidden sm:inline">{t("sqlFile.open")}</span>
            </Button>
            <input ref={sqlFileInputRef} type="file" accept=".sql" hidden data-testid="worksheet-sql-file"
              onChange={(event) => {
                const file = event.currentTarget.files?.length === 1 ? event.currentTarget.files[0] : null;
                event.currentTarget.value = "";
                if (file) void openSqlFile(file);
                else if (!sqlFileRequestRef.current?.reading) sqlFileRequestRef.current = null;
              }} />
          </>
        )}
        {showSqlDraftDownload && (
          <Button type="button" variant="ghost" size="sm" className="shrink-0"
            aria-label={t("sqlFile.download")} title={t("sqlFile.downloadHint")}
            disabled={!canDownloadWorksheetSql(activeWorksheet.statement)} onClick={downloadSqlDraft}>
            <Download aria-hidden="true" />
            <span className="hidden sm:inline">{t("sqlFile.download")}</span>
          </Button>
        )}
        {worksheetTarget ? (
          <ByoaTriggerButton
            action="query_assist"
            compact
            localQueryBinding={isSqlInsertTarget ? {
              targetId: activeWorksheet.targetResourceId,
              engine: worksheetEngine,
              database: activeWorksheet.activeDatabase,
              schema: resolvedSchema,
            } : undefined}
            buildEnvelope={() =>
              buildQueryErrorContext({
                targetId: activeWorksheet.targetResourceId,
                engine: worksheetEngine,
                database: activeWorksheet.activeDatabase,
                schema: resolvedSchema,
              })
            }
            data-testid="query-workbench-byoa-trigger"
          />
        ) : null}
        {renamingWorksheetId === null ? (
          <>
            <button
              type="button"
              onClick={() => {
                if (activeWorksheet) startRename(activeWorksheet.id, activeWorksheet.name);
              }}
              className="ch-interactive shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("editor.renameWorksheet", { name: activeWorksheet?.name ?? "" })}
            >
              ✎
            </button>
            {worksheets.length > 1 && (
              <button
                type="button"
                onClick={() => closeWorksheet(activeWorksheetId)}
                className="ch-interactive shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={t("editor.closeWorksheet", { name: activeWorksheet?.name ?? "" })}
              >
                ×
              </button>
            )}
          </>
        ) : (
          <input
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={() => renameWorksheet(renamingWorksheetId, renameValue)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                renameWorksheet(renamingWorksheetId, renameValue);
              } else if (e.key === "Escape") {
                setRenamingWorksheetId(null);
              }
            }}
            aria-label={t("editor.renameWorksheetInput", { name: worksheets.find((w) => w.id === renamingWorksheetId)?.name ?? "" })}
            className="w-28 shrink-0 bg-transparent px-2 py-1 text-sm outline-none"
            autoFocus
          />
        )}
      </div>

      <div
        id="worksheet-content"
        role="tabpanel"
        aria-labelledby={`ws-tab-${activeWorksheetId}`}
        className="flex min-w-0 flex-col"
      >
      <div className="flex min-w-0 flex-wrap items-center justify-between border-b border-border bg-muted/30">
        <div role="tablist" aria-label={t("editor.sectionsTab")} className="flex min-w-0 flex-wrap">
          {worksheetTabs.map((tab, index) => {
            const active = tab.id === displayedTab;
            return (
              <button
                key={tab.id}
                type="button"
                id={`section-tab-${tab.id}`}
                role="tab"
                aria-selected={active}
                aria-controls={active ? `section-panel-${tab.id}` : undefined}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) => {
                  const tabs = worksheetTabs;
                  const focusTab = (id: WorksheetTab) => {
                    selectWorksheetTab(id);
                    document.getElementById(`section-tab-${id}`)?.focus();
                  };
                  if (e.key === "ArrowRight") {
                    e.preventDefault();
                    focusTab(tabs[(index + 1) % tabs.length]!.id);
                  } else if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    focusTab(tabs[(index - 1 + tabs.length) % tabs.length]!.id);
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    focusTab(tabs[0]!.id);
                  } else if (e.key === "End") {
                    e.preventDefault();
                    focusTab(tabs[tabs.length - 1]!.id);
                  }
                }}
                onClick={() => selectWorksheetTab(tab.id)}
                className={cn(
                  "border-b-2 px-3 py-2 text-sm transition-colors",
                  active
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {t(tab.labelKey)}
              </button>
            );
          })}
        </div>
        <PersonalQueryHistory key={aiExecutionId ?? "recent"} initialExecutionId={aiExecutionId}
          activeTargetId={activeWorksheet.targetResourceId} canImport={canImportReview} onImport={chooseSqlFile} />
        <div className="hidden min-w-0 flex-wrap items-center gap-2 pr-3 text-xs text-muted-foreground sm:flex">
          <Badge variant="outline" className="border-emerald-500/30 text-emerald-700 dark:text-emerald-400">
            {t("editor.readonlyBadge")}
          </Badge>
          {!isRedisTarget && <><span>{t("editor.timeout")}</span><span>{t("editor.maxRows")}</span></>}
        </div>
      </div>

      {worksheetTarget ? (
        <>
          <QueryGovernancePanel target={worksheetTarget} />
          {isRedisTarget && worksheetTarget.availableActions.redisKeySearch && (
            <div className="border-b border-border px-3 py-2">
              <RedisKeySearch
                key={`${activeWorksheet.id}/${activeWorksheet.targetResourceId}`}
                targetId={activeWorksheet.targetResourceId}
                onOpenKey={(key) => {
                  if (!session.add(activeWorksheet.targetResourceId)) {
                    setWorksheetLimitReached(true);
                    return;
                  }
                  editActiveStatement(`GET ${key}`);
                  setActiveTab("worksheet");
                  pendingEditorFocusRef.current = true;
                }}
              />
            </div>
          )}
          {worksheetTarget.availableActions.mongoPaging && (
            <label className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground" title={t("mongoPaging.hint")}>
              <input type="checkbox" checked={mongoPagingEnabled} onChange={(event) => setMongoPagedWorksheet(event.target.checked ? {
                id: activeWorksheet.id, targetResourceId: activeWorksheet.targetResourceId,
              } : null)} />
              {t("mongoPaging.label")}
            </label>
          )}
          {!isRedisTarget && <QueryObjectQuickNavigator
            catalog={schemaStore}
            targetId={activeWorksheet.targetResourceId}
            activeDatabase={activeWorksheet.activeDatabase}
            activeSchema={resolvedSchema}
            connections={isPostgresTarget ? pgConnections : undefined}
            onDatabaseSelect={(activeDatabase) => {
              localWorkspaceChangedRef.current = true;
              if (isPostgresTarget) {
                session.selectConnection(activeWorksheet.id, activeDatabase);
              } else {
                session.setActiveDatabase(activeDatabase);
              }
            }}
            onSchemaSelect={(schema) => {
              localWorkspaceChangedRef.current = true;
              session.selectSchema(activeWorksheet.id, schema);
            }}
            onInsertObject={({ database, name, schema }) => {
              const view = editorViewRef.current;
              if (!view) return;
              const text = objectIdentifier({
                database,
                name,
                activeDatabase: activeWorksheet.activeDatabase,
                schema,
                activeSchema: resolvedSchema,
                dialect: isPostgresTarget ? "postgresql" : "mysql",
              });
              insertIdentifierAtSelection(view, text);
            }}
          />}
          {isPostgresTarget ? (
            <div className="min-w-0 max-w-full flex flex-wrap items-center gap-2 border-b border-border px-3 py-2" data-testid="pg-context-bar">
              <label className="flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted-foreground">
                <span className="shrink-0">{t("schema.connectionLabel")}</span>
                <select
                  value={activeWorksheet.activeDatabase ?? ""}
                  onChange={(event) => {
                    localWorkspaceChangedRef.current = true;
                    session.selectConnection(activeWorksheet.id, event.target.value);
                  }}
                  aria-label={t("schema.connectionLabel")}
                  data-testid="pg-connection-select"
                  className="h-8 min-w-0 max-w-full truncate rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="" disabled>
                    {t("schema.connectionPlaceholder")}
                  </option>
                  {pgConnections.map((row) => (
                    <option key={row.database} value={row.database} disabled={row.enabled === false}>
                      {row.database}
                      {row.enabled === false ? ` (${t("schema.connectionDisabledBadge")})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              {activeWorksheet.activeDatabase ? (
                <label className="flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="shrink-0">{t("schema.schemaLabel")}</span>
                  <select
                    value={activeWorksheet.activeSchema ?? ""}
                    onChange={(event) => {
                      localWorkspaceChangedRef.current = true;
                      session.selectSchema(
                        activeWorksheet.id,
                        event.target.value === "" ? null : event.target.value,
                      );
                    }}
                    aria-label={t("schema.schemaLabel")}
                    data-testid="pg-schema-select"
                    disabled={activeSchemaListing.status === "loading"}
                    className="h-8 min-w-0 max-w-full truncate rounded-md border border-input bg-background px-2 text-sm"
                  >
                    <option value="">
                      {t("schema.schemaDefault", {
                        schema: activeConnection?.defaultSchema ?? "",
                      })}
                    </option>
                    {activeSchemaListing.items.map((schema) => (
                      <option key={schema} value={schema}>
                        {schema}
                      </option>
                    ))}
                    {activeWorksheet.activeSchema !== null &&
                    activeSchemaListing.status === "ready" &&
                    !activeSchemaListing.items.includes(activeWorksheet.activeSchema) ? (
                      <option value={activeWorksheet.activeSchema} disabled>
                        {t("schema.schemaMissingOption", { schema: activeWorksheet.activeSchema })}
                      </option>
                    ) : null}
                  </select>
                </label>
              ) : null}
            </div>
          ) : effectiveCompletionDatabase ? (
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground" data-testid="mysql-context-bar">
              <span className="min-w-0 max-w-full truncate" title={t("schema.mysqlDatabase", { database: effectiveCompletionDatabase })}>{t("schema.mysqlDatabase", { database: effectiveCompletionDatabase })}</span>
              <span>{t("schema.mysqlDatabaseHint")}</span>
            </div>
          ) : null}
        </>
      ) : (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          <span>{t("workspace.targetUnavailable")}</span>
          {activeTarget.availableActions.run === true ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRetargetDialog({
                open: true,
                worksheetId: activeWorksheet.id,
                newTargetId: activeTarget.resourceId,
              })}
            >
              {t("workspace.retargetTo", { target: activeTarget.displayName })}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onChooseTarget}
            >
              {t("workspace.chooseTarget")}
            </Button>
          )}
        </div>
      )}

      {displayedTab === "worksheet" ? (
        canExecute ? (
          <div id="section-panel-worksheet" role="tabpanel" aria-labelledby="section-tab-worksheet">
            <ReadyWorksheet
              key={worksheetTarget?.clickHouseGeneration && `${worksheetTarget.resourceId}:${worksheetTarget.clickHouseGeneration}`}
              worksheetId={activeWorksheet.id}
              statement={activeWorksheet.statement}
              onStatementChange={(value) => {
                editActiveStatement(value);
              }}
              parameters={activeWorksheet.parameters}
              parameterValues={activeWorksheet.parameterValues}
              onParameterValueChange={handleParameterValueChange}
              templateMode={templateMode}
              templateFieldErrors={activeWorksheet.templateFieldErrors}
              maxRows={activeWorksheet.maxRows}
              onMaxRowsChange={(value) => {
                const next = normalizeMaxRows(value, activeWorksheet.maxRows);
                persistMaxRows(next);
                session.setMaxRows(activeWorksheet.id, next);
              }}
              onMaxRowsDraftValidityChange={(valid) => {
                activeMaxRowsDraftValidityRef.current = {
                  worksheetId: activeWorksheetId,
                  valid,
                };
              }}
              runEnabled={runEnabled}
              isExecuting={activeWorksheet.isExecuting}
              onRun={handleRun}
              onRunBatch={handleRunBatch}
              batch={session.activeBatch}
              onCancel={handleCancel}
              onRefreshCancellation={handleRefreshCancellation}
              cancellation={activeWorksheet.cancellation}
              explainEnabled={
                !templateMode &&
                actions?.explain === true &&
                activeWorksheet.statement.trim() !== ""
              }
              exportEnabled={actions?.export === true}
              explainState={activeWorksheet.explain}
              onExplain={handleExplain}
              onCloseExplain={handleCloseExplain}
              onFormat={isNativeCommandTarget ? undefined : () => void handleFormat()}
              onEditorView={(view) => { editorViewRef.current = view; }}
              formatError={activeWorksheet.formatError}
              clickHouseNamespace={
                clickHouseCatalog && worksheetTarget?.resourceId === clickHouseCatalog.identity.targetId &&
                worksheetTarget.clickHouseGeneration === clickHouseCatalog.identity.generation
                  ? clickHouseCatalog.namespace : undefined
              }
              engine={targetsById.get(activeWorksheet.targetResourceId)?.connectionContext.engine}
              themePreference={editorThemePreference}
              editorHeight={editorHeight}
              isResizingEditor={isResizingEditor}
              onEditorResizePointerDown={handleEditorResizePointerDown}
              onEditorResizeHandleRef={handleEditorResizeHandleRef}
              onEditorResizeCommit={handleEditorResizeCommit}
              result={activeWorksheet.result}
              error={activeWorksheet.error}
              errorScope={activeWorksheet.errorScope}
              isSqlInsertTarget={isSqlInsertTarget}
              schemaStore={schemaStore}
              targetId={activeWorksheet.targetResourceId}
              activeDatabase={activeWorksheet.activeDatabase}
              completionDatabase={effectiveCompletionDatabase}
              activeSchema={resolvedSchema}
              metadataError={metadataError}
              onRetryMetadata={retryMetadata}
              previewProvenance={activeWorksheet.previewProvenance}
              relatedRecords={activeWorksheet.relatedRecords}
              onRelatedRecordsNavigate={handleRelatedRecordsNavigate}
              onCloseRelatedRecords={handleCloseRelatedRecords}
              currentPage={activeWorksheet.currentPage}
              resultPagination={activeWorksheet.resultPagination}
              pageSize={activeWorksheet.pageSize}
              onNextPage={handleNextPage}
              onPreviousPage={handlePreviousPage}
              onPageSizeChange={handlePageSizeChange}
            />
          </div>
        ) : (
          <div id="section-panel-worksheet" role="tabpanel" aria-labelledby="section-tab-worksheet" className="flex flex-col">
            <LockedActionBar
              blockerLabelKey={actions?.run ? "actions.explain" : "actionState.locked"}
            />

            <div className="relative border-b border-border bg-muted/20 p-4">
              <pre className="whitespace-pre-wrap font-mono text-sm text-muted-foreground/70">
                {t("editor.placeholderHint")}
              </pre>
              <div className="mt-3 flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                <Lock className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
                <div>
                  <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                    {t("editor.lockTitle")}
                  </p>
                  <p className="text-sm text-muted-foreground">{t("editor.lockDescription")}</p>
                </div>
              </div>
            </div>

            <LockedResult />
          </div>
        )
      ) : displayedTab === "history" && canExecute ? (
        <div id="section-panel-history" role="tabpanel" aria-labelledby="section-tab-history"
          key={JSON.stringify([activeWorksheet.id, activeWorksheet.history.boundTargetId, activeWorksheet.history.boundDatabase])}
          ref={historyPanelRef} tabIndex={-1}>
          <QueryHistoryPanel
            status={activeWorksheet.history.replaceStatus}
            items={activeWorksheet.history.items}
            error={activeWorksheet.history.replaceError}
            onRetry={() => {
              historyPanelRef.current?.focus();
              void refreshHistory(activeWorksheet.id);
            }}
            nextCursor={activeWorksheet.history.nextCursor}
            filter={activeWorksheet.history.pendingFilters}
            isLoadingMore={activeWorksheet.history.appendStatus === "loading"}
            appendError={activeWorksheet.history.appendError}
            onApplyFilter={(filter) => {
              const status = HISTORY_STATUS_OPTIONS.find((option) => option === filter.status);
              applyFilters({
                ...(status ? { status } : {}),
                ...(filter.from ? { from: filter.from } : {}),
                ...(filter.to ? { to: filter.to } : {}),
              });
            }}
            onClearFilter={clearFilters}
            onLoadMore={() => void loadMoreHistory(activeWorksheet.id)}
            detailExecution={activeWorksheet.history.items.find(
              (item): item is QueryExecutionHistoryExecution =>
                item.kind === "execution" && item.id === activeWorksheet.history.selectedRecordId,
            ) ?? null}
            canInsertSqlDraft={isSqlInsertTarget}
            onOpenDetail={openHistoryDetail}
            onCloseDetail={closeHistoryDetail}
            onRestoreStatement={restoreHistoryStatement}
            restoreError={historyRestoreError}
            isRestoringStatement={isRestoringHistoryStatement}
            restoreBlocked={worksheets.length >= MAX_WORKSHEETS}
          />
        </div>
      ) : displayedTab === "savedStatements" && worksheetTarget ? (
        <div id="section-panel-savedStatements" role="tabpanel" aria-labelledby="section-tab-savedStatements">
          <QuerySavedStatements
            clickHouse={worksheetTarget.connectionContext.engine === "clickhouse"}
            clickHouseGeneration={worksheetTarget.availableActions.saveSheet ? worksheetTarget.clickHouseGeneration : undefined}
            targetResourceId={activeWorksheet.targetResourceId}
            database={
              isPostgresTarget
                ? (activeWorksheet.activeDatabase ?? undefined)
                : undefined
            }
            schema={
              isPostgresTarget
                ? (activeWorksheet.activeSchema ?? undefined)
                : undefined
            }
            currentStatement={activeWorksheet.statement}
            onStatementLoad={loadSavedStatement}
          />
        </div>
      ) : null}
      </div>

      {/* Retarget confirmation dialog */}
      <AlertDialog
        open={Boolean(retargetDialog?.open)}
        onOpenChange={(open) => {
          if (!open) setRetargetDialog(null);
        }}
        onOpenChangeComplete={(open) => {
          if (!open) clearLatchedRetargetDialog();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("retarget.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("retarget.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {latchedRetargetDialog ? (
            <div className="space-y-3 text-sm">
              <div className="rounded-lg border border-border p-3">
                <p className="font-medium">{t("retarget.currentTarget")}</p>
                <p className="text-muted-foreground">
                  {(() => {
                    const retargetWorksheet = worksheets.find((ws) => ws.id === latchedRetargetDialog.worksheetId);
                    const retargetCurrentTarget = targetsById.get(retargetWorksheet?.targetResourceId ?? 0);
                    return retargetCurrentTarget?.displayName ?? t("workspace.unavailableTargetLabel", {
                      id: String(retargetWorksheet?.targetResourceId ?? ""),
                    });
                  })()}
                </p>
                {(() => {
                  const retargetCurrentTarget = targetsById.get(
                    worksheets.find((ws) => ws.id === latchedRetargetDialog.worksheetId)?.targetResourceId ?? 0,
                  );
                  return retargetCurrentTarget ? (
                    <p className="text-xs text-muted-foreground">
                      {retargetCurrentTarget.connectionContext.environment} • {retargetCurrentTarget.connectionContext.engine} • {retargetCurrentTarget.connectionContext.host}
                    </p>
                  ) : null;
                })()}
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="font-medium">{t("retarget.newTarget")}</p>
                <p className="text-muted-foreground">
                  {targetsById.get(latchedRetargetDialog.newTargetId)?.displayName}
                </p>
                <p className="text-xs text-muted-foreground">
                  {targetsById.get(latchedRetargetDialog.newTargetId)?.connectionContext.environment} • {targetsById.get(latchedRetargetDialog.newTargetId)?.connectionContext.engine} • {targetsById.get(latchedRetargetDialog.newTargetId)?.connectionContext.host}
                </p>
                {targetsById.get(latchedRetargetDialog.newTargetId)?.connectionContext.environment === "production" && (
                  <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                    {t("retarget.productionWarning")}
                  </p>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t("retarget.clearWarning")}
              </p>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setRetargetDialog(null)}>
              {t("retarget.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={!retargetDialog?.open}
              onClick={() => {
                if (retargetDialog?.open) {
                  executeRetarget(
                    retargetDialog.worksheetId,
                    retargetDialog.newTargetId,
                  );
                }
              }}
            >
              {t("retarget.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Close confirmation dialog */}
      <AlertDialog
        open={Boolean(closeConfirmDialog?.open)}
        onOpenChange={(open) => {
          if (!open) setCloseConfirmDialog(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("close.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("close.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setCloseConfirmDialog(null)}>
              {t("close.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={!closeConfirmDialog?.open}
              onClick={() => {
                if (closeConfirmDialog?.open) {
                  executeCloseWorksheet(closeConfirmDialog.worksheetId);
                }
              }}
            >
              {t("close.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
