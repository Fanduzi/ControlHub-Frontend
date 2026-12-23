import { type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { AppNavigationProvider } from "@/lib/router";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import type { ChangeRequest } from "@/types/change";
import type { QueryAccessRequest } from "@/types/query-access-request";
import type { QueryTarget } from "@/types/query-target";
import type { Resource, TopologyResponse } from "@/types/resource";

const {
  createChangeMock,
  patchChangeMock,
  withdrawChangeMock,
  getChangeMock,
  submitChangeMock,
  listChangeSqlPrechecksMock,
  listChangeSqlExecutionPlansMock,
  listChangeSqlExecutionsMock,
  listInvestigationsMock,
  getQueryTargetsMock,
  getSchemaDatabasesMock,
  listRolloutPipelinesMock,
  listRolloutRunsMock,
  getRolloutRunMock,
  cancelRolloutRunMock,
  listDBExecutionCredentialsMock,
  listScopedDBExecutionCredentialsMock,
  listPublicTeamsMock,
  listResourcesMock,
  listEnvironmentsMock,
  listChangesMock,
} = vi.hoisted(() => ({
  createChangeMock: vi.fn(),
  patchChangeMock: vi.fn(),
  withdrawChangeMock: vi.fn(),
  getChangeMock: vi.fn(),
  submitChangeMock: vi.fn(),
  listChangeSqlPrechecksMock: vi.fn(),
  listChangeSqlExecutionPlansMock: vi.fn(),
  listChangeSqlExecutionsMock: vi.fn(),
  listInvestigationsMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  getSchemaDatabasesMock: vi.fn(),
  listRolloutPipelinesMock: vi.fn(),
  listRolloutRunsMock: vi.fn(),
  getRolloutRunMock: vi.fn(),
  cancelRolloutRunMock: vi.fn(),
  listDBExecutionCredentialsMock: vi.fn(),
  listScopedDBExecutionCredentialsMock: vi.fn(),
  listPublicTeamsMock: vi.fn(),
  listResourcesMock: vi.fn(),
  listEnvironmentsMock: vi.fn(),
  listChangesMock: vi.fn(),
}));

vi.mock("@/services/changes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/changes")>();
  return {
    ...actual,
    createChange: createChangeMock,
    patchChange: patchChangeMock,
    withdrawChange: withdrawChangeMock,
    getChange: getChangeMock,
    submitChange: submitChangeMock,
    listChanges: listChangesMock,
  };
});

vi.mock("@/services/change-sql-prechecks", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/change-sql-prechecks")>();
  return {
    ...actual,
    listChangeSqlPrechecks: listChangeSqlPrechecksMock,
  };
});

vi.mock("@/services/sql-execution", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/sql-execution")>();
  return {
    ...actual,
    listChangeSqlExecutionPlans: listChangeSqlExecutionPlansMock,
    listChangeSqlExecutions: listChangeSqlExecutionsMock,
    listDBExecutionCredentials: listDBExecutionCredentialsMock,
    listScopedDBExecutionCredentials: listScopedDBExecutionCredentialsMock,
  };
});

vi.mock("@/services/investigations", () => ({
  listInvestigations: listInvestigationsMock,
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: getQueryTargetsMock,
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: getSchemaDatabasesMock,
  getSchemaSchemas: vi.fn().mockResolvedValue({ items: [] }),
}));

vi.mock("@/services/v110-gitops-rollouts", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/v110-gitops-rollouts")>();
  return {
    ...actual,
    listSQLRolloutPipelines: listRolloutPipelinesMock,
    listSQLRollouts: listRolloutRunsMock,
    getSQLRollout: getRolloutRunMock,
    cancelSQLRollout: cancelRolloutRunMock,
  };
});

vi.mock("@/services/teams", () => ({
  listPublicTeams: listPublicTeamsMock,
}));

vi.mock("@/services/resources", () => ({
  listResources: listResourcesMock,
  getResource: vi.fn(),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: listEnvironmentsMock,
}));

