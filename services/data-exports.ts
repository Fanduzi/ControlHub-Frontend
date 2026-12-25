import {
  apiClient,
  ApiError,
  MFA_ENROLLMENT_REQUIRED_EVENT,
  resolveApiBaseUrl,
} from "@/services/api-client";
import type {
  DataExportApproveRequest,
  DataExportCreateRequest,
  DataExportDecisionRequest,
  DataExportDownloadResult,
  DataExportListResponse,
  DataExportStatus,
  DataExportTicket,
} from "@/types/data-export";

export function listDataExports(params?: {
  status?: DataExportStatus;
  targetResourceId?: number;
  mine?: boolean;
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}): Promise<DataExportListResponse> {
  const search = new URLSearchParams();
  if (params?.status) {
    search.set("status", params.status);
  }
  if (params?.targetResourceId !== undefined && params.targetResourceId > 0) {
    search.set("targetResourceId", String(params.targetResourceId));
  }
  if (params?.mine !== undefined) {
    search.set("mine", params.mine ? "true" : "false");
  }
  if (params?.page !== undefined) {
    search.set("page", String(params.page));
  }
  if (params?.pageSize !== undefined) {
    search.set("pageSize", String(params.pageSize));
  }
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return params?.signal
    ? apiClient<DataExportListResponse>(`/data-exports${suffix}`, {
        signal: params.signal,
      })
    : apiClient<DataExportListResponse>(`/data-exports${suffix}`);
}

export function getDataExport(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<DataExportTicket> {
  return options?.signal
    ? apiClient<DataExportTicket>(`/data-exports/${id}`, {
        signal: options.signal,
      })
    : apiClient<DataExportTicket>(`/data-exports/${id}`);
}

export function createDataExport(
  request: DataExportCreateRequest,
): Promise<DataExportTicket> {
  const payload: Record<string, unknown> = {
    targetResourceId: request.targetResourceId,
    databaseName: request.databaseName,
    statement: request.statement,
    format: request.format,
    reason: request.reason,
  };
  if (request.schemaName !== undefined && request.schemaName.length > 0) {
    payload.schemaName = request.schemaName;
  }
  if (request.maxRows !== undefined) {
    payload.maxRows = request.maxRows;
  }
  if (request.ttlHours !== undefined) {
    payload.ttlHours = request.ttlHours;
  }
  if (request.maxDownloads !== undefined) {
    payload.maxDownloads = request.maxDownloads;
  }
  return apiClient<DataExportTicket>("/data-exports", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function approveDataExport(
  id: number,
  request: DataExportApproveRequest,
): Promise<DataExportTicket> {
  const payload: Record<string, unknown> = {
    expectedSpecSha256: request.expectedSpecSha256,
  };
  if (request.note && request.note.trim().length > 0) {
    payload.note = request.note.trim();
  }
  if (request.totpCode && request.totpCode.trim().length > 0) {
    payload.totpCode = request.totpCode.trim();
  }
  if (
    typeof request.expectedStageOrder === "number" &&
    Number.isInteger(request.expectedStageOrder) &&
    request.expectedStageOrder > 0
  ) {
    payload.expectedStageOrder = request.expectedStageOrder;
  }
  if (
    typeof request.expectedWorkflowRound === "number" &&
    Number.isInteger(request.expectedWorkflowRound) &&
    request.expectedWorkflowRound > 0
  ) {
    payload.expectedWorkflowRound = request.expectedWorkflowRound;
  }
  return apiClient<DataExportTicket>(`/data-exports/${id}/approve`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function rejectDataExport(
  id: number,
  request: DataExportDecisionRequest = {},
): Promise<DataExportTicket> {
  const payload: Record<string, unknown> = {};
  if (request.note && request.note.trim().length > 0) {
    payload.note = request.note.trim();
  }
  if (
    typeof request.expectedStageOrder === "number" &&
    Number.isInteger(request.expectedStageOrder) &&
    request.expectedStageOrder > 0
  ) {
    payload.expectedStageOrder = request.expectedStageOrder;
  }
  if (
    typeof request.expectedWorkflowRound === "number" &&
    Number.isInteger(request.expectedWorkflowRound) &&
    request.expectedWorkflowRound > 0
  ) {
    payload.expectedWorkflowRound = request.expectedWorkflowRound;
  }
  return apiClient<DataExportTicket>(`/data-exports/${id}/reject`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function cancelDataExport(
  id: number,
  request: DataExportDecisionRequest = {},
): Promise<DataExportTicket> {
  const payload: Record<string, unknown> = {};
  if (request.note && request.note.trim().length > 0) {
    payload.note = request.note.trim();
  }
  return apiClient<DataExportTicket>(`/data-exports/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function revokeDataExport(
  id: number,
  request: DataExportDecisionRequest = {},
): Promise<DataExportTicket> {
  const payload: Record<string, unknown> = {};
  if (request.note && request.note.trim().length > 0) {
    payload.note = request.note.trim();
  }
  return apiClient<DataExportTicket>(`/data-exports/${id}/revoke`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function downloadDataExport(
  id: number,
): Promise<DataExportDownloadResult> {
  const response = await fetch(
    `${resolveApiBaseUrl()}/data-exports/${id}/download`,
    {
      method: "GET",
      cache: "no-store",
    },
  );

  if (!response.ok) {
    let errorBody: Record<string, unknown> = {};
    try {
      errorBody = (await response.json()) as Record<string, unknown>;
    } catch {
      // non-JSON error body
    }
    const message =
      (typeof errorBody?.message === "string" && errorBody.message.length > 0
        ? errorBody.message
        : undefined) ?? `Request failed: ${response.status}`;
    const details =
      (errorBody?.details as Record<string, string> | undefined) ?? undefined;
    const code =
      typeof errorBody?.error === "string" && errorBody.error.length > 0
        ? errorBody.error
        : undefined;
    const error = new ApiError(
      response.status,
      message,
      details,
      code,
      errorBody,
    );

    if (
      response.status === 401 &&
      code !== "invalid_mfa_code" &&
      typeof window !== "undefined"
    ) {
      window.location.replace(
        new URL("/login?reason=session-expired", window.location.origin).href,
      );
    }
    if (
      response.status === 403 &&
      code === "mfa_enrollment_required" &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new CustomEvent(MFA_ENROLLMENT_REQUIRED_EVENT));
    }
    throw error;
  }

  const blob = await response.blob();
  const artifactSha256 =
    response.headers.get("X-ControlHub-Export-SHA256")?.trim() ?? "";
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filenameMatch = /filename="([^"]+)"/.exec(disposition);

  return {
    blob,
    filename: filenameMatch?.[1] ?? `controlhub-export-${id}.zip`,
    artifactSha256,
  };
}
