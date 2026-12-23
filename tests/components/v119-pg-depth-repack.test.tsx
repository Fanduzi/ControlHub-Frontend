import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { configure, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetAdvisor,
  mockExecuteRemediation,
  mockListScopedExecCreds,
  mockListExecPlans,
  mockCompileExecPlan,
  mockGetExec,
  mockControlExec,
  mockListPrechecks,
  mockCreateRunner,
} = vi.hoisted(() => ({
  mockGetAdvisor: vi.fn(),
  mockExecuteRemediation: vi.fn(),
  mockListScopedExecCreds: vi.fn(),
  mockListExecPlans: vi.fn(),
  mockCompileExecPlan: vi.fn(),
  mockGetExec: vi.fn(),
  mockControlExec: vi.fn(),
  mockListPrechecks: vi.fn(),
  mockCreateRunner: vi.fn(),
}));

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-diagnostics")
  >("@/services/db-diagnostics");
  return {
    ...actual,
    getDatabasePGMaintenanceAdvisor: (...args: unknown[]) =>
      mockGetAdvisor(...args),
    executeDatabaseRemediation: (...args: unknown[]) =>
      mockExecuteRemediation(...args),
  };
});

vi.mock("@/services/sql-execution", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/sql-execution")
  >("@/services/sql-execution");
  return {
    ...actual,
    listScopedDBExecutionCredentials: (...args: unknown[]) =>
      mockListScopedExecCreds(...args),
    listDBExecutionCredentials: (...args: unknown[]) =>
      mockListScopedExecCreds(...args),
    listChangeSQLExecutionPlans: (...args: unknown[]) =>
      mockListExecPlans(...args),
    compileChangeSQLExecutionPlan: (...args: unknown[]) =>
      mockCompileExecPlan(...args),
    getChangeSQLExecution: (...args: unknown[]) => mockGetExec(...args),
    controlChangeSQLExecution: (...args: unknown[]) => mockControlExec(...args),
    createDBDDLRunner: (...args: unknown[]) => mockCreateRunner(...args),
  };
});

vi.mock("@/services/change-sql-prechecks", () => ({
  listChangeSqlPrechecks: (...args: unknown[]) => mockListPrechecks(...args),
}));

vi.mock("@/services/resources", async () => {
  const actual = await vi.importActual<typeof import("@/services/resources")>(
    "@/services/resources",
  );
  return {
    ...actual,
    listAllResources: vi.fn().mockResolvedValue([]),
    listResources: vi.fn().mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    }),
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

vi.mock("@/services/teams", async () => {
  const actual = await vi.importActual<typeof import("@/services/teams")>(
    "@/services/teams",
  );
  return {
    ...actual,
    listPublicTeams: vi.fn().mockResolvedValue({ items: [] }),
  };
});

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

import { ChangeFormDialog } from "@/components/changes/change-form-dialog";
import { ChangesPage } from "@/components/changes/changes-page";
import { ChangeSqlExecutionPanel } from "@/components/changes/sql-execution/change-sql-execution-panel";
import {
  areRfc3339NanoInstantsEqual,
  parseRfc3339NanoInstant,
} from "@/components/db-diagnostics/db-diag-badges";
import { DBDiagPGAdvisorTab } from "@/components/db-diagnostics/db-diag-pg-advisor-tab";
import { DBDiagRemediationModal } from "@/components/db-diagnostics/db-diag-remediation-modal";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { ExplainPanel } from "@/components/query/query-explain-panel";
import { QueryGovernancePanel } from "@/components/query/query-governance-panel";
import { ReadyWorksheet } from "@/components/query/query-worksheet-panels";
import { executeErrorCopyCode } from "@/components/query/result-table/result-helpers";
import { DBDDLRunnersTab } from "@/components/settings/db-execution/db-ddl-runners-tab";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  consumePendingChangeSql,
  consumePendingSqlExecPlanDraft,
  savePendingChangeSql,
  savePendingSqlExecPlanDraft,
} from "@/lib/byoa-sql-handoff";
import { CONTROLLED_ERROR_CODES } from "@/lib/controlled-error-codes";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { deriveGovernanceReadinessFromTarget } from "@/lib/query-target-display";
import { AppNavigationProvider } from "@/lib/router";
import { SchemaCatalog } from "@/lib/schema-catalog";
import {
  useWorksheetSessionVersion,
  WorksheetSession,
} from "@/lib/worksheet-session";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import packageJson from "@/package.json";
import { FALLBACK_RELEASE_TAG } from "@/services/agent-bridge";
import { createChange } from "@/services/changes";
import { QueryExecuteError } from "@/services/query-executions";
import { listResources } from "@/services/resources";
import type { ChangeRequest } from "@/types/change";
import type {
  DBDiagSessionItem,
  PGMaintenanceAdvisorResponse,
} from "@/types/db-diagnostics";
import type { OperatorSessionIdentity } from "@/types/operator-session";
import type { QueryTarget } from "@/types/query-target";
import type { Resource } from "@/types/resource";
import type {
  ChangeSQLExecution,
  ChangeSQLExecutionPlan,
  DBDDLRunner,
  ScopedDBExecCredential,
} from "@/types/sql-execution";

vi.mock("@/services/changes", async () => {
  const actual = await vi.importActual<typeof import("@/services/changes")>(
    "@/services/changes",
  );
  return {
    ...actual,
    createChange: vi.fn(),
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
  };
});

const ADMIN_OPERATOR: OperatorSessionIdentity = {
  userId: 1,
  email: "admin@controlhub.local",
  displayName: "Admin",
  role: "admin",
};

const EDITOR_OPERATOR: OperatorSessionIdentity = {
  userId: 101,
  email: "editor@controlhub.local",
  displayName: "Editor",
  role: "editor",
};

const ADMIN_SCOPE = deriveOperatorStorageScope(ADMIN_OPERATOR)!;
const EDITOR_SCOPE = deriveOperatorStorageScope(EDITOR_OPERATOR)!;

function LocationObserver() {
  const loc = useLocation();
  return (
    <div data-testid="current-location">
      {loc.pathname}
      {loc.search}
    </div>
  );
}

