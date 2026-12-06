import { describe, expect, it } from "vitest";

import type { QueryResultCellValue, QueryResultColumn } from "@/types/query-execution";
import {
  computeResultRangeStats,
  isColumnCopyable,
  resultRangeBetween,
  resultRangeCopyRefusal,
  serializeResultRangeCsv,
  serializeResultRangeJson,
  serializeResultRangeMarkdown,
  serializeResultRangeSqlIn,
  serializeResultRangeTsv,
} from "@/lib/query-result-range";

function col(
  name: string,
  displayMode: QueryResultColumn["displayMode"] = "raw_copy_allowed",
  copyAllowed = true,
): QueryResultColumn {
  return { name, databaseType: "VARCHAR", nullable: true, displayMode, copyAllowed };
}

function page(overrides: {
  columns?: QueryResultColumn[];
  rows?: QueryResultCellValue[][];
  cellTruncated?: boolean[][];
} = {}) {
  return {
    columns: overrides.columns ?? [col("a"), col("b"), col("c")],
    rows: overrides.rows ?? [["x1", "y1", "z1"], ["x2", "y2", "z2"]],
    cellTruncated: overrides.cellTruncated ?? [[false, false, false], [false, false, false]],
  };
}

describe("resultRangeBetween", () => {
  it("normalizes reversed corners into one rectangle", () => {
    expect(resultRangeBetween({ row: 2, col: 3 }, { row: 0, col: 1 })).toEqual({
      top: 0,
      bottom: 2,
      left: 1,
      right: 3,
    });
  });
});

describe("isColumnCopyable", () => {
  it("requires both raw display and explicit copy permission", () => {
    expect(isColumnCopyable(col("a"))).toBe(true);
    expect(isColumnCopyable(col("a", "masked_no_copy", false))).toBe(false);
    expect(isColumnCopyable(col("a", "raw_copy_allowed", false))).toBe(false);
    expect(isColumnCopyable(col("a", "blocked", false))).toBe(false);
    expect(isColumnCopyable(undefined)).toBe(false);
  });
});

describe("resultRangeCopyRefusal", () => {
  it("allows a clean rectangle even when an unselected cell is restricted", () => {
    const p = page({
      cellTruncated: [[false, false, true], [false, false, false]],
    });
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 1, left: 0, right: 1 })).toBeNull();
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 0, left: 0, right: 0 })).toBeNull();
  });

  it("refuses disclosure when any column in range is not copyable", () => {
    const p = page({ columns: [col("a"), col("s", "masked_no_copy", false), col("c")] });
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 0, left: 0, right: 1 })).toBe("disclosure");
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 0, left: 1, right: 1 })).toBe("disclosure");
  });

  it("refuses disclosure on inconsistent raw column without copy permission", () => {
    const p = page({ columns: [col("a", "raw_copy_allowed", false), col("b")] });
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 0, left: 0, right: 1 })).toBe("disclosure");
  });

  it("refuses a flagged truncated cell inside the rectangle", () => {
    const p = page({ cellTruncated: [[false, true, false], [false, false, false]] });
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 0, left: 0, right: 2 })).toBe("truncated");
  });

  it("fails closed when the matrix entry is missing or non-boolean", () => {
    const p = page({ cellTruncated: [[false], [false, false, false]] });
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 0, left: 0, right: 1 })).toBe("unavailable");
  });

  it("rejects out-of-bounds, inverted, and non-integer rectangles", () => {
    const p = page();
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 2, left: 0, right: 0 })).toBe("unavailable");
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 0, left: 0, right: 3 })).toBe("unavailable");
    expect(resultRangeCopyRefusal(p, { top: 1, bottom: 0, left: 0, right: 0 })).toBe("unavailable");
    expect(resultRangeCopyRefusal(p, { top: -1, bottom: 0, left: 0, right: 0 })).toBe("unavailable");
    expect(resultRangeCopyRefusal(p, { top: 0.5, bottom: 1, left: 0, right: 0 })).toBe("unavailable");
  });

  it("rejects cells whose delivered value is not JSON-scalar", () => {
    const p = page({ rows: [[{ nested: true } as unknown as string, "y1", "z1"], ["x2", "y2", "z2"]] });
    expect(resultRangeCopyRefusal(p, { top: 0, bottom: 0, left: 0, right: 0 })).toBe("unavailable");
  });
});

