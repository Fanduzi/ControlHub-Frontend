export const QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY =
  "controlhub.query.result.column-layout.v1";
export const MAX_COLUMN_LAYOUT_ENTRIES = 50;
const MAX_LAYOUT_COLUMNS_PER_ENTRY = 256;

export type PersistedColumnLayout = {
  readonly widths: Readonly<Record<string, number>>;
  readonly hidden: readonly string[];
};

type StoredLayoutEntry = {
  readonly key: string;
  readonly widths: Record<string, number>;
  readonly hidden: string[];
  readonly updatedAt: number;
};

type StoredLayoutStore = {
  readonly version: 1;
  readonly entries: StoredLayoutEntry[];
};

/**
 * Deterministic column keys for one result header list. Unique column names
 * keep their plain name; duplicate names receive a 1-based positional suffix
 * (`name#1`, `name#2`) so preferences never collide across duplicate headers.
 */
export function buildColumnLayoutKeys(columnNames: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const name of columnNames) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return columnNames.map((name) => {
    if ((counts.get(name) ?? 0) <= 1) return name;
    const occurrence = (seen.get(name) ?? 0) + 1;
    seen.set(name, occurrence);
    return `${name}#${occurrence}`;
  });
}

function fnv1a32(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Non-sensitive structural signature derived ONLY from `targetId` and sorted
 * column names. Never hashes or stores cell values, row counts, or SQL text.
 */
export function buildColumnLayoutSignature(
  targetId: number,
  columnNames: readonly string[],
): string {
  const sorted = [...columnNames].sort();
  const payload = sorted.join("\u001f");
  const hi = fnv1a32(payload, 0x811c9dc5);
  const lo = fnv1a32(`${sorted.length}\u001e${payload}`, 0x9e3779b1);
  return `t${targetId}:${hi}${lo}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeStoredEntry(raw: unknown): StoredLayoutEntry | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.key !== "string" || raw.key.length === 0 || raw.key.length > 128) {
    return null;
  }
  const widths: Record<string, number> = {};
  if (isPlainRecord(raw.widths)) {
    let count = 0;
    for (const [colKey, width] of Object.entries(raw.widths)) {
      if (count >= MAX_LAYOUT_COLUMNS_PER_ENTRY) break;
      if (typeof width === "number" && Number.isFinite(width) && width > 0) {
        widths[colKey] = Math.round(width);
        count += 1;
      }
    }
  }
  const hidden: string[] = [];
  if (Array.isArray(raw.hidden)) {
    const seen = new Set<string>();
    for (const item of raw.hidden) {
      if (hidden.length >= MAX_LAYOUT_COLUMNS_PER_ENTRY) break;
      if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
        seen.add(item);
        hidden.push(item);
      }
    }
  }
  if (Object.keys(widths).length === 0 && hidden.length === 0) {
    return null;
  }
  const updatedAt =
    typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : 0;
  return { key: raw.key, widths, hidden, updatedAt };
}

function readStore(): StoredLayoutEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.entries)) {
      return [];
    }
    const entries: StoredLayoutEntry[] = [];
    const seenKeys = new Set<string>();
    for (const item of parsed.entries) {
      const sanitized = sanitizeStoredEntry(item);
      if (!sanitized || seenKeys.has(sanitized.key)) continue;
      seenKeys.add(sanitized.key);
      entries.push(sanitized);
      if (entries.length >= MAX_COLUMN_LAYOUT_ENTRIES) break;
    }
    return entries;
  } catch {
    // no-excuse-ok: catch — corrupted or unavailable localStorage falls back cleanly.
    return [];
  }
}

function writeStore(entries: readonly StoredLayoutEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    const bounded = entries.slice(-MAX_COLUMN_LAYOUT_ENTRIES);
    if (bounded.length === 0) {
      window.localStorage.removeItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY);
      return;
    }
    const payload: StoredLayoutStore = {
      version: 1,
      entries: [...bounded],
    };
    window.localStorage.setItem(
      QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // no-excuse-ok: catch — localStorage quota/privacy errors must never block the grid.
  }
}

/**
 * Pure projection of a persisted column layout onto the current result schema.
 * Gracefully ignores missing or renamed columns, clamps widths to safe bounds,
 * and guarantees at least one column remains visible.
 */
export function applyPersistedColumnLayout(
  columnNames: readonly string[],
  layout: PersistedColumnLayout | null,
  options: {
    readonly defaultWidth: number;
    readonly minWidth: number;
    readonly maxWidth: number;
  },
): {
  readonly widths: number[];
  readonly hiddenColumns: Set<number>;
} {
  const { defaultWidth, minWidth, maxWidth } = options;
  const keys = buildColumnLayoutKeys(columnNames);
  const widths = columnNames.map(() => defaultWidth);
  const hiddenColumns = new Set<number>();

  if (!layout || columnNames.length === 0) {
    return { widths, hiddenColumns };
  }

  const hiddenKeySet = new Set(layout.hidden);
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]!;
    const persistedWidth = layout.widths[key];
    if (typeof persistedWidth === "number" && Number.isFinite(persistedWidth)) {
      widths[index] = Math.min(maxWidth, Math.max(minWidth, Math.round(persistedWidth)));
    }
    if (hiddenKeySet.has(key)) {
      hiddenColumns.add(index);
    }
  }

  // Never hide every column — preserve index 0 when schema drift leaves none visible.
  if (hiddenColumns.size >= columnNames.length) {
    hiddenColumns.delete(0);
  }

  return { widths, hiddenColumns };
}

export function loadResultColumnLayout(
  targetId: number,
  columnNames: readonly string[],
): PersistedColumnLayout | null {
  if (!Number.isInteger(targetId) || targetId <= 0 || columnNames.length === 0) {
    return null;
  }
  const key = buildColumnLayoutSignature(targetId, columnNames);
  const entries = readStore();
  const foundIndex = entries.findIndex((entry) => entry.key === key);
  if (foundIndex === -1) return null;

  const entry = entries[foundIndex]!;
  // Touch LRU recency when the entry is not already most-recently-used.
  if (foundIndex !== entries.length - 1) {
    const reordered = [
      ...entries.slice(0, foundIndex),
      ...entries.slice(foundIndex + 1),
      { ...entry, updatedAt: Date.now() },
    ];
    writeStore(reordered);
  }

  return {
    widths: { ...entry.widths },
    hidden: [...entry.hidden],
  };
}

export function saveResultColumnLayout(
  targetId: number,
  columnNames: readonly string[],
  input: {
    readonly widths: readonly number[];
    readonly hiddenColumns: ReadonlySet<number>;
    readonly defaultWidth: number;
    readonly minWidth: number;
    readonly maxWidth: number;
  },
): void {
  if (!Number.isInteger(targetId) || targetId <= 0 || columnNames.length === 0) {
    return;
  }
  const key = buildColumnLayoutSignature(targetId, columnNames);
  const colKeys = buildColumnLayoutKeys(columnNames);
  const widths: Record<string, number> = {};
  const hidden: string[] = [];

  for (let index = 0; index < colKeys.length && index < MAX_LAYOUT_COLUMNS_PER_ENTRY; index += 1) {
    const colKey = colKeys[index]!;
    const rawWidth = input.widths[index];
    if (typeof rawWidth === "number" && Number.isFinite(rawWidth)) {
      const clamped = Math.min(input.maxWidth, Math.max(input.minWidth, Math.round(rawWidth)));
      if (clamped !== input.defaultWidth) {
        widths[colKey] = clamped;
      }
    }
    if (input.hiddenColumns.has(index)) {
      hidden.push(colKey);
    }
  }

  // Never persist an all-hidden layout.
  if (hidden.length >= colKeys.length) {
    hidden.shift();
  }

  const remaining = readStore().filter((entry) => entry.key !== key);
  if (Object.keys(widths).length === 0 && hidden.length === 0) {
    writeStore(remaining);
    return;
  }

  const nextEntry: StoredLayoutEntry = {
    key,
    widths,
    hidden,
    updatedAt: Date.now(),
  };
  writeStore([...remaining, nextEntry]);
}

export function clearResultColumnLayout(
  targetId: number,
  columnNames: readonly string[],
): void {
  if (!Number.isInteger(targetId) || targetId <= 0 || columnNames.length === 0) {
    return;
  }
  const key = buildColumnLayoutSignature(targetId, columnNames);
  const entries = readStore();
  const next = entries.filter((entry) => entry.key !== key);
  if (next.length !== entries.length) {
    writeStore(next);
  }
}
