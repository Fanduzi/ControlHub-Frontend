import { ApiError, apiClient } from "@/services/api-client";
import type {
  AlertSilence,
  AlertSilenceCreateRequest,
  AlertSilenceListResponse,
  CreateIncidentRequest,
  Incident,
  IncidentDetail,
  IncidentForensicsCaptureResponse,
  IncidentForensicsResponse,
  IncidentListParams,
  IncidentListResponse,
  IncidentPostmortemRequest,
  IncidentTimelineEvent,
  PostmortemDraft,
  PostmortemDraftPromoteResponse,
  PostmortemDraftUpsertRequest,
} from "@/types/incident";

export function listIncidents(
  params: IncidentListParams = {},
  options?: { signal?: AbortSignal },
): Promise<IncidentListResponse> {
  const search = new URLSearchParams();
  if (params.status) search.set("status", params.status);
  if (params.severity) search.set("severity", params.severity);
  if (params.teamId) search.set("teamId", String(params.teamId));
  if (params.environmentId) {
    search.set("environmentId", String(params.environmentId));
  }
  if (params.resourceId) search.set("resourceId", String(params.resourceId));
  if (params.q && params.q.trim()) search.set("q", params.q.trim());
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const qs = search.toString();
  const path = qs ? `/incidents?${qs}` : "/incidents";
  return options?.signal
    ? apiClient<IncidentListResponse>(path, { signal: options.signal })
    : apiClient<IncidentListResponse>(path);
}

export function createIncident(
  input: CreateIncidentRequest,
): Promise<Incident> {
  return apiClient<Incident>("/incidents", {
    method: "POST",
    body: JSON.stringify({
      title: input.title.trim(),
      severity: input.severity,
      ...(input.summary?.trim() ? { summary: input.summary.trim() } : {}),
      ...(input.resourceId ? { resourceId: input.resourceId } : {}),
      ...(input.environmentId ? { environmentId: input.environmentId } : {}),
      ...(input.owningTeamId ? { owningTeamId: input.owningTeamId } : {}),
      ...(input.assigneeUserId ? { assigneeUserId: input.assigneeUserId } : {}),
    }),
  });
}

