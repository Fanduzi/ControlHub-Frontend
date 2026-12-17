import { describe, expect, it } from "vitest";

import {
  estimateAutoFitColumnWidth,
  findAllNullHideableColumns,
  RESULT_FILTER_ALL_COLUMNS,
  viewQueryResultPage,
} from "@/lib/query-result-page-view";
import type { QueryResultCellValue, QueryResultColumn } from "@/types/query-execution";

function col(
  name: string,
  databaseType = "VARCHAR",
  displayMode: QueryResultColumn["displayMode"] = "raw_copy_allowed",
  copyAllowed = true,
): QueryResultColumn {
  return { name, databaseType, nullable: true, displayMode, copyAllowed };
}

function page(
  columns: QueryResultColumn[],
  rows: QueryResultCellValue[][],
  cellTruncated?: readonly (readonly boolean[])[],
) {
  return {
    columns,
    rows,
    cellTruncated: cellTruncated ?? rows.map((row) => row.map(() => false)),
  };
}

const firstCol = (rows: readonly (readonly QueryResultCellValue[])[]) =>
  rows.map((row) => row[0]);

describe("viewQueryResultPage sorting", () => {
  it("sorts BIGINT UNSIGNED wire strings by exact decimal order, not float precision", () => {
    const data = page(
      [col("n", "BIGINT UNSIGNED")],
      [["9007199254740993"], ["9007199254740992"], ["10"], ["2"]],
    );
    const view = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(firstCol(view.rows)).toEqual(["2", "10", "9007199254740992", "9007199254740993"]);
  });

  it.each(["UInt32", "UInt64"])("sorts ClickHouse %s wire strings as exact integers", (databaseType) => {
    const large = databaseType === "UInt64" ? ["9007199254740993", "9007199254740992"] : ["4000000001", "4000000000"];
    const data = page([col("n", databaseType)], [...large, "10", "2"].map((value) => [value]));
    const view = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(firstCol(view.rows)).toEqual(["2", "10", large[1], large[0]]);
  });

  it("orders PostgreSQL NUMERIC special values without changing finite values to text sorting", () => {
    const data = page([col("n", "NUMERIC")], [["10"], ["NaN"], [null], ["2"], ["Infinity"], ["-Infinity"]]);
    const asc = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(firstCol(asc.rows)).toEqual(["-Infinity", "2", "10", "Infinity", "NaN", null]);
    const desc = viewQueryResultPage(data, { column: 0, direction: "descending" }, null);
    expect(firstCol(desc.rows)).toEqual(["NaN", "Infinity", "10", "2", "-Infinity", null]);
  });

  it("sorts DECIMAL wire strings exactly: negatives before positives, sub-float tails ordered", () => {
    const data = page(
      [col("n", "DECIMAL(38,18)")],
      [["1.000000000000000002"], ["-2"], ["1.000000000000000001"], ["-10"]],
    );
    const view = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(firstCol(view.rows)).toEqual([
      "-10",
      "-2",
      "1.000000000000000001",
      "1.000000000000000002",
    ]);
  });

  it("sorts VARCHAR numerals as text by code units", () => {
    const data = page([col("v")], [["2"], ["10"]]);
    const view = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(firstCol(view.rows)).toEqual(["10", "2"]);
  });

  it.each([undefined, 123])("sorts as text when database type metadata is unavailable (%s)", (databaseType) => {
    const legacyColumn = { ...col("v"), databaseType } as unknown as QueryResultColumn;
    const data = page([legacyColumn], [["2"], ["10"]]);
    const view = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(firstCol(view.rows)).toEqual(["10", "2"]);
  });

  it("sorts numbers numerically and keeps backend order for equal values", () => {
    const data = page(
      [col("n", "INT"), col("tag")],
      [[2, "first"], [10, "second"], [2, "third"], [1, "fourth"]],
    );
    const view = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(view.rows.map((row) => row[1])).toEqual(["fourth", "first", "third", "second"]);
  });

  it("sends NULL and truncated cells last in both directions, keeping their delivered order", () => {
    const rows: QueryResultCellValue[][] = [["b"], [null], ["a"], ["z"]];
    const data = page(
      [col("v")],
      rows,
      [[false], [false], [true], [false]],
    );
    const asc = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(firstCol(asc.rows)).toEqual(["b", "z", null, "a"]);
    expect(asc.cellTruncated.map((r) => r[0])).toEqual([false, false, false, true]);
    const desc = viewQueryResultPage(data, { column: 0, direction: "descending" }, null);
    expect(firstCol(desc.rows)).toEqual(["z", "b", null, "a"]);
    // The truncated row's flag travels with the row, not the position.
    expect(desc.cellTruncated.map((r) => r[0])).toEqual([false, false, false, true]);
  });
});