describe("serializeResultRangeMarkdown", () => {
  it("adds structural headers, keeps the first selected row, and escapes literal content", () => {
    const p = page({ rows: [["not selected", "a|b\\c", "line1\r\nline2\n<em>*x*</em>"], ["not selected", null, ""]] });
    expect(serializeResultRangeMarkdown(p, { top: 0, bottom: 1, left: 1, right: 2 })).toBe(
      "| 1 | 2 |\n| --- | --- |\n| ` a\\|b\\c ` | ` line1 `<br>` line2 `<br>` <em>*x*</em> ` |\n|  |  |",
    );
  });

  it("keeps renderer autolinks, backticks, and whitespace literal", () => {
    const p = page({ rows: [["www.example.com", "team@example.com", "`a``b`"], ["https://example.com", "  edge  ", "  "]] });
    expect(serializeResultRangeMarkdown(p, { top: 0, bottom: 1, left: 0, right: 2 })).toBe(
      "| 1 | 2 | 3 |\n| --- | --- | --- |\n| ` www.example.com ` | ` team@example.com ` | ``` `a``b` ``` |\n| ` https://example.com ` | `   edge   ` | `  ` |",
    );
  });

  it("refuses hidden, masked, copy-denied, truncated, or unflagged cells", () => {
    const range = { top: 0, bottom: 0, left: 0, right: 2 };
    const pages = [
      { ...page(), hiddenColumns: new Set([1]) },
      page({ columns: [col("a"), col("b", "masked_no_copy", false), col("c")] }),
      page({ columns: [col("a"), col("b", "raw_copy_allowed", false), col("c")] }),
      page({ cellTruncated: [[false, true, false]] }),
      page({ cellTruncated: [[false]] }),
    ];
    for (const p of pages) expect(serializeResultRangeMarkdown(p, range)).toBeNull();
  });
});

describe("serializeResultRangeTsv", () => {
  it("emits row-major TSV without headers", () => {
    const p = page();
    expect(serializeResultRangeTsv(p, { top: 0, bottom: 1, left: 0, right: 1 })).toBe("x1\ty1\nx2\ty2");
  });

  it("emits empty fields for both SQL NULL and empty text", () => {
    const p = page({ rows: [[null, "", "z1"], ["x2", "y2", "z2"]] });
    expect(serializeResultRangeTsv(p, { top: 0, bottom: 0, left: 0, right: 1 })).toBe("\t");
  });

  it("keeps numeric values verbatim, including negatives", () => {
    const p = page({ rows: [[-7, 1.5, true], ["x2", "y2", "z2"]] });
    expect(serializeResultRangeTsv(p, { top: 0, bottom: 0, left: 0, right: 2 })).toBe("-7\t1.5\ttrue");
  });

  it("quotes fields containing tabs, newlines, or quotes", () => {
    const p = page({ rows: [["a\tb", 'x"y', "l1\nl2"], ["x2", "y2", "z2"]] });
    expect(serializeResultRangeTsv(p, { top: 0, bottom: 0, left: 0, right: 2 })).toBe('"a\tb"\t"x""y"\t"l1\nl2"');
  });

  it("prefixes formula-like strings with an apostrophe", () => {
    const p = page({ rows: [[" =1+1", "=cmd", "plain"], ["x2", "y2", "z2"]] });
    expect(serializeResultRangeTsv(p, { top: 0, bottom: 0, left: 0, right: 2 })).toBe("' =1+1\t'=cmd\tplain");
  });

  it("returns null when the rectangle is refused", () => {
    const p = page({ cellTruncated: [[true, false, false], [false, false, false]] });
    expect(serializeResultRangeTsv(p, { top: 0, bottom: 0, left: 0, right: 0 })).toBeNull();
    expect(serializeResultRangeTsv(p, { top: 0, bottom: 0, left: 1, right: 1 })).toBe("y1");
  });
});

