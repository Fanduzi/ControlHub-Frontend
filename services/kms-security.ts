import { apiClient } from "@/services/api-client";
import type {
  KmsSelfTestResponse,
  KmsStatusResponse,
  UnifiedVaultRewrapResult,
} from "@/types/kms-security";

export function getKmsStatus(options?: {
  signal?: AbortSignal;
}): Promise<KmsStatusResponse> {
  return options?.signal
    ? apiClient<KmsStatusResponse>("/admin/security/kms-status", {
        signal: options.signal,
      })
    : apiClient<KmsStatusResponse>("/admin/security/kms-status");
}

export function runKmsSelfTest(): Promise<KmsSelfTestResponse> {
  return apiClient<KmsSelfTestResponse>("/admin/security/kms-test", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function rewrapAllVaultSecrets(): Promise<UnifiedVaultRewrapResult> {
  return apiClient<UnifiedVaultRewrapResult>("/admin/security/vault/rewrap", {
    method: "POST",
    body: JSON.stringify({}),
  });
}