describe("viewQueryResultPage filtering", () => {
  it("matches a case-insensitive substring against the literal cell text", () => {
    const data = page(
      [col("v")],
      [["Alpha"], ["BETA"], ["alphabet"], ["other"]],
    );
    const view = viewQueryResultPage(data, null, { column: 0, text: "ALP" });
    expect(firstCol(view.rows)).toEqual(["Alpha", "alphabet"]);
  });

  it("never matches truncated prefix cells, NULLs, or rows whose flag is missing", () => {
    const data = page(
      [col("v")],
      [["needle-truncated"], [null], ["needle"], ["needle-missing"]],
      [[true], [false], [false], []],
    );
    const view = viewQueryResultPage(data, null, { column: 0, text: "needle" });
    expect(firstCol(view.rows)).toEqual(["needle"]);
  });

  it("moves per-row truncation flags on other columns with the filtered row", () => {
    const data = page(
      [col("v"), col("note")],
      [["keep", "x"], ["drop", "y"], ["keep2", "z"]],
      [[false, true], [false, false], [false, false]],
    );
    const view = viewQueryResultPage(data, null, { column: 0, text: "keep" });
    expect(firstCol(view.rows)).toEqual(["keep", "keep2"]);
    expect(view.cellTruncated.map((r) => r[1])).toEqual([true, false]);
  });

  it("supports All columns (__all__) across visible copyable columns while strictly skipping masked, blocked, hidden, and truncated columns", () => {
    const data = {
      columns: [
        col("id", "BIGINT"),
        col("name", "VARCHAR"),
        col("secret", "VARCHAR", "masked_no_copy", false),
        col("blocked_col", "VARCHAR", "blocked", false),
        col("hidden_note", "VARCHAR"),
        col("trunc_note", "TEXT"),
      ],
      rows: [
        [1, "alice", "[MASKED]", "[blocked]", "needle-hidden", "needle-trunc"],
        [2, "bob-needle", "[MASKED]", "[blocked]", "ok", "ok"],
        [3, "carol", "[MASKED]", "[blocked]", "ok", "ok"],
      ] as QueryResultCellValue[][],
      cellTruncated: [
        [false, false, false, false, false, true],
        [false, false, false, false, false, false],
        [false, false, false, false, false, false],
      ],
      hiddenColumns: new Set([4]),
    };

    // Searching "needle" across all columns matches only row 2 ("bob-needle"),
    // ignoring hidden col 4 and truncated col 5.
    const needleView = viewQueryResultPage(data, null, {
      column: RESULT_FILTER_ALL_COLUMNS,
      operator: "contains",
      text: "needle",
    });
    expect(firstCol(needleView.rows)).toEqual([2]);

    // Searching "MASKED" or "blocked" NEVER matches protected columns.
    const maskedProbe = viewQueryResultPage(data, null, {
      column: RESULT_FILTER_ALL_COLUMNS,
      operator: "contains",
      text: "MASKED",
    });
    expect(maskedProbe.rows).toEqual([]);

    const blockedProbe = viewQueryResultPage(data, null, {
      column: RESULT_FILTER_ALL_COLUMNS,
      operator: "contains",
      text: "blocked",
    });
    expect(blockedProbe.rows).toEqual([]);
  });

  it("supports equals, is_null, and is_not_null operators and refuses probing masked/truncated cells", () => {
    const data = page(
      [
        col("status", "VARCHAR"),
        col("note", "VARCHAR"),
        col("secret", "VARCHAR", "masked_no_copy", false),
      ],
      [
        ["open", null, null],
        ["open-urgent", "hello", "[MASKED]"],
        ["OPEN", "world", "[MASKED]"],
        ["closed", null, "[MASKED]"],
      ],
      [
        [false, false, false],
        [false, false, false],
        [false, true, false],
        [false, true, false],
      ],
    );

    // equals: case-insensitive exact match (does not match "open-urgent").
    const eq = viewQueryResultPage(data, null, {
      column: 0,
      operator: "equals",
      text: "open",
    });
    expect(firstCol(eq.rows)).toEqual(["open", "OPEN"]);

    // is_null: matches row 0 (untruncated NULL), excludes row 3 (truncated flag=true!).
    const isNull = viewQueryResultPage(data, null, {
      column: 1,
      operator: "is_null",
      text: "",
    });
    expect(firstCol(isNull.rows)).toEqual(["open"]);

    // is_not_null: matches row 1 (untruncated "hello"), excludes row 2 (truncated!).
    const isNotNull = viewQueryResultPage(data, null, {
      column: 1,
      operator: "is_not_null",
      text: "",
    });
    expect(firstCol(isNotNull.rows)).toEqual(["open-urgent"]);

    // Masked column refuses is_null / is_not_null (returns delivered rows untouched).
    const maskedNullProbe = viewQueryResultPage(data, null, {
      column: 2,
      operator: "is_null",
      text: "",
    });
    expect(maskedNullProbe.rows).toBe(data.rows);

    // All-columns is_null skips masked column 2 even when masked column has NULL.
    const allColsData = page(
      [col("id", "INT"), col("secret", "VARCHAR", "masked_no_copy", false)],
      [
        [1, null],
        [2, "[MASKED]"],
      ],
    );
    const allNullProbe = viewQueryResultPage(allColsData, null, {
      column: RESULT_FILTER_ALL_COLUMNS,
      operator: "is_null",
      text: "",
    });
    expect(allNullProbe.rows).toEqual([]);
  });
});

