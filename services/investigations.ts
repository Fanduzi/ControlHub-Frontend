import { ApiError, apiClient } from "@/services/api-client";
import type {
  InvestigationScope,
  RerunInvestigationRequest,
  SavedInvestigationRun,
  SaveInvestigationRequest,
} from "@/types/investigation";

export async function saveInvestigation(resourceId: number, request: SaveInvestigationRequest): Promise<SavedInvestigationRun> {
  return apiClient(`/resources/${resourceId}/investigations`, { method: "POST", body: JSON.stringify(request) });
}

export async function listInvestigations(scope?: InvestigationScope): Promise<SavedInvestigationRun[]> {
  const path = scope && scope !== "all" ? `/investigations?scope=${encodeURIComponent(scope)}` : "/investigations";
  const page = await apiClient<{ items: SavedInvestigationRun[] }>(path);
  return page.items;
}

export async function getInvestigation(id: number): Promise<SavedInvestigationRun | null> {
  try {
    return await apiClient<SavedInvestigationRun>(`/investigations/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function rerunInvestigation(id: number, request?: string | RerunInvestigationRequest): Promise<SavedInvestigationRun> {
  const body: RerunInvestigationRequest =
    typeof request === "string" ? { conclusion: request } : (request ?? {});
  return apiClient(`/investigations/${id}/rerun`, { method: "POST", body: JSON.stringify(body) });
}
