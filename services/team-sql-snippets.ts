import { ApiError, apiClient } from "@/services/api-client";
import type {
  TeamSQLSnippet,
  TeamSQLSnippetCreateRequest,
  TeamSQLSnippetListParams,
  TeamSQLSnippetListResponse,
  TeamSQLSnippetPatchRequest,
} from "@/types/team-sql-snippet";

export function listTeamSqlSnippets(
  params: TeamSQLSnippetListParams = {},
  options?: { signal?: AbortSignal },
): Promise<TeamSQLSnippetListResponse> {
  const search = new URLSearchParams();
  if (params.engine) search.set("engine", params.engine);
  if (params.teamId !== undefined) search.set("teamId", String(params.teamId));
  if (params.tag?.trim()) search.set("tag", params.tag.trim().toLowerCase());
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.page !== undefined) search.set("page", String(params.page));
  if (params.pageSize !== undefined) {
    search.set("pageSize", String(params.pageSize));
  }
  const qs = search.toString();
  const path = qs ? `/query/team-snippets?${qs}` : "/query/team-snippets";
  return options?.signal
    ? apiClient<TeamSQLSnippetListResponse>(path, { signal: options.signal })
    : apiClient<TeamSQLSnippetListResponse>(path);
}

export async function getTeamSqlSnippet(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<TeamSQLSnippet | null> {
  const path = `/query/team-snippets/${id}`;
  try {
    return await (options?.signal
      ? apiClient<TeamSQLSnippet>(path, { signal: options.signal })
      : apiClient<TeamSQLSnippet>(path));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function createTeamSqlSnippet(
  input: TeamSQLSnippetCreateRequest,
  options?: { signal?: AbortSignal },
): Promise<TeamSQLSnippet> {
  const isGlobal = input.isGlobal === true;
  const body: Record<string, unknown> = {
    name: input.name.trim(),
    engineType: input.engineType,
    statement: input.statement.trim(),
    isGlobal,
  };
  if (input.description !== undefined && input.description.trim().length > 0) {
    body.description = input.description.trim();
  }
  if (input.tags && input.tags.length > 0) {
    body.tags = input.tags;
  }
  if (!isGlobal) {
    if (input.owningTeamId !== undefined) {
      body.owningTeamId = input.owningTeamId;
    }
    if (input.scopeEnvironmentId !== undefined) {
      body.scopeEnvironmentId = input.scopeEnvironmentId;
    }
    if (input.scopeOwnerId !== undefined) {
      body.scopeOwnerId = input.scopeOwnerId;
    }
  }
  return apiClient<TeamSQLSnippet>("/query/team-snippets", {
    method: "POST",
    body: JSON.stringify(body),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export function updateTeamSqlSnippet(
  id: number,
  input: TeamSQLSnippetPatchRequest,
  options?: { signal?: AbortSignal },
): Promise<TeamSQLSnippet> {
  const body: Record<string, unknown> = {
    expectedVersion: input.expectedVersion,
  };
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.description !== undefined) {
    body.description = input.description.trim();
  }
  if (input.engineType !== undefined) body.engineType = input.engineType;
  if (input.statement !== undefined) body.statement = input.statement.trim();
  if (input.tags !== undefined) body.tags = input.tags;

  return apiClient<TeamSQLSnippet>(`/query/team-snippets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export function deleteTeamSqlSnippet(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<void> {
  return apiClient<void>(`/query/team-snippets/${id}`, {
    method: "DELETE",
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}
