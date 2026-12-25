import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockOperatorSession,
  listFavoriteTablesMock,
  listCatalogNotesMock,
  upsertCatalogNoteMock,
  searchDataDictionaryMock,
  getQueryTargetsMock,
  getSchemaDatabasesMock,
  getSchemaSchemasMock,
  computeSchemaDiffMock,
  listPublicTeamsMock,
} = vi.hoisted(() => ({
  mockOperatorSession: vi.fn(),
  listFavoriteTablesMock: vi.fn(),
  listCatalogNotesMock: vi.fn(),
  upsertCatalogNoteMock: vi.fn(),
  searchDataDictionaryMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  getSchemaDatabasesMock: vi.fn(),
  getSchemaSchemasMock: vi.fn(),
  computeSchemaDiffMock: vi.fn(),
  listPublicTeamsMock: vi.fn(),
}));

let currentSearchParams = new URLSearchParams();

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/databases/dictionary",
  useSearchParams: () => currentSearchParams,
}));

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: () => mockOperatorSession(),
}));

vi.mock("@/services/data-dictionary", () => ({
  listFavoriteTables: (...args: unknown[]) => listFavoriteTablesMock(...args),
  listCatalogNotes: (...args: unknown[]) => listCatalogNotesMock(...args),
  searchDataDictionary: (...args: unknown[]) =>
    searchDataDictionaryMock(...args),
  addFavoriteTable: vi.fn(),
  removeFavoriteTable: vi.fn(),
  upsertCatalogNote: (...args: unknown[]) => upsertCatalogNoteMock(...args),
  deleteCatalogNote: vi.fn(),
  getDatabaseERGraph: vi.fn(),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: (...args: unknown[]) => getSchemaDatabasesMock(...args),
  getSchemaSchemas: (...args: unknown[]) => getSchemaSchemasMock(...args),
  getSchemaObjects: vi.fn().mockResolvedValue({ items: [] }),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: (...args: unknown[]) => listPublicTeamsMock(...args),
}));

vi.mock("@/services/v110-schema-diff", () => ({
  computeSchemaDiff: (...args: unknown[]) => computeSchemaDiffMock(...args),
  createChangeFromSchemaDiff: vi.fn(),
}));

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-diagnostics")
  >("@/services/db-diagnostics");
  return {
    ...actual,
    getDatabaseTableLifecycle: vi.fn(),
    getDatabaseWorkload: vi.fn(),
  };
});

import { DataDictionaryConsole } from "@/components/databases/dictionary/data-dictionary-console";
import { DataDictionaryLifecyclePanel } from "@/components/databases/dictionary/data-dictionary-lifecycle-panel";
import { SchemaDiffWorkbench } from "@/components/databases/schema-diff/schema-diff-workbench";
import { DBDiagWorkloadTab } from "@/components/db-diagnostics/db-diag-workload-tab";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  getDatabaseTableLifecycle,
  getDatabaseWorkload,
} from "@/services/db-diagnostics";
import type {
  DBTableLifecycleResponse,
  DBWorkloadAttributionResponse,
} from "@/types/db-diagnostics";
import type { QueryTarget } from "@/types/query-target";
import type { SchemaDiffResponse } from "@/types/v110-schema-diff";

const mockLifecycle = vi.mocked(getDatabaseTableLifecycle);
const mockWorkload = vi.mocked(getDatabaseWorkload);

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function makeTarget(id: number, name: string, db = "shop_demo"): QueryTarget {
  return {
    resourceId: id,
    resourceName: name,
    displayName: name,
    resourceType: "database_instance",
    connectionContext: {
      environment: "production",
      owner: "core",
      engine: "mysql",
      host: "10.0.0.10",
      port: 3306,
    },
    connections: [
      {
        database: db,
        defaultSchema: "",
        enabled: true,
        environmentPolicy: "all_environments",
      },
    ],
    capability: {
      queryKind: "sql",
      editorMode: "sql",
      languageLabel: "MySQL",
    },
    readiness: "ready",
    missingFields: [],
    governance: {
      executionEnabled: true,
      credentialState: "configured",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: true,
      export: false,
      saveSheet: true,
      requestAccess: false,
    },
    schemaPreview: [],
  };
}

function buildLifecycleResponse(
  overrides: Partial<DBTableLifecycleResponse> = {},
): DBTableLifecycleResponse {
  return {
    resourceId: 102,
    resourceName: "Shop Demo MySQL",
    engine: "mysql",
    targetGeneration: 1,
    databaseName: "shop_demo",
    tableName: "orders",
    days: 30,
    capabilityStatus: "available",
    capabilityReason: null,
    storageSummary: {
      currentDataBytes: 419430400,
      currentIndexBytes: 167772160,
      currentFreeOrDeadBytes: 52428800,
      currentEstimatedRows: 1240000,
      currentBloatRatioPct: 11.1,
      estimatedDailyGrowthBytes: 16777216,
      series: [
        {
          capturedAt: "2026-12-20T00:00:00Z",
          dataBytes: 360000000,
          indexBytes: 140000000,
          freeOrDeadBytes: 40000000,
          estimatedRows: 1100000,
          bloatRatioPct: 10.0,
        },
        {
          capturedAt: "2026-12-24T00:00:00Z",
          dataBytes: 419430400,
          indexBytes: 167772160,
          freeOrDeadBytes: 52428800,
          estimatedRows: 1240000,
          bloatRatioPct: 11.1,
        },
      ],
    },
    schemaVersions: [
      {
        id: 12,
        versionNumber: 2,
        capturedAt: "2026-12-23T08:00:00Z",
        canonicalDdlSha256: "abc123",
        canonicalDdl:
          "CREATE TABLE `orders` (`id` bigint, `discount_cents` bigint NOT NULL DEFAULT '0')",
        previousVersionNumber: 1,
        diffLines: [
          { kind: "context", line: "  `status` varchar(32) NOT NULL," },
          {
            kind: "removed",
            line: "  `legacy_code` varchar(16) NULL,",
          },
          {
            kind: "added",
            line: "  `discount_cents` bigint NOT NULL DEFAULT '0',",
          },
        ],
        addedLines: 1,
        removedLines: 1,
      },
    ],
    events: [
      {
        id: "schema_change:12",
        eventType: "schema_change",
        occurredAt: "2026-12-23T08:00:00Z",
        title: "Schema v2 (+1 / -1 lines)",
        status: "captured",
        actorLabel: null,
        summary: "Normalized DDL changed (volatile AUTO_INCREMENT excluded).",
        href: "/databases/schema-diff",
        schemaVersionNumber: 2,
      },
      {
        id: "sql_rollout:55",
        eventType: "sql_rollout",
        occurredAt: "2026-12-23T07:55:00Z",
        title: "Add discount_cents column rollout",
        status: "succeeded",
        actorLabel: "alice@example.com",
        summary: "Executed gh-ost online DDL rollout.",
        href: "/changes/55",
        schemaVersionNumber: null,
      },
    ],
    upstreamServices: [
      {
        resourceId: 205,
        displayName: "Checkout API",
        resourceType: "service",
        environmentSlug: "staging",
        owningTeamName: "Core Commerce",
        hopDistance: 1,
        restricted: false,
      },
      {
        resourceId: 999,
        displayName: null,
        resourceType: null,
        environmentSlug: null,
        owningTeamName: null,
        hopDistance: 2,
        restricted: true,
      },
    ],
    upstreamServicesTruncated: false,
    ...overrides,
  };
}

