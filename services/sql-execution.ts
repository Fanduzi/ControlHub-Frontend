import { apiClient } from "@/services/api-client";
import type { ChangeRequest } from "@/types/change";
import type {
  ChangeSQLExecution,
  ChangeSQLExecutionAdmitRequest,
  ChangeSQLExecutionControlRequest,
  ChangeSQLExecutionCutoverRequest,
  ChangeSQLExecutionFlashbackPlanResponse,
  ChangeSQLExecutionPlan,
  ChangeSQLExecutionPlanCreateRequest,
  ChangeSQLExecutionPlanListResponse,
  ChangeSQLExecutionReconcileRequest,
  ChangeSQLExecutionRollbackRequest,
  ChangeSQLExecutionRollbackResponse,
  ChangeSQLExecutionScheduleRequest,
  DBDDLRunner,
  DBDDLRunnerCreateRequest,
  DBDDLRunnerIssueResponse,
  DBDDLRunnerListResponse,
  DBDDLRunnerRotateTokenRequest,
  DBDDLRunnerUpdateRequest,
  DBExecCredential,
  DBExecCredentialCreateRequest,
  DBExecCredentialListResponse,
  DBExecCredentialTestResult,
  DBExecCredentialUpdateRequest,
  ScopedDBExecCredentialListResponse,
} from "@/types/sql-execution";

type RequestOptions = {
  signal?: AbortSignal;
};

