import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/query",
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual("@/services/query-executions");
  return {
    ...actual,
    executeQueryTarget: vi.fn(),
    explainQueryTarget: vi.fn(),
    getQueryExecutionStatement: vi.fn(),
    listQueryExecutions: vi.fn(),
    navigateRelatedRecords: vi.fn(),
  };
});

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: vi.fn(),
}));

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({
    worksheets: [],
    version: 0,
    updatedAt: "2026-08-30T00:00:00Z",
  }),
  putQueryWorkspace: vi.fn().mockImplementation(async (expectedVersion: number, worksheets: unknown[]) => ({
    worksheets,
    version: expectedVersion + 1,
    updatedAt: "2026-08-30T00:00:00Z",
  })),
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: vi.fn().mockResolvedValue({ items: [], defaultDatabase: null }),
  getSchemaSchemas: vi.fn().mockResolvedValue({ items: [] }),
  getSchemaObjects: vi.fn().mockResolvedValue({ items: [] }),
  getObjectDetails: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/services/query-saved-statements", () => ({
  listSavedStatements: vi.fn(),
  createSavedStatement: vi.fn(),
  updateSavedStatement: vi.fn(),
  deleteSavedStatement: vi.fn(),
  executeSavedStatementTemplate: vi.fn(),
  SavedStatementError: class SavedStatementError extends Error {},
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    onRun,
    ariaLabel,
    disabled,
    themePreference,
    height,
  }: {
    value: string;
    onChange: (v: string) => void;
    onRun?: () => void;
    ariaLabel?: string;
    disabled?: boolean;
    themePreference?: string;
    height?: number;
  }) => (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          onRun?.();
        }
      }}
      aria-label={ariaLabel}
      disabled={disabled}
      data-theme-preference={themePreference}
      data-editor-height={height}
      rows={4}
    />
  ),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({
    theme: "dark",
    resolvedTheme: "dark",
  }),
}));

import { copyToClipboard } from "@/lib/clipboard";
import {
  executeQueryTarget,
  listQueryExecutions,
  navigateRelatedRecords,
  QueryExecuteError,
} from "@/services/query-executions";
import { getObjectDetails, getSchemaDatabases, getSchemaObjects } from "@/services/query-schema";
import { getQueryTargets } from "@/services/query-targets";
import type { ResultDisclosureMode } from "@/types/query-disclosure";
import type { QueryExecuteResponse, QueryResultColumn } from "@/types/query-execution";
import {
  buildExecuteResponse,
  buildReadyTarget,
  col,
  emptyHistory,
  pageInfoFor,
  renderReady,
} from "./query-editor-shell-test-helpers";

const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockListQueryExecutions = vi.mocked(listQueryExecutions);
const mockGetQueryTargets = vi.mocked(getQueryTargets);
const mockNavigateRelatedRecords = vi.mocked(navigateRelatedRecords);
const mockGetSchemaDatabases = vi.mocked(getSchemaDatabases);
const mockGetSchemaObjects = vi.mocked(getSchemaObjects);
const mockGetObjectDetails = vi.mocked(getObjectDetails);
const mockCopyToClipboard = vi.mocked(copyToClipboard);

