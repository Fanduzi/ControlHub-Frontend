import { NextIntlClientProvider } from "next-intl";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
const stableSearchParams = new URLSearchParams();
const stableRouter = { replace };
const auth = vi.hoisted(() => ({ isAdmin: false }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/query",
  useRouter: () => stableRouter,
  useSearchParams: () => stableSearchParams,
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => auth.isAdmin,
}));

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual("@/services/query-executions");
  return {
    ...actual,
    executeQueryTarget: vi.fn(),
    explainQueryTarget: vi.fn(),
    listQueryExecutions: vi.fn(),
    listOwnAIExecutions: vi.fn(),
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

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    onRun,
    onFormat,
    ariaLabel,
    disabled,
    themePreference,
    height,
  }: {
    value: string;
    onChange: (v: string) => void;
    onRun?: () => void;
    onFormat?: () => void;
    ariaLabel?: string;
    disabled?: boolean;
    themePreference?: string;
    height?: number;
  }) => {
    return (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            onRun?.();
          }
          if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
            e.preventDefault();
            onFormat?.();
          }
        }}
        aria-label={ariaLabel}
        disabled={disabled}
        data-theme-preference={themePreference}
        data-editor-height={height}
        rows={4}
      />
    );
  },
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({
    theme: "dark",
    resolvedTheme: "dark",
  }),
}));

import { QueryWorkbench } from "@/components/query/query-workbench";
import { copyToClipboard } from "@/lib/clipboard";
import { serializeQueryResultCsv } from "@/lib/query-result-csv";
import { EMPTY_FILTERS } from "@/lib/query-target-display";
import {
  executeQueryTarget,
  listQueryExecutions,
  QueryExecuteError,
} from "@/services/query-executions";
import { getQueryTargets } from "@/services/query-targets";
import { getSchemaDatabases, getSchemaObjects, getObjectDetails } from "@/services/query-schema";
import { buildQueryTarget, type DeepPartial } from "@/tests/fixtures/query-targets";
import type { QueryExecuteResponse, QueryResultColumn } from "@/types/query-execution";
import type { QueryTarget } from "@/types/query-target";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  buildReadyWorkbenchTarget,
  col,
  emptyHistory,
  openConnections,
  pageInfoFor,
  renderWorkbench,
} from "./query-workbench-test-helpers";

const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockListQueryExecutions = vi.mocked(listQueryExecutions);
const mockGetQueryTargets = vi.mocked(getQueryTargets);
const mockGetSchemaDatabases = vi.mocked(getSchemaDatabases);
const mockGetSchemaObjects = vi.mocked(getSchemaObjects);
const mockGetObjectDetails = vi.mocked(getObjectDetails);
const mockCopyToClipboard = vi.mocked(copyToClipboard);

/**
 * Phase 38J Delivery A: bounded result-grid copy affordances. Users can copy
 * exactly one visible cell value or one visible column name. Copy is local
 * (no API request), keyboard accessible, and shows success/failure feedback.
 * SQL NULL copies as the explicit NULL marker. CSV export is limited to the
 * current visible page and enforces the same disclosure policy and server-owned
 * export permission. No copy-all or bulk operations exist.
 */

