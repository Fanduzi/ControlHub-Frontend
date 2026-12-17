export const PENDING_QUERY_SQL_STORAGE_KEY = "controlhub.ai.pending-query-sql.v1" as const;
export const PENDING_CHANGE_SQL_STORAGE_KEY = "controlhub.ai.pending-change-sql.v1" as const;

const PENDING_SQL_MAX_AGE_MS = 5 * 60 * 1000;
const PENDING_SQL_MAX_UTF8_BYTES = 16 * 1024;

export interface PendingSqlHandoff {
  sql: string;
  ts: number;
}

export function scopedPendingQuerySqlKey(scope: string): string {
  return `${PENDING_QUERY_SQL_STORAGE_KEY}:${scope}`;
}

export function scopedPendingChangeSqlKey(scope: string): string {
  return `${PENDING_CHANGE_SQL_STORAGE_KEY}:${scope}`;
}

function saveScopedPendingSql(
  keyFn: (scope: string) => string,
  sql: string,
  scope: string | null,
): boolean {
  if (typeof window === "undefined" || !scope) return false;
  const trimmed = sql.trim();
  if (
    !trimmed ||
    new TextEncoder().encode(trimmed).byteLength > PENDING_SQL_MAX_UTF8_BYTES
  ) {
    return false;
  }
  try {
    const payload: PendingSqlHandoff = { sql: trimmed, ts: Date.now() };
    window.sessionStorage.setItem(keyFn(scope), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function consumeScopedPendingSql(
  keyFn: (scope: string) => string,
  scope: string | null,
): PendingSqlHandoff | null {
  if (typeof window === "undefined" || !scope) return null;
  const storageKey = keyFn(scope);
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    window.sessionStorage.removeItem(storageKey);
    const parsed = JSON.parse(raw) as Partial<PendingSqlHandoff> | null;
    if (
      !parsed ||
      typeof parsed.sql !== "string" ||
      typeof parsed.ts !== "number" ||
      !Number.isFinite(parsed.ts)
    ) {
      return null;
    }
    const trimmed = parsed.sql.trim();
    if (
      !trimmed ||
      new TextEncoder().encode(trimmed).byteLength > PENDING_SQL_MAX_UTF8_BYTES
    ) {
      return null;
    }
    if (Date.now() - parsed.ts > PENDING_SQL_MAX_AGE_MS) {
      return null;
    }
    return { sql: trimmed, ts: parsed.ts };
  } catch {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors cleanly.
    }
    return null;
  }
}

export function savePendingQuerySql(
  sql: string,
  scope: string | null,
): boolean {
  return saveScopedPendingSql(scopedPendingQuerySqlKey, sql, scope);
}

export function consumePendingQuerySql(
  scope: string | null,
): PendingSqlHandoff | null {
  return consumeScopedPendingSql(scopedPendingQuerySqlKey, scope);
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
  return consumeScopedPendingSql(scopedPendingChangeSqlKey, scope);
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
