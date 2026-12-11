import type { PageInfo } from "@/types/resource";

export type SREWindow = "7d" | "30d" | "90d";
export type SRETier = "production" | "staging" | "development" | "test";

export type DiscoveryRunSource = "k8s" | "host" | "collector" | "manual";
export type DiscoveryRunStatus = "completed" | "partial" | "failed";
export type DiscoveryScanResult = "complete" | "incomplete" | "failed";

export type DiscoveryRun = {
  id: number;
  batchScanId: string;
  source: DiscoveryRunSource;
  principalName: string;
  machinePrincipalId: number | null;
  environmentId: number | null;
  environmentName: string | null;
  collectorScanResult: DiscoveryScanResult | null;
  status: DiscoveryRunStatus;
  discoveredCount: number;
  createdCount: number;
  updatedCount: number;
  omittedCount: number;
  skippedCount: number;
  startedAt: string;
  completedAt: string;
};

export type DiscoveryRunListParams = {
  page?: number;
  pageSize?: number;
  source?: DiscoveryRunSource;
  environmentId?: number;
  status?: DiscoveryRunStatus;
};

export type DiscoveryRunListResponse = {
  items: DiscoveryRun[];
  pageInfo: PageInfo;
};

export type SREIncidentSeverityBreakdown = {
  p1: number;
  p2: number;
  p3: number;
  p4: number;
};

export type SREIncidentMetrics = {
  total: number;
  open: number;
  resolved: number;
  bySeverity: SREIncidentSeverityBreakdown;
  mttaMedianSeconds: number | null;
  mttaP95Seconds: number | null;
  mttrMedianSeconds: number | null;
  mttrP95Seconds: number | null;
  p1p2PostmortemCompletionRate: number | null;
};

export type SREChangeMetrics = {
  total: number;
  completed: number;
  failedOrRolledBack: number;
  deploymentsTotal: number;
  changeFailureRate: number | null;
  activeChangeFreezes: number;
  activeMaintenanceWindows: number;
};

export type SRERunbookMetrics = {
  executionsTotal: number;
  succeeded: number;
  failed: number;
  successRate: number | null;
};

export type SREFleetHealthBreakdown = {
  healthy: number;
  warning: number;
  critical: number;
  unknown: number;
};

export type SREFleetMetrics = {
  activeResourcesTotal: number;
  ciCompletenessRate: number | null;
  healthBreakdown: SREFleetHealthBreakdown;
  probeConfiguredCount: number;
};

export type SREMetricsResponse = {
  window: SREWindow;
  from: string;
  to: string;
  scopeRestricted: boolean;
  incidents: SREIncidentMetrics;
  changes: SREChangeMetrics;
  runbooks: SRERunbookMetrics;
  fleet: SREFleetMetrics;
};

export type SRETrendPoint = {
  date: string;
  incidentsOpened: number;
  incidentsResolved: number;
  mttrMedianSeconds: number | null;
  changesCompleted: number;
  changesFailed: number;
  deploymentsCount: number;
  runbookExecutions: number;
};

export type SRETrendsResponse = {
  window: SREWindow;
  from: string;
  to: string;
  points: SRETrendPoint[];
};

export type SREMetricsParams = {
  window?: SREWindow;
  teamId?: number;
  environmentId?: number;
  tier?: SRETier;
};
