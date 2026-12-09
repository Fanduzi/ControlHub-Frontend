export type GovernanceWebhookPayloadFormat =
  | "controlhub"
  | "slack"
  | "feishu"
  | "dingtalk";

export interface GovernanceWebhook {
  id: number;
  name: string;
  url: string;
  hasSigningSecret: boolean;
  eventTypes: string[];
  payloadFormat?: GovernanceWebhookPayloadFormat;
  isActive: boolean;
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
}

export interface GovernanceWebhookUpdateInput {
  name?: string;
  url?: string;
  signingSecret?: string;
  eventTypes?: string[];
  payloadFormat?: GovernanceWebhookPayloadFormat;
  isActive?: boolean;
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

export interface SystemDiagnosticsSnapshot {
  readiness: ReadinessDiagnostic;
  authAuditMetrics: AuthAuditMetricsDiagnostic;
  queryEvidenceMetrics: QueryEvidenceMetricsDiagnostic;
  legacyHashCount: LegacyHashCountDiagnostic;
  fetchedAt: string;
}
