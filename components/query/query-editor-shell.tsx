"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "@/lib/link";
import { useTranslations } from "use-intl";
import { useTheme } from "next-themes";
import { CheckCircle2 } from "lucide-react";
import type { EditorView } from "@codemirror/view";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { useInvalidatePendingApprovals } from "@/components/providers/pending-approvals-provider";
import { Badge } from "@/components/ui/badge";
import {
  QueryAccessRequestDialog,
  type QueryAccessTargetOption,
} from "@/components/query/query-access-request-dialog";
import { QueryHistoryPanel } from "@/components/query/query-history-panel";
import type { DisclosureRevealTarget } from "@/components/query/query-result-table";
import { QuerySavedStatements } from "@/components/query/query-saved-statements";
import { ReadyWorksheet } from "@/components/query/query-worksheet-panels";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  clearPendingQuerySql,
  peekPendingQuerySql,
  type PendingSqlHandoff,
} from "@/lib/byoa-sql-handoff";
import {
  getMaxRows,
  getPageSize,
  normalizeEditorTheme,
  normalizeMaxRows,
  setMaxRows as persistMaxRows,
} from "@/lib/query-editor-preferences";
import {
  clearQueryWorkbenchHandoff,
  peekQueryWorkbenchHandoff,
} from "@/lib/query-workbench-handoff";
import {
  formatSmartIdentifierInsert,
  insertIdentifierAtSelection,
  objectIdentifier,
} from "@/lib/query-identifiers";
import { findMongoValuePlaceholderRange } from "@/lib/sql-run-scope";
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
  DataExportTicket,
  DataExportWorkbenchDraft,
} from "@/types/data-export";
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
  sqlFileScope,
  WORKSHEET_TABS,
  type SqlFileNotice,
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

const CreateDataExportDialog = lazy(() =>
  import("@/components/query/data-exports/create-data-export-dialog").then((mod) => ({
    default: mod.CreateDataExportDialog,
  })),
);