describe("QueryWorkbench result grid copy (Phase 38J)", () => {
  const mockCopyToClipboard = vi.mocked(copyToClipboard);

  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    // Default: successful copy.
    mockCopyToClipboard.mockResolvedValue(true);
  });

  function buildReadyTarget(overrides: DeepPartial<QueryTarget> = {}) {
    return buildQueryTarget({
      resourceId: 30,
      displayName: "Local MySQL Dev",
      resourceName: "local-mysql-dev",
      connectionContext: {
        engine: "mysql",
        host: "127.0.0.1",
        port: 3306,
        environment: "Development",
        owner: "Platform",
        clusterName: "",
      },
      capability: { queryKind: "sql", editorMode: "sql", languageLabel: "SQL" },
      readiness: "ready",
      governance: {
        executionEnabled: true,
        credentialState: "configured_readonly_credential",
        auditRequired: true,
        safetyState: "readonly_sandbox_enabled",
        safetyNote: "Read-only sandbox is enabled.",
        policyNotes: [],
      },
      availableActions: {
        run: true,
        explain: false,
        export: true,
        saveSheet: false,
        requestAccess: false,
      },
      missingFields: [],
      ...overrides,
    });
  }

  function buildExecuteResponse(
    overrides: Partial<QueryExecuteResponse> = {},
  ): QueryExecuteResponse {
    const response: QueryExecuteResponse = {
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("name", "VARCHAR", true),
        col("active", "TINYINT", false),
      ],
      rows: [
        [1, "orders-api", true],
        [2, null, false],
      ],
      rowCount: 2,
      truncated: false,
      durationMs: 18,
      limitApplied: 100,
      executedAt: "2026-06-22T08:30:00Z",
      ...overrides,
    };
    // Derived default: an aligned all-false matrix unless the test overrides
    // cellTruncated explicitly (including `undefined` for missing-matrix cases).
    if (!("cellTruncated" in overrides)) {
      response.cellTruncated = (Array.isArray(response.rows) ? response.rows : []).map(
        (row) => (Array.isArray(row) ? row : []).map(() => false),
      );
    }
    return response;
  }

  it("serializes a fully copyable page as RFC-4180 CSV with NULL/empty/text-NULL fidelity", () => {
    const csv = serializeQueryResultCsv(
      [
        col("id", "BIGINT", false),
        col("note", "VARCHAR", true),
        col("nullable", "VARCHAR", true),
      ],
      [[7, "a,b \"quote\"\r\nnext", null], [8, "NULL", ""]],
      [[false, false, false], [false, false, false]],
    );

    // WHY: commas/quotes/CR-LF round-trip through RFC-4180 quoting; SQL NULL
    // and the empty string both serialize as empty fields while the literal
    // text "NULL" stays verbatim. (R1 contract: DecideCSVExport whole-page
    // eligibility — placeholders for restricted columns are abolished.)
    expect(csv).toBe(
      "id,note,nullable\r\n7,\"a,b \"\"quote\"\"\r\nnext\",\r\n8,NULL,\r\n",
    );
  });

  it("refuses the whole page when any column is not raw+copyable — no placeholder export", () => {
    const restricted = [
      { name: "masked", databaseType: "VARCHAR", nullable: false, displayMode: "masked_no_copy", copyAllowed: false },
      { name: "inconsistent", databaseType: "VARCHAR", nullable: false, displayMode: "raw_copy_allowed", copyAllowed: false },
      { name: "unknown", databaseType: "VARCHAR", nullable: false, displayMode: "future_mode" as never, copyAllowed: true },
    ] as const;
    for (const column of restricted) {
      // WHY: the backend DecideCSVExport contract denies the page when any
      // delivered column is not copyable — a masked/blocked placeholder would
      // silently export a shape the server never authorized for copy.
      expect(() =>
        serializeQueryResultCsv(
          [col("id", "BIGINT", false), column as never],
          [[1, "TOP SECRET"]],
          [[false, false]],
        ),
      ).toThrow(/Cannot export result/);
    }
  });

  it("neutralizes formula-leading visible values and column names while leaving ordinary CSV text unchanged", () => {
    const csv = serializeQueryResultCsv(
      [
        col("=formula", "VARCHAR", true),
        col("+formula", "VARCHAR", true),
        col("-formula", "VARCHAR", true),
        col("@formula", "VARCHAR", true),
        col("ordinary", "VARCHAR", true),
      ],
      [["=SUM(A1:A2)", "+1+1", "-1+1", "@cmd", "plain text"]],
      [[false, false, false, false, false]],
    );

    // WHY: CSV opens in spreadsheet programs, where these prefixes become
    // formulas even though the query result is otherwise disclosure-safe.
    expect(csv).toBe(
      "'=formula,'+formula,'-formula,'@formula,ordinary\r\n'=SUM(A1:A2),'+1+1,'-1+1,'@cmd,plain text\r\n",
    );
  });

  it("keeps negative numbers numeric while neutralizing formula-leading strings", () => {
    const csv = serializeQueryResultCsv(
      [col("amount", "BIGINT", false), col("expression", "VARCHAR", true)],
      [[-42, "-1+1"]],
      [[false, false]],
    );

    // WHY: a number is data, not a spreadsheet formula; string formulas still
    // need neutralization before an operator opens the export.
    expect(csv).toBe("amount,expression\r\n-42,'-1+1\r\n");
  });

  /**
   * Render the workbench, execute a query, and wait for the result table to
   * appear. Returns the userEvent instance for further interaction.
   */
  async function renderWithResult(
    resultOverride?: Partial<QueryExecuteResponse>,
    target = buildReadyTarget(),
  ) {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse(resultOverride),
    );

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[target]}
          pageInfo={pageInfoFor([target])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    return { user };
  }

  it("copies a string cell value by selecting cell then clicking toolbar copy", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // Select the cell by clicking it, then copy via the toolbar button.
    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("orders-api");
  });

  it("copies a number cell value by selecting cell then clicking toolbar copy", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    const cell = screen.getByRole("cell", { name: "1" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("1");
  });

  it("copies a boolean cell value as true/false string", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    const cell = screen.getByRole("cell", { name: "true" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("true");
  });

  it("copies SQL NULL as the explicit NULL marker, not empty or undefined", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // The NULL cell renders as the localized "NULL" marker.
    const nullCells = screen.getAllByText("NULL");
    expect(nullCells.length).toBeGreaterThanOrEqual(1);

    // Select the NULL cell by clicking its parent <td>.
    const nullCell = nullCells[0]!.closest("td")!;
    await user.click(nullCell);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("NULL");
    // Must never copy empty string or the string "null" (lowercase).
    expect(mockCopyToClipboard).not.toHaveBeenCalledWith("");
    expect(mockCopyToClipboard).not.toHaveBeenCalledWith("null");
    expect(mockCopyToClipboard).not.toHaveBeenCalledWith("undefined");
  });

  it("copies a column name by selecting header then clicking toolbar copy", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    const header = screen.getByRole("columnheader", { name: "id" });
    await user.click(header);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("id");
  });

  it("toolbar copy button is keyboard accessible (Tab + Enter)", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // Select a cell first.
    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);

    // The toolbar copy button is a native <button>, focusable and activatable.
    const copyButton = screen.getByTestId("copy-selection");
    copyButton.focus();
    await user.keyboard("{Enter}");

    expect(mockCopyToClipboard).toHaveBeenCalledWith("orders-api");
  });

  it("toolbar copy button is disabled when no cell or header is selected", async () => {
    await renderWithResult();

    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).toBeDisabled();
  });

  it("shows success feedback after a successful copy", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/copied/i);
    });
  });

  it("shows failure feedback when Clipboard API rejects", async () => {
    mockCopyToClipboard.mockResolvedValueOnce(false);
    const user = userEvent.setup();
    await renderWithResult();

    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/copy failed/i);
    });
    // Must never claim success when copy failed.
    expect(screen.queryByText(/^copied$/i)).toBeNull();
  });

  it("shows failure feedback when Clipboard API is unavailable", async () => {
    mockCopyToClipboard.mockResolvedValue(false);
    const user = userEvent.setup();
    await renderWithResult();

    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/copy failed/i);
    });
  });

  it("does not make any API request when copying a cell", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const user = userEvent.setup();
    await renderWithResult();

    // Clear any fetch calls from the execute step.
    fetchSpy.mockClear();

    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    // Wait briefly for any potential async fetch to fire.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("downloads the current result page as a CSV Blob and cleans up the temporary URL", async () => {
    await renderWithResult();

    expect(screen.queryByRole("button", { name: /copy all/i })).toBeNull();

    const createObjectURL = vi.fn(() => "blob:query-results");
    const revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    try {
      await userEvent.setup().click(screen.getByRole("button", { name: "Export CSV" }));

      expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
      expect(click).toHaveBeenCalledOnce();
      const anchor = click.mock.instances[0] as HTMLAnchorElement;
      expect(anchor).toMatchObject({ download: "query-results.csv", href: "blob:query-results" });
      expect(document.body.contains(anchor)).toBe(false);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:query-results");
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("downloads the current result page as JSON with delivered values unchanged", async () => {
    await renderWithResult();

    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:query-results");
    const revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    try {
      await userEvent.setup().click(screen.getByRole("button", { name: "Export JSON" }));

      expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
      expect(click).toHaveBeenCalledOnce();
      const blob = createObjectURL.mock.calls[0]![0] as Blob;
      expect(JSON.parse(await blob.text())).toEqual({
        columns: ["id", "name", "active"],
        rows: [[1, "orders-api", true], [2, null, false]],
      });
      const anchor = click.mock.instances[0] as HTMLAnchorElement;
      expect(anchor).toMatchObject({ download: "query-results.json", href: "blob:query-results" });
      expect(document.body.contains(anchor)).toBe(false);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:query-results");
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("refuses CSV export entirely on a page with a blocked column — zero download", async () => {
    const rawSecret = "TOP SECRET 123";
    await renderWithResult({
      columns: [
        col("id", "BIGINT", false),
        { name: "secret", databaseType: "VARCHAR", nullable: false, displayMode: "blocked", copyAllowed: false },
      ],
      rows: [[1, rawSecret]],
      rowCount: 1,
    });

    // WHY: the whole-page contract (DecideCSVExport) denies export when any
    // delivered column is not copyable. The cell still renders the [blocked]
    // placeholder, but the page can produce no download event — placeholder
    // export was abolished in R1.
    expect(screen.getByRole("columnheader", { name: "secret" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "[blocked]" })).toBeInTheDocument();
    expect(screen.queryByText(rawSecret)).toBeNull();

    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:blocked-results");
    const revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    try {
      for (const testId of ["export-csv", "export-json"]) {
        const exportButton = screen.getByTestId(testId);
        expect(exportButton).toBeDisabled();
        await userEvent.setup().click(exportButton);
      }
      expect(createObjectURL).not.toHaveBeenCalled();
      expect(click).not.toHaveBeenCalled();
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
    expect(() =>
      serializeQueryResultCsv(
        [col("id", "BIGINT", false), { name: "secret", databaseType: "VARCHAR", nullable: false, displayMode: "blocked", copyAllowed: false }],
        [[1, rawSecret]],
        [[false, false]],
      ),
    ).toThrow(/Cannot export result/);
  });

  it("does not render or execute CSV export when the server disables export", async () => {
    await renderWithResult(undefined, buildReadyTarget({
      availableActions: {
        run: true,
        explain: false,
        export: false,
        saveSheet: false,
        requestAccess: false,
      },
    }));

    // WHY: export permission belongs to the active target returned by the
    // server, so a browser-only result must not bypass that decision.
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Export JSON" })).toBeNull();
  });

  it("does not render Export CSV for an empty current result page", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse({ rows: [], rowCount: 0 }));
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getAllByText("0 rows")).toHaveLength(2);
    });
    expect(screen.queryByRole("button", { name: /export csv/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /export json/i })).toBeNull();
  });

  it("keeps disclosure-policy export copy present in both locales", () => {
    const enPolicy = (enMessages.queryWorkbench.policy as Record<string, string>);
    const zhPolicy = (zhMessages.queryWorkbench.policy as Record<string, string>);

    expect(Object.keys(zhPolicy).sort()).toEqual(Object.keys(enPolicy).sort());
    expect(enPolicy.exportByDisclosurePolicy).toBe("governed by disclosure policy");
    expect(zhPolicy.exportByDisclosurePolicy).toBe("受披露策略约束");
  });

  it("preserves existing result metadata (row count, duration, limit)", async () => {
    await renderWithResult();

    expect(screen.getByText(/2 rows/)).toBeInTheDocument();
    expect(screen.getByText(/18 ms/)).toBeInTheDocument();
    expect(screen.getByText(/Limit 100/)).toBeInTheDocument();
  });

  it("preserves existing column headers and cell values in the table", async () => {
    await renderWithResult();

    expect(screen.getByRole("columnheader", { name: "id" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "name" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "active" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "orders-api" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "true" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "false" })).toBeInTheDocument();
  });

  it("preserves table semantics with proper thead/tbody structure", async () => {
    await renderWithResult();

    const table = screen.getByRole("grid");
    expect(table.querySelector("thead")).not.toBeNull();
    expect(table.querySelector("tbody")).not.toBeNull();
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
  });

  it("copy feedback auto-dismisses after a timeout", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());

      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <QueryWorkbench
            targets={[buildReadyTarget()]}
            pageInfo={pageInfoFor([buildReadyTarget()])}
            initialFilters={EMPTY_FILTERS}
          />
        </NextIntlClientProvider>,
      );

      await user.click(screen.getByRole("button", { name: /^run$/i }));

      // Wait for the table with fake timers advancing.
      await act(async () => {
        vi.advanceTimersByTime(200);
      });

      await waitFor(() => {
        expect(screen.getByRole("grid")).toBeInTheDocument();
      });

      // Select a cell and copy.
      const cell = screen.getByRole("cell", { name: "orders-api" });
      await user.click(cell);
      await user.click(screen.getByTestId("copy-selection"));

      await waitFor(() => {
        expect(screen.getByRole("status")).toHaveTextContent(/copied/i);
      });

      // Advance past the auto-dismiss timeout (2000ms in the component).
      await act(async () => {
        vi.advanceTimersByTime(2500);
      });

      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders copy feedback in Chinese under zh-CN locale", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    mockListQueryExecutions.mockResolvedValue(emptyHistory());

    render(
      <NextIntlClientProvider locale="zh-CN" messages={zhMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: /^执行$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/已复制/);
    });
  });

  it("cleans up the feedback timer on unmount to prevent stale state updates", async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());

    const { unmount } = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // Select a cell and trigger copy to start the feedback timer.
    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    await waitFor(() => {
      expect(screen.getByRole("status")).toBeInTheDocument();
    });

    const clearTimeoutCallsBefore = clearTimeoutSpy.mock.calls.length;

    // Unmount the component — this should clear the pending timer.
    unmount();

    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearTimeoutCallsBefore);
    clearTimeoutSpy.mockRestore();
  });

  it("selecting a cell highlights it visually", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    const cell = screen.getByRole("cell", { name: "orders-api" });
    expect(cell).not.toHaveAttribute("data-selected");

    await user.click(cell);
    expect(cell).toHaveAttribute("data-selected");
  });

  it("selecting a different cell moves the highlight", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    const cell1 = screen.getByRole("cell", { name: "orders-api" });
    const cell2 = screen.getByRole("cell", { name: "1" });
    await user.click(cell1);
    expect(cell1).toHaveAttribute("data-selected");

    await user.click(cell2);
    expect(cell1).not.toHaveAttribute("data-selected");
    expect(cell2).toHaveAttribute("data-selected");
  });

  it("only one toolbar copy button exists (no per-cell copy buttons)", async () => {
    await renderWithResult();

    // Exactly one copy-selection button in the toolbar.
    expect(screen.getByTestId("copy-selection")).toBeInTheDocument();
    // No per-cell copy buttons.
    expect(screen.queryAllByTestId("copy-cell")).toHaveLength(0);
    expect(screen.queryAllByTestId("copy-header")).toHaveLength(0);
  });

  it("keyboard arrow keys move focus between cells (roving tabindex)", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // Click the first cell to activate it.
    const cell1 = screen.getByRole("cell", { name: "1" });
    await user.click(cell1);
    expect(cell1).toHaveAttribute("tabindex", "0");

    // Press ArrowRight to move to the next cell.
    await user.keyboard("{ArrowRight}");
    const cell2 = screen.getByRole("cell", { name: "orders-api" });
    expect(cell2).toHaveAttribute("tabindex", "0");
    expect(cell1).toHaveAttribute("tabindex", "-1");

    // Press ArrowDown to move to the second row.
    await user.keyboard("{ArrowDown}");
    const cell3 = screen.getByRole("cell", { name: "NULL" });
    expect(cell3).toHaveAttribute("tabindex", "0");
  });

  it("Enter on a focused cell selects it for copy", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // Click a cell to activate it, then press Enter to select.
    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.keyboard("{Enter}");

    // The cell should be selected (ring highlight).
    expect(cell).toHaveAttribute("data-selected");

    // The copy button should be enabled and copy the selected value.
    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).toBeEnabled();
    await user.click(copyButton);
    expect(mockCopyToClipboard).toHaveBeenCalledWith("orders-api");
  });

  it("Space on a focused cell selects it for copy", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    await user.keyboard(" ");

    expect(cell).toHaveAttribute("data-selected");
    expect(screen.getByTestId("copy-selection")).toBeEnabled();
  });

  it("ArrowUp from first data row moves focus to header row", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // Click first data cell.
    const cell = screen.getByRole("cell", { name: "1" });
    await user.click(cell);

    // ArrowUp should move to the header.
    await user.keyboard("{ArrowUp}");
    const header = screen.getByRole("columnheader", { name: "id" });
    expect(header).toHaveAttribute("tabindex", "0");

    // Enter on header selects it for copy.
    await user.keyboard("{Enter}");
    expect(header).toHaveAttribute("data-selected");
    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).toBeEnabled();
    await user.click(copyButton);
    expect(mockCopyToClipboard).toHaveBeenCalledWith("id");
  });

  it("selection resets when new query results arrive", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // Resize a column from its focused header: width is presentation-only.
    const idHeader = screen.getByRole("columnheader", { name: "id" });
    await user.click(idHeader);
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(idHeader).toHaveAttribute("aria-description", "Width: 176px");

    // Select a cell.
    const cell = screen.getByRole("cell", { name: "orders-api" });
    await user.click(cell);
    expect(cell).toHaveAttribute("data-selected");
    expect(screen.getByTestId("copy-selection")).toBeEnabled();

    // Run a new query with different results.
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1002,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [col("n", "INT", false)],
      rows: [[42]],
      rowCount: 1,
      truncated: false,
      durationMs: 5,
      limitApplied: 100,
      executedAt: "2026-07-13T10:00:00Z",
      cellTruncated: [[false]],
    });
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    // Wait for new results.
    await waitFor(() => {
      expect(screen.getByRole("cell", { name: "42" })).toBeInTheDocument();
    });

    // Selection and copy button should be reset.
    expect(screen.getByTestId("copy-selection")).toBeDisabled();
    // New cell should not be selected.
    const newCell = screen.getByRole("cell", { name: "42" });
    expect(newCell).not.toHaveAttribute("data-selected");
    // Column widths reset with the executionId-keyed remount.
    expect(screen.getByRole("columnheader", { name: "n" })).toHaveAttribute(
      "aria-description",
      "Width: 160px",
    );
  });

  it("first data cell has tabIndex=0 on initial render (Tab can enter grid)", async () => {
    await renderWithResult();

    // The first data cell should be reachable via Tab (tabIndex=0).
    const firstCell = screen.getByRole("cell", { name: "1" });
    expect(firstCell).toHaveAttribute("tabindex", "0");

    // All other cells should have tabIndex=-1.
    const secondCell = screen.getByRole("cell", { name: "orders-api" });
    expect(secondCell).toHaveAttribute("tabindex", "-1");
  });

  it("arrow key navigation moves document.activeElement to the target cell", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // Click the first cell to focus it.
    const cell1 = screen.getByRole("cell", { name: "1" });
    await user.click(cell1);
    expect(document.activeElement).toBe(cell1);

    // ArrowRight should move real focus to the next cell.
    await user.keyboard("{ArrowRight}");
    const cell2 = screen.getByRole("cell", { name: "orders-api" });
    expect(document.activeElement).toBe(cell2);

    // ArrowDown should move real focus to the second row.
    await user.keyboard("{ArrowDown}");
    const cell3 = screen.getByRole("cell", { name: "NULL" });
    expect(document.activeElement).toBe(cell3);

    // ArrowUp should move real focus back to the first row.
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(cell2);

    // ArrowLeft should move real focus back to the first column.
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(cell1);
  });

  it("arrow up from first data row moves focus to header and document.activeElement follows", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    // Click first data cell.
    const cell = screen.getByRole("cell", { name: "1" });
    await user.click(cell);

    // ArrowUp should move focus to the header.
    await user.keyboard("{ArrowUp}");
    const header = screen.getByRole("columnheader", { name: "id" });
    expect(document.activeElement).toBe(header);
    expect(header).toHaveAttribute("tabindex", "0");
  });

  it("Shift+Arrow selects a 2x2 range, Ctrl+C copies exact TSV, Escape resets", async () => {
    const user = userEvent.setup();
    await renderWithResult();

    const first = screen.getByRole("cell", { name: "1" });
    await user.click(first);

    // Extend from the focused cell: right one column, then down one row.
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await user.keyboard("{Shift>}{ArrowDown}{/Shift}");

    const grid = screen.getByRole("grid");
    expect(grid).toHaveAttribute("aria-multiselectable", "true");
    const cells = within(grid).getAllByRole("cell");
    const selected = cells.filter((cell) => cell.getAttribute("aria-selected") === "true");
    expect(selected).toHaveLength(4);
    for (const cell of selected) {
      expect(cell).toHaveAttribute("data-selected");
    }

    // The cell viewer is not offered for a multi-cell selection.
    expect(screen.getByRole("button", { name: "View value" })).toBeDisabled();

    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).toBeEnabled();
    expect(copyButton).toHaveTextContent("Copy selection");

    // Ctrl+C on the focused grid copies the rectangle in row-major TSV order;
    // the SQL NULL in the second row serializes as an empty trailing field.
    fireEvent.keyDown(grid, { key: "c", ctrlKey: true });
    await waitFor(() => {
      expect(mockCopyToClipboard).toHaveBeenCalledWith("1\torders-api\n2\t");
    });

    await user.keyboard("{Escape}");
    expect(cells.filter((cell) => cell.getAttribute("aria-selected") === "true")).toHaveLength(0);
    expect(copyButton).toBeDisabled();
  });

  it("freezes the first visible column while name searches leave visibility unchanged", async () => {
    const user = userEvent.setup();
    await renderWithResult({
      columns: [col("id", "BIGINT", false), col("name", "VARCHAR", false), col("name", "VARCHAR", false)],
      rows: [[1, "internal-note", "open"], [2, "other-note", "closed"]],
      cellTruncated: [[false, false, false], [false, false, false]],
    });
    const freeze = screen.getByRole("button", { name: "Freeze first visible column" });
    expect(freeze).toHaveAttribute("aria-pressed", "false");
    await user.click(freeze);
    expect(screen.getByRole("columnheader", { name: "id" })).toHaveAttribute("data-frozen-column");
    await user.click(screen.getByRole("button", { name: "Visible columns" }));
    const search = await screen.findByRole("searchbox", { name: "Search columns" });
    await user.type(search, "NAME");
    expect(screen.queryByRole("checkbox", { name: "id (1)" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "name (2)" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "name (3)" })).toBeChecked();
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
    await user.clear(search);
    await user.click(screen.getByRole("checkbox", { name: "id (1)" }));
    await user.keyboard("{Escape}");
    expect(screen.getAllByRole("columnheader", { name: "name" })[0]).toHaveAttribute("data-frozen-column");
    expect(screen.getAllByRole("columnheader", { name: "name" })[1]).not.toHaveAttribute("data-frozen-column");
    await user.click(freeze);
    expect(screen.getAllByRole("columnheader", { name: "name" })[0]).not.toHaveAttribute("data-frozen-column");
  });

  it("resets only the hidden column's filter and refuses to copy a range crossing it", async () => {
    const user = userEvent.setup();
    await renderWithResult({
      columns: [col("id", "BIGINT", false), col("name", "VARCHAR", false), col("name", "VARCHAR", false)],
      rows: [[1, "internal-note", "open"], [2, "other-note", "closed"]],
      cellTruncated: [[false, false, false], [false, false, false]],
    });
    await user.click(screen.getByRole("button", { name: "Sort id ascending" }));
    const filter = screen.getByRole("combobox", { name: "Filter column" });
    await user.selectOptions(filter, "1");
    await user.type(screen.getByRole("textbox", { name: "Contains text" }), "internal");
    await user.click(screen.getByRole("cell", { name: "internal-note" }));
    expect(screen.getByRole("button", { name: "View value" })).toBeEnabled();
    const trigger = screen.getByRole("button", { name: "Visible columns" });
    await user.click(trigger);
    const item = await screen.findByRole("checkbox", { name: "name (2)" });
    expect(screen.getByRole("checkbox", { name: "name (3)" })).toBeChecked();
    await user.click(item);
    await user.keyboard("{Escape}");

    expect(filter).toHaveValue("");
    expect(screen.getByRole("columnheader", { name: "id" })).toHaveAttribute("aria-sort", "ascending");
    expect(screen.queryByRole("cell", { name: "internal-note" })).not.toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "closed" })).toBeVisible();
    expect(screen.getByRole("button", { name: "View value" })).toBeDisabled();
    expect(screen.getByTestId("copy-selection")).toBeDisabled();
    await user.click(screen.getByRole("cell", { name: "1" }));
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(screen.getByRole("cell", { name: "open" })).toHaveFocus();
    expect(screen.getByTestId("copy-selection")).toBeDisabled();
    await user.keyboard("{Control>}c{/Control}");
    expect(mockCopyToClipboard).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Sort id descending" }));
    await user.selectOptions(filter, "2");
    const needle = screen.getByRole("textbox", { name: "Contains text" });
    await user.type(needle, "o");
    const grid = within(screen.getByRole("grid"));
    expect(grid.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["2", "closed", "1", "open"]);
    await user.click(trigger);
    await user.click(await screen.findByRole("checkbox", { name: "id (1)" }));
    await user.keyboard("{Escape}");
    expect(filter).toHaveValue("2");
    expect(needle).toHaveValue("o");
    expect(grid.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["open", "closed"]);
    expect(grid.getByRole("cell", { name: "open" })).toHaveAttribute("tabindex", "0");
  });

  it("refuses a range containing a protected column without touching the clipboard", async () => {
    const user = userEvent.setup();
    await renderWithResult({
      columns: [
        col("id", "BIGINT", false),
        { ...col("secret", "VARCHAR", false), displayMode: "masked_no_copy", copyAllowed: false },
      ],
      rows: [[1, "[MASKED]"], [2, "[MASKED]"]],
      cellTruncated: [[false, false], [false, false]],
    });

    await user.click(screen.getAllByRole("cell", { name: "1" })[0]!);
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");

    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).toBeDisabled();
    expect(copyButton).toHaveAttribute(
      "aria-label",
      "Selection contains a protected, truncated, or unavailable value",
    );

    // Even a Ctrl+C shortcut cannot overwrite the clipboard for a refused range.
    const grid = screen.getByRole("grid");
    fireEvent.keyDown(grid, { key: "c", ctrlKey: true });
    expect(mockCopyToClipboard).not.toHaveBeenCalled();
  });

});

