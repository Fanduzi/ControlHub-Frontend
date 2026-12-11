import { apiClient } from "@/services/api-client";
import type {
  DiscoveryRunListParams,
  DiscoveryRunListResponse,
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