describe("serializeResultRangeCsv", () => {
  it("emits the selected rectangle as CRLF rows with no header", () => {
    const p = page();
    expect(serializeResultRangeCsv(p, { top: 0, bottom: 1, left: 0, right: 1 })).toBe("x1,y1\r\nx2,y2");
    expect(serializeResultRangeCsv(p, { top: 1, bottom: 1, left: 2, right: 2 })).toBe("z2");
  });

  it("quotes commas, quotes, and newlines and keeps empty and NULL distinct from text", () => {
    const p = page({ rows: [["a,b", 'x"y', "l1\nl2"], ["", null, "NULL"]] });
    expect(serializeResultRangeCsv(p, { top: 0, bottom: 1, left: 0, right: 2 })).toBe(
      '"a,b","x""y","l1\nl2"\r\n,,NULL',
    );
  });

  it("protects formula strings including leading whitespace and keeps numbers numeric", () => {
    const p = page({ rows: [[" =1+1", "+cmd", "@ref"], [-7, true, "-text"]] });
    expect(serializeResultRangeCsv(p, { top: 0, bottom: 1, left: 0, right: 2 })).toBe(
      "' =1+1,'+cmd,'@ref\r\n-7,true,'-text",
    );
  });

  it("returns null instead of bytes whenever the range is refused", () => {
    const range = { top: 0, bottom: 0, left: 0, right: 2 };
    const pages = [
      { ...page(), hiddenColumns: new Set([1]) },
      page({ columns: [col("a"), col("b", "masked_no_copy", false), col("c")] }),
      page({ cellTruncated: [[false, true, false]] }),
      page({ cellTruncated: [[false]] }),
    ];
    for (const p of pages) expect(serializeResultRangeCsv(p, range)).toBeNull();
  });
});

function typedCol(
  name: string,
  databaseType: string,
  displayMode: QueryResultColumn["displayMode"] = "raw_copy_allowed",
  copyAllowed = true,
): QueryResultColumn {
  return { name, databaseType, nullable: true, displayMode, copyAllowed };
}

describe("serializeResultRangeJson", () => {
  it("serializes selected rows as JSON objects preserving scalar types", () => {
    const p = page({
      columns: [typedCol("id", "BIGINT"), typedCol("active", "BOOLEAN"), typedCol("note", "VARCHAR")],
      rows: [
        [1, true, null],
        [2, false, "open"],
      ],
    });
    expect(serializeResultRangeJson(p, { top: 0, bottom: 1, left: 0, right: 2 })).toBe(
      JSON.stringify(
        [
          { id: 1, active: true, note: null },
          { id: 2, active: false, note: "open" },
        ],
        null,
        2,
      ),
    );
  });

  it("disambiguates duplicate column names within the selected slice", () => {
    const p = page({
      columns: [col("id"), col("name"), col("name")],
      rows: [[1, "alice", "primary"]],
    });
    expect(serializeResultRangeJson(p, { top: 0, bottom: 0, left: 1, right: 2 })).toBe(
      JSON.stringify([{ "name (1)": "alice", "name (2)": "primary" }], null, 2),
    );
  });

  it("returns null whenever the range is refused", () => {
    const range = { top: 0, bottom: 0, left: 0, right: 2 };
    const pages = [
      { ...page(), hiddenColumns: new Set([1]) },
      page({ columns: [col("a"), col("b", "masked_no_copy", false), col("c")] }),
      page({ columns: [col("a"), col("b", "raw_copy_allowed", false), col("c")] }),
      page({ cellTruncated: [[false, true, false]] }),
      page({ cellTruncated: [[false]] }),
    ];
    for (const p of pages) expect(serializeResultRangeJson(p, range)).toBeNull();
  });
  it("preserves __proto__ column names and avoids collisions with literal disambiguated names", () => {
    const protoPage = page({
      columns: [col("__proto__"), col("value")],
      rows: [["raw", 1], [null, 2]],
      cellTruncated: [[false, false], [false, false]],
    });
    expect(serializeResultRangeJson(protoPage, { top: 0, bottom: 1, left: 0, right: 1 })).toBe(
      '[\n  {\n    "__proto__": "raw",\n    "value": 1\n  },\n  {\n    "__proto__": null,\n    "value": 2\n  }\n]',
    );

    const colliding = page({
      columns: [col("name"), col("name (1)"), col("name")],
      rows: [["first", "literal", "third"]],
      cellTruncated: [[false, false, false]],
    });
    expect(serializeResultRangeJson(colliding, { top: 0, bottom: 0, left: 0, right: 2 })).toBe(
      JSON.stringify([{ "name (2)": "first", "name (1)": "literal", "name (3)": "third" }], null, 2),
    );
  });
});

