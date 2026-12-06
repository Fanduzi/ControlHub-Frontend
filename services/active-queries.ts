import { apiClient } from "@/services/api-client";
import type {
  ActiveQueryListResponse,
  KillActiveQueryRequest,
  KillActiveQueryResponse,
} from "@/types/active-query";

export const MAX_KILL_REASON_LENGTH = 200;

export function listActiveQueries(
  options?: { readonly signal?: AbortSignal },
): Promise<ActiveQueryListResponse> {
  return apiClient<ActiveQueryListResponse>(
    "/query-executions/active",
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function killActiveQuery(
  activeId: string,
  reason?: string,
  options?: { readonly signal?: AbortSignal },
): Promise<KillActiveQueryResponse> {
  const trimmed = reason
    ? Array.from(reason.trim()).slice(0, MAX_KILL_REASON_LENGTH).join("")
    : "";
  const body: KillActiveQueryRequest = trimmed ? { reason: trimmed } : {};

  return apiClient<KillActiveQueryResponse>(
    `/query-executions/active/${encodeURIComponent(activeId)}/kill`,
    {
      method: "POST",
      body: JSON.stringify(body),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}
