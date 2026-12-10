import { ApiError, apiClient } from "@/services/api-client";
import type {
  AuthAuditMetricsDiagnostic,
  LegacyHashCountDiagnostic,
  QueryEvidenceMetricsDiagnostic,
  ReadinessDiagnostic,
  SystemDiagnosticsSnapshot,
  WorkbookEnginesDiagnostic,
} from "@/types/webhook";

export interface AuditExportRequest {
  format: "csv" | "json";
  limit?: number;
  q?: string;
  eventTypes?: string[];
  results?: string[];
  environmentId?: number | null;
  targetResourceId?: number | null;
}

export interface AuditExportDownload {
  blob: Blob;
  filename: string;
  exportedCount: number;
  totalMatched: number;
  truncated: boolean;
}

export function fetchWorkbookEnginesDiagnostics(): Promise<WorkbookEnginesDiagnostic> {
  return apiClient<WorkbookEnginesDiagnostic>("/ops/workbook-engines");
}

export async function fetchSystemDiagnostics(): Promise<SystemDiagnosticsSnapshot> {
  const [
    readiness,
    authAuditMetrics,
    queryEvidenceMetrics,
    legacyHashCount,
    workbookEngines,
  ] = await Promise.all([
    apiClient<ReadinessDiagnostic>("/readyz").catch((err: unknown) => {
      if (err instanceof ApiError && err.status === 503) {
        return { status: "not_ready", reason: err.code } satisfies ReadinessDiagnostic;
      }
      throw err;
    }),
    apiClient<AuthAuditMetricsDiagnostic>("/ops/auth-audit-metrics"),
    apiClient<QueryEvidenceMetricsDiagnostic>("/ops/query-evidence-metrics"),
    apiClient<LegacyHashCountDiagnostic>("/admin/legacy-hash-count"),
    fetchWorkbookEnginesDiagnostics(),
  ]);

  return {
    readiness,
    authAuditMetrics,
    queryEvidenceMetrics,
    legacyHashCount,
    workbookEngines,
    fetchedAt: new Date().toISOString(),
  };
}

export async function exportAuditEvents(
  request: AuditExportRequest,
): Promise<AuditExportDownload> {
  const params = new URLSearchParams();
  params.set("format", request.format);
  if (request.limit !== undefined) {
    params.set("limit", String(request.limit));
  }
  if (request.q && request.q.trim().length > 0) {
    params.set("q", request.q.trim());
  }
  for (const ev of request.eventTypes ?? []) {
    if (ev.trim().length > 0) {
      params.append("eventType", ev.trim());
    }
  }
  for (const res of request.results ?? []) {
    if (res.trim().length > 0) {
      params.append("result", res.trim());
    }
  }
  if (request.environmentId != null && request.environmentId > 0) {
    params.set("environmentId", String(request.environmentId));
  }
  if (request.targetResourceId != null && request.targetResourceId > 0) {
    params.set("targetResourceId", String(request.targetResourceId));
  }

  const response = await fetch(
    `/api/proxy/audit-events/export?${params.toString()}`,
    {
      method: "GET",
      cache: "no-store",
    },
  );

  if (!response.ok) {
    let code = "unexpected";
    let message = `Request failed (${response.status})`;
    try {
      const parsed = (await response.json()) as {
        error?: string;
        message?: string;
      };
      if (typeof parsed.error === "string" && parsed.error.length > 0) {
        code = parsed.error;
      }
      if (typeof parsed.message === "string" && parsed.message.length > 0) {
        message = parsed.message;
      }
    } catch {
      // Keep fallback message for non-JSON errors.
    }
    throw new ApiError(response.status, message, undefined, code);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  const fallbackName = `controlhub-audit-events.${request.format}`;
  const exportedCount = Number.parseInt(
    response.headers.get("X-ControlHub-Audit-Export-Count") ?? "0",
    10,
  );
  const totalMatched = Number.parseInt(
    response.headers.get("X-ControlHub-Audit-Export-Total") ?? "0",
    10,
  );
  const truncated =
    response.headers.get("X-ControlHub-Audit-Export-Truncated") === "true";

  return {
    blob,
    filename: match?.[1] ?? fallbackName,
    exportedCount: Number.isNaN(exportedCount) ? 0 : exportedCount,
    totalMatched: Number.isNaN(totalMatched) ? 0 : totalMatched,
    truncated,
  };
}