describe("serializeResultRangeSqlIn", () => {
  it("formats distinct exact numeric strings unquoted, including 64-bit integers and decimals", () => {
    const p = page({
      columns: [typedCol("id", "BIGINT UNSIGNED"), typedCol("amount", "DECIMAL(10,2)")],
      rows: [
        ["9007199254740993", "10.50"],
        [null, "10.50"],
        ["9007199254740993", "-2.25"],
        ["42", null],
      ],
      cellTruncated: [[false, false], [false, false], [false, false], [false, false]],
    });
    expect(serializeResultRangeSqlIn(p, { top: 0, bottom: 3, left: 0, right: 0 })).toBe(
      "(9007199254740993, 42)",
    );
    expect(serializeResultRangeSqlIn(p, { top: 0, bottom: 3, left: 1, right: 1 })).toBe(
      "(10.50, -2.25)",
    );
  });

  it("quotes strings in non-numeric columns and escapes embedded single quotes", () => {
    const p = page({
      columns: [typedCol("code", "VARCHAR")],
      rows: [["101"], ["O'Reilly"], ["101"], [null]],
      cellTruncated: [[false], [false], [false], [false]],
    });
    expect(serializeResultRangeSqlIn(p, { top: 0, bottom: 3, left: 0, right: 0 })).toBe(
      "('101', 'O''Reilly')",
    );
  });

  it("formats JS numbers and booleans directly and deduplicates in display order", () => {
    const nums = page({
      columns: [typedCol("n", "INT")],
      rows: [[10], [2], [10]],
      cellTruncated: [[false], [false], [false]],
    });
    expect(serializeResultRangeSqlIn(nums, { top: 0, bottom: 2, left: 0, right: 0 })).toBe("(10, 2)");

    const bools = page({
      columns: [typedCol("flag", "BOOLEAN")],
      rows: [[true], [false], [true]],
      cellTruncated: [[false], [false], [false]],
    });
    expect(serializeResultRangeSqlIn(bools, { top: 0, bottom: 2, left: 0, right: 0 })).toBe("(TRUE, FALSE)");
  });

  it("returns null for multi-column ranges, all-NULL ranges, or refused ranges", () => {
    const multi = page();
    expect(serializeResultRangeSqlIn(multi, { top: 0, bottom: 1, left: 0, right: 1 })).toBeNull();

    const allNull = page({
      columns: [col("a")],
      rows: [[null], [null]],
      cellTruncated: [[false], [false]],
    });
    expect(serializeResultRangeSqlIn(allNull, { top: 0, bottom: 1, left: 0, right: 0 })).toBeNull();

    const masked = page({ columns: [col("s", "masked_no_copy", false)], rows: [["[MASKED]"]], cellTruncated: [[false]] });
    expect(serializeResultRangeSqlIn(masked, { top: 0, bottom: 0, left: 0, right: 0 })).toBeNull();

    const truncated = page({ columns: [col("a")], rows: [["abc"]], cellTruncated: [[true]] });
    expect(serializeResultRangeSqlIn(truncated, { top: 0, bottom: 0, left: 0, right: 0 })).toBeNull();
  });
});