function assertPositiveSafeId(id: number, label: string): number {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${label} must be a positive safe integer`);
  }
  return id;
}

export const sqlExecutionQueryKeys = {
  adminCredentials: () => ["sql-execution", "admin", "credentials"] as const,
  scopedCredentials: (resourceId: number | null = null) =>
    ["sql-execution", "scoped", "credentials", resourceId] as const,
  adminRunners: () => ["sql-execution", "admin", "ddl-runners"] as const,
  plans: (changeId: number, page = 1, pageSize = 20) =>
    ["sql-execution", "change", changeId, "plans", page, pageSize] as const,
  plansAll: (changeId: number) =>
    ["sql-execution", "change", changeId, "plans"] as const,
  execution: (changeId: number) =>
    ["sql-execution", "change", changeId, "execution"] as const,
  changeAll: (changeId: number) =>
    ["sql-execution", "change", changeId] as const,
};

// --- Operator-scoped Execution Credentials (editor & admin) ---

export function listScopedDBExecutionCredentials(
  resourceId?: number | null,
  options?: RequestOptions,
): Promise<ScopedDBExecCredentialListResponse> {
  const qs =
    resourceId !== undefined && resourceId !== null
      ? `?resourceId=${assertPositiveSafeId(resourceId, "resourceId")}`
      : "";
  return apiClient<ScopedDBExecCredentialListResponse>(
    `/db-execution-credentials${qs}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

// --- Admin Execution Credentials ---

export function listDBExecutionCredentials(
  options?: RequestOptions,
): Promise<DBExecCredentialListResponse> {
  return apiClient<DBExecCredentialListResponse>(
    "/admin/db-execution-credentials",
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function createDBExecutionCredential(
  input: DBExecCredentialCreateRequest,
): Promise<DBExecCredential> {
  return apiClient<DBExecCredential>("/admin/db-execution-credentials", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateDBExecutionCredential(
  id: number,
  input: DBExecCredentialUpdateRequest,
): Promise<DBExecCredential> {
  const validId = assertPositiveSafeId(id, "credentialId");
  return apiClient<DBExecCredential>(
    `/admin/db-execution-credentials/${validId}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
}

export function deleteDBExecutionCredential(id: number): Promise<void> {
  const validId = assertPositiveSafeId(id, "credentialId");
  return apiClient<void>(`/admin/db-execution-credentials/${validId}`, {
    method: "DELETE",
  });
}

export function testDBExecutionCredential(
  id: number,
): Promise<DBExecCredentialTestResult> {
  const validId = assertPositiveSafeId(id, "credentialId");
  return apiClient<DBExecCredentialTestResult>(
    `/admin/db-execution-credentials/${validId}/test`,
    {
      method: "POST",
    },
  );
}

// --- Admin External DDL Runners ---

export function listDBDDLRunners(
  options?: RequestOptions,
): Promise<DBDDLRunnerListResponse> {
  return apiClient<DBDDLRunnerListResponse>(
    "/admin/db-ddl-runners",
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function createDBDDLRunner(
  input: DBDDLRunnerCreateRequest,
): Promise<DBDDLRunnerIssueResponse> {
  return apiClient<DBDDLRunnerIssueResponse>("/admin/db-ddl-runners", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateDBDDLRunner(
  id: number,
  input: DBDDLRunnerUpdateRequest,
): Promise<DBDDLRunner> {
  const validId = assertPositiveSafeId(id, "runnerId");
  return apiClient<DBDDLRunner>(`/admin/db-ddl-runners/${validId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function rotateDBDDLRunnerToken(
  id: number,
  input: DBDDLRunnerRotateTokenRequest = {},
): Promise<DBDDLRunnerIssueResponse> {
  const validId = assertPositiveSafeId(id, "runnerId");
  return apiClient<DBDDLRunnerIssueResponse>(
    `/admin/db-ddl-runners/${validId}/rotate-token`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function deleteDBDDLRunner(id: number): Promise<void> {
  const validId = assertPositiveSafeId(id, "runnerId");
  return apiClient<void>(`/admin/db-ddl-runners/${validId}`, {
    method: "DELETE",
  });
}

// --- Change SQL Execution Plans & Lifecycle ---

export function listChangeSQLExecutionPlans(
  changeId: number,
  params?: { page?: number; pageSize?: number },
  options?: RequestOptions,
): Promise<ChangeSQLExecutionPlanListResponse> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  const search = new URLSearchParams();
  if (params?.page !== undefined) search.set("page", String(params.page));
  if (params?.pageSize !== undefined) {
    search.set("pageSize", String(params.pageSize));
  }
  const qs = search.toString();
  const path = qs
    ? `/changes/${validId}/execution-plans?${qs}`
    : `/changes/${validId}/execution-plans`;
  return apiClient<ChangeSQLExecutionPlanListResponse>(
    path,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function compileChangeSQLExecutionPlan(
  changeId: number,
  input: ChangeSQLExecutionPlanCreateRequest,
  options?: RequestOptions,
): Promise<ChangeSQLExecutionPlan> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeSQLExecutionPlan>(
    `/changes/${validId}/execution-plans`,
    {
      method: "POST",
      body: JSON.stringify(input),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

export function getChangeSQLExecution(
  changeId: number,
  options?: RequestOptions,
): Promise<ChangeSQLExecution> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeSQLExecution>(
    `/changes/${validId}/execution`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function admitChangeSQLExecution(
  changeId: number,
  input: ChangeSQLExecutionAdmitRequest,
): Promise<ChangeSQLExecution> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeSQLExecution>(`/changes/${validId}/execution`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function scheduleChangeSQLExecution(
  changeId: number,
  input: ChangeSQLExecutionScheduleRequest,
  options?: RequestOptions,
): Promise<ChangeRequest> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  const body: Record<string, unknown> = {
    scheduledExecuteAt: input.scheduledExecuteAt,
    expectedPlanSha256: input.expectedPlanSha256.trim().toLowerCase(),
  };
  if (
    typeof input.scheduledWindowId === "number" &&
    Number.isSafeInteger(input.scheduledWindowId) &&
    input.scheduledWindowId > 0
  ) {
    body.scheduledWindowId = input.scheduledWindowId;
  }
  if (input.totpCode?.trim()) {
    body.totpCode = input.totpCode.trim();
  }
  return apiClient<ChangeRequest>(`/changes/${validId}/execution/schedule`, {
    method: "POST",
    body: JSON.stringify(body),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export function cancelChangeSQLExecutionSchedule(
  changeId: number,
  options?: RequestOptions,
): Promise<ChangeRequest> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeRequest>(
    `/changes/${validId}/execution/schedule/cancel`,
    {
      method: "POST",
      body: JSON.stringify({}),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

export function controlChangeSQLExecution(
  changeId: number,
  input: ChangeSQLExecutionControlRequest,
): Promise<ChangeSQLExecution> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeSQLExecution>(
    `/changes/${validId}/execution/control`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function approveChangeSQLExecutionCutover(
  changeId: number,
  input: ChangeSQLExecutionCutoverRequest = {},
): Promise<ChangeSQLExecution> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeSQLExecution>(
    `/changes/${validId}/execution/cut-over`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function reconcileChangeSQLExecution(
  changeId: number,
  input: ChangeSQLExecutionReconcileRequest,
): Promise<ChangeSQLExecution> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeSQLExecution>(
    `/changes/${validId}/execution/reconcile`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function requestChangeSQLFlashbackPlan(
  changeId: number,
): Promise<ChangeSQLExecutionFlashbackPlanResponse> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeSQLExecutionFlashbackPlanResponse>(
    `/changes/${validId}/execution/flashback-plan`,
    {
      method: "POST",
    },
  );
}

export function rollbackChangeSQLExecution(
  changeId: number,
  input: ChangeSQLExecutionRollbackRequest,
): Promise<ChangeSQLExecutionRollbackResponse> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangeSQLExecutionRollbackResponse>(
    `/changes/${validId}/execution/rollback`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}
