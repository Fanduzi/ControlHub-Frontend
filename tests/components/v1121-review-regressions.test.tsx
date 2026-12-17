import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const patchChangeMock = vi.hoisted(() => vi.fn());
const createChangeMock = vi.hoisted(() => vi.fn());
const listResourcesMock = vi.hoisted(() => vi.fn());
const listAllResourcesMock = vi.hoisted(() => vi.fn());
const listScopedCredsMock = vi.hoisted(() => vi.fn());
const listAdminCredsMock = vi.hoisted(() => vi.fn());
const listPrechecksMock = vi.hoisted(() => vi.fn());
const browseCatalogMock = vi.hoisted(() => vi.fn());
const bulkUpsertDisclosureMock = vi.hoisted(() => vi.fn());
const listDisclosurePoliciesMock = vi.hoisted(() => vi.fn());
const getQueryTargetsMock = vi.hoisted(() => vi.fn());
const getObjectDetailsMock = vi.hoisted(() => vi.fn());
const getSchemaDatabasesMock = vi.hoisted(() => vi.fn());
const getSchemaSchemasMock = vi.hoisted(() => vi.fn());
const getSchemaObjectsMock = vi.hoisted(() => vi.fn());
const listDiagTargetsMock = vi.hoisted(() => vi.fn());
const getQueryWorkspaceMock = vi.hoisted(() => vi.fn());
const putQueryWorkspaceMock = vi.hoisted(() => vi.fn());
const listQueryExecutionsMock = vi.hoisted(() => vi.fn());
const copyToClipboardMock = vi.hoisted(() => vi.fn());
const apiClientMock = vi.hoisted(() => vi.fn());

const roleState = vi.hoisted(() => ({ isAdmin: true as boolean | null }));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: (...args: unknown[]) => copyToClipboardMock(...args),
}));

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/services/api-client")>(
    "@/services/api-client",
  );
  return {
    ...actual,
    apiClient: (...args: unknown[]) => apiClientMock(...args),
  };
});

vi.mock("@/services/changes", () => ({
  createChange: (...args: unknown[]) => createChangeMock(...args),
  patchChange: (...args: unknown[]) => patchChangeMock(...args),
}));

vi.mock("@/services/resources", () => ({
  getResourceById: vi.fn().mockResolvedValue(null),
  listResources: (...args: unknown[]) => listResourcesMock(...args),
  listAllResources: (...args: unknown[]) => listAllResourcesMock(...args),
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
  };
});

vi.mock("@/services/change-sql-prechecks", () => ({
  listChangeSqlPrechecks: (...args: unknown[]) => listPrechecksMock(...args),
}));

vi.mock("@/services/query-disclosure", () => ({
  browseDisclosureCatalog: (...args: unknown[]) => browseCatalogMock(...args),
  bulkUpsertDisclosurePolicies: (...args: unknown[]) =>
    bulkUpsertDisclosureMock(...args),
  listDisclosurePolicies: (...args: unknown[]) =>
    listDisclosurePoliciesMock(...args),
  createDisclosurePolicy: vi.fn(),
  updateDisclosurePolicy: vi.fn(),
  deleteDisclosurePolicy: vi.fn(),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

vi.mock("@/services/query-schema", () => ({
  getObjectDetails: (...args: unknown[]) => getObjectDetailsMock(...args),
  getSchemaDatabases: (...args: unknown[]) => getSchemaDatabasesMock(...args),
  getSchemaSchemas: (...args: unknown[]) => getSchemaSchemasMock(...args),
  getSchemaObjects: (...args: unknown[]) => getSchemaObjectsMock(...args),
}));

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<typeof import("@/services/db-diagnostics")>(
    "@/services/db-diagnostics",
  );
  return {
    ...actual,
    listDBDiagnosticTargets: (...args: unknown[]) =>
      listDiagTargetsMock(...args),
  };
});

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: (...args: unknown[]) => getQueryWorkspaceMock(...args),
  putQueryWorkspace: (...args: unknown[]) => putQueryWorkspaceMock(...args),
}));

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/query-executions")
  >("@/services/query-executions");
  return {
    ...actual,
    listQueryExecutions: (...args: unknown[]) =>
      listQueryExecutionsMock(...args),
  };
});

vi.mock("@/services/query-saved-statements", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/query-saved-statements")
  >("@/services/query-saved-statements");
  return {
    ...actual,
    listSavedStatements: vi.fn().mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 50,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    }),
  };
});

