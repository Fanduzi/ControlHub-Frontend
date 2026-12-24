import type { PageInfo } from "@/types/resource";

export type DBDiagEngine = "mysql" | "tidb" | "postgresql";

export const DB_DIAG_ENGINES: readonly DBDiagEngine[] = [
  "mysql",
  "tidb",
  "postgresql",
];

export function isSupportedDBDiagEngine(
  value: string | null | undefined,
): value is DBDiagEngine {
  return value === "mysql" || value === "tidb" || value === "postgresql";
}

export function isPostgresDiagEngine(
  value: string | null | undefined,
): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "postgresql" || normalized === "postgres";
}

export type PGMaintenanceSeverity = "healthy" | "warning" | "critical";
export type PGMaintenanceRecommendedAction =
  | ""
  | "vacuum_analyze"
  | "review_index";

export interface PGMaintenanceAdvisorSummary {
  tablesAnalyzed: number;
  bloatWarningCount: number;
  bloatCriticalCount: number;
  unusedIndexCount: number;
  unusedIndexReclaimableBytes: number;
  seqScanHotspotCount: number;
}

export interface PGTableMaintenanceItem {
  schemaName: string;
  tableName: string;
  liveTuples: number;
  deadTuples: number;
  deadTupleRatioPct: number;
  tableSizeBytes: number;
  seqScan: number;
  idxScan: number;
  lastVacuumAt: string | null;
  lastAutovacuumAt: string | null;
  lastAnalyzeAt: string | null;
  severity: PGMaintenanceSeverity;
  recommendedAction: PGMaintenanceRecommendedAction;
  suggestedSql: string;
  hasPrimaryOrUniqueKey?: boolean;
  repackEligible?: boolean;
  repackTarget?: string;
}

export interface PGFreezeAgeTableItem {
  schemaName: string;
  tableName: string;
  xidAge: number;
  mxidAge: number;
  tableSizeBytes: number;
  suggestedSql: string;
}

export interface PGXIDHealthSummary {
  xidAge: number;
  xidWraparoundPct: number;
  xidFreezeMaxAge: number;
  mxidAge: number;
  mxidWraparoundPct: number;
  mxidFreezeMaxAge: number;
  status: string;
  topFreezeAgeTables: PGFreezeAgeTableItem[];
}

export interface PGIdleInTxSessionItem {
  pid: number;
  backendStart: string;
  dbName?: string;
  usename: string;
  applicationName: string;
  state: string;
  xactDurationSec: number;
  idleDurationSec: number;
  holdingBackendXmin: boolean;
  queryPreview?: string;
  observationHandle?: string | null;
}

export interface PGIdleInTxSummary {
  idleInTxCount: number;
  maxIdleInTxSec: number;
  oldestXminAgeSec: number;
  status: string;
  sessions: PGIdleInTxSessionItem[];
}

export interface PGUnusedIndexItem {
  schemaName: string;
  tableName: string;
  indexName: string;
  indexSizeBytes: number;
  idxScan: number;
  isUnique: boolean;
  isPrimary: boolean;
  suggestedSql: string;
}

export interface PGSeqScanHotspotItem {
  schemaName: string;
  tableName: string;
  liveTuples: number;
  seqScan: number;
  idxScan: number;
  seqScanPct: number;
  tableSizeBytes: number;
  guidance: string;
}

export interface PGMaintenanceAdvisorResponse {
  databaseId: number;
  databaseName: string;
  catalogDatabase?: string;
  engine: string;
  collectedAt: string;
  detailRedactedByScope: boolean;
  summary: PGMaintenanceAdvisorSummary;
  tables: PGTableMaintenanceItem[];
  unusedIndexes: PGUnusedIndexItem[];
  seqScanHotspots: PGSeqScanHotspotItem[];
  xidHealth?: PGXIDHealthSummary;
  idleInTxSummary?: PGIdleInTxSummary;
}

