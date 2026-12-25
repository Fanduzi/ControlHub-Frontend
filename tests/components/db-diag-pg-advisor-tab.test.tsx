import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, type ReactNode } from "react";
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

import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import { DBDiagInsightsTabs } from "@/components/db-diagnostics/db-diag-insights-tabs";
import {
  buildSeqScanExplainSql,
  DBDiagPGAdvisorTab,
  formatAdvisorBytes,
} from "@/components/db-diagnostics/db-diag-pg-advisor-tab";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { useSqlFileAndCopilot } from "@/components/query/editor-shell/use-sql-file-and-copilot";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { inferSqlChangeType } from "@/lib/byoa-sql-extract";
import {
  consumePendingChangeSql,
  consumePendingQuerySql,
} from "@/lib/byoa-sql-handoff";
import { AppNavigationProvider } from "@/lib/router";
import type { WorksheetSession } from "@/lib/worksheet-session";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import type {
  DBDiagOverviewResponse,
  PGMaintenanceAdvisorResponse,
} from "@/types/db-diagnostics";
import type { OperatorSessionIdentity } from "@/types/operator-session";
import type { QueryTarget } from "@/types/query-target";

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
    databaseName: "v1160-orders-pg-staging",
    engine: "postgresql",
    collectedAt: "2026-12-17T08:30:00Z",
    detailRedactedByScope: false,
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
      'EXPLAIN (BUFFERS) SELECT * FROM "public"."odd""table" LIMIT 50;',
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

    // 1. VACUUM ANALYZE change handoff -> /changes?newChange=1 (governed manual change)
    // Without catalogDatabase, must NOT pass CMDB inventory label as execution database.
    await user.click(screen.getByTestId("pg-advisor-vacuum-btn-public.orders"));
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/changes?newChange=1",
    );
    const vacuumPending = consumePendingChangeSql(EDITOR_SCOPE);
    expect(vacuumPending?.sql).toBe('VACUUM (ANALYZE) "public"."orders";');
    expect(vacuumPending?.changeMeta).toEqual({
      source: "pg_advisor",
      targetId: 42,
      engine: "postgresql",
      schema: "public",
      inventoryLabel: "v1160-orders-pg-staging",
      title: "PostgreSQL 表维护：VACUUM ANALYZE public.orders",
      executionKind: "manual",
    });

    // 2. DROP INDEX CONCURRENTLY change handoff -> /changes?newChange=1 (managed_sql)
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
    expect(dropPending?.changeMeta).toEqual({
      source: "pg_advisor",
      targetId: 42,
      engine: "postgresql",
      schema: "public",
      inventoryLabel: "v1160-orders-pg-staging",
      title: "PostgreSQL 清理冗余索引：idx_orders_legacy_ref（public.orders）",
      executionKind: "managed_sql",
    });

    // 3. Without catalogDatabase, Analyze in Workbench is disabled with helpful tooltip
    const disabledAnalyzeBtn = screen.getByTestId(
      "pg-advisor-analyze-btn-public.order_line_items",
    );
    expect(disabledAnalyzeBtn).toBeDisabled();
    expect(disabledAnalyzeBtn).toHaveAttribute(
      "title",
      zhMessages.dbDiagnostics.insights.pgMaintenance.actions
        .analyzeMissingDatabaseHint,
    );
  });

  it("enables Analyze in Workbench when catalogDatabase is present and passes real database (not CMDB inventory label)", async () => {
    const user = userEvent.setup();
    mockGetAdvisor.mockResolvedValue(
      buildAdvisorResponse({
        databaseId: 42,
        databaseName: "v1160-orders-pg-staging",
        catalogDatabase: "advisorpg",
      }),
    );

    renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />);

    const analyzeBtn = await screen.findByTestId(
      "pg-advisor-analyze-btn-public.order_line_items",
    );
    expect(analyzeBtn).toBeEnabled();
    await user.click(analyzeBtn);
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/query?targetId=42&database=advisorpg&schema=public",
    );
    const queryPending = consumePendingQuerySql(EDITOR_SCOPE);
    expect(queryPending?.sql).toBe(
      'EXPLAIN (BUFFERS) SELECT * FROM "public"."order_line_items" LIMIT 50;',
    );
    expect(queryPending?.queryBinding).toEqual({
      targetId: 42,
      engine: "postgresql",
      database: "advisorpg",
      schema: "public",
    });
  });

  it("disables change-draft handoff buttons for viewer role while preserving Copy SQL and Workbench analysis", async () => {
    mockGetAdvisor.mockResolvedValue(
      buildAdvisorResponse({ catalogDatabase: "advisorpg" }),
    );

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

  it("renders clean empty states and recovers cleanly from real 502 db_diag_unreachable error on Retry", async () => {
    const user = userEvent.setup();
    mockGetAdvisor.mockRejectedValueOnce(
      new ApiError(502, "unreachable", undefined, "db_diag_unreachable"),
    );
    mockGetAdvisor.mockResolvedValueOnce(
      buildAdvisorResponse({
        detailRedactedByScope: false,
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

  it("renders KPI summary + scope-redaction notice without misleading empty states when detailRedactedByScope is true or overview is redacted", async () => {
    mockGetAdvisor.mockResolvedValueOnce(
      buildAdvisorResponse({
        detailRedactedByScope: true,
        summary: {
          tablesAnalyzed: 18,
          bloatWarningCount: 1,
          bloatCriticalCount: 1,
          unusedIndexCount: 2,
          unusedIndexReclaimableBytes: 8_388_608,
          seqScanHotspotCount: 1,
        },
        tables: [],
        unusedIndexes: [],
        seqScanHotspots: [],
      }),
    );

    const { unmount } = renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />);

    expect(await screen.findByTestId("pg-advisor-kpi-strip")).toBeVisible();
    expect(screen.getByTestId("pg-advisor-kpi-bloat")).toHaveTextContent("2");
    expect(screen.getByTestId("pg-advisor-kpi-unused-indexes")).toHaveTextContent("2");
    expect(screen.getByTestId("pg-advisor-kpi-seq-scans")).toHaveTextContent("1");
    expect(screen.getByTestId("pg-advisor-redacted-banner")).toBeVisible();

    // Must NEVER render misleading empty states or action buttons when redacted
    expect(screen.queryByTestId("pg-advisor-tables-empty")).toBeNull();
    expect(screen.queryByTestId("pg-advisor-unused-indexes-empty")).toBeNull();
    expect(screen.queryByTestId("pg-advisor-seq-scans-empty")).toBeNull();
    expect(screen.queryByTestId("pg-advisor-tables-section")).toBeNull();
    unmount();

    // Parent overview redaction also hides advisor details and actions immediately
    mockGetAdvisor.mockResolvedValueOnce(buildAdvisorResponse());
    renderWithProviders(
      <DBDiagPGAdvisorTab resourceId={42} overviewRedactedByScope />,
    );
    expect(await screen.findByTestId("pg-advisor-redacted-banner")).toBeVisible();
    expect(screen.queryByTestId("pg-advisor-vacuum-btn-public.orders")).toBeNull();
    expect(
      screen.queryByTestId("pg-advisor-drop-index-btn-public.idx_orders_legacy_ref"),
    ).toBeNull();
    expect(
      screen.queryByTestId("pg-advisor-analyze-btn-public.order_line_items"),
    ).toBeNull();
  });

  it("clears stale advisor rows and action buttons after hard refusals (403/404/409/400/422) while keeping transient 502 retryable", async () => {
    const refusals = [
      new ApiError(403, "mfa required", undefined, "mfa_enrollment_required"),
      new ApiError(404, "not found", undefined, "db_diag_target_not_found"),
      new ApiError(409, "drift", undefined, "db_diag_target_drift"),
      new ApiError(400, "invalid", undefined, "validation_failed"),
      new ApiError(422, "overprivileged", undefined, "db_diag_credential_overprivileged"),
    ];

    for (const refusal of refusals) {
      const user = userEvent.setup();
      mockGetAdvisor.mockResolvedValueOnce(buildAdvisorResponse());
      mockGetAdvisor.mockRejectedValueOnce(refusal);

      const { unmount } = renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />);
      expect(
        await screen.findByTestId("pg-advisor-vacuum-btn-public.orders"),
      ).toBeVisible();

      await user.click(screen.getByTestId("pg-advisor-refresh-btn"));

      expect(await screen.findByTestId("pg-advisor-error")).toBeVisible();
      expect(screen.queryByTestId("pg-advisor-vacuum-btn-public.orders")).toBeNull();
      expect(
        screen.queryByTestId("pg-advisor-drop-index-btn-public.idx_orders_legacy_ref"),
      ).toBeNull();
      expect(
        screen.queryByTestId("pg-advisor-analyze-btn-public.order_line_items"),
      ).toBeNull();
      unmount();
    }

    // Transient 502 on refresh keeps the alert retryable cleanly
    const user = userEvent.setup();
    mockGetAdvisor.mockResolvedValueOnce(buildAdvisorResponse());
    mockGetAdvisor.mockRejectedValueOnce(
      new ApiError(502, "unreachable", undefined, "db_diag_unreachable"),
    );
    mockGetAdvisor.mockResolvedValueOnce(buildAdvisorResponse());
    renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />);
    expect(
      await screen.findByTestId("pg-advisor-vacuum-btn-public.orders"),
    ).toBeVisible();
    await user.click(screen.getByTestId("pg-advisor-refresh-btn"));
    expect(await screen.findByTestId("pg-advisor-error")).toBeVisible();
    await user.click(screen.getByTestId("pg-advisor-retry-btn"));
    await waitFor(() =>
      expect(screen.queryByTestId("pg-advisor-error")).toBeNull(),
    );
  });

  it("localizes sequential-scan hotspot guidance cleanly in zh-CN and en based on idxScan", async () => {
    const hotspotsResp = buildAdvisorResponse({
      seqScanHotspots: [
        {
          schemaName: "public",
          tableName: "no_idx_table",
          liveTuples: 100_000,
          seqScan: 500,
          idxScan: 0,
          seqScanPct: 100,
          tableSizeBytes: 50_000_000,
          guidance: "English server text that should be localized",
        },
        {
          schemaName: "public",
          tableName: "seq_heavy_table",
          liveTuples: 200_000,
          seqScan: 900,
          idxScan: 40,
          seqScanPct: 95.7,
          tableSizeBytes: 80_000_000,
          guidance: "English server text that should be localized",
        },
      ],
    });
    mockGetAdvisor.mockResolvedValue(hotspotsResp);

    const { unmount } = renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />, {
      locale: "zh-CN",
    });
    expect(await screen.findByText(/尚未记录到任何索引扫描/)).toBeVisible();
    expect(screen.getByText(/顺序扫描次数超过索引扫描 3 倍以上/)).toBeVisible();
    expect(screen.queryByText(/English server text/)).toBeNull();
    unmount();

    renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />, {
      locale: "en",
    });
    expect(
      await screen.findByText(/No index scans recorded on this large table/i),
    ).toBeVisible();
    expect(
      screen.getByText(/Sequential scans outnumber index scans by more than 3x/i),
    ).toBeVisible();
  });

  it("hands off hotspot analysis cleanly when CMDB resource name differs from PG database name (no targetMismatch, GuardPG-compatible SELECT)", async () => {
    const user = userEvent.setup();
    mockGetAdvisor.mockResolvedValue(
      buildAdvisorResponse({
        databaseId: 42,
        databaseName: "v1160-orders-pg-staging",
        catalogDatabase: "advisorpg",
      }),
    );

    const { unmount } = renderWithProviders(<DBDiagPGAdvisorTab resourceId={42} />);
    await user.click(
      await screen.findByTestId("pg-advisor-analyze-btn-public.order_line_items"),
    );
    unmount();

    // Now mount useSqlFileAndCopilot on target 42 whose actual PG database is "advisorpg" (!= "v1160-orders-pg-staging")
    const pgTarget = {
      resourceId: 42,
      connectionContext: { engine: "postgresql", host: "pg.internal", port: 5432 },
      capability: { queryKind: "sql", editorMode: "sql" },
      availableActions: { run: true, explain: true },
      connections: [
        {
          database: "advisorpg",
          enabled: true,
          defaultSchema: "public",
          runtime: "secret_resolved",
        },
      ],
    } as unknown as QueryTarget;

    const restoreDraft = vi.fn().mockReturnValue(true);
    const mockSession = {
      active: {
        id: "ws-1",
        targetResourceId: 42,
        statement: "select 1",
        activeDatabase: "advisorpg",
        activeSchema: "public",
      },
      list: [{ id: "ws-1", targetResourceId: 42 }],
      subscribe: vi.fn(() => () => {}),
      restoreDraft,
    } as unknown as WorksheetSession;

    const wrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );

    const { result } = renderHook(
      () => {
        const targetsByIdRef = useRef(new Map([[42, pgTarget]]));
        const persistAliveRef = useRef(true);
        const workspaceHydratedRef = useRef(true);
        const editorViewRef = useRef(null);
        return useSqlFileAndCopilot({
          session: mockSession,
          targetsByIdRef,
          persistAliveRef,
          workspaceHydrated: true,
          workspaceHydratedRef,
          markLocalWorkspaceChanged: vi.fn(),
          setWorksheetLimitReached: vi.fn(),
          setActiveTab: vi.fn(),
          activeWorksheetId: "ws-1",
          worksheetTarget: pgTarget,
          worksheetEngine: "postgresql",
          canExecute: true,
          canOpenSqlFile: true,
          showSqlDraftDownload: true,
          isSqlInsertTarget: true,
          editorViewRef,
        });
      },
      { wrapper },
    );

    expect(result.current.sqlFileNotice).toBeNull();
    expect(restoreDraft).toHaveBeenCalledTimes(1);
    expect(restoreDraft).toHaveBeenCalledWith(
      {
        targetId: 42,
        statement: 'EXPLAIN (BUFFERS) SELECT * FROM "public"."order_line_items" LIMIT 50;',
        activeDatabase: "advisorpg",
        activeSchema: "public",
      },
      { enforceWorkspaceBudget: true },
    );
  });

  it("generalizes Maintenance tab across PostgreSQL (PG Advisor) and MySQL (Maintenance & Cleanup) and supports legacy pgMaintenance alias", async () => {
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

    // PG target exposes the generalized Maintenance tab and renders PG Advisor panel
    const maintTab = screen.getByTestId("db-diag-tab-maintenance");
    expect(maintTab).toBeVisible();
    expect(maintTab).toHaveTextContent("维护与清理");

    await user.click(maintTab);
    expect(
      await screen.findByTestId("db-diag-tabpanel-pgMaintenance"),
    ).toBeVisible();

    // Switching to MySQL target keeps the generalized Maintenance tab and renders MySQL Maintenance tabpanel (hiding PG Advisor)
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

    expect(screen.getByTestId("db-diag-tab-maintenance")).toBeVisible();
    expect(screen.queryByTestId("db-diag-tabpanel-pgMaintenance")).toBeNull();
    expect(
      await screen.findByTestId("db-diag-tabpanel-maintenance"),
    ).toBeVisible();

    // Legacy controlled activeTab="pgMaintenance" transparently normalizes to maintenance on PG
    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <DBDiagInsightsTabs
                  resourceId={42}
                  overview={buildOverview("postgresql", 42)}
                  activeTab="pgMaintenance"
                  canDraftIndex
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("db-diag-tabpanel-pgMaintenance"),
    ).toBeVisible();
  });
});
