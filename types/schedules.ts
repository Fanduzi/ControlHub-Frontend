import type { DBHealthGrade } from "@/types/db-diagnostics";
import type { PageInfo } from "@/types/resource";

export type ScheduledJobKind =
  | "active_health_probe"
  | "tls_cert_scan"
  | "expiry_radar_sweep"
  | "runbook_dry_run"
  | "db_diagnostics_sweep"
  | "db_health_digest";

export const SCHEDULED_JOB_KINDS: readonly ScheduledJobKind[] = [
  "active_health_probe",
  "tls_cert_scan",
  "expiry_radar_sweep",
  "runbook_dry_run",
  "db_diagnostics_sweep",
  "db_health_digest",
];

export type ScheduledJobStatus = "idle" | "running";

export type ScheduledJobRunStatus =
  | "running"
  | "succeeded"
  | "failed"
  | "lease_expired";

export type ScheduledJobTriggerSource = "schedule" | "manual";

export type ActiveHealthProbeJobConfig = {
  includeDefaultTargets: boolean;
  timeoutSeconds: number;
  maxTargets: number;
};

export type TLSCertScanJobConfig = {
  timeoutSeconds: number;
  maxTargets: number;
};

export type ExpiryRadarSweepJobConfig = {
  horizonDays: number;
  autoCreateProdTlsIncidents: boolean;
};

export type RunbookDryRunJobConfig = {
  runbookId: number;
  version?: number;
  resourceId?: number;
  params?: Record<string, unknown>;
};

export type DBDiagnosticsSweepJobConfig = {
  maxTargetsPerRun: number;
  retentionDays: number;
};

export type DBHealthDigestJobConfig = {
  lookbackHours: number;
  topLimit: number;
};

export type ScheduledJobConfigJson =
  | ActiveHealthProbeJobConfig
  | TLSCertScanJobConfig
  | ExpiryRadarSweepJobConfig
  | RunbookDryRunJobConfig
  | DBDiagnosticsSweepJobConfig
  | DBHealthDigestJobConfig
  | Record<string, unknown>;

export type ScheduledJob = {
  id: number;
  name: string;
  description: string;
  jobKind: ScheduledJobKind;
  cronExpr: string;
  timezone: string;
  enabled: boolean;
  isGlobal: boolean;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  owningTeamId: number | null;
  environmentName?: string;
  environmentTier?: string;
  teamName?: string;
  configJson: Record<string, unknown>;
  status: ScheduledJobStatus;
  nextRunAt: string;
  lastRunId: number | null;
  lastRunAt: string | null;
  lastRunStatus: ScheduledJobRunStatus | null;
  lastRunDurationMs: number | null;
  lastError: string | null;
  version: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type ScheduledJobListQuery = {
  jobKind?: ScheduledJobKind;
  enabled?: boolean;
  page?: number;
  pageSize?: number;
};

export type ScheduledJobListResponse = {
  items: ScheduledJob[];
  pageInfo: PageInfo;
};

export type ScheduledJobCreateRequest = {
  name: string;
  description?: string;
  jobKind: ScheduledJobKind;
  cronExpr: string;
  timezone?: string;
  enabled?: boolean;
  isGlobal?: boolean;
  scopeEnvironmentId?: number;
  scopeOwnerId?: number;
  owningTeamId?: number;
  configJson?: ScheduledJobConfigJson;
};

export type ScheduledJobPatchRequest = {
  version: number;
  name?: string;
  description?: string;
  cronExpr?: string;
  timezone?: string;
  enabled?: boolean;
  configJson?: ScheduledJobConfigJson;
};

export type ScheduledJobRun = {
  id: number;
  jobId: number;
  jobKind: ScheduledJobKind;
  triggerSource: ScheduledJobTriggerSource;
  triggeredByUserId: number | null;
  replicaId: string;
  status: ScheduledJobRunStatus;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  summaryJson: Record<string, unknown> | null;
  errorCode: string | null;
  errorSummary: string | null;
};

export type ScheduledJobRunListQuery = {
  page?: number;
  pageSize?: number;
};

export type ScheduledJobRunListResponse = {
  items: ScheduledJobRun[];
  pageInfo: PageInfo;
};

export type ScheduledJobTriggerResponse = {
  jobId: number;
  queued: boolean;
  claimableAt: string;
};

export interface DBHealthDigestFleetHealth {
  totalTargets: number;
  healthyCount: number;
  warningCount: number;
  criticalCount: number;
  unreachableCount: number;
  noSnapshotCount: number;
}

export interface DBHealthDigestTargetItem {
  resourceId: number;
  displayName: string;
  engine: string;
  environmentName?: string;
  status: "warning" | "critical" | "unreachable";
  replicationLagMs?: number;
  blockedSessions?: number;
  maxLockWaitMs?: number;
  deadlockDelta?: number;
  pgXidFreezeRatioPct?: number;
  capturedAt?: string;
}

export interface DBHealthDigestSlowQueryItem {
  resourceId: number;
  displayName: string;
  engine: string;
  schemaName: string;
  digest: string;
  digestPreview?: string;
  countStar: number;
  totalLatencyMs: number;
  avgLatencyMs: number;
  maxLatencyMs: number;
  deltaTotalLatencyMs?: number;
  fullScanCount: number;
  capturedAt: string;
}

export interface DBHealthDigestPendingApprovals {
  pendingChanges: number;
  pendingDataExports: number;
  pendingQueryAccessRequests: number;
  pendingDisclosureReveals: number;
  totalPending: number;
}

export interface DBHealthDigestHealthProfileSummary {
  scoredTargets: number;
  averageScore: number | null;
  gradeA: number;
  gradeB: number;
  gradeC: number;
  gradeD: number;
  gradeF: number;
  degradedCount: number;
}

export interface DBHealthDigestScoreDropItem {
  resourceId: number;
  resourceName: string;
  engine: string;
  environmentSlug: string;
  overallScore: number;
  grade: DBHealthGrade;
  scoreDelta24h: number;
  criticalFindings: number;
  topFindingSummary: string;
}

export interface DBHealthDigestCapacityRiskItem {
  resourceId: number;
  resourceName: string;
  engine: string;
  totalStorageBytes: number;
  estimatedDailyGrowthBytes: number;
  daysUntilThreshold: number;
}

export interface DBHealthDigestSummary {
  generatedAt: string;
  lookbackHours: number;
  fleetHealth: DBHealthDigestFleetHealth;
  topDegradedTargets: DBHealthDigestTargetItem[];
  topSlowQueries: DBHealthDigestSlowQueryItem[];
  pendingApprovals: DBHealthDigestPendingApprovals;
  openIncidentsCount: number;
  markdownPreview: string;
  healthProfileSummary?: DBHealthDigestHealthProfileSummary;
  topScoreDrops?: DBHealthDigestScoreDropItem[];
  topCapacityRisks?: DBHealthDigestCapacityRiskItem[];
}
