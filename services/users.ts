import { apiClient } from "@/services/api-client";
import type {
  ChangeOwnPasswordRequest,
  CreateUserRequest,
  ManagedUser,
  ManagedUserListFilter,
  ManagedUserListResponse,
  RevokeOwnSessionsRequest,
  SessionMutationResponse,
  UpdateUserRequest,
} from "@/types/user-admin";

export function listManagedUsers(
  filter: ManagedUserListFilter = {},
): Promise<ManagedUserListResponse> {
  const params = new URLSearchParams();
  if (filter.q && filter.q.trim().length > 0) {
    params.set("q", filter.q.trim());
  }
  if (filter.role) {
    params.set("role", filter.role);
  }
  if (filter.status && filter.status !== "all") {
    params.set("status", filter.status);
  }
  const qs = params.toString();
  return apiClient<ManagedUserListResponse>(
    qs ? `/admin/users?${qs}` : "/admin/users",
  );
}

export function createManagedUser(
  input: CreateUserRequest,
): Promise<ManagedUser> {
  return apiClient<ManagedUser>("/admin/users", {
    method: "POST",
    body: JSON.stringify({
      email: input.email.trim(),
      displayName: input.displayName.trim(),
      role: input.role,
      password: input.password,
    }),
  });
}

export function updateManagedUser(
  userId: number,
  input: UpdateUserRequest,
): Promise<ManagedUser> {
  const body: UpdateUserRequest = {};
  if (input.displayName !== undefined) {
    body.displayName = input.displayName.trim();
  }
  if (input.role !== undefined) {
    body.role = input.role;
  }
  if (input.isActive !== undefined) {
    body.isActive = input.isActive;
  }
  if (input.password !== undefined) {
    body.password = input.password;
  }
  return apiClient<ManagedUser>(`/admin/users/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function revokeManagedUserSessions(
  userId: number,
): Promise<SessionMutationResponse> {
  return apiClient<SessionMutationResponse>(
    `/admin/users/${userId}/revoke-sessions`,
    {
      method: "POST",
    },
  );
}

export function changeOwnPassword(
  input: ChangeOwnPasswordRequest,
): Promise<SessionMutationResponse> {
  return apiClient<SessionMutationResponse>("/me/password", {
    method: "POST",
    body: JSON.stringify({
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    }),
  });
}

export function revokeOwnSessions(
  input: RevokeOwnSessionsRequest,
): Promise<SessionMutationResponse> {
  return apiClient<SessionMutationResponse>("/me/sessions/revoke-all", {
    method: "POST",
    body: JSON.stringify({
      currentPassword: input.currentPassword,
    }),
  });
}
