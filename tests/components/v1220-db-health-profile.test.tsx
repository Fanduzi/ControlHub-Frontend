import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  copyToClipboardMock,
  mockUseAdminRole,
  mockOperatorSession,
  listDatabaseResourceViewModelsMock,
  getDatabasePostureCountsMock,
  getDBHealthDigestPreviewMock,
} = vi.hoisted(() => ({
  copyToClipboardMock: vi.fn(),
  mockUseAdminRole: vi.fn(),
  mockOperatorSession: vi.fn(),
  listDatabaseResourceViewModelsMock: vi.fn(),
  getDatabasePostureCountsMock: vi.fn(),
  getDBHealthDigestPreviewMock: vi.fn(),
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

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: (...args: unknown[]) => copyToClipboardMock(...args),
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => mockUseAdminRole(),
}));

vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: () => mockOperatorSession(),
}));

vi.mock("@/components/resources/resource-detail-sheet-loader", () => ({
  ResourceDetailSheetLoader: () => null,
}));

vi.mock("@/components/settings/db-onboarding-hub-entry", () => ({
  DBOnboardingHubTrigger: () => null,
}));

vi.mock("@/lib/view-models", () => ({
  listDatabaseResourceViewModels: (...args: unknown[]) =>
    listDatabaseResourceViewModelsMock(...args),
  getDatabasePostureCounts: (...args: unknown[]) =>
    getDatabasePostureCountsMock(...args),
}));

vi.mock("@/services/resources", () => ({
  getResourceById: vi.fn().mockResolvedValue({
    resource: { id: 102, environmentId: 1, displayName: "Shop Demo MySQL" },
  }),
  listAllResources: vi.fn().mockResolvedValue([]),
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

vi.mock("@/services/schedules", async () => {
  const actual = await vi.importActual<typeof import("@/services/schedules")>(
    "@/services/schedules",
  );
  return {
    ...actual,
    getDBHealthDigestPreview: (...args: unknown[]) =>
      getDBHealthDigestPreviewMock(...args),
  };
});

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-diagnostics")
  >("@/services/db-diagnostics");
  return {
    ...actual,
    getDatabaseDiagnosticsOverview: vi.fn(),
    getDatabaseWorkload: vi.fn(),
    getDatabaseFleetHealthSummary: vi.fn(),
    getDatabaseHealthProfile: vi.fn(),
    listDBDiagnosticCredentials: vi.fn(),
    listDBDiagnosticTargets: vi.fn(),
    listDBHealthScoringPolicies: vi.fn(),
    upsertDBHealthScoringPolicy: vi.fn(),
    deleteDBHealthScoringPolicy: vi.fn(),
  };
});

import DatabasesPage from "@/app/(console)/databases/page";
import { DBDiagHealthTab } from "@/components/db-diagnostics/db-diag-health-tab";
import { DatabaseDiagnosticsPage } from "@/components/db-diagnostics/db-diagnostics-page";
import { DBHealthDigestPreviewDialog } from "@/components/ops/schedules/db-health-digest-preview-dialog";
import { DBDiagnosticsSettingsPage } from "@/components/settings/db-diagnostics/db-diagnostics-settings-page";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  deleteDBHealthScoringPolicy,
  getDatabaseDiagnosticsOverview,
  getDatabaseFleetHealthSummary,
  getDatabaseHealthProfile,
  getDatabaseWorkload,
  listDBDiagnosticCredentials,
  listDBDiagnosticTargets,
  listDBHealthScoringPolicies,
  upsertDBHealthScoringPolicy,
} from "@/services/db-diagnostics";
import {
  DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
  DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
  type DBDiagOverviewResponse,
  type DBFleetHealthSummaryResponse,
  type DBHealthProfileResponse,
  type DBHealthScoringPoliciesResponse,
} from "@/types/db-diagnostics";
import type { DBHealthDigestSummary } from "@/types/schedules";
import type { ResourceListViewModel } from "@/types/view-models";

