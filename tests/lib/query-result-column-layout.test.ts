import { beforeEach, describe, expect, it } from "vitest";

import {
  applyPersistedColumnLayout,
  buildColumnLayoutKeys,
  buildColumnLayoutSignature,
  clearResultColumnLayout,
  loadResultColumnLayout,
  MAX_COLUMN_LAYOUT_ENTRIES,
  QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY,
  saveResultColumnLayout,
} from "@/lib/query-result-column-layout";

const BOUNDS = { defaultWidth: 160, minWidth: 104, maxWidth: 640 } as const;

describe("query-result-column-layout (#171)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("derives deterministic non-sensitive signatures from targetId + sorted column names", () => {
    const sigA = buildColumnLayoutSignature(42, ["id", "name", "email"]);
    const sigReordered = buildColumnLayoutSignature(42, ["email", "id", "name"]);
    const sigOtherTarget = buildColumnLayoutSignature(99, ["id", "name", "email"]);
    const sigOtherCols = buildColumnLayoutSignature(42, ["id", "name", "status"]);

    expect(sigA).toBe(sigReordered);
    expect(sigA).not.toBe(sigOtherTarget);
    expect(sigA).not.toBe(sigOtherCols);
    expect(sigA.startsWith("t42:")).toBe(true);
  });

  it("round-trips widths and hidden columns without storing default widths or sensitive data", () => {
    const columns = ["id", "email", "notes"];
    saveResultColumnLayout(7, columns, {
      widths: [160, 280, 160],
      hiddenColumns: new Set([2]),
      ...BOUNDS,
    });

    const loaded = loadResultColumnLayout(7, columns);
    expect(loaded).toEqual({
      widths: { email: 280 },
      hidden: ["notes"],
    });

    // Reordered column projection on the same target restores preferences by column name.
    const reordered = applyPersistedColumnLayout(["notes", "email", "id"], loaded, BOUNDS);
    expect(reordered.widths).toEqual([160, 280, 160]);
    expect([...reordered.hiddenColumns]).toEqual([0]);

    // Raw localStorage payload stores ONLY structural signature, widths, and hidden column names.
    const raw = localStorage.getItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY) ?? "";
    expect(raw).toContain("email");
    expect(raw).toContain("notes");
    expect(raw).not.toContain("SELECT");
    expect(raw).not.toContain("rowCount");
  });

  it("enforces bounded LRU eviction at 50 entries and preserves recently read entries", () => {
    for (let i = 1; i <= MAX_COLUMN_LAYOUT_ENTRIES; i += 1) {
      saveResultColumnLayout(1, [`col_${i}`, "id"], {
        widths: [200 + i, 160],
        hiddenColumns: new Set(),
        ...BOUNDS,
      });
    }

    // Touch entry 1 via load so entry 2 becomes the least-recently-used entry.
    expect(loadResultColumnLayout(1, ["col_1", "id"])).toEqual({
      widths: { col_1: 201 },
      hidden: [],
    });

    // Insert 51st distinct signature -> evicts entry 2, keeps entry 1 and entry 51.
    saveResultColumnLayout(1, ["col_51", "id"], {
      widths: [310, 160],
      hiddenColumns: new Set(),
      ...BOUNDS,
    });

    const parsed = JSON.parse(
      localStorage.getItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY) ?? "{}",
    ) as { entries: unknown[] };
    expect(parsed.entries).toHaveLength(MAX_COLUMN_LAYOUT_ENTRIES);
    expect(loadResultColumnLayout(1, ["col_1", "id"])).not.toBeNull();
    expect(loadResultColumnLayout(1, ["col_2", "id"])).toBeNull();
    expect(loadResultColumnLayout(1, ["col_51", "id"])).toEqual({
      widths: { col_51: 310 },
      hidden: [],
    });
  });

  it("gracefully ignores missing or renamed columns, clamps widths, and never hides all columns", () => {
    const applied = applyPersistedColumnLayout(
      ["id", "renamed_note"],
      {
        widths: { id: 9999, old_note: 300, renamed_note: 50 },
        hidden: ["id", "old_note", "renamed_note"],
      },
      BOUNDS,
    );

    // Out-of-bounds widths clamp to [104, 640]; missing `old_note` is ignored;
    // at least column 0 stays visible even when every surviving column was hidden.
    expect(applied.widths).toEqual([640, 104]);
    expect([...applied.hiddenColumns]).toEqual([1]);
  });

  it("disambiguates duplicate column headers and removes entries cleanly on clear or reset to defaults", () => {
    expect(buildColumnLayoutKeys(["id", "name", "id"])).toEqual(["id#1", "name", "id#2"]);

    saveResultColumnLayout(12, ["id", "name", "id"], {
      widths: [240, 160, 320],
      hiddenColumns: new Set([2]),
      ...BOUNDS,
    });
    const loaded = loadResultColumnLayout(12, ["id", "name", "id"]);
    expect(loaded).toEqual({
      widths: { "id#1": 240, "id#2": 320 },
      hidden: ["id#2"],
    });

    clearResultColumnLayout(12, ["id", "name", "id"]);
    expect(loadResultColumnLayout(12, ["id", "name", "id"])).toBeNull();

    // Corrupted JSON in localStorage falls back safely without throwing.
    localStorage.setItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY, "{broken json");
    expect(loadResultColumnLayout(12, ["id", "name"])).toBeNull();
  });
});
