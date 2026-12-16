import type { ChangeRequest } from "@/types/change";
import type {
  DBDiagCapabilityStatus,
  DBDiagEngine,
  DBDiagSlowDigestItem,
} from "@/types/db-diagnostics";
import type { ChangeSQLPrecheck } from "@/types/change-sql-precheck";

export type DBSlowQuerySortBy =
  | "total_latency"
  | "avg_latency"
  | "count"
  | "rows_examined"
  | "full_scan";

export type DBSlowQueryRiskTag =
  | "full_table_scan"
  | "temp_disk_table"
  | "high_rows_examined"
  | "high_avg_latency"
  | "high_call_volume"
  | "low_cache_hit_ratio"
  | "high_cop_tasks";

export type DBSlowQueryTopItem = DBDiagSlowDigestItem & {
  latencySharePct: number;
  riskTags: DBSlowQueryRiskTag[];
  deltaCountStar?: number;
  deltaTotalLatencyMs?: number;
  deltaRowsExamined?: number;
  deltaFullScanCount?: number;
  counterResetDetected: boolean;
};

export type DBSlowQueryTopResponse = {
  resourceId: number;
  resourceName: string;
  targetGeneration: number;
  engine: DBDiagEngine;
  serverFlavor: string;
  serverVersion: string;
  capturedAt: string;
  detailRedactedByScope: boolean;
  capabilityStatus: DBDiagCapabilityStatus;
  sortBy: DBSlowQuerySortBy;
  schemaFilter: string;
  limit: number;
  totalLatencyMs: number;
  totalExecutions: number;
  fullScanDigests: number;
  items: DBSlowQueryTopItem[];
  snapshotPersisted: boolean;
};

export type DBSlowQueryTrendPoint = {
  capturedAt: string;
  digestCount: number;
  deltaCountStar: number | null;
  deltaTotalLatencyMs: number | null;
  deltaRowsExamined: number | null;
  deltaFullScanCount: number | null;
  cumulativeTotalLatencyMs: number;
  cumulativeCountStar: number;
  counterResetDetected: boolean;
};

export type DBSlowQueryTrendsResponse = {
  resourceId: number;
  targetGeneration: number;
  engine: DBDiagEngine;
  hours: number;
  digestFilter: string;
  schemaFilter: string;
  detailRedactedByScope: boolean;
  points: DBSlowQueryTrendPoint[];
};

export type DBSlowQueryDraftIndexRequest = {
  databaseName: string;
  schemaName?: string;
  digest?: string;
  title?: string;
  description?: string;
  sql: string;
  rollbackPlan?: string;
  riskLevel?: "low" | "medium" | "high" | "critical";
  owningTeamId?: number;
};

export type DBSlowQueryDraftIndexResponse = {
  change: ChangeRequest;
  precheck: ChangeSQLPrecheck;
  reviewPath: string;
  suggestedExecutionMode: "mysql_inplace" | "tidb_native_ddl" | "pg_safe_ddl";
};
