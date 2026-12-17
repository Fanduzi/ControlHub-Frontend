import { apiClient } from "@/services/api-client";
import {
  ER_GRAPH_MAX_TABLES_LIMIT,
  type AddFavoriteTableRequest,
  type DatabaseERGraphParams,
  type DatabaseERGraphResponse,
  type FavoriteTable,
  type ListCatalogNotesParams,
  type ListCatalogNotesResponse,
  type ListFavoriteTablesResponse,
  type RemoveFavoriteTableParams,
  type SchemaCatalogNote,
  type UpsertCatalogNoteRequest,
} from "@/types/data-dictionary";
import type { SchemaCatalogSearchResponse } from "@/types/query-schema";

type RequestOptions = {
  signal?: AbortSignal;
};

function assertPositiveSafeInt(value: number, fieldName: string): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    throw new RangeError(`${fieldName} must be a positive safe integer`);
  }
  return value;
}

function normalizeNote(raw: SchemaCatalogNote): SchemaCatalogNote {
  return {
    ...raw,
    schema: raw.schema ?? "",
    column: raw.column ?? "",
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    createdAt: raw.createdAt ?? "",
    updatedAt: raw.updatedAt ?? "",
  };
}

function normalizeFavorite(raw: FavoriteTable): FavoriteTable {
  return {
    ...raw,
    schema: raw.schema ?? "",
    resourceDisplayName: raw.resourceDisplayName ?? "",
    engine: raw.engine ?? "",
    environment: raw.environment ?? "",
    createdAt: raw.createdAt ?? "",
  };
}

function normalizeERGraph(raw: DatabaseERGraphResponse): DatabaseERGraphResponse {
  return {
    ...raw,
    schema: raw.schema ?? "",
    nodes: Array.isArray(raw.nodes)
      ? raw.nodes.map((node) => ({
          ...node,
          comment: node.comment ?? "",
          businessNote: node.businessNote ?? "",
          tags: Array.isArray(node.tags) ? node.tags : [],
          isFavorite: Boolean(node.isFavorite),
          columns: Array.isArray(node.columns)
            ? node.columns.map((col) => ({
                ...col,
                comment: col.comment ?? "",
                businessNote: col.businessNote ?? "",
              }))
            : [],
        }))
      : [],
    edges: Array.isArray(raw.edges) ? raw.edges : [],
  };
}