const mockOverview = vi.mocked(getDatabaseDiagnosticsOverview);
const mockWorkload = vi.mocked(getDatabaseWorkload);
const mockFleetHealth = vi.mocked(getDatabaseFleetHealthSummary);
const mockHealthProfile = vi.mocked(getDatabaseHealthProfile);
const mockListCreds = vi.mocked(listDBDiagnosticCredentials);
const mockListTargets = vi.mocked(listDBDiagnosticTargets);
const mockListPolicies = vi.mocked(listDBHealthScoringPolicies);
const mockUpsertPolicy = vi.mocked(upsertDBHealthScoringPolicy);
const mockDeletePolicy = vi.mocked(deleteDBHealthScoringPolicy);

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function makeInstanceVM(
  id: number,
  name: string,
  subtype = "mysql",
): ResourceListViewModel {
  return {
    id,
    resourceType: "database_instance",
    resourceSubtype: subtype,
    name,
    displayName: name,
    environmentId: 1,
    ownerId: 1,
    ownerName: "DBA Team",
    environmentName: "Production",
    lifecycleStatus: "running",
    healthStatus: "healthy",
    source: "manual",
    externalId: `db:${id}`,
    labels: {},
    createdAt: "2026-12-20T00:00:00Z",
    updatedAt: "2026-12-24T10:00:00Z",
    archivedAt: null,
    archivedBy: null,
    archiveReason: null,
    isArchived: false,
  };
}

function buildOverview(
  overrides: Partial<DBDiagOverviewResponse> = {},
): DBDiagOverviewResponse {
  return {
    resourceId: 102,
    resourceName: "Shop Demo MySQL",
    targetGeneration: 1,
    engine: "mysql",
    serverFlavor: "mysql",
    serverVersion: "8.0.40",
    status: "warning",
    capturedAt: "2026-12-24T11:55:00Z",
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
      activeSessions: 5,
      blockedSessions: 0,
      rootBlockerCount: 0,
      maxLockWaitMs: null,
      maxTrxAgeSec: 12,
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
    ...overrides,
  };
}

