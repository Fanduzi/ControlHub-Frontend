import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-diagnostics")
  >("@/services/db-diagnostics");
  return {
    ...actual,
    getDatabaseDiagnosticsOverview: vi.fn(),
    getDatabaseWorkload: vi.fn(),
    getDatabaseDiagnosticsHistory: vi.fn(),
    listDatabaseRemediations: vi.fn(),
  };
});

vi.mock("@/services/resources", () => ({
  getResourceById: vi.fn().mockResolvedValue({
    resource: { id: 42, environmentId: 1, displayName: "Shop Demo MySQL" },
  }),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    {
      id: 1,
      name: "Production",
      slug: "prod",
      tier: "production",
      description: "",
      createdAt: "",
    },
  ]),
}));

const mockOperatorSession = vi.fn();
vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: () => mockOperatorSession(),
}));

import { DBDiagWorkloadChart } from "@/components/db-diagnostics/db-diag-workload-chart";
import { DBDiagWorkloadTab } from "@/components/db-diagnostics/db-diag-workload-tab";
import { DatabaseDiagnosticsPage } from "@/components/db-diagnostics/db-diagnostics-page";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  getDatabaseDiagnosticsOverview,
  getDatabaseWorkload,
} from "@/services/db-diagnostics";
import type {
  DBDiagOverviewResponse,
  DBWorkloadAttributionResponse,
} from "@/types/db-diagnostics";

const mockOverview = vi.mocked(getDatabaseDiagnosticsOverview);
const mockWorkload = vi.mocked(getDatabaseWorkload);

function buildWorkloadResponse(
  overrides: Partial<DBWorkloadAttributionResponse> = {},
): DBWorkloadAttributionResponse {
  return {
    resourceId: 42,
    resourceName: "Shop Demo MySQL",
    engine: "mysql",
    targetGeneration: 1,
    window: "1h",
    from: "2026-12-24T00:00:00Z",
    to: "2026-12-24T01:00:00Z",
    op: "all",
    metric: "rows_affected",
    capabilityStatus: "available",
    capabilityReason: null,
    wholeInstanceRedacted: false,
    counterResetDetected: false,
    sampleCount: 12,
    latestCapturedAt: "2026-12-24T00:59:00Z",
    binlogIntegration: {
      configured: false,
      provider: null,
      recommendedFrom: "2026-12-24T00:00:00Z",
      recommendedTo: "2026-12-24T01:00:00Z",
      focusTable: null,
    },
    series: [
      {
        tableKey: "shop_demo.orders",
        databaseName: "shop_demo",
        tableName: "orders",
        dominantOp: "update",
        totalValue: 148200,
        surgeRatio: 4.8,
        points: [
          {
            capturedAt: "2026-12-24T00:15:00Z",
            value: 12000,
            rowsAffected: 12000,
            qps: 110.2,
            latencyMs: 920,
            rowsExamined: 35000,
            counterReset: false,
          },
          {
            capturedAt: "2026-12-24T00:45:00Z",
            value: 24500,
            rowsAffected: 24500,
            qps: 408.3,
            latencyMs: 3120.5,
            rowsExamined: 98000,
            counterReset: false,
          },
        ],
      },
      {
        tableKey: "shop_demo.payments",
        databaseName: "shop_demo",
        tableName: "payments",
        dominantOp: "insert",
        totalValue: 32000,
        surgeRatio: 1.2,
        points: [
          {
            capturedAt: "2026-12-24T00:15:00Z",
            value: 6200,
            rowsAffected: 6200,
            qps: 50.0,
            latencyMs: 320,
            rowsExamined: 12000,
            counterReset: false,
          },
          {
            capturedAt: "2026-12-24T00:45:00Z",
            value: 7400,
            rowsAffected: 7400,
            qps: 58.1,
            latencyMs: 410,
            rowsExamined: 14500,
            counterReset: false,
          },
        ],
      },
    ],
    replicationLagSeries: [
      {
        capturedAt: "2026-12-24T00:15:00Z",
        maxLagMs: 400,
        status: "healthy",
      },
      {
        capturedAt: "2026-12-24T00:45:00Z",
        maxLagMs: 4200,
        status: "warning",
      },
    ],
    timelineMarkers: [
      {
        id: "change:5",
        kind: "change",
        occurredAt: "2026-12-24T00:35:00Z",
        title: "CHG-000005",
        severity: "medium",
        status: "executing",
        href: "/changes/5",
      },
      {
        id: "alert:88",
        kind: "alert",
        occurredAt: "2026-12-24T00:48:00Z",
        title: "Replica lag spike",
        severity: "critical",
        status: "firing",
        href: "/incidents/12",
      },
    ],
    tables: [
      {
        tableKey: "shop_demo.orders",
        databaseName: "shop_demo",
        tableName: "orders",
        dominantOp: "update",
        rowsAffected: 148200,
        qps: 41.2,
        totalLatencyMs: 18420.5,
        rowsExamined: 612000,
        writeSharePct: 74.5,
        surgeRatio: 4.8,
        attributionSource: "hybrid",
        topDigests: [
          {
            digest: "a1b2c3d4",
            digestText:
              "UPDATE `orders` JOIN `users` ON ... SET `orders`.`status` = ? WHERE `users`.`tier` = ?",
            opType: "update",
            stmtCount: 4910,
            rowsAffected: 148200,
            totalLatencyMs: 18420.5,
            rowsExamined: 612000,
            writeTargetConfirmed: true,
            readOnlyJoinedTables: ["shop_demo.users"],
          },
        ],
      },
      {
        tableKey: "shop_demo.payments",
        databaseName: "shop_demo",
        tableName: "payments",
        dominantOp: "insert",
        rowsAffected: 32000,
        qps: 12.1,
        totalLatencyMs: 2100,
        rowsExamined: 32000,
        writeSharePct: 16.0,
        surgeRatio: 1.2,
        attributionSource: "table_io",
        topDigests: [],
      },
    ],
    replicationLagCulprits: [
      {
        tableKey: "shop_demo.orders",
        databaseName: "shop_demo",
        tableName: "orders",
        dominantOp: "update",
        rowsAffected: 148200,
        writeSharePct: 74.5,
        surgeRatio: 4.8,
        reason:
          "Write surge (4.8x baseline, 74.5% of total writes) coincides with replication lag.",
      },
    ],
    ...overrides,
  };
}

