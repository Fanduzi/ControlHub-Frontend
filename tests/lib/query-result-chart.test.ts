import { describe, expect, it } from "vitest";

import {
  analyzeChartColumns,
  buildResultChartData,
  canRenderResultChart,
} from "@/lib/query-result-chart";
import type { QueryResultColumn } from "@/types/query-execution";

function col(
  name: string,
  databaseType: string,
  displayMode: QueryResultColumn["displayMode"] = "raw_copy_allowed",
  copyAllowed = displayMode === "raw_copy_allowed",
): QueryResultColumn {
  return {
    name,
    databaseType,
    nullable: true,
    displayMode,
    copyAllowed,
  };
}

describe("query-result-chart pure data builder", () => {
  it("parses PostgreSQL string-encoded decimals and ClickHouse UInt64 strings accurately", () => {
    const columns = [
      col("service", "VARCHAR"),
      col("pg_amount", "NUMERIC"),
      col("ch_events", "UInt64"),
    ];
    const rows = [
      ["checkout", "42.50", "1200"],
      ["billing", "-10.25", "3400"],
      ["auth", "100", "900"],
    ];
    const cellTruncated = rows.map(() => [false, false, false]);

    const summary = analyzeChartColumns(columns, rows, cellTruncated);
    expect(summary.defaultXCol).toBe(0);
    expect(summary.numericColumns).toEqual([1, 2]);
    expect(summary.defaultYCols).toEqual([1]);

    const data = buildResultChartData({
      columns,
      rows,
      cellTruncated,
      chartType: "bar",
      xCol: 0,
      yCols: [1, 2],
      aggregation: "raw",
      topN: 24,
    });

    expect(data.hasPlottableData).toBe(true);
    expect(data.categories).toEqual(["checkout", "billing", "auth"]);
    expect(data.series).toHaveLength(2);
    expect(data.series[0]?.values).toEqual([42.5, -10.25, 100]);
    expect(data.series[1]?.values).toEqual([1200, 3400, 900]);
  });

  it("strictly excludes masked_no_copy and non-copyable columns and skips truncated cells", () => {
    const columns = [
      col("region", "VARCHAR"),
      col("secret_revenue", "DECIMAL", "masked_no_copy", false),
      col("blocked_score", "INT", "raw_copy_allowed", false),
      col("orders", "INT"),
    ];
    const rows = [
      ["us-east", "[MASKED]", 999, 10],
      ["eu-west", "[MASKED]", 888, 25],
      ["ap-south", "[MASKED]", 777, 40],
    ];
    const cellTruncated = [
      [false, false, false, false],
      [false, false, false, true], // truncated numeric cell must be skipped
      [false, false, false, false],
    ];

    const summary = analyzeChartColumns(columns, rows, cellTruncated);
    expect(summary.excludedProtectedCount).toBe(2);
    expect(summary.eligibleColumns).toEqual([0, 3]);
    expect(summary.numericColumns).toEqual([3]);

    // Even if a caller passes masked/non-copyable column indexes in yCols, builder rejects them.
    const data = buildResultChartData({
      columns,
      rows,
      cellTruncated,
      chartType: "line",
      xCol: 0,
      yCols: [1, 2, 3],
      aggregation: "raw",
      topN: 24,
    });

    expect(data.series).toHaveLength(1);
    expect(data.series[0]?.name).toBe("orders");
    expect(data.series[0]?.values).toEqual([10, null, 40]);
    expect(data.skippedTruncatedCount).toBe(1);
  });

  it("returns canRenderResultChart=false when all columns are masked or rows are empty", () => {
    const maskedOnly = [col("email", "VARCHAR", "masked_no_copy", false)];
    expect(canRenderResultChart(maskedOnly, [["[MASKED]"]])).toBe(false);
    expect(canRenderResultChart([col("id", "INT")], [])).toBe(false);
    expect(canRenderResultChart([col("id", "INT")], [[1]])).toBe(true);
  });

  it("preserves SQL NULL as null across raw, sum, and avg (never coercing NULL to 0)", () => {
    const columns = [col("day", "DATE"), col("latency_ms", "INT")];
    const rows = [
      ["2026-12-01", 100],
      ["2026-12-01", 200],
      ["2026-12-02", null],
      ["2026-12-03", 50],
    ];
    const cellTruncated = rows.map(() => [false, false]);

    const raw = buildResultChartData({
      columns,
      rows,
      cellTruncated,
      chartType: "line",
      xCol: 0,
      yCols: [1],
      aggregation: "raw",
      topN: 24,
    });
    expect(raw.series[0]?.values).toEqual([100, 200, null, 50]);
    expect(raw.skippedNullCount).toBe(1);

    const summed = buildResultChartData({
      columns,
      rows,
      cellTruncated,
      chartType: "bar",
      xCol: 0,
      yCols: [1],
      aggregation: "sum",
      topN: 24,
    });
    expect(summed.categories).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(summed.series[0]?.values).toEqual([300, null, 50]);

    const averaged = buildResultChartData({
      columns,
      rows,
      cellTruncated,
      chartType: "area",
      xCol: 0,
      yCols: [1],
      aggregation: "avg",
      topN: 24,
    });
    expect(averaged.series[0]?.values).toEqual([150, null, 50]);
  });

  it("supports count aggregation even when a result has only categorical columns", () => {
    const columns = [col("status", "VARCHAR")];
    const rows = [["open"], ["closed"], ["open"], ["open"], ["pending"]];
    const cellTruncated = rows.map(() => [false]);

    const summary = analyzeChartColumns(columns, rows, cellTruncated);
    expect(summary.numericColumns).toEqual([]);
    expect(summary.defaultXCol).toBe(0);

    const counted = buildResultChartData({
      columns,
      rows,
      cellTruncated,
      chartType: "bar",
      xCol: 0,
      yCols: [],
      aggregation: "count",
      topN: 12,
      countSeriesLabel: "Count",
    });
    expect(counted.hasPlottableData).toBe(true);
    expect(counted.categories).toEqual(["open", "closed", "pending"]);
    expect(counted.series[0]?.name).toBe("Count");
    expect(counted.series[0]?.values).toEqual([3, 1, 1]);
  });

  it("groups pie chart tail beyond Top-N into an Other slice and excludes null/non-positive values", () => {
    const columns = [col("bucket", "VARCHAR"), col("hits", "BIGINT")];
    const rows: [string, number | null][] = [];
    for (let i = 1; i <= 15; i += 1) {
      rows.push([`b-${i}`, i * 10]);
    }
    rows.push(["null-bucket", null]);
    rows.push(["zero-bucket", 0]);
    rows.push(["neg-bucket", -5]);
    const cellTruncated = rows.map(() => [false, false]);

    const pie = buildResultChartData({
      columns,
      rows,
      cellTruncated,
      chartType: "pie",
      xCol: 0,
      yCols: [1],
      aggregation: "raw",
      topN: 12,
      otherLabel: "Other",
    });

    expect(pie.hasPlottableData).toBe(true);
    expect(pie.truncatedByTopN).toBe(true);
    expect(pie.pieSlices).toHaveLength(12);
    // Top 11 descending: b-15 (150) down to b-5 (50); tail b-4..b-1 = 40+30+20+10 = 100
    expect(pie.pieSlices[0]?.label).toBe("b-15");
    expect(pie.pieSlices[0]?.value).toBe(150);
    const otherSlice = pie.pieSlices[11]!;
    expect(otherSlice.isOther).toBe(true);
    expect(otherSlice.label).toBe("Other");
    expect(otherSlice.value).toBe(100);
    const percentSum = pie.pieSlices.reduce((acc, s) => acc + s.percent, 0);
    expect(percentSum).toBeCloseTo(100, 5);
  });

  it("keeps SQL NULL, literal 'NULL', empty string '', and literal '(empty)' as 4 distinct aggregation buckets (P1 #3)", () => {
    const columns = [col("category", "VARCHAR"), col("value", "INT")];
    const rows: [string | null, number][] = [
      [null, 1],
      ["NULL", 2],
      ["", 4],
      ["(empty)", 8],
    ];
    const cellTruncated = rows.map(() => [false, false]);

    for (const aggregation of ["sum", "avg", "count"] as const) {
      const data = buildResultChartData({
        columns,
        rows,
        cellTruncated,
        chartType: "bar",
        xCol: 0,
        yCols: [1],
        aggregation,
        topN: 24,
        nullLabel: "NULL",
      });
      expect(data.categories).toHaveLength(4);
      expect(data.categories).toEqual(["(NULL)", "NULL", "(empty)", "(empty)"]);
      expect(data.series[0]?.values).toEqual(
        aggregation === "count" ? [1, 1, 1, 1] : [1, 2, 4, 8],
      );
    }

    // Distinct JS types (boolean true vs "true", number 1 vs "1") also stay separate
    const mixed = buildResultChartData({
      columns: [col("k", "VARCHAR"), col("v", "INT")],
      rows: [
        [true, 10],
        ["true", 20],
        [1, 30],
        ["1", 40],
      ],
      chartType: "bar",
      xCol: 0,
      yCols: [1],
      aggregation: "sum",
      topN: 24,
    });
    expect(mixed.categories).toHaveLength(4);
    expect(mixed.series[0]?.values).toEqual([10, 20, 30, 40]);
  });

  it("accumulates canonical integer strings with exact BigInt and rejects non-finite float overflows cleanly (P1 #4)", () => {
    const columns = [col("grp", "VARCHAR"), col("amount", "NUMERIC")];

    // 1. Exact BigInt cancellation: 9007199254740993 + -9007199254740992 === 1 (NOT 0!)
    const exactCancelRows = [
      ["g1", "9007199254740993"],
      ["g1", "-9007199254740992"],
    ];
    const sumExact = buildResultChartData({
      columns,
      rows: exactCancelRows,
      chartType: "bar",
      xCol: 0,
      yCols: [1],
      aggregation: "sum",
      topN: 24,
    });
    expect(sumExact.series[0]?.values).toEqual([1]);
    expect(sumExact.precisionWarningCount).toBe(0);
    expect(sumExact.skippedOverflowCount).toBe(0);

    const avgExact = buildResultChartData({
      columns,
      rows: exactCancelRows,
      chartType: "bar",
      xCol: 0,
      yCols: [1],
      aggregation: "avg",
      topN: 24,
    });
    expect(avgExact.series[0]?.values).toEqual([0.5]);

    // 2. Totals exceeding Number.MAX_SAFE_INTEGER preserve exact BigInt string & flag precision warning
    const bigRows = [
      ["big", "9007199254740993"],
      ["big", "2"],
    ];
    const bigSum = buildResultChartData({
      columns,
      rows: bigRows,
      chartType: "bar",
      xCol: 0,
      yCols: [1],
      aggregation: "sum",
      topN: 24,
    });
    expect(bigSum.precisionWarningCount).toBe(1);
    expect(bigSum.series[0]?.exactValues).toEqual(["9007199254740995"]);
    expect(Number.isFinite(bigSum.series[0]?.values[0] ?? Number.NaN)).toBe(true);

    // 3. Float overflow (1e308 + 1e308 -> Infinity) is rejected from SVG series without corrupting finite buckets
    const overflowRows = [
      ["huge", "1e308"],
      ["huge", "1e308"],
      ["normal", "42"],
    ];
    const overflowSum = buildResultChartData({
      columns,
      rows: overflowRows,
      chartType: "bar",
      xCol: 0,
      yCols: [1],
      aggregation: "sum",
      topN: 24,
    });
    expect(overflowSum.skippedOverflowCount).toBe(1);
    expect(overflowSum.series[0]?.values).toEqual([null, 42]);
    expect(overflowSum.hasPlottableData).toBe(true);

    // 4. Pie total overflow (1e308 + 1e308) yields zero slices instead of NaN percentages
    const overflowPie = buildResultChartData({
      columns,
      rows: [
        ["a", "1e308"],
        ["b", "1e308"],
      ],
      chartType: "pie",
      xCol: 0,
      yCols: [1],
      aggregation: "raw",
      topN: 24,
    });
    expect(overflowPie.skippedOverflowCount).toBeGreaterThan(0);
    expect(overflowPie.pieSlices).toEqual([]);
    expect(overflowPie.hasPlottableData).toBe(false);
  });

  it("evaluates truncation flags in canRenderResultChart while preserving categorical Count support (P2 #14)", () => {
    const columns = [
      col("status", "VARCHAR"),
      col("secret", "VARCHAR", "masked_no_copy", false),
    ];
    const rows = [
      ["open", "[MASKED]"],
      ["closed", "[MASKED]"],
    ];
    // All cells of sole copyable column truncated -> chart ineligible
    expect(
      canRenderResultChart(columns, rows, undefined, [
        [true, false],
        [true, false],
      ]),
    ).toBe(false);
    // At least one untruncated categorical cell -> eligible for Count
    expect(
      canRenderResultChart(columns, rows, undefined, [
        [true, false],
        [false, false],
      ]),
    ).toBe(true);
  });
});
