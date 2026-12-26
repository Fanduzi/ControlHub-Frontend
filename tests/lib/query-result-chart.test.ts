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
});
