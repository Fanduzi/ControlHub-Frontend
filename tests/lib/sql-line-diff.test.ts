import { describe, expect, it } from "vitest";

import {
  computeInlineTokenDiff,
  computeSqlCodeDiff,
} from "@/lib/sql-line-diff";

describe("sql-line-diff", () => {
  it("computes paired split and unified rows with inline token highlights", () => {
    const before = [
      "CREATE TABLE `approve_business` (",
      "  `id` bigint NOT NULL,",
      "  `biz_data` text NULL COMMENT 'data',",
      "  UNIQUE KEY `uniq_old` (`id`)",
      ") ENGINE=InnoDB;",
    ].join("\n");
    const after = [
      "CREATE TABLE `approve_business` (",
      "  `id` bigint NOT NULL,",
      "  `app_id` varchar(64) NOT NULL DEFAULT '',",
      "  `biz_data` longtext NULL COMMENT 'data',",
      "  KEY `idx_new` (`id`)",
      ") ENGINE=InnoDB;",
    ].join("\n");

    const diff = computeSqlCodeDiff(before, after);
    expect(diff.additions).toBe(3);
    expect(diff.deletions).toBe(2);
    expect(diff.splitRows.some((r) => r.rowKind === "context")).toBe(true);
    expect(diff.splitRows.some((r) => r.rowKind === "modified")).toBe(true);
    expect(diff.splitRows.some((r) => r.rowKind === "added")).toBe(true);
    expect(diff.unifiedRows.filter((r) => r.kind === "added")).toHaveLength(3);
    expect(diff.unifiedRows.filter((r) => r.kind === "removed")).toHaveLength(2);
  });

  it("highlights only changed SQL tokens inside a modified column line", () => {
    const { left, right } = computeInlineTokenDiff(
      "  `biz_data` text NULL COMMENT 'data',",
      "  `biz_data` longtext NULL COMMENT 'data',",
    );
    expect(left.filter((s) => s.changed).map((s) => s.text)).toEqual(["text"]);
    expect(right.filter((s) => s.changed).map((s) => s.text)).toEqual([
      "longtext",
    ]);
  });

  it("handles missing-in-target and extra-in-target empty sides cleanly", () => {
    const addedOnly = computeSqlCodeDiff(
      "",
      "CREATE TABLE `t` (\n  `id` bigint\n);",
    );
    expect(addedOnly.additions).toBe(3);
    expect(addedOnly.deletions).toBe(0);
    expect(addedOnly.splitRows.every((r) => r.rowKind === "added")).toBe(true);

    const removedOnly = computeSqlCodeDiff("CREATE TABLE `t` (\n  `id` bigint\n);", "");
    expect(removedOnly.additions).toBe(0);
    expect(removedOnly.deletions).toBe(3);
    expect(removedOnly.splitRows.every((r) => r.rowKind === "removed")).toBe(
      true,
    );
  });
});
