"use client";

import { useMemo } from "react";

import type {
  ObjectListingState,
  SchemaListingState,
} from "@/components/query/query-object-tree";
import { objectIdentityKey, parseSchemaScope } from "@/lib/query-object-identity";
import { type SchemaCatalog, useSchemaCatalogVersion } from "@/lib/schema-catalog";
import type { QueryTargetConnection } from "@/types/query-target";

export type ObjectScopeQueryState = {
  readonly draft: string;
  readonly submitted: string;
};

type UseExplorerCatalogViewOptions = {
  readonly targetId: number;
  readonly store: SchemaCatalog;
  readonly pageSize: number;
  readonly isPostgres: boolean;
  readonly connections?: readonly QueryTargetConnection[];
  readonly databaseQuery: string;
  readonly includeSystem: boolean;
  readonly expandedSchemas: ReadonlySet<string>;
  readonly queries: ReadonlyMap<string, ObjectScopeQueryState>;
};

export function useExplorerCatalogView({
  targetId,
  store,
  pageSize,
  isPostgres,
  connections,
  databaseQuery,
  includeSystem,
  expandedSchemas,
  queries,
}: UseExplorerCatalogViewOptions) {
  const catalogVersion = useSchemaCatalogVersion(store);

  // PostgreSQL composite targets enumerate connections client-side — the
  // /query-targets list already carries them; no schema-databases request.
  const pgDatabases = useMemo(() => {
    if (!isPostgres) return [] as readonly string[];
    const needle = databaseQuery.toLowerCase();
    return (connections ?? [])
      .map((row) => row.database)
      .filter((name) => (needle ? name.toLowerCase().includes(needle) : true));
  }, [connections, databaseQuery, isPostgres]);

  const databaseListing = useMemo(
    () =>
      isPostgres
        ? {
            items: pgDatabases,
            defaultDatabase: null as string | null,
            pageInfo: null,
            status: "ready" as const,
            errorCode: undefined,
          }
        : store.getDatabases(targetId, pageSize, databaseQuery, includeSystem),
    // store.getDatabases is a pure read over catalog state — version bump re-derives.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- catalogVersion invalidates the read.
    [isPostgres, pgDatabases, store, targetId, pageSize, databaseQuery, includeSystem, catalogVersion],
  );

  const schemaListings = useMemo(() => {
    const next = new Map<string, SchemaListingState>();
    if (!isPostgres) return next;
    for (const database of pgDatabases) {
      const listing = store.getSchemas(targetId, database);
      next.set(database, {
        items: listing.items,
        status: listing.status,
        errorCode: listing.errorCode,
      });
    }
    return next;
    // store.getSchemas is a pure read over catalog state — version bump re-derives.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- catalogVersion invalidates the read.
  }, [isPostgres, pgDatabases, store, targetId, catalogVersion]);

  const objectListings = useMemo(() => {
    const next = new Map<string, ObjectListingState>();
    const addScope = (scope: string, database: string, schema: string) => {
      const query = queries.get(scope) ?? { draft: "", submitted: "" };
      const objects = store.getObjects(targetId, database, pageSize, query.submitted, schema);
      next.set(scope, {
        draftQuery: query.draft,
        submittedQuery: query.submitted,
        items: objects.items,
        pageInfo: objects.pageInfo,
        status: objects.status === "idle" ? "idle" : objects.status,
        errorCode: objects.errorCode,
        generation: 0,
      });
    };
    if (isPostgres) {
      for (const scope of expandedSchemas) {
        const parsed = parseSchemaScope(scope);
        if (parsed) addScope(scope, parsed.database, parsed.schema);
      }
    } else {
      for (const database of databaseListing.items) {
        addScope(database, database, "");
      }
    }
    return next;
    // store.getObjects is a pure read over catalog state — version bump re-derives.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- catalogVersion invalidates the read.
  }, [databaseListing, expandedSchemas, isPostgres, pageSize, queries, store, targetId, catalogVersion]);

  const loadingDetails = new Set<string>();
  for (const listing of objectListings.values()) {
    for (const object of listing.items) {
      const state = store.getDetailState({
        targetId,
        database: object.database,
        schema: object.schema ?? "",
        kind: object.kind,
        name: object.name,
      });
      if (state.status === "loading") loadingDetails.add(objectIdentityKey(object));
    }
  }

  return {
    databaseListing,
    schemaListings,
    objectListings,
    loadingDetails,
  };
}