function buildHealthProfile(
  overrides: Partial<DBHealthProfileResponse> = {},
): DBHealthProfileResponse {
  return {
    resourceId: 102,
    resourceName: "Shop Demo MySQL",
    engine: "mysql",
    targetGeneration: 1,
    capturedAt: "2026-12-24T11:55:00Z",
    capabilityStatus: "partial",
    capabilityReason: "performance_schema index stats denied",
    wholeInstanceRedacted: false,
    overallScore: 64,
    grade: "D",
    scoreDelta24h: -12,
    policyScopeKey: "tier:production",
    policyVersion: 2,
    dimensions: [
      {
        key: "schema_design",
        score: 70,
        weight: 20,
        deduction: 30,
        status: "available",
        summary: "1 table missing primary key",
      },
      {
        key: "index_hygiene",
        score: null,
        weight: 20,
        deduction: 0,
        status: "permission_denied",
        summary: "Missing privilege for index stats",
      },
      {
        key: "storage_bloat",
        score: 75,
        weight: 20,
        deduction: 25,
        status: "available",
        summary: "1 table above bloat warning",
      },
      {
        key: "capacity_runway",
        score: 60,
        weight: 20,
        deduction: 40,
        status: "available",
        summary: "42 days until target ceiling",
      },
      {
        key: "runtime_stability",
        score: 80,
        weight: 20,
        deduction: 20,
        status: "available",
        summary: "Stable replication and locks",
      },
    ],
    checks: [
      { checkKey: "missing_primary_key", status: "available", reason: null },
      {
        checkKey: "unused_index",
        status: "permission_denied",
        reason: "SELECT denied on performance_schema.table_io_waits_summary_by_index_usage",
      },
      {
        checkKey: "pg_xid_wraparound",
        status: "unsupported",
        reason: "PostgreSQL-only check",
      },
    ],
    findings: [
      {
        id: "missing_primary_key:shop_demo.audit_scratch",
        code: "missing_primary_key",
        dimension: "schema_design",
        severity: "critical",
        deduction: 15,
        databaseName: "shop_demo",
        tableName: "audit_scratch",
        objectName: null,
        title: "Table without primary key",
        summary: "shop_demo.audit_scratch lacks a PRIMARY KEY.",
        metrics: { estimatedRows: 420000, totalBytes: 134217728 },
        actionHint: {
          kind: "draft_ddl_change",
          label: "Draft Primary Key DDL",
          href: "/changes?create=1&resourceId=102&changeType=database_ddl",
          lifecycleHref:
            "/databases/dictionary?targetId=102&database=shop_demo&table=audit_scratch&panel=lifecycle",
          suggestedSql:
            "ALTER TABLE `shop_demo`.`audit_scratch` ADD COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST;",
        },
      },
      {
        id: "unsafe_href_finding",
        code: "large_table",
        dimension: "storage_bloat",
        severity: "warning",
        deduction: 8,
        databaseName: "shop_demo",
        tableName: "orders",
        objectName: null,
        title: "Large table approaching archive threshold",
        summary: "shop_demo.orders exceeds 50 GiB.",
        metrics: { totalBytes: 64424509440 },
        actionHint: {
          kind: "plan_archive_or_cleanup",
          label: "External Unsafe",
          href: "https://evil.example/phish",
          lifecycleHref:
            "/databases/dictionary?targetId=102&database=shop_demo&table=orders&panel=lifecycle",
          suggestedSql: null,
        },
      },
    ],
    capacityForecast: {
      totalStorageBytes: 2147483648,
      thresholdBytes: 107374182400,
      estimatedDailyGrowthBytes: 536870912,
      daysUntilThreshold: 42,
      sampleCount: 7,
      status: "available",
      reason: null,
      series: [
        {
          capturedAt: "2026-12-20T00:00:00Z",
          totalBytes: 1073741824,
          dataBytes: 800000000,
          indexBytes: 273741824,
        },
        {
          capturedAt: "2026-12-24T00:00:00Z",
          totalBytes: 2147483648,
          dataBytes: 1600000000,
          indexBytes: 547483648,
        },
      ],
    },
    workloadProfile: {
      status: "available",
      hotTables: [
        {
          tableKey: "shop_demo.orders",
          databaseName: "shop_demo",
          tableName: "orders",
          tier: "hot",
          totalWrites24h: 182400,
          totalReads24h: 412000,
          writeRatioPct: 30.7,
          lifecycleHref:
            "/databases/dictionary?targetId=102&database=shop_demo&table=orders&panel=lifecycle",
        },
      ],
      coldTables: [
        {
          tableKey: "shop_demo.orders_archive_2022",
          databaseName: "shop_demo",
          tableName: "orders_archive_2022",
          tier: "cold",
          totalWrites24h: 0,
          totalReads24h: 12,
          writeRatioPct: 0,
          lifecycleHref: null,
        },
      ],
      diurnalUtcHours: [
        { hourUtc: 3, writeRows: 400, readRows: 1200, sampleCount: 2 },
        { hourUtc: 14, writeRows: 45000, readRows: 82000, sampleCount: 2 },
      ],
      peakHourUtc: 14,
      quietHourUtc: 3,
    },
    scoreHistory: [
      { capturedAt: "2026-12-23T12:00:00Z", overallScore: 76, grade: "C" },
      { capturedAt: "2026-12-24T12:00:00Z", overallScore: 64, grade: "D" },
    ],
    ...overrides,
  };
}

