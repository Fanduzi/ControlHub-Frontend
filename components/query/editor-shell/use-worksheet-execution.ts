"use client";

import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import type { EditorView } from "@codemirror/view";

import {
  QUERY_RESULT_PAGE_SIZES,
  setPageSize as persistPageSize,
} from "@/lib/query-editor-preferences";
import { resolveWorksheetRunScope } from "@/lib/sql-run-scope";
import {
  INITIAL_WORKSHEET_ID,
  type Worksheet,
  type WorksheetSession,
} from "@/lib/worksheet-session";
import type { QueryTarget } from "@/types/query-target";

export function useWorksheetExecution({
  session,
  activeWorksheet,
  activeWorksheetId,
  activeWorksheetRef,
  worksheetTarget,
  targetsById,
  canExecute,
  isRedisTarget,
  isPostgresTarget,
  mongoPagingEnabled,
  editorViewRef,
  persistAliveRef,
  markLocalWorkspaceChanged,
  refreshHistory,
}: {
  session: WorksheetSession;
  activeWorksheet: Worksheet;
  activeWorksheetId: string;
  activeWorksheetRef: RefObject<Worksheet>;
  worksheetTarget: QueryTarget | null;
  targetsById: ReadonlyMap<number, QueryTarget>;
  canExecute: boolean;
  isRedisTarget: boolean;
  isPostgresTarget: boolean;
  mongoPagingEnabled: boolean;
  editorViewRef: RefObject<EditorView | null>;
  persistAliveRef: RefObject<boolean>;
  markLocalWorkspaceChanged: () => void;
  refreshHistory: (worksheetId?: string) => Promise<void>;
}) {
  const activeMaxRowsDraftValidityRef = useRef({
    worksheetId: INITIAL_WORKSHEET_ID,
    valid: true,
  });

  useEffect(() => {
    activeMaxRowsDraftValidityRef.current = {
      worksheetId: activeWorksheetId,
      valid: true,
    };
  }, [activeWorksheetId]);

  function setMaxRowsDraftValidity(valid: boolean) {
    activeMaxRowsDraftValidityRef.current = {
      worksheetId: activeWorksheetId,
      valid,
    };
  }

  function activeMaxRowsDraftIsValid(): boolean {
    if (isRedisTarget) return true;
    const tracked = activeMaxRowsDraftValidityRef.current;
    return tracked.worksheetId !== activeWorksheetId || tracked.valid;
  }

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

  // Run/Explain share one scope: an editor selection, else the statement
  // under the cursor for SQL engines (whole document for native commands).
  // For MongoDB, an auto-selected `"<value>"` placeholder interior is ignored
  // so Run executes the full `db.<col>.find({ ... })` expression instead of a
  // bare `<value>` fragment, while preserving all deliberate user selections.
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
    if (accepted && batchId && session.activeBatch?.id === batchId) {
      void refreshHistory(worksheetId);
    }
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
    if (worksheetTarget?.availableActions.explain !== true) return;
    await session.explain(editorRunScopeText());
  }

  async function handleFormat() {
    markLocalWorkspaceChanged();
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

  return {
    templateMode,
    runEnabled,
    setMaxRowsDraftValidity,
    handleRun,
    handleRunBatch,
    handleNextPage,
    handlePreviousPage,
    handlePageSizeChange,
    handleExplain,
    handleFormat,
  };
}
