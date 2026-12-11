export type CIProvider = "github_actions" | "gitlab_ci" | "argocd" | "generic";

export type CIIntegration = {
  id: number;
  integrationKey: string;
  name: string;
  provider: CIProvider;
  allowedEnvironmentId: number | null;
  defaultEnvironmentId: number | null;
  defaultTeamId: number | null;
  allowedSourceUrlPrefix: string | null;
  autoCreateIncidentOnFailure: boolean;
  isActive: boolean;
  version: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  lastIngestedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CIIntegrationWithSecret = {
  integration: CIIntegration;
  secret: string;
};

export type CIIntegrationListResponse = {
  items: CIIntegration[];
};

export type CIIntegrationCreateRequest = {
  name: string;
  provider: CIProvider;
  allowedEnvironmentId?: number | null;
  defaultEnvironmentId?: number | null;
  defaultTeamId?: number | null;
  allowedSourceUrlPrefix?: string | null;
  autoCreateIncidentOnFailure?: boolean;
  isActive?: boolean;
};

export type CIIntegrationUpdateRequest = {
  name?: string;
  allowedEnvironmentId?: number | null;
  defaultEnvironmentId?: number | null;
  defaultTeamId?: number | null;
  allowedSourceUrlPrefix?: string | null;
  autoCreateIncidentOnFailure?: boolean;
  isActive?: boolean;
  version?: number;
};
