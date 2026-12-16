export type KmsProvider = "env" | "vault_transit" | "aws_kms" | "http_kms";

export type KmsLegacyProvider = "vault_transit" | "aws_kms" | "http_kms";

export type EnvelopeVersion = "cv1" | "ev1";

export const VAULT_SEALED_SECRET_TABLES = [
  "query_credential_secrets",
  "governance_webhooks",
  "user_mfa_totp",
  "alert_integrations",
  "runbook_targets",
  "im_callback_configs",
  "ci_integrations",
  "db_diagnostic_credentials",
  "db_execution_credentials",
  "gitops_sql_integrations",
] as const;

export type VaultSealedSecretTable =
  (typeof VAULT_SEALED_SECRET_TABLES)[number];

export interface VaultTableSecretInventory {
  table: string;
  totalCount: number;
  primaryCount: number;
  legacyCount: number;
}

export interface KmsStatusResponse {
  provider: KmsProvider;
  legacyProvider?: KmsLegacyProvider;
  activeEnvelopeVersion: EnvelopeVersion;
  primaryKeyId: string;
  derivedFallback: boolean;
  localLegacyKeyCount: number;
  unwrapCacheTtlSeconds: number;
  healthy: boolean;
  keyVersion?: string;
  keyState?: string;
  healthLatencyMs: number;
  healthMessage: string;
  checkedAt: string;
  tables: VaultTableSecretInventory[];
  totalSecrets: number;
  totalLegacySecrets: number;
}

export interface KmsSelfTestResponse {
  provider: KmsProvider;
  keyId: string;
  passed: boolean;
  latencyMs: number;
  message: string;
  testedAt: string;
}

export interface VaultTableRewrapResult {
  table: string;
  totalCount: number;
  rewrappedCount: number;
  skippedCount: number;
}

export interface UnifiedVaultRewrapResult {
  provider: KmsProvider;
  activeEnvelopeVersion: EnvelopeVersion;
  primaryKeyId: string;
  totalCount: number;
  rewrappedCount: number;
  skippedCount: number;
  tables: VaultTableRewrapResult[];
}
