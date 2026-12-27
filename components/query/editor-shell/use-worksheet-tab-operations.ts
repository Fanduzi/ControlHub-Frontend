"use client";

import type { RefObject } from "react";
import { useCallback, useState } from "react";
import type { EditorView } from "@codemirror/view";

import { useWorksheetTabShortcuts } from "@/hooks/use-worksheet-tab-shortcuts";
import {
  formatSmartIdentifierInsert,
  insertIdentifierAtSelection,
} from "@/lib/query-identifiers";
import {
  DEFAULT_STATEMENT,
  MAX_WORKSHEETS,
  type Worksheet,
  type WorksheetSession,
} from "@/lib/worksheet-session";
import { workspaceSnapshotFits } from "@/lib/worksheet-sql-file";
import type { QueryTarget } from "@/types/query-target";
import type { TeamSQLSnippet } from "@/types/team-sql-snippet";
import type { WorksheetTab } from "./helpers";
import type { CloseManyDialogState } from "./worksheet-tab-actions";

function isWorksheetDirtyForClose(
  ws: Worksheet,
  targetsById: ReadonlyMap<number, QueryTarget>,
): boolean {
  const editorMode = targetsById.get(ws.targetResourceId)?.capability.editorMode;
  const nativeCommand = editorMode === "redis" || editorMode === "mongo";
  return (
    ws.statement.trim() !== (nativeCommand ? "" : DEFAULT_STATEMENT) ||
    ws.isDirty
  );
}

/**
 * Encapsulates multi-tab ergonomics (Duplicate, Close Others, Close Right,
 * Prev/Next cycling, Alt+Shift+* keyboard shortcuts) and non-executing Team SQL
 * Snippet insertion / new-tab opening with workspace autosave budget checks.
 */
