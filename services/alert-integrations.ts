import { apiClient } from "@/services/api-client";
import type {
  AlertIntegration,
  AlertIntegrationCreateRequest,
  AlertIntegrationListResponse,
  AlertIntegrationUpdateRequest,
  AlertIntegrationWithSecret,
} from "@/types/incident";

export function listAlertIntegrations(options?: {
  signal?: AbortSignal;
}): Promise<AlertIntegrationListResponse> {
  return options?.signal
    ? apiClient<AlertIntegrationListResponse>("/admin/alert-integrations", {
        signal: options.signal,
      })
    : apiClient<AlertIntegrationListResponse>("/admin/alert-integrations");
}

export function createAlertIntegration(
  input: AlertIntegrationCreateRequest,
): Promise<AlertIntegrationWithSecret> {
  return apiClient<AlertIntegrationWithSecret>("/admin/alert-integrations", {
    method: "POST",
    body: JSON.stringify({
      name: input.name.trim(),
      provider: input.provider,
      ...(input.hmacEnabled !== undefined
        ? { hmacEnabled: input.hmacEnabled }
        : {}),
      ...(input.externalSystem !== undefined
        ? {
            externalSystem:
              input.externalSystem === null
                ? null
                : input.externalSystem.trim() || null,
          }
        : {}),
      ...(input.allowedEnvironmentId !== undefined
        ? { allowedEnvironmentId: input.allowedEnvironmentId }
        : {}),
      ...(input.allowedOwnerId !== undefined
        ? { allowedOwnerId: input.allowedOwnerId }
        : {}),
      ...(input.defaultEnvironmentId !== undefined
        ? { defaultEnvironmentId: input.defaultEnvironmentId }
        : {}),
      ...(input.defaultTeamId !== undefined
        ? { defaultTeamId: input.defaultTeamId }
        : {}),
      ...(input.maxPriority !== undefined
        ? { maxPriority: input.maxPriority }
        : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    }),
  });
}

export function updateAlertIntegration(
  id: number,
  input: AlertIntegrationUpdateRequest,
): Promise<AlertIntegration> {
  const body: AlertIntegrationUpdateRequest = {};
  if (input.name !== undefined) {
    body.name = input.name.trim();
  }
  if (input.hmacEnabled !== undefined) {
    body.hmacEnabled = input.hmacEnabled;
  }
  if (input.externalSystem !== undefined) {
    body.externalSystem =
      input.externalSystem === null ? null : input.externalSystem.trim() || null;
  }
  if (input.allowedEnvironmentId !== undefined) {
    body.allowedEnvironmentId = input.allowedEnvironmentId;
  }
  if (input.allowedOwnerId !== undefined) {
    body.allowedOwnerId = input.allowedOwnerId;
  }
  if (input.defaultEnvironmentId !== undefined) {
    body.defaultEnvironmentId = input.defaultEnvironmentId;
  }
  if (input.defaultTeamId !== undefined) {
    body.defaultTeamId = input.defaultTeamId;
  }
  if (input.maxPriority !== undefined) {
    body.maxPriority = input.maxPriority;
  }
  if (input.isActive !== undefined) {
    body.isActive = input.isActive;
  }
  return apiClient<AlertIntegration>(`/admin/alert-integrations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteAlertIntegration(id: number): Promise<void> {
  return apiClient<void>(`/admin/alert-integrations/${id}`, {
    method: "DELETE",
  });
}

export function rotateAlertIntegrationSecret(
  id: number,
): Promise<AlertIntegrationWithSecret> {
  return apiClient<AlertIntegrationWithSecret>(
    `/admin/alert-integrations/${id}/rotate-secret`,
    {
      method: "POST",
    },
  );
}
