import { IntlProvider } from "use-intl";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "@/messages/en.json";
import { RelatedRecordsPanel, ResultTable } from "@/components/query/query-result-table";
import { ReadyWorksheet } from "@/components/query/query-worksheet-panels";
import { QUERY_RESULT_DENSITY_STORAGE_KEY } from "@/lib/query-editor-preferences";
import { QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY } from "@/lib/query-result-column-layout";
import { SchemaCatalog } from "@/lib/schema-catalog";
import type {
  QueryResultCellValue,
  QueryResultColumn,
  RelatedRecordNavigationResponse,
} from "@/types/query-execution";

const mockCopyToClipboard = vi.fn();

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: (...args: unknown[]) => mockCopyToClipboard(...args),
}));

vi.mock("@/components/query/sql-code-editor", async () => {
  const { SqlCodeEditorClient } = await vi.importActual<
    typeof import("@/components/query/sql-code-editor-client")
  >("@/components/query/sql-code-editor-client");
  return { SqlCodeEditor: SqlCodeEditorClient };
});

function col(
  name: string,
  databaseType = "VARCHAR",
  displayMode: QueryResultColumn["displayMode"] = "raw_copy_allowed",
  copyAllowed = true,
): QueryResultColumn {
  return { name, databaseType, nullable: true, displayMode, copyAllowed };
}

function renderIntl(ui: React.ReactElement) {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      {ui}
    </IntlProvider>,
  );
}

