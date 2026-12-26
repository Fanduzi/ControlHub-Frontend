import { parseCanonicalNumeric } from "@/lib/query-result-column-profile";
import { isColumnCopyable } from "@/lib/query-result-range";
import type {
  QueryResultCellValue,
  QueryResultColumn,
} from "@/types/query-execution";

export type ResultChartType = "bar" | "line" | "area" | "pie";
export type ResultChartAggregation = "raw" | "sum" | "avg" | "count";
export type ResultChartTopN = 12 | 24 | 50;

export const RESULT_CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

export const RESULT_CHART_MAX_SERIES = 3;
export const RESULT_CHART_TOP_N_OPTIONS: readonly ResultChartTopN[] = [
  12, 24, 50,
];

export type ResultChartColumnSummary = {
  readonly eligibleColumns: readonly number[];
  readonly numericColumns: readonly number[];
  readonly categoryColumns: readonly number[];
  readonly excludedProtectedCount: number;
  readonly defaultXCol: number | null;
  readonly defaultYCols: readonly number[];
};

export type ResultChartSeries = {
  readonly id: string;
  readonly colIndex: number | null;
  readonly name: string;
  readonly color: string;
  /** `null` preserves SQL NULL or missing/overflow bucket values (never coerced to 0). */
  readonly values: readonly (number | null)[];
  /**
   * Optional exact string representation (e.g. exact BigInt sums/averages exceeding
   * `Number.MAX_SAFE_INTEGER`) so readouts and sr-only tables show exact figures
   * even when SVG geometry uses finite float scaling.
   */
  readonly exactValues?: readonly (string | null)[];
};

export type ResultChartPieSlice = {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly exactValue?: string;
  readonly percent: number;
  readonly color: string;
  readonly isOther: boolean;
};

export type ResultChartData = {
  readonly categories: readonly string[];
  readonly series: readonly ResultChartSeries[];
  readonly pieSlices: readonly ResultChartPieSlice[];
  readonly totalRowCount: number;
  readonly plottedCategoryCount: number;
  readonly skippedTruncatedCount: number;
  readonly skippedNullCount: number;
  readonly skippedOverflowCount: number;
  readonly precisionWarningCount: number;
  readonly truncatedByTopN: boolean;
  readonly hasPlottableData: boolean;
};

export type BuildResultChartOptions = {
  readonly columns: readonly QueryResultColumn[];
  readonly rows: readonly (readonly QueryResultCellValue[])[];
  readonly cellTruncated?: readonly (readonly boolean[])[];
  readonly hiddenColumns?: ReadonlySet<number>;
  readonly chartType: ResultChartType;
  readonly xCol: number | null;
  readonly yCols: readonly number[];
  readonly aggregation: ResultChartAggregation;
  readonly topN: ResultChartTopN;
  readonly nullLabel?: string;
  readonly otherLabel?: string;
  readonly countSeriesLabel?: string;
  readonly rowPrefix?: string;
};

/**
 * Governance gate for charting: ONLY columns with `displayMode === "raw_copy_allowed"`
 * AND `isColumnCopyable(col)` may ever enter chart datasets. Masked (`masked_no_copy`),
 * blocked, or non-copyable columns are strictly excluded so `[MASKED]` / `[blocked]`
 * placeholders are never plotted.
 */
export function isColumnChartEligible(
  column: QueryResultColumn | undefined,
): boolean {
  return (
    column !== undefined &&
    column.displayMode === "raw_copy_allowed" &&
    isColumnCopyable(column)
  );
}

function isCellTruncatedAt(
  cellTruncated: readonly (readonly boolean[])[] | undefined,
  rowIndex: number,
  colIndex: number,
): boolean {
  return cellTruncated?.[rowIndex]?.[colIndex] === true;
}

const CANONICAL_INTEGER_LITERAL = /^-?(?:0|[1-9]\d*)$/;
const CANONICAL_NUMERIC_LITERAL =
  /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

