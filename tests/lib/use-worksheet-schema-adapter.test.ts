import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { COMPLETION_PAGE_SIZE, SchemaCatalog, type SchemaCatalogFetch } from "@/lib/schema-catalog";
import { useWorksheetSchemaAdapter } from "@/lib/use-worksheet-schema-adapter";
import type { SchemaCatalogNote } from "@/types/data-dictionary";
import type { ObjectDetailResponse } from "@/types/query-schema";
import type { PageInfo } from "@/types/resource";

function pageInfo(): PageInfo {
  return {
    page: 1,
    pageSize: COMPLETION_PAGE_SIZE,
    totalItems: 1,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  };
}

function buildDetail(overrides: Partial<ObjectDetailResponse> = {}): ObjectDetailResponse {
  return {
    targetResourceId: 1,
    database: "mydb",
    name: "users",
    kind: "table",
    columns: [
      { name: "id", databaseType: "INT", ordinalPosition: 1, nullable: false, primaryKey: true, autoIncrement: true },
      { name: "email", databaseType: "VARCHAR", ordinalPosition: 2, nullable: false, primaryKey: false, autoIncrement: false },
    ],
    indexes: [],
    foreignKeys: [],
    truncated: { columns: false, indexes: false, foreignKeys: false },
    ...overrides,
  };
}

function createFetch(overrides: Partial<SchemaCatalogFetch> = {}): SchemaCatalogFetch {
  return {
    getDatabases: async () => ({
      defaultDatabase: "mydb",
      items: [{ name: "mydb" }, { name: "other" }],
      pageInfo: pageInfo(),
    }),
    getSchemas: async () => ({
      items: [{ name: "public" }],
      pageInfo: pageInfo(),
    }),
    getObjects: async (_targetId, params) => ({
      items: [{ database: params.database, name: "users", kind: "table" as const }],
      pageInfo: pageInfo(),
    }),
    getObjectDetails: async () => buildDetail(),
    ...overrides,
  };
}

