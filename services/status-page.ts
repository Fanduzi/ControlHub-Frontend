import { apiClient } from "@/services/api-client";
import type {
  IncidentStatusUpdate,
  IncidentStatusUpdateCreateRequest,
  IncidentStatusUpdateListResponse,
  IncidentStatusUpdatePatchRequest,
  StatusOverviewResponse,
  StatusPageComponent,
  StatusPageComponentCreateRequest,
  StatusPageComponentListResponse,
  StatusPageComponentPatchRequest,
} from "@/types/status-page";

export function getStatusOverview(options?: {
  signal?: AbortSignal;
}): Promise<StatusOverviewResponse> {
  return options?.signal
    ? apiClient<StatusOverviewResponse>("/status/overview", {
        signal: options.signal,
      })
    : apiClient<StatusOverviewResponse>("/status/overview");
}

export function listStatusPageComponents(options?: {
  signal?: AbortSignal;
}): Promise<StatusPageComponentListResponse> {
  return options?.signal
    ? apiClient<StatusPageComponentListResponse>(
        "/admin/status-page/components",
        { signal: options.signal },
      )
    : apiClient<StatusPageComponentListResponse>(
        "/admin/status-page/components",
      );
}

export function createStatusPageComponent(
  input: StatusPageComponentCreateRequest,
): Promise<StatusPageComponent> {
  const body: Record<string, unknown> = {
    resourceId: input.resourceId,
    displayName: input.displayName.trim(),
  };
  if (input.componentGroup?.trim()) {
    body.componentGroup = input.componentGroup.trim();
  }
  if (input.description !== undefined) {
    body.description = input.description.trim();
  }
  if (input.displayOrder !== undefined) {
    body.displayOrder = input.displayOrder;
  }
  if (input.isPublished !== undefined) {
    body.isPublished = input.isPublished;
  }
  return apiClient<StatusPageComponent>("/admin/status-page/components", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateStatusPageComponent(
  id: number,
  input: StatusPageComponentPatchRequest,
): Promise<StatusPageComponent> {
  const body: Record<string, unknown> = {};
  if (input.displayName !== undefined) {
    body.displayName = input.displayName.trim();
  }
  if (input.componentGroup !== undefined) {
    body.componentGroup = input.componentGroup.trim();
  }
  if (input.description !== undefined) {
    body.description = input.description.trim();
  }
  if (input.displayOrder !== undefined) {
    body.displayOrder = input.displayOrder;
  }
  if (input.isPublished !== undefined) {
    body.isPublished = input.isPublished;
  }
  return apiClient<StatusPageComponent>(
    `/admin/status-page/components/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    },
  );
}

export function deleteStatusPageComponent(id: number): Promise<void> {
  return apiClient<void>(`/admin/status-page/components/${id}`, {
    method: "DELETE",
  });
}

export function listIncidentStatusUpdates(
  incidentId: number,
  options?: { signal?: AbortSignal },
): Promise<IncidentStatusUpdateListResponse> {
  const path = `/incidents/${incidentId}/status-updates`;
  return options?.signal
    ? apiClient<IncidentStatusUpdateListResponse>(path, {
        signal: options.signal,
      })
    : apiClient<IncidentStatusUpdateListResponse>(path);
}

export function createIncidentStatusUpdate(
  incidentId: number,
  input: IncidentStatusUpdateCreateRequest,
): Promise<IncidentStatusUpdate> {
  const body: Record<string, unknown> = {
    statusPhase: input.statusPhase,
    impactLevel: input.impactLevel,
    headline: input.headline.trim(),
    message: input.message.trim(),
  };
  if (input.isPublished !== undefined) {
    body.isPublished = input.isPublished;
  }
  return apiClient<IncidentStatusUpdate>(
    `/incidents/${incidentId}/status-updates`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function updateIncidentStatusUpdate(
  incidentId: number,
  updateId: number,
  input: IncidentStatusUpdatePatchRequest,
): Promise<IncidentStatusUpdate> {
  const body: Record<string, unknown> = {};
  if (input.statusPhase !== undefined) body.statusPhase = input.statusPhase;
  if (input.impactLevel !== undefined) body.impactLevel = input.impactLevel;
  if (input.headline !== undefined) body.headline = input.headline.trim();
  if (input.message !== undefined) body.message = input.message.trim();
  if (input.isPublished !== undefined) body.isPublished = input.isPublished;
  return apiClient<IncidentStatusUpdate>(
    `/incidents/${incidentId}/status-updates/${updateId}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    },
  );
}