type ParsedChartNumeric =
  | {
      readonly kind: "int";
      readonly exact: bigint;
      readonly approx: number;
      readonly unsafePrecision: boolean;
    }
  | {
      readonly kind: "float";
      readonly value: number;
    }
  | {
      readonly kind: "overflow";
    };

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function parseChartNumericCell(
  value: QueryResultCellValue | undefined,
): ParsedChartNumeric | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return { kind: "overflow" };
    }
    const normalized = normalizeZero(value);
    if (Number.isSafeInteger(normalized)) {
      return {
        kind: "int",
        exact: BigInt(normalized),
        approx: normalized,
        unsafePrecision: false,
      };
    }
    return { kind: "float", value: normalized };
  }
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;

  if (CANONICAL_INTEGER_LITERAL.test(trimmed)) {
    const exact = BigInt(trimmed);
    const absExact = exact < 0n ? -exact : exact;
    const approx = Number(trimmed);
    if (!Number.isFinite(approx)) {
      return { kind: "overflow" };
    }
    return {
      kind: "int",
      exact,
      approx: normalizeZero(approx),
      unsafePrecision: absExact > MAX_SAFE_BIGINT,
    };
  }

  if (CANONICAL_NUMERIC_LITERAL.test(trimmed)) {
    const parsed = parseCanonicalNumeric(trimmed);
    if (parsed === null) {
      return { kind: "overflow" };
    }
    return { kind: "float", value: normalizeZero(parsed) };
  }

  return null;
}

function formatExactBigIntAverage(sum: bigint, count: number): string {
  const neg = sum < 0n;
  const absSum = neg ? -sum : sum;
  const divisor = BigInt(count);
  const scaled = (absSum * 1000n + divisor / 2n) / divisor;
  const intPart = scaled / 1000n;
  const fracPart = Number(scaled % 1000n);
  const sign = neg && (intPart > 0n || fracPart > 0) ? "-" : "";
  if (fracPart === 0) {
    return `${sign}${intPart.toString()}`;
  }
  const fracStr = String(fracPart).padStart(3, "0").replace(/0+$/, "");
  return `${sign}${intPart.toString()}.${fracStr}`;
}

function resolveCategoryBucket(
  value: QueryResultCellValue | undefined,
  nullLabel: string,
): { readonly key: string; readonly label: string } {
  if (value === null || value === undefined) {
    const display =
      nullLabel.startsWith("(") && nullLabel.endsWith(")")
        ? nullLabel
        : `(${nullLabel})`;
    return { key: "null:", label: display };
  }
  if (typeof value === "boolean") {
    const text = value ? "true" : "false";
    return { key: `bool:${text}`, label: text };
  }
  if (typeof value === "number") {
    const normalized = normalizeZero(value);
    return { key: `num:${normalized}`, label: String(normalized) };
  }
  if (typeof value === "string") {
    if (value.length === 0) {
      return { key: "empty:", label: "(empty)" };
    }
    return { key: `str:${value}`, label: value };
  }
  const text = String(value);
  return { key: `other:${text}`, label: text };
}

/**
 * Inspect delivered/filtered columns & rows and determine which copyable columns
 * can serve as categories vs numeric measures, plus sensible defaults for X & Y.
 */
