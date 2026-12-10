import { describe, expect, it } from "vitest";

import {
  computeColumnProfile,
  formatProfileNumber,
  formatProfilePercent,
} from "@/lib/query-result-column-profile";

describe("query-result-column-profile", () => {
  it("handles empty result sets and invalid column indices safely", () => {
    expect(computeColumnProfile([], 0)).toEqual({
      columnIndex: 0,
      totalRows: 0,
      nonNullCount: 0,
      nullCount: 0,
      nullPercent: 0,
      distinctCount: 0,
      numericStats: null,
      topValues: [],
    });

    expect(computeColumnProfile([[1]], -1)).toEqual({
      columnIndex: -1,
      totalRows: 0,
      nonNullCount: 0,
      nullCount: 0,
      nullPercent: 0,
      distinctCount: 0,
      numericStats: null,
      topValues: [],
    });
  });

  it("handles all-NULL columns without numeric stats or top values", () => {
    const profile = computeColumnProfile([[null], [null], [undefined]], 0);
    expect(profile.totalRows).toBe(3);
    expect(profile.nonNullCount).toBe(0);
    expect(profile.nullCount).toBe(3);
    expect(profile.nullPercent).toBe(100);
    expect(profile.distinctCount).toBe(0);
    expect(profile.numericStats).toBeNull();
    expect(profile.topValues).toEqual([]);
  });

  it("computes numeric stats across finite numbers and canonical numeric strings", () => {
    const rows = [[10], ["20.5"], ["-5"], [" 1.5e1 "], [null], ["007"], ["not-a-num"]];
    const profile = computeColumnProfile(rows, 0);

    expect(profile.totalRows).toBe(7);
    expect(profile.nonNullCount).toBe(6);
    expect(profile.nullCount).toBe(1);
    expect(profile.nullPercent).toBeCloseTo((1 / 7) * 100, 6);
    expect(profile.distinctCount).toBe(6);

    // 10, 20.5, -5, 15 => count 4, sum 40.5, avg 10.125, min -5, max 20.5 ("007" is not canonical numeric).
    expect(profile.numericStats).toEqual({
      count: 4,
      min: -5,
      max: 20.5,
      avg: 10.125,
      sum: 40.5,
    });
  });

  it("never coerces booleans into numeric stats and preserves masked/object values verbatim", () => {
    const boolProfile = computeColumnProfile([[true], [false], [true]], 0);
    expect(boolProfile.numericStats).toBeNull();
    expect(boolProfile.distinctCount).toBe(2);
    expect(boolProfile.topValues).toEqual([
      { value: "true", count: 2, percent: (2 / 3) * 100 },
      { value: "false", count: 1, percent: (1 / 3) * 100 },
    ]);

    const maskedAndObject = computeColumnProfile(
      [
        ["[MASKED]", { a: 1 }],
        ["[MASKED]", { a: 1 }],
        ["[blocked]", { b: 2 }],
      ],
      0,
    );
    expect(maskedAndObject.numericStats).toBeNull();
    expect(maskedAndObject.topValues[0]).toEqual({
      value: "[MASKED]",
      count: 2,
      percent: (2 / 3) * 100,
    });

    const objectProfile = computeColumnProfile(
      [
        [{ a: 1 }],
        [{ a: 1 }],
        [{ b: 2 }],
      ],
      0,
    );
    expect(objectProfile.distinctCount).toBe(2);
    expect(objectProfile.topValues[0]?.value).toBe('{"a":1}');
  });

  it("returns top 5 values sorted by descending count then lexicographically", () => {
    const rows = [
      ["zeta"],
      ["alpha"],
      ["beta"],
      ["alpha"],
      ["delta"],
      ["gamma"],
      ["beta"],
      ["epsilon"],
      ["eta"],
      ["delta"],
    ];
    const profile = computeColumnProfile(rows, 0);

    expect(profile.distinctCount).toBe(7);
    expect(profile.topValues).toHaveLength(5);
    // Count 2 ties: alpha, beta, delta (lexicographical order), then count 1 ties: epsilon, eta.
    expect(profile.topValues.map((item) => [item.value, item.count])).toEqual([
      ["alpha", 2],
      ["beta", 2],
      ["delta", 2],
      ["epsilon", 1],
      ["eta", 1],
    ]);
  });

  it("formats numbers and percentages with bounded precision", () => {
    expect(formatProfileNumber(1234.56789, "en")).toBe("1,234.5679");
    expect(formatProfileNumber(-0, "en")).toBe("0");
    expect(formatProfileNumber(0.000012346, "en")).toBe("0.00001235");
    expect(formatProfilePercent(33.3333, "en")).toBe("33.3%");
    expect(formatProfilePercent(0, "en")).toBe("0%");
    expect(formatProfilePercent(100, "en")).toBe("100%");
  });
});
