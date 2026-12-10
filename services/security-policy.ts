import { apiClient } from "@/services/api-client";
import type {
  SecurityPolicy,
  SecurityPolicyMeResponse,
  UpdateSecurityPolicyRequest,
} from "@/types/security-policy";

export function getMySecurityPolicy(options?: {
  signal?: AbortSignal;
}): Promise<SecurityPolicyMeResponse> {
  return options?.signal
    ? apiClient<SecurityPolicyMeResponse>("/security-policy/me", {
        signal: options.signal,
      })
    : apiClient<SecurityPolicyMeResponse>("/security-policy/me");
}

export function getAdminSecurityPolicy(options?: {
  signal?: AbortSignal;
}): Promise<SecurityPolicy> {
  return options?.signal
    ? apiClient<SecurityPolicy>("/admin/security-policy", {
        signal: options.signal,
      })
    : apiClient<SecurityPolicy>("/admin/security-policy");
}

export function updateAdminSecurityPolicy(
  input: UpdateSecurityPolicyRequest,
): Promise<SecurityPolicy> {
  return apiClient<SecurityPolicy>("/admin/security-policy", {
    method: "PUT",
    body: JSON.stringify({
      requireMfaForAdmins: input.requireMfaForAdmins,
      requireMfaForProductionAccess: input.requireMfaForProductionAccess,
      requireMfaForAllUsers: input.requireMfaForAllUsers,
    }),
  });
}
