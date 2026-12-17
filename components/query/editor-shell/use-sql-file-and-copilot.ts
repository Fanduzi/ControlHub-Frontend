"use client";

import type { RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";

import {
  useByoaCopilotActions,
  type QueryInsertResult,
  type QuerySqlDraft,
} from "@/components/byoa/byoa-copilot-provider";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { downloadTextFile } from "@/components/query/query-result-table";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { clearPendingQuerySql, peekPendingQuerySql } from "@/lib/byoa-sql-handoff";
import { MAX_WORKSHEETS, type WorksheetSession } from "@/lib/worksheet-session";
import { canDownloadWorksheetSql, readWorksheetSqlFile } from "@/lib/worksheet-sql-file";
import type { PersonalExecutionSummary } from "@/types/query-execution";
import type { QueryTarget } from "@/types/query-target";
import {
  isOrdinarySqlDraft,
  sqlFileScope,
  type SqlFileNotice,
  type WorksheetTab,
} from "./helpers";

export function useSqlFileAndCopilot({
  session,
  targetsByIdRef,
  persistAliveRef,
  workspaceHydrated,
  workspaceHydratedRef,
  markLocalWorkspaceChanged,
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
  deferPendingSqlHandoff = false,
}: {
  session: WorksheetSession;
  targetsByIdRef: RefObject<Map<number, QueryTarget>>;
  persistAliveRef: RefObject<boolean>;
  workspaceHydrated: boolean;
  workspaceHydratedRef: RefObject<boolean>;
  markLocalWorkspaceChanged: () => void;
  setWorksheetLimitReached: (value: boolean) => void;
  setActiveTab: (tab: WorksheetTab) => void;
  activeWorksheetId: string;
  worksheetTarget: QueryTarget | null;
  worksheetEngine: string | undefined;
  canExecute: boolean;
  canOpenSqlFile: boolean;
  showSqlDraftDownload: boolean;
  isSqlInsertTarget: boolean;
  editorViewRef: RefObject<EditorView | null>;
  deferPendingSqlHandoff?: boolean;
}) {
  const [sqlFileNotice, setSqlFileNotice] = useState<{ kind: SqlFileNotice; scope: string } | null>(
    null,
  );
  const [isReadingSqlFile, setIsReadingSqlFile] = useState(false);
  const sqlFileInputRef = useRef<HTMLInputElement>(null);
  const sqlFileRequestRef = useRef<{
    scope: string;
    invalidated: boolean;
    reading: boolean;
    review?: PersonalExecutionSummary;
  } | null>(null);
  const sqlFileAllowedRef = useRef(canOpenSqlFile);
  sqlFileAllowedRef.current = canOpenSqlFile;

  useEffect(
    () =>
      session.subscribe(() => {
        const request = sqlFileRequestRef.current;
        const scope = sqlFileScope(session.active);
        if (request && request.scope !== scope) request.invalidated = true;
        setSqlFileNotice((notice) => (notice?.scope === scope ? notice : null));
      }),
    [session],
  );

  const showSqlFileNotice = useCallback(
    (kind: SqlFileNotice) => {
      const scope = sqlFileScope(session.active);
      setSqlFileNotice((prev) =>
        prev && prev.kind === kind && prev.scope === scope ? prev : { kind, scope },
      );
    },
    [session],
  );

  function downloadSqlDraft() {
    const worksheet = session.active;
    const view = editorViewRef.current;
    if (
      !showSqlDraftDownload ||
      worksheet.id !== activeWorksheetId ||
      !isOrdinarySqlDraft(worksheet)
    )
      return;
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
    if (
      !canOpenSqlFile ||
      !canExecute ||
      isReadingSqlFile ||
      record.status !== "success" ||
      record.targetId !== session.active.targetResourceId ||
      record.engine !== worksheetEngine
    )
      return false;
    return (
      record.engine !== "postgresql" ||
      Boolean(
        record.schema &&
          worksheetTarget?.connections?.some(
            (connection) =>
              connection.database === record.database &&
              connection.enabled &&
              connection.runtime === "secret_resolved",
          ),
      )
    );
  }

  function chooseSqlFile(review?: PersonalExecutionSummary) {
    if (
      !canOpenSqlFile ||
      sqlFileRequestRef.current?.reading ||
      (review && !canImportReview(review))
    )
      return;
    if (session.list.length >= MAX_WORKSHEETS) {
      setWorksheetLimitReached(true);
      return;
    }
    sqlFileRequestRef.current = {
      scope: sqlFileScope(session.active),
      invalidated: false,
      reading: false,
      review,
    };
    setSqlFileNotice(null);
    sqlFileInputRef.current?.click();
  }

  async function openSqlFile(file: File) {
    const request = sqlFileRequestRef.current;
    if (!request || request.reading) return;
    const source = session.active;
    const scopeUnchanged = () =>
      sqlFileAllowedRef.current &&
      !request.invalidated &&
      request.scope === sqlFileScope(session.active);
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
    if (
      pg &&
      !targetsByIdRef.current
        .get(source.targetResourceId)
        ?.connections?.some(
          (row) =>
            row.database === pg.database &&
            row.enabled &&
            row.runtime === "secret_resolved",
        )
    ) {
      showSqlFileNotice("context");
      return;
    }
    if (
      !session.restoreDraft(
        {
          targetId: source.targetResourceId,
          statement: result.statement,
          activeDatabase: pg?.database ?? source.activeDatabase,
          activeSchema: pg?.schema ?? source.activeSchema,
        },
        { enforceWorkspaceBudget: true },
      )
    ) {
      showSqlFileNotice("capacity");
      return;
    }
    markLocalWorkspaceChanged();
    setActiveTab("worksheet");
    showSqlFileNotice("opened");
  }

  function handleSqlFileInputChange(file: File | null) {
    if (file) void openSqlFile(file);
    else if (!sqlFileRequestRef.current?.reading) sqlFileRequestRef.current = null;
  }

  const { registerQueryInsertHandler } = useByoaCopilotActions();
  const { identity: operatorIdentity, loading: operatorLoading } = useOperatorSession();
  const operatorScope = deriveOperatorStorageScope(operatorIdentity);

  const insertDraftIntoSession = useCallback(
    ({ sql, targetId, engine, database, schema }: QuerySqlDraft): QueryInsertResult => {
      if (!workspaceHydratedRef.current) return { ok: false, reason: "unavailable" };
      const source = session.active;
      const target = targetsByIdRef.current.get(source.targetResourceId);
      if (target?.capability.queryKind !== "sql") return { ok: false, reason: "unavailable" };
      const targetEngine = target.connectionContext.engine;
      const effectiveTargetId = targetId ?? source.targetResourceId;
      if (targetId !== undefined) {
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
          if (sourceDb === null) {
            return { ok: false, reason: "target_mismatch" };
          }
          if (bindingDb !== null && bindingDb !== sourceDb) {
            return { ok: false, reason: "target_mismatch" };
          }
          const expectedSchema =
            (
              source.activeSchema ??
              target.connections?.find((row) => row.database === source.activeDatabase)
                ?.defaultSchema
            )?.trim() || null;
          if (bindingDb !== null) {
            if (bindingSchema !== expectedSchema) {
              return { ok: false, reason: "target_mismatch" };
            }
          } else if (bindingSchema !== null && bindingSchema !== expectedSchema) {
            return { ok: false, reason: "target_mismatch" };
          }
        }
      }
      if (session.list.length >= MAX_WORKSHEETS) {
        setWorksheetLimitReached(true);
        return { ok: false, reason: "limit" };
      }
      const restored = session.restoreDraft(
        {
          targetId: effectiveTargetId,
          statement: sql,
          activeDatabase:
            targetEngine === "clickhouse"
              ? source.activeDatabase
              : database || source.activeDatabase,
          activeSchema: targetEngine === "postgresql" ? schema || source.activeSchema : null,
        },
        { enforceWorkspaceBudget: true },
      );
      if (!restored) return { ok: false, reason: "capacity" };
      markLocalWorkspaceChanged();
      setActiveTab("worksheet");
      return { ok: true };
    },
    [
      session,
      workspaceHydratedRef,
      targetsByIdRef,
      setWorksheetLimitReached,
      markLocalWorkspaceChanged,
      setActiveTab,
    ],
  );

  useEffect(() => {
    return registerQueryInsertHandler(insertDraftIntoSession, {
      sqlSupported: isSqlInsertTarget && workspaceHydrated,
    });
  }, [registerQueryInsertHandler, insertDraftIntoSession, isSqlInsertTarget, workspaceHydrated]);

  const activeTargetResourceId = session.active.targetResourceId;
  const activeDatabase = session.active.activeDatabase;
  const activeSchema = session.active.activeSchema;
  const worksheetCount = session.list.length;

  useEffect(() => {
    if (
      !workspaceHydrated ||
      !isSqlInsertTarget ||
      operatorLoading ||
      !operatorScope ||
      deferPendingSqlHandoff
    )
      return;
    const pending = peekPendingQuerySql(operatorScope);
    if (!pending) return;
    const draft: QuerySqlDraft = pending.queryBinding
      ? { ...pending.queryBinding, sql: pending.sql }
      : { sql: pending.sql };
    const result = insertDraftIntoSession(draft);
    if (result.ok) {
      clearPendingQuerySql(operatorScope);
      return;
    }
    if (result.reason === "capacity") {
      showSqlFileNotice("capacity");
    } else if (result.reason === "target_mismatch") {
      showSqlFileNotice("targetMismatch");
    }
  }, [
    workspaceHydrated,
    isSqlInsertTarget,
    operatorLoading,
    operatorScope,
    deferPendingSqlHandoff,
    activeWorksheetId,
    activeTargetResourceId,
    activeDatabase,
    activeSchema,
    worksheetCount,
    insertDraftIntoSession,
    showSqlFileNotice,
  ]);

  return {
    sqlFileNotice,
    isReadingSqlFile,
    sqlFileInputRef,
    downloadSqlDraft,
    canImportReview,
    chooseSqlFile,
    handleSqlFileInputChange,
  };
}
