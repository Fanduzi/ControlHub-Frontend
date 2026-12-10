import { apiClient } from "@/services/api-client";
import type {
  WorkbookEngineConfigListResponse,
  WorkbookEngineConfigSummary,
  WorkbookEngineConfigUpsertInput,
} from "@/types/workbook-engine-config";

export function listWorkbookEngineConfigs(options?: {
  signal?: AbortSignal;
}): Promise<WorkbookEngineConfigListResponse> {
  return options?.signal
    ? apiClient<WorkbookEngineConfigListResponse>("/admin/workbook-engines", {
        signal: options.signal,
      })
    : apiClient<WorkbookEngineConfigListResponse>("/admin/workbook-engines");
}

export function getWorkbookEngineConfig(
  resourceId: number,
  options?: { signal?: AbortSignal },
): Promise<WorkbookEngineConfigSummary> {
  const path = `/admin/workbook-engines/${resourceId}`;
  return options?.signal
    ? apiClient<WorkbookEngineConfigSummary>(path, { signal: options.signal })
    : apiClient<WorkbookEngineConfigSummary>(path);
}

export function upsertWorkbookEngineConfig(
  resourceId: number,
  input: WorkbookEngineConfigUpsertInput,
): Promise<WorkbookEngineConfigSummary> {
  return apiClient<WorkbookEngineConfigSummary>(
    `/admin/workbook-engines/${resourceId}`,
    {
      method: "PUT",
      body: JSON.stringify({
        engine: input.engine,
        credentialRef: input.credentialRef.trim(),
        environmentPolicy: input.environmentPolicy,
        enabled: input.enabled,
        config: input.config,
      }),
    },
  );
}

export function deleteWorkbookEngineConfig(resourceId: number): Promise<void> {
  return apiClient<void>(`/admin/workbook-engines/${resourceId}`, {
    method: "DELETE",
  });
}