describe("v1.22.0 Single-Table Full Lifecycle Timeline & Deep-Link Handoffs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = new URLSearchParams();
    mockOperatorSession.mockReturnValue({
      loading: false,
      authenticated: true,
      identity: {
        userId: 1,
        email: "admin@example.com",
        displayName: "Admin",
        role: "admin",
      },
    });
    listFavoriteTablesMock.mockResolvedValue({ items: [] });
    listCatalogNotesMock.mockResolvedValue({ items: [] });
    searchDataDictionaryMock.mockResolvedValue({
      items: [],
      skipped: [],
      targetsChecked: 0,
      targetLimit: 20,
      truncated: false,
    });
    getQueryTargetsMock.mockResolvedValue({
      items: [makeTarget(102, "Shop Demo MySQL", "shop_demo")],
      pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
    });
    getSchemaDatabasesMock.mockResolvedValue({
      items: [{ name: "shop_demo", isDefault: true }],
    });
    getSchemaSchemasMock.mockResolvedValue({ items: [] });
    listPublicTeamsMock.mockResolvedValue({ items: [] });
  });

  it("honors ?panel=lifecycle deep link in DataDictionaryConsole and renders SVG curve, restricted upstream stubs, event filters, and expandable DDL diff", async () => {
    const user = userEvent.setup();
    currentSearchParams = new URLSearchParams(
      "targetId=102&database=shop_demo&table=orders&panel=lifecycle",
    );
    mockLifecycle.mockResolvedValue(buildLifecycleResponse());

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryConsole />
        </IntlProvider>
      </QueryClientProvider>,
    );

    const lifecycleTab = await screen.findByTestId(
      "dictionary-inspector-tab-lifecycle",
    );
    expect(lifecycleTab).toHaveAttribute("aria-selected", "true");

    const panel = await screen.findByTestId("dictionary-lifecycle-panel");
    expect(panel).toHaveAttribute("data-table", "orders");

    // Storage KPIs & SVG curve
    expect(
      await screen.findByTestId("lifecycle-storage-svg"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("lifecycle-storage-section")).toHaveTextContent(
      "1,240,000",
    );

    // Upstream services: visible link for in-scope service, lock stub (no link) for restricted:true
    const inScopeLink = screen.getByTestId("lifecycle-upstream-service-205");
    expect(inScopeLink).toHaveAttribute("href", "/resources/205");
    expect(inScopeLink).toHaveTextContent("Checkout API");

    const restrictedStub = screen.getByTestId(
      "lifecycle-upstream-restricted-999",
    );
    expect(restrictedStub.tagName).toBe("SPAN");
    expect(restrictedStub).toHaveTextContent("Restricted service");
    expect(restrictedStub.querySelector("a")).toBeNull();

    // Expand GitHub-style DDL line diff on schema_change event
    const toggleBtn = screen.getByTestId("lifecycle-toggle-diff-2");
    await user.click(toggleBtn);
    const diffBox = screen.getByTestId("lifecycle-ddl-diff-2");
    expect(diffBox).toHaveTextContent("discount_cents");
    expect(diffBox.querySelector('[data-diff-kind="added"]')).not.toBeNull();
    expect(diffBox.querySelector('[data-diff-kind="removed"]')).not.toBeNull();
    expect(diffBox.querySelector('[data-diff-kind="context"]')).not.toBeNull();

    // Filter events by sql_rollout
    await user.click(screen.getByTestId("lifecycle-event-filter-sql_rollout"));
    expect(
      screen.getByTestId("lifecycle-event-sql_rollout:55"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("lifecycle-event-link-sql_rollout:55"),
    ).toHaveAttribute("href", "/changes/55");
    expect(
      screen.queryByTestId("lifecycle-event-schema_change:12"),
    ).toBeNull();
  });

  it("resets timeframe, event filter, and expanded diffs cleanly when switching selected table", async () => {
    const user = userEvent.setup();
    mockLifecycle
      .mockResolvedValueOnce(buildLifecycleResponse({ tableName: "orders" }))
      .mockResolvedValueOnce(
        buildLifecycleResponse({ tableName: "orders", days: 90 }),
      )
      .mockResolvedValueOnce(
        buildLifecycleResponse({ tableName: "payments", days: 30 }),
      );

    const qc = makeQueryClient();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryLifecyclePanel
            resourceId={102}
            database="shop_demo"
            table="orders"
            engine="mysql"
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await screen.findByTestId("lifecycle-storage-svg");
    await user.click(screen.getByTestId("lifecycle-days-90"));
    await waitFor(() =>
      expect(mockLifecycle).toHaveBeenCalledWith(
        102,
        expect.objectContaining({ table: "orders", days: 90 }),
        expect.anything(),
      ),
    );
    await user.click(screen.getByTestId("lifecycle-toggle-diff-2"));
    expect(screen.getByTestId("lifecycle-ddl-diff-2")).toBeInTheDocument();
    await user.click(screen.getByTestId("lifecycle-event-filter-sql_rollout"));

    // Switch table -> days resets to 30, filter resets to all, expanded diffs reset
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryLifecyclePanel
            resourceId={102}
            database="shop_demo"
            table="payments"
            engine="mysql"
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(mockLifecycle).toHaveBeenLastCalledWith(
        102,
        expect.objectContaining({ table: "payments", days: 30 }),
        expect.anything(),
      ),
    );
    expect(
      await screen.findByTestId("lifecycle-event-filter-all"),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("lifecycle-days-30")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByTestId("lifecycle-ddl-diff-2")).toBeNull();
  });

  it("renders Lifecycle deep-link buttons on DBDiagWorkloadTab ranked table rows", async () => {
    const workloadRes: DBWorkloadAttributionResponse = {
      resourceId: 102,
      resourceName: "Shop Demo MySQL",
      engine: "mysql",
      targetGeneration: 1,
      window: "1h",
      from: "2026-12-24T11:00:00Z",
      to: "2026-12-24T12:00:00Z",
      op: "all",
      metric: "rows_affected",
      capabilityStatus: "available",
      capabilityReason: null,
      wholeInstanceRedacted: false,
      counterResetDetected: false,
      sampleCount: 5,
      latestCapturedAt: "2026-12-24T11:55:00Z",
      binlogIntegration: {
        configured: false,
        provider: null,
        recommendedFrom: "",
        recommendedTo: "",
        focusTable: null,
      },
      series: [],
      replicationLagSeries: [],
      timelineMarkers: [],
      tables: [
        {
          tableKey: "shop_demo.orders",
          databaseName: "shop_demo",
          tableName: "orders",
          dominantOp: "update",
          rowsAffected: 12000,
          qps: 45.2,
          totalLatencyMs: 850,
          rowsExamined: 30000,
          writeSharePct: 68.4,
          surgeRatio: 3.2,
          attributionSource: "hybrid",
          topDigests: [],
        },
      ],
      replicationLagCulprits: [],
    };
    mockWorkload.mockResolvedValueOnce(workloadRes);

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagWorkloadTab
            resourceId={102}
            engine="mysql"
            targetGeneration={1}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    const lifecycleLink = await screen.findByTestId(
      "workload-lifecycle-shop_demo.orders",
    );
    expect(lifecycleLink).toHaveAttribute(
      "href",
      "/databases/dictionary?targetId=102&database=shop_demo&table=orders&panel=lifecycle",
    );
  });

  it("renders Lifecycle deep-link buttons on SchemaDiffWorkbench diffed table headers", async () => {
    const user = userEvent.setup();
    getQueryTargetsMock.mockResolvedValue({
      items: [
        makeTarget(1, "staging-mysql", "app_db"),
        makeTarget(2, "prod-mysql", "app_db"),
      ],
      pageInfo: { page: 1, pageSize: 100, totalItems: 2, totalPages: 1 },
    });
    getSchemaDatabasesMock.mockResolvedValue({
      items: [{ name: "app_db", isDefault: true }],
    });

    const diffRes: SchemaDiffResponse = {
      contractVersion: "v1.10.0-schema-diff-1",
      engineFamily: "mysql",
      includeDestructive: false,
      source: {
        targetResourceId: 1,
        displayName: "staging-mysql",
        engine: "mysql",
        database: "app_db",
        tableCount: 1,
      },
      target: {
        targetResourceId: 2,
        displayName: "prod-mysql",
        engine: "mysql",
        database: "app_db",
        tableCount: 1,
      },
      sourceTruncated: false,
      targetTruncated: false,
      truncated: false,
      tablesMissingInTarget: 0,
      tablesModified: 1,
      tablesExtraInTarget: 0,
      diffSha256: "sha-123",
      tableDiffs: [
        {
          tableName: "orders",
          status: "modified",
          destructive: false,
          summaryMessages: ["1 column added"],
          sourceCreateSql: "CREATE TABLE `orders` (`id` bigint, `note` text);",
          targetCreateSql: "CREATE TABLE `orders` (`id` bigint);",
        },
      ],
      statements: [],
    };
    computeSchemaDiffMock.mockResolvedValueOnce(diffRes);

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <SchemaDiffWorkbench />
      </IntlProvider>,
    );

    const runBtn = await screen.findByTestId("schema-diff-run-button");
    await waitFor(() => expect(runBtn).toBeEnabled());
    await user.click(runBtn);

    const tableHeader = await screen.findByTestId("schema-diff-table-orders");
    const lifecycleLink = within(tableHeader).getByTestId(
      "schema-diff-lifecycle-orders",
    );
    expect(lifecycleLink).toHaveAttribute(
      "href",
      "/databases/dictionary?targetId=2&database=app_db&table=orders&panel=lifecycle",
    );
  });

  // ==========================================================================
  // Independent Review Regression Tests (P1 #5, P1 #6, P2 #2)
  // ==========================================================================

  it("P1 #5: evicts older-generation sibling cached windows on rebind refresh (inside 10s staleTime) and collapses expanded diffs", async () => {
    const user = userEvent.setup();
    const gen1Res = (days: number) =>
      buildLifecycleResponse({
        targetGeneration: 1,
        days,
        events: [
          {
            id: "schema_change:12",
            eventType: "schema_change",
            occurredAt: "2026-12-23T08:00:00Z",
            title: "Gen1 Schema v2",
            status: "captured",
            actorLabel: null,
            summary: "Gen1 event",
            href: "/databases/schema-diff",
            schemaVersionNumber: 2,
          },
        ],
      });
    const gen2Res = (days: number) =>
      buildLifecycleResponse({
        targetGeneration: 2,
        days,
        events: [
          {
            id: "sql_rollout:99",
            eventType: "sql_rollout",
            occurredAt: "2026-12-24T11:00:00Z",
            title: "Gen2 Fresh Rollout",
            status: "succeeded",
            actorLabel: "bob@example.com",
            summary: "Gen2 event after rebind",
            href: "/changes/99",
            schemaVersionNumber: null,
          },
        ],
      });

    mockLifecycle
      .mockResolvedValueOnce(gen1Res(30)) // initial 30d (gen 1)
      .mockResolvedValueOnce(gen1Res(90)) // switch to 90d (gen 1)
      .mockResolvedValueOnce(gen2Res(90)) // refresh 90d -> gen 2!
      .mockResolvedValueOnce(gen2Res(30)); // switch back to 30d -> must fetch fresh gen 2

    // Use 10s staleTime matching lib/query-client.ts
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 10_000 } },
    });

    render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryLifecyclePanel
            resourceId={102}
            database="shop_demo"
            table="orders"
            engine="mysql"
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // 1. Load 30d (gen 1) and expand DDL diff
    expect(await screen.findByText("Gen1 Schema v2")).toBeInTheDocument();
    await user.click(screen.getByTestId("lifecycle-toggle-diff-2"));
    expect(screen.getByTestId("lifecycle-ddl-diff-2")).toBeInTheDocument();

    // 2. Switch to 90d (gen 1)
    await user.click(screen.getByTestId("lifecycle-days-90"));
    await waitFor(() => expect(mockLifecycle).toHaveBeenCalledTimes(2));

    // 3. Refresh 90d -> returns gen 2 -> evicts gen-1 30d cache and resets expanded diffs
    await user.click(screen.getByTestId("lifecycle-refresh-btn"));
    expect(await screen.findByText("Gen2 Fresh Rollout")).toBeInTheDocument();
    expect(screen.queryByText("Gen1 Schema v2")).toBeNull();
    expect(screen.queryByTestId("lifecycle-ddl-diff-2")).toBeNull();

    // 4. Switch back to 30d within the 10s staleTime -> ZERO gen-1 events shown, fresh gen-2 fetched!
    await user.click(screen.getByTestId("lifecycle-days-30"));
    await waitFor(() => expect(mockLifecycle).toHaveBeenCalledTimes(4));
    expect(await screen.findByText("Gen2 Fresh Rollout")).toBeInTheDocument();
    expect(screen.queryByText("Gen1 Schema v2")).toBeNull();
  });

  it("P1 #6: cold-mount PostgreSQL deep link (?database=shop&schema=public&table=orders&panel=lifecycle) sends database=public on the very first request", async () => {
    currentSearchParams = new URLSearchParams(
      "targetId=102&database=shop&schema=public&table=orders&panel=lifecycle",
    );

    // Delay async target discovery so engine is initially empty on cold mount
    let resolveTargets!: (value: {
      items: QueryTarget[];
      pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number };
    }) => void;
    const targetsPromise = new Promise<{
      items: QueryTarget[];
      pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number };
    }>((res) => {
      resolveTargets = res;
    });
    getQueryTargetsMock.mockImplementationOnce(() => targetsPromise);

    mockLifecycle.mockResolvedValue(
      buildLifecycleResponse({
        engine: "postgresql",
        databaseName: "public",
        tableName: "orders",
      }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryConsole />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(mockLifecycle).toHaveBeenCalledTimes(1));
    // Very first GET MUST request database="public" (NOT "shop")!
    expect(mockLifecycle).toHaveBeenNthCalledWith(
      1,
      102,
      expect.objectContaining({
        database: "public",
        table: "orders",
        days: 30,
      }),
      expect.anything(),
    );

    // Resolve async target discovery as PostgreSQL -> still no bogus database="shop" fetch
    const pgTarget: QueryTarget = {
      ...makeTarget(102, "Shop PG", "shop"),
      connectionContext: {
        environment: "production",
        owner: "core",
        engine: "postgresql",
        host: "10.0.0.20",
        port: 5432,
      },
      connections: [
        {
          database: "shop",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments",
        },
      ],
    };
    resolveTargets({
      items: [pgTarget],
      pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
    });

    await waitFor(() =>
      expect(screen.getByTestId("lifecycle-storage-svg")).toBeInTheDocument(),
    );
    for (const call of mockLifecycle.mock.calls) {
      expect(call[1].database).toBe("public");
    }
  });

  it("P2 #2: switches lifecycle chart to Estimated Rows mode on its own Y-axis scale when bytes stay flat but rows double", async () => {
    const user = userEvent.setup();
    mockLifecycle.mockResolvedValueOnce(
      buildLifecycleResponse({
        storageSummary: {
          currentDataBytes: 524288000,
          currentIndexBytes: 0,
          currentFreeOrDeadBytes: 0,
          currentEstimatedRows: 2000000,
          currentBloatRatioPct: 0,
          estimatedDailyGrowthBytes: 0,
          series: [
            {
              capturedAt: "2026-12-20T00:00:00Z",
              dataBytes: 524288000,
              indexBytes: 0,
              freeOrDeadBytes: 0,
              estimatedRows: 1000000,
              bloatRatioPct: 0,
            },
            {
              capturedAt: "2026-12-24T00:00:00Z",
              dataBytes: 524288000,
              indexBytes: 0,
              freeOrDeadBytes: 0,
              estimatedRows: 2000000,
              bloatRatioPct: 0,
            },
          ],
        },
      }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryLifecyclePanel
            resourceId={102}
            database="shop_demo"
            table="orders"
            engine="mysql"
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    const svg = await screen.findByTestId("lifecycle-storage-svg");
    expect(svg).toHaveAttribute("data-metric", "bytes");

    // Switch to Estimated Rows
    await user.click(screen.getByTestId("lifecycle-chart-metric-rows"));
    expect(screen.getByTestId("lifecycle-chart-metric-rows")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(svg).toHaveAttribute("data-metric", "rows");
    expect(svg).toHaveAttribute(
      "aria-label",
      "Table estimated row count trend chart",
    );

    // Row polyline plots two distinct Y coordinates (1M vs 2M -> non-flat!)
    const rowsPolyline = screen.getByTestId("lifecycle-rows-polyline");
    const pointsAttr = rowsPolyline.getAttribute("points") ?? "";
    const ys = pointsAttr
      .trim()
      .split(/\s+/)
      .map((pair) => Number(pair.split(",")[1]));
    expect(ys).toHaveLength(2);
    expect(ys[0]).not.toBe(ys[1]);
    expect(ys[1]).toBeLessThan(ys[0]); // 2M is plotted higher (smaller SVG y) than 1M
    expect(svg).toHaveTextContent("2.0M");
    expect(svg).toHaveTextContent("1.0M");
  });

  // ==========================================================================
  // v1.22.1 Regression Tests (Issues #2, #5a, #5c)
  // ==========================================================================

  it("v1.22.1 Issues #2 & #5a: localizes lifecycle statuses & events in zh-CN (PG-aware schema copy) and scrolls DDL diff horizontally without break-all", async () => {
    const user = userEvent.setup();
    mockLifecycle.mockResolvedValueOnce(
      buildLifecycleResponse({
        resourceId: 103,
        resourceName: "Analytics PG",
        engine: "postgresql",
        databaseName: "public",
        tableName: "orders",
        schemaVersions: [
          {
            id: 22,
            versionNumber: 2,
            capturedAt: "2026-12-24T08:00:00Z",
            canonicalDdlSha256: "sha-v2",
            canonicalDdl:
              'CREATE TABLE "public"."orders" ("id" bigint NOT NULL, "discount_cents" bigint NOT NULL DEFAULT 0);',
            previousVersionNumber: 1,
            diffLines: [
              { kind: "context", line: '  "id" bigint NOT NULL,' },
              {
                kind: "added",
                line: '  "discount_cents" bigint NOT NULL DEFAULT 0',
              },
            ],
            addedLines: 1,
            removedLines: 0,
          },
          {
            id: 21,
            versionNumber: 1,
            capturedAt: "2026-12-20T08:00:00Z",
            canonicalDdlSha256: "sha-v1",
            canonicalDdl:
              'CREATE TABLE "public"."orders" ("id" bigint NOT NULL);',
            previousVersionNumber: null,
            diffLines: [],
            addedLines: 0,
            removedLines: 0,
          },
        ],
        events: [
          {
            id: "schema_change:22",
            eventType: "schema_change",
            occurredAt: "2026-12-24T08:00:00Z",
            title: "Schema v2 (+1 / -0 lines)",
            status: "captured",
            actorLabel: null,
            summary:
              "Normalized DDL changed (volatile AUTO_INCREMENT excluded).",
            href: "/databases/schema-diff",
            schemaVersionNumber: 2,
          },
          {
            id: "schema_change:21",
            eventType: "schema_change",
            occurredAt: "2026-12-20T08:00:00Z",
            title: "Schema v1 captured",
            status: "captured",
            actorLabel: null,
            summary:
              "Baseline canonical CREATE TABLE DDL captured (volatile options excluded).",
            href: "/databases/schema-diff",
            schemaVersionNumber: 1,
          },
          {
            id: "sql_change:5",
            eventType: "sql_change",
            occurredAt: "2026-12-23T09:00:00Z",
            title: "CHG-000005 · database_ddl (pending_approval)",
            status: "pending_approval",
            actorLabel: "Alice",
            summary:
              "Governed database_ddl change (medium risk, status pending_approval).",
            href: "/changes/5",
            schemaVersionNumber: null,
          },
          {
            id: "disclosure_policy:9",
            eventType: "disclosure_policy",
            occurredAt: "2026-12-22T10:00:00Z",
            title: "Disclosure policy created (phone)",
            status: "active",
            actorLabel: "Admin",
            summary:
              "Column phone disclosure mode set to masked (query.disclosure_policy.created).",
            href: "/query?targetId=103",
            schemaVersionNumber: null,
          },
        ],
      }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <DataDictionaryLifecyclePanel
            resourceId={103}
            database="analytics_demo"
            schema="public"
            table="orders"
            engine="postgresql"
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    const v2Event = await screen.findByTestId("lifecycle-event-schema_change:22");
    expect(v2Event).toHaveTextContent("已采集");
    expect(v2Event).toHaveTextContent("表结构变更 v2（+1 / -0 行）");
    expect(v2Event).toHaveTextContent("规范化表结构已变更（已排除易变表选项）。");

    const v1Event = screen.getByTestId("lifecycle-event-schema_change:21");
    expect(v1Event).toHaveTextContent("已采集表结构基线 v1");
    expect(v1Event).toHaveTextContent(
      "已采集规范化 CREATE TABLE 基线（已排除易变表选项）。",
    );

    const sqlEvent = screen.getByTestId("lifecycle-event-sql_change:5");
    expect(sqlEvent).toHaveTextContent("待审批");
    expect(sqlEvent).toHaveTextContent("CHG-000005 · 数据库 DDL（待审批）");
    expect(sqlEvent).toHaveTextContent(
      "受治理变更（类型：数据库 DDL，风险：中，状态：待审批）。",
    );

    const discEvent = screen.getByTestId("lifecycle-event-disclosure_policy:9");
    expect(discEvent).toHaveTextContent("生效中");
    expect(discEvent).toHaveTextContent("已创建脱敏策略（phone）");
    expect(discEvent).toHaveTextContent(
      "列 phone 的脱敏模式已设为 masked（query.disclosure_policy.created）。",
    );

    // Issue #5a: Expand diff & initial snapshot -> horizontal scroll, no break-all mid-word wrap
    await user.click(screen.getByTestId("lifecycle-toggle-diff-2"));
    const diffBox = screen.getByTestId("lifecycle-ddl-diff-2");
    const tableEl = diffBox.querySelector("table")!;
    expect(tableEl.className).toContain("min-w-full");
    const addedRow = diffBox.querySelector('[data-diff-kind="added"]')!;
    const lineCell = addedRow.querySelectorAll("td")[1];
    expect(lineCell.className).toContain("whitespace-pre");
    expect(lineCell.className).not.toContain("break-all");
    expect(lineCell.className).not.toContain("whitespace-pre-wrap");

    await user.click(screen.getByTestId("lifecycle-toggle-diff-1"));
    const snapshotBox = screen.getByTestId("lifecycle-ddl-diff-1");
    const preEl = snapshotBox.querySelector("pre")!;
    expect(preEl.className).toContain("overflow-x-auto");
    expect(preEl.className).toContain("whitespace-pre");
    expect(preEl.className).not.toContain("break-all");
    expect(preEl.className).not.toContain("whitespace-pre-wrap");
  });

  it("v1.22.1 Issue #5c: PostgreSQL cold-mount deep link (?targetId=103&database=public&table=orders&panel=lifecycle) highlights left-list row, hydrates business note, and avoids duplicate lifecycle calls", async () => {
    const user = userEvent.setup();
    currentSearchParams = new URLSearchParams(
      "targetId=103&database=public&table=orders&panel=lifecycle",
    );

    const pgNote = {
      id: 77,
      resourceId: 103,
      resourceDisplayName: "Analytics PG",
      engine: "postgresql",
      environment: "production",
      database: "analytics_demo",
      schema: "public",
      table: "orders",
      column: "",
      businessNote: "Core analytics PG orders ledger",
      tags: ["finance"],
      updatedByUserId: 1,
      updatedByName: "Admin",
      createdAt: "2026-12-20T00:00:00Z",
      updatedAt: "2026-12-24T00:00:00Z",
    };

    listCatalogNotesMock.mockImplementation(
      async (params?: {
        resourceId?: number;
        database?: string;
        schema?: string;
        table?: string;
      }) => {
        if (!params || !params.resourceId) {
          return { items: [pgNote] };
        }
        if (
          params.resourceId === 103 &&
          params.database === "analytics_demo" &&
          params.schema === "public" &&
          params.table === "orders"
        ) {
          return { items: [pgNote] };
        }
        return { items: [] };
      },
    );

    // Delay async target discovery so cold mount begins with empty targets
    let resolveTargets!: (value: {
      items: QueryTarget[];
      pageInfo: {
        page: number;
        pageSize: number;
        totalItems: number;
        totalPages: number;
      };
    }) => void;
    const targetsPromise = new Promise<{
      items: QueryTarget[];
      pageInfo: {
        page: number;
        pageSize: number;
        totalItems: number;
        totalPages: number;
      };
    }>((res) => {
      resolveTargets = res;
    });
    getQueryTargetsMock.mockImplementationOnce(() => targetsPromise);

    mockLifecycle.mockResolvedValue(
      buildLifecycleResponse({
        resourceId: 103,
        resourceName: "Analytics PG",
        engine: "postgresql",
        databaseName: "public",
        tableName: "orders",
      }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryConsole />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Initial lifecycle request hits database="public" immediately
    await waitFor(() => expect(mockLifecycle).toHaveBeenCalledTimes(1));
    expect(mockLifecycle).toHaveBeenNthCalledWith(
      1,
      103,
      expect.objectContaining({ database: "public", table: "orders", days: 30 }),
      expect.anything(),
    );

    // Resolve PostgreSQL target metadata -> normalizes selectedItem to analytics_demo.public.orders
    const pgTarget: QueryTarget = {
      ...makeTarget(103, "Analytics PG", "analytics_demo"),
      connectionContext: {
        environment: "production",
        owner: "analytics",
        engine: "postgresql",
        host: "10.0.0.30",
        port: 5432,
      },
      connections: [
        {
          database: "analytics_demo",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments",
        },
      ],
    };
    resolveTargets({
      items: [pgTarget],
      pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
    });

    // Left-list row analytics_demo.public.orders becomes highlighted!
    const noteBtn = await screen.findByTestId("recent-note-77");
    await waitFor(() => expect(noteBtn.className).toContain("border-primary"));
    expect(screen.getByTestId("dictionary-inspector")).toHaveTextContent(
      "analytics_demo.public.orders",
    );

    // Zero duplicate or bogus lifecycle fetches after PG normalization!
    expect(mockLifecycle).toHaveBeenCalledTimes(1);
    expect(mockLifecycle.mock.calls[0][1].database).toBe("public");

    // Switching inspector tab to Overview reveals the hydrated business note
    await user.click(screen.getByTestId("dictionary-inspector-tab-overview"));
    await waitFor(() =>
      expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
        "Core analytics PG orders ledger",
      ),
    );
  });

  // ==========================================================================
  // v1.22.1 Astra Review Regression Tests (P1 #1, P1 #2, P2 #3, #4, #7, #8)
  // ==========================================================================

  it("v1.22.1 P1 #1: gates editing and early saves before delayed target discovery resolves, while keeping lifecycle interactive and preserving dirty drafts during enrichment", async () => {
    const user = userEvent.setup();
    currentSearchParams = new URLSearchParams(
      "targetId=103&database=public&table=orders&panel=lifecycle",
    );

    const pgNote = {
      id: 77,
      resourceId: 103,
      resourceDisplayName: "Analytics PG",
      engine: "postgresql",
      environment: "production",
      database: "analytics_demo",
      schema: "public",
      table: "orders",
      column: "",
      businessNote: "Core analytics PG orders ledger",
      tags: ["finance"],
      updatedByUserId: 1,
      updatedByName: "Admin",
      createdAt: "2026-12-20T00:00:00Z",
      updatedAt: "2026-12-24T00:00:00Z",
    };

    listCatalogNotesMock.mockImplementation(
      async (params?: {
        resourceId?: number;
        database?: string;
        schema?: string;
        table?: string;
      }) => {
        if (!params || !params.resourceId) return { items: [pgNote] };
        if (
          params.resourceId === 103 &&
          params.database === "analytics_demo" &&
          params.schema === "public" &&
          params.table === "orders"
        ) {
          return { items: [pgNote] };
        }
        return { items: [] };
      },
    );
    upsertCatalogNoteMock.mockImplementation(async (input: Record<string, unknown>) => ({
      ...pgNote,
      businessNote: String(input.businessNote ?? ""),
      tags: (input.tags as string[]) ?? [],
    }));

    let resolveTargets!: (value: {
      items: QueryTarget[];
      pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number };
    }) => void;
    getQueryTargetsMock.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveTargets = res;
        }),
    );

    mockLifecycle.mockResolvedValue(
      buildLifecycleResponse({
        resourceId: 103,
        resourceName: "Analytics PG",
        engine: "postgresql",
        databaseName: "public",
        tableName: "orders",
      }),
    );

    const { unmount } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryConsole />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // 1. Lifecycle panel is immediately interactive before target discovery finishes
    expect(await screen.findByTestId("lifecycle-storage-svg")).toBeInTheDocument();
    expect(mockLifecycle).toHaveBeenCalledTimes(1);

    // 2. Switch to Overview BEFORE target discovery resolves: editing & saving MUST be gated
    await user.click(screen.getByTestId("dictionary-inspector-tab-overview"));
    expect(screen.getByTestId("inspector-scope-resolving")).toBeInTheDocument();
    const textarea = screen.getByTestId("inspector-note-textarea");
    const saveBtn = screen.getByTestId("inspector-save-note");
    expect(textarea).toBeDisabled();
    expect(saveBtn).toBeDisabled();
    expect(screen.getByTestId("inspector-star-button")).toBeDisabled();
    expect(screen.getByTestId("inspector-open-er")).toBeDisabled();
    expect(screen.getByTestId("inspector-open-query")).toBeDisabled();

    // Attempting to type and click Save before resolution sends ZERO PUTs under provisional key
    await user.type(textarea, "new text");
    await user.click(saveBtn);
    expect(upsertCatalogNoteMock).not.toHaveBeenCalled();

    // 3. Resolve target discovery -> hydrates analytics_demo.public.orders and unblocks editing
    const pgTarget: QueryTarget = {
      ...makeTarget(103, "Analytics PG", "analytics_demo"),
      connectionContext: {
        environment: "production",
        owner: "analytics",
        engine: "postgresql",
        host: "10.0.0.30",
        port: 5432,
      },
      connections: [
        {
          database: "analytics_demo",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments",
        },
      ],
    };
    resolveTargets({
      items: [pgTarget],
      pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
    });

    await waitFor(() =>
      expect(screen.getByTestId("inspector-note-textarea")).toBeEnabled(),
    );
    await waitFor(() =>
      expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
        "Core analytics PG orders ledger",
      ),
    );
    expect(screen.queryByTestId("inspector-scope-resolving")).toBeNull();

    // Saving now writes strictly to the resolved PostgreSQL (analytics_demo, public) key
    await user.clear(screen.getByTestId("inspector-note-textarea"));
    await user.type(
      screen.getByTestId("inspector-note-textarea"),
      "Updated analytics note",
    );
    await user.click(screen.getByTestId("inspector-save-note"));
    await waitFor(() =>
      expect(upsertCatalogNoteMock).toHaveBeenCalledWith({
        resourceId: 103,
        database: "analytics_demo",
        schema: "public",
        table: "orders",
        column: "",
        businessNote: "Updated analytics note",
        tags: ["finance"],
      }),
    );
    expect(mockLifecycle).toHaveBeenCalledTimes(1);

    unmount();

    // 4. Explicit database+schema deep link: typing a dirty draft + tag before target discovery
    // resolves MUST preserve both draft text and tags after metadata enrichment!
    currentSearchParams = new URLSearchParams(
      "targetId=103&database=analytics_demo&schema=public&table=orders&panel=lifecycle",
    );
    let resolveTargetsExplicit!: (value: {
      items: QueryTarget[];
      pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number };
    }) => void;
    getQueryTargetsMock.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveTargetsExplicit = res;
        }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryConsole />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByTestId("dictionary-inspector-tab-overview"));
    await waitFor(() =>
      expect(screen.getByTestId("inspector-note-textarea")).toBeEnabled(),
    );
    await user.clear(screen.getByTestId("inspector-note-textarea"));
    await user.type(
      screen.getByTestId("inspector-note-textarea"),
      "my unsaved draft",
    );
    await user.type(screen.getByTestId("inspector-tag-input"), "draft-tag");
    await user.click(screen.getByTestId("inspector-add-tag"));

    resolveTargetsExplicit({
      items: [pgTarget],
      pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
    });

    await waitFor(() =>
      expect(screen.getByTestId("dictionary-inspector")).toHaveTextContent(
        "Analytics PG",
      ),
    );
    expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
      "my unsaved draft",
    );
    expect(screen.getByTestId("dictionary-inspector")).toHaveTextContent(
      "draft-tag",
    );
  });

  it("v1.22.1 P1 #2: ignores disabled/absent PostgreSQL note connections and refuses to guess by note recency when multiple enabled databases match", async () => {
    const user = userEvent.setup();
    currentSearchParams = new URLSearchParams(
      "targetId=103&database=public&table=orders&panel=lifecycle",
    );

    const analyticsNote = {
      id: 77,
      resourceId: 103,
      resourceDisplayName: "Analytics PG",
      engine: "postgresql",
      environment: "production",
      database: "analytics_demo",
      schema: "public",
      table: "orders",
      column: "",
      businessNote: "Analytics orders note",
      tags: ["analytics"],
      updatedByUserId: 1,
      updatedByName: "Admin",
      createdAt: "2026-12-20T00:00:00Z",
      updatedAt: "2026-12-24T00:00:00Z",
    };
    const salesNote = {
      ...analyticsNote,
      id: 78,
      database: "sales",
      businessNote: "Sales orders note",
      tags: ["sales"],
      updatedAt: "2026-12-25T00:00:00Z",
    };

    mockLifecycle.mockResolvedValue(
      buildLifecycleResponse({
        resourceId: 103,
        resourceName: "Analytics PG",
        engine: "postgresql",
        databaseName: "public",
        tableName: "orders",
      }),
    );

    // Case A: Only "active" is enabled; an older note exists for disabled/absent "analytics_demo".
    // Resolver MUST ignore "analytics_demo" and resolve strictly to "active.public.orders".
    listCatalogNotesMock.mockImplementation(
      async (params?: { resourceId?: number; database?: string }) => {
        if (!params || !params.resourceId) return { items: [analyticsNote] };
        return { items: [] };
      },
    );
    getQueryTargetsMock.mockResolvedValueOnce({
      items: [
        {
          ...makeTarget(103, "Analytics PG", "active"),
          connectionContext: {
            environment: "production",
            owner: "analytics",
            engine: "postgresql",
            host: "10.0.0.30",
            port: 5432,
          },
          connections: [
            {
              database: "analytics_demo",
              defaultSchema: "public",
              enabled: false,
              environmentPolicy: "all_environments",
            },
            {
              database: "active",
              defaultSchema: "public",
              enabled: true,
              environmentPolicy: "all_environments",
            },
          ],
        },
      ],
      pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
    });

    const { unmount: unmountA } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryConsole />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("dictionary-inspector")).toHaveTextContent(
        "active.public.orders",
      ),
    );
    expect(screen.getByTestId("inspector-open-query")).toHaveAttribute(
      "href",
      "/query?targetId=103&database=active&schema=public",
    );
    expect(screen.getByTestId("dictionary-inspector")).not.toHaveTextContent(
      "analytics_demo.public.orders",
    );

    unmountA();

    // Case B: Both "sales" and "analytics_demo" are enabled with 2 matching notes.
    // Reversing note order MUST produce the same ambiguous disambiguation state and block blind saves.
    const multiConnTarget: QueryTarget = {
      ...makeTarget(103, "Analytics PG", "sales"),
      connectionContext: {
        environment: "production",
        owner: "analytics",
        engine: "postgresql",
        host: "10.0.0.30",
        port: 5432,
      },
      connections: [
        {
          database: "sales",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments",
        },
        {
          database: "analytics_demo",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments",
        },
      ],
    };

    for (const orderedNotes of [
      [salesNote, analyticsNote],
      [analyticsNote, salesNote],
    ]) {
      vi.clearAllMocks();
      listFavoriteTablesMock.mockResolvedValue({ items: [] });
      listCatalogNotesMock.mockImplementation(
        async (params?: { resourceId?: number; database?: string; schema?: string; table?: string }) => {
          if (!params || !params.resourceId) return { items: orderedNotes };
          return {
            items: orderedNotes.filter(
              (n) =>
                n.database === params.database &&
                n.schema === params.schema &&
                n.table === params.table,
            ),
          };
        },
      );
      getQueryTargetsMock.mockResolvedValueOnce({
        items: [multiConnTarget],
        pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
      });
      mockLifecycle.mockResolvedValue(
        buildLifecycleResponse({
          resourceId: 103,
          resourceName: "Analytics PG",
          engine: "postgresql",
          databaseName: "public",
          tableName: "orders",
        }),
      );
      upsertCatalogNoteMock.mockResolvedValue(salesNote);

      const { unmount } = render(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <DataDictionaryConsole />
          </IntlProvider>
        </QueryClientProvider>,
      );

      // Lifecycle still queries "public" once immediately
      await waitFor(() => expect(mockLifecycle).toHaveBeenCalledTimes(1));

      // Overview shows disambiguation prompt and blocks blind writes regardless of note order
      await user.click(screen.getByTestId("dictionary-inspector-tab-overview"));
      expect(
        await screen.findByTestId("inspector-scope-ambiguous"),
      ).toBeInTheDocument();
      expect(screen.getByTestId("inspector-note-textarea")).toBeDisabled();
      expect(screen.getByTestId("inspector-save-note")).toBeDisabled();
      expect(screen.getByTestId("inspector-star-button")).toBeDisabled();
      expect(screen.getByTestId("inspector-open-er")).toBeDisabled();
      await user.click(screen.getByTestId("inspector-save-note"));
      expect(upsertCatalogNoteMock).not.toHaveBeenCalled();

      // Explicitly picking "sales" resolves cleanly and saves strictly to "sales.public.orders"
      await user.click(screen.getByTestId("inspector-pg-db-option-sales"));
      await waitFor(() =>
        expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
          "Sales orders note",
        ),
      );
      expect(screen.getByTestId("inspector-save-note")).toBeEnabled();
      await user.click(screen.getByTestId("inspector-save-note"));
      await waitFor(() =>
        expect(upsertCatalogNoteMock).toHaveBeenCalledWith(
          expect.objectContaining({
            resourceId: 103,
            database: "sales",
            schema: "public",
            table: "orders",
          }),
        ),
      );
      expect(mockLifecycle).toHaveBeenCalledTimes(1);

      unmount();
    }
  });

  it("v1.22.1 P2 #3 & #4: hydrates PostgreSQL notes when database===schema==='public', resolves targets beyond page 1 via direct lookup, and applies min-w-0 / grid-cols-1 on mobile inspector layout", async () => {
    const user = userEvent.setup();
    currentSearchParams = new URLSearchParams(
      "targetId=103&database=public&table=orders&panel=lifecycle",
    );

    const sameNameNote = {
      id: 88,
      resourceId: 103,
      resourceDisplayName: "Public PG Beyond Page 1",
      engine: "postgresql",
      environment: "production",
      database: "public",
      schema: "public",
      table: "orders",
      column: "",
      businessNote: "Orders in public.public",
      tags: ["core"],
      updatedByUserId: 1,
      updatedByName: "Admin",
      createdAt: "2026-12-20T00:00:00Z",
      updatedAt: "2026-12-24T00:00:00Z",
    };

    const pgTargetBeyondPage1: QueryTarget = {
      ...makeTarget(103, "Public PG Beyond Page 1", "public"),
      connectionContext: {
        environment: "production",
        owner: "core",
        engine: "postgresql",
        host: "10.0.0.40",
        port: 5432,
      },
      connections: [
        {
          database: "public",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments",
        },
      ],
    };

    // Page 1 returns ONLY target 101 (target 103 absent); direct lookup { targetId: 103 } returns target 103!
    getQueryTargetsMock.mockImplementation(
      async (params?: { targetId?: number }) => {
        if (params?.targetId === 103) {
          return {
            items: [pgTargetBeyondPage1],
            pageInfo: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 },
          };
        }
        return {
          items: [makeTarget(101, "Page 1 MySQL", "shop_demo")],
          pageInfo: { page: 1, pageSize: 100, totalItems: 101, totalPages: 2 },
        };
      },
    );

    listCatalogNotesMock.mockImplementation(
      async (params?: {
        resourceId?: number;
        database?: string;
        schema?: string;
        table?: string;
      }) => {
        if (!params || !params.resourceId) return { items: [sameNameNote] };
        if (
          params.resourceId === 103 &&
          params.database === "public" &&
          params.schema === "public" &&
          params.table === "orders"
        ) {
          return { items: [sameNameNote] };
        }
        return { items: [] };
      },
    );

    mockLifecycle.mockResolvedValue(
      buildLifecycleResponse({
        resourceId: 103,
        resourceName: "Public PG Beyond Page 1",
        engine: "postgresql",
        databaseName: "public",
        tableName: "orders",
      }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryConsole />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Direct lookup for target 103 fires automatically in Search tab
    await waitFor(() =>
      expect(getQueryTargetsMock).toHaveBeenCalledWith(
        { targetId: 103 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );

    // Left row public.public.orders is highlighted AND inspector hydrates business note
    const noteRow = await screen.findByTestId("recent-note-88");
    await waitFor(() => expect(noteRow.className).toContain("border-primary"));

    // P2 #4: Mobile/tablet horizontal scroll protection classes on inspector & parent grid
    const inspector = screen.getByTestId("dictionary-inspector");
    expect(inspector.className).toContain("min-w-0");
    expect(inspector.parentElement?.className).toContain("grid-cols-1");
    expect(inspector.previousElementSibling?.className).toContain("min-w-0");

    // Lifecycle stayed at 1 single GET with zero duplicate calls
    expect(mockLifecycle).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("dictionary-inspector-tab-overview"));
    await waitFor(() =>
      expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
        "Orders in public.public",
      ),
    );
  });

  it("v1.22.1 P2 #7 & #8: localizes all 5 additional canonical lifecycle statuses and renders bounded schema-history notice when capabilityStatus is available", async () => {
    mockLifecycle.mockResolvedValue(
      buildLifecycleResponse({
        capabilityStatus: "available",
        capabilityReason:
          "Showing the latest 25 schema version(s) within the bounded lifecycle payload limit.",
        events: [
          {
            id: "sql_rollout:1",
            eventType: "sql_rollout",
            occurredAt: "2026-12-24T12:00:00Z",
            title: "ROL-000001 · database_ddl (in_progress)",
            status: "in_progress",
            actorLabel: "Alice",
            summary:
              "Progressive database_ddl rollout (stage 1, mode gh_ost, status in_progress).",
            href: "/changes/rollouts/1",
            schemaVersionNumber: null,
          },
          {
            id: "sql_rollout:2",
            eventType: "sql_rollout",
            occurredAt: "2026-12-24T11:00:00Z",
            title: "ROL-000002 · database_ddl (paused)",
            status: "paused",
            actorLabel: "Bob",
            summary:
              "Progressive database_ddl rollout (stage 2, mode gh_ost, status paused).",
            href: "/changes/rollouts/2",
            schemaVersionNumber: null,
          },
          {
            id: "maintenance_execution:3",
            eventType: "maintenance_execution",
            occurredAt: "2026-12-24T10:00:00Z",
            title: "EXE-000003 (mysql_inplace)",
            status: "queued",
            actorLabel: "Carol",
            summary:
              "Managed SQL/maintenance execution finished with status queued (0 rows affected).",
            href: "/changes/3",
            schemaVersionNumber: null,
          },
          {
            id: "maintenance_execution:4",
            eventType: "maintenance_execution",
            occurredAt: "2026-12-24T09:00:00Z",
            title: "EXE-000004 (mysql_ghost)",
            status: "awaiting_cutover",
            actorLabel: "Dave",
            summary:
              "Managed SQL/maintenance execution finished with status awaiting_cutover (120 rows affected).",
            href: "/changes/4",
            schemaVersionNumber: null,
          },
          {
            id: "maintenance_execution:5",
            eventType: "maintenance_execution",
            occurredAt: "2026-12-24T08:00:00Z",
            title: "EXE-000005 (pg_repack)",
            status: "unknown",
            actorLabel: "Eve",
            summary:
              "Managed SQL/maintenance execution finished with status unknown (0 rows affected).",
            href: "/changes/5",
            schemaVersionNumber: null,
          },
          {
            id: "maintenance_execution:6",
            eventType: "maintenance_execution",
            occurredAt: "2026-12-24T07:00:00Z",
            title: "EXE-000006 (custom)",
            status: "custom_vendor_state",
            actorLabel: "Frank",
            summary: "Custom status preserved.",
            href: "/changes/6",
            schemaVersionNumber: null,
          },
        ],
      }),
    );

    const { unmount } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <DataDictionaryLifecyclePanel
            resourceId={102}
            database="shop_demo"
            table="orders"
            engine="mysql"
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // P2 #8: Neutral info notice renders when capabilityStatus === "available" + bounded reason
    const zhNotice = await screen.findByTestId("lifecycle-capability-notice");
    expect(zhNotice).toHaveTextContent(
      "在单次响应大小限制内，当前展示最近 25 个表结构版本。",
    );
    expect(screen.queryByTestId("lifecycle-capability-banner")).toBeNull();

    // P2 #7: All 5 canonical statuses localized in zh-CN, custom status preserved raw
    expect(screen.getByTestId("lifecycle-event-sql_rollout:1")).toHaveTextContent(
      "ROL-000001 · 数据库 DDL（进行中）",
    );
    expect(screen.getByTestId("lifecycle-event-sql_rollout:1")).not.toHaveTextContent(
      "in_progress",
    );
    expect(screen.getByTestId("lifecycle-event-sql_rollout:2")).toHaveTextContent(
      "已暂停",
    );
    expect(
      screen.getByTestId("lifecycle-event-maintenance_execution:3"),
    ).toHaveTextContent("排队中");
    expect(
      screen.getByTestId("lifecycle-event-maintenance_execution:4"),
    ).toHaveTextContent("等待切换确认");
    expect(
      screen.getByTestId("lifecycle-event-maintenance_execution:5"),
    ).toHaveTextContent("未知");
    expect(
      screen.getByTestId("lifecycle-event-maintenance_execution:6"),
    ).toHaveTextContent("custom_vendor_state");

    unmount();

    // Verify English rendering as well
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DataDictionaryLifecyclePanel
            resourceId={102}
            database="shop_demo"
            table="orders"
            engine="mysql"
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    const enNotice = await screen.findByTestId("lifecycle-capability-notice");
    expect(enNotice).toHaveTextContent(
      "Showing the latest 25 schema version(s) within the bounded lifecycle payload limit.",
    );
    expect(screen.getByTestId("lifecycle-event-sql_rollout:1")).toHaveTextContent(
      "In Progress",
    );
    expect(
      screen.getByTestId("lifecycle-event-maintenance_execution:4"),
    ).toHaveTextContent("Awaiting Cut-Over");
  });
});
