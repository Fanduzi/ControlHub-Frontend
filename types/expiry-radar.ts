import type { PageInfo, ResourceType } from "@/types/resource";
import type { QueryAccessRequestKind } from "@/types/query-access-request";

export type ExpiryItemKind =
  | "tls_cert"
  | "machine_credential"
  | "query_access_grant";

export const EXPIRY_ITEM_KINDS: readonly ExpiryItemKind[] = [
  "tls_cert",
  "machine_credential",
  "query_access_grant",
];

export type ExpiryBucket =
  | "expired"
  | "1d"
  | "7d"
  | "14d"
  | "30d"
  | "expiring_1h"
  | "healthy";

export const EXPIRY_BUCKETS: readonly ExpiryBucket[] = [
  "expired",
  "1d",
  "7d",
  "14d",
  "30d",
  "expiring_1h",
  "healthy",
];

export type ExpiryRadarTLSMetadata = {
  targetHost: string;
  port: number;
  serverName: string;
  subjectCn: string;
  issuerCn: string;
  serialHex: string;
  fingerprintSha256: string;
  tlsVersion: string;
  notBefore: string | null;
  chainVerified: boolean;
  scanStatus: "ok" | "error";
  lastError: string | null;
  scannedAt: string;
};

export type ExpiryRadarCredentialMetadata = {
  principalId: number;
  principalName: string;
  principalKind: "personal" | "service";
  scopes: string[];
  lastUsedAt: string | null;
};

export type ExpiryRadarQueryGrantMetadata = {
  grantKind: QueryAccessRequestKind;
  databaseName: string;
  approvedDurationMinutes: number;
};

export type ExpiryRadarItem = {
  itemKind: ExpiryItemKind;
  itemId: number;
  displayName: string;
  resourceId: number | null;
  resourceType: ResourceType | null;
  environmentId: number | null;
  environmentSlug: string | null;
  environmentTier: string | null;
  ownerName: string | null;
  bucket: ExpiryBucket;
  expiresAt: string;
  daysRemaining: number;
  hoursRemaining: number;
  tls?: ExpiryRadarTLSMetadata;
  credential?: ExpiryRadarCredentialMetadata;
  queryGrant?: ExpiryRadarQueryGrantMetadata;
};

export type ExpiryRadarSummary = {
  total: number;
  expired: number;
  critical: number;
  warning: number;
  healthy: number;
  tlsCerts: number;
  machineCredentials: number;
  queryAccessGrants: number;
};

export type ExpiryRadarListQuery = {
  itemKind?: ExpiryItemKind;
  bucket?: ExpiryBucket;
  environmentId?: number;
  horizonDays?: number;
  page?: number;
  pageSize?: number;
};

export type ExpiryRadarListResponse = {
  summary: ExpiryRadarSummary;
  items: ExpiryRadarItem[];
  pageInfo: PageInfo;
};
