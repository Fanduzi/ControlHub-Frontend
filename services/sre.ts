import { ApiError, apiClient } from "@/services/api-client";
import type {
  DiscoveryRunListParams,
  DiscoveryRunListResponse,
  ServiceSLOCreateRequest,
  ServiceSLOListParams,
  ServiceSLOListResponse,
  ServiceSLOPatchRequest,
  ServiceSLOWithEvaluation,
  SREMetricsParams,
  SREMetricsResponse,
  SRETrendsResponse,
} from "@/types/sre";

function buildSREMetricsQuery(params: SREMetricsParams): string {
  const search = new URLSearchParams();
  if (params.window) search.set("window", params.window);
  if (params.teamId) search.set("teamId", String(params.teamId));
  if (params.environmentId) {
    search.set("environmentId", String(params.environmentId));
  }
  if (params.tier) search.set("tier", params.tier);
  return search.toString();
}

export function getSREMetrics(
  params: SREMetricsParams = {},
  options?: { signal?: AbortSignal },
): Promise<SREMetricsResponse> {
  const qs = buildSREMetricsQuery(params);
  const path = qs ? `/ops/metrics/sre?${qs}` : "/ops/metrics/sre";
  return options?.signal
    ? apiClient<SREMetricsResponse>(path, { signal: options.signal })
    : apiClient<SREMetricsResponse>(path);
}

export function getSRETrends(
  params: SREMetricsParams = {},
  options?: { signal?: AbortSignal },
): Promise<SRETrendsResponse> {
  const qs = buildSREMetricsQuery(params);
  const path = qs ? `/ops/metrics/sre/trends?${qs}` : "/ops/metrics/sre/trends";
  return options?.signal
    ? apiClient<SRETrendsResponse>(path, { signal: options.signal })
    : apiClient<SRETrendsResponse>(path);
}

export function listDiscoveryRuns(
  params: DiscoveryRunListParams = {},
  options?: { signal?: AbortSignal },
): Promise<DiscoveryRunListResponse> {
  const search = new URLSearchParams();
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  if (params.source) search.set("source", params.source);
  if (params.environmentId) {
    search.set("environmentId", String(params.environmentId));
  }
  if (params.status) search.set("status", params.status);
  const qs = search.toString();
  const path = qs ? `/ops/discovery-runs?${qs}` : "/ops/discovery-runs";
  return options?.signal
    ? apiClient<DiscoveryRunListResponse>(path, { signal: options.signal })
    : apiClient<DiscoveryRunListResponse>(path);
}

export function listServiceSLOs(
  params: ServiceSLOListParams = {},
  options?: { signal?: AbortSignal },
): Promise<ServiceSLOListResponse> {
  const search = new URLSearchParams();
  if (params.resourceId) search.set("resourceId", String(params.resourceId));
  if (params.environmentId) {
    search.set("environmentId", String(params.environmentId));
  }
  if (params.sliKind) search.set("sliKind", params.sliKind);
  if (params.isActive !== undefined) {
    search.set("isActive", String(params.isActive));
  }
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const qs = search.toString();
  const path = qs ? `/ops/slos?${qs}` : "/ops/slos";
  return options?.signal
    ? apiClient<ServiceSLOListResponse>(path, { signal: options.signal })
    : apiClient<ServiceSLOListResponse>(path);
}

export async function getServiceSLO(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<ServiceSLOWithEvaluation | null> {
  try {
    return await (options?.signal
      ? apiClient<ServiceSLOWithEvaluation>(`/ops/slos/${id}`, {
          signal: options.signal,
        })
      : apiClient<ServiceSLOWithEvaluation>(`/ops/slos/${id}`));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function createServiceSLO(
  input: ServiceSLOCreateRequest,
): Promise<ServiceSLOWithEvaluation> {
  return apiClient<ServiceSLOWithEvaluation>("/ops/slos", {
    method: "POST",
    body: JSON.stringify({
      resourceId: input.resourceId,
      name: input.name.trim(),
      ...(input.description?.trim()
        ? { description: input.description.trim() }
        : {}),
      sliKind: input.sliKind,
      targetValue: input.targetValue,
      windowDays: input.windowDays,
      ...(input.severityFilter ? { severityFilter: input.severityFilter } : {}),
      ...(input.burnRateFastThreshold !== undefined
        ? { burnRateFastThreshold: input.burnRateFastThreshold }
        : {}),
      ...(input.burnRateSlowThreshold !== undefined
        ? { burnRateSlowThreshold: input.burnRateSlowThreshold }
        : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    }),
  });
}

export function updateServiceSLO(
  id: number,
  input: ServiceSLOPatchRequest,
): Promise<ServiceSLOWithEvaluation> {
  const body: ServiceSLOPatchRequest = {};
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.description !== undefined) {
    body.description = input.description.trim();
  }
  if (input.targetValue !== undefined) body.targetValue = input.targetValue;
  if (input.severityFilter !== undefined) {
    body.severityFilter = input.severityFilter;
  }
  if (input.burnRateFastThreshold !== undefined) {
    body.burnRateFastThreshold = input.burnRateFastThreshold;
  }
  if (input.burnRateSlowThreshold !== undefined) {
    body.burnRateSlowThreshold = input.burnRateSlowThreshold;
  }
  if (input.isActive !== undefined) body.isActive = input.isActive;
  return apiClient<ServiceSLOWithEvaluation>(`/ops/slos/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteServiceSLO(id: number): Promise<void> {
  return apiClient<void>(`/ops/slos/${id}`, {
    method: "DELETE",
  });
}