export type WorkbenchDraftCommandEvent = {
  readonly id: number;
  readonly targetId: number;
  readonly mode: "replace" | "insert";
  readonly text: string;
  readonly openNewTab?: boolean;
};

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
  /** Explorer command/identifier prefill events (Redis/MongoDB/ClickHouse). */
  pendingDraftCommandEvent?: WorkbenchDraftCommandEvent | null;
  onDraftCommandConsumed?: () => void;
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
  pendingDraftCommandEvent,
  onDraftCommandConsumed,
  initialSqlHandoff,
  onHandoffConsumed,
}: QueryEditorShellProps) {
  const t = useTranslations("queryWorkbench");
  const invalidatePendingApprovals = useInvalidatePendingApprovals();
  const { identity: operatorIdentity, loading: operatorLoading } = useOperatorSession();
  const operatorScope = deriveOperatorStorageScope(operatorIdentity);
  const operatorScopeRef = useRef(operatorScope);
  operatorScopeRef.current = operatorScope;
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
  const [revealRequestDialog, setRevealRequestDialog] = useState<{
    readonly target: QueryAccessTargetOption;
    readonly databaseName: string;
    readonly schemaName: string;
    readonly objectName: string;
    readonly columnName: string;
  } | null>(null);
  const [revealSubmittedNotice, setRevealSubmittedNotice] = useState<{
    readonly targetId: number;
    readonly requestId: number;
  } | null>(null);
  const exportSessionSeqRef = useRef(0);
  const activeExportSessionIdRef = useRef<number | null>(null);
  const [exportDialogSession, setExportDialogSession] = useState<{
    readonly sessionId: number;
    readonly draft: DataExportWorkbenchDraft;
  } | null>(null);
  const [exportCreatedBanner, setExportCreatedBanner] =
    useState<DataExportTicket | null>(null);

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
  const displayedTabRef = useRef<WorksheetTab>("worksheet");
  const pendingPlaceholderSelectRef = useRef<{
    readonly worksheetId: string;
    readonly targetResourceId: number;
    readonly expectedStatement: string;
  } | null>(null);

  const tryApplyPendingPlaceholderSelection = useCallback(
    (view: EditorView | null): boolean => {
      const pending = pendingPlaceholderSelectRef.current;
      if (!pending || !view) return false;
      if (displayedTabRef.current !== "worksheet") {
        return false;
      }
      if (view.dom && !view.dom.isConnected) {
        return false;
      }
      const current = session.active;
      const currentEngine = targetsByIdRef.current.get(
        current.targetResourceId,
      )?.connectionContext.engine;
      if (
        currentEngine !== "mongodb" ||
        current.id !== pending.worksheetId ||
        current.targetResourceId !== pending.targetResourceId ||
        current.statement !== pending.expectedStatement
      ) {
        pendingPlaceholderSelectRef.current = null;
        return false;
      }
      const docText = view.state.doc.toString();
      if (docText !== pending.expectedStatement) {
        return false;
      }
      const range = findMongoValuePlaceholderRange(docText);
      pendingPlaceholderSelectRef.current = null;
      if (!range) return false;
      view.focus();
      view.dispatch({
        selection: { anchor: range.from, head: range.to },
        scrollIntoView: true,
      });
      return true;
    },
    [session],
  );

  const handleEditorDocumentSync = useCallback(
    (view: EditorView) => {
      if (!pendingPlaceholderSelectRef.current) return;
      queueMicrotask(() => {
        if (editorViewRef.current !== view) return;
        tryApplyPendingPlaceholderSelection(view);
      });
    },
    [tryApplyPendingPlaceholderSelection],
  );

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

  // Hydrate slow-query / deep-link / ER JOIN SQL & database handoff once workspace
  // hydration settles so late GET /query-workspace never overwrites the draft.
  // Strictly NEVER auto-executes and NEVER mutates or rebinds an existing custom
  // worksheet (or mutates any tab at tab capacity)!
  type PendingHandoff = {
    readonly id: number;
    readonly targetId: number;
    readonly database?: string;
    readonly schema?: string;
    readonly sql?: string;
    readonly handoffToken?: string;
    readonly usesPendingQuerySql?: boolean;
  };
  const [blockedHandoff, setBlockedHandoff] = useState<PendingHandoff | null>(null);
  const [handoffCapacityBlocked, setHandoffCapacityBlocked] = useState(false);
  const [handoffSqlFileNotice, setHandoffSqlFileNotice] = useState<{
    kind: SqlFileNotice;
    scope: string;
  } | null>(null);
  const handoffConsumedKeyRef = useRef<string | null>(null);

  useEffect(
    () =>
      session.subscribe(() => {
        const scope = sqlFileScope(session.active);
        setHandoffSqlFileNotice((notice) => (notice?.scope === scope ? notice : null));
      }),
    [session],
  );

  const applyPendingHandoff = useCallback(
    (handoff: PendingHandoff): boolean => {
      const targetRecord = targetsByIdRef.current.get(handoff.targetId);
      const targetEngine = targetRecord?.connectionContext.engine;
      const targetIsPg = targetEngine === "postgresql";

      const hasCustomSqlFor = (ws: Worksheet): boolean =>
        ws.statement.trim() !== "" &&
        ws.statement.trim() !== DEFAULT_STATEMENT.trim();

      const effectiveSchemaOf = (ws: Worksheet): string | null => {
        if (!targetIsPg) return null;
        return (
          ws.activeSchema?.trim() ||
          targetRecord?.connections?.find((row) => row.database === ws.activeDatabase)
            ?.defaultSchema?.trim() ||
          null
        );
      };

      const bindingConflicts = (
        ws: Worksheet,
        desiredDb: string | undefined,
        desiredSchema: string | undefined,
      ): boolean => {
        if (desiredDb && ws.activeDatabase !== desiredDb) {
          return true;
        }
        if (
          targetIsPg &&
          desiredSchema &&
          effectiveSchemaOf(ws) !== desiredSchema
        ) {
          return true;
        }
        return false;
      };

      const validateCoordinatedPendingSql = (
        pending: PendingSqlHandoff | null,
      ):
        | { kind: "none" }
        | { kind: "mismatch" }
        | {
            kind: "matched";
            sql: string;
            database: string | null;
            schema: string | null;
          } => {
        if (!pending || handoff.handoffToken || handoff.sql || !pending.queryBinding) {
          return { kind: "none" };
        }
        if (!targetRecord || targetRecord.capability.queryKind !== "sql") {
          return { kind: "mismatch" };
        }
        const binding = pending.queryBinding;
        if (binding.targetId !== handoff.targetId) {
          return { kind: "mismatch" };
        }
        if (binding.engine != null && binding.engine !== targetEngine) {
          return { kind: "mismatch" };
        }
        const bindingDb = binding.database?.trim() || null;
        const urlDb = handoff.database?.trim() || null;
        if (bindingDb !== null && urlDb !== null && bindingDb !== urlDb) {
          return { kind: "mismatch" };
        }
        const effectiveDb = bindingDb ?? urlDb;
        if (targetIsPg) {
          if (!effectiveDb) return { kind: "mismatch" };
          const pgConns = targetRecord.connections ?? [];
          const dbValid =
            pgConns.length === 0 ||
            pgConns.some(
              (row) => row.enabled !== false && row.database === effectiveDb,
            );
          if (!dbValid) return { kind: "mismatch" };
          const bindingSchema = binding.schema?.trim() || null;
          const urlSchema = handoff.schema?.trim() || null;
          if (bindingSchema !== null && urlSchema !== null && bindingSchema !== urlSchema) {
            return { kind: "mismatch" };
          }
          const defaultSchema =
            pgConns
              .find((row) => row.database === effectiveDb)
              ?.defaultSchema?.trim() || null;
          if (bindingSchema === null && (urlSchema !== null || defaultSchema !== null)) {
            return { kind: "mismatch" };
          }
          return {
            kind: "matched",
            sql: pending.sql,
            database: effectiveDb,
            schema: bindingSchema ?? urlSchema ?? defaultSchema,
          };
        }
        return {
          kind: "matched",
          sql: pending.sql,
          database: effectiveDb,
          schema: null,
        };
      };

      const pendingScopedSql = operatorScopeRef.current
        ? peekPendingQuerySql(operatorScopeRef.current)
        : null;
      const coordinated = validateCoordinatedPendingSql(pendingScopedSql);

      const isFreshBlankTab = (ws: Worksheet): boolean =>
        ws.targetResourceId === handoff.targetId &&
        !hasCustomSqlFor(ws) &&
        !ws.isDirty &&
        ((ws.activeDatabase === null && ws.activeSchema === null) ||
          (session.list.length === 1 && ws.id === session.activeId));

      if (coordinated.kind === "matched") {
        const currentWs = session.active;
        const reusableBlankTab = isFreshBlankTab(currentWs)
          ? currentWs
          : undefined;

        if (!reusableBlankTab) {
          if (session.list.length >= MAX_WORKSHEETS) {
            setWorksheetLimitReached(true);
            setBlockedHandoff({
              id: handoff.id,
              targetId: handoff.targetId,
              ...(coordinated.database ? { database: coordinated.database } : {}),
              ...(coordinated.schema ? { schema: coordinated.schema } : {}),
              usesPendingQuerySql: true,
            });
            return false;
          }
          const restored = session.restoreDraft(
            {
              targetId: handoff.targetId,
              statement: coordinated.sql,
              activeDatabase:
                targetEngine === "clickhouse"
                  ? null
                  : coordinated.database,
              activeSchema: targetIsPg ? coordinated.schema : null,
            },
            { enforceWorkspaceBudget: true },
          );
          if (!restored) {
            setHandoffCapacityBlocked(true);
            setHandoffSqlFileNotice({
              kind: "capacity",
              scope: sqlFileScope(session.active),
            });
            return false;
          }
        } else {
          if (reusableBlankTab.id !== session.activeId) {
            session.activate(reusableBlankTab.id);
          }
          if (coordinated.database) {
            if (targetIsPg) {
              session.selectConnection(reusableBlankTab.id, coordinated.database);
              if (coordinated.schema) {
                session.selectSchema(reusableBlankTab.id, coordinated.schema);
              }
            } else if (targetEngine !== "clickhouse") {
              session.setActiveDatabase(coordinated.database);
            }
          } else if (targetIsPg && coordinated.schema) {
            session.selectSchema(reusableBlankTab.id, coordinated.schema);
          }
          session.editStatementFor(reusableBlankTab.id, coordinated.sql);
        }

        clearPendingQuerySql(operatorScopeRef.current);
        setBlockedHandoff(null);
        setHandoffCapacityBlocked(false);
        setHandoffSqlFileNotice(null);
        setWorksheetLimitReached(false);
        persistence.markLocalWorkspaceChanged();
        setActiveTab("worksheet");
        onHandoffConsumed?.(handoff.id);
        return true;
      }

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
      let reusableWs: Worksheet | undefined;
      if (resolvedSql) {
        if (targetMatchesCurrent && isFreshBlankTab(currentWs)) {
          reusableWs = currentWs;
        }
      } else {
        const candidates = targetMatchesCurrent
          ? [currentWs, ...session.list.filter((w) => w.id !== currentWs.id && w.targetResourceId === handoff.targetId)]
          : session.list.filter((w) => w.targetResourceId === handoff.targetId);
        reusableWs =
          candidates.find(
            (w) => !bindingConflicts(w, resolvedDatabase, resolvedSchema),
          ) ?? candidates.find(isFreshBlankTab);
      }
      const needsNewTab = !reusableWs;

      let wsId = reusableWs?.id ?? session.activeId;
      let createdWs: (typeof session.list)[number] | null = null;
      let openedNewTab = false;
      if (needsNewTab) {
        const created = session.add(handoff.targetId);
        if (!created) {
          // Strictly abort at MAX_WORKSHEETS before mutating any existing tab
          // (including DB-only links for a different target/database/schema) or clearing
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
      } else if (reusableWs && reusableWs.id !== session.activeId) {
        session.activate(reusableWs.id);
      }

      const targetWs =
        createdWs ??
        session.list.find((w) => w.id === wsId) ??
        reusableWs;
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
      } else if (targetIsPg && resolvedSchema) {
        let effectiveDb = targetWs.activeDatabase;
        let selectedConn = false;
        if (!effectiveDb) {
          const enabledPgConns = (targetRecord?.connections ?? []).filter(
            (row) => row.enabled !== false && row.database.trim() !== "",
          );
          if (enabledPgConns.length === 1) {
            session.selectConnection(wsId, enabledPgConns[0]!.database);
            effectiveDb = enabledPgConns[0]!.database;
            selectedConn = true;
            mutated = true;
          }
        }
        if (
          openedNewTab ||
          selectedConn ||
          targetWs.activeSchema !== resolvedSchema
        ) {
          session.selectSchema(wsId, resolvedSchema);
          mutated = true;
        }
      }

      if (resolvedSql && targetWs.statement !== resolvedSql) {
        session.editStatementFor(wsId, resolvedSql);
        mutated = true;
      }

      if (handoff.handoffToken) {
        clearQueryWorkbenchHandoff(handoff.handoffToken);
      }
      setBlockedHandoff(null);
      setHandoffCapacityBlocked(false);
      setHandoffSqlFileNotice(null);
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
    if (operatorLoading) return;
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
    operatorLoading,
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
  displayedTabRef.current = displayedTab;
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
      pendingPlaceholderSelectRef.current = null;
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
    deferPendingSqlHandoff: Boolean(
      initialSqlHandoff || blockedHandoff || handoffCapacityBlocked,
    ),
  });

  const activateWorksheet = useCallback(
    (worksheetId: string) => {
      session.activate(worksheetId);
    },
    [session],
  );

  function editActiveStatement(statement: string) {
    pendingPlaceholderSelectRef.current = null;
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
    pendingPlaceholderSelectRef.current = null;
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

  const handleRequestDisclosureReveal = useCallback(
    (payload: DisclosureRevealTarget) => {
      const targetRecord =
        (payload.targetResourceId !== undefined
          ? targetsByIdRef.current.get(payload.targetResourceId)
          : undefined) ?? worksheetTarget;
      if (!targetRecord || !targetRecord.availableActions.run) return;
      const nonEmpty = (value: string | null | undefined): string | undefined =>
        value !== undefined && value !== null && value.length > 0 ? value : undefined;
      const databaseName =
        nonEmpty(payload.databaseName) ??
        nonEmpty(activeWorksheet.result?.context?.database) ??
        nonEmpty(activeWorksheet.activeDatabase) ??
        nonEmpty(metadata.effectiveCompletionDatabase) ??
        "";
      const schemaName =
        nonEmpty(payload.schemaName) ??
        nonEmpty(activeWorksheet.result?.context?.schema) ??
        (metadata.isPostgresTarget ? (nonEmpty(metadata.resolvedSchema) ?? "") : "");
      setRevealRequestDialog({
        target: targetRecord,
        databaseName,
        schemaName,
        objectName: payload.objectName,
        columnName: payload.columnName,
      });
    },
    [
      activeWorksheet.activeDatabase,
      activeWorksheet.result?.context?.database,
      activeWorksheet.result?.context?.schema,
      metadata.effectiveCompletionDatabase,
      metadata.isPostgresTarget,
      metadata.resolvedSchema,
      worksheetTarget,
    ],
  );

  const lastDraftCommandIdRef = useRef(0);
  useEffect(() => {
    if (
      !pendingDraftCommandEvent ||
      pendingDraftCommandEvent.id === lastDraftCommandIdRef.current
    ) {
      return;
    }
    lastDraftCommandIdRef.current = pendingDraftCommandEvent.id;
    onDraftCommandConsumed?.();

    const { targetId, mode, text, openNewTab } = pendingDraftCommandEvent;
    const targetEngine = targetsByIdRef.current.get(targetId)?.connectionContext.engine;
    const hasMongoPlaceholder =
      targetEngine === "mongodb" &&
      mode === "replace" &&
      findMongoValuePlaceholderRange(text) !== null;
    const armPlaceholderSelect = (worksheetId: string, boundTargetId: number) => {
      if (hasMongoPlaceholder) {
        pendingPlaceholderSelectRef.current = {
          worksheetId,
          targetResourceId: boundTargetId,
          expectedStatement: text,
        };
      } else {
        pendingPlaceholderSelectRef.current = null;
      }
    };
    const activeBusy =
      session.active.isExecuting || session.active.explain.status === "loading";
    if (
      openNewTab ||
      (session.active.targetResourceId === targetId && activeBusy)
    ) {
      if (!session.add(targetId)) {
        setWorksheetLimitReached(true);
        return;
      }
      persistence.markLocalWorkspaceChanged();
      session.editStatement(text);
      armPlaceholderSelect(session.active.id, targetId);
      setActiveTab("worksheet");
      if (!hasMongoPlaceholder) {
        historyCommands.pendingEditorFocusRef.current = true;
      }
      return;
    }

    if (session.active.targetResourceId !== targetId) {
      return;
    }
    setActiveTab("worksheet");
    if (mode === "insert") {
      pendingPlaceholderSelectRef.current = null;
      const view = editorViewRef.current;
      if (view) {
        insertIdentifierAtSelection(view, text);
        return;
      }
      const existing = session.active.statement;
      const { insert } = formatSmartIdentifierInsert(
        existing,
        existing.length,
        existing.length,
        text,
      );
      persistence.markLocalWorkspaceChanged();
      session.editStatement(`${existing}${insert}`);
      return;
    }
    persistence.markLocalWorkspaceChanged();
    session.editStatement(text);
    armPlaceholderSelect(session.active.id, targetId);
    if (
      !tryApplyPendingPlaceholderSelection(editorViewRef.current) &&
      !hasMongoPlaceholder
    ) {
      historyCommands.pendingEditorFocusRef.current = true;
    }
  }, [
    pendingDraftCommandEvent,
    onDraftCommandConsumed,
    persistence,
    session,
    historyCommands.pendingEditorFocusRef,
    tryApplyPendingPlaceholderSelection,
  ]);

  useEffect(() => {
    const pending = pendingPlaceholderSelectRef.current;
    if (!pending) return;
    if (
      worksheetEngine !== "mongodb" ||
      activeWorksheet.id !== pending.worksheetId ||
      activeWorksheet.targetResourceId !== pending.targetResourceId ||
      activeWorksheet.statement !== pending.expectedStatement
    ) {
      pendingPlaceholderSelectRef.current = null;
      return;
    }
    if (displayedTab !== "worksheet") return;
    tryApplyPendingPlaceholderSelection(editorViewRef.current);
  }, [
    activeWorksheet.id,
    activeWorksheet.targetResourceId,
    activeWorksheet.statement,
    worksheetEngine,
    displayedTab,
    tryApplyPendingPlaceholderSelection,
  ]);

  const showRevealSubmittedNotice =
    revealSubmittedNotice !== null &&
    revealSubmittedNotice.targetId === activeWorksheet.targetResourceId;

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
                if (blockedHandoff.usesPendingQuerySql) {
                  clearPendingQuerySql(operatorScopeRef.current);
                }
                const dismissedId = blockedHandoff.id;
                setBlockedHandoff(null);
                setHandoffCapacityBlocked(false);
                setWorksheetLimitReached(false);
                onHandoffConsumed?.(dismissedId);
              }
            : undefined
        }
        sqlFileNotice={handoffSqlFileNotice ?? sqlFile.sqlFileNotice}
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
          onOpenRedisKey={(key, command) => {
            if (!session.add(activeWorksheet.targetResourceId)) {
              setWorksheetLimitReached(true);
              return;
            }
            editActiveStatement(command ?? `GET ${key}`);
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
                {exportCreatedBanner ? (
                  <div
                    role="status"
                    data-testid="workbench-export-created-banner"
                    className="mx-3 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300"
                  >
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
                      <span>
                        {t("result.exportTicketCreated", {
                          id: exportCreatedBanner.id,
                        })}
                      </span>
                      <Badge
                        variant="outline"
                        className="border-emerald-600/35 bg-background/70 font-mono text-[10px] uppercase text-emerald-800 dark:text-emerald-300"
                      >
                        {exportCreatedBanner.format.toUpperCase()}
                      </Badge>
                    </span>
                    <div className="flex items-center gap-3">
                      <Link
                        href="/query/exports"
                        className="font-medium underline underline-offset-2"
                      >
                        {t("result.viewDataExports")}
                      </Link>
                      <button
                        type="button"
                        onClick={() => setExportCreatedBanner(null)}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        {t("result.dismissNotice")}
                      </button>
                    </div>
                  </div>
                ) : null}
                {showRevealSubmittedNotice ? (
                  <div
                    role="status"
                    data-testid="reveal-request-submitted-notice"
                    className="mx-3 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
                      {t("result.revealRequestSubmitted")}
                    </span>
                    <div className="flex items-center gap-3">
                      <Link
                        href="/settings/query-approvals"
                        className="font-medium underline underline-offset-2"
                      >
                        {t("governance.viewApprovals")}
                      </Link>
                      <button
                        type="button"
                        onClick={() => setRevealSubmittedNotice(null)}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        {t("result.dismissNotice")}
                      </button>
                    </div>
                  </div>
                ) : null}
                <ReadyWorksheet
                  key={
                    worksheetTarget?.clickHouseGeneration &&
                    `${worksheetTarget.resourceId}:${worksheetTarget.clickHouseGeneration}`
                  }
                  worksheetId={activeWorksheet.id}
                  statement={activeWorksheet.statement}
                  executedStatement={activeWorksheet.executedStatement}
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
                      worksheetTarget?.connectionContext.engine === "mariadb" ||
                      worksheetTarget?.connectionContext.engine === "percona" ||
                      worksheetTarget?.connectionContext.engine === "tidb" ||
                      worksheetTarget?.connectionContext.engine === "postgresql")
                      ? () => {
                          const sessionId = ++exportSessionSeqRef.current;
                          activeExportSessionIdRef.current = sessionId;
                          setExportDialogSession({
                            sessionId,
                            draft: {
                              targetResourceId: activeWorksheet.targetResourceId,
                              databaseName:
                                activeWorksheet.activeDatabase ??
                                metadata.effectiveCompletionDatabase ??
                                undefined,
                              schemaName:
                                worksheetTarget.connectionContext.engine === "postgresql"
                                  ? (metadata.resolvedSchema ?? undefined)
                                  : undefined,
                              statement: activeWorksheet.statement,
                            },
                          });
                        }
                      : undefined
                  }
                  onEditorView={(view) => {
                    editorViewRef.current = view;
                    if (view) {
                      tryApplyPendingPlaceholderSelection(view);
                    }
                  }}
                  onEditorDocumentSync={handleEditorDocumentSync}
                  formatError={activeWorksheet.formatError}
                  clickHouseNamespace={
                    clickHouseCatalog &&
                    worksheetTarget?.resourceId === clickHouseCatalog.identity.targetId &&
                    worksheetTarget.clickHouseGeneration === clickHouseCatalog.identity.generation
                      ? clickHouseCatalog.namespace
                      : undefined
                  }
                  clickHouseGeneration={activeWorksheet.executedClickHouseGeneration}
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
                  onRequestDisclosureReveal={
                    canExecute ? handleRequestDisclosureReveal : undefined
                  }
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

      {exportDialogSession !== null ? (
        <Suspense fallback={null}>
          <CreateDataExportDialog
            open
            draftSessionId={exportDialogSession.sessionId}
            onOpenChange={(open) => {
              if (!open) {
                setExportDialogSession((current) => {
                  if (current?.sessionId !== exportDialogSession.sessionId) {
                    return current;
                  }
                  activeExportSessionIdRef.current = null;
                  return null;
                });
              }
            }}
            targets={targets}
            targetsLoaded
            initialDraft={exportDialogSession.draft}
            onCreated={(ticket) => {
              invalidatePendingApprovals();
              if (
                activeExportSessionIdRef.current !==
                exportDialogSession.sessionId
              ) {
                return;
              }
              activeExportSessionIdRef.current = null;
              setExportDialogSession(null);
              setExportCreatedBanner(ticket);
            }}
            onStaleCreated={() => {
              invalidatePendingApprovals();
            }}
          />
        </Suspense>
      ) : null}

      <QueryAccessRequestDialog
        open={revealRequestDialog !== null}
        onOpenChange={(open) => {
          if (!open) setRevealRequestDialog(null);
        }}
        fixedTarget={revealRequestDialog?.target}
        defaultKind="disclosure_reveal"
        defaultDatabaseName={revealRequestDialog?.databaseName}
        defaultSchemaName={revealRequestDialog?.schemaName}
        defaultObjectName={revealRequestDialog?.objectName}
        defaultColumnName={revealRequestDialog?.columnName}
        lockKind
        onSubmitted={(created) => {
          setRevealSubmittedNotice({
            targetId: created.targetResourceId,
            requestId: created.id,
          });
        }}
      />
    </section>
  );
}
