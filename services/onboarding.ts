import { apiClient } from "@/services/api-client";
import type { OnboardingSummaryResponse } from "@/types/onboarding";

export const onboardingQueryKeys = {
  summary: () => ["admin", "onboarding", "summary"] as const,
  environments: () => ["admin", "onboarding", "environments"] as const,
};

export function getOnboardingSummary(options?: {
  signal?: AbortSignal;
}): Promise<OnboardingSummaryResponse> {
  return apiClient<OnboardingSummaryResponse>("/admin/onboarding/summary", {
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}
