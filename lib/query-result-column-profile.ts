const CANONICAL_NUMERIC_LITERAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const TOP_VALUES_LIMIT = 5;

export type ColumnNumericStats = {
  readonly count: number;
  readonly min: number;
  readonly max: number;
  readonly avg: number;
  readonly sum: number;
};

export type ColumnTopValue = {
  readonly value: string;
  readonly count: number;
  /** Share of total delivered rows on the page (0..100). */
  readonly percent: number;
};

export type ColumnProfile = {
  readonly columnIndex: number;
  readonly totalRows: number;
  readonly nonNullCount: number;
  readonly nullCount: number;
  /** Share of total delivered rows that are NULL (0..100; 0 when empty). */
  readonly nullPercent: number;
  /** Count of unique non-null formatted display values. */
  readonly distinctCount: number;
  readonly numericStats: ColumnNumericStats | null;
  /** Up to 5 most frequent non-null values, sorted by descending count then lexicographically. */
  readonly topValues: readonly ColumnTopValue[];
};

function normalizeSignedZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

export function parseCanonicalNumeric(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? normalizeSignedZero(value) : null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || !CANONICAL_NUMERIC_LITERAL.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return normalizeSignedZero(parsed);
}

function formatCellValueForProfile(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(normalizeSignedZero(value));
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "object" && value !== null) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/**
 * Compute client-side column statistics strictly over already-delivered result
 * page rows. Treats every delivered display value verbatim (never mutating or
 * unmasking protected cells) and handles empty pages, all-NULL columns,
 * booleans, strings, numbers, canonical numeric strings, and objects safely.
 */
export function computeColumnProfile(
  rows: readonly (readonly unknown[])[],
  columnIndex: number,
): ColumnProfile {
  const totalRows = rows.length;
  if (!Number.isInteger(columnIndex) || columnIndex < 0 || totalRows === 0) {
    return {
      columnIndex,
      totalRows: 0,
      nonNullCount: 0,
      nullCount: 0,
      nullPercent: 0,
      distinctCount: 0,
      numericStats: null,
      topValues: [],
    };
  }

  let nullCount = 0;
  let nonNullCount = 0;
  const counts = new Map<string, number>();

  let numericCount = 0;
  let numericSum = 0;
  let numericMin = Number.POSITIVE_INFINITY;
  let numericMax = Number.NEGATIVE_INFINITY;

  for (const row of rows) {
    const cell = row[columnIndex];
    if (cell === null || cell === undefined) {
      nullCount += 1;
      continue;
    }

    nonNullCount += 1;
    const formatted = formatCellValueForProfile(cell);
    counts.set(formatted, (counts.get(formatted) ?? 0) + 1);

    const parsed = parseCanonicalNumeric(cell);
    if (parsed !== null) {
      numericCount += 1;
      numericSum += parsed;
      if (parsed < numericMin) numericMin = parsed;
      if (parsed > numericMax) numericMax = parsed;
    }
  }

  const hasValidNumericStats =
    numericCount > 0 &&
    Number.isFinite(numericSum) &&
    Number.isFinite(numericMin) &&
    Number.isFinite(numericMax);

  const numericStats: ColumnNumericStats | null = hasValidNumericStats
    ? {
        count: numericCount,
        min: normalizeSignedZero(numericMin),
        max: normalizeSignedZero(numericMax),
        avg: normalizeSignedZero(numericSum / numericCount),
        sum: normalizeSignedZero(numericSum),
      }
    : null;

  const topValues: ColumnTopValue[] = Array.from(counts.entries())
    .sort((left, right) => {
      if (right[1] !== left[1]) return right[1] - left[1];
      if (left[0] < right[0]) return -1;
      if (left[0] > right[0]) return 1;
      return 0;
    })
    .slice(0, TOP_VALUES_LIMIT)
    .map(([value, count]) => ({
      value,
      count,
      percent: (count / totalRows) * 100,
    }));

  return {
    columnIndex,
    totalRows,
    nonNullCount,
    nullCount,
    nullPercent: (nullCount / totalRows) * 100,
    distinctCount: counts.size,
    numericStats,
    topValues,
  };
}

/**
 * Format numeric column-profile statistics cleanly with Intl.NumberFormat and
 * bounded decimal precision.
 */
export function formatProfileNumber(value: number, locale = "en"): string {
  if (!Number.isFinite(value)) return String(value);
  const normalized = normalizeSignedZero(value);
  if (Math.abs(normalized) > 0 && Math.abs(normalized) < 1e-4) {
    return normalized.toPrecision(4);
  }
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 4,
  }).format(normalized);
}

/**
 * Format a 0..100 percentage value with up to 1 decimal place.
 */
export function formatProfilePercent(percent: number, locale = "en"): string {
  if (!Number.isFinite(percent)) return "0%";
  const normalized = normalizeSignedZero(percent);
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  }).format(normalized);
  return `${formatted}%`;
}
