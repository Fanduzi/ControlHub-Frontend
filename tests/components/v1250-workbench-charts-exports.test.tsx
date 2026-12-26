import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockCreateDataExport,
  mockGetQueryTargets,
  mockExecuteQueryTarget,
  mockListQueryExecutions,
  mockRouterPush,
} = vi.hoisted(() => ({
  mockCreateDataExport: vi.fn(),
  mockGetQueryTargets: vi.fn(),
  mockExecuteQueryTarget: vi.fn(),
  mockListQueryExecutions: vi.fn(),
  mockRouterPush: vi.fn(),
}));

vi.mock("@/services/data-exports", () => ({
  createDataExport: (...args: unknown[]) => mockCreateDataExport(...args),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => mockGetQueryTargets(...args),
}));

vi.mock("@/services/query-executions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/query-executions")>();
  return {
    ...actual,
    executeQueryTarget: (...args: unknown[]) => mockExecuteQueryTarget(...args),
    listQueryExecutions: (...args: unknown[]) => mockListQueryExecutions(...args),
  };
});

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({
    version: 1,
    activeWorksheetId: null,
    worksheets: [],
  }),
  putQueryWorkspace: vi.fn().mockResolvedValue({
    version: 2,
    activeWorksheetId: null,
    worksheets: [],
  }),
}));

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: mockRouterPush, replace: vi.fn() }),
  usePathname: () => "/query",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", theme: "light", setTheme: vi.fn() }),
}));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (v: string) => void;
    ariaLabel: string;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { PENDING_APPROVALS_QUERY_KEY } from "@/components/providers/pending-approvals-provider";
import { CreateDataExportDialog } from "@/components/query/data-exports/create-data-export-dialog";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { ResultTable } from "@/components/query/result-table/result-table";
import { SchemaCatalog } from "@/lib/schema-catalog";
import en from "@/messages/en.json";
import type { DataExportTicket } from "@/types/data-export";
import type { QueryResultColumn } from "@/types/query-execution";
import type { QueryTarget } from "@/types/query-target";

function col(
  name: string,
  databaseType: string,
  displayMode: QueryResultColumn["displayMode"] = "raw_copy_allowed",
  copyAllowed = displayMode === "raw_copy_allowed",
): QueryResultColumn {
  return { name, databaseType, nullable: true, displayMode, copyAllowed };
}

function makeTarget(overrides: Partial<QueryTarget> = {}): QueryTarget {
  return {
    resourceId: 10,
    resourceName: "orders-mysql",
    displayName: "Orders MySQL",
    resourceType: "database_instance",
    connectionContext: {
      environment: "Staging",
      owner: "DBA",
      engine: "mysql",
      host: "127.0.0.1",
      port: 3306,
      database: "orders",
    },
    capability: {
      queryKind: "sql",
      editorMode: "sql",
      languageLabel: "SQL",
    },
    readiness: "ready",
    missingFields: [],
    governance: {
      executionEnabled: true,
      credentialState: "configured_readonly_credential",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "Read-only sandbox",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: false,
      export: true,
      saveSheet: false,
      requestAccess: false,
    },
    schemaPreview: [],
    ...overrides,
  };
}

function makeTicket(overrides: Partial<DataExportTicket> = {}): DataExportTicket {
  return {
    id: 777,
    targetResourceId: 10,
    targetDisplayName: "Orders MySQL",
    targetEnvironment: "Staging",
    targetTier: "staging",
    engine: "mysql",
    databaseName: "orders",
    statement: "SELECT region, revenue FROM sales",
    statementSha256: "abc",
    statementPreview: "SELECT region, revenue FROM sales",
    specSha256: "def",
    format: "xlsx",
    maxRows: 5000,
    maskingMode: "redact_masked",
    ttlHours: 24,
    maxDownloads: 1,
    reason: "Quarterly executive spreadsheet",
    status: "pending_approval",
    projectedColumns: ["region", "revenue"],
    maskedColumns: [],
    requesterUserId: 1,
    rowCount: 0,
    truncated: false,
    artifactBytes: 0,
    downloadCount: 0,
    canApprove: false,
    canCancel: true,
    canRevoke: false,
    canDownload: false,
    requiresStepUpTotp: false,
    version: 1,
    createdAt: "2026-12-26T00:00:00Z",
    updatedAt: "2026-12-26T00:00:00Z",
    ...overrides,
  };
}

