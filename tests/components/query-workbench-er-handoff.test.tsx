import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getQueryTargetsMock = vi.hoisted(() => vi.fn());
const getObjectDetailsMock = vi.hoisted(() => vi.fn());
const getSchemaDatabasesMock = vi.hoisted(() => vi.fn());
const getSchemaSchemasMock = vi.hoisted(() => vi.fn());
const getSchemaObjectsMock = vi.hoisted(() => vi.fn());
const searchSchemaCatalogMock = vi.hoisted(() => vi.fn());
const getQueryWorkspaceMock = vi.hoisted(() => vi.fn());
const putQueryWorkspaceMock = vi.hoisted(() => vi.fn());
const listQueryExecutionsMock = vi.hoisted(() => vi.fn());
const executeQueryMock = vi.hoisted(() => vi.fn());

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

vi.mock("@/services/query-schema", () => ({
  getObjectDetails: (...args: unknown[]) => getObjectDetailsMock(...args),
  getSchemaDatabases: (...args: unknown[]) => getSchemaDatabasesMock(...args),
  getSchemaSchemas: (...args: unknown[]) => getSchemaSchemasMock(...args),
  getSchemaObjects: (...args: unknown[]) => getSchemaObjectsMock(...args),
  searchSchemaCatalog: (...args: unknown[]) => searchSchemaCatalogMock(...args),
}));

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: (...args: unknown[]) => getQueryWorkspaceMock(...args),
  putQueryWorkspace: (...args: unknown[]) => putQueryWorkspaceMock(...args),
}));

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/query-executions")
  >("@/services/query-executions");
  return {
    ...actual,
    executeQuery: (...args: unknown[]) => executeQueryMock(...args),
    listQueryExecutions: (...args: unknown[]) =>
      listQueryExecutionsMock(...args),
  };
});

vi.mock("@/services/query-saved-statements", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/query-saved-statements")
  >("@/services/query-saved-statements");
  return {
    ...actual,
    listSavedStatements: vi.fn().mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 50,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    }),
  };
});

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (next: string) => void;
  }) => (
    <textarea
      data-testid="mock-sql-editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { AppNavigationProvider } from "@/lib/router";
import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { QueryCatalogSearch } from "@/components/query/query-catalog-search";
import { QueryWorkbench } from "@/components/query/query-workbench";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  peekPendingQuerySql,
  savePendingQuerySql,
} from "@/lib/byoa-sql-handoff";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { PageInfo } from "@/types/resource";

const OPERATOR_IDENTITY = {
  userId: 42,
  email: "editor@example.com",
  displayName: "Editor Operator",
  role: "editor" as const,
};
const OPERATOR_SCOPE = deriveOperatorStorageScope(OPERATOR_IDENTITY);

const PG_JOIN_SQL =
  'SELECT a.*, b.*\nFROM "sales"."orders" AS a\nINNER JOIN "sales"."users" AS b ON a."user_id" = b."id"\nLIMIT 50;';

function emptyPageInfo(total = 1): PageInfo {
  return {
    page: 1,
    pageSize: 50,
    totalItems: total,
    totalPages: total > 0 ? 1 : 0,
    hasNextPage: false,
    hasPreviousPage: false,
  };
}

