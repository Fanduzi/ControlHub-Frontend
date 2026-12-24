import { apiClient } from "@/services/api-client";
import type {
  DBDiagCredential,
  DBDiagCredentialCreateRequest,
  DBDiagCredentialListResponse,
  DBDiagCredentialTestResult,
  DBDiagCredentialUpdateRequest,
  DBDiagHistoryQuery,
  DBDiagHistoryResponse,
  DBDiagOverviewResponse,
  DBDiagTarget,
  DBDiagTargetCreateRequest,
  DBDiagTargetListResponse,
  DBDiagTargetUpdateRequest,
  DBRemediationAction,
  DBRemediationCreateRequest,
  DBRemediationListQuery,
  DBRemediationListResponse,
  DBWorkloadAttributionResponse,
  DBWorkloadMetric,
  DBWorkloadOp,
  DBWorkloadQueryParams,
  DBWorkloadWindow,
  PGMaintenanceAdvisorResponse,
} from "@/types/db-diagnostics";

type RequestOptions = {
  signal?: AbortSignal;
};

function assertPositiveSafeId(id: number, label: string): number {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${label} must be a positive safe integer`);
  }
  return id;
}

function buildPaginationQuery(
  query?: { page?: number; pageSize?: number },
): string {
  const params = new URLSearchParams();
  if (query?.page !== undefined) {
    params.set("page", String(query.page));
  }
  if (query?.pageSize !== undefined) {
    params.set("pageSize", String(query.pageSize));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/**
 * Target-scoped React Query keys so switching databases never leaks cached
 * single-use observation handles or overview data across targets.
 */
export const dbDiagnosticsQueryKeys = {
  adminCredentials: () => ["db-diagnostics", "admin", "credentials"] as const,
  adminTargets: () => ["db-diagnostics", "admin", "targets"] as const,
  overview: (resourceId: number) =>
    ["db-diagnostics", "target", resourceId, "overview"] as const,
  history: (resourceId: number, page: number, pageSize: number) =>
    ["db-diagnostics", "target", resourceId, "history", page, pageSize] as const,
  remediations: (resourceId: number, page: number, pageSize: number) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "remediations",
      page,
      pageSize,
    ] as const,
  targetAll: (resourceId: number) =>
    ["db-diagnostics", "target", resourceId] as const,
  pgMaintenanceAdvisor: (resourceId: number) =>
    ["db-diagnostics", "target", resourceId, "pg-maintenance-advisor"] as const,
  workloadPrefix: (
    resourceId: number,
    targetGeneration?: number | null,
  ) =>
    targetGeneration !== undefined
      ? ([
          "db-diagnostics",
          "target",
          resourceId,
          "workload",
          targetGeneration ?? "unknown",
        ] as const)
      : (["db-diagnostics", "target", resourceId, "workload"] as const),
  workload: (
    resourceId: number,
    params: {
      targetGeneration?: number | null;
      window: DBWorkloadWindow;
      from?: string;
      to?: string;
      op: DBWorkloadOp;
      metric: DBWorkloadMetric;
      table?: string;
      limit?: number;
    },
  ) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "workload",
      params.targetGeneration ?? "unknown",
      params.window,
      params.from ?? "",
      params.to ?? "",
      params.op,
      params.metric,
      params.table ?? "",
      params.limit ?? 10,
    ] as const,
};

export function listDBDiagnosticCredentials(
  options?: RequestOptions,
): Promise<DBDiagCredentialListResponse> {
  return apiClient<DBDiagCredentialListResponse>(
    "/admin/db-diagnostic-credentials",
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function createDBDiagnosticCredential(
  input: DBDiagCredentialCreateRequest,
): Promise<DBDiagCredential> {
  return apiClient<DBDiagCredential>("/admin/db-diagnostic-credentials", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateDBDiagnosticCredential(
  id: number,
  input: DBDiagCredentialUpdateRequest,
): Promise<DBDiagCredential> {
  const validId = assertPositiveSafeId(id, "credentialId");
  return apiClient<DBDiagCredential>(
    `/admin/db-diagnostic-credentials/${validId}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
}