describe("ExecuteResult mixed-version response boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("normalizes legacy rows:null with rowCount:0 to empty grid", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: null as unknown as QueryExecuteResponse["rows"],
        rowCount: 0,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/0 rows/).length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders empty grid columns when rows:null is normalized", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: null as unknown as QueryExecuteResponse["rows"],
        rowCount: 0,
        columns: [
          col("id", "BIGINT", false),
          col("email", "VARCHAR", true),
        ],
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/0 rows/).length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows controlled error for malformed rows (non-array)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: "not-an-array" as unknown as QueryExecuteResponse["rows"],
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/rows is not an array/)).toBeInTheDocument();
  });

  it("shows controlled error for invalid columns (non-array)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        columns: null as unknown as QueryExecuteResponse["columns"],
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/columns is not an array/)).toBeInTheDocument();
  });

  it("shows controlled error for row count mismatch", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: [[1, "a"]],
        rowCount: 5,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/row count mismatch/)).toBeInTheDocument();
  });

  it("shows controlled error for rows:null with non-zero rowCount", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: null as unknown as QueryExecuteResponse["rows"],
        rowCount: 3,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/rows is null with non-zero rowCount/)).toBeInTheDocument();
  });

  it("shows controlled error for column missing name", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        columns: [col("", "INT", false)],
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/column missing name/)).toBeInTheDocument();
  });

  it("renders valid response unchanged (no false positives)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: [[42, "test-value"]],
        rowCount: 1,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByText("test-value")).toBeInTheDocument();
    });
    expect(screen.getByText(/1 rows/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Phase 38P: Oracle regression — related-record panel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("shows controlled error for malformed zero-row related-record response", async () => {
    // Verify: rowCount=0 with malformed columns must show error, not empty state
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({ rows: [], rowCount: 0, columns: "invalid" as unknown as QueryResultColumn[] }),
    );
    renderReady();
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
  });

  it("shows controlled error for malformed navigateRelatedRecords response via FK path", async () => {
    // Verify: navigateRelatedRecords returning malformed columns shows error
    // in RelatedRecordsPanel (line 1812), not empty text.
    const user = userEvent.setup();

    mockGetSchemaDatabases.mockResolvedValue({
      targetResourceId: 30,
      defaultDatabase: "testdb",
      items: [{ name: "testdb", isDefault: true }],
      pageInfo: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    mockGetSchemaObjects.mockResolvedValue({
      targetResourceId: 30,
      database: "testdb",
      items: [{ name: "orders", kind: "table" as const, database: "testdb" }],
      pageInfo: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    mockGetObjectDetails.mockResolvedValue({
      targetResourceId: 30,
      database: "testdb",
      name: "orders",
      kind: "table" as const,
      columns: [
        { name: "id", databaseType: "BIGINT", ordinalPosition: 1, nullable: false, primaryKey: true, autoIncrement: true },
        { name: "user_id", databaseType: "BIGINT", ordinalPosition: 2, nullable: true, primaryKey: false, autoIncrement: false },
      ],
      indexes: [],
      foreignKeys: [{
        name: "fk_user_id",
        columns: ["user_id"],
        referencedDatabase: "testdb",
        referencedObject: "users",
        referencedColumns: ["id"],
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      }],
      truncated: { columns: false, indexes: false, foreignKeys: false },
    });

    mockExecuteQueryTarget.mockResolvedValue(
      buildExecuteResponse({
        columns: [
          col("id", "BIGINT", false),
          col("user_id", "BIGINT", true),
        ],
        rows: [[1, 42]],
        rowCount: 1,
      }),
    );

    mockNavigateRelatedRecords.mockResolvedValue({
      executionId: 2001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: "invalid" as unknown as QueryResultColumn[],
      rows: [],
      rowCount: 0,
      truncated: false,
      durationMs: 5,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [],
      sourceDatabase: "testdb",
      sourceObject: "orders",
      foreignKey: "fk_user_id",
      referencedDatabase: "testdb",
      referencedObject: "users",
      referencedColumns: ["id"],
    });

    // Given: Objects pane with FK-capable table and preview provenance
    renderReady();
    await user.click(screen.getByRole("button", { name: "Objects" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "testdb" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "testdb" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "orders" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "orders" }));
    const ordersRow = screen.getByRole("button", { name: "orders" });
    fireEvent.contextMenu(ordersRow);
    await user.click(await screen.findByRole("menuitem", { name: "Preview data" }));

    // When: run preview, select FK cell, invoke related-record navigation
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });
    const columnsMenu = screen.getByRole("button", { name: "Visible columns" });
    await user.click(columnsMenu);
    await user.click(await screen.findByRole("checkbox", { name: "user_id" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("cell", { name: "1" }));
    expect(screen.queryByTestId("related-records")).not.toBeInTheDocument();
    expect(mockNavigateRelatedRecords).not.toHaveBeenCalled();

    await user.click(columnsMenu);
    await user.click(await screen.findByRole("button", { name: "Show all columns" }));
    await user.click(screen.getByRole("cell", { name: "42" }));
    await waitFor(() => {
      expect(screen.getByTestId("related-records")).toBeInTheDocument();
    });
    await user.click(screen.getByTestId("related-records"));
    await waitFor(() => {
      expect(screen.getByText(/fk_user_id/)).toBeInTheDocument();
    });
    await user.click(screen.getByText(/fk_user_id/));

    // Then: error text appears, NOT empty text
    await waitFor(() => {
      expect(screen.getByText("Could not load related records.")).toBeInTheDocument();
    });
    expect(screen.queryByText("No related records found.")).toBeNull();
  });
});

/**
 * Phase 38Q: Result grid disclosure behavior. The server decides whether a
 * column is raw_copy_allowed, masked_no_copy, or blocked. The frontend renders
 * the server's decision without client-side masking logic.
 */
describe("QueryWorkbench result grid disclosure (Phase 38Q)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
    vi.mocked(copyToClipboard).mockResolvedValue(true);
  });

  function colWithDisclosure(
    name: string,
    databaseType: string,
    nullable: boolean,
    displayMode: "raw_copy_allowed" | "masked_no_copy" | "blocked",
    copyAllowed: boolean,
  ): QueryResultColumn {
    return { name, databaseType, nullable, displayMode, copyAllowed };
  }

  it("raw_copy_allowed cell can be copied (existing behavior preserved)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "raw_copy_allowed", true),
      ],
      rows: [["alice@example.com"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const cell = screen.getByRole("cell", { name: "alice@example.com" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("alice@example.com");
  });

  it("masked_no_copy cell shows [MASKED] value and copy button is disabled", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("email", "VARCHAR", true, "masked_no_copy", false),
      ],
      rows: [
        [1, "[MASKED]"],
      ],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false,false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const maskedCell = screen.getByRole("cell", { name: "[MASKED]" });
    await user.click(maskedCell);

    expect(screen.getByTestId("copy-selection")).toBeDisabled();
  });

  it("masked value is NOT in aria-label, clipboard call, or toast", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("secret", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [["[MASKED]"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const cell = screen.getByRole("cell", { name: "[MASKED]" });
    await user.click(cell);

    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).toHaveAttribute("aria-label", expect.stringContaining("not permitted"));
    expect(copyButton).toBeDisabled();

    expect(mockCopyToClipboard).not.toHaveBeenCalled();
  });

  it("column-name copy still works regardless of disclosure mode", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "masked_no_copy", false),
      ],
      rows: [["[MASKED]"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const header = screen.getByRole("columnheader", { name: "email" });
    await user.click(header);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("email");
  });

  it("keyboard navigation still works for masked cells", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("secret", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [
        [1, "[MASKED]"],
        [2, "[MASKED]"],
      ],
      rowCount: 2,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false,false],[false,false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const firstCell = screen.getByRole("cell", { name: "1" });
    await user.click(firstCell);

    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toHaveTextContent("[MASKED]");

    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toHaveTextContent("[MASKED]");

    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toHaveTextContent("2");

    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toHaveTextContent("1");
  });

  it("focus restoration works after selecting a masked cell", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("secret", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [
        [1, "[MASKED]"],
      ],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false,false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const maskedCell = screen.getByRole("cell", { name: "[MASKED]" });
    await user.click(maskedCell);
    expect(maskedCell).toHaveAttribute("data-selected");

    const idCell = screen.getByRole("cell", { name: "1" });
    await user.click(idCell);
    expect(idCell).toHaveAttribute("data-selected");
    expect(screen.getByTestId("copy-selection")).toBeEnabled();
  });

  it("shows controlled error for unknown disclosure mode", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "unknown_mode" as "raw_copy_allowed", true),
      ],
      rows: [["alice@example.com"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/unknown disclosure mode/i)).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("redacts blocked values before the successful result reaches the grid", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "blocked", false),
      ],
      rows: [["alice@example.com"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // WHY: the response renders as a display-only placeholder, but the raw
    // blocked value must not become a screen-readable or copyable value (and
    // under the R1 whole-page contract this page is never CSV-exportable).
    expect(screen.getByRole("cell", { name: "[blocked]" })).toBeInTheDocument();
    expect(screen.queryByText("alice@example.com")).toBeNull();
    await user.click(screen.getByRole("cell", { name: "[blocked]" }));
    expect(screen.getByTestId("copy-selection")).toBeDisabled();
  });

  it("shows controlled error for raw_copy_allowed with copyAllowed=false", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "raw_copy_allowed", false),
      ],
      rows: [["alice@example.com"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/copyAllowed/i)).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("shows controlled error for masked_no_copy with copyAllowed=true", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "masked_no_copy", true),
      ],
      rows: [["[MASKED]"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/copyAllowed/i)).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("shows controlled error for masked_no_copy with non-masked value", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("secret", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [["RAW_SECRET_VALUE"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/non-masked value/i)).toBeInTheDocument();
    expect(screen.queryByText(/RAW_SECRET_VALUE/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("shows controlled error for row width mismatch", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("email", "VARCHAR", true, "raw_copy_allowed", true),
      ],
      rows: [[1]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/row width/i)).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("rejects empty displayMode (metadata query bypass removed)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        { name: "col1", databaseType: "VARCHAR", nullable: false, displayMode: "" as unknown as ResultDisclosureMode, copyAllowed: false },
      ],
      rows: [["value"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    // Empty displayMode is now rejected as unknown.
    expect(screen.getByText(/unknown disclosure mode/i)).toBeInTheDocument();
    expect(screen.queryByText(/value/)).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

});

describe("QueryWorkbench disclosure error rendering (Phase 38Q repair)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("disclosure_blocked error shows localized title but not raw server message", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(403, "query_result_disclosure_blocked", "SIMULATED_RAW_SERVER_MESSAGE_SHOULD_NOT_APPEAR"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/Query blocked by result disclosure policy/i);
    expect(screen.queryByText(/SIMULATED_RAW_SERVER_MESSAGE_SHOULD_NOT_APPEAR/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/query_result_disclosure_blocked/i)).not.toBeInTheDocument();
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("query_not_allowed on the same HTTP 403 shows a distinct localized refusal without Retry", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(403, "query_not_allowed", "target is not enabled for execution"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/Execution not allowed for this target/i);
    expect(screen.queryByText(/target is not enabled for execution/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/query_not_allowed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Query blocked by result disclosure policy/i)).not.toBeInTheDocument();
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("coded execute errors show localized copy and never the raw backend message", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(502, "query_backend_error", "target database query failed"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/Target database error/i);
    expect(screen.queryByText(/target database query failed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/query_backend_error/i)).not.toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("unknown Controlled Error Code shows generic copy without the raw code or message", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(500, "brand_new_backend_code", "RAW_BACKEND_MESSAGE_MUST_NOT_APPEAR"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/The query could not be completed/i);
    expect(screen.queryByText(/brand_new_backend_code/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/RAW_BACKEND_MESSAGE_MUST_NOT_APPEAR/i)).not.toBeInTheDocument();
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("Retry on a retryable execute error re-issues the execute request", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget
      .mockRejectedValueOnce(new QueryExecuteError(408, "query_timeout", "RAW_TIMEOUT_DETAIL"))
      .mockResolvedValueOnce(buildExecuteResponse());
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/timed out/i);
    expect(screen.queryByText(/RAW_TIMEOUT_DETAIL/i)).not.toBeInTheDocument();

    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