function buildPgCommerceTarget() {
  return buildQueryTarget({
    resourceId: 12,
    resourceName: "pg-commerce",
    displayName: "Commerce PG",
    readiness: "ready",
    connectionContext: {
      engine: "postgresql",
      environment: "production",
    },
    connections: [
      {
        database: "store",
        defaultSchema: "public",
        enabled: true,
        environmentPolicy: "non_prod_only",
        runtime: "secret_resolved",
      },
      {
        database: "warehouse",
        defaultSchema: "public",
        enabled: true,
        environmentPolicy: "non_prod_only",
        runtime: "secret_resolved",
      },
    ],
    availableActions: {
      run: true,
      explain: true,
      clickHousePreview: false,
      requestAccess: false,
    },
  });
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderWorkbench(initialEntry: string) {
  const pgTarget = buildPgCommerceTarget();
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppNavigationProvider>
          <IntlProvider locale="en" messages={enMessages}>
            <OperatorSessionProvider initialIdentity={OPERATOR_IDENTITY}>
              <ByoaCopilotProvider>
                <QueryWorkbench
                  targets={[pgTarget]}
                  pageInfo={emptyPageInfo(1)}
                  initialActiveTargetId={12}
                />
              </ByoaCopilotProvider>
            </OperatorSessionProvider>
          </IntlProvider>
        </AppNavigationProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("v1.15.0 P1 #2 ER JOIN handoff & P2 #12 catalog metadata_only readiness", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();

    listQueryExecutionsMock.mockResolvedValue({
      items: [],
      pageInfo: emptyPageInfo(0),
    });
    putQueryWorkspaceMock.mockImplementation(
      (expectedVersion: number, worksheets: unknown[]) =>
        Promise.resolve({
          version: expectedVersion + 1,
          updatedAt: "2026-12-17T08:30:00Z",
          worksheets,
        }),
    );
    getSchemaDatabasesMock.mockResolvedValue({
      targetResourceId: 12,
      defaultDatabase: "store",
      items: [{ name: "store", isDefault: true }],
      pageInfo: emptyPageInfo(1),
    });
    getSchemaSchemasMock.mockImplementation(
      (_id: number, params: { database: string }) => {
        const items =
          params.database === "store"
            ? [{ name: "public" }, { name: "sales" }]
            : [{ name: "public" }];
        return Promise.resolve({
          targetResourceId: 12,
          database: params.database,
          items,
          pageInfo: emptyPageInfo(items.length),
        });
      },
    );
    getSchemaObjectsMock.mockResolvedValue({
      targetResourceId: 12,
      database: "store",
      schema: "sales",
      items: [],
      pageInfo: emptyPageInfo(0),
    });
  });

  it("loads a non-default PG schema (store.sales) JOIN handoff cleanly into a fresh workspace without mismatch or execution", async () => {
    getQueryWorkspaceMock.mockResolvedValueOnce({
      version: 0,
      updatedAt: "2026-12-17T08:00:00Z",
      worksheets: [],
    });

    expect(
      savePendingQuerySql(PG_JOIN_SQL, OPERATOR_SCOPE, {
        targetId: 12,
        engine: "postgresql",
        database: "store",
        schema: "sales",
      }),
    ).toBe(true);

    renderWorkbench("/query?targetId=12&database=store&schema=sales");

    await waitFor(() => {
      expect(screen.getByTestId("mock-sql-editor")).toHaveValue(PG_JOIN_SQL);
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("store");
      expect(screen.getByTestId("pg-schema-select")).toHaveValue("sales");
    });

    expect(peekPendingQuerySql(OPERATOR_SCOPE)).toBeNull();
    // Exactly 1 worksheet tab in the tab bar (no stray empty SELECT 1 tab)
    expect(document.querySelectorAll('[id^="ws-tab-"]')).toHaveLength(1);
    expect(executeQueryMock).not.toHaveBeenCalled();
  });

  it("keeps an existing custom worksheet (Warehouse report on warehouse.public) untouched while opening ONE new JOIN tab on store.sales", async () => {
    const user = userEvent.setup();
    getQueryWorkspaceMock.mockResolvedValueOnce({
      version: 2,
      updatedAt: "2026-12-17T08:00:00Z",
      worksheets: [
        {
          id: "ws-warehouse",
          name: "Warehouse report",
          targetResourceId: 12,
          statement: "SELECT * FROM ledger;",
          activeDatabase: "warehouse",
          activeSchema: "public",
        },
      ],
    });

    expect(
      savePendingQuerySql(PG_JOIN_SQL, OPERATOR_SCOPE, {
        targetId: 12,
        engine: "postgresql",
        database: "store",
        schema: "sales",
      }),
    ).toBe(true);

    renderWorkbench("/query?targetId=12&database=store&schema=sales");

    // New JOIN tab opens bound to store.sales with exact JOIN SQL
    await waitFor(() => {
      expect(screen.getByTestId("mock-sql-editor")).toHaveValue(PG_JOIN_SQL);
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("store");
      expect(screen.getByTestId("pg-schema-select")).toHaveValue("sales");
    });
    expect(peekPendingQuerySql(OPERATOR_SCOPE)).toBeNull();

    // Exactly 2 worksheet tabs: original Warehouse report + 1 new JOIN tab
    const warehouseTab = screen.getByRole("tab", { name: "Warehouse report" });
    expect(warehouseTab).toBeVisible();
    expect(document.querySelectorAll('[id^="ws-tab-"]')).toHaveLength(2);

    // Switching back to Warehouse report proves its binding and SQL were NEVER modified!
    await user.click(warehouseTab);
    await waitFor(() => {
      expect(screen.getByTestId("mock-sql-editor")).toHaveValue(
        "SELECT * FROM ledger;",
      );
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("warehouse");
      expect(screen.getByTestId("pg-schema-select")).toHaveValue("public");
    });

    // Wait for debounced workspace PUT and verify Warehouse report stayed on warehouse.public!
    await waitFor(
      () => {
        expect(putQueryWorkspaceMock).toHaveBeenCalled();
      },
      { timeout: 2500 },
    );
    for (const call of putQueryWorkspaceMock.mock.calls) {
      const savedWorksheets = call[1] as Array<{
        id: string;
        activeDatabase: string | null;
        activeSchema: string | null;
        statement: string;
      }>;
      const savedWarehouse = savedWorksheets.find(
        (w) => w.id === "ws-warehouse",
      );
      expect(savedWarehouse).toEqual(
        expect.objectContaining({
          id: "ws-warehouse",
          activeDatabase: "warehouse",
          activeSchema: "public",
          statement: "SELECT * FROM ledger;",
        }),
      );
      const savedJoin = savedWorksheets.find(
        (w) => w.id !== "ws-warehouse" && w.statement === PG_JOIN_SQL,
      );
      expect(savedJoin).toEqual(
        expect.objectContaining({
          activeDatabase: "store",
          activeSchema: "sales",
          statement: PG_JOIN_SQL,
        }),
      );
    }

    expect(executeQueryMock).not.toHaveBeenCalled();
  });

  it("blocks safely at the 32-tab limit without rebinding Warehouse report, keeps pending JOIN in storage, and opens cleanly on Retry", async () => {
    const user = userEvent.setup();
    const thirtyTwoTabs = Array.from({ length: 32 }, (_, idx) => ({
      id: idx === 0 ? "ws-warehouse" : `ws-${idx + 1}`,
      name: idx === 0 ? "Warehouse report" : `Tab ${idx + 1}`,
      targetResourceId: 12,
      statement: idx === 0 ? "SELECT * FROM ledger;" : `SELECT ${idx + 1};`,
      activeDatabase: "warehouse",
      activeSchema: "public",
    }));

    getQueryWorkspaceMock.mockResolvedValueOnce({
      version: 5,
      updatedAt: "2026-12-17T08:00:00Z",
      worksheets: thirtyTwoTabs,
    });

    expect(
      savePendingQuerySql(PG_JOIN_SQL, OPERATOR_SCOPE, {
        targetId: 12,
        engine: "postgresql",
        database: "store",
        schema: "sales",
      }),
    ).toBe(true);

    renderWorkbench("/query?targetId=12&database=store&schema=sales");

    expect(
      await screen.findByTestId("workbench-handoff-tab-limit"),
    ).toBeVisible();
    // Warehouse report stays untouched on warehouse.public!
    expect(screen.getByTestId("mock-sql-editor")).toHaveValue(
      "SELECT * FROM ledger;",
    );
    expect(screen.getByTestId("pg-connection-select")).toHaveValue("warehouse");
    expect(screen.getByTestId("pg-schema-select")).toHaveValue("public");
    // Pending JOIN stays retained in sessionStorage!
    expect(peekPendingQuerySql(OPERATOR_SCOPE)?.sql).toBe(PG_JOIN_SQL);

    // Close Tab 2, click Retry -> JOIN opens cleanly on store.sales!
    await user.click(screen.getByRole("tab", { name: "Tab 2" }));
    await user.click(screen.getByRole("button", { name: /close tab 2/i }));
    const confirmClose = screen.queryByRole("button", {
      name: /close worksheet/i,
    });
    if (confirmClose) {
      await user.click(confirmClose);
    }

    await user.click(screen.getByTestId("workbench-handoff-retry"));
    await waitFor(() => {
      expect(screen.queryByTestId("workbench-handoff-tab-limit")).toBeNull();
      expect(screen.getByTestId("mock-sql-editor")).toHaveValue(PG_JOIN_SQL);
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("store");
      expect(screen.getByTestId("pg-schema-select")).toHaveValue("sales");
    });
    expect(peekPendingQuerySql(OPERATOR_SCOPE)).toBeNull();
    expect(executeQueryMock).not.toHaveBeenCalled();
  });

  it("retains mismatched pending SQL and keeps Warehouse report untouched when binding schema disagrees with URL", async () => {
    const user = userEvent.setup();
    getQueryWorkspaceMock.mockResolvedValueOnce({
      version: 2,
      updatedAt: "2026-12-17T08:00:00Z",
      worksheets: [
        {
          id: "ws-warehouse",
          name: "Warehouse report",
          targetResourceId: 12,
          statement: "SELECT * FROM ledger;",
          activeDatabase: "warehouse",
          activeSchema: "public",
        },
      ],
    });

    // Pending SQL bound to a different schema ("finance") than URL ("sales")
    expect(
      savePendingQuerySql(PG_JOIN_SQL, OPERATOR_SCOPE, {
        targetId: 12,
        engine: "postgresql",
        database: "store",
        schema: "finance",
      }),
    ).toBe(true);

    renderWorkbench("/query?targetId=12&database=store&schema=sales");

    // Must NOT load the mismatched SQL; must retain storage and surface targetMismatch
    await waitFor(() => {
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("store");
      expect(screen.getByTestId("pg-schema-select")).toHaveValue("sales");
    });
    expect(screen.getByTestId("mock-sql-editor")).not.toHaveValue(PG_JOIN_SQL);
    expect(peekPendingQuerySql(OPERATOR_SCOPE)?.sql).toBe(PG_JOIN_SQL);
    expect(
      await screen.findByText(enMessages.queryWorkbench.sqlFile.targetMismatch),
    ).toBeVisible();

    // Original Warehouse report tab must remain completely untouched
    await user.click(screen.getByRole("tab", { name: "Warehouse report" }));
    await waitFor(() => {
      expect(screen.getByTestId("mock-sql-editor")).toHaveValue(
        "SELECT * FROM ledger;",
      );
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("warehouse");
      expect(screen.getByTestId("pg-schema-select")).toHaveValue("public");
    });
    expect(executeQueryMock).not.toHaveBeenCalled();
  });

  it("P2 #12: renders localized label for metadata_only readiness and unknown engine in QueryCatalogSearch", async () => {
    searchSchemaCatalogMock.mockResolvedValue({
      items: [
        {
          targetId: 55,
          displayName: "Archive Catalog",
          engine: "unknown",
          environment: "staging",
          readiness: "metadata_only",
          database: "archive",
          object: "legacy_orders",
          kind: "table",
        },
      ],
      skipped: [],
      targetsChecked: 1,
      targetLimit: 20,
      truncated: false,
    });

    const user = userEvent.setup();
    const { unmount } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryCatalogSearch onSelect={vi.fn()} />
      </IntlProvider>,
    );

    await user.click(
      screen.getByRole("button", { name: /find tables and columns/i }),
    );
    await user.type(screen.getByRole("textbox"), "legacy");
    await user.click(screen.getByRole("button", { name: /^search$/i }));

    expect(await screen.findByText(/Metadata only/)).toBeVisible();
    expect(screen.queryByText(/readinessValues\.metadata_only/)).toBeNull();
    unmount();

    render(
      <IntlProvider locale="zh-CN" messages={zhMessages}>
        <QueryCatalogSearch onSelect={vi.fn()} />
      </IntlProvider>,
    );
    await user.click(screen.getByRole("button", { name: /查找表和字段/i }));
    await user.type(screen.getByRole("textbox"), "legacy");
    await user.click(screen.getByRole("button", { name: /^搜索$/i }));

    expect(await screen.findByText(/仅元数据/)).toBeVisible();
    expect(screen.queryByText(/readinessValues\.metadata_only/)).toBeNull();
  });
});
