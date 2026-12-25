import type { PageInfo } from "@/types/resource";

export const DB_EXEC_ENGINES = ["mysql", "tidb", "postgresql"] as const;
export type DBExecEngine = (typeof DB_EXEC_ENGINES)[number];

export function isSupportedDBExecEngine(
  value: string | null | undefined,
): value is DBExecEngine {
  return (
    value === "mysql" || value === "tidb" || value === "postgresql"
  );
}

export const SQL_EXEC_MODES = [
  "dml_single_tx",
  "dml_batched",
  "mysql_instant",
  "mysql_inplace",
  "mysql_ghost",
  "tidb_native_ddl",
  "pg_safe_ddl",
  "pg_repack",
  "throttled_archive",
  "ghost_orphan_cleanup",
] as const;
export type SQLExecMode = (typeof SQL_EXEC_MODES)[number];

export function getCompatibleModesForEngine(
  engine: DBExecEngine,
): readonly SQLExecMode[] {
  switch (engine) {
    case "mysql":
      return [
        "dml_single_tx",
        "dml_batched",
        "mysql_instant",
        "mysql_inplace",
        "mysql_ghost",
        "throttled_archive",
        "ghost_orphan_cleanup",
      ];
    case "tidb":
      return [
        "dml_single_tx",
        "dml_batched",
        "tidb_native_ddl",
        "throttled_archive",
      ];
    case "postgresql":
      return [
        "dml_single_tx",
        "dml_batched",
        "pg_safe_ddl",
        "pg_repack",
        "throttled_archive",
      ];
  }
}

export function isDmlExecutionMode(mode: SQLExecMode): boolean {
  return mode === "dml_single_tx" || mode === "dml_batched";
}

export function isRolloutCompatibleMode(mode: SQLExecMode): boolean {
  return mode !== "throttled_archive" && mode !== "ghost_orphan_cleanup";
}

export const SQL_ROLLOUT_COMPATIBLE_MODES: readonly SQLExecMode[] =
  SQL_EXEC_MODES.filter(isRolloutCompatibleMode);

export function getRolloutCompatibleModesForEngine(
  engine: DBExecEngine,
): readonly SQLExecMode[] {
  return getCompatibleModesForEngine(engine).filter(isRolloutCompatibleMode);
}

export const SQL_EXEC_STATUSES = [
  "queued",
  "running",
  "paused",
  "awaiting_cutover",
  "succeeded",
  "failed",
  "cancelled",
  "unknown",
  "rolled_back",
] as const;
export type SQLExecStatus = (typeof SQL_EXEC_STATUSES)[number];

export function isActiveSQLExecStatus(status: SQLExecStatus): boolean {
  return (
    status === "queued" ||
    status === "running" ||
    status === "paused" ||
    status === "awaiting_cutover"
  );
}

export type SQLExecStepStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "unknown"
  | "skipped";

export type SQLExecControlSignal =
  | "none"
  | "pause"
  | "resume"
  | "cancel"
  | "approve_cutover"
  | "throttle_update";

export type SQLExecControlAction =
  | "pause"
  | "resume"
  | "cancel"
  | "throttle_update";

export type SQLExecLagCheckMode = "auto" | "required" | "off";

export type SQLExecReconcileOutcome = "succeeded" | "failed" | "rolled_back";