export function analyzeChartColumns(
  columns: readonly QueryResultColumn[],
  rows: readonly (readonly QueryResultCellValue[])[],
  cellTruncated?: readonly (readonly boolean[])[],
  hiddenColumns?: ReadonlySet<number>,
): ResultChartColumnSummary {
  const eligibleColumns: number[] = [];
  const numericColumns: number[] = [];
  const nonNumericColumns: number[] = [];
  let excludedProtectedCount = 0;

  for (let colIndex = 0; colIndex < columns.length; colIndex += 1) {
    const column = columns[colIndex];
    if (!isColumnChartEligible(column)) {
      excludedProtectedCount += 1;
      continue;
    }
    if (hiddenColumns?.has(colIndex)) {
      continue;
    }
    eligibleColumns.push(colIndex);

    let numericHits = 0;
    let nonNullNonTruncated = 0;
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      if (isCellTruncatedAt(cellTruncated, rowIndex, colIndex)) continue;
      const cell = rows[rowIndex]?.[colIndex];
      if (cell === null || cell === undefined) continue;
      nonNullNonTruncated += 1;
      if (parseChartNumericCell(cell) !== null) {
        numericHits += 1;
      }
    }

    if (numericHits > 0 && numericHits === nonNullNonTruncated) {
      numericColumns.push(colIndex);
    } else if (numericHits > 0 && numericHits >= nonNullNonTruncated / 2) {
      // Tolerate mixed columns where majority of non-null cells are canonical numerics.
      numericColumns.push(colIndex);
    } else {
      nonNumericColumns.push(colIndex);
    }
  }

  const categoryColumns = [...nonNumericColumns, ...numericColumns];
  const defaultXCol =
    nonNumericColumns[0] ??
    (numericColumns.length > 1 ? numericColumns[0]! : null);
  const firstMeasure =
    numericColumns.find((idx) => idx !== defaultXCol) ??
    numericColumns[0] ??
    null;
  const defaultYCols = firstMeasure !== null ? [firstMeasure] : [];

  return {
    eligibleColumns,
    numericColumns,
    categoryColumns,
    excludedProtectedCount,
    defaultXCol,
    defaultYCols,
  };
}

/**
 * Quick predicate for toolbar Chart button enablement: requires at least one
 * visible row and at least one eligible (copyable, non-masked, non-hidden)
 * column with at least one untruncated cell (retaining categorical Count
 * support even when no numeric columns exist).
 */
export function canRenderResultChart(
  columns: readonly QueryResultColumn[],
  rows: readonly (readonly QueryResultCellValue[])[],
  hiddenColumns?: ReadonlySet<number>,
  cellTruncated?: readonly (readonly boolean[])[],
): boolean {
  if (rows.length === 0 || columns.length === 0) return false;
  for (let colIndex = 0; colIndex < columns.length; colIndex += 1) {
    if (hiddenColumns?.has(colIndex)) continue;
    if (!isColumnChartEligible(columns[colIndex])) continue;
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      if (!isCellTruncatedAt(cellTruncated, rowIndex, colIndex)) {
        return true;
      }
    }
  }
  return false;
}

function resolveColumnDisplayName(
  columns: readonly QueryResultColumn[],
  colIndex: number,
): string {
  const name = columns[colIndex]?.name ?? `col_${colIndex + 1}`;
  let duplicates = 0;
  for (const col of columns) {
    if (col.name === name) duplicates += 1;
  }
  return duplicates > 1 ? `${name} (${colIndex + 1})` : name;
}

/**
 * Build a governed, pure-data chart dataset from query result rows.
 * - Never plots non-copyable / masked / blocked columns.
 * - Skips any cell marked truncated in `cellTruncated`.
 * - Parses native numbers and canonical string numbers (PG numeric, ClickHouse UInt64).
 * - Preserves `null` values (never coerces NULL to 0).
 * - Applies `raw` / `sum` / `avg` / `count` aggregation and Top-N caps
 *   (grouping remaining positive pie slices into `"Other"`).
 */
