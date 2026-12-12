import { describe, expect, it, vi } from "vitest";

import {
  computeCellTextDiff,
  computeCellTextStats,
  detectCellStructuralHints,
  minifyResultJson,
} from "@/lib/query-result-cell-diff";

describe("query-result-cell-diff", () => {
  it("computes accurate UTF-8 bytes, Unicode code-point chars, and line counts including CJK and surrogate-pair emoji", () => {
    const stats = computeCellTextStats("hello\n数据库🚀");
    // 6 ("hello\n") + 3 CJK + 1 emoji code point = 10 chars (not 11 UTF-16 code units)
    expect(stats.chars).toBe(10);
    // "hello\n" (6) + 3 CJK (9) + emoji (4) = 19 UTF-8 bytes
    expect(stats.bytes).toBe(19);
    expect(stats.lines).toBe(2);
    expect(computeCellTextStats("")).toEqual({ bytes: 0, chars: 0, lines: 0 });
  });

  it("detects JSON object, JSON array, UUID, and ISO-8601 structural hints", () => {
    expect(detectCellStructuralHints('{"tier":"gold"}')).toEqual(["json_object"]);
    expect(detectCellStructuralHints("[1,2,3]")).toEqual(["json_array"]);
    expect(
      detectCellStructuralHints("550e8400-e29b-41d4-a716-446655440000"),
    ).toEqual(["uuid"]);
    expect(detectCellStructuralHints("2026-12-12T08:30:00Z")).toEqual([
      "iso8601",
    ]);
    expect(detectCellStructuralHints("plain text value")).toEqual([]);
  });

  it("minifies valid JSON while preserving exact numeric lexemes and key order", () => {
    const raw = '{\n  "big": 9007199254740993,\n  "a": "hello world"\n}';
    expect(minifyResultJson(raw)).toBe(
      '{"big":9007199254740993,"a":"hello world"}',
    );
    expect(minifyResultJson("not json")).toBeNull();
    expect(minifyResultJson("42")).toBeNull();
  });

  it("computes pure in-memory line diffs with zero browser storage writes", () => {
    const localSet = vi.spyOn(Storage.prototype, "setItem");

    const identical = computeCellTextDiff("a\nb", "a\nb");
    expect(identical.identical).toBe(true);
    expect(identical.unchanged).toBe(2);

    const diff = computeCellTextDiff("{\n  \"a\": 1,\n  \"b\": 2\n}", "{\n  \"a\": 1,\n  \"b\": 3,\n  \"c\": 4\n}");
    expect(diff.identical).toBe(false);
    expect(diff.removed).toBeGreaterThan(0);
    expect(diff.added).toBeGreaterThan(0);
    expect(diff.lines.some((l) => l.kind === "removed" && l.text.includes('"b": 2'))).toBe(true);
    expect(diff.lines.some((l) => l.kind === "added" && l.text.includes('"c": 4'))).toBe(true);
    expect(localSet).not.toHaveBeenCalled();

    localSet.mockRestore();
  });
});
