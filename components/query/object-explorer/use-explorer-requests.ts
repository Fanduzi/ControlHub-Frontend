"use client";

import { useCallback, useEffect, useRef } from "react";

import { objectIdentityKey, parseSchemaScope } from "@/lib/query-object-identity";
import type { SchemaCatalog } from "@/lib/schema-catalog";
import type { ObjectSummary } from "@/types/query-schema";

export type DatabaseRequestOptions = {
  readonly page: number;
  readonly replace: boolean;
  readonly query: string;
  readonly includeSystem: boolean;
  readonly refresh?: boolean;
};

type UseExplorerRequestsOptions = {
  readonly targetId: number;
  readonly store: SchemaCatalog;
  readonly isPostgres: boolean;
  readonly pageSize: number;
  readonly onInvalidateScopeUi: (scope: string, database: string, schema: string) => void;
  readonly onClearInspectorForKey: (key: string) => void;
};

export function useExplorerRequests({
  targetId,
  store,
  isPostgres,
  pageSize,
  onInvalidateScopeUi,
  onClearInspectorForKey,
}: UseExplorerRequestsOptions) {
  const databaseController = useRef<AbortController | null>(null);
  const databaseSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const objectControllers = useRef(new Map<string, AbortController>());
  const detailControllers = useRef(new Map<string, AbortController>());
  const objectSearchTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const abortAllRequests = useCallback(() => {
    if (databaseSearchTimer.current) clearTimeout(databaseSearchTimer.current);
    databaseSearchTimer.current = null;
    databaseController.current?.abort();
    databaseController.current = null;
    for (const timer of objectSearchTimers.current.values()) clearTimeout(timer);
    objectSearchTimers.current.clear();
    for (const controller of objectControllers.current.values()) controller.abort();
    objectControllers.current.clear();
    for (const controller of detailControllers.current.values()) controller.abort();
    detailControllers.current.clear();
  }, []);

  const cancelDatabaseWork = useCallback(() => {
    if (databaseSearchTimer.current) clearTimeout(databaseSearchTimer.current);
    databaseSearchTimer.current = null;
    databaseController.current?.abort();
    databaseController.current = null;
  }, []);

  const startDatabaseRequest = useCallback(
    ({
      page,
      replace,
      query,
      includeSystem,
      refresh = false,
    }: DatabaseRequestOptions) => {
      databaseController.current?.abort();
      const controller = new AbortController();
      databaseController.current = controller;
      void store.ensureDatabases(targetId, {
        page,
        pageSize,
        replace,
        ...(query ? { q: query } : {}),
        ...(includeSystem ? { includeSystem: true } : {}),
        ...(refresh ? { refresh: true } : {}),
        signal: controller.signal,
      });
    },
    [pageSize, store, targetId],
  );

  useEffect(() => {
    abortAllRequests();
    if (!isPostgres) {
      startDatabaseRequest({ page: 1, replace: true, query: "", includeSystem: false });
    }
    return abortAllRequests;
  }, [abortAllRequests, isPostgres, startDatabaseRequest, targetId]);

  const cancelObjectWork = useCallback((scope: string) => {
    const timer = objectSearchTimers.current.get(scope);
    if (timer) {
      clearTimeout(timer);
      objectSearchTimers.current.delete(scope);
    }
    objectControllers.current.get(scope)?.abort();
    objectControllers.current.delete(scope);
  }, []);

  const cancelDatabaseObjectScopes = useCallback(
    (database: string, extraScopes: Iterable<string>) => {
      const scopes = new Set([...objectControllers.current.keys(), ...extraScopes]);
      for (const scope of scopes) {
        if (parseSchemaScope(scope)?.database === database) {
          cancelObjectWork(scope);
        }
      }
    },
    [cancelObjectWork],
  );

  const startObjectRequest = useCallback(
    (
      scope: string,
      submittedQuery: string,
      page: number,
      replace: boolean,
      refresh = false,
    ) => {
      const parsed = parseSchemaScope(scope);
      const database = parsed?.database ?? scope;
      const schema = parsed?.schema ?? "";
      objectControllers.current.get(scope)?.abort();
      const controller = new AbortController();
      objectControllers.current.set(scope, controller);
      if (replace) onInvalidateScopeUi(scope, database, schema);
      void store.ensureObjects(targetId, database, {
        ...(schema ? { schema } : {}),
        q: submittedQuery || undefined,
        page,
        pageSize,
        replace,
        ...(refresh ? { refresh: true } : {}),
        signal: controller.signal,
      });
    },
    [onInvalidateScopeUi, pageSize, store, targetId],
  );

  const loadObjectDetail = useCallback(
    (object: ObjectSummary, refresh = false) => {
      if (!object.database) return;
      const key = objectIdentityKey(object);
      onClearInspectorForKey(key);
      detailControllers.current.get(key)?.abort();
      const controller = new AbortController();
      detailControllers.current.set(key, controller);
      void store.ensureDetail(
        {
          targetId,
          database: object.database,
          schema: object.schema ?? "",
          kind: object.kind,
          name: object.name,
        },
        controller.signal,
        refresh,
      );
    },
    [onClearInspectorForKey, store, targetId],
  );

  const scheduleObjectSearch = useCallback(
    (scope: string, onFire: () => void, delayMs = 250) => {
      cancelObjectWork(scope);
      const timer = setTimeout(() => {
        objectSearchTimers.current.delete(scope);
        onFire();
      }, delayMs);
      objectSearchTimers.current.set(scope, timer);
    },
    [cancelObjectWork],
  );

  const scheduleDatabaseSearch = useCallback(
    (onFire: () => void, delayMs = 250) => {
      cancelDatabaseWork();
      databaseSearchTimer.current = setTimeout(() => {
        databaseSearchTimer.current = null;
        onFire();
      }, delayMs);
    },
    [cancelDatabaseWork],
  );

  return {
    cancelDatabaseWork,
    startDatabaseRequest,
    cancelObjectWork,
    cancelDatabaseObjectScopes,
    startObjectRequest,
    loadObjectDetail,
    scheduleObjectSearch,
    scheduleDatabaseSearch,
  };
}
