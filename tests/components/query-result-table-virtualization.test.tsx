import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "@/messages/en.json";
import {
  RESULT_TABLE_VIRTUALIZATION_THRESHOLD,
  ResultTable,
} from "@/components/query/query-result-table";
import type { QueryResultCellValue, QueryResultColumn } from "@/types/query-execution";

const mockCopyToClipboard = vi.fn();

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: (...args: unknown[]) => mockCopyToClipboard(...args),
}));

function col(name: string, databaseType = "VARCHAR"): QueryResultColumn {
  return {
    name,
    databaseType,
    nullable: true,
    displayMode: "raw_copy_allowed",
    copyAllowed: true,
  };
}

function makeRows(count: number): {
  columns: QueryResultColumn[];
  rows: QueryResultCellValue[][];
  cellTruncated: boolean[][];
} {
  const columns = [col("id", "BIGINT"), col("label", "VARCHAR"), col("bucket", "VARCHAR")];
  const rows: QueryResultCellValue[][] = [];
  const cellTruncated: boolean[][] = [];
  for (let i = 0; i < count; i += 1) {
    rows.push([i + 1, `row-${String(i + 1).padStart(3, "0")}`, i % 50 === 0 ? "special" : "common"]);
    cellTruncated.push([false, false, false]);
  }
  return { columns, rows, cellTruncated };
}

function renderIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("ResultTable large-page virtualization", () => {
  let createObjectURLSpy: ReturnType<typeof vi.spyOn>;
  let revokeObjectURLSpy: ReturnType<typeof vi.spyOn>;
  let anchorClickSpy: ReturnType<typeof vi.spyOn>;
  const capturedBlobs: Blob[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    capturedBlobs.length = 0;
    mockCopyToClipboard.mockResolvedValue(true);
    createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      capturedBlobs.push(blob as Blob);
      return "blob:virtualized-test";
    });
    revokeObjectURLSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
  });

  afterEach(() => {
    createObjectURLSpy.mockRestore();
    revokeObjectURLSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });

  it("renders small pages at or below the threshold directly without virtualization", () => {
    const data = makeRows(RESULT_TABLE_VIRTUALIZATION_THRESHOLD);
    renderIntl(
      <ResultTable
        columns={data.columns}
        rows={data.rows}
        cellTruncated={data.cellTruncated}
        exportEnabled
        pageViewEnabled
      />,
    );

    const scrollport = screen.getByTestId("result-table-scrollport");
    expect(scrollport).not.toHaveAttribute("data-virtualized");
    const grid = screen.getByRole("grid");
    expect(grid).not.toHaveAttribute("aria-rowcount");
    expect(grid.querySelectorAll("tbody tr")).toHaveLength(RESULT_TABLE_VIRTUALIZATION_THRESHOLD);
    expect(screen.queryByTestId("result-virtual-spacer-top")).not.toBeInTheDocument();
    expect(screen.queryByTestId("result-virtual-spacer-bottom")).not.toBeInTheDocument();
    expect(screen.getByText("row-060")).toBeInTheDocument();
  });

  it("mounts only a bounded row window for a 500-row page and updates the slice on scroll", () => {
    const data = makeRows(500);
    renderIntl(
      <ResultTable
        columns={data.columns}
        rows={data.rows}
        cellTruncated={data.cellTruncated}
        exportEnabled
        pageViewEnabled
      />,
    );

    const scrollport = screen.getByTestId("result-table-scrollport");
    expect(scrollport).toHaveAttribute("data-virtualized", "true");
    const grid = screen.getByRole("grid");
    expect(grid).toHaveAttribute("aria-rowcount", "501");

    const initialDataRows = grid.querySelectorAll("tbody tr[data-row-index]");
    expect(initialDataRows.length).toBeGreaterThan(10);
    expect(initialDataRows.length).toBeLessThan(60);
    expect(screen.queryByTestId("result-virtual-spacer-top")).not.toBeInTheDocument();
    expect(screen.getByTestId("result-virtual-spacer-bottom")).toBeInTheDocument();
    expect(screen.getByText("row-001")).toBeInTheDocument();
    expect(screen.queryByText("row-250")).not.toBeInTheDocument();

    // Scroll to the middle of the 500-row page (row 250 at 36px/row = 9000px).
    scrollport.scrollTop = 250 * 36;
    fireEvent.scroll(scrollport);

    const midDataRows = grid.querySelectorAll("tbody tr[data-row-index]");
    expect(midDataRows.length).toBeLessThan(60);
    expect(screen.getByTestId("result-virtual-spacer-top")).toBeInTheDocument();
    expect(screen.getByTestId("result-virtual-spacer-bottom")).toBeInTheDocument();
    expect(screen.queryByText("row-001")).not.toBeInTheDocument();
    const row251Cell = screen.getByText("row-251").closest("tr");
    expect(row251Cell).toHaveAttribute("aria-rowindex", "252");

    // Roving tabindex fallback keeps a tabbable cell mounted inside the scrolled viewport.
    expect(grid.querySelectorAll('tbody td[tabindex="0"]').length).toBe(1);
  });

  it("moves focus and Shift-range selection across virtualized rows via keyboard arrows", async () => {
    const user = userEvent.setup();
    const data = makeRows(200);
    renderIntl(
      <ResultTable
        columns={data.columns}
        rows={data.rows}
        cellTruncated={data.cellTruncated}
        exportEnabled
        pageViewEnabled
      />,
    );

    const grid = screen.getByRole("grid");
    const scrollport = screen.getByTestId("result-table-scrollport");
    const firstCell = screen.getByText("row-001").closest("td")!;
    await user.click(firstCell);
    expect(firstCell).toHaveAttribute("aria-selected", "true");

    // Step down 35 rows past the initial default viewport window (480 / 36 ~= 13 visible rows).
    for (let step = 0; step < 35; step += 1) {
      fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true });
    }

    expect(scrollport.scrollTop).toBeGreaterThan(0);
    const targetCell = screen.getByText("row-036").closest("td")!;
    expect(targetCell).toHaveFocus();
    expect(targetCell).toHaveAttribute("aria-selected", "true");

    // Copying the 36-row range uses the full delivered/viewed data matrix, not only mounted DOM.
    await user.click(screen.getByTestId("copy-selection"));
    expect(mockCopyToClipboard).toHaveBeenCalledTimes(1);
    const copiedLines = String(mockCopyToClipboard.mock.calls[0]?.[0]).split("\n");
    expect(copiedLines).toHaveLength(36);
    expect(copiedLines[0]).toBe("row-001");
    expect(copiedLines[35]).toBe("row-036");
  });

  it("exports all 500 delivered rows for CSV and JSON while virtualized", async () => {
    const user = userEvent.setup();
    const data = makeRows(500);
    renderIntl(
      <ResultTable
        columns={data.columns}
        rows={data.rows}
        cellTruncated={data.cellTruncated}
        exportEnabled
        pageViewEnabled
      />,
    );

    expect(screen.getByRole("grid").querySelectorAll("tbody tr[data-row-index]").length).toBeLessThan(60);

    await user.click(screen.getByTestId("export-csv"));
    await user.click(screen.getByTestId("export-json"));

    expect(capturedBlobs).toHaveLength(2);
    const csvText = await capturedBlobs[0]!.text();
    const csvLines = csvText.trimEnd().split("\n");
    // 1 header row + 500 data rows
    expect(csvLines).toHaveLength(501);
    expect(csvLines[500]).toContain("row-500");

    const jsonParsed = JSON.parse(await capturedBlobs[1]!.text()) as {
      rows: unknown[];
    };
    expect(jsonParsed.rows).toHaveLength(500);
  });

  it("exits virtualization cleanly when filtering narrows a large page and keeps freeze-first-column working", async () => {
    const user = userEvent.setup();
    const data = makeRows(500);
    renderIntl(
      <ResultTable
        columns={data.columns}
        rows={data.rows}
        cellTruncated={data.cellTruncated}
        exportEnabled
        pageViewEnabled
      />,
    );

    // Freeze first column while virtualized keeps sticky z-30 header intact.
    await user.click(screen.getByRole("button", { name: "Freeze first visible column" }));
    const idHeader = within(screen.getByRole("grid")).getByRole("columnheader", { name: "id" });
    expect(idHeader).toHaveAttribute("data-frozen-column", "");
    expect(idHeader.className).toContain("z-30");

    // Filter down to the 10 rows labeled "special".
    await user.selectOptions(screen.getByLabelText("Filter column"), "2");
    await user.type(screen.getByLabelText("Contains text"), "special");

    const scrollport = screen.getByTestId("result-table-scrollport");
    expect(scrollport).not.toHaveAttribute("data-virtualized");
    expect(screen.getByRole("grid").querySelectorAll("tbody tr")).toHaveLength(10);
  });
});
