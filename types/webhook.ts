export interface GovernanceWebhook {
  id: number;
  name: string;
  url: string;
  hasSigningSecret: boolean;
  eventTypes: string[];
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
}

export interface GovernanceWebhookCreateInput {
  name: string;
  url: string;
  signingSecret: string;
  eventTypes: string[];
  isActive?: boolean;
}

export interface GovernanceWebhookUpdateInput {
  name?: string;
  url?: string;
  signingSecret?: string;
  eventTypes?: string[];
  isActive?: boolean;
}

export interface GovernanceWebhookTestResult {
  delivered: boolean;
  httpStatus: number | null;
  latencyMs: number;
  errorCode?: string;
  deliveryId: string;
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
