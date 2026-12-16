"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { QueryObjectInspector } from "@/components/query/query-object-inspector";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { QueryObjectTree } from "@/components/query/query-object-tree";
import { Button } from "@/components/ui/button";
import {
  objectIdentityKey,
  objectKeyBelongsToScope,
  parseSchemaScope,
  schemaScopeKey,
} from "@/lib/query-object-identity";
import type { SchemaCatalog } from "@/lib/schema-catalog";
import type { ObjectDetailResponse, ObjectSummary } from "@/types/query-schema";
import type { TablePreviewRequest } from "@/types/query-execution";
import type { QueryTargetConnection } from "@/types/query-target";
import { ExplorerSearchHeader } from "./object-explorer/explorer-search-header";
import {
  ObjectContextMenu,
  ObjectDetailError,
  ObjectDetailPreview,
} from "./object-explorer/object-detail-preview";
import {
  useExplorerCatalogView,
  type ObjectScopeQueryState,
} from "./object-explorer/use-explorer-catalog-view";
import { useExplorerRequests } from "./object-explorer/use-explorer-requests";

const PAGE_SIZE = 25;

type QueryObjectExplorerProps = {
  readonly targetId: number;
  readonly store: SchemaCatalog;
  readonly onPreviewRequest?: (request: TablePreviewRequest) => void;
  /**
   * PostgreSQL composite connections. When non-empty the explorer renders
   * connection → schema → object; otherwise the MySQL/TiDB database → object
   * layout is unchanged.
   */
  readonly connections?: readonly QueryTargetConnection[];
  /** Insert the object's identifier into the worksheet editor (dblclick / button). */
  readonly onInsertObject?: (object: ObjectSummary) => void;
};