function renderApp(
  ui: React.ReactNode,
  options?: {
    identity?: OperatorSessionIdentity;
    locale?: "zh-CN" | "en";
    initialEntry?: string;
  },
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const locale = options?.locale ?? "zh-CN";
  const messages = locale === "en" ? enMessages : zhMessages;

  return render(
    <QueryClientProvider client={queryClient}>
      <IntlProvider locale={locale} messages={messages}>
        <OperatorSessionProvider
          initialIdentity={options?.identity ?? ADMIN_OPERATOR}
        >
          <MemoryRouter
            initialEntries={[
              options?.initialEntry ?? "/databases/42/diagnostics",
            ]}
          >
            <AppNavigationProvider>
              <Routes>
                <Route
                  path="*"
                  element={
                    <>
                      {ui}
                      <LocationObserver />
                    </>
                  }
                />
              </Routes>
            </AppNavigationProvider>
          </MemoryRouter>
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

function buildDepthAdvisorResponse(
  overrides: Partial<PGMaintenanceAdvisorResponse> = {},
): PGMaintenanceAdvisorResponse {
  return {
    databaseId: 42,
    databaseName: "instance42",
    catalogDatabase: "orders_prod_pg",
    engine: "postgresql",
    collectedAt: "2026-12-17T12:00:00Z",
    detailRedactedByScope: false,
    summary: {
      tablesAnalyzed: 35,
      bloatWarningCount: 1,
      bloatCriticalCount: 1,
      unusedIndexCount: 0,
      unusedIndexReclaimableBytes: 0,
      seqScanHotspotCount: 0,
    },
    tables: [
      {
        schemaName: "public",
        tableName: "orders",
        liveTuples: 900_000,
        deadTuples: 450_000,
        deadTupleRatioPct: 33.3,
        tableSizeBytes: 268_435_456, // 256 MB
        seqScan: 15,
        idxScan: 88_000,
        lastVacuumAt: null,
        lastAutovacuumAt: "2026-12-16T08:00:00Z",
        lastAnalyzeAt: "2026-12-16T08:05:00Z",
        severity: "critical",
        recommendedAction: "vacuum_analyze",
        suggestedSql: 'VACUUM (ANALYZE) "public"."orders";',
        hasPrimaryOrUniqueKey: true,
        repackEligible: true,
        repackTarget: '"public"."orders"',
      },
      {
        schemaName: "public",
        tableName: "audit_logs_no_pk",
        liveTuples: 200_000,
        deadTuples: 80_000,
        deadTupleRatioPct: 28.6,
        tableSizeBytes: 134_217_728,
        seqScan: 10,
        idxScan: 1000,
        lastVacuumAt: null,
        lastAutovacuumAt: null,
        lastAnalyzeAt: null,
        severity: "critical",
        recommendedAction: "vacuum_analyze",
        suggestedSql: 'VACUUM (ANALYZE) "public"."audit_logs_no_pk";',
        hasPrimaryOrUniqueKey: false,
        repackEligible: false,
      },
    ],
    unusedIndexes: [],
    seqScanHotspots: [],
    xidHealth: {
      xidAge: 1_240_000_000,
      xidWraparoundPct: 57.7,
      xidFreezeMaxAge: 200_000_000,
      mxidAge: 810_000_000,
      mxidWraparoundPct: 37.7,
      mxidFreezeMaxAge: 400_000_000,
      status: "warning",
      topFreezeAgeTables: [
        {
          schemaName: "public",
          tableName: "ledger_entries",
          xidAge: 1_240_000_000,
          mxidAge: 520_000_000,
          tableSizeBytes: 1_073_741_824,
          suggestedSql: 'VACUUM (FREEZE, ANALYZE) "public"."ledger_entries";',
        },
      ],
    },
    idleInTxSummary: {
      idleInTxCount: 2,
      maxIdleInTxSec: 920,
      oldestXminAgeSec: 920,
      status: "critical",
      sessions: [
        {
          pid: 48210,
          backendStart: "2026-12-17T10:15:30Z",
          usename: "checkout_app",
          applicationName: "checkout-worker",
          state: "idle in transaction",
          xactDurationSec: 950,
          idleDurationSec: 920,
          holdingBackendXmin: true,
          queryPreview: "UPDATE orders SET status = $1 WHERE id = $2",
        },
      ],
    },
    ...overrides,
  };
}

function buildPgChange(overrides: Partial<ChangeRequest> = {}): ChangeRequest {
  return {
    id: 77,
    changeKey: "CHG-2026-0077",
    title: "PostgreSQL Online Compaction: pg_repack public.orders",
    description: 'REPACK TABLE "public"."orders";',
    changeType: "database_ddl",
    executionKind: "managed_sql",
    riskLevel: "medium",
    status: "draft",
    resourceId: 42,
    scopeEnvironmentId: 1,
    scopeOwnerId: 1,
    owningTeamId: 1,
    plannedStartAt: null,
    plannedEndAt: null,
    rollbackPlan: null,
    specSha256: "e".repeat(64),
    approvedSqlPrecheckId: null,
    approvedSqlExecutionPlanId: null,
    latestSqlPrecheck: null,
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
    createdAt: "2026-12-17T12:00:00Z",
    updatedAt: "2026-12-17T12:00:00Z",
    environmentName: "Production",
    environmentTier: "production",
    owningTeamName: "DBA Team",
    ...overrides,
  };
}

function buildPgQueryTarget(
  overrides: Partial<QueryTarget> = {},
): QueryTarget {
  return {
    resourceId: 42,
    resourceName: "orders-pg-primary",
    displayName: "Orders PG Primary",
    resourceType: "database_instance",
    connectionContext: {
      environment: "Production",
      owner: "DBA",
      engine: "postgresql",
      host: "10.0.1.42",
      port: 5432,
    },
    capability: {
      queryKind: "sql",
      editorMode: "sql",
      languageLabel: "PostgreSQL",
    },
    readiness: "credential_required",
    missingFields: ["readonlyCredential"],
    governance: {
      executionEnabled: false,
      credentialState: "missing_readonly_credential",
      auditRequired: true,
      safetyState: "credential_missing",
      safetyNote: "Stale target-level state",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: true,
      export: true,
      saveSheet: true,
      requestAccess: true,
    },
    schemaPreview: [],
    ...overrides,
  };
}

function makeErrorsTranslator(messages: typeof enMessages) {
  const errors = messages.errors as {
    codes: Record<string, string>;
    unknownCode: string;
    unavailable: string;
    auth: string;
  };
  const t = ((key: string, values?: Record<string, string>) => {
    if (key.startsWith("codes.")) {
      return errors.codes[key.slice("codes.".length)] ?? key;
    }
    if (key === "unknownCode") {
      return errors.unknownCode.replace("{code}", values?.code ?? "");
    }
    if (key === "unavailable") return errors.unavailable;
    if (key === "auth") return errors.auth;
    return key;
  }) as ((key: string, values?: Record<string, string>) => string) & {
    has: (key: string) => boolean;
  };
  t.has = (key: string) => {
    if (key.startsWith("codes.")) {
      return Boolean(errors.codes[key.slice("codes.".length)]);
    }
    return key in errors;
  };
  return t;
}

describe("ControlHub v1.19.0 — PG Deep Diagnostics, pg_repack Drafting & #147 Polish", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.clearAllMocks();
    mockListPrechecks.mockResolvedValue({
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
    window.localStorage.clear();
  });

  it("pins package.json and agent-bridge FALLBACK_RELEASE_TAG to valid semver release versions", () => {
    expect(packageJson.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(FALLBACK_RELEASE_TAG).toMatch(/^v\d+\.\d+\.\d+$/);
  });

  describe("1. PG Maintenance Advisor — XID/MultiXact Radar, Freeze-Age Drafting & Scope Redaction", () => {
    it("renders XID/MultiXact wraparound radar KPI card and drafts VACUUM (FREEZE, ANALYZE) change", async () => {
      const user = userEvent.setup();
      mockGetAdvisor.mockResolvedValueOnce(buildDepthAdvisorResponse());

      renderApp(<DBDiagPGAdvisorTab resourceId={42} />, {
        identity: EDITOR_OPERATOR,
        locale: "zh-CN",
      });

      expect(
        await screen.findByTestId("pg-advisor-xid-radar-card"),
      ).toBeVisible();
      expect(
        screen.getByTestId("pg-advisor-xid-wraparound-pct"),
      ).toHaveTextContent("57.7%");
      expect(
        screen.getByTestId("pg-advisor-mxid-wraparound-pct"),
      ).toHaveTextContent("37.7%");
      expect(screen.getByTestId("pg-advisor-xid-status")).toHaveAttribute(
        "data-severity",
        "warning",
      );

      expect(
        screen.getByTestId("pg-advisor-freeze-age-table"),
      ).toHaveTextContent("public.ledger_entries");

      await user.click(
        screen.getByTestId("pg-advisor-freeze-vacuum-btn-public.ledger_entries"),
      );
      expect(screen.getByTestId("current-location")).toHaveTextContent(
        "/changes?newChange=1",
      );

      const handoff = consumePendingChangeSql(EDITOR_SCOPE);
      expect(handoff?.sql).toBe(
        'VACUUM (FREEZE, ANALYZE) "public"."ledger_entries";',
      );
      expect(handoff?.changeMeta).toEqual({
        source: "pg_advisor",
        targetId: 42,
        engine: "postgresql",
        database: "orders_prod_pg",
        schema: "public",
        inventoryLabel: "instance42",
        title:
          "PostgreSQL 回卷维护：VACUUM (FREEZE, ANALYZE) public.ledger_entries",
        executionKind: "manual",
      });
    });

    it("never leaks inventory label as execution database and carries real catalogDatabase into manual freeze instructions", async () => {
      const user = userEvent.setup();
      // Case A: catalogDatabase absent -> handoff MUST omit database (never use inventory label "instance42")
      mockGetAdvisor.mockResolvedValueOnce(
        buildDepthAdvisorResponse({
          databaseName: "instance42",
          catalogDatabase: undefined,
        }),
      );

      const { unmount } = renderApp(<DBDiagPGAdvisorTab resourceId={42} />, {
        identity: EDITOR_OPERATOR,
        locale: "en",
      });

      await user.click(
        await screen.findByTestId("pg-advisor-repack-btn-public.orders"),
      );
      const pendingNoCatalog = consumePendingChangeSql(EDITOR_SCOPE);
      expect(pendingNoCatalog?.changeMeta?.database).toBeUndefined();
      expect(pendingNoCatalog?.changeMeta?.inventoryLabel).toBe("instance42");
      unmount();

      // Case B: manual freeze handoff with catalogDatabase="ledger" & inventoryLabel="instance42"
      // carries both distinctly into ChangesPage form instructions
      savePendingChangeSql(
        'VACUUM (FREEZE, ANALYZE) "public"."ledger_entries";',
        EDITOR_SCOPE,
        {
          targetId: 42,
          database: "ledger",
          inventoryLabel: "instance42",
          title:
            "PostgreSQL Wraparound Maintenance: VACUUM (FREEZE, ANALYZE) public.ledger_entries",
          executionKind: "manual",
        },
      );

      renderApp(<ChangesPage />, {
        identity: EDITOR_OPERATOR,
        locale: "en",
        initialEntry: "/changes?newChange=1",
      });

      const sqlInput = await screen.findByTestId("change-sql-input");
      expect(sqlInput).toHaveValue(
        'VACUUM (FREEZE, ANALYZE) "public"."ledger_entries";',
      );
      expect(screen.getByTestId("change-sql-database-input")).toHaveValue("ledger");
      expect(
        screen.getByTestId("change-manual-db-context-notice"),
      ).toHaveTextContent("ledger");
      expect(
        screen.getByTestId("change-manual-db-context-notice"),
      ).toHaveTextContent("instance42");
    });

    it("respects detailRedactedByScope by keeping aggregate radar & idle counts visible while redacting table/session rows", async () => {
      mockGetAdvisor.mockResolvedValueOnce(
        buildDepthAdvisorResponse({ detailRedactedByScope: true }),
      );

      renderApp(<DBDiagPGAdvisorTab resourceId={42} />, {
        identity: EDITOR_OPERATOR,
      });

      expect(
        await screen.findByTestId("pg-advisor-xid-radar-card"),
      ).toBeVisible();
      expect(
        screen.getByTestId("pg-advisor-idle-in-tx-count"),
      ).toHaveTextContent("2");
      expect(
        screen.getByTestId("pg-advisor-redacted-banner"),
      ).toBeVisible();
      expect(
        screen.getByTestId("pg-advisor-idle-in-tx-redacted"),
      ).toBeVisible();

      expect(screen.queryByTestId("pg-advisor-freeze-age-table")).toBeNull();
      expect(screen.queryByTestId("pg-advisor-idle-in-tx-table")).toBeNull();
      expect(screen.queryByText("checkout_app")).toBeNull();
      expect(screen.queryByText("public.ledger_entries")).toBeNull();
    });
  });

  describe("2. idle in transaction Card & Controlled pg_terminate_backend Handoff", () => {
    it("renders idle-in-tx KPIs/rows with holdingBackendXmin badge and opens remediation modal with exact (pid, backendStart)", async () => {
      const user = userEvent.setup();
      mockGetAdvisor.mockResolvedValueOnce(buildDepthAdvisorResponse());
      mockExecuteRemediation.mockResolvedValueOnce({
        id: 501,
        actionKey: "REM-2026-0501",
        idempotencyKey: "rem-42-test",
        resourceId: 42,
        targetGeneration: 1,
        engine: "postgresql",
        actionKind: "pg_terminate_backend",
        targetSessionRef: "48210",
        fingerprintJson: {
          sessionId: "48210",
          backendStart: "2026-12-17T10:15:30Z",
        },
        reason: "Terminate idle-in-transaction session blocking autovacuum",
        actorUserId: 1,
        stepUpProofRef: "totp-verified",
        status: "observed_ended",
        outcomeCode: null,
        outcomeSummary: "pg_terminate_backend succeeded and backend exited.",
        linkedIncidentId: null,
        createdAt: "2026-12-17T12:01:00Z",
        updatedAt: "2026-12-17T12:01:02Z",
      });

      const overviewSessions: DBDiagSessionItem[] = [
        {
          sessionId: "48210",
          threadId: null,
          dbUser: "checkout_app",
          host: "10.2.3.4",
          dbName: "orders_prod_pg",
          command: "idle in transaction",
          state: "idle in transaction",
          timeSec: 920,
          trxId: null,
          trxAgeSec: 950,
          rowsLocked: null,
          rowsModified: null,
          lockType: null,
          lockMode: null,
          lockStatus: null,
          objectSchema: null,
          objectName: null,
          indexName: null,
          blockingSessionId: null,
          isRootBlocker: true,
          blockedCount: 0,
          waitAgeMs: null,
          actionable: true,
          backendStart: "2026-12-17T10:15:30Z",
          observationHandle: "cv1.sealed-handle-48210-exact",
        },
      ];

      renderApp(
        <DBDiagPGAdvisorTab
          resourceId={42}
          environmentTier="staging"
          overviewSessions={overviewSessions}
          remediationAvailable
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      expect(
        await screen.findByTestId("pg-advisor-idle-in-tx-section"),
      ).toBeVisible();
      expect(
        screen.getByTestId("pg-advisor-idle-in-tx-count"),
      ).toHaveTextContent("2");
      expect(
        screen.getByTestId("pg-advisor-idle-xmin-badge-48210"),
      ).toHaveTextContent("Holding backend_xmin");
      expect(
        screen.getByTestId("pg-advisor-idle-row-48210"),
      ).toHaveTextContent("checkout_app");
      expect(
        screen.getByTestId("pg-advisor-idle-row-48210"),
      ).toHaveTextContent("checkout-worker");

      await user.click(
        screen.getByTestId("pg-advisor-idle-terminate-btn-48210"),
      );

      expect(
        await screen.findByTestId("db-diag-remediation-modal"),
      ).toBeVisible();
      expect(
        screen.getByTestId("remediation-target-session-id"),
      ).toHaveTextContent("48210");
      expect(
        screen.getByTestId("remediation-target-backend-start"),
      ).toHaveTextContent("2026-12-17T10:15:30Z");
      expect(screen.getByTestId("remediation-action-hard")).toBeChecked();

      await user.type(
        screen.getByTestId("remediation-reason-input"),
        "Terminate idle-in-transaction session blocking autovacuum",
      );
      await user.click(screen.getByTestId("remediation-submit-button"));

      await waitFor(() => {
        expect(mockExecuteRemediation).toHaveBeenCalledWith(
          42,
          expect.objectContaining({
            actionKind: "pg_terminate_backend",
            observationHandle: "cv1.sealed-handle-48210-exact",
          }),
        );
      });
    });

    it("fails closed when backendStart mismatches (PID reuse) so stale observationHandle is never reused", async () => {
      mockGetAdvisor.mockResolvedValueOnce(buildDepthAdvisorResponse());

      const mismatchedOverviewSessions: DBDiagSessionItem[] = [
        {
          sessionId: "48210",
          threadId: null,
          dbUser: "other_app",
          host: "10.2.3.9",
          dbName: "orders_prod_pg",
          command: "active",
          state: "active",
          timeSec: 5,
          trxId: null,
          trxAgeSec: 5,
          rowsLocked: null,
          rowsModified: null,
          lockType: null,
          lockMode: null,
          lockStatus: null,
          objectSchema: null,
          objectName: null,
          indexName: null,
          blockingSessionId: null,
          isRootBlocker: false,
          blockedCount: 0,
          waitAgeMs: null,
          actionable: true,
          backendStart: "2026-12-17T11:59:59Z", // different backendStart -> PID reuse!
          observationHandle: "cv1.wrong-reused-pid-handle",
        },
      ];

      renderApp(
        <DBDiagPGAdvisorTab
          resourceId={42}
          environmentTier="staging"
          overviewSessions={mismatchedOverviewSessions}
          remediationAvailable
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      // Fail closed directly in the row when PID reuse causes observationHandle mismatch
      const mismatchedTerminateBtn = await screen.findByTestId(
        "pg-advisor-idle-terminate-btn-48210",
      );
      expect(mismatchedTerminateBtn).toBeDisabled();
      expect(mismatchedTerminateBtn).toHaveAttribute(
        "title",
        expect.stringContaining("observation handle"),
      );
      expect(screen.queryByTestId("db-diag-remediation-modal")).toBeNull();
    });

    it("enforces full-precision RFC3339Nano backendStart matching, positive PID, and preserves real session dbName without inventory override", async () => {
      // Pure helper checks: sub-millisecond instants NEVER collide, timezone equivalents match
      expect(
        parseRfc3339NanoInstant("2026-12-17T10:15:30.123456Z"),
      ).toEqual({ epochSec: 1797502530, nanos: 123456000 });
      expect(
        areRfc3339NanoInstantsEqual(
          "2026-12-17T10:15:30.123456Z",
          "2026-12-17T10:15:30.123789Z",
        ),
      ).toBe(false);
      expect(
        areRfc3339NanoInstantsEqual(
          "2026-12-17T10:15:30.123456Z",
          "2026-12-17T18:15:30.123456+08:00",
        ),
      ).toBe(true);
      expect(
        areRfc3339NanoInstantsEqual("2026-12-17T10:15:30Z", ""),
      ).toBe(false);

      const user = userEvent.setup();

      // Case 1: Sub-millisecond mismatch (.123456Z vs .123789Z) MUST NOT adopt overview handle or overwrite dbName with inventory label
      const subMsData = buildDepthAdvisorResponse({
        databaseName: "PG instance 42",
        catalogDatabase: "ledger",
      });
      subMsData.idleInTxSummary!.sessions[0]!.backendStart =
        "2026-12-17T10:15:30.123456Z";
      mockGetAdvisor.mockResolvedValueOnce(subMsData);

      const onRemediateSubMs = vi.fn();
      const subMsUi = renderApp(
        <DBDiagPGAdvisorTab
          resourceId={42}
          overviewSessions={[
            {
              sessionId: "48210",
              threadId: null,
              dbUser: "checkout_app",
              host: "10.2.3.4",
              dbName: "ledger",
              command: "idle in transaction",
              state: "idle in transaction",
              timeSec: 920,
              trxId: null,
              trxAgeSec: 950,
              rowsLocked: null,
              rowsModified: null,
              lockType: null,
              lockMode: null,
              lockStatus: null,
              objectSchema: null,
              objectName: null,
              indexName: null,
              blockingSessionId: null,
              isRootBlocker: true,
              blockedCount: 0,
              waitAgeMs: null,
              actionable: true,
              backendStart: "2026-12-17T10:15:30.123789Z",
              observationHandle: "overview-subms-mismatch",
            },
          ]}
          onRemediate={onRemediateSubMs}
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      const subMsBtn = await screen.findByTestId(
        "pg-advisor-idle-terminate-btn-48210",
      );
      expect(subMsBtn).toBeDisabled();
      expect(onRemediateSubMs).not.toHaveBeenCalled();
      subMsUi.unmount();

      // Case 2: Missing overview backendStart MUST NOT match; exact match preserves overview dbName="ledger" (NOT "PG instance 42")
      const exactData = buildDepthAdvisorResponse({
        databaseName: "PG instance 42",
        catalogDatabase: "other_db",
      });
      exactData.idleInTxSummary!.sessions[0]!.backendStart =
        "2026-12-17T10:15:30.123456Z";
      exactData.idleInTxSummary!.sessions[0]!.observationHandle = "advisor-h";
      mockGetAdvisor.mockResolvedValueOnce(exactData);

      const onRemediateExact = vi.fn();
      const exactUi = renderApp(
        <DBDiagPGAdvisorTab
          resourceId={42}
          overviewSessions={[
            {
              sessionId: "48210",
              threadId: null,
              dbUser: "checkout_app",
              host: "10.2.3.4",
              dbName: "ledger",
              command: "idle in transaction",
              state: "idle in transaction",
              timeSec: 920,
              trxId: null,
              trxAgeSec: 950,
              rowsLocked: null,
              rowsModified: null,
              lockType: null,
              lockMode: null,
              lockStatus: null,
              objectSchema: null,
              objectName: null,
              indexName: null,
              blockingSessionId: null,
              isRootBlocker: true,
              blockedCount: 0,
              waitAgeMs: null,
              actionable: true,
              backendStart: "2026-12-17T10:15:30.123456000Z",
              observationHandle: "overview-h",
            },
          ]}
          onRemediate={onRemediateExact}
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      await user.click(
        await screen.findByTestId("pg-advisor-idle-terminate-btn-48210"),
      );
      expect(onRemediateExact.mock.calls[0]![0]).toMatchObject({
        sessionId: "48210",
        backendStart: "2026-12-17T10:15:30.123456Z",
        dbName: "ledger",
        observationHandle: "advisor-h",
      });
      exactUi.unmount();

      // Case 3: Missing advisor backendStart or non-positive PID disables terminate button even when observationHandle exists
      const invalidIdData = buildDepthAdvisorResponse({
        databaseName: "PG instance 42",
      });
      invalidIdData.idleInTxSummary!.sessions = [
        {
          ...invalidIdData.idleInTxSummary!.sessions[0]!,
          pid: 48210,
          backendStart: "",
          observationHandle: "advisor-no-start",
        },
        {
          ...invalidIdData.idleInTxSummary!.sessions[0]!,
          pid: 0,
          backendStart: "2026-12-17T10:15:30Z",
          observationHandle: "advisor-zero-pid",
        },
      ];
      mockGetAdvisor.mockResolvedValueOnce(invalidIdData);

      const invalidUi = renderApp(<DBDiagPGAdvisorTab resourceId={42} />, {
        identity: ADMIN_OPERATOR,
        locale: "en",
      });
      expect(
        await screen.findByTestId("pg-advisor-idle-terminate-btn-48210"),
      ).toBeDisabled();
      expect(
        screen.getByTestId("pg-advisor-idle-terminate-btn-0"),
      ).toBeDisabled();
      invalidUi.unmount();

      // Case 4: Modal itself refuses PG submit without valid backendStart and displays explicit Unknown database placeholder
      const modalUi = renderApp(
        <DBDiagRemediationModal
          open
          onOpenChange={vi.fn()}
          resourceId={42}
          resourceName="PG instance 42"
          engine="postgresql"
          environmentTier="staging"
          session={{
            sessionId: "48210",
            threadId: null,
            dbUser: "checkout_app",
            host: "",
            dbName: "",
            command: "idle in transaction",
            state: "idle in transaction",
            timeSec: 920,
            trxId: null,
            trxAgeSec: 950,
            rowsLocked: null,
            rowsModified: null,
            lockType: null,
            lockMode: null,
            lockStatus: null,
            objectSchema: null,
            objectName: null,
            indexName: null,
            blockingSessionId: null,
            isRootBlocker: true,
            blockedCount: 0,
            waitAgeMs: null,
            actionable: true,
            backendStart: "",
            observationHandle: "advisor-no-start",
          }}
          initialMode="hard"
          isAdmin
          onCompleted={vi.fn()}
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );
      expect(
        screen.getByTestId("remediation-target-database"),
      ).toHaveTextContent("Unknown database");
      expect(
        screen.getByTestId("remediation-target-resource"),
      ).toHaveTextContent("PG instance 42");
      expect(
        screen.getByTestId("remediation-identity-invalid-alert"),
      ).toBeVisible();
      expect(screen.getByTestId("remediation-submit-button")).toBeDisabled();
      modalUi.unmount();
    });

    it("hides pg_terminate_backend button for non-admin editors", async () => {
      mockGetAdvisor.mockResolvedValueOnce(buildDepthAdvisorResponse());

      renderApp(<DBDiagPGAdvisorTab resourceId={42} />, {
        identity: EDITOR_OPERATOR,
      });

      await screen.findByTestId("pg-advisor-idle-row-48210");
      expect(
        screen.queryByTestId("pg-advisor-idle-terminate-btn-48210"),
      ).toBeNull();
    });
  });

  describe("3. pg_repack Drafting Handoff, Bounded Plan Compilation, Live Console & Runner UI", () => {
    it("renders pg_repack draft button only on repackEligible tables and hands off cleanly without corrupting non-repack drafts", async () => {
      const user = userEvent.setup();
      mockGetAdvisor.mockResolvedValueOnce(buildDepthAdvisorResponse());

      renderApp(<DBDiagPGAdvisorTab resourceId={42} />, {
        identity: EDITOR_OPERATOR,
        locale: "zh-CN",
      });

      expect(
        await screen.findByTestId("pg-advisor-repack-btn-public.orders"),
      ).toHaveTextContent("生成 pg_repack 在线收缩变更单");
      expect(
        screen.queryByTestId("pg-advisor-repack-btn-public.audit_logs_no_pk"),
      ).toBeNull();

      await user.click(
        screen.getByTestId("pg-advisor-repack-btn-public.orders"),
      );
      expect(screen.getByTestId("current-location")).toHaveTextContent(
        "/changes?newChange=1",
      );

      const pending = consumePendingChangeSql(EDITOR_SCOPE);
      expect(pending?.sql).toBe('REPACK TABLE "public"."orders";');
      expect(pending?.changeMeta).toEqual({
        source: "pg_advisor",
        targetId: 42,
        engine: "postgresql",
        database: "orders_prod_pg",
        inventoryLabel: "instance42",
        schema: "public",
        title: "PostgreSQL 在线收缩：pg_repack public.orders",
        executionKind: "managed_sql",
        executionMode: "pg_repack",
        repackTarget: '"public"."orders"',
      });

      // Verify ChangeFormDialog preserves pg_repack draft metadata on save without leaking to non-repack drafts
      const mockCreateChange = vi.mocked(createChange);
      mockCreateChange.mockResolvedValueOnce(buildPgChange({ id: 91 }));
      const onSaved = vi.fn();

      renderApp(
        <ChangeFormDialog
          open
          onOpenChange={vi.fn()}
          editing={null}
          initialDraft={{
            title: pending!.changeMeta!.title!,
            description: pending!.sql,
            changeType: "database_ddl",
            executionKind: "managed_sql",
            executionMode: "pg_repack",
            repackTarget: '"public"."orders"',
            database: "orders_prod_pg",
            schema: "public",
            resourceId: 42,
          }}
          environments={[]}
          teams={[]}
          resources={[]}
          onSaved={onSaved}
        />,
        { identity: EDITOR_OPERATOR, locale: "en" },
      );

      expect(
        screen.getByTestId("change-pg-repack-draft-notice"),
      ).toHaveTextContent('"public"."orders"');
      await user.click(screen.getByTestId("change-form-submit"));

      await waitFor(() => {
        expect(onSaved).toHaveBeenCalledWith(
          expect.objectContaining({ id: 91 }),
          "created",
          {
            executionKind: "managed_sql",
            executionMode: "pg_repack",
            repackTarget: '"public"."orders"',
            database: "orders_prod_pg",
            schema: "public",
          },
        );
      });

      // Scoped plan draft handoff isolates by (changeId, operatorScope)
      savePendingSqlExecPlanDraft(91, EDITOR_SCOPE, {
        executionMode: "pg_repack",
        repackTarget: '"public"."orders"',
        database: "orders_prod_pg",
        schema: "public",
      });
      expect(consumePendingSqlExecPlanDraft(999, EDITOR_SCOPE)).toBeNull();
      expect(consumePendingSqlExecPlanDraft(91, ADMIN_SCOPE)).toBeNull();
      expect(consumePendingSqlExecPlanDraft(91, EDITOR_SCOPE)).toMatchObject({
        changeId: 91,
        executionMode: "pg_repack",
        repackTarget: '"public"."orders"',
        database: "orders_prod_pg",
        schema: "public",
      });
      // One-shot consumption prevents stale replay
      expect(consumePendingSqlExecPlanDraft(91, EDITOR_SCOPE)).toBeNull();
    });

    it("invalidates pg_repack prefill metadata & notice when resource changes (42 -> 43) or SQL directive is edited", async () => {
      const user = userEvent.setup();
      const mockCreateChange = vi.mocked(createChange);
      mockCreateChange.mockImplementation(async (input) =>
        buildPgChange({
          id: 92,
          resourceId: input.resourceId ?? null,
          description: input.description,
        }),
      );
      const resources: Resource[] = [42, 43].map((id) => ({
        id,
        name: `pg-${id}`,
        displayName: `pg-${id}`,
        resourceType: "database_instance",
        resourceSubtype: "postgresql",
        environmentId: 1,
        ownerId: 1,
        lifecycleStatus: "active",
        healthStatus: "healthy",
        labels: {},
        createdAt: "2026-12-17T00:00:00Z",
        updatedAt: "2026-12-17T00:00:00Z",
        archivedAt: null,
        archivedBy: null,
        archiveReason: null,
      }));

      // Case 1: Retarget resource 42 -> 43 in ChangeFormDialog
      const onSavedRetarget = vi.fn();
      const ui1 = renderApp(
        <ChangeFormDialog
          open
          onOpenChange={vi.fn()}
          editing={null}
          initialDraft={{
            title: "PostgreSQL Online Compaction: pg_repack public.orders",
            description: 'REPACK TABLE "public"."orders";',
            changeType: "database_ddl",
            executionKind: "managed_sql",
            executionMode: "pg_repack",
            repackTarget: '"public"."orders"',
            database: "ledger",
            schema: "public",
            resourceId: 42,
          }}
          environments={[]}
          teams={[]}
          resources={resources}
          onSaved={onSavedRetarget}
        />,
        { identity: EDITOR_OPERATOR, locale: "en" },
      );

      expect(
        screen.getByTestId("change-pg-repack-draft-notice"),
      ).toBeVisible();

      await user.click(screen.getByTestId("change-resource-select"));
      await user.click(await screen.findByTestId("change-resource-option-43"));

      expect(screen.queryByTestId("change-pg-repack-draft-notice")).toBeNull();
      expect(
        screen.getByTestId("change-pg-repack-draft-cleared-notice"),
      ).toBeVisible();

      await user.click(screen.getByTestId("change-form-submit"));
      await waitFor(() => expect(onSavedRetarget).toHaveBeenCalledTimes(1));
      expect(onSavedRetarget.mock.calls[0]![0].resourceId).toBe(43);
      expect(onSavedRetarget.mock.calls[0]![2]).toEqual({
        executionKind: "managed_sql",
      });
      ui1.unmount();

      // Case 2: Editing SQL directive away from original repack draft clears banner and metadata
      const onSavedEditedSql = vi.fn();
      const ui2 = renderApp(
        <ChangeFormDialog
          open
          onOpenChange={vi.fn()}
          editing={null}
          initialDraft={{
            title: "PostgreSQL Online Compaction: pg_repack public.orders",
            description: 'REPACK TABLE "public"."orders";',
            changeType: "database_ddl",
            executionKind: "managed_sql",
            executionMode: "pg_repack",
            repackTarget: '"public"."orders"',
            database: "ledger",
            schema: "public",
            resourceId: 42,
          }}
          environments={[]}
          teams={[]}
          resources={resources}
          onSaved={onSavedEditedSql}
        />,
        { identity: EDITOR_OPERATOR, locale: "en" },
      );

      // Editing prose description preserves pg_repack; editing the SQL directive clears it
      const desc = screen.getByTestId("change-description-input");
      await user.clear(desc);
      await user.type(desc, "Compacting orders table during off-peak window");
      expect(screen.getByTestId("change-pg-repack-draft-notice")).toBeVisible();

      const sqlInput = screen.getByTestId("change-sql-input");
      await user.clear(sqlInput);
      await user.type(sqlInput, 'ALTER TABLE "public"."other" ADD COLUMN note text;');

      expect(screen.queryByTestId("change-pg-repack-draft-notice")).toBeNull();
      await user.click(screen.getByTestId("change-form-submit"));
      await waitFor(() => expect(onSavedEditedSql).toHaveBeenCalledTimes(1));
      expect(onSavedEditedSql.mock.calls[0]![2]).toEqual({
        executionKind: "managed_sql",
      });
      ui2.unmount();

      // Case 3: End-to-end ChangesPage guard never stores a pending plan draft when resource 42 -> 43
      vi.mocked(listResources).mockResolvedValueOnce({
        items: resources,
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 2,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
      savePendingChangeSql('REPACK TABLE "public"."orders";', EDITOR_SCOPE, {
        targetId: 42,
        database: "ledger",
        schema: "public",
        title: "PostgreSQL Online Compaction: pg_repack public.orders",
        executionKind: "managed_sql",
        executionMode: "pg_repack",
        repackTarget: '"public"."orders"',
      });
      const ui3 = renderApp(<ChangesPage />, {
        identity: EDITOR_OPERATOR,
        locale: "en",
        initialEntry: "/changes?newChange=1",
      });

      await user.click(await screen.findByTestId("change-resource-select"));
      await user.click(await screen.findByTestId("change-resource-option-43"));
      await user.click(screen.getByTestId("change-form-submit"));

      await waitFor(() =>
        expect(screen.getByTestId("current-location")).toHaveTextContent(
          "/changes/92?managedSql=1",
        ),
      );
      expect(consumePendingSqlExecPlanDraft(92, EDITOR_SCOPE)).toBeNull();
      ui3.unmount();
    });

    it("preserves one-shot pg_repack plan prefill across React StrictMode mount and requires explicit DB selection when catalog DB is unknown or disallowed", async () => {
      mockListScopedExecCreds.mockResolvedValue({
        items: [
          {
            id: 19,
            name: "prod-pg-exec",
            resourceId: 42,
            engine: "postgresql",
            allowedDatabases: ["ledger"],
            allowedModes: ["pg_safe_ddl", "pg_repack"],
            maxDmlRowsPerChange: 10_000,
            enabled: true,
          },
        ],
      });
      mockListExecPlans.mockResolvedValue({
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

      try {
        configure({ reactStrictMode: true });

        // Case A: StrictMode + real catalogDatabase="ledger" -> retains pg_repack, target, and ledger
        savePendingSqlExecPlanDraft(77, ADMIN_SCOPE, {
          executionMode: "pg_repack",
          repackTarget: '"public"."orders"',
          database: "ledger",
          schema: "public",
        });
        const uiA = renderApp(
          <ChangeSqlExecutionPanel
            change={buildPgChange({ id: 77, status: "draft" })}
            canMutate
            isAdmin
          />,
          { identity: ADMIN_OPERATOR, locale: "en" },
        );
        await waitFor(() =>
          expect(
            screen.getByTestId("sql-exec-plan-credential-select"),
          ).toHaveValue("19"),
        );
        expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
          "pg_repack",
        );
        expect(screen.getByTestId("sql-exec-plan-database-input")).toHaveValue(
          "ledger",
        );
        expect(
          screen.getByTestId("sql-exec-plan-repack-target-input"),
        ).toHaveValue('"public"."orders"');
        uiA.unmount();

        // Case B: StrictMode + unknown catalog database (no database in draft) -> leaves DB unselected ("")
        savePendingSqlExecPlanDraft(78, ADMIN_SCOPE, {
          executionMode: "pg_repack",
          repackTarget: '"public"."orders"',
          schema: "public",
        });
        const uiB = renderApp(
          <ChangeSqlExecutionPanel
            change={buildPgChange({ id: 78, status: "draft" })}
            canMutate
            isAdmin
          />,
          { identity: ADMIN_OPERATOR, locale: "en" },
        );
        await waitFor(() =>
          expect(
            screen.getByTestId("sql-exec-plan-credential-select"),
          ).toHaveValue("19"),
        );
        expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
          "pg_repack",
        );
        expect(screen.getByTestId("sql-exec-plan-database-input")).toHaveValue(
          "",
        );
        expect(
          screen.getByTestId("sql-exec-plan-repack-target-input"),
        ).toHaveValue('"public"."orders"');
        uiB.unmount();

        // Case C: Disallowed draft database ("instance42" vs allowed ["ledger"]) is rejected & cleared
        savePendingSqlExecPlanDraft(79, ADMIN_SCOPE, {
          executionMode: "pg_repack",
          repackTarget: '"public"."orders"',
          database: "instance42",
          schema: "public",
        });
        const uiC = renderApp(
          <ChangeSqlExecutionPanel
            change={buildPgChange({ id: 79, status: "draft" })}
            canMutate
            isAdmin
          />,
          { identity: ADMIN_OPERATOR, locale: "en" },
        );
        await waitFor(() =>
          expect(
            screen.getByTestId("sql-exec-plan-credential-select"),
          ).toHaveValue("19"),
        );
        expect(screen.getByTestId("sql-exec-plan-database-input")).toHaveValue(
          "",
        );
        uiC.unmount();
      } finally {
        configure({ reactStrictMode: false });
      }
    });

    it("compiles a bounded pg_repack plan with locked noKillBackend and renders live progress, version & cancel controls", async () => {
      const user = userEvent.setup();
      const pgCred: ScopedDBExecCredential = {
        id: 19,
        name: "prod-pg-exec",
        resourceId: 42,
        engine: "postgresql",
        allowedDatabases: ["orders_prod_pg"],
        allowedModes: ["dml_single_tx", "pg_safe_ddl", "pg_repack"],
        maxDmlRowsPerChange: 10_000,
        enabled: true,
      };
      const compiledPlan: ChangeSQLExecutionPlan = {
        id: 601,
        changeRequestId: 77,
        precheckId: 0,
        changeSpecSha256: "e".repeat(64),
        originalSqlSha256: "f".repeat(64),
        planSha256: "a".repeat(64),
        physicalEngine: "postgresql",
        serverFlavor: "postgresql",
        engineVersion: "16.4",
        targetResourceId: 42,
        targetEnvironmentTier: "production",
        databaseName: "orders_prod_pg",
        schemaName: "public",
        execCredentialId: 19,
        execCredentialPolicyVersion: 2,
        executionMode: "pg_repack",
        renderedSteps: [
          {
            ordinal: 1,
            kind: "pg_repack",
            databaseName: "orders_prod_pg",
            schemaName: "public",
            tableName: "orders",
            objectName: '"public"."orders"',
            renderedSql: 'REPACK TABLE "public"."orders";',
          },
        ],
        bounds: {
          maxAffectedRows: 0,
          statementTimeoutSec: 0,
          batchSize: 0,
          maxLagMs: 0,
          cutoverRequired: false,
          pgRepackOptions: {
            waitTimeoutSec: 90,
            jobs: 2,
            onlyIndexes: true,
            noKillBackend: true,
          },
        },
        createdByUserId: 1,
        createdAt: "2026-12-17T12:05:00Z",
      };

      let compiledPlansList: ChangeSQLExecutionPlan[] = [];
      mockListScopedExecCreds.mockResolvedValue({ items: [pgCred] });
      mockListExecPlans.mockImplementation(async () => ({
        items: compiledPlansList,
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: compiledPlansList.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }));
      mockCompileExecPlan.mockImplementationOnce(async () => {
        compiledPlansList = [compiledPlan];
        return compiledPlan;
      });

      // Seed scoped pg_repack plan handoff for change 77
      savePendingSqlExecPlanDraft(77, ADMIN_SCOPE, {
        executionMode: "pg_repack",
        repackTarget: '"public"."orders"',
        database: "orders_prod_pg",
        schema: "public",
      });

      const { unmount } = renderApp(
        <ChangeSqlExecutionPanel
          change={buildPgChange({ id: 77, status: "draft" })}
          canMutate
          isAdmin
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      expect(
        await screen.findByTestId("sql-exec-plan-repack-target-input"),
      ).toHaveValue('"public"."orders"');
      expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
        "pg_repack",
      );
      expect(
        screen.getByTestId("sql-exec-plan-repack-wait-timeout-input"),
      ).toHaveValue(60);
      expect(
        screen.getByTestId("sql-exec-plan-repack-jobs-input"),
      ).toHaveValue(1);
      expect(
        screen.getByTestId("sql-exec-plan-repack-no-kill-badge"),
      ).toHaveTextContent("--no-kill-backend locked ON");

      // Adjust bounded options & compile
      const waitInput = screen.getByTestId(
        "sql-exec-plan-repack-wait-timeout-input",
      );
      await user.clear(waitInput);
      await user.type(waitInput, "90");
      const jobsInput = screen.getByTestId("sql-exec-plan-repack-jobs-input");
      await user.clear(jobsInput);
      await user.type(jobsInput, "2");
      await user.click(
        screen.getByTestId("sql-exec-plan-repack-only-indexes-checkbox"),
      );
      await user.click(screen.getByTestId("sql-exec-plan-compile-button"));

      await waitFor(() => {
        expect(mockCompileExecPlan).toHaveBeenCalledWith(
          77,
          expect.objectContaining({
            execCredentialId: 19,
            databaseName: "orders_prod_pg",
            schemaName: "public",
            executionMode: "pg_repack",
            pgRepackOptions: {
              targetTable: '"public"."orders"',
              waitTimeoutSec: 90,
              jobs: 2,
              onlyIndexes: true,
              noKillBackend: true,
            },
          }),
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });

      expect(
        await screen.findByTestId("sql-exec-plan-repack-bounds"),
      ).toHaveTextContent("Wait timeout: 90s");
      expect(
        screen.getByTestId("sql-exec-plan-summary-no-kill-badge"),
      ).toBeVisible();
      unmount();

      // Now test live running pg_repack execution console (progress bar, version, cancel)
      const runningExec: ChangeSQLExecution = {
        id: 950,
        executionKey: "EXEC-2026-0950",
        changeRequestId: 77,
        planId: 601,
        precheckId: 0,
        targetResourceId: 42,
        canonicalDbKey: "orders_prod_pg",
        status: "running",
        execCredentialId: 19,
        execCredentialPolicyVersion: 2,
        engine: "postgresql",
        executionMode: "pg_repack",
        initiatedByUserId: 1,
        runnerId: 7,
        runnerToolVersion: "1.5.3",
        attemptEpoch: 1,
        progressPercent: 64,
        rowsMatched: 0,
        rowsAffected: 0,
        currentBatch: 1,
        controlSignal: "none",
        signalSeq: 0,
        ackedSignalSeq: 0,
        startedAt: "2026-12-17T12:10:00Z",
        finishedAt: null,
        version: 3,
        createdAt: "2026-12-17T12:10:00Z",
        updatedAt: "2026-12-17T12:12:00Z",
        steps: [
          {
            id: 1,
            executionId: 950,
            stepOrdinal: 1,
            attemptNumber: 1,
            stepKind: "pg_repack",
            status: "running",
            rowsMatched: 0,
            rowsAffected: 0,
            startedAt: "2026-12-17T12:10:00Z",
            finishedAt: null,
            createdAt: "2026-12-17T12:10:00Z",
            updatedAt: "2026-12-17T12:12:00Z",
          },
        ],
      };

      mockListExecPlans.mockResolvedValue({
        items: [compiledPlan],
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
      mockGetExec.mockResolvedValue(runningExec);
      mockControlExec.mockResolvedValueOnce({
        ...runningExec,
        controlSignal: "cancel",
        signalSeq: 1,
        version: 4,
      });

      renderApp(
        <ChangeSqlExecutionPanel
          change={buildPgChange({
            id: 77,
            status: "executing",
            approvedSqlExecutionPlanId: 601,
            startedAt: "2026-12-17T12:10:00Z",
          })}
          canMutate
          isAdmin
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      expect(
        await screen.findByTestId("sql-exec-pg-repack-version-badge"),
      ).toHaveTextContent("pg_repack 1.5.3");
      expect(screen.getByTestId("sql-exec-runner-id-badge")).toHaveTextContent(
        "Runner #7",
      );
      expect(screen.getByTestId("sql-exec-progress-bar")).toHaveAttribute(
        "aria-valuenow",
        "64",
      );
      expect(
        screen.getByTestId("sql-exec-live-repack-no-kill-badge"),
      ).toBeVisible();
      // pg_repack omits DML throttle form & pause button while exposing Cancel
      expect(screen.queryByTestId("sql-exec-control-pause")).toBeNull();
      expect(
        screen.queryByTestId("sql-exec-control-throttle-submit"),
      ).toBeNull();

      await user.click(screen.getByTestId("sql-exec-control-cancel"));
      await waitFor(() => {
        expect(mockControlExec).toHaveBeenCalledWith(77, { action: "cancel" });
      });
    });

    it("never shows fabricated pg_repack defaults when plans list is empty or misses execution.planId, and hides version badge when runnerToolVersion is absent", async () => {
      const runningExecWithoutVersion: ChangeSQLExecution = {
        id: 951,
        executionKey: "EXEC-2026-0951",
        changeRequestId: 77,
        planId: 601,
        precheckId: 0,
        targetResourceId: 42,
        canonicalDbKey: "ledger",
        status: "running",
        execCredentialId: 19,
        execCredentialPolicyVersion: 2,
        engine: "postgresql",
        executionMode: "pg_repack",
        initiatedByUserId: 1,
        runnerId: 7,
        attemptEpoch: 1,
        progressPercent: 45,
        rowsMatched: 0,
        rowsAffected: 0,
        currentBatch: 1,
        controlSignal: "none",
        signalSeq: 0,
        ackedSignalSeq: 0,
        startedAt: "2026-12-17T12:10:00Z",
        finishedAt: null,
        version: 2,
        createdAt: "2026-12-17T12:10:00Z",
        updatedAt: "2026-12-17T12:11:00Z",
        steps: [],
      };

      mockListExecPlans.mockResolvedValue({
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
      mockGetExec.mockResolvedValue(runningExecWithoutVersion);

      renderApp(
        <ChangeSqlExecutionPanel
          change={buildPgChange({
            id: 77,
            status: "executing",
            approvedSqlExecutionPlanId: 601,
            startedAt: "2026-12-17T12:10:00Z",
          })}
          canMutate
          isAdmin
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      await screen.findByTestId("sql-exec-progress-bar");
      expect(
        screen.queryByTestId("sql-exec-pg-repack-version-badge"),
      ).toBeNull();
      expect(
        await screen.findByTestId("sql-exec-pg-repack-bounds-unavailable"),
      ).toHaveTextContent("#601");
      expect(
        screen.getByTestId("sql-exec-pg-repack-summary").textContent,
      ).not.toContain("Wait timeout: 60s");
      expect(
        screen.getByTestId("sql-exec-pg-repack-summary").textContent,
      ).not.toContain("Table + indexes");
    });

    it("displays pgRepackVersion badge and pg_repack mode option in DDL Runners admin settings", async () => {
      const user = userEvent.setup();
      const runner: DBDDLRunner = {
        id: 11,
        name: "pg-repack-runner-01",
        runnerKey: "runner-pg-01",
        scopeEnvironmentId: 1,
        allowedResourceIds: [42],
        allowedModes: ["mysql_ghost", "pg_repack"],
        pinnedImageDigest: "sha256:1234567890abcdef",
        toolVersions: {
          runnerVersion: "1.19.0",
          ghOstVersion: "1.1.7",
          pgRepackVersion: "1.5.0",
        },
        lastHeartbeatAt: "2026-12-17T12:15:00Z",
        status: "active",
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        createdAt: "2026-12-17T12:00:00Z",
        updatedAt: "2026-12-17T12:15:00Z",
      };

      renderApp(
        <DBDDLRunnersTab
          runners={[runner]}
          loading={false}
          errorMessage={null}
          onFeedback={vi.fn()}
          onError={vi.fn()}
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      expect(screen.getByTestId("db-ddl-runner-ghost-11")).toHaveTextContent(
        "gh-ost 1.1.7",
      );
      expect(
        screen.getByTestId("db-ddl-runner-pgrepack-11"),
      ).toHaveTextContent("pg_repack 1.5.0");
      expect(screen.getByTestId("db-ddl-runner-row-11")).toHaveTextContent(
        "pg_repack Online Compaction",
      );

      await user.click(screen.getByTestId("db-ddl-runner-create-button"));
      expect(
        await screen.findByTestId("db-ddl-runner-mode-pg_repack"),
      ).toBeInTheDocument();
    });
  });

  describe("4. #147 Non-Blocking Polish — execution_already_exists Copy & Governance Panel connections[] Alignment", () => {
    it("localizes execution_already_exists (409) clearly in zh-CN and en without leaking raw error code", () => {
      expect(CONTROLLED_ERROR_CODES).toContain("execution_already_exists");
      expect(executeErrorCopyCode("execution_already_exists")).toBe(
        "execution_already_exists",
      );

      const enCopy = controlledErrorCopy(makeErrorsTranslator(enMessages), {
        status: 409,
        code: "execution_already_exists",
      });
      const zhCopy = controlledErrorCopy(makeErrorsTranslator(zhMessages), {
        status: 409,
        code: "execution_already_exists",
      });
      expect(enCopy).not.toContain("execution_already_exists");
      expect(zhCopy).not.toContain("execution_already_exists");
      expect(enCopy).toMatch(/already exists|already in progress/i);
      expect(zhCopy).toMatch(/已存在|正在进行中/);

      expect(enMessages.queryWorkbench.error.execution_already_exists).not.toContain(
        "execution_already_exists",
      );
      expect(zhMessages.queryWorkbench.error.execution_already_exists).not.toContain(
        "execution_already_exists",
      );

      // Verify ExplainPanel also localizes execution_already_exists cleanly
      renderApp(
        <ExplainPanel
          state={{
            status: "error",
            response: null,
            errorCode: "execution_already_exists",
            requestGeneration: 1,
            statementIdentity: "stmt-1",
            targetId: 42,
          }}
          onClose={vi.fn()}
          onRetry={vi.fn()}
          targetId={42}
          targetEngine="postgresql"
          isSqlInsertTarget
          database="orders_prod_pg"
          schema="public"
        />,
        { identity: ADMIN_OPERATOR, locale: "zh-CN" },
      );
      expect(screen.getByRole("alert")).toHaveTextContent("相同的执行计划请求已存在");
      expect(screen.getByRole("alert").textContent).not.toContain(
        "execution_already_exists",
      );
    });

    it("surfaces localized execution_already_exists notice on the keyed PG 409 Run path while preserving keyed state recovery", async () => {
      const execute = vi
        .fn()
        .mockRejectedValueOnce(
          new QueryExecuteError(409, "execution_already_exists", "already exists"),
        );
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { clientExecutionId?: string }) =>
          Promise.resolve({
            items: [
              {
                kind: "execution" as const,
                id: 501,
                targetResourceId: 42,
                engine: "postgresql",
                database: "orders",
                schema: "public",
                clientExecutionId: params?.clientExecutionId ?? null,
                statementDigest: "abc",
                statementPreview: "select 1",
                status: "succeeded" as const,
                remoteState: null,
                rowCount: 1,
                durationMs: 12,
                truncated: false,
                createdAt: "2026-12-17T12:00:00Z",
              },
            ],
            nextCursor: null,
          }),
      );

      const session = new WorksheetSession({
        initialTargetId: 42,
        engineFor: () => "postgresql",
        defaultSchemaFor: () => "public",
        ports: {
          execute: execute as never,
          listExecutions: listExecutions as never,
        },
      });
      const schemaStore = new SchemaCatalog();
      session.selectConnection(session.active.id, "orders");
      session.editStatement("SELECT 1");

      function LiveKeyedWorksheetHarness() {
        useWorksheetSessionVersion(session);
        const ws = session.active;
        return (
          <ReadyWorksheet
            worksheetId={ws.id}
            statement={ws.statement}
            executedStatement={ws.executedStatement}
            onStatementChange={(v) => session.editStatement(v)}
            parameters={ws.parameters}
            parameterValues={ws.parameterValues}
            onParameterValueChange={vi.fn()}
            templateMode={false}
            templateFieldErrors={ws.templateFieldErrors}
            maxRows={ws.maxRows}
            onMaxRowsChange={vi.fn()}
            onMaxRowsDraftValidityChange={vi.fn()}
            runEnabled
            isExecuting={ws.isExecuting}
            onRun={() => void session.run()}
            onRunBatch={async () => false}
            batch={null}
            onCancel={() => session.cancel()}
            onRefreshCancellation={() => session.refreshCancellation()}
            cancellation={ws.cancellation}
            explainEnabled={false}
            explainState={ws.explain}
            onExplain={vi.fn()}
            onCloseExplain={vi.fn()}
            result={ws.result}
            resultPagination={ws.resultPagination}
            currentPage={ws.currentPage}
            pageSize={ws.pageSize}
            onPreviousPage={vi.fn()}
            onNextPage={vi.fn()}
            onPageSizeChange={vi.fn()}
            error={ws.error}
            errorScope={ws.errorScope}
            formatError={ws.formatError}
            isSqlInsertTarget
            schemaStore={schemaStore}
            targetId={42}
            engine="postgresql"
            activeDatabase={ws.activeDatabase}
            completionDatabase={ws.activeDatabase}
            activeSchema={ws.activeSchema}
            metadataError={false}
            onRetryMetadata={vi.fn()}
            previewProvenance={ws.previewProvenance}
            relatedRecords={ws.relatedRecords}
            onRelatedRecordsNavigate={vi.fn()}
            onCloseRelatedRecords={vi.fn()}
            editorHeight={200}
            onEditorResizePointerDown={vi.fn()}
            onEditorResizeHandleRef={vi.fn()}
            onEditorResizeCommit={vi.fn()}
            exportEnabled={false}
            themePreference="system"
          />
        );
      }

      const user = userEvent.setup();
      renderApp(<LiveKeyedWorksheetHarness />, {
        identity: ADMIN_OPERATOR,
        locale: "en",
      });

      await user.click(screen.getByRole("button", { name: /^run$/i }));

      const notice = await screen.findByTestId("duplicate-execution-notice");
      expect(notice).toHaveTextContent(
        enMessages.queryWorkbench.error.execution_already_exists,
      );
      expect(notice.textContent).not.toContain("execution_already_exists");
      expect(session.active.error).toBeNull();
      expect(await screen.findByTestId("cancel-outcome")).toBeVisible();

      const key = execute.mock.calls[0]![1].clientExecutionId;
      expect(listExecutions).toHaveBeenCalledWith(
        42,
        expect.objectContaining({ clientExecutionId: key, database: "orders" }),
      );
    });

    it("aligns QueryGovernancePanel readiness indicator directly with connections[] and never contradicts the connections list", async () => {
      const user = userEvent.setup();

      // Case A: Stale target-level readiness="credential_required" / missing_readonly_credential
      // while connections[] has an enabled secret_resolved PG connection -> must show ready (NO false blocker!)
      const staleTargetWithReadyConnection = buildPgQueryTarget({
        readiness: "credential_required",
        missingFields: ["readonlyCredential"],
        governance: {
          executionEnabled: false,
          credentialState: "missing_readonly_credential",
          auditRequired: true,
          safetyState: "credential_missing",
          safetyNote: "Stale target-level state",
          policyNotes: [],
        },
        connections: [
          {
            database: "orders_prod_pg",
            defaultSchema: "public",
            enabled: true,
            environmentPolicy: "all_environments",
            runtime: "secret_resolved",
          },
          {
            database: "archive_pg",
            defaultSchema: "public",
            enabled: false,
            environmentPolicy: "disabled",
            runtime: "disabled",
          },
        ],
      });

      const derivedAggregate = deriveGovernanceReadinessFromTarget(
        staleTargetWithReadyConnection,
      );
      expect(derivedAggregate.source).toBe("connections");
      expect(derivedAggregate.readiness).toBe("ready");
      expect(derivedAggregate.credentialState).toBe("secret_resolved");
      expect(derivedAggregate.readyConnectionCount).toBe(1);
      expect(derivedAggregate.totalConnectionCount).toBe(2);

      const { rerender } = renderApp(
        <QueryGovernancePanel
          target={staleTargetWithReadyConnection}
          activeDatabase="orders_prod_pg"
          inline
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      expect(
        screen.getByTestId("governance-readiness-indicator"),
      ).toHaveAttribute("data-readiness", "ready");
      expect(
        screen.getByTestId("governance-readiness-indicator"),
      ).toHaveAttribute("data-readiness-source", "connections");
      expect(screen.queryByTestId("governance-blocker-badge")).toBeNull();
      expect(
        screen.getByTestId("governance-connections-summary"),
      ).toHaveTextContent("1/2 connections ready");

      // Open Details dialog and verify per-connection readiness rows match connections[]
      await user.click(
        screen.getByRole("button", { name: /governance.*details/i }),
      );
      expect(
        await screen.findByTestId("governance-connections-readiness"),
      ).toBeVisible();
      expect(
        screen.getByTestId("governance-connection-row-orders_prod_pg"),
      ).toHaveAttribute("data-connection-readiness", "ready");
      expect(
        screen.getByTestId("governance-connection-row-archive_pg"),
      ).toHaveAttribute("data-connection-readiness", "disabled");

      // Case B: Switching activeDatabase to the disabled connection reflects disabled immediately
      rerender(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <IntlProvider locale="en" messages={enMessages}>
            <OperatorSessionProvider initialIdentity={ADMIN_OPERATOR}>
              <MemoryRouter>
                <AppNavigationProvider>
                  <QueryGovernancePanel
                    target={staleTargetWithReadyConnection}
                    activeDatabase="archive_pg"
                    inline
                  />
                </AppNavigationProvider>
              </MemoryRouter>
            </OperatorSessionProvider>
          </IntlProvider>
        </QueryClientProvider>,
      );

      expect(
        screen.getByTestId("governance-readiness-indicator"),
      ).toHaveAttribute("data-readiness", "disabled");
      expect(screen.getByTestId("governance-blocker-badge")).toHaveTextContent(
        "Disabled",
      );

      // Case C: Stale target-level readiness="ready" while ALL connections[] are secret_missing -> must block!
      const staleReadyWithBrokenConnections = buildPgQueryTarget({
        readiness: "ready",
        missingFields: [],
        governance: {
          executionEnabled: true,
          credentialState: "configured_readonly_credential",
          auditRequired: true,
          safetyState: "readonly_sandbox_enabled",
          safetyNote: "Stale ready",
          policyNotes: [],
        },
        connections: [
          {
            database: "orders_prod_pg",
            defaultSchema: "public",
            enabled: true,
            environmentPolicy: "all_environments",
            runtime: "secret_missing",
          },
        ],
      });
      const derivedBroken = deriveGovernanceReadinessFromTarget(
        staleReadyWithBrokenConnections,
      );
      expect(derivedBroken.readiness).toBe("credential_required");
      expect(derivedBroken.credentialState).toBe("secret_missing");
      expect(derivedBroken.readyConnectionCount).toBe(0);
    });

    it("restricts composite connections[] readiness to PostgreSQL (preserving Redis/MongoDB/ClickHouse) and hardens PG unmatched DB & missing runtime", async () => {
      const user = userEvent.setup();

      // Non-PG engines (Redis, MongoDB, ClickHouse) with unsupported_target credential rows retain authoritative target readiness
      for (const engine of ["redis", "mongodb", "clickhouse"] as const) {
        const target = buildPgQueryTarget({
          readiness: "ready",
          missingFields: [],
          connectionContext: {
            environment: "Production",
            owner: "DBA",
            engine,
            host: "10.0.1.50",
            port: 6379,
          },
          governance: {
            executionEnabled: true,
            credentialState: "secret_resolved",
            auditRequired: true,
            safetyState: "readonly_sandbox_enabled",
            safetyNote: "Ready",
            policyNotes: [],
          },
          connections: [
            {
              database: "",
              defaultSchema: "",
              enabled: true,
              environmentPolicy: "all_environments",
              runtime: "unsupported_target",
            },
          ],
        });

        const derived = deriveGovernanceReadinessFromTarget(target, null);
        expect(derived.source).toBe("target");
        expect(derived.readiness).toBe("ready");
        expect(derived.credentialState).toBe("secret_resolved");

        if (engine === "redis") {
          const ui = renderApp(<QueryGovernancePanel target={target} inline />, {
            identity: ADMIN_OPERATOR,
            locale: "en",
          });
          expect(screen.queryByTestId("governance-blocker-badge")).toBeNull();
          expect(
            screen.getByTestId("governance-readiness-indicator"),
          ).toHaveAttribute("data-readiness", "ready");
          expect(
            screen.getByTestId("governance-readiness-indicator"),
          ).toHaveAttribute("data-readiness-source", "target");

          await user.click(
            screen.getByRole("button", { name: /governance.*details/i }),
          );
          expect(
            screen.queryByTestId("governance-connections-readiness"),
          ).toBeNull();
          ui.unmount();
        }
      }

      // PG unmatched active database must NOT misreport a ready sibling as matched
      const pgUnmatched = buildPgQueryTarget({
        readiness: "credential_required",
        governance: {
          executionEnabled: false,
          credentialState: "secret_missing",
          auditRequired: true,
          safetyState: "credential_missing",
          safetyNote: "",
          policyNotes: [],
        },
        connections: [
          {
            database: "live",
            defaultSchema: "public",
            enabled: true,
            environmentPolicy: "all_environments",
            runtime: "secret_resolved",
          },
        ],
      });
      const derivedUnmatched = deriveGovernanceReadinessFromTarget(
        pgUnmatched,
        "removed",
      );
      expect(derivedUnmatched.source).toBe("connections");
      expect(derivedUnmatched.readiness).toBe("credential_required");
      expect(derivedUnmatched.credentialState).toBe("missing_metadata");
      expect(derivedUnmatched.activeConnection).toBeNull();

      // PG connection row with missing runtime must conservatively report credential_required / secret_missing
      const pgMissingRuntime = buildPgQueryTarget({
        readiness: "credential_required",
        governance: {
          executionEnabled: false,
          credentialState: "secret_missing",
          auditRequired: true,
          safetyState: "credential_missing",
          safetyNote: "",
          policyNotes: [],
        },
        connections: [
          {
            database: "live",
            defaultSchema: "public",
            enabled: true,
            environmentPolicy: "all_environments",
            runtime: undefined,
          },
        ],
      });
      const derivedMissingRuntime = deriveGovernanceReadinessFromTarget(
        pgMissingRuntime,
        "live",
      );
      expect(derivedMissingRuntime.readiness).toBe("credential_required");
      expect(derivedMissingRuntime.credentialState).toBe("secret_missing");
      expect(derivedMissingRuntime.readyConnectionCount).toBe(0);
    });

    it("enforces bounded pg_repack plan options (waitTimeoutSec 10..300, jobs 1..4) and 100% zh-CN/en locale key parity", async () => {
      const user = userEvent.setup();
      const pgCred: ScopedDBExecCredential = {
        id: 19,
        name: "prod-pg-exec",
        resourceId: 42,
        engine: "postgresql",
        allowedDatabases: ["orders_prod_pg"],
        allowedModes: ["pg_repack"],
        maxDmlRowsPerChange: 10_000,
        enabled: true,
      };
      mockListScopedExecCreds.mockResolvedValue({ items: [pgCred] });
      mockListExecPlans.mockResolvedValue({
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

      renderApp(
        <ChangeSqlExecutionPanel
          change={buildPgChange({ id: 78, status: "draft" })}
          canMutate
          isAdmin
        />,
        { identity: ADMIN_OPERATOR, locale: "en" },
      );

      const targetInput = await screen.findByTestId(
        "sql-exec-plan-repack-target-input",
      );
      await user.type(targetInput, '"public"."orders"');

      // Out-of-bounds waitTimeoutSec (< 10)
      const waitInput = screen.getByTestId(
        "sql-exec-plan-repack-wait-timeout-input",
      );
      await user.clear(waitInput);
      await user.type(waitInput, "5");
      // Remove HTML min attribute constraint to exercise JS validation guard directly
      waitInput.removeAttribute("min");
      await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
      expect(await screen.findByTestId("sql-exec-plan-error")).toHaveTextContent(
        "between 10 and 300",
      );
      expect(mockCompileExecPlan).not.toHaveBeenCalled();

      // Out-of-bounds jobs (> 4)
      await user.clear(waitInput);
      await user.type(waitInput, "60");
      const jobsInput = screen.getByTestId("sql-exec-plan-repack-jobs-input");
      jobsInput.removeAttribute("max");
      await user.clear(jobsInput);
      await user.type(jobsInput, "8");
      await user.click(screen.getByTestId("sql-exec-plan-compile-button"));
      expect(await screen.findByTestId("sql-exec-plan-error")).toHaveTextContent(
        "between 1 and 4",
      );
      expect(mockCompileExecPlan).not.toHaveBeenCalled();

      // Verify 100% recursive key parity between zh-CN and en catalogs
      const collectKeys = (obj: Record<string, unknown>, prefix = ""): string[] =>
        Object.keys(obj)
          .sort()
          .flatMap((key) => {
            const next = prefix ? `${prefix}.${key}` : key;
            const val = obj[key];
            if (val && typeof val === "object" && !Array.isArray(val)) {
              return collectKeys(val as Record<string, unknown>, next);
            }
            return [next];
          });
      expect(collectKeys(zhMessages as Record<string, unknown>)).toEqual(
        collectKeys(enMessages as Record<string, unknown>),
      );
    });
  });
});