describe("useWorksheetSchemaAdapter", () => {
  it("returns undefined when targetId is missing", () => {
    const catalog = new SchemaCatalog(createFetch());
    const { result } = renderHook(() => useWorksheetSchemaAdapter(catalog, undefined, "mydb"));
    expect(result.current.namespace).toBeUndefined();
  });

  it("offers only database-name completion when no database is selected", async () => {
    const catalog = new SchemaCatalog(createFetch());
    await catalog.ensureDatabases(1, { page: 1, pageSize: COMPLETION_PAGE_SIZE });
    const { result } = renderHook(() => useWorksheetSchemaAdapter(catalog, 1, undefined));
    expect(result.current.namespace?.databases).toEqual(["mydb", "other"]);
    expect(result.current.namespace?.tables).toEqual([]);
  });

  it("builds namespace from catalog objects and ready details", async () => {
    const catalog = new SchemaCatalog(createFetch());
    await catalog.ensureDatabases(1, { page: 1, pageSize: COMPLETION_PAGE_SIZE });
    await catalog.ensureObjects(1, "mydb", { page: 1, pageSize: COMPLETION_PAGE_SIZE });
    await catalog.ensureDetail({ targetId: 1, database: "mydb", schema: "", kind: "table", name: "users" });
    const { result } = renderHook(() => useWorksheetSchemaAdapter(catalog, 1, "mydb"));
    expect(result.current.namespace?.tables).toEqual([{ name: "users", kind: "table" }]);
    expect(result.current.namespace?.loadedColumns?.users).toEqual(["id", "email"]);
  });

  it("columnFetcher returns empty when the table is unknown", async () => {
    const catalog = new SchemaCatalog(createFetch());
    const { result } = renderHook(() => useWorksheetSchemaAdapter(catalog, 1, "mydb"));
    await expect(result.current.columnFetcher!("ghost")).resolves.toEqual([]);
  });

  it("fetches team business notes once per (targetId, database, schema), merges with DB column metadata, and clears cleanly on scope switch", async () => {
    const makeNote = (overrides: Partial<SchemaCatalogNote>): SchemaCatalogNote => ({
      id: 1,
      resourceId: 1,
      database: "mydb",
      schema: "",
      table: "users",
      column: "",
      businessNote: "",
      tags: [],
      createdAt: "2026-12-17T00:00:00Z",
      updatedAt: "2026-12-17T00:00:00Z",
      ...overrides,
    });

    const listNotes = vi.fn(async (params: { resourceId?: number; database?: string; schema?: string }) => {
      if (params.resourceId === 1 && params.database === "mydb" && !params.schema) {
        return {
          items: [
            makeNote({
              id: 1,
              table: "users",
              column: "",
              businessNote: "用户主表",
              tags: ["核心业务"],
            }),
            makeNote({
              id: 2,
              table: "users",
              column: "email",
              businessNote: "登录邮箱（脱敏）",
              tags: ["PII"],
            }),
            // Mismatched database row must be strictly ignored by scope guard
            makeNote({
              id: 99,
              resourceId: 1,
              database: "other",
              table: "users",
              column: "email",
              businessNote: "SHOULD_NOT_LEAK",
            }),
          ],
        };
      }
      if (params.resourceId === 1 && params.database === "other") {
        return { items: [] };
      }
      return { items: [] };
    });

    const catalog = new SchemaCatalog(createFetch({ listNotes }));
    await catalog.ensureObjects(1, "mydb", { page: 1, pageSize: COMPLETION_PAGE_SIZE });
    await catalog.ensureDetail({ targetId: 1, database: "mydb", schema: "", kind: "table", name: "users" });

    const { result, rerender } = renderHook(
      ({ targetId, db, schema, pg }: { targetId?: number; db?: string; schema?: string; pg?: boolean }) =>
        useWorksheetSchemaAdapter(catalog, targetId, db, schema, pg),
      { initialProps: { targetId: 1, db: "mydb", schema: undefined as string | undefined, pg: false } },
    );

    await waitFor(() => {
      expect(result.current.namespace?.tableNotes?.users).toEqual({
        businessNote: "用户主表",
        tags: ["核心业务"],
      });
    });

    expect(result.current.namespace?.columnNotes?.users?.email).toEqual({
      dataType: "VARCHAR",
      businessNote: "登录邮箱（脱敏）",
      tags: ["PII"],
    });
    expect(result.current.namespace?.columnNotes?.users?.id).toEqual({
      dataType: "INT",
    });
    expect(listNotes).toHaveBeenCalledTimes(1);

    // Re-rendering in the same scope hits the cache without refetching.
    rerender({ targetId: 1, db: "mydb", schema: undefined, pg: false });
    expect(listNotes).toHaveBeenCalledTimes(1);

    // Switching database immediately clears previous database's notes — zero leakage.
    rerender({ targetId: 1, db: "other", schema: undefined, pg: false });
    expect(result.current.namespace?.tableNotes).toBeUndefined();
    expect(result.current.namespace?.columnNotes).toBeUndefined();
    await waitFor(() => {
      expect(listNotes).toHaveBeenCalledTimes(2);
    });
    expect(result.current.namespace?.tableNotes).toBeUndefined();
  });

  it("aborts in-flight note requests on scope switch and degrades silently on fetch failure", async () => {
    const signals: AbortSignal[] = [];
    const rejectFirst: { current: ((err: Error) => void) | null } = { current: null };
    const listNotes = vi.fn(
      (
        params: { resourceId?: number; database?: string; schema?: string },
        options?: { readonly signal?: AbortSignal },
      ) => {
        if (options?.signal) signals.push(options.signal);
        if (params.schema === "public") {
          return new Promise<{ items: SchemaCatalogNote[] }>((_resolve, reject) => {
            rejectFirst.current = reject;
          });
        }
        return Promise.reject(new Error("notes service temporarily unavailable"));
      },
    );

    const catalog = new SchemaCatalog(createFetch({ listNotes }));
    const { result, rerender } = renderHook(
      ({ schema }: { schema: string }) =>
        useWorksheetSchemaAdapter(catalog, 1, "appdb", schema, true),
      { initialProps: { schema: "public" } },
    );

    await waitFor(() => {
      expect(listNotes).toHaveBeenCalledTimes(1);
    });
    expect(signals[0]?.aborted).toBe(false);

    // Switch PG schema before first request resolves -> first AbortController is aborted.
    rerender({ schema: "billing" });
    expect(signals[0]?.aborted).toBe(true);
    rejectFirst.current?.(new Error("aborted"));

    await waitFor(() => {
      expect(listNotes).toHaveBeenCalledTimes(2);
    });
    // Failure silently degrades with namespace still intact and no notes leaked.
    expect(result.current.namespace).toBeDefined();
    expect(result.current.namespace?.tableNotes).toBeUndefined();
  });
});