vi.mock("@/services/db-slow-queries", () => ({
  createDatabaseSlowQueryIndexDraft: vi.fn(),
}));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (next: string) => void;
  }) => (
    <textarea
      data-testid="mock-sql-editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { AuditTable } from "@/components/audits/audit-table";
import { ChangeApproveControls } from "@/components/changes/change-approve-controls";
import { localDateTimeInputToIso } from "@/components/changes/change-badges";
import { ChangeFormDialog } from "@/components/changes/change-form-dialog";
import { SqlExecPlanCard } from "@/components/changes/sql-execution/sql-exec-plan-card";
import { DBDiagIndexDraftDialog } from "@/components/db-diagnostics/db-diag-index-draft-dialog";
import { DBDiagLocksPanel } from "@/components/db-diagnostics/db-diag-locks-panel";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import {
  PendingApprovalsProvider,
  usePendingApprovals,
} from "@/components/providers/pending-approvals-provider";
import { QueryWorkbench } from "@/components/query/query-workbench";
import { ExecuteErrorPanel } from "@/components/query/worksheet-panels/worksheet-feedback-panels";
import { DBOnboardingHubDrawer } from "@/components/settings/db-onboarding-hub";
import { QueryDisclosureCatalog } from "@/components/settings/query-disclosure-catalog";
import { QueryDisclosureSettings } from "@/components/settings/query-disclosure-settings";
import {
  peekQueryWorkbenchHandoff,
  saveQueryWorkbenchHandoff,
} from "@/lib/query-workbench-handoff";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import { QueryExecuteError } from "@/services/query-executions";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { ChangeRequest } from "@/types/change";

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
    plannedStartAt: "2026-11-01T05:30:00.000Z",
    plannedEndAt: "2026-11-01T07:30:00.000Z",
    rollbackPlan: "revert",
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

function emptyPageInfo(totalItems = 0) {
  return {
    page: 1,
    pageSize: 50,
    totalItems,
    totalPages: totalItems > 0 ? 1 : 0,
    hasNextPage: false,
    hasPreviousPage: false,
  };
}

function buildPgWorkbenchTarget(
  databases: Array<{ database: string; defaultSchema?: string; enabled?: boolean }>,
  resourceId = 40,
) {
  return buildQueryTarget({
    resourceId,
    resourceName: "orders-pg-01",
    displayName: "Orders PostgreSQL",
    readiness: "ready",
    connectionContext: { engine: "postgresql", environment: "Development" },
    connections: databases.map((d) => ({
      database: d.database,
      defaultSchema: d.defaultSchema ?? "public",
      enabled: d.enabled ?? true,
      environmentPolicy: "non_prod_only" as const,
      runtime: "secret_resolved" as const,
    })),
    availableActions: {
      run: true,
      explain: true,
      clickHousePreview: false,
      requestAccess: false,
    },
  });
}

describe("v1.12.1 Review Regressions (P1 #1-#4 & P2 #5-#19)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roleState.isAdmin = true;
    window.localStorage.clear();
    window.sessionStorage.clear();
    listQueryExecutionsMock.mockResolvedValue({
      items: [],
      pageInfo: emptyPageInfo(0),
    });
    getSchemaDatabasesMock.mockResolvedValue({
      targetResourceId: 42,
      defaultDatabase: "orders",
      items: [{ name: "orders", isDefault: true }],
      pageInfo: emptyPageInfo(1),
    });
    getSchemaSchemasMock.mockResolvedValue({
      targetResourceId: 40,
      database: "orders",
      items: [{ name: "public" }, { name: "ops" }],
      pageInfo: emptyPageInfo(2),
    });
    getSchemaObjectsMock.mockResolvedValue({
      targetResourceId: 40,
      database: "orders",
      items: [],
      pageInfo: emptyPageInfo(0),
    });
    putQueryWorkspaceMock.mockResolvedValue({
      version: 2,
      updatedAt: "2026-12-16T10:00:00Z",
      worksheets: [],
    });
  });

  it("[P1 #1] PII bulk preset never loosens existing masked_no_copy restrictions and detects backend sensitive tokens & comments", async () => {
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
              { name: "passphrase", dataType: "varchar(128)", nullable: true },
              { name: "custom_restricted_code", dataType: "varchar(64)", nullable: true },
              { name: "memo", dataType: "varchar(255)", nullable: true, comment: "客户身份证号" },
            ],
          },
        ],
      });
    bulkUpsertDisclosureMock.mockResolvedValueOnce({
      targetResourceId: 41,
      databaseName: "shop",
      upserted: 4,
      deleted: 0,
      total: 4,
    });

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryDisclosureCatalog
          target={target}
          initiallyOpen
          policies={[
            {
              id: 1,
              targetResourceId: 41,
              databaseName: "shop",
              objectName: "customers",
              columnName: "passphrase",
              mode: "masked_no_copy",
              createdAt: "2026-12-16T08:00:00Z",
              updatedAt: "2026-12-16T08:00:00Z",
            },
            {
              id: 2,
              targetResourceId: 41,
              databaseName: "shop",
              objectName: "customers",
              columnName: "custom_restricted_code",
              mode: "masked_no_copy",
              createdAt: "2026-12-16T08:00:00Z",
              updatedAt: "2026-12-16T08:00:00Z",
            },
          ]}
          onSelect={vi.fn()}
        />
      </IntlProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "customers" }));
    await user.click(await screen.findByTestId("disclosure-bulk-preset-pii"));

    expect(screen.getByTestId("disclosure-bulk-mode-order_id")).toHaveValue("raw_copy_allowed");
    expect(screen.getByTestId("disclosure-bulk-mode-passphrase")).toHaveValue("masked_no_copy");
    expect(screen.getByTestId("disclosure-bulk-mode-custom_restricted_code")).toHaveValue("masked_no_copy");
    expect(screen.getByTestId("disclosure-bulk-mode-memo")).toHaveValue("masked_no_copy");

    await user.click(screen.getByTestId("disclosure-bulk-save-button"));
    await waitFor(() => {
      expect(bulkUpsertDisclosureMock).toHaveBeenCalledWith({
        targetResourceId: 41,
        databaseName: "shop",
        items: expect.arrayContaining([
          { objectName: "customers", columnName: "order_id", mode: "raw_copy_allowed" },
          { objectName: "customers", columnName: "passphrase", mode: "masked_no_copy" },
          { objectName: "customers", columnName: "custom_restricted_code", mode: "masked_no_copy" },
          { objectName: "customers", columnName: "memo", mode: "masked_no_copy" },
        ]),
      });
    });
  });

  it("[P1 #2] Workbench handoff aborts cleanly at 32-worksheet capacity without overwriting existing draft and allows retry", async () => {
    const user = userEvent.setup();
    const target = buildQueryTarget({
      resourceId: 42,
      resourceName: "orders-mysql-01",
      displayName: "Orders MySQL",
      readiness: "ready",
      connectionContext: { engine: "mysql", environment: "Development" },
      availableActions: {
        run: true,
        explain: true,
        clickHousePreview: false,
        requestAccess: false,
      },
    });
    const thirtyTwoTabs = Array.from({ length: 32 }, (_, idx) => ({
      id: `ws-${idx + 1}`,
      name: `Tab ${idx + 1}`,
      targetResourceId: 42,
      statement:
        idx === 0 ? "SELECT 'do_not_overwrite' AS draft;" : `SELECT ${idx + 1};`,
      activeDatabase: "orders",
      activeSchema: null,
    }));
    getQueryWorkspaceMock.mockResolvedValueOnce({
      version: 5,
      updatedAt: "2026-12-16T08:00:00Z",
      worksheets: thirtyTwoTabs,
    });

    const token = saveQueryWorkbenchHandoff({
      targetId: 42,
      database: "analytics",
      sql: "SELECT * FROM slow_table WHERE id = 1;",
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter
          initialEntries={[`/query?targetId=42&database=analytics&handoff=${token}`]}
        >
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <QueryWorkbench
                targets={[target]}
                pageInfo={emptyPageInfo(1)}
                initialActiveTargetId={42}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Must surface tab-limit banner AND preserve Tab 1 draft untouched AND keep storage handoff pending!
    expect(
      await screen.findByTestId("workbench-handoff-tab-limit"),
    ).toBeInTheDocument();
    expect(
      peekQueryWorkbenchHandoff({ targetId: 42, token, requireTokenMatch: true }),
    ).not.toBeNull();
    expect(screen.getByTestId("mock-sql-editor")).toHaveValue(
      "SELECT 'do_not_overwrite' AS draft;",
    );

    // Switch to Tab 2, close it, and click Retry -> handoff opens cleanly in a new tab!
    await user.click(screen.getByRole("tab", { name: "Tab 2" }));
    const closeTab2 = screen.getByRole("button", { name: /close tab 2/i });
    await user.click(closeTab2);
    const confirmClose = screen.queryByRole("button", { name: /close worksheet/i });
    if (confirmClose) {
      await user.click(confirmClose);
    }

    await user.click(screen.getByTestId("workbench-handoff-retry"));
    await waitFor(() => {
      expect(screen.queryByTestId("workbench-handoff-tab-limit")).toBeNull();
      expect(screen.getByTestId("mock-sql-editor")).toHaveValue(
        "SELECT * FROM slow_table WHERE id = 1;",
      );
    });
    expect(
      peekQueryWorkbenchHandoff({ targetId: 42, token, requireTokenMatch: true }),
    ).toBeNull();
  });

  it("[P1 #3a] Reloading PG worksheet preserves explicit activeSchema 'ops' without resetting it via URL sync", async () => {
    const pgTarget = buildPgWorkbenchTarget([
      { database: "orders", defaultSchema: "public" },
      { database: "billing", defaultSchema: "public" },
    ]);
    getQueryWorkspaceMock.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-12-16T08:00:00Z",
      worksheets: [
        {
          id: "pg-ops",
          name: "Ops Draft",
          targetResourceId: 40,
          statement: "SELECT * FROM ops_events;",
          activeDatabase: "orders",
          activeSchema: "ops",
        },
      ],
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={["/query?targetId=40&database=orders"]}>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <QueryWorkbench
                targets={[pgTarget]}
                pageInfo={emptyPageInfo(1)}
                initialActiveTargetId={40}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("tab", { name: "Ops Draft" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("orders");
      expect(screen.getByTestId("pg-schema-select")).toHaveValue("ops");
    });
    expect(putQueryWorkspaceMock).not.toHaveBeenCalled();
  });

  it("[P1 #3b] Restoring vanished PG deleted_db with sole enabled connection reconciles cleanly with zero render loop", async () => {
    const pgTarget = buildPgWorkbenchTarget([
      { database: "orders", defaultSchema: "public" },
    ]);
    getQueryWorkspaceMock.mockResolvedValueOnce({
      version: 4,
      updatedAt: "2026-12-16T08:00:00Z",
      worksheets: [
        {
          id: "pg-gone",
          name: "Gone DB Draft",
          targetResourceId: 40,
          statement: "SELECT * FROM gone_table;",
          activeDatabase: "deleted_db",
          activeSchema: "sales",
        },
      ],
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={["/query?targetId=40&database=deleted_db"]}>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <QueryWorkbench
                targets={[pgTarget]}
                pageInfo={emptyPageInfo(1)}
                initialActiveTargetId={40}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole("tab", { name: "Gone DB Draft" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("");
    });
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
  });

  it("[P2 #5] Ignores unrelated sessionStorage handoff without matching URL token and honors DB-only PG URL handoff", async () => {
    const pgTarget = buildPgWorkbenchTarget([
      { database: "orders", defaultSchema: "public" },
      { database: "billing", defaultSchema: "public" },
    ]);
    getQueryWorkspaceMock.mockResolvedValueOnce({
      version: 0,
      updatedAt: "2026-12-16T08:00:00Z",
      worksheets: [],
    });

    // Save an unrelated handoff for target 40 with a token NOT in the URL
    const unrelatedToken = saveQueryWorkbenchHandoff({
      targetId: 40,
      database: "orders",
      sql: "SELECT 'should_never_leak';",
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={["/query?targetId=40&database=billing"]}>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <QueryWorkbench
                targets={[pgTarget]}
                pageInfo={emptyPageInfo(1)}
                initialActiveTargetId={40}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("pg-connection-select")).toHaveValue("billing");
    });
    expect(screen.queryByText(/should_never_leak/)).toBeNull();
    // Unrelated handoff must remain untouched in sessionStorage
    expect(
      peekQueryWorkbenchHandoff({
        targetId: 40,
        token: unrelatedToken,
        requireTokenMatch: true,
      }),
    ).not.toBeNull();
  });

  it("[P1 #4 & P2 #12] Fail-closed Managed SQL SoD controls during loading/error/missing userId and truthful clipboard failure fallback", async () => {
    const user = userEvent.setup();
    const retryPlan = vi.fn();
    copyToClipboardMock.mockResolvedValueOnce(false);

    // 1. Plan authorship still loading -> both Approve AND Reject hidden
    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <ChangeApproveControls
          change={makeChange()}
          isAdmin={true}
          currentUserId={20}
          busyAction={null}
          planLoading={true}
          onApprove={vi.fn()}
          onReject={vi.fn()}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("change-approval-authorship-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    expect(screen.queryByTestId("change-action-reject")).toBeNull();

    // 2. Plan authorship fetch failed -> both Approve AND Reject hidden, Retry works
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <ChangeApproveControls
          change={makeChange()}
          isAdmin={true}
          currentUserId={20}
          busyAction={null}
          planLoading={false}
          planError={true}
          onRetryPlan={retryPlan}
          onApprove={vi.fn()}
          onReject={vi.fn()}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("change-approval-authorship-error")).toBeInTheDocument();
    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    expect(screen.queryByTestId("change-action-reject")).toBeNull();
    await user.click(screen.getByTestId("change-approval-authorship-retry"));
    expect(retryPlan).toHaveBeenCalledTimes(1);

    // 3. Missing userId on managed_sql -> fail closed + clipboard=false shows fallback URL input
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <ChangeApproveControls
          change={makeChange()}
          isAdmin={true}
          currentUserId={undefined}
          currentUserEmail="other-admin@example.com"
          busyAction={null}
          planLoading={false}
          planError={false}
          onApprove={vi.fn()}
          onReject={vi.fn()}
        />
      </IntlProvider>,
    );
    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    expect(screen.queryByTestId("change-action-reject")).toBeNull();
    await user.click(screen.getByTestId("change-copy-approval-link"));
    expect(
      await screen.findByTestId("change-copy-approval-link-fallback"),
    ).toHaveValue(`${window.location.origin}/changes/88`);
    expect(screen.queryByText(/Link copied/i)).toBeNull();
  });

  it("[P2 #6 & #7] Guards stale bulk save race across targets and fixes >200-column Select All toggle & real truncation", async () => {
    const user = userEvent.setup();
    const target42 = buildQueryTarget({
      resourceId: 42,
      resourceName: "prod-mysql-42",
      displayName: "Prod MySQL 42",
      connectionContext: { engine: "mysql", environment: "Production" },
      readiness: "ready",
    });
    const target43 = buildQueryTarget({
      resourceId: 43,
      resourceName: "prod-mysql-43",
      displayName: "Prod MySQL 43",
      connectionContext: { engine: "mysql", environment: "Production" },
      readiness: "ready",
    });

    const cols201 = Array.from({ length: 201 }, (_, i) => ({
      name: `col_${i + 1}`,
      databaseType: "varchar(64)",
      ordinalPosition: i + 1,
      nullable: true,
      primaryKey: false,
      autoIncrement: false,
    }));

    getSchemaDatabasesMock.mockResolvedValue({
      targetResourceId: 42,
      defaultDatabase: "shop",
      items: [{ name: "shop", isDefault: true }],
      pageInfo: emptyPageInfo(1),
    });
    getSchemaObjectsMock.mockResolvedValue({
      targetResourceId: 42,
      database: "shop",
      items: [{ database: "shop", name: "wide_table", kind: "table" }],
      pageInfo: emptyPageInfo(1),
    });
    getObjectDetailsMock.mockResolvedValue({
      targetResourceId: 42,
      database: "shop",
      name: "wide_table",
      kind: "table",
      columns: cols201,
      indexes: [],
      foreignKeys: [],
      truncated: { columns: true, indexes: false, foreignKeys: false },
    });
    listDisclosurePoliciesMock.mockImplementation((targetId: number) =>
      Promise.resolve({ items: [], targetResourceId: targetId }),
    );

    let resolveSave!: (val: {
      targetResourceId: number;
      databaseName: string;
      upserted: number;
      deleted: number;
      total: number;
    }) => void;
    bulkUpsertDisclosureMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryDisclosureSettings
          targets={[target42, target43]}
          pageInfo={emptyPageInfo(2)}
          initialTargetId={42}
          openCatalog
        />
      </IntlProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "wide_table" }));
    expect(await screen.findByTestId("disclosure-bulk-cap-notice")).toBeInTheDocument();
    // Preserves real truncated.columns from object-details
    expect(
      screen.getByText(enMessages.queryDisclosureSettings.catalog.columnLimit),
    ).toBeInTheDocument();

    // Select all selects 200 and marks checkbox checked; second click clears all 200!
    const selectAll = screen.getByTestId("disclosure-bulk-select-all") as HTMLInputElement;
    await user.click(selectAll);
    expect(selectAll.checked).toBe(true);
    expect(screen.getByTestId("disclosure-bulk-save-button")).toHaveTextContent("(200)");
    await user.click(selectAll);
    expect(selectAll.checked).toBe(false);
    expect(screen.getByTestId("disclosure-bulk-save-button")).toHaveTextContent("(0)");

    // Start bulk save on target 42, then switch to target 43 BEFORE it settles
    await user.click(selectAll);
    await user.click(screen.getByTestId("disclosure-bulk-save-button"));

    await user.click(
      await screen.findByRole("option", { name: /Prod MySQL 43/i }),
    );
    const callsBeforeResolve = listDisclosurePoliciesMock.mock.calls.length;

    await act(async () => {
      resolveSave({
        targetResourceId: 42,
        databaseName: "shop",
        upserted: 200,
        deleted: 0,
        total: 200,
      });
    });

    // Late target 42 callback must NOT flash success feedback or refetch target 42 policies over target 43!
    expect(screen.queryByText(/saved 200/i)).toBeNull();
    expect(listDisclosurePoliciesMock.mock.calls.length).toBe(callsBeforeResolve);
  });

  it("[P2 #8] Recognizes PostgreSQL SQLSTATE 42601 'SQL syntax error' without blaming the SQL guard", () => {
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <ExecuteErrorPanel
                error={
                  new QueryExecuteError(400, "validation_failed", "SQL syntax error")
                }
                targetId={40}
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

    expect(screen.getByText("SQL statement error")).toBeInTheDocument();
    expect(screen.getByTestId("query-error-detail")).toHaveTextContent(
      /SQL syntax error/i,
    );
    expect(screen.queryByText(/blocked by the SQL guard/i)).toBeNull();
  });

  it("[P2 #9 & #10] Persists searched resource after query clear, clears on env change, preserves untouched edit timestamps, and rejects invalid dates", async () => {
    expect(localDateTimeInputToIso("2026-02-30T10:00")).toBeNull();

    const user = userEvent.setup();
    listResourcesMock.mockResolvedValue({
      items: [
        {
          id: 505,
          name: "remote-db-505",
          displayName: "Remote DB 505",
          resourceType: "database_instance",
          resourceSubtype: "mysql",
          environmentId: 1,
        },
      ],
      pageInfo: emptyPageInfo(1),
    });

    const { unmount } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeFormDialog
            open
            editing={null}
            onOpenChange={vi.fn()}
            environments={[
              { id: 1, name: "Production", slug: "prod", description: "", createdAt: "" },
              { id: 2, name: "Staging", slug: "staging", description: "", createdAt: "" },
            ]}
            resources={[]}
            teams={[]}
            onSaved={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByTestId("change-resource-select"));
    const searchInput = await screen.findByTestId("change-resource-search-input");
    await user.type(searchInput, "remote");
    const remoteOption = await screen.findByTestId("change-resource-option-505");
    await user.click(remoteOption);

    // Reopen and clear search -> trigger MUST keep showing "Remote DB 505"
    await user.click(screen.getByTestId("change-resource-select"));
    await user.clear(await screen.findByTestId("change-resource-search-input"));
    expect(screen.getByTestId("change-resource-select")).toHaveTextContent(
      "Remote DB 505",
    );

    // Switching environment to Staging (id 2) clears cross-env resource 505
    await user.selectOptions(screen.getByTestId("change-environment-select"), "2");
    expect(screen.getByTestId("change-resource-select")).not.toHaveTextContent(
      "Remote DB 505",
    );
    unmount();

    // Edit mode preserves untouched plannedStartAt/plannedEndAt ISO instants verbatim
    const editing = makeChange({
      plannedStartAt: "2026-11-01T05:30:00.000Z",
      plannedEndAt: "2026-11-01T07:30:00.000Z",
    });
    patchChangeMock.mockResolvedValueOnce({ ...editing, title: "Updated Title" });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeFormDialog
            open
            editing={editing}
            onOpenChange={vi.fn()}
            environments={[]}
            resources={[]}
            teams={[]}
            onSaved={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    const titleInput = screen.getByTestId("change-title-input");
    await user.clear(titleInput);
    await user.type(titleInput, "Updated Title");
    await user.click(screen.getByTestId("change-form-submit"));

    await waitFor(() => {
      expect(patchChangeMock).toHaveBeenCalledWith(
        88,
        expect.objectContaining({
          title: "Updated Title",
          plannedStartAt: "2026-11-01T05:30:00.000Z",
          plannedEndAt: "2026-11-01T07:30:00.000Z",
        }),
      );
    });
  });

  it("[P2 #11] Surfaces non-404 scoped credential lookup failures with Retry without falling back to admin endpoint for editors", async () => {
    const user = userEvent.setup();
    listPrechecksMock.mockResolvedValue({ items: [], pageInfo: emptyPageInfo(0) });
    listScopedCredsMock
      .mockRejectedValueOnce(new ApiError(503, "vault unavailable", undefined, "service_unavailable"))
      .mockResolvedValueOnce({
        items: [
          {
            id: 9,
            name: "orders-writer",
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

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecPlanCard
            change={makeChange({ status: "draft" })}
            plans={[]}
            plansLoading={false}
            canMutate={true}
            isAdmin={false}
            onPlanCompiled={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("sql-exec-plan-cred-error"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("sql-exec-plan-no-credentials")).toBeNull();
    expect(listAdminCredsMock).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("sql-exec-plan-cred-retry"));
    await waitFor(() => {
      expect(screen.getByTestId("sql-exec-plan-credential-select")).toHaveValue("9");
    });
  });

  it("[P2 #13] PendingApprovalsProvider uses requesterUserId and status-filtered non-admin export counts", async () => {
    apiClientMock.mockImplementation((path: string) => {
      if (path.startsWith("/changes?status=pending_approval")) {
        return Promise.resolve({
          items: [
            { requesterUserId: 7, requesterEmail: "dev@example.com" },
            { requesterUserId: 7, requesterEmail: "dev@example.com" },
            { requesterUserId: 99, requesterEmail: "other@example.com" },
          ],
          pageInfo: { totalItems: 3, totalPages: 1, hasNextPage: false },
        });
      }
      if (path.includes("status=pending_approval") && path.includes("/data-exports")) {
        return Promise.resolve({ items: [], pagination: { totalItems: 4 } });
      }
      if (path.includes("status=ready") && path.includes("/data-exports")) {
        return Promise.resolve({ items: [], pagination: { totalItems: 3 } });
      }
      if (path.startsWith("/query-access-requests")) {
        return Promise.resolve({ items: [{ id: 1 }] });
      }
      return Promise.resolve({ items: [] });
    });

    function Probe() {
      const s = usePendingApprovals();
      return (
        <div data-testid="pending-probe">
          {`${s.pendingChanges}/${s.pendingDataExports}/${s.readyDataExports}/${s.pendingQueryAccess}/${s.totalActionable}`}
        </div>
      );
    }

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <OperatorSessionProvider
          initialIdentity={{ userId: 7, role: "editor", email: "dev@example.com" }}
        >
          <PendingApprovalsProvider>
            <Probe />
          </PendingApprovalsProvider>
        </OperatorSessionProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("pending-probe")).toHaveTextContent("2/4/3/1/10");
    });
    expect(apiClientMock).toHaveBeenCalledWith(
      "/data-exports?mine=true&status=pending_approval&page=1&pageSize=1",
      expect.anything(),
    );
    expect(apiClientMock).toHaveBeenCalledWith(
      "/data-exports?mine=true&status=ready&page=1&pageSize=1",
      expect.anything(),
    );
  });

  it("[P2 #15, #16, #17, #18, #19] Syncs backend audit events, DB Onboarding Hub exact target & catalog=1, PG index preview DB vs schema, and accessible read-only reasons", async () => {
    // P2 #15: Exact backend audit event types render localized in zh-CN
    const { unmount: unmountAudit } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="zh-CN" messages={zhMessages}>
              <AuditTable
                pageInfo={emptyPageInfo(4)}
                events={[
                  {
                    id: 1,
                    actorUserId: 1,
                    actorLabel: "Admin",
                    actorEmail: "admin@example.com",
                    targetResourceId: 10,
                    targetResourceName: "db",
                    environmentLabel: "Prod",
                    eventType: "query.disclosure_policy.bulk_updated",
                    result: "success",
                    createdAt: "2026-12-16T10:00:00Z",
                  },
                  {
                    id: 2,
                    actorUserId: 1,
                    actorLabel: "Admin",
                    actorEmail: "admin@example.com",
                    targetResourceId: 10,
                    targetResourceName: "db",
                    environmentLabel: "Prod",
                    eventType: "workbook_engine.config_created",
                    result: "success",
                    createdAt: "2026-12-16T10:01:00Z",
                  },
                  {
                    id: 3,
                    actorUserId: 1,
                    actorLabel: "Admin",
                    actorEmail: "admin@example.com",
                    targetResourceId: 10,
                    targetResourceName: "db",
                    environmentLabel: "Prod",
                    eventType: "workbook_engine.config_updated",
                    result: "success",
                    createdAt: "2026-12-16T10:02:00Z",
                  },
                  {
                    id: 4,
                    actorUserId: 1,
                    actorLabel: "Admin",
                    actorEmail: "admin@example.com",
                    targetResourceId: 10,
                    targetResourceName: "db",
                    environmentLabel: "Prod",
                    eventType: "gitops.sql_revision.adopted",
                    result: "success",
                    createdAt: "2026-12-16T10:03:00Z",
                  },
                ]}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText("批量更新字段披露策略")).toBeInTheDocument();
    expect(screen.getByText("创建工作簿引擎配置")).toBeInTheDocument();
    expect(screen.getByText("更新工作簿引擎配置")).toBeInTheDocument();
    expect(screen.getByText("采纳 GitOps SQL 变更版本")).toBeInTheDocument();
    unmountAudit();

    // P2 #16 & #17: DBOnboardingHubDrawer queries exact targetId, links ?catalog=1, surfaces unavailable on error
    listAllResourcesMock.mockResolvedValueOnce([
      {
        id: 155,
        name: "db-155",
        displayName: "Orders DB #155",
        resourceType: "database_instance",
        resourceSubtype: "mysql",
        environmentId: 1,
      },
    ]);
    getQueryTargetsMock.mockRejectedValueOnce(new Error("boom"));
    listDisclosurePoliciesMock.mockResolvedValueOnce({ items: [] });
    listDiagTargetsMock.mockResolvedValueOnce({ items: [] });
    listAdminCredsMock.mockResolvedValueOnce({ items: [] });

    const { unmount: unmountHub } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <DBOnboardingHubDrawer
                open
                onOpenChange={vi.fn()}
                initialResourceId={155}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(getQueryTargetsMock).toHaveBeenCalledWith({ targetId: 155 });
    });
    const queryCredStep = await screen.findByTestId(
      "db-onboarding-step-query-credential",
    );
    expect(
      await within(queryCredStep).findByText("Status unavailable"),
    ).toBeInTheDocument();
    const disclosureLink = within(
      screen.getByTestId("db-onboarding-step-disclosure-policies"),
    ).getByRole("link");
    expect(disclosureLink).toHaveAttribute(
      "href",
      "/settings/query-disclosure-policies?targetId=155&catalog=1",
    );
    unmountHub();

    // P2 #18: PG index draft prefills databaseName from item.schemaName and schemaName="public"
    getObjectDetailsMock.mockResolvedValueOnce({
      targetResourceId: 55,
      database: "billing_db",
      schema: "public",
      name: "invoices",
      kind: "table",
      columns: [
        {
          name: "customer_id",
          databaseType: "bigint",
          ordinalPosition: 1,
          nullable: false,
          primaryKey: false,
          autoIncrement: false,
        },
      ],
      indexes: [],
      foreignKeys: [],
      truncated: { columns: false, indexes: false, foreignKeys: false },
    });
    const { unmount: unmountDraft } = render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <AppNavigationProvider>
            <IntlProvider locale="en" messages={enMessages}>
              <DBDiagIndexDraftDialog
                open
                onOpenChange={vi.fn()}
                resourceId={55}
                targetGeneration={1}
                resourceName="pg-billing"
                engine="postgresql"
                canDraftIndex={true}
                item={{
                  schemaName: "billing_db",
                  digest: "pgdig1234567890",
                  digestText: "SELECT * FROM invoices WHERE customer_id = $1",
                  textUnavailable: false,
                  countStar: 12,
                  totalLatencyMs: 500,
                  avgLatencyMs: 41.6,
                  maxLatencyMs: 120,
                  rowsExamined: 1000,
                  rowsSent: 10,
                  createdTmpDiskTables: 0,
                  fullScanCount: 1,
                  latencySharePct: 50,
                  riskTags: [],
                  counterResetDetected: false,
                }}
              />
            </IntlProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("slow-idx-db-input")).toHaveValue("billing_db");
    expect(screen.getByTestId("slow-idx-schema-input")).toHaveValue("public");
    expect(screen.getByTestId("slow-idx-table-input")).toHaveValue("invoices");
    await waitFor(() => {
      expect(getObjectDetailsMock).toHaveBeenCalledWith(
        55,
        expect.objectContaining({
          database: "billing_db",
          schema: "public",
          name: "invoices",
        }),
      );
    });
    expect(
      await screen.findByTestId("slow-idx-table-schema-preview"),
    ).toBeInTheDocument();
    unmountDraft();

    // P2 #19: Accessible visible read-only session reason in DBDiagLocksPanel
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <DBDiagLocksPanel
          detailRedactedByScope={false}
          locks={{
            status: "available",
            activeSessions: 1,
            blockedSessions: 0,
            rootBlockerCount: 0,
            maxTrxAgeSec: 0,
            maxLockWaitMs: 0,
            partialTree: false,
            blockingWaits: [],
            metadataLockWaits: [],
            sessions: [
              {
                sessionId: "9001",
                threadId: null,
                dbUser: "system_bg",
                host: "localhost",
                dbName: "orders",
                command: "Daemon",
                state: "idle",
                timeSec: 120,
                trxId: null,
                trxAgeSec: null,
                rowsLocked: null,
                rowsModified: null,
                lockType: null,
                lockMode: null,
                lockStatus: null,
                objectSchema: null,
                objectName: null,
                indexName: null,
                waitAgeMs: null,
                waitEventType: undefined,
                waitEvent: undefined,
                blockingSessionId: null,
                blockingInstance: null,
                blockingPids: [],
                blockedCount: 0,
                isRootBlocker: false,
                actionable: false,
                observationHandle: null,
                instance: undefined,
                applicationName: undefined,
                backendType: "background worker",
              },
            ],
          }}
          remediationAvailable={true}
          canSoftCancel={true}
          canHardTerminate={true}
          onRemediate={vi.fn()}
        />
      </IntlProvider>,
    );

    const readonlyCell = screen.getByTestId("db-diag-readonly-reason-9001");
    expect(readonlyCell).toHaveTextContent(/Read-only/i);
    expect(readonlyCell).toHaveTextContent(/System, replication, or idle sessions/i);
  });
});
