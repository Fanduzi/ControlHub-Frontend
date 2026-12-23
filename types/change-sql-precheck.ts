import type { ExplainNode, ExplainRisk } from "@/types/query-execution";
import type { PageInfo } from "@/types/resource";
import type { SQLExecMode } from "@/types/sql-execution";

export type SQLPrecheckEngine = "mysql" | "tidb" | "postgresql";

export type SQLPrecheckRiskLevel = "low" | "medium" | "high" | "critical";

export type SQLPrecheckLiveCheckStatus =
  | "not_requested"
  | "succeeded"
  | "skipped_unsupported"
  | "failed_target";

export type SQLPrecheckRuleCode =
  | "RCE_FILE_EXFIL"
  | "PRIVILEGE_ESCALATION"
  | "DESTRUCTIVE_DROP_DATABASE"
  | "DESTRUCTIVE_DROP_OR_TRUNCATE"
  | "DML_MISSING_WHERE"
  | "DML_TAUTOLOGY_WHERE"
  | "DDL_LOCK_RISK"
  | "MYSQL_EXECUTABLE_COMMENT"
  | "DYNAMIC_SQL_OR_DO_BLOCK"
  | "SQL_PARSE_ERROR"
  | "MULTI_STATEMENT_DDL_DML_MIX"
  | "LIVE_IMPACT_HIGH_ROWS"
  | "MULTI_STATEMENT_SCRIPT"
  | "DDL_DROP_COLUMN_OR_INDEX"
  | "DML_UNBOUNDED_BATCH"
  | "LIVE_TARGET_TABLE_MISSING"
  | "SELECT_STAR_OR_MISSING_LIMIT"
  | "DDL_REQUIRE_PRIMARY_KEY"
  | "DDL_REQUIRE_TABLE_COMMENT"
  | "DDL_REQUIRE_COLUMN_COMMENT"
  | "DDL_REQUIRE_UTF8MB4"
  | "DDL_MAX_INDEXES_PER_TABLE"
  | "DDL_DISALLOW_FOREIGN_KEY";

export type SQLPrecheckFindingCategory =
  | "security"
  | "destructive"
  | "availability"
  | "syntax"
  | "transaction"
  | "compatibility"
  | "performance"
  | "schema";

export type SQLPrecheckFinding = {
  ruleCode: SQLPrecheckRuleCode;
  severity: SQLPrecheckRiskLevel;
  category: SQLPrecheckFindingCategory;
  statementIndex: number;
  message: string;
  suggestion?: string;
};

export type SQLLintRequest = {
  engine: SQLPrecheckEngine;
  sql: string;
  environmentId?: number;
};

export type SQLLintResponse = {
  engine: SQLPrecheckEngine;
  sqlSha256: string;
  statementCount: number;
  riskLevel: SQLPrecheckRiskLevel;
  hasCriticalFindings: boolean;
  findingsTruncated: boolean;
  findings: SQLPrecheckFinding[];
};

export type TableIndexSummary = {
  name: string;
  unique: boolean;
  primary: boolean;
  columns?: string[];
};

export type TableImpactSummary = {
  schema?: string;
  tableName: string;
  exists: boolean;
  engine?: string;
  estimatedRows: number;
  dataBytes: number;
  indexBytes: number;
  indexCount: number;
  indexes?: TableIndexSummary[];
};

export type StatementExplainKind =
  | "update"
  | "delete"
  | "insert_select"
  | "select"
  | "other";

export type StatementExplainStatus =
  | "succeeded"
  | "failed_target"
  | "skipped_ddl"
  | "skipped_unfiltered_dml"
  | "skipped_unsupported"
  | "skipped_forbidden_expr"
  | "skipped_cap";

export type StatementExplainImpact = {
  statementIndex: number;
  kind: StatementExplainKind;
  status: StatementExplainStatus;
  estimatedRows?: number | null;
  fullTableScan: boolean;
  nodes?: ExplainNode[];
  risks?: ExplainRisk[];
  truncated: boolean;
};

export type SQLPrecheckImpactFailureCode =
  | "timeout"
  | "connect_error"
  | "query_error";

export type SQLPrecheckImpact = {
  targetResourceId: number;
  targetEngine: "mysql" | "postgresql" | "tidb";
  targetEnvironmentTier: string;
  databaseName?: string;
  schemaName?: string;
  failureCode?: SQLPrecheckImpactFailureCode;
  failureSummary?: string;
  tables: TableImpactSummary[];
  explains: StatementExplainImpact[];
};

export type ChangeSQLPrecheck = {
  id: number;
  changeRequestId: number;
  changeSpecSha256: string;
  engine: SQLPrecheckEngine;
  targetResourceId: number | null;
  targetEnvironmentTier: string | null;
  databaseName: string;
  schemaName: string;
  sqlText: string;
  sqlSha256: string;
  statementCount: number;
  riskLevel: SQLPrecheckRiskLevel;
  hasCriticalFindings: boolean;
  findingsTruncated: boolean;
  findings: SQLPrecheckFinding[];
  liveCheckStatus: SQLPrecheckLiveCheckStatus;
  impact: SQLPrecheckImpact | null;
  createdByUserId: number;
  createdByDisplayName?: string;
  createdAt: string;
};

export type ChangeSQLPrecheckSummary = {
  id: number;
  engine: SQLPrecheckEngine;
  sqlSha256: string;
  statementCount: number;
  riskLevel: SQLPrecheckRiskLevel;
  hasCriticalFindings: boolean;
  findingCount: number;
  liveCheckStatus: SQLPrecheckLiveCheckStatus;
  targetResourceId: number | null;
  databaseName?: string;
  schemaName?: string;
  sqlPreview?: string;
  sqlText?: string;
  changeSpecSha256?: string;
  createdByUserId: number;
  createdByDisplayName?: string;
  createdAt: string;
};

export type ChangeSQLExecutionPlanSummary = {
  id: number;
  precheckId?: number;
  planSha256: string;
  executionMode: SQLExecMode;
  databaseName: string;
  schemaName?: string;
  renderedSteps?: string[];
  externalAuditVerdict?: string;
  createdAt: string;
};

export type ChangeSQLPrecheckCreateRequest = {
  engine: SQLPrecheckEngine;
  sql: string;
  targetResourceId?: number;
  database?: string;
  schema?: string;
};

export type ChangeSQLPrecheckListParams = {
  page?: number;
  pageSize?: number;
};

export type ChangeSQLPrecheckListResponse = {
  items: ChangeSQLPrecheck[];
  pageInfo: PageInfo;
};

export const MAX_SQL_PRECHECK_BYTES = 65_536;
