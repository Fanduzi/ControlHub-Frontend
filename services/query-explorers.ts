import { apiClient } from "@/services/api-client";

export type RedisTreeDelimiter = ":" | "_" | "-";

export interface RedisTreeFolder {
  prefix: string;
  name: string;
  keyCount: number | null;
  virtual: boolean;
}

export interface RedisTreeLeaf {
  key: string;
  name: string;
  type: string;
  ttlSeconds: number | null;
  allowedCommands?: string[];
  defaultHashField?: string;
}

export interface RedisKeyTreeResponse {
  mode: "tree";
  prefix: string;
  delimiter: string;
  nextCursor: string;
  keys: string[];
  truncated: boolean;
  folders: RedisTreeFolder[];
  leaves: RedisTreeLeaf[];
}

export interface BrowseRedisKeyTreeParams {
  prefix?: string;
  delimiter?: RedisTreeDelimiter;
  cursor?: string;
  maxKeys?: number;
}

export function browseRedisKeyTree(
  targetId: number,
  params: BrowseRedisKeyTreeParams = {},
  signal?: AbortSignal,
): Promise<RedisKeyTreeResponse> {
  const qs = new URLSearchParams({ mode: "tree" });
  if (params.prefix !== undefined && params.prefix !== "") {
    qs.set("prefix", params.prefix);
  }
  if (params.delimiter) {
    qs.set("delimiter", params.delimiter);
  }
  if (params.cursor && params.cursor !== "0") {
    qs.set("cursor", params.cursor);
  }
  if (typeof params.maxKeys === "number" && Number.isFinite(params.maxKeys)) {
    qs.set("maxKeys", String(Math.max(1, Math.min(100, Math.trunc(params.maxKeys)))));
  }
  return apiClient<RedisKeyTreeResponse>(
    `/query-targets/${targetId}/redis/keys?${qs.toString()}`,
    signal ? { signal } : undefined,
  );
}

/**
 * Picks a safe, strictly read-only Redis command draft for a leaf key based on
 * its reported Redis TYPE, an explicit allowed command allowlist, and an
 * optional approved default hash field. When `allowedCommands` is omitted or
 * empty (unknown authority), ALWAYS uses the conservative `GET <key>` fallback
 * so unauthorized commands (e.g. `HGETALL` on a field-scoped hash) are never
 * drafted.
 */
export function buildSmartRedisDraft(
  key: string,
  keyType?: string | null,
  allowedCommands?: readonly string[],
  defaultHashField?: string | null,
): string {
  if (!allowedCommands || allowedCommands.length === 0) {
    return `GET ${key}`;
  }
  const allowedUpper = new Set(
    allowedCommands.map((cmd) => cmd.trim().toUpperCase()),
  );
  const normalizedType = (keyType ?? "").trim().toLowerCase();
  const trimmedField = (defaultHashField ?? "").trim();

  switch (normalizedType) {
    case "hash":
      if (allowedUpper.has("HGETALL")) {
        return `HGETALL ${key}`;
      }
      if (allowedUpper.has("HGET") && trimmedField.length > 0) {
        return `HGET ${key} ${trimmedField}`;
      }
      break;
    case "list":
      if (allowedUpper.has("LRANGE")) {
        return `LRANGE ${key} 0 20`;
      }
      break;
    case "set":
      if (allowedUpper.has("SMEMBERS")) {
        return `SMEMBERS ${key}`;
      }
      break;
    case "zset":
      if (allowedUpper.has("ZRANGE")) {
        return `ZRANGE ${key} 0 20 WITHSCORES`;
      }
      break;
    case "string":
      if (allowedUpper.has("GET")) {
        return `GET ${key}`;
      }
      break;
  }

  if (allowedUpper.has("GET")) {
    return `GET ${key}`;
  }
  if (allowedUpper.has("HGETALL")) {
    return `HGETALL ${key}`;
  }
  if (allowedUpper.has("HGET") && trimmedField.length > 0) {
    return `HGET ${key} ${trimmedField}`;
  }
  if (allowedUpper.has("LRANGE")) {
    return `LRANGE ${key} 0 20`;
  }
  if (allowedUpper.has("SMEMBERS")) {
    return `SMEMBERS ${key}`;
  }
  if (allowedUpper.has("ZRANGE")) {
    return `ZRANGE ${key} 0 20 WITHSCORES`;
  }
  if (allowedUpper.has("TTL")) {
    return `TTL ${key}`;
  }
  if (allowedUpper.has("TYPE")) {
    return `TYPE ${key}`;
  }
  return `GET ${key}`;
}

