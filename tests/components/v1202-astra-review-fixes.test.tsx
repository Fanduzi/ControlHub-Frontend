import { type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "@/messages/en.json";
import Link from "@/lib/link";
import { AppNavigationProvider } from "@/lib/router";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { consumePendingChangeSql } from "@/lib/byoa-sql-handoff";
import { QueryExecuteError } from "@/services/query-executions";
import type { ChangeRequest } from "@/types/change";
import type { ChangeSQLPrecheck } from "@/types/change-sql-precheck";
import type { DataExportTicket } from "@/types/data-export";
import type { Resource } from "@/types/resource";
import type { ChangeSQLExecutionPlan } from "@/types/sql-execution";
import type { SQLRolloutRun } from "@/types/v110-gitops-rollouts";

const {
  createChangeMock,
  patchChangeMock,
  getChangeMock,
  listChangesMock,
  listGovernanceWindowsMock,
  listChangeSqlPrechecksMock,
  listChangeSQLExecutionPlansMock,
  getSQLRolloutMock,
  pauseSQLRolloutMock,
  listDataExportsMock,
  getQueryTargetsMock,
  listRunbookExecutionsMock,
  listDiscoveryRunsMock,
  listResourcesMock,
  listEnvironmentsMock,
  listPublicTeamsMock,
} = vi.hoisted(() => ({
  createChangeMock: vi.fn(),
  patchChangeMock: vi.fn(),
  getChangeMock: vi.fn(),
  listChangesMock: vi.fn(),
  listGovernanceWindowsMock: vi.fn(),
  listChangeSqlPrechecksMock: vi.fn(),
  listChangeSQLExecutionPlansMock: vi.fn(),
  getSQLRolloutMock: vi.fn(),
  pauseSQLRolloutMock: vi.fn(),
  listDataExportsMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  listRunbookExecutionsMock: vi.fn(),
  listDiscoveryRunsMock: vi.fn(),
  listResourcesMock: vi.fn(),
  listEnvironmentsMock: vi.fn(),
  listPublicTeamsMock: vi.fn(),
}));

vi.mock("@/services/changes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/changes")>();
  return {
    ...actual,
    createChange: (...args: unknown[]) => createChangeMock(...args),
    patchChange: (...args: unknown[]) => patchChangeMock(...args),
    getChange: (...args: unknown[]) => getChangeMock(...args),
    listChanges: (...args: unknown[]) => listChangesMock(...args),
    listGovernanceWindows: (...args: unknown[]) =>
      listGovernanceWindowsMock(...args),
  };
});

vi.mock("@/services/change-sql-prechecks", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/change-sql-prechecks")>();
  return {
    ...actual,
    listChangeSqlPrechecks: (...args: unknown[]) =>
      listChangeSqlPrechecksMock(...args),
  };
});

vi.mock("@/services/sql-execution", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/sql-execution")>();
  return {
    ...actual,
    listChangeSQLExecutionPlans: (...args: unknown[]) =>
      listChangeSQLExecutionPlansMock(...args),
    listDBExecutionCredentials: vi.fn().mockResolvedValue({ items: [] }),
    listScopedDBExecutionCredentials: vi.fn().mockResolvedValue({ items: [] }),
  };
});

vi.mock("@/services/v110-gitops-rollouts", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/v110-gitops-rollouts")>();
  return {
    ...actual,
    getSQLRollout: (...args: unknown[]) => getSQLRolloutMock(...args),
    pauseSQLRollout: (...args: unknown[]) => pauseSQLRolloutMock(...args),
  };
});

vi.mock("@/services/data-exports", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/data-exports")>();
  return {
    ...actual,
    listDataExports: (...args: unknown[]) => listDataExportsMock(...args),
  };
});

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

vi.mock("@/services/runbooks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/runbooks")>();
  return {
    ...actual,
    listRunbookExecutions: (...args: unknown[]) =>
      listRunbookExecutionsMock(...args),
  };
});

vi.mock("@/services/sre", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/sre")>();
  return {
    ...actual,
    listDiscoveryRuns: (...args: unknown[]) => listDiscoveryRunsMock(...args),
  };
});

vi.mock("@/services/resources", () => ({
  listResources: (...args: unknown[]) => listResourcesMock(...args),
  getResourceById: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: (...args: unknown[]) => listEnvironmentsMock(...args),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: (...args: unknown[]) => listPublicTeamsMock(...args),
}));

