import {
  apiClient,
  ApiError,
  MFA_ENROLLMENT_REQUIRED_EVENT,
  resolveApiBaseUrl,
} from "@/services/api-client";
import type {
  ComplianceEvidenceExportListResponse,
  ComplianceEvidencePackDownload,
  ComplianceEvidencePackRequest,
  CompliancePostureResponse,
  CompliancePostureWindow,
} from "@/types/compliance";

export function getCompliancePosture(params?: {
  window?: CompliancePostureWindow;
  signal?: AbortSignal;
}): Promise<CompliancePostureResponse> {
  const query = params?.window
    ? `?window=${encodeURIComponent(params.window)}`
    : "";
  return params?.signal
    ? apiClient<CompliancePostureResponse>(`/admin/compliance/posture${query}`, {
        signal: params.signal,
      })
    : apiClient<CompliancePostureResponse>(`/admin/compliance/posture${query}`);
}

export function listComplianceEvidencePacks(params?: {
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}): Promise<ComplianceEvidenceExportListResponse> {
  const search = new URLSearchParams();
  if (params?.page !== undefined) {
    search.set("page", String(params.page));
  }
  if (params?.pageSize !== undefined) {
    search.set("pageSize", String(params.pageSize));
  }
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return params?.signal
    ? apiClient<ComplianceEvidenceExportListResponse>(
        `/admin/compliance/evidence-packs${suffix}`,
        { signal: params.signal },
      )
    : apiClient<ComplianceEvidenceExportListResponse>(
        `/admin/compliance/evidence-packs${suffix}`,
      );
}

export async function exportComplianceEvidencePack(
  request: ComplianceEvidencePackRequest = {},
): Promise<ComplianceEvidencePackDownload> {
  const body: Record<string, unknown> = {};
  if (request.from && request.from.trim().length > 0) {
    body.from = request.from.trim();
  }
  if (request.to && request.to.trim().length > 0) {
    body.to = request.to.trim();
  }
  if (request.artifacts && request.artifacts.length > 0) {
    body.artifacts = request.artifacts;
  }
  if (request.maxRowsPerArtifact !== undefined) {
    body.maxRowsPerArtifact = request.maxRowsPerArtifact;
  }

  const response = await fetch(
    `${resolveApiBaseUrl()}/admin/compliance/evidence-packs`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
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

    if (response.status === 401 && typeof window !== "undefined") {
      window.sessionStorage.removeItem("controlhub.token");
      window.sessionStorage.removeItem("controlhub.role");
      document.cookie = "controlhub.token=; path=/; max-age=0";
      document.cookie = "controlhub.role=; path=/; max-age=0";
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
  const exportKey =
    response.headers.get("X-ControlHub-Evidence-Export-Key")?.trim() ?? "";
  const archiveSha256 =
    response.headers.get("X-ControlHub-Evidence-Archive-SHA256")?.trim() ?? "";
  const manifestSha256 =
    response.headers.get("X-ControlHub-Evidence-Manifest-SHA256")?.trim() ?? "";
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filenameMatch = /filename="([^"]+)"/.exec(disposition);
  const fallbackName = exportKey
    ? `controlhub-compliance-${exportKey}.zip`
    : "controlhub-compliance-evidence-pack.zip";

  return {
    blob,
    filename: filenameMatch?.[1] ?? fallbackName,
    exportKey,
    archiveSha256,
    manifestSha256,
  };
}
