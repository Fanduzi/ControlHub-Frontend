import { apiClient } from "@/services/api-client";
import type {
  CIIntegration,
  CIIntegrationCreateRequest,
  CIIntegrationListResponse,
  CIIntegrationUpdateRequest,
  CIIntegrationWithSecret,
} from "@/types/ci-integration";
import type { QueryCredentialSecretRewrapResult } from "@/types/query-credential";

export function listCIIntegrations(options?: {
  signal?: AbortSignal;
}): Promise<CIIntegrationListResponse> {
  return options?.signal
    ? apiClient<CIIntegrationListResponse>("/admin/ci-integrations", {
        signal: options.signal,
      })
    : apiClient<CIIntegrationListResponse>("/admin/ci-integrations");
}

export function createCIIntegration(
  input: CIIntegrationCreateRequest,
): Promise<CIIntegrationWithSecret> {
  const trimmedPrefix = input.allowedSourceUrlPrefix?.trim();
  return apiClient<CIIntegrationWithSecret>("/admin/ci-integrations", {
    method: "POST",
    body: JSON.stringify({
      name: input.name.trim(),
      provider: input.provider,
      ...(input.allowedEnvironmentId != null
        ? { allowedEnvironmentId: input.allowedEnvironmentId }
        : {}),
      ...(input.defaultEnvironmentId != null
        ? { defaultEnvironmentId: input.defaultEnvironmentId }
        : {}),
      ...(input.defaultTeamId != null
        ? { defaultTeamId: input.defaultTeamId }
        : {}),
      ...(trimmedPrefix ? { allowedSourceUrlPrefix: trimmedPrefix } : {}),
      ...(input.autoCreateIncidentOnFailure !== undefined
        ? { autoCreateIncidentOnFailure: input.autoCreateIncidentOnFailure }
        : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    }),
  });
}

export function updateCIIntegration(
  id: number,
  input: CIIntegrationUpdateRequest,
): Promise<CIIntegration> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.allowedEnvironmentId !== undefined) {
    body.allowedEnvironmentId = input.allowedEnvironmentId;
  }
  if (input.defaultEnvironmentId !== undefined) {
    body.defaultEnvironmentId = input.defaultEnvironmentId;
  }
  if (input.defaultTeamId !== undefined) {
    body.defaultTeamId = input.defaultTeamId;
  }
  if (input.allowedSourceUrlPrefix !== undefined) {
    body.allowedSourceUrlPrefix =
      input.allowedSourceUrlPrefix === null
        ? null
        : input.allowedSourceUrlPrefix.trim() || null;
  }
  if (input.autoCreateIncidentOnFailure !== undefined) {
    body.autoCreateIncidentOnFailure = input.autoCreateIncidentOnFailure;
  }
  if (input.isActive !== undefined) body.isActive = input.isActive;
  if (input.version !== undefined) body.version = input.version;
  return apiClient<CIIntegration>(`/admin/ci-integrations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteCIIntegration(id: number): Promise<void> {
  return apiClient<void>(`/admin/ci-integrations/${id}`, {
    method: "DELETE",
  });
}

export function rewrapCIIntegrations(): Promise<QueryCredentialSecretRewrapResult> {
  return apiClient<QueryCredentialSecretRewrapResult>(
    "/admin/ci-integrations/rewrap",
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}
