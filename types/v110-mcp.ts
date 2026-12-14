import type { MachineScope } from "@/types/machine-principal";

export type MCPCapabilityItem = {
  action: string;
  toolName?: string;
  requiredScope?: string;
  enabled: boolean;
  notes?: string;
};

export type MCPHardDeniedItem = {
  action: string;
  reason: string;
};

export type MCPCapabilitiesResponse = {
  principalId: number;
  principalName?: string;
  personalOwnerId: number;
  grantedScopes: MachineScope[];
  nonProdSqlOnly: boolean;
  allowedActions: MCPCapabilityItem[];
  hardDeniedActions: MCPHardDeniedItem[];
  disclaimer: string;
};

export type DisclosureExplainColumn = {
  columnName: string;
  mode: "raw_copy_allowed" | "masked_no_copy" | "blocked";
  copyAllowed: boolean;
  reason: "explicit_policy" | "fail_closed_default";
};

export type DisclosureExplainResponse = {
  targetResourceId: number;
  engine: string;
  databaseName: string;
  schemaName?: string;
  tableName: string;
  visibilityScope: "full_admin" | "shareable_only";
  defaultPolicy: "fail_closed_blocked";
  hiddenColumnsNotice?: string;
  columns: DisclosureExplainColumn[];
};