export interface MongoCollectionFieldInfo {
  name: string;
  disclosureMode: string;
  filterable: boolean;
}

export interface MongoCollectionIndexKey {
  field: string;
  direction: string;
  filterable: boolean;
}

export interface MongoCollectionIndexInfo {
  name: string;
  keys: MongoCollectionIndexKey[];
  unique: boolean;
  sparse: boolean;
  compound: boolean;
  partial: boolean;
  ttlSeconds: number | null;
}

export interface MongoCollectionInfo {
  name: string;
  fields: MongoCollectionFieldInfo[];
  indexesAvailable: boolean;
  hiddenUnapprovedIndexCount: number;
  indexes: MongoCollectionIndexInfo[];
  statsAvailable: boolean;
  estimatedDocuments: number | null;
  storageBytes: number | null;
}

export interface MongoCollectionsResponse {
  database: string;
  allowAggregate: boolean;
  collections: MongoCollectionInfo[];
}

export function listMongoCollections(
  targetId: number,
  signal?: AbortSignal,
): Promise<MongoCollectionsResponse> {
  return apiClient<MongoCollectionsResponse>(
    `/query-targets/${targetId}/mongo/collections`,
    signal ? { signal } : undefined,
  );
}

export interface ClickHouseSchemaColumn {
  name: string;
  type: string;
  defaultKind: string;
  comment: string;
  disclosureMode: string;
}

export interface ClickHouseSchemaTable {
  name: string;
  engine: string;
  sortingKey: string;
  partitionKey: string;
  primaryKey: string;
  totalRows: number;
  totalBytes: number;
  worksheet: boolean;
  columns: ClickHouseSchemaColumn[];
}

export interface ClickHouseSchemaResponse {
  generation: string;
  database: string;
  tables: ClickHouseSchemaTable[];
}

export function getClickHouseSchema(
  targetId: number,
  signal?: AbortSignal,
): Promise<ClickHouseSchemaResponse> {
  return apiClient<ClickHouseSchemaResponse>(
    `/query-targets/${targetId}/clickhouse/schema`,
    signal ? { signal } : undefined,
  );
}

export interface ClickHousePartitionInfo {
  partitionId: string;
  partition: string;
  partCount: number;
  rows: number;
  bytesOnDisk: number;
  uncompressedBytes: number;
  minTime: string | null;
  maxTime: string | null;
}

export interface ClickHousePartitionsResponse {
  generation: string;
  database: string;
  table: string;
  partitionsAvailable: boolean;
  truncated: boolean;
  totalActiveParts: number;
  totalActiveRows: number;
  totalActiveBytes: number;
  partitions: ClickHousePartitionInfo[];
}

export function listClickHousePartitions(
  targetId: number,
  table: string,
  params: { limit?: number } = {},
  signal?: AbortSignal,
): Promise<ClickHousePartitionsResponse> {
  const qs = new URLSearchParams({ table });
  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    qs.set("limit", String(Math.max(1, Math.min(100, Math.trunc(params.limit)))));
  }
  return apiClient<ClickHousePartitionsResponse>(
    `/query-targets/${targetId}/clickhouse/partitions?${qs.toString()}`,
    signal ? { signal } : undefined,
  );
}

export function formatExplorerBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return "—";
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