describe("v1.22.0 Database Health Profile, Fleet Posture, Scoring Policy & Digest Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    copyToClipboardMock.mockResolvedValue(true);
    mockUseAdminRole.mockReturnValue(true);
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
    mockWorkload.mockResolvedValue({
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
      sampleCount: 1,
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
      tables: [],
      replicationLagCulprits: [],
    });
    mockListCreds.mockResolvedValue({ items: [] });
    mockListTargets.mockResolvedValue({ items: [] });
  });

  it("renders fleet health posture chips, score column, and grade filtering on /databases (and degrades gracefully on error)", async () => {
    const user = userEvent.setup();
    const fleetSummary: DBFleetHealthSummaryResponse = {
      generatedAt: "2026-12-24T12:00:00Z",
      counts: {
        total: 3,
        gradeA: 1,
        gradeB: 0,
        gradeC: 0,
        gradeD: 1,
        gradeF: 0,
        unscored: 1,
      },
      items: [
        {
          resourceId: 101,
          resourceName: "Core MySQL",
          engine: "mysql",
          targetGeneration: 1,
          overallScore: 93,
          grade: "A",
          scoreDelta24h: 2,
          criticalFindings: 0,
          warningFindings: 0,
          totalStorageBytes: 1073741824,
          daysUntilCapacityThreshold: null,
          capabilityStatus: "available",
          capturedAt: "2026-12-24T11:55:00Z",
        },
        {
          resourceId: 102,
          resourceName: "Shop Demo MySQL",
          engine: "mysql",
          targetGeneration: 1,
          overallScore: 64,
          grade: "D",
          scoreDelta24h: -12,
          criticalFindings: 1,
          warningFindings: 3,
          totalStorageBytes: 2147483648,
          daysUntilCapacityThreshold: 42,
          capabilityStatus: "available",
          capturedAt: "2026-12-24T11:55:00Z",
        },
      ],
    };

    listDatabaseResourceViewModelsMock.mockResolvedValue({
      items: [
        makeInstanceVM(101, "Core MySQL", "mysql"),
        makeInstanceVM(102, "Shop Demo MySQL", "mysql"),
        makeInstanceVM(103, "Analytics PG", "postgresql"),
      ],
      pageInfo: {
        page: 1,
        pageSize: 10,
        totalItems: 3,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getDatabasePostureCountsMock.mockResolvedValue({ clusters: 0, instances: 3 });
    mockFleetHealth.mockResolvedValueOnce(fleetSummary);

    const { unmount } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases"]}>
            <AppNavigationProvider>
              <DatabasesPage />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(
        screen.getByTestId("databases-health-grade-strip"),
      ).toBeInTheDocument(),
    );

    const scoreLink = screen.getByTestId("database-row-health-102");
    expect(scoreLink).toHaveTextContent("64 · D");
    expect(scoreLink).toHaveTextContent("-12");
    expect(scoreLink).toHaveAttribute(
      "href",
      "/databases/102/diagnostics?tab=health",
    );

    // Filter to D–F -> only Shop Demo MySQL remains visible
    await user.click(screen.getByTestId("databases-health-filter-df"));
    expect(screen.getByText("Shop Demo MySQL")).toBeInTheDocument();
    expect(screen.queryByText("Core MySQL")).toBeNull();
    expect(screen.queryByText("Analytics PG")).toBeNull();

    // Filter to Unscored -> only Analytics PG remains
    await user.click(screen.getByTestId("databases-health-filter-unscored"));
    expect(screen.getByText("Analytics PG")).toBeInTheDocument();
    expect(screen.queryByText("Shop Demo MySQL")).toBeNull();

    // Reset to All
    await user.click(screen.getByTestId("databases-health-filter-all"));
    expect(screen.getByText("Core MySQL")).toBeInTheDocument();

    unmount();

    // Graceful degradation when fleet health summary endpoint fails
    mockFleetHealth.mockRejectedValueOnce(
      new ApiError(503, "Service unavailable"),
    );
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases"]}>
            <AppNavigationProvider>
              <DatabasesPage />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByText("Shop Demo MySQL")).toBeInTheDocument(),
    );
    expect(screen.queryByTestId("databases-health-grade-strip")).toBeNull();
  });

  it("renders header health badge on DatabaseDiagnosticsPage, opens lazy health tab on click, and supports PostgreSQL", async () => {
    const user = userEvent.setup();
    mockOverview.mockResolvedValue(buildOverview({ engine: "postgresql" }));
    mockHealthProfile.mockResolvedValue(
      buildHealthProfile({ engine: "postgresql" }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases/102/diagnostics"]}>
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

    const headerBadge = await screen.findByTestId(
      "db-diag-header-health-badge",
    );
    expect(headerBadge).toHaveTextContent("Health 64 · D");
    expect(headerBadge).toHaveTextContent("(-12)");

    // Clicking header badge switches smoothly to the lazy Health tab
    await user.click(headerBadge);
    expect(
      await screen.findByTestId("db-diag-tabpanel-health"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("db-diag-tab-health")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByTestId("health-score-value")).toHaveTextContent("64");
  });

  it("surfaces honest permission_denied/unsupported checks, null capacity forecast, diurnal chart, sanitized finding CTAs, and SQL copy", async () => {
    const user = userEvent.setup();
    mockHealthProfile.mockResolvedValueOnce(
      buildHealthProfile({
        capacityForecast: {
          totalStorageBytes: 2147483648,
          thresholdBytes: 107374182400,
          estimatedDailyGrowthBytes: null,
          daysUntilThreshold: null,
          sampleCount: 1,
          status: "partial",
          reason: "Need at least 2 daily snapshots for growth projection.",
          series: [],
        },
      }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagHealthTab
            resourceId={102}
            engine="mysql"
            targetGeneration={1}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("health-score-gauge")).toBeInTheDocument(),
    );

    // Honest capability & check availability (never faking healthy)
    expect(screen.getByTestId("health-capability-banner")).toHaveAttribute(
      "data-capability-status",
      "partial",
    );
    const deniedCheck = screen.getByTestId("health-check-unused_index");
    expect(deniedCheck).toHaveAttribute(
      "data-check-status",
      "permission_denied",
    );
    expect(deniedCheck).toHaveTextContent("Permission Denied");
    const unsupportedCheck = screen.getByTestId(
      "health-check-pg_xid_wraparound",
    );
    expect(unsupportedCheck).toHaveAttribute(
      "data-check-status",
      "unsupported",
    );

    // Null capacity forecast shows honest copy
    expect(screen.getByTestId("health-capacity-runway")).toHaveTextContent(
      "Insufficient data / non-growing",
    );
    expect(screen.getByTestId("health-capacity-reason")).toHaveTextContent(
      "Need at least 2 daily snapshots",
    );

    // Diurnal chart highlights peak & quiet hours and links hot/cold tables to lifecycle
    expect(screen.getByTestId("health-diurnal-svg")).toBeInTheDocument();
    expect(screen.getByTestId("health-diurnal-hour-14")).toHaveAttribute(
      "data-peak",
      "true",
    );
    expect(screen.getByTestId("health-diurnal-hour-3")).toHaveAttribute(
      "data-quiet",
      "true",
    );
    expect(
      screen.getByTestId("health-hot-table-lifecycle-shop_demo.orders"),
    ).toHaveAttribute(
      "href",
      "/databases/dictionary?targetId=102&database=shop_demo&table=orders&panel=lifecycle",
    );

    // Findings: safe internal CTA rendered, unsafe external CTA stripped, lifecycle CTA rendered
    expect(
      screen.getByTestId(
        "health-finding-action-missing_primary_key:shop_demo.audit_scratch",
      ),
    ).toHaveAttribute(
      "href",
      "/changes?create=1&resourceId=102&changeType=database_ddl",
    );
    expect(
      screen.queryByTestId("health-finding-action-unsafe_href_finding"),
    ).toBeNull();
    expect(
      screen.getByTestId("health-finding-lifecycle-unsafe_href_finding"),
    ).toHaveAttribute(
      "href",
      "/databases/dictionary?targetId=102&database=shop_demo&table=orders&panel=lifecycle",
    );

    // Copy suggested SQL
    await user.click(
      screen.getByTestId(
        "health-finding-copy-sql-missing_primary_key:shop_demo.audit_scratch",
      ),
    );
    expect(copyToClipboardMock).toHaveBeenCalledWith(
      expect.stringContaining("ALTER TABLE `shop_demo`.`audit_scratch`"),
    );

    // Severity filter isolates critical vs warning
    await user.click(screen.getByTestId("health-finding-filter-critical"));
    expect(
      screen.getByTestId(
        "health-finding-missing_primary_key:shop_demo.audit_scratch",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("health-finding-unsafe_href_finding"),
    ).toBeNull();
  });

  it("handles refresh race cancellation, target-generation isolation, and persisted-only fallback cleanly", async () => {
    const user = userEvent.setup();
    let resolveSlowInitial!: (v: DBHealthProfileResponse) => void;
    const slowInitialPromise = new Promise<DBHealthProfileResponse>((res) => {
      resolveSlowInitial = res;
    });

    mockHealthProfile
      .mockImplementationOnce(() => slowInitialPromise)
      .mockResolvedValueOnce(
        buildHealthProfile({ overallScore: 88, grade: "B", scoreDelta24h: 10 }),
      );

    const qc = makeQueryClient();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagHealthTab
            resourceId={102}
            engine="mysql"
            targetGeneration={1}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Click refresh while initial persisted fetch is still pending
    await user.click(screen.getByTestId("health-profile-refresh-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("health-score-value")).toHaveTextContent("88"),
    );

    // Older slower GET resolves AFTER refresh=true -> must NOT overwrite 88 with stale 50
    resolveSlowInitial(buildHealthProfile({ overallScore: 50, grade: "F" }));
    await waitFor(() =>
      expect(screen.getByTestId("health-score-value")).toHaveTextContent("88"),
    );

    // Switching targetGeneration isolates cache and never shows gen 1 data for gen 2
    mockHealthProfile.mockResolvedValueOnce(
      buildHealthProfile({
        targetGeneration: 2,
        overallScore: null,
        grade: "unknown",
      }),
    );
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagHealthTab
            resourceId={102}
            engine="mysql"
            targetGeneration={2}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(
      await screen.findByTestId("health-score-unscored"),
    ).toHaveTextContent("Unscored");

    // Persisted-only outage fallback hides Refresh button
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagHealthTab
            resourceId={102}
            engine={null}
            targetGeneration={null}
            persistedOnly
          />
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(
      screen.getByTestId("health-persisted-only-notice"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("health-profile-refresh-btn")).toBeNull();
  });

  it("loads lazy DBDiagScoringTab via ?tab=scoring, enforces weight sum === 100, and supports save + reset", async () => {
    const user = userEvent.setup();
    const policiesRes: DBHealthScoringPoliciesResponse = {
      items: [
        {
          id: 1,
          scopeKey: "tier:production",
          weights: {
            schemaDesign: 25,
            indexHygiene: 25,
            storageBloat: 20,
            capacityRunway: 15,
            runtimeStability: 15,
          },
          thresholds: { ...DEFAULT_DB_HEALTH_SCORING_THRESHOLDS },
          version: 3,
          customized: true,
        },
      ],
      defaultTemplate: {
        weights: { ...DEFAULT_DB_HEALTH_SCORING_WEIGHTS },
        thresholds: { ...DEFAULT_DB_HEALTH_SCORING_THRESHOLDS },
      },
    };
    mockListPolicies.mockResolvedValue(policiesRes);
    mockUpsertPolicy.mockResolvedValue({
      ...policiesRes.items[0],
      weights: {
        schemaDesign: 30,
        indexHygiene: 20,
        storageBloat: 20,
        capacityRunway: 15,
        runtimeStability: 15,
      },
      version: 4,
    });
    mockDeletePolicy.mockResolvedValue(undefined);

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/settings/db-diagnostics?tab=scoring"]}>
            <DBDiagnosticsSettingsPage />
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("db-diag-scoring-tab")).toBeInTheDocument();

    // Switch to customized tier:production scope
    await user.click(screen.getByTestId("scoring-scope-tier:production"));
    const schemaInput = screen.getByTestId("scoring-weight-schemaDesign");
    expect(schemaInput).toHaveValue(25);

    // Change weight to break sum=100 -> validation alert appears and Save disables
    await user.clear(schemaInput);
    await user.type(schemaInput, "30");
    expect(screen.getByTestId("scoring-weights-sum")).toHaveAttribute(
      "data-valid",
      "false",
    );
    expect(screen.getByTestId("scoring-validation-error")).toHaveAttribute(
      "data-reason",
      "weights_sum",
    );
    expect(screen.getByTestId("scoring-save-btn")).toBeDisabled();

    // Rebalance indexHygiene from 25 -> 20 so sum === 100
    const indexInput = screen.getByTestId("scoring-weight-indexHygiene");
    await user.clear(indexInput);
    await user.type(indexInput, "20");
    expect(screen.getByTestId("scoring-weights-sum")).toHaveAttribute(
      "data-valid",
      "true",
    );
    expect(screen.getByTestId("scoring-save-btn")).toBeEnabled();

    // Save sends expectedVersion: 3
    await user.click(screen.getByTestId("scoring-save-btn"));
    await waitFor(() =>
      expect(mockUpsertPolicy).toHaveBeenCalledWith(
        "tier:production",
        expect.objectContaining({
          expectedVersion: 3,
          weights: expect.objectContaining({
            schemaDesign: 30,
            indexHygiene: 20,
          }),
        }),
      ),
    );
    expect(
      await screen.findByTestId("db-diag-settings-feedback"),
    ).toBeInTheDocument();

    // Reset sends DELETE for scope
    await user.click(screen.getByTestId("scoring-reset-btn"));
    await waitFor(() =>
      expect(mockDeletePolicy).toHaveBeenCalledWith("tier:production"),
    );
  });

  it("renders v1.22.0 healthProfileSummary, topScoreDrops, and topCapacityRisks in DBHealthDigestPreviewDialog", async () => {
    const digest: DBHealthDigestSummary = {
      generatedAt: "2026-12-24T12:00:00Z",
      lookbackHours: 24,
      fleetHealth: {
        totalTargets: 4,
        healthyCount: 2,
        warningCount: 1,
        criticalCount: 1,
        unreachableCount: 0,
        noSnapshotCount: 0,
      },
      topDegradedTargets: [],
      topSlowQueries: [],
      pendingApprovals: {
        pendingChanges: 1,
        pendingDataExports: 0,
        pendingQueryAccessRequests: 0,
        pendingDisclosureReveals: 0,
        totalPending: 1,
      },
      openIncidentsCount: 1,
      markdownPreview: "# Daily DB Health Digest",
      healthProfileSummary: {
        scoredTargets: 4,
        averageScore: 76.4,
        gradeA: 1,
        gradeB: 1,
        gradeC: 1,
        gradeD: 1,
        gradeF: 0,
        degradedCount: 1,
      },
      topScoreDrops: [
        {
          resourceId: 102,
          resourceName: "Shop Demo MySQL",
          engine: "mysql",
          environmentSlug: "prod",
          overallScore: 64,
          grade: "D",
          scoreDelta24h: -12,
          criticalFindings: 1,
          topFindingSummary: "shop_demo.audit_scratch missing primary key",
        },
      ],
      topCapacityRisks: [
        {
          resourceId: 102,
          resourceName: "Shop Demo MySQL",
          engine: "mysql",
          totalStorageBytes: 2147483648,
          estimatedDailyGrowthBytes: 536870912,
          daysUntilThreshold: 12,
        },
      ],
    };

    getDBHealthDigestPreviewMock.mockResolvedValueOnce(digest);

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <DBHealthDigestPreviewDialog open onOpenChange={vi.fn()} />
      </IntlProvider>,
    );

    const summarySection = await screen.findByTestId(
      "db-health-digest-profile-summary",
    );
    expect(
      within(summarySection).getByTestId("digest-health-average-score"),
    ).toHaveTextContent("76");
    expect(
      within(summarySection).getByTestId("digest-grade-chip-D"),
    ).toHaveTextContent("D: 1");

    const dropRow = screen.getByTestId("digest-score-drop-102");
    expect(dropRow).toHaveTextContent("Shop Demo MySQL");
    expect(dropRow).toHaveTextContent("-12 pts (24h)");
    expect(dropRow).toHaveTextContent(
      "shop_demo.audit_scratch missing primary key",
    );

    const riskCard = screen.getByTestId("digest-capacity-risk-102");
    expect(riskCard).toHaveTextContent("12d left");
    expect(riskCard).toHaveTextContent("2.0 GiB");
  });
});
