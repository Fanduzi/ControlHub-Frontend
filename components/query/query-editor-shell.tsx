"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { useTheme } from "next-themes";
import type { EditorView } from "@codemirror/view";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { QueryHistoryPanel } from "@/components/query/query-history-panel";
import { QuerySavedStatements } from "@/components/query/query-saved-statements";
import { ReadyWorksheet } from "@/components/query/query-worksheet-panels";
import { useLatchedValue } from "@/hooks/use-latched-value";
import {
  getMaxRows,
  getPageSize,
  normalizeEditorTheme,
  normalizeMaxRows,
  setMaxRows as persistMaxRows,
} from "@/lib/query-editor-preferences";
import { saveDataExportDraft } from "@/lib/data-export-draft";
import {
  clearQueryWorkbenchHandoff,
  peekQueryWorkbenchHandoff,
} from "@/lib/query-workbench-handoff";
import { useRouter } from "@/lib/router";
import { insertIdentifierAtSelection, objectIdentifier } from "@/lib/query-identifiers";
import type { SchemaCatalog } from "@/lib/schema-catalog";
import type { ClickHouseWorksheetCatalog } from "@/lib/use-clickhouse-worksheet-catalog";
import {
  DEFAULT_STATEMENT,
  MAX_WORKSHEETS,
  WorksheetSession,
  useWorksheetSessionVersion,
  type Worksheet,
} from "@/lib/worksheet-session";
import type {
  QueryExecutionHistoryExecution,
  TablePreviewRequest,
} from "@/types/query-execution";
import type { QuerySavedStatementRecord } from "@/types/query-saved-statement";
import type { ObjectSummary } from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";
import {
  CloseWorksheetConfirmDialog,
  LockedWorksheetPanel,
  RetargetConfirmDialog,
  type CloseConfirmDialogState,
  type RetargetDialogState,
} from "./editor-shell/editor-shell-dialogs";
import {
  HISTORY_STATUS_OPTIONS,
  isOrdinarySqlDraft,
  WORKSHEET_TABS,
  type WorksheetTab,
} from "./editor-shell/helpers";
import { useEditorResize } from "./editor-shell/use-editor-resize";
import { useEditorSchemaMetadata } from "./editor-shell/use-editor-schema-metadata";
import { useHistoryAndCommands } from "./editor-shell/use-history-and-commands";
import { useResultDiffState } from "./editor-shell/use-result-diff-state";
import { useSqlFileAndCopilot } from "./editor-shell/use-sql-file-and-copilot";
import { useWorksheetExecution } from "./editor-shell/use-worksheet-execution";
import { useWorksheetTabOperations } from "./editor-shell/use-worksheet-tab-operations";
import { useWorkspacePersistence } from "./editor-shell/use-workspace-persistence";
import {
  TargetContextControls,
  WorksheetSectionHeader,
} from "./editor-shell/worksheet-context-header";
import { SplitWorksheetPane } from "./editor-shell/split-worksheet-pane";
import { CloseManyWorksheetsConfirmDialog } from "./editor-shell/worksheet-tab-actions";
import { WorksheetTabBar, WorkspaceStatusBanners } from "./editor-shell/worksheet-tab-bar";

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
  /** Optional URL/storage SQL handoff (e.g. from Slow Queries) — never auto-executes. */
  initialSqlHandoff?: {
    id?: number;
    targetId: number;
    database?: string;
    schema?: string;
    sql?: string;
    handoffToken?: string;
  } | null;
  onHandoffConsumed?: (id: number) => void;
};

