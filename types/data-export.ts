import type { ApprovalWorkflowProgress } from "@/types/approval-workflow";
import type { PageInfo } from "@/types/resource";

export type DataExportEngine = "mysql" | "tidb" | "postgresql";

export type DataExportFormat = "csv" | "json" | "xlsx";

export type DataExportStatus =
  | "pending_approval"
  | "approved"
  | "running"
  | "ready"
  | "consumed"
  | "rejected"
  | "cancelled"
  | "revoked"
  | "expired"
  | "failed";

export interface DataExportTicket {
  id: number;
  targetResourceId: number;
  targetDisplayName: string;
  targetEnvironment: string;
  targetTier: string;
  engine: DataExportEngine;
  databaseName: string;
  schemaName?: string;
  statement?: string;
  statementSha256: string;
  statementPreview: string;
  specSha256: string;
  format: DataExportFormat;
  maxRows: number;
  maskingMode: "redact_masked";
  ttlHours: number;
  maxDownloads: number;
  reason: string;
  status: DataExportStatus;
  projectedColumns: string[];
  maskedColumns: string[];
  requesterUserId: number;
  requesterEmail?: string;
  requesterName?: string;
  reviewerUserId?: number;
  reviewerEmail?: string;
  reviewerName?: string;
  decisionNote?: string;
  approvedAt?: string;
  rejectedAt?: string;
  cancelledAt?: string;
  revokedAt?: string;
  startedAt?: string;
  completedAt?: string;
  expiresAt?: string;
  rowCount: number;
  truncated: boolean;
  artifactBytes: number;
  artifactSha256?: string;
  downloadCount: number;
  lastDownloadedAt?: string;
  errorCode?: string;
  errorMessage?: string;
  canApprove: boolean;
  canCancel: boolean;
  canRevoke: boolean;
  canDownload: boolean;
  requiresStepUpTotp: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  approvalWorkflow?: ApprovalWorkflowProgress | null;
}

export interface DataExportListResponse {
  items: DataExportTicket[];
  pagination: PageInfo;
}

export interface DataExportCreateRequest {
  targetResourceId: number;
  databaseName: string;
  schemaName?: string;
  statement: string;
  format: DataExportFormat;
  maxRows?: number;
  ttlHours?: number;
  maxDownloads?: number;
  reason: string;
}

export interface DataExportApproveRequest {
  expectedSpecSha256: string;
  note?: string;
  totpCode?: string;
  expectedStageOrder?: number;
  expectedWorkflowRound?: number;
}

export interface DataExportDecisionRequest {
  note?: string;
  expectedStageOrder?: number;
  expectedWorkflowRound?: number;
}

export interface DataExportDownloadResult {
  blob: Blob;
  filename: string;
  artifactSha256: string;
}

export interface DataExportWorkbenchDraft {
  targetResourceId: number;
  databaseName?: string;
  schemaName?: string;
  statement: string;
}
