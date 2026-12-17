import { ApiError, apiClient } from "@/services/api-client";
import type {
  ChangeSQLPrecheck,
  ChangeSQLPrecheckCreateRequest,
  ChangeSQLPrecheckListParams,
  ChangeSQLPrecheckListResponse,
  SQLLintRequest,
  SQLLintResponse,
} from "@/types/change-sql-precheck";

export async function lintChangeSql(
  input: SQLLintRequest,
  options?: { signal?: AbortSignal },
): Promise<SQLLintResponse> {
  const body: Record<string, unknown> = {
    engine: input.engine,
    sql: input.sql,
  };
  if (input.environmentId !== undefined) {
    if (
      typeof input.environmentId !== "number" ||
      !Number.isSafeInteger(input.environmentId) ||
      input.environmentId < 0
    ) {
      throw new RangeError(
        "environmentId must be a non-negative safe integer",
      );
    }
    body.environmentId = input.environmentId === 0 ? 0 : input.environmentId;
  }
  return apiClient<SQLLintResponse>("/changes/sql-lint", {
    method: "POST",
    body: JSON.stringify(body),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export function listChangeSqlPrechecks(
  changeId: number,
  params: ChangeSQLPrecheckListParams = {},
  options?: { signal?: AbortSignal },
): Promise<ChangeSQLPrecheckListResponse> {
  const search = new URLSearchParams();
  if (params.page !== undefined) search.set("page", String(params.page));
  if (params.pageSize !== undefined) {
    search.set("pageSize", String(params.pageSize));
  }
  const qs = search.toString();
  const path = qs
    ? `/changes/${changeId}/sql-prechecks?${qs}`
    : `/changes/${changeId}/sql-prechecks`;
  return options?.signal
    ? apiClient<ChangeSQLPrecheckListResponse>(path, { signal: options.signal })
    : apiClient<ChangeSQLPrecheckListResponse>(path);
}

export async function getChangeSqlPrecheck(
  changeId: number,
  precheckId: number,
  options?: { signal?: AbortSignal },
): Promise<ChangeSQLPrecheck | null> {
  const path = `/changes/${changeId}/sql-prechecks/${precheckId}`;
  try {
    return await (options?.signal
      ? apiClient<ChangeSQLPrecheck>(path, { signal: options.signal })
      : apiClient<ChangeSQLPrecheck>(path));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function attachChangeSqlPrecheck(
  changeId: number,
  input: ChangeSQLPrecheckCreateRequest,
  options?: { signal?: AbortSignal },
): Promise<ChangeSQLPrecheck> {
  const body: Record<string, unknown> = {
    engine: input.engine,
    sql: input.sql,
  };
  if (
    typeof input.targetResourceId === "number" &&
    Number.isInteger(input.targetResourceId) &&
    input.targetResourceId > 0
  ) {
    body.targetResourceId = input.targetResourceId;
  }
  if (input.database?.trim()) {
    body.database = input.database.trim();
  }
  if (input.schema?.trim()) {
    body.schema = input.schema.trim();
  }
  return apiClient<ChangeSQLPrecheck>(`/changes/${changeId}/sql-prechecks`, {
    method: "POST",
    body: JSON.stringify(body),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}
