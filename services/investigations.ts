import { ApiError, apiClient } from "@/services/api-client";
import type { SavedInvestigationRun, SaveInvestigationRequest } from "@/types/investigation";

export async function saveInvestigation(resourceId: number, request: SaveInvestigationRequest): Promise<SavedInvestigationRun> {
  return apiClient(`/resources/${resourceId}/investigations`, { method: "POST", body: JSON.stringify(request) });
}

export async function listInvestigations(): Promise<SavedInvestigationRun[]> {
  const page = await apiClient<{ items: SavedInvestigationRun[] }>("/me/investigations");
  return page.items;
}

export async function getInvestigation(id: number): Promise<SavedInvestigationRun | null> {
  try {
    return await apiClient<SavedInvestigationRun>(`/me/investigations/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function rerunInvestigation(id: number, conclusion?: string): Promise<SavedInvestigationRun> {
  return apiClient(`/me/investigations/${id}/rerun`, { method: "POST", body: JSON.stringify({ conclusion }) });
}
