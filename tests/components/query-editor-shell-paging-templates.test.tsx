import { NextIntlClientProvider } from "next-intl";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const draftEditorOverride = vi.hoisted(() => ({ current: null as { detached: boolean; stale: boolean } | null }));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    onRun,
    ariaLabel,
    disabled,
    themePreference,
    height,
    onEditorView,
  }: {
    value: string;
    onChange: (v: string) => void;
    onRun?: () => void;
    ariaLabel?: string;
    disabled?: boolean;
    themePreference?: string;
    height?: number;
    onEditorView?: (view: { dom: HTMLElement; state: { doc: { toString(): string } } }) => void;
  }) => (
    <textarea
      ref={(element) => {
        const override = draftEditorOverride.current;
        if (!element || !override) return;
        onEditorView?.({
          dom: override.detached ? document.createElement("div") : element,
          state: { doc: { toString: () => (override.stale ? "SELECT 99;" : value) } },
        });
      }}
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

import { QueryWorkbench } from "@/components/query/query-workbench";
import { copyToClipboard } from "@/lib/clipboard";
import { DEFAULT_QUERY_MAX_ROWS } from "@/lib/query-editor-preferences";
import * as querySqlFormat from "@/lib/query-sql-format";
import { EMPTY_FILTERS } from "@/lib/query-target-display";
import {
  executeQueryTarget,
  listQueryExecutions,
  QueryExecuteError,
} from "@/services/query-executions";
import {
  executeSavedStatementTemplate,
  listSavedStatements,
} from "@/services/query-saved-statements";
import { getSchemaDatabases, getSchemaObjects } from "@/services/query-schema";
import { getQueryTargets } from "@/services/query-targets";
import type { QueryExecuteResponse } from "@/types/query-execution";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  buildExecuteResponse,
  buildReadyTarget,
  emptyHistory,
  pageInfoFor,
  renderReady,
} from "./query-editor-shell-test-helpers";

const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockListQueryExecutions = vi.mocked(listQueryExecutions);
const mockGetQueryTargets = vi.mocked(getQueryTargets);
const mockGetSchemaDatabases = vi.mocked(getSchemaDatabases);
const mockGetSchemaObjects = vi.mocked(getSchemaObjects);
const mockListSavedStatements = vi.mocked(listSavedStatements);
const mockExecuteSavedStatementTemplate = vi.mocked(executeSavedStatementTemplate);
const mockCopyToClipboard = vi.mocked(copyToClipboard);

// ─── Phase 38S: Governed result paging UX contract ────────────────────────

