import { ApiError, apiClient } from "@/services/api-client";
import type { QueryCredentialSecretRewrapResult } from "@/types/query-credential";
import type {
  Runbook,
  RunbookCreateRequest,
  RunbookDetail,
  RunbookDryRunRequest,
  RunbookDryRunResponse,
  RunbookExecution,
  RunbookExecutionApproveRequest,
  RunbookExecutionCreateRequest,
  RunbookExecutionExecuteRequest,
  RunbookExecutionListParams,
  RunbookExecutionListResponse,
  RunbookExecutionRejectRequest,
  RunbookListParams,
  RunbookListResponse,
  RunbookPublishRequest,
  RunbookTarget,
  RunbookTargetCreateRequest,
  RunbookTargetListResponse,
  RunbookTargetUpdateRequest,
  RunbookVersion,
  RunbookVersionCreateRequest,
} from "@/types/runbook";

export function listRunbookTargets(options?: {
  signal?: AbortSignal;
}): Promise<RunbookTargetListResponse> {
  return options?.signal
    ? apiClient<RunbookTargetListResponse>("/admin/runbook-targets", {
        signal: options.signal,
      })
    : apiClient<RunbookTargetListResponse>("/admin/runbook-targets");
}

export function getRunbookTarget(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<RunbookTarget> {
  const path = `/admin/runbook-targets/${id}`;
  return options?.signal
    ? apiClient<RunbookTarget>(path, { signal: options.signal })
    : apiClient<RunbookTarget>(path);
}

export function createRunbookTarget(
  input: RunbookTargetCreateRequest,
): Promise<RunbookTarget> {
  const body: Record<string, unknown> = {
    name: input.name.trim(),
    targetType: input.targetType,
    config: input.config,
  };
  if (input.description?.trim()) body.description = input.description.trim();
  if (input.scopeEnvironmentId) {
    body.scopeEnvironmentId = input.scopeEnvironmentId;
  }
  if (input.authSecret?.trim()) body.authSecret = input.authSecret.trim();
  if (input.enabled !== undefined) body.enabled = input.enabled;

  return apiClient<RunbookTarget>("/admin/runbook-targets", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateRunbookTarget(
  id: number,
  input: RunbookTargetUpdateRequest,
): Promise<RunbookTarget> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.description !== undefined) {
    body.description = input.description.trim();
  }
  if (input.clearScopeEnvironment) {
    body.clearScopeEnvironment = true;
  } else if (input.scopeEnvironmentId) {
    body.scopeEnvironmentId = input.scopeEnvironmentId;
  }
  if (input.config !== undefined) body.config = input.config;
  if (input.clearSecret) {
    body.clearSecret = true;
  } else if (input.authSecret?.trim()) {
    body.authSecret = input.authSecret.trim();
  }
  if (input.enabled !== undefined) body.enabled = input.enabled;

  return apiClient<RunbookTarget>(`/admin/runbook-targets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteRunbookTarget(id: number): Promise<void> {
  return apiClient<void>(`/admin/runbook-targets/${id}`, {
    method: "DELETE",
  });
}

export function rewrapRunbookTargets(): Promise<QueryCredentialSecretRewrapResult> {
  return apiClient<QueryCredentialSecretRewrapResult>(
    "/admin/runbook-targets/rewrap",
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export function listRunbooks(
  params: RunbookListParams = {},
  options?: { signal?: AbortSignal },
): Promise<RunbookListResponse> {
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (params.actionKind) search.set("actionKind", params.actionKind);
  if (params.ruleKey?.trim()) search.set("ruleKey", params.ruleKey.trim());
  if (params.resourceType?.trim()) {
    search.set("resourceType", params.resourceType.trim());
  }
  if (params.teamId) search.set("teamId", String(params.teamId));
  if (params.environmentId) {
    search.set("environmentId", String(params.environmentId));
  }
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const qs = search.toString();
  const path = qs ? `/runbooks?${qs}` : "/runbooks";
  return options?.signal
    ? apiClient<RunbookListResponse>(path, { signal: options.signal })
    : apiClient<RunbookListResponse>(path);
}

export async function getRunbook(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<RunbookDetail | null> {
  try {
    return await (options?.signal
      ? apiClient<RunbookDetail>(`/runbooks/${id}`, { signal: options.signal })
      : apiClient<RunbookDetail>(`/runbooks/${id}`));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function createRunbook(
  input: RunbookCreateRequest,
): Promise<RunbookDetail> {
  const body: Record<string, unknown> = {
    slug: input.slug.trim(),
    name: input.name.trim(),
    actionKind: input.actionKind,
    sopMarkdown: input.sopMarkdown,
  };
  if (input.description?.trim()) body.description = input.description.trim();
  if (input.owningTeamId) body.owningTeamId = input.owningTeamId;
  if (input.scopeEnvironmentId) {
    body.scopeEnvironmentId = input.scopeEnvironmentId;
  }
  if (input.scopeOwnerId) body.scopeOwnerId = input.scopeOwnerId;
  if (input.isGlobal !== undefined) body.isGlobal = input.isGlobal;
  if (input.targetId) body.targetId = input.targetId;
  if (input.requiresApproval !== undefined) {
    body.requiresApproval = input.requiresApproval;
  }
  if (input.ruleKey?.trim()) body.ruleKey = input.ruleKey.trim();
  if (input.resourceType?.trim()) body.resourceType = input.resourceType.trim();
  if (input.parametersSchema && input.parametersSchema.length > 0) {
    body.parametersSchema = input.parametersSchema;
  }
  if (input.actionConfig && Object.keys(input.actionConfig).length > 0) {
    body.actionConfig = input.actionConfig;
  }

  return apiClient<RunbookDetail>("/runbooks", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function createRunbookVersion(
  id: number,
  input: RunbookVersionCreateRequest,
): Promise<RunbookVersion> {
  const body: Record<string, unknown> = {
    sopMarkdown: input.sopMarkdown,
  };
  if (input.targetId) body.targetId = input.targetId;
  if (input.actionKind) body.actionKind = input.actionKind;
  if (input.parametersSchema !== undefined) {
    body.parametersSchema = input.parametersSchema;
  }
  if (input.actionConfig !== undefined) {
    body.actionConfig = input.actionConfig;
  }
  return apiClient<RunbookVersion>(`/runbooks/${id}/versions`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function publishRunbook(
  id: number,
  input: RunbookPublishRequest = {},
): Promise<Runbook> {
  const body: Record<string, unknown> = {};
  if (input.version !== undefined) body.version = input.version;
  return apiClient<Runbook>(`/runbooks/${id}/publish`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function archiveRunbook(id: number): Promise<Runbook> {
  return apiClient<Runbook>(`/runbooks/${id}/archive`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function dryRunRunbook(
  id: number,
  input: RunbookDryRunRequest = {},
): Promise<RunbookDryRunResponse> {
  const body: Record<string, unknown> = {};
  if (input.version !== undefined) body.version = input.version;
  if (input.resourceId) body.resourceId = input.resourceId;
  if (input.scopeEnvironmentId) {
    body.scopeEnvironmentId = input.scopeEnvironmentId;
  }
  if (input.scopeOwnerId) body.scopeOwnerId = input.scopeOwnerId;
  if (input.owningTeamId) body.owningTeamId = input.owningTeamId;
  if (input.params && Object.keys(input.params).length > 0) {
    body.params = input.params;
  }
  return apiClient<RunbookDryRunResponse>(`/runbooks/${id}/dry-run`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function createRunbookExecution(
  id: number,
  input: RunbookExecutionCreateRequest = {},
): Promise<RunbookExecution> {
  const body: Record<string, unknown> = {};
  if (input.resourceId) body.resourceId = input.resourceId;
  if (input.scopeEnvironmentId) {
    body.scopeEnvironmentId = input.scopeEnvironmentId;
  }
  if (input.scopeOwnerId) body.scopeOwnerId = input.scopeOwnerId;
  if (input.owningTeamId) body.owningTeamId = input.owningTeamId;
  if (input.linkedIncidentId) body.linkedIncidentId = input.linkedIncidentId;
  if (input.linkedChangeId) body.linkedChangeId = input.linkedChangeId;
  if (input.params && Object.keys(input.params).length > 0) {
    body.params = input.params;
  }
  return apiClient<RunbookExecution>(`/runbooks/${id}/executions`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function listRunbookExecutions(
  params: RunbookExecutionListParams = {},
  options?: { signal?: AbortSignal },
): Promise<RunbookExecutionListResponse> {
  const search = new URLSearchParams();
  if (params.runbookId) search.set("runbookId", String(params.runbookId));
  if (params.incidentId) search.set("incidentId", String(params.incidentId));
  if (params.changeId) search.set("changeId", String(params.changeId));
  if (params.status) search.set("status", params.status);
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const qs = search.toString();
  const path = qs ? `/runbook-executions?${qs}` : "/runbook-executions";
  return options?.signal
    ? apiClient<RunbookExecutionListResponse>(path, { signal: options.signal })
    : apiClient<RunbookExecutionListResponse>(path);
}

export async function getRunbookExecution(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<RunbookExecution | null> {
  try {
    return await (options?.signal
      ? apiClient<RunbookExecution>(`/runbook-executions/${id}`, {
          signal: options.signal,
        })
      : apiClient<RunbookExecution>(`/runbook-executions/${id}`));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function approveRunbookExecution(
  id: number,
  input: RunbookExecutionApproveRequest = {},
): Promise<RunbookExecution> {
  const body: Record<string, unknown> = {};
  if (
    typeof input.approvalTtlHours === "number" &&
    Number.isInteger(input.approvalTtlHours) &&
    input.approvalTtlHours > 0
  ) {
    body.approvalTtlHours = input.approvalTtlHours;
  }
  return apiClient<RunbookExecution>(`/runbook-executions/${id}/approve`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function rejectRunbookExecution(
  id: number,
  input: RunbookExecutionRejectRequest = {},
): Promise<RunbookExecution> {
  const trimmed = input.reason?.trim();
  return apiClient<RunbookExecution>(`/runbook-executions/${id}/reject`, {
    method: "POST",
    body: JSON.stringify(trimmed ? { reason: trimmed } : {}),
  });
}

export function executeRunbookExecution(
  id: number,
  input: RunbookExecutionExecuteRequest = {},
): Promise<RunbookExecution> {
  const body: Record<string, unknown> = {};
  if (input.freezeOverride) {
    body.freezeOverride = true;
    if (input.freezeOverrideReason?.trim()) {
      body.freezeOverrideReason = input.freezeOverrideReason.trim();
    }
  }
  return apiClient<RunbookExecution>(`/runbook-executions/${id}/execute`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function cancelRunbookExecution(id: number): Promise<RunbookExecution> {
  return apiClient<RunbookExecution>(`/runbook-executions/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}
