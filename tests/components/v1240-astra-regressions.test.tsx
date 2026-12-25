import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetOverview,
  mockGetMaintenanceLock,
  mockEstimateArchive,
  mockScanGhostOrphans,
  mockGetHealthProfile,
  mockGetWorkload,
  mockGetPGAdvisor,
  mockListScopedCreds,
  mockListAdminCreds,
  mockListPrechecks,
  mockCompilePlan,
  mockGetExecution,
  mockControlExecution,
  mockCreateChange,
  mockListChanges,
  mockListGovernanceWindows,
  mockListResources,
  mockListAllResources,
  mockListEnvironments,
  mockListPublicTeams,
  mockListRolloutPipelines,
  mockListRollouts,
  mockGetPreflight,
  mockListPreflightHistory,
} = vi.hoisted(() => ({
  mockGetOverview: vi.fn(),
  mockGetMaintenanceLock: vi.fn(),
  mockEstimateArchive: vi.fn(),
  mockScanGhostOrphans: vi.fn(),
  mockGetHealthProfile: vi.fn(),
  mockGetWorkload: vi.fn(),
  mockGetPGAdvisor: vi.fn(),
  mockListScopedCreds: vi.fn(),
  mockListAdminCreds: vi.fn(),
  mockListPrechecks: vi.fn(),
  mockCompilePlan: vi.fn(),
  mockGetExecution: vi.fn(),
  mockControlExecution: vi.fn(),
  mockCreateChange: vi.fn(),
  mockListChanges: vi.fn(),
  mockListGovernanceWindows: vi.fn(),
  mockListResources: vi.fn(),
  mockListAllResources: vi.fn(),
  mockListEnvironments: vi.fn(),
  mockListPublicTeams: vi.fn(),
  mockListRolloutPipelines: vi.fn(),
  mockListRollouts: vi.fn(),
  mockGetPreflight: vi.fn(),
  mockListPreflightHistory: vi.fn(),
}));

vi.mock("@/services/db-diagnostics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/db-diagnostics")>();
  return {
    ...actual,
    getDatabaseDiagnosticsOverview: (...args: unknown[]) => mockGetOverview(...args),
    getDBClusterMaintenanceLock: (...args: unknown[]) => mockGetMaintenanceLock(...args),
    estimateDBArchive: (...args: unknown[]) => mockEstimateArchive(...args),
    scanDBGhostOrphans: (...args: unknown[]) => mockScanGhostOrphans(...args),
    getDatabaseHealthProfile: (...args: unknown[]) => mockGetHealthProfile(...args),
    getDatabaseWorkload: (...args: unknown[]) => mockGetWorkload(...args),
    getDatabasePGAdvisor: (...args: unknown[]) => mockGetPGAdvisor(...args),
  };
});

vi.mock("@/services/sql-execution", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/sql-execution")>();
  return {
    ...actual,
    listScopedDBExecutionCredentials: (...args: unknown[]) => mockListScopedCreds(...args),
    listDBExecutionCredentials: (...args: unknown[]) => mockListAdminCreds(...args),
    compileChangeSQLExecutionPlan: (...args: unknown[]) => mockCompilePlan(...args),
    getChangeSQLExecution: (...args: unknown[]) => mockGetExecution(...args),
    controlChangeSQLExecution: (...args: unknown[]) => mockControlExecution(...args),
  };
});

vi.mock("@/services/change-sql-prechecks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/change-sql-prechecks")>();
  return {
    ...actual,
    listChangeSqlPrechecks: (...args: unknown[]) => mockListPrechecks(...args),
  };
});

vi.mock("@/services/changes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/changes")>();
  return {
    ...actual,
    createChange: (...args: unknown[]) => mockCreateChange(...args),
    listChanges: (...args: unknown[]) => mockListChanges(...args),
    listGovernanceWindows: (...args: unknown[]) => mockListGovernanceWindows(...args),
  };
});

vi.mock("@/services/resources", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/resources")>();
  return {
    ...actual,
    getResourceById: vi.fn().mockResolvedValue(null),
    listResources: (...args: unknown[]) => mockListResources(...args),
    listAllResources: (...args: unknown[]) => mockListAllResources(...args),
  };
});

vi.mock("@/services/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/settings")>();
  return {
    ...actual,
    listEnvironments: (...args: unknown[]) => mockListEnvironments(...args),
  };
});

vi.mock("@/services/teams", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/teams")>();
  return {
    ...actual,
    listPublicTeams: (...args: unknown[]) => mockListPublicTeams(...args),
  };
});

vi.mock("@/services/v110-gitops-rollouts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/v110-gitops-rollouts")>();
  return {
    ...actual,
    listSQLRolloutPipelines: (...args: unknown[]) => mockListRolloutPipelines(...args),
    listSQLRollouts: (...args: unknown[]) => mockListRollouts(...args),
  };
});

vi.mock("@/services/change-preflight", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/change-preflight")>();
  return {
    ...actual,
    getChangePreflight: (...args: unknown[]) => mockGetPreflight(...args),
    listChangePreflightHistory: (...args: unknown[]) => mockListPreflightHistory(...args),
  };
});

vi.mock("@/components/providers/pending-approvals-provider", () => ({
  useInvalidatePendingApprovals: () => vi.fn(),
}));

import { ChangeFormDialog } from "@/components/changes/change-form-dialog";
import { ChangePreflightPanel } from "@/components/changes/change-preflight-panel";
import { ChangesPage } from "@/components/changes/changes-page";
import { SqlRolloutsConsole } from "@/components/changes/rollouts/sql-rollouts-console";
import { SqlExecLiveConsole } from "@/components/changes/sql-execution/sql-exec-live-console";
import { SqlExecPlanCard } from "@/components/changes/sql-execution/sql-exec-plan-card";
import { SqlExecThrottleCard } from "@/components/changes/sql-execution/sql-exec-telemetry-views";
import { DatabaseDiagnosticsPage } from "@/components/db-diagnostics/db-diagnostics-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import type { OperatorSessionIdentity } from "@/types/operator-session";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  consumePendingChangeSql,
  readPendingSqlExecPlanDraft,
  savePendingChangeSql,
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
  DBDiagOverviewResponse,
  DBGhostOrphanScanResponse,
} from "@/types/db-diagnostics";
import type { Resource } from "@/types/resource";
import {
  SQL_EXEC_THROTTLE_REASONS,
  type ChangeSQLExecution,
  type ChangeSQLExecutionPlan,
  type ScopedDBExecCredential,
} from "@/types/sql-execution";