describe("Phase 38S: paging controls in result panel", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockExecuteQueryTarget.mockReset();
    mockListQueryExecutions.mockReset();
    mockGetQueryTargets.mockReset();
    mockListSavedStatements.mockReset();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
    mockListSavedStatements.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
  });

  it("renders page-size selector with values [5, 10, 25, 50, 100]", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
       rowCount: 2,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const pageSizeTrigger = screen.getByRole("combobox", { name: /page size/i });
    expect(pageSizeTrigger).toBeInTheDocument();

    await user.click(pageSizeTrigger);
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "5" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "10" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "25" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "50" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "100" })).toBeInTheDocument();
    });
  });

  it("renders Next page button enabled when hasMore=true", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
       rowCount: 2,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const nextButton = screen.getByRole("button", { name: /next page/i });
    expect(nextButton).toBeEnabled();
  });

  it("renders Next page button disabled when hasMore=false", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      rowCount: 2,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const nextButton = screen.getByRole("button", { name: /next page/i });
    expect(nextButton).toBeDisabled();
  });

  it("renders Previous page button disabled on page 1", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
       rowCount: 2,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const prevButton = screen.getByRole("button", { name: /previous page/i });
    expect(prevButton).toBeDisabled();
  });

  it("clicking Next sends the next page with the same statement and max rows", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
       rowCount: 2,
         pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      } as QueryExecuteResponse)
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
       rowCount: 2,
         pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
      } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /next page/i }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[1]!;
    expect(request).toMatchObject({
      statement: "select 1",
      maxRows: 100,
      pagination: { page: 2, pageSize: 10 },
    });
  });

  it("page-size change resets to page 1 and re-executes", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
       rowCount: 2,
         pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      } as QueryExecuteResponse)
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
       rowCount: 2,
         pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const pageSizeTrigger = screen.getByRole("combobox", { name: /page size/i });
    await user.click(pageSizeTrigger);
    await user.click(await screen.findByRole("option", { name: "25" }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[1]!;
    expect(request).toMatchObject({
      maxRows: 100,
      pagination: { page: 1, pageSize: 25 },
    });
    expect(request).not.toHaveProperty("cursor");
  });

  it("paging controls are NOT rendered for metadata responses", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [{ name: "table_name", databaseType: "VARCHAR", nullable: false, displayMode: "raw_copy_allowed", copyAllowed: true }],
      rows: [["orders"]],
      rowCount: 1,
      truncated: false,
      durationMs: 5,
      limitApplied: 100,
      executedAt: "2026-07-29T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /next page/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /previous page/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /page size/i })).not.toBeInTheDocument();
  });

  it("loading a saved statement invalidates a pending Run response", async () => {
    const user = userEvent.setup();
    let resolveFirst!: (value: unknown) => void;
    const firstPromise = new Promise((resolve) => { resolveFirst = resolve; });

    mockExecuteQueryTarget.mockReturnValueOnce(firstPromise as ReturnType<typeof executeQueryTarget>);
    mockListSavedStatements.mockResolvedValueOnce({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Fresh statement",
        statement: "select fresh_data",
        database: "",
        schema: "",
        scope: "personal",
        parameters: [],
        createdAt: "2026-07-29T00:00:00Z",
        updatedAt: "2026-07-29T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load fresh statement/i }));

    resolveFirst({
      ...buildExecuteResponse(),
      rows: [[42, "stale-data"]],
      rowCount: 1,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));
    await waitFor(() => {
      expect(screen.queryByText("stale-data")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select fresh_data");
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
  });

  it("clears parameter values when returning to a worksheet", async () => {
    const user = userEvent.setup();
    mockListSavedStatements.mockResolvedValueOnce({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Parameterized statement",
        statement: "select :status",
        database: "",
        schema: "",
        scope: "personal",
        parameters: [{ name: "status", type: "string" }],
        createdAt: "2026-07-29T00:00:00Z",
        updatedAt: "2026-07-29T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    renderReady();

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load parameterized statement/i }));
    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));

    const parameterInput = screen.getByLabelText("status value");
    await user.type(parameterInput, "secret-value");
    await user.click(screen.getByRole("button", { name: "Add worksheet" }));
    await user.click(screen.getByRole("tab", { name: /Worksheet 1/ }));

    expect(screen.getByLabelText("status value")).toHaveValue("");
  });

  it("localizes loaded parameter value labels", async () => {
    const user = userEvent.setup();
    mockListSavedStatements.mockResolvedValueOnce({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Parameterized statement",
        statement: "select :status",
        database: "",
        schema: "",
        scope: "personal",
        parameters: [{ name: "status", type: "string" }],
        createdAt: "2026-07-29T00:00:00Z",
        updatedAt: "2026-07-29T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    renderReady(buildReadyTarget(), zhMessages, "zh-CN");

    await user.click(screen.getByRole("tab", { name: /已保存脚本/i }));
    await user.click(await screen.findByRole("button", { name: /加载 Parameterized statement/i }));
    await user.click(screen.getByRole("tab", { name: /^工作表$/i }));

    expect(screen.getByLabelText("status 参数值")).toBeInTheDocument();
  });

  it("does NOT mutate SQL or slice rows client-side for paging", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      rowCount: 2,
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[0]!;
    const body = request as { statement: string };
    expect(body.statement).not.toMatch(/\bLIMIT\b/i);
    expect(body.statement).not.toMatch(/\bOFFSET\b/i);
  });
});

describe("Phase 38S: paging reset triggers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("changing statement resets paging to page 1", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const statementInput = screen.getByRole("textbox", { name: "Statement" });
    await user.clear(statementInput);
    await user.type(statementInput, "select * from different_table");
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[1]!;
    expect(request.pagination).toEqual({ page: 1, pageSize: 10 });
    expect(request).not.toHaveProperty("cursor");
  });

  it("changing maxRows resets paging to page 1", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "50");
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[1]!;
    expect(request.pagination).toEqual({ page: 1, pageSize: 10 });
    expect(request).not.toHaveProperty("cursor");
  });
});

describe("Phase 38S repair: maxRows default and persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("runs with default maxRows 100 so the default page size can page forward", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(100);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[0]!;
    expect(request).toMatchObject({
      maxRows: 100,
      pagination: { page: 1, pageSize: 10 },
    });
  });

  it("persists a changed maxRows to localStorage", async () => {
    const user = userEvent.setup();
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "250");

    expect(window.localStorage.getItem("controlhub.query.max-rows")).toBe("250");
  });

  it("restores the persisted maxRows on mount and sends it with Run", async () => {
    window.localStorage.setItem("controlhub.query.max-rows", "250");
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await waitFor(() => {
      expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(250);
    });

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[0]!;
    expect(request).toMatchObject({ maxRows: 250 });
  });
});

