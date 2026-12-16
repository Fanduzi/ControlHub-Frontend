import { apiClient } from "@/services/api-client";
import type {
  DisclosureCatalog,
  DisclosurePolicy,
  DisclosurePolicyBulkRequest,
  DisclosurePolicyBulkResponse,
  DisclosurePolicyScope,
  DisclosurePolicyListResponse,
  DisclosurePolicyUpsertRequest,
} from "@/types/query-disclosure";

/**
 * List all disclosure policies for a target. Admin-only.
 */
export async function listDisclosurePolicies(
  targetResourceId: number,
): Promise<DisclosurePolicyListResponse> {
  return apiClient<DisclosurePolicyListResponse>(
    `/query-disclosure-policies?targetResourceId=${targetResourceId}`,
  );
}

export function browseDisclosureCatalog(
  targetId: number,
  selector: { database?: string; table?: string; page?: number },
  signal: AbortSignal,
): Promise<DisclosureCatalog> {
  const params = new URLSearchParams();
  if (selector.database !== undefined) params.set("database", selector.database);
  if (selector.table !== undefined) params.set("table", selector.table);
  if (selector.page !== undefined) params.set("page", String(selector.page));
  return apiClient(`/query-targets/${targetId}/disclosure-catalog${params.size ? `?${params}` : ""}`, { signal });
}

/**
 * Create a disclosure policy. Admin-only.
 */
export async function createDisclosurePolicy(
  input: DisclosurePolicyUpsertRequest,
): Promise<DisclosurePolicy> {
  return apiClient<DisclosurePolicy>("/query-disclosure-policies", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/**
 * Update a disclosure policy. Admin-only.
 */
export async function updateDisclosurePolicy(
  input: DisclosurePolicyUpsertRequest,
): Promise<DisclosurePolicy> {
  return apiClient<DisclosurePolicy>("/query-disclosure-policies", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

/**
 * Delete a disclosure policy. Admin-only.
 */
export async function deleteDisclosurePolicy(scope: DisclosurePolicyScope): Promise<void> {
  const params = new URLSearchParams({
    targetResourceId: String(scope.targetResourceId),
    databaseName: scope.databaseName,
    objectName: scope.objectName,
    columnName: scope.columnName,
  });
  if (scope.schemaName !== undefined && scope.schemaName !== "") params.set("schemaName", scope.schemaName);
  await apiClient(`/query-disclosure-policies?${params.toString()}`, {
    method: "DELETE",
  });
}

/**
 * Atomically upsert/delete up to 200 disclosure policies for one database/schema
 * scope (`mode: "blocked"` deletes any existing row). Admin-only.
 */
export async function bulkUpsertDisclosurePolicies(
  input: DisclosurePolicyBulkRequest,
): Promise<DisclosurePolicyBulkResponse> {
  return apiClient<DisclosurePolicyBulkResponse>("/query-disclosure-policies/bulk", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}
