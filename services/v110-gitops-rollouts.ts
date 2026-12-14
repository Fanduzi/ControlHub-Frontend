import { apiClient } from "@/services/api-client";
import type {
  GitOpsSQLAdoptRequest,
  GitOpsSQLIntegration,
  GitOpsSQLIntegrationCreateRequest,
  GitOpsSQLIntegrationIssueResponse,
  GitOpsSQLIntegrationListResponse,
  GitOpsSQLIntegrationUpdateRequest,
  GitOpsSQLRevision,
  GitOpsSQLRevisionListResponse,
  GitOpsSQLRevisionStatus,
  SQLRolloutCreateRequest,
  SQLRolloutPipeline,
  SQLRolloutPipelineCreateRequest,
  SQLRolloutPipelineListResponse,
  SQLRolloutPipelineUpdateRequest,
  SQLRolloutRun,
  SQLRolloutRunListResponse,
  SQLRolloutRunStatus,
  SQLRolloutStageApproveRequest,
  SQLRolloutStageCompileRequest,
  SQLRolloutStageExecuteRequest,
  SQLRolloutStageExecuteResponse,
} from "@/types/v110-gitops-rollouts";

export function listGitOpsSQLIntegrations(): Promise<GitOpsSQLIntegrationListResponse> {
  return apiClient<GitOpsSQLIntegrationListResponse>(
    "/admin/gitops-sql-integrations",
  );
}

export function createGitOpsSQLIntegration(
  payload: GitOpsSQLIntegrationCreateRequest,
): Promise<GitOpsSQLIntegrationIssueResponse> {
  return apiClient<GitOpsSQLIntegrationIssueResponse>(
    "/admin/gitops-sql-integrations",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function updateGitOpsSQLIntegration(
  id: number,
  payload: GitOpsSQLIntegrationUpdateRequest,
): Promise<GitOpsSQLIntegration> {
  return apiClient<GitOpsSQLIntegration>(
    `/admin/gitops-sql-integrations/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function deleteGitOpsSQLIntegration(id: number): Promise<void> {
  return apiClient<void>(`/admin/gitops-sql-integrations/${id}`, {
    method: "DELETE",
  });
}

export function rotateGitOpsSQLIntegrationSecret(
  id: number,
  expectedVersion: number,
): Promise<GitOpsSQLIntegrationIssueResponse> {
  return apiClient<GitOpsSQLIntegrationIssueResponse>(
    `/admin/gitops-sql-integrations/${id}/rotate-secret`,
    {
      method: "POST",
      body: JSON.stringify({ expectedVersion }),
    },
  );
}

export function listGitOpsSQLRevisions(params?: {
  status?: GitOpsSQLRevisionStatus;
  integrationId?: number;
  limit?: number;
}): Promise<GitOpsSQLRevisionListResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.integrationId)
    qs.set("integrationId", String(params.integrationId));
  if (params?.limit) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiClient<GitOpsSQLRevisionListResponse>(
    `/gitops-sql-revisions${suffix}`,
  );
}

export function getGitOpsSQLRevision(id: number): Promise<GitOpsSQLRevision> {
  return apiClient<GitOpsSQLRevision>(`/gitops-sql-revisions/${id}`);
}

export function adoptGitOpsSQLRevision(
  id: number,
  payload: GitOpsSQLAdoptRequest,
): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>(`/gitops-sql-revisions/${id}/adopt`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function rejectGitOpsSQLRevision(
  id: number,
): Promise<GitOpsSQLRevision> {
  return apiClient<GitOpsSQLRevision>(`/gitops-sql-revisions/${id}/reject`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function listSQLRolloutPipelines(params?: {
  owningTeamId?: number;
}): Promise<SQLRolloutPipelineListResponse> {
  const qs = new URLSearchParams();
  if (params?.owningTeamId) qs.set("owningTeamId", String(params.owningTeamId));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiClient<SQLRolloutPipelineListResponse>(
    `/sql-rollout-pipelines${suffix}`,
  );
}

export function getSQLRolloutPipeline(
  id: number,
): Promise<SQLRolloutPipeline> {
  return apiClient<SQLRolloutPipeline>(`/sql-rollout-pipelines/${id}`);
}

export function createSQLRolloutPipeline(
  payload: SQLRolloutPipelineCreateRequest,
): Promise<SQLRolloutPipeline> {
  return apiClient<SQLRolloutPipeline>("/sql-rollout-pipelines", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateSQLRolloutPipeline(
  id: number,
  payload: SQLRolloutPipelineUpdateRequest,
): Promise<SQLRolloutPipeline> {
  return apiClient<SQLRolloutPipeline>(`/sql-rollout-pipelines/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteSQLRolloutPipeline(id: number): Promise<void> {
  return apiClient<void>(`/sql-rollout-pipelines/${id}`, {
    method: "DELETE",
  });
}

export function listSQLRollouts(params?: {
  status?: SQLRolloutRunStatus;
  pipelineId?: number;
  limit?: number;
}): Promise<SQLRolloutRunListResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.pipelineId) qs.set("pipelineId", String(params.pipelineId));
  if (params?.limit) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiClient<SQLRolloutRunListResponse>(`/sql-rollouts${suffix}`);
}

export function getSQLRollout(id: number): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>(`/sql-rollouts/${id}`);
}

export function createSQLRollout(
  payload: SQLRolloutCreateRequest,
): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>("/sql-rollouts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function compileSQLRolloutStage(
  rolloutId: number,
  stageOrdinal: number,
  payload: SQLRolloutStageCompileRequest = {},
): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>(
    `/sql-rollouts/${rolloutId}/stages/${stageOrdinal}/compile`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function submitSQLRolloutStage(
  rolloutId: number,
  stageOrdinal: number,
): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>(
    `/sql-rollouts/${rolloutId}/stages/${stageOrdinal}/submit`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export function approveSQLRolloutStage(
  rolloutId: number,
  stageOrdinal: number,
  payload: SQLRolloutStageApproveRequest,
): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>(
    `/sql-rollouts/${rolloutId}/stages/${stageOrdinal}/approve`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function executeSQLRolloutStage(
  rolloutId: number,
  stageOrdinal: number,
  payload: SQLRolloutStageExecuteRequest,
): Promise<SQLRolloutStageExecuteResponse> {
  return apiClient<SQLRolloutStageExecuteResponse>(
    `/sql-rollouts/${rolloutId}/stages/${stageOrdinal}/execute`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function pauseSQLRollout(
  rolloutId: number,
  reason?: string,
): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>(`/sql-rollouts/${rolloutId}/pause`, {
    method: "POST",
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export function resumeSQLRollout(rolloutId: number): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>(`/sql-rollouts/${rolloutId}/resume`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function cancelSQLRollout(rolloutId: number): Promise<SQLRolloutRun> {
  return apiClient<SQLRolloutRun>(`/sql-rollouts/${rolloutId}/cancel`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}