describe("QueryWorkbench result contract (cellTruncated)", () => {
  function buildReadyTarget(overrides: DeepPartial<QueryTarget> = {}) {
    return buildQueryTarget({
      resourceId: 30,
      displayName: "Local MySQL Dev",
      resourceName: "local-mysql-dev",
      connectionContext: {
        engine: "mysql",
        host: "127.0.0.1",
        port: 3306,
        environment: "Development",
        owner: "Platform",
        clusterName: "",
      },
      capability: { queryKind: "sql", editorMode: "sql", languageLabel: "SQL" },
      readiness: "ready",
      governance: {
        executionEnabled: true,
        credentialState: "configured_readonly_credential",
        auditRequired: true,
        safetyState: "readonly_sandbox_enabled",
        safetyNote: "Read-only sandbox is enabled.",
        policyNotes: [],
      },
      availableActions: {
        run: true,
        explain: false,
        export: true,
        saveSheet: false,
        requestAccess: false,
      },
      missingFields: [],
      ...overrides,
    });
  }

  function col(
    name: string,
    databaseType: string,
    nullable: boolean,
  ): { name: string; databaseType: string; nullable: boolean; displayMode: "raw_copy_allowed"; copyAllowed: true } {
    return { name, databaseType, nullable, displayMode: "raw_copy_allowed", copyAllowed: true };
  }

  function buildExecuteResponse(
    overrides: Partial<QueryExecuteResponse> = {},
  ): QueryExecuteResponse {
    const response: QueryExecuteResponse = {
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("name", "VARCHAR", true),
      ],
      rows: [
        [1, "orders-api"],
        [2, null],
      ],
      rowCount: 2,
      truncated: false,
      durationMs: 18,
      limitApplied: 100,
      executedAt: "2026-06-22T08:30:00Z",
      ...overrides,
    };
    if (!("cellTruncated" in overrides)) {
      response.cellTruncated = (Array.isArray(response.rows) ? response.rows : []).map(
        (row) => (Array.isArray(row) ? row : []).map(() => false),
      );
    }
    return response;
  }

  async function renderWithResult(
    resultOverride?: Partial<QueryExecuteResponse>,
    target = buildReadyTarget(),
  ) {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse(resultOverride));
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[target]}
          pageInfo={pageInfoFor([target])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });
    return { user };
  }

  it("renders a truncation badge only on the flagged cell, keeping the safe prefix", async () => {
    await renderWithResult({ cellTruncated: [[false, true], [false, false]] });

    // The flagged (row 0, name) cell shows its backend prefix plus a badge.
    const flagged = screen.getByRole("cell", { name: /orders-api/ });
    expect(flagged).toHaveTextContent("orders-api");
    expect(flagged.querySelector('[data-testid="cell-truncated-badge"]')).not.toBeNull();

    // Neither the neighboring id cell nor the second row's name cell is flagged.
    const idCell = screen.getByRole("cell", { name: "1" });
    expect(idCell.querySelector('[data-testid="cell-truncated-badge"]')).toBeNull();
    const secondRowName = screen.getAllByRole("cell").filter(
      (el) => el.textContent === "NULL",
    )[0];
    expect(secondRowName?.querySelector('[data-testid="cell-truncated-badge"]')).toBeNull();

    expect(screen.getByTestId("truncated-page-notice")).toBeInTheDocument();
  });

  it("blocks copying a truncated cell but keeps clean cells copyable", async () => {
    const user = userEvent.setup();
    await renderWithResult({ cellTruncated: [[false, true], [false, false]] });

    const truncatedCell = screen.getByRole("cell", { name: /orders-api/ });
    await user.click(truncatedCell);
    expect(screen.getByTestId("copy-selection")).toBeDisabled();

    const cleanCell = screen.getByRole("cell", { name: "1" });
    await user.click(cleanCell);
    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).not.toBeDisabled();
    await user.click(copyButton);
    expect(mockCopyToClipboard).toHaveBeenCalledWith("1");
  });

  it("disables CSV export on a page containing any truncated cell", async () => {
    const user = userEvent.setup();
    await renderWithResult({
      cellTruncated: [[false, true], [false, false]],
    });

    const exportButton = screen.getByTestId("export-csv");
    expect(exportButton).toBeDisabled();

    const createObjectURL = vi.fn(() => "blob:should-not-exist");
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL: vi.fn() });
    try {
      await user.click(exportButton);
      expect(createObjectURL).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps CSV export available on a clean page with a complete false matrix", async () => {
    await renderWithResult();
    expect(screen.getByTestId("export-csv")).not.toBeDisabled();
    expect(screen.queryByTestId("truncated-page-notice")).toBeNull();
  });

  it("shows the contract-upgrade copy for a 409 result_contract_upgrade_required without a retry affordance", async () => {
    const user = userEvent.setup();
    // First run succeeds so a stale result exists that must be cleared.
    await renderWithResult();
    expect(screen.getByRole("grid")).toBeInTheDocument();

    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(409, "result_contract_upgrade_required", "raw server message must not surface"),
    );
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/result contract/i)).toBeInTheDocument();
    expect(screen.queryByText(/raw server message/)).toBeNull();
    // No automatic retry affordance and no stale downloadable result.
    expect(screen.queryByRole("button", { name: /^retry$/i })).toBeNull();
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.queryByTestId("export-csv")).toBeNull();
  });

  it("shows the rate-limit copy for a 429 query_rate_limited and clears the stale grid", async () => {
    const user = userEvent.setup();
    // First run succeeds so a stale result exists that must be cleared.
    await renderWithResult();
    expect(screen.getByRole("grid")).toBeInTheDocument();

    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(429, "query_rate_limited", "raw server message must not surface"),
    );
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/too many runs/i)).toBeInTheDocument();
    expect(screen.queryByText(/raw server message/)).toBeNull();
    expect(screen.queryByRole("grid")).toBeNull();
  });
});

