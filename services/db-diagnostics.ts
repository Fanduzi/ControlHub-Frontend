import { apiClient } from "@/services/api-client";
import type {
  DBArchiveEstimateRequest,
  DBArchiveEstimateResponse,
  DBClusterMaintenanceLockResponse,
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
  DBFleetHealthSummaryQuery,
  DBFleetHealthSummaryResponse,
  DBGhostOrphanScanResponse,
  DBHealthProfileQueryParams,
  DBHealthProfileResponse,
  DBHealthScoringPoliciesResponse,
  DBHealthScoringPolicy,
  DBHealthScoringPolicyUpsertRequest,
  DBHealthScoringScopeKey,
  DBRemediationAction,
  DBRemediationCreateRequest,
  DBRemediationListQuery,
  DBRemediationListResponse,
  DBTableLifecycleQueryParams,
  DBTableLifecycleResponse,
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
  adminScoringPolicies: () =>
    ["db-diagnostics", "admin", "scoring-policies"] as const,
  fleetHealthSummary: (environmentId?: number | null) =>
    ["db-diagnostics", "fleet-health-summary", environmentId ?? "all"] as const,
  overview: (resourceId: number) =>
    ["db-diagnostics", "target", resourceId, "overview"] as const,
  healthProfilePrefix: (
    resourceId: number,
    targetGeneration?: number | null,
  ) =>
    targetGeneration !== undefined
      ? ([
          "db-diagnostics",
          "target",
          resourceId,
          "health-profile",
          targetGeneration ?? "unknown",
        ] as const)
      : (["db-diagnostics", "target", resourceId, "health-profile"] as const),
  healthProfile: (resourceId: number, targetGeneration?: number | null) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "health-profile",
      targetGeneration ?? "unknown",
    ] as const,
  tableLifecycleResourcePrefix: (resourceId: number) =>
    ["db-diagnostics", "target", resourceId, "table-lifecycle"] as const,
  tableLifecyclePrefix: (
    resourceId: number,
    database?: string,
    table?: string,
  ) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "table-lifecycle",
      database ?? "",
      table ?? "",
    ] as const,
  tableLifecycle: (
    resourceId: number,
    params: {
      database?: string;
      table: string;
      days?: number;
      eventType?: string;
    },
  ) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "table-lifecycle",
      params.database ?? "",
      params.table,
      params.days ?? 30,
      params.eventType ?? "all",
    ] as const,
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
  maintenanceLock: (resourceId: number) =>
    ["db-diagnostics", "target", resourceId, "maintenance-lock"] as const,
  ghostOrphans: (resourceId: number, cooldownHours = 24) =>
    [
      "db-diagnostics",
      "target",
      resourceId,
      "ghost-orphans",
      cooldownHours,
    ] as const,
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

