import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const createChangeMock = vi.hoisted(() => vi.fn());
const compilePlanMock = vi.hoisted(() => vi.fn());
const listScopedCredsMock = vi.hoisted(() => vi.fn());
const listAdminCredsMock = vi.hoisted(() => vi.fn());
const listPrechecksMock = vi.hoisted(() => vi.fn());
const browseCatalogMock = vi.hoisted(() => vi.fn());
const bulkUpsertDisclosureMock = vi.hoisted(() => vi.fn());
const getKmsStatusMock = vi.hoisted(() => vi.fn());
const getSlowTopMock = vi.hoisted(() => vi.fn());
const getSlowTrendsMock = vi.hoisted(() => vi.fn());
const createIndexDraftMock = vi.hoisted(() => vi.fn());
const getDiagHistoryMock = vi.hoisted(() => vi.fn());
const approveExportMock = vi.hoisted(() => vi.fn());

const roleState = vi.hoisted(() => ({ isAdmin: true as boolean | null }));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@/services/changes", () => ({
  createChange: (...args: unknown[]) => createChangeMock(...args),
  updateChange: vi.fn(),
  listChanges: vi.fn().mockResolvedValue({ items: [], pageInfo: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false } }),
}));

vi.mock("@/services/resources", () => ({
  listResources: vi.fn().mockResolvedValue({
    items: [
      { id: 101, name: "orders-mysql-01", displayName: "Orders MySQL Primary", resourceType: "database_instance", resourceSubtype: "mysql", environmentId: 1 },
      { id: 201, name: "checkout-api", displayName: "Checkout API", resourceType: "service", resourceSubtype: "api", environmentId: 1 },
    ],
    pageInfo: { page: 1, pageSize: 50, totalItems: 2, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
  }),
  listAllResources: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    { id: 1, name: "Production", slug: "prod", description: "", createdAt: "" },
  ]),
}));

vi.mock("@/services/teams", () => ({
  listTeams: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/services/sql-execution", async () => {
  const actual = await vi.importActual<typeof import("@/services/sql-execution")>(
    "@/services/sql-execution",
  );
  return {
    ...actual,
    listScopedDBExecutionCredentials: (...args: unknown[]) =>
      listScopedCredsMock(...args),
    listDBExecutionCredentials: (...args: unknown[]) =>
      listAdminCredsMock(...args),
    compileChangeSQLExecutionPlan: (...args: unknown[]) =>
      compilePlanMock(...args),
  };
});

vi.mock("@/services/change-sql-prechecks", () => ({
  listChangeSqlPrechecks: (...args: unknown[]) => listPrechecksMock(...args),
}));

vi.mock("@/services/query-disclosure", () => ({
  browseDisclosureCatalog: (...args: unknown[]) => browseCatalogMock(...args),
  bulkUpsertDisclosurePolicies: (...args: unknown[]) =>
    bulkUpsertDisclosureMock(...args),
}));

vi.mock("@/services/kms-security", () => ({
  getKmsStatus: (...args: unknown[]) => getKmsStatusMock(...args),
  runKmsSelfTest: vi.fn(),
  rewrapAllVaultSecrets: vi.fn(),
}));

vi.mock("@/services/db-slow-queries", async () => {
  const actual = await vi.importActual<typeof import("@/services/db-slow-queries")>(
    "@/services/db-slow-queries",
  );
  return {
    ...actual,
    getDatabaseSlowQueriesTop: (...args: unknown[]) => getSlowTopMock(...args),
    getDatabaseSlowQueriesTrends: (...args: unknown[]) =>
      getSlowTrendsMock(...args),
    createDatabaseSlowQueryIndexDraft: (...args: unknown[]) =>
      createIndexDraftMock(...args),
  };
});

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<typeof import("@/services/db-diagnostics")>(
    "@/services/db-diagnostics",
  );
  return {
    ...actual,
    getDatabaseDiagnosticsHistory: (...args: unknown[]) =>
      getDiagHistoryMock(...args),
  };
});

