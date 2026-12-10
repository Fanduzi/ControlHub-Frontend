import { apiClient } from "@/services/api-client";
import type {
  AdminTeam,
  AdminTeamListResponse,
  CreateTeamRequest,
  ReplaceTeamScopesRequest,
  TeamListResponse,
  TeamMember,
  TeamMemberListResponse,
  TeamScopeListResponse,
  UpdateTeamRequest,
  UpsertTeamMemberRequest,
} from "@/types/team";

export function listPublicTeams(options?: {
  signal?: AbortSignal;
}): Promise<TeamListResponse> {
  return options?.signal
    ? apiClient<TeamListResponse>("/teams", { signal: options.signal })
    : apiClient<TeamListResponse>("/teams");
}

export function listAdminTeams(options?: {
  includeArchived?: boolean;
  signal?: AbortSignal;
}): Promise<AdminTeamListResponse> {
  const params = new URLSearchParams();
  if (options?.includeArchived) {
    params.set("includeArchived", "true");
  }
  const qs = params.toString();
  const path = qs ? `/admin/teams?${qs}` : "/admin/teams";
  return options?.signal
    ? apiClient<AdminTeamListResponse>(path, { signal: options.signal })
    : apiClient<AdminTeamListResponse>(path);
}

export function createAdminTeam(input: CreateTeamRequest): Promise<AdminTeam> {
  return apiClient<AdminTeam>("/admin/teams", {
    method: "POST",
    body: JSON.stringify({
      slug: input.slug.trim().toLowerCase(),
      name: input.name.trim(),
      ...(input.description !== undefined
        ? { description: input.description.trim() }
        : {}),
      ...(input.ownerId !== undefined ? { ownerId: input.ownerId } : {}),
    }),
  });
}

export function updateAdminTeam(
  teamId: number,
  input: UpdateTeamRequest,
): Promise<AdminTeam> {
  const body: UpdateTeamRequest = {};
  if (input.name !== undefined) {
    body.name = input.name.trim();
  }
  if (input.description !== undefined) {
    body.description = input.description.trim();
  }
  if (input.ownerId !== undefined) {
    body.ownerId = input.ownerId;
  }
  return apiClient<AdminTeam>(`/admin/teams/${teamId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function archiveAdminTeam(teamId: number): Promise<void> {
  return apiClient<void>(`/admin/teams/${teamId}`, {
    method: "DELETE",
  });
}

export function listAdminTeamMembers(
  teamId: number,
  options?: { signal?: AbortSignal },
): Promise<TeamMemberListResponse> {
  const path = `/admin/teams/${teamId}/members`;
  return options?.signal
    ? apiClient<TeamMemberListResponse>(path, { signal: options.signal })
    : apiClient<TeamMemberListResponse>(path);
}

export function upsertAdminTeamMember(
  teamId: number,
  userId: number,
  input: UpsertTeamMemberRequest = {},
): Promise<TeamMember> {
  return apiClient<TeamMember>(`/admin/teams/${teamId}/members/${userId}`, {
    method: "PUT",
    body: JSON.stringify(input.role ? { role: input.role } : {}),
  });
}

export function removeAdminTeamMember(
  teamId: number,
  userId: number,
): Promise<void> {
  return apiClient<void>(`/admin/teams/${teamId}/members/${userId}`, {
    method: "DELETE",
  });
}

export function replaceAdminTeamScopes(
  teamId: number,
  input: ReplaceTeamScopesRequest,
): Promise<TeamScopeListResponse> {
  return apiClient<TeamScopeListResponse>(`/admin/teams/${teamId}/scopes`, {
    method: "PUT",
    body: JSON.stringify({
      scopes: input.scopes.map((scope) => ({
        environmentId: scope.environmentId ?? null,
        ownerId: scope.ownerId ?? null,
      })),
    }),
  });
}
