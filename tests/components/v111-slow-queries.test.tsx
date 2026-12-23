import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

vi.mock("@/services/db-slow-queries", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-slow-queries")
  >("@/services/db-slow-queries");
  return {
    ...actual,
    getDatabaseSlowQueriesTop: vi.fn(),
    getDatabaseSlowQueriesTrends: vi.fn(),
    createDatabaseSlowQueryIndexDraft: vi.fn(),
  };
});

import { ApiError } from "@/services/api-client";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { DBDiagSlowQueriesTab } from "@/components/db-diagnostics/db-diag-slow-queries-tab";
import {
  createDatabaseSlowQueryIndexDraft,
  getDatabaseSlowQueriesTop,
  getDatabaseSlowQueriesTrends,
} from "@/services/db-slow-queries";
import type { DBDiagOverviewResponse } from "@/types/db-diagnostics";
import type {
  DBSlowQueryTopResponse,
  DBSlowQueryTrendsResponse,
} from "@/types/db-slow-queries";

const mockTop = vi.mocked(getDatabaseSlowQueriesTop);
const mockTrends = vi.mocked(getDatabaseSlowQueriesTrends);
const mockDraft = vi.mocked(createDatabaseSlowQueryIndexDraft);

function buildOverview(
  overrides?: Partial<DBDiagOverviewResponse>,
): DBDiagOverviewResponse {
  return {
    resourceId: 42,
    resourceName: "orders-mysql-01",
    targetGeneration: 1,
    engine: "mysql",
    serverFlavor: "mysql_80",
    serverVersion: "8.0.40",
    capturedAt: "2026-12-16T08:00:00Z",
    status: "warning",
    detailRedactedByScope: false,
    remediationAvailable: true,
    remediationHandlesPartial: false,
    errorCode: null,
    errorSummary: null,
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
      maxTrxAgeSec: 2,
      maxLockWaitMs: 0,
      partialTree: false,
      blockingWaits: [],
      metadataLockWaits: [],
      sessions: [],
    },
    replication: {
      status: "available",
      role: "primary",
      maxLagMs: null,
      channels: [],
      groupMembers: [],
      galera: null,
    },
    deadlocks: {
      status: "available",
      metricEnabled: true,
      totalCount: 0,
      delta: null,
    },
    slowDigests: {
      status: "available",
      items: [],
    },
    ...overrides,
  };
}

function buildTopResponse(
  overrides?: Partial<DBSlowQueryTopResponse>,
): DBSlowQueryTopResponse {
  return {
    resourceId: 42,
    resourceName: "orders-mysql-01",
    targetGeneration: 1,
    engine: "mysql",
    serverFlavor: "mysql_80",
    serverVersion: "8.0.40",
    capturedAt: "2026-12-16T08:05:00Z",
    detailRedactedByScope: false,
    capabilityStatus: "available",
    sortBy: "total_latency",
    schemaFilter: "",
    limit: 20,
    totalLatencyMs: 2400,
    totalExecutions: 320,
    fullScanDigests: 1,
    snapshotPersisted: true,
    items: [
      {
        schemaName: "orders",
        digest: "dig-orders-001",
        digestText: "SELECT * FROM orders WHERE customer_id = ?",
        textUnavailable: false,
        countStar: 220,
        totalLatencyMs: 1800,
        avgLatencyMs: 8.18,
        maxLatencyMs: 120,
        rowsExamined: 55000,
        rowsSent: 220,
        createdTmpDiskTables: 2,
        fullScanCount: 15,
        latencySharePct: 75,
        riskTags: ["full_table_scan", "temp_disk_table", "high_rows_examined"],
        deltaCountStar: 35,
        deltaTotalLatencyMs: 420,
        deltaRowsExamined: 9000,
        deltaFullScanCount: 3,
        counterResetDetected: false,
      },
      {
        schemaName: "billing",
        digest: "dig-billing-002",
        digestText: "SELECT id FROM invoices WHERE status = ?",
        textUnavailable: false,
        countStar: 100,
        totalLatencyMs: 600,
        avgLatencyMs: 6,
        maxLatencyMs: 40,
        rowsExamined: 500,
        rowsSent: 100,
        createdTmpDiskTables: 0,
        fullScanCount: 0,
        latencySharePct: 25,
        riskTags: [],
        counterResetDetected: true,
      },
    ],
    ...overrides,
  };
}

