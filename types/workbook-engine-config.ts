export type WorkbookEngineType = "clickhouse" | "redis" | "mongodb";

export type WorkbookEngineEnvironmentPolicy =
  | "disabled"
  | "non_prod_only"
  | "all_environments";

export type WorkbookEngineSecretSource = "managed" | "env" | "unconfigured";

export type WorkbookEngineConfigUpsertInput = {
  engine: WorkbookEngineType;
  credentialRef: string;
  environmentPolicy: WorkbookEngineEnvironmentPolicy;
  enabled: boolean;
  config: Record<string, unknown>;
};

export type WorkbookEngineConfigSummary = {
  resourceId: number;
  resourceName: string;
  environmentSlug: string;
  engine: WorkbookEngineType;
  credentialRef: string;
  environmentPolicy: WorkbookEngineEnvironmentPolicy;
  enabled: boolean;
  version: number;
  secretSource: WorkbookEngineSecretSource;
  config: Record<string, unknown>;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type WorkbookEngineConfigListResponse = {
  items: WorkbookEngineConfigSummary[];
};