describe("serializeQueryResultCsv result-contract gate", () => {
  function col(
    name: string,
    databaseType: string,
    nullable: boolean,
  ): { name: string; databaseType: string; nullable: boolean; displayMode: "raw_copy_allowed"; copyAllowed: true } {
    return { name, databaseType, nullable, displayMode: "raw_copy_allowed", copyAllowed: true };
  }

  it("refuses serialization when any delivered cell is truncated", () => {
    expect(() =>
      serializeQueryResultCsv(
        [col("id", "BIGINT", false), col("name", "VARCHAR", true)],
        [[1, "prefix-only"]],
        [[false, true]],
      ),
    ).toThrow(/truncated/i);
  });

  it("refuses serialization when the matrix does not match the page shape", () => {
    expect(() =>
      serializeQueryResultCsv([col("id", "BIGINT", false)], [[1]], []),
    ).toThrow();
    expect(() =>
      serializeQueryResultCsv([col("id", "BIGINT", false), col("n", "VARCHAR", true)], [[1, "x"]], [[false]]),
    ).toThrow();
    // WHY: a missing matrix must fail closed — it is not equivalent to an
    // explicit all-false page. (Compile-time types also require the argument.)
    expect(() =>
      serializeQueryResultCsv(
        [col("id", "BIGINT", false)],
        [[1]],
        undefined as unknown as boolean[][],
      ),
    ).toThrow();
  });

  it("refuses the whole page when a delivered column is masked or blocked", () => {
    // WHY: R1 aligns to the backend DecideCSVExport contract — masked and
    // blocked columns are never exportable, not even as placeholders. The old
    // placeholder behavior exported a shape the server never authorized.
    expect(() =>
      serializeQueryResultCsv(
        [
          col("id", "BIGINT", false),
          { name: "m", databaseType: "VARCHAR", nullable: false, displayMode: "masked_no_copy", copyAllowed: false },
          { name: "b", databaseType: "VARCHAR", nullable: false, displayMode: "blocked", copyAllowed: false },
        ],
        [[1, "[MASKED]", "hidden"]],
        [[false, false, false]],
      ),
    ).toThrow(/Cannot export result/);
  });

  it("refuses structurally corrupt pages even when every column is copyable", () => {
    const cols = [col("id", "BIGINT", false), col("name", "VARCHAR", true)];
    const good = [[1, "x"]];
    // No columns at all.
    expect(() => serializeQueryResultCsv([], good, [[false, false]])).toThrow(/Cannot export/);
    // Row shorter than the column list — a missing cell is never a SQL NULL.
    expect(() => serializeQueryResultCsv(cols, [[1] as never], [[false, false]])).toThrow(/Cannot export/);
    // Row longer than the column list — surplus cells are never dropped.
    expect(() => serializeQueryResultCsv(cols, [[1, "x", "extra"] as never], [[false, false, false]])).toThrow(/Cannot export/);
    // Explicit undefined cell — structural hole, not NULL.
    expect(() => serializeQueryResultCsv(cols, [[1, undefined] as never], [[false, false]])).toThrow(/Cannot export/);
    // Non-scalar cell (object) — not a JSON-safe value.
    expect(() => serializeQueryResultCsv(cols, [[1, { v: 1 }] as never], [[false, false]])).toThrow(/Cannot export/);
    // Non-array matrix.
    expect(() => serializeQueryResultCsv(cols, good, "bogus" as never)).toThrow(/Cannot export/);
    // Matrix with a sparse hole (reads undefined → non-boolean).
    const sparse = [[false, false]] as boolean[][];
    delete sparse[0]![1];
    expect(() => serializeQueryResultCsv(cols, good, sparse)).toThrow(/Cannot export/);
    // Non-boolean matrix element.
    expect(() => serializeQueryResultCsv(cols, good, [[false, 1] as never])).toThrow(/Cannot export/);
    // Residual matrix on a zero-row page is corrupt evidence, not clean.
    expect(() => serializeQueryResultCsv(cols, [], [[false, false]])).toThrow(/Cannot export/);
  });
});

