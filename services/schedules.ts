import { apiClient } from "@/services/api-client";
import type {
  DBHealthDigestSummary,
  ScheduledJob,
  ScheduledJobCreateRequest,
  ScheduledJobListQuery,
  ScheduledJobListResponse,
  ScheduledJobPatchRequest,
  ScheduledJobRunListQuery,
  ScheduledJobRunListResponse,
  ScheduledJobTriggerResponse,
} from "@/types/schedules";

export function listScheduledJobs(
  query: ScheduledJobListQuery = {},
  options?: { signal?: AbortSignal },
): Promise<ScheduledJobListResponse> {
  const params = new URLSearchParams();
  if (query.jobKind) params.set("jobKind", query.jobKind);
  if (query.enabled !== undefined) params.set("enabled", String(query.enabled));
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const qs = params.toString();
  const path = qs ? `/ops/schedules?${qs}` : "/ops/schedules";
  return options?.signal
    ? apiClient<ScheduledJobListResponse>(path, { signal: options.signal })
    : apiClient<ScheduledJobListResponse>(path);
}

export function getScheduledJob(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<ScheduledJob> {
  const path = `/ops/schedules/${id}`;
  return options?.signal
    ? apiClient<ScheduledJob>(path, { signal: options.signal })
    : apiClient<ScheduledJob>(path);
}

export function createScheduledJob(
  input: ScheduledJobCreateRequest,
): Promise<ScheduledJob> {
  const body: Record<string, unknown> = {
    name: input.name.trim(),
    jobKind: input.jobKind,
    cronExpr: input.cronExpr.trim(),
  };
  if (input.description !== undefined && input.description.trim() !== "") {
    body.description = input.description.trim();
  }
  if (input.timezone?.trim()) {
    body.timezone = input.timezone.trim();
  }
  if (input.enabled !== undefined) {
    body.enabled = input.enabled;
  }
  if (input.isGlobal !== undefined) {
    body.isGlobal = input.isGlobal;
  }
  if (input.scopeEnvironmentId !== undefined) {
    body.scopeEnvironmentId = input.scopeEnvironmentId;
  }
  if (input.scopeOwnerId !== undefined) {
    body.scopeOwnerId = input.scopeOwnerId;
  }
  if (input.owningTeamId !== undefined) {
    body.owningTeamId = input.owningTeamId;
  }
  if (input.configJson !== undefined) {
    body.configJson = input.configJson;
  }
  return apiClient<ScheduledJob>("/ops/schedules", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateScheduledJob(
  id: number,
  input: ScheduledJobPatchRequest,
): Promise<ScheduledJob> {
  const body: Record<string, unknown> = {
    version: input.version,
  };
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.description !== undefined) body.description = input.description.trim();
  if (input.cronExpr !== undefined) body.cronExpr = input.cronExpr.trim();
  if (input.timezone !== undefined) body.timezone = input.timezone.trim();
  if (input.enabled !== undefined) body.enabled = input.enabled;
  if (input.configJson !== undefined) body.configJson = input.configJson;

  return apiClient<ScheduledJob>(`/ops/schedules/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteScheduledJob(id: number): Promise<void> {
  return apiClient<void>(`/ops/schedules/${id}`, {
    method: "DELETE",
  });
}

export function listScheduledJobRuns(
  jobId: number,
  query: ScheduledJobRunListQuery = {},
  options?: { signal?: AbortSignal },
): Promise<ScheduledJobRunListResponse> {
  const params = new URLSearchParams();
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const qs = params.toString();
  const path = qs
    ? `/ops/schedules/${jobId}/runs?${qs}`
    : `/ops/schedules/${jobId}/runs`;
  return options?.signal
    ? apiClient<ScheduledJobRunListResponse>(path, { signal: options.signal })
    : apiClient<ScheduledJobRunListResponse>(path);
}

export function triggerScheduledJob(
  id: number,
): Promise<ScheduledJobTriggerResponse> {
  return apiClient<ScheduledJobTriggerResponse>(`/ops/schedules/${id}/trigger`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function getDBHealthDigestPreview(
  options?: { signal?: AbortSignal },
): Promise<DBHealthDigestSummary> {
  const path = "/ops/db-health-digest/preview";
  return options?.signal
    ? apiClient<DBHealthDigestSummary>(path, { signal: options.signal })
    : apiClient<DBHealthDigestSummary>(path);
}