function renderWithIntl(ui: React.ReactElement, queryClient?: QueryClient) {
  const qc =
    queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={en}>
        <OperatorSessionProvider
          initialIdentity={{
            userId: 1,
            email: "dev@controlhub.local",
            displayName: "Dev",
            role: "editor",
          }}
        >
          {ui}
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.25.0 Workbench Result Chart & Governed .xlsx In-Workbench Exports", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockListQueryExecutions.mockResolvedValue({ items: [], nextCursor: null });
    mockGetQueryTargets.mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("supports Table | Transposed | Chart switcher, toggle-back compat, chart types, keyboard readout, and masked exclusion", async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <ResultTable
        columns={[
          col("region", "VARCHAR"),
          col("revenue", "DECIMAL"),
          col("orders", "UInt64"),
          col("secret_email", "VARCHAR", "masked_no_copy", false),
        ]}
        rows={[
          ["us-east", "1250.5", "42", "[MASKED]"],
          ["eu-west", "890.0", "31", "[MASKED]"],
          ["ap-south", null, "18", "[MASKED]"],
        ]}
        cellTruncated={[
          [false, false, false, false],
          [false, false, false, false],
          [false, false, false, false],
        ]}
        exportEnabled={false}
        pageViewEnabled
      />,
    );

    const tableBtn = screen.getByTestId("toggle-table-view");
    const transposeBtn = screen.getByTestId("toggle-transpose-view");
    const chartBtn = screen.getByTestId("toggle-chart-view");
    const freezeBtn = screen.getByRole("button", { name: "Freeze first visible column" });

    expect(tableBtn).toHaveAttribute("aria-pressed", "true");
    expect(transposeBtn).toHaveAttribute("aria-pressed", "false");
    expect(chartBtn).toHaveAttribute("aria-pressed", "false");
    expect(freezeBtn).toBeEnabled();

    // Backward compat: clicking Transposed enters transposed mode, disables freeze,
    // and clicking Transposed a second time toggles right back to Table!
    await user.click(transposeBtn);
    expect(transposeBtn).toHaveAttribute("aria-pressed", "true");
    expect(freezeBtn).toBeDisabled();
    expect(screen.getByTestId("result-transposed-grid")).toBeInTheDocument();

    await user.click(transposeBtn);
    expect(tableBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("result-transposed-grid")).toBeNull();
    expect(freezeBtn).toBeEnabled();

    // Switch to Chart view (lazy-loaded ResultChartView)
    await user.click(chartBtn);
    expect(chartBtn).toHaveAttribute("aria-pressed", "true");
    expect(freezeBtn).toBeDisabled();

    const chart = await screen.findByTestId("result-chart-view");
    expect(within(chart).getByTestId("result-chart-masked-excluded-badge")).toHaveTextContent(
      "1 masked/protected column(s) excluded from chart",
    );

    // Keyboard navigation on SVG hit target triggers role="status" readout
    const firstBucket = chart.querySelector<SVGElement>('[data-bucket-index="0"]')!;
    fireEvent.focus(firstBucket);
    expect(within(chart).getByTestId("result-chart-readout")).toHaveTextContent("us-east");
    fireEvent.keyDown(firstBucket, { key: "ArrowRight" });
    expect(within(chart).getByTestId("result-chart-readout")).toHaveTextContent("eu-west");
    fireEvent.keyDown(firstBucket, { key: "Escape" });
    expect(within(chart).queryByTestId("result-chart-readout")).toBeNull();

    // Switch chart types: line, area, pie
    await user.click(within(chart).getByTestId("result-chart-type-line"));
    expect(within(chart).getByTestId("result-chart-type-line")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(chart).getByTestId("result-chart-type-area"));
    expect(within(chart).getByTestId("result-chart-type-area")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(chart).getByTestId("result-chart-type-pie"));
    expect(within(chart).getByTestId("result-chart-pie-slice-0")).toBeInTheDocument();

    // Accessible sr-only data table exists and NEVER leaks masked column header
    const srTable = within(chart).getByTestId("result-chart-sr-table");
    expect(srTable.textContent).not.toContain("secret_email");

    // Clicking Table returns to grid
    await user.click(tableBtn);
    expect(screen.queryByTestId("result-chart-view")).toBeNull();
    expect(screen.getByRole("grid")).toBeInTheDocument();
  });

  it("omits all three view mode buttons when pageViewEnabled is false", () => {
    renderWithIntl(
      <ResultTable
        columns={[col("id", "INT"), col("name", "VARCHAR")]}
        rows={[[1, "a"]]}
        cellTruncated={[[false, false]]}
        exportEnabled={false}
        pageViewEnabled={false}
      />,
    );

    expect(screen.queryByTestId("toggle-table-view")).toBeNull();
    expect(screen.queryByTestId("toggle-transpose-view")).toBeNull();
    expect(screen.queryByTestId("toggle-chart-view")).toBeNull();
  });

  it("supports Excel (.xlsx) format selection in both non-PG and PG CreateDataExportDialog", async () => {
    const user = userEvent.setup();
    const mysqlTarget = makeTarget({ resourceId: 10 });
    const pgTarget = makeTarget({
      resourceId: 20,
      resourceName: "analytics-pg",
      displayName: "Analytics PG",
      connectionContext: {
        environment: "Staging",
        owner: "DBA",
        engine: "postgresql",
        host: "127.0.0.1",
        port: 5432,
      },
      connections: [
        {
          database: "analytics",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "non_prod_only",
        },
      ],
    });
    const onCreated = vi.fn();
    mockCreateDataExport.mockResolvedValue(makeTicket({ format: "xlsx" }));

    // 1. Non-PG target (#data-export-format)
    const { unmount } = renderWithIntl(
      <CreateDataExportDialog
        open
        onOpenChange={() => {}}
        targets={[mysqlTarget, pgTarget]}
        initialDraft={{
          targetResourceId: 10,
          databaseName: "orders",
          statement: "SELECT id, amount FROM orders",
        }}
        onCreated={onCreated}
      />,
    );

    const nonPgFormatTrigger = document.getElementById("data-export-format")!;
    await user.click(nonPgFormatTrigger);
    await user.click(await screen.findByText(/Excel \(\.xlsx/i));
    await user.type(
      screen.getByLabelText("Business justification"),
      "Monthly finance reconciliation",
    );
    await user.click(screen.getByTestId("submit-data-export"));

    await waitFor(() =>
      expect(mockCreateDataExport).toHaveBeenCalledWith(
        expect.objectContaining({
          targetResourceId: 10,
          databaseName: "orders",
          format: "xlsx",
        }),
      ),
    );
    unmount();

    // 2. PostgreSQL target (#data-export-format-pg)
    mockCreateDataExport.mockClear();
    renderWithIntl(
      <CreateDataExportDialog
        open
        onOpenChange={() => {}}
        targets={[mysqlTarget, pgTarget]}
        initialDraft={{
          targetResourceId: 20,
          databaseName: "analytics",
          schemaName: "public",
          statement: "SELECT id, total FROM invoices",
        }}
        onCreated={onCreated}
      />,
    );

    const pgFormatTrigger = document.getElementById("data-export-format-pg")!;
    await user.click(pgFormatTrigger);
    await user.click(await screen.findByText(/Excel \(\.xlsx/i));
    await user.type(
      screen.getByLabelText("Business justification"),
      "Quarterly PG invoice workbook",
    );
    await user.click(screen.getByTestId("submit-data-export"));

    await waitFor(() =>
      expect(mockCreateDataExport).toHaveBeenCalledWith(
        expect.objectContaining({
          targetResourceId: 20,
          databaseName: "analytics",
          schemaName: "public",
          format: "xlsx",
        }),
      ),
    );
  });

  it("opens CreateDataExportDialog inside QueryEditorShell without navigating, preserves SQL & results, invalidates approvals, and shows banner", async () => {
    const user = userEvent.setup();
    const target = makeTarget({ resourceId: 10 });
    const schemaStore = new SchemaCatalog();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 501,
      status: "success",
      targetResourceId: 10,
      engine: "mysql",
      columns: [col("region", "VARCHAR"), col("revenue", "DECIMAL")],
      rows: [["us-east", "980"]],
      rowCount: 1,
      cellTruncated: [[false, false]],
      truncated: false,
      durationMs: 11,
      limitApplied: 100,
      executedAt: "2026-12-26T00:00:00Z",
    });
    mockCreateDataExport.mockResolvedValueOnce(
      makeTicket({ id: 909, format: "xlsx" }),
    );

    renderWithIntl(
      <QueryEditorShell
        targets={[target]}
        activeTarget={target}
        targetSelectionVersion={0}
        onActiveTargetChange={() => {}}
        schemaStore={schemaStore}
      />,
      qc,
    );

    // Edit SQL and run query so we verify both SQL and result grid survive export submission!
    const editor = await screen.findByRole("textbox", { name: /statement/i });
    await user.clear(editor);
    await user.type(editor, "SELECT region, revenue FROM sales");
    await user.click(screen.getByRole("button", { name: /^Run$/i }));
    expect(await screen.findByText("us-east")).toBeInTheDocument();

    // Click Request Data Export -> opens dialog in-place (NO router.push!)
    await user.click(screen.getByTestId("request-data-export"));
    expect(mockRouterPush).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Read-only SELECT statement")).toHaveValue(
      "SELECT region, revenue FROM sales",
    );

    // Fill database, pick .xlsx, add reason, submit
    const dbInput = within(dialog).getByLabelText("Database name");
    await user.clear(dbInput);
    await user.type(dbInput, "orders");
    await user.click(document.getElementById("data-export-format")!);
    await user.click(await screen.findByText(/Excel \(\.xlsx/i));
    await user.type(
      within(dialog).getByLabelText("Business justification"),
      "In-workbench xlsx export verification",
    );
    await user.click(within(dialog).getByTestId("submit-data-export"));

    // Dialog closes, pending approvals invalidated, in-workbench banner appears!
    const banner = await screen.findByTestId("workbench-export-created-banner");
    expect(banner).toHaveTextContent("#909");
    expect(banner).toHaveTextContent("XLSX");
    expect(within(banner).getByRole("link", { name: "View Data Exports" })).toHaveAttribute(
      "href",
      "/query/exports",
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: PENDING_APPROVALS_QUERY_KEY,
    });

    // SQL text & previous query results stay 100% intact!
    expect(editor).toHaveValue("SELECT region, revenue FROM sales");
    expect(screen.getByText("us-east")).toBeInTheDocument();
    expect(mockRouterPush).not.toHaveBeenCalled();

    // Banner is dismissible
    await user.click(within(banner).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("workbench-export-created-banner")).toBeNull();
  });
});