export function buildResultChartData({
  columns,
  rows,
  cellTruncated,
  hiddenColumns,
  chartType,
  xCol,
  yCols,
  aggregation,
  topN,
  nullLabel = "NULL",
  otherLabel = "Other",
  countSeriesLabel = "Count",
  rowPrefix = "Row",
}: BuildResultChartOptions): ResultChartData {
  const validXCol =
    xCol !== null &&
    xCol >= 0 &&
    xCol < columns.length &&
    !hiddenColumns?.has(xCol) &&
    isColumnChartEligible(columns[xCol])
      ? xCol
      : null;

  const maxYSeries = chartType === "pie" ? 1 : RESULT_CHART_MAX_SERIES;
  const dedupedYCols: number[] = [];
  for (const colIdx of yCols) {
    if (dedupedYCols.length >= maxYSeries) break;
    if (
      colIdx >= 0 &&
      colIdx < columns.length &&
      !hiddenColumns?.has(colIdx) &&
      isColumnChartEligible(columns[colIdx]) &&
      !dedupedYCols.includes(colIdx)
    ) {
      dedupedYCols.push(colIdx);
    }
  }

  let skippedTruncatedCount = 0;
  let skippedNullCount = 0;
  let skippedOverflowCount = 0;
  let precisionWarningCount = 0;

  // Determine effective aggregation: when no numeric Y column is selected,
  // allow count-of-rows per category if a category column exists.
  const useRowCountSeries =
    aggregation === "count" && dedupedYCols.length === 0;

  if (rows.length === 0 || (dedupedYCols.length === 0 && !useRowCountSeries)) {
    return {
      categories: [],
      series: [],
      pieSlices: [],
      totalRowCount: rows.length,
      plottedCategoryCount: 0,
      skippedTruncatedCount: 0,
      skippedNullCount: 0,
      skippedOverflowCount: 0,
      precisionWarningCount: 0,
      truncatedByTopN: false,
      hasPlottableData: false,
    };
  }

  const allCategories: string[] = [];
  const rawSeriesValues: (number | null)[][] = useRowCountSeries
    ? [[]]
    : dedupedYCols.map(() => []);
  const rawSeriesExactValues: (string | null)[][] = useRowCountSeries
    ? [[]]
    : dedupedYCols.map(() => []);

  if (aggregation === "raw") {
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex]!;
      let label: string;
      if (validXCol === null) {
        label = `${rowPrefix} ${rowIndex + 1}`;
      } else if (isCellTruncatedAt(cellTruncated, rowIndex, validXCol)) {
        skippedTruncatedCount += 1;
        label = `${rowPrefix} ${rowIndex + 1}`;
      } else {
        label = resolveCategoryBucket(row[validXCol], nullLabel).label;
      }
      allCategories.push(label);

      for (let sIdx = 0; sIdx < dedupedYCols.length; sIdx += 1) {
        const yCol = dedupedYCols[sIdx]!;
        if (isCellTruncatedAt(cellTruncated, rowIndex, yCol)) {
          skippedTruncatedCount += 1;
          rawSeriesValues[sIdx]!.push(null);
          rawSeriesExactValues[sIdx]!.push(null);
          continue;
        }
        const cell = row[yCol];
        if (cell === null || cell === undefined) {
          skippedNullCount += 1;
          rawSeriesValues[sIdx]!.push(null);
          rawSeriesExactValues[sIdx]!.push(null);
          continue;
        }
        const parsed = parseChartNumericCell(cell);
        if (parsed === null) {
          rawSeriesValues[sIdx]!.push(null);
          rawSeriesExactValues[sIdx]!.push(null);
        } else if (parsed.kind === "overflow") {
          skippedOverflowCount += 1;
          rawSeriesValues[sIdx]!.push(null);
          rawSeriesExactValues[sIdx]!.push(null);
        } else if (parsed.kind === "int") {
          rawSeriesValues[sIdx]!.push(parsed.approx);
          if (parsed.unsafePrecision) {
            precisionWarningCount += 1;
            rawSeriesExactValues[sIdx]!.push(parsed.exact.toString());
          } else {
            rawSeriesExactValues[sIdx]!.push(null);
          }
        } else {
          rawSeriesValues[sIdx]!.push(parsed.value);
          rawSeriesExactValues[sIdx]!.push(null);
        }
      }
    }
  } else {
    type SeriesNumericAccum = {
      count: number;
      allExactInt: boolean;
      intSum: bigint;
      floatSum: number;
      overflow: boolean;
    };
    type BucketAccum = {
      label: string;
      rowCount: number;
      series: SeriesNumericAccum[];
    };
    const bucketOrder: string[] = [];
    const buckets = new Map<string, BucketAccum>();

    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex]!;
      let bucketKey: string;
      let label: string;
      if (validXCol === null) {
        bucketKey = `row:${rowIndex}`;
        label = `${rowPrefix} ${rowIndex + 1}`;
      } else if (isCellTruncatedAt(cellTruncated, rowIndex, validXCol)) {
        skippedTruncatedCount += 1;
        continue;
      } else {
        const resolved = resolveCategoryBucket(row[validXCol], nullLabel);
        bucketKey = resolved.key;
        label = resolved.label;
      }

      let bucket = buckets.get(bucketKey);
      if (!bucket) {
        bucket = {
          label,
          rowCount: 0,
          series: dedupedYCols.map(() => ({
            count: 0,
            allExactInt: true,
            intSum: 0n,
            floatSum: 0,
            overflow: false,
          })),
        };
        buckets.set(bucketKey, bucket);
        bucketOrder.push(bucketKey);
      }
      bucket.rowCount += 1;

      for (let sIdx = 0; sIdx < dedupedYCols.length; sIdx += 1) {
        const yCol = dedupedYCols[sIdx]!;
        if (isCellTruncatedAt(cellTruncated, rowIndex, yCol)) {
          skippedTruncatedCount += 1;
          continue;
        }
        const cell = row[yCol];
        if (cell === null || cell === undefined) {
          skippedNullCount += 1;
          continue;
        }
        const acc = bucket.series[sIdx]!;
        if (aggregation === "count") {
          acc.count += 1;
        } else {
          const parsed = parseChartNumericCell(cell);
          if (parsed === null) continue;
          acc.count += 1;
          if (parsed.kind === "overflow") {
            acc.overflow = true;
          } else if (parsed.kind === "int") {
            if (acc.allExactInt) {
              acc.intSum += parsed.exact;
            } else {
              acc.floatSum += parsed.approx;
              if (!Number.isFinite(acc.floatSum)) {
                acc.overflow = true;
              }
            }
          } else {
            if (acc.allExactInt) {
              const converted = Number(acc.intSum);
              if (!Number.isFinite(converted)) {
                acc.overflow = true;
              } else {
                acc.floatSum = converted + parsed.value;
                if (!Number.isFinite(acc.floatSum)) {
                  acc.overflow = true;
                }
              }
              acc.allExactInt = false;
            } else {
              acc.floatSum += parsed.value;
              if (!Number.isFinite(acc.floatSum)) {
                acc.overflow = true;
              }
            }
          }
        }
      }
    }

    for (const bucketKey of bucketOrder) {
      const bucket = buckets.get(bucketKey)!;
      allCategories.push(bucket.label);
      if (useRowCountSeries) {
        rawSeriesValues[0]!.push(bucket.rowCount);
        rawSeriesExactValues[0]!.push(null);
      } else {
        for (let sIdx = 0; sIdx < dedupedYCols.length; sIdx += 1) {
          const acc = bucket.series[sIdx]!;
          if (aggregation === "count") {
            rawSeriesValues[sIdx]!.push(acc.count);
            rawSeriesExactValues[sIdx]!.push(null);
          } else if (acc.count === 0) {
            // Preserve null when a bucket has zero numeric samples — never coerce to 0.
            rawSeriesValues[sIdx]!.push(null);
            rawSeriesExactValues[sIdx]!.push(null);
          } else if (acc.overflow) {
            skippedOverflowCount += 1;
            rawSeriesValues[sIdx]!.push(null);
            rawSeriesExactValues[sIdx]!.push(null);
          } else if (aggregation === "avg") {
            if (acc.allExactInt) {
              const divisor = BigInt(acc.count);
              const quotient = acc.intSum / divisor;
              const remainder = acc.intSum % divisor;
              const approx = Number(quotient) + Number(remainder) / acc.count;
              if (!Number.isFinite(approx)) {
                skippedOverflowCount += 1;
                rawSeriesValues[sIdx]!.push(null);
                rawSeriesExactValues[sIdx]!.push(null);
              } else {
                const absQ = quotient < 0n ? -quotient : quotient;
                rawSeriesValues[sIdx]!.push(normalizeZero(approx));
                if (absQ > MAX_SAFE_BIGINT) {
                  precisionWarningCount += 1;
                  rawSeriesExactValues[sIdx]!.push(
                    formatExactBigIntAverage(acc.intSum, acc.count),
                  );
                } else {
                  rawSeriesExactValues[sIdx]!.push(null);
                }
              }
            } else {
              const avg = acc.floatSum / acc.count;
              if (!Number.isFinite(avg)) {
                skippedOverflowCount += 1;
                rawSeriesValues[sIdx]!.push(null);
                rawSeriesExactValues[sIdx]!.push(null);
              } else {
                rawSeriesValues[sIdx]!.push(normalizeZero(avg));
                rawSeriesExactValues[sIdx]!.push(null);
              }
            }
          } else {
            // sum
            if (acc.allExactInt) {
              const absTotal = acc.intSum < 0n ? -acc.intSum : acc.intSum;
              const num = Number(acc.intSum);
              if (!Number.isFinite(num)) {
                skippedOverflowCount += 1;
                rawSeriesValues[sIdx]!.push(null);
                rawSeriesExactValues[sIdx]!.push(null);
              } else {
                rawSeriesValues[sIdx]!.push(normalizeZero(num));
                if (absTotal > MAX_SAFE_BIGINT) {
                  precisionWarningCount += 1;
                  rawSeriesExactValues[sIdx]!.push(acc.intSum.toString());
                } else {
                  rawSeriesExactValues[sIdx]!.push(null);
                }
              }
            } else if (!Number.isFinite(acc.floatSum)) {
              skippedOverflowCount += 1;
              rawSeriesValues[sIdx]!.push(null);
              rawSeriesExactValues[sIdx]!.push(null);
            } else {
              rawSeriesValues[sIdx]!.push(normalizeZero(acc.floatSum));
              rawSeriesExactValues[sIdx]!.push(null);
            }
          }
        }
      }
    }
  }

  const seriesMeta: Array<{
    id: string;
    colIndex: number | null;
    name: string;
    color: string;
  }> = useRowCountSeries
    ? [
        {
          id: "count",
          colIndex: null,
          name: countSeriesLabel,
          color: RESULT_CHART_COLORS[0],
        },
      ]
    : dedupedYCols.map((colIndex, idx) => ({
        id: `col-${colIndex}`,
        colIndex,
        name: resolveColumnDisplayName(columns, colIndex),
        color: RESULT_CHART_COLORS[idx % RESULT_CHART_COLORS.length]!,
      }));

  if (chartType === "pie") {
    const primaryValues = rawSeriesValues[0] ?? [];
    const primaryExact = rawSeriesExactValues[0] ?? [];
    const positiveEntries: Array<{
      label: string;
      value: number;
      exactValue?: string;
    }> = [];
    for (let i = 0; i < allCategories.length; i += 1) {
      const val = primaryValues[i];
      if (val !== null && val !== undefined && Number.isFinite(val) && val > 0) {
        const exact = primaryExact[i];
        positiveEntries.push({
          label: allCategories[i]!,
          value: val,
          ...(exact ? { exactValue: exact } : {}),
        });
      }
    }
    positiveEntries.sort((a, b) => b.value - a.value);

    const truncatedByTopN = positiveEntries.length > topN;
    let groupedEntries: Array<{
      label: string;
      value: number;
      exactValue?: string;
      isOther: boolean;
    }>;
    if (truncatedByTopN) {
      const headCount = Math.max(1, topN - 1);
      const head = positiveEntries
        .slice(0, headCount)
        .map((item) => ({ ...item, isOther: false }));
      const tailSum = positiveEntries
        .slice(headCount)
        .reduce((acc, item) => acc + item.value, 0);
      if (Number.isFinite(tailSum) && tailSum > 0) {
        groupedEntries = [
          ...head,
          { label: otherLabel, value: tailSum, isOther: true },
        ];
      } else {
        skippedOverflowCount += 1;
        groupedEntries = head;
      }
    } else {
      groupedEntries = positiveEntries.map((item) => ({
        ...item,
        isOther: false,
      }));
    }

    const total = groupedEntries.reduce((acc, item) => acc + item.value, 0);
    if (groupedEntries.length > 0 && !Number.isFinite(total)) {
      skippedOverflowCount += 1;
    }
    const pieSlices: ResultChartPieSlice[] =
      Number.isFinite(total) && total > 0
        ? groupedEntries.map((entry, idx) => ({
            id: entry.isOther ? "other" : `slice-${idx}`,
            label: entry.label,
            value: entry.value,
            ...(entry.exactValue ? { exactValue: entry.exactValue } : {}),
            percent: (entry.value / total) * 100,
            color: entry.isOther
              ? "var(--muted-foreground)"
              : RESULT_CHART_COLORS[idx % RESULT_CHART_COLORS.length]!,
            isOther: entry.isOther,
          }))
        : [];

    const pieCategories = pieSlices.map((slice) => slice.label);
    const pieSeries: ResultChartSeries[] =
      seriesMeta[0] !== undefined
        ? [
            {
              ...seriesMeta[0],
              values: pieSlices.map((slice) => slice.value),
              exactValues: pieSlices.map((slice) => slice.exactValue ?? null),
            },
          ]
        : [];

    return {
      categories: pieCategories,
      series: pieSeries,
      pieSlices,
      totalRowCount: rows.length,
      plottedCategoryCount: pieSlices.length,
      skippedTruncatedCount,
      skippedNullCount,
      skippedOverflowCount,
      precisionWarningCount,
      truncatedByTopN,
      hasPlottableData: pieSlices.length > 0,
    };
  }

  const truncatedByTopN = allCategories.length > topN;
  const slicedCategories = truncatedByTopN
    ? allCategories.slice(0, topN)
    : allCategories;
  const series: ResultChartSeries[] = seriesMeta.map((meta, idx) => {
    const vals = rawSeriesValues[idx] ?? [];
    const exacts = rawSeriesExactValues[idx] ?? [];
    const slicedVals = truncatedByTopN ? vals.slice(0, topN) : vals;
    const slicedExacts = truncatedByTopN ? exacts.slice(0, topN) : exacts;
    const hasExact = slicedExacts.some((e) => e !== null);
    return {
      ...meta,
      values: slicedVals,
      ...(hasExact ? { exactValues: slicedExacts } : {}),
    };
  });

  const hasPlottableData = series.some((s) =>
    s.values.some((v) => v !== null && Number.isFinite(v)),
  );

  return {
    categories: slicedCategories,
    series,
    pieSlices: [],
    totalRowCount: rows.length,
    plottedCategoryCount: slicedCategories.length,
    skippedTruncatedCount,
    skippedNullCount,
    skippedOverflowCount,
    precisionWarningCount,
    truncatedByTopN,
    hasPlottableData,
  };
}

export function formatChartNumber(value: number, locale = "en"): string {
  if (!Number.isFinite(value)) return "—";
  const normalized = Object.is(value, -0) ? 0 : value;
  const abs = Math.abs(normalized);
  if (abs >= 1e15) {
    return normalized.toExponential(2);
  }
  if (abs >= 1_000_000_000_000) {
    return `${(normalized / 1_000_000_000_000).toFixed(2).replace(/\.00$/, "")}T`;
  }
  if (abs >= 1_000_000_000) {
    return `${(normalized / 1_000_000_000).toFixed(2).replace(/\.00$/, "")}B`;
  }
  if (abs >= 1_000_000) {
    return `${(normalized / 1_000_000).toFixed(2).replace(/\.00$/, "")}M`;
  }
  if (abs >= 10_000) {
    return `${(normalized / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 3,
  }).format(normalized);
}
