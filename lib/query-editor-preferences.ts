export const QUERY_EDITOR_HEIGHT_STORAGE_KEY = "controlhub.query.editor.height";
export const QUERY_EDITOR_THEME_STORAGE_KEY = "controlhub.query.editor.theme";
export const MIN_QUERY_EDITOR_HEIGHT = 180;
export const MAX_QUERY_EDITOR_HEIGHT = 640;
export const DEFAULT_QUERY_EDITOR_HEIGHT = 260;

export type QueryEditorThemePreference =
  | "system"
  | "light"
  | "dark"
  | "high_contrast";

export function normalizeEditorTheme(
  value: unknown,
): QueryEditorThemePreference {
  switch (value) {
    case "system":
    case "light":
    case "dark":
    case "high_contrast":
      return value;
    default:
      return "system";
  }
}

export function clampEditorHeight(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_QUERY_EDITOR_HEIGHT;
  }
  return Math.min(
    MAX_QUERY_EDITOR_HEIGHT,
    Math.max(MIN_QUERY_EDITOR_HEIGHT, Math.round(value)),
  );
}

export function parseStoredEditorHeight(value: string | null): number | null {
  if (value === null) {
    return null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  if (parsed < MIN_QUERY_EDITOR_HEIGHT || parsed > MAX_QUERY_EDITOR_HEIGHT) {
    return null;
  }

  return Math.round(parsed);
}

export const QUERY_RESULT_PAGE_SIZE_STORAGE_KEY = "controlhub.query.result-page-size";
export const QUERY_RESULT_PAGE_SIZES = [5, 10, 25, 50, 100] as const;

export const DEFAULT_PAGE_SIZE = 10;
const VALID_PAGE_SIZES = new Set<number>(QUERY_RESULT_PAGE_SIZES);

export function getPageSize(): number {
  try {
    if (typeof window === "undefined") {
      return DEFAULT_PAGE_SIZE;
    }

    const stored = localStorage.getItem(QUERY_RESULT_PAGE_SIZE_STORAGE_KEY);
    if (stored !== null) {
      const parsed = Number(stored);
      if (VALID_PAGE_SIZES.has(parsed)) {
        return parsed;
      }
    }
  } catch {
    // no-excuse-ok: catch — localStorage failures use the safe default.
  }
  return DEFAULT_PAGE_SIZE;
}

export function setPageSize(value: number): void {
  if (!VALID_PAGE_SIZES.has(value)) return;
  try {
    if (typeof window === "undefined") return;
    localStorage.setItem(QUERY_RESULT_PAGE_SIZE_STORAGE_KEY, String(value));
  } catch {
    // no-excuse-ok: catch — localStorage failures must not block execution.
  }
}

export const QUERY_MAX_ROWS_STORAGE_KEY = "controlhub.query.max-rows";
export const DEFAULT_QUERY_MAX_ROWS = 100;
// Mirrors the backend guard's HardMaxRows; larger values would be clamped
// server-side anyway, so they are not worth persisting.
export const MAX_QUERY_MAX_ROWS = 500;

function isValidMaxRows(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= MAX_QUERY_MAX_ROWS;
}

// Narrow normalizer: worksheet state and Run requests must only ever carry a
// finite integer in 1..500, so invalid edits fall back instead of propagating.
export function normalizeMaxRows(
  value: unknown,
  fallback: number = DEFAULT_QUERY_MAX_ROWS,
): number {
  if (typeof value === "number" && isValidMaxRows(value)) {
    return value;
  }
  if (isValidMaxRows(fallback)) {
    return fallback;
  }
  return DEFAULT_QUERY_MAX_ROWS;
}

export function getMaxRows(): number {
  try {
    if (typeof window === "undefined") {
      return DEFAULT_QUERY_MAX_ROWS;
    }

    const stored = localStorage.getItem(QUERY_MAX_ROWS_STORAGE_KEY);
    if (stored !== null) {
      const parsed = Number(stored);
      if (isValidMaxRows(parsed)) {
        return parsed;
      }
    }
  } catch {
    // no-excuse-ok: catch — localStorage failures use the safe default.
  }
  return DEFAULT_QUERY_MAX_ROWS;
}

export function setMaxRows(value: number): void {
  if (!isValidMaxRows(value)) return;
  try {
    if (typeof window === "undefined") return;
    localStorage.setItem(QUERY_MAX_ROWS_STORAGE_KEY, String(value));
  } catch {
    // no-excuse-ok: catch — localStorage failures must not block execution.
  }
}

// Phase 38U: explicit max-rows draft validation

export type MaxRowsDraftResult =
  | { valid: true; value: number }
  | { valid: false };

/**
 * Parse a raw number-input string for the max-rows field.  Returns a valid
 * result with the parsed integer only when the draft is a finite integer in
 * 1..500; otherwise returns `{ valid: false }`.
 *
 * Side-effect-free: must not write storage or choose a fallback.
 */
export function parseMaxRowsDraft(raw: string): MaxRowsDraftResult {
  const trimmed = raw.trim();
  if (trimmed === "") return { valid: false };
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return { valid: false };
  if (!Number.isInteger(n)) return { valid: false };
  if (n < 1 || n > MAX_QUERY_MAX_ROWS) return { valid: false };
  return { valid: true, value: n };
}

export const QUERY_RESULT_DENSITY_STORAGE_KEY = "controlhub.query.result.density";
export type QueryResultDensity = "compact" | "default" | "comfortable";
export const DEFAULT_RESULT_DENSITY: QueryResultDensity = "default";

export function normalizeResultDensity(value: unknown): QueryResultDensity {
  switch (value) {
    case "compact":
    case "default":
    case "comfortable":
      return value;
    default:
      return DEFAULT_RESULT_DENSITY;
  }
}

export function getResultDensity(): QueryResultDensity {
  try {
    if (typeof window === "undefined") {
      return DEFAULT_RESULT_DENSITY;
    }

    const stored = localStorage.getItem(QUERY_RESULT_DENSITY_STORAGE_KEY);
    return normalizeResultDensity(stored);
  } catch {
    // no-excuse-ok: catch — localStorage failures use the safe default.
    return DEFAULT_RESULT_DENSITY;
  }
}

export function setResultDensity(value: QueryResultDensity): void {
  if (value !== "compact" && value !== "default" && value !== "comfortable") {
    return;
  }
  try {
    if (typeof window === "undefined") return;
    localStorage.setItem(QUERY_RESULT_DENSITY_STORAGE_KEY, value);
  } catch {
    // no-excuse-ok: catch — localStorage failures must not block interaction.
  }
}