export function getDatabaseFleetHealthSummary(
  params?: DBFleetHealthSummaryQuery,
  options?: RequestOptions,
): Promise<DBFleetHealthSummaryResponse> {
  const search = new URLSearchParams();
  if (params?.environmentId !== undefined) {
    const validEnvId = assertPositiveSafeId(
      params.environmentId,
      "environmentId",
    );
    search.set("environmentId", String(validEnvId));
  }
  if (params?.grade) {
    search.set("grade", params.grade);
  }
  const qs = search.toString();
  return apiClient<DBFleetHealthSummaryResponse>(
    `/databases/health-summary${qs ? `?${qs}` : ""}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function getDatabaseHealthProfile(
  resourceId: number,
  params?: DBHealthProfileQueryParams,
  options?: RequestOptions,
): Promise<DBHealthProfileResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  const qs = params?.refresh === true ? "?refresh=true" : "";
  return apiClient<DBHealthProfileResponse>(
    `/databases/${validId}/health-profile${qs}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function getDatabaseTableLifecycle(
  resourceId: number,
  params: DBTableLifecycleQueryParams,
  options?: RequestOptions,
): Promise<DBTableLifecycleResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  const trimmedTable = (params?.table ?? "").trim();
  if (!trimmedTable) {
    throw new Error("table must be a non-empty string");
  }
  const search = new URLSearchParams();
  if (params.database?.trim()) {
    search.set("database", params.database.trim());
  }
  search.set("table", trimmedTable);
  if (params.days !== undefined) {
    if (!Number.isInteger(params.days) || params.days < 1 || params.days > 90) {
      throw new Error("days must be an integer between 1 and 90");
    }
    search.set("days", String(params.days));
  }
  if (params.eventType !== undefined) {
    const list =
      typeof params.eventType === "string"
        ? [params.eventType.trim()].filter(Boolean)
        : params.eventType.map((item) => item.trim()).filter(Boolean);
    if (list.length > 0) {
      search.set("eventType", list.join(","));
    }
  }
  if (params.refresh === true) {
    search.set("refresh", "true");
  }
  return apiClient<DBTableLifecycleResponse>(
    `/databases/${validId}/tables/lifecycle?${search.toString()}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function listDBHealthScoringPolicies(
  options?: RequestOptions,
): Promise<DBHealthScoringPoliciesResponse> {
  return apiClient<DBHealthScoringPoliciesResponse>(
    "/admin/db-health-scoring-policies",
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function upsertDBHealthScoringPolicy(
  scopeKey: DBHealthScoringScopeKey,
  payload: DBHealthScoringPolicyUpsertRequest,
  options?: RequestOptions,
): Promise<DBHealthScoringPolicy> {
  const trimmedScope = scopeKey.trim();
  if (!trimmedScope) {
    throw new Error("scopeKey must be a non-empty string");
  }
  return apiClient<DBHealthScoringPolicy>(
    `/admin/db-health-scoring-policies/${encodeURIComponent(trimmedScope)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

export function deleteDBHealthScoringPolicy(
  scopeKey: DBHealthScoringScopeKey,
  options?: RequestOptions,
): Promise<void> {
  const trimmedScope = scopeKey.trim();
  if (!trimmedScope) {
    throw new Error("scopeKey must be a non-empty string");
  }
  return apiClient<void>(
    `/admin/db-health-scoring-policies/${encodeURIComponent(trimmedScope)}`,
    {
      method: "DELETE",
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

// ============================================================================
// v1.24.0 — Cluster Maintenance Lock, Throttled Archive & gh-ost Orphan Cleanup
// ============================================================================

export function getDBClusterMaintenanceLock(
  resourceId: number,
  options?: RequestOptions,
): Promise<DBClusterMaintenanceLockResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  return apiClient<DBClusterMaintenanceLockResponse>(
    `/databases/${validId}/maintenance-lock`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function estimateDBArchive(
  resourceId: number,
  body: DBArchiveEstimateRequest,
  options?: RequestOptions,
): Promise<DBArchiveEstimateResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  return apiClient<DBArchiveEstimateResponse>(
    `/databases/${validId}/maintenance/archive-estimate`,
    {
      method: "POST",
      body: JSON.stringify(body),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

export function scanDBGhostOrphans(
  resourceId: number,
  params?: { cooldownHours?: number },
  options?: RequestOptions,
): Promise<DBGhostOrphanScanResponse> {
  const validId = assertPositiveSafeId(resourceId, "resourceId");
  const search = new URLSearchParams();
  if (params?.cooldownHours !== undefined) {
    if (
      !Number.isInteger(params.cooldownHours) ||
      params.cooldownHours < 24 ||
      params.cooldownHours > 720
    ) {
      throw new Error("cooldownHours must be an integer between 24 and 720");
    }
    search.set("cooldownHours", String(params.cooldownHours));
  }
  const qs = search.toString();
  return apiClient<DBGhostOrphanScanResponse>(
    `/databases/${validId}/maintenance/ghost-orphans${qs ? `?${qs}` : ""}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}
