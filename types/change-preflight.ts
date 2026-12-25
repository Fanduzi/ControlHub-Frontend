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
  teamId: number;
  teamSlug: string;
  teamName: string;
  leadNames: string[];
  serviceNames: string[];
};

export type ChangePreflightReport = {
  reportId: number | null;
  changeRequestId: number;
  changeKey: string;
  changeSpecSha256: string;
  precheckId: number | null;
  planId: number | null;
  targetResourceId: number | null;
  targetDisplayName?: string | null;
  verdict: ChangePreflightStatus;
  hardBlockCount: number;
  warningCount: number;
  unknownCount: number;
  durationMs: number;
  timedOut: boolean;
  evaluatedAt: string;
  checks: ChangePreflightCheckItem[];
  affectedOwners: ChangePreflightAffectedOwner[];
  restrictedImpactedCount: number;
  notificationDraft: string;
  latestSavedReportId: number | null;
  latestSavedAt: string | null;
  triggeredByUserId?: number | null;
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
  targetDisplayName: string;
  databaseName: string;
  verdict: ChangePreflightStatus;
  hardBlockCount: number;
  warningCount: number;
  unknownCount: number;
  timedOut: boolean;
  topDetailCodes: string[];
};

export type RolloutStagePreflightSummary = {
  rolloutRunId: number;
  stageOrdinal: number;
  verdict: ChangePreflightStatus;
  hardBlockCount: number;
  warningCount: number;
  unknownCount: number;
  durationMs: number;
  timedOut: boolean;
  evaluatedAt: string;
  targets: RolloutStagePreflightTargetSummary[];
};