describe("M16 Query Result Grid Ergonomics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockCopyToClipboard.mockResolvedValue(true);
  });

  it("auto-fits a single column on resize-handle double-click and all visible columns from the popover", async () => {
    const user = userEvent.setup();
    renderIntl(
      <ResultTable
        columns={[col("id", "BIGINT"), col("description", "VARCHAR")]}
        rows={[
          [1, "a much longer description value that exceeds the default width"],
          [2, "short"],
        ]}
        cellTruncated={[
          [false, false],
          [false, false],
        ]}
        exportEnabled
        pageViewEnabled
      />,
    );

    const idHeader = screen.getByRole("columnheader", { name: "id" });
    const descHeader = screen.getByRole("columnheader", { name: "description" });
    expect(idHeader).toHaveAttribute("aria-description", "Width: 160px");
    expect(descHeader).toHaveAttribute("aria-description", "Width: 160px");

    const idHandle = within(idHeader).getByTestId("result-column-resize");
    fireEvent.doubleClick(idHandle);
    expect(idHeader).toHaveAttribute("aria-description", "Width: 104px");
    expect(idHeader).toHaveAttribute("aria-selected", "false");
    expect(descHeader).toHaveAttribute("aria-description", "Width: 160px");

    await user.click(screen.getByRole("button", { name: "Visible columns" }));
    await user.click(screen.getByTestId("auto-fit-columns"));

    const descWidthMatch = descHeader.getAttribute("aria-description")?.match(/Width: (\d+)px/);
    expect(Number(descWidthMatch?.[1])).toBeGreaterThan(300);
  });

  it("hides only genuine copyable all-NULL columns without hiding masked columns or altering export", async () => {
    const user = userEvent.setup();
    const createdBlobs: Blob[] = [];
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      if (obj instanceof Blob) createdBlobs.push(obj);
      return "blob:test";
    });
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    try {
      const { rerender } = renderIntl(
        <ResultTable
          columns={[
            col("id", "BIGINT"),
            col("all_null", "VARCHAR"),
            col("masked_null", "VARCHAR", "masked_no_copy", false),
            col("note", "VARCHAR"),
          ]}
          rows={[
            [1, null, null, "alpha"],
            [2, null, null, "beta"],
          ]}
          cellTruncated={[
            [false, false, false, false],
            [false, false, false, false],
          ]}
          exportEnabled
          pageViewEnabled
        />,
      );

      await user.click(screen.getByRole("button", { name: "Visible columns" }));
      const hideNullBtn = screen.getByTestId("hide-all-null-columns");
      expect(hideNullBtn).toBeEnabled();
      await user.click(hideNullBtn);

      expect(screen.queryByRole("columnheader", { name: "all_null" })).toBeNull();
      expect(screen.getByRole("columnheader", { name: "masked_null" })).toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: "id" })).toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: "note" })).toBeInTheDocument();

      // Re-open: no more hideable all-NULL columns left, so button is disabled.
      await user.click(screen.getByRole("button", { name: "Visible columns" }));
      expect(screen.getByTestId("hide-all-null-columns")).toBeDisabled();
      await user.keyboard("{Escape}");

      // Clean exportable page: hiding all-NULL column leaves whole-page JSON export intact.
      rerender(
        <IntlProvider locale="en" messages={enMessages}>
          <ResultTable
            key="clean-export"
            columns={[col("id", "BIGINT"), col("all_null", "VARCHAR")]}
            rows={[[1, null], [2, null]]}
            cellTruncated={[[false, false], [false, false]]}
            exportEnabled
            pageViewEnabled
          />
        </IntlProvider>,
      );

      await user.click(screen.getByRole("button", { name: "Visible columns" }));
      await user.click(screen.getByTestId("hide-all-null-columns"));
      expect(screen.queryByRole("columnheader", { name: "all_null" })).toBeNull();

      await user.click(screen.getByTestId("export-json"));
      expect(createdBlobs).toHaveLength(1);
      const exportedText = await createdBlobs[0]!.text();
      expect(JSON.parse(exportedText)).toEqual({
        columns: ["id", "all_null"],
        rows: [
          [1, null],
          [2, null],
        ],
      });
    } finally {
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
      anchorClick.mockRestore();
    }
  });

  it("persists row density across mounts and applies density classes", async () => {
    const user = userEvent.setup();
    const { container, unmount } = renderIntl(
      <ResultTable
        columns={[col("id", "BIGINT"), col("note", "VARCHAR")]}
        rows={[[1, "alpha"]]}
        cellTruncated={[[false, false]]}
        exportEnabled={false}
        pageViewEnabled
      />,
    );

    const wrapper = container.querySelector("[data-density]");
    expect(wrapper).toHaveAttribute("data-density", "default");
    const select = screen.getByTestId("result-density-select");
    expect(select).toHaveValue("default");

    await user.selectOptions(select, "compact");
    expect(wrapper).toHaveAttribute("data-density", "compact");
    expect(localStorage.getItem(QUERY_RESULT_DENSITY_STORAGE_KEY)).toBe("compact");
    expect(screen.getByRole("cell", { name: "alpha" }).className).toContain("text-[11px]");
    unmount();

    const remounted = renderIntl(
      <ResultTable
        columns={[col("id", "BIGINT"), col("note", "VARCHAR")]}
        rows={[[1, "alpha"]]}
        cellTruncated={[[false, false]]}
        exportEnabled={false}
        pageViewEnabled
      />,
    );
    expect(remounted.container.querySelector("[data-density]")).toHaveAttribute("data-density", "compact");
    expect(screen.getByTestId("result-density-select")).toHaveValue("compact");
  });

  it("toggles transposed record view and supports cell viewer, copy, and FK navigation on transposed cells", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    renderIntl(
      <ResultTable
        columns={[col("id", "BIGINT"), col("payload", "VARCHAR"), col("empty", "VARCHAR")]}
        rows={[
          [10, '{"status":"open","id":10}', null],
          [20, "second-note", null],
        ]}
        cellTruncated={[
          [false, false, false],
          [false, false, false],
        ]}
        navigationCapability={{
          sourceDatabase: "app",
          sourceObject: "orders",
          foreignKeys: [
            {
              name: "fk_orders_parent",
              columns: ["id"],
              referencedDatabase: "app",
              referencedObject: "parents",
              referencedColumns: ["id"],
              onUpdate: "CASCADE",
              onDelete: "RESTRICT",
            },
          ],
          foreignKeysTruncated: false,
          onNavigate,
        }}
        exportEnabled={false}
        pageViewEnabled
      />,
    );

    // Hide `empty` column first, then transpose — hidden column stays omitted.
    await user.click(screen.getByRole("button", { name: "Visible columns" }));
    await user.click(screen.getByRole("checkbox", { name: "empty" }));
    await user.keyboard("{Escape}");

    const transposeBtn = screen.getByTestId("toggle-transpose-view");
    expect(transposeBtn).toHaveAttribute("aria-pressed", "false");
    await user.click(transposeBtn);
    expect(transposeBtn).toHaveAttribute("aria-pressed", "true");

    const transposedGrid = screen.getByTestId("result-transposed-grid");
    expect(within(transposedGrid).getByRole("columnheader", { name: "Field" })).toBeInTheDocument();
    expect(within(transposedGrid).getByRole("columnheader", { name: "Row 1" })).toBeInTheDocument();
    expect(within(transposedGrid).getByRole("columnheader", { name: "Row 2" })).toBeInTheDocument();
    expect(within(transposedGrid).queryByRole("rowheader", { name: "empty" })).toBeNull();

    const jsonCell = within(transposedGrid).getByRole("cell", { name: '{"status":"open","id":10}' });
    await user.click(jsonCell);
    expect(jsonCell).toHaveAttribute("aria-selected", "true");
    expect(jsonCell).toHaveAttribute("data-selected", "");

    // View value, Copy as JSON, Copy as SQL IN, and Related records all work on transposed selection.
    expect(screen.getByRole("button", { name: "View value" })).toBeEnabled();
    expect(screen.getByTestId("related-records")).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Copy as JSON" }));
    expect(mockCopyToClipboard).toHaveBeenLastCalledWith(
      JSON.stringify([{ payload: '{"status":"open","id":10}' }], null, 2),
    );

    await user.click(screen.getByRole("button", { name: "View value" }));
    const content = screen.getByTestId("result-cell-content");
    const expectedPretty = '{\n  "status": "open",\n  "id": 10\n}';
    expect(content.textContent).toBe(expectedPretty);

    // Search inside cell viewer highlights matches while keeping textContent identical.
    await user.type(screen.getByTestId("result-cell-search"), "OPEN");
    expect(screen.getByTestId("result-cell-match-count")).toHaveTextContent("1 matches");
    expect(content.querySelectorAll("mark")).toHaveLength(1);
    expect(content.textContent).toBe(expectedPretty);

    // Copy value copies currently displayed (formatted JSON) text.
    await user.click(screen.getByTestId("result-cell-copy"));
    expect(mockCopyToClipboard).toHaveBeenLastCalledWith(expectedPretty);

    // Switch to Raw text and copy again.
    await user.click(screen.getByRole("button", { name: "Raw text" }));
    await user.click(screen.getByTestId("result-cell-copy"));
    expect(mockCopyToClipboard).toHaveBeenLastCalledWith('{"status":"open","id":10}');
    await user.keyboard("{Escape}");

    // Toggling back to standard table clears selection.
    await user.click(transposeBtn);
    expect(screen.queryByTestId("result-transposed-grid")).toBeNull();
    expect(screen.getByRole("button", { name: "View value" })).toBeDisabled();
  });

  it("supports Copy as JSON, single-column Copy as SQL IN, and live selection stats with governance guards", async () => {
    const user = userEvent.setup();
    const rows: QueryResultCellValue[][] = [
      ["10", "alpha", "[MASKED]", "long-prefix"],
      ["20", "beta", "[MASKED]", "clean"],
      ["10", null, "[MASKED]", "clean2"],
    ];
    renderIntl(
      <ResultTable
        columns={[
          col("id", "BIGINT"),
          col("note", "VARCHAR"),
          col("secret", "VARCHAR", "masked_no_copy", false),
          col("pad", "TEXT"),
        ]}
        rows={rows}
        cellTruncated={[
          [false, false, false, true],
          [false, false, false, false],
          [false, false, false, false],
        ]}
        exportEnabled={false}
        pageViewEnabled
      />,
    );

    const grid = screen.getByRole("grid");
    const bodyRows = within(grid).getAllByRole("row").slice(1);
    const cell = (r: number, c: number) => within(bodyRows[r]!).getAllByRole("cell")[c]!;

    // Single-column multi-row selection on `id` -> Copy as SQL IN enabled + numeric stats shown.
    await user.click(cell(0, 0));
    fireEvent.click(cell(2, 0), { shiftKey: true });

    const stats = screen.getByTestId("result-selection-stats");
    expect(stats).toHaveTextContent("3 cells (3 × 1)");
    expect(stats).toHaveTextContent("Non-null 3");
    expect(stats).toHaveTextContent("Distinct 2");
    expect(stats).toHaveTextContent("Sum 40");
    expect(stats).toHaveTextContent("Min 10");
    expect(stats).toHaveTextContent("Max 20");

    await user.click(screen.getByRole("button", { name: "Copy as SQL IN" }));
    expect(mockCopyToClipboard).toHaveBeenLastCalledWith("(10, 20)");

    await user.click(screen.getByRole("button", { name: "Copy as JSON" }));
    expect(mockCopyToClipboard).toHaveBeenLastCalledWith(
      JSON.stringify([{ id: "10" }, { id: "20" }, { id: "10" }], null, 2),
    );

    // Multi-column clean range hides Copy as SQL IN, keeps Copy as JSON enabled.
    await user.click(cell(0, 0));
    fireEvent.click(cell(1, 1), { shiftKey: true });
    expect(screen.queryByRole("button", { name: "Copy as SQL IN" })).toBeNull();
    expect(screen.getByRole("button", { name: "Copy as JSON" })).toBeEnabled();

    // All-NULL single-cell selection disables Copy as SQL IN.
    await user.click(cell(2, 1));
    expect(screen.getByRole("button", { name: "Copy as SQL IN" })).toBeDisabled();

    // Masked column multi-cell range refuses Copy as JSON and hides stats summary values.
    await user.click(cell(0, 1));
    fireEvent.click(cell(1, 2), { shiftKey: true });
    expect(screen.getByRole("button", { name: "Copy as JSON" })).toBeDisabled();
    const blockedStats = screen.getByTestId("result-selection-stats");
    expect(blockedStats).toHaveTextContent("4 cells (2 × 2)");
    expect(blockedStats).toHaveTextContent("Summary unavailable for protected or truncated values");
    expect(blockedStats).not.toHaveTextContent("Non-null");

    // Truncated cell in range also refuses stats and copy.
    await user.click(cell(0, 3));
    fireEvent.click(cell(1, 3), { shiftKey: true });
    expect(screen.getByRole("button", { name: "Copy as JSON" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Copy as SQL IN" })).toBeDisabled();
    expect(screen.getByTestId("result-selection-stats")).toHaveTextContent(
      "Summary unavailable for protected or truncated values",
    );
  });

  it("keeps RelatedRecordsPanel isolated from main-grid display/copy/transpose/density controls", () => {
    const response: RelatedRecordNavigationResponse = {
      executionId: 99,
      targetResourceId: 1,
      status: "success",
      engine: "mysql",
      sourceDatabase: "app",
      sourceObject: "orders",
      foreignKey: "fk_parent",
      referencedDatabase: "app",
      referencedObject: "parents",
      referencedColumns: ["id"],
      columns: [col("id", "BIGINT"), col("name", "VARCHAR")],
      rows: [
        [1, "parent-a"],
        [2, "parent-b"],
      ],
      rowCount: 2,
      cellTruncated: [
        [false, false],
        [false, false],
      ],
      truncated: false,
      durationMs: 4,
      limitApplied: 100,
      executedAt: "2026-10-10T00:00:00Z",
    };

    renderIntl(
      <RelatedRecordsPanel
        state={{ status: "ready", generation: 1, response }}
        onClose={() => {}}
      />,
    );

    const panel = screen.getByRole("region", { name: "Related records" });
    expect(within(panel).queryByTestId("toggle-transpose-view")).toBeNull();
    expect(within(panel).queryByTestId("result-density-select")).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Visible columns" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Copy as JSON" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Copy as SQL IN" })).toBeNull();
    expect(within(panel).queryByTestId("result-selection-stats")).toBeNull();
  });

  it("provides a 1-click Hide all-NULL (N) toggle that toggles back on and resets on new page without altering export (#171)", async () => {
    const user = userEvent.setup();
    const { rerender } = renderIntl(
      <ResultTable
        key="page-1"
        targetId={77}
        columns={[
          col("id", "BIGINT"),
          col("null_a", "VARCHAR"),
          col("null_b", "VARCHAR"),
          col("masked_null", "VARCHAR", "masked_no_copy", false),
          col("label", "VARCHAR"),
        ]}
        rows={[
          [1, null, null, null, "sensitive-secret-value"],
          [2, null, null, null, "another-secret"],
        ]}
        cellTruncated={[
          [false, false, false, false, false],
          [false, false, false, false, false],
        ]}
        exportEnabled
        pageViewEnabled
      />,
    );

    const toggleBtn = screen.getByTestId("toggle-hide-all-null");
    expect(toggleBtn).toHaveTextContent("Hide all-NULL (2)");
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");

    // 1-click hides both copyable all-NULL columns while keeping masked_null visible.
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("columnheader", { name: "null_a" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "null_b" })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "masked_null" })).toBeInTheDocument();

    // Toggling all-NULL must not persist into localStorage or store cell values.
    expect(localStorage.getItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY)).toBeNull();

    // 2nd click restores both columns immediately.
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("columnheader", { name: "null_a" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "null_b" })).toBeInTheDocument();

    // Re-enable via popover `hide-all-null-columns` -> stays synced with toolbar toggle and strictly transient.
    await user.click(screen.getByRole("button", { name: "Visible columns" }));
    await user.click(screen.getByTestId("hide-all-null-columns"));
    expect(toggleBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("columnheader", { name: "null_a" })).toBeNull();
    expect(localStorage.getItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY)).toBeNull();

    // Advancing to a new query/page resets cleanly without persisting transient hide.
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <ResultTable
          key="page-2"
          targetId={77}
          columns={[
            col("id", "BIGINT"),
            col("null_a", "VARCHAR"),
            col("null_b", "VARCHAR"),
            col("masked_null", "VARCHAR", "masked_no_copy", false),
            col("label", "VARCHAR"),
          ]}
          rows={[
            [3, null, null, null, "page-two-secret"],
          ]}
          cellTruncated={[[false, false, false, false, false]]}
          exportEnabled
          pageViewEnabled
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("toggle-hide-all-null")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("columnheader", { name: "null_a" })).toBeInTheDocument();
  });

  it("keeps unsaved hides/resizes transient across re-runs and persists only on explicit Save layout (#171)", async () => {
    const user = userEvent.setup();
    const columns = [
      col("id", "BIGINT"),
      col("email", "VARCHAR"),
      col("secret", "VARCHAR", "masked_no_copy", false),
      col("notes", "VARCHAR"),
    ];
    const rows = [[1, "alice@secret.internal", "[MASKED]", "private-note-payload"]];
    const cellTruncated = [[false, false, false, false]];

    const transientRun = renderIntl(
      <ResultTable
        key="exec-1"
        targetId={55}
        columns={columns}
        rows={rows}
        cellTruncated={cellTruncated}
        exportEnabled={false}
        pageViewEnabled
      />,
    );

    expect(screen.queryByTestId("save-column-layout")).toBeNull();
    expect(screen.queryByTestId("column-layout-saved")).toBeNull();
    expect(screen.queryByTestId("reset-column-layout")).toBeNull();

    // Transient resize + hiding masked `secret` and `notes` WITHOUT clicking Save layout.
    const idHeader = screen.getByRole("columnheader", { name: "id" });
    await user.click(idHeader);
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(idHeader).toHaveAttribute("aria-description", "Width: 176px");

    await user.click(screen.getByRole("button", { name: "Visible columns" }));
    await user.click(screen.getByRole("checkbox", { name: "secret" }));
    await user.click(screen.getByRole("checkbox", { name: "notes" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("columnheader", { name: "secret" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "notes" })).toBeNull();
    expect(screen.getByTestId("save-column-layout")).toBeEnabled();
    expect(screen.getByTestId("reset-column-layout")).toBeEnabled();
    expect(localStorage.getItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY)).toBeNull();
    transientRun.unmount();

    // Next Run / Next page without Save layout resets widths and visibility back to defaults.
    const savedRun = renderIntl(
      <ResultTable
        key="exec-2"
        targetId={55}
        columns={columns}
        rows={rows}
        cellTruncated={cellTruncated}
        exportEnabled={false}
        pageViewEnabled
      />,
    );
    expect(screen.getByRole("columnheader", { name: "id" })).toHaveAttribute("aria-description", "Width: 160px");
    expect(screen.getByRole("columnheader", { name: "secret" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "notes" })).toBeInTheDocument();

    // Now customize and explicitly click Save layout.
    await user.click(screen.getByRole("columnheader", { name: "id" }));
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await user.click(screen.getByRole("button", { name: "Visible columns" }));
    await user.click(screen.getByRole("checkbox", { name: "notes" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByTestId("save-column-layout"));

    expect(screen.queryByTestId("save-column-layout")).toBeNull();
    expect(screen.getByTestId("column-layout-saved")).toHaveTextContent("Layout saved");

    // Verify zero cell values or SQL statements are stored in localStorage.
    const rawStored = localStorage.getItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY) ?? "";
    expect(rawStored).toContain("notes");
    expect(rawStored).not.toContain("alice@secret.internal");
    expect(rawStored).not.toContain("private-note-payload");
    savedRun.unmount();

    // Remount on same targetId + same column set -> restores saved width 176px and hidden `notes`.
    renderIntl(
      <ResultTable
        key="exec-3"
        targetId={55}
        columns={columns}
        rows={[[2, "bob@secret.internal", "[MASKED]", "other-note"]]}
        cellTruncated={cellTruncated}
        exportEnabled={false}
        pageViewEnabled
      />,
    );
    expect(screen.getByRole("columnheader", { name: "id" })).toHaveAttribute("aria-description", "Width: 176px");
    expect(screen.getByRole("columnheader", { name: "secret" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "notes" })).toBeNull();
    expect(screen.getByTestId("column-layout-saved")).toBeInTheDocument();

    // Further edits mark layout dirty again so Save layout reappears.
    await user.click(screen.getByRole("columnheader", { name: "id" }));
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(screen.getByRole("columnheader", { name: "id" })).toHaveAttribute("aria-description", "Width: 192px");
    expect(screen.getByTestId("save-column-layout")).toBeEnabled();

    // Clicking Reset layout restores default width, unhides `notes`, and deletes saved entry from localStorage.
    await user.click(screen.getByTestId("reset-column-layout"));
    expect(screen.getByRole("columnheader", { name: "id" })).toHaveAttribute("aria-description", "Width: 160px");
    expect(screen.getByRole("columnheader", { name: "notes" })).toBeInTheDocument();
    expect(screen.queryByTestId("save-column-layout")).toBeNull();
    expect(screen.queryByTestId("column-layout-saved")).toBeNull();
    expect(screen.queryByTestId("reset-column-layout")).toBeNull();
    expect(localStorage.getItem(QUERY_RESULT_COLUMN_LAYOUT_STORAGE_KEY)).toBeNull();
  });
});

