export type ChangePreflightStatus = "green" | "yellow" | "red" | "gray";

export type ChangePreflightSeverity =
  | "hard_block"
  | "warning"
  | "info"
  | "unknown";

export const CHANGE_PREFLIGHT_CHECK_KEYS = [
  "sql_static_audit",
  "readonly_impact",
  "governance_windows",
  "active_incidents",
  "runtime_health",
  "cluster_conflicts",
  "table_write_peak",
  "blast_radius",
] as const;

export type ChangePreflightCheckKey =
  (typeof CHANGE_PREFLIGHT_CHECK_KEYS)[number];

export type ChangePreflightMetricValue = string | number | boolean | string[];

export type ChangePreflightCheckItem = {
  checkKey: ChangePreflightCheckKey;
  status: ChangePreflightStatus;
  severity: ChangePreflightSeverity;
  durationMs: number;
  summary: string;
  detailCode: string;
  metrics: Record<string, ChangePreflightMetricValue>;
  href: string | null;
};

export type ChangePreflightAffectedOwner = {
  serviceResourceId?: number | null;
  serviceName?: string | null;
  teamId?: number | null;
  teamName?: string | null;
  leadDisplayNames?: string[];
  environmentTier?: string | null;
  hopDistance?: number | null;
  restricted?: boolean;
};

export type ChangePreflightReport = {
  id?: number | null;
  changeRequestId: number;
  changeKey?: string;
  changeSpecSha256: string;
  precheckId?: number | null;
  planId?: number | null;
  targetResourceId?: number | null;
  verdict: ChangePreflightStatus;
  hardBlockCount: number;
  warningCount: number;
  unknownCount: number;
  durationMs: number;
  timedOut: boolean;
  checks: ChangePreflightCheckItem[];
  affectedOwners: ChangePreflightAffectedOwner[];
  restrictedOwnerCount?: number;
  notificationDraft: string;
  persisted?: boolean;
  latestSavedReportId?: number | null;
  latestSavedAt?: string | null;
  triggeredByUserId?: number | null;
  triggeredByDisplayName?: string | null;
  createdAt?: string | null;
};

export type ChangePreflightHistoryResponse = {
  items: ChangePreflightReport[];
};

export type RolloutStagePreflightTargetSummary = {
  targetOrdinal: number;
  changeRequestId: number;
  changeKey: string;
  targetResourceId: number;
  targetDisplayName?: string | null;
  databaseName?: string | null;
  verdict: ChangePreflightStatus;
  hardBlockCount: number;
  warningCount: number;
  unknownCount: number;
  timedOut?: boolean;
  durationMs?: number;
  checks?: ChangePreflightCheckItem[];
};

export type RolloutStagePreflightSummary = {
  rolloutRunId: number;
  stageOrdinal: number;
  stageName?: string;
  verdict: ChangePreflightStatus;
  hardBlockCount: number;
  warningCount: number;
  unknownCount: number;
  durationMs: number;
  timedOut: boolean;
  targets: RolloutStagePreflightTargetSummary[];
};