export function deleteDBDiagnosticCredential(id: number): Promise<void> {
  const validId = assertPositiveSafeId(id, "credentialId");
  return apiClient<void>(`/admin/db-diagnostic-credentials/${validId}`, {
    method: "DELETE",
  });
}

export function testDBDiagnosticCredential(
  id: number,
): Promise<DBDiagCredentialTestResult> {
  const validId = assertPositiveSafeId(id, "credentialId");
  return apiClient<DBDiagCredentialTestResult>(
    `/admin/db-diagnostic-credentials/${validId}/test`,
    {
      method: "POST",
    },
  );
}

export function listDBDiagnosticTargets(
  options?: RequestOptions,
): Promise<DBDiagTargetListResponse> {
  return apiClient<DBDiagTargetListResponse>(
    "/admin/db-diagnostic-targets",
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function createDBDiagnosticTarget(
  input: DBDiagTargetCreateRequest,
): Promise<DBDiagTarget> {
  return apiClient<DBDiagTarget>("/admin/db-diagnostic-targets", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateDBDiagnosticTarget(
  id: number,
  input: DBDiagTargetUpdateRequest,
): Promise<DBDiagTarget> {
  const validId = assertPositiveSafeId(id, "targetId");
  return apiClient<DBDiagTarget>(`/admin/db-diagnostic-targets/${validId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function deleteDBDiagnosticTarget(id: number): Promise<void> {
  const validId = assertPositiveSafeId(id, "targetId");
  return apiClient<void>(`/admin/db-diagnostic-targets/${validId}`, {
    method: "DELETE",
  });
}

export function getDatabaseDiagnosticsOverview(
  resourceId: number,
  options?: RequestOptions,
): Promise<DBDiagOverviewResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  return apiClient<DBDiagOverviewResponse>(
    `/databases/${validId}/diagnostics/overview`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function getDatabaseDiagnosticsHistory(
  resourceId: number,
  query?: DBDiagHistoryQuery,
  options?: RequestOptions,
): Promise<DBDiagHistoryResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  const qs = buildPaginationQuery(query);
  return apiClient<DBDiagHistoryResponse>(
    `/databases/${validId}/diagnostics/history${qs}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function listDatabaseRemediations(
  resourceId: number,
  query?: DBRemediationListQuery,
  options?: RequestOptions,
): Promise<DBRemediationListResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  const qs = buildPaginationQuery(query);
  return apiClient<DBRemediationListResponse>(
    `/databases/${validId}/remediations${qs}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function executeDatabaseRemediation(
  resourceId: number,
  input: DBRemediationCreateRequest,
): Promise<DBRemediationAction> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  return apiClient<DBRemediationAction>(
    `/databases/${validId}/remediations`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function getDatabasePGMaintenanceAdvisor(
  databaseId: number,
  options?: RequestOptions,
): Promise<PGMaintenanceAdvisorResponse> {
  const validId = assertPositiveSafeId(databaseId, "databaseId");
  return apiClient<PGMaintenanceAdvisorResponse>(
    `/databases/${validId}/pg-maintenance-advisor`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function getDatabaseWorkload(
  resourceId: number,
  params?: DBWorkloadQueryParams,
  options?: RequestOptions,
): Promise<DBWorkloadAttributionResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  const search = new URLSearchParams();
  if (params?.window) {
    search.set("window", params.window);
  }
  if (params?.window === "custom") {
    if (params.from?.trim()) {
      search.set("from", params.from.trim());
    }
    if (params.to?.trim()) {
      search.set("to", params.to.trim());
    }
  }
  if (params?.op) {
    search.set("op", params.op);
  }
  if (params?.metric) {
    search.set("metric", params.metric);
  }
  if (params?.table?.trim()) {
    search.set("table", params.table.trim());
  }
  if (params?.limit !== undefined && Number.isInteger(params.limit)) {
    search.set("limit", String(params.limit));
  }
  if (params?.refresh === true) {
    search.set("refresh", "true");
  }
  const qs = search.toString();
  return apiClient<DBWorkloadAttributionResponse>(
    `/databases/${validId}/workload${qs ? `?${qs}` : ""}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}
