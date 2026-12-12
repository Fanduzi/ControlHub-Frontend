import { IntlProvider } from "use-intl";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  copyToClipboardMock,
  getQueryTargetsMock,
  listResourcesMock,
  routerPushMock,
  routerReplaceMock,
} = vi.hoisted(() => ({
  copyToClipboardMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  listResourcesMock: vi.fn(),
  routerPushMock: vi.fn(),
  routerReplaceMock: vi.fn(),
}));

let mockPathname = "/overview";

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: (...args: unknown[]) => copyToClipboardMock(...args),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

vi.mock("@/services/resources", () => ({
  listResources: (...args: unknown[]) => listResourcesMock(...args),
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => true,
}));

vi.mock("@/components/providers/environment-provider", () => ({
  useEnvironment: () => ({
    environments: [
      { id: 1, name: "Production", slug: "production", description: "", createdAt: "2026-01-01T00:00:00Z" },
    ],
  }),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: vi.fn(), theme: "light", resolvedTheme: "light" }),
}));

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPushMock, replace: routerReplaceMock }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({
    worksheets: [],
    version: 0,
    updatedAt: "2026-12-01T00:00:00Z",
  }),
  putQueryWorkspace: vi.fn().mockImplementation(async (version: number, worksheets: unknown[]) => ({
    worksheets,
    version: version + 1,
    updatedAt: "2026-12-01T00:00:00Z",
  })),
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: vi.fn().mockResolvedValue({ items: [], defaultDatabase: null }),
  getSchemaSchemas: vi.fn().mockResolvedValue({ items: [] }),
  getSchemaObjects: vi.fn().mockResolvedValue({ items: [] }),
  getObjectDetails: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual("@/services/query-executions");
  return {
    ...actual,
    executeQueryTarget: vi.fn(),
    explainQueryTarget: vi.fn(),
    listQueryExecutions: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    getQueryExecutionStatement: vi.fn(),
    navigateRelatedRecords: vi.fn(),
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
      aria-label={ariaLabel}
      data-testid="mock-sql-editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { CommandPalette } from "@/components/app-shell/command-palette";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { QueryResultCellViewer } from "@/components/query/query-result-cell-viewer";
import { ColumnProfilePopover } from "@/components/query/result-table/column-profile-popover";
import { ResultTable } from "@/components/query/result-table/result-table";
import { SchemaCatalog } from "@/lib/schema-catalog";
import enMessages from "@/messages/en.json";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { QueryResultColumn } from "@/types/query-execution";

function renderIntl(ui: React.ReactElement) {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      {ui}
    </IntlProvider>,
  );
}

function makeColumn(
  name: string,
  databaseType = "VARCHAR",
  displayMode: QueryResultColumn["displayMode"] = "raw_copy_allowed",
  copyAllowed = true,
): QueryResultColumn {
  return { name, databaseType, nullable: true, displayMode, copyAllowed };
}