export function useWorksheetTabOperations({
  session,
  targetsById,
  editorViewRef,
  markLocalWorkspaceChanged,
  setWorksheetLimitReached,
  setActiveTab,
  setRenamingWorksheetId,
  onAddWorksheet,
  onFocusActiveTabAfterClose,
}: {
  session: WorksheetSession;
  targetsById: ReadonlyMap<number, QueryTarget>;
  editorViewRef: RefObject<EditorView | null>;
  markLocalWorkspaceChanged: () => void;
  setWorksheetLimitReached: (value: boolean) => void;
  setActiveTab: (tab: WorksheetTab) => void;
  setRenamingWorksheetId: (updater: (current: string | null) => string | null) => void;
  onAddWorksheet: () => void;
  onFocusActiveTabAfterClose: () => void;
}) {
  const [closeManyDialog, setCloseManyDialog] =
    useState<CloseManyDialogState>(null);
  const [teamSnippetsOpen, setTeamSnippetsOpen] = useState(false);

  const duplicateActiveWorksheet = useCallback(() => {
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    const created = session.duplicate(session.activeId, {
      enforceWorkspaceBudget: true,
    });
    if (!created) {
      setWorksheetLimitReached(true);
      return;
    }
    markLocalWorkspaceChanged();
    setActiveTab("worksheet");
  }, [
    session,
    markLocalWorkspaceChanged,
    setWorksheetLimitReached,
    setActiveTab,
  ]);

  const activateRelativeWorksheet = useCallback(
    (delta: -1 | 1) => {
      const list = session.list;
      if (list.length <= 1) return;
      const currentIdx = list.findIndex((ws) => ws.id === session.activeId);
      if (currentIdx === -1) return;
      const nextIdx = (currentIdx + delta + list.length) % list.length;
      const target = list[nextIdx];
      if (target) {
        session.activate(target.id);
      }
    },
    [session],
  );

  const executeCloseMany = useCallback(
    (ids: readonly string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      markLocalWorkspaceChanged();
      session.closeMany(ids);
      setCloseManyDialog(null);
      setRenamingWorksheetId((current) =>
        current && idSet.has(current) ? null : current,
      );
      onFocusActiveTabAfterClose();
    },
    [
      session,
      markLocalWorkspaceChanged,
      setRenamingWorksheetId,
      onFocusActiveTabAfterClose,
    ],
  );

  const requestCloseIds = useCallback(
    (ids: readonly string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const targets = session.list.filter((ws) => idSet.has(ws.id));
      if (targets.length === 0 || targets.length >= session.list.length) return;
      const dirtyCount = targets.filter((ws) =>
        isWorksheetDirtyForClose(ws, targetsById),
      ).length;
      if (dirtyCount > 0) {
        setCloseManyDialog({
          open: true,
          worksheetIds: targets.map((ws) => ws.id),
          dirtyCount,
        });
      } else {
        executeCloseMany(targets.map((ws) => ws.id));
      }
    },
    [session, targetsById, executeCloseMany],
  );

  const requestCloseOtherTabs = useCallback(() => {
    const others = session.list
      .filter((ws) => ws.id !== session.activeId)
      .map((ws) => ws.id);
    requestCloseIds(others);
  }, [session, requestCloseIds]);

  const requestCloseTabsToRight = useCallback(() => {
    const activeIndex = session.list.findIndex(
      (ws) => ws.id === session.activeId,
    );
    if (activeIndex < 0) return;
    const rightIds = session.list.slice(activeIndex + 1).map((ws) => ws.id);
    requestCloseIds(rightIds);
  }, [session, requestCloseIds]);

  // Inserting a team snippet NEVER auto-executes SQL. Returns false if the
  // resulting draft would exceed the persisted workspace budget.
  const insertSnippetAtCursor = useCallback(
    (snippet: TeamSQLSnippet): boolean => {
      const view = editorViewRef.current;
      const liveView = view && view.dom.isConnected ? view : null;
      const active = session.active;

      let proposedStatement: string;
      if (liveView) {
        const doc = liveView.state.doc;
        const range = liveView.state.selection.main;
        const prevChar =
          range.from > 0 ? doc.sliceString(range.from - 1, range.from) : "";
        const nextChar =
          range.to < doc.length ? doc.sliceString(range.to, range.to + 1) : "";
        const { insert } = formatSmartIdentifierInsert(
          prevChar,
          nextChar,
          snippet.statement,
        );
        const rawDoc = doc.toString();
        proposedStatement =
          rawDoc.slice(0, range.from) + insert + rawDoc.slice(range.to);
      } else {
        const current = active.statement;
        proposedStatement =
          current.trim() === "" || current.trim() === DEFAULT_STATEMENT
            ? snippet.statement
            : `${current}\n\n${snippet.statement}`;
      }

      const proposedSnapshot = session.persistedSnapshot().map((item) =>
        item.id === active.id ? { ...item, statement: proposedStatement } : item,
      );
      if (!workspaceSnapshotFits(proposedSnapshot)) {
        return false;
      }

      setActiveTab("worksheet");
      markLocalWorkspaceChanged();
      if (liveView) {
        insertIdentifierAtSelection(liveView, snippet.statement);
      } else {
        session.editStatement(proposedStatement);
      }
      return true;
    },
    [session, editorViewRef, markLocalWorkspaceChanged, setActiveTab],
  );

  // Opening a team snippet in a new tab NEVER auto-executes SQL. Returns false
  // if MAX_WORKSHEETS is reached or the workspace autosave budget would overflow.
  const openSnippetInNewTab = useCallback(
    (snippet: TeamSQLSnippet): boolean => {
      if (session.list.length >= MAX_WORKSHEETS) {
        setWorksheetLimitReached(true);
        return false;
      }
      const active = session.active;
      const restored = session.restoreDraft(
        {
          targetId: active.targetResourceId,
          statement: snippet.statement,
          name: snippet.name,
          activeDatabase: active.activeDatabase,
          activeSchema: active.activeSchema,
        },
        { enforceWorkspaceBudget: true },
      );
      if (!restored) {
        setWorksheetLimitReached(true);
        return false;
      }
      markLocalWorkspaceChanged();
      setActiveTab("worksheet");
      return true;
    },
    [
      session,
      markLocalWorkspaceChanged,
      setWorksheetLimitReached,
      setActiveTab,
    ],
  );

  useWorksheetTabShortcuts({
    onNewTab: () => {
      onAddWorksheet();
      setActiveTab("worksheet");
    },
    onDuplicateTab: duplicateActiveWorksheet,
    onPreviousTab: () => activateRelativeWorksheet(-1),
    onNextTab: () => activateRelativeWorksheet(1),
  });

  return {
    closeManyDialog,
    setCloseManyDialog,
    executeCloseMany,
    duplicateActiveWorksheet,
    activatePreviousWorksheet: () => activateRelativeWorksheet(-1),
    activateNextWorksheet: () => activateRelativeWorksheet(1),
    requestCloseOtherTabs,
    requestCloseTabsToRight,
    teamSnippetsOpen,
    setTeamSnippetsOpen,
    insertSnippetAtCursor,
    openSnippetInNewTab,
  };
}