export type DBDiagCredentialKind = "diagnostic_ro" | "remediation_kill";

export const DB_DIAG_CREDENTIAL_KINDS: readonly DBDiagCredentialKind[] = [
  "diagnostic_ro",
  "remediation_kill",
];

export type DBDiagCapabilityStatus =
  | "available"
  | "denied"
  | "unsupported"
  | "disabled"
  | "unknown";

export type DBDiagExternalStatus =
  | "available"
  | "unconfigured"
  | "not_found"
  | "ambiguous"
  | "denied"
  | "unreachable"
  | "unsupported"
  | "disabled"
  | "unknown";

export type DBDiagHealthStatus =
  | "healthy"
  | "warning"
  | "critical"
  | "unreachable";

export type DBDiagCapabilities = {
  sessions: DBDiagCapabilityStatus;
  locks: DBDiagCapabilityStatus;
  replication: DBDiagCapabilityStatus;
  deadlocks: DBDiagCapabilityStatus;
  slowDigests: DBDiagCapabilityStatus;
  galera: DBDiagCapabilityStatus;
  slots?: DBDiagCapabilityStatus;
  bloat?: DBDiagCapabilityStatus;
  ddlJobs?: DBDiagCapabilityStatus;
  ticdc?: DBDiagExternalStatus;
  binlogBackup?: DBDiagExternalStatus;
  globalKill?: boolean;
};

