import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CompletionContext } from "@codemirror/autocomplete";
import { MemoryRouter, useLocation } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const roleState = { isAdmin: true as boolean | null };

vi.mock("@/app/(console)/layout", async () => {
  const { Outlet } = await vi.importActual<typeof import("react-router")>("react-router");
  return {
    default: () => <Outlet />,
  };
});

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@/lib/router", () => ({
  usePathname: () => "/query",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual("@/services/query-executions");
  return {
    ...actual,
    executeQueryTarget: vi.fn(),
    explainQueryTarget: vi.fn(),
    getQueryExecutionStatement: vi.fn(),
    listQueryExecutions: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    navigateRelatedRecords: vi.fn(),
  };
});

vi.mock("@/services/query-targets", async () => {
  const actual = await vi.importActual("@/services/query-targets");
  return {
    ...actual,
    getQueryTargets: vi.fn().mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    }),
  };
});

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({
    worksheets: [],
    version: 0,
    updatedAt: "2026-12-17T00:00:00Z",
  }),
  putQueryWorkspace: vi.fn().mockImplementation(async (expectedVersion: number, worksheets: unknown[]) => ({
    worksheets,
    version: expectedVersion + 1,
    updatedAt: "2026-12-17T00:00:00Z",
  })),
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: vi.fn().mockResolvedValue({
    defaultDatabase: "shop",
    items: [{ name: "shop", isDefault: true }],
    pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
  }),
  getSchemaSchemas: vi.fn().mockResolvedValue({
    items: [{ name: "public" }],
    pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
  }),
  getSchemaObjects: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false },
  }),
  getObjectDetails: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/services/data-dictionary", async () => {
  const actual = await vi.importActual("@/services/data-dictionary");
  return {
    ...actual,
    listCatalogNotes: vi.fn().mockResolvedValue({ items: [] }),
  };
});

vi.mock("@/services/query-saved-statements", () => ({
  listSavedStatements: vi.fn().mockResolvedValue({ items: [] }),
  createSavedStatement: vi.fn(),
  updateSavedStatement: vi.fn(),
  deleteSavedStatement: vi.fn(),
  executeSavedStatementTemplate: vi.fn(),
  SavedStatementError: class SavedStatementError extends Error {},
}));

vi.mock("@/services/query-access-requests", async () => {
  const actual = await vi.importActual("@/services/query-access-requests");
  return {
    ...actual,
    listQueryAccessRequests: vi.fn(),
    createQueryAccessRequest: vi.fn(),
    cancelQueryAccessRequest: vi.fn(),
    approveQueryAccessRequest: vi.fn(),
    rejectQueryAccessRequest: vi.fn(),
    revokeQueryAccessRequest: vi.fn(),
  };
});

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (v: string) => void;
    ariaLabel?: string;
  }) => (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={ariaLabel ?? "SQL statement"}
    />
  ),
}));

import { QueryAccessRequestDialog } from "@/components/query/query-access-request-dialog";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { ResultTable } from "@/components/query/result-table/result-table";
import { createSqlCompletionSource } from "@/components/query/sql-code-editor-client";
import { QueryApprovalsPage } from "@/components/settings/query-approvals-page";
import { AppRoutes } from "@/src/App";
import { copyToClipboard } from "@/lib/clipboard";
import type { SchemaNamespace } from "@/lib/query-sql-completion";
import { SchemaCatalog } from "@/lib/schema-catalog";
import { sqlWorksheetState } from "@/lib/sql-run-scope";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  approveQueryAccessRequest,
  createQueryAccessRequest,
  listQueryAccessRequests,
  rejectQueryAccessRequest,
  revokeQueryAccessRequest,
} from "@/services/query-access-requests";
import { executeQueryTarget } from "@/services/query-executions";
import { buildReadyTarget } from "@/tests/components/query-editor-shell-test-helpers";
import type { QueryAccessRequest } from "@/types/query-access-request";
import type { QueryExecuteResponse, QueryResultColumn } from "@/types/query-execution";

const mockCopyToClipboard = vi.mocked(copyToClipboard);
const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockListAccess = vi.mocked(listQueryAccessRequests);
const mockCreateAccess = vi.mocked(createQueryAccessRequest);
const mockApproveAccess = vi.mocked(approveQueryAccessRequest);
const mockRejectAccess = vi.mocked(rejectQueryAccessRequest);
const mockRevokeAccess = vi.mocked(revokeQueryAccessRequest);

function renderIntl(ui: React.ReactElement, locale: "en" | "zh-CN" = "en") {
  return render(
    <IntlProvider locale={locale} messages={locale === "zh-CN" ? zhMessages : enMessages}>
      {ui}
    </IntlProvider>,
  );
}

function col(
  name: string,
  databaseType = "VARCHAR",
  overrides: Partial<QueryResultColumn> = {},
): QueryResultColumn {
  return {
    name,
    databaseType,
    nullable: true,
    displayMode: "raw_copy_allowed",
    copyAllowed: true,
    ...overrides,
  };
}

function makeAccessRequest(overrides: Partial<QueryAccessRequest> = {}): QueryAccessRequest {
  return {
    id: 901,
    kind: "disclosure_reveal",
    targetResourceId: 30,
    targetDisplayName: "Prod MySQL",
    targetEngine: "mysql",
    databaseName: "shop",
    schemaName: "",
    objectName: "customers",
    columnName: "phone",
    requesterUserId: 7,
    requesterEmail: "dev@example.invalid",
    reason: "Verify delivery callback for ticket #4242",
    requestedDurationMinutes: 60,
    status: "pending",
    effectiveStatus: "pending",
    reviewerUserId: null,
    reviewerEmail: null,
    decisionNote: "",
    approvedDurationMinutes: null,
    approvedAt: null,
    expiresAt: null,
    revokedAt: null,
    createdAt: "2026-12-17T08:00:00Z",
    updatedAt: "2026-12-17T08:00:00Z",
    ...overrides,
  };
}