export async function getIncident(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<IncidentDetail | null> {
  try {
    return await (options?.signal
      ? apiClient<IncidentDetail>(`/incidents/${id}`, {
          signal: options.signal,
        })
      : apiClient<IncidentDetail>(`/incidents/${id}`));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

function transitionIncident(
  id: number,
  action: "acknowledge" | "mitigate" | "resolve" | "reopen",
  note?: string,
): Promise<Incident> {
  const trimmed = note?.trim();
  return apiClient<Incident>(`/incidents/${id}/${action}`, {
    method: "POST",
    body: JSON.stringify(trimmed ? { note: trimmed } : {}),
  });
}

export function acknowledgeIncident(
  id: number,
  note?: string,
): Promise<Incident> {
  return transitionIncident(id, "acknowledge", note);
}

export function mitigateIncident(id: number, note?: string): Promise<Incident> {
  return transitionIncident(id, "mitigate", note);
}

export function resolveIncident(id: number, note?: string): Promise<Incident> {
  return transitionIncident(id, "resolve", note);
}

export function reopenIncident(id: number, note?: string): Promise<Incident> {
  return transitionIncident(id, "reopen", note);
}

export function addIncidentNote(
  id: number,
  message: string,
): Promise<IncidentTimelineEvent> {
  return apiClient<IncidentTimelineEvent>(`/incidents/${id}/notes`, {
    method: "POST",
    body: JSON.stringify({ message: message.trim() }),
  });
}

export function updateIncidentPostmortem(
  id: number,
  input: IncidentPostmortemRequest,
): Promise<Incident> {
  const body: IncidentPostmortemRequest = {};
  if (input.summary !== undefined) body.summary = input.summary;
  if (input.rootCause !== undefined) body.rootCause = input.rootCause;
  if (input.actionItems !== undefined) body.actionItems = input.actionItems;
  return apiClient<Incident>(`/incidents/${id}/postmortem`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function linkIncidentInvestigation(
  id: number,
  investigationRunId: number,
): Promise<Incident> {
  return apiClient<Incident>(`/incidents/${id}/link-investigation`, {
    method: "POST",
    body: JSON.stringify({ investigationRunId }),
  });
}

export function listAlertSilences(options?: {
  includeExpired?: boolean;
  signal?: AbortSignal;
}): Promise<AlertSilenceListResponse> {
  const params = new URLSearchParams();
  if (options?.includeExpired) {
    params.set("includeExpired", "true");
  }
  const qs = params.toString();
  const path = qs ? `/alert-silences?${qs}` : "/alert-silences";
  return options?.signal
    ? apiClient<AlertSilenceListResponse>(path, { signal: options.signal })
    : apiClient<AlertSilenceListResponse>(path);
}

export function createAlertSilence(
  input: AlertSilenceCreateRequest,
): Promise<AlertSilence> {
  return apiClient<AlertSilence>("/alert-silences", {
    method: "POST",
    body: JSON.stringify({
      name: input.name.trim(),
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      ...(input.scopeEnvironmentId
        ? { scopeEnvironmentId: input.scopeEnvironmentId }
        : {}),
      ...(input.scopeOwnerId ? { scopeOwnerId: input.scopeOwnerId } : {}),
      ...(input.teamId ? { teamId: input.teamId } : {}),
      ...(input.resourceId ? { resourceId: input.resourceId } : {}),
      ...(input.severity ? { severity: input.severity } : {}),
      ...(input.matchers && Object.keys(input.matchers).length > 0
        ? { matchers: input.matchers }
        : {}),
      ...(input.startsAt ? { startsAt: input.startsAt } : {}),
      endsAt: input.endsAt,
    }),
  });
}

export function expireAlertSilence(id: number): Promise<void> {
  return apiClient<void>(`/alert-silences/${id}`, {
    method: "DELETE",
  });
}

export async function getPostmortemDraft(
  incidentId: number,
  options?: { signal?: AbortSignal },
): Promise<PostmortemDraft | null> {
  try {
    return await (options?.signal
      ? apiClient<PostmortemDraft>(`/incidents/${incidentId}/postmortem-draft`, {
          signal: options.signal,
        })
      : apiClient<PostmortemDraft>(`/incidents/${incidentId}/postmortem-draft`));
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 404 &&
      error.code === "postmortem_draft_not_found"
    ) {
      return null;
    }
    throw error;
  }
}

export function upsertPostmortemDraft(
  incidentId: number,
  input: PostmortemDraftUpsertRequest,
): Promise<PostmortemDraft> {
  const body: PostmortemDraftUpsertRequest = {};
  if (input.summary !== undefined) body.summary = input.summary;
  if (input.rootCause !== undefined) body.rootCause = input.rootCause;
  if (input.actionItems !== undefined) body.actionItems = input.actionItems;
  if (input.evidence !== undefined) body.evidence = input.evidence;
  return apiClient<PostmortemDraft>(`/incidents/${incidentId}/postmortem-draft`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function deletePostmortemDraft(incidentId: number): Promise<void> {
  return apiClient<void>(`/incidents/${incidentId}/postmortem-draft`, {
    method: "DELETE",
  });
}

export function promotePostmortemDraft(
  incidentId: number,
): Promise<PostmortemDraftPromoteResponse> {
  return apiClient<PostmortemDraftPromoteResponse>(
    `/incidents/${incidentId}/postmortem-draft/promote`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export function getIncidentForensics(
  incidentId: number,
  snapshotId?: number | null,
  options?: { signal?: AbortSignal },
): Promise<IncidentForensicsResponse> {
  const params = new URLSearchParams();
  if (
    typeof snapshotId === "number" &&
    Number.isSafeInteger(snapshotId) &&
    snapshotId > 0
  ) {
    params.set("snapshotId", String(snapshotId));
  }
  const qs = params.toString();
  const path = `/incidents/${incidentId}/forensics${qs ? `?${qs}` : ""}`;
  return options?.signal
    ? apiClient<IncidentForensicsResponse>(path, { signal: options.signal })
    : apiClient<IncidentForensicsResponse>(path);
}

export function captureIncidentForensics(
  incidentId: number,
  options?: { signal?: AbortSignal },
): Promise<IncidentForensicsCaptureResponse> {
  return apiClient<IncidentForensicsCaptureResponse>(
    `/incidents/${incidentId}/forensics/capture`,
    {
      method: "POST",
      body: JSON.stringify({}),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}