export type DBDiagCredential = {
  id: number;
  name: string;
  engine: DBDiagEngine;
  credentialKind: DBDiagCredentialKind;
  keyId: string;
  lastTestedAt: string | null;
  lastTestFlavor: string | null;
  lastTestVersion: string | null;
  lastCapabilities: DBDiagCapabilities | null;
  version: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  rotatedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type DBDiagCredentialListResponse = {
  items: DBDiagCredential[];
};

export type DBDiagCredentialCreateRequest = {
  name: string;
  engine: DBDiagEngine;
  credentialKind: DBDiagCredentialKind;
  dsn: string;
};

export type DBDiagCredentialUpdateRequest = {
  name?: string;
  dsn?: string;
  expectedVersion?: number;
};

export type DBDiagCredentialTestResult = {
  credentialId: number;
  reachable: boolean;
  flavor: string;
  version: string;
  galeraActive: boolean;
  capabilities: DBDiagCapabilities;
  overprivileged: boolean;
  warnings: string[];
  testedAt: string;
  errorCode: string | null;
  errorSummary: string | null;
};

export type DBDiagThresholds = {
  lockWaitWarningMs: number;
  lockWaitCriticalMs: number;
  trxAgeWarningSec: number;
  trxAgeCriticalSec: number;
  replicationLagWarningMs: number;
  replicationLagCriticalMs: number;
  blockedSessionsWarning: number;
  blockedSessionsCritical: number;
  deadlockDeltaWarning: number;
  deadlockDeltaCritical: number;
};

export const DEFAULT_DB_DIAG_THRESHOLDS: DBDiagThresholds = {
  lockWaitWarningMs: 5000,
  lockWaitCriticalMs: 30000,
  trxAgeWarningSec: 60,
  trxAgeCriticalSec: 300,
  replicationLagWarningMs: 5000,
  replicationLagCriticalMs: 30000,
  blockedSessionsWarning: 1,
  blockedSessionsCritical: 5,
  deadlockDeltaWarning: 1,
  deadlockDeltaCritical: 10,
};

export type DBDiagTiCDCConfig = {
  baseUrl: string;
  changefeedId?: string;
  namespace?: string;
};

export type DBDiagBinlogServerConfig = {
  baseUrl: string;
  lookupHost?: string;
  lookupPort?: number;
  taskId?: string;
};

export type DBDiagTarget = {
  id: number;
  resourceId: number;
  resourceName: string;
  environmentId: number;
  environmentName: string;
  environmentTier: string;
  targetGeneration: number;
  engine: DBDiagEngine;
  boundHost: string;
  boundPort: number;
  diagCredentialId: number;
  diagCredentialName: string;
  remediationCredentialId: number | null;
  remediationCredentialName: string | null;
  monitoredReplicaResourceIds: number[];
  ticdcConfig?: DBDiagTiCDCConfig;
  binlogServerConfig?: DBDiagBinlogServerConfig;
  thresholds: DBDiagThresholds;
  autoIncidentEnabled: boolean;
  enabled: boolean;
  version: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type DBDiagTargetListResponse = {
  items: DBDiagTarget[];
};

export type DBDiagTargetCreateRequest = {
  resourceId: number;
  engine: DBDiagEngine;
  diagCredentialId: number;
  remediationCredentialId?: number;
  monitoredReplicaResourceIds?: number[];
  ticdcConfig?: DBDiagTiCDCConfig;
  binlogServerConfig?: DBDiagBinlogServerConfig;
  thresholds?: DBDiagThresholds;
  autoIncidentEnabled?: boolean;
  enabled?: boolean;
};

export type DBDiagTargetUpdateRequest = {
  diagCredentialId?: number;
  remediationCredentialId?: number;
  clearRemediationCredential?: boolean;
  monitoredReplicaResourceIds?: number[];
  ticdcConfig?: DBDiagTiCDCConfig | null;
  binlogServerConfig?: DBDiagBinlogServerConfig | null;
  thresholds?: DBDiagThresholds;
  autoIncidentEnabled?: boolean;
  enabled?: boolean;
  rebindEndpoint?: boolean;
  expectedVersion?: number;
};

export type DBDiagSessionItem = {
  /** Opaque string session/PID/TiDB 64-bit ID. Never convert via Number(...). */
  sessionId: string;
  threadId: number | null;
  dbUser: string;
  host: string;
  dbName: string;
  command: string;
  state: string;
  timeSec: number;
  trxId: string | null;
  trxAgeSec: number | null;
  rowsLocked: number | null;
  rowsModified: number | null;
  lockType: string | null;
  lockMode: string | null;
  lockStatus: string | null;
  objectSchema: string | null;
  objectName: string | null;
  indexName: string | null;
  blockingSessionId: string | null;
  blockingInstance?: string | null;
  isRootBlocker: boolean;
  blockedCount: number;
  waitAgeMs: number | null;
  actionable: boolean;
  observationHandle?: string | null;
  datid?: number;
  usesysid?: number;
  applicationName?: string;
  waitEventType?: string;
  waitEvent?: string;
  backendType?: string;
  backendStart?: string;
  xactStart?: string;
  queryStart?: string;
  blockingPids?: string[];
  instance?: string;
};

export type DBDiagLockWaitEdge = {
  waiterSessionId: string;
  blockerSessionId: string;
  waiterInstance?: string | null;
  blockerInstance?: string | null;
  lockType: string | null;
  lockMode: string | null;
  objectSchema: string | null;
  objectName: string | null;
  indexName: string | null;
  waitAgeMs: number | null;
};

export type DBDiagMetadataLockItem = {
  sessionId: string;
  objectType: string;
  objectSchema: string;
  objectName: string;
  lockType: string;
  lockDuration: string;
  lockStatus: string;
};

export type DBDiagLockSummary = {
  status: DBDiagCapabilityStatus;
  activeSessions: number | null;
  blockedSessions: number | null;
  rootBlockerCount: number | null;
  maxLockWaitMs: number | null;
  maxTrxAgeSec: number | null;
  partialTree: boolean;
  sessions: DBDiagSessionItem[];
  blockingWaits: DBDiagLockWaitEdge[];
  metadataLockWaits: DBDiagMetadataLockItem[];
  pgIdleInTx?: PGIdleInTxSummary;
};

export type DBDiagReplicaChannel = {
  channelName: string;
  sourceHost: string;
  sourcePort: number | null;
  ioRunning: "yes" | "no" | "connecting" | "unknown";
  sqlRunning: "yes" | "no" | "unknown";
  lagMs: number | null;
  lastIoErrno: number;
  lastSqlErrno: number;
  state: "healthy" | "lagging" | "stopped" | "error" | "unknown";
};

export type DBDiagGroupReplicationMember = {
  memberHost: string;
  memberPort: number;
  memberRole: string;
  memberState: string;
  txInQueue: number | null;
  txRemoteApplied: number | null;
};

export type DBDiagGaleraStatus = {
  active: boolean;
  clusterSize: number | null;
  localStateComment: string;
  flowControlPaused: number | null;
  localRecvQueue: number | null;
  localSendQueue: number | null;
};

export type DBDiagPGReplicaItem = {
  applicationName: string;
  state: string;
  syncState: string;
  syncPriority: number;
  replayLagBytes: number | null;
  writeLagMs: number | null;
  flushLagMs: number | null;
  replayLagMs: number | null;
  caughtUpIdle: boolean;
};

export type DBDiagPGWalReceiver = {
  status: string;
  senderHost: string;
  senderPort: number | null;
  receiveLagBytes: number | null;
  replayLagBytes: number | null;
  lastXactReplayAt: string | null;
  replayAgeMs: number | null;
  caughtUpIdle: boolean;
};

export type DBDiagPGSlotItem = {
  slotName: string;
  slotType: string;
  active: boolean;
  walStatus: string;
  retainedWalBytes: number | null;
};

export type DBDiagTiCDCChangefeed = {
  changefeedId: string;
  namespace: string;
  state: string;
  checkpointTso?: string;
  checkpointPhysicalAt: string | null;
  lagMs: number | null;
  clockSkewDetected: boolean;
};

export type DBDiagTiCDCSummary = {
  status: DBDiagExternalStatus;
  maxLagMs: number | null;
  totalChangefeeds?: number;
  failedOrStoppedCount?: number;
  warningCount?: number;
  clockSkewCount?: number;
  truncated?: boolean;
  changefeeds: DBDiagTiCDCChangefeed[];
};

export type DBDiagReplicationRole =
  | "standalone"
  | "replica"
  | "primary"
  | "standby"
  | "cluster"
  | "group_replication"
  | "galera"
  | "unknown";

export type DBDiagReplicationSummary = {
  status: DBDiagCapabilityStatus;
  role: DBDiagReplicationRole;
  maxLagMs: number | null;
  channels: DBDiagReplicaChannel[];
  groupMembers: DBDiagGroupReplicationMember[];
  galera: DBDiagGaleraStatus | null;
  pgReplicas?: DBDiagPGReplicaItem[];
  pgWalReceiver?: DBDiagPGWalReceiver;
  pgSlots?: DBDiagPGSlotItem[];
  pgInactiveSlotCount?: number;
  pgCriticalInactiveSlotCount?: number;
  pgMaxSlotRetainedBytes?: number;
  ticdc?: DBDiagTiCDCSummary;
};

export type DBDiagDeadlockEvent = {
  instance: string;
  deadlockId: number;
  occurTime: string | null;
  tryLockTrxId: string;
  trxHoldingLock: string;
  currentSqlDigest: string;
  edgeCount: number;
};

export type DBDiagDeadlocksSummary = {
  status: DBDiagCapabilityStatus;
  totalCount: number | null;
  delta: number | null;
  metricEnabled: boolean;
  observationMode?: "cumulative_delta" | "bounded_events";
  statsResetAt?: string;
  observedEvents?: DBDiagDeadlockEvent[];
};

export type DBDiagSlowDigestItem = {
  schemaName: string;
  digest: string;
  digestText: string | null;
  textUnavailable: boolean;
  countStar: number;
  totalLatencyMs: number;
  avgLatencyMs: number;
  maxLatencyMs: number;
  rowsExamined: number;
  rowsSent: number;
  createdTmpDiskTables: number;
  fullScanCount: number;
  sharedBlksRead?: number;
  sharedBlksHit?: number;
  copTaskCount?: number;
  avgProcessedKeys?: number;
  scope?: string;
};

export type DBDiagSlowDigestsSummary = {
  status: DBDiagCapabilityStatus;
  items: DBDiagSlowDigestItem[];
};

export type DBDiagPGTableBloatItem = {
  schemaName: string;
  tableName: string;
  deadTuples: number;
  liveTuples: number;
  deadRatioPct: number;
  lastAutovacuum: string | null;
  lastVacuum: string | null;
};

export type DBDiagPGDatabaseXIDItem = {
  datname: string;
  xidAge: number;
  autovacuumFreezeMaxAge: number;
  xidFreezeRatioPct: number;
  xidWraparoundPct: number;
  mxidAge?: number;
  mxidFreezeMaxAge?: number;
  mxidFreezeRatioPct?: number;
  mxidWraparoundPct?: number;
};

export type DBDiagPGBloatXIDSummary = {
  status: DBDiagCapabilityStatus;
  deadTuplesEstimated: boolean;
  topDeadTupleTables: DBDiagPGTableBloatItem[];
  databases: DBDiagPGDatabaseXIDItem[];
  maxXidFreezeRatioPct: number | null;
  maxXidWraparoundPct: number | null;
  mxidAge?: number | null;
  mxidWraparoundPct?: number | null;
  mxidFreezeMaxAge?: number | null;
  mxidStatus?: string;
  topFreezeAgeTables?: PGFreezeAgeTableItem[];
};

export type DBDiagTiDBDDLJobItem = {
  jobId: number;
  dbName: string;
  tableName: string;
  jobType: string;
  schemaState: string;
  state: string;
  rowCount: number;
  startTime: string | null;
  endTime: string | null;
};

export type DBDiagTiDBDDLJobs = {
  status: DBDiagCapabilityStatus;
  items: DBDiagTiDBDDLJobItem[];
};

export type DBDiagBinlogBackup = {
  status: DBDiagExternalStatus;
  taskId?: string;
  taskState?: string;
  replicationStatus?: string;
  workerId?: string;
  matchedTaskCount?: number;
  lagSeconds: number | null;
  lastEventAt: string | null;
  windowStartAt: string | null;
  windowEndAt: string | null;
  windowContinuous?: boolean;
  windowBreakCount?: number;
  openFindingsCount: number;
  criticalFindingsCount: number;
  uploadFailureCount: number;
};

export type DBDiagOverviewResponse = {
  resourceId: number;
  resourceName: string;
  targetGeneration: number;
  engine: DBDiagEngine;
  serverFlavor: string;
  serverVersion: string;
  status: DBDiagHealthStatus;
  capturedAt: string;
  detailRedactedByScope: boolean;
  capabilities: DBDiagCapabilities;
  locks: DBDiagLockSummary;
  replication: DBDiagReplicationSummary;
  deadlocks: DBDiagDeadlocksSummary;
  slowDigests: DBDiagSlowDigestsSummary;
  pgBloatAndXid?: DBDiagPGBloatXIDSummary;
  tidbDdlJobs?: DBDiagTiDBDDLJobs;
  binlogBackup?: DBDiagBinlogBackup;
  remediationAvailable: boolean;
  remediationHandlesPartial?: boolean;
  errorCode: string | null;
  errorSummary: string | null;
};

export type DBDiagSnapshotRecord = {
  id: number;
  resourceId: number;
  targetGeneration: number;
  engine: DBDiagEngine;
  serverFlavor: string;
  capturedAt: string;
  status: DBDiagHealthStatus;
  activeSessions: number | null;
  blockedSessions: number | null;
  maxLockWaitMs: number | null;
  maxTrxAgeSec: number | null;
  replicationLagMs: number | null;
  deadlockDelta: number | null;
  pgXidFreezeRatioPct: number | null;
  pgInactiveSlotCount: number | null;
  summaryJson: Record<string, unknown>;
  errorCode: string | null;
};

export type DBDiagHistoryQuery = {
  page?: number;
  pageSize?: number;
};

export type DBDiagHistoryResponse = {
  resourceId: number;
  targetGeneration: number;
  items: DBDiagSnapshotRecord[];
  pageInfo: PageInfo;
};

export type DBRemediationActionKind =
  | "mysql_kill_query"
  | "mysql_kill_connection"
  | "tidb_kill_query"
  | "tidb_kill_connection"
  | "pg_cancel_backend"
  | "pg_terminate_backend";

export type DBRemediationStatus =
  | "intent_committed"
  | "rejected_stale"
  | "delivered"
  | "observed_ended"
  | "not_found"
  | "failed"
  | "unknown";

export type DBRemediationCreateRequest = {
  actionKind: DBRemediationActionKind;
  observationHandle: string;
  reason: string;
  idempotencyKey: string;
  totpCode?: string;
  linkedIncidentId?: number;
};

export type DBRemediationAction = {
  id: number;
  actionKey: string;
  idempotencyKey: string;
  resourceId: number;
  targetGeneration: number;
  engine: DBDiagEngine;
  actionKind: DBRemediationActionKind;
  targetSessionRef: string;
  fingerprintJson: Record<string, unknown>;
  reason: string;
  actorUserId: number;
  stepUpProofRef: string;
  status: DBRemediationStatus;
  outcomeCode: string | null;
  outcomeSummary: string;
  linkedIncidentId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type DBRemediationListQuery = {
  page?: number;
  pageSize?: number;
};

export type DBRemediationListResponse = {
  resourceId: number;
  targetGeneration: number;
  detailRedactedByScope?: boolean;
  items: DBRemediationAction[];
  pageInfo: PageInfo;
};

export function getRemediationActionsForEngine(engine: DBDiagEngine): {
  soft: DBRemediationActionKind;
  hard: DBRemediationActionKind;
} {
  switch (engine) {
    case "postgresql":
      return {
        soft: "pg_cancel_backend",
        hard: "pg_terminate_backend",
      };
    case "tidb":
      return {
        soft: "tidb_kill_query",
        hard: "tidb_kill_connection",
      };
    case "mysql":
    default:
      return {
        soft: "mysql_kill_query",
        hard: "mysql_kill_connection",
      };
  }
}

export function isHardTerminationAction(
  kind: DBRemediationActionKind,
): boolean {
  return (
    kind === "mysql_kill_connection" ||
    kind === "tidb_kill_connection" ||
    kind === "pg_terminate_backend"
  );
}

// ============================================================================
// v1.21.0 — Cross-Engine Table Workload & Write-Storm / Lag Attribution
// ============================================================================

export type DBWorkloadPresetWindow = "15m" | "1h" | "6h" | "24h";

export type DBWorkloadWindow = DBWorkloadPresetWindow | "custom";

export const DB_WORKLOAD_PRESET_WINDOWS: readonly DBWorkloadPresetWindow[] = [
  "15m",
  "1h",
  "6h",
  "24h",
];

export type DBWorkloadOpFilter =
  | "all"
  | "write"
  | "delete"
  | "update"
  | "insert"
  | "select";

export type DBWorkloadOp = DBWorkloadOpFilter;

export type DBWorkloadObservedOp = "insert" | "update" | "delete" | "select";

export const DB_WORKLOAD_OPS: readonly DBWorkloadOpFilter[] = [
  "all",
  "write",
  "delete",
  "update",
  "insert",
  "select",
];

export type DBWorkloadMetric =
  | "rows_affected"
  | "qps"
  | "latency_ms"
  | "rows_examined";

export const DB_WORKLOAD_METRICS: readonly DBWorkloadMetric[] = [
  "rows_affected",
  "qps",
  "latency_ms",
  "rows_examined",
];

export type DBWorkloadCapabilityStatus =
  | "available"
  | "partial"
  | "unavailable"
  | "permission_denied"
  | "unconfigured"
  | "drift"
  | "unsupported";

export type DBWorkloadAttributionSource = "table_io" | "digest_ast" | "hybrid";

export type DBWorkloadTimelineMarkerKind =
  | "alert"
  | "incident"
  | "change"
  | "rollout"
  | "maintenance";

export type DBWorkloadBinlogIntegration = {
  configured: boolean;
  provider: string | null;
  recommendedFrom: string;
  recommendedTo: string;
  focusTable: string | null;
};

export type DBWorkloadPoint = {
  capturedAt: string;
  value: number;
  rowsAffected: number;
  qps: number;
  latencyMs: number;
  rowsExamined: number;
  counterReset: boolean;
};

export type DBWorkloadSeries = {
  tableKey: string;
  databaseName: string;
  tableName: string;
  dominantOp: DBWorkloadObservedOp;
  totalValue: number;
  surgeRatio: number | null;
  points: DBWorkloadPoint[];
};

export type DBWorkloadLagPoint = {
  capturedAt: string;
  maxLagMs: number | null;
  status: string;
};

export type DBWorkloadTimelineMarker = {
  id: string;
  kind: DBWorkloadTimelineMarkerKind;
  occurredAt: string;
  title: string;
  severity: string;
  status: string;
  href: string;
};

export type DBWorkloadTopDigest = {
  digest: string;
  digestText: string;
  opType: DBWorkloadObservedOp;
  stmtCount: number;
  rowsAffected: number;
  totalLatencyMs: number;
  rowsExamined: number;
  writeTargetConfirmed: boolean;
  readOnlyJoinedTables: string[];
};

export type DBWorkloadTableRank = {
  tableKey: string;
  databaseName: string;
  tableName: string;
  dominantOp: DBWorkloadObservedOp;
  rowsAffected: number;
  qps: number;
  totalLatencyMs: number;
  rowsExamined: number;
  writeSharePct: number;
  surgeRatio: number | null;
  attributionSource: DBWorkloadAttributionSource;
  topDigests: DBWorkloadTopDigest[];
};

export type DBWorkloadLagCulprit = {
  tableKey: string;
  databaseName: string;
  tableName: string;
  dominantOp: DBWorkloadObservedOp;
  rowsAffected: number;
  writeSharePct: number;
  surgeRatio: number | null;
  reason: string;
};

export type DBWorkloadAttributionResponse = {
  resourceId: number;
  resourceName: string;
  engine: string;
  targetGeneration: number;
  window: DBWorkloadWindow;
  from: string;
  to: string;
  op: DBWorkloadOpFilter;
  metric: DBWorkloadMetric;
  capabilityStatus: DBWorkloadCapabilityStatus;
  capabilityReason: string | null;
  wholeInstanceRedacted: boolean;
  counterResetDetected: boolean;
  truncated?: boolean;
  sampleCount: number;
  latestCapturedAt: string | null;
  binlogIntegration: DBWorkloadBinlogIntegration;
  series: DBWorkloadSeries[];
  replicationLagSeries: DBWorkloadLagPoint[];
  timelineMarkers: DBWorkloadTimelineMarker[];
  tables: DBWorkloadTableRank[];
  replicationLagCulprits: DBWorkloadLagCulprit[];
};

export type DBWorkloadQueryParams = {
  window?: DBWorkloadWindow;
  from?: string;
  to?: string;
  op?: DBWorkloadOpFilter;
  metric?: DBWorkloadMetric;
  table?: string;
  limit?: number;
  refresh?: boolean;
};
