import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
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
import { createAppQueryClient } from "@/lib/query-client";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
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

  it("v1.25.1: emits strictly unique Y-axis tick labels (0, 1) without duplicate '1' when all workload values are zero or <= 1", () => {
    const zeroFixture = buildWorkloadResponse({
      series: [
        {
          tableKey: "shop_demo.idle_table",
          databaseName: "shop_demo",
          tableName: "idle_table",
          dominantOp: "select",
          totalValue: 0,
          surgeRatio: null,
          points: [
            {
              capturedAt: "2026-12-24T00:00:00Z",
              value: 0,
              rowsAffected: 0,
              qps: 0,
              latencyMs: 0,
              rowsExamined: 0,
              counterReset: false,
            },
            {
              capturedAt: "2026-12-24T00:30:00Z",
              value: 0,
              rowsAffected: 0,
              qps: 0,
              latencyMs: 0,
              rowsExamined: 0,
              counterReset: false,
            },
            {
              capturedAt: "2026-12-24T01:00:00Z",
              value: 0,
              rowsAffected: 0,
              qps: 0,
              latencyMs: 0,
              rowsExamined: 0,
              counterReset: false,
            },
          ],
        },
      ],
      replicationLagSeries: [],
      timelineMarkers: [],
    });

    const { unmount } = renderWithProviders(
      <DBDiagWorkloadChart
        series={zeroFixture.series}
        metric="rows_affected"
        from={zeroFixture.from}
        to={zeroFixture.to}
      />,
    );

    const zeroTickLabels = screen
      .getAllByTestId("workload-y-tick-label")
      .map((el) => el.textContent?.trim());
    expect(zeroTickLabels).toEqual(["0", "1"]);
    expect(new Set(zeroTickLabels).size).toBe(zeroTickLabels.length);
    unmount();

    // Peak=1 (top=1.08) also deduplicates rounded middle tick 0.54 -> "1"
    const unitFixture = buildWorkloadResponse({
      series: [
        {
          tableKey: "shop_demo.tiny_table",
          databaseName: "shop_demo",
          tableName: "tiny_table",
          dominantOp: "update",
          totalValue: 1,
          surgeRatio: null,
          points: [
            {
              capturedAt: "2026-12-24T00:00:00Z",
              value: 0,
              rowsAffected: 0,
              qps: 0,
              latencyMs: 0,
              rowsExamined: 0,
              counterReset: false,
            },
            {
              capturedAt: "2026-12-24T01:00:00Z",
              value: 1,
              rowsAffected: 1,
              qps: 0.1,
              latencyMs: 1,
              rowsExamined: 1,
              counterReset: false,
            },
          ],
        },
      ],
      replicationLagSeries: [],
      timelineMarkers: [],
    });
    renderWithProviders(
      <DBDiagWorkloadChart
        series={unitFixture.series}
        metric="rows_affected"
        from={unitFixture.from}
        to={unitFixture.to}
      />,
    );
    const unitTickLabels = screen
      .getAllByTestId("workload-y-tick-label")
      .map((el) => el.textContent?.trim());
    expect(unitTickLabels).toEqual(["0", "1"]);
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
        targetGeneration: 2,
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

  // P1 #4: Target rebind generation 1 -> generation 2 inside 10s staleTime window
  it("fetches fresh generation-2 workload and culprits on target rebind inside 10s staleTime window with zero generation-1 data shown", async () => {
    const user = userEvent.setup();
    const appQueryClient = createAppQueryClient(); // uses real 10_000ms staleTime

    mockOverview
      .mockResolvedValueOnce(
        buildOverview({ resourceId: 42, targetGeneration: 1 }),
      )
      .mockResolvedValueOnce(
        buildOverview({ resourceId: 42, targetGeneration: 2 }),
      );

    let activeGen = 1;
    mockWorkload.mockImplementation(async () =>
      activeGen === 1
        ? buildWorkloadResponse({
            resourceId: 42,
            targetGeneration: 1,
            sampleCount: 11,
            tables: [
              {
                tableKey: "gen1_db.old_orders",
                databaseName: "gen1_db",
                tableName: "old_orders",
                dominantOp: "update",
                rowsAffected: 1000,
                qps: 5,
                totalLatencyMs: 200,
                rowsExamined: 2000,
                writeSharePct: 90,
                surgeRatio: 3.0,
                attributionSource: "table_io",
                topDigests: [],
              },
            ],
            replicationLagCulprits: [
              {
                tableKey: "gen1_db.old_orders",
                databaseName: "gen1_db",
                tableName: "old_orders",
                dominantOp: "update",
                rowsAffected: 1000,
                writeSharePct: 90,
                surgeRatio: 3.0,
                reason: "Gen 1 write surge",
              },
            ],
          })
        : buildWorkloadResponse({
            resourceId: 42,
            targetGeneration: 2,
            sampleCount: 22,
            tables: [
              {
                tableKey: "gen2_db.new_orders",
                databaseName: "gen2_db",
                tableName: "new_orders",
                dominantOp: "insert",
                rowsAffected: 9000,
                qps: 40,
                totalLatencyMs: 800,
                rowsExamined: 9000,
                writeSharePct: 95,
                surgeRatio: 5.5,
                attributionSource: "hybrid",
                topDigests: [],
              },
            ],
            replicationLagCulprits: [
              {
                tableKey: "gen2_db.new_orders",
                databaseName: "gen2_db",
                tableName: "new_orders",
                dominantOp: "insert",
                rowsAffected: 9000,
                writeSharePct: 95,
                surgeRatio: 5.5,
                reason: "Gen 2 write surge",
              },
            ],
          }),
    );

    render(
      <QueryClientProvider client={appQueryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases/42/diagnostics?tab=workload"]}>
            <Routes>
              <Route
                path="/databases/:id/diagnostics"
                element={<DatabaseDiagnosticsPage />}
              />
            </Routes>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("workload-table-row-gen1_db.old_orders"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("replication-culprit-gen1_db.old_orders"),
    ).toBeInTheDocument();

    // Target rebinds to generation 2 inside the 10s staleTime window
    activeGen = 2;
    await user.click(screen.getByTestId("db-diag-refresh-button"));

    expect(
      await screen.findByTestId("workload-table-row-gen2_db.new_orders"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("replication-culprit-gen2_db.new_orders"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("workload-table-row-gen1_db.old_orders"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("replication-culprit-gen1_db.old_orders"),
    ).not.toBeInTheDocument();
  });

  // P1 #4 (outage fallback cache): 502 gen-1 -> healthy gen-2 -> 502 gen-2 inside 10s staleTime
  // must purge stale "unknown" fallback cache and fetch fresh gen-2 persisted rows with zero gen-1 rows.
  it("never restores stale gen-1 outage fallback cache on a second 502 outage after generation-2 is confirmed", async () => {
    const user = userEvent.setup();
    const appQueryClient = createAppQueryClient(); // real 10_000ms staleTime

    mockOverview
      .mockRejectedValueOnce(
        new ApiError(502, "target unreachable", undefined, "db_diag_unreachable"),
      )
      .mockResolvedValueOnce(
        buildOverview({ resourceId: 42, targetGeneration: 2 }),
      )
      .mockRejectedValueOnce(
        new ApiError(502, "target unreachable", undefined, "db_diag_unreachable"),
      );

    let activeGen = 1;
    mockWorkload.mockImplementation(async () =>
      activeGen === 1
        ? buildWorkloadResponse({
            resourceId: 42,
            targetGeneration: 1,
            sampleCount: 11,
            tables: [
              {
                tableKey: "gen1_db.old_orders",
                databaseName: "gen1_db",
                tableName: "old_orders",
                dominantOp: "update",
                rowsAffected: 1000,
                qps: 5,
                totalLatencyMs: 200,
                rowsExamined: 2000,
                writeSharePct: 90,
                surgeRatio: 3.0,
                attributionSource: "table_io",
                topDigests: [],
              },
            ],
          })
        : buildWorkloadResponse({
            resourceId: 42,
            targetGeneration: 2,
            sampleCount: 22,
            tables: [
              {
                tableKey: "gen2_db.new_orders",
                databaseName: "gen2_db",
                tableName: "new_orders",
                dominantOp: "insert",
                rowsAffected: 9000,
                qps: 40,
                totalLatencyMs: 800,
                rowsExamined: 9000,
                writeSharePct: 95,
                surgeRatio: 5.5,
                attributionSource: "hybrid",
                topDigests: [],
              },
            ],
          }),
    );

    render(
      <QueryClientProvider client={appQueryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases/42/diagnostics?tab=workload"]}>
            <Routes>
              <Route
                path="/databases/:id/diagnostics"
                element={<DatabaseDiagnosticsPage />}
              />
            </Routes>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // 1. First outage (gen-1 persisted fallback) -> 11 samples, 1 GET
    expect(await screen.findByTestId("db-diag-error-state")).toHaveAttribute(
      "data-error-code",
      "db_diag_unreachable",
    );
    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "11",
    );
    expect(
      screen.getByTestId("workload-table-row-gen1_db.old_orders"),
    ).toBeInTheDocument();
    expect(mockWorkload).toHaveBeenCalledTimes(1);

    // 2. Healthy refresh after rebind to gen-2 -> 22 samples, 2 cumulative GETs
    activeGen = 2;
    await user.click(screen.getByTestId("db-diag-refresh-button"));

    expect(
      await screen.findByTestId("workload-table-row-gen2_db.new_orders"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("workload-sample-count")).toHaveTextContent("22");
    expect(
      screen.queryByTestId("workload-table-row-gen1_db.old_orders"),
    ).not.toBeInTheDocument();
    expect(mockWorkload).toHaveBeenCalledTimes(2);

    // 3. Second 502 outage within 10s staleTime -> MUST issue 3rd GET and show gen-2 (22), zero gen-1 rows
    await user.click(screen.getByTestId("db-diag-refresh-button"));

    expect(await screen.findByTestId("db-diag-error-state")).toHaveAttribute(
      "data-error-code",
      "db_diag_unreachable",
    );
    expect(
      await screen.findByTestId("db-diag-persisted-workload-panel"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(mockWorkload).toHaveBeenCalledTimes(3);
    });
    expect(
      await screen.findByTestId("workload-table-row-gen2_db.new_orders"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("workload-sample-count")).toHaveTextContent("22");
    expect(
      screen.queryByTestId("workload-table-row-gen1_db.old_orders"),
    ).not.toBeInTheDocument();
  });

  // P1 #8: Malformed custom deep link (?from=invalid&to=...) must not throw RangeError
  // and must preserve valid table/op/metric filters.
  it("handles malformed custom deep link (?from=invalid&to=...) without crashing while preserving table and op filters", async () => {
    mockOverview.mockResolvedValueOnce(buildOverview({ resourceId: 42 }));
    mockWorkload.mockResolvedValue(buildWorkloadResponse({ resourceId: 42 }));

    renderWithProviders(
      <MemoryRouter
        initialEntries={[
          "/databases/42/diagnostics?tab=workload&from=invalid&to=2026-12-24T01:00:00Z&table=orders&op=update",
        ]}
      >
        <Routes>
          <Route
            path="/databases/:id/diagnostics"
            element={<DatabaseDiagnosticsPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    const rangeError = await screen.findByTestId("workload-custom-range-error");
    expect(rangeError).toHaveAttribute("data-error-reason", "invalid_timestamp");
    expect(screen.getByTestId("workload-table-input")).toHaveValue("orders");
    expect(screen.getByTestId("workload-op-select")).toHaveTextContent("UPDATE");
    expect(
      screen.queryByTestId("workload-custom-zoom-badge"),
    ).not.toBeInTheDocument();

    // Must NOT issue any window=custom API query with invalid bounds
    const customCalls = mockWorkload.mock.calls.filter(
      ([, params]) => params?.window === "custom",
    );
    expect(customCalls).toHaveLength(0);
  });

  // P1 #9: Failed live overview probe (502 db_diag_unreachable) on ?tab=workload keeps
  // error banner visible AND renders persisted-only workload history without live refresh.
  it("renders both the live overview error banner and persisted workload history on 502 db_diag_unreachable for ?tab=workload", async () => {
    mockOverview.mockRejectedValueOnce(
      new ApiError(502, "target unreachable", undefined, "db_diag_unreachable"),
    );
    mockWorkload.mockResolvedValueOnce(
      buildWorkloadResponse({ resourceId: 42, sampleCount: 15 }),
    );

    const { unmount } = renderWithProviders(
      <MemoryRouter initialEntries={["/databases/42/diagnostics?tab=workload"]}>
        <Routes>
          <Route
            path="/databases/:id/diagnostics"
            element={<DatabaseDiagnosticsPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("db-diag-error-state")).toHaveAttribute(
      "data-error-code",
      "db_diag_unreachable",
    );
    expect(
      await screen.findByTestId("db-diag-persisted-workload-panel"),
    ).toBeInTheDocument();
    expect(
      await screen.findByTestId("workload-table-row-shop_demo.orders"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("workload-persisted-only-notice"),
    ).toBeInTheDocument();
    // Live-only refresh button must be absent in persisted-only mode
    expect(
      screen.queryByTestId("workload-refresh-btn"),
    ).not.toBeInTheDocument();
    unmount();

    // 403 forbidden / 404 unbound MUST NOT render persisted workload fallback
    mockOverview.mockRejectedValueOnce(
      new ApiError(403, "forbidden", undefined, "forbidden"),
    );
    mockWorkload.mockClear();

    renderWithProviders(
      <MemoryRouter initialEntries={["/databases/42/diagnostics?tab=workload"]}>
        <Routes>
          <Route
            path="/databases/:id/diagnostics"
            element={<DatabaseDiagnosticsPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("db-diag-error-state")).toHaveAttribute(
      "data-error-code",
      "forbidden",
    );
    expect(
      screen.queryByTestId("db-diag-persisted-workload-panel"),
    ).not.toBeInTheDocument();
    expect(mockWorkload).not.toHaveBeenCalled();
  });

  // P2 #1: Refreshing 6h updates active 1h culprit query without fetching inactive 15m/24h cache entries.
  it("refreshes active 1h culprit summary when refreshing 6h tab without fetching inactive 15m/24h entries", async () => {
    const user = userEvent.setup();
    const qc = createAppQueryClient();

    // Pre-seed inactive 15m and 24h entries in cache
    qc.setQueryData(
      dbDiagnosticsQueryKeys.workload(42, {
        targetGeneration: 1,
        window: "15m",
        op: "all",
        metric: "rows_affected",
        limit: 10,
      }),
      buildWorkloadResponse({ window: "15m", sampleCount: 3 }),
    );
    qc.setQueryData(
      dbDiagnosticsQueryKeys.workload(42, {
        targetGeneration: 1,
        window: "24h",
        op: "all",
        metric: "rows_affected",
        limit: 10,
      }),
      buildWorkloadResponse({ window: "24h", sampleCount: 50 }),
    );

    let refreshed = false;
    mockOverview.mockResolvedValue(
      buildOverview({ resourceId: 42, targetGeneration: 1 }),
    );
    mockWorkload.mockImplementation(async (_id, params) => {
      if (params?.refresh) {
        refreshed = true;
        return buildWorkloadResponse({
          window: params.window ?? "6h",
          sampleCount: 33,
        });
      }
      if (params?.window === "1h") {
        return buildWorkloadResponse({
          window: "1h",
          replicationLagCulprits: refreshed
            ? [
                {
                  tableKey: "shop_demo.fresh_culprit",
                  databaseName: "shop_demo",
                  tableName: "fresh_culprit",
                  dominantOp: "delete",
                  rowsAffected: 500000,
                  writeSharePct: 88.2,
                  surgeRatio: 7.4,
                  reason: "Fresh surge after manual refresh",
                },
              ]
            : buildWorkloadResponse().replicationLagCulprits,
        });
      }
      return buildWorkloadResponse({
        window: params?.window ?? "6h",
        sampleCount: 12,
      });
    });

    render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter
            initialEntries={["/databases/42/diagnostics?tab=workload&window=6h"]}
          >
            <Routes>
              <Route
                path="/databases/:id/diagnostics"
                element={<DatabaseDiagnosticsPage />}
              />
            </Routes>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("replication-culprit-shop_demo.orders"),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "12",
    );

    mockWorkload.mockClear();

    await user.click(screen.getByTestId("workload-refresh-btn"));

    // 6h sample count updates AND active 1h culprit summary updates
    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "33",
    );
    expect(
      await screen.findByTestId("replication-culprit-shop_demo.fresh_culprit"),
    ).toBeInTheDocument();

    // Inactive 15m and 24h cache entries must NOT have been refetched
    const fetchedWindows = mockWorkload.mock.calls.map(([, p]) => p?.window);
    expect(fetchedWindows).toContain("6h");
    expect(fetchedWindows).toContain("1h");
    expect(fetchedWindows).not.toContain("15m");
    expect(fetchedWindows).not.toContain("24h");
  });

  // P2 #1 (in-flight sibling race): Holding initial 1h culprit GET while refreshing 6h
  // must cancel the stale 1h read, issue a fresh 1h culprit GET, and keep inactive windows idle.
  it("cancels an in-flight initial 1h culprit GET and fetches fresh culprits when 6h manual refresh completes", async () => {
    const user = userEvent.setup();
    const qc = createAppQueryClient();

    // Pre-seed inactive 15m and 24h cache entries
    qc.setQueryData(
      dbDiagnosticsQueryKeys.workload(42, {
        targetGeneration: 1,
        window: "15m",
        op: "all",
        metric: "rows_affected",
        limit: 10,
      }),
      buildWorkloadResponse({ window: "15m", sampleCount: 3 }),
    );
    qc.setQueryData(
      dbDiagnosticsQueryKeys.workload(42, {
        targetGeneration: 1,
        window: "24h",
        op: "all",
        metric: "rows_affected",
        limit: 10,
      }),
      buildWorkloadResponse({ window: "24h", sampleCount: 50 }),
    );

    let resolveHeld1h!: (val: DBWorkloadAttributionResponse) => void;
    let oneHourCalls = 0;

    mockOverview.mockResolvedValue(
      buildOverview({ resourceId: 42, targetGeneration: 1 }),
    );
    mockWorkload.mockImplementation(async (_id, params) => {
      if (params?.refresh) {
        return buildWorkloadResponse({
          window: params.window ?? "6h",
          sampleCount: 33,
        });
      }
      if (params?.window === "1h") {
        oneHourCalls += 1;
        if (oneHourCalls === 1) {
          // Hold initial 1h culprit GET until after 6h manual refresh completes
          return new Promise<DBWorkloadAttributionResponse>((resolve) => {
            resolveHeld1h = resolve;
          });
        }
        return buildWorkloadResponse({
          window: "1h",
          replicationLagCulprits: [
            {
              tableKey: "shop_demo.new_order",
              databaseName: "shop_demo",
              tableName: "new_order",
              dominantOp: "delete",
              rowsAffected: 640000,
              writeSharePct: 91.5,
              surgeRatio: 8.2,
              reason: "Fresh culprit after 6h manual refresh",
            },
          ],
        });
      }
      return buildWorkloadResponse({
        window: params?.window ?? "6h",
        sampleCount: 12,
      });
    });

    render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter
            initialEntries={["/databases/42/diagnostics?tab=workload&window=6h"]}
          >
            <Routes>
              <Route
                path="/databases/:id/diagnostics"
                element={<DatabaseDiagnosticsPage />}
              />
            </Routes>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // 6h loads (12 samples) while initial 1h culprit GET is still in flight
    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "12",
    );
    await waitFor(() => {
      expect(oneHourCalls).toBe(1);
    });
    expect(
      screen.queryByTestId("replication-culprit-shop_demo.orders"),
    ).not.toBeInTheDocument();

    // Refresh 6h -> returns 33 samples, cancels stale 1h GET, and starts fresh 1h GET
    await user.click(screen.getByTestId("workload-refresh-btn"));
    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "33",
    );
    await waitFor(() => {
      expect(oneHourCalls).toBe(2);
    });

    // Release the old held 1h GET -> stale result must be ignored; fresh culprit must display
    resolveHeld1h(
      buildWorkloadResponse({
        window: "1h",
        replicationLagCulprits: [
          {
            tableKey: "shop_demo.orders",
            databaseName: "shop_demo",
            tableName: "orders",
            dominantOp: "update",
            rowsAffected: 148200,
            writeSharePct: 76.4,
            surgeRatio: 4.8,
            reason: "Stale pre-refresh culprit",
          },
        ],
      }),
    );

    expect(
      await screen.findByTestId("replication-culprit-shop_demo.new_order"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("replication-culprit-shop_demo.orders"),
    ).not.toBeInTheDocument();

    // Inactive 15m and 24h entries remained untouched
    const fetchedWindows = mockWorkload.mock.calls.map(([, p]) => p?.window);
    expect(fetchedWindows).not.toContain("15m");
    expect(fetchedWindows).not.toContain("24h");
  });

  // P2 #4: Keyboard-accessible custom time-range controls share validation & URL sync path.
  it("allows keyboard-accessible custom range selection and validates invalid ranges without querying", async () => {
    const user = userEvent.setup();
    mockOverview.mockResolvedValue(buildOverview({ resourceId: 42 }));
    mockWorkload.mockImplementation(async (_id, params) =>
      buildWorkloadResponse({
        window: params?.window ?? "1h",
        from: params?.from ?? "2026-12-24T00:00:00Z",
        to: params?.to ?? "2026-12-24T01:00:00Z",
      }),
    );

    renderWithProviders(
      <MemoryRouter initialEntries={["/databases/42/diagnostics?tab=workload"]}>
        <Routes>
          <Route
            path="/databases/:id/diagnostics"
            element={<DatabaseDiagnosticsPage />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByTestId("workload-ranked-table");

    // Open custom range controls via keyboard-focusable toggle button
    await user.click(screen.getByTestId("workload-window-custom"));
    const fromInput = screen.getByTestId("workload-custom-from-input");
    const toInput = screen.getByTestId("workload-custom-to-input");

    // Invalid reversed range -> shows controlled validation notice, no window=custom API call
    fireEvent.change(fromInput, { target: { value: "2026-12-24T02:00:00" } });
    fireEvent.change(toInput, { target: { value: "2026-12-24T01:00:00" } });
    await user.click(screen.getByTestId("workload-custom-range-apply"));

    expect(
      await screen.findByTestId("workload-custom-range-error"),
    ).toHaveAttribute("data-error-reason", "invalid_order");
    expect(
      mockWorkload.mock.calls.filter(([, p]) => p?.window === "custom"),
    ).toHaveLength(0);

    // Valid range -> applies custom window, syncs URL, and issues window=custom API query
    fireEvent.change(fromInput, { target: { value: "2026-12-24T00:15:00" } });
    fireEvent.change(toInput, { target: { value: "2026-12-24T00:45:00" } });
    await user.click(screen.getByTestId("workload-custom-range-apply"));

    expect(
      await screen.findByTestId("workload-custom-zoom-badge"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("workload-custom-range-error"),
    ).not.toBeInTheDocument();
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
  });

  // New P1 (DST fall-back custom range): Explicitly UTC inputs + preserved original instants
  // ensure zero 1-hour shift across both repeated fall-back hours (05:15–05:45Z, 06:15–06:45Z)
  // and next-day control (2026-11-02).
  it("keeps custom range inputs explicitly in UTC with zero shift on Apply across DST fall-back hours and next-day control", async () => {
    const user = userEvent.setup();

    function LocationSearchProbe() {
      const location = useLocation();
      return <output data-testid="location-search">{location.search}</output>;
    }

    const cases = [
      {
        label: "DST fall-back 1st occurrence (05:15-05:45Z)",
        from: "2026-11-01T05:15:00Z",
        to: "2026-11-01T05:45:00Z",
        expectedFromInput: "2026-11-01T05:15",
        expectedToInput: "2026-11-01T05:45",
      },
      {
        label: "DST fall-back 2nd occurrence (06:15-06:45Z)",
        from: "2026-11-01T06:15:00Z",
        to: "2026-11-01T06:45:00Z",
        expectedFromInput: "2026-11-01T06:15",
        expectedToInput: "2026-11-01T06:45",
      },
      {
        label: "Next-day control (2026-11-02 06:15-06:45Z)",
        from: "2026-11-02T06:15:00Z",
        to: "2026-11-02T06:45:00Z",
        expectedFromInput: "2026-11-02T06:15",
        expectedToInput: "2026-11-02T06:45",
      },
    ];

    for (const tc of cases) {
      vi.clearAllMocks();
      mockOverview.mockResolvedValueOnce(buildOverview({ resourceId: 42 }));
      mockWorkload.mockImplementation(async (_id, params) =>
        buildWorkloadResponse({
          window: params?.window ?? "custom",
          from: params?.from ?? tc.from,
          to: params?.to ?? tc.to,
        }),
      );

      const initialUrl = `/databases/42/diagnostics?tab=workload&window=custom&from=${encodeURIComponent(tc.from)}&to=${encodeURIComponent(tc.to)}&table=shop.orders&op=update`;
      const { unmount } = renderWithProviders(
        <MemoryRouter initialEntries={[initialUrl]}>
          <Routes>
            <Route
              path="/databases/:id/diagnostics"
              element={
                <>
                  <DatabaseDiagnosticsPage />
                  <LocationSearchProbe />
                </>
              }
            />
          </Routes>
        </MemoryRouter>,
      );

      const fromInput = (await screen.findByTestId(
        "workload-custom-from-input",
      )) as HTMLInputElement;
      const toInput = screen.getByTestId(
        "workload-custom-to-input",
      ) as HTMLInputElement;

      // Inputs are explicitly labeled (UTC) and display UTC wall-clock values
      expect(screen.getByLabelText("Start time (UTC)")).toBe(fromInput);
      expect(screen.getByLabelText("End time (UTC)")).toBe(toInput);
      expect(fromInput.value, tc.label).toBe(tc.expectedFromInput);
      expect(toInput.value, tc.label).toBe(tc.expectedToInput);

      await waitFor(() => {
        expect(mockWorkload).toHaveBeenCalledWith(
          42,
          expect.objectContaining({
            window: "custom",
            from: tc.from,
            to: tc.to,
            table: "shop.orders",
            op: "update",
          }),
          expect.anything(),
        );
      });

      // Click Apply without editing either field -> exact same URL & zero shifted GET
      await user.click(screen.getByTestId("workload-custom-range-apply"));

      const liveSearch = new URLSearchParams(
        screen.getByTestId("location-search").textContent ?? "",
      );
      expect(liveSearch.get("from"), tc.label).toBe(tc.from);
      expect(liveSearch.get("to"), tc.label).toBe(tc.to);

      const customCalls = mockWorkload.mock.calls.filter(
        ([, params]) => params?.window === "custom",
      );
      for (const [, params] of customCalls) {
        expect(params?.from, tc.label).toBe(tc.from);
        expect(params?.to, tc.label).toBe(tc.to);
      }

      unmount();
    }

    // Editing only `to` preserves sub-second original `from` instant and parses `to` in UTC
    vi.clearAllMocks();
    mockOverview.mockResolvedValueOnce(buildOverview({ resourceId: 42 }));
    mockWorkload.mockImplementation(async (_id, params) =>
      buildWorkloadResponse({
        window: params?.window ?? "custom",
        from: params?.from ?? "2026-11-01T06:15:00.250Z",
        to: params?.to ?? "2026-11-01T06:45:00.750Z",
      }),
    );

    renderWithProviders(
      <MemoryRouter
        initialEntries={[
          "/databases/42/diagnostics?tab=workload&window=custom&from=2026-11-01T06:15:00.250Z&to=2026-11-01T06:45:00.750Z",
        ]}
      >
        <Routes>
          <Route
            path="/databases/:id/diagnostics"
            element={
              <>
                <DatabaseDiagnosticsPage />
                <LocationSearchProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const toInput = (await screen.findByTestId(
      "workload-custom-to-input",
    )) as HTMLInputElement;
    fireEvent.change(toInput, { target: { value: "2026-11-01T06:50:00" } });
    await user.click(screen.getByTestId("workload-custom-range-apply"));

    await waitFor(() => {
      const liveSearch = new URLSearchParams(
        screen.getByTestId("location-search").textContent ?? "",
      );
      expect(liveSearch.get("from")).toBe("2026-11-01T06:15:00.250Z");
      expect(liveSearch.get("to")).toBe("2026-11-01T06:50:00.000Z");
    });
  });
});

describe("v1.21.0 DBDiagWorkloadChart & DBDiagWorkloadTab race/geometry regression tests (P1 #5, #6, #7, #10, P2 #3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // P1 #5: Older persisted GET must NEVER overwrite newer manual refresh=true in either completion order.
  it("prevents an older in-flight persisted GET from overwriting a newer manual refresh=true in both completion orders", async () => {
    const user = userEvent.setup();

    // Order 1: refresh=true (20) resolves BEFORE initial persisted GET (3)
    let resolveInitial1!: (val: DBWorkloadAttributionResponse) => void;
    let resolveRefresh1!: (val: DBWorkloadAttributionResponse) => void;
    mockWorkload.mockImplementation((_id, params) => {
      if (params?.refresh) {
        return new Promise((resolve) => {
          resolveRefresh1 = resolve;
        });
      }
      return new Promise((resolve) => {
        resolveInitial1 = resolve;
      });
    });

    const first = renderWithProviders(
      <DBDiagWorkloadTab resourceId={42} engine="mysql" targetGeneration={1} />,
    );

    await waitFor(() => {
      expect(mockWorkload).toHaveBeenCalledTimes(1);
    });

    // Click Refresh while initial persisted GET is still pending
    await user.click(screen.getByTestId("workload-refresh-btn"));
    await waitFor(() => {
      expect(mockWorkload).toHaveBeenCalledTimes(2);
    });

    // Resolve refresh=true FIRST with 20 samples
    resolveRefresh1(buildWorkloadResponse({ sampleCount: 20 }));
    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "20",
    );

    // Resolve older persisted GET SECOND with 3 samples -> UI must STAY at 20
    resolveInitial1(buildWorkloadResponse({ sampleCount: 3 }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByTestId("workload-sample-count")).toHaveTextContent("20");
    first.unmount();

    // Order 2: initial persisted GET (3) resolves BEFORE manual refresh=true (20)
    vi.clearAllMocks();
    let resolveInitial2!: (val: DBWorkloadAttributionResponse) => void;
    let resolveRefresh2!: (val: DBWorkloadAttributionResponse) => void;
    mockWorkload.mockImplementation((_id, params) => {
      if (params?.refresh) {
        return new Promise((resolve) => {
          resolveRefresh2 = resolve;
        });
      }
      return new Promise((resolve) => {
        resolveInitial2 = resolve;
      });
    });

    renderWithProviders(
      <DBDiagWorkloadTab resourceId={42} engine="mysql" targetGeneration={1} />,
    );

    await waitFor(() => {
      expect(mockWorkload).toHaveBeenCalledTimes(1);
    });
    await user.click(screen.getByTestId("workload-refresh-btn"));
    await waitFor(() => {
      expect(mockWorkload).toHaveBeenCalledTimes(2);
    });

    resolveInitial2(buildWorkloadResponse({ sampleCount: 3 }));
    expect(await screen.findByTestId("workload-sample-count")).toHaveTextContent(
      "3",
    );

    resolveRefresh2(buildWorkloadResponse({ sampleCount: 20 }));
    await waitFor(() => {
      expect(screen.getByTestId("workload-sample-count")).toHaveTextContent(
        "20",
      );
    });
  });

  // P1 #6: Wide (1200x250) and narrow (380x250) SVG pointer-to-SVG coordinate conversion
  // emits exact timestamps in both drag directions and accurate hover coordinates.
  it("converts drag-brush and hover pointer coordinates accurately at wide (1200x250) and narrow (380x250) SVG sizes", () => {
    const onBrushRange = vi.fn();
    const fixture = buildWorkloadResponse({
      from: "2026-12-24T00:00:00Z",
      to: "2026-12-24T01:00:00Z",
    });

    renderWithProviders(
      <DBDiagWorkloadChart
        series={fixture.series}
        replicationLagSeries={fixture.replicationLagSeries}
        timelineMarkers={fixture.timelineMarkers}
        metric="rows_affected"
        from={fixture.from}
        to={fixture.to}
        onBrushRange={onBrushRange}
      />,
    );

    const svg = screen.getByTestId("workload-chart-svg");
    const plotArea = screen.getByTestId("workload-chart-plot-area");

    // 1. Wide 1200x250 viewport (letterboxed xMidYMid meet: scale=250/264, offsetX=240.151515...)
    // Plot 25% (viewBox x=221) -> screen x=449.431818...; Plot 75% (viewBox x=539) -> screen x=750.568182...
    const wideRect = {
      left: 0,
      top: 0,
      width: 1200,
      height: 250,
      right: 1200,
      bottom: 250,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue(wideRect);

    const wideScale = 250 / 264;
    const wideOffsetX = (1200 - 760 * wideScale) / 2;
    const wideX25 = wideOffsetX + 221 * wideScale;
    const wideX75 = wideOffsetX + 539 * wideScale;

    // Hover at 25% snaps to the 00:15:00Z point (crosshair x=221)
    fireEvent.pointerMove(plotArea, { clientX: wideX25, clientY: 120 });
    expect(
      Number(
        screen.getByTestId("workload-chart-crosshair").getAttribute("x1"),
      ),
    ).toBeCloseTo(221, 1);

    // Wide drag left-to-right
    fireEvent.pointerDown(plotArea, { clientX: wideX25, button: 0, pointerId: 1 });
    fireEvent.pointerMove(plotArea, { clientX: wideX75, pointerId: 1 });
    fireEvent.pointerUp(plotArea, { clientX: wideX75, pointerId: 1 });
    expect(onBrushRange).toHaveBeenNthCalledWith(
      1,
      "2026-12-24T00:15:00.000Z",
      "2026-12-24T00:45:00.000Z",
    );

    // Wide drag right-to-left
    fireEvent.pointerDown(plotArea, { clientX: wideX75, button: 0, pointerId: 1 });
    fireEvent.pointerMove(plotArea, { clientX: wideX25, pointerId: 1 });
    fireEvent.pointerUp(plotArea, { clientX: wideX25, pointerId: 1 });
    expect(onBrushRange).toHaveBeenNthCalledWith(
      2,
      "2026-12-24T00:15:00.000Z",
      "2026-12-24T00:45:00.000Z",
    );

    // 2. Narrow 380x250 viewport (scale=0.5, offsetX=0, left=20)
    const narrowRect = {
      left: 20,
      top: 0,
      width: 380,
      height: 250,
      right: 400,
      bottom: 250,
      x: 20,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue(narrowRect);

    const narrowX25 = 20 + 221 * 0.5;
    const narrowX75 = 20 + 539 * 0.5;

    fireEvent.pointerDown(plotArea, { clientX: narrowX25, button: 0, pointerId: 1 });
    fireEvent.pointerMove(plotArea, { clientX: narrowX75, pointerId: 1 });
    fireEvent.pointerUp(plotArea, { clientX: narrowX75, pointerId: 1 });
    expect(onBrushRange).toHaveBeenNthCalledWith(
      3,
      "2026-12-24T00:15:00.000Z",
      "2026-12-24T00:45:00.000Z",
    );

    fireEvent.pointerDown(plotArea, { clientX: narrowX75, button: 0, pointerId: 1 });
    fireEvent.pointerMove(plotArea, { clientX: narrowX25, pointerId: 1 });
    fireEvent.pointerUp(plotArea, { clientX: narrowX25, pointerId: 1 });
    expect(onBrushRange).toHaveBeenNthCalledWith(
      4,
      "2026-12-24T00:15:00.000Z",
      "2026-12-24T00:45:00.000Z",
    );

    // 3. Inverse getScreenCTM() path when browser provides a screen transform matrix
    const svgWithCtm = svg as unknown as {
      getScreenCTM?: () => {
        a: number;
        b: number;
        c: number;
        d: number;
        e: number;
        f: number;
        inverse: () => {
          a: number;
          b: number;
          c: number;
          d: number;
          e: number;
          f: number;
        };
      } | null;
    };
    const origGetScreenCTM = svgWithCtm.getScreenCTM;
    svgWithCtm.getScreenCTM = () => ({
      a: wideScale,
      b: 0,
      c: 0,
      d: wideScale,
      e: wideOffsetX,
      f: 0,
      inverse: () => ({
        a: 1 / wideScale,
        b: 0,
        c: 0,
        d: 1 / wideScale,
        e: -wideOffsetX / wideScale,
        f: 0,
      }),
    });
    try {
      fireEvent.pointerDown(plotArea, { clientX: wideX25, clientY: 120, button: 0, pointerId: 1 });
      fireEvent.pointerMove(plotArea, { clientX: wideX75, clientY: 120, pointerId: 1 });
      fireEvent.pointerUp(plotArea, { clientX: wideX75, clientY: 120, pointerId: 1 });
      expect(onBrushRange).toHaveBeenNthCalledWith(
        5,
        "2026-12-24T00:15:00.000Z",
        "2026-12-24T00:45:00.000Z",
      );
    } finally {
      svgWithCtm.getScreenCTM = origGetScreenCTM;
    }
  });

  // P1 #7: pointercancel clears drag state & ref so a later pointerup from pointer 2 emits zero callbacks.
  it("clears drag selection on pointercancel and ignores non-matching pointerId releases", () => {
    const onBrushRange = vi.fn();
    const fixture = buildWorkloadResponse();

    renderWithProviders(
      <DBDiagWorkloadChart
        series={fixture.series}
        replicationLagSeries={fixture.replicationLagSeries}
        timelineMarkers={fixture.timelineMarkers}
        metric="rows_affected"
        from={fixture.from}
        to={fixture.to}
        onBrushRange={onBrushRange}
      />,
    );

    const plotArea = screen.getByTestId("workload-chart-plot-area");

    // Pointer 1 starts drag -> move -> pointercancel
    fireEvent.pointerDown(plotArea, { clientX: 430, button: 0, pointerId: 1 });
    fireEvent.pointerMove(plotArea, { clientX: 690, pointerId: 1 });
    expect(screen.getByTestId("workload-chart-brush-rect")).toBeInTheDocument();

    fireEvent.pointerCancel(plotArea, { pointerId: 1 });
    expect(
      screen.queryByTestId("workload-chart-brush-rect"),
    ).not.toBeInTheDocument();

    // Later window pointerup from pointer 2 (and pointer 1) must emit ZERO callbacks
    const pointer2Up = new Event("pointerup", { bubbles: true });
    Object.defineProperty(pointer2Up, "pointerId", { value: 2 });
    window.dispatchEvent(pointer2Up);

    const pointer1Up = new Event("pointerup", { bubbles: true });
    Object.defineProperty(pointer1Up, "pointerId", { value: 1 });
    window.dispatchEvent(pointer1Up);

    expect(onBrushRange).not.toHaveBeenCalled();

    // Also verify non-matching pointerId during active drag is ignored
    fireEvent.pointerDown(plotArea, { clientX: 200, button: 0, pointerId: 3 });
    fireEvent.pointerMove(plotArea, { clientX: 460, pointerId: 3 });
    fireEvent.pointerUp(plotArea, { clientX: 460, pointerId: 4 });
    expect(onBrushRange).not.toHaveBeenCalled();
    expect(screen.getByTestId("workload-chart-brush-rect")).toBeInTheDocument();

    fireEvent.pointerCancel(plotArea, { pointerId: 3 });
    expect(
      screen.queryByTestId("workload-chart-brush-rect"),
    ).not.toBeInTheDocument();
  });

  // P1 #10 & P2 #3: Maintenance marker normalizes /governance-windows -> /changes?tab=windows
  // AND marker rail still renders when numeric series & lag points are absent.
  it("renders event marker rail even when numeric samples are absent and maps /governance-windows to /changes?tab=windows", async () => {
    const user = userEvent.setup();

    renderWithProviders(
      <DBDiagWorkloadChart
        series={[]}
        replicationLagSeries={[]}
        timelineMarkers={[
          {
            id: "maint:1",
            kind: "maintenance",
            occurredAt: "2026-12-24T00:30:00Z",
            title: "Nightly schema maintenance",
            severity: "info",
            status: "active",
            href: "/governance-windows",
          },
        ]}
        metric="rows_affected"
        from="2026-12-24T00:00:00Z"
        to="2026-12-24T01:00:00Z"
      />,
    );

    // Empty chart state renders AND marker rail is still visible alongside it
    expect(screen.getByTestId("workload-chart-empty")).toBeInTheDocument();
    expect(screen.getByTestId("workload-markers-bar")).toBeInTheDocument();

    await user.click(screen.getByTestId("workload-marker-chip-maint:1"));
    expect(screen.getByTestId("workload-marker-popover")).toHaveTextContent(
      "Nightly schema maintenance",
    );
    expect(screen.getByTestId("workload-marker-link")).toHaveAttribute(
      "href",
      "/changes?tab=windows",
    );
  });
});
