import { apiClient } from "@/services/api-client";
import type {
  ExpiryRadarListQuery,
  ExpiryRadarListResponse,
} from "@/types/expiry-radar";

export function listExpiryRadar(
  query: ExpiryRadarListQuery = {},
  options?: { signal?: AbortSignal },
): Promise<ExpiryRadarListResponse> {
  const params = new URLSearchParams();
  if (query.itemKind) params.set("itemKind", query.itemKind);
  if (query.bucket) params.set("bucket", query.bucket);
  if (query.environmentId) {
    params.set("environmentId", String(query.environmentId));
  }
  if (query.horizonDays) params.set("horizonDays", String(query.horizonDays));
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const qs = params.toString();
  const path = qs ? `/ops/expiry-radar?${qs}` : "/ops/expiry-radar";
  return options?.signal
    ? apiClient<ExpiryRadarListResponse>(path, { signal: options.signal })
    : apiClient<ExpiryRadarListResponse>(path);
}
