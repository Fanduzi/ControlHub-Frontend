import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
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
    resource: {
      id: 102,
      environmentId: 1,
      name: "shop-demo-mysql",
      displayName: "Shop Demo MySQL",
      resourceType: "database_instance",
      resourceSubtype: "mysql",
      lifecycleStatus: "running",
      healthStatus: "healthy",
    },
  }),
  listResources: vi.fn().mockResolvedValue({
    items: [
      {
        id: 102,
        environmentId: 1,
        name: "shop-demo-mysql",
        displayName: "Shop Demo MySQL",
        resourceType: "database_instance",
        resourceSubtype: "mysql",
        lifecycleStatus: "running",
        healthStatus: "healthy",
      },
    ],
    pageInfo: {
      page: 1,
      pageSize: 100,
      totalItems: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
  listAllResources: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/services/changes", () => ({
  listChanges: vi.fn().mockResolvedValue({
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
  listGovernanceWindows: vi.fn().mockResolvedValue({ items: [] }),
  createChange: vi.fn(),
  patchChange: vi.fn(),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn().mockResolvedValue({ items: [] }),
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
import { ChangesPage } from "@/components/changes/changes-page";
import { DatabaseTable } from "@/components/databases/database-table";
import { DBDiagHealthTab } from "@/components/db-diagnostics/db-diag-health-tab";
import { DatabaseDiagnosticsPage } from "@/components/db-diagnostics/db-diagnostics-page";
import { DBHealthDigestPreviewDialog } from "@/components/ops/schedules/db-health-digest-preview-dialog";
import { DBDiagnosticsSettingsPage } from "@/components/settings/db-diagnostics/db-diagnostics-settings-page";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { scopedPendingChangeSqlKey } from "@/lib/byoa-sql-handoff";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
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
  clusterId?: number,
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
    ...(clusterId !== undefined ? { clusterId } : {}),
    createdAt: "2026-12-20T00:00:00Z",
    updatedAt: "2026-12-24T10:00:00Z",
    archivedAt: null,
    archivedBy: null,
    archiveReason: null,
    isArchived: false,
  };
}

function makeClusterVM(
  id: number,
  name: string,
  subtype = "mysql",
): ResourceListViewModel {
  return {
    id,
    resourceType: "database_cluster",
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
    externalId: `cluster:${id}`,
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
          lifecycleHref: "",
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
    window.sessionStorage.clear();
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
        {
          resourceId: 103,
          resourceName: "Analytics PG",
          engine: "postgresql",
          targetGeneration: 1,
          overallScore: null,
          grade: "unknown",
          scoreDelta24h: null,
          criticalFindings: 0,
          warningFindings: 0,
          totalStorageBytes: null,
          daysUntilCapacityThreshold: null,
          capabilityStatus: "unavailable",
          capturedAt: null,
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

    // Findings: safe draft CTA button rendered, unsafe external CTA stripped, lifecycle CTA rendered
    const draftActionBtn = screen.getByTestId(
      "health-finding-action-missing_primary_key:shop_demo.audit_scratch",
    );
    expect(draftActionBtn.tagName).toBe("BUTTON");
    expect(draftActionBtn).toHaveTextContent("Draft DDL Change");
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
          updatedByUserId: 1,
          version: 3,
          createdAt: "2026-12-20T00:00:00Z",
          updatedAt: "2026-12-24T00:00:00Z",
        },
      ],
      builtInDefault: {
        scopeKey: "default",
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

  // ==========================================================================
  // Independent Review Regression Tests (P1 #1–#4, #7–#9 & P2 #1)
  // ==========================================================================

  it("P1 #1: reads server builtInDefault (10 MiB / 100 GiB), inherits customized default for tiers, and labels engine templates accurately", async () => {
    const user = userEvent.setup();
    const emptyServerRes: DBHealthScoringPoliciesResponse = {
      items: [],
      builtInDefault: {
        scopeKey: "default",
        weights: {
          schemaDesign: 20,
          indexHygiene: 20,
          storageBloat: 20,
          capacityRunway: 20,
          runtimeStability: 20,
        },
        thresholds: {
          largeTableGib: 50,
          bloatPctWarn: 20,
          bloatPctCrit: 40,
          autoIncPctWarn: 70,
          autoIncPctCrit: 85,
          unusedIndexMinMib: 10,
          capacityTargetGib: 100,
          runwayDaysWarn: 60,
          runwayDaysCrit: 14,
        },
      },
    };
    const savedDefaultPolicy = {
      id: 10,
      scopeKey: "default" as const,
      weights: {
        schemaDesign: 30,
        indexHygiene: 10,
        storageBloat: 20,
        capacityRunway: 20,
        runtimeStability: 20,
      },
      thresholds: {
        ...emptyServerRes.builtInDefault.thresholds,
        capacityTargetGib: 250,
      },
      updatedByUserId: 1,
      version: 1,
      createdAt: "2026-12-24T12:00:00Z",
      updatedAt: "2026-12-24T12:00:00Z",
    };

    mockListPolicies
      .mockResolvedValueOnce(emptyServerRes)
      .mockResolvedValueOnce({
        ...emptyServerRes,
        items: [savedDefaultPolicy],
      })
      .mockResolvedValueOnce(emptyServerRes);
    mockUpsertPolicy.mockResolvedValueOnce(savedDefaultPolicy);
    mockDeletePolicy.mockResolvedValueOnce(undefined);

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
    // Exact server builtInDefault thresholds (10 MiB / 100 GiB, NOT 64 / 500)
    expect(
      screen.getByTestId("scoring-threshold-unusedIndexMinMib"),
    ).toHaveValue(10);
    expect(
      screen.getByTestId("scoring-threshold-capacityTargetGib"),
    ).toHaveValue(100);

    // Edit weights & capacity on default and save
    const schemaInput = screen.getByTestId("scoring-weight-schemaDesign");
    const indexInput = screen.getByTestId("scoring-weight-indexHygiene");
    const capInput = screen.getByTestId("scoring-threshold-capacityTargetGib");
    await user.clear(schemaInput);
    await user.type(schemaInput, "30");
    await user.clear(indexInput);
    await user.type(indexInput, "10");
    await user.clear(capInput);
    await user.type(capInput, "250");

    await user.click(screen.getByTestId("scoring-save-btn"));
    await waitFor(() =>
      expect(mockUpsertPolicy).toHaveBeenCalledWith(
        "default",
        expect.objectContaining({
          thresholds: expect.objectContaining({
            unusedIndexMinMib: 10,
            capacityTargetGib: 250,
          }),
        }),
      ),
    );

    // Unconfigured tier:staging inherits customized default policy (capacity=250, schemaDesign=30)
    await user.click(screen.getByTestId("scoring-scope-tier:staging"));
    expect(
      screen.getByTestId("scoring-threshold-capacityTargetGib"),
    ).toHaveValue(250);
    expect(screen.getByTestId("scoring-weight-schemaDesign")).toHaveValue(30);
    expect(screen.getByTestId("scoring-active-source-badge")).toHaveAttribute(
      "data-source",
      "inherited_default",
    );
    expect(screen.getByTestId("scoring-inheritance-note")).toHaveTextContent(
      /Inheriting customized Default policy \(v1\)/i,
    );

    // Unconfigured engine:mysql accurately labels tier/default inheritance
    await user.click(screen.getByTestId("scoring-scope-engine:mysql"));
    expect(screen.getByTestId("scoring-active-source-badge")).toHaveAttribute(
      "data-source",
      "engine_fallback_default",
    );
    expect(screen.getByTestId("scoring-inheritance-note")).toHaveTextContent(
      /environment tier policy first/i,
    );

    // Reset default back to builtInDefault (100 GiB)
    await user.click(screen.getByTestId("scoring-scope-default"));
    await user.click(screen.getByTestId("scoring-reset-btn"));
    await waitFor(() =>
      expect(mockDeletePolicy).toHaveBeenCalledWith("default"),
    );
    await waitFor(() =>
      expect(
        screen.getByTestId("scoring-threshold-capacityTargetGib"),
      ).toHaveValue(100),
    );
  });

  it("P1 #2: isolates per-scope drafts against background refreshes, cross-scope in-flight PUTs, and provides 409 Reload", async () => {
    const user = userEvent.setup();
    const baseBuiltIn = {
      scopeKey: "default" as const,
      weights: { ...DEFAULT_DB_HEALTH_SCORING_WEIGHTS },
      thresholds: { ...DEFAULT_DB_HEALTH_SCORING_THRESHOLDS },
    };
    const makeProdPolicy = (version: number, capacityTargetGib: number) => ({
      id: 2,
      scopeKey: "tier:production" as const,
      weights: { ...DEFAULT_DB_HEALTH_SCORING_WEIGHTS },
      thresholds: { ...DEFAULT_DB_HEALTH_SCORING_THRESHOLDS, capacityTargetGib },
      updatedByUserId: 1,
      version,
      createdAt: "2026-12-20T00:00:00Z",
      updatedAt: "2026-12-24T00:00:00Z",
    });

    // Race A: Edit default 100 -> 444 while a background list refresh bumps tier:production version
    let resolveBgGet!: (val: DBHealthScoringPoliciesResponse) => void;
    const bgGetPromise = new Promise<DBHealthScoringPoliciesResponse>((res) => {
      resolveBgGet = res;
    });
    mockListPolicies
      .mockResolvedValueOnce({
        items: [makeProdPolicy(1, 333)],
        builtInDefault: baseBuiltIn,
      })
      .mockImplementationOnce(() => bgGetPromise);

    const qc = makeQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/settings/db-diagnostics?tab=scoring"]}>
            <DBDiagnosticsSettingsPage />
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const capInput = await screen.findByTestId(
      "scoring-threshold-capacityTargetGib",
    );
    expect(capInput).toHaveValue(100);

    // Edit default capacity to 444
    await user.clear(capInput);
    await user.type(capInput, "444");
    expect(capInput).toHaveValue(444);

    // Trigger and resolve background list refresh changing ONLY production policy version 1 -> 2
    void qc.invalidateQueries({
      queryKey: ["db-diagnostics", "admin", "scoring-policies"],
    });
    resolveBgGet({
      items: [makeProdPolicy(2, 333)],
      builtInDefault: baseBuiltIn,
    });
    await waitFor(() =>
      expect(mockListPolicies.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
    // Default unsaved edit 444 MUST remain intact
    expect(
      screen.getByTestId("scoring-threshold-capacityTargetGib"),
    ).toHaveValue(444);

    // Race B: Save 222 in default, switch to production while PUT is pending, edit production 333 -> 444
    let resolveDefaultPut!: (
      val: DBHealthScoringPoliciesResponse["items"][number],
    ) => void;
    const defaultPutPromise = new Promise<
      DBHealthScoringPoliciesResponse["items"][number]
    >((res) => {
      resolveDefaultPut = res;
    });
    const savedDefault = {
      id: 1,
      scopeKey: "default" as const,
      weights: { ...DEFAULT_DB_HEALTH_SCORING_WEIGHTS },
      thresholds: { ...DEFAULT_DB_HEALTH_SCORING_THRESHOLDS, capacityTargetGib: 222 },
      updatedByUserId: 1,
      version: 1,
      createdAt: "2026-12-24T12:00:00Z",
      updatedAt: "2026-12-24T12:00:00Z",
    };
    mockUpsertPolicy.mockImplementationOnce(() => defaultPutPromise);
    mockListPolicies.mockResolvedValueOnce({
      items: [savedDefault, makeProdPolicy(2, 333)],
      builtInDefault: baseBuiltIn,
    });

    await user.clear(capInput);
    await user.type(capInput, "222");
    await user.click(screen.getByTestId("scoring-save-btn"));

    // Switch to tier:production while default PUT is still pending and edit 333 -> 444
    await user.click(screen.getByTestId("scoring-scope-tier:production"));
    expect(
      screen.getByTestId("scoring-threshold-capacityTargetGib"),
    ).toHaveValue(333);
    await user.clear(screen.getByTestId("scoring-threshold-capacityTargetGib"));
    await user.type(
      screen.getByTestId("scoring-threshold-capacityTargetGib"),
      "444",
    );

    // Resolve default PUT and subsequent list refresh -> production must stay selected with 444!
    resolveDefaultPut(savedDefault);
    await waitFor(() =>
      expect(
        screen.getByTestId("db-diag-settings-feedback"),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByTestId("scoring-scope-tier:production"),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByTestId("scoring-threshold-capacityTargetGib"),
    ).toHaveValue(444);

    // 409 Conflict -> shows inline conflict banner + Reload Latest Policy button
    mockUpsertPolicy.mockRejectedValueOnce(
      new ApiError(409, "Version conflict", undefined, "conflict"),
    );
    await user.click(screen.getByTestId("scoring-save-btn"));
    expect(
      await screen.findByTestId("scoring-conflict-banner"),
    ).toBeInTheDocument();

    // Clicking Reload fetches fresh server version 5 (capacity 777) and clears stale draft
    mockListPolicies.mockResolvedValueOnce({
      items: [savedDefault, makeProdPolicy(5, 777)],
      builtInDefault: baseBuiltIn,
    });
    await user.click(screen.getByTestId("scoring-conflict-reload-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("scoring-threshold-capacityTargetGib"),
      ).toHaveValue(777),
    );
    expect(screen.queryByTestId("scoring-conflict-banner")).toBeNull();
  });

  it("P1 #3: enforces exact backend numeric bounds and steps (unusedIndexMinMib=0, largeTableGib=0.5, rejects fractional runwayDaysWarn=60.5 and ceilings)", async () => {
    const user = userEvent.setup();
    const serverRes: DBHealthScoringPoliciesResponse = {
      items: [],
      builtInDefault: {
        scopeKey: "default",
        weights: { ...DEFAULT_DB_HEALTH_SCORING_WEIGHTS },
        thresholds: { ...DEFAULT_DB_HEALTH_SCORING_THRESHOLDS },
      },
    };
    mockListPolicies.mockResolvedValue(serverRes);
    mockUpsertPolicy.mockResolvedValue({
      id: 1,
      scopeKey: "default",
      weights: { ...DEFAULT_DB_HEALTH_SCORING_WEIGHTS },
      thresholds: {
        ...DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
        unusedIndexMinMib: 0,
        largeTableGib: 0.5,
      },
      updatedByUserId: 1,
      version: 1,
      createdAt: "2026-12-24T12:00:00Z",
      updatedAt: "2026-12-24T12:00:00Z",
    });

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

    // Verify HTML input step & max attributes mirror backend model
    const unusedInput = screen.getByTestId(
      "scoring-threshold-unusedIndexMinMib",
    );
    const largeTableInput = screen.getByTestId(
      "scoring-threshold-largeTableGib",
    );
    const capacityInput = screen.getByTestId(
      "scoring-threshold-capacityTargetGib",
    );
    const runwayWarnInput = screen.getByTestId(
      "scoring-threshold-runwayDaysWarn",
    );
    const runwayCritInput = screen.getByTestId(
      "scoring-threshold-runwayDaysCrit",
    );
    expect(unusedInput).toHaveAttribute("min", "0");
    expect(unusedInput).toHaveAttribute("max", "1048576");
    expect(largeTableInput).toHaveAttribute("step", "any");
    expect(largeTableInput).toHaveAttribute("max", "1000000");
    expect(capacityInput).toHaveAttribute("max", "10000000");
    expect(runwayWarnInput).toHaveAttribute("step", "1");
    expect(runwayWarnInput).toHaveAttribute("max", "3650");
    expect(runwayCritInput).toHaveAttribute("step", "1");
    expect(runwayCritInput).toHaveAttribute("max", "3650");

    // Valid: unusedIndexMinMib = 0 and largeTableGib = 0.5 MUST be allowed
    await user.clear(unusedInput);
    await user.type(unusedInput, "0");
    await user.clear(largeTableInput);
    await user.type(largeTableInput, "0.5");
    expect(screen.getByTestId("scoring-save-btn")).toBeEnabled();
    expect(screen.queryByTestId("scoring-validation-error")).toBeNull();

    // Invalid: fractional runwayDaysWarn = 60.5 MUST be rejected
    await user.clear(runwayWarnInput);
    await user.type(runwayWarnInput, "60.5");
    expect(screen.getByTestId("scoring-save-btn")).toBeDisabled();
    expect(screen.getByTestId("scoring-validation-error")).toHaveAttribute(
      "data-reason",
      "threshold_invalid",
    );

    // Invalid: ceiling > 3650 on runwayDaysWarn MUST be rejected
    await user.clear(runwayWarnInput);
    await user.type(runwayWarnInput, "3651");
    expect(screen.getByTestId("scoring-save-btn")).toBeDisabled();

    // Restore valid runwayDaysWarn = 60, then test upper ceilings on GiB/MiB fields
    await user.clear(runwayWarnInput);
    await user.type(runwayWarnInput, "60");
    expect(screen.getByTestId("scoring-save-btn")).toBeEnabled();

    await user.clear(largeTableInput);
    await user.type(largeTableInput, "1000001");
    expect(screen.getByTestId("scoring-save-btn")).toBeDisabled();

    await user.clear(largeTableInput);
    await user.type(largeTableInput, "0.5");
    await user.clear(unusedInput);
    await user.type(unusedInput, "1048577");
    expect(screen.getByTestId("scoring-save-btn")).toBeDisabled();

    await user.clear(unusedInput);
    await user.type(unusedInput, "0");
    await user.clear(capacityInput);
    await user.type(capacityInput, "10000001");
    expect(screen.getByTestId("scoring-save-btn")).toBeDisabled();

    // Restore valid capacity = 100 and submit with unusedIndexMinMib=0, largeTableGib=0.5
    await user.clear(capacityInput);
    await user.type(capacityInput, "100");
    expect(screen.getByTestId("scoring-save-btn")).toBeEnabled();
    await user.click(screen.getByTestId("scoring-save-btn"));
    await waitFor(() =>
      expect(mockUpsertPolicy).toHaveBeenCalledWith(
        "default",
        expect.objectContaining({
          thresholds: expect.objectContaining({
            unusedIndexMinMib: 0,
            largeTableGib: 0.5,
          }),
        }),
      ),
    );
  });

  it("P1 #4: recovers cleanly when Health Refresh returns a rebound targetGeneration (gen 1 score 64 -> gen 2 score 93)", async () => {
    const user = userEvent.setup();
    const gen1Profile = buildHealthProfile({
      targetGeneration: 1,
      overallScore: 64,
      grade: "D",
    });
    const gen2Profile = buildHealthProfile({
      targetGeneration: 2,
      overallScore: 93,
      grade: "A",
      scoreDelta24h: 29,
    });

    mockOverview
      .mockResolvedValueOnce(buildOverview({ targetGeneration: 1 }))
      .mockResolvedValueOnce(buildOverview({ targetGeneration: 2 }));
    mockHealthProfile
      .mockResolvedValueOnce(gen1Profile)
      .mockResolvedValueOnce(gen2Profile)
      .mockResolvedValue(gen2Profile);

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases/102/diagnostics?tab=health"]}>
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

    expect(await screen.findByTestId("health-score-value")).toHaveTextContent(
      "64",
    );
    expect(
      screen.getByTestId("db-diag-header-health-badge"),
    ).toHaveTextContent("Health 64 · D");

    // Click Refresh after external target rebind -> returns gen 2 score 93
    await user.click(screen.getByTestId("health-profile-refresh-btn"));

    // Overview revalidates to gen 2, header and Health tab both update cleanly to score 93
    await waitFor(() => expect(mockOverview).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByTestId("health-score-value")).toHaveTextContent("93"),
    );
    expect(
      screen.getByTestId("db-diag-header-health-badge"),
    ).toHaveTextContent("Health 93 · A");
  });

  it("P1 #7: Draft Primary Key DDL hands off operator-scoped draft and opens ChangeFormDialog pre-filled (plus ?create=1 fallback)", async () => {
    const user = userEvent.setup();
    mockHealthProfile.mockResolvedValue(buildHealthProfile());

    const { unmount } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/health-host"]}>
            <AppNavigationProvider>
              <Routes>
                <Route
                  path="/health-host"
                  element={
                    <DBDiagHealthTab
                      resourceId={102}
                      engine="mysql"
                      targetGeneration={1}
                    />
                  }
                />
                <Route path="/changes" element={<ChangesPage />} />
              </Routes>
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const draftBtn = await screen.findByTestId(
      "health-finding-action-missing_primary_key:shop_demo.audit_scratch",
    );
    expect(draftBtn).toHaveTextContent("Draft DDL Change");

    const scope = deriveOperatorStorageScope({
      userId: 1,
      email: "admin@example.com",
    });
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    await user.click(draftBtn);

    // Operator-scoped pending draft was stored with resource 102, database_ddl, managed_sql & suggested SQL
    expect(setItemSpy).toHaveBeenCalledWith(
      scopedPendingChangeSqlKey(scope!),
      expect.stringContaining("ALTER TABLE `shop_demo`.`audit_scratch`"),
    );
    setItemSpy.mockRestore();

    // ChangesPage opens ChangeFormDialog pre-filled with resource 102, database_ddl, and SQL (zero auto-execution)
    expect(await screen.findByTestId("change-form-dialog")).toBeInTheDocument();
    expect(
      screen.getByTestId("change-health-profile-draft-notice"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("change-type-select")).toHaveValue(
      "database_ddl",
    );
    expect(screen.getByTestId("change-execution-kind-select")).toHaveValue(
      "managed_sql",
    );
    expect(screen.getByTestId("change-sql-database-input")).toHaveValue(
      "shop_demo",
    );
    expect(screen.getByTestId("change-sql-input")).toHaveValue(
      "ALTER TABLE `shop_demo`.`audit_scratch` ADD COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST;",
    );
    expect(screen.getByTestId("change-resource-select")).toHaveTextContent(
      "Shop Demo MySQL",
    );

    unmount();

    // Direct bookmark fallback: /changes?create=1&resourceId=102&changeType=database_ddl
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter
            initialEntries={[
              "/changes?create=1&resourceId=102&changeType=database_ddl",
            ]}
          >
            <AppNavigationProvider>
              <ChangesPage />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("change-form-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("change-type-select")).toHaveValue(
      "database_ddl",
    );
    expect(screen.getByTestId("change-execution-kind-select")).toHaveValue(
      "managed_sql",
    );
    expect(screen.getByTestId("change-resource-select")).toHaveTextContent(
      "Shop Demo MySQL",
    );
  });

  it("P1 #8: preserves inventory on /databases?healthGrade=df during 503 outage, offers Clear/Retry, and re-applies grade on recovery", async () => {
    const user = userEvent.setup();
    const coreMySQL = makeInstanceVM(101, "Core MySQL", "mysql");
    const shopMySQL = makeInstanceVM(102, "Shop Demo MySQL", "mysql");

    listDatabaseResourceViewModelsMock.mockImplementation(
      async (params?: { id?: number | number[] }) => {
        const all = [coreMySQL, shopMySQL];
        const ids = Array.isArray(params?.id)
          ? params.id
          : params?.id !== undefined
            ? [params.id]
            : null;
        const items = ids ? all.filter((item) => ids.includes(item.id)) : all;
        return {
          items,
          pageInfo: {
            page: 1,
            pageSize: 10,
            totalItems: items.length,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        };
      },
    );
    getDatabasePostureCountsMock.mockResolvedValue({ clusters: 0, instances: 2 });

    // Initial 503 outage -> recovery on Retry
    mockFleetHealth
      .mockRejectedValueOnce(new ApiError(503, "Service unavailable"))
      .mockResolvedValueOnce({
        generatedAt: "2026-12-24T12:00:00Z",
        counts: {
          total: 2,
          gradeA: 1,
          gradeB: 0,
          gradeC: 0,
          gradeD: 1,
          gradeF: 0,
          unscored: 0,
        },
        items: [
          {
            resourceId: 101,
            resourceName: "Core MySQL",
            engine: "mysql",
            targetGeneration: 1,
            overallScore: 95,
            grade: "A",
            scoreDelta24h: 0,
            criticalFindings: 0,
            warningFindings: 0,
            totalStorageBytes: 1024,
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
            warningFindings: 0,
            totalStorageBytes: 2048,
            daysUntilCapacityThreshold: 42,
            capabilityStatus: "available",
            capturedAt: "2026-12-24T11:55:00Z",
          },
        ],
      });

    const { unmount } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases?healthGrade=df"]}>
            <AppNavigationProvider>
              <DatabasesPage />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Outage banner shown, inventory stays visible (NOT hidden by empty map!), Clear + Retry controls present
    const degradedBanner = await screen.findByTestId(
      "databases-health-degraded-banner",
    );
    expect(degradedBanner).toHaveAttribute("data-filter-suspended", "true");
    expect(screen.getByText("Core MySQL")).toBeInTheDocument();
    expect(screen.getByText("Shop Demo MySQL")).toBeInTheDocument();
    expect(
      screen.getByTestId("databases-health-clear-filter-btn"),
    ).toBeInTheDocument();

    // Retry recovers -> df filter automatically re-applies (Shop Demo MySQL kept, Core MySQL filtered out)
    await user.click(screen.getByTestId("databases-health-retry-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("databases-health-grade-strip"),
      ).toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.queryByText("Core MySQL")).toBeNull());
    expect(screen.getByText("Shop Demo MySQL")).toBeInTheDocument();
    expect(
      screen.getByTestId("databases-health-filter-df"),
    ).toHaveAttribute("aria-pressed", "true");

    unmount();

    // Clear grade filter button works cleanly during outage
    mockFleetHealth.mockRejectedValueOnce(
      new ApiError(503, "Service unavailable"),
    );
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases?healthGrade=df"]}>
            <AppNavigationProvider>
              <DatabasesPage />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await screen.findByTestId("databases-health-clear-filter-btn");
    await user.click(screen.getByTestId("databases-health-clear-filter-btn"));
    await waitFor(() =>
      expect(
        screen.queryByTestId("databases-health-clear-filter-btn"),
      ).toBeNull(),
    );
    expect(screen.getByText("Shop Demo MySQL")).toBeInTheDocument();
  });

  it("P1 #9: aligns fleet grade filter across pages, prunes non-matching cluster children, and excludes Redis from Unscored", async () => {
    const user = userEvent.setup();
    const coreA = makeInstanceVM(101, "Page1 GradeA MySQL", "mysql");
    const shopD = makeInstanceVM(102, "Page2 GradeD MySQL", "mysql");
    const cacheRedis = makeInstanceVM(201, "Session Redis", "redis");

    // Simulate 2-page inventory: page 1 has Grade A + Redis, page 2 has Grade D; server supports ?id=
    listDatabaseResourceViewModelsMock.mockImplementation(
      async (params?: { id?: number | number[]; page?: number; pageSize?: number }) => {
        const all = [coreA, cacheRedis, shopD];
        const ids = Array.isArray(params?.id)
          ? params.id
          : params?.id !== undefined
            ? [params.id]
            : null;
        if (ids) {
          const matched = all.filter((item) => ids.includes(item.id));
          return {
            items: matched,
            pageInfo: {
              page: 1,
              pageSize: params?.pageSize ?? 2,
              totalItems: matched.length,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          };
        }
        const page = params?.page ?? 1;
        const pageSize = params?.pageSize ?? 2;
        const start = (page - 1) * pageSize;
        return {
          items: all.slice(start, start + pageSize),
          pageInfo: {
            page,
            pageSize,
            totalItems: all.length,
            totalPages: Math.ceil(all.length / pageSize),
            hasNextPage: page * pageSize < all.length,
            hasPreviousPage: page > 1,
          },
        };
      },
    );
    getDatabasePostureCountsMock.mockResolvedValue({ clusters: 0, instances: 3 });
    mockFleetHealth.mockResolvedValue({
      generatedAt: "2026-12-24T12:00:00Z",
      counts: {
        total: 2,
        gradeA: 1,
        gradeB: 0,
        gradeC: 0,
        gradeD: 1,
        gradeF: 0,
        unscored: 0,
      },
      items: [
        {
          resourceId: 101,
          resourceName: "Page1 GradeA MySQL",
          engine: "mysql",
          targetGeneration: 1,
          overallScore: 95,
          grade: "A",
          scoreDelta24h: 0,
          criticalFindings: 0,
          warningFindings: 0,
          totalStorageBytes: 1024,
          daysUntilCapacityThreshold: null,
          capabilityStatus: "available",
          capturedAt: "2026-12-24T11:55:00Z",
        },
        {
          resourceId: 102,
          resourceName: "Page2 GradeD MySQL",
          engine: "mysql",
          targetGeneration: 1,
          overallScore: 62,
          grade: "D",
          scoreDelta24h: -8,
          criticalFindings: 1,
          warningFindings: 0,
          totalStorageBytes: 2048,
          daysUntilCapacityThreshold: 25,
          capabilityStatus: "available",
          capturedAt: "2026-12-24T11:55:00Z",
        },
      ],
    });

    const { unmount } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases?page=1&pageSize=2"]}>
            <AppNavigationProvider>
              <DatabasesPage />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await screen.findByTestId("databases-health-grade-strip");
    expect(screen.getByText("Page1 GradeA MySQL")).toBeInTheDocument();
    expect(screen.queryByText("Page2 GradeD MySQL")).toBeNull();

    // Choosing D–F (1) fetches id=[102] from page 2 and renders Page2 GradeD MySQL on page 1!
    await user.click(screen.getByTestId("databases-health-filter-df"));
    expect(await screen.findByText("Page2 GradeD MySQL")).toBeInTheDocument();
    expect(screen.queryByText("Page1 GradeA MySQL")).toBeNull();
    expect(screen.queryByText("Session Redis")).toBeNull();

    // Choosing Unscored (0) MUST NOT display non-diagnostic Session Redis!
    await user.click(screen.getByTestId("databases-health-filter-unscored"));
    await waitFor(() =>
      expect(screen.queryByText("Page2 GradeD MySQL")).toBeNull(),
    );
    expect(screen.queryByText("Session Redis")).toBeNull();

    unmount();

    // Cluster child pruning: cluster containing Grade A child + Grade D child under D–F shows ONLY Grade D child
    const cluster = makeClusterVM(500, "Orders Cluster", "mysql");
    const childA = makeInstanceVM(501, "Orders Node A", "mysql", 500);
    const childD = makeInstanceVM(502, "Orders Node D", "mysql", 500);
    const standaloneRedis = makeInstanceVM(503, "Edge Redis", "redis");

    const healthMap = new Map([
      [
        501,
        {
          resourceId: 501,
          resourceName: "Orders Node A",
          engine: "mysql",
          targetGeneration: 1,
          overallScore: 94,
          grade: "A" as const,
          scoreDelta24h: 0,
          criticalFindings: 0,
          warningFindings: 0,
          totalStorageBytes: 1024,
          daysUntilCapacityThreshold: null,
          capabilityStatus: "available" as const,
          capturedAt: "2026-12-24T11:55:00Z",
        },
      ],
      [
        502,
        {
          resourceId: 502,
          resourceName: "Orders Node D",
          engine: "mysql",
          targetGeneration: 1,
          overallScore: 61,
          grade: "D" as const,
          scoreDelta24h: -5,
          criticalFindings: 1,
          warningFindings: 0,
          totalStorageBytes: 2048,
          daysUntilCapacityThreshold: 20,
          capabilityStatus: "available" as const,
          capturedAt: "2026-12-24T11:55:00Z",
        },
      ],
    ]);

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases?healthGrade=df"]}>
            <AppNavigationProvider>
              <DatabaseTable
                resources={[cluster, childA, childD, standaloneRedis]}
                healthSummaryByResourceId={healthMap}
                healthGradeFilter="df"
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText("Orders Cluster")).toBeInTheDocument();
    expect(screen.queryByText("Edge Redis")).toBeNull();
    // Expand cluster -> ONLY Grade D child appears; Grade A child is pruned!
    await user.click(screen.getByLabelText("Expand Orders Cluster"));
    expect(screen.getByText("Orders Node D")).toBeInTheDocument();
    expect(screen.queryByText("Orders Node A")).toBeNull();
  });

  it("P2 #1: shows Threshold exceeded when storage >= target and derives runway severity from capacity_runway_risk finding", async () => {
    const gib = 1024 * 1024 * 1024;
    // Case 1: 110 GiB used >= 100 GiB threshold with null daysUntilThreshold -> Threshold exceeded (critical)
    mockHealthProfile.mockResolvedValueOnce(
      buildHealthProfile({
        capacityForecast: {
          totalStorageBytes: 110 * gib,
          thresholdBytes: 100 * gib,
          estimatedDailyGrowthBytes: gib,
          daysUntilThreshold: null,
          sampleCount: 7,
          status: "available",
          reason: null,
          series: [],
        },
      }),
    );

    const { unmount } = render(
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

    const exceededRunway = await screen.findByTestId("health-capacity-runway");
    expect(exceededRunway).toHaveTextContent("Threshold exceeded");
    expect(exceededRunway).not.toHaveTextContent("Insufficient data");
    expect(exceededRunway).toHaveAttribute("data-runway-state", "exceeded");
    expect(exceededRunway).toHaveAttribute("data-runway-severity", "critical");
    expect(exceededRunway.className).toContain("text-destructive");

    unmount();

    // Case 2: 20 days runway with server policy-driven critical finding (policy crit=30, warn=90) -> critical red, NOT amber!
    mockHealthProfile.mockResolvedValueOnce(
      buildHealthProfile({
        capacityForecast: {
          totalStorageBytes: 80 * gib,
          thresholdBytes: 100 * gib,
          estimatedDailyGrowthBytes: gib,
          daysUntilThreshold: 20,
          sampleCount: 7,
          status: "available",
          reason: null,
          series: [],
        },
        findings: [
          {
            id: "capacity_runway_risk:instance",
            code: "capacity_runway_risk",
            dimension: "capacity_runway",
            severity: "critical",
            deduction: 35,
            databaseName: "",
            tableName: "",
            objectName: null,
            title: "Capacity runway approaching threshold",
            summary:
              "Projected storage growth reaches the 100.0 GiB threshold in approximately 20 days.",
            metrics: { daysUntilThreshold: 20 },
            actionHint: {
              kind: "inspect_workload",
              label: "Inspect High-Write Tables",
              href: "/databases/102/diagnostics?tab=workload",
              lifecycleHref: null,
              suggestedSql: null,
            },
          },
        ],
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

    const policyDrivenRunway = await screen.findByTestId(
      "health-capacity-runway",
    );
    expect(policyDrivenRunway).toHaveTextContent("20 days");
    expect(policyDrivenRunway).toHaveAttribute(
      "data-runway-severity",
      "critical",
    );
    expect(policyDrivenRunway.className).toContain("text-destructive");
  });

  // ==========================================================================
  // v1.22.1 Regression Tests (Issues #1, #2, #4)
  // ==========================================================================

  it("v1.22.1 Issue #1: /databases grade strip displays full CMDB count (clusters + instances) on All pill, monitored count in label, and Pending score tooltip", async () => {
    const fleetSummary: DBFleetHealthSummaryResponse = {
      generatedAt: "2026-12-25T00:00:00Z",
      counts: {
        total: 3,
        gradeA: 2,
        gradeB: 1,
        gradeC: 0,
        gradeD: 0,
        gradeF: 0,
        unscored: 0,
      },
      items: [
        {
          resourceId: 101,
          resourceName: "Core MySQL",
          engine: "mysql",
          targetGeneration: 1,
          overallScore: 95,
          grade: "A",
          scoreDelta24h: 0,
          criticalFindings: 0,
          warningFindings: 0,
          totalStorageBytes: 1024,
          daysUntilCapacityThreshold: null,
          capabilityStatus: "available",
          capturedAt: "2026-12-25T00:00:00Z",
        },
      ],
    };

    listDatabaseResourceViewModelsMock.mockResolvedValue({
      items: [makeInstanceVM(101, "Core MySQL", "mysql")],
      pageInfo: {
        page: 1,
        pageSize: 10,
        totalItems: 23,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: false,
      },
    });
    getDatabasePostureCountsMock.mockResolvedValue({
      clusters: 16,
      instances: 7,
    });
    mockFleetHealth.mockResolvedValue(fleetSummary);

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

    const enStrip = await screen.findByTestId("databases-health-grade-strip");
    expect(enStrip).toHaveAttribute(
      "aria-label",
      "Diagnostics health (3 monitored)",
    );
    expect(enStrip).toHaveTextContent("Diagnostics health (3 monitored)");
    expect(screen.getByTestId("databases-health-filter-all")).toHaveTextContent(
      "All (23)",
    );
    const enPendingBtn = screen.getByTestId("databases-health-filter-unscored");
    expect(enPendingBtn).toHaveTextContent("Pending score (0)");
    expect(enPendingBtn).toHaveAttribute(
      "title",
      "Diagnostic targets bound without a health score yet",
    );

    unmount();

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter initialEntries={["/databases"]}>
            <AppNavigationProvider>
              <DatabasesPage />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const zhStrip = await screen.findByTestId("databases-health-grade-strip");
    expect(zhStrip).toHaveAttribute("aria-label", "诊断健康评级（已接入 3）");
    expect(zhStrip).toHaveTextContent("诊断健康评级（已接入 3）");
    expect(screen.getByTestId("databases-health-filter-all")).toHaveTextContent(
      "全部 (23)",
    );
    const zhPendingBtn = screen.getByTestId("databases-health-filter-unscored");
    expect(zhPendingBtn).toHaveTextContent("待评分 (0)");
    expect(zhPendingBtn).toHaveAttribute(
      "title",
      "已绑定诊断目标但尚未生成健康评分的实例",
    );
  });

  it("v1.22.1 Issue #2: localizes health profile dynamic copy in zh-CN, deduplicates identical TiDB lifecycle buttons, and uses localized draft change title", async () => {
    const user = userEvent.setup();
    const tidbLifecycleHref =
      "/databases/dictionary?targetId=104&database=tidb_demo&table=events&panel=lifecycle";

    mockHealthProfile.mockResolvedValueOnce(
      buildHealthProfile({
        resourceId: 104,
        resourceName: "TiDB Demo",
        engine: "tidb",
        capabilityStatus: "partial",
        capabilityReason:
          "One or more diagnostic checks were permission-denied or unavailable; overall score reflects measurable dimensions only.",
        dimensions: [
          {
            key: "schema_design",
            score: 85,
            weight: 20,
            deduction: 15,
            status: "available",
            summary: "1 actionable finding(s) reducing dimension score by 15.",
          },
          {
            key: "index_hygiene",
            score: 82,
            weight: 20,
            deduction: 18,
            status: "available",
            summary: "2 actionable finding(s) reducing dimension score by 18.",
          },
          {
            key: "storage_bloat",
            score: 88,
            weight: 20,
            deduction: 12,
            status: "available",
            summary: "1 actionable finding(s) reducing dimension score by 12.",
          },
          {
            key: "capacity_runway",
            score: 100,
            weight: 20,
            deduction: 0,
            status: "available",
            summary: "Projected storage runway is within configured capacity limits.",
          },
          {
            key: "runtime_stability",
            score: null,
            weight: 20,
            deduction: 0,
            status: "unavailable",
            summary: "Required telemetry checks were unavailable or unsupported.",
          },
        ],
        checks: [
          { checkKey: "missing_primary_key", status: "available", reason: null },
          {
            checkKey: "table_bloat_fragmentation",
            status: "unsupported",
            reason:
              "TiDB uses TiKV LSM-tree storage; MySQL DATA_FREE fragmentation metrics do not apply.",
          },
          {
            checkKey: "unused_indexes",
            status: "unsupported",
            reason:
              "TiDB does not expose MySQL performance_schema.table_io_waits_summary_by_index_usage.",
          },
          {
            checkKey: "tidb_mvcc_or_region_skew",
            status: "unsupported",
            reason:
              "INFORMATION_SCHEMA.TIKV_REGION_STATUS unavailable (e.g. unistore or unsupported build).",
          },
        ],
        capacityForecast: {
          totalStorageBytes: 536870912,
          thresholdBytes: 107374182400,
          estimatedDailyGrowthBytes: null,
          daysUntilThreshold: null,
          sampleCount: 1,
          status: "partial",
          reason:
            "At least 2 size snapshots spanning >= 1 hour are required to project daily growth.",
          series: [],
        },
        findings: [
          {
            id: "missing_primary_key:tidb_demo.raw_logs",
            code: "missing_primary_key",
            dimension: "schema_design",
            severity: "critical",
            deduction: 15,
            databaseName: "tidb_demo",
            tableName: "raw_logs",
            objectName: null,
            title: "Table without primary key",
            summary: "tidb_demo.raw_logs lacks a PRIMARY KEY.",
            metrics: { estimatedRows: 12000, totalBytes: 10485760 },
            actionHint: {
              kind: "draft_ddl_change",
              label: "Draft Primary Key DDL",
              href: "/changes?create=1&resourceId=104&changeType=database_ddl",
              lifecycleHref:
                "/databases/dictionary?targetId=104&database=tidb_demo&table=raw_logs&panel=lifecycle",
              suggestedSql:
                "ALTER TABLE `tidb_demo`.`raw_logs` ADD COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST;",
            },
          },
          {
            id: "tidb_stale_stats:tidb_demo.events",
            code: "tidb_stale_stats",
            dimension: "index_hygiene",
            severity: "warning",
            deduction: 10,
            databaseName: "tidb_demo",
            tableName: "events",
            objectName: null,
            title: "Stale TiDB optimizer statistics",
            summary:
              "tidb_demo.events has 45.00% modified rows (4500 / 10000) since last ANALYZE.",
            metrics: { stalePct: 45, modifyCount: 4500, rowCount: 10000 },
            actionHint: {
              kind: "inspect_lifecycle",
              label: "Inspect Table Lifecycle",
              href: tidbLifecycleHref,
              lifecycleHref: tidbLifecycleHref,
              suggestedSql: "ANALYZE TABLE `tidb_demo`.`events`;",
            },
          },
          {
            id: "unused_index:tidb_demo.events:idx_legacy",
            code: "unused_index",
            dimension: "index_hygiene",
            severity: "warning",
            deduction: 8,
            databaseName: "tidb_demo",
            tableName: "events",
            objectName: "idx_legacy",
            title: "Unused secondary index",
            summary: "Index idx_legacy on tidb_demo.events has zero reads.",
            metrics: { indexName: "idx_legacy", indexSizeKnown: false },
            actionHint: {
              kind: "draft_index_change",
              label: "Draft Index Drop Change",
              href: "/changes?create=1&resourceId=104&changeType=database_ddl",
              lifecycleHref: tidbLifecycleHref,
              suggestedSql:
                "ALTER TABLE `tidb_demo`.`events` DROP INDEX `idx_legacy`;",
            },
          },
          {
            id: "tidb_mvcc_or_region_skew:tidb_demo.events",
            code: "tidb_mvcc_or_region_skew",
            dimension: "storage_bloat",
            severity: "warning",
            deduction: 12,
            databaseName: "tidb_demo",
            tableName: "events",
            objectName: null,
            title: "TiKV empty-region / MVCC skew",
            summary: "tidb_demo.events spans 80 regions with 60 empty regions.",
            metrics: {
              regionCount: 80,
              emptyRegionCount: 60,
              approxTotalBytes: 20971520,
            },
            actionHint: {
              kind: "inspect_lifecycle",
              label: "Inspect Table Lifecycle",
              href: tidbLifecycleHref,
              lifecycleHref: tidbLifecycleHref,
              suggestedSql: null,
            },
          },
        ],
      }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter initialEntries={["/health-host"]}>
            <AppNavigationProvider>
              <Routes>
                <Route
                  path="/health-host"
                  element={
                    <DBDiagHealthTab
                      resourceId={104}
                      engine="tidb"
                      targetGeneration={1}
                    />
                  }
                />
                <Route path="/changes" element={<div data-testid="changes-dest" />} />
              </Routes>
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // 1. Capability banner localized in zh-CN (no raw English sentence)
    const banner = await screen.findByTestId("health-capability-banner");
    expect(banner).toHaveTextContent("部分健康检查项不可用或无权限");
    expect(banner).not.toHaveTextContent("One or more diagnostic checks");

    // 2. 5-Dimension summaries localized
    expect(screen.getByTestId("health-dimension-schema_design")).toHaveTextContent(
      "1 项可处理发现项，共扣减 15 分。",
    );
    expect(screen.getByTestId("health-dimension-capacity_runway")).toHaveTextContent(
      "预计存储容量剩余处于配置安全范围内。",
    );
    expect(screen.getByTestId("health-dimension-runtime_stability")).toHaveTextContent(
      "所需的遥测检查项不可用或当前引擎不支持。",
    );

    // 3. Check labels & reasons localized, raw key preserved in title attribute
    const bloatCheck = screen.getByTestId("health-check-table_bloat_fragmentation");
    expect(bloatCheck).toHaveTextContent("表碎片 / 膨胀检查");
    expect(bloatCheck).toHaveTextContent("TiKV LSM-tree");
    expect(
      within(bloatCheck).getByTitle("table_bloat_fragmentation"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("health-check-tidb_mvcc_or_region_skew")).toHaveTextContent(
      "unistore",
    );

    // 4. Capacity reason localized
    expect(screen.getByTestId("health-capacity-reason")).toHaveTextContent(
      "至少需要跨度 ≥ 1 小时的 2 次存储快照",
    );

    // 5. Findings localized + metric badges localized + TiDB duplicate Lifecycle CTA deduplicated
    const staleCard = screen.getByTestId("health-finding-tidb_stale_stats:tidb_demo.events");
    expect(staleCard).toHaveTextContent("TiDB 优化器统计信息过期");
    expect(staleCard).toHaveTextContent("过期比例: 45.0%");
    expect(
      screen.queryByTestId("health-finding-action-tidb_stale_stats:tidb_demo.events"),
    ).toBeNull();
    expect(
      screen.getByTestId("health-finding-lifecycle-tidb_stale_stats:tidb_demo.events"),
    ).toHaveAttribute("href", tidbLifecycleHref);

    const skewCard = screen.getByTestId("health-finding-tidb_mvcc_or_region_skew:tidb_demo.events");
    expect(skewCard).toHaveTextContent("TiKV 空 Region / MVCC 倾斜");
    expect(skewCard).toHaveTextContent("空 Region 数: 60");
    expect(
      screen.queryByTestId("health-finding-action-tidb_mvcc_or_region_skew:tidb_demo.events"),
    ).toBeNull();
    expect(
      screen.getByTestId("health-finding-lifecycle-tidb_mvcc_or_region_skew:tidb_demo.events"),
    ).toBeInTheDocument();

    const unusedCard = screen.getByTestId(
      "health-finding-unused_index:tidb_demo.events:idx_legacy",
    );
    expect(unusedCard).toHaveTextContent("未使用的二级索引");
    expect(unusedCard).toHaveTextContent("索引大小已知: 否");

    // 6. Localized action button label + localized drafted Change handoff title/description
    const draftBtn = screen.getByTestId(
      "health-finding-action-missing_primary_key:tidb_demo.raw_logs",
    );
    expect(draftBtn).toHaveTextContent("起草 DDL 变更");

    const scope = deriveOperatorStorageScope({
      userId: 1,
      email: "admin@example.com",
    });
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    await user.click(draftBtn);
    expect(setItemSpy).toHaveBeenCalledWith(
      scopedPendingChangeSqlKey(scope!),
      expect.stringContaining("起草 DDL 变更: tidb_demo.raw_logs"),
    );
    setItemSpy.mockRestore();
  });

  it("v1.22.1 Issue #4: auto-scrolls insights tab bar once on ?tab= deep link without jumping on in-page tab clicks", async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollSpy;

    try {
      mockOverview.mockResolvedValue(buildOverview({ resourceId: 102 }));
      mockHealthProfile.mockResolvedValue(buildHealthProfile({ resourceId: 102 }));

      // Case 1: Deep link with ?tab=health auto-scrolls ONCE after overview renders
      const { unmount } = render(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <MemoryRouter initialEntries={["/databases/102/diagnostics?tab=health"]}>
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

      expect(await screen.findByTestId("db-diag-tabpanel-health")).toBeInTheDocument();
      await waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(1));
      expect(scrollSpy).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      });

      // Clicking another tab directly in-page must NOT trigger an unwanted scroll jump
      await user.click(screen.getByTestId("db-diag-tab-workload"));
      expect(screen.getByTestId("db-diag-tab-workload")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      unmount();
      scrollSpy.mockClear();

      // Case 2: Visiting without ?tab= does NOT auto-scroll; clicking tab in-page does NOT scroll;
      // clicking headerHealthBadge DOES scroll explicitly.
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

      const headerBadge = await screen.findByTestId("db-diag-header-health-badge");
      expect(scrollSpy).not.toHaveBeenCalled();

      await user.click(screen.getByTestId("db-diag-tab-workload"));
      expect(scrollSpy).not.toHaveBeenCalled();

      await user.click(headerBadge);
      expect(scrollSpy).toHaveBeenCalledTimes(1);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  // ==========================================================================
  // v1.22.1 Astra Review Regression Tests (P2 #5, P2 #6, P2 #9, P2 #10)
  // ==========================================================================

  it("v1.22.1 P2 #5 & #6: uses authoritative backend dimension finding counts beyond 80-item cap, preserves custom summaries, and keeps BIGINT headroom exact without precision loss", async () => {
    const cappedSchemaFindings = Array.from({ length: 79 }, (_, idx) => ({
      id: `missing_primary_key:shop_demo.tbl_${idx}`,
      code: "missing_primary_key" as const,
      dimension: "schema_design" as const,
      severity: "warning" as const,
      deduction: 5,
      databaseName: "shop_demo",
      tableName: `tbl_${idx}`,
      objectName: null,
      title: "Table without primary key",
      summary: `shop_demo.tbl_${idx} lacks a PRIMARY KEY.`,
      metrics: { estimatedRows: 100 },
      actionHint: {
        kind: "draft_ddl_change" as const,
        label: "Draft Primary Key DDL",
        href: "/changes?create=1&resourceId=102&changeType=database_ddl",
        lifecycleHref: null,
        suggestedSql: null,
      },
    }));

    const bigIntFinding = {
      id: "auto_increment_saturation:public.events:id",
      code: "auto_increment_saturation" as const,
      dimension: "schema_design" as const,
      severity: "critical" as const,
      deduction: 30,
      databaseName: "public",
      tableName: "events",
      objectName: "id",
      title: "Auto-increment headroom saturation",
      summary:
        "public.events.id (bigint) is at 100.00% of its maximum integer capacity (9223372036854775806 / 9223372036854775807).",
      metrics: {
        saturationPct: 100,
        // Simulates JSON.parse precision loss of 9223372036854775806 and 9223372036854775807
        currentValue: Number("9223372036854775806"),
        maxValue: Number("9223372036854775807"),
        columnType: "bigint",
        // Arbitrary unsafe integer metric without exact decimal summary fallback
        opaqueUnsafeCounter: Number("9223372036854775807"),
      },
      actionHint: {
        kind: "draft_ddl_change" as const,
        label: "Draft BIGINT Migration",
        href: "/changes?create=1&resourceId=102&changeType=database_ddl",
        lifecycleHref: null,
        suggestedSql: null,
      },
    };

    const profile = buildHealthProfile({
      resourceId: 102,
      engine: "postgresql",
      dimensions: [
        {
          key: "schema_design",
          score: 0,
          weight: 20,
          deduction: 100,
          status: "available",
          // Authoritative pre-cap total is 81, while data.findings is capped to 80!
          summary: "81 actionable finding(s) reducing dimension score by 100.",
        },
        {
          key: "index_hygiene",
          score: 90,
          weight: 20,
          deduction: 10,
          status: "available",
          // Unrecognized custom backend text MUST be preserved verbatim
          summary: "Custom scorer note for index hygiene.",
        },
        {
          key: "storage_bloat",
          score: 100,
          weight: 20,
          deduction: 0,
          status: "available",
          summary: "Table size and bloat checks are within configured thresholds.",
        },
        {
          key: "capacity_runway",
          score: 100,
          weight: 20,
          deduction: 0,
          status: "available",
          summary: "Projected storage runway is within configured capacity limits.",
        },
        {
          key: "runtime_stability",
          score: 75,
          weight: 20,
          deduction: 25,
          status: "available",
          // Scoped redaction removed runtime finding from data.findings, but dim.summary retains count 1
          summary: "1 actionable finding(s) reducing dimension score by 25.",
        },
      ],
      findings: [bigIntFinding, ...cappedSchemaFindings],
    });

    mockHealthProfile.mockResolvedValue(profile);

    const { unmount } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter initialEntries={["/health-host"]}>
            <AppNavigationProvider>
              <DBDiagHealthTab
                resourceId={102}
                engine="postgresql"
                targetGeneration={1}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // P2 #5: Authoritative 81 (NOT 80 or 79) and 1 for redacted runtime dimension; custom text preserved
    expect(
      await screen.findByTestId("health-dimension-schema_design"),
    ).toHaveTextContent("81 项可处理发现项，共扣减 100 分。");
    expect(
      screen.getByTestId("health-dimension-runtime_stability"),
    ).toHaveTextContent("1 项可处理发现项，共扣减 25 分。");
    expect(
      screen.getByTestId("health-dimension-index_hygiene"),
    ).toHaveTextContent("Custom scorer note for index hygiene.");

    // P2 #6: Exact BIGINT values preserved in BOTH summary and metric badges, NEVER rounded to 9,223,372,036,854,776,000
    const bigIntCard = screen.getByTestId(
      "health-finding-auto_increment_saturation:public.events:id",
    );
    expect(bigIntCard).toHaveTextContent("9,223,372,036,854,775,806");
    expect(bigIntCard).toHaveTextContent("9,223,372,036,854,775,807");
    expect(bigIntCard).not.toHaveTextContent("9,223,372,036,854,776,000");
    expect(bigIntCard).not.toHaveTextContent("opaqueUnsafeCounter");

    unmount();

    // Verify English locale as well
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/health-host"]}>
            <AppNavigationProvider>
              <DBDiagHealthTab
                resourceId={102}
                engine="postgresql"
                targetGeneration={1}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("health-dimension-schema_design"),
    ).toHaveTextContent(
      "81 actionable finding(s) reducing dimension score by 100 pts.",
    );
    const enCard = screen.getByTestId(
      "health-finding-auto_increment_saturation:public.events:id",
    );
    expect(enCard).toHaveTextContent(
      "9,223,372,036,854,775,806 / 9,223,372,036,854,775,807",
    );
    expect(enCard).not.toHaveTextContent("9,223,372,036,854,776,000");
  });

  it("v1.22.1 P2 #9: includes database_proxy resources in the Databases All (count) chip so a proxy-only search never shows All (0)", async () => {
    const proxyVM: ResourceListViewModel = {
      ...makeInstanceVM(501, "GatewayX", "proxysql"),
      resourceType: "database_proxy",
      resourceSubtype: "proxysql",
    };
    listDatabaseResourceViewModelsMock.mockResolvedValue({
      items: [proxyVM],
      pageInfo: {
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getDatabasePostureCountsMock.mockResolvedValue({
      clusters: 0,
      instances: 0,
      proxies: 1,
      total: 1,
    });
    mockFleetHealth.mockResolvedValue({
      generatedAt: "2026-12-25T00:00:00Z",
      counts: {
        total: 0,
        gradeA: 0,
        gradeB: 0,
        gradeC: 0,
        gradeD: 0,
        gradeF: 0,
        unscored: 0,
      },
      items: [],
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/databases?q=GatewayX&environmentId=1"]}>
            <AppNavigationProvider>
              <DatabasesPage />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("GatewayX")).toBeInTheDocument();
    expect(screen.getByTestId("databases-health-filter-all")).toHaveTextContent(
      "All (1)",
    );
  });

  it("v1.22.1 P2 #10: resets auto-scroll guard on returning to bare diagnostics URL so navigating back to ?tab=health scrolls again while preserving manual tab-click guard", async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollSpy;

    function NavHelpers() {
      const navigate = useNavigate();
      return (
        <div>
          <button
            type="button"
            data-testid="nav-to-bare"
            onClick={() => navigate("/databases/102/diagnostics")}
          >
            Bare
          </button>
          <button
            type="button"
            data-testid="nav-back"
            onClick={() => navigate(-1)}
          >
            Back
          </button>
        </div>
      );
    }

    try {
      mockOverview.mockResolvedValue(buildOverview({ resourceId: 102 }));
      mockHealthProfile.mockResolvedValue(buildHealthProfile({ resourceId: 102 }));

      render(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <MemoryRouter
              initialEntries={["/databases/102/diagnostics?tab=health"]}
            >
              <NavHelpers />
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
        await screen.findByTestId("db-diag-tabpanel-health"),
      ).toBeInTheDocument();
      await waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(1));

      // Navigate to bare URL -> clears lastAutoScrolledKeyRef
      await user.click(screen.getByTestId("nav-to-bare"));
      await waitFor(() =>
        expect(screen.getByTestId("db-diag-tab-deadlocks")).toHaveAttribute(
          "aria-selected",
          "true",
        ),
      );
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      // Navigate Back to ?tab=health -> MUST scroll a second time!
      await user.click(screen.getByTestId("nav-back"));
      await waitFor(() =>
        expect(screen.getByTestId("db-diag-tab-health")).toHaveAttribute(
          "aria-selected",
          "true",
        ),
      );
      await waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(2));

      // Manual in-page tab clicks (Deadlocks -> Health) still MUST NOT scroll jump
      await user.click(screen.getByTestId("db-diag-tab-deadlocks"));
      await waitFor(() =>
        expect(screen.getByTestId("db-diag-tab-deadlocks")).toHaveAttribute(
          "aria-selected",
          "true",
        ),
      );
      await user.click(screen.getByTestId("db-diag-tab-health"));
      await waitFor(() =>
        expect(screen.getByTestId("db-diag-tab-health")).toHaveAttribute(
          "aria-selected",
          "true",
        ),
      );
      expect(scrollSpy).toHaveBeenCalledTimes(2);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