describe("computeResultRangeStats", () => {
  it("computes counts and safe numeric summaries for clean selections", () => {
    const p = page({
      columns: [typedCol("id", "BIGINT"), typedCol("amount", "DECIMAL(10,2)")],
      rows: [
        [10, "1.50"],
        [20, "2.50"],
        [10, null],
      ],
      cellTruncated: [[false, false], [false, false], [false, false]],
    });
    expect(computeResultRangeStats(p, { top: 0, bottom: 2, left: 0, right: 1 })).toEqual({
      cellCount: 6,
      rowCount: 3,
      colCount: 2,
      statsEligible: true,
      nonNullCount: 5,
      distinctCount: 4,
      numericCount: 5,
      sum: 44,
      avg: 8.8,
      min: 1.5,
      max: 20,
    });
  });

  it("never summarizes unsafe 64-bit integer strings, over-15-digit decimals, or VARCHAR digits", () => {
    const p = page({
      columns: [
        typedCol("big_id", "BIGINT UNSIGNED"),
        typedCol("prec", "DECIMAL(38,18)"),
        typedCol("code", "VARCHAR"),
      ],
      rows: [["9007199254740993", "1.000000000000000001", "12345"]],
      cellTruncated: [[false, false, false]],
    });
    expect(computeResultRangeStats(p, { top: 0, bottom: 0, left: 0, right: 2 })).toEqual({
      cellCount: 3,
      rowCount: 1,
      colCount: 3,
      statsEligible: true,
      nonNullCount: 3,
      distinctCount: 3,
      numericCount: 0,
      sum: null,
      avg: null,
      min: null,
      max: null,
    });
  });

  it("fails closed with statsEligible=false over masked, truncated, or hidden selections", () => {
    const masked = page({
      columns: [typedCol("id", "INT"), typedCol("secret", "VARCHAR", "masked_no_copy", false)],
      rows: [[1, "[MASKED]"], [2, "[MASKED]"]],
      cellTruncated: [[false, false], [false, false]],
    });
    expect(computeResultRangeStats(masked, { top: 0, bottom: 1, left: 0, right: 1 })).toEqual({
      cellCount: 4,
      rowCount: 2,
      colCount: 2,
      statsEligible: false,
    });

    const truncated = page({
      columns: [typedCol("id", "INT"), typedCol("pad", "TEXT")],
      rows: [[1, "aaa"], [2, "bbb"]],
      cellTruncated: [[false, false], [false, true]],
    });
    expect(computeResultRangeStats(truncated, { top: 0, bottom: 1, left: 0, right: 1 })).toEqual({
      cellCount: 4,
      rowCount: 2,
      colCount: 2,
      statsEligible: false,
    });

    const hidden = { ...page(), hiddenColumns: new Set([1]) };
    expect(computeResultRangeStats(hidden, { top: 0, bottom: 1, left: 0, right: 2 })).toEqual({
      cellCount: 6,
      rowCount: 2,
      colCount: 3,
      statsEligible: false,
    });
  });

  it("invalidates numeric summary when exact-numeric selections mix unsafe values or overflow safe integers", () => {
    const mixedUnsafe = page({
      columns: [typedCol("big_id", "BIGINT UNSIGNED")],
      rows: [["10"], ["9007199254740993"], ["20"]],
      cellTruncated: [[false], [false], [false]],
    });
    expect(computeResultRangeStats(mixedUnsafe, { top: 0, bottom: 2, left: 0, right: 0 })).toEqual({
      cellCount: 3,
      rowCount: 3,
      colCount: 1,
      statsEligible: true,
      nonNullCount: 3,
      distinctCount: 3,
      numericCount: 0,
      sum: null,
      avg: null,
      min: null,
      max: null,
    });

    const pgNan = page({
      columns: [typedCol("amount", "NUMERIC")],
      rows: [["10"], ["NaN"], ["20"]],
      cellTruncated: [[false], [false], [false]],
    });
    expect(computeResultRangeStats(pgNan, { top: 0, bottom: 2, left: 0, right: 0 })).toMatchObject({
      statsEligible: true,
      numericCount: 0,
      sum: null,
    });

    const intSumOverflow = page({
      columns: [typedCol("big_id", "BIGINT")],
      rows: [["5000000000000000"], ["5000000000000001"]],
      cellTruncated: [[false], [false]],
    });
    expect(computeResultRangeStats(intSumOverflow, { top: 0, bottom: 1, left: 0, right: 0 })).toMatchObject({
      statsEligible: true,
      nonNullCount: 2,
      numericCount: 0,
      sum: null,
    });

    const decimalUnderflow = page({
      columns: [typedCol("tiny", "DECIMAL(65,30)")],
      rows: [["1.5"], [`0.${"0".repeat(350)}1`]],
      cellTruncated: [[false], [false]],
    });
    expect(computeResultRangeStats(decimalUnderflow, { top: 0, bottom: 1, left: 0, right: 0 })).toMatchObject({
      statsEligible: true,
      nonNullCount: 2,
      numericCount: 0,
      sum: null,
    });
  });
});
