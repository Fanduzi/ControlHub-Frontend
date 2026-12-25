import type { SQLExecMode } from "@/types/sql-execution";

export const PENDING_QUERY_SQL_STORAGE_KEY = "controlhub.ai.pending-query-sql.v1" as const;
export const PENDING_CHANGE_SQL_STORAGE_KEY = "controlhub.ai.pending-change-sql.v1" as const;
export const PENDING_SQL_EXEC_PLAN_DRAFT_STORAGE_KEY =
  "controlhub.sql-exec.pending-plan-draft.v1" as const;

const VALID_SQL_EXEC_MODE_SET = new Set<string>([
  "dml_single_tx",
  "dml_batched",
  "mysql_instant",
  "mysql_inplace",
  "mysql_ghost",
  "tidb_native_ddl",
  "pg_safe_ddl",
  "pg_repack",
  "throttled_archive",
  "ghost_orphan_cleanup",
] satisfies readonly SQLExecMode[]);

const PENDING_SQL_MAX_AGE_MS = 5 * 60 * 1000;
const PENDING_SQL_EXEC_PLAN_DRAFT_MAX_AGE_MS = 30 * 60 * 1000;
const PENDING_SQL_MAX_UTF8_BYTES = 16 * 1024;
export const ARCHIVE_WHERE_MAX_UTF8_BYTES = 8192;
export const CHANGE_DESCRIPTION_MAX_CHARS = 8000;

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}
const CHANGE_DESCRIPTION_TRUNCATION_SUFFIX =
  "\n-- ... [truncated to 8,000-character limit]";
const CHANGE_DESCRIPTION_TRUNCATION_SUFFIX_RUNES = Array.from(
  CHANGE_DESCRIPTION_TRUNCATION_SUFFIX,
);

export interface BoundedChangeDescriptionResult {
  text: string;
  truncated: boolean;
  originalLength: number;
}

/**
 * Normalizes line endings to LF, keeps valid <= 8,000-rune drafts verbatim,
 * and cleanly bounds oversized drafts by Unicode code points (matching Go's
 * utf8.RuneCountInString) without splitting UTF-16 surrogate pairs.
 */
export function boundChangeDescriptionDraft(
  raw: string,
  maxChars = CHANGE_DESCRIPTION_MAX_CHARS,
): BoundedChangeDescriptionResult {
  const normalized = raw.replace(/\r\n?/g, "\n").trim();
  const runes = Array.from(normalized);
  const originalLength = runes.length;
  if (originalLength <= maxChars) {
    return { text: normalized, truncated: false, originalLength };
  }
  const suffixRunes = CHANGE_DESCRIPTION_TRUNCATION_SUFFIX_RUNES;
  const suffix =
    maxChars > suffixRunes.length ? CHANGE_DESCRIPTION_TRUNCATION_SUFFIX : "";
  const budget = Math.max(0, maxChars - (suffix ? suffixRunes.length : 0));
  const head = runes.slice(0, budget).join("").trimEnd();
  return {
    text: head
      ? `${head}${suffix}`
      : Array.from(suffix.trimStart()).slice(0, maxChars).join(""),
    truncated: true,
    originalLength,
  };
}

export interface PendingSqlQueryBinding {
  targetId: number;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
}

export type ChangeDraftSource =
  | "ai"
  | "pg_advisor"
  | "query_workbench"
  | "health_profile"
  | "maintenance_archive"
  | "maintenance_ghost_cleanup";

export interface PendingArchivePlanDraft {
  execCredentialId?: number;
  archiveAction: "purge" | "copy_then_delete";
  archiveTargetTable?: string;
  tableName: string;
  wherePredicate: string;
  recommendedBatchSize?: number;
  recommendedSleepMs?: number;
  estimatedRows?: number;
  indexUsed?: string;
}

export interface PendingGhostCleanupPlanDraft {
  tables: Array<{ databaseName: string; tableName: string }>;
  minCooldownHours?: number;
  drainLargeTables?: boolean;
  drainBatchSize?: number;
  drainSleepMs?: number;
}

export interface PendingChangeDraftMeta {
  title?: string | null;
  description?: string | null;
  source?: ChangeDraftSource | null;
  engine?: string | null;
  targetId?: number | null;
  database?: string | null;
  inventoryLabel?: string | null;
  schema?: string | null;
  changeType?: "database_ddl" | "database_dml" | null;
  executionKind?: "managed_sql" | "manual" | null;
  executionMode?: SQLExecMode | null;
  repackTarget?: string | null;
  archiveDraft?: PendingArchivePlanDraft | null;
  ghostCleanupDraft?: PendingGhostCleanupPlanDraft | null;
}

