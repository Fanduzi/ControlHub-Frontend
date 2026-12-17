import type {
  SQLPrecheckFindingCategory,
  SQLPrecheckRiskLevel,
  SQLPrecheckRuleCode,
} from "@/types/change-sql-precheck";

export type SQLAuditRuleSeverity = SQLPrecheckRiskLevel;

export type SQLAuditRuleCategory = SQLPrecheckFindingCategory;

export type SQLAuditRuleSource =
  | "builtin"
  | "global_override"
  | "environment_override";

export type SQLAuditRulePreset =
  | "default"
  | "dev_relaxed"
  | "staging_standard"
  | "prod_strict";

export type SQLAuditRuleEffectiveItem = {
  ruleCode: SQLPrecheckRuleCode;
  category: SQLAuditRuleCategory;
  locked: boolean;
  defaultEnabled: boolean;
  defaultSeverity: SQLAuditRuleSeverity;
  defaultThresholdInt: number | null;
  minThresholdInt: number | null;
  maxThresholdInt: number | null;
  enabled: boolean;
  severity: SQLAuditRuleSeverity;
  thresholdInt: number | null;
  source: SQLAuditRuleSource;
  updatedAt: string | null;
};

export type SQLAuditRulePolicyResponse = {
  environmentId: number;
  environmentName: string;
  isGlobalDefault: boolean;
  rules: SQLAuditRuleEffectiveItem[];
};

export type SQLAuditRuleOverrideInput = {
  ruleCode: SQLPrecheckRuleCode;
  enabled: boolean;
  severity: SQLAuditRuleSeverity;
  thresholdInt?: number | null;
};

export type UpdateSQLAuditRulesRequest = {
  environmentId: number;
  rules: SQLAuditRuleOverrideInput[];
};

export type ResetSQLAuditRulesRequest = {
  environmentId: number;
  preset: SQLAuditRulePreset;
};

export const SQL_AUDIT_RULE_SEVERITIES: readonly SQLAuditRuleSeverity[] = [
  "low",
  "medium",
  "high",
  "critical",
] as const;

export const SQL_AUDIT_RULE_CATEGORIES: readonly SQLAuditRuleCategory[] = [
  "security",
  "destructive",
  "availability",
  "transaction",
  "schema",
  "performance",
  "compatibility",
  "syntax",
] as const;

export const SQL_AUDIT_RULE_PRESETS: readonly SQLAuditRulePreset[] = [
  "dev_relaxed",
  "staging_standard",
  "prod_strict",
  "default",
] as const;