export function QueryEditorShell({
  aiExecutionId,
  clickHouseCatalog,
  targets,
  activeTarget,
  catalogLocation,
  onCatalogOpened,
  targetSelectionVersion,
  explicitActiveTarget = false,
  onActiveTargetChange,
  onActiveDatabaseChange,
  schemaStore,
  pendingPreviewEvent,
  onPreviewConsumed,
  onChooseTarget,
  pendingInsertEvent,
  onInsertConsumed,
  initialSqlHandoff,
  onHandoffConsumed,
}: QueryEditorShellProps) {
  const t = useTranslations("queryWorkbench");
  const router = useRouter();
  const { identity: operatorIdentity } = useOperatorSession();
  const { resolvedTheme, theme } = useTheme();
  const [activeTab, setActiveTab] = useState<WorksheetTab>("worksheet");
  const [mongoPagedWorksheet, setMongoPagedWorksheet] = useState<Pick<
    Worksheet,
    "id" | "targetResourceId"
  > | null>(null);
  const [renamingWorksheetId, setRenamingWorksheetId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [worksheetLimitReached, setWorksheetLimitReached] = useState(false);
  const [retargetDialog, setRetargetDialog] = useState<RetargetDialogState>(null);
  const [latchedRetargetDialog, clearLatchedRetargetDialog] = useLatchedValue(
    retargetDialog,
    Boolean(retargetDialog?.open),
  );
  const [closeConfirmDialog, setCloseConfirmDialog] = useState<CloseConfirmDialogState>(null);
  const [splitWorksheetId, setSplitWorksheetId] = useState<string | null>(null);

  const targetsById = useMemo(
    () => new Map(targets.map((target) => [target.resourceId, target])),
    [targets],
  );
  const targetsByIdRef = useRef(targetsById);
  useEffect(() => {
    targetsByIdRef.current = targetsById;
  }, [targetsById]);

  const pagingTargetsRef = useRef(new Set<number>());
  const generationByTargetRef = useRef(new Map<number, string | undefined>());
  const engineByTargetRef = useRef(
    new Map([[activeTarget.resourceId, activeTarget.connectionContext.engine]]),
  );
  const tRef = useRef(t);
  tRef.current = t;

  const [session] = useState(
    () =>
      new WorksheetSession({
        initialTargetId: activeTarget.resourceId,
        clickHousePagingFor: (targetId) => pagingTargetsRef.current.has(targetId),
        generationFor: (targetId) => generationByTargetRef.current.get(targetId),
        engineFor: (targetId) => engineByTargetRef.current.get(targetId),
        defaultSchemaFor: (targetId, database) =>
          targetsByIdRef.current
            .get(targetId)
            ?.connections?.find((row) => row.database === database)?.defaultSchema ?? null,
        worksheetName: (index) => tRef.current("editor.worksheetName", { index }),
        previewName: (table) => tRef.current("editor.previewName", { table }),
      }),
  );
  useWorksheetSessionVersion(session);
  const worksheets = session.list;
  const activeWorksheetId = session.activeId;
  const activeWorksheet = session.active;
  const activeWorksheetRef = useRef(session.active);
  activeWorksheetRef.current = session.active;
  const editorViewRef = useRef<EditorView | null>(null);

  const focusActiveTabAfterCloseRef = useRef(false);
  useEffect(() => {
    if (!focusActiveTabAfterCloseRef.current) return;
    focusActiveTabAfterCloseRef.current = false;
    document.getElementById(`ws-tab-${session.activeId}`)?.focus();
  });

  const persistence = useWorkspacePersistence({
    session,
    activeTarget,
    explicitActiveTarget,
  });

  // Hydrate slow-query / deep-link SQL & database handoff once workspace
  // hydration settles so late GET /query-workspace never overwrites the draft.
  // Strictly NEVER auto-executes and NEVER mutates an existing draft at tab capacity!
  type PendingHandoff = {
    readonly id: number;
    readonly targetId: number;
    readonly database?: string;
    readonly schema?: string;
    readonly sql?: string;
    readonly handoffToken?: string;
  };
  const [blockedHandoff, setBlockedHandoff] = useState<PendingHandoff | null>(null);
  const handoffConsumedKeyRef = useRef<string | null>(null);

  const applyPendingHandoff = useCallback(
    (handoff: PendingHandoff): boolean => {
      const storageHandoff = handoff.handoffToken
        ? peekQueryWorkbenchHandoff({
            targetId: handoff.targetId,
            token: handoff.handoffToken,
            requireTokenMatch: true,
          })
        : null;

      const resolvedSql = storageHandoff?.sql ?? handoff.sql;
      const resolvedDatabase = storageHandoff?.database ?? handoff.database;
      const resolvedSchema = storageHandoff?.schema ?? handoff.schema;

      if (!resolvedSql && !resolvedDatabase && !resolvedSchema) {
        if (handoff.handoffToken) {
          clearQueryWorkbenchHandoff(handoff.handoffToken);
        }
        setBlockedHandoff(null);
        onHandoffConsumed?.(handoff.id);
        return true;
      }

      const currentWs = session.active;
      const targetMatchesCurrent =
        currentWs.targetResourceId === handoff.targetId;
      const existingTargetWs = targetMatchesCurrent
        ? currentWs
        : session.list.find((w) => w.targetResourceId === handoff.targetId);
      const hasCustomSql =
        currentWs.statement.trim() !== "" &&
        currentWs.statement.trim() !== DEFAULT_STATEMENT.trim();
      const needsNewTab =
        !existingTargetWs ||
        (Boolean(resolvedSql) && (!targetMatchesCurrent || hasCustomSql));

      let wsId = existingTargetWs?.id ?? session.activeId;
      let createdWs: (typeof session.list)[number] | null = null;
      let openedNewTab = false;
      if (needsNewTab) {
        const created = session.add(handoff.targetId);
        if (!created) {
          // Strictly abort at MAX_WORKSHEETS before mutating any existing tab
          // (including DB-only links for a different target) or clearing
          // sessionStorage; keep the handoff pending for retry.
          setWorksheetLimitReached(true);
          setBlockedHandoff({
            id: handoff.id,
            targetId: handoff.targetId,
            ...(resolvedDatabase ? { database: resolvedDatabase } : {}),
            ...(resolvedSchema ? { schema: resolvedSchema } : {}),
            ...(resolvedSql ? { sql: resolvedSql } : {}),
            ...(handoff.handoffToken
              ? { handoffToken: handoff.handoffToken }
              : {}),
          });
          return false;
        }
        createdWs = created;
        wsId = created.id;
        openedNewTab = true;
      } else if (existingTargetWs && existingTargetWs.id !== session.activeId) {
        session.activate(existingTargetWs.id);
      }

      const targetRecord = targetsByIdRef.current.get(handoff.targetId);
      const targetIsPg = targetRecord?.connectionContext.engine === "postgresql";
      const targetWs =
        createdWs ??
        session.list.find((w) => w.id === wsId) ??
        existingTargetWs;
      if (!targetWs || targetWs.targetResourceId !== handoff.targetId) {
        return false;
      }
      let mutated = openedNewTab;

      if (resolvedDatabase) {
        if (targetIsPg) {
          const pgConns = targetRecord?.connections ?? [];
          const databaseValid =
            pgConns.length === 0 ||
            pgConns.some(
              (row) => row.enabled !== false && row.database === resolvedDatabase,
            );
          if (databaseValid) {
            // Preserve activeSchema when the worksheet is already on the same PG database,
            // and re-apply resolvedSchema whenever selectConnection switches databases.
            const changedDatabase =
              openedNewTab || targetWs.activeDatabase !== resolvedDatabase;
            if (changedDatabase) {
              session.selectConnection(wsId, resolvedDatabase);
              mutated = true;
            }
            if (
              resolvedSchema &&
              (changedDatabase || targetWs.activeSchema !== resolvedSchema)
            ) {
              session.selectSchema(wsId, resolvedSchema);
              mutated = true;
            }
          }
        } else if (openedNewTab || targetWs.activeDatabase !== resolvedDatabase) {
          session.setActiveDatabase(resolvedDatabase);
          mutated = true;
        }
      } else if (
        targetIsPg &&
        resolvedSchema &&
        (openedNewTab || targetWs.activeSchema !== resolvedSchema)
      ) {
        session.selectSchema(wsId, resolvedSchema);
        mutated = true;
      }

      if (resolvedSql && targetWs.statement !== resolvedSql) {
        session.editStatementFor(wsId, resolvedSql);
        mutated = true;
      }

      if (handoff.handoffToken) {
        clearQueryWorkbenchHandoff(handoff.handoffToken);
      }
      setBlockedHandoff(null);
      setWorksheetLimitReached(false);
      if (mutated) {
        persistence.markLocalWorkspaceChanged();
      }
      if (resolvedSql) {
        setActiveTab("worksheet");
      }
      onHandoffConsumed?.(handoff.id);
      return true;
    },
    [onHandoffConsumed, persistence, session],
  );

  useEffect(() => {
    if (!persistence.workspaceHydrated) return;
    if (!initialSqlHandoff) return;
    if (initialSqlHandoff.targetId !== activeTarget.resourceId) return;

    const handoffId = initialSqlHandoff.id ?? 0;
    const handoffKey = `${handoffId}:${initialSqlHandoff.targetId}:${initialSqlHandoff.handoffToken ?? ""}:${initialSqlHandoff.database ?? ""}:${initialSqlHandoff.schema ?? ""}:${initialSqlHandoff.sql ?? ""}`;
    if (handoffConsumedKeyRef.current === handoffKey) return;
    handoffConsumedKeyRef.current = handoffKey;

    applyPendingHandoff({
      id: handoffId,
      targetId: initialSqlHandoff.targetId,
      ...(initialSqlHandoff.database
        ? { database: initialSqlHandoff.database }
        : {}),
      ...(initialSqlHandoff.schema ? { schema: initialSqlHandoff.schema } : {}),
      ...(initialSqlHandoff.sql ? { sql: initialSqlHandoff.sql } : {}),
      ...(initialSqlHandoff.handoffToken
        ? { handoffToken: initialSqlHandoff.handoffToken }
        : {}),
    });
  }, [
    activeTarget.resourceId,
    applyPendingHandoff,
    initialSqlHandoff,
    persistence.workspaceHydrated,
  ]);

  useEffect(() => {
    pagingTargetsRef.current = new Set(
      targets
        .filter((target) => target.availableActions.clickHousePaging)
        .map((target) => target.resourceId),
    );
    generationByTargetRef.current = new Map(
      targets.map((target) => [target.resourceId, target.clickHouseGeneration]),
    );
    engineByTargetRef.current = new Map(
      targets.map((target) => [target.resourceId, target.connectionContext.engine]),
    );
  }, [targets]);

  // Restore the persisted paging preferences after hydration, before any
  // execution can happen. Both are per-worksheet state seeded from storage.
  useEffect(() => {
    session.setPageSizeAll(getPageSize());
  }, [session]);

  useEffect(() => {
    session.setMaxRowsAll(getMaxRows());
  }, [session]);

  // Derive execution permissions from the worksheet's own target, not the
  // parent's activeTarget. This prevents a race where switching worksheets
  // briefly uses the wrong target's availableActions.
  const worksheetTarget = targetsById.get(activeWorksheet.targetResourceId) ?? null;
  const actions = worksheetTarget?.availableActions;
  const canExecute = actions?.run === true;
  const worksheetEngine = worksheetTarget?.connectionContext.engine;
  const showSqlFilePicker =
    worksheetEngine === "mysql" ||
    worksheetEngine === "postgresql" ||
    worksheetEngine === "tidb" ||
    worksheetEngine === "clickhouse";
  const canOpenSqlFile =
    showSqlFilePicker &&
    persistence.workspaceVersion !== null &&
    !persistence.workspaceProblem &&
    !persistence.workspaceConflict;
  const isRedisTarget = worksheetTarget?.capability.editorMode === "redis";
  const canPageMongo = worksheetTarget?.availableActions.mongoPaging === true;
  if (
    mongoPagedWorksheet?.id === activeWorksheet.id &&
    (mongoPagedWorksheet.targetResourceId !== activeWorksheet.targetResourceId || !canPageMongo)
  ) {
    setMongoPagedWorksheet(null);
  }
  const mongoPagingEnabled =
    canPageMongo &&
    mongoPagedWorksheet?.id === activeWorksheet.id &&
    mongoPagedWorksheet.targetResourceId === activeWorksheet.targetResourceId;
  const isSqlInsertTarget = worksheetTarget?.capability.queryKind === "sql";
  const isNativeCommandTarget =
    isRedisTarget || worksheetTarget?.capability.editorMode === "mongo";
  const worksheetTabs = isNativeCommandTarget
    ? WORKSHEET_TABS.filter((tab) => tab.id !== "savedStatements")
    : WORKSHEET_TABS;
  const displayedTab =
    isNativeCommandTarget && activeTab === "savedStatements" ? "worksheet" : activeTab;
  const activeSectionPanelId =
    displayedTab === "worksheet"
      ? "section-panel-worksheet"
      : displayedTab === "history" && canExecute
        ? "section-panel-history"
        : displayedTab === "savedStatements" && worksheetTarget
          ? "section-panel-savedStatements"
          : null;
  // Saving the visible draft is independent of server availability and result export.
  const showSqlDraftDownload =
    showSqlFilePicker && displayedTab === "worksheet" && isOrdinarySqlDraft(activeWorksheet);

  useEffect(() => {
    if (displayedTab !== "worksheet") {
      editorViewRef.current = null;
    }
  }, [displayedTab]);

  const editorResize = useEditorResize();
  const metadata = useEditorSchemaMetadata({
    session,
    schemaStore,
    activeWorksheet,
    worksheetTarget,
    isNativeCommandTarget,
    editorViewRef,
    pendingInsertEvent,
    onInsertConsumed,
    onActiveDatabaseChange,
    workspaceHydrated: persistence.workspaceHydrated,
  });

  const sqlFile = useSqlFileAndCopilot({
    session,
    targetsByIdRef,
    persistAliveRef: persistence.persistAliveRef,
    workspaceHydrated: persistence.workspaceHydrated,
    workspaceHydratedRef: persistence.workspaceHydratedRef,
    markLocalWorkspaceChanged: persistence.markLocalWorkspaceChanged,
    setWorksheetLimitReached,
    setActiveTab,
    activeWorksheetId,
    worksheetTarget,
    worksheetEngine,
    canExecute,
    canOpenSqlFile,
    showSqlDraftDownload,
    isSqlInsertTarget,
    editorViewRef,
  });

  const activateWorksheet = useCallback(
    (worksheetId: string) => {
      session.activate(worksheetId);
    },
    [session],
  );

  function editActiveStatement(statement: string) {
    persistence.markLocalWorkspaceChanged();
    session.editStatement(statement);
  }

  function loadSavedStatement(item: QuerySavedStatementRecord) {
    if (item.targetResourceId !== session.active.targetResourceId) return;
    persistence.markLocalWorkspaceChanged();
    session.loadSavedStatement(item);
    if (worksheetTarget?.connectionContext.engine === "clickhouse") setActiveTab("worksheet");
  }

  function addWorksheet() {
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    persistence.markLocalWorkspaceChanged();
    // The active worksheet's target is authoritative: the provider's selected
    // target can still be mid-sync when a palette command fires.
    session.add(session.active.targetResourceId);
  }

  function executeRetarget(worksheetId: string, newTargetId: number) {
    persistence.markLocalWorkspaceChanged();
    session.retarget(worksheetId, newTargetId);
    setRetargetDialog(null);
  }

  function closeWorksheet(id: string) {
    if (worksheets.length <= 1) return;
    const worksheet = worksheets.find((ws) => ws.id === id);
    if (!worksheet) return;
    const editorMode = targetsById.get(worksheet.targetResourceId)?.capability.editorMode;
    const nativeCommand = editorMode === "redis" || editorMode === "mongo";
    if (
      worksheet.statement.trim() !== (nativeCommand ? "" : DEFAULT_STATEMENT) ||
      worksheet.isDirty
    ) {
      setCloseConfirmDialog({ open: true, worksheetId: id });
    } else {
      executeCloseWorksheet(id);
    }
  }

  function executeCloseWorksheet(id: string) {
    persistence.markLocalWorkspaceChanged();
    session.close(id);
    setCloseConfirmDialog(null);
    setRenamingWorksheetId((current) => (current === id ? null : current));
    focusActiveTabAfterCloseRef.current = true;
  }

  function renameWorksheet(id: string, newName: string) {
    persistence.markLocalWorkspaceChanged();
    session.rename(id, newName);
    setRenamingWorksheetId(null);
  }

  function startRename(id: string, currentName: string) {
    setRenamingWorksheetId(id);
    setRenameValue(currentName);
  }

  const onFormatCommandRef = useRef<(() => void) | null>(null);

  const tabOps = useWorksheetTabOperations({
    session,
    targetsById,
    editorViewRef,
    markLocalWorkspaceChanged: persistence.markLocalWorkspaceChanged,
    setWorksheetLimitReached,
    setActiveTab,
    setRenamingWorksheetId,
    onAddWorksheet: addWorksheet,
    onFocusActiveTabAfterClose: () => {
      focusActiveTabAfterCloseRef.current = true;
    },
  });

  const resultDiffContext = useResultDiffState(worksheets, activeWorksheet);

  const historyCommands = useHistoryAndCommands({
    session,
    targetsByIdRef,
    persistAliveRef: persistence.persistAliveRef,
    activeTargetResourceId: activeTarget.resourceId,
    activeWorksheetId,
    activeWorksheetTargetResourceId: activeWorksheet.targetResourceId,
    historyReplaceStatus: activeWorksheet.history.replaceStatus,
    targetSelectionVersion,
    catalogLocation,
    onCatalogOpened,
    pendingPreviewEvent,
    onPreviewConsumed,
    onActiveTargetChange,
    markLocalWorkspaceChanged: persistence.markLocalWorkspaceChanged,
    setWorksheetLimitReached,
    setActiveTab,
    onAddWorksheet: addWorksheet,
    onDuplicateWorksheet: tabOps.duplicateActiveWorksheet,
    onPreviousWorksheet: tabOps.activatePreviousWorksheet,
    onNextWorksheet: tabOps.activateNextWorksheet,
    onOpenTeamSnippets: () => tabOps.setTeamSnippetsOpen(true),
    onFormatWorksheet: () => onFormatCommandRef.current?.(),
  });

  const execution = useWorksheetExecution({
    session,
    activeWorksheet,
    activeWorksheetId,
    activeWorksheetRef,
    worksheetTarget,
    targetsById,
    canExecute,
    isRedisTarget,
    isPostgresTarget: metadata.isPostgresTarget,
    mongoPagingEnabled,
    editorViewRef,
    persistAliveRef: persistence.persistAliveRef,
    markLocalWorkspaceChanged: persistence.markLocalWorkspaceChanged,
    refreshHistory: historyCommands.refreshHistory,
  });

  useEffect(() => {
    onFormatCommandRef.current =
      canExecute &&
      !isNativeCommandTarget &&
      !activeWorksheet.isExecuting &&
      activeWorksheet.explain.status !== "loading"
        ? () => {
            setActiveTab("worksheet");
            void execution.handleFormat();
          }
        : null;
  });

  const editorThemePreference = normalizeEditorTheme(
    theme === "system" ? (resolvedTheme ?? "system") : theme,
  );

  // Reconcile split-pane secondary worksheet against current open tabs so
  // closing or activating tabs never displays a stale or duplicated pane.
  const otherWorksheets = useMemo(
    () => worksheets.filter((ws) => ws.id !== activeWorksheetId),
    [worksheets, activeWorksheetId],
  );
  if (splitWorksheetId !== null && otherWorksheets.length === 0) {
    setSplitWorksheetId(null);
  }
  const secondaryWorksheet = useMemo(() => {
    if (!splitWorksheetId || otherWorksheets.length === 0) return null;
    return (
      otherWorksheets.find((ws) => ws.id === splitWorksheetId) ??
      otherWorksheets[0] ??
      null
    );
  }, [splitWorksheetId, otherWorksheets]);

  const handleToggleSplit = useCallback(() => {
    if (secondaryWorksheet) {
      setSplitWorksheetId(null);
      return;
    }
    if (otherWorksheets.length > 0) {
      setSplitWorksheetId(otherWorksheets[0]!.id);
      setActiveTab("worksheet");
      return;
    }
    const created = session.addBackground(activeWorksheet.targetResourceId);
    if (!created) {
      setWorksheetLimitReached(true);
      return;
    }
    persistence.markLocalWorkspaceChanged();
    setSplitWorksheetId(created.id);
    setActiveTab("worksheet");
  }, [
    secondaryWorksheet,
    otherWorksheets,
    session,
    activeWorksheet.targetResourceId,
    persistence,
  ]);

  const handleSwapSplitPanes = useCallback(() => {
    if (!secondaryWorksheet) return;
    const prevActiveId = activeWorksheetId;
    const nextPrimaryId = secondaryWorksheet.id;
    activateWorksheet(nextPrimaryId);
    setSplitWorksheetId(prevActiveId);
  }, [secondaryWorksheet, activeWorksheetId, activateWorksheet]);

  const handlePromoteSecondary = useCallback(() => {
    if (!secondaryWorksheet) return;
    const nextPrimaryId = secondaryWorksheet.id;
    setSplitWorksheetId(null);
    activateWorksheet(nextPrimaryId);
  }, [secondaryWorksheet, activateWorksheet]);

  const handleEditSecondaryStatement = useCallback(
    (worksheetId: string, statement: string) => {
      persistence.markLocalWorkspaceChanged();
      session.editStatementFor(worksheetId, statement);
    },
    [persistence, session],
  );

  return (
    <section
      aria-label={t("editor.worksheetTab")}
      className="flex min-w-0 max-w-full flex-col rounded-xl border border-border bg-card"
    >
      <WorkspaceStatusBanners
        workspaceConflict={persistence.workspaceConflict}
        workspaceProblem={persistence.workspaceProblem}
        worksheetLimitReached={worksheetLimitReached}
        handoffLimitBlocked={blockedHandoff !== null}
        onRetryBlockedHandoff={
          blockedHandoff ? () => void applyPendingHandoff(blockedHandoff) : undefined
        }
        onDismissBlockedHandoff={
          blockedHandoff
            ? () => {
                if (blockedHandoff.handoffToken) {
                  clearQueryWorkbenchHandoff(blockedHandoff.handoffToken);
                }
                const dismissedId = blockedHandoff.id;
                setBlockedHandoff(null);
                setWorksheetLimitReached(false);
                onHandoffConsumed?.(dismissedId);
              }
            : undefined
        }
        sqlFileNotice={sqlFile.sqlFileNotice}
        activeWorksheet={activeWorksheet}
        onReloadWorkspace={() => void persistence.loadWorkspace(true)}
        onRetryWorkspaceProblem={() =>
          persistence.workspaceProblem === "load"
            ? void persistence.loadWorkspace()
            : persistence.setWorkspaceProblem(null)
        }
      />

      <WorksheetTabBar
        worksheets={worksheets}
        activeWorksheet={activeWorksheet}
        activeWorksheetId={activeWorksheetId}
        renamingWorksheetId={renamingWorksheetId}
        renameValue={renameValue}
        showSqlFilePicker={showSqlFilePicker}
        canOpenSqlFile={canOpenSqlFile}
        isReadingSqlFile={sqlFile.isReadingSqlFile}
        sqlFileInputRef={sqlFile.sqlFileInputRef}
        showSqlDraftDownload={showSqlDraftDownload}
        worksheetTarget={worksheetTarget}
        targetsById={targetsById}
        worksheetEngine={worksheetEngine}
        isSqlInsertTarget={isSqlInsertTarget}
        resolvedSchema={metadata.resolvedSchema}
        teamSnippetsOpen={tabOps.teamSnippetsOpen}
        onTeamSnippetsOpenChange={tabOps.setTeamSnippetsOpen}
        onInsertTeamSnippet={tabOps.insertSnippetAtCursor}
        onOpenTeamSnippetInNewTab={tabOps.openSnippetInNewTab}
        onActivateWorksheet={activateWorksheet}
        onAddWorksheet={addWorksheet}
        onDuplicateWorksheet={tabOps.duplicateActiveWorksheet}
        onCloseOtherTabs={tabOps.requestCloseOtherTabs}
        onCloseTabsToRight={tabOps.requestCloseTabsToRight}
        onCloseWorksheet={closeWorksheet}
        onStartRename={startRename}
        onRenameValueChange={setRenameValue}
        onCommitRename={renameWorksheet}
        onCancelRename={() => setRenamingWorksheetId(null)}
        onChooseSqlFile={() => sqlFile.chooseSqlFile()}
        onSqlFileInputChange={sqlFile.handleSqlFileInputChange}
        onDownloadSqlDraft={sqlFile.downloadSqlDraft}
        splitOpen={secondaryWorksheet !== null}
        onToggleSplit={handleToggleSplit}
      />

      <div
        id="worksheet-content"
        role="tabpanel"
        aria-labelledby={`ws-tab-${activeWorksheetId}`}
        className="flex min-w-0 max-w-full flex-col"
      >
        <WorksheetSectionHeader
          worksheetTabs={worksheetTabs}
          displayedTab={displayedTab}
          activeSectionPanelId={activeSectionPanelId}
          aiExecutionId={aiExecutionId}
          activeTargetResourceId={activeWorksheet.targetResourceId}
          isRedisTarget={isRedisTarget}
          canImportReview={sqlFile.canImportReview}
          onSelectTab={historyCommands.selectWorksheetTab}
          onImportReview={sqlFile.chooseSqlFile}
        />

        <TargetContextControls
          worksheetTarget={worksheetTarget}
          activeTarget={activeTarget}
          activeWorksheet={activeWorksheet}
          schemaStore={schemaStore}
          isRedisTarget={isRedisTarget}
          mongoPagingEnabled={mongoPagingEnabled}
          isPostgresTarget={metadata.isPostgresTarget}
          pgConnections={metadata.pgConnections}
          activeConnection={metadata.activeConnection}
          resolvedSchema={metadata.resolvedSchema}
          activeSchemaListing={metadata.activeSchemaListing}
          effectiveCompletionDatabase={metadata.effectiveCompletionDatabase}
          onOpenRedisKey={(key) => {
            if (!session.add(activeWorksheet.targetResourceId)) {
              setWorksheetLimitReached(true);
              return;
            }
            editActiveStatement(`GET ${key}`);
            setActiveTab("worksheet");
            historyCommands.pendingEditorFocusRef.current = true;
          }}
          onMongoPagingChange={(checked) =>
            setMongoPagedWorksheet(
              checked
                ? { id: activeWorksheet.id, targetResourceId: activeWorksheet.targetResourceId }
                : null,
            )
          }
          onDatabaseSelect={(database) => {
            persistence.markLocalWorkspaceChanged();
            if (metadata.isPostgresTarget) {
              session.selectConnection(activeWorksheet.id, database);
            } else {
              session.setActiveDatabase(database);
            }
          }}
          onSchemaSelect={(schema) => {
            persistence.markLocalWorkspaceChanged();
            session.selectSchema(activeWorksheet.id, schema);
          }}
          onInsertQuickObject={({ database, name, schema }) => {
            const view = editorViewRef.current;
            if (!view) return;
            const text = objectIdentifier({
              database,
              name,
              activeDatabase: activeWorksheet.activeDatabase,
              schema,
              activeSchema: metadata.resolvedSchema,
              dialect: metadata.isPostgresTarget ? "postgresql" : "mysql",
            });
            insertIdentifierAtSelection(view, text);
          }}
          onOpenRetargetDialog={() =>
            setRetargetDialog({
              open: true,
              worksheetId: activeWorksheet.id,
              newTargetId: activeTarget.resourceId,
            })
          }
          onChooseTarget={onChooseTarget}
        />

        {displayedTab === "worksheet" ? (
          <div
            className={
              secondaryWorksheet
                ? "grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2"
                : "min-w-0"
            }
          >
            {canExecute ? (
              <div
                id="section-panel-worksheet"
                role="tabpanel"
                aria-labelledby="section-tab-worksheet"
                className="min-w-0"
              >
                <ReadyWorksheet
                  key={
                    worksheetTarget?.clickHouseGeneration &&
                    `${worksheetTarget.resourceId}:${worksheetTarget.clickHouseGeneration}`
                  }
                  worksheetId={activeWorksheet.id}
                  statement={activeWorksheet.statement}
                  onStatementChange={editActiveStatement}
                  parameters={activeWorksheet.parameters}
                  parameterValues={activeWorksheet.parameterValues}
                  onParameterValueChange={(name, value) => session.setParameterValue(name, value)}
                  templateMode={execution.templateMode}
                  templateFieldErrors={activeWorksheet.templateFieldErrors}
                  maxRows={activeWorksheet.maxRows}
                  onMaxRowsChange={(value) => {
                    const next = normalizeMaxRows(value, activeWorksheet.maxRows);
                    persistMaxRows(next);
                    session.setMaxRows(activeWorksheet.id, next);
                  }}
                  onMaxRowsDraftValidityChange={execution.setMaxRowsDraftValidity}
                  runEnabled={execution.runEnabled}
                  isExecuting={activeWorksheet.isExecuting}
                  onRun={execution.handleRun}
                  onRunBatch={execution.handleRunBatch}
                  batch={session.activeBatch}
                  onCancel={() => session.cancel()}
                  onRefreshCancellation={() => session.refreshCancellation()}
                  cancellation={activeWorksheet.cancellation}
                  explainEnabled={
                    !execution.templateMode &&
                    actions?.explain === true &&
                    activeWorksheet.statement.trim() !== ""
                  }
                  exportEnabled={actions?.export === true}
                  explainState={activeWorksheet.explain}
                  onExplain={execution.handleExplain}
                  onCloseExplain={() => session.closeExplain()}
                  onFormat={isNativeCommandTarget ? undefined : () => void execution.handleFormat()}
                  onRequestExport={
                    !execution.templateMode &&
                    actions?.run === true &&
                    (operatorIdentity?.role === "admin" ||
                      operatorIdentity?.role === "editor" ||
                      operatorIdentity?.role === "operator") &&
                    activeWorksheet.statement.trim() !== "" &&
                    (worksheetTarget?.connectionContext.engine === "mysql" ||
                      worksheetTarget?.connectionContext.engine === "tidb" ||
                      worksheetTarget?.connectionContext.engine === "postgresql")
                      ? () => {
                          saveDataExportDraft({
                            targetResourceId: activeWorksheet.targetResourceId,
                            databaseName: activeWorksheet.activeDatabase ?? undefined,
                            schemaName:
                              worksheetTarget.connectionContext.engine === "postgresql"
                                ? (metadata.resolvedSchema ?? undefined)
                                : undefined,
                            statement: activeWorksheet.statement,
                          });
                          router.push("/query/exports");
                        }
                      : undefined
                  }
                  onEditorView={(view) => {
                    editorViewRef.current = view;
                  }}
                  formatError={activeWorksheet.formatError}
                  clickHouseNamespace={
                    clickHouseCatalog &&
                    worksheetTarget?.resourceId === clickHouseCatalog.identity.targetId &&
                    worksheetTarget.clickHouseGeneration === clickHouseCatalog.identity.generation
                      ? clickHouseCatalog.namespace
                      : undefined
                  }
                  engine={targetsById.get(activeWorksheet.targetResourceId)?.connectionContext.engine}
                  themePreference={editorThemePreference}
                  editorHeight={editorResize.editorHeight}
                  isResizingEditor={editorResize.isResizingEditor}
                  onEditorResizePointerDown={editorResize.handleEditorResizePointerDown}
                  onEditorResizeHandleRef={editorResize.handleEditorResizeHandleRef}
                  onEditorResizeCommit={editorResize.handleEditorResizeCommit}
                  result={activeWorksheet.result}
                  error={activeWorksheet.error}
                  errorScope={activeWorksheet.errorScope}
                  isSqlInsertTarget={isSqlInsertTarget}
                  schemaStore={schemaStore}
                  targetId={activeWorksheet.targetResourceId}
                  activeDatabase={activeWorksheet.activeDatabase}
                  completionDatabase={metadata.effectiveCompletionDatabase}
                  activeSchema={metadata.resolvedSchema}
                  metadataError={metadata.metadataError}
                  onRetryMetadata={metadata.retryMetadata}
                  previewProvenance={activeWorksheet.previewProvenance}
                  relatedRecords={activeWorksheet.relatedRecords}
                  onRelatedRecordsNavigate={(foreignKey, localValues) =>
                    session.navigateRelated(foreignKey, localValues)
                  }
                  onCloseRelatedRecords={() => session.closeRelatedRecords()}
                  currentPage={activeWorksheet.currentPage}
                  resultPagination={activeWorksheet.resultPagination}
                  pageSize={activeWorksheet.pageSize}
                  onNextPage={execution.handleNextPage}
                  onPreviousPage={execution.handlePreviousPage}
                  onPageSizeChange={execution.handlePageSizeChange}
                  resultDiffContext={resultDiffContext}
                />
              </div>
            ) : (
              <LockedWorksheetPanel canRun={Boolean(actions?.run)} />
            )}

            {secondaryWorksheet ? (
              <SplitWorksheetPane
                secondaryWorksheet={secondaryWorksheet}
                candidateWorksheets={otherWorksheets}
                secondaryTarget={
                  targetsById.get(secondaryWorksheet.targetResourceId) ?? null
                }
                themePreference={editorThemePreference}
                editorHeight={editorResize.editorHeight}
                onSelectSecondary={(id) => setSplitWorksheetId(id)}
                onEditStatement={handleEditSecondaryStatement}
                onSwapPanes={handleSwapSplitPanes}
                onPromoteToPrimary={handlePromoteSecondary}
                onCloseSplit={() => setSplitWorksheetId(null)}
              />
            ) : null}
          </div>
        ) : displayedTab === "history" && canExecute ? (
          <div
            id="section-panel-history"
            role="tabpanel"
            aria-labelledby="section-tab-history"
            className="min-w-0"
            key={JSON.stringify([
              activeWorksheet.id,
              activeWorksheet.history.boundTargetId,
              activeWorksheet.history.boundDatabase,
            ])}
            ref={historyCommands.historyPanelRef}
            tabIndex={-1}
          >
            <QueryHistoryPanel
              status={activeWorksheet.history.replaceStatus}
              items={activeWorksheet.history.items}
              error={activeWorksheet.history.replaceError}
              onRetry={() => {
                historyCommands.historyPanelRef.current?.focus();
                void historyCommands.refreshHistory(activeWorksheet.id);
              }}
              nextCursor={activeWorksheet.history.nextCursor}
              filter={activeWorksheet.history.pendingFilters}
              isLoadingMore={activeWorksheet.history.appendStatus === "loading"}
              appendError={activeWorksheet.history.appendError}
              onApplyFilter={(filter) => {
                const status = HISTORY_STATUS_OPTIONS.find((option) => option === filter.status);
                historyCommands.applyFilters({
                  ...(status ? { status } : {}),
                  ...(filter.from ? { from: filter.from } : {}),
                  ...(filter.to ? { to: filter.to } : {}),
                });
              }}
              onClearFilter={historyCommands.clearFilters}
              onLoadMore={() => void historyCommands.loadMoreHistory(activeWorksheet.id)}
              detailExecution={
                activeWorksheet.history.items.find(
                  (item): item is QueryExecutionHistoryExecution =>
                    item.kind === "execution" &&
                    item.id === activeWorksheet.history.selectedRecordId,
                ) ?? null
              }
              canInsertSqlDraft={isSqlInsertTarget}
              onOpenDetail={historyCommands.openHistoryDetail}
              onCloseDetail={historyCommands.closeHistoryDetail}
              onRestoreStatement={historyCommands.restoreHistoryStatement}
              restoreError={historyCommands.historyRestoreError}
              isRestoringStatement={historyCommands.isRestoringHistoryStatement}
              restoreBlocked={worksheets.length >= MAX_WORKSHEETS}
            />
          </div>
        ) : displayedTab === "savedStatements" && worksheetTarget ? (
          <div
            id="section-panel-savedStatements"
            role="tabpanel"
            aria-labelledby="section-tab-savedStatements"
            className="min-w-0"
          >
            <QuerySavedStatements
              clickHouse={worksheetTarget.connectionContext.engine === "clickhouse"}
              clickHouseGeneration={
                worksheetTarget.availableActions.saveSheet
                  ? worksheetTarget.clickHouseGeneration
                  : undefined
              }
              targetResourceId={activeWorksheet.targetResourceId}
              database={
                metadata.isPostgresTarget
                  ? (activeWorksheet.activeDatabase ?? undefined)
                  : undefined
              }
              schema={
                metadata.isPostgresTarget
                  ? (activeWorksheet.activeSchema ?? undefined)
                  : undefined
              }
              currentStatement={activeWorksheet.statement}
              onStatementLoad={loadSavedStatement}
            />
          </div>
        ) : null}
      </div>

      <RetargetConfirmDialog
        retargetDialog={retargetDialog}
        latchedRetargetDialog={latchedRetargetDialog}
        worksheets={worksheets}
        targetsById={targetsById}
        onClose={() => setRetargetDialog(null)}
        onClearLatched={clearLatchedRetargetDialog}
        onConfirm={executeRetarget}
      />

      <CloseWorksheetConfirmDialog
        closeConfirmDialog={closeConfirmDialog}
        onClose={() => setCloseConfirmDialog(null)}
        onConfirm={executeCloseWorksheet}
      />

      <CloseManyWorksheetsConfirmDialog
        state={tabOps.closeManyDialog}
        onClose={() => tabOps.setCloseManyDialog(null)}
        onConfirm={tabOps.executeCloseMany}
      />
    </section>
  );
}