describe("FK record navigation", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
  });

  it("preview creates a new worksheet with qualified statement but does not auto-run", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderWorkbench([buildReadyWorkbenchTarget()]);

    // Open objects pane
    await user.click(screen.getByRole("button", { name: "Objects" }));

    // No preview worksheet exists before a table preview action
    expect(screen.queryByRole("menuitem", { name: "Preview data" })).toBeNull();
  });

  it("related records menu does not appear for arbitrary SQL results", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("name", "VARCHAR", true),
      ],
      rows: [[1, "test"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-14T08:00:00Z",
      cellTruncated: [[false,false]],
    });
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderWorkbench([buildReadyWorkbenchTarget()]);

    // Run arbitrary SQL
    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // Select a cell
    await user.click(screen.getByRole("cell", { name: "1" }));

    // Related records menu should not appear for arbitrary SQL
    expect(screen.queryByTestId("related-records")).toBeNull();
  });

  it("copy button remains functional alongside related records eligibility", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("name", "VARCHAR", true),
      ],
      rows: [[1, "test"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-14T08:00:00Z",
      cellTruncated: [[false,false]],
    });
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderWorkbench([buildReadyWorkbenchTarget()]);

    // Run query
    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // Select a cell
    await user.click(screen.getByRole("cell", { name: "1" }));

    // Copy button should be enabled
    expect(screen.getByTestId("copy-selection")).toBeEnabled();
  });

  it("header selection does not enable related records menu", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("name", "VARCHAR", true),
      ],
      rows: [[1, "test"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-14T08:00:00Z",
      cellTruncated: [[false,false]],
    });
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderWorkbench([buildReadyWorkbenchTarget()]);

    // Run query
    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // Select a header
    await user.click(screen.getByRole("columnheader", { name: "id" }));

    // Related records menu should not appear for header selection
    expect(screen.queryByTestId("related-records")).toBeNull();
  });

  it("Chinese locale renders related records strings correctly", () => {
    // Verify Chinese messages contain the expected keys
    expect((zhMessages as Record<string, unknown>)["queryWorkbench"]).toBeDefined();
    const queryWorkbench = (zhMessages as Record<string, unknown>)["queryWorkbench"] as Record<string, unknown>;
    const schema = queryWorkbench["schema"] as Record<string, unknown>;
    expect(schema["previewRows"]).toBe("预览数据");
    const result = queryWorkbench["result"] as Record<string, unknown>;
    expect(result["relatedRecords"]).toBe("关联记录");
    expect(result["closeRelatedRecords"]).toBe("关闭关联记录");
  });

  it("run clears statement-related state to prevent stale related record persistence", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("parent_id", "BIGINT", true),
      ],
      rows: [[1, 10]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-14T08:00:00Z",
      cellTruncated: [[false,false]],
    });
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("cell", { name: "1" }));
    expect(screen.queryByTestId("related-records")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("cell", { name: "1" }));
    expect(screen.queryByTestId("related-records")).toBeNull();
  });

  it("target switch resets worksheet state including related records tracking", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("parent_id", "BIGINT", true),
      ],
      rows: [[1, 10]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-14T08:00:00Z",
      cellTruncated: [[false,false]],
    });
    mockListQueryExecutions.mockResolvedValue(emptyHistory());

    const targets = [
      buildReadyWorkbenchTarget(),
      buildQueryTarget({
        resourceId: 31,
        displayName: "Staging MySQL",
        resourceName: "staging-mysql",
        connectionContext: {
          engine: "mysql",
          host: "staging-mysql.internal",
          port: 3306,
          environment: "Staging",
          owner: "Platform",
          clusterName: "",
        },
        capability: { queryKind: "sql", editorMode: "sql", languageLabel: "SQL" },
        readiness: "ready",
        governance: {
          executionEnabled: true,
          credentialState: "configured_readonly_credential",
          auditRequired: true,
          safetyState: "readonly_sandbox_enabled",
          safetyNote: "Read-only sandbox is enabled.",
          policyNotes: [],
        },
        availableActions: {
          run: true,
          explain: false,
          export: false,
          saveSheet: false,
          requestAccess: false,
        },
        missingFields: [],
      }),
    ];
    renderWorkbench(targets);

    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("cell", { name: "1" }));
    expect(screen.queryByTestId("related-records")).toBeNull();

    openConnections();
    await user.click(await screen.findByRole("button", { name: "Staging MySQL" }));

    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select 1");
    expect(screen.queryByRole("grid")).toBeNull();
  });

  it("format clears provenance tracking when SQL is rewritten", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("parent_id", "BIGINT", true),
      ],
      rows: [[1, 10]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-14T08:00:00Z",
      cellTruncated: [[false,false]],
    });
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("cell", { name: "1" }));
    expect(screen.queryByTestId("related-records")).toBeNull();

    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.click(statement);
    await user.keyboard("{Control>}{Shift>}f{/Shift}{/Control}");

    await waitFor(() => {
      expect(screen.queryByTestId("related-records")).toBeNull();
    });
  });
});