describe("v1.17.0 Query Workbench Developer Productivity Leap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roleState.isAdmin = true;
  });

  // ────────────────────────────────────────────────────────────
  // 1. Scoped SQL Autocomplete with Business Notes & Comments
  // ────────────────────────────────────────────────────────────

  describe("SQL autocomplete business notes & DB comments", () => {
    it("surfaces table and alias column business notes, tags, comments, and dataTypes in scoped MySQL & PostgreSQL completions", async () => {
      const ns: SchemaNamespace = {
        tables: [
          { name: "orders", kind: "table" },
          { name: "v_orders", kind: "view" },
        ],
        loadedColumns: {
          orders: ["id", "status"],
          "public.orders": ["id", "status"],
        },
        tableNotes: {
          orders: {
            businessNote: "交易主表",
            tags: ["核心业务"],
          },
        },
        columnNotes: {
          orders: {
            id: { dataType: "BIGINT" },
            status: {
              dataType: "TINYINT",
              comment: "Order lifecycle state",
              businessNote: "0=待支付, 1=已支付",
              tags: ["核心业务"],
            },
          },
          "public.orders": {
            status: {
              dataType: "SMALLINT",
              businessNote: "PG 订单状态",
              tags: ["核心业务"],
            },
          },
        },
      };

      // Table completion in FROM clause (English default prefix)
      const tableDoc = "SELECT * FROM ord";
      const tableRes = (await createSqlCompletionSource(ns, undefined, "mysql")(
        new CompletionContext(sqlWorksheetState(tableDoc, "mysql"), tableDoc.length, true),
      )) as { options: Array<{ label: string; detail?: string; info?: string }> } | null;
      expect(tableRes?.options.find((o) => o.label === "orders")).toMatchObject({
        label: "orders",
        info: "Business note: 交易主表 · [核心业务]",
      });
      expect(tableRes?.options.find((o) => o.label === "orders")?.detail).toBeUndefined();

      // Localized Chinese prefix
      const zhTableRes = (await createSqlCompletionSource(ns, undefined, "mysql", {
        businessNotePrefix: "业务备注：",
      })(
        new CompletionContext(sqlWorksheetState(tableDoc, "mysql"), tableDoc.length, true),
      )) as { options: Array<{ label: string; detail?: string; info?: string }> } | null;
      expect(zhTableRes?.options.find((o) => o.label === "orders")).toMatchObject({
        label: "orders",
        info: "业务备注：交易主表 · [核心业务]",
      });
      expect(zhTableRes?.options.find((o) => o.label === "orders")?.detail).toBeUndefined();

      // Alias dot completion in MySQL
      const aliasDoc = "SELECT o.st FROM orders o WHERE o.st";
      const aliasRes = (await createSqlCompletionSource(ns, undefined, "mysql", {
        businessNotePrefix: "Business note: ",
      })(
        new CompletionContext(sqlWorksheetState(aliasDoc, "mysql"), aliasDoc.length, true),
      )) as { options: Array<{ label: string; detail?: string; info?: string }> } | null;
      expect(aliasRes?.options.find((o) => o.label === "status")).toMatchObject({
        label: "status",
        info: "TINYINT — Order lifecycle state\nBusiness note: 0=待支付, 1=已支付 · [核心业务]",
      });
      expect(aliasRes?.options.find((o) => o.label === "status")?.detail).toBeUndefined();

      // Schema-qualified PG completion
      const pgDoc = "SELECT o.st FROM public.orders o WHERE o.st";
      const pgRes = (await createSqlCompletionSource(ns, undefined, "postgresql", {
        businessNotePrefix: "业务备注：",
      })(
        new CompletionContext(sqlWorksheetState(pgDoc, "postgresql"), pgDoc.length, true),
      )) as { options: Array<{ label: string; detail?: string; info?: string }> } | null;
      expect(pgRes?.options.find((o) => o.label === "status")).toMatchObject({
        label: "status",
        info: "SMALLINT\n业务备注：PG 订单状态 · [核心业务]",
      });
      expect(pgRes?.options.find((o) => o.label === "status")?.detail).toBeUndefined();

      // Local CTE projection does not leak catalog table notes
      const cteDoc = "WITH orders AS (SELECT 1 AS status) SELECT c.st FROM orders c WHERE c.st";
      const cteRes = (await createSqlCompletionSource(ns, undefined, "mysql")(
        new CompletionContext(sqlWorksheetState(cteDoc, "mysql"), cteDoc.length, true),
      )) as { options: Array<{ label: string; detail?: string; info?: string }> } | null;
      expect(cteRes?.options.find((o) => o.label === "status")?.info).toBeUndefined();
    });
  });

  // ────────────────────────────────────────────────────────────
  // 2. Result Grid Pointer-Drag Selection, Column Stats & Quick Filter
  // ────────────────────────────────────────────────────────────

  describe("Result Grid drag selection, 1-click column stats, and upgraded quick filter", () => {
    it("supports pointer-drag rectangular selection with live stats and stops tracking after window mouseup", () => {
      renderIntl(
        <ResultTable
          columns={[col("amount", "INT"), col("qty", "INT"), col("note", "VARCHAR")]}
          rows={[
            [10, 2, "alpha"],
            [20, 4, "beta"],
            [30, 6, "gamma"],
          ]}
          cellTruncated={[
            [false, false, false],
            [false, false, false],
            [false, false, false],
          ]}
          exportEnabled={false}
          pageViewEnabled
        />,
      );

      const grid = screen.getByRole("grid");
      const bodyRows = within(grid).getAllByRole("row").slice(1);
      const cell = (r: number, c: number) => within(bodyRows[r]!).getAllByRole("cell")[c]!;

      // Drag from (0,0) to (1,1): values [10, 2, 20, 4] -> sum=36, avg=9, min=2, max=20
      fireEvent.mouseDown(cell(0, 0), { button: 0, buttons: 1 });
      fireEvent.mouseEnter(cell(0, 1), { buttons: 1 });
      fireEvent.mouseEnter(cell(1, 1), { buttons: 1 });
      fireEvent.mouseUp(window);

      const stats = screen.getByTestId("result-selection-stats");
      expect(stats).toHaveTextContent("4 cells (2 × 2)");
      expect(stats).toHaveTextContent("Non-null 4");
      expect(stats).toHaveTextContent("Distinct 4");
      expect(stats).toHaveTextContent("Sum 36");
      expect(stats).toHaveTextContent("Avg 9");
      expect(stats).toHaveTextContent("Min 2");
      expect(stats).toHaveTextContent("Max 20");

      // Post-mouseup mouseEnter must NOT mutate the rectangular selection
      fireEvent.mouseEnter(cell(2, 2), { buttons: 1 });
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("4 cells (2 × 2)");
    });

    it("cancels pointer-drag selection cleanly on window.blur, pointercancel, or when buttons === 0", () => {
      renderIntl(
        <ResultTable
          columns={[col("amount", "INT"), col("qty", "INT")]}
          rows={[
            [10, 2],
            [20, 4],
            [30, 6],
          ]}
          cellTruncated={[
            [false, false],
            [false, false],
            [false, false],
          ]}
          exportEnabled={false}
          pageViewEnabled
        />,
      );

      const grid = screen.getByRole("grid");
      const bodyRows = within(grid).getAllByRole("row").slice(1);
      const cell = (r: number, c: number) => within(bodyRows[r]!).getAllByRole("cell")[c]!;

      // 1. window.blur without mouseup stops drag tracking
      fireEvent.mouseDown(cell(0, 0), { button: 0, buttons: 1 });
      fireEvent.mouseEnter(cell(0, 1), { buttons: 1 });
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("2 cells (1 × 2)");
      fireEvent.blur(window);
      fireEvent.mouseEnter(cell(2, 1), { buttons: 1 });
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("2 cells (1 × 2)");

      // 2. mouseEnter with buttons === 0 (primary button released off-window) aborts drag
      fireEvent.mouseDown(cell(0, 0), { button: 0, buttons: 1 });
      fireEvent.mouseEnter(cell(1, 0), { buttons: 1 });
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("2 cells (2 × 1)");
      fireEvent.mouseEnter(cell(2, 1), { buttons: 0 });
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("2 cells (2 × 1)");
      fireEvent.mouseEnter(cell(2, 1), { buttons: 1 });
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("2 cells (2 × 1)");

      // 3. pointercancel aborts drag cleanly
      fireEvent.mouseDown(cell(0, 0), { button: 0, buttons: 1 });
      fireEvent.mouseEnter(cell(0, 1), { buttons: 1 });
      fireEvent(window, new Event("pointercancel"));
      fireEvent.mouseEnter(cell(2, 1), { buttons: 1 });
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("2 cells (1 × 2)");
    });

    it("moves focus into grid when clicking select-column so Ctrl+C, Escape, Cmd+F and Ctrl+Space work immediately", async () => {
      const user = userEvent.setup();
      renderIntl(
        <ResultTable
          columns={[col("amount", "INT"), col("memo", "VARCHAR")]}
          rows={[
            [10, "a"],
            [20, "b"],
            [30, "c"],
          ]}
          cellTruncated={[
            [false, false],
            [false, false],
            [false, false],
          ]}
          exportEnabled={false}
          pageViewEnabled
        />,
      );

      const grid = screen.getByRole("grid");
      const firstBodyCell = within(within(grid).getAllByRole("row")[1]!).getAllByRole("cell")[0]!;

      // Clicking select-column-0 moves focus into the selected column cell
      await user.click(screen.getByTestId("select-column-0"));
      expect(document.activeElement).toBe(firstBodyCell);

      // Ctrl+C copies the selected column immediately from the focused cell
      fireEvent.keyDown(document.activeElement!, { key: "c", ctrlKey: true });
      await screen.findByText("Copied");
      expect(mockCopyToClipboard).toHaveBeenCalledWith("10\n20\n30");

      // Cmd+F immediately focuses the quick filter input
      fireEvent.keyDown(document.activeElement!, { key: "f", metaKey: true });
      expect(document.activeElement).toBe(screen.getByTestId("result-filter-input"));

      // Re-select column and press Escape immediately to clear selection
      await user.click(screen.getByTestId("select-column-0"));
      expect(screen.getByTestId("result-selection-stats")).toBeInTheDocument();
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(screen.queryByTestId("result-selection-stats")).toBeNull();

      // Keyboard path: Ctrl+Space from column header selects the whole column
      const amountHeader = screen.getByRole("columnheader", { name: "amount" });
      act(() => {
        amountHeader.focus();
      });
      fireEvent.keyDown(amountHeader, { key: " ", code: "Space", ctrlKey: true });
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("Sum 60");
    });

    it("never mutates an active IS NULL filter or copies wrong rows when pressing Ctrl+F or Cmd+F", async () => {
      const user = userEvent.setup();
      renderIntl(
        <ResultTable
          columns={[col("amount", "INT"), col("memo", "VARCHAR")]}
          rows={[
            [10, "x"],
            [20, null],
            [30, null],
          ]}
          cellTruncated={[
            [false, false],
            [false, false],
            [false, false],
          ]}
          exportEnabled={false}
          pageViewEnabled
        />,
      );

      const columnSelect = screen.getByTestId("result-filter-column");
      const operatorSelect = screen.getByTestId("result-filter-operator");
      await user.selectOptions(columnSelect, "1");
      await user.selectOptions(operatorSelect, "is_null");

      // Select amount column across the 2 matching rows (20, 30 -> sum 50)
      await user.click(screen.getByTestId("select-column-0"));
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("Sum 50");

      // Ctrl+F keeps IS NULL untouched, focuses operator select, and preserves filtered rows & selection
      fireEvent.keyDown(document.activeElement!, { key: "f", ctrlKey: true });
      expect(operatorSelect).toHaveValue("is_null");
      expect(document.activeElement).toBe(operatorSelect);
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent("Sum 50");

      // Cmd+F also preserves IS NULL and never retargets row indices
      const grid = screen.getByRole("grid");
      const firstVisibleCell = within(within(grid).getAllByRole("row")[1]!).getAllByRole("cell")[0]!;
      act(() => {
        firstVisibleCell.focus();
      });
      fireEvent.keyDown(firstVisibleCell, { key: "f", metaKey: true });
      expect(operatorSelect).toHaveValue("is_null");
      expect(document.activeElement).toBe(operatorSelect);

      // Copying after Ctrl/Cmd+F copies the filtered values 20\n30 — NEVER 10\n20
      act(() => {
        firstVisibleCell.focus();
      });
      fireEvent.keyDown(firstVisibleCell, { key: "c", ctrlKey: true });
      await screen.findByText("Copied");
      expect(mockCopyToClipboard).toHaveBeenCalledWith("20\n30");

      // Explicitly changing operator from is_null -> contains clears selection so stale rows cannot be copied
      await user.selectOptions(operatorSelect, "contains");
      expect(screen.queryByTestId("result-selection-stats")).toBeNull();
      expect(screen.getByTestId("copy-selection")).toBeDisabled();
    });

    it("supports 1-click whole-column header stats while preserving header click copy and fail-closed masked/truncated refusal", async () => {
      const user = userEvent.setup();
      renderIntl(
        <ResultTable
          columns={[
            col("price", "DECIMAL(10,2)"),
            col("phone", "VARCHAR", { displayMode: "masked_no_copy", copyAllowed: false }),
            col("bio", "TEXT"),
          ]}
          rows={[
            ["100", "[MASKED]", "short"],
            ["200", "[MASKED]", "cut-prefix"],
            [null, "[MASKED]", "end"],
          ]}
          cellTruncated={[
            [false, false, false],
            [false, false, true],
            [false, false, false],
          ]}
          exportEnabled={false}
          pageViewEnabled
        />,
      );

      // 1-click select-column on `price`: immediately computes stats across all 3 rows
      await user.click(screen.getByTestId("select-column-0"));
      const stats = screen.getByTestId("result-selection-stats");
      expect(stats).toHaveTextContent("3 cells (3 × 1)");
      expect(stats).toHaveTextContent("Non-null 2");
      expect(stats).toHaveTextContent("Distinct 2");
      expect(stats).toHaveTextContent("Sum 300");
      expect(stats).toHaveTextContent("Avg 150");
      expect(stats).toHaveTextContent("Min 100");
      expect(stats).toHaveTextContent("Max 200");

      // 1-click select-column on masked `phone`: fails closed, never computes stats on [MASKED]
      await user.click(screen.getByTestId("select-column-1"));
      const maskedStats = screen.getByTestId("result-selection-stats");
      expect(maskedStats).toHaveTextContent("Summary unavailable for protected or truncated values");
      expect(maskedStats).not.toHaveTextContent("Non-null");

      // 1-click select-column on truncated `bio`: also fails closed
      await user.click(screen.getByTestId("select-column-2"));
      expect(screen.getByTestId("result-selection-stats")).toHaveTextContent(
        "Summary unavailable for protected or truncated values",
      );

      // Clicking the column header cell itself still selects header & copies column name
      await user.click(screen.getByRole("columnheader", { name: "price" }));
      await user.click(screen.getByTestId("copy-selection"));
      expect(mockCopyToClipboard).toHaveBeenCalledWith("price");
    });

    it("supports All columns, contains/equals/is_null/is_not_null operators, Ctrl+F focus shortcut, and never probes masked columns", async () => {
      const user = userEvent.setup();
      renderIntl(
        <ResultTable
          columns={[
            col("status", "VARCHAR"),
            col("memo", "VARCHAR"),
            col("secret", "VARCHAR", { displayMode: "masked_no_copy", copyAllowed: false }),
          ]}
          rows={[
            ["open", null, "[MASKED]"],
            ["open-vip", "priority", "[MASKED]"],
            ["closed", "normal", null],
          ]}
          cellTruncated={[
            [false, false, false],
            [false, false, false],
            [false, false, false],
          ]}
          exportEnabled={false}
          pageViewEnabled
        />,
      );

      const grid = screen.getByRole("grid");
      const columnSelect = screen.getByTestId("result-filter-column");
      const operatorSelect = screen.getByTestId("result-filter-operator");
      const filterInput = screen.getByTestId("result-filter-input");

      // Masked column is excluded from column options
      expect(within(columnSelect).queryByRole("option", { name: "secret" })).toBeNull();
      expect(within(columnSelect).getByRole("option", { name: "All columns" })).toBeInTheDocument();

      // Ctrl+F inside the grid focuses quick filter input and selects All columns
      fireEvent.keyDown(grid, { key: "f", ctrlKey: true });
      expect(document.activeElement).toBe(filterInput);
      expect(columnSelect).toHaveValue("__all__");

      // Typing "MASKED" across All columns yields 0 matches (masked column skipped)
      await user.type(filterInput, "MASKED");
      expect(screen.getByText("No matching rows on this page.")).toBeVisible();

      // Typing "priority" across All columns matches row 2
      await user.clear(filterInput);
      await user.type(filterInput, "priority");
      expect(screen.getByTestId("result-filter-match-count")).toHaveTextContent("1 of 3");

      // Equals (=) on `status` matches exact "open" (not "open-vip")
      await user.selectOptions(columnSelect, "0");
      await user.selectOptions(operatorSelect, "equals");
      await user.clear(filterInput);
      await user.type(filterInput, "open");
      expect(screen.getByTestId("result-filter-match-count")).toHaveTextContent("1 of 3");
      expect(within(grid).getByRole("cell", { name: "open" })).toBeInTheDocument();
      expect(within(grid).queryByRole("cell", { name: "open-vip" })).toBeNull();

      // IS NULL on `memo` matches row 1 and disables the text input
      await user.selectOptions(columnSelect, "1");
      await user.selectOptions(operatorSelect, "is_null");
      expect(filterInput).toBeDisabled();
      expect(screen.getByTestId("result-filter-match-count")).toHaveTextContent("1 of 3");

      // IS NOT NULL on `memo` matches rows 2 & 3
      await user.selectOptions(operatorSelect, "is_not_null");
      expect(screen.getByTestId("result-filter-match-count")).toHaveTextContent("2 of 3");

      // All columns + IS NULL skips masked column 2 (row 3 has NULL in masked col only -> excluded)
      await user.selectOptions(columnSelect, "__all__");
      await user.selectOptions(operatorSelect, "is_null");
      expect(screen.getByTestId("result-filter-match-count")).toHaveTextContent("1 of 3");
    });
  });

  // ────────────────────────────────────────────────────────────
  // 3. One-Click Temporary Plaintext Reveal & Active Grant Badge
  // ────────────────────────────────────────────────────────────

  describe("Temporary plaintext reveal request, active grant badge, and approval console", () => {
    it("opens prefilled disclosure_reveal dialog (15/30/60/240m only) from masked cell and renders active reveal badge in column header", async () => {
      const user = userEvent.setup();
      const target = buildReadyTarget({
        resourceId: 30,
        displayName: "Prod MySQL",
        connectionContext: {
          environment: "Production",
          owner: "Platform",
          engine: "mysql",
          host: "127.0.0.1",
          port: 3306,
        },
      });

      const executeResult: QueryExecuteResponse = {
        executionId: 5001,
        status: "success",
        targetResourceId: 30,
        engine: "mysql",
        columns: [
          col("id", "BIGINT"),
          col("phone", "VARCHAR", {
            displayMode: "masked_no_copy",
            copyAllowed: false,
            sourceTable: "customers",
            sourceColumn: "phone",
          }),
          col("secret_no_provenance", "VARCHAR", {
            displayMode: "masked_no_copy",
            copyAllowed: false,
          }),
          col("blocked_col", "VARCHAR", {
            displayMode: "blocked",
            copyAllowed: false,
            sourceTable: "customers",
            sourceColumn: "ssn",
          }),
          col("email", "VARCHAR", {
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
            sourceTable: "customers",
            sourceColumn: "email",
            revealGrantId: 88,
            revealGrantExpiresAt: "2026-12-17T12:30:00Z",
          }),
        ],
        rows: [[1, "[MASKED]", "[MASKED]", "[blocked]", "alice@example.invalid"]],
        rowCount: 1,
        cellTruncated: [[false, false, false, false, false]],
        truncated: false,
        durationMs: 12,
        limitApplied: 100,
        executedAt: "2026-12-17T12:00:00Z",
      };
      mockExecuteQueryTarget.mockResolvedValueOnce(executeResult);
      mockCreateAccess.mockResolvedValueOnce(
        makeAccessRequest({
          id: 902,
          targetResourceId: 30,
          databaseName: "shop",
          objectName: "customers",
          columnName: "phone",
          requestedDurationMinutes: 15,
        }),
      );

      renderIntl(
        <QueryEditorShell
          targets={[target]}
          activeTarget={target}
          targetSelectionVersion={1}
          onActiveTargetChange={() => {}}
          schemaStore={new SchemaCatalog()}
        />,
        "zh-CN",
      );

      await user.click(screen.getByRole("button", { name: /^执行$/ }));
      await waitFor(() => {
        expect(screen.getByRole("grid")).toBeInTheDocument();
      });

      // Active temporary plaintext grant shows amber shield pill in stacked sub-row with revealed-at-execution tooltip
      const revealBadge = screen.getByTestId("column-reveal-grant-badge-4");
      expect(revealBadge).toHaveTextContent("限时明文");
      expect(revealBadge).toHaveAttribute("title", expect.stringContaining("执行时按限时明文授权返回"));
      const headerName = screen.getByTestId("column-header-name-4");
      expect(headerName).toHaveTextContent("email");
      expect(headerName).toHaveClass("min-w-0", "flex-1", "truncate");
      expect(screen.getByTestId("column-reveal-grant-row-4")).toContainElement(revealBadge);
      expect(screen.getByTestId("column-reveal-grant-row-4")).not.toContainElement(headerName);

      // ONLY `phone` (masked_no_copy + sourceTable + sourceColumn) renders inline `申请临时明文` button.
      // `secret_no_provenance` (missing provenance) and `blocked_col` (blocked) MUST NOT render it!
      const revealButtons = screen.getAllByTestId("cell-request-reveal");
      expect(revealButtons).toHaveLength(1);
      expect(revealButtons[0]).toHaveTextContent("申请临时明文");

      await user.click(revealButtons[0]!);
      const dialog = await screen.findByTestId("query-access-request-dialog");

      expect(within(dialog).getByTestId("query-access-kind")).toHaveValue("disclosure_reveal");
      expect(within(dialog).getByTestId("query-access-kind")).toBeDisabled();
      expect(within(dialog).getByTestId("query-access-object")).toHaveValue("customers");
      expect(within(dialog).getByTestId("query-access-column")).toHaveValue("phone");

      // Duration options strictly 15 / 30 / 60 / 240 (NEVER 1440 / 24h)
      const durationSelect = within(dialog).getByTestId("query-access-duration");
      const optionValues = Array.from(durationSelect.querySelectorAll("option")).map((o) => o.value);
      expect(optionValues).toEqual(["15", "30", "60", "240"]);

      await user.selectOptions(durationSelect, "15");
      await user.type(within(dialog).getByTestId("query-access-reason"), "核对客诉工单回访号码");
      await user.click(within(dialog).getByTestId("query-access-submit"));

      await waitFor(() => {
        expect(mockCreateAccess).toHaveBeenCalledWith({
          targetResourceId: 30,
          kind: "disclosure_reveal",
          databaseName: "shop",
          schemaName: "",
          objectName: "customers",
          columnName: "phone",
          reason: "核对客诉工单回访号码",
          requestedDurationMinutes: 15,
        });
      });

      const notice = await screen.findByTestId("reveal-request-submitted-notice");
      expect(notice).toBeVisible();
      expect(within(notice).getByRole("link")).toHaveAttribute("href", "/settings/query-approvals");
    });

    it("uses canonical column.sourceDatabase for cross-DB queries and preserves verbatim quoted PG identifiers & delimited scope chips", async () => {
      const user = userEvent.setup();
      const target = buildReadyTarget({
        resourceId: 31,
        displayName: "Prod PG",
        connectionContext: {
          environment: "Production",
          owner: "Platform",
          engine: "postgresql",
          host: "127.0.0.1",
          port: 5432,
        },
        connections: [
          {
            database: "shop",
            defaultSchema: "public",
            enabled: true,
            environmentPolicy: "all_environments",
            runtime: "secret_resolved",
          },
        ],
      });

      const executeResult: QueryExecuteResponse = {
        executionId: 5002,
        status: "success",
        targetResourceId: 31,
        engine: "postgresql",
        context: { database: "shop", schema: "public" },
        columns: [
          col("email", "TEXT", {
            displayMode: "masked_no_copy",
            copyAllowed: false,
            sourceDatabase: "archive",
            sourceSchema: "billing",
            sourceTable: "customers",
            sourceColumn: "email",
          }),
          col(" phone ", "TEXT", {
            displayMode: "masked_no_copy",
            copyAllowed: false,
            sourceDatabase: " sales.west ",
            sourceSchema: " public ",
            sourceTable: " a.b ",
            sourceColumn: " phone ",
          }),
        ],
        rows: [["[MASKED]", "[MASKED]"]],
        rowCount: 1,
        cellTruncated: [[false, false]],
        truncated: false,
        durationMs: 9,
        limitApplied: 100,
        executedAt: "2026-12-17T12:00:00Z",
      };
      mockExecuteQueryTarget.mockResolvedValueOnce(executeResult);
      mockCreateAccess
        .mockResolvedValueOnce(
          makeAccessRequest({
            id: 903,
            targetResourceId: 31,
            databaseName: "archive",
            schemaName: "billing",
            objectName: "customers",
            columnName: "email",
            requestedDurationMinutes: 30,
          }),
        )
        .mockResolvedValueOnce(
          makeAccessRequest({
            id: 904,
            targetResourceId: 31,
            databaseName: " sales.west ",
            schemaName: " public ",
            objectName: " a.b ",
            columnName: " phone ",
            requestedDurationMinutes: 30,
          }),
        );

      renderIntl(
        <QueryEditorShell
          targets={[target]}
          activeTarget={target}
          targetSelectionVersion={1}
          onActiveTargetChange={() => {}}
          schemaStore={new SchemaCatalog()}
        />,
        "en",
      );

      await user.click(screen.getByRole("button", { name: /^Run$/ }));
      await waitFor(() => {
        expect(screen.getByRole("grid")).toBeInTheDocument();
      });

      const revealButtons = screen.getAllByTestId("cell-request-reveal");
      expect(revealButtons).toHaveLength(2);

      // 1. Cross-database query prefers canonical column.sourceDatabase ("archive") over browsing DB ("shop")
      await user.click(revealButtons[0]!);
      let dialog = await screen.findByTestId("query-access-request-dialog");
      expect(within(dialog).getByTestId("query-access-database")).toHaveValue("archive");
      expect(within(dialog).getByTestId("query-access-schema")).toHaveValue("billing");
      expect(within(dialog).getByText(/Scoped strictly to your account/)).toBeVisible();
      await user.type(within(dialog).getByTestId("query-access-reason"), "Check cross-db email");
      await user.click(within(dialog).getByTestId("query-access-submit"));
      await waitFor(() => {
        expect(mockCreateAccess).toHaveBeenNthCalledWith(1, {
          targetResourceId: 31,
          kind: "disclosure_reveal",
          databaseName: "archive",
          schemaName: "billing",
          objectName: "customers",
          columnName: "email",
          reason: "Check cross-db email",
          requestedDurationMinutes: 30,
        });
      });

      // 2. Quoted PostgreSQL identifiers preserve leading/trailing whitespace verbatim and render distinct chips
      await user.click(revealButtons[1]!);
      dialog = await screen.findByTestId("query-access-request-dialog");
      expect(within(dialog).getByTestId("query-access-database")).toHaveValue(" sales.west ");
      expect(within(dialog).getByTestId("query-access-schema")).toHaveValue(" public ");
      expect(within(dialog).getByTestId("query-access-object")).toHaveValue(" a.b ");
      expect(within(dialog).getByTestId("query-access-column")).toHaveValue(" phone ");

      const scopeChips = within(dialog).getByTestId("query-access-reveal-scope");
      expect(scopeChips.querySelector('[data-scope-segment="database"] code')?.textContent).toBe(
        " sales.west ",
      );
      expect(scopeChips.querySelector('[data-scope-segment="schema"] code')?.textContent).toBe(
        " public ",
      );
      expect(scopeChips.querySelector('[data-scope-segment="object"] code')?.textContent).toBe(
        " a.b ",
      );
      expect(scopeChips.querySelector('[data-scope-segment="column"] code')?.textContent).toBe(
        " phone ",
      );

      await user.type(within(dialog).getByTestId("query-access-reason"), "Inspect quoted column");
      await user.click(within(dialog).getByTestId("query-access-submit"));
      await waitFor(() => {
        expect(mockCreateAccess).toHaveBeenNthCalledWith(2, {
          targetResourceId: 31,
          kind: "disclosure_reveal",
          databaseName: " sales.west ",
          schemaName: " public ",
          objectName: " a.b ",
          columnName: " phone ",
          reason: "Inspect quoted column",
          requestedDurationMinutes: 30,
        });
      });
    });

    it("requires non-empty databaseName on disclosure_reveal while keeping optional database on target_access", async () => {
      const user = userEvent.setup();
      const target = buildReadyTarget({ resourceId: 32, displayName: "Shop MySQL" });

      renderIntl(
        <QueryAccessRequestDialog
          open
          onOpenChange={() => {}}
          fixedTarget={target}
          defaultKind="disclosure_reveal"
          defaultDatabaseName=""
          defaultObjectName="customers"
          defaultColumnName="phone"
        />,
        "en",
      );

      const dialog = screen.getByTestId("query-access-request-dialog");
      // Reveal dialog labels database as required, not optional
      expect(within(dialog).getByLabelText("Database name")).toHaveAttribute(
        "placeholder",
        "e.g. shop (required)",
      );
      await user.type(within(dialog).getByTestId("query-access-reason"), "Check ticket #123");
      // Empty databaseName keeps submit disabled for disclosure_reveal
      expect(within(dialog).getByTestId("query-access-submit")).toBeDisabled();

      // Switching to ordinary target_access restores optional database behavior
      await user.selectOptions(within(dialog).getByTestId("query-access-kind"), "target_access");
      expect(within(dialog).getByLabelText("Database name (optional)")).toHaveAttribute(
        "placeholder",
        "Leave blank to cover the target",
      );
      expect(within(dialog).getByTestId("query-access-submit")).toBeEnabled();

      // Switching back to disclosure_reveal requires databaseName again
      await user.selectOptions(within(dialog).getByTestId("query-access-kind"), "disclosure_reveal");
      expect(within(dialog).getByTestId("query-access-submit")).toBeDisabled();

      await user.type(within(dialog).getByTestId("query-access-database"), "shop");
      expect(within(dialog).getByTestId("query-access-submit")).toBeEnabled();
    });

    it("maintains reveal grant badge and inline request-reveal parity inside QueryResultTransposedView", async () => {
      const user = userEvent.setup();
      const onReveal = vi.fn();

      renderIntl(
        <ResultTable
          targetId={44}
          columns={[
            col("email", "VARCHAR", {
              displayMode: "raw_copy_allowed",
              copyAllowed: true,
              revealGrantId: 88,
              revealGrantExpiresAt: "2026-12-17T12:30:00Z",
            }),
            col("phone", "VARCHAR", {
              displayMode: "masked_no_copy",
              copyAllowed: false,
              sourceDatabase: "archive",
              sourceSchema: "public",
              sourceTable: "customers",
              sourceColumn: " phone ",
            }),
            col("blocked_ssn", "VARCHAR", {
              displayMode: "blocked",
              copyAllowed: false,
              sourceTable: "customers",
              sourceColumn: "ssn",
            }),
          ]}
          rows={[["alice@example.invalid", "[MASKED]", "[blocked]"]]}
          cellTruncated={[[false, false, false]]}
          exportEnabled={false}
          pageViewEnabled
          onRequestDisclosureReveal={onReveal}
        />,
        "zh-CN",
      );

      await user.click(screen.getByTestId("toggle-transpose-view"));
      const transposedGrid = screen.getByTestId("result-transposed-grid");

      // Revealed column badge appears in transposed Field header with revealed-at-execution tooltip
      const transposedBadge = within(transposedGrid).getByTestId("column-reveal-grant-badge-0");
      expect(transposedBadge).toHaveTextContent("限时明文");
      expect(transposedBadge).toHaveAttribute(
        "title",
        expect.stringContaining("执行时按限时明文授权返回"),
      );

      // Masked column with provenance renders inline reveal trigger (blocked column does not)
      const revealButtons = within(transposedGrid).getAllByTestId("cell-request-reveal");
      expect(revealButtons).toHaveLength(1);
      expect(revealButtons[0]).toHaveTextContent("申请临时明文");

      await user.click(revealButtons[0]!);
      expect(onReveal).toHaveBeenCalledWith({
        targetResourceId: 44,
        databaseName: "archive",
        schemaName: "public",
        objectName: "customers",
        columnName: " phone ",
      });
    });

    it("blocks CSV/JSON/Markdown local page downloads when any column has revealGrantId > 0 while keeping cell copy available", async () => {
      const user = userEvent.setup();
      renderIntl(
        <ResultTable
          columns={[
            col("id", "BIGINT"),
            col("email", "VARCHAR", {
              displayMode: "raw_copy_allowed",
              copyAllowed: true,
              revealGrantId: 88,
              revealGrantExpiresAt: "2026-12-17T12:30:00Z",
            }),
          ]}
          rows={[[1, "alice@example.invalid"]]}
          cellTruncated={[[false, false]]}
          exportEnabled
          pageViewEnabled
        />,
        "en",
      );

      const csvBtn = screen.getByTestId("export-csv");
      const jsonBtn = screen.getByTestId("export-json");
      const mdBtn = screen.getByTestId("export-markdown");
      expect(csvBtn).toBeDisabled();
      expect(jsonBtn).toBeDisabled();
      expect(mdBtn).toBeDisabled();
      expect(csvBtn).toHaveAttribute("title", expect.stringContaining("temporary plaintext reveal"));
      expect(jsonBtn).toHaveAttribute("title", expect.stringContaining("temporary plaintext reveal"));
      expect(mdBtn).toHaveAttribute("title", expect.stringContaining("temporary plaintext reveal"));
      expect(screen.getByTestId("reveal-export-blocked-notice")).toHaveTextContent(
        /Copying individual cells remains available/,
      );

      // Ordinary clipboard copy of revealed plaintext cell remains enabled
      const revealedCell = screen.getByRole("cell", { name: "alice@example.invalid" });
      await user.click(revealedCell);
      await user.click(screen.getByTestId("copy-selection"));
      expect(mockCopyToClipboard).toHaveBeenCalledWith("alice@example.invalid");
    });

    it("redirects /query-access cleanly to /settings/query-approvals", async () => {
      mockListAccess.mockResolvedValue({ items: [] });
      function LocationDisplay() {
        const loc = useLocation();
        return <div data-testid="current-pathname">{loc.pathname}</div>;
      }
      render(
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/query-access"]}>
            <AppRoutes />
            <LocationDisplay />
          </MemoryRouter>
        </IntlProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("current-pathname")).toHaveTextContent(
          "/settings/query-approvals",
        );
      });
    });

    it("renders disclosure_reveal delimited scope chips and enforces bounded 15/30/60/240 approval durations in QueryApprovalsPage", async () => {
      const user = userEvent.setup();
      roleState.isAdmin = true;

      const pendingReveal = makeAccessRequest({
        id: 951,
        kind: "disclosure_reveal",
        targetEngine: "postgresql",
        databaseName: "a.b",
        schemaName: "public",
        objectName: "c",
        columnName: " phone ",
        requestedDurationMinutes: 30,
      });
      const activeReveal = makeAccessRequest({
        ...pendingReveal,
        status: "approved",
        effectiveStatus: "active",
        approvedDurationMinutes: 15,
        approvedAt: "2026-12-17T08:05:00Z",
        expiresAt: "2026-12-17T08:20:00Z",
      });

      mockListAccess
        .mockResolvedValueOnce({ items: [pendingReveal] })
        .mockResolvedValueOnce({ items: [] })
        .mockResolvedValueOnce({ items: [activeReveal] })
        .mockResolvedValueOnce({ items: [] });
      mockApproveAccess.mockResolvedValueOnce(activeReveal);
      mockRevokeAccess.mockResolvedValueOnce({
        ...activeReveal,
        status: "revoked",
        effectiveStatus: "revoked",
      });

      renderIntl(<QueryApprovalsPage />, "zh-CN");

      const row = await screen.findByTestId("query-approval-row-951");
      expect(within(row).getByText("临时明文查看")).toBeVisible();
      const rowScope = within(row).getByTestId("query-approval-scope-951");
      expect(rowScope.querySelector('[data-scope-segment="database"] code')?.textContent).toBe("a.b");
      expect(rowScope.querySelector('[data-scope-segment="schema"] code')?.textContent).toBe("public");
      expect(rowScope.querySelector('[data-scope-segment="object"] code')?.textContent).toBe("c");
      expect(rowScope.querySelector('[data-scope-segment="column"] code')?.textContent).toBe(" phone ");
      expect(within(row).getByText(/30 分钟/)).toBeVisible();

      // Open Approve dialog: duration picker is bounded to <= requestedDurationMinutes (15, 30)
      await user.click(within(row).getByTestId("query-approval-approve-951"));
      const decisionScope = screen.getByTestId("query-approval-decision-scope");
      expect(decisionScope.querySelector('[data-scope-segment="database"] code')?.textContent).toBe("a.b");
      expect(decisionScope.querySelector('[data-scope-segment="column"] code')?.textContent).toBe(" phone ");
      const approveDuration = screen.getByTestId("query-approval-duration");
      const approveValues = Array.from(approveDuration.querySelectorAll("option")).map((o) => o.value);
      expect(approveValues).toEqual(["15", "30"]);

      await user.selectOptions(approveDuration, "15");
      await user.click(screen.getByTestId("query-approval-confirm"));
      await waitFor(() => {
        expect(mockApproveAccess).toHaveBeenCalledWith(951, {
          approvedDurationMinutes: 15,
          decisionNote: undefined,
        });
      });

      // Switch to Active grants and revoke cleanly
      await user.click(screen.getByTestId("query-approval-filter-active"));
      const activeRow = await screen.findByTestId("query-approval-row-951");
      await user.click(within(activeRow).getByTestId("query-approval-revoke-951"));
      await user.click(screen.getByTestId("query-approval-confirm"));
      await waitFor(() => {
        expect(mockRevokeAccess).toHaveBeenCalledWith(951, { decisionNote: undefined });
      });

      // Also verify reject flow works cleanly for disclosure_reveal
      mockListAccess.mockResolvedValueOnce({ items: [pendingReveal] });
      mockListAccess.mockResolvedValueOnce({ items: [] });
      mockRejectAccess.mockResolvedValueOnce({
        ...pendingReveal,
        status: "rejected",
        effectiveStatus: "rejected",
        decisionNote: "No ticket reference",
      });
      await user.click(screen.getByTestId("query-approval-filter-pending"));
      const pendingAgain = await screen.findByTestId("query-approval-row-951");
      await user.click(within(pendingAgain).getByTestId("query-approval-reject-951"));
      await user.type(screen.getByTestId("query-approval-decision-note"), "No ticket reference");
      await user.click(screen.getByTestId("query-approval-confirm"));
      await waitFor(() => {
        expect(mockRejectAccess).toHaveBeenCalledWith(951, {
          decisionNote: "No ticket reference",
        });
      });
    });
  });

  // ────────────────────────────────────────────────────────────
  // 4. 100% i18n Key Parity
  // ────────────────────────────────────────────────────────────

  describe("i18n parity", () => {
    it("maintains 100% recursive key parity between zh-CN.json and en.json", () => {
      function flatten(obj: Record<string, unknown>, prefix = ""): string[] {
        const keys: string[] = [];
        for (const [k, v] of Object.entries(obj)) {
          const full = prefix ? `${prefix}.${k}` : k;
          if (v && typeof v === "object" && !Array.isArray(v)) {
            keys.push(...flatten(v as Record<string, unknown>, full));
          } else {
            keys.push(full);
          }
        }
        return keys.sort();
      }
      expect(flatten(zhMessages as Record<string, unknown>)).toEqual(
        flatten(enMessages as Record<string, unknown>),
      );
    });
  });
});
