export type GovernanceWebhookPayloadFormat =
  | "controlhub"
  | "slack"
  | "feishu"
  | "dingtalk"
  | "wecom";

export const GOVERNANCE_WEBHOOK_EVENTS = [
  "query_access_request.submitted",
  "query_access_request.approved",
  "query_access_request.rejected",
  "query_access_request.revoked",
  "query_execution.killed",
  "data_export.submitted",
  "user.created",
  "user.updated",
  "user.sessions_revoked",
  "credential.rotated",
  "security_policy.updated",
  "team.membership_changed",
  "workbook_engine.updated",
  "incident.triggered",
  "incident.acknowledged",
  "incident.mitigated",
  "incident.resolved",
  "incident.escalated",
  "change.submitted",
  "change.approved",
  "change.started",
  "change.completed",
  "change.freeze_override",
  "runbook.approval_requested",
  "runbook.executed",
  "governance_window.created",
  "governance_window.cancelled",
  "expiry.warning",
  "expiry.critical",
  "db.remediation.executed",
  "db.health_digest",
  "gitops.sql_pr.ingested",
] as const;

export type GovernanceWebhookEventType =
  (typeof GOVERNANCE_WEBHOOK_EVENTS)[number];

export const IM_INTERACTIVE_APPROVAL_WEBHOOK_EVENTS = [
  "change.submitted",
  "query_access_request.submitted",
  "query_access.requested",
  "data_export.submitted",
  "runbook.approval_requested",
] as const;

export const DIGEST_WEBHOOK_EVENTS = ["db.health_digest"] as const;

export interface GovernanceWebhook {
  id: number;
  name: string;
  url: string;
  hasSigningSecret: boolean;
  eventTypes: string[];
  payloadFormat?: GovernanceWebhookPayloadFormat;
  isActive: boolean;
  teamId?: number | null;
  createdByUserId: number;
  createdAt: string;
  updatedAt: string;
  lastDeliveryAt: string | null;
  lastDeliveryStatus: string | null;
  lastDeliveryCode: number | null;
}

export interface GovernanceWebhookListResponse {
  items: GovernanceWebhook[];
  supportedEvents: string[];
  supportedPayloadFormats?: GovernanceWebhookPayloadFormat[];
}

export interface GovernanceWebhookCreateInput {
  name: string;
  url: string;
  signingSecret: string;
  eventTypes: string[];
  payloadFormat?: GovernanceWebhookPayloadFormat;
  isActive?: boolean;
  teamId?: number | null;
}

export interface GovernanceWebhookUpdateInput {
  name?: string;
  url?: string;
  signingSecret?: string;
  eventTypes?: string[];
  payloadFormat?: GovernanceWebhookPayloadFormat;
  isActive?: boolean;
  teamId?: number | null;
}

export interface GovernanceWebhookTestResult {
  delivered: boolean;
  httpStatus: number | null;
  latencyMs: number;
  errorCode?: string;
  deliveryId: string;
}

export interface GovernanceWebhookDelivery {
  id: number;
  webhookId: number;
  deliveryUuid: string;
  eventType: string;
  payloadFormat: GovernanceWebhookPayloadFormat;
  status: "succeeded" | "failed";
  httpStatus: number | null;
  attempts: number;
  errorSummary: string;
  payloadJson: string;
  replayedFromId: number | null;
  createdAt: string;
  completedAt: string;
}

export interface GovernanceWebhookDeliveryListResponse {
  items: GovernanceWebhookDelivery[];
}

export interface ReadinessDiagnostic {
  status: string;
  reason?: string;
  schemaVersion?: number;
  expectedSchemaVersion?: number;
}

export interface AuthAuditMetricsDiagnostic {
  authAuditPersistenceFailures: number;
  authAuditSuppressedRejections: number;
}

export interface QueryEvidenceMetricsDiagnostic {
  queryEvidencePersistenceFailures: number;
}

export interface LegacyHashCountDiagnostic {
  count: number;
}

export type WorkbookEngineName = "redis" | "mongodb" | "clickhouse";
export type WorkbookEngineMode = "disabled" | "single" | "multi";

export interface WorkbookEngineTargetSummary {
  targetId: number;
  environment: string;
  credentialRef: string;
  capabilities: string[];
}

export interface WorkbookEngineDiagnostic {
  engine: WorkbookEngineName;
  mode: WorkbookEngineMode;
  invalidFileCount: number;
  configuredTargets: WorkbookEngineTargetSummary[];
}

export interface WorkbookEnginesDiagnostic {
  engines: WorkbookEngineDiagnostic[];
}

export interface SystemDiagnosticsSnapshot {
  readiness: ReadinessDiagnostic;
  authAuditMetrics: AuthAuditMetricsDiagnostic;
  queryEvidenceMetrics: QueryEvidenceMetricsDiagnostic;
  legacyHashCount: LegacyHashCountDiagnostic;
  workbookEngines?: WorkbookEnginesDiagnostic;
  fetchedAt: string;
}
