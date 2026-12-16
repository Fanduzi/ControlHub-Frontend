"use client";

import type { RefObject } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";

import { insertIdentifierAtSelection, objectIdentifier } from "@/lib/query-identifiers";
import {
  COMPLETION_PAGE_SIZE,
  useSchemaCatalogVersion,
  type SchemaCatalog,
} from "@/lib/schema-catalog";
import type { Worksheet, WorksheetSession } from "@/lib/worksheet-session";
import type { ObjectSummary } from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";

export function useEditorSchemaMetadata({
  session,
  schemaStore,
  activeWorksheet,
  worksheetTarget,
  isNativeCommandTarget,
  editorViewRef,
  pendingInsertEvent,
  onInsertConsumed,
  onActiveDatabaseChange,
}: {
  session: WorksheetSession;
  schemaStore: SchemaCatalog;
  activeWorksheet: Worksheet;
  worksheetTarget: QueryTarget | null;
  isNativeCommandTarget: boolean;
  editorViewRef: RefObject<EditorView | null>;
  pendingInsertEvent?: { id: number; object: ObjectSummary } | null;
  onInsertConsumed?: () => void;
  onActiveDatabaseChange?: (database: string | null) => void;
}) {
  const [metadataRetryKey, setMetadataRetryKey] = useState(0);
  const catalogVersion = useSchemaCatalogVersion(schemaStore);

  const applyDefaultToNullWorksheets = useCallback(
    (targetId: number, defaultDb: string | null): void => {
      session.applyDefaultDatabase(targetId, defaultDb);
    },
    [session],
  );

  const completionTargetId = activeWorksheet.targetResourceId;
  const completionDatabase = activeWorksheet.activeDatabase;
  const isPostgresTarget = worksheetTarget?.connectionContext.engine === "postgresql";
  const pgConnections = useMemo(
    () => (isPostgresTarget ? (worksheetTarget?.connections ?? []) : []),
    [isPostgresTarget, worksheetTarget?.connections],
  );
  const activeConnection = useMemo(
    () => pgConnections.find((row) => row.database === activeWorksheet.activeDatabase) ?? null,
    [pgConnections, activeWorksheet.activeDatabase],
  );
  // Resolved schema: explicit pin, otherwise the connection's default schema.
  const resolvedSchema = activeWorksheet.activeSchema ?? activeConnection?.defaultSchema ?? null;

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
    editorViewRef,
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
    (isPostgresTarget &&
      activeWorksheet.activeDatabase !== null &&
      activeSchemaListing.status === "error");

  useEffect(() => {
    const targetId = activeWorksheet.targetResourceId;
    if (
      !worksheetTarget?.availableActions.run ||
      worksheetTarget.capability.queryKind !== "sql" ||
      worksheetTarget.connectionContext.engine === "clickhouse"
    )
      return;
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

  // Auto-select the sole enabled PostgreSQL database when no database is pinned yet.
  useEffect(() => {
    if (!isPostgresTarget || activeWorksheet.activeDatabase !== null) return;
    const enabledConnections = pgConnections.filter(
      (row) => row.enabled !== false && row.database.trim() !== "",
    );
    if (enabledConnections.length === 1) {
      session.selectConnection(activeWorksheet.id, enabledConnections[0]!.database);
    }
  }, [
    activeWorksheet.id,
    activeWorksheet.activeDatabase,
    isPostgresTarget,
    pgConnections,
    session,
  ]);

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

  const effectiveCompletionDatabase =
    isNativeCommandTarget || worksheetTarget?.connectionContext.engine === "clickhouse"
      ? null
      : isPostgresTarget
        ? activeWorksheet.activeDatabase
        : (activeWorksheet.activeDatabase ??
          schemaStore.getDefaultDatabase(activeWorksheet.targetResourceId));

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
        schemaStore.invalidateObjects(
          targetId,
          activeWorksheet.activeDatabase,
          COMPLETION_PAGE_SIZE,
          "",
        );
      }
    }
    setMetadataRetryKey((key) => key + 1);
  }

  useEffect(() => {
    onActiveDatabaseChange?.(activeWorksheet.activeDatabase);
  }, [activeWorksheet.activeDatabase, onActiveDatabaseChange]);

  return {
    isPostgresTarget,
    pgConnections,
    activeConnection,
    resolvedSchema,
    activeSchemaListing,
    effectiveCompletionDatabase,
    metadataError,
    retryMetadata,
  };
}
