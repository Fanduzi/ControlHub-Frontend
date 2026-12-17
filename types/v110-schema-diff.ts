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
  tableNames?: string[];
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

export type SchemaDiffColumnMeta = {
  name: string;
  ordinalPosition: number;
  dataType: string;
  columnType: string;
  nullable: boolean;
  charset?: string;
  collation?: string;
  defaultKind: string;
  defaultValue?: string;
  autoIncrement?: boolean;
  generatedExpr?: string;
  extra?: string;
  identity?: string;
  comment?: string;
};

export type SchemaDiffIndexColumnMeta = {
  columnName?: string;
  expression?: string;
  subPart?: number | null;
  direction?: string;
  ordinalInKey: number;
};

export type SchemaDiffIndexMeta = {
  name: string;
  primary: boolean;
  unique: boolean;
  indexMethod?: string;
  columns: SchemaDiffIndexColumnMeta[];
  includedColumns?: string[];
  predicate?: string;
  valid: boolean;
};

export type SchemaDiffColumnDiff = {
  columnName: string;
  status: "added" | "modified" | "dropped";
  source?: SchemaDiffColumnMeta;
  target?: SchemaDiffColumnMeta;
  changes?: string[];
  destructive: boolean;
  risky: boolean;
};

export type SchemaDiffIndexDiff = {
  indexName: string;
  status: "added" | "modified" | "dropped";
  source?: SchemaDiffIndexMeta;
  target?: SchemaDiffIndexMeta;
  changes?: string[];
  destructive: boolean;
  risky: boolean;
};

export type SchemaDiffCombinedAlter = {
  sql: string;
  clauseCount: number;
  destructive: boolean;
  risky: boolean;
  compileEligible: boolean;
  suggestedExecutionMode?: string;
  previewOnlyReason?: string;
};

export type SchemaDiffTableDiff = {
  tableName: string;
  status: "missing_in_target" | "extra_in_target" | "modified";
  destructive: boolean;
  columnDiffs?: SchemaDiffColumnDiff[];
  indexDiffs?: SchemaDiffIndexDiff[];
  truncated?: boolean;
  summaryMessages?: string[];
  sourceCreateSql?: string;
  targetCreateSql?: string;
  combinedAlter?: SchemaDiffCombinedAlter;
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
  suggestedExecutionMode?: string;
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

type SchemaDiffCreateChangeBase = {
  sourceTargetId: number;
  sourceDatabase: string;
  sourceSchema?: string;
  targetTargetId: number;
  targetDatabase: string;
  targetSchema?: string;
  includeDestructive?: boolean;
  tablePrefix?: string;
  tableNames?: string[];
  expectedDiffSha256: string;
  title?: string;
  description?: string;
  rollbackPlan?: string | null;
  riskLevel?: "low" | "medium" | "high" | "critical";
  owningTeamId?: number | null;
};

export type SchemaDiffCreateChangeRequest = SchemaDiffCreateChangeBase &
  (
    | {
        selectedStatementOrdinal: number;
        selectedCombinedTable?: never;
      }
    | {
        selectedCombinedTable: string;
        selectedStatementOrdinal?: never;
      }
  );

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
  | "mask"
  | "delete_policy";

export type DisclosureDiscoveryMatchSource =
  | "column_name"
  | "column_comment"
  | "business_note"
  | "tags"
  | string;

export type DisclosureDiscoveryItem = {
  objectName: string;
  columnName: string;
  dataType: string;
  ruleId: string;
  category: string;
  confidence: string;
  reason: string;
  matchSource?: DisclosureDiscoveryMatchSource;
  businessNote?: string;
  matchedBusinessNote?: string;
  tags?: string[];
  policyState: DisclosureDiscoveryPolicyState;
  currentPolicyId?: number | null;
  currentMode: "raw_copy_allowed" | "masked_no_copy" | "blocked";
  actionable: boolean;
  allowedActions: string[];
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
  actionableUnconfiguredCount?: number;
  businessNoteMatchedCount?: number;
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
  policyId?: number;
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
  createdMaskedCount?: number;
  deletedPolicyCount: number;
  totalTightenedCount: number;
  totalAppliedCount?: number;
};