export interface PendingSqlExecPlanDraft {
  changeId: number;
  executionMode: SQLExecMode;
  repackTarget?: string;
  database?: string;
  schema?: string;
  archiveDraft?: PendingArchivePlanDraft;
  ghostCleanupDraft?: PendingGhostCleanupPlanDraft;
  ts: number;
}

export interface PendingSqlHandoff {
  sql: string;
  ts: number;
  truncated?: boolean;
  queryBinding?: PendingSqlQueryBinding;
  changeMeta?: PendingChangeDraftMeta;
}

export function scopedPendingQuerySqlKey(scope: string): string {
  return `${PENDING_QUERY_SQL_STORAGE_KEY}:${scope}`;
}

export function scopedPendingChangeSqlKey(scope: string): string {
  return `${PENDING_CHANGE_SQL_STORAGE_KEY}:${scope}`;
}

function sanitizePendingQueryBinding(
  raw: unknown,
): PendingSqlQueryBinding | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<PendingSqlQueryBinding>;
  if (
    typeof candidate.targetId !== "number" ||
    !Number.isSafeInteger(candidate.targetId) ||
    candidate.targetId <= 0
  ) {
    return null;
  }
  return {
    targetId: candidate.targetId,
    ...(typeof candidate.engine === "string" || candidate.engine === null
      ? { engine: candidate.engine }
      : {}),
    ...(typeof candidate.database === "string" || candidate.database === null
      ? { database: candidate.database }
      : {}),
    ...(typeof candidate.schema === "string" || candidate.schema === null
      ? { schema: candidate.schema }
      : {}),
  };
}

function sanitizePendingArchiveDraft(
  raw: unknown,
): PendingArchivePlanDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<PendingArchivePlanDraft>;
  if (
    candidate.archiveAction !== "purge" &&
    candidate.archiveAction !== "copy_then_delete"
  ) {
    return null;
  }
  const tableName =
    typeof candidate.tableName === "string"
      ? candidate.tableName.trim().slice(0, 128)
      : "";
  const wherePredicate =
    typeof candidate.wherePredicate === "string"
      ? candidate.wherePredicate.trim()
      : "";
  if (
    !tableName ||
    !wherePredicate ||
    utf8ByteLength(wherePredicate) > ARCHIVE_WHERE_MAX_UTF8_BYTES
  ) {
    return null;
  }
  const out: PendingArchivePlanDraft = {
    archiveAction: candidate.archiveAction,
    tableName,
    wherePredicate,
  };
  if (
    typeof candidate.execCredentialId === "number" &&
    Number.isSafeInteger(candidate.execCredentialId) &&
    candidate.execCredentialId > 0
  ) {
    out.execCredentialId = candidate.execCredentialId;
  }
  if (
    candidate.archiveAction === "copy_then_delete" &&
    typeof candidate.archiveTargetTable === "string"
  ) {
    const trimmedTarget = candidate.archiveTargetTable.trim().slice(0, 128);
    if (trimmedTarget) out.archiveTargetTable = trimmedTarget;
  }
  if (
    typeof candidate.recommendedBatchSize === "number" &&
    Number.isSafeInteger(candidate.recommendedBatchSize) &&
    candidate.recommendedBatchSize >= 10 &&
    candidate.recommendedBatchSize <= 10000
  ) {
    out.recommendedBatchSize = candidate.recommendedBatchSize;
  }
  if (
    typeof candidate.recommendedSleepMs === "number" &&
    Number.isSafeInteger(candidate.recommendedSleepMs) &&
    candidate.recommendedSleepMs >= 0 &&
    candidate.recommendedSleepMs <= 10000
  ) {
    out.recommendedSleepMs = candidate.recommendedSleepMs;
  }
  if (
    typeof candidate.estimatedRows === "number" &&
    Number.isFinite(candidate.estimatedRows) &&
    candidate.estimatedRows >= 0
  ) {
    out.estimatedRows = Math.floor(candidate.estimatedRows);
  }
  if (typeof candidate.indexUsed === "string" && candidate.indexUsed.trim()) {
    out.indexUsed = candidate.indexUsed.trim().slice(0, 128);
  }
  return out;
}

const GHOST_ORPHAN_TABLE_RE = /^_(.+)_(gho|ghc|del)$/;