describe("Phase 38S repair: worksheet-scoped pageSize and in-flight invalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("worksheet A keeps pageSize 10 after worksheet B switches to 50", async () => {
    // Regression: pageSize must be per-worksheet state, not shell-global.
    // A executed at pageSize 10; B changes to 50; back on A, Next page must
    // send page 2 with pageSize 10 — B's choice must not leak into A.
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);

    renderReady();

    // Worksheet A: run at default pageSize 10.
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // Worksheet B: run, then change page size to 50.
    await user.click(screen.getByRole("button", { name: /add worksheet/i }));
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 50, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    await user.click(screen.getByRole("combobox", { name: /page size/i }));
    await user.click(await screen.findByRole("option", { name: "50" }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(3);
    });
    const [, bRequest] = mockExecuteQueryTarget.mock.calls[2]!;
    expect(bRequest.pagination).toEqual({ page: 1, pageSize: 50 });

    // Back to worksheet A: Next page must still use A's pageSize 10.
    await user.click(screen.getByRole("tab", { name: "Worksheet 1" }));
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
    } as QueryExecuteResponse);
    await user.click(screen.getByRole("button", { name: /next page/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(4);
    });

    const [, aNextRequest] = mockExecuteQueryTarget.mock.calls[3]!;
    expect(aNextRequest.pagination).toEqual({ page: 2, pageSize: 10 });
  });

  it("changing maxRows invalidates a pending Run response", async () => {
    // Contract: editing maxRows mid-flight swaps the worksheet requestId so
    // the stale response is dropped instead of rendering under new settings.
    const user = userEvent.setup();
    let resolveFirst!: (value: unknown) => void;
    const firstPromise = new Promise((resolve) => { resolveFirst = resolve; });
    mockExecuteQueryTarget.mockReturnValueOnce(firstPromise as ReturnType<typeof executeQueryTarget>);

    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "50");

    resolveFirst({
      ...buildExecuteResponse(),
      rows: [[42, "stale-data"]],
      rowCount: 1,
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
    });
    expect(screen.queryByText("stale-data")).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });
});

describe("Phase 38U: explicit max-rows validation blocks execution for invalid drafts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("clearing the input shows an error, disables Run, and fires zero execute calls", async () => {
    const user = userEvent.setup();
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);

    expect(maxRowsInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("entering 501 shows an error, disables Run, and fires zero execute calls", async () => {
    const user = userEvent.setup();
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: "501" } });

    await waitFor(() => {
      expect(maxRowsInput).toHaveAttribute("aria-invalid", "true");
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("invalid maxRows blocks every result paging execution path", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: "501" } });

    expect(maxRowsInput).toHaveValue(501);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /previous page/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /next page/i })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: /page size/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /previous page/i }));
    await user.click(screen.getByRole("button", { name: /next page/i }));
    await user.click(screen.getByRole("combobox", { name: /page size/i }));
    await user.keyboard("{Control>}{Enter}{/Control}");

    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("controlhub.query.max-rows")).toBeNull();
    expect(screen.getByText(/Page 2/)).toBeInTheDocument();
  });

  it("same-value correction from 501 to 100 resets paging and rejects stale responses", async () => {
    const user = userEvent.setup();
    let resolveNext!: (value: QueryExecuteResponse) => void;
    const pendingNext = new Promise<QueryExecuteResponse>((resolve) => {
      resolveNext = resolve;
    });
    mockExecuteQueryTarget
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
        pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      } as QueryExecuteResponse)
      .mockReturnValueOnce(pendingNext);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /next page/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: "501" } });
    fireEvent.change(maxRowsInput, { target: { value: "100" } });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(maxRowsInput).toHaveValue(100);
    expect(window.localStorage.getItem("controlhub.query.max-rows")).toBe("100");
    expect(screen.queryByTestId("result-paging")).not.toBeInTheDocument();

    resolveNext({
      ...buildExecuteResponse({ rows: [[2, "stale-page-2"]], rowCount: 1 }),
      pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
    } as QueryExecuteResponse);
    await waitFor(() => {
      expect(screen.queryByText("stale-page-2")).not.toBeInTheDocument();
    });

    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(3);
    });
    const [, request] = mockExecuteQueryTarget.mock.calls[2]!;
    expect(request).toMatchObject({
      maxRows: 100,
      pagination: { page: 1, pageSize: 10 },
    });
  });

  it.each(["0", "-1", "2.5", "abc"])("invalid draft %s shows an error and disables Run", (raw) => {
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: raw } });

    expect(maxRowsInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    if (raw === "2.5") {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /^Enter a whole number from 1 to 500$/,
      );
    }
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
  });

  it("valid boundary values 1 and 500 are executable", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });

    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "1");
    expect(maxRowsInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();

    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "500");
    expect(maxRowsInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
  });

  it("correcting from invalid to valid persists, clears error, and resets to page 1", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "501");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();

    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "250");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(maxRowsInput).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
    const [, request] = mockExecuteQueryTarget.mock.calls[0]!;
    expect(request.maxRows).toBe(250);
    expect(request.pagination).toEqual({ page: 1, pageSize: 10 });
  });

  it("keyboard Run shortcut is blocked while the draft is invalid", async () => {
    const user = userEvent.setup();
    renderReady();

    const editor = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(screen.getByRole("spinbutton", { name: /max rows/i }));
    await user.type(editor, "SELECT 1");

    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("resynchronizes an invalid draft when switching worksheets", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue(buildExecuteResponse());
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: "501" } });
    expect(maxRowsInput).toHaveValue(501);
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));
    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(100);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Worksheet 1" }));
    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(100);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
  });

  it("initial and newly-created worksheets share the single exported default", async () => {
    const user = userEvent.setup();
    renderReady();

    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(
      DEFAULT_QUERY_MAX_ROWS,
    );

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));

    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(
      DEFAULT_QUERY_MAX_ROWS,
    );
  });
});

