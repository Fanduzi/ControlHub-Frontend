export const PENDING_QUERY_SQL_STORAGE_KEY = "controlhub.ai.pending-query-sql.v1" as const;
export const PENDING_CHANGE_SQL_STORAGE_KEY = "controlhub.ai.pending-change-sql.v1" as const;

const PENDING_SQL_MAX_AGE_MS = 5 * 60 * 1000;
const PENDING_SQL_MAX_UTF8_BYTES = 16 * 1024;
export const CHANGE_DESCRIPTION_MAX_CHARS = 8000;
const CHANGE_DESCRIPTION_TRUNCATION_SUFFIX =
  "\n-- ... [truncated to 8,000-character limit]";

export interface BoundedChangeDescriptionResult {
  text: string;
  truncated: boolean;
  originalLength: number;
}

/**
 * Keeps normal change SQL/descriptions verbatim while cleanly bounding
 * oversized drafts to the backend's 8,000-character (rune) limit without
 * splitting UTF-16 surrogate pairs.
 */
export function boundChangeDescriptionDraft(
  raw: string,
  maxChars = CHANGE_DESCRIPTION_MAX_CHARS,
): BoundedChangeDescriptionResult {
  const trimmed = raw.trim();
  const chars = Array.from(trimmed);
  const originalLength = chars.length;
  if (originalLength <= maxChars && trimmed.length <= maxChars) {
    return { text: trimmed, truncated: false, originalLength };
  }
  const suffix =
    maxChars > CHANGE_DESCRIPTION_TRUNCATION_SUFFIX.length
      ? CHANGE_DESCRIPTION_TRUNCATION_SUFFIX
      : "";
  const budget = Math.max(0, maxChars - suffix.length);
  let out = "";
  for (const ch of chars) {
    if (out.length + ch.length > budget) break;
    out += ch;
  }
  const head = out.trimEnd();
  return {
    text: head ? `${head}${suffix}` : suffix.trimStart().slice(0, maxChars),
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

export interface PendingChangeDraftMeta {
  title?: string | null;
  targetId?: number | null;
  database?: string | null;
  executionKind?: "managed_sql" | "manual" | null;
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
  if (candidate.database !== undefined && candidate.database !== null) {
    if (typeof candidate.database !== "string") return null;
    const trimmedDb = candidate.database.trim().slice(0, 128);
    if (trimmedDb) out.database = trimmedDb;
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
  return Object.keys(out).length > 0 ? out : null;
}

function saveScopedPendingSql(
  keyFn: (scope: string) => string,
  sql: string,
  scope: string | null,
  queryBinding?: PendingSqlQueryBinding | null,
  changeMeta?: PendingChangeDraftMeta | null,
  truncated = false,
): boolean {
  if (typeof window === "undefined" || !scope) return false;
  const trimmed = sql.trim();
  if (
    !trimmed ||
    new TextEncoder().encode(trimmed).byteLength > PENDING_SQL_MAX_UTF8_BYTES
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
    if (parsedMeta) {
      sanitizedChangeMeta = parsedMeta;
    }
  }
  try {
    const payload: PendingSqlHandoff = {
      sql: trimmed,
      ts: Date.now(),
      ...(truncated ? { truncated: true } : {}),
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
      if (sanitizedMeta) {
        changeMeta = sanitizedMeta;
      }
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
  if (typeof window === "undefined" || !scope) return false;
  const trimmed = sql.trim();
  if (
    !trimmed ||
    new TextEncoder().encode(trimmed).byteLength > PENDING_SQL_MAX_UTF8_BYTES
  ) {
    return false;
  }
  const bounded = boundChangeDescriptionDraft(trimmed);
  return saveScopedPendingSql(
    scopedPendingChangeSqlKey,
    bounded.text,
    scope,
    undefined,
    changeMeta,
    bounded.truncated,
  );
}

export function consumePendingChangeSql(
  scope: string | null,
): PendingSqlHandoff | null {
  return readScopedPendingSql(scopedPendingChangeSqlKey, scope, true);
}

export function clearPendingSqlHandoffs(scope: string | null): void {
  if (typeof window === "undefined" || !scope) return;
  try {
    window.sessionStorage.removeItem(scopedPendingQuerySqlKey(scope));
    window.sessionStorage.removeItem(scopedPendingChangeSqlKey(scope));
  } catch {
    // Ignore storage errors cleanly.
  }
}