function sanitizePendingGhostCleanupDraft(
  raw: unknown,
): PendingGhostCleanupPlanDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<PendingGhostCleanupPlanDraft>;
  if (!Array.isArray(candidate.tables) || candidate.tables.length === 0) {
    return null;
  }
  const tables: Array<{ databaseName: string; tableName: string }> = [];
  const seen = new Set<string>();
  for (const item of candidate.tables) {
    if (!item || typeof item !== "object") continue;
    const db =
      typeof item.databaseName === "string"
        ? item.databaseName.trim().slice(0, 128)
        : "";
    const tbl =
      typeof item.tableName === "string"
        ? item.tableName.trim().slice(0, 128)
        : "";
    if (!db || !tbl || !GHOST_ORPHAN_TABLE_RE.test(tbl)) continue;
    const key = `${db.toLowerCase()}.${tbl.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tables.push({ databaseName: db, tableName: tbl });
    if (tables.length >= 20) break;
  }
  if (tables.length === 0) return null;
  const out: PendingGhostCleanupPlanDraft = { tables };
  if (
    typeof candidate.minCooldownHours === "number" &&
    Number.isSafeInteger(candidate.minCooldownHours) &&
    candidate.minCooldownHours >= 24 &&
    candidate.minCooldownHours <= 720
  ) {
    out.minCooldownHours = candidate.minCooldownHours;
  }
  if (typeof candidate.drainLargeTables === "boolean") {
    out.drainLargeTables = candidate.drainLargeTables;
  }
  if (
    typeof candidate.drainBatchSize === "number" &&
    Number.isSafeInteger(candidate.drainBatchSize) &&
    candidate.drainBatchSize >= 100 &&
    candidate.drainBatchSize <= 10000
  ) {
    out.drainBatchSize = candidate.drainBatchSize;
  }
  if (
    typeof candidate.drainSleepMs === "number" &&
    Number.isSafeInteger(candidate.drainSleepMs) &&
    candidate.drainSleepMs >= 0 &&
    candidate.drainSleepMs <= 5000
  ) {
    out.drainSleepMs = candidate.drainSleepMs;
  }
  return out;
}

function sanitizePendingChangeMeta(
  raw: unknown,
): PendingChangeDraftMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<PendingChangeDraftMeta>;
  const out: PendingChangeDraftMeta = {};
  if (candidate.targetId !== undefined && candidate.targetId !== null) {
    if (
      typeof candidate.targetId !== "number" ||
      !Number.isSafeInteger(candidate.targetId) ||
      candidate.targetId <= 0
    ) {
      return null;
    }
    out.targetId = candidate.targetId;
  }
  if (candidate.title !== undefined && candidate.title !== null) {
    if (typeof candidate.title !== "string") return null;
    const trimmedTitle = candidate.title.trim().slice(0, 200);
    if (trimmedTitle) out.title = trimmedTitle;
  }
  if (candidate.description !== undefined && candidate.description !== null) {
    if (typeof candidate.description !== "string") return null;
    const trimmedDesc = candidate.description.trim().slice(0, 2000);
    if (trimmedDesc) out.description = trimmedDesc;
  }
  if (candidate.source !== undefined && candidate.source !== null) {
    if (
      candidate.source !== "ai" &&
      candidate.source !== "pg_advisor" &&
      candidate.source !== "query_workbench" &&
      candidate.source !== "health_profile" &&
      candidate.source !== "maintenance_archive" &&
      candidate.source !== "maintenance_ghost_cleanup"
    ) {
      return null;
    }
    out.source = candidate.source;
  }
  if (candidate.engine !== undefined && candidate.engine !== null) {
    if (typeof candidate.engine !== "string") return null;
    const trimmedEngine = candidate.engine.trim().toLowerCase().slice(0, 32);
    if (trimmedEngine) out.engine = trimmedEngine;
  }
  if (candidate.database !== undefined && candidate.database !== null) {
    if (typeof candidate.database !== "string") return null;
    const trimmedDb = candidate.database.trim().slice(0, 128);
    if (trimmedDb) out.database = trimmedDb;
  }
  if (
    candidate.inventoryLabel !== undefined &&
    candidate.inventoryLabel !== null
  ) {
    if (typeof candidate.inventoryLabel !== "string") return null;
    const trimmedLabel = candidate.inventoryLabel.trim().slice(0, 128);
    if (trimmedLabel) out.inventoryLabel = trimmedLabel;
  }
  if (candidate.schema !== undefined && candidate.schema !== null) {
    if (typeof candidate.schema !== "string") return null;
    const trimmedSchema = candidate.schema.trim().slice(0, 128);
    if (trimmedSchema) out.schema = trimmedSchema;
  }
  if (candidate.changeType !== undefined && candidate.changeType !== null) {
    if (
      candidate.changeType !== "database_ddl" &&
      candidate.changeType !== "database_dml"
    ) {
      return null;
    }
    out.changeType = candidate.changeType;
  }
  if (candidate.executionKind !== undefined && candidate.executionKind !== null) {
    if (
      candidate.executionKind !== "managed_sql" &&
      candidate.executionKind !== "manual"
    ) {
      return null;
    }
    out.executionKind = candidate.executionKind;
  }
  if (candidate.executionMode !== undefined && candidate.executionMode !== null) {
    if (
      typeof candidate.executionMode !== "string" ||
      !VALID_SQL_EXEC_MODE_SET.has(candidate.executionMode)
    ) {
      return null;
    }
    out.executionMode = candidate.executionMode;
  }
  if (candidate.repackTarget !== undefined && candidate.repackTarget !== null) {
    if (typeof candidate.repackTarget !== "string") return null;
    const trimmedTarget = candidate.repackTarget.trim().slice(0, 256);
    if (trimmedTarget) out.repackTarget = trimmedTarget;
  }
  if (candidate.archiveDraft !== undefined && candidate.archiveDraft !== null) {
    const parsedArchive = sanitizePendingArchiveDraft(candidate.archiveDraft);
    if (!parsedArchive) return null;
    out.archiveDraft = parsedArchive;
  }
  if (
    candidate.ghostCleanupDraft !== undefined &&
    candidate.ghostCleanupDraft !== null
  ) {
    const parsedGhost = sanitizePendingGhostCleanupDraft(
      candidate.ghostCleanupDraft,
    );
    if (!parsedGhost) return null;
    out.ghostCleanupDraft = parsedGhost;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function saveScopedPendingSql(
  keyFn: (scope: string) => string,
  sql: string,
  scope: string | null,
  queryBinding?: PendingSqlQueryBinding | null,
  changeMeta?: PendingChangeDraftMeta | null,
): boolean {
  if (typeof window === "undefined" || !scope) return false;
  const trimmed = sql.trim();
  if (
    !trimmed ||
    utf8ByteLength(trimmed) > PENDING_SQL_MAX_UTF8_BYTES
  ) {
    return false;
  }
  let sanitizedBinding: PendingSqlQueryBinding | undefined;
  if (queryBinding !== undefined) {
    const parsedBinding = sanitizePendingQueryBinding(queryBinding);
    if (!parsedBinding) return false;
    sanitizedBinding = parsedBinding;
  }
  let sanitizedChangeMeta: PendingChangeDraftMeta | undefined;
  if (changeMeta !== undefined && changeMeta !== null) {
    const parsedMeta = sanitizePendingChangeMeta(changeMeta);
    if (!parsedMeta) return false;
    sanitizedChangeMeta = parsedMeta;
  }
  try {
    const payload: PendingSqlHandoff = {
      sql: trimmed,
      ts: Date.now(),
      ...(sanitizedBinding ? { queryBinding: sanitizedBinding } : {}),
      ...(sanitizedChangeMeta ? { changeMeta: sanitizedChangeMeta } : {}),
    };
    window.sessionStorage.setItem(keyFn(scope), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function removeScopedStorageKey(storageKey: string): void {
  try {
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors cleanly.
  }
}

function readScopedPendingSql(
  keyFn: (scope: string) => string,
  scope: string | null,
  removeOnSuccess: boolean,
): PendingSqlHandoff | null {
  if (typeof window === "undefined" || !scope) return null;
  const storageKey = keyFn(scope);
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    if (removeOnSuccess) {
      removeScopedStorageKey(storageKey);
    }
    const parsed = JSON.parse(raw) as Partial<PendingSqlHandoff> | null;
    if (
      !parsed ||
      typeof parsed.sql !== "string" ||
      typeof parsed.ts !== "number" ||
      !Number.isFinite(parsed.ts)
    ) {
      removeScopedStorageKey(storageKey);
      return null;
    }
    const trimmed = parsed.sql.trim();
    if (
      !trimmed ||
      new TextEncoder().encode(trimmed).byteLength > PENDING_SQL_MAX_UTF8_BYTES
    ) {
      removeScopedStorageKey(storageKey);
      return null;
    }
    if (Date.now() - parsed.ts > PENDING_SQL_MAX_AGE_MS) {
      removeScopedStorageKey(storageKey);
      return null;
    }
    let queryBinding: PendingSqlQueryBinding | undefined;
    if ("queryBinding" in parsed && parsed.queryBinding !== undefined) {
      const sanitized = sanitizePendingQueryBinding(parsed.queryBinding);
      if (!sanitized) {
        removeScopedStorageKey(storageKey);
        return null;
      }
      queryBinding = sanitized;
    }
    let changeMeta: PendingChangeDraftMeta | undefined;
    if ("changeMeta" in parsed && parsed.changeMeta !== undefined) {
      const sanitizedMeta = sanitizePendingChangeMeta(parsed.changeMeta);
      if (!sanitizedMeta) {
        removeScopedStorageKey(storageKey);
        return null;
      }
      changeMeta = sanitizedMeta;
    }
    return {
      sql: trimmed,
      ts: parsed.ts,
      ...(parsed.truncated === true ? { truncated: true } : {}),
      ...(queryBinding ? { queryBinding } : {}),
      ...(changeMeta ? { changeMeta } : {}),
    };
  } catch {
    removeScopedStorageKey(storageKey);
    return null;
  }
}

export function savePendingQuerySql(
  sql: string,
  scope: string | null,
  queryBinding?: PendingSqlQueryBinding | null,
): boolean {
  return saveScopedPendingSql(scopedPendingQuerySqlKey, sql, scope, queryBinding);
}

export function peekPendingQuerySql(
  scope: string | null,
): PendingSqlHandoff | null {
  return readScopedPendingSql(scopedPendingQuerySqlKey, scope, false);
}

export function clearPendingQuerySql(scope: string | null): void {
  if (typeof window === "undefined" || !scope) return;
  removeScopedStorageKey(scopedPendingQuerySqlKey(scope));
}

export function consumePendingQuerySql(
  scope: string | null,
): PendingSqlHandoff | null {
  return readScopedPendingSql(scopedPendingQuerySqlKey, scope, true);
}

export function savePendingChangeSql(
  sql: string,
  scope: string | null,
  changeMeta?: PendingChangeDraftMeta | null,
): boolean {
  return saveScopedPendingSql(
    scopedPendingChangeSqlKey,
    sql,
    scope,
    undefined,
    changeMeta,
  );
}

export function consumePendingChangeSql(
  scope: string | null,
): PendingSqlHandoff | null {
  return readScopedPendingSql(scopedPendingChangeSqlKey, scope, true);
}

export function scopedPendingSqlExecPlanDraftKey(
  changeId: number,
  scope: string,
): string {
  return `${PENDING_SQL_EXEC_PLAN_DRAFT_STORAGE_KEY}:${scope}:${changeId}`;
}

export function savePendingSqlExecPlanDraft(
  changeId: number,
  scope: string | null,
  draft: {
    executionMode: SQLExecMode;
    repackTarget?: string | null;
    database?: string | null;
    schema?: string | null;
    archiveDraft?: PendingArchivePlanDraft | null;
    ghostCleanupDraft?: PendingGhostCleanupPlanDraft | null;
  },
): boolean {
  if (
    typeof window === "undefined" ||
    !scope ||
    !Number.isSafeInteger(changeId) ||
    changeId <= 0 ||
    !VALID_SQL_EXEC_MODE_SET.has(draft.executionMode)
  ) {
    return false;
  }
  const repackTarget = draft.repackTarget?.trim().slice(0, 256);
  const database = draft.database?.trim().slice(0, 128);
  const schema = draft.schema?.trim().slice(0, 128);
  let archiveDraft: PendingArchivePlanDraft | null = null;
  if (draft.archiveDraft !== undefined && draft.archiveDraft !== null) {
    archiveDraft = sanitizePendingArchiveDraft(draft.archiveDraft);
    if (!archiveDraft) return false;
  }
  let ghostCleanupDraft: PendingGhostCleanupPlanDraft | null = null;
  if (
    draft.ghostCleanupDraft !== undefined &&
    draft.ghostCleanupDraft !== null
  ) {
    ghostCleanupDraft = sanitizePendingGhostCleanupDraft(
      draft.ghostCleanupDraft,
    );
    if (!ghostCleanupDraft) return false;
  }
  try {
    const payload: PendingSqlExecPlanDraft = {
      changeId,
      executionMode: draft.executionMode,
      ...(repackTarget ? { repackTarget } : {}),
      ...(database ? { database } : {}),
      ...(schema ? { schema } : {}),
      ...(archiveDraft ? { archiveDraft } : {}),
      ...(ghostCleanupDraft ? { ghostCleanupDraft } : {}),
      ts: Date.now(),
    };
    window.sessionStorage.setItem(
      scopedPendingSqlExecPlanDraftKey(changeId, scope),
      JSON.stringify(payload),
    );
    return true;
  } catch {
    return false;
  }
}

function loadPendingSqlExecPlanDraft(
  changeId: number,
  scope: string | null,
  removeOnRead: boolean,
): PendingSqlExecPlanDraft | null {
  if (
    typeof window === "undefined" ||
    !scope ||
    !Number.isSafeInteger(changeId) ||
    changeId <= 0
  ) {
    return null;
  }
  const storageKey = scopedPendingSqlExecPlanDraftKey(changeId, scope);
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    if (removeOnRead) {
      removeScopedStorageKey(storageKey);
    }
    const parsed = JSON.parse(raw) as Partial<PendingSqlExecPlanDraft> | null;
    if (
      !parsed ||
      parsed.changeId !== changeId ||
      typeof parsed.ts !== "number" ||
      !Number.isFinite(parsed.ts) ||
      Date.now() - parsed.ts > PENDING_SQL_EXEC_PLAN_DRAFT_MAX_AGE_MS ||
      typeof parsed.executionMode !== "string" ||
      !VALID_SQL_EXEC_MODE_SET.has(parsed.executionMode)
    ) {
      removeScopedStorageKey(storageKey);
      return null;
    }
    const repackTarget =
      typeof parsed.repackTarget === "string"
        ? parsed.repackTarget.trim().slice(0, 256)
        : undefined;
    const database =
      typeof parsed.database === "string"
        ? parsed.database.trim().slice(0, 128)
        : undefined;
    const schema =
      typeof parsed.schema === "string"
        ? parsed.schema.trim().slice(0, 128)
        : undefined;
    let archiveDraft: PendingArchivePlanDraft | null = null;
    if (parsed.archiveDraft !== undefined && parsed.archiveDraft !== null) {
      archiveDraft = sanitizePendingArchiveDraft(parsed.archiveDraft);
      if (!archiveDraft) {
        removeScopedStorageKey(storageKey);
        return null;
      }
    }
    let ghostCleanupDraft: PendingGhostCleanupPlanDraft | null = null;
    if (
      parsed.ghostCleanupDraft !== undefined &&
      parsed.ghostCleanupDraft !== null
    ) {
      ghostCleanupDraft = sanitizePendingGhostCleanupDraft(
        parsed.ghostCleanupDraft,
      );
      if (!ghostCleanupDraft) {
        removeScopedStorageKey(storageKey);
        return null;
      }
    }
    return {
      changeId,
      executionMode: parsed.executionMode as SQLExecMode,
      ...(repackTarget ? { repackTarget } : {}),
      ...(database ? { database } : {}),
      ...(schema ? { schema } : {}),
      ...(archiveDraft ? { archiveDraft } : {}),
      ...(ghostCleanupDraft ? { ghostCleanupDraft } : {}),
      ts: parsed.ts,
    };
  } catch {
    removeScopedStorageKey(storageKey);
    return null;
  }
}

export function readPendingSqlExecPlanDraft(
  changeId: number,
  scope: string | null,
): PendingSqlExecPlanDraft | null {
  return loadPendingSqlExecPlanDraft(changeId, scope, false);
}

export function clearPendingSqlExecPlanDraft(
  changeId: number,
  scope: string | null,
): void {
  if (
    typeof window === "undefined" ||
    !scope ||
    !Number.isSafeInteger(changeId) ||
    changeId <= 0
  ) {
    return;
  }
  removeScopedStorageKey(scopedPendingSqlExecPlanDraftKey(changeId, scope));
}

export function consumePendingSqlExecPlanDraft(
  changeId: number,
  scope: string | null,
): PendingSqlExecPlanDraft | null {
  return loadPendingSqlExecPlanDraft(changeId, scope, true);
}

export function clearPendingSqlHandoffs(scope: string | null): void {
  if (typeof window === "undefined" || !scope) return;
  try {
    window.sessionStorage.removeItem(scopedPendingQuerySqlKey(scope));
    window.sessionStorage.removeItem(scopedPendingChangeSqlKey(scope));
    const planPrefix = `${PENDING_SQL_EXEC_PLAN_DRAFT_STORAGE_KEY}:${scope}:`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(planPrefix)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.sessionStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors cleanly.
  }
}
