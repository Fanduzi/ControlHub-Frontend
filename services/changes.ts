import { ApiError, apiClient } from "@/services/api-client";
import type {
  ChangeRequest,
  ChangeRequestApproveRequest,
  ChangeRequestCancelRequest,
  ChangeRequestCompleteRequest,
  ChangeRequestCreateRequest,
  ChangeRequestListParams,
  ChangeRequestListResponse,
  ChangeRequestPatchRequest,
  ChangeRequestRejectRequest,
  ChangeRequestStartRequest,
  GovernanceWindow,
  GovernanceWindowCancelRequest,
  GovernanceWindowCreateRequest,
  GovernanceWindowListParams,
  GovernanceWindowListResponse,
} from "@/types/change";

export function listGovernanceWindows(
  params: GovernanceWindowListParams = {},
  options?: { signal?: AbortSignal },
): Promise<GovernanceWindowListResponse> {
  const search = new URLSearchParams();
  if (params.windowKind) search.set("windowKind", params.windowKind);
  if (params.activeOnly !== undefined) {
    search.set("activeOnly", params.activeOnly ? "true" : "false");
  }
  if (params.environmentId) {
    search.set("environmentId", String(params.environmentId));
  }
  if (params.teamId) search.set("teamId", String(params.teamId));
  if (params.resourceId) search.set("resourceId", String(params.resourceId));
  const qs = search.toString();
  const path = qs ? `/governance-windows?${qs}` : "/governance-windows";
  return options?.signal
    ? apiClient<GovernanceWindowListResponse>(path, { signal: options.signal })
    : apiClient<GovernanceWindowListResponse>(path);
}

