import type { PageInfo } from "@/types/resource";

export type ComplianceControlStatus =
  | "pass"
  | "warn"
  | "fail"
  | "insufficient_data";

export type CompliancePostureWindow = "7d" | "30d" | "90d";

export const COMPLIANCE_POSTURE_WINDOWS: readonly CompliancePostureWindow[] = [
  "7d",
  "30d",
  "90d",
] as const;

export const ALL_COMPLIANCE_ARTIFACTS = [
  "posture_summary",
  "audit_events",
  "users_and_rbac",
  "query_access_requests",
  "query_executions",
  "change_requests",
  "governance_windows",
  "runbook_executions",
  "incidents",
  "service_slos",
  "integration_inventory",
] as const;

export type ComplianceArtifact = (typeof ALL_COMPLIANCE_ARTIFACTS)[number];

export const DEFAULT_COMPLIANCE_EXPORT_MAX_ROWS = 5000;
export const MAX_COMPLIANCE_EXPORT_MAX_ROWS = 10000;
export const MAX_COMPLIANCE_EXPORT_WINDOW_DAYS = 90;

export interface ComplianceControlResult {
  id: string;
  title: string;
  frameworkRefs: string[];
  status: ComplianceControlStatus;
  summary: string;
  evidence: Record<string, unknown>;
}

export interface CompliancePostureSummary {
  passed: number;
  warned: number;
  failed: number;
  insufficientData: number;
  total: number;
}

export interface CompliancePostureResponse {
  window: CompliancePostureWindow | "custom";
  windowFrom: string;
  windowTo: string;
  generatedAt: string;
  attestationNote: string;
  summary: CompliancePostureSummary;
  controls: ComplianceControlResult[];
}

export interface ComplianceEvidencePackRequest {
  from?: string;
  to?: string;
  artifacts?: ComplianceArtifact[];
  maxRowsPerArtifact?: number;
}

export interface ComplianceEvidenceExportRecord {
  id: number;
  exportKey: string;
  exportedByUserId: number;
  windowFrom: string;
  windowTo: string;
  artifacts: string[];
  maxRowsPerArtifact: number;
  totalRows: number;
  truncated: boolean;
  archiveBytes: number;
  manifestSha256: string;
  archiveSha256: string;
  createdAt: string;
}

export interface ComplianceEvidenceExportListResponse {
  items: ComplianceEvidenceExportRecord[];
  pageInfo: PageInfo;
}

export interface ComplianceEvidencePackDownload {
  blob: Blob;
  filename: string;
  exportKey: string;
  archiveSha256: string;
  manifestSha256: string;
}
