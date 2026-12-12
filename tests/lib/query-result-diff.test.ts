import { describe, expect, it, vi } from "vitest";

import {
  computeQueryResultDiff,
  getComparableKeyColumns,
  MAX_RESULT_DIFF_ROWS,
  type ResultDiffSnapshot,
} from "@/lib/query-result-diff";
import type { QueryResultColumn } from "@/types/query-execution";

function copyableCol(name: string): QueryResultColumn {
  return {
    name,
    databaseType: "varchar",
    nullable: true,
    displayMode: "raw_copy_allowed",
    copyAllowed: true,
  };
}

function maskedCol(name: string): QueryResultColumn {
  return {
    name,
    databaseType: "varchar",
    nullable: true,
    displayMode: "masked_no_copy",
    copyAllowed: false,
  };
}

function blockedCol(name: string): QueryResultColumn {
  return {
    name,
    databaseType: "varchar",
    nullable: true,
    displayMode: "blocked",
    copyAllowed: false,
  };
}

describe("computeQueryResultDiff", () => {
  it("computes positional diffs with +, -, ~, = markers and zero web storage writes", () => {
    const localSet = vi.spyOn(Storage.prototype, "setItem");

    const left: ResultDiffSnapshot = {
      id: "snap-1",
      label: "Before",
      columns: [copyableCol("id"), copyableCol("status")],
      rows: [
        [1, "open"],
        [2, "open"],
        [3, "closed"],
      ],
      cellTruncated: [
        [false, false],
        [false, false],
        [false, false],
      ],
    };
    const right: ResultDiffSnapshot = {
      id: "snap-2",
      label: "After",
      columns: [copyableCol("id"), copyableCol("status")],
      rows: [
        [1, "open"],
        [2, "resolved"],
      ],
      cellTruncated: [
        [false, false],
        [false, false],
      ],
    };

    const report = computeQueryResultDiff(left, right);
    expect(report.alignment).toBe("positional");
    expect(report.summary).toEqual({
      added: 0,
      removed: 1,
      modified: 1,
      unchanged: 1,
      excludedColumnCount: 0,
      hasExcludedTruncatedCells: false,
    });
    expect(report.rows.map((r) => [r.status, r.marker])).toEqual([
      ["unchanged", "="],
      ["modified", "~"],
      ["removed", "-"],
    ]);
    expect(localSet).not.toHaveBeenCalled();
    localSet.mockRestore();
  });

  it("aligns rows by copyable key column O(N) including reordered and duplicate keys", () => {
    const left: ResultDiffSnapshot = {
      id: "l",
      label: "Left",
      columns: [copyableCol("id"), copyableCol("amount")],
      rows: [
        [10, 100],
        [20, 200],
        [20, 250],
      ],
      cellTruncated: [
        [false, false],
        [false, false],
        [false, false],
      ],
    };
    const right: ResultDiffSnapshot = {
      id: "r",
      label: "Right",
      columns: [copyableCol("id"), copyableCol("amount")],
      rows: [
        [20, 200],
        [30, 300],
        [10, 150],
      ],
      cellTruncated: [
        [false, false],
        [false, false],
        [false, false],
      ],
    };

    expect(getComparableKeyColumns(left, right)).toEqual(["id", "amount"]);
    const report = computeQueryResultDiff(left, right, { keyColumn: "id" });
    expect(report.alignment).toBe("key");
    expect(report.keyColumn).toBe("id");
    expect(report.summary).toEqual({
      added: 1,
      removed: 1,
      modified: 1,
      unchanged: 1,
      excludedColumnCount: 0,
      hasExcludedTruncatedCells: false,
    });
    expect(report.rows.map((r) => `${r.marker}${r.rowLabel}`)).toEqual([
      "=20",
      "+30",
      "~10",
      "-20",
    ]);
  });

  it("strictly excludes masked/blocked columns and truncated cells from comparison and key selection", () => {
    const left: ResultDiffSnapshot = {
      id: "l",
      label: "Left",
      columns: [
        copyableCol("id"),
        maskedCol("email"),
        blockedCol("api_secret"),
        copyableCol("payload"),
      ],
      rows: [[1, "a***@example.com", "[BLOCKED]", "long-left..."]],
      cellTruncated: [[false, false, false, true]],
    };
    const right: ResultDiffSnapshot = {
      id: "r",
      label: "Right",
      columns: [
        copyableCol("id"),
        maskedCol("email"),
        blockedCol("api_secret"),
        copyableCol("payload"),
      ],
      rows: [[1, "b***@example.com", "[BLOCKED]", "long-right..."]],
      cellTruncated: [[false, false, false, false]],
    };

    // Masked and blocked columns MUST NOT be offered as join keys.
    expect(getComparableKeyColumns(left, right)).toEqual(["id", "payload"]);

    // Even if a caller passes a masked key column, diff fails closed to positional.
    const report = computeQueryResultDiff(left, right, { keyColumn: "email" });
    expect(report.alignment).toBe("positional");
    expect(report.keyColumn).toBeNull();
    expect(report.summary.excludedColumnCount).toBe(2);
    expect(report.summary.hasExcludedTruncatedCells).toBe(true);
    // Differences in masked/truncated cells MUST NOT mark the row modified or expose values.
    expect(report.rows[0]!.status).toBe("unchanged");
    const cells = report.rows[0]!.cells;
    expect(cells[1]).toEqual({
      status: "excluded",
      excludedReason: "masked",
      leftValue: undefined,
      rightValue: undefined,
    });
    expect(cells[2]).toEqual({
      status: "excluded",
      excludedReason: "masked",
      leftValue: undefined,
      rightValue: undefined,
    });
    expect(cells[3]).toEqual({
      status: "excluded",
      excludedReason: "truncated",
      leftValue: undefined,
      rightValue: undefined,
    });
  });

  it("caps diff processing at MAX_RESULT_DIFF_ROWS (500)", () => {
    const rows = Array.from({ length: 520 }, (_, i) => [i]);
    const trunc = Array.from({ length: 520 }, () => [false]);
    const snap: ResultDiffSnapshot = {
      id: "big",
      label: "Big",
      columns: [copyableCol("id")],
      rows,
      cellTruncated: trunc,
    };
    const report = computeQueryResultDiff(snap, snap);
    expect(report.rows).toHaveLength(MAX_RESULT_DIFF_ROWS);
    expect(report.summary.unchanged).toBe(MAX_RESULT_DIFF_ROWS);
  });
});
