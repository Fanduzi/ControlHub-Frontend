import { apiClient } from "@/services/api-client";
import type {
  DBSlowQueryDraftIndexRequest,
  DBSlowQueryDraftIndexResponse,
  DBSlowQuerySortBy,
  DBSlowQueryTopResponse,
  DBSlowQueryTrendsResponse,
} from "@/types/db-slow-queries";

type RequestOptions = {
  signal?: AbortSignal;
};

function assertPositiveSafeId(id: number, label: string): number {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${label} must be a positive safe integer`);
  }
  return id;
}

export type DBSlowQueriesTopQuery = {
  sortBy?: DBSlowQuerySortBy;
  schema?: string;
  limit?: number;
  includeSystem?: boolean;
};

export type DBSlowQueriesTrendsQuery = {
  hours?: number;
  digest?: string;
  schema?: string;
};

export const dbSlowQueriesQueryKeys = {
  top: (
    resourceId: number,
    targetGeneration: number,
    sortBy: DBSlowQuerySortBy,
    schema: string,
    limit: number,
    includeSystem = false,
  ) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "gen",
      targetGeneration,
      "slow-queries",
      "top",
      sortBy,
      schema,
      limit,
      includeSystem,
    ] as const,
  trends: (
    resourceId: number,
    targetGeneration: number,
    hours: number,
    digest: string,
    schema: string,
  ) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "gen",
      targetGeneration,
      "slow-queries",
      "trends",
      hours,
      digest,
      schema,
    ] as const,
  trendsPrefix: (resourceId: number, targetGeneration: number) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "gen",
      targetGeneration,
      "slow-queries",
      "trends",
    ] as const,
};

export function getDatabaseSlowQueriesTop(
  resourceId: number,
  query?: DBSlowQueriesTopQuery,
  options?: RequestOptions,
): Promise<DBSlowQueryTopResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  const params = new URLSearchParams();
  if (query?.sortBy) {
    params.set("sortBy", query.sortBy);
  }
  if (query?.schema && query.schema.trim() !== "") {
    params.set("schema", query.schema.trim());
  }
  if (query?.limit !== undefined) {
    params.set("limit", String(query.limit));
  }
  if (query?.includeSystem) {
    params.set("includeSystem", "true");
  }
  const qs = params.toString();
  return apiClient<DBSlowQueryTopResponse>(
    `/databases/${validId}/slow-queries/top${qs ? `?${qs}` : ""}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function getDatabaseSlowQueriesTrends(
  resourceId: number,
  query?: DBSlowQueriesTrendsQuery,
  options?: RequestOptions,
): Promise<DBSlowQueryTrendsResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  const params = new URLSearchParams();
  if (query?.hours !== undefined) {
    params.set("hours", String(query.hours));
  }
  if (query?.digest && query.digest.trim() !== "") {
    params.set("digest", query.digest.trim());
  }
  if (query?.schema && query.schema.trim() !== "") {
    params.set("schema", query.schema.trim());
  }
  const qs = params.toString();
  return apiClient<DBSlowQueryTrendsResponse>(
    `/databases/${validId}/slow-queries/trends${qs ? `?${qs}` : ""}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function createDatabaseSlowQueryIndexDraft(
  resourceId: number,
  input: DBSlowQueryDraftIndexRequest,
): Promise<DBSlowQueryDraftIndexResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  return apiClient<DBSlowQueryDraftIndexResponse>(
    `/databases/${validId}/slow-queries/draft-index-change`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}
