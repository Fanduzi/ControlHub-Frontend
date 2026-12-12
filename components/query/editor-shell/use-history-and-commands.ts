"use client";

import type { RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { MAX_WORKSHEETS, type WorksheetSession } from "@/lib/worksheet-session";
import { QueryExecuteError, getQueryExecutionStatement } from "@/services/query-executions";
import type {
  QueryExecutionFilter,
  QueryExecutionRecord,
  TablePreviewRequest,
} from "@/types/query-execution";
import type { ObjectSummary } from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";
import { focusHistoryPanel, type WorksheetTab } from "./helpers";

export function useHistoryAndCommands({
  session,
  targetsByIdRef,
  persistAliveRef,
  activeTargetResourceId,
  activeWorksheetId,
  activeWorksheetTargetResourceId,
  historyReplaceStatus,
  targetSelectionVersion,
  catalogLocation,
  onCatalogOpened,
  pendingPreviewEvent,
  onPreviewConsumed,
  onActiveTargetChange,
  markLocalWorkspaceChanged,
  setWorksheetLimitReached,
  setActiveTab,
  onAddWorksheet,
  onDuplicateWorksheet,
  onPreviousWorksheet,
  onNextWorksheet,
  onOpenTeamSnippets,
  onFormatWorksheet,
}: {
  session: WorksheetSession;
  targetsByIdRef: RefObject<Map<number, QueryTarget>>;
  persistAliveRef: RefObject<boolean>;
  activeTargetResourceId: number;
  activeWorksheetId: string;
  activeWorksheetTargetResourceId: number;
  historyReplaceStatus: string;
  targetSelectionVersion: number;
  catalogLocation?: (Pick<ObjectSummary, "database" | "schema"> & { targetId: number }) | null;
  onCatalogOpened?: (opened: boolean) => void;
  pendingPreviewEvent?: { id: number; request: TablePreviewRequest } | null;
  onPreviewConsumed?: () => void;
  onActiveTargetChange: (resourceId: number) => void;
  markLocalWorkspaceChanged: () => void;
  setWorksheetLimitReached: (value: boolean) => void;
  setActiveTab: (tab: WorksheetTab) => void;
  onAddWorksheet: () => void;
  onDuplicateWorksheet?: () => void;
  onPreviousWorksheet?: () => void;
  onNextWorksheet?: () => void;
  onOpenTeamSnippets?: () => void;
  onFormatWorksheet?: () => void;
}) {
  const [historyRestoreError, setHistoryRestoreError] = useState<string | null>(null);
  const [isRestoringHistoryStatement, setIsRestoringHistoryStatement] = useState(false);

  const refreshHistory = useCallback(
    async (worksheetId?: string, requestedFilters?: QueryExecutionFilter) => {
      const worksheet = session.list.find((ws) => ws.id === (worksheetId ?? session.activeId));
      if (!worksheet) return;
      const target = targetsByIdRef.current.get(worksheet.targetResourceId);
      if (!target?.availableActions.run) return;
      await session.refreshHistory(worksheet.id, requestedFilters);
    },
    [session, targetsByIdRef],
  );

  const loadMoreHistory = useCallback(
    async (worksheetId?: string) => {
      const worksheet = session.list.find((ws) => ws.id === (worksheetId ?? session.activeId));
      if (!worksheet) return;
      const target = targetsByIdRef.current.get(worksheet.targetResourceId);
      if (!target?.availableActions.run) return;
      await session.loadMoreHistory(worksheet.id);
    },
    [session, targetsByIdRef],
  );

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
      const response = await getQueryExecutionStatement(record.targetResourceId, record.id);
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
      markLocalWorkspaceChanged();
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
    if (
      worksheet.history.replaceStatus === "idle" ||
      worksheet.history.replaceStatus === "error"
    ) {
      void refreshHistory(worksheet.id);
    }
  }

  // Palette commands act on the active worksheet only; the palette never runs SQL.
  const pendingEditorFocusRef = useRef(false);
  const historyPanelRef = useRef<HTMLDivElement>(null);
  const [historyFocusRequest, setHistoryFocusRequest] = useState(0);
  const worksheetCommandRef = useRef<
    (
      command:
        | "new"
        | "duplicate"
        | "prevTab"
        | "nextTab"
        | "teamSnippets"
        | "history"
        | "format",
    ) => void
  >(() => undefined);

  useEffect(() => {
    worksheetCommandRef.current = (command) => {
      if (command === "new") {
        const before = session.list.length;
        onAddWorksheet();
        // A new draft belongs on the worksheet surface even when the history
        // tab is showing; otherwise the command appears to do nothing.
        setActiveTab("worksheet");
        if (before < MAX_WORKSHEETS) pendingEditorFocusRef.current = true;
        return;
      }
      if (command === "duplicate") {
        onDuplicateWorksheet?.();
        return;
      }
      if (command === "prevTab") {
        onPreviousWorksheet?.();
        return;
      }
      if (command === "nextTab") {
        onNextWorksheet?.();
        return;
      }
      if (command === "teamSnippets") {
        onOpenTeamSnippets?.();
        return;
      }
      if (command === "format") {
        onFormatWorksheet?.();
        return;
      }
      selectWorksheetTab("history");
      setHistoryFocusRequest((request) => request + 1);
    };
  });

  useEffect(() => {
    function handleCommand(event: Event) {
      const command = (event as CustomEvent<{ command?: string }>).detail?.command;
      if (
        command === "new" ||
        command === "duplicate" ||
        command === "prevTab" ||
        command === "nextTab" ||
        command === "teamSnippets" ||
        command === "history" ||
        command === "format"
      ) {
        worksheetCommandRef.current(command);
      }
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
  }, [historyReplaceStatus]);

  const lastSeenVersionRef = useRef(targetSelectionVersion);
  const pendingTargetSwitchRef = useRef<number | null>(null);
  useEffect(() => {
    if (targetSelectionVersion === lastSeenVersionRef.current) {
      return;
    }
    lastSeenVersionRef.current = targetSelectionVersion;
    if (session.active.targetResourceId === activeTargetResourceId) {
      pendingTargetSwitchRef.current = null;
      return;
    }
    const canActivateBound = session.list.some(
      (ws) => ws.targetResourceId === activeTargetResourceId,
    );
    if (!canActivateBound && session.list.length >= MAX_WORKSHEETS) {
      pendingTargetSwitchRef.current = null;
      setWorksheetLimitReached(true);
      return;
    }
    markLocalWorkspaceChanged();
    if (!session.openForTarget(activeTargetResourceId)) {
      pendingTargetSwitchRef.current = null;
      setWorksheetLimitReached(true);
      return;
    }
    pendingTargetSwitchRef.current = activeTargetResourceId;
  }, [
    targetSelectionVersion,
    activeTargetResourceId,
    session,
    markLocalWorkspaceChanged,
    setWorksheetLimitReached,
  ]);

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
    markLocalWorkspaceChanged();
    if (catalogLocation.schema) {
      session.selectConnection(worksheet.id, catalogLocation.database);
      session.selectSchema(worksheet.id, catalogLocation.schema);
    } else {
      session.setActiveDatabase(catalogLocation.database);
    }
    setActiveTab("worksheet");
    onActiveTargetChange(catalogLocation.targetId);
    onCatalogOpened?.(true);
  }, [
    catalogLocation,
    onActiveTargetChange,
    onCatalogOpened,
    session,
    markLocalWorkspaceChanged,
    setWorksheetLimitReached,
    setActiveTab,
  ]);

  const lastPreviewIdRef = useRef(0);
  useEffect(() => {
    if (!pendingPreviewEvent || pendingPreviewEvent.id === lastPreviewIdRef.current) {
      return;
    }
    lastPreviewIdRef.current = pendingPreviewEvent.id;
    onPreviewConsumed?.();
    const { request } = pendingPreviewEvent;
    if (request.targetId !== activeTargetResourceId) {
      return;
    }
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    markLocalWorkspaceChanged();
    session.openPreview({
      targetId: request.targetId,
      database: request.database,
      ...(request.schema !== undefined ? { schema: request.schema } : {}),
      table: request.table,
      foreignKeys: request.foreignKeys,
      foreignKeysTruncated: request.foreignKeysTruncated,
    });
  }, [
    pendingPreviewEvent,
    onPreviewConsumed,
    activeTargetResourceId,
    session,
    markLocalWorkspaceChanged,
    setWorksheetLimitReached,
  ]);

  useEffect(() => {
    if (pendingTargetSwitchRef.current !== null) {
      if (activeWorksheetTargetResourceId === pendingTargetSwitchRef.current) {
        pendingTargetSwitchRef.current = null;
        return;
      }
      if (activeTargetResourceId === pendingTargetSwitchRef.current) {
        return;
      }
      pendingTargetSwitchRef.current = null;
    }
    if (activeWorksheetTargetResourceId !== activeTargetResourceId) {
      onActiveTargetChange(activeWorksheetTargetResourceId);
    }
  }, [activeWorksheetTargetResourceId, activeTargetResourceId, onActiveTargetChange]);

  return {
    historyRestoreError,
    isRestoringHistoryStatement,
    historyPanelRef,
    pendingEditorFocusRef,
    refreshHistory,
    loadMoreHistory,
    applyFilters,
    clearFilters,
    openHistoryDetail,
    closeHistoryDetail,
    restoreHistoryStatement,
    selectWorksheetTab,
  };
}
