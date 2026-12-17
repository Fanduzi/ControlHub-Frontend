import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockApiClient, mockGetAdvisor } = vi.hoisted(() => ({
  mockApiClient: vi.fn(),
  mockGetAdvisor: vi.fn(),
}));

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/services/api-client")>(
    "@/services/api-client",
  );
  return {
    ...actual,
    apiClient: mockApiClient,
  };
});

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-diagnostics")
  >("@/services/db-diagnostics");
  return {
    ...actual,
    getDatabasePGMaintenanceAdvisor: mockGetAdvisor,
    getDatabaseDiagnosticsHistory: vi.fn().mockResolvedValue({
      resourceId: 10,
      targetGeneration: 1,
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    }),
    listDatabaseRemediations: vi.fn().mockResolvedValue({
      resourceId: 10,
      targetGeneration: 1,
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    }),
  };
});

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

import { DBDiagInsightsTabs } from "@/components/db-diagnostics/db-diag-insights-tabs";
import {
  buildSeqScanExplainSql,
  DBDiagPGAdvisorTab,
  formatAdvisorBytes,
} from "@/components/db-diagnostics/db-diag-pg-advisor-tab";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { inferSqlChangeType } from "@/lib/byoa-sql-extract";
import {
  consumePendingChangeSql,
  consumePendingQuerySql,
} from "@/lib/byoa-sql-handoff";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import type {
  DBDiagOverviewResponse,
  PGMaintenanceAdvisorResponse,
} from "@/types/db-diagnostics";
import type { OperatorSessionIdentity } from "@/types/operator-session";

const EDITOR_OPERATOR: OperatorSessionIdentity = {
  userId: 101,
  email: "editor@controlhub.local",
  displayName: "Editor",
  role: "editor",
};

const VIEWER_OPERATOR: OperatorSessionIdentity = {
  userId: 202,
  email: "viewer@controlhub.local",
  displayName: "Viewer",
  role: "viewer",
};

const EDITOR_SCOPE = deriveOperatorStorageScope(EDITOR_OPERATOR)!;

function LocationObserver() {
  const loc = useLocation();
  return (
    <div data-testid="current-location">
      {loc.pathname}
      {loc.search}
    </div>
  );
}

function buildAdvisorResponse(
  overrides: Partial<PGMaintenanceAdvisorResponse> = {},
): PGMaintenanceAdvisorResponse {
  return {
    databaseId: 42,
    databaseName: "orders_prod",
    engine: "postgresql",
    collectedAt: "2026-12-17T08:30:00Z",
    summary: {
      tablesAnalyzed: 28,
      bloatWarningCount: 2,
      bloatCriticalCount: 1,
      unusedIndexCount: 2,
      unusedIndexReclaimableBytes: 15_728_640, // 15.0 MB
      seqScanHotspotCount: 1,
    },
    tables: [
      {
        schemaName: "public",
        tableName: "orders",
        liveTuples: 480_000,
        deadTuples: 192_000,
        deadTupleRatioPct: 28.6,
        tableSizeBytes: 536_870_912, // 512 MB
        seqScan: 120,
        idxScan: 45_000,
        lastVacuumAt: null,
        lastAutovacuumAt: "2026-12-16T10:00:00Z",
        lastAnalyzeAt: "2026-12-16T10:05:00Z",
        severity: "critical",
        recommendedAction: "vacuum_analyze",
        suggestedSql: 'VACUUM (ANALYZE) "public"."orders";',
      },
      {
        schemaName: "public",
        tableName: "events",
        liveTuples: 150_000,
        deadTuples: 22_000,
        deadTupleRatioPct: 12.8,
        tableSizeBytes: 83_886_080, // 80 MB
        seqScan: 40,
        idxScan: 8_200,
        lastVacuumAt: null,
        lastAutovacuumAt: null,
        lastAnalyzeAt: null,
        severity: "warning",
        recommendedAction: "vacuum_analyze",
        suggestedSql: 'VACUUM (ANALYZE) "public"."events";',
      },
      {
        schemaName: "public",
        tableName: "users",
        liveTuples: 50_000,
        deadTuples: 500,
        deadTupleRatioPct: 1.0,
        tableSizeBytes: 10_485_760,
        seqScan: 5,
        idxScan: 90_000,
        lastVacuumAt: "2026-12-17T01:00:00Z",
        lastAutovacuumAt: "2026-12-17T06:00:00Z",
        lastAnalyzeAt: "2026-12-17T06:00:00Z",
        severity: "healthy",
        recommendedAction: "",
        suggestedSql: "",
      },
    ],
    unusedIndexes: [
      {
        schemaName: "public",
        tableName: "orders",
        indexName: "idx_orders_legacy_ref",
        indexSizeBytes: 10_485_760, // 10.0 MB
        idxScan: 0,
        isUnique: false,
        isPrimary: false,
        suggestedSql:
          'DROP INDEX CONCURRENTLY IF EXISTS "public"."idx_orders_legacy_ref";',
      },
    ],
    seqScanHotspots: [
      {
        schemaName: "public",
        tableName: "order_line_items",
        liveTuples: 220_000,
        seqScan: 980,
        idxScan: 45,
        seqScanPct: 95.6,
        tableSizeBytes: 125_829_120,
        guidance:
          "Frequent sequential scans on large table; inspect WHERE clauses and consider indexing filter keys.",
      },
    ],
    ...overrides,
  };
}