function buildOverview(
  overrides: Partial<DBDiagOverviewResponse> = {},
): DBDiagOverviewResponse {
  return {
    resourceId: 42,
    resourceName: "Shop Demo MySQL",
    targetGeneration: 1,
    engine: "mysql",
    serverFlavor: "mysql",
    serverVersion: "8.0.40",
    status: "warning",
    capturedAt: "2026-12-24T00:59:00Z",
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
      activeSessions: 14,
      blockedSessions: 0,
      rootBlockerCount: 0,
      maxLockWaitMs: 0,
      maxTrxAgeSec: 2,
      partialTree: false,
      sessions: [],
      blockingWaits: [],
      metadataLockWaits: [],
    },
    replication: {
      status: "available",
      role: "replica",
      maxLagMs: 4200,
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
    remediationAvailable: true,
    errorCode: null,
    errorSummary: null,
    ...overrides,
  };
}

function renderWithProviders(
  ui: React.ReactNode,
  locale: "en" | "zh-CN" = "en",
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    queryClient: qc,
    ...render(
      <QueryClientProvider client={qc}>
        <IntlProvider
          locale={locale}
          messages={locale === "zh-CN" ? zhMessages : enMessages}
        >
          {ui}
        </IntlProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("v1.21.0 DBDiagWorkloadChart (pure SVG)", () => {
  it("renders multi-table curves, solos via legend toggle, toggles lag overlay, shows markers & emits drag-brush range", async () => {
    const user = userEvent.setup();
    const onBrushRange = vi.fn();
    const onResetZoom = vi.fn();
    const fixture = buildWorkloadResponse();

    renderWithProviders(
      <DBDiagWorkloadChart
        series={fixture.series}
        replicationLagSeries={fixture.replicationLagSeries}
        timelineMarkers={fixture.timelineMarkers}
        metric="rows_affected"
        from={fixture.from}
        to={fixture.to}
        isCustomZoom
        onBrushRange={onBrushRange}
        onResetZoom={onResetZoom}
      />,
    );

    // Multi-table curves + lag overlay rendered
    expect(screen.getByTestId("workload-series-shop_demo.orders")).toBeInTheDocument();
    expect(screen.getByTestId("workload-series-shop_demo.payments")).toBeInTheDocument();
    expect(screen.getByTestId("workload-lag-overlay-line")).toBeInTheDocument();

    // Legend solo toggle
    await user.click(screen.getByTestId("workload-legend-item-shop_demo.orders"));
    expect(screen.getByTestId("workload-series-shop_demo.orders")).toBeInTheDocument();
    expect(screen.queryByTestId("workload-series-shop_demo.payments")).not.toBeInTheDocument();

    // Clicking again restores all series
    await user.click(screen.getByTestId("workload-legend-item-shop_demo.orders"));
    expect(screen.getByTestId("workload-series-shop_demo.payments")).toBeInTheDocument();

    // Toggle replication lag overlay off & back on
    await user.click(screen.getByTestId("workload-lag-toggle"));
    expect(screen.queryByTestId("workload-lag-overlay-line")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("workload-lag-toggle"));
    expect(screen.getByTestId("workload-lag-overlay-line")).toBeInTheDocument();

    // Hover plot area renders crosshair & tooltip
    const plotArea = screen.getByTestId("workload-chart-plot-area");
    fireEvent.pointerMove(plotArea, { clientX: 480 });
    expect(screen.getByTestId("workload-chart-crosshair")).toBeInTheDocument();
    expect(screen.getByTestId("workload-chart-tooltip")).toHaveTextContent(
      "shop_demo.orders",
    );

    // Drag-brush emits ordered ISO timestamps
    fireEvent.pointerDown(plotArea, { clientX: 200, button: 0 });
    fireEvent.pointerMove(plotArea, { clientX: 460 });
    expect(screen.getByTestId("workload-chart-brush-rect")).toBeInTheDocument();
    fireEvent.pointerUp(plotArea, { clientX: 460 });
    expect(onBrushRange).toHaveBeenCalledTimes(1);
    const [fromIso, toIso] = onBrushRange.mock.calls[0]!;
    expect(Date.parse(fromIso)).toBeLessThan(Date.parse(toIso));

    // Reset Zoom button
    await user.click(screen.getByTestId("workload-chart-reset-zoom"));
    expect(onResetZoom).toHaveBeenCalledTimes(1);

    // Click timeline marker chip opens popover with link
    await user.click(screen.getByTestId("workload-marker-chip-change:5"));
    const popover = screen.getByTestId("workload-marker-popover");
    expect(popover).toHaveTextContent("CHG-000005");
    expect(screen.getByTestId("workload-marker-link")).toHaveAttribute(
      "href",
      "/changes/5",
    );
  });
});

describe("v1.21.0 DBDiagWorkloadTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders ranked tables, surge highlight, writeTargetConfirmed badge, readOnlyJoinedTables chips, and binlog banner when configured", async () => {
    const user = userEvent.setup();
    mockWorkload.mockResolvedValue(
      buildWorkloadResponse({
        binlogIntegration: {
          configured: true,
          provider: "binlogserver",
          recommendedFrom: "2026-12-24T00:30:00Z",
          recommendedTo: "2026-12-24T01:00:00Z",
          focusTable: "shop_demo.orders",
        },
      }),
    );

    renderWithProviders(
      <DBDiagWorkloadTab resourceId={42} engine="mysql" targetGeneration={1} />,
    );

    expect(await screen.findByTestId("workload-ranked-table")).toBeInTheDocument();
    expect(screen.getByTestId("workload-binlog-banner")).toHaveTextContent(
      "binlogserver",
    );
    expect(screen.getByTestId("workload-surge-shop_demo.orders")).toHaveAttribute(
      "data-surge-high",
      "true",
    );
    expect(
      screen.getByTestId("workload-surge-shop_demo.payments"),
    ).toHaveAttribute("data-surge-high", "false");

    // Expand top normalized digests
    await user.click(screen.getByTestId("workload-expand-shop_demo.orders"));
    const digestPanel = screen.getByTestId(
      "workload-table-digests-shop_demo.orders",
    );
    expect(digestPanel).toHaveTextContent("UPDATE `orders` JOIN `users`");
    expect(screen.getByTestId("workload-write-target-a1b2c3d4")).toHaveAttribute(
      "data-confirmed",
      "true",
    );
    expect(screen.getByTestId("workload-readonly-joined-chip")).toHaveTextContent(
      "shop_demo.users",
    );
  });

  it("displays honest banners for wholeInstanceRedacted, counterResetDetected, permission_denied, and unconfigured", async () => {
    const user = userEvent.setup();
    mockWorkload.mockResolvedValueOnce(
      buildWorkloadResponse({
        capabilityStatus: "permission_denied",
        capabilityReason: "Missing SELECT on performance_schema.table_io_waits_summary_by_table",
        wholeInstanceRedacted: true,
        counterResetDetected: true,
        tables: [
          {
            tableKey: "shop_demo.orders",
            databaseName: "shop_demo",
            tableName: "orders",
            dominantOp: "update",
            rowsAffected: 5000,
            qps: 10,
            totalLatencyMs: 400,
            rowsExamined: 10000,
            writeSharePct: 80,
            surgeRatio: 3.1,
            attributionSource: "table_io",
            topDigests: [],
          },
        ],
      }),
    );

    renderWithProviders(
      <DBDiagWorkloadTab resourceId={42} engine="postgresql" targetGeneration={2} />,
    );

    const capBanner = await screen.findByTestId("workload-capability-banner");
    expect(capBanner).toHaveAttribute("data-capability-status", "permission_denied");
    expect(capBanner).toHaveTextContent("performance_schema");
    expect(screen.getByTestId("workload-counter-reset-banner")).toBeInTheDocument();
    expect(screen.getByTestId("workload-redacted-banner")).toBeInTheDocument();
    expect(screen.queryByTestId("workload-binlog-banner")).not.toBeInTheDocument();

    // Expanding redacted table shows honest redaction notice
    await user.click(screen.getByTestId("workload-expand-shop_demo.orders"));
    expect(
      screen.getByTestId("workload-digests-redacted-shop_demo.orders"),
    ).toBeInTheDocument();
  });

  it("handles capabilityStatus=unconfigured and brush-zoom -> custom range -> reset zoom cycle", async () => {
    const user = userEvent.setup();
    mockWorkload.mockImplementation(async (_id, params) =>
      buildWorkloadResponse({
        window: params?.window ?? "1h",
        from: params?.from ?? "2026-12-24T00:00:00Z",
        to: params?.to ?? "2026-12-24T01:00:00Z",
        capabilityStatus:
          params?.window === "custom" ? "available" : "unconfigured",
        capabilityReason: null,
      }),
    );

    renderWithProviders(
      <DBDiagWorkloadTab resourceId={42} engine="mysql" targetGeneration={1} />,
    );

    const capBanner = await screen.findByTestId("workload-capability-banner");
    expect(capBanner).toHaveAttribute("data-capability-status", "unconfigured");

    // Drag-brush across chart plot area triggers custom range query
    const plotArea = screen.getByTestId("workload-chart-plot-area");
    fireEvent.pointerDown(plotArea, { clientX: 180, button: 0 });
    fireEvent.pointerMove(plotArea, { clientX: 500 });
    fireEvent.pointerUp(plotArea, { clientX: 500 });

    expect(
      await screen.findByTestId("workload-custom-zoom-badge"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(mockWorkload).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          window: "custom",
          from: expect.any(String),
          to: expect.any(String),
        }),
        expect.anything(),
      );
    });

    // Clicking Reset Zoom restores preset window
    await user.click(screen.getByTestId("workload-chart-reset-zoom"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("workload-custom-zoom-badge"),
      ).not.toBeInTheDocument();
    });
  });

  it("cancels stale manual refresh=true responses when switching window before resolution", async () => {
    const user = userEvent.setup();
    let resolveStaleRefresh!: (val: DBWorkloadAttributionResponse) => void;
    const staleRefreshPromise = new Promise<DBWorkloadAttributionResponse>(
      (resolve) => {
        resolveStaleRefresh = resolve;
      },
    );

    mockWorkload.mockImplementation(async (_id, params) => {
      if (params?.refresh) {
        return staleRefreshPromise;
      }
      if (params?.window === "24h") {
        return buildWorkloadResponse({
          window: "24h",
          sampleCount: 99,
        });
      }
      return buildWorkloadResponse({ window: "1h", sampleCount: 12 });
    });

    renderWithProviders(
      <DBDiagWorkloadTab resourceId={42} engine="tidb" targetGeneration={1} />,
    );

    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "12",
    );

    // Start manual refresh
    await user.click(screen.getByTestId("workload-refresh-btn"));
    // Switch window to 24h while refresh is still in-flight
    await user.click(screen.getByTestId("workload-window-24h"));
    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "99",
    );

    // Now resolve the stale 1h refresh with sampleCount=777 -> must NOT overwrite 24h view!
    resolveStaleRefresh(buildWorkloadResponse({ window: "1h", sampleCount: 777 }));
    await waitFor(() => {
      expect(screen.getByTestId("workload-sample-count")).toHaveTextContent("99");
    });
  });
});