export async function searchDataDictionary(
  q: string,
  options?: { environmentId?: number; signal?: AbortSignal },
): Promise<SchemaCatalogSearchResponse> {
  const trimmed = q.trim();
  const params = new URLSearchParams({ q: trimmed });
  if (options?.environmentId !== undefined) {
    params.set(
      "environmentId",
      String(assertPositiveSafeInt(options.environmentId, "environmentId")),
    );
  }
  const raw = await apiClient<SchemaCatalogSearchResponse>(
    `/schema-catalog/search?${params.toString()}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
  return {
    ...raw,
    items: Array.isArray(raw?.items)
      ? raw.items.map((item) => ({
          ...item,
          ...(Array.isArray(item.tags) ? { tags: item.tags } : {}),
        }))
      : [],
    skipped: Array.isArray(raw?.skipped) ? raw.skipped : [],
  };
}

export async function listCatalogNotes(
  params: ListCatalogNotesParams = {},
  options?: RequestOptions,
): Promise<ListCatalogNotesResponse> {
  const searchParams = new URLSearchParams();
  if (params.resourceId !== undefined) {
    searchParams.set(
      "resourceId",
      String(assertPositiveSafeInt(params.resourceId, "resourceId")),
    );
  }
  if (params.database?.trim()) {
    searchParams.set("database", params.database.trim());
  }
  if (params.schema?.trim()) {
    searchParams.set("schema", params.schema.trim());
  }
  if (params.table?.trim()) {
    searchParams.set("table", params.table.trim());
  }
  if (params.q?.trim()) {
    searchParams.set("q", params.q.trim());
  }
  const query = searchParams.toString();
  const path = query ? `/schema-catalog/notes?${query}` : "/schema-catalog/notes";
  const raw = await apiClient<ListCatalogNotesResponse>(
    path,
    options?.signal ? { signal: options.signal } : undefined,
  );
  return {
    items: Array.isArray(raw?.items) ? raw.items.map(normalizeNote) : [],
  };
}

export async function upsertCatalogNote(
  req: UpsertCatalogNoteRequest,
  options?: RequestOptions,
): Promise<SchemaCatalogNote> {
  const resourceId = assertPositiveSafeInt(req.resourceId, "resourceId");
  const payload = {
    resourceId,
    database: req.database.trim(),
    schema: (req.schema ?? "").trim(),
    table: req.table.trim(),
    column: (req.column ?? "").trim(),
    businessNote: req.businessNote.trim(),
    tags: (req.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
  };
  const raw = await apiClient<SchemaCatalogNote>("/schema-catalog/notes", {
    method: "PUT",
    body: JSON.stringify(payload),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
  return normalizeNote(raw);
}

export async function deleteCatalogNote(
  id: number,
  options?: RequestOptions,
): Promise<void> {
  const validId = assertPositiveSafeInt(id, "id");
  await apiClient<void>(`/schema-catalog/notes/${validId}`, {
    method: "DELETE",
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export async function listFavoriteTables(
  options?: RequestOptions,
): Promise<ListFavoriteTablesResponse> {
  const raw = await apiClient<ListFavoriteTablesResponse>(
    "/me/favorite-tables",
    options?.signal ? { signal: options.signal } : undefined,
  );
  return {
    items: Array.isArray(raw?.items) ? raw.items.map(normalizeFavorite) : [],
  };
}

export async function addFavoriteTable(
  req: AddFavoriteTableRequest,
  options?: RequestOptions,
): Promise<FavoriteTable> {
  const resourceId = assertPositiveSafeInt(req.resourceId, "resourceId");
  const payload = {
    resourceId,
    database: req.database.trim(),
    schema: (req.schema ?? "").trim(),
    table: req.table.trim(),
  };
  const raw = await apiClient<FavoriteTable>("/me/favorite-tables", {
    method: "PUT",
    body: JSON.stringify(payload),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
  return normalizeFavorite(raw);
}

export async function removeFavoriteTable(
  params: RemoveFavoriteTableParams,
  options?: RequestOptions,
): Promise<void> {
  const resourceId = assertPositiveSafeInt(params.resourceId, "resourceId");
  const searchParams = new URLSearchParams();
  searchParams.set("resourceId", String(resourceId));
  searchParams.set("database", params.database.trim());
  if (params.schema?.trim()) {
    searchParams.set("schema", params.schema.trim());
  }
  searchParams.set("table", params.table.trim());
  await apiClient<void>(`/me/favorite-tables?${searchParams.toString()}`, {
    method: "DELETE",
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export async function getDatabaseERGraph(
  targetId: number,
  params: DatabaseERGraphParams = {},
  options?: RequestOptions,
): Promise<DatabaseERGraphResponse> {
  const validTargetId = assertPositiveSafeInt(targetId, "targetId");
  const searchParams = new URLSearchParams();
  if (params.database?.trim()) {
    searchParams.set("database", params.database.trim());
  }
  if (params.schema?.trim()) {
    searchParams.set("schema", params.schema.trim());
  }
  if (params.maxTables !== undefined) {
    if (
      typeof params.maxTables !== "number" ||
      !Number.isSafeInteger(params.maxTables) ||
      params.maxTables < 1 ||
      params.maxTables > ER_GRAPH_MAX_TABLES_LIMIT
    ) {
      throw new RangeError(
        `maxTables must be a safe integer between 1 and ${ER_GRAPH_MAX_TABLES_LIMIT}`,
      );
    }
    searchParams.set("maxTables", String(params.maxTables));
  }
  const query = searchParams.toString();
  const path = query
    ? `/query-targets/${validTargetId}/er-graph?${query}`
    : `/query-targets/${validTargetId}/er-graph`;
  const raw = await apiClient<DatabaseERGraphResponse>(
    path,
    options?.signal ? { signal: options.signal } : undefined,
  );
  return normalizeERGraph(raw);
}