function buildTrendsResponse(
  overrides?: Partial<DBSlowQueryTrendsResponse>,
): DBSlowQueryTrendsResponse {
  return {
    resourceId: 42,
    targetGeneration: 1,
    engine: "mysql",
    hours: 24,
    digestFilter: "",
    schemaFilter: "",
    detailRedactedByScope: false,
    points: [
      {
        capturedAt: "2026-12-16T07:55:00Z",
        digestCount: 2,
        deltaCountStar: null,
        deltaTotalLatencyMs: null,
        deltaRowsExamined: null,
        deltaFullScanCount: null,
        cumulativeTotalLatencyMs: 1980,
        cumulativeCountStar: 285,
        counterResetDetected: false,
      },
      {
        capturedAt: "2026-12-16T08:05:00Z",
        digestCount: 2,
        deltaCountStar: 35,
        deltaTotalLatencyMs: 420,
        deltaRowsExamined: 9000,
        deltaFullScanCount: 3,
        cumulativeTotalLatencyMs: 2400,
        cumulativeCountStar: 320,
        counterResetDetected: false,
      },
    ],
    ...overrides,
  };
}

function renderTab(
  props?: {
    overview?: DBDiagOverviewResponse;
    canDraftIndex?: boolean;
    locale?: "en" | "zh-CN";
  },
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const locale = props?.locale ?? "en";
  const messages = locale === "zh-CN" ? zhMessages : enMessages;
  const overview = props?.overview ?? buildOverview();
  return render(
    <QueryClientProvider client={client}>
      <IntlProvider locale={locale} messages={messages}>
        <DBDiagSlowQueriesTab
          resourceId={overview.resourceId}
          overview={overview}
          canDraftIndex={props?.canDraftIndex ?? true}
        />
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.11.0 Wave 2 — DBDiagSlowQueriesTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTop.mockResolvedValue(buildTopResponse());
    mockTrends.mockResolvedValue(buildTrendsResponse());
  });

  it("renders enriched Top SQL digests, risk tags, deltas, workbench link, and per-digest trend drill-down", async () => {
    const user = userEvent.setup();
    renderTab({ locale: "zh-CN" });

    expect(
      await screen.findByTestId("slow-query-row-dig-orders-001"),
    ).toBeInTheDocument();
    // Closed selects display localized labels rather than raw option values.
    expect(screen.getByTestId("slow-queries-sort-select")).toHaveTextContent(
      "总耗时优先",
    );
    expect(screen.getByTestId("slow-queries-hours-select")).toHaveTextContent(
      "24 小时",
    );
    expect(
      screen.getByTestId("slow-query-risk-dig-orders-001-full_table_scan"),
    ).toHaveTextContent("全表扫描");
    expect(
      screen.getByTestId("slow-query-risk-dig-orders-001-temp_disk_table"),
    ).toHaveTextContent("磁盘临时表");
    expect(
      screen.getByTestId("slow-queries-snapshot-persisted"),
    ).toBeInTheDocument();

    // Workbench link targets /query?targetId=42&database=orders
    const wbLink = screen.getByTestId("slow-query-workbench-btn-dig-orders-001");
    expect(wbLink).toHaveAttribute("href", "/query?targetId=42&database=orders");

    // Click digest to drill down trends with both digest and schema
    await user.click(screen.getByTestId("slow-query-trend-btn-dig-orders-001"));
    await waitFor(() => {
      expect(mockTrends).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          digest: "dig-orders-001",
          schema: "orders",
          hours: 24,
        }),
        expect.anything(),
      );
    });
    expect(
      screen.getByTestId("slow-queries-clear-digest-drilldown"),
    ).toBeInTheDocument();

    // Apply schema filter
    await user.type(screen.getByTestId("slow-queries-schema-input"), "orders");
    await user.click(screen.getByTestId("slow-queries-schema-apply"));
    await waitFor(() => {
      expect(mockTop).toHaveBeenCalledWith(
        42,
        expect.objectContaining({ schema: "orders", sortBy: "total_latency" }),
        expect.anything(),
      );
    });
  });

  it("creates a governed index draft change and renders reviewPath link for editors/admins", async () => {
    const user = userEvent.setup();
    mockDraft.mockResolvedValueOnce({
      change: {
        id: 777,
        changeKey: "CHG-2026-0777",
        title: "Slow query index optimization (orders · dig-orders-0)",
        description: "desc",
        changeType: "database_ddl",
        executionKind: "managed_sql",
        riskLevel: "medium",
        status: "draft",
        resourceId: 42,
        scopeEnvironmentId: 2,
        scopeOwnerId: 1,
        owningTeamId: null,
        plannedStartAt: null,
        plannedEndAt: null,
        rollbackPlan: "ALTER TABLE orders DROP INDEX idx_customer_id;",
        requesterUserId: 1,
        approvedByUserId: null,
        approvedAt: null,
        approvalExpiresAt: null,
        rejectedByUserId: null,
        rejectionReason: null,
        freezeOverride: false,
        freezeOverrideWindowId: null,
        freezeOverrideByUserId: null,
        freezeOverrideReason: null,
        freezeOverrideAt: null,
        linkedIncidentId: null,
        startedAt: null,
        completedAt: null,
        outcomeSummary: null,
        version: 1,
        specSha256: "abc",
        createdAt: "2026-12-16T08:06:00Z",
        updatedAt: "2026-12-16T08:06:00Z",
      },
      precheck: {
        id: 888,
        changeRequestId: 777,
        changeSpecSha256: "abc",
        targetResourceId: 42,
        targetEnvironmentTier: "staging",
        engine: "mysql",
        databaseName: "orders",
        schemaName: "",
        sqlText: "ALTER TABLE orders ADD INDEX idx_customer_id (customer_id);",
        sqlSha256: "deadbeef",
        statementCount: 1,
        riskLevel: "medium",
        hasCriticalFindings: false,
        findingsTruncated: false,
        findings: [],
        liveCheckStatus: "not_requested",
        impact: null,
        createdByUserId: 1,
        createdAt: "2026-12-16T08:06:00Z",
      },
      reviewPath: "/changes/777",
      suggestedExecutionMode: "mysql_inplace",
    });

    renderTab({ canDraftIndex: true });

    const draftBtn = await screen.findByTestId(
      "slow-query-draft-index-btn-dig-orders-001",
    );
    await user.click(draftBtn);
    expect(
      screen.getByTestId("db-diag-index-draft-dialog"),
    ).toBeInTheDocument();

    const dbInput = screen.getByTestId("slow-idx-db-input");
    expect(dbInput).toHaveValue("orders");

    const sqlInput = screen.getByTestId("slow-idx-sql-input");
    expect(sqlInput).toHaveValue("");
    const rollbackInput = screen.getByTestId("slow-idx-rollback-input");
    expect(rollbackInput).toHaveValue("");
    await user.type(
      sqlInput,
      "ALTER TABLE orders ADD INDEX idx_customer_id (customer_id);",
    );

    await user.click(screen.getByTestId("db-diag-index-draft-submit"));

    await waitFor(() => {
      expect(mockDraft).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          databaseName: "orders",
          digest: "dig-orders-001",
          sql: "ALTER TABLE orders ADD INDEX idx_customer_id (customer_id);",
          title: expect.stringContaining("orders"),
          description: expect.stringContaining("orders-mysql-01"),
        }),
      );
    });

    expect(
      await screen.findByTestId("db-diag-index-draft-success"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("db-diag-index-draft-review-link"),
    ).toHaveAttribute("href", "/changes/777");
  });

  it("enforces PostgreSQL schema input in draft dialog and hides draft actions for viewers or redacted scopes", async () => {
    const user = userEvent.setup();
    const pgOverview = buildOverview({
      resourceId: 55,
      resourceName: "orders-pg-01",
      engine: "postgresql",
      serverFlavor: "postgresql",
      serverVersion: "17.2",
    });
    mockTop.mockResolvedValueOnce(
      buildTopResponse({
        resourceId: 55,
        resourceName: "orders-pg-01",
        engine: "postgresql",
        items: [
          {
            schemaName: "public",
            digest: "1234567890",
            digestText: null,
            textUnavailable: true,
            countStar: 50,
            totalLatencyMs: 900,
            avgLatencyMs: 18,
            maxLatencyMs: 80,
            rowsExamined: 0,
            rowsSent: 50,
            createdTmpDiskTables: 0,
            fullScanCount: 0,
            sharedBlksRead: 1200,
            sharedBlksHit: 400,
            latencySharePct: 40,
            riskTags: ["low_cache_hit_ratio"],
            counterResetDetected: false,
          },
          {
            schemaName: "public",
            digest: "9876543210",
            digestText: "SELECT * FROM orders WHERE customer_id = $1",
            textUnavailable: false,
            countStar: 80,
            totalLatencyMs: 1350,
            avgLatencyMs: 16.9,
            maxLatencyMs: 90,
            rowsExamined: 0,
            rowsSent: 80,
            createdTmpDiskTables: 0,
            fullScanCount: 0,
            sharedBlksRead: 1600,
            sharedBlksHit: 400,
            latencySharePct: 60,
            riskTags: ["low_cache_hit_ratio"],
            counterResetDetected: false,
          },
        ],
      }),
    );

    const { unmount } = renderTab({
      overview: pgOverview,
      canDraftIndex: true,
    });
    // Row with unavailable digest text disables both Analyze and Draft Index actions with tooltip
    const unavailableDraftBtn = await screen.findByTestId(
      "slow-query-draft-index-btn-1234567890",
    );
    expect(unavailableDraftBtn).toBeDisabled();
    expect(
      screen.getByTestId("slow-query-workbench-btn-1234567890"),
    ).toBeDisabled();

    // Row with real digest text opens PG index draft dialog with schema prefilled
    await user.click(
      await screen.findByTestId("slow-query-draft-index-btn-9876543210"),
    );
    expect(screen.getByTestId("slow-idx-schema-input")).toHaveValue("public");
    expect(screen.getByTestId("slow-idx-sql-input")).toHaveValue("");
    expect(screen.getByTestId("slow-idx-sql-input")).toHaveAttribute(
      "placeholder",
      expect.stringContaining("CREATE INDEX CONCURRENTLY"),
    );
    unmount();

    // Viewer cannot draft index changes
    mockTop.mockResolvedValueOnce(buildTopResponse());
    const { unmount: unmountViewer } = renderTab({ canDraftIndex: false });
    await screen.findByTestId("slow-query-row-dig-orders-001");
    expect(
      screen.queryByTestId("slow-query-draft-index-btn-dig-orders-001"),
    ).not.toBeInTheDocument();
    unmountViewer();

    // Redacted scope hides all digest rows
    mockTop.mockResolvedValueOnce(
      buildTopResponse({ detailRedactedByScope: true, items: [] }),
    );
    renderTab({
      overview: buildOverview({ detailRedactedByScope: true }),
      canDraftIndex: true,
    });
    expect(
      await screen.findByTestId("slow-queries-redacted-banner"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("db-diag-slow-digests-table"),
    ).not.toBeInTheDocument();
  });

  it("shows live error and suppresses overview rows on 409 target drift, and renders '—' headline after a trailing counter reset", async () => {
    const overviewWithRow = buildOverview({
      slowDigests: {
        status: "available",
        items: [
          {
            schemaName: "orders",
            digest: "stale-overview-dig",
            digestText: "SELECT 1",
            textUnavailable: false,
            countStar: 10,
            totalLatencyMs: 50,
            avgLatencyMs: 5,
            maxLatencyMs: 10,
            rowsExamined: 10,
            rowsSent: 10,
            createdTmpDiskTables: 0,
            fullScanCount: 0,
          },
        ],
      },
    });
    mockTop.mockRejectedValueOnce(new ApiError(409, "db_diag_target_drift"));

    const { unmount } = renderTab({
      overview: overviewWithRow,
      canDraftIndex: true,
    });

    expect(
      await screen.findByTestId("slow-queries-live-error"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("db-diag-slow-digests-table"),
    ).not.toBeInTheDocument();
    unmount();

    // Trailing counter reset shows "—" headline instead of stale pre-reset value.
    mockTop.mockResolvedValueOnce(buildTopResponse());
    mockTrends.mockResolvedValue(
      buildTrendsResponse({
        points: [
          {
            capturedAt: "2026-12-16T07:55:00Z",
            digestCount: 1,
            deltaCountStar: 35,
            deltaTotalLatencyMs: 420,
            deltaRowsExamined: 100,
            deltaFullScanCount: 0,
            cumulativeTotalLatencyMs: 1000,
            cumulativeCountStar: 100,
            counterResetDetected: false,
          },
          {
            capturedAt: "2026-12-16T08:05:00Z",
            digestCount: 1,
            deltaCountStar: null,
            deltaTotalLatencyMs: null,
            deltaRowsExamined: null,
            deltaFullScanCount: null,
            cumulativeTotalLatencyMs: 15,
            cumulativeCountStar: 2,
            counterResetDetected: true,
          },
        ],
      }),
    );

    renderTab({ overview: buildOverview(), canDraftIndex: true });
    expect(
      await screen.findByTestId("slow-trend-headline-Δ Total Latency"),
    ).toHaveTextContent("—");
  });
});