// ─── Phase P1: Loaded template parameter form ─────────────────────────────

describe("Phase P1: loaded template parameter form rendering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
    mockListSavedStatements.mockResolvedValue({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Param template",
        statement: "SELECT * FROM orders WHERE status = :status AND id > :min_id",
        database: "",
        schema: "",
        scope: "personal" as const,
        parameters: [
          { name: "status", type: "string" as const },
          { name: "min_id", type: "integer" as const },
        ],
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
  });

  it("renders typed parameter form after loading a statement with declarations", async () => {
    const user = userEvent.setup();
    renderReady();

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load param template/i }));

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));

    expect(screen.getByText("Parameters")).toBeInTheDocument();
    const statusInput = screen.getByLabelText("status value");
    expect(statusInput).toBeInTheDocument();
    expect(statusInput.tagName).toBe("INPUT");

    const minIdInput = screen.getByLabelText("min_id value");
    expect(minIdInput).toBeInTheDocument();
    expect(minIdInput).toHaveAttribute("type", "number");
  });

  it("does not render parameter form when loaded statement has no declarations", async () => {
    mockListSavedStatements.mockResolvedValueOnce({
      items: [{
        id: 99,
        targetResourceId: 30,
        name: "Static query",
        statement: "SELECT 1",
        database: "",
        schema: "",
        scope: "personal" as const,
        parameters: [],
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    const user = userEvent.setup();
    renderReady();

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load static query/i }));

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));

    expect(screen.queryByText("Parameters")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("SELECT 1");
  });

  it("loading a statement with parameters clears stale result and error", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({ rows: [[42, "stale-data"]], rowCount: 1 }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByText("stale-data")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load param template/i }));

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));
    expect(screen.queryByText("stale-data")).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
    // Template mode with empty values: Run stays disabled until values are entered.
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
  });

  it("loading a saved statement does not fire execute, explain, or schema requests", async () => {
    const user = userEvent.setup();
    renderReady();

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load param template/i }));

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));

    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(
      "SELECT * FROM orders WHERE status = :status AND id > :min_id",
    );
  });
});

