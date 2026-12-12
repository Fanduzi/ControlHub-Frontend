import { ApiError, apiClient } from "@/services/api-client";
import type {
  BlastRadiusResponse,
  ResourceProbeConfig,
  ResourceProbeConfigListResponse,
  ResourceProbeConfigUpsertRequest,
} from "@/types/blast-radius";

export function getResourceBlastRadius(
  resourceId: number,
  depth = 4,
  options?: { signal?: AbortSignal },
): Promise<BlastRadiusResponse> {
  const clamped = Math.max(1, Math.min(32, Math.trunc(depth)));
  const path = `/resources/${resourceId}/blast-radius?depth=${clamped}`;
  return options?.signal
    ? apiClient<BlastRadiusResponse>(path, { signal: options.signal })
    : apiClient<BlastRadiusResponse>(path);
}

export function listResourceProbeConfigs(options?: {
  environmentId?: number;
  enabledOnly?: boolean;
  signal?: AbortSignal;
}): Promise<ResourceProbeConfigListResponse> {
  const params = new URLSearchParams();
  if (options?.environmentId) {
    params.set("environmentId", String(options.environmentId));
  }
  if (options?.enabledOnly) {
    params.set("enabledOnly", "true");
  }
  const qs = params.toString();
  const path = qs ? `/resource-probe-configs?${qs}` : "/resource-probe-configs";
  return options?.signal
    ? apiClient<ResourceProbeConfigListResponse>(path, {
        signal: options.signal,
      })
    : apiClient<ResourceProbeConfigListResponse>(path);
}

export async function getResourceProbeConfig(
  resourceId: number,
  options?: { signal?: AbortSignal },
): Promise<ResourceProbeConfig | null> {
  const path = `/resources/${resourceId}/probe-config`;
  try {
    return await (options?.signal
      ? apiClient<ResourceProbeConfig>(path, { signal: options.signal })
      : apiClient<ResourceProbeConfig>(path));
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 404 &&
      error.code === "probe_config_not_found"
    ) {
      return null;
    }
    throw error;
  }
}

export function upsertResourceProbeConfig(
  resourceId: number,
  input: ResourceProbeConfigUpsertRequest,
): Promise<ResourceProbeConfig> {
  return apiClient<ResourceProbeConfig>(
    `/resources/${resourceId}/probe-config`,
    {
      method: "PUT",
      body: JSON.stringify({
        protocol: input.protocol,
        port: input.port ?? null,
        path: input.path?.trim() ? input.path.trim() : null,
        expectedStatus: input.expectedStatus ?? null,
        tlsServerName: input.tlsServerName?.trim()
          ? input.tlsServerName.trim()
          : null,
        ...(input.targetHost !== undefined
          ? {
              targetHost: input.targetHost?.trim()
                ? input.targetHost.trim()
                : null,
            }
          : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      }),
    },
  );
}

export function deleteResourceProbeConfig(resourceId: number): Promise<void> {
  return apiClient<void>(`/resources/${resourceId}/probe-config`, {
    method: "DELETE",
  });
}
