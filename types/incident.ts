import type {
  DBDiagEngine,
  DBWorkloadObservedOp,
} from "@/types/db-diagnostics";
import type {
  DeploymentReceipt,
  PageInfo,
  TopologyEdge,
  TopologyNode,
} from "@/types/resource";
import type { TeamSummary } from "@/types/team";

export type AlertProvider = "alertmanager" | "grafana" | "cloudmonitor" | "generic";

export type AlertPriority = "P1" | "P2" | "P3" | "P4";

export type AlertIntegration = {
  id: number;
  integrationKey: string;
  name: string;
  provider: AlertProvider;
  hmacEnabled: boolean;
  externalSystem: string | null;
  allowedEnvironmentId: number | null;
  allowedOwnerId: number | null;
  defaultEnvironmentId: number | null;
  defaultTeamId: number | null;
  maxPriority: AlertPriority;
  isActive: boolean;
  intakePath: string;
  createdByUserId: number;
  updatedByUserId: number | null;
  lastIngestedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AlertIntegrationWithSecret = {
  integration: AlertIntegration;
  secret: string;
};

export type AlertIntegrationListResponse = {
  items: AlertIntegration[];
};

export type AlertIntegrationCreateRequest = {
  name: string;
  provider: AlertProvider;
  hmacEnabled?: boolean;
  externalSystem?: string | null;
  allowedEnvironmentId?: number | null;
  allowedOwnerId?: number | null;
  defaultEnvironmentId?: number | null;
  defaultTeamId?: number | null;
  maxPriority?: AlertPriority;
  isActive?: boolean;
};

export type AlertIntegrationUpdateRequest = {
  name?: string;
  hmacEnabled?: boolean;
  externalSystem?: string | null;
  allowedEnvironmentId?: number | null;
  allowedOwnerId?: number | null;
  defaultEnvironmentId?: number | null;
  defaultTeamId?: number | null;
  maxPriority?: AlertPriority;
  isActive?: boolean;
};

export type AlertSilenceKind = "silence" | "maintenance_window";

export type AlertSilenceSeverity = "critical" | "high" | "warning" | "info";

export type AlertSilence = {
  id: number;
  kind: AlertSilenceKind;
  name: string;
  reason: string;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  teamId: number | null;
  resourceId: number | null;
  severity: AlertSilenceSeverity | null;
  matchers: Record<string, string>;
  startsAt: string;
  endsAt: string;
  createdByUserId: number;
  approvedByUserId: number | null;
  expiredByUserId: number | null;
  expiredAt: string | null;
  active: boolean;
  createdAt: string;
};

export type AlertSilenceListResponse = {
  items: AlertSilence[];
};

export type AlertSilenceCreateRequest = {
  name: string;
  reason?: string;
  scopeEnvironmentId?: number | null;
  scopeOwnerId?: number | null;
  teamId?: number | null;
  resourceId?: number | null;
  severity?: AlertSilenceSeverity | null;
  matchers?: Record<string, string>;
  startsAt?: string | null;
  endsAt: string;
};

export type IncidentSeverity = "p1" | "p2" | "p3" | "p4";

export type IncidentStatus = "triggered" | "acknowledged" | "mitigated" | "resolved";

export type IncidentSource = "alert" | "manual";

export type Incident = {
  id: number;
  incidentKey: string;
  integrationId: number | null;
  title: string;
  summary: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  source: IncidentSource;
  ruleKey?: string | null;
  suppressionKind?: string | null;
  suppressedById?: number | null;
  resourceId: number | null;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  owningTeamId: number | null;
  assigneeUserId: number | null;
  correlationSnapshotVersion: number;
  postmortemSummary: string | null;
  postmortemRootCause: string | null;
  postmortemActionItems: string | null;
  postmortemUpdatedAt: string | null;
  triggeredAt: string;
  acknowledgedAt: string | null;
  mitigatedAt: string | null;
  resolvedAt: string | null;
  createdByUserId: number | null;
  acknowledgedByUserId: number | null;
  resolvedByUserId: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  environmentName?: string | null;
  environmentTier?: string | null;
  owningTeamSlug?: string | null;
  owningTeamName?: string | null;
  resourceName?: string | null;
  resourceDisplayName?: string | null;
  assigneeDisplayName?: string | null;
  assigneeEmail?: string | null;
  alertCount: number;
};

export type IncidentListParams = {
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  teamId?: number;
  environmentId?: number;
  resourceId?: number;
  q?: string;
  page?: number;
  pageSize?: number;
};

export type IncidentListResponse = {
  items: Incident[];
  pageInfo: PageInfo;
};

export type IncidentAlertStatus = "firing" | "resolved" | "suppressed";

export type IncidentAlert = {
  id: number;
  integrationId: number;
  fingerprint: string;
  ruleKey?: string | null;
  provider: AlertProvider;
  status: IncidentAlertStatus;
  severity: AlertSilenceSeverity;
  title: string;
  summary: string;
  labels: Record<string, string>;
  generatorUrl: string | null;
  runbookUrl: string | null;
  resourceId: number | null;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  owningTeamId: number | null;
  incidentId: number | null;
  suppressionKind?: string | null;
  suppressedById?: number | null;
  firedCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
};

export type IncidentTimelineEvent = {
  id: number;
  incidentId: number;
  eventType: string;
  actorUserId: number | null;
  actorLabel: string | null;
  message: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
};

export type IncidentResourceSummary = {
  id: number;
  restricted: boolean;
  name?: string;
  displayName?: string;
  resourceType?: string;
  resourceSubtype?: string;
  environmentId?: number;
  environmentName?: string;
  environmentTier?: string;
  ownerId?: number;
  ownerName?: string;
  healthStatus?: string;
  lifecycleStatus?: string;
};

export type IncidentTopologySummary = {
  rootResourceId: number;
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  truncated: boolean;
};

export type IncidentInvestigationSummary = {
  id: number;
  restricted: boolean;
  serviceId?: number;
  environmentId?: number;
  visibility?: string;
  authorLabel?: string;
  conclusion?: string;
  capturedAt?: string | null;
};

export type IncidentLink = {
  id: number;
  linkType: string;
  targetId: number;
  targetVersion: number | null;
  createdByUserId: number;
  createdAt: string;
};

export type IncidentSuggestedRunbook = {
  id: number;
  slug: string;
  name: string;
  actionKind: string;
  requiresApproval: boolean;
  publishedVersion: number;
  matchReason: string;
  ruleKey?: string | null;
  resourceType?: string | null;
};

export type IncidentDetail = {
  incident: Incident;
  alerts: IncidentAlert[];
  timeline: IncidentTimelineEvent[];
  resource: IncidentResourceSummary | null;
  owningTeam: TeamSummary | null;
  topologySummary: IncidentTopologySummary | null;
  deploymentReceipts: DeploymentReceipt[];
  linkedInvestigation: IncidentInvestigationSummary | null;
  linkedInvestigations: IncidentInvestigationSummary[];
  links: IncidentLink[];
  suggestedRunbooks?: IncidentSuggestedRunbook[];
};

export type CreateIncidentRequest = {
  title: string;
  summary?: string;
  severity: IncidentSeverity;
  resourceId?: number | null;
  environmentId?: number | null;
  owningTeamId?: number | null;
  assigneeUserId?: number | null;
};

export type IncidentTransitionRequest = {
  note?: string;
};

export type IncidentNoteRequest = {
  message: string;
};

export type IncidentPostmortemRequest = {
  summary?: string;
  rootCause?: string;
  actionItems?: string;
};

export type IncidentLinkInvestigationRequest = {
  investigationRunId: number;
};

export type PostmortemDraftStatus = "draft" | "promoted";

export type PostmortemDraft = {
  id: number;
  incidentId: number;
  ownerUserId: number;
  summary: string;
  rootCause: string;
  actionItems: string;
  evidence?: unknown;
  actorMachinePrincipalId: number | null;
  status: PostmortemDraftStatus;
  promotedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PostmortemDraftUpsertRequest = {
  summary?: string;
  rootCause?: string;
  actionItems?: string;
  evidence?: unknown;
};

export type PostmortemDraftPromoteResponse = {
  incident: Incident;
  draft: PostmortemDraft;
};

export type PostmortemDraftPrefillPayload = {
  summary: string;
  rootCause: string;
  actionItems: string;
  evidence?: unknown;
};

// ============================================================================
// v1.21.0 — Alert Auto-Forensics Black Box & Deterministic RCA
// ============================================================================

export type IncidentForensicsTriggerSource =
  | "alert_created"
  | "alert_escalated"
  | "db_diag_auto_incident"
  | "manual";

export type IncidentForensicsCaptureStatus =
  | "succeeded"
  | "partial"
  | "timeout"
  | "unconfigured"
  | "permission_denied"
  | "unreachable"
  | "unsupported"
  | "drift";

export type IncidentForensicsRCASeverity = "critical" | "warning" | "info";

export type IncidentForensicsRCACode =
  | "lock_blocking_chain"
  | "write_storm_replication_lag"
  | "table_write_storm"
  | "long_running_transaction"
  | "deadlock_burst"
  | "pg_xid_or_slot_pressure"
  | "correlated_recent_change"
  | "connection_saturation"
  | "telemetry_incomplete";

export type IncidentForensicsEvidenceItem = {
  label: string;
  value: string;
};

export type IncidentForensicsEngine = DBDiagEngine | "unknown";

export type IncidentForensicsRCAConclusion = {
  code: IncidentForensicsRCACode;
  severity: IncidentForensicsRCASeverity;
  confidence: number;
  title: string;
  summary: string;
  evidence: IncidentForensicsEvidenceItem[];
  recommendedAction: string;
  diagnosticsPath: string;
};

export type IncidentForensicsSessionState = {
  state: string;
  count: number;
};

export type IncidentForensicsRootBlocker = {
  sessionId: string;
  command: string;
  state: string;
  durationSec: number;
  blockedCount: number;
  sqlDigestText: string | null;
};

export type IncidentForensicsLongTransaction = {
  trxId: string;
  sessionId: string;
  ageSec: number;
  state: string;
  sqlDigestText: string | null;
};

export type IncidentForensicsReplication = {
  role: string;
  status: string;
  maxLagMs: number | null;
  pgInactiveSlotCount: number | null;
  pgMaxXidFreezeRatioPct: number | null;
};

export type IncidentForensicsWriteStormTable = {
  tableKey: string;
  databaseName: string;
  tableName: string;
  dominantOp: DBWorkloadObservedOp;
  rowsAffected: number;
  writeSharePct: number;
  surgeRatio: number | null;
};

export type IncidentForensicsCorrelatedChange = {
  kind: string;
  id: number;
  key: string;
  title: string;
  status: string;
  occurredAt: string;
  href: string;
};

export type IncidentForensicsSnapshotPayload = {
  overviewStatus: string;
  activeSessions: number | null;
  blockedSessions: number | null;
  maxLockWaitMs: number | null;
  maxTrxAgeSec: number | null;
  replicationLagMs: number | null;
  deadlockDelta: number | null;
  sessionStates: IncidentForensicsSessionState[];
  rootBlockers: IncidentForensicsRootBlocker[];
  longTransactions: IncidentForensicsLongTransaction[];
  replication: IncidentForensicsReplication;
  writeStormTables: IncidentForensicsWriteStormTable[];
  correlatedChanges: IncidentForensicsCorrelatedChange[];
  cooldownReused: boolean;
};

export type IncidentForensicsSnapshot = {
  id: number;
  incidentId: number;
  alertId: number | null;
  resourceId: number | null;
  targetGeneration: number | null;
  engine: IncidentForensicsEngine;
  triggerSource: IncidentForensicsTriggerSource;
  captureStatus: IncidentForensicsCaptureStatus;
  capturedAt: string;
  captureDurationMs: number;
  summaryHeadline: string;
  primaryRootCauseCode: IncidentForensicsRCACode | null;
  primaryConfidence: number;
  errorCode: string | null;
  errorSummary: string | null;
  createdByUserId: number | null;
  rcaConclusions: IncidentForensicsRCAConclusion[];
  snapshot: IncidentForensicsSnapshotPayload;
};

export type IncidentForensicsSummary = {
  id: number;
  triggerSource: IncidentForensicsTriggerSource;
  captureStatus: IncidentForensicsCaptureStatus;
  capturedAt: string;
  captureDurationMs: number;
  summaryHeadline: string;
  primaryRootCauseCode: IncidentForensicsRCACode | null;
  primaryConfidence: number;
};

export type IncidentForensicsResponse = {
  incidentId: number;
  resourceId: number | null;
  resourceName: string | null;
  resourceType: string | null;
  resourceRestricted: boolean;
  wholeInstanceRedacted: boolean;
  canManualCapture: boolean;
  cooldownRemainingSec: number;
  latest: IncidentForensicsSnapshot | null;
  history: IncidentForensicsSummary[];
};

export type IncidentForensicsCaptureResponse = {
  snapshot: IncidentForensicsSnapshot;
  reusedExisting: boolean;
  cooldownRemainingSec: number;
};
