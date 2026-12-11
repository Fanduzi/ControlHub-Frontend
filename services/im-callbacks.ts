import { apiClient } from "@/services/api-client";
import type {
  IMCallbackConfig,
  IMCallbackConfigCreateRequest,
  IMCallbackConfigListResponse,
  IMCallbackConfigUpdateRequest,
  UserIMIdentity,
  UserIMIdentityCreateRequest,
  UserIMIdentityListParams,
  UserIMIdentityListResponse,
} from "@/types/im-callback";
import type { QueryCredentialSecretRewrapResult } from "@/types/query-credential";

export function listIMCallbacks(options?: {
  signal?: AbortSignal;
}): Promise<IMCallbackConfigListResponse> {
  return options?.signal
    ? apiClient<IMCallbackConfigListResponse>("/admin/im-callbacks", {
        signal: options.signal,
      })
    : apiClient<IMCallbackConfigListResponse>("/admin/im-callbacks");
}

export function createIMCallback(
  input: IMCallbackConfigCreateRequest,
): Promise<IMCallbackConfig> {
  const trimmedVer = input.verificationToken?.trim();
  return apiClient<IMCallbackConfig>("/admin/im-callbacks", {
    method: "POST",
    body: JSON.stringify({
      name: input.name.trim(),
      provider: input.provider,
      expectedTenantId: input.expectedTenantId.trim(),
      signingSecret: input.signingSecret.trim(),
      ...(trimmedVer ? { verificationToken: trimmedVer } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    }),
  });
}

export function updateIMCallback(
  id: number,
  input: IMCallbackConfigUpdateRequest,
): Promise<IMCallbackConfig> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.expectedTenantId !== undefined) {
    body.expectedTenantId = input.expectedTenantId.trim();
  }
  if (input.signingSecret !== undefined && input.signingSecret.trim().length > 0) {
    body.signingSecret = input.signingSecret.trim();
  }
  if (input.verificationToken !== undefined) {
    body.verificationToken =
      input.verificationToken === null ? null : input.verificationToken.trim();
  }
  if (input.isActive !== undefined) body.isActive = input.isActive;
  if (input.version !== undefined) body.version = input.version;
  return apiClient<IMCallbackConfig>(`/admin/im-callbacks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteIMCallback(id: number): Promise<void> {
  return apiClient<void>(`/admin/im-callbacks/${id}`, {
    method: "DELETE",
  });
}

export function rewrapIMCallbacks(): Promise<QueryCredentialSecretRewrapResult> {
  return apiClient<QueryCredentialSecretRewrapResult>(
    "/admin/im-callbacks/rewrap",
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export function listIMIdentities(
  params: UserIMIdentityListParams = {},
  options?: { signal?: AbortSignal },
): Promise<UserIMIdentityListResponse> {
  const search = new URLSearchParams();
  if (params.userId) search.set("userId", String(params.userId));
  if (params.provider) search.set("provider", params.provider);
  const qs = search.toString();
  const path = qs ? `/admin/im-identities?${qs}` : "/admin/im-identities";
  return options?.signal
    ? apiClient<UserIMIdentityListResponse>(path, { signal: options.signal })
    : apiClient<UserIMIdentityListResponse>(path);
}

export function createIMIdentity(
  input: UserIMIdentityCreateRequest,
): Promise<UserIMIdentity> {
  return apiClient<UserIMIdentity>("/admin/im-identities", {
    method: "POST",
    body: JSON.stringify({
      userId: input.userId,
      provider: input.provider,
      externalTenantId: input.externalTenantId.trim(),
      externalUserId: input.externalUserId.trim(),
      ...(input.displayHandle?.trim()
        ? { displayHandle: input.displayHandle.trim() }
        : {}),
    }),
  });
}

export function deleteIMIdentity(id: number): Promise<void> {
  return apiClient<void>(`/admin/im-identities/${id}`, {
    method: "DELETE",
  });
}