vi.mock("@/services/query-schema", () => ({
  getObjectDetails: vi.fn().mockRejectedValue(new Error("no query cred")),
  getSchemaDatabases: vi.fn().mockResolvedValue({ items: [] }),
  getSchemaSchemas: vi.fn().mockResolvedValue({ items: [] }),
  getSchemaObjects: vi.fn().mockResolvedValue({ items: [], pageInfo: { hasNextPage: false } }),
}));

vi.mock("@/services/data-exports", () => ({
  approveDataExport: (...args: unknown[]) => approveExportMock(...args),
  cancelDataExport: vi.fn(),
  downloadDataExport: vi.fn(),
  rejectDataExport: vi.fn(),
  revokeDataExport: vi.fn(),
}));

import { Sidebar } from "@/components/app-shell/sidebar";
import { AuditTable } from "@/components/audits/audit-table";
import { ChangeApproveControls } from "@/components/changes/change-approve-controls";
import { ChangeFormDialog } from "@/components/changes/change-form-dialog";
import { SqlExecPlanCard } from "@/components/changes/sql-execution/sql-exec-plan-card";
import { DBDiagFlavorBadge } from "@/components/db-diagnostics/db-diag-badges";
import { DBDiagHistoryTab } from "@/components/db-diagnostics/db-diag-history-tab";
import { DBDiagSlowQueriesTab } from "@/components/db-diagnostics/db-diag-slow-queries-tab";
import { OverviewContent } from "@/components/overview/overview-content";
import { EnvironmentProvider } from "@/components/providers/environment-provider";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { DataExportDetailDrawer } from "@/components/query/data-exports/data-export-detail-drawer";
import { ExecuteErrorPanel } from "@/components/query/worksheet-panels/worksheet-feedback-panels";
import { QueryDisclosureCatalog } from "@/components/settings/query-disclosure-catalog";
import { SecurityKmsPanel } from "@/components/settings/security-kms-panel";
import { formatLabel } from "@/lib/format";
import {
  ENVIRONMENT_STORAGE_KEY,
  persistEnvironmentId,
  readStoredEnvironmentId,
} from "@/lib/preferences";
import {
  consumeQueryWorkbenchHandoff,
  saveQueryWorkbenchHandoff,
} from "@/lib/query-workbench-handoff";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import { QueryExecuteError } from "@/services/query-executions";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { ChangeRequest } from "@/types/change";
import type { DataExportTicket } from "@/types/data-export";
import type { DBDiagOverviewResponse } from "@/types/db-diagnostics";
import type { ResourceListViewModel } from "@/types/view-models";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function makeChange(overrides: Partial<ChangeRequest> = {}): ChangeRequest {
  return {
    id: 88,
    changeKey: "CHG-2026-0088",
    title: "Update billing status",
    description: "Safe batched DML",
    changeType: "database_dml",
    executionKind: "managed_sql",
    riskLevel: "medium",
    status: "pending_approval",
    resourceId: 101,
    scopeEnvironmentId: 1,
    scopeOwnerId: null,
    owningTeamId: null,
    plannedStartAt: null,
    plannedEndAt: null,
    rollbackPlan: null,
    specSha256: "a".repeat(64),
    approvedSqlPrecheckId: null,
    approvedSqlExecutionPlanId: null,
    latestSqlPrecheck: null,
    requesterUserId: 10,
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
    createdAt: "2026-12-16T08:00:00Z",
    updatedAt: "2026-12-16T08:00:00Z",
    environmentName: "Production",
    environmentTier: "production",
    owningTeamName: null,
    requesterEmail: "dev@example.com",
    requesterDisplayName: "Alice Dev",
    resourceName: "orders-mysql-01",
    resourceDisplayName: "Orders MySQL Primary",
    ...overrides,
  };
}

function makeOverview(
  overrides: Partial<DBDiagOverviewResponse> = {},
): DBDiagOverviewResponse {
  return {
    resourceId: 42,
    resourceName: "orders-mysql-01",
    targetGeneration: 1,
    engine: "mysql",
    serverFlavor: "mysql",
    serverVersion: "8.0.40",
    capturedAt: "2026-12-16T10:00:00Z",
    status: "healthy",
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
      globalKill: false,
    },
    locks: {
      status: "available",
      activeSessions: 2,
      blockedSessions: 0,
      rootBlockerCount: 0,
      maxTrxAgeSec: 1,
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
      observationMode: "cumulative_delta",
      totalCount: 0,
      delta: 0,
      observedEvents: [],
    },
    slowDigests: {
      status: "available",
      items: [],
    },
    ...overrides,
  };
}