export type DBExecCredential = {
  id: number;
  name: string;
  resourceId: number;
  resourceName?: string;
  engine: DBExecEngine;
  boundHost: string;
  boundPort: number;
  allowedDatabases: string[];
  allowedModes: SQLExecMode[];
  maxDmlRowsPerChange: number;
  keyId: string;
  enabled: boolean;
  version: number;
  policyVersion: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  rotatedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type DBExecCredentialListResponse = {
  items: DBExecCredential[];
};

export type ScopedDBExecCredential = {
  id: number;
  name: string;
  resourceId: number;
  resourceName?: string;
  engine: DBExecEngine;
  allowedDatabases: string[];
  allowedModes: SQLExecMode[];
  maxDmlRowsPerChange: number;
  enabled: boolean;
  boundHost?: string;
  boundPort?: number;
};

export type ScopedDBExecCredentialListResponse = {
  items: ScopedDBExecCredential[];
};

export type DBExecCredentialCreateRequest = {
  name: string;
  resourceId: number;
  engine: DBExecEngine;
  allowedDatabases: string[];
  allowedModes: SQLExecMode[];
  maxDmlRowsPerChange?: number;
  dsn: string;
  enabled?: boolean;
};

export type DBExecCredentialUpdateRequest = {
  name?: string;
  allowedDatabases?: string[];
  allowedModes?: SQLExecMode[];
  maxDmlRowsPerChange?: number;
  dsn?: string;
  enabled?: boolean;
  rebindEndpoint?: boolean;
  expectedVersion?: number;
};

export type DBExecCredentialTestResult = {
  credentialId: number;
  reachable: boolean;
  engine: DBExecEngine;
  serverFlavor: string;
  engineVersion: string;
  boundHost: string;
  boundPort: number;
  testedAt: string;
};

export type SQLExecPGRepackOptions = {
  targetTable?: string;
  onlyIndexes?: boolean;
  waitTimeoutSec?: number;
  jobs?: number;
  noKillBackend?: boolean;
};

export type SQLExecPGRepackBounds = {
  onlyIndexes: boolean;
  waitTimeoutSec: number;
  jobs: number;
  noKillBackend: boolean;
};

export type SQLExecArchiveAction = "purge" | "copy_then_delete";

export type SQLExecArchiveOptionsInput = {
  archiveAction: SQLExecArchiveAction;
  archiveTargetTable?: string;
  tableName: string;
  wherePredicate: string;
  minBatchSize?: number;
  maxBatchSize?: number;
  targetBatchLatencyMs?: number;
  maxThreadsRunning?: number;
};

export type SQLExecArchivePlanBounds = {
  archiveAction: SQLExecArchiveAction;
  archiveTargetTable?: string;
  tableName: string;
  pkColumn: string;
  estimatedRows: number;
  indexUsed: string | null;
  minBatchSize: number;
  maxBatchSize: number;
  targetBatchLatencyMs: number;
  maxThreadsRunning: number;
};

export type SQLExecGhostOrphanTableRef = {
  databaseName: string;
  tableName: string;
};

export type SQLExecGhostOrphanCleanupOptionsInput = {
  tables: SQLExecGhostOrphanTableRef[];
  minCooldownHours?: number;
  drainLargeTables?: boolean;
  drainBatchSize?: number;
  drainSleepMs?: number;
};

export type SQLExecGhostOrphanCleanupPlanTable = {
  databaseName: string;
  tableName: string;
  baseTableName: string;
  suffix: "gho" | "ghc" | "del";
  sizeBytes: number;
  estimatedRows: number;
  requiresPreDrain: boolean;
};

export type SQLExecGhostOrphanCleanupPlanBounds = {
  tables: SQLExecGhostOrphanCleanupPlanTable[];
  minCooldownHours: number;
  drainLargeTables: boolean;
  drainBatchSize: number;
  drainSleepMs: number;
  totalReclaimableBytes: number;
};

export type SQLExecPlanBounds = {
  maxAffectedRows: number;
  statementTimeoutSec: number;
  batchSize: number;
  maxLagMs: number;
  cutoverRequired: boolean;
  allowOnMaster?: boolean;
  criticalLoad?: string;
  sleepMs?: number;
  lagCheckMode?: SQLExecLagCheckMode;
  lagHoldTimeoutSec?: number;
  lockTimeoutSec?: number;
  maxLockRetries?: number;
  enableLocalRollback?: boolean;
  rollbackTtlHours?: number;
  pgRepackOptions?: SQLExecPGRepackBounds;
  archiveOptions?: SQLExecArchivePlanBounds;
  ghostOrphanCleanupOptions?: SQLExecGhostOrphanCleanupPlanBounds;
};

export type SQLExecPlanStep = {
  ordinal: number;
  kind: SQLExecMode;
  dmlKind?: "update" | "delete";
  ddlSubKind?: string;
  databaseName: string;
  schemaName?: string;
  tableName: string;
  objectName?: string;
  storageEngine?: string;
  pkColumn?: string;
  pkType?: "int64" | "uint64";
  modifiedColumns?: string[];
  modifiedColumnTypes?: Record<string, string>;
  wherePredicate?: string;
  setClause?: string;
  algorithmClause?: string;
  lockClause?: string;
  ghostAlterClause?: string;
  lockSelectSql?: string;
  copySqlTemplate?: string;
  applySqlTemplate?: string;
  archiveAction?: SQLExecArchiveAction;
  archiveTargetTable?: string;
  baseTableName?: string;
  orphanSuffix?: "gho" | "ghc" | "del";
  estimatedRows?: number;
  sizeBytes?: number;
  requiresPreDrain?: boolean;
  renderedSql: string;
};

export type SQLExecExternalAuditSummary = {
  statements: number;
  blockers: number;
  warnings: number;
  notices: number;
  suppressed?: number;
};

export type SQLExecExternalAuditFinding = {
  ruleId: string;
  level: string;
  statementIndex?: number;
  message: string;
  suggestion?: string;
};

export type SQLExecExternalAudit = {
  provider: string;
  status: "not_configured" | "audited" | "denied" | "unreachable";
  preset?: string;
  verdict?: "pass" | "review" | "reject";
  coverageStatus?: string;
  summary?: SQLExecExternalAuditSummary;
  findings?: SQLExecExternalAuditFinding[];
  truncated?: boolean;
};

export type ChangeSQLExecutionPlan = {
  id: number;
  changeRequestId: number;
  precheckId: number;
  changeSpecSha256: string;
  originalSqlSha256: string;
  planSha256: string;
  physicalEngine: DBExecEngine;
  serverFlavor: string;
  engineVersion: string;
  targetResourceId: number;
  targetEnvironmentTier: string;
  databaseName: string;
  schemaName: string;
  execCredentialId: number;
  execCredentialPolicyVersion: number;
  executionMode: SQLExecMode;
  renderedSteps: SQLExecPlanStep[];
  bounds: SQLExecPlanBounds;
  externalAudit?: SQLExecExternalAudit;
  createdByUserId: number;
  createdAt: string;
};

export type ChangeSQLExecutionPlanCreateRequest = {
  precheckId?: number;
  sql?: string;
  execCredentialId: number;
  databaseName: string;
  schemaName?: string;
  executionMode?: SQLExecMode;
  maxAffectedRows?: number;
  statementTimeoutSec?: number;
  batchSize?: number;
  sleepMs?: number;
  maxLagMs?: number;
  lagCheckMode?: SQLExecLagCheckMode;
  lagHoldTimeoutSec?: number;
  lockTimeoutSec?: number;
  maxLockRetries?: number;
  enableLocalRollback?: boolean;
  rollbackTtlHours?: number;
  cutoverRequired?: boolean;
  allowOnMaster?: boolean;
  criticalLoad?: string;
  pgRepackOptions?: SQLExecPGRepackOptions;
  archiveOptions?: SQLExecArchiveOptionsInput;
  ghostOrphanCleanupOptions?: SQLExecGhostOrphanCleanupOptionsInput;
};

export type ChangeSQLExecutionPlanListResponse = {
  items: ChangeSQLExecutionPlan[];
  pageInfo: PageInfo;
};

export type SQLExecFlashbackPlanTable = {
  table: string;
  insert: number;
  update: number;
  delete: number;
};

export type SQLExecFlashbackPlanDMLCounts = {
  insert: number;
  update: number;
  delete: number;
};

export type SQLExecFlashbackPlanWarning = {
  code: string;
  message: string;
};

export type SQLExecFlashbackPlanSummary = {
  planVersion: number;
  planSha256: string;
  artifactSha256?: string;
  databaseName?: string;
  tableName?: string;
  committedGtids?: string[];
  transactions: number;
  estimatedRows: number;
  tables: SQLExecFlashbackPlanTable[];
  dmlCounts: SQLExecFlashbackPlanDMLCounts;
  conflictMode: string;
  conflictCount: number;
  guardedStatements: number;
  wouldRefuse: boolean;
  refusalReason?: string;
  warnings: SQLExecFlashbackPlanWarning[];
  sourceType: "live_binlog" | "binlog_server";
  generatedAtUtc?: string;
};

export type SQLExecOrphanTableGuidance = {
  ghostTable: string;
  changelogTable: string;
  oldTable: string;
  inspectionHint: string;
};

export type SQLExecRecoveryCoords = {
  engine: DBExecEngine;
  serverFlavor?: string;
  preMysqlGtidExecuted?: string;
  mysqlGtidExecuted?: string;
  committedGtids?: string[];
  gtidScope?: string;
  gtidTruncated?: boolean;
  preBinlogFile?: string;
  preBinlogPosition?: number;
  binlogFile?: string;
  binlogPosition?: number;
  binlogFormat?: string;
  binlogRowImage?: string;
  preSchemaDdl?: string;
  tidbStartTso?: string;
  tidbStartTimeUtc?: string;
  tidbGcLifeTime?: string;
  tidbRecoveryHint?: string;
  coordinatesIncomplete?: boolean;
  prePgWalLsn?: string;
  pgWalLsn?: string;
  pgTxId?: string;
  pgRollbackSchema?: string;
  pgRollbackTable?: string;
  pgRollbackExpiresAt?: string;
  pgRollbackOp?: "update" | "delete";
  flashbackPlan?: SQLExecFlashbackPlanSummary;
  flashbackPlanSha256?: string;
  orphanGuidance?: SQLExecOrphanTableGuidance;
  capturedAtUtc?: string;
};

export type SQLExecAimdAction = "increase" | "decrease" | "hold";

export const SQL_EXEC_THROTTLE_REASONS = [
  "replica_lag",
  "threads_running",
  "batch_latency",
  "lag_hold",
  "manual_override",
  "healthy_recovery",
  "change_freeze_active",
  "control_plane_poll_failed",
  "paused_by_operator",
  "cancelled_by_operator",
  "replica_lag_unavailable",
  "replica_lag_unmeasured",
  "replica_lag_exceeded",
] as const;
export type SQLExecThrottleReason = (typeof SQL_EXEC_THROTTLE_REASONS)[number];

export type SQLExecThrottleState = {
  batchNo: number;
  rowsProcessed: number;
  batchSize: number;
  sleepMs: number;
  maxLagMs: number;
  observedLagMs?: number | null;
  throttled: boolean;
  throttleReason?: SQLExecThrottleReason;
  updatedAtUtc?: string;
  batchDurationMs?: number;
  threadsRunning?: number | null;
  maxThreadsRunning?: number;
  aimdAction?: SQLExecAimdAction;
  rowsArchived?: number;
  rowsDeleted?: number;
  estimatedTotalRows?: number;
  etaSeconds?: number | null;
};

export type ChangeSQLExecutionStep = {
  id: number;
  executionId: number;
  stepOrdinal: number;
  attemptNumber: number;
  stepKind: string;
  status: SQLExecStepStatus;
  rowsMatched: number;
  rowsAffected: number;
  telemetry?: Record<string, unknown>;
  errorCode?: string | null;
  errorSummary?: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ChangeSQLExecution = {
  id: number;
  executionKey: string;
  changeRequestId: number;
  planId: number;
  precheckId: number;
  targetResourceId: number;
  canonicalDbKey: string;
  status: SQLExecStatus;
  execCredentialId: number;
  execCredentialPolicyVersion: number;
  engine: DBExecEngine;
  executionMode: SQLExecMode;
  initiatedByUserId: number;
  workerId?: string | null;
  runnerId?: number | null;
  runnerToolVersion?: string | null;
  attemptEpoch: number;
  progressPercent: number;
  rowsMatched: number;
  rowsAffected: number;
  currentBatch: number;
  externalJobRef?: string | null;
  recoveryCoords?: SQLExecRecoveryCoords | null;
  throttleState?: SQLExecThrottleState | null;
  controlSignal: SQLExecControlSignal;
  signalSeq: number;
  ackedSignalSeq: number;
  reconciledByUserId?: number | null;
  reconciledAt?: string | null;
  reconciliationNote?: string | null;
  errorCode?: string | null;
  errorSummary?: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  steps: ChangeSQLExecutionStep[];
};

export type ChangeSQLExecutionAdmitRequest = {
  expectedPlanSha256: string;
  totpCode?: string;
  freezeOverride?: boolean;
  freezeOverrideReason?: string;
};

export type ChangeSQLExecutionScheduleRequest = {
  scheduledExecuteAt: string;
  scheduledWindowId?: number | null;
  expectedPlanSha256: string;
  totpCode?: string;
};

export type ChangeSQLExecutionReconcileRequest = {
  finalOutcome: SQLExecReconcileOutcome;
  note: string;
  totpCode?: string;
};

export type ChangeSQLExecutionControlRequest = {
  action: SQLExecControlAction;
  batchSize?: number;
  sleepMs?: number;
  maxLagMs?: number;
};

export type ChangeSQLExecutionRollbackRequest = {
  reason: string;
  totpCode?: string;
  expectedFlashbackPlanSha256?: string;
};

export type SQLExecRollbackTelemetry = {
  restoredRows: number;
  skippedDriftedRows: number;
  failedRows: number;
  rollbackTable: string;
  verified?: boolean;
  sourceType?: "live_binlog" | "binlog_server";
  flashbackPlanSha256?: string;
  rolledBackAtUtc: string;
};

export type ChangeSQLExecutionRollbackResponse = {
  execution: ChangeSQLExecution;
  rollback: SQLExecRollbackTelemetry;
};

export type ChangeSQLExecutionCutoverRequest = {
  totpCode?: string;
};

export type ChangeSQLExecutionFlashbackPlanResponse = {
  executionId: number;
  executionKey: string;
  status: "queued" | "running" | "ready" | "failed";
  flashbackPlan?: SQLExecFlashbackPlanSummary;
  errorSummary?: string | null;
};

export const DDL_RUNNER_STATUSES = ["active", "draining", "revoked"] as const;
export type DDLRunnerStatus = (typeof DDL_RUNNER_STATUSES)[number];

export const DDL_RUNNER_MODES = [
  "mysql_ghost",
  "binlogviz_flashback",
  "pg_repack",
] as const;
export type DDLRunnerMode = (typeof DDL_RUNNER_MODES)[number];

export const DDL_RUNNER_JOB_KINDS = [
  "mysql_ghost",
  "binlogviz_flashback_plan",
  "binlogviz_flashback_apply",
  "pg_repack",
] as const;
export type DDLRunnerJobKind = (typeof DDL_RUNNER_JOB_KINDS)[number];

export type DBDDLRunnerToolVersions = {
  runnerVersion?: string;
  ghOstVersion?: string;
  binlogvizVersion?: string;
  pgRepackVersion?: string;
  imageDigest?: string;
};

export type DBDDLRunner = {
  id: number;
  name: string;
  runnerKey: string;
  scopeEnvironmentId: number | null;
  allowedResourceIds: number[];
  allowedModes: DDLRunnerMode[];
  pinnedImageDigest: string;
  toolVersions?: DBDDLRunnerToolVersions;
  lastHeartbeatAt: string | null;
  previousTokenExpiresAt?: string | null;
  status: DDLRunnerStatus;
  version: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type DBDDLRunnerListResponse = {
  items: DBDDLRunner[];
};

export type DBDDLRunnerCreateRequest = {
  name: string;
  scopeEnvironmentId?: number;
  allowedResourceIds: number[];
  allowedModes: DDLRunnerMode[];
  pinnedImageDigest?: string;
};

export type DBDDLRunnerUpdateRequest = {
  status?: DDLRunnerStatus;
  allowedResourceIds?: number[];
  allowedModes?: DDLRunnerMode[];
  pinnedImageDigest?: string;
  expectedVersion?: number;
};

export type DBDDLRunnerRotateTokenRequest = {
  graceMinutes?: number;
};

export type DBDDLRunnerIssueResponse = {
  runner: DBDDLRunner;
  token: string;
  previousTokenExpiresAt?: string | null;
};
