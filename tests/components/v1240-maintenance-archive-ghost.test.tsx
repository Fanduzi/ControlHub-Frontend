import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetOverview,
  mockGetMaintenanceLock,
  mockEstimateArchive,
  mockScanGhostOrphans,
  mockGetPGAdvisor,
  mockGetHealthProfile,
  mockGetWorkload,
  mockGetTableLifecycle,
  mockListScopedCreds,
  mockCompilePlan,
  mockGetExecution,
  mockControlExecution,
  mockAdmitExecution,
  mockListPrechecks,
  mockGetPreflight,
  mockListPreflightHistory,
} = vi.hoisted(() => ({
  mockGetOverview: vi.fn(),
  mockGetMaintenanceLock: vi.fn(),
  mockEstimateArchive: vi.fn(),
  mockScanGhostOrphans: vi.fn(),
  mockGetPGAdvisor: vi.fn(),
  mockGetHealthProfile: vi.fn(),
  mockGetWorkload: vi.fn(),
  mockGetTableLifecycle: vi.fn(),
  mockListScopedCreds: vi.fn(),
  mockCompilePlan: vi.fn(),
  mockGetExecution: vi.fn(),
  mockControlExecution: vi.fn(),
  mockAdmitExecution: vi.fn(),
  mockListPrechecks: vi.fn(),
  mockGetPreflight: vi.fn(),
  mockListPreflightHistory: vi.fn(),
}));

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-diagnostics")
  >("@/services/db-diagnostics");
  return {
    ...actual,
    getDatabaseDiagnosticsOverview: (...args: unknown[]) =>
      mockGetOverview(...args),
    getDBClusterMaintenanceLock: (...args: unknown[]) =>
      mockGetMaintenanceLock(...args),
    estimateDBArchive: (...args: unknown[]) => mockEstimateArchive(...args),
    scanDBGhostOrphans: (...args: unknown[]) => mockScanGhostOrphans(...args),
    getDatabasePGMaintenanceAdvisor: (...args: unknown[]) =>
      mockGetPGAdvisor(...args),
    getDatabaseHealthProfile: (...args: unknown[]) =>
      mockGetHealthProfile(...args),
    getDatabaseWorkload: (...args: unknown[]) => mockGetWorkload(...args),
    getDatabaseTableLifecycle: (...args: unknown[]) =>
      mockGetTableLifecycle(...args),
  };
});

vi.mock("@/services/sql-execution", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/sql-execution")
  >("@/services/sql-execution");
  return {
    ...actual,
    listScopedDBExecutionCredentials: (...args: unknown[]) =>
      mockListScopedCreds(...args),
    listDBExecutionCredentials: (...args: unknown[]) =>
      mockListScopedCreds(...args),
    compileChangeSQLExecutionPlan: (...args: unknown[]) =>
      mockCompilePlan(...args),
    getChangeSQLExecution: (...args: unknown[]) => mockGetExecution(...args),
    controlChangeSQLExecution: (...args: unknown[]) =>
      mockControlExecution(...args),
    admitChangeSQLExecution: (...args: unknown[]) =>
      mockAdmitExecution(...args),
  };
});

vi.mock("@/services/change-sql-prechecks", () => ({
  listChangeSqlPrechecks: (...args: unknown[]) => mockListPrechecks(...args),
}));

vi.mock("@/services/change-preflight", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/change-preflight")
  >("@/services/change-preflight");
  return {
    ...actual,
    getChangePreflight: (...args: unknown[]) => mockGetPreflight(...args),
    listChangePreflightHistory: (...args: unknown[]) =>
      mockListPreflightHistory(...args),
  };
});

vi.mock("@/services/resources", async () => {
  const actual = await vi.importActual<typeof import("@/services/resources")>(
    "@/services/resources",
  );
  return {
    ...actual,
    getResourceById: vi.fn().mockResolvedValue(null),
  };
});

vi.mock("@/services/settings", async () => {
  const actual = await vi.importActual<typeof import("@/services/settings")>(
    "@/services/settings",
  );
  return {
    ...actual,
    listEnvironments: vi.fn().mockResolvedValue([]),
  };
});

vi.mock("@/services/changes", async () => {
  const actual = await vi.importActual<typeof import("@/services/changes")>(
    "@/services/changes",
  );
  return {
    ...actual,
    listGovernanceWindows: vi.fn().mockResolvedValue({ items: [] }),
  };
});

import { ChangePreflightPanel } from "@/components/changes/change-preflight-panel";
import { SqlExecAdmitModal } from "@/components/changes/sql-execution/sql-exec-admit-modal";
import { SqlExecLiveConsole } from "@/components/changes/sql-execution/sql-exec-live-console";
import { SqlExecPlanCard } from "@/components/changes/sql-execution/sql-exec-plan-card";
import { DataDictionaryLifecyclePanel } from "@/components/databases/dictionary/data-dictionary-lifecycle-panel";
import { DBDiagHealthTab } from "@/components/db-diagnostics/db-diag-health-tab";
import { DatabaseDiagnosticsPage } from "@/components/db-diagnostics/db-diagnostics-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { DBExecCredentialDialog } from "@/components/settings/db-execution/db-exec-credential-dialog";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  consumePendingChangeSql,
  savePendingSqlExecPlanDraft,
} from "@/lib/byoa-sql-handoff";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import type { ChangeRequest } from "@/types/change";
import type {
  DBArchiveEstimateResponse,
  DBClusterMaintenanceLockResponse,
  DBDiagEngine,
  DBDiagOverviewResponse,
  DBGhostOrphanScanResponse,
  DBHealthProfileResponse,
  DBTableLifecycleResponse,
  PGMaintenanceAdvisorResponse,
} from "@/types/db-diagnostics";
import type { OperatorSessionIdentity } from "@/types/operator-session";
import type { Resource } from "@/types/resource";
import type {
  ChangeSQLExecution,
  ChangeSQLExecutionPlan,
  ScopedDBExecCredential,
} from "@/types/sql-execution";

const ADMIN_OPERATOR: OperatorSessionIdentity = {
  userId: 1,
  email: "admin@example.com",
  displayName: "Admin",
  role: "admin",
};

const EDITOR_OPERATOR: OperatorSessionIdentity = {
  userId: 7,
  email: "editor@example.com",
  displayName: "Editor",
  role: "editor",
};

const EDITOR_SCOPE = deriveOperatorStorageScope(EDITOR_OPERATOR);

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function LocationProbe() {
  const loc = useLocation();
  return (
    <div data-testid="location-probe">
      {loc.pathname}
      {loc.search}
    </div>
  );
}