function buildOverview(
  engine: "postgresql" | "mysql" | "tidb",
  resourceId = 42,
): DBDiagOverviewResponse {
  return {
    resourceId,
    resourceName: `${engine}-prod-01`,
    targetGeneration: 1,
    engine,
    serverFlavor: engine === "postgresql" ? "postgresql" : engine,
    serverVersion: engine === "postgresql" ? "16.4" : "8.0.40",
    status: "healthy",
    capturedAt: "2026-12-17T08:30:00Z",
    detailRedactedByScope: false,
    capabilities: {
      sessions: "available",
      locks: "available",
      replication: "available",
      deadlocks: "available",
      slowDigests: "available",
      galera: "unsupported",
    },
    locks: {
      status: "available",
      activeSessions: 4,
      blockedSessions: 0,
      rootBlockerCount: 0,
      maxLockWaitMs: 0,
      maxTrxAgeSec: 1,
      partialTree: false,
      sessions: [],
      blockingWaits: [],
      metadataLockWaits: [],
    },
    replication: {
      status: "available",
      role: "primary",
      maxLagMs: 0,
      channels: [],
      groupMembers: [],
      galera: null,
    },
    deadlocks: {
      status: "available",
      totalCount: 0,
      delta: 0,
      metricEnabled: true,
    },
    slowDigests: {
      status: "available",
      items: [],
    },
    remediationAvailable: false,
    errorCode: null,
    errorSummary: null,
  };
}