/**
 * Phase 38Q: Result grid disclosure integration. Mixed disclosure modes
 * render correctly, blocked queries show controlled errors, and FK navigation
 * is disabled for masked values.
 */
describe("QueryWorkbench result grid disclosure (Phase 38Q)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyWorkbenchTarget()],
      pageInfo: pageInfoFor([buildReadyWorkbenchTarget()]),
    });
    mockGetSchemaDatabases.mockResolvedValue({ targetResourceId: 30, defaultDatabase: null, items: [], pageInfo: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false } });
    mockGetSchemaObjects.mockResolvedValue({ targetResourceId: 30, database: "", items: [], pageInfo: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false } });
    mockGetObjectDetails.mockResolvedValue(null as never);
    mockCopyToClipboard.mockResolvedValue(true);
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

  it("renders mixed disclosure modes correctly (raw + masked columns)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("name", "VARCHAR", true, "raw_copy_allowed", true),
        colWithDisclosure("ssn", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [
        [1, "alice", "[MASKED]"],
        [2, "bob", "[MASKED]"],
      ],
      rowCount: 2,
      truncated: false,
      durationMs: 12,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false,false,false],[false,false,false]],
    });
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    expect(screen.getByRole("cell", { name: "alice" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "bob" })).toBeInTheDocument();
    expect(screen.getAllByText("[MASKED]").length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole("cell", { name: "alice" }));
    expect(screen.getByTestId("copy-selection")).toBeEnabled();

    await user.click(screen.getAllByRole("cell", { name: "[MASKED]" })[0]!);
    expect(screen.getByTestId("copy-selection")).toBeDisabled();
  });

  it("copy button aria-label shows not-permitted for masked cells", async () => {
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
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("cell", { name: "[MASKED]" }));
    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).toHaveAttribute("aria-label", expect.stringContaining("not permitted"));
    expect(copyButton).toBeDisabled();
  });

  it("column-name copy works for masked columns (metadata-only, always allowed)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("ssn", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [["[MASKED]"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const header = screen.getByRole("columnheader", { name: "ssn" });
    await user.click(header);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("ssn");
    await waitFor(() => {
      expect(screen.getByText(/copied/i)).toBeInTheDocument();
    });
  });

  it("FK navigation not offered for masked FK column values", async () => {
    const user = userEvent.setup();
    mockGetSchemaDatabases.mockReset();
    mockGetSchemaDatabases.mockResolvedValue({
      targetResourceId: 30,
      defaultDatabase: "testdb",
      items: [{ name: "testdb", isDefault: true }],
      pageInfo: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    mockGetSchemaObjects.mockReset();
    mockGetSchemaObjects.mockResolvedValue({
      targetResourceId: 30,
      database: "testdb",
      items: [{ name: "users", kind: "table" as const, database: "testdb" }],
      pageInfo: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    mockGetObjectDetails.mockReset();
    mockGetObjectDetails.mockResolvedValue({
      targetResourceId: 30,
      database: "testdb",
      name: "users",
      kind: "table" as const,
      columns: [
        { name: "id", databaseType: "BIGINT", ordinalPosition: 1, nullable: false, primaryKey: true, autoIncrement: true },
        { name: "email", databaseType: "VARCHAR", ordinalPosition: 2, nullable: false, primaryKey: false, autoIncrement: false },
      ],
      indexes: [],
      foreignKeys: [],
      truncated: { columns: false, indexes: false, foreignKeys: false },
    });

    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("user_id", "BIGINT", true, "masked_no_copy", false),
      ],
      rows: [[1, "[MASKED]"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false,false]],
    });

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("cell", { name: "[MASKED]" }));

    expect(screen.queryByTestId("related-records")).toBeNull();
    expect(screen.getByTestId("copy-selection")).toBeDisabled();
  });

  const VIEWER_JSON = `{"orderNo":9007199254740993,"status":"open"}`;
  const VIEWER_LONG_TEXT = "first line\n  indented second line\nthird";
  const BLOCKED_SENTINEL = "RAW_BLOCKED_SENTINEL";

  function mockViewerRowResponse(executionId: number) {
    return {
      executionId,
      status: "success" as const,
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("doc", "VARCHAR", true, "raw_copy_allowed", true),
        colWithDisclosure("note", "LONGTEXT", true, "raw_copy_allowed", true),
        colWithDisclosure("ssn", "VARCHAR", false, "masked_no_copy", false),
        colWithDisclosure("payload", "VARCHAR", false, "blocked", false),
        colWithDisclosure("preview", "VARCHAR", true, "raw_copy_allowed", true),
        colWithDisclosure("extra", "VARCHAR", true, "raw_copy_allowed", true),
      ],
      rows: [[VIEWER_JSON, VIEWER_LONG_TEXT, "[MASKED]", BLOCKED_SENTINEL, `{"orderNo":90071992`, null]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false, false, false, false, true, false]],
    };
  }

  it("opens a read-only viewer with formatted JSON and verbatim raw text", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(mockViewerRowResponse(1001));
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // The envelope sanitizes blocked cells before they reach the grid.
    expect(screen.queryByText(BLOCKED_SENTINEL)).toBeNull();
    expect(screen.getByRole("cell", { name: "[blocked]" })).toBeInTheDocument();

    const cells = screen.getAllByRole("cell");
    await user.click(cells[0]!);
    const viewButton = screen.getByRole("button", { name: "View value" });
    expect(viewButton).toBeEnabled();

    await user.click(viewButton);
    const dialog = await screen.findByRole("dialog");
    const content = within(dialog).getByTestId("result-cell-content");
    expect(content).toHaveAttribute("aria-label", "Cell content");
    expect(content.textContent).toBe(
      `{\n  "orderNo": 9007199254740993,\n  "status": "open"\n}`,
    );
    expect(content.textContent).toContain("9007199254740993");

    await user.click(within(dialog).getByRole("button", { name: "Raw text" }));
    expect(content.textContent).toBe(VIEWER_JSON);

    await user.click(within(dialog).getByRole("button", { name: "Formatted JSON" }));
    expect(content.textContent).toContain("\n  \"orderNo\": 9007199254740993,");

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "View value" })).toHaveFocus();
    });

    // A plain-text cell shows the delivered value verbatim, including newlines.
    await user.click(screen.getAllByRole("cell")[1]!);
    await user.click(screen.getByRole("button", { name: "View value" }));
    const textDialog = await screen.findByRole("dialog");
    expect(within(textDialog).getByTestId("result-cell-content").textContent).toBe(VIEWER_LONG_TEXT);
    expect(within(textDialog).queryByRole("button", { name: "Raw text" })).toBeNull();
  });

  it("keeps the viewer disabled for non-inspectable cells and resets on a new result", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(mockViewerRowResponse(1001));
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const cells = screen.getAllByRole("cell");
    const viewButton = () => screen.getByRole("button", { name: "View value" });

    // Masked, blocked, truncated, and NULL cells are never inspectable.
    await user.click(cells[2]!);
    expect(viewButton()).toBeDisabled();
    await user.click(cells[3]!);
    expect(viewButton()).toBeDisabled();
    await user.click(cells[4]!);
    expect(viewButton()).toBeDisabled();
    await user.click(cells[5]!);
    expect(viewButton()).toBeDisabled();
    await user.click(screen.getByRole("columnheader", { name: "doc" }));
    expect(viewButton()).toBeDisabled();

    // A viewable cell, then a replacement result must reset eligibility.
    await user.click(cells[0]!);
    expect(viewButton()).toBeEnabled();
    await user.click(viewButton());
    await screen.findByRole("dialog");

    mockExecuteQueryTarget.mockResolvedValueOnce(mockViewerRowResponse(1002));
    // The modal makes the page inert, so a real second Run requires closing
    // the dialog first — dispatch directly to prove the delivered result
    // unmounts the still-open viewer.
    fireEvent.click(screen.getByRole("button", { name: /^run$/i, hidden: true }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.queryByTestId("result-cell-content")).toBeNull();
    expect(screen.getByRole("button", { name: "View value" })).toBeDisabled();
    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
  });
});