const EDITOR_OPERATOR: OperatorSessionIdentity = {
  userId: 7,
  email: "editor@example.com",
  role: "editor",
};
const EDITOR_SCOPE = deriveOperatorStorageScope(EDITOR_OPERATOR)!;

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
}

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="location-probe">
      {location.pathname}
      {location.search}
    </div>
  );
}

function NavHelper({ target }: { target: string }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      data-testid="test-navigate-btn"
      onClick={() => void navigate(target)}
    >
      nav
    </button>
  );
}

function buildOverview(resourceId = 102): DBDiagOverviewResponse {
  return {
    resourceId,
    resourceName: `Shop MySQL #${resourceId}`,
    targetGeneration: 1,
    engine: "mysql",
    serverFlavor: "mysql",
    serverVersion: "8.0.40",
    status: "healthy",
    capturedAt: "2026-12-25T10:30:00Z",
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
    warnings: [],
    estimatedRows: 4200,
    indexUsed: "idx_orders_id_tenant",
    accessType: "range",
    fullTableScan: false,
    recommendedBatchSize: 500,
    recommendedSleepMs: 100,
    suggestedSql: "DELETE FROM `shop_demo`.`orders` WHERE id < 100",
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
    totalOrphans: 2,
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
        tableName: "_payments_gho",
        baseTableName: "payments",
        suffix: "gho",
        estimatedRows: 400,
        sizeBytes: 65536,
        createdAt: "2026-12-24T01:00:00Z",
        updatedAt: "2026-12-24T01:00:00Z",
        idleHours: 33.5,
        activeMigrationDetected: true,
        activeMigrationReason: "activity_probe_failed",
        cooldownSatisfied: true,
        eligibleForCleanup: false,
        requiresPreDrain: false,
        ineligibleReason: "activity_probe_failed",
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

function buildResource(id: number, subtype = "mysql"): Resource {
  return {
    id,
    name: `shop-db-${id}`,
    displayName: `Shop DB ${id}`,
    resourceType: "database_instance",
    resourceSubtype: subtype,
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
}

function buildArchivePlan(
  overrides: Partial<ChangeSQLExecutionPlan> = {},
): ChangeSQLExecutionPlan {
  return {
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
        indexUsed: "idx_orders_id",
        minBatchSize: 50,
        maxBatchSize: 2000,
        targetBatchLatencyMs: 250,
        maxThreadsRunning: 40,
      },
    },
    createdByUserId: 7,
    createdAt: "2026-12-25T10:00:00Z",
    ...overrides,
  };
}

describe("v1.24.0 Astra Review Regression Suite (All 6 P1 + 6 P2 Findings)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockGetHealthProfile.mockRejectedValue(new ApiError(404, "not found"));
    mockGetWorkload.mockRejectedValue(new ApiError(404, "not found"));
    mockListPrechecks.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
    });
    mockListChanges.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
    });
    mockListGovernanceWindows.mockResolvedValue({ items: [] });
    mockListResources.mockResolvedValue({
      items: [buildResource(102)],
      pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
    });
    mockListAllResources.mockResolvedValue([buildResource(102)]);
    mockListEnvironments.mockResolvedValue([
      { id: 1, name: "staging", tier: "staging", description: "" },
    ]);
    mockListPublicTeams.mockResolvedValue({
      items: [{ id: 1, name: "Core DBA", slug: "core-dba" }],
    });
    mockListRolloutPipelines.mockResolvedValue({ items: [] });
    mockListRollouts.mockResolvedValue({ items: [] });
    mockListAdminCreds.mockResolvedValue({ items: [] });
  });

  it("P1 #1: preserves full 4,017-byte archive wherePredicate through handoff to compile payload and rejects >8,192 UTF-8 bytes inline before estimate/compile", async () => {
    const user = userEvent.setup();
    const cred: ScopedDBExecCredential = {
      id: 9,
      name: "shop-exec",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["dml_single_tx", "throttled_archive"],
      maxDmlRowsPerChange: 50000,
      enabled: true,
    };
    const predicate4017 = `${"id < 100".padEnd(4000, " ")}AND tenant_id = 7`;
    const oversized8193 = `id < 100 AND note = '${"订".repeat(2724)}xx'`;
    expect(new TextEncoder().encode(oversized8193).byteLength).toBeGreaterThan(8192);

    mockGetOverview.mockResolvedValue(buildOverview(102));
    mockGetMaintenanceLock.mockResolvedValue(buildLockResponse({ resourceId: 102 }));
    mockListScopedCreds.mockResolvedValue({ items: [cred] });
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan({ items: [], totalOrphans: 0, eligibleCount: 0, totalReclaimableBytes: 0 }));
    mockEstimateArchive.mockResolvedValue(
      buildArchiveEstimate({
        suggestedSql: `DELETE FROM \`shop_demo\`.\`orders\` WHERE ${predicate4017}`,
      }),
    );

    const plannerView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter initialEntries={["/databases/102/diagnostics?tab=maintenance&action=archive&database=shop_demo&table=orders"]}>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/databases/:id/diagnostics" element={<DatabaseDiagnosticsPage />} />
                  <Route path="*" element={<div />} />
                </Routes>
                <LocationProbe />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("db-maint-archive-cred-select")).toHaveValue("9"),
    );
    fireEvent.change(screen.getByTestId("db-maint-archive-target-table-input"), {
      target: { value: "orders_archive" },
    });

    // Oversized > 8,192 UTF-8 bytes is rejected inline BEFORE estimateDBArchive is called
    fireEvent.change(screen.getByTestId("db-maint-archive-where-input"), {
      target: { value: oversized8193 },
    });
    expect(screen.getByTestId("db-maint-archive-where-error")).toBeVisible();
    await user.click(screen.getByTestId("db-maint-archive-estimate-btn"));
    expect(mockEstimateArchive).not.toHaveBeenCalled();

    // Valid 4,017-byte predicate passes estimate and hands off FULL predicate verbatim
    fireEvent.change(screen.getByTestId("db-maint-archive-where-input"), {
      target: { value: predicate4017 },
    });
    expect(screen.queryByTestId("db-maint-archive-where-error")).toBeNull();
    await user.click(screen.getByTestId("db-maint-archive-estimate-btn"));
    await screen.findByTestId("db-maint-archive-create-change-btn");
    await user.click(screen.getByTestId("db-maint-archive-create-change-btn"));

    const changeHandoff = consumePendingChangeSql(EDITOR_SCOPE);
    expect(changeHandoff?.changeMeta?.archiveDraft?.wherePredicate).toBe(
      predicate4017,
    );
    plannerView.unmount();

    // Carry through into SqlExecPlanCard and verify compile payload preserves trailing tenant filter
    savePendingSqlExecPlanDraft(88, EDITOR_SCOPE, {
      executionMode: "throttled_archive",
      database: "shop_demo",
      archiveDraft: changeHandoff!.changeMeta!.archiveDraft!,
    });
    mockCompilePlan.mockResolvedValueOnce(buildArchivePlan());

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <SqlExecPlanCard
                  change={buildDraftChange({ id: 88 })}
                  plans={[]}
                  plansLoading={false}
                  canMutate
                  isAdmin={false}
                  onPlanCompiled={vi.fn()}
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-archive-where-input")).toHaveValue(
        predicate4017,
      ),
    );
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    await waitFor(() => expect(mockCompilePlan).toHaveBeenCalledTimes(1));
    expect(mockCompilePlan.mock.calls[0]![1].archiveOptions.wherePredicate).toBe(
      predicate4017,
    );

    // Oversized predicate in SqlExecPlanCard rejects inline BEFORE compileChangeSQLExecutionPlan
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-where-input"), {
      target: { value: oversized8193 },
    });
    expect(screen.getByTestId("sql-exec-plan-archive-where-error")).toBeVisible();
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    expect(mockCompilePlan).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sql-exec-plan-error")).toHaveTextContent("8192");
  });

  it("P1 #2: clears mismatched archive/ghost draft on SQL edits in ChangeFormDialog and omits hidden inline SQL & stale precheckId in SqlExecPlanCard", async () => {
    const user = userEvent.setup();
    const onSavedArchive = vi.fn();
    mockCreateChange.mockResolvedValue(buildDraftChange({ id: 91 }));

    const dialogView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeFormDialog
            open
            onOpenChange={vi.fn()}
            editing={null}
            initialDraft={{
              title: "Archive orders",
              description: "Archive old rows",
              source: "maintenance_archive",
              engine: "mysql",
              changeType: "database_dml",
              executionKind: "managed_sql",
              executionMode: "throttled_archive",
              resourceId: 102,
              database: "shop_demo",
              sql: "DELETE FROM `shop_demo`.`orders` WHERE id < 100",
              archiveDraft: {
                archiveAction: "copy_then_delete",
                archiveTargetTable: "orders_archive",
                tableName: "orders",
                wherePredicate: "id < 100",
              },
            }}
            environments={[
              {
                id: 1,
                name: "staging",
                slug: "staging",
                tier: "staging",
                description: "",
                createdAt: "2026-01-01T00:00:00Z",
              },
            ]}
            teams={[]}
            resources={[buildResource(102)]}
            onSaved={onSavedArchive}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("change-archive-draft-notice")).toBeVisible();
    fireEvent.change(screen.getByTestId("change-sql-input"), {
      target: { value: "DELETE FROM `shop_demo`.`orders` WHERE id < 10" },
    });
    expect(screen.queryByTestId("change-archive-draft-notice")).toBeNull();
    expect(
      screen.getByTestId("change-archive-draft-cleared-notice"),
    ).toBeVisible();

    await user.click(screen.getByTestId("change-form-submit"));
    await waitFor(() => expect(onSavedArchive).toHaveBeenCalledTimes(1));
    expect(onSavedArchive.mock.calls[0]![2]).toEqual({
      executionKind: "managed_sql",
    });
    dialogView.unmount();

    // Switching from inline UPDATE SQL to throttled_archive in SqlExecPlanCard MUST NOT send hidden UPDATE sql
    const cred: ScopedDBExecCredential = {
      id: 9,
      name: "shop-exec",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["dml_batched", "throttled_archive"],
      maxDmlRowsPerChange: 50000,
      enabled: true,
    };
    mockListScopedCreds.mockResolvedValue({ items: [cred] });
    mockCompilePlan.mockResolvedValueOnce(buildArchivePlan());

    const switchView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <SqlExecPlanCard
                  change={buildDraftChange({ id: 92, latestSqlPrecheck: null })}
                  plans={[]}
                  plansLoading={false}
                  canMutate
                  isAdmin={false}
                  onPlanCompiled={vi.fn()}
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-credential-select")).toHaveValue("9"),
    );
    fireEvent.change(screen.getByTestId("sql-exec-plan-inline-sql-input"), {
      target: { value: "UPDATE orders SET status = 'done' WHERE id = 1;" },
    });
    await user.selectOptions(
      screen.getByTestId("sql-exec-plan-mode-select"),
      "throttled_archive",
    );
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-table-input"), {
      target: { value: "orders" },
    });
    fireEvent.change(
      screen.getByTestId("sql-exec-plan-archive-target-table-input"),
      { target: { value: "orders_archive" } },
    );
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-where-input"), {
      target: { value: "id < 100" },
    });
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    await waitFor(() => expect(mockCompilePlan).toHaveBeenCalledTimes(1));
    const compilePayload = mockCompilePlan.mock.calls[0]![1];
    expect(compilePayload.executionMode).toBe("throttled_archive");
    expect(compilePayload.sql).toBeUndefined();
    expect(compilePayload.precheckId).toBeUndefined();
    switchView.unmount();

    // Even when latestSqlPrecheck exists on the change, throttled_archive omits stale precheckId
    mockCompilePlan.mockResolvedValueOnce(buildArchivePlan());
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <SqlExecPlanCard
                  change={buildDraftChange({
                    id: 93,
                    latestSqlPrecheck: {
                      id: 77,
                      engine: "mysql",
                      sqlSha256: "f".repeat(64),
                      statementCount: 1,
                      riskLevel: "high",
                      hasCriticalFindings: false,
                      findingCount: 0,
                      liveCheckStatus: "not_requested",
                      targetResourceId: 102,
                      createdByUserId: 7,
                      createdAt: "2026-12-25T10:00:00Z",
                    },
                  })}
                  plans={[]}
                  plansLoading={false}
                  canMutate
                  isAdmin={false}
                  onPlanCompiled={vi.fn()}
                />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-credential-select")).toHaveValue("9"),
    );
    await user.selectOptions(
      screen.getByTestId("sql-exec-plan-mode-select"),
      "throttled_archive",
    );
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-table-input"), {
      target: { value: "orders" },
    });
    fireEvent.change(
      screen.getByTestId("sql-exec-plan-archive-target-table-input"),
      { target: { value: "orders_archive" } },
    );
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-where-input"), {
      target: { value: "id < 50" },
    });
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    await waitFor(() => expect(mockCompilePlan).toHaveBeenCalledTimes(2));
    expect(mockCompilePlan.mock.calls[1]![1].precheckId).toBeUndefined();
    expect(mockCompilePlan.mock.calls[1]![1].sql).toBeUndefined();
  });

  it("P1 #3: retains uncompiled copy_then_delete draft across remount/reload and failed compile, clears on success, and surfaces storage write failures", async () => {
    const user = userEvent.setup();
    const cred: ScopedDBExecCredential = {
      id: 9,
      name: "shop-exec",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["dml_single_tx", "throttled_archive"],
      maxDmlRowsPerChange: 50000,
      enabled: true,
    };
    mockListScopedCreds.mockResolvedValue({ items: [cred] });

    const draftChange = buildDraftChange({
      id: 88,
      latestSqlPrecheck: {
        id: 77,
        engine: "mysql",
        sqlSha256: "f".repeat(64),
        statementCount: 1,
        riskLevel: "high",
        hasCriticalFindings: false,
        findingCount: 0,
        liveCheckStatus: "not_requested",
        targetResourceId: 102,
        createdByUserId: 7,
        createdAt: "2026-12-25T10:00:00Z",
      },
    });

    savePendingSqlExecPlanDraft(88, EDITOR_SCOPE, {
      executionMode: "throttled_archive",
      database: "shop_demo",
      archiveDraft: {
        execCredentialId: 9,
        archiveAction: "copy_then_delete",
        archiveTargetTable: "orders_archive",
        tableName: "orders",
        wherePredicate: "id < 100",
      },
    });

    const mountPlanCard = (initialEntry = "/changes/88?managedSql=1") =>
      render(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
              <MemoryRouter initialEntries={[initialEntry]}>
                <AppNavigationProvider>
                  <SqlExecPlanCard
                    change={draftChange}
                    plans={[]}
                    plansLoading={false}
                    canMutate
                    isAdmin={false}
                    onPlanCompiled={vi.fn()}
                  />
                </AppNavigationProvider>
              </MemoryRouter>
            </OperatorSessionProvider>
          </IntlProvider>
        </QueryClientProvider>,
      );

    // First mount -> unmounts before compiling
    const firstMount = mountPlanCard();
    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
        "throttled_archive",
      ),
    );
    expect(screen.getByTestId("sql-exec-plan-active-draft-banner")).toBeVisible();
    firstMount.unmount();

    // Second mount (reload before compile) -> STILL throttled_archive copy_then_delete, NOT dml_single_tx!
    mockCompilePlan.mockRejectedValueOnce(
      new ApiError(500, "temporary backend failure"),
    );
    const secondMount = mountPlanCard();
    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
        "throttled_archive",
      ),
    );
    expect(
      screen.getByTestId("sql-exec-plan-archive-action-select"),
    ).toHaveValue("copy_then_delete");
    expect(
      screen.getByTestId("sql-exec-plan-archive-target-table-input"),
    ).toHaveValue("orders_archive");

    // Failed compile MUST retain draft in sessionStorage
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    await screen.findByTestId("sql-exec-plan-error");
    expect(readPendingSqlExecPlanDraft(88, EDITOR_SCOPE)).not.toBeNull();
    secondMount.unmount();

    // Third mount after failed compile -> succeeds and clears storage draft
    mockCompilePlan.mockResolvedValueOnce(buildArchivePlan());
    const thirdMount = mountPlanCard();
    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
        "throttled_archive",
      ),
    );
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    await screen.findByTestId("sql-exec-plan-feedback");
    expect(readPendingSqlExecPlanDraft(88, EDITOR_SCOPE)).toBeNull();
    thirdMount.unmount();

    // Storage write failure during ChangesPage creation flags planDraftLost=1&intendedMode=throttled_archive
    savePendingChangeSql(
      "DELETE FROM `shop_demo`.`orders` WHERE id < 100",
      EDITOR_SCOPE,
      {
        source: "maintenance_archive",
        engine: "mysql",
        targetId: 102,
        database: "shop_demo",
        title: "Archive old orders",
        description: "Controlled archive",
        changeType: "database_dml",
        executionKind: "managed_sql",
        executionMode: "throttled_archive",
        archiveDraft: {
          archiveAction: "copy_then_delete",
          archiveTargetTable: "orders_archive",
          tableName: "orders",
          wherePredicate: "id < 100",
        },
      },
    );
    mockCreateChange.mockResolvedValueOnce(buildDraftChange({ id: 99 }));

    const changesView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter initialEntries={["/changes?newChange=1"]}>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/changes" element={<ChangesPage />} />
                  <Route path="/changes/:id" element={<div data-testid="detail-landing" />} />
                </Routes>
                <LocationProbe />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await screen.findByTestId("change-archive-draft-notice");
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });
    try {
      await user.click(screen.getByTestId("change-form-submit"));
      await screen.findByTestId("detail-landing");
    } finally {
      setItemSpy.mockRestore();
    }
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/changes/99?managedSql=1&planDraftLost=1&intendedMode=throttled_archive",
    );
    changesView.unmount();

    // Landing on planDraftLost=1 shows alert and keeps intended mode instead of silently defaulting to dml_single_tx
    const lostMount = mountPlanCard(
      "/changes/88?managedSql=1&planDraftLost=1&intendedMode=throttled_archive",
    );
    await waitFor(() =>
      expect(screen.getByTestId("sql-exec-plan-draft-lost-alert")).toBeVisible(),
    );
    expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
      "throttled_archive",
    );
    lostMount.unmount();
  });

  it("P1 #4: invalidates Archive Estimate on same-resource URL navigation both after and during estimation", async () => {
    const user = userEvent.setup();
    const cred: ScopedDBExecCredential = {
      id: 9,
      name: "shop-exec",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["throttled_archive"],
      maxDmlRowsPerChange: 50000,
      enabled: true,
    };
    mockGetOverview.mockResolvedValue(buildOverview(102));
    mockGetMaintenanceLock.mockResolvedValue(buildLockResponse({ resourceId: 102 }));
    mockListScopedCreds.mockResolvedValue({ items: [cred] });
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan({ items: [], totalOrphans: 0, eligibleCount: 0, totalReclaimableBytes: 0 }));

    // 1. After estimation: navigating orders -> payments immediately invalidates safe result & Create button
    mockEstimateArchive.mockResolvedValueOnce(
      buildArchiveEstimate({ tableName: "orders", safe: true }),
    );
    const afterView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter
              initialEntries={[
                "/databases/102/diagnostics?tab=maintenance&action=archive&database=shop_demo&table=orders",
              ]}
            >
              <AppNavigationProvider>
                <NavHelper target="/databases/102/diagnostics?tab=maintenance&action=archive&database=shop_demo&table=payments" />
                <Routes>
                  <Route path="/databases/:id/diagnostics" element={<DatabaseDiagnosticsPage />} />
                </Routes>
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("db-maint-archive-cred-select")).toHaveValue("9"),
    );
    fireEvent.change(screen.getByTestId("db-maint-archive-target-table-input"), {
      target: { value: "orders_archive" },
    });
    fireEvent.change(screen.getByTestId("db-maint-archive-where-input"), {
      target: { value: "id < 100" },
    });
    await user.click(screen.getByTestId("db-maint-archive-estimate-btn"));
    expect(
      await screen.findByTestId("db-maint-archive-create-change-btn"),
    ).toBeVisible();

    await user.click(screen.getByTestId("test-navigate-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("db-maint-archive-table-input")).toHaveValue(
        "payments",
      ),
    );
    expect(screen.queryByTestId("db-maint-archive-estimate-result")).toBeNull();
    expect(
      screen.queryByTestId("db-maint-archive-create-change-btn"),
    ).toBeNull();
    afterView.unmount();

    // 2. During estimation: late response for orders MUST be ignored after navigating to payments
    let resolveLate!: (val: DBArchiveEstimateResponse) => void;
    mockEstimateArchive.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLate = resolve;
        }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter
              initialEntries={[
                "/databases/102/diagnostics?tab=maintenance&action=archive&database=shop_demo&table=orders",
              ]}
            >
              <AppNavigationProvider>
                <NavHelper target="/databases/102/diagnostics?tab=maintenance&action=archive&database=shop_demo&table=payments" />
                <Routes>
                  <Route path="/databases/:id/diagnostics" element={<DatabaseDiagnosticsPage />} />
                </Routes>
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("db-maint-archive-cred-select")).toHaveValue("9"),
    );
    fireEvent.change(screen.getByTestId("db-maint-archive-target-table-input"), {
      target: { value: "orders_archive" },
    });
    fireEvent.change(screen.getByTestId("db-maint-archive-where-input"), {
      target: { value: "id < 100" },
    });
    await user.click(screen.getByTestId("db-maint-archive-estimate-btn"));
    await waitFor(() => expect(mockEstimateArchive).toHaveBeenCalledTimes(2));

    await user.click(screen.getByTestId("test-navigate-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("db-maint-archive-table-input")).toHaveValue(
        "payments",
      ),
    );

    await act(async () => {
      resolveLate(buildArchiveEstimate({ tableName: "orders", safe: true }));
    });
    expect(screen.queryByTestId("db-maint-archive-estimate-result")).toBeNull();
    expect(
      screen.queryByTestId("db-maint-archive-create-change-btn"),
    ).toBeNull();
  });

  it("P1 #5: strictly validates gh-ost cooldown hours (blank, 24.5, 23, 24, 720, 721) and never silently reuses 24h", async () => {
    const user = userEvent.setup();
    mockGetOverview.mockResolvedValue(buildOverview(102));
    mockGetMaintenanceLock.mockResolvedValue(buildLockResponse({ resourceId: 102 }));
    mockListScopedCreds.mockResolvedValue({ items: [] });
    mockScanGhostOrphans.mockImplementation(
      async (_id: number, params?: { cooldownHours?: number }) =>
        buildGhostScan({ minCooldownHours: params?.cooldownHours ?? 24 }),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter initialEntries={["/databases/102/diagnostics?tab=maintenance"]}>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/databases/:id/diagnostics" element={<DatabaseDiagnosticsPage />} />
                  <Route path="*" element={<div />} />
                </Routes>
                <LocationProbe />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Select eligible orphan at valid 24h
    const cb = await screen.findByTestId(
      "db-maint-ghost-select-shop_demo._orders_gho",
    );
    await user.click(cb);
    expect(screen.getByTestId("db-maint-ghost-create-change-btn")).toBeEnabled();

    const cooldownInput = screen.getByTestId("db-maint-ghost-cooldown-input");
    const scanBtn = screen.getByTestId("db-maint-ghost-scan-btn");

    for (const invalidValue of ["721", "", "24.5", "23"]) {
      fireEvent.change(cooldownInput, { target: { value: invalidValue } });
      expect(screen.getByTestId("db-maint-ghost-cooldown-error")).toBeVisible();
      expect(scanBtn).toBeDisabled();
      expect(
        screen.getByTestId("db-maint-ghost-create-change-btn"),
      ).toBeDisabled();
    }

    // Valid upper boundary 720 triggers a matching 720h scan and allows drafting with minCooldownHours=720
    fireEvent.change(cooldownInput, { target: { value: "720" } });
    expect(screen.queryByTestId("db-maint-ghost-cooldown-error")).toBeNull();
    await waitFor(() =>
      expect(mockScanGhostOrphans).toHaveBeenCalledWith(
        102,
        { cooldownHours: 720 },
        expect.anything(),
      ),
    );
    const cb720 = await screen.findByTestId(
      "db-maint-ghost-select-shop_demo._orders_gho",
    );
    expect(cb720).not.toBeChecked();
    await user.click(cb720);
    await user.click(screen.getByTestId("db-maint-ghost-create-change-btn"));

    const handoff = consumePendingChangeSql(EDITOR_SCOPE);
    expect(handoff?.changeMeta?.ghostCleanupDraft?.minCooldownHours).toBe(720);
  });

  it("P1 #6: shows Resume on paused ghost_orphan_cleanup (handles continuing freeze error and post-freeze resume) while keeping Pause and Throttle hidden", async () => {
    const user = userEvent.setup();
    const pausedGhostExec: ChangeSQLExecution = {
      id: 44,
      executionKey: "SQLEXEC-000044",
      changeRequestId: 88,
      planId: 502,
      precheckId: 0,
      targetResourceId: 102,
      canonicalDbKey: "mysql:102:shop_demo",
      status: "paused",
      execCredentialId: 9,
      execCredentialPolicyVersion: 1,
      engine: "mysql",
      executionMode: "ghost_orphan_cleanup",
      initiatedByUserId: 7,
      attemptEpoch: 1,
      progressPercent: 50,
      rowsMatched: 0,
      rowsAffected: 0,
      currentBatch: 2,
      throttleState: null,
      controlSignal: "none",
      signalSeq: 1,
      ackedSignalSeq: 1,
      startedAt: "2026-12-25T10:00:00Z",
      finishedAt: null,
      version: 3,
      createdAt: "2026-12-25T10:00:00Z",
      updatedAt: "2026-12-25T10:01:00Z",
      steps: [],
    };
    mockGetExecution.mockResolvedValue(pausedGhostExec);
    mockControlExecution
      .mockRejectedValueOnce(
        new ApiError(409, "change freeze active", undefined, "change_freeze_active"),
      )
      .mockResolvedValueOnce({
        ...pausedGhostExec,
        status: "queued",
        controlSignal: "resume",
        signalSeq: 2,
        version: 4,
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
                isAdmin={false}
                onChangeMutated={vi.fn()}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const resumeBtn = await screen.findByTestId("sql-exec-control-resume");
    expect(resumeBtn).toBeVisible();
    expect(screen.getByTestId("sql-exec-control-cancel")).toBeVisible();
    expect(screen.queryByTestId("sql-exec-control-pause")).toBeNull();
    expect(screen.queryByTestId("sql-exec-control-throttle-submit")).toBeNull();

    // Continuing freeze rejects with localized 409 error
    await user.click(resumeBtn);
    await waitFor(() =>
      expect(mockControlExecution).toHaveBeenCalledWith(88, { action: "resume" }),
    );
    expect(await screen.findByTestId("sql-exec-console-error")).toBeVisible();

    // After freeze clears, Resume succeeds
    await user.click(resumeBtn);
    await waitFor(() => expect(mockControlExecution).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByTestId("sql-exec-console-feedback"),
    ).toHaveTextContent("resume");
  });

  it("P2 #7: surfaces unavailable/stale warning with Retry on failed maintenance-lock refresh instead of cached green unlocked state", async () => {
    const user = userEvent.setup();
    mockGetOverview.mockResolvedValue(buildOverview(102));
    mockGetMaintenanceLock
      .mockResolvedValueOnce(buildLockResponse({ resourceId: 102, locked: false }))
      .mockRejectedValueOnce(
        new ApiError(503, "db unreachable", undefined, "db_diag_unreachable"),
      )
      .mockResolvedValueOnce(buildLockResponse({ resourceId: 102, locked: false }));
    mockListScopedCreds.mockResolvedValue({ items: [] });
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan({ items: [], totalOrphans: 0, eligibleCount: 0, totalReclaimableBytes: 0 }));

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter initialEntries={["/databases/102/diagnostics?tab=maintenance"]}>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/databases/:id/diagnostics" element={<DatabaseDiagnosticsPage />} />
                </Routes>
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("db-diag-cluster-lock-badge"),
    ).toHaveAttribute("data-lock-state", "unlocked");
    expect(
      await screen.findByTestId("db-diag-cluster-lock-banner"),
    ).toHaveAttribute("data-lock-state", "unlocked");

    // Trigger refresh -> backend fails -> BOTH posture badge and Maintenance banner switch to unavailable
    await user.click(screen.getByTestId("db-diag-cluster-lock-refresh"));
    await waitFor(() =>
      expect(screen.getByTestId("db-diag-cluster-lock-badge")).toHaveAttribute(
        "data-lock-state",
        "unavailable",
      ),
    );
    expect(screen.getByTestId("db-diag-cluster-lock-error")).toHaveAttribute(
      "data-lock-state",
      "unavailable",
    );
    expect(screen.queryByTestId("db-diag-cluster-lock-banner")).toBeNull();
    expect(screen.getByTestId("db-diag-cluster-lock-badge-retry")).toBeVisible();

    // Retry recovers cleanly
    await user.click(screen.getByTestId("db-diag-cluster-lock-badge-retry"));
    await waitFor(() =>
      expect(screen.getByTestId("db-diag-cluster-lock-badge")).toHaveAttribute(
        "data-lock-state",
        "unlocked",
      ),
    );
  });

  it("P2 #8: enforces plan-specific [minBatchSize, maxBatchSize] on archive compile and live throttle_update in EN and ZH", async () => {
    const user = userEvent.setup();
    const cred: ScopedDBExecCredential = {
      id: 9,
      name: "shop-exec",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["throttled_archive"],
      maxDmlRowsPerChange: 50000,
      enabled: true,
    };
    mockListScopedCreds.mockResolvedValue({ items: [cred] });

    const planView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <SqlExecPlanCard
                  change={buildDraftChange({ id: 88 })}
                  plans={[]}
                  plansLoading={false}
                  canMutate
                  isAdmin={false}
                  onPlanCompiled={vi.fn()}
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
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-table-input"), {
      target: { value: "orders" },
    });
    fireEvent.change(
      screen.getByTestId("sql-exec-plan-archive-target-table-input"),
      { target: { value: "orders_archive" } },
    );
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-where-input"), {
      target: { value: "id < 100" },
    });
    // Set archive max batch = 200 while initial batch stays 500 -> rejected client-side
    fireEvent.change(
      screen.getByTestId("sql-exec-plan-archive-max-batch-input"),
      { target: { value: "200" } },
    );
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
    expect(mockCompilePlan).not.toHaveBeenCalled();
    expect(screen.getByTestId("sql-exec-plan-error")).toHaveTextContent(
      "between 50 and 200",
    );
    planView.unmount();

    // Live throttle_update capped at [50, 2000] rejects 3000 with interpolated bounds in zh-CN
    const archivePlan = buildArchivePlan();
    mockGetExecution.mockResolvedValue({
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
      progressPercent: 30,
      rowsMatched: 2000,
      rowsAffected: 2000,
      currentBatch: 4,
      throttleState: {
        batchNo: 4,
        rowsProcessed: 2000,
        batchSize: 500,
        sleepMs: 100,
        maxLagMs: 2000,
        throttled: false,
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
    } satisfies ChangeSQLExecution);

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <SqlExecLiveConsole
                change={buildDraftChange({ status: "executing" })}
                latestPlan={archivePlan}
                plans={[archivePlan]}
                canMutate
                isAdmin={false}
                onChangeMutated={vi.fn()}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const batchInput = await screen.findByTestId("sql-exec-throttle-batch-input");
    expect(batchInput).toHaveAttribute("min", "50");
    expect(batchInput).toHaveAttribute("max", "2000");
    fireEvent.change(batchInput, { target: { value: "3000" } });
    await user.click(screen.getByTestId("sql-exec-control-throttle-submit"));
    expect(mockControlExecution).not.toHaveBeenCalled();
    expect(screen.getByTestId("sql-exec-console-error")).toHaveTextContent(
      "单批 50–2000",
    );
  });

  it("P2 #9: excludes throttled_archive and ghost_orphan_cleanup from Progressive Rollouts pipeline editor", async () => {
    const user = userEvent.setup();
    const mixedCred: ScopedDBExecCredential = {
      id: 11,
      name: "mysql-mixed-cred",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["throttled_archive", "ghost_orphan_cleanup", "mysql_inplace"],
      maxDmlRowsPerChange: 10000,
      enabled: true,
    };
    const maintOnlyCred: ScopedDBExecCredential = {
      id: 12,
      name: "mysql-maint-only",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["throttled_archive"],
      maxDmlRowsPerChange: 10000,
      enabled: true,
    };
    mockListScopedCreds.mockResolvedValue({ items: [maintOnlyCred, mixedCred] });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <SqlRolloutsConsole />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("rollouts-tab-pipelines"));
    const newPipelineBtn = await screen.findByTestId(
      "rollouts-new-pipeline-button",
    );
    await user.click(newPipelineBtn);

    const dialog = await screen.findByRole("dialog");
    const targetResourceSelect = within(dialog).getByLabelText(
      /Database resource/i,
    );
    await user.selectOptions(targetResourceSelect, "102");

    // Maintenance-only cred #12 is excluded; mixed cred #11 is selected and defaults to mysql_inplace
    const credSelect = within(dialog).getByLabelText(/Execution credential/i);
    expect(credSelect).toHaveValue("11");
    expect(
      within(credSelect).queryByRole("option", { name: /mysql-maint-only/i }),
    ).toBeNull();

    const modeSelect = within(dialog).getByLabelText(/Execution mode/i);
    expect(modeSelect).toHaveValue("mysql_inplace");
    const optionValues = Array.from(modeSelect.querySelectorAll("option")).map(
      (o) => o.value,
    );
    expect(optionValues).not.toContain("throttled_archive");
    expect(optionValues).not.toContain("ghost_orphan_cleanup");
  });

  it("P2 #10: routes ?tab=maintenance&action=ghost_cleanup to gh-ost Orphan Scanner with non-destructive highlight without prefilling Archive", async () => {
    mockGetOverview.mockResolvedValue(buildOverview(102));
    mockGetMaintenanceLock.mockResolvedValue(buildLockResponse({ resourceId: 102 }));
    mockListScopedCreds.mockResolvedValue({ items: [] });
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan());

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter
              initialEntries={[
                "/databases/102/diagnostics?tab=maintenance&action=ghost_cleanup&database=shop_demo&table=orders",
              ]}
            >
              <AppNavigationProvider>
                <Routes>
                  <Route path="/databases/:id/diagnostics" element={<DatabaseDiagnosticsPage />} />
                </Routes>
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const scanner = await screen.findByTestId("db-maint-ghost-scanner");
    expect(scanner).toHaveAttribute("data-ghost-targeted", "true");
    expect(
      screen.getByTestId("db-maint-ghost-context-filter"),
    ).toHaveTextContent("shop_demo.orders");

    // Archive planner inputs are NOT polluted by ghost_cleanup params
    expect(screen.getByTestId("db-maint-archive-db-input")).toHaveValue("");
    expect(screen.getByTestId("db-maint-archive-table-input")).toHaveValue("");

    // Matching orphan row is highlighted, non-matching is not, and NO checkbox is auto-selected
    await screen.findByTestId("db-maint-ghost-table");
    expect(
      screen.getByTestId("db-maint-ghost-row-shop_demo._orders_gho"),
    ).toHaveAttribute("data-context-match", "true");
    expect(
      screen.getByTestId("db-maint-ghost-row-shop_demo._payments_gho"),
    ).toHaveAttribute("data-context-match", "false");
    expect(
      screen.getByTestId("db-maint-ghost-select-shop_demo._orders_gho"),
    ).not.toBeChecked();
    expect(
      screen.getByTestId("db-maint-ghost-create-change-btn"),
    ).toBeDisabled();
  });

  it("P2 #11: localizes all 13 SQLExecThrottleReason codes, structured 422 rejections, activity_probe_failed, and recentIntervalSec in both EN and ZH", async () => {
    const user = userEvent.setup();

    // 1. All 13 closed throttle reasons in BOTH en and zh-CN (zero raw snake_case leaks)
    for (const [locale, messages] of [
      ["en", enMessages],
      ["zh-CN", zhMessages],
    ] as const) {
      for (const reason of SQL_EXEC_THROTTLE_REASONS) {
        const view = render(
          <IntlProvider locale={locale} messages={messages}>
            <SqlExecThrottleCard
              throttleState={{
                batchNo: 1,
                rowsProcessed: 100,
                batchSize: 100,
                sleepMs: 100,
                maxLagMs: 2000,
                throttled: true,
                throttleReason: reason,
              }}
            />
          </IntlProvider>,
        );
        const text = screen.getByTestId("sql-exec-throttle-reason").textContent ?? "";
        expect(text.trim().length).toBeGreaterThan(0);
        expect(text).not.toContain(reason);
        view.unmount();
      }
    }

    // 2. Structured 422 sql_exec_plan_rejected in zh-CN & en
    const cred: ScopedDBExecCredential = {
      id: 9,
      name: "shop-exec",
      resourceId: 102,
      engine: "mysql",
      allowedDatabases: ["shop_demo"],
      allowedModes: ["throttled_archive"],
      maxDmlRowsPerChange: 50000,
      enabled: true,
    };
    mockListScopedCreds.mockResolvedValue({ items: [cred] });
    mockCompilePlan.mockRejectedValueOnce(
      new ApiError(
        422,
        "sql execution plan rejected: throttled_archive rejected (full_table_scan, triggers_present)",
        undefined,
        "sql_exec_plan_rejected",
      ),
    );

    const zh422View = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter>
              <AppNavigationProvider>
                <SqlExecPlanCard
                  change={buildDraftChange({ id: 88 })}
                  plans={[]}
                  plansLoading={false}
                  canMutate
                  isAdmin={false}
                  onPlanCompiled={vi.fn()}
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
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-table-input"), {
      target: { value: "orders" },
    });
    fireEvent.change(
      screen.getByTestId("sql-exec-plan-archive-target-table-input"),
      { target: { value: "orders_archive" } },
    );
    fireEvent.change(screen.getByTestId("sql-exec-plan-archive-where-input"), {
      target: { value: "id < 100" },
    });
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));

    const zhDetail = await screen.findByTestId("sql-exec-plan-error-detail");
    expect(zhDetail).toHaveTextContent("EXPLAIN 评估为全表扫描");
    expect(zhDetail).toHaveTextContent("源表存在数据库触发器");
    expect(zhDetail.textContent).not.toContain("throttled_archive rejected");
    expect(zhDetail.textContent).not.toContain("full_table_scan");
    zh422View.unmount();

    // 3. activity_probe_failed localized in zh-CN on gh-ost Orphan Scanner
    mockGetOverview.mockResolvedValue(buildOverview(102));
    mockGetMaintenanceLock.mockResolvedValue(buildLockResponse({ resourceId: 102 }));
    mockScanGhostOrphans.mockResolvedValue(buildGhostScan());
    const ghostZhView = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="zh-CN" messages={zhMessages}>
          <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
            <MemoryRouter initialEntries={["/databases/102/diagnostics?tab=maintenance"]}>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/databases/:id/diagnostics" element={<DatabaseDiagnosticsPage />} />
                </Routes>
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );
    const probeBadge = await screen.findByTestId(
      "db-maint-ghost-active-badge-shop_demo._payments_gho",
    );
    expect(probeBadge).toHaveTextContent("无法探测活跃会话或元数据锁状态");
    expect(probeBadge.textContent).not.toContain("activity_probe_failed");
    ghostZhView.unmount();

    // 4. recentIntervalSec localized in both EN and ZH on ChangePreflightPanel
    for (const [locale, messages, expectedLabel] of [
      ["en", enMessages, "Recent Interval (s)"],
      ["zh-CN", zhMessages, "近期采样间隔（秒）"],
    ] as const) {
      mockGetPreflight.mockResolvedValueOnce({
        changeId: 88,
        changeKey: "CHG-000088",
        verdict: "gray",
        evaluatedAt: "2026-12-25T10:00:00Z",
        totalDurationMs: 12,
        timedOut: false,
        blockCount: 0,
        warningCount: 0,
        unknownCount: 1,
        checks: [
          {
            checkKey: "write_peak",
            status: "gray",
            detailCode: "workload_telemetry_unavailable",
            durationMs: 5,
            metrics: {
              tablesEvaluated: 1,
              recentIntervalSec: 0,
            },
            href: null,
          },
        ],
        affectedOwners: [],
        restrictedImpactedCount: 0,
      });
      mockListPreflightHistory.mockResolvedValueOnce({ items: [] });

      const pfView = render(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale={locale} messages={messages}>
            <OperatorSessionProvider initialIdentity={EDITOR_OPERATOR}>
              <MemoryRouter>
                <AppNavigationProvider>
                  <ChangePreflightPanel change={buildDraftChange()} canMutate />
                </AppNavigationProvider>
              </MemoryRouter>
            </OperatorSessionProvider>
          </IntlProvider>
        </QueryClientProvider>,
      );

      const checkRow = await screen.findByTestId("preflight-check-write_peak");
      expect(checkRow).toHaveTextContent(expectedLabel);
      expect(checkRow.textContent).not.toContain("recentIntervalSec");
      pfView.unmount();
    }
  });
});