function buildOverview(
  engine: DBDiagEngine,
  resourceId = 102,
): DBDiagOverviewResponse {
  return {
    resourceId,
    resourceName:
      engine === "postgresql"
        ? "Prod PG Primary"
        : engine === "tidb"
          ? "Analytics TiDB"
          : "Shop Demo MySQL",
    targetGeneration: 1,
    engine,
    serverFlavor: engine,
    serverVersion: engine === "postgresql" ? "16.4" : "8.0.40",
    status: "healthy",
    capturedAt: "2026-12-25T10:00:00Z",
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
      activeSessions: 2,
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
      maxLagMs: 120,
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
  };
}

function buildPGAdvisor(): PGMaintenanceAdvisorResponse {
  return {
    databaseId: 103,
    databaseName: "Prod PG Primary",
    catalogDatabase: "ledger",
    engine: "postgresql",
    collectedAt: "2026-12-25T10:00:00Z",
    detailRedactedByScope: false,
    summary: {
      tablesAnalyzed: 4,
      bloatWarningCount: 1,
      bloatCriticalCount: 0,
      unusedIndexCount: 0,
      unusedIndexReclaimableBytes: 0,
      seqScanHotspotCount: 0,
    },
    tables: [],
    unusedIndexes: [],
    seqScanHotspots: [],
  };
}

function buildLockResponse(
  overrides: Partial<DBClusterMaintenanceLockResponse> = {},
): DBClusterMaintenanceLockResponse {
  return {
    resourceId: 102,
    clusterLockKey: "cluster:100",
    clusterKeySource: "database_cluster",
    memberResourceIds: [102, 105],
    locked: false,
    lock: null,
    ...overrides,
  };
}

function buildArchiveEstimate(
  overrides: Partial<DBArchiveEstimateResponse> = {},
): DBArchiveEstimateResponse {
  return {
    resourceId: 102,
    engine: "mysql",
    databaseName: "shop_demo",
    schemaName: "",
    tableName: "orders",
    pkColumn: "id",
    pkType: "bigint",
    archiveAction: "copy_then_delete",
    archiveTargetTable: "orders_archive",
    safe: true,
    rejectionReasons: [],
    warnings: ["replica_lag_not_configured"],
    estimatedRows: 12450,
    indexUsed: "idx_orders_created_status",
    accessType: "range",
    fullTableScan: false,
    recommendedBatchSize: 500,
    recommendedSleepMs: 100,
    suggestedSql:
      "DELETE FROM `shop_demo`.`orders` WHERE created_at < '2025-01-01 00:00:00' AND status = 'completed'",
    ...overrides,
  };
}

function buildGhostScan(
  overrides: Partial<DBGhostOrphanScanResponse> = {},
): DBGhostOrphanScanResponse {
  return {
    resourceId: 102,
    engine: "mysql",
    clusterLockKey: "cluster:100",
    minCooldownHours: 24,
    scannedAt: "2026-12-25T10:30:00Z",
    totalOrphans: 3,
    eligibleCount: 1,
    totalReclaimableBytes: 52428800,
    items: [
      {
        databaseName: "shop_demo",
        tableName: "_orders_gho",
        baseTableName: "orders",
        suffix: "gho",
        estimatedRows: 120000,
        sizeBytes: 52428800,
        createdAt: "2026-12-20T01:00:00Z",
        updatedAt: "2026-12-20T01:15:00Z",
        idleHours: 129.2,
        activeMigrationDetected: false,
        activeMigrationReason: null,
        cooldownSatisfied: true,
        eligibleForCleanup: true,
        requiresPreDrain: true,
        ineligibleReason: null,
      },
      {
        databaseName: "shop_demo",
        tableName: "_payments_ghc",
        baseTableName: "payments",
        suffix: "ghc",
        estimatedRows: 240,
        sizeBytes: 65536,
        createdAt: "2026-12-25T10:00:00Z",
        updatedAt: "2026-12-25T10:29:00Z",
        idleHours: 0.1,
        activeMigrationDetected: true,
        activeMigrationReason: "recent_ghc_heartbeat",
        cooldownSatisfied: false,
        eligibleForCleanup: false,
        requiresPreDrain: false,
        ineligibleReason: "recent_ghc_heartbeat",
      },
      {
        databaseName: "shop_demo",
        tableName: "_events_del",
        baseTableName: "events",
        suffix: "del",
        estimatedRows: 1000,
        sizeBytes: 1048576,
        createdAt: "2026-12-24T22:00:00Z",
        updatedAt: "2026-12-24T23:00:00Z",
        idleHours: 11.5,
        activeMigrationDetected: false,
        activeMigrationReason: null,
        cooldownSatisfied: false,
        eligibleForCleanup: false,
        requiresPreDrain: false,
        ineligibleReason: "cooldown_not_elapsed",
      },
    ],
    ...overrides,
  };
}

function buildDraftChange(overrides: Partial<ChangeRequest> = {}): ChangeRequest {
  return {
    id: 88,
    changeKey: "CHG-000088",
    title: "Archive old orders",
    description: "Controlled archive",
    changeType: "database_dml",
    executionKind: "managed_sql",
    riskLevel: "medium",
    status: "draft",
    resourceId: 102,
    scopeEnvironmentId: 1,
    scopeOwnerId: null,
    environmentTier: "staging",
    owningTeamId: null,
    linkedIncidentId: null,
    specSha256: "e".repeat(64),
    requesterUserId: 7,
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
    plannedStartAt: null,
    plannedEndAt: null,
    startedAt: null,
    completedAt: null,
    rollbackPlan: null,
    outcomeSummary: null,
    latestSqlPrecheck: null,
    latestSqlExecutionPlan: null,
    approvedSqlExecutionPlanId: null,
    createdAt: "2026-12-25T09:00:00Z",
    updatedAt: "2026-12-25T09:00:00Z",
    version: 1,
    ...overrides,
  };
}