describe("v1.21.0 DatabaseDiagnosticsPage deep-links, replication culprits & target switch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOperatorSession.mockReturnValue({
      provided: true,
      loading: false,
      identity: { userId: 1, role: "admin", email: "admin@example.com" },
      features: {},
    });
  });

  it("honors deep-link query params (?tab=workload&table=...&window=6h&op=write&metric=qps) and resets cleanly on target switch", async () => {
    const user = userEvent.setup();
    mockOverview.mockImplementation(async (id) =>
      buildOverview({
        resourceId: id,
        resourceName: id === 42 ? "Shop Demo MySQL" : "Analytics PG",
        engine: id === 42 ? "mysql" : "postgresql",
      }),
    );
    mockWorkload.mockImplementation(async (id, params) =>
      buildWorkloadResponse({
        resourceId: id,
        resourceName: id === 42 ? "Shop Demo MySQL" : "Analytics PG",
        engine: id === 42 ? "mysql" : "postgresql",
        window: params?.window ?? "1h",
        op: params?.op ?? "all",
        metric: params?.metric ?? "rows_affected",
        tables:
          id === 42
            ? buildWorkloadResponse().tables
            : [
                {
                  tableKey: "analytics.events",
                  databaseName: "analytics",
                  tableName: "events",
                  dominantOp: "insert",
                  rowsAffected: 50000,
                  qps: 80,
                  totalLatencyMs: 1200,
                  rowsExamined: 50000,
                  writeSharePct: 95,
                  surgeRatio: 2.5,
                  attributionSource: "table_io",
                  topDigests: [],
                },
              ],
      }),
    );

    function TargetSwitcher() {
      const navigate = useNavigate();
      return (
        <button
          type="button"
          data-testid="switch-target-99"
          onClick={() => navigate("/databases/99/diagnostics?tab=workload")}
        >
          Switch to 99
        </button>
      );
    }

    renderWithProviders(
      <MemoryRouter
        initialEntries={[
          "/databases/42/diagnostics?tab=workload&table=shop_demo.orders&window=6h&op=write&metric=qps",
        ]}
      >
        <TargetSwitcher />
        <Routes>
          <Route
            path="/databases/:id/diagnostics"
            element={<DatabaseDiagnosticsPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      await screen.findByTestId("db-diag-tabpanel-workload"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("workload-table-input")).toHaveValue(
      "shop_demo.orders",
    );
    await waitFor(() => {
      expect(mockWorkload).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          window: "6h",
          op: "write",
          metric: "qps",
          table: "shop_demo.orders",
        }),
        expect.anything(),
      );
    });

    // Switch target to resource 99 -> must clear old table filter and render only target 99 rows
    await user.click(screen.getByTestId("switch-target-99"));
    expect(
      await screen.findByTestId("workload-table-row-analytics.events"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("workload-table-row-shop_demo.orders"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("workload-table-input")).toHaveValue("");
  });

  it("renders Suspected Write-Storm Culprits in Replication Panel and jumps straight to focused Workload tab", async () => {
    const user = userEvent.setup();
    mockOverview.mockResolvedValue(buildOverview({ resourceId: 42 }));
    mockWorkload.mockResolvedValue(buildWorkloadResponse({ resourceId: 42 }));

    renderWithProviders(
      <MemoryRouter initialEntries={["/databases/42/diagnostics"]}>
        <Routes>
          <Route
            path="/databases/:id/diagnostics"
            element={<DatabaseDiagnosticsPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const culpritSection = await screen.findByTestId(
      "db-diag-replication-write-culprits",
    );
    expect(culpritSection).toHaveTextContent("shop_demo.orders");
    expect(culpritSection).toHaveTextContent("4.8×");

    await user.click(
      screen.getByTestId("replication-inspect-culprit-shop_demo.orders"),
    );

    expect(
      await screen.findByTestId("db-diag-tabpanel-workload"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("workload-table-input")).toHaveValue(
      "shop_demo.orders",
    );
  });

  it("exposes Workload tab across MySQL, TiDB, and PostgreSQL engines", async () => {
    for (const engine of ["mysql", "tidb", "postgresql"] as const) {
      mockOverview.mockResolvedValueOnce(
        buildOverview({ resourceId: 42, engine, serverFlavor: engine }),
      );
      mockWorkload.mockResolvedValueOnce(
        buildWorkloadResponse({ resourceId: 42, engine }),
      );
      const rendered = renderWithProviders(
        <MemoryRouter initialEntries={["/databases/42/diagnostics"]}>
          <Routes>
            <Route
              path="/databases/:id/diagnostics"
              element={<DatabaseDiagnosticsPage />}
            />
          </Routes>
        </MemoryRouter>,
      );
      expect(
        await screen.findByTestId("db-diag-tab-workload"),
      ).toBeInTheDocument();
      rendered.unmount();
    }
  });
});