import InvestigationsPage from "@/app/(console)/investigations/page";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import { ChangeDetailView } from "@/components/changes/change-detail-page";
import { ChangeFormDialog } from "@/components/changes/change-form-dialog";
import { ChangeSqlPrecheckPanel } from "@/components/changes/change-sql-precheck-panel";
import { ChangeSqlReviewCard } from "@/components/changes/change-sql-review-card";
import { SqlRolloutDetailView } from "@/components/changes/rollouts/sql-rollout-detail-view";
import { SqlRolloutsConsole } from "@/components/changes/rollouts/sql-rollouts-console";
import { SchemaDiffWorkbench } from "@/components/databases/schema-diff/schema-diff-workbench";
import { SreTrendChart } from "@/components/ops/sre-trend-chart";
import { AccessRequestScopeChips } from "@/components/query/access-request-scope-chips";
import { ApprovalRequestRow } from "@/components/settings/query-approvals/approval-request-row";
import { DecisionDialogForm } from "@/components/settings/query-approvals/decision-dialog-form";
import { OperationsTable } from "@/components/settings/query-credentials/operations-table";
import {
  deriveCoverageCounts,
  isWorkbookManagedEngine,
  type CredentialOperationRow,
} from "@/lib/query-credential-operations";
import { ReactFlowProvider } from "@xyflow/react";
import { TopologyNodeComponent } from "@/components/blocks/topology/topology-nodes";
import { mapTopologyToFlow, type TopologyNodeData } from "@/lib/topology-mapper";
import { Dialog, DialogContent } from "@/components/ui/dialog";

