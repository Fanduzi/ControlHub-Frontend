import type { ChangeRequest } from "@/types/change";
import type { ChangeSQLPrecheck } from "@/types/change-sql-precheck";

export type SchemaDiffRequest = {
  sourceTargetId: number;
  sourceDatabase: string;
  sourceSchema?: string;
  targetTargetId: number;
  targetDatabase: string;
  targetSchema?: string;
  includeDestructive?: boolean;
  tablePrefix?: string;
};

export type SchemaDiffEndpointSummary = {
  targetResourceId: number;
  displayName?: string;
  engine: string;
  environmentTier?: string | null;
  database: string;
  schema?: string;
  tableCount: number;
};

export type SchemaDiffColumnDiff = {
  columnName: string;
  status: "missing_in_target" | "extra_in_target" | "modified";
  sourceType?: string;
  targetType?: string;
  details?: string[];
};

export type SchemaDiffIndexDiff = {
  indexName: string;
  status: "missing_in_target" | "extra_in_target" | "modified";
  details?: string[];
};

export type SchemaDiffTableDiff = {
  tableName: string;
  status: "missing_in_target" | "extra_in_target" | "modified";
  columnDiffs?: SchemaDiffColumnDiff[];
  indexDiffs?: SchemaDiffIndexDiff[];
  warningNotes?: string[];
};

export type SchemaDiffSynthesizedStatement = {
  ordinal: number;
  tableName: string;
  operationKind: string;
  sql: string;
  destructive: boolean;
  risky: boolean;
  compileEligible: boolean;
  previewOnlyReason?: string;
  suggestedExecutionMode: string;
  notes?: string[];
};

export type SchemaDiffResponse = {
  contractVersion: string;
  engineFamily: string;
  includeDestructive: boolean;
  visibilityFiltered?: boolean;
  source: SchemaDiffEndpointSummary;
  target: SchemaDiffEndpointSummary;
  sourceTruncated: boolean;
  targetTruncated: boolean;
  truncated: boolean;
  truncationReason?: string;
  tablesMissingInTarget: number;
  tablesModified: number;
  tablesExtraInTarget: number;
  diffSha256: string;
  tableDiffs: SchemaDiffTableDiff[];
  statements: SchemaDiffSynthesizedStatement[];
};

export type SchemaDiffCreateChangeRequest = {
  sourceTargetId: number;
  sourceDatabase: string;
  sourceSchema?: string;
  targetTargetId: number;
  targetDatabase: string;
  targetSchema?: string;
  includeDestructive?: boolean;
  expectedDiffSha256: string;
  selectedStatementOrdinal: number;
  title?: string;
  description?: string;
  rollbackPlan?: string | null;
  riskLevel?: "low" | "medium" | "high" | "critical";
  owningTeamId?: number | null;
};

export type SchemaDiffCreateChangeResponse = {
  change: ChangeRequest;
  precheck: ChangeSQLPrecheck;
  suggestedExecutionMode: string;
  diffSha256: string;
};

export type DisclosureDiscoveryRequest = {
  targetResourceId: number;
  databaseName: string;
  schemaName?: string;
};

export type DisclosureDiscoveryPolicyState =
  | "exposed_raw"
  | "unconfigured_blocked"
  | "already_masked";

export type DisclosureDiscoveryApplyAction =
  | "tighten_to_masked"
  | "delete_policy";

export type DisclosureDiscoveryItem = {
  objectName: string;
  columnName: string;
  dataType: string;
  ruleId: string;
  category: string;
  confidence: string;
  reason: string;
  policyState: DisclosureDiscoveryPolicyState;
  currentPolicyId?: number | null;
  currentMode: "raw_copy_allowed" | "masked_no_copy" | "blocked";
  actionable: boolean;
  allowedActions: DisclosureDiscoveryApplyAction[];
  recommendedAction: string;
};

export type DisclosureDiscoverySummary = {
  scannedTables: number;
  scannedColumns: number;
  sensitiveColumns: number;
  exposedRawCount: number;
  unconfiguredBlockedCount: number;
  alreadyMaskedCount: number;
  actionableExposedRawCount: number;
};

export type DisclosureDiscoveryResponse = {
  ruleVersion: string;
  targetResourceId: number;
  engine: string;
  databaseName: string;
  schemaName?: string;
  truncated: boolean;
  scanSha256: string;
  summary: DisclosureDiscoverySummary;
  items: DisclosureDiscoveryItem[];
};

export type DisclosureDiscoveryApplyItem = {
  policyId: number;
  objectName: string;
  columnName: string;
  action: DisclosureDiscoveryApplyAction;
};

export type DisclosureDiscoveryApplyRequest = {
  targetResourceId: number;
  databaseName: string;
  schemaName?: string;
  expectedScanSha256: string;
  items: DisclosureDiscoveryApplyItem[];
};

export type DisclosureDiscoveryApplyResponse = {
  updatedToMaskedCount: number;
  deletedPolicyCount: number;
  totalTightenedCount: number;
};