export function QueryObjectExplorer({
  targetId,
  store,
  onPreviewRequest,
  connections,
  onInsertObject,
}: QueryObjectExplorerProps) {
  const t = useTranslations("queryWorkbench");
  const tErrors = useTranslations("errors");

  const isPostgres = (connections?.length ?? 0) > 0;
  const [expandedDatabases, setExpandedDatabases] = useState<ReadonlySet<string>>(new Set());
  const [expandedSchemas, setExpandedSchemas] = useState<ReadonlySet<string>>(new Set());
  const [expandedObjects, setExpandedObjects] = useState<ReadonlySet<string>>(new Set());
  const [queries, setQueries] = useState<ReadonlyMap<string, ObjectScopeQueryState>>(new Map());
  const [inspectorKey, setInspectorKey] = useState<string | null>(null);
  const [inspectorDetail, setInspectorDetail] = useState<ObjectDetailResponse | null>(null);
  const [inspectorInitialMode, setInspectorInitialMode] = useState<"details" | "er">("details");
  const [inspectTriggerElement, setInspectTriggerElement] = useState<HTMLButtonElement | null>(null);
  const [pendingObjectAction, setPendingObjectAction] = useState<{
    readonly object: ObjectSummary;
    readonly action: "inspect" | "preview";
  } | null>(null);
  const [databaseDraftQuery, setDatabaseDraftQuery] = useState("");
  const [databaseQuery, setDatabaseQuery] = useState("");
  const [includeSystem, setIncludeSystem] = useState(false);
  const [seenTargetId, setSeenTargetId] = useState(targetId);
  if (seenTargetId !== targetId) {
    setSeenTargetId(targetId);
    setExpandedDatabases(new Set());
    setExpandedSchemas(new Set());
    setExpandedObjects(new Set());
    setQueries(new Map());
    setInspectorKey(null);
    setInspectorDetail(null);
    setInspectTriggerElement(null);
    setPendingObjectAction(null);
    setDatabaseDraftQuery("");
    setDatabaseQuery("");
    setIncludeSystem(false);
  }

  const inspectorKeyRef = useRef<string | null>(null);

  useEffect(() => {
    inspectorKeyRef.current = inspectorKey;
  }, [inspectorKey]);

  const invalidateScopeObjectUi = useCallback(
    (_scope: string, database: string, schema: string) => {
      setExpandedObjects((previous) => {
        const next = new Set(previous);
        for (const key of previous) {
          if (objectKeyBelongsToScope(key, database, schema)) next.delete(key);
        }
        return next;
      });
      if (inspectorKeyRef.current && objectKeyBelongsToScope(inspectorKeyRef.current, database, schema)) {
        setInspectorKey(null);
        setInspectorDetail(null);
        setInspectTriggerElement(null);
      }
    },
    [],
  );

  const clearInspectorForKey = useCallback((key: string) => {
    if (inspectorKeyRef.current === key) {
      setInspectorKey(null);
      setInspectorDetail(null);
      setInspectTriggerElement(null);
    }
  }, []);

  const {
    cancelDatabaseWork,
    startDatabaseRequest,
    cancelObjectWork,
    cancelDatabaseObjectScopes,
    startObjectRequest,
    loadObjectDetail,
    scheduleObjectSearch,
    scheduleDatabaseSearch,
  } = useExplorerRequests({
    targetId,
    store,
    isPostgres,
    pageSize: PAGE_SIZE,
    onInvalidateScopeUi: invalidateScopeObjectUi,
    onClearInspectorForKey: clearInspectorForKey,
  });

  const toggleDatabase = useCallback(
    (database: string) => {
      const next = new Set(expandedDatabases);
      if (next.has(database)) {
        if (isPostgres) {
          setExpandedSchemas((prev) => {
            const keep = new Set<string>();
            for (const scope of prev) {
              if (parseSchemaScope(scope)?.database !== database) keep.add(scope);
            }
            return keep;
          });
          cancelDatabaseObjectScopes(database, queries.keys());
        } else {
          cancelObjectWork(database);
        }
        next.delete(database);
      } else {
        next.add(database);
        if (isPostgres) {
          const connection = connections?.find((row) => row.database === database);
          if (connection?.enabled !== false) {
            void store.ensureSchemas(targetId, database);
          }
        } else {
          const submitted = queries.get(database)?.submitted ?? "";
          const listing = store.getObjects(targetId, database, PAGE_SIZE, submitted);
          if (listing.status === "idle") {
            startObjectRequest(database, submitted, 1, true);
          }
        }
      }
      setExpandedDatabases(next);
    },
    [
      cancelDatabaseObjectScopes,
      cancelObjectWork,
      connections,
      expandedDatabases,
      isPostgres,
      queries,
      startObjectRequest,
      store,
      targetId,
    ],
  );

  const toggleSchema = useCallback(
    (database: string, schema: string) => {
      const scope = schemaScopeKey(database, schema);
      const next = new Set(expandedSchemas);
      if (next.has(scope)) {
        cancelObjectWork(scope);
        next.delete(scope);
      } else {
        next.add(scope);
        const submitted = queries.get(scope)?.submitted ?? "";
        const listing = store.getObjects(targetId, database, PAGE_SIZE, submitted, schema);
        if (listing.status === "idle") {
          startObjectRequest(scope, submitted, 1, true);
        }
      }
      setExpandedSchemas(next);
    },
    [cancelObjectWork, expandedSchemas, queries, startObjectRequest, store, targetId],
  );

  const toggleObject = useCallback(
    (object: ObjectSummary) => {
      if (!object.database) return;
      const key = objectIdentityKey(object);
      const next = new Set(expandedObjects);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      setExpandedObjects(next);
      if (!next.has(key) && inspectorKey === key) {
        setInspectorKey(null);
        setInspectorDetail(null);
        setInspectTriggerElement(null);
      }
      if (next.has(key)) {
        const state = store.getDetailState({
          targetId,
          database: object.database,
          schema: object.schema ?? "",
          kind: object.kind,
          name: object.name,
        });
        if (state.status === "idle" || state.status === "stale") loadObjectDetail(object);
      }
    },
    [expandedObjects, inspectorKey, loadObjectDetail, store, targetId],
  );

  const closeInspector = useCallback(() => {
    const trigger = inspectTriggerElement;
    setInspectorKey(null);
    setInspectorDetail(null);
    setInspectTriggerElement(null);
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  }, [inspectTriggerElement]);

  const performObjectAction = useCallback(
    (object: ObjectSummary, action: "inspect" | "preview", detail: ObjectDetailResponse) => {
      if (action === "inspect") {
        setInspectTriggerElement(null);
        setInspectorKey(objectIdentityKey(object));
        setInspectorDetail(detail);
        return;
      }
      onPreviewRequest?.({
        targetId,
        database: object.database,
        ...(object.schema ? { schema: object.schema } : {}),
        table: object.name,
        kind: "table",
        foreignKeys: detail.foreignKeys ?? [],
        foreignKeysTruncated: detail.truncated?.foreignKeys ?? true,
      });
    },
    [onPreviewRequest, targetId],
  );

  const runObjectAction = useCallback(
    (object: ObjectSummary, action: "inspect" | "preview") => {
      if (!object.database) return;
      const state = store.getDetailState({
        targetId,
        database: object.database,
        schema: object.schema ?? "",
        kind: object.kind,
        name: object.name,
      });
      if (state.status === "ready" && state.data) {
        performObjectAction(object, action, state.data);
        return;
      }
      if (state.status !== "loading") loadObjectDetail(object);
      setPendingObjectAction({ object, action });
    },
    [loadObjectDetail, performObjectAction, store, targetId],
  );

  // Object rows carry a right-click menu whose actions need the loaded detail
  // (columns for the inspector, foreign keys for preview provenance). When the
  // detail is not yet fetched, the menu item queues a pending action that this
  // store subscription discharges once the catalog reports ready/error.
  useEffect(() => {
    if (!pendingObjectAction) return;
    let active = true;
    const { object, action } = pendingObjectAction;
    const check = () => {
      if (!active) return;
      const state = store.getDetailState({
        targetId,
        database: object.database ?? "",
        schema: object.schema ?? "",
        kind: object.kind,
        name: object.name,
      });
      if (state.status === "ready" && state.data) {
        performObjectAction(object, action, state.data);
        setPendingObjectAction(null);
      } else if (state.status === "error") {
        setPendingObjectAction(null);
      }
    };
    const unsubscribe = store.subscribe(check);
    queueMicrotask(check);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [pendingObjectAction, performObjectAction, store, targetId]);

  const updateDraftQuery = useCallback(
    (scope: string, draft: string) => {
      cancelObjectWork(scope);
      setQueries((previous) => {
        const next = new Map(previous);
        const current = next.get(scope) ?? { draft: "", submitted: "" };
        next.set(scope, { ...current, draft });
        return next;
      });
    },
    [cancelObjectWork],
  );

  const searchObjects = useCallback(
    (scope: string, query: string) => {
      const submitted = query.trim();
      scheduleObjectSearch(scope, () => {
        setQueries((previous) => {
          const next = new Map(previous);
          next.set(scope, { draft: query, submitted });
          return next;
        });
        startObjectRequest(scope, submitted, 1, true);
      });
    },
    [scheduleObjectSearch, startObjectRequest],
  );

  const clearSearch = useCallback(
    (scope: string) => {
      cancelObjectWork(scope);
      setQueries((previous) => {
        const next = new Map(previous);
        next.set(scope, { draft: "", submitted: "" });
        return next;
      });
      startObjectRequest(scope, "", 1, true);
    },
    [cancelObjectWork, startObjectRequest],
  );

  const searchDatabases = useCallback(
    (draftQuery: string) => {
      setDatabaseDraftQuery(draftQuery);
      scheduleDatabaseSearch(() => {
        const query = draftQuery.trim();
        setDatabaseQuery(query);
        startDatabaseRequest({ page: 1, replace: true, query, includeSystem });
      });
    },
    [includeSystem, scheduleDatabaseSearch, startDatabaseRequest],
  );

  const clearDatabaseSearch = useCallback(() => {
    cancelDatabaseWork();
    setDatabaseDraftQuery("");
    setDatabaseQuery("");
    startDatabaseRequest({ page: 1, replace: true, query: "", includeSystem });
  }, [cancelDatabaseWork, includeSystem, startDatabaseRequest]);

  const toggleIncludeSystem = useCallback(
    (nextIncludeSystem: boolean) => {
      cancelDatabaseWork();
      const query = databaseDraftQuery.trim();
      setIncludeSystem(nextIncludeSystem);
      setDatabaseQuery(query);
      startDatabaseRequest({ page: 1, replace: true, query, includeSystem: nextIncludeSystem });
    },
    [cancelDatabaseWork, databaseDraftQuery, startDatabaseRequest],
  );

  const { databaseListing, schemaListings, objectListings, loadingDetails } =
    useExplorerCatalogView({
      targetId,
      store,
      pageSize: PAGE_SIZE,
      isPostgres,
      connections,
      databaseQuery,
      includeSystem,
      expandedSchemas,
      queries,
    });

  const loadMoreObjects = useCallback(
    (scope: string) => {
      const listing = objectListings.get(scope);
      if (!listing?.pageInfo?.hasNextPage || listing.status === "loading") return;
      startObjectRequest(scope, listing.submittedQuery, listing.pageInfo.page + 1, false);
    },
    [objectListings, startObjectRequest],
  );

  const retryObjects = useCallback(
    (scope: string) => {
      const listing = objectListings.get(scope);
      if (!listing) return;
      const retryFailedLoadMore = Boolean(listing.pageInfo?.hasNextPage && listing.items.length > 0);
      startObjectRequest(
        scope,
        listing.submittedQuery,
        retryFailedLoadMore ? listing.pageInfo!.page + 1 : 1,
        !retryFailedLoadMore,
      );
    },
    [objectListings, startObjectRequest],
  );

  const retrySchemas = useCallback(
    (database: string) => {
      store.invalidateSchemas(targetId, database);
      void store.ensureSchemas(targetId, database, { refresh: true });
    },
    [store, targetId],
  );

  const loadMoreDatabases = useCallback(() => {
    if (databaseListing.status === "loading" || !databaseListing.pageInfo?.hasNextPage) return;
    startDatabaseRequest({
      page: databaseListing.pageInfo.page + 1,
      replace: false,
      query: databaseQuery,
      includeSystem,
    });
  }, [databaseListing, databaseQuery, includeSystem, startDatabaseRequest]);

  const retryDatabases = useCallback(() => {
    const page = databaseListing.pageInfo?.hasNextPage ? databaseListing.pageInfo.page + 1 : 1;
    startDatabaseRequest({
      page,
      replace: page === 1 && databaseListing.pageInfo === null,
      query: databaseQuery,
      includeSystem,
    });
  }, [databaseListing.pageInfo, databaseQuery, includeSystem, startDatabaseRequest]);

  const refreshSchema = useCallback(() => {
    cancelDatabaseWork();
    if (isPostgres) {
      for (const database of expandedDatabases) {
        retrySchemas(database);
      }
    } else {
      startDatabaseRequest({
        page: 1,
        replace: true,
        query: databaseQuery,
        includeSystem,
        refresh: true,
      });
    }
    for (const [scope, listing] of objectListings) {
      startObjectRequest(scope, listing.submittedQuery, 1, true, true);
      for (const object of listing.items) {
        const state = store.getDetailState({
          targetId,
          database: object.database,
          schema: object.schema ?? "",
          kind: object.kind,
          name: object.name,
        });
        if (state.status !== "idle") loadObjectDetail(object, true);
      }
    }
  }, [
    cancelDatabaseWork,
    databaseQuery,
    expandedDatabases,
    includeSystem,
    isPostgres,
    loadObjectDetail,
    objectListings,
    retrySchemas,
    startDatabaseRequest,
    startObjectRequest,
    store,
    targetId,
  ]);

  const renderDetail = useCallback(
    (object: ObjectSummary) => {
      if (!object.database) return null;
      const state = store.getDetailState({
        targetId,
        database: object.database,
        schema: object.schema ?? "",
        kind: object.kind,
        name: object.name,
      });
      if (state.status === "idle" || state.status === "loading") return null;
      if (state.status === "error") {
        return <ObjectDetailError onRetry={() => loadObjectDetail(object)} />;
      }
      const detail = state.data;
      return (
        <ObjectDetailPreview
          object={object}
          detail={detail}
          canPreview={object.kind === "table" && Boolean(onPreviewRequest)}
          onInspect={(trigger) => {
            setInspectorInitialMode("details");
            performObjectAction(object, "inspect", detail);
            setInspectTriggerElement(trigger);
          }}
          onOpenERDiagram={(trigger) => {
            setInspectorInitialMode("er");
            performObjectAction(object, "inspect", detail);
            setInspectTriggerElement(trigger);
          }}
          onPreview={() => performObjectAction(object, "preview", detail)}
          onInsertObject={onInsertObject}
        />
      );
    },
    [loadObjectDetail, onInsertObject, onPreviewRequest, performObjectAction, store, targetId],
  );

  const renderObjectMenu = useCallback(
    (object: ObjectSummary) => (
      <ObjectContextMenu
        object={object}
        canPreview={object.kind === "table" && Boolean(onPreviewRequest)}
        onRunAction={runObjectAction}
      />
    ),
    [onPreviewRequest, runObjectAction],
  );

  const databaseLoading = databaseListing.status === "idle" || databaseListing.status === "loading";
  const databaseError = databaseListing.status === "error";
  const databaseErrorMessage = databaseListing.errorCode
    ? controlledErrorCopy(tErrors, { code: databaseListing.errorCode })
    : t("schema.loadError");

  return (
    <>
      <ExplorerSearchHeader
        databaseDraftQuery={databaseDraftQuery}
        isPostgres={isPostgres}
        includeSystem={includeSystem}
        isLoading={databaseListing.status === "loading"}
        onSearchDatabases={searchDatabases}
        onClearDatabaseSearch={clearDatabaseSearch}
        onRefreshSchema={refreshSchema}
        onToggleIncludeSystem={toggleIncludeSystem}
      />
      {databaseLoading && databaseListing.items.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">{t("schema.loading")}</p>
      ) : null}
      {databaseError && databaseListing.items.length === 0 ? (
        <div className="space-y-2 p-4">
          <p className="text-sm text-destructive">{databaseErrorMessage}</p>
          <Button variant="outline" size="sm" onClick={retryDatabases}>
            {t("schema.retry")}
          </Button>
        </div>
      ) : null}
      {!databaseLoading && !databaseError && databaseListing.items.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">{t("schema.noDatabases")}</p>
      ) : null}
      {databaseListing.items.length > 0 ? (
        <>
          {databaseError ? (
            <div className="space-y-2 p-4">
              <p className="text-sm text-destructive">{databaseErrorMessage}</p>
              <Button variant="outline" size="sm" onClick={retryDatabases}>
                {t("schema.retry")}
              </Button>
            </div>
          ) : null}
          <QueryObjectTree
            databases={databaseListing.items}
            expandedDatabases={expandedDatabases}
            expandedObjects={expandedObjects}
            objectsByDatabase={new Map([...objectListings].map(([scope, listing]) => [scope, listing.items]))}
            loadingDatabases={new Set([...objectListings].filter(([, listing]) => listing.status === "loading").map(([scope]) => scope))}
            loadingObjects={loadingDetails}
            onDatabaseToggle={toggleDatabase}
            onObjectToggle={toggleObject}
            renderDetail={renderDetail}
            renderObjectMenu={renderObjectMenu}
            databasePageInfo={databaseListing.pageInfo}
            databaseLoading={databaseListing.status === "loading"}
            databaseError={databaseError}
            onLoadMoreDatabases={isPostgres ? undefined : loadMoreDatabases}
            schemaLevel={
              isPostgres
                ? {
                    listings: schemaListings,
                    expanded: expandedSchemas,
                    disabled: new Set(
                      (connections ?? [])
                        .filter((row) => row.enabled === false)
                        .map((row) => row.database),
                    ),
                    onToggle: toggleSchema,
                    onRetry: retrySchemas,
                  }
                : undefined
            }
            objectListings={objectListings}
            onSearch={searchObjects}
            onClearSearch={clearSearch}
            onLoadMoreObjects={loadMoreObjects}
            onRetryObjects={retryObjects}
            onDraftQueryChange={updateDraftQuery}
            onInsertName={onInsertObject}
          />
        </>
      ) : null}
      {inspectorDetail ? (
        typeof window === "undefined" || typeof window.matchMedia === "function" ? (
          <QueryObjectInspector
            key={`${targetId}-${inspectorDetail.database}-${inspectorDetail.name}-${inspectorDetail.kind}-${inspectorInitialMode}`}
            open={inspectorKey !== null}
            onClose={closeInspector}
            detail={inspectorDetail}
            triggerElement={inspectTriggerElement}
            targetId={targetId}
            initialView={inspectorInitialMode === "er" ? "relationships" : "details"}
            initialRelationshipViewMode={inspectorInitialMode === "er" ? "graph" : "list"}
          />
        ) : (
          <div role="dialog" aria-label={t("schema.inspectorTitle", { name: inspectorDetail.name })}>
            <h2>{t("schema.inspectorTitle", { name: inspectorDetail.name })}</h2>
          </div>
        )
      ) : null}
    </>
  );
}