function renderApp(
  ui: ReactElement,
  options?: {
    locale?: "en" | "zh-CN";
    route?: string;
    routePattern?: string;
    identity?: {
      userId?: number;
      email?: string;
      displayName?: string;
      role: string;
      features?: { deploymentInvestigation?: boolean };
    };
  },
) {
  const locale = options?.locale ?? "en";
  const messages = locale === "zh-CN" ? zhMessages : enMessages;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const initialIdentity = options?.identity ?? {
    userId: 10,
    email: "admin@example.com",
    displayName: "Admin User",
    role: "admin",
  };
  const route = options?.route ?? "/";
  const content = options?.routePattern ? (
    <Routes>
      <Route path={options.routePattern} element={ui} />
    </Routes>
  ) : (
    ui
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <IntlProvider locale={locale} messages={messages}>
        <OperatorSessionProvider initialIdentity={initialIdentity}>
          <MemoryRouter initialEntries={[route]}>
            <AppNavigationProvider>{content}</AppNavigationProvider>
          </MemoryRouter>
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

function makeChange(overrides: Partial<ChangeRequest> = {}): ChangeRequest {
  return {
    id: 501,
    changeKey: "CHG-000501",
    title: "Add composite index on orders",
    description: "First line\nSecond line",
    changeType: "database_ddl",
    executionKind: "managed_sql",
    riskLevel: "high",
    status: "pending_approval",
    scopeEnvironmentId: 1,
    scopeOwnerId: null,
    environmentName: "Production",
    environmentTier: "production",
    owningTeamId: 2,
    owningTeamName: "Core DBA",
    resourceId: 101,
    resourceName: "shop-mysql-prod",
    resourceDisplayName: "Shop Demo MySQL",
    linkedIncidentId: null,
    requesterUserId: 20,
    requesterDisplayName: "Alice Dev",
    requesterEmail: "alice@example.com",
    approvedByUserId: null,
    approvedAt: null,
    approvalExpiresAt: null,
    rejectedByUserId: null,
    plannedStartAt: null,
    plannedEndAt: null,
    startedAt: null,
    completedAt: null,
    rollbackPlan: "ALTER TABLE shop_demo.orders DROP INDEX idx_orders_user;",
    outcomeSummary: null,
    rejectionReason: null,
    freezeOverride: false,
    freezeOverrideWindowId: null,
    freezeOverrideByUserId: null,
    freezeOverrideReason: null,
    freezeOverrideAt: null,
    specSha256: "f".repeat(64),
    version: 1,
    createdAt: "2026-12-20T08:00:00Z",
    updatedAt: "2026-12-20T09:00:00Z",
    ...overrides,
  };
}

function makeQueryTarget(
  resourceId: number,
  engine: string,
  displayName: string,
  connections?: QueryTarget["connections"],
): QueryTarget {
  return {
    resourceId,
    resourceName: displayName.toLowerCase().replace(/\s+/g, "-"),
    displayName,
    resourceType: "database_instance",
    connectionContext: {
      environment: "Staging",
      owner: "DBA",
      engine,
      host: "10.0.0.10",
      port: engine === "postgresql" ? 5432 : 3306,
    },
    connections,
    capability: {
      queryKind:
        engine === "redis" ? "redis" : engine === "mongodb" ? "mongo" : "sql",
      editorMode:
        engine === "redis" ? "redis" : engine === "mongodb" ? "mongo" : "sql",
      languageLabel: engine,
    },
    readiness: "ready",
    missingFields: [],
    governance: {
      executionEnabled: true,
      credentialState: "ready",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: true,
      export: true,
      saveSheet: true,
      requestAccess: false,
    },
    schemaPreview: [],
  };
}

describe("v1.20.2 Full-Platform Quality & UX Polish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listChangeSqlPrechecksMock.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    listChangeSqlExecutionPlansMock.mockResolvedValue({ items: [] });
    listChangeSqlExecutionsMock.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    listDBExecutionCredentialsMock.mockResolvedValue({ items: [] });
    listScopedDBExecutionCredentialsMock.mockResolvedValue({ items: [] });
    listPublicTeamsMock.mockResolvedValue({
      items: [{ id: 2, name: "Core DBA", slug: "core-dba" }],
    });
    listResourcesMock.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    listEnvironmentsMock.mockResolvedValue([]);
    listChangesMock.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  describe("1. ChangeFormDialog inline SQL authoring, PG Advisor banner & clear button layout", () => {
    it("separates SQL from prose description, sends atomic sqlPrecheck, auto-syncs env, and never shows AI banner for pg_advisor", async () => {
      const user = userEvent.setup();
      const created = makeChange({ id: 700, changeKey: "CHG-000700", status: "draft" });
      createChangeMock.mockResolvedValueOnce(created);
      const onSaved = vi.fn();

      const pgResource = {
        id: 42,
        name: "pg-orders-prod",
        displayName: "PG Orders Prod",
        resourceType: "database_instance",
        resourceSubtype: "postgresql",
        environmentId: 7,
        environmentName: "Production",
      } as unknown as Resource;

      renderApp(
        <ChangeFormDialog
          open
          onOpenChange={vi.fn()}
          editing={null}
          initialDraft={{
            source: "pg_advisor",
            title: "Drop redundant PG index",
            sql: 'DROP INDEX CONCURRENTLY IF EXISTS "public"."idx_old";',
            changeType: "database_ddl",
            executionKind: "managed_sql",
            engine: "postgresql",
            database: "orders_db",
            schema: "public",
            resourceId: 42,
          }}
          environments={[
            {
              id: 7,
              name: "Production",
              slug: "prod",
              tier: "production",
              description: "",
              createdAt: "2026-01-01T00:00:00Z",
            },
          ]}
          teams={[]}
          resources={[pgResource]}
          onSaved={onSaved}
        />,
      );

      // PG Advisor banner shown; AI banner MUST NOT appear
      expect(screen.getByTestId("change-pg-advisor-draft-notice")).toBeVisible();
      expect(screen.queryByTestId("change-ai-sql-draft-notice")).toBeNull();
      // Environment auto-synced from selected resource 42 -> 7
      expect(screen.getByTestId("change-environment-select")).toHaveValue("7");
      // Inline SQL authoring section populated cleanly
      expect(screen.getByTestId("change-sql-engine-select")).toHaveValue("postgresql");
      expect(screen.getByTestId("change-sql-database-input")).toHaveValue("orders_db");
      expect(screen.getByTestId("change-sql-schema-input")).toHaveValue("public");
      expect(screen.getByTestId("change-sql-input")).toHaveValue(
        'DROP INDEX CONCURRENTLY IF EXISTS "public"."idx_old";',
      );
      // Clear button stays strictly flex-contained with shrink-0
      expect(screen.getByTestId("change-resource-clear")).toHaveClass("shrink-0");
      expect(screen.getByTestId("change-resource-select")).toHaveClass("min-w-0");

      await user.click(screen.getByTestId("change-form-submit"));
      await waitFor(() => expect(createChangeMock).toHaveBeenCalledTimes(1));
      expect(createChangeMock.mock.calls[0]![0]).toMatchObject({
        changeType: "database_ddl",
        executionKind: "managed_sql",
        scopeEnvironmentId: 7,
        resourceId: 42,
        sqlPrecheck: {
          engine: "postgresql",
          sql: 'DROP INDEX CONCURRENTLY IF EXISTS "public"."idx_old";',
          targetResourceId: 42,
          database: "orders_db",
          schema: "public",
        },
      });
    });
  });

  describe("2. ChangeSqlReviewCard, ChangeDetailPage (Withdraw, Submit Guard, Lifecycle Fields) & TiDB precheck", () => {
    it("renders compiled execution SQL above rollback, missing-SQL banner on hollow change, withdraw button, submit guard, and rejectionReason", async () => {
      const user = userEvent.setup();

      // 2a. Hollow SQL change renders explicit missing-SQL red alert
      const hollowView = renderApp(
        <ChangeSqlReviewCard
          change={makeChange({
            latestSqlPrecheck: null,
            latestSqlExecutionPlan: null,
          })}
        />,
      );
      expect(screen.getByTestId("change-sql-review-missing")).toBeVisible();
      hollowView.unmount();

      // 2b. Pending approval change with compiled plan + withdraw button for requester
      const pendingWithPlan = makeChange({
        id: 505,
        status: "pending_approval",
        requesterUserId: 10,
        latestSqlPrecheck: {
          id: 9,
          engine: "mysql",
          sqlSha256: "a".repeat(64),
          statementCount: 1,
          riskLevel: "medium",
          hasCriticalFindings: false,
          findingCount: 1,
          liveCheckStatus: "succeeded",
          targetResourceId: 101,
          databaseName: "shop_demo",
          sqlText: "ALTER TABLE orders ADD INDEX idx_u (user_id);",
          createdByUserId: 10,
          createdAt: "2026-12-20T08:05:00Z",
        },
        latestSqlExecutionPlan: {
          id: 3,
          precheckId: 9,
          executionMode: "mysql_inplace",
          databaseName: "shop_demo",
          planSha256: "b".repeat(64),
          renderedSteps: [
            "ALTER TABLE shop_demo.orders ADD INDEX idx_u (user_id), ALGORITHM=INPLACE, LOCK=NONE;",
          ],
          createdAt: "2026-12-20T08:06:00Z",
        },
        rejectionReason: "Window overlapped peak flash sale",
        outcomeSummary: "Deferred to next window",
        approvalExpiresAt: "2026-12-25T10:00:00Z",
      });
      getChangeMock.mockResolvedValue(pendingWithPlan);
      withdrawChangeMock.mockResolvedValueOnce({
        ...pendingWithPlan,
        status: "draft",
      });

      const detailView = renderApp(<ChangeDetailView />, {
        route: "/changes/505",
        routePattern: "/changes/:id",
        identity: { userId: 10, email: "alice@example.com", role: "editor" },
      });

      const reviewCard = await screen.findByTestId("change-sql-review-card");
      expect(reviewCard).toHaveTextContent("ALGORITHM=INPLACE, LOCK=NONE");
      expect(screen.getByTestId("change-rejection-reason")).toHaveTextContent(
        "Window overlapped peak flash sale",
      );
      expect(screen.getByTestId("change-outcome-summary")).toHaveTextContent(
        "Deferred to next window",
      );

      // Withdraw button calls POST /changes/505/withdraw
      await user.click(screen.getByTestId("change-action-withdraw"));
      await waitFor(() => expect(withdrawChangeMock).toHaveBeenCalledWith(505));
      detailView.unmount();

      // 2c. Draft SQL change without precheck disables Submit with Pre-Submit Readiness Guard
      getChangeMock.mockResolvedValue(
        makeChange({
          id: 506,
          status: "draft",
          latestSqlPrecheck: null,
          latestSqlExecutionPlan: null,
        }),
      );
      const draftView = renderApp(<ChangeDetailView />, {
        route: "/changes/506",
        routePattern: "/changes/:id",
      });
      expect(await screen.findByTestId("change-submit-readiness-guard")).toBeVisible();
      expect(screen.getByTestId("change-action-submit")).toBeDisabled();
      draftView.unmount();

      // 2d. ChangeSqlPrecheckPanel includes TiDB engine option
      renderApp(
        <ChangeSqlPrecheckPanel
          change={makeChange({ status: "draft", resourceId: 101 })}
          canMutate
        />,
      );
      const engineSelect = await screen.findByTestId("sql-precheck-engine-select");
      expect(within(engineSelect).getByRole("option", { name: "TiDB" })).toBeInTheDocument();
    });
  });

  describe("3. /investigations feature-flag disabled state (zero 404 calls)", () => {
    it("renders clean disabled guidance with onboarding link for admin and makes ZERO listInvestigations calls", async () => {
      renderApp(<InvestigationsPage />, {
        route: "/investigations",
        identity: {
          userId: 1,
          email: "admin@example.com",
          role: "admin",
          features: { deploymentInvestigation: false },
        },
      });

      expect(
        await screen.findByTestId("investigations-feature-disabled"),
      ).toBeVisible();
      expect(screen.getByTestId("investigations-onboarding-link")).toHaveAttribute(
        "href",
        "/settings/onboarding",
      );
      expect(listInvestigationsMock).not.toHaveBeenCalled();
    });
  });

  describe("4. Topology primary/standalone vs true replica classification", () => {
    it("trusts paired backend explicit primary/replica roles even without visible replicates_to edges and renders 主库 / 从库 badges", () => {
      const topology: TopologyResponse = {
        rootResourceId: 1,
        depth: 2,
        direction: "both",
        groups: [],
        isDatabaseTopology: true,
        nodes: [
          {
            id: 1,
            name: "checkout-api",
            displayName: "Checkout API",
            resourceType: "service",
            resourceSubtype: "go",
            environmentId: 1,
            ownerId: 1,
            healthStatus: "healthy",
            lifecycleStatus: "active",
            isRoot: true,
            distance: 0,
            topologyLayer: "application",
            topologyRole: "service",
            groupKey: "application",
            visualImportance: 1,
            isDatabaseTopology: true,
            replicationDepth: 0,
            restricted: false,
          },
          {
            id: 2,
            name: "shop-mysql",
            displayName: "Shop Demo MySQL",
            resourceType: "database_instance",
            resourceSubtype: "mysql",
            environmentId: 1,
            ownerId: 1,
            healthStatus: "healthy",
            lifecycleStatus: "active",
            isRoot: false,
            distance: 1,
            topologyLayer: "replication",
            topologyRole: "primary",
            groupKey: "standalone",
            visualImportance: 1,
            isDatabaseTopology: true,
            replicationDepth: 0,
            restricted: false,
          },
          {
            id: 3,
            name: "orders-ro",
            displayName: "Orders Read Replica",
            resourceType: "database_instance",
            resourceSubtype: "postgresql",
            environmentId: 1,
            ownerId: 1,
            healthStatus: "healthy",
            lifecycleStatus: "active",
            isRoot: false,
            distance: 1,
            topologyLayer: "replication",
            topologyRole: "replica",
            groupKey: "standalone",
            visualImportance: 1,
            isDatabaseTopology: true,
            replicationDepth: 0,
            restricted: false,
          },
          {
            id: 4,
            name: "orders-relay",
            displayName: "Orders Relay Replica",
            resourceType: "database_instance",
            resourceSubtype: "mysql",
            environmentId: 1,
            ownerId: 1,
            healthStatus: "healthy",
            lifecycleStatus: "active",
            isRoot: false,
            distance: 1,
            topologyLayer: "replication",
            topologyRole: "replica_intermediate",
            groupKey: "standalone",
            visualImportance: 1,
            isDatabaseTopology: true,
            replicationDepth: 0,
            restricted: false,
          },
        ],
        edges: [
          {
            id: 10,
            fromResourceId: 1,
            toResourceId: 2,
            relationType: "depends_on",
            semanticType: "dependency",
          },
          {
            id: 11,
            fromResourceId: 1,
            toResourceId: 3,
            relationType: "depends_on",
            semanticType: "dependency",
          },
          {
            id: 12,
            fromResourceId: 1,
            toResourceId: 4,
            relationType: "depends_on",
            semanticType: "dependency",
          },
        ],
        truncated: false,
      };

      const flow = mapTopologyToFlow(topology);
      const mysqlPrimary = flow.nodes.find((n) => n.id === "2");
      const pgReplicaWithoutEdge = flow.nodes.find((n) => n.id === "3");
      const intermediateReplica = flow.nodes.find((n) => n.id === "4");

      expect(mysqlPrimary?.data).toMatchObject({ topologyRole: "primary" });
      expect(pgReplicaWithoutEdge?.data).toMatchObject({
        topologyRole: "replica",
      });
      expect(intermediateReplica?.data).toMatchObject({
        topologyRole: "replica_intermediate",
      });

      const primaryView = renderApp(
        <ReactFlowProvider>
          <TopologyNodeComponent data={mysqlPrimary!.data as TopologyNodeData} />
        </ReactFlowProvider>,
        { locale: "zh-CN" },
      );
      expect(screen.getByTestId("topology-node-2")).toHaveTextContent("主库");
      primaryView.unmount();

      renderApp(
        <ReactFlowProvider>
          <TopologyNodeComponent
            data={pgReplicaWithoutEdge!.data as TopologyNodeData}
          />
        </ReactFlowProvider>,
        { locale: "zh-CN" },
      );
      expect(screen.getByTestId("topology-node-3")).toHaveTextContent("从库");
    });
  });

  describe("5. /settings/query-credentials workbook-managed engines (Redis/MongoDB/ClickHouse)", () => {
    it("renders emerald workbook-managed badge + link and excludes them from red unsupportedOrIncomplete count", () => {
      expect(isWorkbookManagedEngine("redis")).toBe(true);
      expect(isWorkbookManagedEngine("mongodb")).toBe(true);
      expect(isWorkbookManagedEngine("clickhouse")).toBe(true);
      expect(isWorkbookManagedEngine("mysql")).toBe(false);

      const rows: CredentialOperationRow[] = [
        {
          rowKey: "201",
          resourceId: 201,
          database: "",
          displayName: "Redis 8 Cache",
          resourceName: "redis-8",
          engine: "redis",
          environment: "Staging",
          clusterName: "",
          host: "10.0.0.21",
          port: 6379,
          credential: null,
          fetchError: null,
          runtimeStatus: "unsupported_target",
          selectable: false,
          notSelectableReason: "unsupported_engine",
        },
        {
          rowKey: "202",
          resourceId: 202,
          database: "",
          displayName: "ClickHouse Analytics",
          resourceName: "ch-1",
          engine: "clickhouse",
          environment: "Staging",
          clusterName: "",
          host: "10.0.0.22",
          port: 9000,
          credential: null,
          fetchError: null,
          runtimeStatus: "unsupported_target",
          selectable: false,
          notSelectableReason: "unsupported_engine",
        },
      ];

      const counts = deriveCoverageCounts(rows);
      expect(counts.workbookManaged).toBe(2);
      expect(counts.unsupportedOrIncomplete).toBe(0);

      renderApp(
        <OperationsTable
          groups={[{ key: "all", label: "All", rows }]}
          selectedIds={new Set()}
          onToggleSelect={vi.fn()}
          activeRowKey={null}
          onSelectTarget={vi.fn()}
          onOpenDialog={vi.fn()}
          onRetryFetch={vi.fn()}
        />,
      );

      expect(screen.getByTestId("query-cred-workbook-link-201")).toHaveAttribute(
        "href",
        "/settings/workbook-engines",
      );
      expect(screen.getByTestId("query-cred-workbook-link-202")).toHaveAttribute(
        "href",
        "/settings/workbook-engines",
      );
    });
  });

  describe("6. Schema Diff PostgreSQL DB resolution, same-engine peer default & dropped label", () => {
    it("never calls getSchemaDatabases for PG targets, selects same-engine peer & isDefault DB, and localizes dropped status", async () => {
      expect(enMessages.schemaDiff.itemStatuses.dropped).toBe("Dropped");
      expect(zhMessages.schemaDiff.itemStatuses.dropped).toBe("已删除");

      const pgPrimary = makeQueryTarget(101, "postgresql", "PG Prod", [
        {
          database: "postgres",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments",
        },
        {
          database: "shop_demo_prod",
          defaultSchema: "public",
          enabled: true,
          isDefault: true,
          environmentPolicy: "all_environments",
        },
      ]);
      const tidbTarget = makeQueryTarget(102, "tidb", "TiDB Staging");
      const pgStaging = makeQueryTarget(103, "postgresql", "PG Staging", [
        {
          database: "shop_demo_staging",
          defaultSchema: "public",
          enabled: true,
          isDefault: true,
          environmentPolicy: "all_environments",
        },
      ]);

      getQueryTargetsMock.mockResolvedValue({
        items: [pgPrimary, tidbTarget, pgStaging],
        pageInfo: {
          page: 1,
          pageSize: 50,
          totalItems: 3,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

      renderApp(<SchemaDiffWorkbench />);

      await waitFor(() => {
        expect(screen.getByTestId("schema-diff-source-target")).toHaveValue("101");
      });
      // Default target MUST be same-engine PG peer (103), NOT TiDB (102)
      expect(screen.getByTestId("schema-diff-target-target")).toHaveValue("103");
      // Default DB prefers isDefault: true
      expect(screen.getByTestId("schema-diff-source-database")).toHaveValue("shop_demo_prod");
      expect(screen.getByTestId("schema-diff-target-database")).toHaveValue("shop_demo_staging");
      // Never fired /schema/databases without database on PG targets!
      expect(getSchemaDatabasesMock).not.toHaveBeenCalled();
    });
  });

  describe("7. SQL Rollouts creator SoD guard, Cancel confirmation & Remove Target", () => {
    it("enforces creator SoD notice on stage approval and requires confirmation before cancelling a rollout", async () => {
      const user = userEvent.setup();
      const rolloutRunPayload = {
        id: 88,
        runKey: "RLT-000088",
        pipelineId: 5,
        pipelineName: "Orders Canary Pipeline",
        owningTeamId: 2,
        owningTeamName: "Core DBA",
        title: "Add orders index rollout",
        description: "Rolling out index across shards",
        rollbackPlan: "DROP INDEX idx_orders;",
        changeType: "database_ddl" as const,
        riskLevel: "high",
        sqlSha256: "c".repeat(64),
        sourceKind: "manual" as const,
        status: "in_progress" as const,
        currentStageOrdinal: 1,
        stageCount: 1,
        createdByUserId: 10,
        createdByDisplayName: "Admin User",
        version: 1,
        createdAt: "2026-12-20T08:00:00Z",
        updatedAt: "2026-12-20T08:05:00Z",
        stages: [
          {
            stageOrdinal: 1,
            stageName: "Production",
            stageMode: "sequential" as const,
            touchesProduction: true,
            allCompiled: true,
            allApproved: false,
            allSucceeded: false,
            awaitingCanaryConfirm: false,
            stagePlansDigestSha256: "d".repeat(64),
            targets: [
              {
                id: 1,
                stageOrdinal: 1,
                targetOrdinal: 1,
                targetResourceId: 101,
                targetDisplayName: "Shop Demo MySQL",
                databaseName: "shop_demo",
                canonicalDbKey: "101:shop_demo",
                execCredentialId: 12,
                executionMode: "mysql_inplace",
                changeRequestId: 501,
                changeKey: "CHG-000501",
                changeStatus: "pending_approval",
                latestPrecheckId: 9,
                latestPlanId: 3,
              },
            ],
          },
        ],
      };
      getRolloutRunMock.mockResolvedValue(rolloutRunPayload);
      cancelRolloutRunMock.mockResolvedValueOnce({
        ...rolloutRunPayload,
        status: "cancelled",
      });

      renderApp(<SqlRolloutDetailView />, {
        route: "/changes/rollouts/88",
        routePattern: "/changes/rollouts/:id",
        identity: { userId: 10, email: "admin@example.com", role: "admin" },
      });

      // Creator SoD notice shown and stage approve NOT rendered for creator
      expect(await screen.findByTestId("rollout-stage-sod-notice-1")).toBeVisible();
      expect(screen.queryByTestId("rollout-stage-approve-1")).toBeNull();
      expect(screen.getByText("Shop Demo MySQL")).toBeVisible();

      // Cancel opens confirmation dialog before firing cancelRolloutRun
      await user.click(screen.getByTestId("rollout-cancel-button"));
      expect(cancelRolloutRunMock).not.toHaveBeenCalled();
      expect(await screen.findByTestId("rollout-cancel-confirm-dialog")).toBeVisible();
      await user.click(screen.getByTestId("rollout-cancel-confirm-submit"));
      await waitFor(() => expect(cancelRolloutRunMock).toHaveBeenCalledWith(88));
    });

    it("renders Remove Target button in SqlRolloutsConsole pipeline creation when stage has > 1 target", async () => {
      const user = userEvent.setup();
      listRolloutPipelinesMock.mockResolvedValue({ items: [] });
      listRolloutRunsMock.mockResolvedValue({ items: [] });

      renderApp(<SqlRolloutsConsole />, {
        route: "/changes/rollouts",
        identity: { userId: 10, email: "admin@example.com", role: "admin" },
      });

      await user.click(await screen.findByTestId("rollouts-tab-pipelines"));
      await user.click(await screen.findByTestId("rollouts-new-pipeline-button"));
      expect(screen.queryByTestId("pipeline-remove-target-0-0")).toBeNull();
      await user.click(
        screen.getByRole("button", { name: enMessages.sqlRollouts.addTarget }),
      );
      expect(screen.getByTestId("pipeline-remove-target-0-1")).toBeVisible();
      await user.click(screen.getByTestId("pipeline-remove-target-0-1"));
      expect(screen.queryByTestId("pipeline-remove-target-0-1")).toBeNull();
    });
  });

  describe("8. Query Approvals self-approval SoD, PII Reveal warning & allDatabases chip", () => {
    it("blocks self-review with SoD notice, shows PII reveal warning banner, and renders allDatabases scope chip", () => {
      const piiReq: QueryAccessRequest = {
        id: 301,
        kind: "disclosure_reveal",
        requesterUserId: 10,
        requesterEmail: "admin@example.com",
        requesterDisplayName: "Admin User",
        targetResourceId: 101,
        targetDisplayName: "Shop Demo MySQL",
        targetEngine: "mysql",
        targetEnvironment: "Production",
        targetTier: "production",
        databaseName: "",
        schemaName: "",
        objectName: "customers",
        columnName: "phone",
        reason: "Investigate billing discrepancy",
        requestedDurationMinutes: 30,
        approvedDurationMinutes: null,
        status: "pending",
        effectiveStatus: "pending",
        reviewerUserId: null,
        reviewerEmail: null,
        decisionNote: "",
        approvedAt: null,
        expiresAt: null,
        revokedAt: null,
        createdAt: "2026-12-20T08:00:00Z",
        updatedAt: "2026-12-20T08:00:00Z",
      };

      const rowView = renderApp(
        <ul>
          <ApprovalRequestRow
            request={piiReq}
            isAdmin
            currentUserId={10}
            currentUserEmail="admin@example.com"
            activeTab="queue"
            locale="en"
            cancelingId={null}
            onStartDecision={vi.fn()}
            onCancelRequest={vi.fn()}
          />
        </ul>,
      );

      expect(screen.getByTestId("query-approval-sod-notice-301")).toBeVisible();
      expect(screen.getByTestId("query-approval-approve-301")).toBeDisabled();
      expect(screen.getByTestId("query-approval-reject-301")).toBeDisabled();
      expect(screen.getByTestId("query-approval-prod-301")).toBeVisible();
      rowView.unmount();

      // Empty database scope renders explicit allDatabases chip
      const chipView = renderApp(<AccessRequestScopeChips databaseName="" />);
      expect(screen.getByText(enMessages.queryApprovals.fields.allDatabases)).toBeVisible();
      chipView.unmount();

      // DecisionDialogForm shows PII plaintext reveal warning banner
      renderApp(
        <Dialog open>
          <DialogContent>
            <DecisionDialogForm
              decision={{ mode: "approve", request: piiReq }}
              onCancel={vi.fn()}
              onCompleted={vi.fn()}
            />
          </DialogContent>
        </Dialog>,
      );
      expect(screen.getByTestId("query-approval-pii-warning")).toBeVisible();
    });
  });

  describe("9. Controlled PaginationControls & SreTrendChart integer Y-axis ticks", () => {
    it("invokes onPageChange when clicking next page and renders only integer Y-axis ticks on count charts", async () => {
      const user = userEvent.setup();
      const onPageChange = vi.fn();

      const pgView = renderApp(
        <PaginationControls
          pageInfo={{
            page: 1,
            pageSize: 20,
            totalItems: 45,
            totalPages: 3,
            hasNextPage: true,
            hasPreviousPage: false,
          }}
          onPageChange={onPageChange}
        />,
      );

      await user.click(screen.getByRole("button", { name: enMessages.pagination.next }));
      expect(onPageChange).toHaveBeenCalledWith(2);
      pgView.unmount();

      // Count chart with peak = 1 MUST NOT render "0.5"
      renderApp(
        <SreTrendChart
          ariaLabel="Incidents opened"
          valueFormat="count"
          series={[
            {
              id: "opened",
              name: "Opened",
              points: [
                { label: "Mon", value: 0 },
                { label: "Tue", value: 1 },
              ],
            },
          ]}
        />,
      );
      const svg = screen.getByRole("img", { name: "Incidents opened" });
      expect(svg.textContent).not.toContain("0.5");
      expect(svg.textContent).toContain("0");
      expect(svg.textContent).toContain("1");
    });
  });
});