export async function getGovernanceWindow(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<GovernanceWindow | null> {
  try {
    return await (options?.signal
      ? apiClient<GovernanceWindow>(`/governance-windows/${id}`, {
          signal: options.signal,
        })
      : apiClient<GovernanceWindow>(`/governance-windows/${id}`));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function createGovernanceWindow(
  input: GovernanceWindowCreateRequest,
): Promise<GovernanceWindow> {
  const body: Record<string, unknown> = {
    windowKind: input.windowKind,
    name: input.name.trim(),
    startsAt: input.startsAt,
    endsAt: input.endsAt,
  };
  if (input.reason?.trim()) body.reason = input.reason.trim();
  if (input.windowKind === "change_freeze") {
    body.blockChanges = true;
    body.suppressAlerts = false;
  } else {
    if (input.suppressAlerts !== undefined) {
      body.suppressAlerts = input.suppressAlerts;
    }
    if (input.blockChanges !== undefined) {
      body.blockChanges = input.blockChanges;
    }
  }
  if (input.allowEmergencyOverride !== undefined) {
    body.allowEmergencyOverride = input.allowEmergencyOverride;
  }
  if (input.scopeEnvironmentId) {
    body.scopeEnvironmentId = input.scopeEnvironmentId;
  }
  if (input.scopeOwnerId) body.scopeOwnerId = input.scopeOwnerId;
  if (input.teamId) body.teamId = input.teamId;
  if (input.resourceId) body.resourceId = input.resourceId;
  return apiClient<GovernanceWindow>("/governance-windows", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function cancelGovernanceWindow(
  id: number,
  input: GovernanceWindowCancelRequest = {},
): Promise<GovernanceWindow> {
  const trimmed = input.reason?.trim();
  return apiClient<GovernanceWindow>(`/governance-windows/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify(trimmed ? { reason: trimmed } : {}),
  });
}

export function listChanges(
  params: ChangeRequestListParams = {},
  options?: { signal?: AbortSignal },
): Promise<ChangeRequestListResponse> {
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (params.riskLevel) search.set("riskLevel", params.riskLevel);
  if (params.changeType) search.set("changeType", params.changeType);
  if (params.teamId) search.set("teamId", String(params.teamId));
  if (params.environmentId) {
    search.set("environmentId", String(params.environmentId));
  }
  if (params.resourceId) search.set("resourceId", String(params.resourceId));
  if (params.incidentId) search.set("incidentId", String(params.incidentId));
  if (params.q && params.q.trim()) search.set("q", params.q.trim());
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const qs = search.toString();
  const path = qs ? `/changes?${qs}` : "/changes";
  return options?.signal
    ? apiClient<ChangeRequestListResponse>(path, { signal: options.signal })
    : apiClient<ChangeRequestListResponse>(path);
}

export async function getChange(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<ChangeRequest | null> {
  try {
    return await (options?.signal
      ? apiClient<ChangeRequest>(`/changes/${id}`, { signal: options.signal })
      : apiClient<ChangeRequest>(`/changes/${id}`));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function createChange(
  input: ChangeRequestCreateRequest,
): Promise<ChangeRequest> {
  const body: Record<string, unknown> = {
    title: input.title.trim(),
    description: input.description.trim(),
    changeType: input.changeType,
    riskLevel: input.riskLevel,
  };
  if (
    input.executionKind &&
    (input.changeType === "database_dml" || input.changeType === "database_ddl")
  ) {
    body.executionKind = input.executionKind;
  }
  if (input.resourceId) body.resourceId = input.resourceId;
  if (input.scopeEnvironmentId) {
    body.scopeEnvironmentId = input.scopeEnvironmentId;
  }
  if (input.scopeOwnerId) body.scopeOwnerId = input.scopeOwnerId;
  if (input.owningTeamId) body.owningTeamId = input.owningTeamId;
  if (input.plannedStartAt) body.plannedStartAt = input.plannedStartAt;
  if (input.plannedEndAt) body.plannedEndAt = input.plannedEndAt;
  if (input.rollbackPlan?.trim()) body.rollbackPlan = input.rollbackPlan.trim();
  if (input.linkedIncidentId) body.linkedIncidentId = input.linkedIncidentId;
  if (
    input.sqlPrecheck &&
    (input.changeType === "database_dml" ||
      input.changeType === "database_ddl") &&
    input.sqlPrecheck.sql.trim()
  ) {
    const precheckBody: Record<string, unknown> = {
      engine: input.sqlPrecheck.engine,
      sql: input.sqlPrecheck.sql,
    };
    if (
      typeof input.sqlPrecheck.targetResourceId === "number" &&
      Number.isInteger(input.sqlPrecheck.targetResourceId) &&
      input.sqlPrecheck.targetResourceId > 0
    ) {
      precheckBody.targetResourceId = input.sqlPrecheck.targetResourceId;
    }
    if (input.sqlPrecheck.database?.trim()) {
      precheckBody.database = input.sqlPrecheck.database.trim();
    }
    if (input.sqlPrecheck.schema?.trim()) {
      precheckBody.schema = input.sqlPrecheck.schema.trim();
    }
    body.sqlPrecheck = precheckBody;
  }

  return apiClient<ChangeRequest>("/changes", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchChange(
  id: number,
  input: ChangeRequestPatchRequest,
): Promise<ChangeRequest> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title.trim();
  if (input.description !== undefined) {
    body.description = input.description.trim();
  }
  if (input.changeType !== undefined) body.changeType = input.changeType;
  if (input.riskLevel !== undefined) body.riskLevel = input.riskLevel;
  if (input.executionKind !== undefined) body.executionKind = input.executionKind;
  if (input.clearResourceId === true) {
    body.clearResourceId = true;
  } else if (
    typeof input.resourceId === "number" &&
    Number.isInteger(input.resourceId) &&
    input.resourceId > 0
  ) {
    body.resourceId = input.resourceId;
  }
  if (input.plannedStartAt) body.plannedStartAt = input.plannedStartAt;
  if (input.plannedEndAt) body.plannedEndAt = input.plannedEndAt;
  if (input.rollbackPlan !== undefined) {
    body.rollbackPlan = input.rollbackPlan ? input.rollbackPlan.trim() : "";
  }
  return apiClient<ChangeRequest>(`/changes/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function submitChange(id: number): Promise<ChangeRequest> {
  return apiClient<ChangeRequest>(`/changes/${id}/submit`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function withdrawChange(id: number): Promise<ChangeRequest> {
  return apiClient<ChangeRequest>(`/changes/${id}/withdraw`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function approveChange(
  id: number,
  input: ChangeRequestApproveRequest = {},
): Promise<ChangeRequest> {
  const body: Record<string, unknown> = {};
  if (
    typeof input.approvalTtlHours === "number" &&
    Number.isInteger(input.approvalTtlHours) &&
    input.approvalTtlHours > 0
  ) {
    body.approvalTtlHours = input.approvalTtlHours;
  }
  if (input.acknowledgeCriticalSql === true) {
    body.acknowledgeCriticalSql = true;
    if (
      typeof input.criticalPrecheckId === "number" &&
      Number.isInteger(input.criticalPrecheckId) &&
      input.criticalPrecheckId > 0
    ) {
      body.criticalPrecheckId = input.criticalPrecheckId;
    }
  }
  if (
    typeof input.expectedPrecheckId === "number" &&
    Number.isInteger(input.expectedPrecheckId) &&
    input.expectedPrecheckId > 0
  ) {
    body.expectedPrecheckId = input.expectedPrecheckId;
  }
  if (input.expectedPlanSha256?.trim()) {
    body.expectedPlanSha256 = input.expectedPlanSha256.trim().toLowerCase();
  }
  if (
    typeof input.expectedStageOrder === "number" &&
    Number.isInteger(input.expectedStageOrder) &&
    input.expectedStageOrder > 0
  ) {
    body.expectedStageOrder = input.expectedStageOrder;
  }
  if (
    typeof input.expectedWorkflowRound === "number" &&
    Number.isInteger(input.expectedWorkflowRound) &&
    input.expectedWorkflowRound > 0
  ) {
    body.expectedWorkflowRound = input.expectedWorkflowRound;
  }
  return apiClient<ChangeRequest>(`/changes/${id}/approve`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function rejectChange(
  id: number,
  input: ChangeRequestRejectRequest = {},
): Promise<ChangeRequest> {
  const body: Record<string, unknown> = {};
  const trimmed = input.reason?.trim();
  if (trimmed) {
    body.reason = trimmed;
  }
  if (
    typeof input.expectedStageOrder === "number" &&
    Number.isInteger(input.expectedStageOrder) &&
    input.expectedStageOrder > 0
  ) {
    body.expectedStageOrder = input.expectedStageOrder;
  }
  if (
    typeof input.expectedWorkflowRound === "number" &&
    Number.isInteger(input.expectedWorkflowRound) &&
    input.expectedWorkflowRound > 0
  ) {
    body.expectedWorkflowRound = input.expectedWorkflowRound;
  }
  return apiClient<ChangeRequest>(`/changes/${id}/reject`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function startChange(
  id: number,
  input: ChangeRequestStartRequest = {},
): Promise<ChangeRequest> {
  const body: Record<string, unknown> = {};
  if (input.freezeOverride) {
    body.freezeOverride = true;
    if (input.freezeOverrideReason?.trim()) {
      body.freezeOverrideReason = input.freezeOverrideReason.trim();
    }
  }
  return apiClient<ChangeRequest>(`/changes/${id}/start`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function completeChange(
  id: number,
  input: ChangeRequestCompleteRequest,
): Promise<ChangeRequest> {
  const trimmed = input.outcomeSummary?.trim();
  return apiClient<ChangeRequest>(`/changes/${id}/complete`, {
    method: "POST",
    body: JSON.stringify({
      outcome: input.outcome,
      ...(trimmed ? { outcomeSummary: trimmed } : {}),
    }),
  });
}

export function cancelChange(
  id: number,
  input: ChangeRequestCancelRequest = {},
): Promise<ChangeRequest> {
  const trimmed = input.reason?.trim();
  return apiClient<ChangeRequest>(`/changes/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify(trimmed ? { reason: trimmed } : {}),
  });
}