function renderDiagnosticsRoute(
  initialEntry: string,
  locale: "en" | "zh-CN" = "zh-CN",
  identity: OperatorSessionIdentity = EDITOR_OPERATOR,
) {
  const qc = makeQueryClient();
  const messages = locale === "zh-CN" ? zhMessages : enMessages;
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale={locale} messages={messages}>
        <OperatorSessionProvider initialIdentity={identity}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <AppNavigationProvider>
              <Routes>
                <Route
                  path="/databases/:id/diagnostics"
                  element={<DatabaseDiagnosticsPage />}
                />
                <Route path="*" element={<div />} />
              </Routes>
              <LocationProbe />
            </AppNavigationProvider>
          </MemoryRouter>
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.24.0 Maintenance, Cluster Lock, Throttled Archive & gh-ost Orphan Cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockGetHealthProfile.mockRejectedValue(new ApiError(404, "not found"));
    mockGetWorkload.mockRejectedValue(new ApiError(404, "not found"));
    mockListPrechecks.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
    });
  });

  it("renders Cluster Maintenance Lock posture badge across unlocked, active, restricted, unknown_held, and guards against stale target switches", async () => {
    const user = userEvent.setup();

    // 1. Active visible holder -> shows CHG-000012 + localized mode, clicking opens Maintenance tab
    mockGetOverview.mockResolvedValue(buildOverview("mysql", 102));
    mockGetMaintenanceLock.mockResolvedValue(
      buildLockResponse({
        resourceId: 102,
        locked: true,
        lock: {
          id: 1,
          clusterLockKey: "cluster:100",
          lockState: "active",
          executionMode: "throttled_archive",
          holderExecutionId: 42,
          holderExecutionKey: "SQLEXEC-000042",
          holderChangeRequestId: 12,
          holderChangeKey: "CHG-000012",
          holderTargetResourceId: 102,
          holderTargetDisplayName: "Shop Demo MySQL",
          holderRestricted: false,
          acquiredAt: "2026-12-25T10:00:00Z",
          updatedAt: "2026-12-25T10:01:00Z",
        },
      }),
    );
    mockListScopedCreds.mockResolvedValue({ items: [] });
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan({ items: [], totalOrphans: 0, eligibleCount: 0, totalReclaimableBytes: 0 }));

    const first = renderDiagnosticsRoute("/databases/102/diagnostics", "zh-CN");
    const activeBadge = await screen.findByTestId("db-diag-cluster-lock-badge");
    expect(activeBadge).toHaveAttribute("data-lock-state", "active");
    expect(activeBadge).toHaveTextContent("集群维护锁占用中");
    expect(activeBadge).toHaveTextContent("CHG-000012");
    expect(activeBadge).toHaveTextContent("限流数据归档");

    await user.click(activeBadge);
    const banner = await screen.findByTestId("db-diag-cluster-lock-banner");
    expect(banner).toHaveAttribute("data-lock-state", "active");
    expect(screen.getByTestId("db-diag-cluster-lock-holder-link")).toHaveAttribute(
      "href",
      "/changes/12",
    );
    first.unmount();

    // 2. Active with holderRestricted: true -> redacts holder change/target
    mockGetMaintenanceLock.mockResolvedValue(
      buildLockResponse({
        resourceId: 102,
        locked: true,
        lock: {
          id: 2,
          clusterLockKey: "cluster:100",
          lockState: "active",
          executionMode: "mysql_ghost",
          holderExecutionId: null,
          holderExecutionKey: null,
          holderChangeRequestId: null,
          holderChangeKey: null,
          holderTargetResourceId: null,
          holderTargetDisplayName: null,
          holderRestricted: true,
          acquiredAt: "2026-12-25T10:00:00Z",
          updatedAt: "2026-12-25T10:01:00Z",
        },
      }),
    );
    const second = renderDiagnosticsRoute(
      "/databases/102/diagnostics?tab=maintenance",
      "zh-CN",
    );
    const restrictedBadge = await screen.findByTestId("db-diag-cluster-lock-badge");
    expect(restrictedBadge).toHaveTextContent("受限持有者");
    expect(
      await screen.findByTestId("db-diag-cluster-lock-restricted-holder"),
    ).toHaveTextContent("受限持有者（作用域外）");
    expect(screen.queryByTestId("db-diag-cluster-lock-holder-link")).toBeNull();
    second.unmount();

    // 3. unknown_held -> red warning badge + reconciliation banner
    mockGetMaintenanceLock.mockResolvedValue(
      buildLockResponse({
        resourceId: 102,
        locked: true,
        lock: {
          id: 3,
          clusterLockKey: "cluster:100",
          lockState: "unknown_held",
          executionMode: "throttled_archive",
          holderExecutionId: 99,
          holderExecutionKey: "SQLEXEC-000099",
          holderChangeRequestId: 44,
          holderChangeKey: "CHG-000044",
          holderTargetResourceId: 102,
          holderTargetDisplayName: "Shop Demo MySQL",
          holderRestricted: false,
          acquiredAt: "2026-12-25T08:00:00Z",
          updatedAt: "2026-12-25T09:00:00Z",
        },
      }),
    );
    const third = renderDiagnosticsRoute(
      "/databases/102/diagnostics?tab=maintenance",
      "zh-CN",
    );
    const unknownBadge = await screen.findByTestId("db-diag-cluster-lock-badge");
    expect(unknownBadge).toHaveAttribute("data-lock-state", "unknown_held");
    expect(unknownBadge).toHaveTextContent("集群维护锁异常挂起（待人工对账）");
    expect(
      await screen.findByTestId("db-diag-cluster-lock-unknown-warning"),
    ).toBeVisible();
    third.unmount();

    // 4. Stale target-switch guard: response resourceId=999 must NOT render on target 102
    mockGetMaintenanceLock.mockResolvedValue(
      buildLockResponse({ resourceId: 999, locked: true }),
    );
    const fourth = renderDiagnosticsRoute("/databases/102/diagnostics", "zh-CN");
    await screen.findByTestId("db-diag-posture-bar");
    expect(screen.queryByTestId("db-diag-cluster-lock-badge")).toBeNull();
    fourth.unmount();
  });

  it("normalizes legacy ?tab=pgMaintenance on PostgreSQL (showing PG Advisor + collapsible archive) and shows TiDB unsupported notice for gh-ost scanner", async () => {
    const user = userEvent.setup();
    mockGetOverview.mockResolvedValue(buildOverview("postgresql", 103));
    mockGetMaintenanceLock.mockResolvedValue(
      buildLockResponse({ resourceId: 103, clusterLockKey: "instance:103", clusterKeySource: "standalone_instance", memberResourceIds: [103] }),
    );
    mockGetPGAdvisor.mockResolvedValue(buildPGAdvisor());
    mockListScopedCreds.mockResolvedValue({ items: [] });

    const pg = renderDiagnosticsRoute(
      "/databases/103/diagnostics?tab=pgMaintenance",
      "zh-CN",
    );
    expect(
      await screen.findByTestId("db-diag-tabpanel-pgMaintenance"),
    ).toBeVisible();
    expect(
      await screen.findByTestId("db-diag-cluster-lock-banner"),
    ).toHaveAttribute("data-lock-state", "unlocked");
    expect(
      screen.getByTestId("db-maint-archive-collapse-toggle"),
    ).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByTestId("db-maint-archive-collapse-toggle"));
    expect(
      screen.getByTestId("db-maint-archive-collapse-toggle"),
    ).toHaveAttribute("aria-expanded", "true");
    pg.unmount();

    // TiDB target renders Archive Planner + TiDB unsupported notice for gh-ost scanner
    mockGetOverview.mockResolvedValue(buildOverview("tidb", 104));
    mockGetMaintenanceLock.mockResolvedValue(
      buildLockResponse({ resourceId: 104, clusterLockKey: "instance:104", clusterKeySource: "standalone_instance", memberResourceIds: [104] }),
    );
    const tidb = renderDiagnosticsRoute(
      "/databases/104/diagnostics?tab=maintenance",
      "zh-CN",
    );
    expect(
      await screen.findByTestId("db-maint-archive-planner"),
    ).toBeVisible();
    expect(
      await screen.findByTestId("db-maint-ghost-tidb-unsupported"),
    ).toHaveTextContent("TiDB 原生支持在线 DDL");
    tidb.unmount();
  });

  it("runs archive safety estimate (rejected + safe), surfaces credential errors, and hands off archiveDraft to /changes?newChange=1", async () => {
    const user = userEvent.setup();
    const archiveCred: ScopedDBExecCredential = {
      id: 9,
      name: "shop-archive-cred",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["dml_batched", "throttled_archive", "ghost_orphan_cleanup"],
      maxDmlRowsPerChange: 50000,
      enabled: true,
    };

    mockGetOverview.mockResolvedValue(buildOverview("mysql", 102));
    mockGetMaintenanceLock.mockResolvedValue(buildLockResponse({ resourceId: 102 }));
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan({ items: [], totalOrphans: 0, eligibleCount: 0, totalReclaimableBytes: 0 }));

    // Credential load error first -> retry succeeds
    mockListScopedCreds
      .mockRejectedValueOnce(new ApiError(503, "vault busy"))
      .mockResolvedValue({ items: [archiveCred] });

    mockEstimateArchive
      .mockResolvedValueOnce(
        buildArchiveEstimate({
          safe: false,
          rejectionReasons: ["full_table_scan", "triggers_present"],
          warnings: [],
          fullTableScan: true,
          indexUsed: "",
          accessType: "ALL",
        }),
      )
      .mockResolvedValueOnce(buildArchiveEstimate({ safe: true }));

    renderDiagnosticsRoute(
      "/databases/102/diagnostics?tab=maintenance&action=archive&database=shop_demo&table=orders",
      "zh-CN",
      EDITOR_OPERATOR,
    );

    // Prefilled from URL query params
    expect(
      await screen.findByTestId("db-maint-archive-db-input"),
    ).toHaveValue("shop_demo");
    expect(screen.getByTestId("db-maint-archive-table-input")).toHaveValue(
      "orders",
    );

    // Credential error surfaces with retry
    expect(
      await screen.findByTestId("db-maint-archive-cred-error"),
    ).toBeVisible();
    await user.click(screen.getByTestId("db-maint-archive-cred-retry"));
    await waitFor(() =>
      expect(screen.getByTestId("db-maint-archive-cred-select")).toHaveValue("9"),
    );

    // Toggle to purge shows irreversibility warning, then toggle back to copy_then_delete
    await user.click(screen.getByTestId("db-maint-archive-action-purge"));
    expect(
      screen.getByTestId("db-maint-archive-purge-warning"),
    ).toHaveTextContent("直接清理模式不会写入归档表");
    await user.click(
      screen.getByTestId("db-maint-archive-action-copy_then_delete"),
    );

    await user.type(
      screen.getByTestId("db-maint-archive-target-table-input"),
      "orders_archive",
    );
    await user.type(
      screen.getByTestId("db-maint-archive-where-input"),
      "created_at < '2025-01-01 00:00:00'",
    );

    // First estimate -> rejected with localized Chinese rejection reasons, no create button
    await user.click(screen.getByTestId("db-maint-archive-estimate-btn"));
    expect(
      await screen.findByTestId("db-maint-archive-safe-badge"),
    ).toHaveAttribute("data-safe", "false");
    expect(
      screen.getByTestId("db-maint-archive-rejection-full_table_scan"),
    ).toHaveTextContent("EXPLAIN 评估为全表扫描");
    expect(
      screen.getByTestId("db-maint-archive-rejection-triggers_present"),
    ).toHaveTextContent("源表存在数据库触发器");
    expect(
      screen.queryByTestId("db-maint-archive-create-change-btn"),
    ).toBeNull();

    // Second estimate -> safe with localized warning & handoff CTA
    await user.click(screen.getByTestId("db-maint-archive-estimate-btn"));
    await waitFor(() =>
      expect(
        screen.getByTestId("db-maint-archive-safe-badge"),
      ).toHaveAttribute("data-safe", "true"),
    );
    expect(
      screen.getByTestId("db-maint-archive-warning-replica_lag_not_configured"),
    ).toHaveTextContent("未配置监控从库延迟源");
    expect(screen.getByTestId("db-maint-archive-est-rows")).toHaveTextContent(
      "12,450",
    );

    await user.click(screen.getByTestId("db-maint-archive-create-change-btn"));
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/changes?newChange=1",
    );

    const handoff = consumePendingChangeSql(EDITOR_SCOPE);
    expect(handoff?.changeMeta?.executionKind).toBe("managed_sql");
    expect(handoff?.changeMeta?.executionMode).toBe("throttled_archive");
    expect(handoff?.changeMeta?.archiveDraft).toMatchObject({
      execCredentialId: 9,
      archiveAction: "copy_then_delete",
      archiveTargetTable: "orders_archive",
      tableName: "orders",
    });
  });

  it("scans gh-ost orphan tables, enforces active-migration & cooldown gating, and hands off ghostCleanupDraft", async () => {
    const user = userEvent.setup();
    mockGetOverview.mockResolvedValue(buildOverview("mysql", 102));
    mockGetMaintenanceLock.mockResolvedValue(buildLockResponse({ resourceId: 102 }));
    mockListScopedCreds.mockResolvedValue({ items: [] });
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan());

    renderDiagnosticsRoute(
      "/databases/102/diagnostics?tab=maintenance",
      "zh-CN",
      EDITOR_OPERATOR,
    );

    await screen.findByTestId("db-maint-ghost-table");
    expect(screen.getByTestId("db-maint-ghost-total")).toHaveTextContent("3");
    expect(screen.getByTestId("db-maint-ghost-eligible")).toHaveTextContent("1");
    expect(screen.getByTestId("db-maint-ghost-reclaimable")).toHaveTextContent(
      "50.0 MiB",
    );

    // Active migration excluded & cooldown pending rows have disabled checkboxes
    const eligibleCb = screen.getByTestId(
      "db-maint-ghost-select-shop_demo._orders_gho",
    );
    const activeCb = screen.getByTestId(
      "db-maint-ghost-select-shop_demo._payments_ghc",
    );
    const cooldownCb = screen.getByTestId(
      "db-maint-ghost-select-shop_demo._events_del",
    );
    expect(eligibleCb).toBeEnabled();
    expect(activeCb).toBeDisabled();
    expect(cooldownCb).toBeDisabled();

    expect(
      screen.getByTestId("db-maint-ghost-active-badge-shop_demo._payments_ghc"),
    ).toHaveTextContent("活跃迁移已排除");
    expect(
      screen.getByTestId("db-maint-ghost-predrain-badge-shop_demo._orders_gho"),
    ).toHaveTextContent("需预抽干");

    const createBtn = screen.getByTestId("db-maint-ghost-create-change-btn");
    expect(createBtn).toBeDisabled();

    await user.click(eligibleCb);
    expect(createBtn).toBeEnabled();
    await user.click(createBtn);

    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/changes?newChange=1",
    );
    const handoff = consumePendingChangeSql(EDITOR_SCOPE);
    expect(handoff?.changeMeta?.executionMode).toBe("ghost_orphan_cleanup");
    expect(handoff?.changeMeta?.ghostCleanupDraft).toMatchObject({
      tables: [{ databaseName: "shop_demo", tableName: "_orders_gho" }],
      minCooldownHours: 24,
      drainLargeTables: true,
    });
  });

  it("consumes archiveDraft & ghostCleanupDraft in SqlExecPlanCard, compiles plans, and renders mode-specific SqlExecPlanSummary", async () => {
    const user = userEvent.setup();
    const cred: ScopedDBExecCredential = {
      id: 9,
      name: "shop-exec",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["dml_batched", "throttled_archive", "ghost_orphan_cleanup"],
      maxDmlRowsPerChange: 50000,
      enabled: true,
    };
    mockListScopedCreds.mockResolvedValue({ items: [cred] });

    // 1. throttled_archive handoff -> compile -> summary
    savePendingSqlExecPlanDraft(88, EDITOR_SCOPE, {
      executionMode: "throttled_archive",
      database: "shop_demo",
      archiveDraft: {
        execCredentialId: 9,
        archiveAction: "copy_then_delete",
        archiveTargetTable: "orders_archive",
        tableName: "orders",
        wherePredicate: "created_at < '2025-01-01 00:00:00'",
        recommendedBatchSize: 400,
        recommendedSleepMs: 120,
      },
    });

    const compiledArchivePlan: ChangeSQLExecutionPlan = {
      id: 501,
      changeRequestId: 88,
      precheckId: 0,
      changeSpecSha256: "a".repeat(64),
      originalSqlSha256: "b".repeat(64),
      planSha256: "c".repeat(64),
      physicalEngine: "mysql",
      serverFlavor: "mysql",
      engineVersion: "8.0.40",
      targetResourceId: 102,
      targetEnvironmentTier: "staging",
      databaseName: "shop_demo",
      schemaName: "",
      execCredentialId: 9,
      execCredentialPolicyVersion: 1,
      executionMode: "throttled_archive",
      renderedSteps: [
        {
          ordinal: 1,
          kind: "throttled_archive",
          databaseName: "shop_demo",
          tableName: "orders",
          renderedSql:
            "DELETE FROM `shop_demo`.`orders` WHERE created_at < '2025-01-01 00:00:00'",
        },
      ],
      bounds: {
        maxAffectedRows: 12450,
        statementTimeoutSec: 30,
        batchSize: 400,
        maxLagMs: 2000,
        cutoverRequired: false,
        archiveOptions: {
          archiveAction: "copy_then_delete",
          archiveTargetTable: "orders_archive",
          tableName: "orders",
          pkColumn: "id",
          estimatedRows: 12450,
          indexUsed: "idx_orders_created_at",
          minBatchSize: 50,
          maxBatchSize: 2000,
          targetBatchLatencyMs: 250,
          maxThreadsRunning: 40,
        },
      },
      createdByUserId: 7,
      createdAt: "2026-12-25T10:00:00Z",
    };
    mockCompilePlan.mockResolvedValueOnce(compiledArchivePlan);
    const onPlanCompiled = vi.fn();

    const archiveView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <SqlExecPlanCard
                  change={buildDraftChange({ id: 88 })}
                  plans={[compiledArchivePlan]}
                  plansLoading={false}
                  canMutate
                  isAdmin={false}
                  onPlanCompiled={onPlanCompiled}
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
        "throttled_archive",
      ),
    );
    expect(screen.getByTestId("sql-exec-plan-archive-table-input")).toHaveValue(
      "orders",
    );
    expect(
      screen.getByTestId("sql-exec-plan-archive-target-table-input"),
    ).toHaveValue("orders_archive");

    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    await waitFor(() => expect(mockCompilePlan).toHaveBeenCalledTimes(1));
    expect(mockCompilePlan.mock.calls[0][1]).toMatchObject({
      execCredentialId: 9,
      databaseName: "shop_demo",
      executionMode: "throttled_archive",
      archiveOptions: {
        archiveAction: "copy_then_delete",
        archiveTargetTable: "orders_archive",
        tableName: "orders",
        wherePredicate: "created_at < '2025-01-01 00:00:00'",
        minBatchSize: 50,
        maxBatchSize: 2000,
        targetBatchLatencyMs: 250,
        maxThreadsRunning: 40,
      },
    });
    expect(
      screen.getByTestId("sql-exec-plan-archive-bounds"),
    ).toHaveTextContent("归档目标 -> orders_archive");
    expect(
      screen.getByTestId("sql-exec-plan-archive-bounds"),
    ).toHaveTextContent("12,450");
    archiveView.unmount();

    // 2. ghost_orphan_cleanup handoff -> compile -> summary
    savePendingSqlExecPlanDraft(89, EDITOR_SCOPE, {
      executionMode: "ghost_orphan_cleanup",
      database: "shop_demo",
      ghostCleanupDraft: {
        tables: [{ databaseName: "shop_demo", tableName: "_orders_gho" }],
        minCooldownHours: 48,
        drainLargeTables: true,
        drainBatchSize: 2000,
        drainSleepMs: 100,
      },
    });
    const compiledGhostPlan: ChangeSQLExecutionPlan = {
      ...compiledArchivePlan,
      id: 502,
      changeRequestId: 89,
      executionMode: "ghost_orphan_cleanup",
      bounds: {
        maxAffectedRows: 0,
        statementTimeoutSec: 30,
        batchSize: 0,
        maxLagMs: 0,
        cutoverRequired: false,
        ghostOrphanCleanupOptions: {
          tables: [
            {
              databaseName: "shop_demo",
              tableName: "_orders_gho",
              baseTableName: "orders",
              suffix: "gho",
              sizeBytes: 52428800,
              estimatedRows: 120000,
              requiresPreDrain: true,
            },
          ],
          minCooldownHours: 48,
          drainLargeTables: true,
          drainBatchSize: 2000,
          drainSleepMs: 100,
          totalReclaimableBytes: 52428800,
        },
      },
    };
    mockCompilePlan.mockResolvedValueOnce(compiledGhostPlan);

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <SqlExecPlanCard
                  change={buildDraftChange({
                    id: 89,
                    changeType: "database_ddl",
                  })}
                  plans={[compiledGhostPlan]}
                  plansLoading={false}
                  canMutate
                  isAdmin={false}
                  onPlanCompiled={onPlanCompiled}
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
        "ghost_orphan_cleanup",
      ),
    );
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    await waitFor(() => expect(mockCompilePlan).toHaveBeenCalledTimes(2));
    expect(mockCompilePlan.mock.calls[1][1]).toMatchObject({
      executionMode: "ghost_orphan_cleanup",
      ghostOrphanCleanupOptions: {
        tables: [{ databaseName: "shop_demo", tableName: "_orders_gho" }],
        minCooldownHours: 48,
        drainLargeTables: true,
        drainBatchSize: 2000,
        drainSleepMs: 100,
      },
    });
    const ghostBounds = screen.getByTestId("sql-exec-plan-ghost-cleanup-bounds");
    expect(ghostBounds).toHaveTextContent("50.0 MiB");
    expect(ghostBounds).toHaveTextContent("shop_demo._orders_gho");
    expect(ghostBounds).toHaveTextContent("预抽干已开启");
  });

  it("renders AIMD telemetry, localized throttleReason, controls, unknown_held cluster lock banner, and AdmitModal mode summaries", async () => {
    const archiveExec: ChangeSQLExecution = {
      id: 42,
      executionKey: "SQLEXEC-000042",
      changeRequestId: 88,
      planId: 501,
      precheckId: 0,
      targetResourceId: 102,
      canonicalDbKey: "mysql:102:shop_demo",
      status: "running",
      execCredentialId: 9,
      execCredentialPolicyVersion: 1,
      engine: "mysql",
      executionMode: "throttled_archive",
      initiatedByUserId: 7,
      attemptEpoch: 1,
      progressPercent: 45,
      rowsMatched: 5600,
      rowsAffected: 5600,
      currentBatch: 14,
      throttleState: {
        batchNo: 14,
        rowsProcessed: 5600,
        batchSize: 400,
        sleepMs: 150,
        maxLagMs: 2000,
        observedLagMs: 1850,
        throttled: true,
        throttleReason: "replica_lag",
        batchDurationMs: 290,
        threadsRunning: 32,
        maxThreadsRunning: 40,
        aimdAction: "decrease",
        rowsArchived: 5600,
        rowsDeleted: 5600,
        estimatedTotalRows: 12450,
        etaSeconds: 135,
      },
      controlSignal: "none",
      signalSeq: 0,
      ackedSignalSeq: 0,
      startedAt: "2026-12-25T10:00:00Z",
      finishedAt: null,
      version: 2,
      createdAt: "2026-12-25T10:00:00Z",
      updatedAt: "2026-12-25T10:01:00Z",
      steps: [],
    };
    mockGetExecution.mockResolvedValueOnce(archiveExec);

    const runningView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <SqlExecLiveConsole
                change={buildDraftChange({ status: "executing" })}
                latestPlan={null}
                canMutate
                isAdmin
                onChangeMutated={vi.fn()}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const aimdBadge = await screen.findByTestId("sql-exec-aimd-action-badge");
    expect(aimdBadge).toHaveAttribute("data-aimd-action", "decrease");
    expect(aimdBadge).toHaveTextContent("AIMD 退避");
    expect(screen.getByTestId("sql-exec-throttle-reason")).toHaveTextContent(
      "因主从复制延迟触发自动退避",
    );
    expect(screen.getByTestId("sql-exec-throttle-reason").textContent).not.toContain(
      "replica_lag",
    );
    expect(
      screen.getByTestId("sql-exec-throttle-batch-duration"),
    ).toHaveTextContent("290 ms");
    expect(screen.getByTestId("sql-exec-throttle-threads")).toHaveTextContent(
      "32 / 40",
    );
    expect(screen.getByTestId("sql-exec-throttle-eta")).toHaveTextContent(
      "2 分 15 秒",
    );
    // Pause, Cancel, and throttle form are all enabled for throttled_archive
    expect(screen.getByTestId("sql-exec-control-pause")).toBeVisible();
    expect(screen.getByTestId("sql-exec-control-cancel")).toBeVisible();
    expect(
      screen.getByTestId("sql-exec-control-throttle-submit"),
    ).toBeVisible();
    runningView.unmount();

    // Unknown status explicitly warns Cluster Maintenance Lock remains held (unknown_held)
    mockGetExecution.mockResolvedValueOnce({
      ...archiveExec,
      status: "unknown",
    });
    const unknownView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <SqlExecLiveConsole
                change={buildDraftChange({ status: "executing" })}
                latestPlan={null}
                canMutate
                isAdmin
                onChangeMutated={vi.fn()}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(
      await screen.findByTestId("sql-exec-unknown-cluster-lock-notice"),
    ).toHaveTextContent("集群维护锁仍保持挂起（unknown_held）");
    unknownView.unmount();

    // ghost_orphan_cleanup hides Pause & throttle update form, keeps Cancel
    mockGetExecution.mockResolvedValueOnce({
      ...archiveExec,
      executionMode: "ghost_orphan_cleanup",
      throttleState: null,
    });
    const ghostConsole = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <SqlExecLiveConsole
                change={buildDraftChange({ status: "executing" })}
                latestPlan={null}
                canMutate
                isAdmin
                onChangeMutated={vi.fn()}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId("sql-exec-control-cancel")).toBeVisible();
    expect(screen.queryByTestId("sql-exec-control-pause")).toBeNull();
    expect(screen.queryByTestId("sql-exec-control-throttle-submit")).toBeNull();
    ghostConsole.unmount();

    // Admit modal displays mode-specific confirmation summary + cluster mutex notice
    const archivePlan: ChangeSQLExecutionPlan = {
      id: 501,
      changeRequestId: 88,
      precheckId: 0,
      changeSpecSha256: "a".repeat(64),
      originalSqlSha256: "b".repeat(64),
      planSha256: "c".repeat(64),
      physicalEngine: "mysql",
      serverFlavor: "mysql",
      engineVersion: "8.0.40",
      targetResourceId: 102,
      targetEnvironmentTier: "staging",
      databaseName: "shop_demo",
      schemaName: "",
      execCredentialId: 9,
      execCredentialPolicyVersion: 1,
      executionMode: "throttled_archive",
      renderedSteps: [],
      bounds: {
        maxAffectedRows: 12450,
        statementTimeoutSec: 30,
        batchSize: 500,
        maxLagMs: 2000,
        cutoverRequired: false,
        archiveOptions: {
          archiveAction: "copy_then_delete",
          archiveTargetTable: "orders_archive",
          tableName: "orders",
          pkColumn: "id",
          estimatedRows: 12450,
          indexUsed: "idx_orders_created_at",
          minBatchSize: 50,
          maxBatchSize: 2000,
          targetBatchLatencyMs: 250,
          maxThreadsRunning: 40,
        },
      },
      createdByUserId: 7,
      createdAt: "2026-12-25T10:00:00Z",
    };

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <SqlExecAdmitModal
                open
                onOpenChange={vi.fn()}
                changeId={88}
                environmentTier="staging"
                plan={archivePlan}
                isAdmin
                onAdmitted={vi.fn()}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("sql-exec-admit-mode-summary")).toHaveTextContent(
      "orders -> orders_archive",
    );
    expect(
      screen.getByTestId("sql-exec-admit-cluster-mutex-notice"),
    ).toHaveTextContent("集群级维护互斥锁");
  });

  it("exposes throttled_archive & ghost_orphan_cleanup checkboxes in DBExecCredentialDialog according to engine", () => {
    const mysqlInstance: Resource = {
      id: 102,
      name: "shop-mysql",
      displayName: "Shop Demo MySQL",
      resourceType: "database_instance",
      resourceSubtype: "mysql",
      environmentId: 1,
      ownerId: 1,
      lifecycleStatus: "active",
      healthStatus: "healthy",
      healthFreshness: "fresh",
      healthObservedAt: null,
      manualHealthOverride: null,
      labels: {},
      archivedAt: null,
      archivedBy: null,
      archiveReason: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };

    render(
      <IntlProvider locale="zh-CN" messages={zhMessages}>
        <DBExecCredentialDialog
          open
          onOpenChange={vi.fn()}
          editing={null}
          databaseInstances={[mysqlInstance]}
          onSaved={vi.fn()}
        />
      </IntlProvider>,
    );

    expect(
      screen.getByTestId("db-exec-cred-mode-throttled_archive"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("db-exec-cred-mode-ghost_orphan_cleanup"),
    ).toBeInTheDocument();
    expect(screen.getByText("限流数据归档")).toBeInTheDocument();
    expect(screen.getByText("gh-ost 孤儿表清理")).toBeInTheDocument();
  });

  it("renders cross-module Maintenance prefill links on Health Profile & Table Lifecycle and localizes new Pre-Flight cluster lock checks", async () => {
    // 1. Health Profile MySQL finding -> maintenance prefill CTA + preserves unsafe external href stripping
    const healthProfile: DBHealthProfileResponse = {
      resourceId: 102,
      resourceName: "Shop Demo MySQL",
      engine: "mysql",
      targetGeneration: 1,
      capturedAt: "2026-12-25T10:00:00Z",
      capabilityStatus: "available",
      capabilityReason: null,
      wholeInstanceRedacted: false,
      overallScore: 72,
      grade: "C",
      scoreDelta24h: -3,
      policyScopeKey: "default",
      policyVersion: 1,
      dimensions: [],
      checks: [],
      findings: [
        {
          id: "unsafe_large_table",
          code: "large_table",
          dimension: "storage_bloat",
          severity: "warning",
          deduction: 8,
          databaseName: "shop_demo",
          tableName: "orders",
          objectName: null,
          title: "Large table",
          summary: "shop_demo.orders exceeds 50 GiB.",
          metrics: { totalBytes: 64424509440 },
          actionHint: {
            kind: "plan_archive_or_cleanup",
            label: "External Unsafe",
            href: "https://evil.example/phish",
            lifecycleHref: null,
            suggestedSql: null,
          },
        },
      ],
      capacityForecast: {
        totalStorageBytes: 64424509440,
        thresholdBytes: 107374182400,
        estimatedDailyGrowthBytes: 1073741824,
        daysUntilThreshold: 40,
        sampleCount: 3,
        status: "available",
        reason: null,
        series: [],
      },
      workloadProfile: {
        status: "available",
        hotTables: [],
        coldTables: [],
        diurnalUtcHours: [],
        peakHourUtc: null,
        quietHourUtc: null,
      },
      scoreHistory: [],
    };
    mockGetHealthProfile.mockResolvedValueOnce(healthProfile);

    const healthView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={ADMIN_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <DBDiagHealthTab
                  resourceId={102}
                  engine="mysql"
                  targetGeneration={1}
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const maintLink = await screen.findByTestId(
      "health-finding-maintenance-large_table",
    );
    expect(maintLink).toHaveAttribute(
      "href",
      "/databases/102/diagnostics?tab=maintenance&action=archive&database=shop_demo&table=orders",
    );
    expect(
      screen.queryByTestId("health-finding-action-unsafe_large_table"),
    ).toBeNull();
    healthView.unmount();

    // 2. Table Lifecycle -> Maintenance CTA + localized throttled_archive & ghost_orphan_cleanup event badges
    const lifecycleResp: DBTableLifecycleResponse = {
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
        currentDataBytes: 1024000,
        currentIndexBytes: 256000,
        currentFreeOrDeadBytes: 0,
        currentEstimatedRows: 5000,
        currentBloatRatioPct: 0,
        estimatedDailyGrowthBytes: 0,
        series: [],
      },
      schemaVersions: [],
      events: [
        {
          id: "maint:1",
          eventType: "maintenance_execution",
          occurredAt: "2026-12-25T09:30:00Z",
          title: "SQLEXEC-000042 · throttled_archive",
          status: "succeeded",
          actorLabel: "editor@example.com",
          summary:
            "Managed SQL/maintenance execution finished with status succeeded (12450 rows affected).",
          href: "/changes/88",
          schemaVersionNumber: null,
        },
        {
          id: "maint:2",
          eventType: "maintenance_execution",
          occurredAt: "2026-12-25T08:00:00Z",
          title: "SQLEXEC-000041 · ghost_orphan_cleanup",
          status: "succeeded",
          actorLabel: "admin@example.com",
          summary:
            "Managed SQL/maintenance execution finished with status succeeded (0 rows affected).",
          href: "/changes/87",
          schemaVersionNumber: null,
        },
      ],
      upstreamServices: [],
      upstreamServicesTruncated: false,
    };
    mockGetTableLifecycle.mockResolvedValueOnce(lifecycleResp);

    const lcView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <DataDictionaryLifecyclePanel
                resourceId={102}
                database="shop_demo"
                table="orders"
                engine="mysql"
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const lcCta = await screen.findByTestId("lifecycle-maintenance-cta");
    expect(lcCta).toHaveAttribute(
      "href",
      "/databases/102/diagnostics?tab=maintenance&action=archive&database=shop_demo&table=orders",
    );
    expect(
      await screen.findByTestId("lifecycle-event-mode-badge-maint:1"),
    ).toHaveTextContent("限流数据归档");
    expect(
      screen.getByTestId("lifecycle-event-mode-badge-maint:2"),
    ).toHaveTextContent("gh-ost 孤儿表清理");
    lcView.unmount();

    // 3. Change Pre-Flight -> localizes cluster_lock_unknown_held, clusterLockKey, lockState
    mockGetPreflight.mockResolvedValueOnce({
      changeId: 88,
      changeKey: "CHG-000088",
      verdict: "red",
      evaluatedAt: "2026-12-25T10:00:00Z",
      totalDurationMs: 42,
      timedOut: false,
      blockCount: 1,
      warningCount: 0,
      unknownCount: 0,
      checks: [
        {
          checkKey: "cluster_conflicts",
          status: "red",
          detailCode: "cluster_lock_unknown_held",
          durationMs: 12,
          metrics: {
            clusterLockKey: "cluster:100",
            lockState: "unknown_held",
          },
          href: "/databases/102/diagnostics?tab=maintenance",
        },
      ],
      affectedOwners: [],
      restrictedImpactedCount: 0,
    });
    mockListPreflightHistory.mockResolvedValueOnce({ items: [] });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={ADMIN_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <ChangePreflightPanel change={buildDraftChange()} canMutate />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const conflictRow = await screen.findByTestId(
      "preflight-check-cluster_conflicts",
    );
    expect(conflictRow).toHaveTextContent(
      "集群维护锁处于异常挂起（unknown_held）状态",
    );
    expect(within(conflictRow).getByText(/集群锁标识/)).toBeInTheDocument();
    expect(within(conflictRow).getByText(/集群锁状态/)).toBeInTheDocument();
    expect(conflictRow).toHaveTextContent("异常挂起");
  });

  it("renders full English localization cleanly for Cluster Lock, Maintenance tab, and AIMD ETA telemetry", async () => {
    mockGetOverview.mockResolvedValue(buildOverview("mysql", 102));
    mockGetMaintenanceLock.mockResolvedValue(buildLockResponse({ resourceId: 102 }));
    mockListScopedCreds.mockResolvedValue({ items: [] });
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan());

    const enDiag = renderDiagnosticsRoute(
      "/databases/102/diagnostics?tab=maintenance",
      "en",
      EDITOR_OPERATOR,
    );
    expect(
      await screen.findByTestId("db-diag-cluster-lock-badge"),
    ).toHaveTextContent("Cluster Lock Idle");
    expect(
      await screen.findByTestId("db-diag-cluster-lock-banner"),
    ).toHaveTextContent("Cluster Maintenance Lock Idle");
    expect(
      await screen.findByTestId("db-maint-archive-planner"),
    ).toHaveTextContent("Throttled Data Archive / Purge (AIMD)");
    expect(
      await screen.findByTestId("db-maint-ghost-scanner"),
    ).toHaveTextContent("gh-ost Orphan Shadow Table Scanner & Safe Cleanup");
    enDiag.unmount();

    mockGetExecution.mockResolvedValueOnce({
      id: 43,
      executionKey: "SQLEXEC-000043",
      changeRequestId: 88,
      planId: 501,
      precheckId: 0,
      targetResourceId: 102,
      canonicalDbKey: "mysql:102:shop_demo",
      status: "running",
      execCredentialId: 9,
      execCredentialPolicyVersion: 1,
      engine: "mysql",
      executionMode: "throttled_archive",
      initiatedByUserId: 7,
      attemptEpoch: 1,
      progressPercent: 60,
      rowsMatched: 7500,
      rowsAffected: 7500,
      currentBatch: 20,
      throttleState: {
        batchNo: 20,
        rowsProcessed: 7500,
        batchSize: 600,
        sleepMs: 50,
        maxLagMs: 2000,
        observedLagMs: 120,
        throttled: false,
        throttleReason: "healthy_recovery",
        batchDurationMs: 110,
        threadsRunning: 12,
        maxThreadsRunning: 40,
        aimdAction: "increase",
        rowsArchived: 7500,
        rowsDeleted: 7500,
        estimatedTotalRows: 12450,
        etaSeconds: 3660,
      },
      controlSignal: "none",
      signalSeq: 0,
      ackedSignalSeq: 0,
      startedAt: "2026-12-25T10:00:00Z",
      finishedAt: null,
      version: 2,
      createdAt: "2026-12-25T10:00:00Z",
      updatedAt: "2026-12-25T10:02:00Z",
      steps: [],
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <SqlExecLiveConsole
                change={buildDraftChange({ status: "executing" })}
                latestPlan={null}
                canMutate
                isAdmin
                onChangeMutated={vi.fn()}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("sql-exec-aimd-action-badge")).toHaveTextContent(
      "AIMD Increase",
    );
    expect(screen.getByTestId("sql-exec-throttle-reason")).toHaveTextContent(
      "Healthy latency & lag; recovering batch pace",
    );
    expect(screen.getByTestId("sql-exec-throttle-eta")).toHaveTextContent(
      "1h 1m",
    );
  });
});
