import { apiClient } from "@/services/api-client";
import type {
  ChangePreflightHistoryResponse,
  ChangePreflightReport,
  RolloutStagePreflightSummary,
} from "@/types/change-preflight";

type RequestOptions = {
  signal?: AbortSignal;
};

function assertPositiveSafeId(id: number, label: string): number {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${label} must be a positive safe integer`);
  }
  return id;
}

export type ChangePreflightEvidenceRevision = {
  specSha256?: string | null;
  precheckId?: number | null;
  planId?: number | null;
  planSha256?: string | null;
};

export const changePreflightQueryKeys = {
  all: ["change-preflight"] as const,
  forChange: (changeId: number) =>
    ["change-preflight", "change", changeId] as const,
  latest: (changeId: number, revision?: ChangePreflightEvidenceRevision) =>
    revision
      ? ([
          "change-preflight",
          "change",
          changeId,
          "latest",
          revision.specSha256 ?? "",
          revision.precheckId ?? null,
          revision.planId ?? null,
          revision.planSha256 ?? "",
        ] as const)
      : (["change-preflight", "change", changeId, "latest"] as const),
  history: (changeId: number, limit = 10) =>
    ["change-preflight", "change", changeId, "history", limit] as const,
  rolloutStage: (
    rolloutId: number,
    stageOrdinal: number,
    stagePlanDigest?: string | null,
  ) =>
    stagePlanDigest !== undefined
      ? ([
          "change-preflight",
          "rollout-stage",
          rolloutId,
          stageOrdinal,
          stagePlanDigest ?? "",
        ] as const)
      : (["change-preflight", "rollout-stage", rolloutId, stageOrdinal] as const),
};

export function getChangePreflight(
  changeId: number,
  options?: RequestOptions,
): Promise<ChangePreflightReport> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangePreflightReport>(
    `/changes/${validId}/preflight`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function runAndSaveChangePreflight(
  changeId: number,
  options?: RequestOptions,
): Promise<ChangePreflightReport> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  return apiClient<ChangePreflightReport>(`/changes/${validId}/preflight`, {
    method: "POST",
    body: JSON.stringify({}),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export function listChangePreflightHistory(
  changeId: number,
  params?: { limit?: number },
  options?: RequestOptions,
): Promise<ChangePreflightHistoryResponse> {
  const validId = assertPositiveSafeId(changeId, "changeId");
  const search = new URLSearchParams();
  if (
    params?.limit !== undefined &&
    Number.isInteger(params.limit) &&
    params.limit > 0
  ) {
    search.set("limit", String(Math.min(20, params.limit)));
  }
  const qs = search.toString();
  const path = qs
    ? `/changes/${validId}/preflight/history?${qs}`
    : `/changes/${validId}/preflight/history`;
  return apiClient<ChangePreflightHistoryResponse>(
    path,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function getRolloutStagePreflight(
  rolloutId: number,
  stageOrdinal: number,
  options?: RequestOptions,
): Promise<RolloutStagePreflightSummary> {
  const validRolloutId = assertPositiveSafeId(rolloutId, "rolloutId");
  const validStageOrdinal = assertPositiveSafeId(stageOrdinal, "stageOrdinal");
  return apiClient<RolloutStagePreflightSummary>(
    `/sql-rollouts/${validRolloutId}/stages/${validStageOrdinal}/preflight`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}
