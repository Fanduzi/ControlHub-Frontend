import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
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
    onEditorView,
    ariaLabel,
  }: {
    value: string;
    onChange: (v: string) => void;
    onEditorView?: (view: unknown) => void;
    ariaLabel: string;
  }) => {
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const valueRef = useRef(value);
    const onEditorViewRef = useRef(onEditorView);
    onEditorViewRef.current = onEditorView;

    useEffect(() => {
      valueRef.current = value;
    }, [value]);

    useEffect(() => {
      const fakeView = {
        get state() {
          const text = valueRef.current;
          const anchor = textareaRef.current?.selectionStart ?? 0;
          const head = textareaRef.current?.selectionEnd ?? anchor;
          return EditorState.create({
            doc: text,
            selection: {
              anchor: Math.min(anchor, text.length),
              head: Math.min(head, text.length),
            },
          });
        },
        focus: () => {
          textareaRef.current?.focus();
        },
        dispatch: (spec: {
          selection?: { anchor: number; head?: number };
        }) => {
          if (spec.selection && textareaRef.current) {
            const { anchor, head = anchor } = spec.selection;
            textareaRef.current.setSelectionRange(anchor, head);
          }
        },
      };
      onEditorViewRef.current?.(fakeView);
      return () => {
        onEditorViewRef.current?.(null);
      };
    }, []);

    return (
      <textarea
        ref={textareaRef}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  },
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
    mockCreateDataExport.mockReset();
    mockExecuteQueryTarget.mockReset();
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
    // Compact chart-mode toolbar hides strictly grid-only controls
    expect(screen.queryByRole("button", { name: "Freeze first visible column" })).toBeNull();
    expect(screen.queryByTestId("copy-selection")).toBeNull();
    expect(screen.queryByTestId("result-density-select")).toBeNull();
    expect(screen.queryByTestId("result-filter-column")).toBeNull();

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

    // Clicking Table returns to grid and restores grid-only toolbar controls
    await user.click(tableBtn);
    expect(screen.queryByTestId("result-chart-view")).toBeNull();
    expect(screen.getByRole("grid")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Freeze first visible column" })).toBeEnabled();
    expect(screen.getByTestId("copy-selection")).toBeInTheDocument();
    expect(screen.getByTestId("result-density-select")).toBeInTheDocument();
    expect(screen.getByTestId("result-filter-column")).toBeInTheDocument();
  });

  it("v1.25.2: chart mode compacts toolbar & inactive filter bar, preserves active filter bar, and floats readout without spacer div", async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <ResultTable
        columns={[
          col("region", "VARCHAR"),
          col("revenue", "DECIMAL"),
          col("empty_notes", "VARCHAR"),
        ]}
        rows={[
          ["us-east", "1250.5", null],
          ["eu-west", "890.0", null],
          ["ap-south", "640.0", null],
        ]}
        cellTruncated={[
          [false, false, false],
          [false, false, false],
          [false, false, false],
        ]}
        exportEnabled
        pageViewEnabled
      />,
    );

    // Table mode shows grid-only controls & inactive filter bar
    expect(screen.getByTestId("copy-selection")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Freeze first visible column" })).toBeInTheDocument();
    expect(screen.getByTestId("result-density-select")).toBeInTheDocument();
    expect(screen.getByTestId("result-filter-column")).toBeInTheDocument();

    // Switch to Chart mode with NO active filter -> grid-only controls & inactive filter bar hidden,
    // chart-relevant controls (view switcher, Visible columns, Hide all-null, Exports) stay visible!
    await user.click(screen.getByTestId("toggle-chart-view"));
    const chart = await screen.findByTestId("result-chart-view");

    expect(screen.queryByTestId("copy-selection")).toBeNull();
    expect(screen.queryByRole("button", { name: "Freeze first visible column" })).toBeNull();
    expect(screen.queryByTestId("result-density-select")).toBeNull();
    expect(screen.queryByTestId("result-filter-column")).toBeNull();

    expect(screen.getByTestId("toggle-table-view")).toBeInTheDocument();
    expect(screen.getByTestId("toggle-transpose-view")).toBeInTheDocument();
    expect(screen.getByTestId("toggle-chart-view")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Visible columns" })).toBeInTheDocument();
    expect(screen.getByTestId("toggle-hide-all-null")).toBeInTheDocument();
    expect(screen.getByTestId("export-csv")).toBeInTheDocument();
    expect(screen.getByTestId("export-json")).toBeInTheDocument();
    expect(screen.getByTestId("export-markdown")).toBeInTheDocument();

    // Compact SVG dimensions & zero min-h-7 spacer div in Bar and Pie views
    expect(chart.querySelector(".min-h-7")).toBeNull();
    const barSvg = chart.querySelector('svg[role="img"]')!;
    expect(barSvg.getAttribute("class")).toContain("h-[168px]");

    // Focus bucket -> floating overlay readout appears with role="status" and clears on Escape
    const firstBucket = chart.querySelector<SVGElement>('[data-bucket-index="0"]')!;
    fireEvent.focus(firstBucket);
    const barReadout = within(chart).getByTestId("result-chart-readout");
    expect(barReadout).toHaveAttribute("role", "status");
    expect(barReadout.className).toContain("absolute");
    expect(barReadout).toHaveTextContent("us-east");
    fireEvent.keyDown(firstBucket, { key: "Escape" });
    expect(within(chart).queryByTestId("result-chart-readout")).toBeNull();

    // Pie view also has compact dimensions, zero spacer div, and floating readout on focus
    await user.click(within(chart).getByTestId("result-chart-type-pie"));
    expect(chart.querySelector(".min-h-7")).toBeNull();
    const pieSvg = chart.querySelector('svg[role="img"]')!;
    expect(pieSvg.getAttribute("class")).toContain("size-[168px]");
    const firstSlice = within(chart).getByTestId("result-chart-pie-slice-0");
    fireEvent.focus(firstSlice);
    const pieReadout = within(chart).getByTestId("result-chart-readout");
    expect(pieReadout).toHaveAttribute("role", "status");
    expect(pieReadout.className).toContain("absolute");
    fireEvent.blur(firstSlice);
    expect(within(chart).queryByTestId("result-chart-readout")).toBeNull();

    // Active filter applied in Table mode stays visible after switching to Chart mode
    await user.click(screen.getByTestId("toggle-table-view"));
    await user.type(screen.getByTestId("result-filter-input"), "us-east");
    expect(screen.getByTestId("result-filter-match-count")).toBeInTheDocument();

    await user.click(screen.getByTestId("toggle-chart-view"));
    await screen.findByTestId("result-chart-view");
    expect(screen.getByTestId("result-filter-column")).toBeInTheDocument();
    expect(screen.getByTestId("result-filter-match-count")).toBeInTheDocument();

    // Resetting page view from chart mode clears the active filter, hides the filter bar,
    // and returns focus cleanly to the visible Chart view button instead of document.body
    await user.click(screen.getByRole("button", { name: "Reset view" }));
    expect(screen.queryByTestId("result-filter-column")).toBeNull();
    await waitFor(() =>
      expect(screen.getByTestId("toggle-chart-view")).toHaveFocus(),
    );
  });

  it("v1.25.2 Astra P2 #1 & #3: supports Cmd/Ctrl+F and uninterrupted filter editing in chart mode, and anchors readout away from right endpoints & Pie legend", async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <ResultTable
        columns={[
          col("region", "VARCHAR"),
          col("revenue", "DECIMAL"),
        ]}
        rows={[
          ["us-east", "1250.5"],
          ["eu-west", "890.0"],
          ["ap-south", "640.0"],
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

    // Enter Chart mode with no active filter -> filter bar starts hidden
    const chartToggle = screen.getByTestId("toggle-chart-view");
    await user.click(chartToggle);
    const chart = await screen.findByTestId("result-chart-view");
    expect(screen.queryByTestId("result-filter-input")).toBeNull();

    // P2 #1a: Cmd/Ctrl+F in Chart mode opens ResultPageFilterBar and focuses filter input
    fireEvent.keyDown(chart, { key: "f", metaKey: true });
    const filterInput = await screen.findByTestId("result-filter-input");
    await waitFor(() => expect(filterInput).toHaveFocus());

    // P2 #1b: Typing and backspacing back to "" in Chart mode keeps bar mounted & focus intact
    await user.type(filterInput, "us");
    expect(screen.getByTestId("result-filter-match-count")).toBeInTheDocument();
    await user.clear(filterInput);
    expect(screen.getByTestId("result-filter-input")).toBeInTheDocument();
    expect(screen.getByTestId("result-filter-input")).toHaveFocus();

    // Switching IS NULL -> contains keeps bar mounted without dropping filter state
    const opSelect = screen.getByTestId("result-filter-operator");
    await user.selectOptions(opSelect, "is_null");
    await user.selectOptions(opSelect, "contains");
    expect(screen.getByTestId("result-filter-input")).toBeEnabled();

    // P2 #1c: Explicit Reset view closes filter bar and restores focus to toggle-chart-view
    await user.click(screen.getByRole("button", { name: "Reset view" }));
    expect(screen.queryByTestId("result-filter-input")).toBeNull();
    await waitFor(() => expect(chartToggle).toHaveFocus());

    // P2 #3a: Line & Area charts anchor readout on opposite horizontal side of active bucket
    for (const typeId of ["line", "area"] as const) {
      await user.click(within(chart).getByTestId(`result-chart-type-${typeId}`));
      const firstBucket = chart.querySelector<SVGElement>('[data-bucket-index="0"]')!;
      const lastBucket = chart.querySelector<SVGElement>('[data-bucket-index="2"]')!;

      fireEvent.focus(firstBucket);
      const leftBucketReadout = within(chart).getByTestId("result-chart-readout");
      expect(leftBucketReadout).toHaveAttribute("data-readout-align", "right");
      expect(leftBucketReadout.className).toContain("right-2");

      fireEvent.focus(lastBucket);
      const rightBucketReadout = within(chart).getByTestId("result-chart-readout");
      expect(rightBucketReadout).toHaveAttribute("data-readout-align", "left");
      expect(rightBucketReadout.className).toContain("left-16");
      expect(rightBucketReadout.className).toContain("max-w-[70%]");

      fireEvent.keyDown(lastBucket, { key: "Escape" });
      expect(within(chart).queryByTestId("result-chart-readout")).toBeNull();
    }

    // P2 #3b: Pie readout lives inside Pie graphic wrapper, completely outside legend container
    await user.click(within(chart).getByTestId("result-chart-type-pie"));
    const pieGraphic = within(chart).getByTestId("result-chart-pie-graphic");
    const pieLegend = within(chart).getByTestId("result-chart-pie-legend");
    const slice0 = within(pieGraphic).getByTestId("result-chart-pie-slice-0");
    fireEvent.focus(slice0);
    const pieReadout = within(pieGraphic).getByTestId("result-chart-readout");
    expect(pieGraphic.contains(pieReadout)).toBe(true);
    expect(pieLegend.contains(pieReadout)).toBe(false);
    expect(pieReadout.className).toContain("left-1/2");
    expect(within(pieLegend).getAllByRole("button").length).toBeGreaterThan(0);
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

  it("P1 #1: refreshing targets array while CreateDataExportDialog is open preserves user-edited target & database", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const target10 = makeTarget({ resourceId: 10, resourceName: "mysql-10" });
    const target20 = makeTarget({ resourceId: 20, resourceName: "mysql-20" });
    const onCreated = vi.fn();
    mockCreateDataExport.mockResolvedValueOnce(makeTicket({ id: 888, targetResourceId: 20, databaseName: "edited" }));

    const initialDraft = {
      targetResourceId: 10,
      databaseName: "sales",
      statement: "SELECT 1",
    };

    const { rerender, unmount: unmountFirst } = renderWithIntl(
      <CreateDataExportDialog
        open
        draftSessionId={1}
        onOpenChange={() => {}}
        targets={[target10, target20]}
        initialDraft={initialDraft}
        onCreated={onCreated}
      />,
    );

    expect(screen.getByLabelText("Database name")).toHaveValue("sales");

    // Edit target to 20, database to "edited", SQL & reason
    await user.click(document.getElementById("data-export-target")!);
    await user.click(await screen.findByRole("option", { name: /mysql-20/i }));
    const dbInput = screen.getByLabelText("Database name");
    await user.clear(dbInput);
    await user.type(dbInput, "edited");
    const sqlInput = screen.getByLabelText("Read-only SELECT statement");
    await user.clear(sqlInput);
    await user.type(sqlInput, "SELECT 2 FROM edited");
    await user.type(
      screen.getByLabelText("Business justification"),
      "User-edited scope must survive targets refresh",
    );

    // Supply a fresh targets array with the same eligible targets (mirrors workbench refetch)
    rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={en}>
          <OperatorSessionProvider
            initialIdentity={{
              userId: 1,
              email: "dev@controlhub.local",
              displayName: "Dev",
              role: "editor",
            }}
          >
            <CreateDataExportDialog
              open
              draftSessionId={1}
              onOpenChange={() => {}}
              targets={[{ ...target10 }, { ...target20 }]}
              initialDraft={initialDraft}
              onCreated={onCreated}
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // User's edited destination and database stay intact!
    expect(screen.getByLabelText("Database name")).toHaveValue("edited");
    expect(document.getElementById("data-export-target")).toHaveTextContent("mysql-20");

    await user.click(screen.getByTestId("submit-data-export"));
    await waitFor(() =>
      expect(mockCreateDataExport).toHaveBeenCalledWith(
        expect.objectContaining({
          targetResourceId: 20,
          databaseName: "edited",
          statement: "SELECT 2 FROM edited",
        }),
      ),
    );
    unmountFirst();

    // Also verify: if a refresh marks the currently selected target ineligible, selection clears cleanly
    const { rerender: rerenderIneligible } = renderWithIntl(
      <CreateDataExportDialog
        open
        draftSessionId={2}
        onOpenChange={() => {}}
        targets={[target10, target20]}
        initialDraft={initialDraft}
        onCreated={onCreated}
      />,
    );
    expect(screen.getByLabelText("Database name")).toHaveValue("sales");
    rerenderIneligible(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={en}>
          <OperatorSessionProvider
            initialIdentity={{
              userId: 1,
              email: "dev@controlhub.local",
              displayName: "Dev",
              role: "editor",
            }}
          >
            <CreateDataExportDialog
              open
              draftSessionId={2}
              onOpenChange={() => {}}
              targets={[{ ...target10, readiness: "disabled" }, { ...target20 }]}
              initialDraft={initialDraft}
              onCreated={onCreated}
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("draft-target-unavailable")).toBeInTheDocument(),
    );
  });

  it("P2 #5: late export completion after closing draft A via header X never closes draft B or shows A's banner, while still invalidating approvals", async () => {
    const user = userEvent.setup();
    const target = makeTarget({ resourceId: 10 });
    const schemaStore = new SchemaCatalog();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    let resolveExportA!: (ticket: DataExportTicket) => void;
    mockCreateDataExport.mockImplementationOnce(
      () =>
        new Promise<DataExportTicket>((resolve) => {
          resolveExportA = resolve;
        }),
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

    const editor = await screen.findByRole("textbox", { name: /statement/i });
    await user.clear(editor);
    await user.type(editor, "SELECT 1 AS draft_a");

    // Open draft A and start submission A (held pending)
    await user.click(screen.getByTestId("request-data-export"));
    const dialogA = await screen.findByRole("dialog");
    const dbInputA = within(dialogA).getByLabelText("Database name");
    await user.clear(dbInputA);
    await user.type(dbInputA, "orders");
    await user.type(
      within(dialogA).getByLabelText("Business justification"),
      "Pending draft A submission",
    );
    await user.click(within(dialogA).getByTestId("submit-data-export"));
    expect(mockCreateDataExport).toHaveBeenCalledTimes(1);

    // Dismiss draft A via header X button while request A is still in flight
    const closeX = dialogA.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!;
    await user.click(closeX);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Edit SQL and open draft B
    await user.clear(editor);
    await user.type(editor, "SELECT 2 AS draft_b");
    await user.click(screen.getByTestId("request-data-export"));
    const dialogB = await screen.findByRole("dialog");
    expect(within(dialogB).getByLabelText("Read-only SELECT statement")).toHaveValue(
      "SELECT 2 AS draft_b",
    );

    // Now resolve late request A!
    resolveExportA(makeTicket({ id: 501, format: "csv" }));

    // Approvals MUST still be invalidated, while draft B remains open & A's banner is NOT shown!
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: PENDING_APPROVALS_QUERY_KEY,
      }),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByLabelText("Read-only SELECT statement")).toHaveValue(
      "SELECT 2 AS draft_b",
    );
    expect(screen.queryByTestId("workbench-export-created-banner")).toBeNull();
  });

  it("P2 #9: sidebar draft command opens a new tab instead of aborting an actively executing worksheet", async () => {
    const user = userEvent.setup();
    const target = makeTarget({ resourceId: 10 });
    const schemaStore = new SchemaCatalog();
    let capturedSignal: AbortSignal | undefined;

    mockExecuteQueryTarget.mockImplementationOnce(
      (_targetId: number, _payload: unknown, options?: { signal?: AbortSignal }) => {
        capturedSignal = options?.signal;
        return new Promise(() => {
          // keep execution pending
        });
      },
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (pendingDraftCommandEvent: { id: number; targetId: number; mode: "replace" | "insert"; text: string } | null) => (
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
            <QueryEditorShell
              targets={[target]}
              activeTarget={target}
              targetSelectionVersion={0}
              onActiveTargetChange={() => {}}
              schemaStore={schemaStore}
              pendingDraftCommandEvent={pendingDraftCommandEvent}
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>
    );

    const { rerender } = render(wrap(null));
    const editor = await screen.findByRole("textbox", { name: /statement/i });
    await user.clear(editor);
    await user.type(editor, "SELECT sleep(10)");
    await user.click(screen.getByRole("button", { name: /^Run$/i }));

    await waitFor(() => expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1));
    expect(capturedSignal?.aborted).toBe(false);

    // Sidebar draft command arrives while Tab 1 is still executing
    rerender(
      wrap({
        id: 1,
        targetId: 10,
        mode: "replace",
        text: "SELECT * FROM other_table",
      }),
    );

    // New tab opens with the draft text, and Tab 1's in-flight execution was NEVER aborted!
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(
        "SELECT * FROM other_table",
      ),
    );
    expect(capturedSignal?.aborted).toBe(false);
    const wsTabs = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[id^="ws-tab-"]'),
    );
    expect(wsTabs).toHaveLength(2);
    // Switch back to Tab 1 -> original running SQL is intact and execution was not aborted!
    await user.click(wsTabs[0]!);
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(
      "SELECT sleep(10)",
    );
    expect(capturedSignal?.aborted).toBe(false);
  });

  it("v1.25.1: MongoDB explorer draft containing '<value>' auto-focuses editor and selects the '<value>' span", async () => {
    const mongoTarget = makeTarget({
      resourceId: 42,
      resourceName: "orders-mongo",
      displayName: "Orders MongoDB",
      connectionContext: {
        environment: "Staging",
        owner: "DBA",
        engine: "mongodb",
        host: "127.0.0.1",
        port: 27017,
        database: "orders",
      },
      capability: {
        queryKind: "mongo",
        editorMode: "mongo",
        languageLabel: "MongoDB find",
      },
    });
    const schemaStore = new SchemaCatalog();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (
      pendingDraftCommandEvent: {
        id: number;
        targetId: number;
        mode: "replace" | "insert";
        text: string;
      } | null,
    ) => (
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
            <QueryEditorShell
              targets={[mongoTarget]}
              activeTarget={mongoTarget}
              targetSelectionVersion={0}
              onActiveTargetChange={() => {}}
              schemaStore={schemaStore}
              pendingDraftCommandEvent={pendingDraftCommandEvent}
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>
    );

    const { rerender } = render(wrap(null));
    const editor = (await screen.findByRole("textbox", {
      name: /statement/i,
    })) as HTMLTextAreaElement;

    const draft = 'db.order_events.find({ "order_no": "<value>" })';
    rerender(
      wrap({
        id: 1,
        targetId: 42,
        mode: "replace",
        text: draft,
      }),
    );

    await waitFor(() => expect(editor).toHaveValue(draft));
    await waitFor(() => expect(editor).toHaveFocus());
    expect(
      editor.value.slice(editor.selectionStart, editor.selectionEnd),
    ).toBe("<value>");

    // Clicking Run immediately while `<value>` is auto-selected must submit the
    // full valid MongoDB expression, NEVER bare `<value>`!
    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 501,
      status: "success",
      targetResourceId: 42,
      engine: "mongodb",
      rowCount: 0,
      truncated: false,
      durationMs: 4,
      limitApplied: 100,
      executedAt: "2026-12-27T12:00:00Z",
      columns: [],
      rows: [],
    });
    await userEvent.setup().click(screen.getByRole("button", { name: /^Run$/i }));
    await waitFor(() => expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1));
    expect(mockExecuteQueryTarget.mock.calls[0]?.[1]).toMatchObject({
      statement: draft,
    });

    // Deliberate user selection on MongoDB still runs just that selection
    const deliberateDraft = 'db.orders.find({ "status": "paid" })\ndb.events.find({})';
    rerender(
      wrap({
        id: 2,
        targetId: 42,
        mode: "replace",
        text: deliberateDraft,
      }),
    );
    await waitFor(() => expect(editor).toHaveValue(deliberateDraft));
    const firstLine = 'db.orders.find({ "status": "paid" })';
    editor.setSelectionRange(0, firstLine.length);
    await userEvent.setup().click(screen.getByRole("button", { name: /^Run$/i }));
    await waitFor(() => expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2));
    expect(mockExecuteQueryTarget.mock.calls[1]?.[1]).toMatchObject({
      statement: firstLine,
    });
  });

  it("v1.25.1: Redis explorer draft containing '<value>' never arms MongoDB placeholder selection", async () => {
    const redisTarget = makeTarget({
      resourceId: 43,
      resourceName: "cache-redis",
      displayName: "Cache Redis",
      connectionContext: {
        environment: "Staging",
        owner: "DBA",
        engine: "redis",
        host: "127.0.0.1",
        port: 6379,
        database: "0",
      },
      capability: {
        queryKind: "redis",
        editorMode: "redis",
        languageLabel: "Redis command",
      },
    });
    const schemaStore = new SchemaCatalog();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (
      pendingDraftCommandEvent: {
        id: number;
        targetId: number;
        mode: "replace" | "insert";
        text: string;
      } | null,
    ) => (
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
            <QueryEditorShell
              targets={[redisTarget]}
              activeTarget={redisTarget}
              targetSelectionVersion={0}
              onActiveTargetChange={() => {}}
              schemaStore={schemaStore}
              pendingDraftCommandEvent={pendingDraftCommandEvent}
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>
    );

    const { rerender } = render(wrap(null));
    const editor = (await screen.findByRole("textbox", {
      name: /redis command/i,
    })) as HTMLTextAreaElement;
    editor.setSelectionRange(0, 0);

    const draft = 'GET "<value>"';
    rerender(
      wrap({
        id: 1,
        targetId: 43,
        mode: "replace",
        text: draft,
      }),
    );

    await waitFor(() => expect(editor).toHaveValue(draft));
    expect(
      editor.value.slice(editor.selectionStart, editor.selectionEnd),
    ).not.toBe("<value>");
  });

  it("P1 #4, P2 #14, #15, #16, #17, #18: handles filter-empty/truncated eligibility, Row index X-axis, legend reconciliation, contiguous line hit rects, overflow/BigInt notices, and light-theme mark contrast", async () => {
    const user = userEvent.setup();

    // 1. P2 #14: all-truncated sole copyable column disables Chart with wrapper tooltip
    const { unmount: unmountTrunc } = renderWithIntl(
      <ResultTable
        columns={[col("notes", "VARCHAR")]}
        rows={[["long text"]]}
        cellTruncated={[[true]]}
        exportEnabled={false}
        pageViewEnabled
      />,
    );
    expect(screen.getByTestId("toggle-chart-view")).toBeDisabled();
    expect(screen.getByTestId("toggle-chart-view-wrapper")).toHaveAttribute(
      "title",
      "Chart view requires at least one copyable column and row",
    );
    unmountTrunc();

    // 2. P2 #14: filtering down to 0 visible rows disables Chart button
    const { unmount: unmountFilter } = renderWithIntl(
      <ResultTable
        columns={[col("region", "VARCHAR"), col("sales", "INT"), col("orders", "INT")]}
        rows={[
          ["us-east", 100, 10],
          ["eu-west", 200, 20],
        ]}
        cellTruncated={[
          [false, false, false],
          [false, false, false],
        ]}
        exportEnabled={false}
        pageViewEnabled
      />,
    );
    expect(screen.getByTestId("toggle-chart-view")).toBeEnabled();
    const filterInput = screen.getByTestId("result-filter-input");
    await user.type(filterInput, "no-such-region");
    expect(screen.getByTestId("toggle-chart-view")).toBeDisabled();
    expect(screen.getByTestId("toggle-chart-view-wrapper")).toHaveAttribute("title");

    // Clear filter and open Chart view
    await user.clear(filterInput);
    expect(screen.getByTestId("toggle-chart-view")).toBeEnabled();
    await user.click(screen.getByTestId("toggle-chart-view"));
    const chart = await screen.findByTestId("result-chart-view");

    // 3. P2 #18: light-theme bar marks have fillOpacity="1" and contrasting stroke
    const barRect = chart.querySelector<SVGRectElement>('rect[data-series-id="col-1"]')!;
    expect(barRect).toHaveAttribute("fill-opacity", "1");
    expect(barRect).toHaveAttribute("stroke", "var(--foreground)");

    // 4. P2 #15: selecting Row index on X-axis sticks and renders Row 1 / Row 2
    const xSelect = within(chart).getByTestId("result-chart-x-select") as HTMLSelectElement;
    await user.selectOptions(xSelect, "__row_index__");
    expect(xSelect.value).toBe("__row_index__");
    expect(within(chart).getByTestId("result-chart-sr-table").textContent).toContain("Row 1");

    // 5. P2 #16: hiding Sales in legend then removing Orders Y pill keeps Sales visible (never empty plot!)
    await user.click(within(chart).getByTestId("result-chart-y-pill-2")); // add orders
    const legend = within(chart).getByTestId("result-chart-legend");
    await user.click(within(legend).getByRole("button", { name: "sales" })); // hide sales
    await user.click(within(chart).getByTestId("result-chart-y-pill-2")); // remove orders
    expect(chart.querySelectorAll('rect[data-series-id="col-1"]').length).toBeGreaterThan(0);

    // 6. P2 #17: 2-category line & area hit targets cover plot contiguously with zero dead gap
    await user.click(within(chart).getByTestId("result-chart-type-line"));
    const hit0 = chart.querySelector<SVGRectElement>('[data-bucket-index="0"]')!;
    const hit1 = chart.querySelector<SVGRectElement>('[data-bucket-index="1"]')!;
    const x0 = Number(hit0.getAttribute("x"));
    const w0 = Number(hit0.getAttribute("width"));
    const x1 = Number(hit1.getAttribute("x"));
    const w1 = Number(hit1.getAttribute("width"));
    expect(x0).toBe(62);
    expect(x0 + w0).toBeCloseTo(x1, 5);
    expect(x1 + w1).toBeCloseTo(702, 5);

    unmountFilter();

    // 7. P1 #4: overflow & BigInt precision notices + exact BigInt in readout/sr-only table + zero NaN/Infinity in SVG
    renderWithIntl(
      <ResultTable
        columns={[col("bucket", "VARCHAR"), col("total", "NUMERIC")]}
        rows={[
          ["overflow_grp", "1e308"],
          ["overflow_grp", "1e308"],
          ["bigint_grp", "9007199254740993"],
          ["bigint_grp", "2"],
        ]}
        cellTruncated={[
          [false, false],
          [false, false],
          [false, false],
          [false, false],
        ]}
        exportEnabled={false}
        pageViewEnabled
      />,
    );
    await user.click(screen.getByTestId("toggle-chart-view"));
    const bigChart = await screen.findByTestId("result-chart-view");
    await user.selectOptions(
      within(bigChart).getByTestId("result-chart-agg-select"),
      "sum",
    );

    expect(within(bigChart).getByTestId("result-chart-overflow-badge")).toBeInTheDocument();
    expect(within(bigChart).getByTestId("result-chart-precision-badge")).toBeInTheDocument();
    expect(within(bigChart).getByTestId("result-chart-sr-table").textContent).toContain(
      "9007199254740995",
    );
    // Focus bigint bucket to verify status readout displays exact BigInt string
    const bigintHit = bigChart.querySelector<SVGElement>('[data-bucket-index="1"]')!;
    fireEvent.focus(bigintHit);
    expect(within(bigChart).getByTestId("result-chart-readout")).toHaveTextContent(
      "9007199254740995",
    );
    // SVG must never contain NaN or Infinity anywhere in attributes
    const svgHtml = bigChart.querySelector("svg")!.outerHTML;
    expect(svgHtml).not.toMatch(/NaN|Infinity/);
  });
});