describe("Phase 38W-3: template execution through the governed route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockExecuteSavedStatementTemplate.mockReset();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
    mockListSavedStatements.mockResolvedValue({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Param template",
        statement: "SELECT * FROM orders WHERE status = :status AND id > :min_id",
        database: "",
        schema: "",
        scope: "personal" as const,
        parameters: [
          { name: "status", type: "string" as const },
          { name: "min_id", type: "integer" as const },
        ],
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
  });

  async function loadTemplate(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load param template/i }));
    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));
  }

  async function fillTemplateValues(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText("status value"), "paid");
    await user.type(screen.getByLabelText("min_id value"), "5");
  }

  it("runs a loaded template through the saved-statement execute route with typed values", async () => {
    mockExecuteSavedStatementTemplate.mockResolvedValueOnce(buildExecuteResponse());
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    await fillTemplateValues(user);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(1);
    });
    expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledWith(
      30,
      42,
      expect.objectContaining({
        values: { status: "paid", min_id: 5 },
        pagination: { page: 1, pageSize: 10 },
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("copies a redacted query_error pack on failed parameterized template execution without leaking parameter values", async () => {
    mockExecuteSavedStatementTemplate.mockRejectedValueOnce(
      new QueryExecuteError(504, "query_timeout", "RAW_TEMPLATE_BACKEND_SECRET"),
    );
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await user.type(screen.getByLabelText("status value"), "chmp_secret_param_ssn_999");
    await user.type(screen.getByLabelText("min_id value"), "5");

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    const copyBtn = await screen.findByTestId("query-error-copy-agent-context");
    mockCopyToClipboard.mockClear();
    await user.click(copyBtn);

    const copied = mockCopyToClipboard.mock.calls[0]?.[0] ?? "";
    expect(copied).not.toContain("chmp_secret_param_ssn_999");
    expect(copied).not.toContain("RAW_TEMPLATE_BACKEND_SECRET");
    expect(copied).not.toContain("Local MySQL Dev");
    expect(copied).not.toContain('"targetName"');
    const envelope = JSON.parse(copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(envelope.kind).toBe("query_error");
    expect(envelope.path).toBe("/query");
    expect(envelope.subject).toMatchObject({
      targetId: 30,
      engine: "mysql",
      errorCode: "query_timeout",
      templateMode: true,
    });
  });

  it("stays disabled until every required value is entered", async () => {
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);

    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
    await user.type(screen.getByLabelText("status value"), "paid");
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
    await user.type(screen.getByLabelText("min_id value"), "5");
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
  });

  it.each(["missing", "detached", "stale"] as const)("refuses a draft download when the editor is %s", async (state) => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL });
    draftEditorOverride.current = state === "missing" ? null : { detached: state === "detached", stale: state === "stale" };
    try {
      renderReady();
      await user.click(screen.getByRole("button", { name: "Download SQL draft" }));
      expect(screen.getByText("The SQL draft could not be downloaded. Check the active worksheet and try again.")).toBeVisible();
      expect(createObjectURL).not.toHaveBeenCalled();
      expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
    } finally {
      draftEditorOverride.current = null;
      vi.unstubAllGlobals();
    }
  });

  it("hides Explain and SQL download in template mode so placeholder SQL stays in the editor", async () => {
    const user = userEvent.setup();
    renderReady(buildReadyTarget({
      availableActions: { run: true, explain: true, export: false, saveSheet: false, requestAccess: false },
    }));
    await loadTemplate(user);

    expect(screen.queryByRole("button", { name: /explain/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download SQL draft" })).not.toBeInTheDocument();

    // Exiting template mode (by editing SQL) restores the ordinary controls.
    const editor = screen.getByRole("textbox", { name: /statement/i });
    await user.type(editor, " WHERE 1 = 1");
    expect(screen.getByRole("button", { name: /explain/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Download SQL draft" })).toBeEnabled();
  });

  it("editing the SQL exits template mode and restores the ordinary run route", async () => {
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();

    const editor = screen.getByRole("textbox", { name: /statement/i });
    await user.type(editor, " WHERE 1 = 1");
    expect(screen.queryByText("Template mode")).not.toBeInTheDocument();

    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
    expect(mockExecuteSavedStatementTemplate).not.toHaveBeenCalled();
  });

  it("pages a template through the saved-statement execute route", async () => {
    mockExecuteSavedStatementTemplate
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
        pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      })
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
        pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
      });
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /next page/i })).toBeEnabled();
    });

    await user.click(screen.getByRole("button", { name: /next page/i }));
    await waitFor(() => {
      expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(2);
    });
    expect(mockExecuteSavedStatementTemplate).toHaveBeenLastCalledWith(
      30,
      42,
      expect.objectContaining({
        values: { status: "paid", min_id: 5 },
        pagination: { page: 2, pageSize: 10 },
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("shows localized accessible field errors and retains entered values", async () => {
    mockExecuteSavedStatementTemplate.mockRejectedValueOnce(
      new QueryExecuteError(400, "validation_failed", "template parameter validation failed", {
        status: "invalid",
      }),
    );
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    const statusInput = screen.getByLabelText("status value");
    await waitFor(() => {
      expect(screen.getByText("Value does not match the expected type")).toBeInTheDocument();
    });
    expect(statusInput).toHaveAttribute("aria-invalid", "true");
    expect(statusInput).toHaveAttribute("aria-describedby");
    // Entered values are retained after the controlled execution error.
    expect(statusInput).toHaveValue("paid");
    expect(screen.getByLabelText("min_id value")).toHaveValue(5);

    // Editing the value clears the field error and the generic error panel.
    await user.clear(statusInput);
    await user.type(statusInput, "pending");
    expect(screen.queryByText("Value does not match the expected type")).not.toBeInTheDocument();
    expect(statusInput).not.toHaveAttribute("aria-invalid");
  });

  it("drops stale template responses after a value change", async () => {
    let resolveFirst!: (value: QueryExecuteResponse) => void;
    mockExecuteSavedStatementTemplate.mockReturnValueOnce(
      new Promise<QueryExecuteResponse>((resolve) => { resolveFirst = resolve; }),
    );
    mockExecuteSavedStatementTemplate.mockResolvedValueOnce(
      buildExecuteResponse({ rows: [[7, "latest"]], rowCount: 1 }),
    );
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(1);
    });

    // Changing a value invalidates the in-flight template run.
    await user.clear(screen.getByLabelText("min_id value"));
    await user.type(screen.getByLabelText("min_id value"), "9");
    resolveFirst(buildExecuteResponse({ rows: [[1, "stale"]], rowCount: 1 }));

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByText("latest")).toBeInTheDocument();
    });
    expect(screen.queryByText("stale")).not.toBeInTheDocument();
  });

  it("editing SQL exits template mode, clears values, invalidates stale response, and restores ordinary Run", async () => {
    // WHY: template mode must not linger after a real SQL edit; values and
    // in-flight template results are worksheet-memory only and must die with
    // the session so ordinary POST /execute cannot run placeholder SQL.
    let resolveFirst!: (value: QueryExecuteResponse) => void;
    mockExecuteSavedStatementTemplate.mockReturnValueOnce(
      new Promise<QueryExecuteResponse>((resolve) => { resolveFirst = resolve; }),
    );
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(
      screen.getByText(/Run executes the saved template\. Editing the SQL exits template mode\./i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /close template session/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(1);
    });

    // Editor is disabled while executing; drive the same onChange path the
    // SQL editor uses so requestId rotation still drops the in-flight result.
    const editor = screen.getByRole("textbox", { name: /statement/i });
    fireEvent.change(editor, {
      target: { value: `${(editor as HTMLTextAreaElement).value} WHERE 1 = 1` },
    });

    expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("min_id value")).not.toBeInTheDocument();

    resolveFirst(buildExecuteResponse({ rows: [[1, "stale-after-sql-edit"]], rowCount: 1 }));
    await waitFor(() => {
      expect(screen.queryByText("stale-after-sql-edit")).not.toBeInTheDocument();
    });

    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
    expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(1);
  });

  it("clears template values on worksheet switch; returning keeps the session with empty values", async () => {
    // WHY: departing worksheet values must die on switch so a shared device
    // cannot recover prior template input by flipping tabs. The loaded
    // template session may remain, but entered values must stay empty.
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByLabelText("status value")).toHaveValue("paid");
    expect(screen.getByLabelText("min_id value")).toHaveValue(5);

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));
    expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Worksheet 1/ }));
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(screen.getByLabelText("status value")).toHaveValue("");
    expect(screen.getByLabelText("min_id value")).toHaveValue(null);
  });

  it("closing a non-last worksheet destroys its template session", async () => {
    // WHY: "template close" means closing the worksheet — the close path must
    // destroy session state so the loaded template cannot reappear.
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Worksheet 2/ })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("tab", { name: /Worksheet 1/ }));
    await user.click(screen.getByRole("button", { name: /Close Worksheet 1/i }));
    const confirm = await screen.findByRole("alertdialog");
    await user.click(within(confirm).getByRole("button", { name: /^Close worksheet$/i }));

    await waitFor(() => {
      expect(screen.queryByRole("tab", { name: /Worksheet 1/ })).not.toBeInTheDocument();
    });
    expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("min_id value")).not.toBeInTheDocument();
  });

  it("renders template-mode field errors in zh-CN", async () => {
    // The backend re-reads the latest template; a declaration added after the
    // form rendered surfaces a per-field "missing" error.
    mockExecuteSavedStatementTemplate.mockRejectedValueOnce(
      new QueryExecuteError(400, "validation_failed", "template parameter validation failed", {
        status: "missing",
      }),
    );
    const user = userEvent.setup();
    renderReady(buildReadyTarget(), zhMessages, "zh-CN");
    await user.click(screen.getByRole("tab", { name: /已保存脚本/i }));
    await user.click(await screen.findByRole("button", { name: /加载 param template/i }));
    await user.click(screen.getByRole("tab", { name: /^工作表$/i }));
    await user.type(screen.getByLabelText("status 参数值"), "paid");
    await user.type(screen.getByLabelText("min_id 参数值"), "5");
    await user.click(screen.getByRole("button", { name: /^执行$/i }));

    await waitFor(() => {
      expect(screen.getByText("此字段为必填项")).toBeInTheDocument();
    });
  });

  it("formatting that changes SQL exits template mode and clears values", async () => {
    // WHY: a successful format rewrite is a real SQL edit and must exit
    // template mode the same way a manual edit does.
    const formatSpy = vi.spyOn(querySqlFormat, "formatQueryStatement").mockReturnValue({
      ok: true,
      formatted: "SELECT 1 AS formatted",
    });
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(screen.getByLabelText("status value")).toHaveValue("paid");

    await user.click(screen.getByRole("button", { name: /format/i }));

    await waitFor(() => {
      expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    });
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("SELECT 1 AS formatted");
    formatSpy.mockRestore();
  });

  it("target switch creates a clean non-template worksheet and cannot restore old values", async () => {
    // WHY: target switch must activate a fresh worksheet; prior template values
    // live only in the departing worksheet memory and must not resurface.
    const secondTarget = buildReadyTarget({
      resourceId: 31,
      displayName: "Remote MySQL",
      connectionContext: {
        engine: "mysql",
        host: "10.0.0.1",
        port: 3306,
        environment: "Production",
        owner: "Platform",
        clusterName: "",
      },
    });
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget(), secondTarget],
      pageInfo: pageInfoFor([buildReadyTarget(), secondTarget]),
    });
    mockListSavedStatements.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget(), secondTarget]}
          pageInfo={pageInfoFor([buildReadyTarget(), secondTarget])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    // Restore the template list for the original target load path.
    mockListSavedStatements.mockResolvedValue({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Param template",
        statement: "SELECT * FROM orders WHERE status = :status AND id > :min_id",
        database: "",
        schema: "",
        scope: "personal" as const,
        parameters: [
          { name: "status", type: "string" as const },
          { name: "min_id", type: "integer" as const },
        ],
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });

    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(screen.getByLabelText("status value")).toHaveValue("paid");

    await user.click(screen.getByRole("button", { name: /^open connections$/i }));
    const dialog = screen.getByRole("dialog", { name: /connections/i });
    await user.click(within(dialog).getByRole("button", { name: "Remote MySQL" }));

    await waitFor(() => {
      expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    });
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("min_id value")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();

    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
    expect(mockExecuteSavedStatementTemplate).not.toHaveBeenCalled();

    // Target switch creates Worksheet 2; return to the departing Worksheet 1
    // sheet tab (not the section "Worksheet" content tab).
    await user.click(screen.getByRole("tab", { name: /Worksheet 1/ }));
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(screen.getByLabelText("status value")).toHaveValue("");
    expect(screen.getByLabelText("min_id value")).toHaveValue(null);
  });

  describe("Phase 38X-4: Schema Metadata Identity isolation", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      mockListQueryExecutions.mockResolvedValue(emptyHistory());
      mockGetQueryTargets.mockResolvedValue({
        items: [buildReadyTarget()],
        pageInfo: pageInfoFor([buildReadyTarget()]),
      });
    });

    const dbList = (defaultDatabase: string | null, names: string[]) => ({
      targetResourceId: 30,
      defaultDatabase,
      items: names.map((name) => ({ name, isDefault: name === defaultDatabase })),
      pageInfo: { page: 1, pageSize: 100, totalItems: names.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    const objects = (database: string) => ({
      targetResourceId: 30,
      database,
      items: [{ database, name: "orders", kind: "table" as const }],
      pageInfo: { page: 1, pageSize: 500, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });

    it("issues exactly one database-list request to supply default and completion", async () => {
      mockGetSchemaDatabases.mockResolvedValue(dbList("appdb", ["appdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      renderReady();
      // The applied default drives an object fetch for that database.
      await waitFor(() => {
        expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "appdb" }));
      });
      // Default selection and database completions come from a single request.
      expect(mockGetSchemaDatabases).toHaveBeenCalledTimes(1);
    });

    it("does not auto-select a database on null default and object completion waits", async () => {
      mockGetSchemaDatabases.mockResolvedValue(dbList(null, ["appdb", "otherdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      renderReady();
      await waitFor(() => {
        expect(mockGetSchemaDatabases).toHaveBeenCalledTimes(1);
      });
      // Without an explicit selection the object load waits for a database.
      expect(mockGetSchemaObjects).not.toHaveBeenCalled();
    });

    it("shows a non-blocking retryable warning and keeps Run available on metadata failure", async () => {
      const user = userEvent.setup();
      mockGetSchemaDatabases.mockRejectedValueOnce(new Error("boom"));
      renderReady();
      await waitFor(() => {
        expect(screen.getByTestId("metadata-warning")).toBeInTheDocument();
      });
      expect(screen.getByRole("alert")).toHaveTextContent("Schema metadata is unavailable");
      // Editor and Run stay usable with keyword-only completion.
      expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
      mockGetSchemaDatabases.mockResolvedValue(dbList("appdb", ["appdb"]));
      await user.click(screen.getByRole("button", { name: /retry metadata/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("metadata-warning")).not.toBeInTheDocument();
      });
    });

    it("Retry reloads databases and objects together for the current identity", async () => {
      const user = userEvent.setup();
      mockGetSchemaDatabases.mockResolvedValue(dbList("appdb", ["appdb"]));
      mockGetSchemaObjects.mockRejectedValueOnce(new Error("boom"));
      renderReady();
      await waitFor(() => {
        expect(screen.getByTestId("metadata-warning")).toBeInTheDocument();
      });
      const dbCalls = mockGetSchemaDatabases.mock.calls.length;
      const objectCalls = mockGetSchemaObjects.mock.calls.length;
      await user.click(screen.getByRole("button", { name: /retry metadata/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("metadata-warning")).not.toBeInTheDocument();
      });
      expect(mockGetSchemaDatabases.mock.calls.length).toBeGreaterThan(dbCalls);
      expect(mockGetSchemaObjects.mock.calls.length).toBeGreaterThan(objectCalls);
    });

    it("rejects a stale database-list response after a target change", async () => {
      const secondTarget = buildReadyTarget({
        resourceId: 31,
        displayName: "Remote MySQL",
        connectionContext: { engine: "mysql", host: "10.0.0.1", port: 3306, environment: "Production", owner: "Platform", clusterName: "" },
      });
      mockGetQueryTargets.mockResolvedValue({
        items: [buildReadyTarget(), secondTarget],
        pageInfo: pageInfoFor([buildReadyTarget(), secondTarget]),
      });
      let resolveStale!: (value: unknown) => void;
      mockGetSchemaDatabases
        .mockReturnValueOnce(
          new Promise<unknown>((resolve) => { resolveStale = resolve; }) as ReturnType<typeof getSchemaDatabases>,
        )
        .mockResolvedValue(dbList(null, ["remotedb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      const user = userEvent.setup();
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <QueryWorkbench
            targets={[buildReadyTarget(), secondTarget]}
            pageInfo={pageInfoFor([buildReadyTarget(), secondTarget])}
            initialFilters={EMPTY_FILTERS}
          />
        </NextIntlClientProvider>,
      );
      // Switch target so the first target's in-flight db-list is stale.
      await user.click(screen.getByRole("button", { name: /^open connections$/i }));
      const dialog = screen.getByRole("dialog", { name: /connections/i });
      await user.click(within(dialog).getByRole("button", { name: "Remote MySQL" }));
      await waitFor(() => {
        expect(mockGetSchemaDatabases).toHaveBeenCalledTimes(2);
      });
      mockGetSchemaObjects.mockClear();
      resolveStale(dbList("staleDb", ["staleDb"]));
      // Flush the resolution deterministically (no wall-clock sleep) so the
      // stale callback runs and is rejected before we assert.
      await act(async () => {
        await Promise.resolve();
      });
      // The stale response must not trigger any object fetch for a prior identity.
      expect(mockGetSchemaObjects).not.toHaveBeenCalled();
    });

    it("shares metadata across same-identity worksheets without duplicate requests", async () => {
      const user = userEvent.setup();
      mockGetSchemaDatabases.mockResolvedValue(dbList("appdb", ["appdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      renderReady();
      await waitFor(() => {
        expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "appdb" }));
      });
      const dbCalls = mockGetSchemaDatabases.mock.calls.length;
      const objectCalls = mockGetSchemaObjects.mock.calls.length;
      await user.click(screen.getByRole("button", { name: /add worksheet/i }));
      await waitFor(() => {
        expect(screen.getByRole("tab", { name: /Worksheet 2/ })).toHaveAttribute("aria-selected", "true");
      });
      // The sibling worksheet reuses the loaded metadata: no duplicate request.
      expect(mockGetSchemaDatabases.mock.calls.length).toBe(dbCalls);
      expect(mockGetSchemaObjects.mock.calls.length).toBe(objectCalls);
    });

    it("truncates a long MySQL database label onto one line with the full name in the tooltip", async () => {
      const database = "order_archive_2026_" + "x".repeat(40);
      mockGetSchemaDatabases.mockResolvedValue(dbList(database, [database]));
      mockGetSchemaObjects.mockResolvedValue(objects(database));
      renderReady();
      const label = await within(await screen.findByTestId("mysql-context-bar")).findByTitle(
        enMessages.queryWorkbench.schema.mysqlDatabase.replace("{database}", database),
      );
      expect(label).toHaveClass("min-w-0", "max-w-full", "truncate");
      expect(label).not.toHaveClass("break-all");
    });

    it("database switch reuses the database list and reloads objects for the new database", async () => {
      const user = userEvent.setup();
      mockGetSchemaDatabases.mockResolvedValue(dbList(null, ["appdb", "otherdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      renderReady();
      await waitFor(() => {
        expect(mockGetSchemaDatabases).toHaveBeenCalledTimes(1);
      });
      // Select a different database via the quick navigator (its own fetch is
      // separate and lazy).
      fireEvent.keyDown(window, { key: "p", metaKey: true });
      const dialog = await screen.findByRole("dialog", { name: /quick navigator/i });
      await user.click(await within(dialog).findByRole("button", { name: "otherdb" }));
      // Isolate: after the switch the shell reuses the loaded database list and
      // reloads only this identity's objects.
      mockGetSchemaDatabases.mockClear();
      await waitFor(() => {
        expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "otherdb" }));
      });
      expect(mockGetSchemaDatabases).not.toHaveBeenCalled();
    });

    it("reuses a target-scoped database list when a database is selected mid-flight", async () => {
      const user = userEvent.setup();
      // The shell's database-list request stays pending (deferred) while the
      // user selects a database. The database list is target-scoped, so the
      // claim must survive the database-only re-run without being re-issued.
      let resolveDbList!: (value: unknown) => void;
      mockGetSchemaDatabases
        .mockReturnValueOnce(
          new Promise<unknown>((resolve) => { resolveDbList = resolve; }) as ReturnType<typeof getSchemaDatabases>,
        )
        .mockResolvedValue(dbList(null, ["otherdb", "appdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("otherdb"));
      renderReady();

      // The shell (pageSize=100) issued its one database-list request.
      const shellDbListCalls = () =>
        mockGetSchemaDatabases.mock.calls.filter(([, params]) => params?.pageSize === 100).length;
      expect(shellDbListCalls()).toBe(1);

      // Select a database through the quick navigator while that request is
      // still in flight (the navigator's own fetch uses pageSize=50).
      fireEvent.keyDown(window, { key: "p", metaKey: true });
      const dialog = await screen.findByRole("dialog", { name: /quick navigator/i });
      await user.click(await within(dialog).findByRole("button", { name: "otherdb" }));
      await waitFor(() => {
        expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "otherdb" }));
      });
      // The identity switch loaded the selected database's objects without a
      // second database-list request for the same target.
      expect(shellDbListCalls()).toBe(1);

      // The in-flight database-list response still lands for the target (it is
      // target-scoped) instead of being dropped by the database-only re-run,
      // and it must not trigger a duplicate request once settled.
      resolveDbList(dbList(null, ["otherdb", "appdb"]));
      await act(async () => {
        await Promise.resolve();
      });
      expect(shellDbListCalls()).toBe(1);
    });
  });
});

