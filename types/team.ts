import type { ManagedUserRole } from "@/types/user-admin";

export type TeamSummary = {
  id: number;
  slug: string;
  name: string;
  description: string;
  ownerId: number | null;
  version: number;
};

export type TeamListResponse = {
  items: TeamSummary[];
};

export type TeamScope = {
  id?: number;
  environmentId: number | null;
  ownerId: number | null;
};

export type TeamScopeInput = {
  environmentId?: number | null;
  ownerId?: number | null;
};

export type AdminTeam = {
  id: number;
  slug: string;
  name: string;
  description: string;
  ownerId: number | null;
  memberCount: number;
  scopes: TeamScope[];
  archivedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type AdminTeamListResponse = {
  items: AdminTeam[];
};

export type CreateTeamRequest = {
  slug: string;
  name: string;
  description?: string;
  ownerId?: number | null;
};

export type UpdateTeamRequest = {
  name?: string;
  description?: string;
  ownerId?: number | null;
};

export type TeamMemberRole = "lead" | "member";

export type TeamMemberSource = "manual" | "oidc";

export type TeamMember = {
  teamId: number;
  userId: number;
  email: string;
  displayName: string;
  userRole: ManagedUserRole;
  role: TeamMemberRole;
  source: TeamMemberSource;
  createdAt: string;
};

export type TeamMemberListResponse = {
  items: TeamMember[];
};

export type UpsertTeamMemberRequest = {
  role?: TeamMemberRole;
};

export type ReplaceTeamScopesRequest = {
  scopes: TeamScopeInput[];
};

export type TeamScopeListResponse = {
  teamId: number;
  scopes: TeamScope[];
};
