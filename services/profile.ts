import { apiClient } from "@/services/api-client";

export interface UserProfileResponse {
  userId: number;
  email: string;
  displayName: string;
  avatarKey: string;
  role: string;
  mfaEnabled: boolean;
}

export interface UpdateOwnProfileRequest {
  displayName?: string;
  avatarKey?: string;
}

export function getOwnProfile(options?: {
  signal?: AbortSignal;
}): Promise<UserProfileResponse> {
  return options?.signal
    ? apiClient<UserProfileResponse>("/me/profile", { signal: options.signal })
    : apiClient<UserProfileResponse>("/me/profile");
}

export function updateOwnProfile(
  input: UpdateOwnProfileRequest,
): Promise<UserProfileResponse> {
  const body: UpdateOwnProfileRequest = {};
  if (input.displayName !== undefined) {
    body.displayName = input.displayName.trim();
  }
  if (input.avatarKey !== undefined) {
    body.avatarKey = input.avatarKey.trim();
  }
  return apiClient<UserProfileResponse>("/me/profile", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}
