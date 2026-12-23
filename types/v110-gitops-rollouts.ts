import type {
  ChangeSQLExecution,
  SQLExecExternalAudit,
  SQLExecMode,
} from "@/types/sql-execution";

export type GitOpsSQLProvider = "github_actions" | "gitlab_ci" | "generic";

export type GitOpsSQLIntegration = {
  id: number;
  name: string;
  integrationKey: string;
  webhookPath: string;
  provider: GitOpsSQLProvider;
  repoFullName: string;
  sqlPathPrefix: string;
  defaultPipelineId?: number | null;
  defaultTeamId: number;
  secretKeyId: string;
  hasStatusToken: boolean;
  statusTokenKeyId?: string | null;
  allowedStatusApiBaseUrl?: string | null;
  enabled: boolean;
  version: number;
  createdByUserId: number;
  rotatedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type GitOpsSQLIntegrationListResponse = {
  items: GitOpsSQLIntegration[];
};

export type GitOpsSQLIntegrationCreateRequest = {
  name: string;
  provider: GitOpsSQLProvider;
  repoFullName: string;
  sqlPathPrefix?: string;
  defaultTeamId: number;
  defaultPipelineId?: number | null;
  statusToken?: string;
  allowedStatusApiBaseUrl?: string;
  enabled?: boolean;
};

export type GitOpsSQLIntegrationUpdateRequest = {
  expectedVersion: number;
  name?: string;
  repoFullName?: string;
  sqlPathPrefix?: string;
  defaultPipelineId?: number | null;
  clearDefaultPipeline?: boolean;
  statusToken?: string;
  clearStatusToken?: boolean;
  allowedStatusApiBaseUrl?: string;
  clearStatusApiBaseUrl?: boolean;
  enabled?: boolean;
};

export type GitOpsSQLIntegrationIssueResponse = {
  integration: GitOpsSQLIntegration;
  webhookSecret: string;
};

export type GitOpsSQLRevisionStatus =
  | "pending_adoption"
  | "adopted"
  | "superseded"
  | "rejected";

export type GitOpsSQLLintFinding = {
  ruleCode: string;
  severity: string;
  statementIndex: number;
  message: string;
  suggestion?: string;
};

export type GitOpsSQLLintSummary = {
  dialect: string;
  statementCount: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  hasErrors: boolean;
  findings?: GitOpsSQLLintFinding[];
};

export type GitOpsSQLRevision = {
  id: number;
  revisionKey: string;
  integrationId: number;
  owningTeamId: number;
  defaultPipelineId?: number | null;
  status: GitOpsSQLRevisionStatus;
  gitRepo: string;
  gitBranch: string;
  gitCommitSha: string;
  gitPrNumber?: number | null;
  gitPrUrl?: string | null;
  gitFilePath: string;
  sqlDialect: "mysql" | "postgresql";
  sqlText?: string;
  sqlSha256: string;
  lintSummary: GitOpsSQLLintSummary;
  externalAudit?: SQLExecExternalAudit | null;
  statusWritebackState: "skipped" | "succeeded" | "failed";
  adoptedRolloutRunId?: number | null;
  adoptedByUserId?: number | null;
  adoptedAt?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type GitOpsSQLRevisionListResponse = {
  items: GitOpsSQLRevision[];
};

export type GitOpsSQLAdoptRequest = {
  pipelineId?: number | null;
  title?: string;
  description?: string;
  changeType: "database_ddl" | "database_dml";
  riskLevel?: "low" | "medium" | "high" | "critical";
  rollbackPlan?: string | null;
};

export type SQLRolloutStageMode = "sequential" | "canary_then_rest";

export type SQLRolloutPipelineStageTarget = {
  id?: number;
  targetOrdinal?: number;
  targetResourceId: number;
  targetDisplayName?: string;
  databaseName: string;
  schemaName?: string;
  canonicalDbKey?: string;
  execCredentialId: number;
  executionMode: SQLExecMode;
};

export type SQLRolloutPipelineStage = {
  id?: number;
  stageOrdinal?: number;
  name: string;
  stageMode: SQLRolloutStageMode;
  requireStageApproval?: boolean;
  targets: SQLRolloutPipelineStageTarget[];
};

export type SQLRolloutPipeline = {
  id: number;
  name: string;
  description: string;
  owningTeamId: number;
  enabled: boolean;
  version: number;
  createdByUserId: number;
  updatedByUserId?: number | null;
  createdAt: string;
  updatedAt: string;
  stages: SQLRolloutPipelineStage[];
};

export type SQLRolloutPipelineListResponse = {
  items: SQLRolloutPipeline[];
};

export type SQLRolloutPipelineCreateRequest = {
  name: string;
  description?: string;
  owningTeamId: number;
  enabled?: boolean;
  stages: SQLRolloutPipelineStage[];
};

export type SQLRolloutPipelineUpdateRequest = {
  expectedVersion: number;
  name: string;
  description?: string;
  enabled: boolean;
  stages: SQLRolloutPipelineStage[];
};

export type SQLRolloutRunStatus =
  | "draft"
  | "in_progress"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export type SQLRolloutRunTargetView = {
  id: number;
  stageOrdinal: number;
  targetOrdinal: number;
  targetResourceId: number;
  targetDisplayName?: string;
  environmentTier?: string | null;
  databaseName: string;
  schemaName?: string;
  canonicalDbKey: string;
  execCredentialId: number;
  executionMode: string;
  changeRequestId: number;
  changeKey: string;
  changeStatus: string;
  latestPrecheckId?: number | null;
  latestPlanId?: number | null;
  latestPlanSha256?: string;
  approvedPlanId?: number | null;
  executionId?: number | null;
  executionKey?: string;
  executionStatus?: string;
  canaryConfirmedByUserId?: number | null;
  canaryConfirmedAt?: string | null;
};

export type SQLRolloutStageView = {
  stageOrdinal: number;
  stageName: string;
  stageMode: SQLRolloutStageMode;
  touchesProduction: boolean;
  allCompiled: boolean;
  allApproved: boolean;
  allSucceeded: boolean;
  awaitingCanaryConfirm: boolean;
  stagePlansDigestSha256?: string;
  targets: SQLRolloutRunTargetView[];
};

export type SQLRolloutRun = {
  id: number;
  runKey: string;
  pipelineId: number;
  pipelineName?: string;
  owningTeamId: number;
  owningTeamName?: string;
  title: string;
  description: string;
  rollbackPlan?: string | null;
  changeType: "database_ddl" | "database_dml";
  riskLevel: string;
  sqlText?: string;
  sqlSha256: string;
  sourceKind: "manual" | "gitops_pr";
  gitopsRevisionId?: number | null;
  gitRepo?: string;
  gitBranch?: string;
  gitCommitSha?: string;
  gitPrNumber?: number | null;
  gitPrUrl?: string;
  gitFilePath?: string;
  status: SQLRolloutRunStatus;
  currentStageOrdinal: number;
  stageCount: number;
  pausedReason?: string | null;
  createdByUserId: number;
  createdByDisplayName?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  stages?: SQLRolloutStageView[];
};

export type SQLRolloutRunListResponse = {
  items: SQLRolloutRun[];
};

export type SQLRolloutCreateRequest = {
  pipelineId: number;
  title: string;
  description?: string;
  changeType: "database_ddl" | "database_dml";
  riskLevel?: "low" | "medium" | "high" | "critical";
  rollbackPlan?: string | null;
  sql: string;
};

export type SQLRolloutStageCompileRequest = {
  maxAffectedRows?: number | null;
  batchSize?: number | null;
  enableLocalRollback?: boolean | null;
  rollbackTtlHours?: number | null;
};

export type SQLRolloutStageApproveRequest = {
  expectedStagePlansDigestSha256: string;
  acknowledgeCriticalRisk?: boolean;
  comment?: string;
};

export type SQLRolloutStageExecuteRequest = {
  expectedStagePlansDigestSha256: string;
  totpCode?: string;
  confirmCanary?: boolean;
  freezeOverride?: boolean;
  freezeOverrideReason?: string;
};

export type SQLRolloutStageExecuteResponse = {
  rolloutRun: SQLRolloutRun;
  stageOrdinal: number;
  targetOrdinal: number;
  changeRequestId: number;
  execution: ChangeSQLExecution;
};