import { PaginationControls } from "@/components/blocks/pagination-controls";
import { ChangeDetailView } from "@/components/changes/change-detail-page";
import { ChangeDetailSheet } from "@/components/changes/change-detail-sheet";
import { ChangeFormDialog } from "@/components/changes/change-form-dialog";
import { ChangeSqlPrecheckPanel } from "@/components/changes/change-sql-precheck-panel";
import { ChangeSqlReviewCard } from "@/components/changes/change-sql-review-card";
import { ChangesPage } from "@/components/changes/changes-page";
import { SqlRolloutDetailView } from "@/components/changes/rollouts/sql-rollout-detail-view";
import { DataExportsConsole } from "@/components/query/data-exports/data-exports-console";
import { ExecuteErrorPanel } from "@/components/query/worksheet-panels/worksheet-feedback-panels";
import { RunbookExecutionsPanel } from "@/components/runbooks/runbook-executions-panel";
import { DiscoveryRunsPanel } from "@/components/sre/discovery-runs-panel";

function renderApp(
  ui: ReactElement,
  options?: {
    route?: string;
    routePattern?: string;
    identity?: {
      userId: number;
      email: string;
      displayName?: string;
      role: string;
    };
  },
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const identity = options?.identity ?? {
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
      <IntlProvider locale="en" messages={enMessages}>
        <OperatorSessionProvider initialIdentity={identity}>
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
    id: 601,
    changeKey: "CHG-000601",
    title: "Add code column on orders",
    description: "Schema migration",
    changeType: "database_ddl",
    executionKind: "managed_sql",
    riskLevel: "high",
    status: "draft",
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
    requesterUserId: 10,
    requesterDisplayName: "Admin User",
    requesterEmail: "admin@example.com",
    approvedByUserId: null,
    approvedAt: null,
    approvalExpiresAt: null,
    rejectedByUserId: null,
    plannedStartAt: null,
    plannedEndAt: null,
    startedAt: null,
    completedAt: null,
    rollbackPlan: "ALTER TABLE orders DROP COLUMN code;",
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

function makeFullPlan(
  overrides: Partial<ChangeSQLExecutionPlan> = {},
): ChangeSQLExecutionPlan {
  return {
    id: 5,
    changeRequestId: 601,
    precheckId: 11,
    changeSpecSha256: "f".repeat(64),
    originalSqlSha256: "a".repeat(64),
    planSha256: "b".repeat(64),
    physicalEngine: "mysql",
    serverFlavor: "mysql",
    engineVersion: "8.0.40",
    targetResourceId: 101,
    targetEnvironmentTier: "production",
    databaseName: "shop_demo",
    schemaName: "",
    execCredentialId: 12,
    execCredentialPolicyVersion: 1,
    executionMode: "mysql_inplace",
    renderedSteps: [
      {
        ordinal: 1,
        kind: "mysql_inplace",
        databaseName: "shop_demo",
        tableName: "orders",
        renderedSql: "ALTER TABLE shop_demo.orders ADD COLUMN stale INT;",
      },
    ],
    bounds: {
      maxAffectedRows: 10000,
      statementTimeoutSec: 30,
      batchSize: 500,
      maxLagMs: 1000,
      cutoverRequired: false,
    },
    createdByUserId: 10,
    createdAt: "2026-12-20T08:06:00Z",
    ...overrides,
  };
}

describe("v1.20.2 Astra review fixes (#4-#13)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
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
    listChangeSQLExecutionPlansMock.mockResolvedValue({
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
    listGovernanceWindowsMock.mockResolvedValue({ items: [] });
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
    listPublicTeamsMock.mockResolvedValue({ items: [] });
    getQueryTargetsMock.mockResolvedValue({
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
    listDataExportsMock.mockResolvedValue({
      items: [],
      pagination: {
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
    vi.useRealTimers();
    window.sessionStorage.clear();
  });

  describe("#4 Superseded execution plan masking newer precheck SQL", () => {
    it("displays newer precheck SQL, shows stale-plan warning, and disables Submit in ReviewCard, DetailPage, and DetailSheet", async () => {
      const supersededChange = makeChange({
        id: 601,
        status: "draft",
        specSha256: "f".repeat(64),
        latestSqlPrecheck: {
          id: 12,
          engine: "mysql",
          sqlSha256: "c".repeat(64),
          statementCount: 1,
          riskLevel: "medium",
          hasCriticalFindings: false,
          findingCount: 0,
          liveCheckStatus: "succeeded",
          targetResourceId: 101,
          databaseName: "shop_demo",
          sqlText: "ALTER TABLE shop_demo.orders ADD COLUMN code VARCHAR(32);",
          changeSpecSha256: "f".repeat(64),
          createdByUserId: 10,
          createdAt: "2026-12-20T08:10:00Z",
        },
        latestSqlExecutionPlan: {
          id: 5,
          precheckId: 11, // Older precheck!
          executionMode: "mysql_inplace",
          databaseName: "shop_demo",
          planSha256: "b".repeat(64),
          renderedSteps: ["ALTER TABLE shop_demo.orders ADD COLUMN stale INT;"],
          createdAt: "2026-12-20T08:06:00Z",
        },
      });
      const staleFullPlan = makeFullPlan({ id: 5, precheckId: 11 });

      // 1. ChangeSqlReviewCard shows newer precheck SQL + stale warning (NOT stale compiled step)
      const cardView = renderApp(
        <ChangeSqlReviewCard
          change={supersededChange}
          latestExecutionPlan={staleFullPlan}
        />,
      );
      expect(screen.getByTestId("change-sql-review-payload")).toHaveTextContent(
        "ADD COLUMN code VARCHAR(32)",
      );
      expect(
        screen.getByTestId("change-sql-review-payload"),
      ).not.toHaveTextContent("ADD COLUMN stale");
      expect(screen.getByTestId("change-sql-review-stale")).toBeVisible();
      cardView.unmount();

      // 2. ChangeDetailPage disables Submit with superseded guard
      getChangeMock.mockResolvedValue(supersededChange);
      listChangeSQLExecutionPlansMock.mockResolvedValue({
        items: [staleFullPlan],
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

      const pageView = renderApp(<ChangeDetailView />, {
        route: "/changes/601",
        routePattern: "/changes/:id",
      });
      expect(await screen.findByTestId("change-sql-review-stale")).toBeVisible();
      expect(screen.getByTestId("change-sql-review-payload")).toHaveTextContent(
        "ADD COLUMN code VARCHAR(32)",
      );
      expect(screen.getByTestId("change-submit-readiness-guard")).toHaveTextContent(
        enMessages.changes.detail.submitGuardPlanSuperseded,
      );
      expect(screen.getByTestId("change-action-submit")).toBeDisabled();
      pageView.unmount();

      // 3. ChangeDetailSheet disables Submit with superseded guard
      const sheetView = renderApp(
        <ChangeDetailSheet
          changeId={601}
          open
          onOpenChange={vi.fn()}
          canMutate
          isAdmin
          onEditDraft={vi.fn()}
          onUpdated={vi.fn()}
        />,
      );
      expect(await screen.findByTestId("change-sql-review-stale")).toBeVisible();
      expect(screen.getByTestId("change-submit-readiness-guard")).toHaveTextContent(
        enMessages.changes.detail.submitGuardPlanSuperseded,
      );
      expect(screen.getByTestId("change-action-submit")).toBeDisabled();
      sheetView.unmount();

      // 4. Matching plan & specSha256 enables Submit and displays compiled SQL cleanly
      const currentChange = makeChange({
        ...supersededChange,
        latestSqlExecutionPlan: {
          id: 6,
          precheckId: 12,
          executionMode: "mysql_inplace",
          databaseName: "shop_demo",
          planSha256: "e".repeat(64),
          renderedSteps: [
            "ALTER TABLE shop_demo.orders ADD COLUMN code VARCHAR(32), ALGORITHM=INPLACE;",
          ],
          createdAt: "2026-12-20T08:12:00Z",
        },
      });
      const currentFullPlan = makeFullPlan({
        id: 6,
        precheckId: 12,
        changeSpecSha256: "f".repeat(64),
        renderedSteps: [
          {
            ordinal: 1,
            kind: "mysql_inplace",
            databaseName: "shop_demo",
            tableName: "orders",
            renderedSql:
              "ALTER TABLE shop_demo.orders ADD COLUMN code VARCHAR(32), ALGORITHM=INPLACE;",
          },
        ],
      });
      getChangeMock.mockResolvedValue(currentChange);
      listChangeSQLExecutionPlansMock.mockResolvedValue({
        items: [currentFullPlan],
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

      renderApp(<ChangeDetailView />, {
        route: "/changes/601",
        routePattern: "/changes/:id",
      });
      await waitFor(() =>
        expect(screen.getByTestId("change-sql-review-payload")).toHaveTextContent(
          "ALGORITHM=INPLACE",
        ),
      );
      expect(screen.queryByTestId("change-sql-review-stale")).toBeNull();
      expect(screen.getByTestId("change-action-submit")).toBeEnabled();
    });

    it("also marks plan superseded and disables Submit when change.specSha256 changed after plan compilation", async () => {
      const specDriftedChange = makeChange({
        id: 602,
        status: "draft",
        specSha256: "9".repeat(64),
        latestSqlPrecheck: {
          id: 12,
          engine: "mysql",
          sqlSha256: "c".repeat(64),
          statementCount: 1,
          riskLevel: "medium",
          hasCriticalFindings: false,
          findingCount: 0,
          liveCheckStatus: "succeeded",
          targetResourceId: 101,
          databaseName: "shop_demo",
          sqlText: "ALTER TABLE shop_demo.orders ADD COLUMN code VARCHAR(32);",
          changeSpecSha256: "f".repeat(64),
          createdByUserId: 10,
          createdAt: "2026-12-20T08:10:00Z",
        },
        latestSqlExecutionPlan: {
          id: 6,
          precheckId: 12,
          executionMode: "mysql_inplace",
          databaseName: "shop_demo",
          planSha256: "e".repeat(64),
          renderedSteps: [
            "ALTER TABLE shop_demo.orders ADD COLUMN stale_after_spec_edit INT;",
          ],
          createdAt: "2026-12-20T08:12:00Z",
        },
      });
      getChangeMock.mockResolvedValue(specDriftedChange);
      listChangeSQLExecutionPlansMock.mockResolvedValue({
        items: [makeFullPlan({ id: 6, precheckId: 12, changeSpecSha256: "f".repeat(64) })],
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

      renderApp(<ChangeDetailView />, {
        route: "/changes/602",
        routePattern: "/changes/:id",
      });
      expect(await screen.findByTestId("change-sql-review-stale")).toBeVisible();
      expect(screen.getByTestId("change-sql-review-payload")).toHaveTextContent(
        "ADD COLUMN code VARCHAR(32)",
      );
      expect(
        screen.getByTestId("change-sql-review-payload"),
      ).not.toHaveTextContent("stale_after_spec_edit");
      expect(screen.getByTestId("change-action-submit")).toBeDisabled();
    });
  });

  describe("#5 PostgreSQL write refusal change handoff (query_not_allowed)", () => {
    it("shows Managed SQL Change CTA on query_not_allowed for PG write statements and preserves database + schema", async () => {
      const user = userEvent.setup();
      const editorIdentity = {
        userId: 22,
        email: "editor@example.com",
        displayName: "Editor",
        role: "editor",
      };
      const editorScope = deriveOperatorStorageScope(editorIdentity)!;

      const pgWriteSql = "INSERT INTO e2e.items (id, name) VALUES (99, $$nope$$)";
      const view = renderApp(
        <ExecuteErrorPanel
          error={
            new QueryExecuteError(
              403,
              "query_not_allowed",
              "Write statement blocked by read-only PostgreSQL guard",
            )
          }
          onRetry={vi.fn()}
          targetId={106}
          targetEngine="postgresql"
          isSqlInsertTarget
          database="labdb"
          schema="e2e"
          statement={pgWriteSql}
        />,
        { identity: editorIdentity },
      );

      const cta = screen.getByTestId("query-error-create-change-sql");
      expect(cta).toBeVisible();
      await user.click(cta);

      const pending = consumePendingChangeSql(editorScope);
      expect(pending?.sql).toBe(pgWriteSql);
      expect(pending?.changeMeta).toMatchObject({
        source: "query_workbench",
        targetId: 106,
        engine: "postgresql",
        database: "labdb",
        schema: "e2e",
        executionKind: "managed_sql",
      });
      view.unmount();

      // Read-only CTE refused with query_not_allowed must NOT show write-change CTA
      const cteView = renderApp(
        <ExecuteErrorPanel
          error={new QueryExecuteError(403, "query_not_allowed", "Disallowed")}
          onRetry={vi.fn()}
          targetId={106}
          targetEngine="postgresql"
          isSqlInsertTarget
          database="labdb"
          schema="e2e"
          statement="WITH c AS (SELECT 1) SELECT * FROM c"
        />,
        { identity: editorIdentity },
      );
      expect(screen.queryByTestId("query-error-create-change-sql")).toBeNull();
      cteView.unmount();

      // Viewer role never sees write-change CTA
      renderApp(
        <ExecuteErrorPanel
          error={new QueryExecuteError(403, "query_not_allowed", "Blocked")}
          onRetry={vi.fn()}
          targetId={106}
          targetEngine="postgresql"
          isSqlInsertTarget
          database="labdb"
          schema="e2e"
          statement={pgWriteSql}
        />,
        {
          identity: {
            userId: 33,
            email: "viewer@example.com",
            role: "viewer",
          },
        },
      );
      expect(screen.queryByTestId("query-error-create-change-sql")).toBeNull();
    });
  });

  describe("#6 Switching saved managed_sql draft to non-SQL type & #7 PG missing database static precheck", () => {
    it("sends executionKind: manual in PATCH when switching planless managed_sql draft to deployment, and locks non-SQL types when plans exist", async () => {
      const user = userEvent.setup();
      const draftNoPlan = makeChange({
        id: 701,
        status: "draft",
        changeType: "database_ddl",
        executionKind: "managed_sql",
        latestSqlExecutionPlan: null,
        approvedSqlExecutionPlanId: null,
      });
      patchChangeMock.mockResolvedValueOnce({
        ...draftNoPlan,
        changeType: "deployment",
        executionKind: "manual",
      });

      const editView = renderApp(
        <ChangeFormDialog
          open
          onOpenChange={vi.fn()}
          editing={draftNoPlan}
          environments={[]}
          teams={[]}
          resources={[]}
          onSaved={vi.fn()}
        />,
      );

      await user.selectOptions(
        screen.getByTestId("change-type-select"),
        "deployment",
      );
      await user.click(screen.getByTestId("change-form-submit"));
      await waitFor(() => expect(patchChangeMock).toHaveBeenCalledTimes(1));
      expect(patchChangeMock).toHaveBeenCalledWith(
        701,
        expect.objectContaining({
          changeType: "deployment",
          executionKind: "manual",
        }),
      );
      editView.unmount();

      // With compiled plan, non-SQL options are disabled and lock hint is displayed
      const draftWithPlan = makeChange({
        id: 702,
        status: "draft",
        changeType: "database_ddl",
        executionKind: "managed_sql",
        latestSqlExecutionPlan: {
          id: 9,
          precheckId: 12,
          executionMode: "mysql_inplace",
          databaseName: "shop_demo",
          planSha256: "b".repeat(64),
          createdAt: "2026-12-20T08:06:00Z",
        },
      });
      renderApp(
        <ChangeFormDialog
          open
          onOpenChange={vi.fn()}
          editing={draftWithPlan}
          environments={[]}
          teams={[]}
          resources={[]}
          onSaved={vi.fn()}
        />,
      );

      const typeSelect = screen.getByTestId("change-type-select");
      expect(
        within(typeSelect).getByRole("option", {
          name: enMessages.changes.types.deployment,
        }),
      ).toBeDisabled();
      expect(
        within(typeSelect).getByRole("option", {
          name: enMessages.changes.types.database_ddl,
        }),
      ).toBeEnabled();
      expect(
        within(typeSelect).getByRole("option", {
          name: enMessages.changes.types.database_dml,
        }),
      ).toBeEnabled();
      expect(
        screen.getByTestId("change-type-compiled-plan-lock-hint"),
      ).toBeVisible();
    });

    it("omits nested sqlPrecheck.targetResourceId when creating a bound PostgreSQL draft without database name", async () => {
      const user = userEvent.setup();
      const created = makeChange({ id: 705, status: "draft", resourceId: 42 });
      createChangeMock.mockResolvedValueOnce(created);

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
            title: "VACUUM public.orders",
            sql: 'VACUUM (ANALYZE) "public"."orders";',
            changeType: "database_ddl",
            executionKind: "manual",
            engine: "postgresql",
            schema: "public",
            inventoryLabel: "pg-orders-prod",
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
          onSaved={vi.fn()}
        />,
      );

      // Must NOT substitute inventory label into database input, and shows static-only hint
      expect(screen.getByTestId("change-sql-database-input")).toHaveValue("");
      expect(
        screen.getByTestId("change-sql-pg-static-only-hint"),
      ).toBeVisible();

      await user.click(screen.getByTestId("change-form-submit"));
      await waitFor(() => expect(createChangeMock).toHaveBeenCalledTimes(1));

      const payload = createChangeMock.mock.calls[0]![0] as Record<
        string,
        unknown
      >;
      expect(payload.resourceId).toBe(42);
      expect(payload.sqlPrecheck).toEqual({
        engine: "postgresql",
        sql: 'VACUUM (ANALYZE) "public"."orders";',
        schema: "public",
      });
      expect(
        (payload.sqlPrecheck as Record<string, unknown>).targetResourceId,
      ).toBeUndefined();
      expect(
        (payload.sqlPrecheck as Record<string, unknown>).database,
      ).toBeUndefined();
    });
  });

  describe("#8 Late history hydration in ChangeSqlPrecheckPanel", () => {
    it("preserves user edits to engine, database, and schema when slow initial history GET resolves", async () => {
      const user = userEvent.setup();
      let resolveHistory!: (val: {
        items: ChangeSQLPrecheck[];
        pageInfo: {
          page: number;
          pageSize: number;
          totalItems: number;
          totalPages: number;
          hasNextPage: boolean;
          hasPreviousPage: boolean;
        };
      }) => void;
      listChangeSqlPrechecksMock.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveHistory = resolve;
        }),
      );

      renderApp(
        <ChangeSqlPrecheckPanel
          change={makeChange({
            status: "draft",
            resourceId: 101,
            latestSqlPrecheck: null,
          })}
          canMutate
        />,
      );

      // Edit engine, database, and schema BEFORE slow history GET returns
      await user.selectOptions(
        screen.getByTestId("sql-precheck-engine-select"),
        "postgresql",
      );
      await user.type(
        screen.getByTestId("sql-precheck-database-input"),
        "labdb",
      );
      await user.type(screen.getByTestId("sql-precheck-schema-input"), "e2e");

      // Release slow history GET containing an older MySQL precheck
      await act(async () => {
        resolveHistory({
          items: [
            {
              id: 1,
              changeRequestId: 601,
              changeSpecSha256: "f".repeat(64),
              engine: "mysql",
              targetResourceId: 101,
              targetEnvironmentTier: "production",
              databaseName: "legacy_mysql_db",
              schemaName: "",
              sqlText: "ALTER TABLE orders ADD INDEX idx_legacy (id);",
              sqlSha256: "a".repeat(64),
              statementCount: 1,
              riskLevel: "low",
              hasCriticalFindings: false,
              findingsTruncated: false,
              findings: [],
              liveCheckStatus: "succeeded",
              impact: null,
              createdByUserId: 10,
              createdAt: "2026-12-20T08:00:00Z",
            },
          ],
          pageInfo: {
            page: 1,
            pageSize: 20,
            totalItems: 1,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        });
      });

      // Untouched SQL hydrated cleanly, while edited engine/database/schema MUST NOT be overwritten!
      await waitFor(() =>
        expect(screen.getByTestId("sql-precheck-sql-input")).toHaveValue(
          "ALTER TABLE orders ADD INDEX idx_legacy (id);",
        ),
      );
      expect(screen.getByTestId("sql-precheck-engine-select")).toHaveValue(
        "postgresql",
      );
      expect(screen.getByTestId("sql-precheck-database-input")).toHaveValue(
        "labdb",
      );
      expect(screen.getByTestId("sql-precheck-schema-input")).toHaveValue(
        "e2e",
      );
    });
  });

  describe("#10 In-flight rollout poll never overwrites successful Pause & respects document visibility", () => {
    function makeActiveRollout(
      overrides: Partial<SQLRolloutRun> = {},
    ): SQLRolloutRun {
      return {
        id: 88,
        runKey: "RLT-000088",
        pipelineId: 5,
        pipelineName: "Orders Canary",
        owningTeamId: 2,
        owningTeamName: "Core DBA",
        title: "Add orders index",
        description: "Rolling out index",
        changeType: "database_ddl",
        riskLevel: "high",
        sqlSha256: "c".repeat(64),
        sourceKind: "manual",
        status: "in_progress",
        currentStageOrdinal: 1,
        stageCount: 1,
        createdByUserId: 2,
        createdByDisplayName: "Alice Editor",
        version: 2,
        createdAt: "2026-12-20T08:00:00Z",
        updatedAt: "2026-12-20T08:05:00Z",
        stages: [
          {
            stageOrdinal: 1,
            stageName: "Production",
            stageMode: "sequential",
            touchesProduction: true,
            allCompiled: true,
            allApproved: true,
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
                changeStatus: "executing",
                executionStatus: "running",
                latestPrecheckId: 9,
                latestPlanId: 3,
              },
            ],
          },
        ],
        ...overrides,
      };
    }

    it("ignores an older in-flight poll response that resolves after Pause succeeds and pauses polling when document is hidden", async () => {
      vi.useFakeTimers();
      const activeRunV2 = makeActiveRollout({ status: "in_progress", version: 2 });
      const pausedRunV3 = makeActiveRollout({
        status: "paused",
        pausedReason: "Holding after canary",
        version: 3,
      });

      let resolveStalePoll!: (val: SQLRolloutRun) => void;
      getSQLRolloutMock
        .mockResolvedValueOnce(activeRunV2)
        .mockImplementationOnce(
          () =>
            new Promise<SQLRolloutRun>((resolve) => {
              resolveStalePoll = resolve;
            }),
        );
      pauseSQLRolloutMock.mockResolvedValueOnce(pausedRunV3);

      renderApp(<SqlRolloutDetailView />, {
        route: "/changes/rollouts/88",
        routePattern: "/changes/rollouts/:id",
      });

      // Flush initial load microtasks
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByTestId("rollout-pause-button")).toBeVisible();
      expect(getSQLRolloutMock).toHaveBeenCalledTimes(1);

      // Advance 3s to trigger poll #2 (which stays in-flight)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(getSQLRolloutMock).toHaveBeenCalledTimes(2);

      // Click Pause while poll #2 is in-flight -> resolves to paused v3
      await act(async () => {
        fireEvent.click(screen.getByTestId("rollout-pause-button"));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(screen.getByTestId("rollout-paused-banner")).toBeVisible();
      expect(screen.getByTestId("rollout-resume-button")).toBeVisible();

      // Release the older in-flight poll #2 returning in_progress v2
      await act(async () => {
        resolveStalePoll(activeRunV2);
        await Promise.resolve();
      });

      // Screen MUST remain Paused (never reverted to in_progress!)
      expect(screen.getByTestId("rollout-paused-banner")).toBeVisible();
      expect(screen.getByTestId("rollout-resume-button")).toBeVisible();
      expect(screen.queryByTestId("rollout-pause-button")).toBeNull();

      // Hidden tab must suppress polling GETs
      const originalVis = Object.getOwnPropertyDescriptor(
        Document.prototype,
        "visibilityState",
      );
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      const callsBeforeHidden = getSQLRolloutMock.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(getSQLRolloutMock).toHaveBeenCalledTimes(callsBeforeHidden);
      if (originalVis) {
        Object.defineProperty(Document.prototype, "visibilityState", originalVis);
      } else {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => "visible",
        });
      }
    });
  });

  describe("#12 Clearing ?status= resets filters in ChangesPage & DataExportsConsole while preserving manual selection", () => {
    it("resets ChangesPage status filter when navigating from /changes?status=pending_approval to /changes, and keeps manual selection", async () => {
      const user = userEvent.setup();
      renderApp(
        <>
          <Link href="/changes" data-testid="plain-changes-link">
            Plain Changes
          </Link>
          <ChangesPage />
        </>,
        { route: "/changes?status=pending_approval" },
      );

      const statusSelect = await screen.findByTestId("changes-status-filter");
      expect(statusSelect).toHaveValue("pending_approval");

      // Navigating to plain /changes resets filter back to unfiltered ""
      await user.click(screen.getByTestId("plain-changes-link"));
      await waitFor(() => expect(statusSelect).toHaveValue(""));

      // Manual dropdown selection when URL didn't change is preserved
      await user.selectOptions(statusSelect, "approved");
      expect(statusSelect).toHaveValue("approved");
    });

    it("resets DataExportsConsole status filter when navigating from /query/exports?status=pending_approval to /query/exports", async () => {
      const user = userEvent.setup();
      const pendingTicket: DataExportTicket = {
        id: 51,
        targetResourceId: 101,
        targetDisplayName: "prod-mysql-01",
        targetEnvironment: "Production",
        targetTier: "production",
        engine: "mysql",
        databaseName: "orders",
        statementSha256: "a".repeat(64),
        statementPreview: "SELECT 1",
        specSha256: "b".repeat(64),
        format: "csv",
        maxRows: 1000,
        maskingMode: "redact_masked",
        ttlHours: 24,
        maxDownloads: 1,
        reason: "Audit",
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
        canCancel: true,
        canRevoke: false,
        canDownload: false,
        requiresStepUpTotp: false,
        version: 1,
        createdAt: "2026-12-20T08:00:00Z",
        updatedAt: "2026-12-20T08:00:00Z",
      };
      listDataExportsMock.mockResolvedValue({
        items: [pendingTicket],
        pagination: {
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

      renderApp(
        <>
          <Link href="/query/exports" data-testid="plain-exports-link">
            Plain Exports
          </Link>
          <DataExportsConsole />
        </>,
        { route: "/query/exports?status=pending_approval" },
      );

      const statusCombobox = await screen.findByRole("combobox", {
        name: enMessages.dataExports.filters.statusLabel,
      });
      expect(statusCombobox).toHaveTextContent(
        enMessages.dataExports.status.pending_approval,
      );

      // Clicking plain sidebar link resets filter back to All statuses ("all")
      await user.click(screen.getByTestId("plain-exports-link"));
      await waitFor(() =>
        expect(statusCombobox).toHaveTextContent(
          enMessages.dataExports.filters.allStatuses,
        ),
      );
      await waitFor(() => {
        const lastTableCall = listDataExportsMock.mock.calls
          .map((c) => c[0] as Record<string, unknown> | undefined)
          .filter((p) => p?.pageSize !== 1)
          .at(-1);
        expect(lastTableCall?.status).toBeUndefined();
      });
    });
  });

  describe("#13 Controlled pagination page-size selector", () => {
    it("hides page-size Select when PaginationControls has onPageChange without onPageSizeChange", () => {
      const view = renderApp(
        <PaginationControls
          pageInfo={{
            page: 2,
            pageSize: 20,
            totalItems: 50,
            totalPages: 3,
            hasNextPage: true,
            hasPreviousPage: true,
          }}
          onPageChange={vi.fn()}
        />,
      );
      expect(
        screen.queryByRole("combobox", {
          name: enMessages.pagination.pageSize,
        }),
      ).toBeNull();
      view.unmount();

      const onPageSizeChange = vi.fn();
      renderApp(
        <PaginationControls
          pageInfo={{
            page: 2,
            pageSize: 20,
            totalItems: 50,
            totalPages: 3,
            hasNextPage: true,
            hasPreviousPage: true,
          }}
          onPageChange={vi.fn()}
          onPageSizeChange={onPageSizeChange}
        />,
      );
      expect(
        screen.getByRole("combobox", { name: enMessages.pagination.pageSize }),
      ).toBeVisible();
    });

    it("wires onPageSizeChange into RunbookExecutionsPanel and DiscoveryRunsPanel (updates pageSize & resets page to 1)", async () => {
      const user = userEvent.setup();
      listRunbookExecutionsMock.mockImplementation(
        async (params: { page?: number; pageSize?: number }) => ({
          items: [
            {
              id: 1,
              executionKey: "RBX-0001",
              runbookId: 5,
              runbookName: "Restart Worker",
              runbookVersion: 1,
              actionKind: "webhook_call",
              status: "succeeded",
              httpStatus: 200,
              params: {},
              paramsSha256: "a".repeat(64),
              requestedByUserId: 10,
              targetId: 1,
              targetVersion: 1,
              createdAt: "2026-12-20T08:00:00Z",
              updatedAt: "2026-12-20T08:01:00Z",
            },
          ],
          pageInfo: {
            page: params.page ?? 1,
            pageSize: params.pageSize ?? 20,
            totalItems: 60,
            totalPages: Math.ceil(60 / (params.pageSize ?? 20)),
            hasNextPage: (params.page ?? 1) < Math.ceil(60 / (params.pageSize ?? 20)),
            hasPreviousPage: (params.page ?? 1) > 1,
          },
        }),
      );

      const rbView = renderApp(
        <RunbookExecutionsPanel canMutate isAdmin />,
      );
      await waitFor(() =>
        expect(screen.getByTestId("execution-row-1")).toBeVisible(),
      );
      // Go to page 2 first, then change page size to 50 -> resets to page 1 with pageSize: 50
      await user.click(
        screen.getByRole("button", { name: enMessages.pagination.next }),
      );
      await waitFor(() =>
        expect(listRunbookExecutionsMock).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 2, pageSize: 20 }),
          expect.any(Object),
        ),
      );
      await user.click(
        screen.getByRole("combobox", { name: enMessages.pagination.pageSize }),
      );
      await user.click(await screen.findByRole("option", { name: "50 / page" }));
      await waitFor(() =>
        expect(listRunbookExecutionsMock).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 1, pageSize: 50 }),
          expect.any(Object),
        ),
      );
      rbView.unmount();

      // DiscoveryRunsPanel
      listDiscoveryRunsMock.mockImplementation(
        async (params: { page?: number; pageSize?: number }) => ({
          items: [
            {
              id: 10,
              batchScanId: "scan-10",
              source: "k8s",
              principalName: "k8s-collector",
              environmentName: "Production",
              collectorScanResult: "complete",
              discoveredCount: 5,
              createdCount: 1,
              updatedCount: 4,
              omittedCount: 0,
              skippedCount: 0,
              status: "completed",
              completedAt: "2026-12-20T08:00:00Z",
            },
          ],
          pageInfo: {
            page: params.page ?? 1,
            pageSize: params.pageSize ?? 10,
            totalItems: 60,
            totalPages: Math.ceil(60 / (params.pageSize ?? 10)),
            hasNextPage: (params.page ?? 1) < Math.ceil(60 / (params.pageSize ?? 10)),
            hasPreviousPage: (params.page ?? 1) > 1,
          },
        }),
      );

      renderApp(<DiscoveryRunsPanel />);
      await waitFor(() =>
        expect(screen.getByTestId("discovery-run-row-10")).toBeVisible(),
      );
      await user.click(
        screen.getByRole("button", { name: enMessages.pagination.next }),
      );
      await waitFor(() =>
        expect(listDiscoveryRunsMock).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 2, pageSize: 10 }),
          expect.any(Object),
        ),
      );
      await user.click(
        screen.getByRole("combobox", { name: enMessages.pagination.pageSize }),
      );
      await user.click(await screen.findByRole("option", { name: "50 / page" }));
      await waitFor(() =>
        expect(listDiscoveryRunsMock).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 1, pageSize: 50 }),
          expect.any(Object),
        ),
      );
    });
  });
});