function renderWithProviders(
  ui: React.ReactNode,
  options?: {
    identity?: OperatorSessionIdentity;
    locale?: "zh-CN" | "en";
    initialEntry?: string;
  },
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const locale = options?.locale ?? "zh-CN";
  const messages = locale === "en" ? enMessages : zhMessages;

  return render(
    <QueryClientProvider client={queryClient}>
      <IntlProvider locale={locale} messages={messages}>
        <OperatorSessionProvider
          initialIdentity={options?.identity ?? EDITOR_OPERATOR}
        >
          <MemoryRouter initialEntries={[options?.initialEntry ?? "/databases/42/diagnostics"]}>
            <AppNavigationProvider>
              <Routes>
                <Route
                  path="*"
                  element={
                    <>
                      {ui}
                      <LocationObserver />
                    </>
                  }
                />
              </Routes>
            </AppNavigationProvider>
          </MemoryRouter>
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.16.0 PostgreSQL Maintenance & Index Advisor Tab", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  it("formats advisor byte counts cleanly and classifies VACUUM as database_ddl", () => {
    expect(formatAdvisorBytes(0)).toBe("0 B");
    expect(formatAdvisorBytes(512)).toBe("512 B");
    expect(formatAdvisorBytes(2048)).toBe("2.0 KB");
    expect(formatAdvisorBytes(15_728_640)).toBe("15.0 MB");
    expect(formatAdvisorBytes(2_147_483_648)).toBe("2.0 GB");
    expect(buildSeqScanExplainSql("public", 'odd"table')).toBe(
      'EXPLAIN SELECT * FROM "public"."odd""table" LIMIT 50;',
    );
    expect(inferSqlChangeType('VACUUM (ANALYZE) "public"."orders";')).toBe(
      "database_ddl",
    );
    expect(
      inferSqlChangeType(
        'DROP INDEX CONCURRENTLY IF EXISTS "public"."idx_legacy";',
      ),
    ).toBe("database_ddl");
  });

  it("validates getDatabasePGMaintenanceAdvisor service contract (endpoint, positive ID guard, AbortSignal)", async () => {
    const actualSvc = await vi.importActual<
      typeof import("@/services/db-diagnostics")
    >("@/services/db-diagnostics");
    const response = buildAdvisorResponse();
    mockApiClient.mockResolvedValueOnce(response);

    const controller = new AbortController();
    const data = await actualSvc.getDatabasePGMaintenanceAdvisor(42, {
      signal: controller.signal,
    });
    expect(data).toEqual(response);
    expect(mockApiClient).toHaveBeenCalledWith(
      "/databases/42/pg-maintenance-advisor",
      { signal: controller.signal },
    );

    expect(() => actualSvc.getDatabasePGMaintenanceAdvisor(0)).toThrow(
      /positive safe integer/i,
    );
    expect(() => actualSvc.getDatabasePGMaintenanceAdvisor(-5)).toThrow(
      /positive safe integer/i,
    );
  });

  it("renders KPI strip, severity badges, and executes VACUUM, DROP INDEX, and Workbench EXPLAIN handoffs", async () => {
    const user = userEvent.setup();
    mockGetAdvisor.mockResolvedValue(buildAdvisorResponse());

    renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />);

    expect(await screen.findByTestId("pg-advisor-kpi-strip")).toBeVisible();
    expect(screen.getByTestId("pg-advisor-kpi-tables")).toHaveTextContent("28");
    expect(screen.getByTestId("pg-advisor-kpi-bloat")).toHaveTextContent("3");
    expect(
      screen.getByTestId("pg-advisor-kpi-unused-indexes"),
    ).toHaveTextContent("2");
    expect(screen.getByTestId("pg-advisor-kpi-reclaimable")).toHaveTextContent(
      "15.0 MB",
    );
    expect(screen.getByTestId("pg-advisor-kpi-seq-scans")).toHaveTextContent(
      "1",
    );

    // Severity badges
    expect(
      screen.getByTestId("pg-advisor-severity-public.orders"),
    ).toHaveAttribute("data-severity", "critical");
    expect(
      screen.getByTestId("pg-advisor-severity-public.events"),
    ).toHaveAttribute("data-severity", "warning");
    expect(
      screen.getByTestId("pg-advisor-severity-public.users"),
    ).toHaveAttribute("data-severity", "healthy");

    // Healthy table with empty suggestedSql has no VACUUM button
    expect(
      screen.queryByTestId("pg-advisor-vacuum-btn-public.users"),
    ).toBeNull();

    // 1. VACUUM ANALYZE change handoff -> /changes?newChange=1
    await user.click(screen.getByTestId("pg-advisor-vacuum-btn-public.orders"));
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/changes?newChange=1",
    );
    const vacuumPending = consumePendingChangeSql(EDITOR_SCOPE);
    expect(vacuumPending?.sql).toBe('VACUUM (ANALYZE) "public"."orders";');
    expect(vacuumPending?.changeMeta).toEqual({
      targetId: 42,
      database: "orders_prod",
      title: "PostgreSQL 表维护：VACUUM ANALYZE public.orders",
    });

    // 2. DROP INDEX CONCURRENTLY change handoff -> /changes?newChange=1
    await user.click(
      screen.getByTestId("pg-advisor-drop-index-btn-public.idx_orders_legacy_ref"),
    );
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/changes?newChange=1",
    );
    const dropPending = consumePendingChangeSql(EDITOR_SCOPE);
    expect(dropPending?.sql).toBe(
      'DROP INDEX CONCURRENTLY IF EXISTS "public"."idx_orders_legacy_ref";',
    );
    expect(dropPending?.changeMeta?.targetId).toBe(42);

    // 3. Seq-scan hotspot handoff -> /query with pending query SQL + binding
    await user.click(
      screen.getByTestId("pg-advisor-analyze-btn-public.order_line_items"),
    );
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/query?targetId=42&database=orders_prod&schema=public",
    );
    const queryPending = consumePendingQuerySql(EDITOR_SCOPE);
    expect(queryPending?.sql).toBe(
      'EXPLAIN SELECT * FROM "public"."order_line_items" LIMIT 50;',
    );
    expect(queryPending?.queryBinding).toEqual({
      targetId: 42,
      engine: "postgresql",
      database: "orders_prod",
      schema: "public",
    });
  });

  it("disables change-draft handoff buttons for viewer role while preserving Copy SQL and Workbench analysis", async () => {
    mockGetAdvisor.mockResolvedValue(buildAdvisorResponse());

    renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />, {
      identity: VIEWER_OPERATOR,
    });

    expect(
      await screen.findByTestId("pg-advisor-vacuum-btn-public.orders"),
    ).toBeDisabled();
    expect(
      screen.getByTestId(
        "pg-advisor-drop-index-btn-public.idx_orders_legacy_ref",
      ),
    ).toBeDisabled();
    expect(
      screen.getByTestId("pg-advisor-copy-vacuum-public.orders"),
    ).toBeEnabled();
    expect(
      screen.getByTestId("pg-advisor-analyze-btn-public.order_line_items"),
    ).toBeEnabled();
  });

  it("guards against stale-target races with AbortController and generation counter", async () => {
    let resolveFirst!: (val: PGMaintenanceAdvisorResponse) => void;
    let firstSignal: AbortSignal | undefined;

    mockGetAdvisor.mockImplementationOnce(
      (_id: number, opts?: { signal?: AbortSignal }) => {
        firstSignal = opts?.signal;
        return new Promise<PGMaintenanceAdvisorResponse>((resolve) => {
          resolveFirst = resolve;
        });
      },
    );
    mockGetAdvisor.mockResolvedValueOnce(
      buildAdvisorResponse({
        databaseId: 99,
        databaseName: "billing_prod",
        tables: [
          {
            schemaName: "billing",
            tableName: "invoices",
            liveTuples: 10_000,
            deadTuples: 4_000,
            deadTupleRatioPct: 28.5,
            tableSizeBytes: 2_097_152,
            seqScan: 10,
            idxScan: 500,
            lastVacuumAt: null,
            lastAutovacuumAt: null,
            lastAnalyzeAt: null,
            severity: "warning",
            recommendedAction: "vacuum_analyze",
            suggestedSql: 'VACUUM (ANALYZE) "billing"."invoices";',
          },
        ],
        unusedIndexes: [],
        seqScanHotspots: [],
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <DBDiagPGAdvisorTab resourceId={42} />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("pg-advisor-loading")).toBeVisible();

    // Switch rapidly to resourceId=99 before resourceId=42 resolves
    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <DBDiagPGAdvisorTab resourceId={99} />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(firstSignal?.aborted).toBe(true);
    expect(await screen.findByText("billing.invoices")).toBeVisible();
    expect(screen.getByTestId("pg-advisor-database-badge")).toHaveTextContent(
      "billing_prod",
    );

    // Late resolution from stale target 42 must NEVER overwrite target 99
    resolveFirst(buildAdvisorResponse({ databaseId: 42, databaseName: "orders_prod" }));
    await waitFor(() => {
      expect(screen.getByTestId("pg-advisor-database-badge")).toHaveTextContent(
        "billing_prod",
      );
      expect(screen.queryByText("public.orders")).toBeNull();
    });
  });

  it("renders clean empty states and recovers cleanly from API error on Retry", async () => {
    const user = userEvent.setup();
    mockGetAdvisor.mockRejectedValueOnce(
      new ApiError(502, "unreachable", undefined, "db_diag_target_unreachable"),
    );
    mockGetAdvisor.mockResolvedValueOnce(
      buildAdvisorResponse({
        summary: {
          tablesAnalyzed: 12,
          bloatWarningCount: 0,
          bloatCriticalCount: 0,
          unusedIndexCount: 0,
          unusedIndexReclaimableBytes: 0,
          seqScanHotspotCount: 0,
        },
        tables: [],
        unusedIndexes: [],
        seqScanHotspots: [],
      }),
    );

    renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />);

    expect(await screen.findByTestId("pg-advisor-error")).toBeVisible();
    await user.click(screen.getByTestId("pg-advisor-retry-btn"));

    expect(await screen.findByTestId("pg-advisor-tables-empty")).toHaveTextContent(
      "未发现表膨胀",
    );
    expect(
      screen.getByTestId("pg-advisor-unused-indexes-empty"),
    ).toHaveTextContent("未发现冗余索引");
    expect(screen.getByTestId("pg-advisor-seq-scans-empty")).toHaveTextContent(
      "未发现全表扫描热点",
    );
  });

  it("shows Maintenance & Indexes tab only on PostgreSQL targets and falls back when switching to MySQL", async () => {
    const user = userEvent.setup();
    mockGetAdvisor.mockResolvedValue(buildAdvisorResponse());

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <DBDiagInsightsTabs
                  resourceId={42}
                  overview={buildOverview("postgresql", 42)}
                  canDraftIndex
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // PG target exposes the Maintenance & Indexes tab
    const pgTab = screen.getByTestId("db-diag-tab-pgMaintenance");
    expect(pgTab).toBeVisible();
    expect(pgTab).toHaveTextContent("维护与索引建议");

    await user.click(pgTab);
    expect(
      await screen.findByTestId("db-diag-tabpanel-pgMaintenance"),
    ).toBeVisible();

    // Switching to MySQL target hides the PG tab and automatically falls back to deadlocks
    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <DBDiagInsightsTabs
                  resourceId={10}
                  overview={buildOverview("mysql", 10)}
                  canDraftIndex
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId("db-diag-tab-pgMaintenance")).toBeNull();
    expect(screen.queryByTestId("db-diag-tabpanel-pgMaintenance")).toBeNull();
    expect(screen.getByTestId("db-diag-tabpanel-deadlocks")).toBeVisible();
  });
});