describe("M16 Multi-Statement Navigation in ReadyWorksheet", () => {
  const originalGetClientRects = Range.prototype.getClientRects;
  const originalGetBoundingClientRect = Range.prototype.getBoundingClientRect;

  beforeAll(() => {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as DOMRectList;
    }
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    }
  });

  afterAll(() => {
    Range.prototype.getClientRects = originalGetClientRects;
    Range.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  function renderWorksheet({
    statement,
    templateMode = false,
  }: {
    statement: string;
    templateMode?: boolean;
  }) {
    const schemaStore = new SchemaCatalog();
    return renderIntl(
      <ReadyWorksheet
        worksheetId="ws-1"
        statement={statement}
        onStatementChange={() => {}}
        parameters={[]}
        parameterValues={{}}
        onParameterValueChange={() => {}}
        templateMode={templateMode}
        templateFieldErrors={{}}
        maxRows={100}
        onMaxRowsChange={() => {}}
        onMaxRowsDraftValidityChange={() => {}}
        runEnabled
        isExecuting={false}
        onRun={() => {}}
        onRunBatch={async () => false}
        batch={null}
        onCancel={() => {}}
        onRefreshCancellation={() => {}}
        cancellation={{ phase: "idle" }}
        explainEnabled={false}
        explainState={{
          status: "idle",
          requestGeneration: 0,
          statementIdentity: null,
          targetId: null,
          response: null,
          errorCode: null,
        }}
        onExplain={() => {}}
        onCloseExplain={() => {}}
        onFormat={() => {}}
        formatError={null}
        engine="mysql"
        themePreference="light"
        editorHeight={220}
        onEditorResizePointerDown={() => {}}
        onEditorResizeHandleRef={() => {}}
        onEditorResizeCommit={() => {}}
        result={null}
        error={null}
        errorScope={null}
        isSqlInsertTarget
        schemaStore={schemaStore}
        targetId={1}
        activeDatabase={null}
        completionDatabase={null}
        activeSchema={null}
        metadataError={false}
        onRetryMetadata={() => {}}
        previewProvenance={null}
        relatedRecords={{ status: "idle", generation: 0 }}
        onRelatedRecordsNavigate={() => {}}
        onCloseRelatedRecords={() => {}}
        currentPage={1}
        resultPagination={null}
        pageSize={10}
        onNextPage={() => {}}
        onPreviousPage={() => {}}
        onPageSizeChange={() => {}}
        exportEnabled={false}
      />,
    );
  }

  it("shows statement counter and Prev/Next buttons only for >=2 SQL statements and navigates cleanly", async () => {
    const user = userEvent.setup();
    renderWorksheet({ statement: "SELECT 1 AS a;\nSELECT 2 AS b;\nSELECT 3 AS c;" });

    await waitFor(() => {
      expect(screen.getByTestId("sql-statement-counter")).toHaveTextContent("1 / 3");
    });

    const prevBtn = screen.getByRole("button", { name: "Previous statement" });
    const nextBtn = screen.getByRole("button", { name: "Next statement" });
    expect(prevBtn).toBeDisabled();
    expect(nextBtn).toBeEnabled();

    await user.click(nextBtn);
    await waitFor(() => {
      expect(screen.getByTestId("sql-statement-counter")).toHaveTextContent("2 / 3");
    });
    expect(prevBtn).toBeEnabled();
    expect(nextBtn).toBeEnabled();

    await user.click(nextBtn);
    await waitFor(() => {
      expect(screen.getByTestId("sql-statement-counter")).toHaveTextContent("3 / 3");
    });
    expect(nextBtn).toBeDisabled();

    await user.click(prevBtn);
    await waitFor(() => {
      expect(screen.getByTestId("sql-statement-counter")).toHaveTextContent("2 / 3");
    });
  });

  it("hides multi-statement controls for single-statement drafts and in template mode", async () => {
    const single = renderWorksheet({ statement: "SELECT 1;" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId("sql-statement-counter")).toBeNull();
    single.unmount();

    renderWorksheet({
      statement: "SELECT 1;\nSELECT 2;",
      templateMode: true,
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId("sql-statement-counter")).toBeNull();
  });
});