describe("v1.12.1 UX & Dogfood Polish Regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roleState.isAdmin = true;
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("auto-selects managed_sql for database_dml and sends executionKind on POST /changes", async () => {
    const user = userEvent.setup();
    createChangeMock.mockResolvedValueOnce(makeChange());

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeFormDialog
            open
            editing={null}
            onOpenChange={vi.fn()}
            environments={[
              {
                id: 1,
                name: "Production",
                slug: "prod",
                description: "",
                createdAt: "",
              },
            ]}
            resources={[]}
            teams={[]}
            onSaved={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.type(screen.getByTestId("change-title-input"), "Backfill orders");
    await user.selectOptions(
      screen.getByTestId("change-type-select"),
      "database_dml",
    );
    expect(screen.getByTestId("change-execution-kind-select")).toHaveValue(
      "managed_sql",
    );
    await user.type(
      screen.getByTestId("change-description-input"),
      "Safe batched update",
    );

    await user.click(screen.getByTestId("change-form-submit"));
    await waitFor(() => {
      expect(createChangeMock).toHaveBeenCalledWith(
        expect.objectContaining({
          changeType: "database_dml",
          executionKind: "managed_sql",
        }),
      );
    });
  });

  it("hides Approve/Reject buttons on email-matched requester self-SoD and exposes copy link", () => {
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <ChangeApproveControls
          change={makeChange({ requesterUserId: 999, requesterEmail: "dev@example.com" })}
          isAdmin={true}
          currentUserId={undefined}
          currentUserEmail="DEV@example.com"
          busyAction={null}
          onApprove={vi.fn()}
          onReject={vi.fn()}
        />
      </IntlProvider>,
    );

    expect(
      screen.getByTestId("change-approval-readonly-notice"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("change-copy-approval-link"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    expect(screen.queryByTestId("change-action-reject")).toBeNull();
  });

  it("surfaces real 422 compiler rejection message in SqlExecPlanCard", async () => {
    const user = userEvent.setup();
    listPrechecksMock.mockResolvedValueOnce({
      items: [
        {
          id: 50,
          changeRequestId: 88,
          changeSpecSha256: "a".repeat(64),
          engine: "mysql",
          targetResourceId: 101,
          targetEnvironmentTier: "production",
          databaseName: "orders",
          schemaName: "",
          sqlText: "DELETE FROM orders;",
          sqlSha256: "b".repeat(64),
          statementCount: 1,
          riskLevel: "high",
          hasCriticalFindings: false,
          findingsTruncated: false,
          findings: [],
          liveCheckStatus: "not_requested",
          impact: null,
          createdByUserId: 10,
          createdAt: "2026-12-16T08:00:00Z",
        },
      ],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    listScopedCredsMock.mockResolvedValueOnce({
      items: [
        {
          id: 7,
          name: "orders-dml-writer",
          resourceId: 101,
          resourceName: "orders-mysql-01",
          engine: "mysql",
          allowedDatabases: ["orders"],
          allowedModes: ["dml_single_tx"],
          maxDmlRowsPerChange: 500,
          enabled: true,
        },
      ],
    });
    compilePlanMock.mockRejectedValueOnce(
      new ApiError(
        422,
        "DELETE statement requires an explicit WHERE clause",
        { sql: "missing_where_clause" },
        "sql_exec_plan_rejected",
      ),
    );

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecPlanCard
            change={makeChange({
              status: "draft",
              latestSqlPrecheck: {
                id: 50,
                engine: "mysql",
                sqlSha256: "b".repeat(64),
                statementCount: 1,
                riskLevel: "high",
                hasCriticalFindings: false,
                findingCount: 0,
                liveCheckStatus: "not_requested",
                targetResourceId: 101,
                createdByUserId: 10,
                createdAt: "2026-12-16T08:00:00Z",
              },
            })}
            plans={[]}
            plansLoading={false}
            canMutate={true}
            isAdmin={false}
            onPlanCompiled={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sql-exec-plan-credential-select")).toHaveValue("7");
      expect(screen.getByTestId("sql-exec-plan-database-input")).toHaveValue("orders");
    });
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));

    expect(
      await screen.findByTestId("sql-exec-plan-error-detail"),
    ).toHaveTextContent("DELETE statement requires an explicit WHERE clause");
  });

  it("clears both localStorage and cookie when Environment is reset to All and renders actorEmail + System Worker in AuditTable", () => {
    persistEnvironmentId(1);
    expect(readStoredEnvironmentId()).toBe(1);
    expect(document.cookie).toContain(`${ENVIRONMENT_STORAGE_KEY}=1`);

    persistEnvironmentId(null);
    expect(readStoredEnvironmentId()).toBeNull();
    expect(document.cookie).not.toContain(`${ENVIRONMENT_STORAGE_KEY}=1`);

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="zh-CN" messages={zhMessages}>
              <AuditTable
              pageInfo={{
                page: 1,
                pageSize: 10,
                totalItems: 2,
                totalPages: 1,
                hasNextPage: false,
                hasPreviousPage: false,
              }}
              events={[
                {
                  id: 1,
                  actorUserId: 5,
                  actorLabel: "Alice",
                  actorEmail: "alice@example.com",
                  targetResourceId: 10,
                  targetResourceName: "orders-db",
                  environmentLabel: "Production",
                  eventType: "data_export.approved",
                  result: "success",
                  createdAt: "2026-12-16T10:00:00Z",
                },
                {
                  id: 2,
                  actorUserId: null,
                  actorLabel: "—",
                  actorEmail: null,
                  targetResourceId: 10,
                  targetResourceName: "orders-db",
                  environmentLabel: "Production",
                  eventType: "schedule.triggered",
                  result: "success",
                  createdAt: "2026-12-16T10:05:00Z",
                },
              ]}
            />
          </IntlProvider>
        </AppNavigationProvider>
      </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("系统任务")).toBeInTheDocument();
    expect(screen.getByText("批准数据导出申请")).toBeInTheDocument();
  });

  it("renders safe localized unknown column details & disclosure-blocked column badges without leaking arbitrary messages", () => {
    const { rerender } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <ExecuteErrorPanel
                error={
                  new QueryExecuteError(
                    400,
                    "validation_failed",
                    'unknown column "nonexistent_col"',
                  )
                }
                targetId={101}
                targetEngine="postgresql"
                isSqlInsertTarget={true}
                database="orders"
                schema="public"
                onRetry={vi.fn()}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("query-error-detail")).toHaveTextContent(
      /nonexistent_col/,
    );

    rerender(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <ExecuteErrorPanel
                error={
                  new QueryExecuteError(
                    403,
                    "query_result_disclosure_blocked",
                    "INTERNAL_RAW_SHOULD_STAY_HIDDEN",
                    { "customers.id_card_no": "missing_policy" },
                  )
                }
                targetId={101}
                targetEngine="mysql"
                isSqlInsertTarget={true}
                database="orders"
                schema={null}
                onRetry={vi.fn()}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      screen.getByTestId("query-error-blocked-col-customers.id_card_no"),
    ).toHaveTextContent("customers.id_card_no");
    expect(
      screen.getByTestId("query-error-blocked-col-customers.id_card_no"),
    ).toHaveTextContent("Missing policy");
    expect(screen.queryByText(/INTERNAL_RAW_SHOULD_STAY_HIDDEN/)).toBeNull();
  });

  it("round-trips one-shot query workbench handoff via sessionStorage", () => {
    saveQueryWorkbenchHandoff({
      targetId: 42,
      database: "orders",
      sql: "SELECT id FROM orders WHERE status = ?",
    });
    const first = consumeQueryWorkbenchHandoff(42);
    expect(first).toEqual(
      expect.objectContaining({
        targetId: 42,
        database: "orders",
        sql: "SELECT id FROM orders WHERE status = ?",
      }),
    );
    expect(consumeQueryWorkbenchHandoff(42)).toBeNull();
  });

  it("shows AI Query Tokens in Sidebar for non-admins and uses English comma in OverviewContent", () => {
    roleState.isAdmin = false;
    const unhealthyResource: ResourceListViewModel = {
      id: 7,
      name: "orders-db",
      displayName: "Orders DB",
      resourceType: "database_instance",
      resourceSubtype: "mysql",
      environmentId: 1,
      environmentName: "Production",
      ownerId: 1,
      ownerName: "DBA",
      healthStatus: "critical",
      lifecycleStatus: "degraded",
      source: "manual",
      labels: {},
      createdAt: "2026-12-16T09:00:00Z",
      updatedAt: "2026-12-16T10:00:00Z",
      archivedAt: null,
      archivedBy: null,
      archiveReason: null,
      isArchived: false,
    };

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <EnvironmentProvider>
                <Sidebar pathname="/overview" />
                <OverviewContent
                  resources={[unhealthyResource]}
                  attentionResources={[unhealthyResource]}
                />
              </EnvironmentProvider>
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      screen.getByRole("link", { name: "AI Query Tokens" }),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("overview-developer-quick-access"),
    ).toBeInTheDocument();
    // Must never contain Chinese comma in English mode
    const attentionRow = screen.getByRole("link", { name: "Orders DB" }).closest("tr")!;
    expect(attentionRow.textContent).not.toContain("，");
  });

  it("applies PII bulk preset and submits PUT /query-disclosure-policies/bulk", async () => {
    const user = userEvent.setup();
    const target = buildQueryTarget({
      resourceId: 41,
      connectionContext: { engine: "mysql", environment: "Development" },
      readiness: "ready",
    });
    browseCatalogMock
      .mockResolvedValueOnce({
        targetId: 41,
        engine: "mysql",
        database: "shop",
        truncated: false,
        tables: [{ name: "customers" }],
      })
      .mockResolvedValueOnce({
        targetId: 41,
        engine: "mysql",
        database: "shop",
        truncated: false,
        tables: [
          {
            name: "customers",
            columns: [
              { name: "order_id", dataType: "bigint", nullable: false },
              { name: "id_card_no", dataType: "varchar(32)", nullable: true },
            ],
          },
        ],
      });
    bulkUpsertDisclosureMock.mockResolvedValueOnce({
      targetResourceId: 41,
      databaseName: "shop",
      upserted: 2,
      deleted: 0,
      total: 2,
    });
    const onBulkSaved = vi.fn();

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryDisclosureCatalog
          target={target}
          initiallyOpen
          policies={[]}
          onSelect={vi.fn()}
          onBulkSaved={onBulkSaved}
        />
      </IntlProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "customers" }));
    await user.click(
      await screen.findByTestId("disclosure-bulk-preset-pii"),
    );
    expect(screen.getByTestId("disclosure-bulk-mode-order_id")).toHaveValue(
      "raw_copy_allowed",
    );
    expect(screen.getByTestId("disclosure-bulk-mode-id_card_no")).toHaveValue(
      "masked_no_copy",
    );

    await user.click(screen.getByTestId("disclosure-bulk-save-button"));
    await waitFor(() => {
      expect(bulkUpsertDisclosureMock).toHaveBeenCalledWith({
        targetResourceId: 41,
        databaseName: "shop",
        items: expect.arrayContaining([
          { objectName: "customers", columnName: "order_id", mode: "raw_copy_allowed" },
          { objectName: "customers", columnName: "id_card_no", mode: "masked_no_copy" },
        ]),
      });
    });
    expect(onBulkSaved).toHaveBeenCalledTimes(1);
  });

  it("renders dynamic 10-table Vault inventory labels in SecurityKmsPanel", async () => {
    getKmsStatusMock.mockResolvedValueOnce({
      provider: "env",
      activeEnvelopeVersion: "ev1",
      primaryKeyId: "primary-v1",
      derivedFallback: false,
      localLegacyKeyCount: 0,
      unwrapCacheTtlSeconds: 60,
      healthy: true,
      healthLatencyMs: 2,
      healthMessage: "ok",
      checkedAt: "2026-12-16T10:00:00Z",
      totalSecrets: 10,
      totalLegacySecrets: 0,
      tables: [
        "query_credential_secrets",
        "governance_webhooks",
        "user_mfa_totp",
        "alert_integrations",
        "runbook_targets",
        "im_callback_configs",
        "ci_integrations",
        "db_diagnostic_credentials",
        "db_execution_credentials",
        "gitops_sql_integrations",
      ].map((table) => ({ table, totalCount: 1, primaryCount: 1, legacyCount: 0 })),
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <OperatorSessionProvider
          initialIdentity={{ userId: 1, role: "admin", email: "admin@example.com" }}
          initialSecurityPolicy={{
            requireMfaForAdmins: false,
            requireMfaForProductionAccess: false,
            requireMfaForAllUsers: false,
            appliesToLocalPasswordLogins: false,
            mfaEnrolled: true,
            mfaRequiredForActor: false,
            productionAccessRequiresMfa: false,
          }}
        >
          <IntlProvider locale="en" messages={enMessages}>
            <SecurityKmsPanel />
          </IntlProvider>
        </OperatorSessionProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("kms-table-row-db_execution_credentials"),
    ).toHaveTextContent("SQL execution credentials");
    expect(screen.getByText(/10-Table Vault Hygiene/i)).toBeInTheDocument();
    expect(
      screen.getByTestId("kms-table-row-gitops_sql_integrations"),
    ).toHaveTextContent("GitOps SQL webhook secrets");
  });

  it("deduplicates PG flavor badge, canonicalizes engine labels, hides PG history column on MySQL, and gates slow-query index drafts", async () => {
    expect(formatLabel("mysql")).toBe("MySQL");
    expect(formatLabel("clickhouse")).toBe("ClickHouse");
    expect(formatLabel("tidb")).toBe("TiDB");
    expect(formatLabel("proxysql")).toBe("ProxySQL");
    expect(formatLabel("mongodb")).toBe("MongoDB");

    getDiagHistoryMock.mockResolvedValueOnce({
      targetGeneration: 1,
      items: [
        {
          id: 1,
          capturedAt: "2026-12-16T10:00:00Z",
          status: "healthy",
          activeSessions: 3,
          blockedSessions: 0,
          maxLockWaitMs: 0,
          maxTrxAgeSec: 1,
          replicationLagMs: 0,
          deadlockDelta: 0,
          pgXidFreezeRatioPct: null,
          pgInactiveSlotCount: null,
        },
      ],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });

    getSlowTopMock.mockResolvedValue({
      resourceId: 55,
      resourceName: "pg-main",
      targetGeneration: 1,
      engine: "postgresql",
      serverFlavor: "postgresql",
      serverVersion: "PostgreSQL 16.16",
      capturedAt: "2026-12-16T10:00:00Z",
      detailRedactedByScope: false,
      capabilityStatus: "disabled",
      sortBy: "total_latency",
      schemaFilter: "",
      limit: 20,
      totalLatencyMs: 0,
      totalExecutions: 0,
      fullScanDigests: 0,
      items: [
        {
          schemaName: "mysql",
          digest: "sys-show-001",
          digestText: "SHOW GLOBAL STATUS",
          textUnavailable: false,
          countStar: 100,
          totalLatencyMs: 10,
          avgLatencyMs: 0.1,
          maxLatencyMs: 1,
          rowsExamined: 0,
          rowsSent: 10,
          createdTmpDiskTables: 0,
          fullScanCount: 0,
          latencySharePct: 100,
          riskTags: [],
          counterResetDetected: false,
        },
      ],
      snapshotPersisted: false,
    });
    getSlowTrendsMock.mockResolvedValue({
      resourceId: 55,
      targetGeneration: 1,
      engine: "postgresql",
      hours: 24,
      digestFilter: "",
      schemaFilter: "",
      detailRedactedByScope: false,
      points: [],
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <DBDiagFlavorBadge
                flavor="postgresql"
                version="PostgreSQL 16.16 on x86_64"
                engine="postgresql"
                testId="flavor-dedup"
              />
              <DBDiagHistoryTab resourceId={42} engine="mysql" />
              <DBDiagSlowQueriesTab
                resourceId={55}
                overview={makeOverview({
                  resourceId: 55,
                  resourceName: "pg-main",
                  engine: "postgresql",
                  slowDigests: { status: "disabled", items: [] },
                })}
                canDraftIndex={true}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("flavor-dedup")).toHaveTextContent(
      /^PostgreSQL 16\.16 on x86_64$/,
    );

    const historyTable = await screen.findByTestId("db-diag-history-table");
    expect(within(historyTable).queryByText(/PG XID/i)).toBeNull();

    // PG disabled slow queries renders setup guide & SHOW query hides Draft Index button
    expect(
      await screen.findByTestId("slow-queries-pg-setup-guide"),
    ).toHaveTextContent("pg_stat_statements");
    expect(
      screen.queryByTestId("slow-query-draft-index-btn-sys-show-001"),
    ).toBeNull();

    // Include system toggle triggers includeSystem: true
    fireEvent.click(screen.getByTestId("slow-queries-include-system"));
    await waitFor(() => {
      expect(getSlowTopMock).toHaveBeenCalledWith(
        55,
        expect.objectContaining({ includeSystem: true }),
        expect.anything(),
      );
    });
  });

  it("clears stale green approval banner in DataExportDetailDrawer once polled ticket becomes ready", async () => {
    const user = userEvent.setup();
    const baseTicket: DataExportTicket = {
      id: 91,
      targetResourceId: 101,
      targetDisplayName: "prod-mysql-01",
      targetEnvironment: "production",
      targetTier: "production",
      engine: "mysql",
      databaseName: "orders",
      statement: "SELECT id FROM orders",
      statementSha256: "a".repeat(64),
      statementPreview: "SELECT id FROM orders",
      specSha256: "b".repeat(64),
      format: "csv",
      maxRows: 1000,
      maskingMode: "redact_masked",
      ttlHours: 24,
      maxDownloads: 1,
      reason: "Finance audit",
      status: "pending_approval",
      projectedColumns: ["id"],
      maskedColumns: [],
      requesterUserId: 7,
      requesterEmail: "alice@example.com",
      rowCount: 0,
      truncated: false,
      artifactBytes: 0,
      downloadCount: 0,
      canApprove: true,
      canCancel: false,
      canRevoke: false,
      canDownload: false,
      requiresStepUpTotp: false,
      version: 1,
      createdAt: "2026-12-16T10:00:00Z",
      updatedAt: "2026-12-16T10:00:00Z",
    };
    const approvedTicket: DataExportTicket = {
      ...baseTicket,
      status: "approved",
      canApprove: false,
      version: 2,
    };
    const readyTicket: DataExportTicket = {
      ...approvedTicket,
      status: "ready",
      canDownload: true,
      version: 3,
    };
    approveExportMock.mockResolvedValueOnce(approvedTicket);

    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <DataExportDetailDrawer
          open
          ticket={baseTicket}
          detailReady
          loading={false}
          loadError={null}
          isAdmin={true}
          onOpenChange={vi.fn()}
          onRefresh={vi.fn()}
          onMutated={vi.fn()}
        />
      </IntlProvider>,
    );

    await user.click(screen.getByTestId("approve-data-export"));
    expect(
      await screen.findByTestId("detail-export-feedback"),
    ).toBeInTheDocument();

    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <DataExportDetailDrawer
          open
          ticket={approvedTicket}
          detailReady
          loading={false}
          loadError={null}
          isAdmin={true}
          onOpenChange={vi.fn()}
          onRefresh={vi.fn()}
          onMutated={vi.fn()}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("detail-export-feedback")).toBeInTheDocument();

    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <DataExportDetailDrawer
          open
          ticket={readyTicket}
          detailReady
          loading={false}
          loadError={null}
          isAdmin={true}
          onOpenChange={vi.fn()}
          onRefresh={vi.fn()}
          onMutated={vi.fn()}
        />
      </IntlProvider>,
    );
    await waitFor(() => {
      expect(screen.queryByTestId("detail-export-feedback")).toBeNull();
    });
  });
});
