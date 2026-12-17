export const PENDING_QUERY_SQL_STORAGE_KEY = "controlhub.ai.pending-query-sql.v1" as const;
export const PENDING_CHANGE_SQL_STORAGE_KEY = "controlhub.ai.pending-change-sql.v1" as const;

const PENDING_SQL_MAX_AGE_MS = 5 * 60 * 1000;
const PENDING_SQL_MAX_UTF8_BYTES = 16 * 1024;

export interface PendingSqlQueryBinding {
  targetId: number;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
}

export interface PendingSqlHandoff {
  sql: string;
  ts: number;
  queryBinding?: PendingSqlQueryBinding;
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

function saveScopedPendingSql(
  keyFn: (scope: string) => string,
  sql: string,
  scope: string | null,
  queryBinding?: PendingSqlQueryBinding | null,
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
  try {
    const payload: PendingSqlHandoff = {
      sql: trimmed,
      ts: Date.now(),
      ...(sanitizedBinding ? { queryBinding: sanitizedBinding } : {}),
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
    return {
      sql: trimmed,
      ts: parsed.ts,
      ...(queryBinding ? { queryBinding } : {}),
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
): boolean {
  return saveScopedPendingSql(scopedPendingChangeSqlKey, sql, scope);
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