describe("M16 Query Workbench High-Frequency Polish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = "/overview";
    copyToClipboardMock.mockResolvedValue(true);
    listResourcesMock.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 10, totalItems: 0, totalPages: 0 },
    });
    getQueryTargetsMock.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 },
    });
  });

  describe("1. Collapsible JSON Tree mode in QueryResultCellViewer", () => {
    const sampleJson = JSON.stringify({
      user: {
        name: "Alice",
        profile: {
          deep: {
            tokenLabel: "gold-tier",
          },
        },
      },
      items: [{ id: 101 }],
      "a.b": "dotted-val",
    });

    it("toggles Tree mode, expands/collapses nodes, auto-expands search matches, and copies path & scalar value", async () => {
      const user = userEvent.setup();
      renderIntl(
        <QueryResultCellViewer
          cell={{
            name: "payload",
            value: sampleJson,
            copyAllowed: true,
            truncated: false,
          }}
        />,
      );

      await user.click(screen.getByRole("button", { name: "View value" }));
      // Default mode remains Formatted JSON so existing expectations stay intact.
      expect(screen.getByTestId("result-cell-content")).toBeInTheDocument();

      await user.click(screen.getByTestId("result-cell-mode-tree"));
      const tree = screen.getByTestId("result-cell-json-tree");
      expect(tree).toBeInTheDocument();

      // Depth <= 2 expanded by default ($.user.profile visible), depth 3 ($.user.profile.deep) collapsed.
      expect(within(tree).getByTestId("json-tree-node-$.user.name")).toBeInTheDocument();
      expect(within(tree).queryByTestId("json-tree-node-$.user.profile.deep.tokenLabel")).toBeNull();

      // Expand all reveals depth 4 leaf; Collapse all hides nested items.
      await user.click(screen.getByTestId("json-tree-expand-all"));
      expect(within(tree).getByTestId("json-tree-node-$.user.profile.deep.tokenLabel")).toBeInTheDocument();

      await user.click(screen.getByTestId("json-tree-collapse-all"));
      expect(within(tree).queryByTestId("json-tree-node-$.user")).toBeNull();

      // Searching auto-expands ancestor paths of deep matches and highlights matches.
      await user.type(screen.getByTestId("result-cell-search"), "gold-tier");
      expect(screen.getByTestId("result-cell-match-count")).toHaveTextContent("1 matches");
      const matchedNode = within(tree).getByTestId("json-tree-node-$.user.profile.deep.tokenLabel");
      expect(matchedNode).toBeInTheDocument();
      expect(matchedNode.querySelectorAll("mark")).toHaveLength(1);

      // Copy JSONPath and scalar value on the matched node.
      await user.click(within(matchedNode).getByTestId("json-tree-copy-path"));
      expect(copyToClipboardMock).toHaveBeenLastCalledWith("$.user.profile.deep.tokenLabel");

      await user.click(within(matchedNode).getByTestId("json-tree-copy-value"));
      expect(copyToClipboardMock).toHaveBeenLastCalledWith("gold-tier");

      // Clear search, expand all, verify bracket-quoted key JSONPath copy.
      await user.clear(screen.getByTestId("result-cell-search"));
      await user.click(screen.getByTestId("json-tree-expand-all"));
      const dottedNode = within(tree).getByTestId('json-tree-node-$["a.b"]');
      await user.click(within(dottedNode).getByTestId("json-tree-copy-path"));
      expect(copyToClipboardMock).toHaveBeenLastCalledWith('$["a.b"]');
    });

    it("caps sibling rendering at 200 with Show more button and disables copy when copyAllowed is false", async () => {
      const user = userEvent.setup();
      const bigArray = JSON.stringify(Array.from({ length: 215 }, (_, index) => `row-${index}`));

      const { unmount } = renderIntl(
        <QueryResultCellViewer
          cell={{
            name: "list",
            value: bigArray,
            copyAllowed: true,
            truncated: false,
          }}
        />,
      );
      await user.click(screen.getByRole("button", { name: "View value" }));
      await user.click(screen.getByTestId("result-cell-mode-tree"));

      const tree = screen.getByTestId("result-cell-json-tree");
      expect(within(tree).getByTestId("json-tree-node-$[199]")).toBeInTheDocument();
      expect(within(tree).queryByTestId("json-tree-node-$[200]")).toBeNull();

      const showMore = within(tree).getByTestId("json-tree-show-more");
      expect(showMore).toHaveTextContent("Show 15 more");
      await user.click(showMore);
      expect(within(tree).getByTestId("json-tree-node-$[214]")).toBeInTheDocument();
      unmount();

      // Security guard: when copyAllowed is false, copying is strictly disabled.
      renderIntl(
        <QueryResultCellViewer
          cell={{ name: "secret_json", value: '{"k":"v"}', copyAllowed: false }}
        />,
      );
      await user.click(screen.getByRole("button", { name: "View value" }));
      expect(screen.getByTestId("result-cell-copy")).toBeDisabled();
      await user.click(screen.getByTestId("result-cell-mode-tree"));
      const copyPathButtons = screen.getAllByTestId("json-tree-copy-path");
      const copyValueButtons = screen.getAllByTestId("json-tree-copy-value");
      expect(copyPathButtons.every((btn) => (btn as HTMLButtonElement).disabled)).toBe(true);
      expect(copyValueButtons.every((btn) => (btn as HTMLButtonElement).disabled)).toBe(true);
      expect(copyToClipboardMock).not.toHaveBeenCalled();
    });

    it("omits Tree mode for plain JSON primitives and non-JSON strings", async () => {
      const user = userEvent.setup();
      renderIntl(
        <QueryResultCellViewer
          cell={{
            name: "scalar",
            value: "42",
            copyAllowed: true,
            truncated: false,
          }}
        />,
      );

      await user.click(screen.getByRole("button", { name: "View value" }));
      expect(screen.queryByTestId("result-cell-mode-tree")).toBeNull();
      expect(screen.getByTestId("result-cell-content")).toHaveTextContent("42");
    });
  });

  describe("2. 1-Click Result Column Profile Popover", () => {
    it("displays numeric stats (min/max/avg/sum), null %, distinct count, and top-5 frequency bars", async () => {
      const user = userEvent.setup();
      const rows = [
        [10],
        [20],
        [20],
        [30],
        [40],
        [50],
        [60],
        [null],
      ];

      renderIntl(
        <ColumnProfilePopover
          column={makeColumn("latency_ms", "INT")}
          columnIndex={0}
          rows={rows}
        />,
      );

      await user.click(screen.getByTestId("column-profile-trigger"));
      const popover = await screen.findByTestId("column-profile-popover");

      expect(within(popover).getByTestId("column-profile-non-null")).toHaveTextContent("7");
      expect(within(popover).getByTestId("column-profile-null")).toHaveTextContent("1 (12.5%)");
      expect(within(popover).getByTestId("column-profile-distinct")).toHaveTextContent("6");

      expect(within(popover).getByTestId("column-profile-min")).toHaveTextContent("10");
      expect(within(popover).getByTestId("column-profile-max")).toHaveTextContent("60");
      expect(within(popover).getByTestId("column-profile-avg")).toHaveTextContent("32.8571");
      expect(within(popover).getByTestId("column-profile-sum")).toHaveTextContent("230");

      const topItems = within(popover).getAllByTestId("column-profile-top-value-item");
      expect(topItems).toHaveLength(5);
      expect(topItems[0]).toHaveTextContent("20");
      expect(topItems[0]).toHaveTextContent("2 (25%)");
      expect(within(popover).getAllByTestId("column-profile-top-bar")).toHaveLength(5);
    });

    it("opens from ResultTable header 1-click button and respects masked columns verbatim", async () => {
      const user = userEvent.setup();
      renderIntl(
        <ResultTable
          columns={[
            makeColumn("amount", "DECIMAL"),
            makeColumn("ssn", "VARCHAR", "masked_no_copy", false),
          ]}
          rows={[
            ["100", "[MASKED]"],
            ["200", "[MASKED]"],
            [null, "[MASKED]"],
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

      // Toolbar button disabled before selection.
      expect(screen.getByTestId("column-profile-trigger")).toBeDisabled();

      // Column headers keep their exact accessible names.
      expect(screen.getByRole("columnheader", { name: "amount" })).toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: "ssn" })).toBeInTheDocument();

      // 1-click header trigger opens profile directly for the masked column.
      await user.click(screen.getByTestId("column-profile-header-1"));
      const popover = await screen.findByTestId("column-profile-popover");
      expect(within(popover).getByTestId("column-profile-protected-note")).toBeInTheDocument();
      expect(within(popover).getByTestId("column-profile-distinct")).toHaveTextContent("1");
      expect(within(popover).getByText("[MASKED]")).toBeInTheDocument();
    });
  });

  describe("3. CommandPalette query target quick-jump & Format SQL command", () => {
    const enabledTargets = [
      buildQueryTarget({
        resourceId: 101,
        displayName: "Orders Primary",
        resourceName: "orders-mysql",
        readiness: "ready",
        connectionContext: { engine: "mysql", environment: "Production" },
        governance: { executionEnabled: true },
        availableActions: { run: true },
      }),
      buildQueryTarget({
        resourceId: 202,
        displayName: "Analytics Warehouse",
        resourceName: "analytics-ch",
        readiness: "ready",
        connectionContext: { engine: "clickhouse", environment: "Staging" },
        governance: { executionEnabled: true },
        availableActions: { run: true },
      }),
      buildQueryTarget({
        resourceId: 303,
        displayName: "Billing Ledger",
        resourceName: "billing-pg",
        readiness: "ready",
        connectionContext: { engine: "postgresql", environment: "Production" },
        governance: { executionEnabled: true },
        availableActions: { run: true },
      }),
      buildQueryTarget({
        resourceId: 404,
        displayName: "Disabled Legacy DB",
        resourceName: "legacy-db",
        readiness: "disabled",
        connectionContext: { engine: "mysql", environment: "Legacy" },
        governance: { executionEnabled: false },
        availableActions: { run: false },
      }),
    ];

    it("fetches enabled targets on open, filters client-side, and navigates to /query?targetId=...", async () => {
      getQueryTargetsMock.mockResolvedValue({
        items: enabledTargets,
        pageInfo: { page: 1, pageSize: 50, totalItems: enabledTargets.length, totalPages: 1 },
      });
      const user = userEvent.setup();

      const { rerender } = renderIntl(<CommandPalette open={false} onOpenChange={() => undefined} />);
      expect(getQueryTargetsMock).not.toHaveBeenCalled();

      rerender(
        <IntlProvider locale="en" messages={enMessages}>
          <CommandPalette open onOpenChange={() => undefined} />
        </IntlProvider>,
      );

      expect(await screen.findByText("Orders Primary")).toBeInTheDocument();
      expect(screen.getByText("MySQL")).toBeInTheDocument();
      expect(screen.getByText("ClickHouse")).toBeInTheDocument();
      expect(screen.getByText("PostgreSQL")).toBeInTheDocument();
      expect(screen.queryByText("Disabled Legacy DB")).toBeNull();
      expect(getQueryTargetsMock).toHaveBeenCalledTimes(1);

      // Client-side filter by engine/environment without refetching query targets.
      await user.type(screen.getByRole("combobox"), "Staging");
      expect(screen.getByText("Analytics Warehouse")).toBeInTheDocument();
      expect(screen.queryByText("Orders Primary")).toBeNull();
      expect(getQueryTargetsMock).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole("option", { name: /Analytics Warehouse/i }));
      await waitFor(() => {
        expect(routerPushMock).toHaveBeenCalledWith("/query?targetId=202");
      });
    });

    it("shows Format SQL on /query, dispatches format command, and formats the active SQL worksheet", async () => {
      mockPathname = "/query";
      const received: string[] = [];
      const listener = (event: Event) => {
        received.push((event as CustomEvent<{ command: string }>).detail.command);
      };
      window.addEventListener("query-worksheet-command", listener);
      const user = userEvent.setup();

      const { unmount } = renderIntl(<CommandPalette open onOpenChange={() => undefined} />);
      const formatOption = screen.getByRole("option", { name: "Format SQL" });
      await user.click(formatOption);

      await waitFor(() => expect(received).toEqual(["format"]));
      window.removeEventListener("query-worksheet-command", listener);
      unmount();

      // Verify useHistoryAndCommands + QueryEditorShell handles `command: "format"`.
      const target = enabledTargets[0]!;
      renderIntl(
        <QueryEditorShell
          targets={[target]}
          activeTarget={target}
          targetSelectionVersion={0}
          onActiveTargetChange={() => undefined}
          schemaStore={new SchemaCatalog()}
        />,
      );

      const editor = screen.getByTestId("mock-sql-editor") as HTMLTextAreaElement;
      await user.clear(editor);
      await user.type(editor, "select id,name from orders where id=1");

      window.dispatchEvent(
        new CustomEvent("query-worksheet-command", { detail: { command: "format" } }),
      );

      await waitFor(() => {
        expect(editor.value).toContain("SELECT");
        expect(editor.value).toContain("FROM");
        expect(editor.value).toContain("WHERE");
      });
    });

    it("fails silently when getQueryTargets rejects and hides Format SQL outside /query", async () => {
      mockPathname = "/resources";
      getQueryTargetsMock.mockRejectedValueOnce(new Error("forbidden"));

      renderIntl(<CommandPalette open onOpenChange={() => undefined} />);

      expect(screen.getByText("Overview")).toBeInTheDocument();
      expect(screen.queryByText("Format SQL")).toBeNull();
      await waitFor(() => expect(getQueryTargetsMock).toHaveBeenCalledTimes(1));
      expect(screen.queryByText("Query targets")).toBeNull();
    });
  });
});