describe("viewQueryResultPage disclosure boundaries", () => {
  it("ignores sort and filter on masked or copy-denied columns", () => {
    const rows: QueryResultCellValue[][] = [["secret-b"], ["secret-a"]];
    const masked = page([col("v", "VARCHAR", "masked_no_copy")], rows);
    expect(viewQueryResultPage(masked, { column: 0, direction: "ascending" }, { column: 0, text: "a" }).rows)
      .toBe(masked.rows);
    const denied = page([col("v", "VARCHAR", "raw_copy_allowed", false)], rows);
    const view = viewQueryResultPage(denied, { column: 0, direction: "descending" }, { column: 0, text: "b" });
    expect(view.rows).toBe(denied.rows);
    expect(view.cellTruncated).toBe(denied.cellTruncated);
  });

  it("returns the delivered arrays untouched when no view is active", () => {
    const data = page([col("v")], [["a"], ["b"]]);
    const view = viewQueryResultPage(data, null, { column: 0, text: "" });
    expect(view.rows).toBe(data.rows);
    expect(view.cellTruncated).toBe(data.cellTruncated);
  });

  it("does not mutate the delivered rows or flag matrix", () => {
    const rows: QueryResultCellValue[][] = [["b"], ["a"]];
    const flags = [[false], [false]];
    const data = page([col("v")], rows, flags);
    const view = viewQueryResultPage(data, { column: 0, direction: "ascending" }, null);
    expect(firstCol(view.rows)).toEqual(["a", "b"]);
    expect(rows).toEqual([["b"], ["a"]]);
    expect(flags).toEqual([[false], [false]]);
  });
});

describe("estimateAutoFitColumnWidth", () => {
  it("clamps narrow values to minWidth and huge values to maxWidth", () => {
    expect(estimateAutoFitColumnWidth("id", [1, 2, 3], "NULL")).toBe(104);
    expect(estimateAutoFitColumnWidth("pad", ["a".repeat(8192)], "NULL")).toBe(640);
  });

  it("expands for longer values, CJK/emoji wide characters, and truncated badges", () => {
    const asciiWidth = estimateAutoFitColumnWidth("v", ["1234567890123456"], "NULL");
    const cjkWidth = estimateAutoFitColumnWidth("v", ["你好世界测试长度一二三四五六七八"], "NULL");
    expect(cjkWidth).toBeGreaterThan(asciiWidth);

    const plain = estimateAutoFitColumnWidth("note", ["short-value-example"], "NULL", [false]);
    const withBadge = estimateAutoFitColumnWidth("note", ["short-value-example"], "NULL", [true]);
    expect(withBadge).toBeGreaterThan(plain);
  });

  it("uses nullLabel for NULL cells and respects custom bounds", () => {
    expect(estimateAutoFitColumnWidth("a", [null], "CUSTOM_LONG_NULL_MARKER")).toBeGreaterThan(104);
    expect(estimateAutoFitColumnWidth("x".repeat(40), [], "NULL", undefined, 120, 200)).toBe(200);
  });
});

describe("findAllNullHideableColumns", () => {
  it("returns only copyable columns whose delivered cells are all NULL and untruncated", () => {
    const data = page(
      [
        col("id", "BIGINT"),
        col("empty_note", "VARCHAR"),
        col("masked_col", "VARCHAR", "masked_no_copy", false),
        col("denied_col", "VARCHAR", "raw_copy_allowed", false),
        col("blocked_col", "VARCHAR", "blocked", false),
        col("truncated_null", "TEXT"),
        col("mixed", "VARCHAR"),
      ],
      [
        [1, null, null, null, null, null, null],
        [2, null, null, null, null, null, "present"],
      ],
      [
        [false, false, false, false, false, true, false],
        [false, false, false, false, false, false, false],
      ],
    );
    expect(findAllNullHideableColumns(data.columns, data.rows, data.cellTruncated)).toEqual([1]);
  });

  it("fails closed when a truncation flag is missing", () => {
    const data = page([col("id"), col("empty")], [[1, null]], [[false]]);
    expect(findAllNullHideableColumns(data.columns, data.rows, data.cellTruncated)).toEqual([]);
  });

  it("keeps index 0 when every column is all-NULL and returns empty for 0 rows or 1 column", () => {
    const allNull = page([col("a"), col("b"), col("c")], [[null, null, null]]);
    expect(findAllNullHideableColumns(allNull.columns, allNull.rows, allNull.cellTruncated)).toEqual([1, 2]);

    const oneCol = page([col("a")], [[null]]);
    expect(findAllNullHideableColumns(oneCol.columns, oneCol.rows, oneCol.cellTruncated)).toEqual([]);

    const noRows = page([col("a"), col("b")], []);
    expect(findAllNullHideableColumns(noRows.columns, noRows.rows, noRows.cellTruncated)).toEqual([]);
  });
});
