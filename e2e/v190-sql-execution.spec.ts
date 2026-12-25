import { expect, test, type Page, type Route } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

const USE_MOCK_ONLY = process.env.V190_E2E_MOCK === "1";

const PLAN_SHA = "a".repeat(64);
const FLASHBACK_SHA = "b".repeat(64);
const ARTIFACT_SHA = "e".repeat(64);
const ONE_TIME_RUNNER_TOKEN = `chdr_${"f".repeat(64)}`;

type MockState = {
  change42: Record<string, unknown>;
  plans42: Array<Record<string, unknown>>;
  exec42: Record<string, unknown> | null;
  change43: Record<string, unknown>;
  plans43: Array<Record<string, unknown>>;
  exec43: Record<string, unknown>;
  flashbackPreviewQueued: boolean;
  flashbackPreviewPolls: number;
  rollbackQueued: boolean;
  rollbackPolls: number;
  credentials: Array<Record<string, unknown>>;
  runners: Array<Record<string, unknown>>;
};

function createInitialMockState(): MockState {
  return {
    change42: {
      id: 42,
      changeKey: "CHG-2026-0042",
      title: "Online index migration on orders",
      description: "Add secondary status index via gh-ost",
      changeType: "database_ddl",
      executionKind: "managed_sql",
      riskLevel: "high",
      status: "draft",
      resourceId: 22,
      scopeEnvironmentId: 1,
      scopeOwnerId: 2,
      owningTeamId: 10,
      plannedStartAt: null,
      plannedEndAt: null,
      rollbackPlan: "Drop added index if latency regresses",
      specSha256: "c".repeat(64),
      approvedSqlPrecheckId: null,
      approvedSqlExecutionPlanId: null,
      latestSqlPrecheck: {
        id: 101,
        sqlSha256: "d".repeat(64),
        engine: "mysql",
        statementCount: 1,
        findingCount: 0,
        targetResourceId: 22,
        riskLevel: "medium",
        hasCriticalFindings: false,
        liveCheckStatus: "succeeded",
        createdByUserId: 10,
        createdAt: "2026-12-13T08:00:00Z",
      },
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
      createdAt: "2026-12-13T08:00:00Z",
      updatedAt: "2026-12-13T08:00:00Z",
      environmentName: "Production",
      environmentTier: "production",
      owningTeamName: "DBA Team",
    },
    plans42: [],
    exec42: null,
    change43: {
      id: 43,
      changeKey: "CHG-2026-0043",
      title: "Batched DML cleanup on orders",
      description: "Update stale pending orders in batches",
      changeType: "database_dml",
      executionKind: "managed_sql",
      riskLevel: "medium",
      status: "completed",
      resourceId: 22,
      scopeEnvironmentId: 1,
      scopeOwnerId: 2,
      owningTeamId: 10,
      plannedStartAt: null,
      plannedEndAt: null,
      rollbackPlan: "binlogviz flashback rollback",
      specSha256: "c".repeat(64),
      approvedSqlPrecheckId: 102,
      approvedSqlExecutionPlanId: 502,
      latestSqlPrecheck: {
        id: 102,
        sqlSha256: "d".repeat(64),
        engine: "mysql",
        statementCount: 1,
        findingCount: 0,
        targetResourceId: 22,
        riskLevel: "low",
        hasCriticalFindings: false,
        liveCheckStatus: "succeeded",
        createdByUserId: 10,
        createdAt: "2026-12-13T08:00:00Z",
      },
      requesterUserId: 10,
      approvedByUserId: 1,
      approvedAt: "2026-12-13T08:30:00Z",
      approvalExpiresAt: "2026-12-14T08:30:00Z",
      rejectedByUserId: null,
      rejectionReason: null,
      freezeOverride: false,
      freezeOverrideWindowId: null,
      freezeOverrideByUserId: null,
      freezeOverrideReason: null,
      freezeOverrideAt: null,
      linkedIncidentId: null,
      startedAt: "2026-12-13T09:00:00Z",
      completedAt: "2026-12-13T09:02:00Z",
      outcomeSummary: null,
      version: 4,
      createdAt: "2026-12-13T08:00:00Z",
      updatedAt: "2026-12-13T09:02:00Z",
      environmentName: "Production",
      environmentTier: "production",
      owningTeamName: "DBA Team",
    },
    plans43: [
      {
        id: 502,
        changeRequestId: 43,
        precheckId: 102,
        changeSpecSha256: "c".repeat(64),
        originalSqlSha256: "d".repeat(64),
        planSha256: PLAN_SHA,
        physicalEngine: "mysql",
        serverFlavor: "mysql",
        engineVersion: "8.0.40",
        targetResourceId: 22,
        targetEnvironmentTier: "production",
        databaseName: "orders_db",
        schemaName: "",
        execCredentialId: 12,
        execCredentialPolicyVersion: 2,
        executionMode: "dml_batched",
        renderedSteps: [
          {
            ordinal: 1,
            kind: "dml_batched",
            databaseName: "orders_db",
            tableName: "orders",
            renderedSql:
              "UPDATE `orders_db`.`orders` SET `status` = 'archived' WHERE `id` IN (?)",
          },
        ],
        bounds: {
          maxAffectedRows: 5000,
          statementTimeoutSec: 30,
          batchSize: 500,
          sleepMs: 100,
          maxLagMs: 2000,
          lagCheckMode: "required",
          cutoverRequired: false,
        },
        createdByUserId: 10,
        createdAt: "2026-12-13T08:15:00Z",
      },
    ],
    exec43: {
      id: 902,
      executionKey: "EXEC-2026-0902",
      changeRequestId: 43,
      planId: 502,
      precheckId: 102,
      targetResourceId: 22,
      canonicalDbKey: "22:orders_db",
      status: "succeeded",
      execCredentialId: 12,
      execCredentialPolicyVersion: 2,
      engine: "mysql",
      executionMode: "dml_batched",
      initiatedByUserId: 1,
      attemptEpoch: 1,
      progressPercent: 100,
      rowsMatched: 240,
      rowsAffected: 240,
      currentBatch: 2,
      controlSignal: "none",
      signalSeq: 0,
      ackedSignalSeq: 0,
      recoveryCoords: {
        engine: "mysql",
        serverFlavor: "mysql",
        mysqlGtidExecuted: "3e11fa47-71ca-11e1-9e33-c80aa9429562:1-2",
        gtidScope: "session",
        gtidTruncated: false,
        binlogFormat: "ROW",
        binlogRowImage: "FULL",
      },
      startedAt: "2026-12-13T09:00:00Z",
      finishedAt: "2026-12-13T09:02:00Z",
      version: 2,
      createdAt: "2026-12-13T09:00:00Z",
      updatedAt: "2026-12-13T09:02:00Z",
      steps: [
        {
          id: 21,
          executionId: 902,
          stepOrdinal: 1,
          attemptNumber: 1,
          stepKind: "dml_batched",
          status: "succeeded",
          rowsMatched: 240,
          rowsAffected: 240,
          startedAt: "2026-12-13T09:00:00Z",
          finishedAt: "2026-12-13T09:02:00Z",
          createdAt: "2026-12-13T09:00:00Z",
          updatedAt: "2026-12-13T09:02:00Z",
        },
      ],
    },
    flashbackPreviewQueued: false,
    flashbackPreviewPolls: 0,
    rollbackQueued: false,
    rollbackPolls: 0,
    credentials: [
      {
        id: 12,
        name: "prod-orders-mysql-exec",
        resourceId: 22,
        resourceName: "prod-mysql-01",
        engine: "mysql",
        boundHost: "10.0.0.22",
        boundPort: 3306,
        allowedDatabases: ["orders_db"],
        allowedModes: ["dml_single_tx", "dml_batched", "mysql_ghost"],
        maxDmlRowsPerChange: 50000,
        keyId: "v1-primary",
        enabled: true,
        version: 1,
        policyVersion: 2,
        createdByUserId: 1,
        updatedByUserId: null,
        rotatedAt: "2026-12-13T07:00:00Z",
        createdAt: "2026-12-13T07:00:00Z",
        updatedAt: "2026-12-13T07:00:00Z",
      },
    ],
    runners: [
      {
        id: 7,
        name: "prod-ddl-runner-01",
        runnerKey: "runner-us-east-01",
        scopeEnvironmentId: 1,
        allowedResourceIds: [22],
        allowedModes: ["mysql_ghost", "binlogviz_flashback"],
        pinnedImageDigest: "sha256:abcdef1234567890",
        toolVersions: {
          runnerVersion: "1.9.0",
          ghOstVersion: "1.1.7",
          binlogvizVersion: "0.9.4",
        },
        lastHeartbeatAt: "2026-12-13T09:50:00Z",
        status: "active",
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        createdAt: "2026-12-13T08:00:00Z",
        updatedAt: "2026-12-13T09:50:00Z",
      },
    ],
  };
}

async function installV190MockRoutes(page: Page, state: MockState) {
  await page.route("**/api/operator-session", async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        userId: 1,
        email: "admin@controlhub.invalid",
        displayName: "Mock Global Admin",
        role: "admin",
        accessMode: "global",
        features: { deploymentInvestigation: false },
      }),
    });
  });

  await page.route("**/api/proxy/**", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/proxy/, "");
    const method = req.method();

    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

    if (path === "/security-policy/me") {
      return json(200, {
        requireMfaForAdmins: false,
        requireMfaForProductionAccess: false,
        requireMfaForAllUsers: false,
        appliesToLocalPasswordLogins: false,
        mfaEnrolled: true,
        mfaRequiredForActor: false,
        productionAccessRequiresMfa: false,
      });
    }
    if (path === "/environments") {
      return json(200, {
        items: [
          {
            id: 1,
            name: "Production",
            slug: "prod",
            tier: "production",
            description: "Production environment",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      });
    }
    if (path === "/resources" && method === "GET") {
      return json(200, {
        items: [
          {
            id: 22,
            resourceType: "database_instance",
            resourceSubtype: "mysql",
            name: "prod-mysql-01",
            displayName: "prod-mysql-01",
            environmentId: 1,
            ownerId: 2,
            lifecycleStatus: "running",
            healthStatus: "healthy",
            source: "manual",
            externalId: "mysql-22",
            labels: {},
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-13T00:00:00Z",
          },
          {
            id: 35,
            resourceType: "database_instance",
            resourceSubtype: "postgresql",
            name: "prod-pg-01",
            displayName: "prod-pg-01",
            environmentId: 1,
            ownerId: 2,
            lifecycleStatus: "running",
            healthStatus: "healthy",
            source: "manual",
            externalId: "pg-35",
            labels: {},
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-13T00:00:00Z",
          },
        ],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 2,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }
    if (path === "/query/targets") {
      return json(200, { items: [] });
    }

    // --- Change #42 lifecycle ---
    if (path === "/changes/42" && method === "GET") {
      return json(200, state.change42);
    }
    if (path === "/changes/42/preflight" && method === "GET") {
      return json(200, {
        reportId: null,
        changeRequestId: 42,
        changeKey: "CHG-2026-0042",
        changeSpecSha256: "c".repeat(64),
        precheckId: 101,
        planId: state.plans42.length > 0 ? 501 : null,
        targetResourceId: 22,
        targetDisplayName: "prod-mysql-01",
        verdict: "green",
        greenCount: 1,
        yellowCount: 0,
        redCount: 0,
        grayCount: 0,
        timedOut: false,
        durationMs: 42,
        checks: [
          {
            checkKey: "sql_static_audit",
            status: "green",
            severity: "info",
            durationMs: 12,
            summary: "",
            detailCode: "sql_audit_clean",
            metrics: { findingCount: 0 },
          },
        ],
        affectedOwners: [],
        restrictedImpactedCount: 0,
        notificationDraft: "CHG-2026-0042 pre-flight green",
        evaluatedAt: "2026-12-13T08:15:00Z",
        latestSavedReportId: null,
        latestSavedAt: null,
      });
    }
    if (path === "/changes/42/preflight/history" && method === "GET") {
      return json(200, { items: [] });
    }
    if (path === "/changes/42/sql-prechecks" && method === "GET") {
      return json(200, {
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
    }
    if (path === "/changes/42/execution-plans" && method === "GET") {
      return json(200, {
        items: state.plans42,
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: state.plans42.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }
    if (path === "/changes/42/execution-plans" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      const compiled = {
        id: 501,
        changeRequestId: 42,
        precheckId: 101,
        changeSpecSha256: "c".repeat(64),
        originalSqlSha256: "d".repeat(64),
        planSha256: PLAN_SHA,
        physicalEngine: "mysql",
        serverFlavor: "mysql",
        engineVersion: "8.0.40",
        targetResourceId: 22,
        targetEnvironmentTier: "production",
        databaseName: String(body.databaseName ?? "orders_db"),
        schemaName: "",
        execCredentialId: Number(body.execCredentialId ?? 12),
        execCredentialPolicyVersion: 2,
        executionMode: String(body.executionMode ?? "mysql_ghost"),
        renderedSteps: [
          {
            ordinal: 1,
            kind: "mysql_ghost",
            databaseName: "orders_db",
            tableName: "orders",
            renderedSql:
              "ALTER TABLE `orders_db`.`orders` ADD INDEX `idx_status` (`status`)",
          },
        ],
        bounds: {
          maxAffectedRows: 0,
          statementTimeoutSec: 30,
          batchSize: 500,
          sleepMs: 100,
          maxLagMs: 2000,
          lagCheckMode: "required",
          cutoverRequired: true,
          allowOnMaster: false,
        },
        externalAudit: {
          provider: "deltascope",
          status: "audited",
          preset: "safety",
          verdict: "pass",
          summary: { statements: 1, blockers: 0, warnings: 0, notices: 1 },
          findings: [],
        },
        createdByUserId: 10,
        createdAt: "2026-12-13T08:10:00Z",
      };
      state.plans42 = [compiled];
      state.change42 = { ...state.change42, executionKind: "managed_sql" };
      return json(201, compiled);
    }
    if (path === "/changes/42/submit" && method === "POST") {
      state.change42 = { ...state.change42, status: "pending_approval" };
      return json(200, state.change42);
    }
    if (path === "/changes/42/approve" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (
        body.expectedPrecheckId !== 101 ||
        body.expectedPlanSha256 !== PLAN_SHA
      ) {
        return json(409, {
          error: "sql_exec_plan_mismatch",
          message: "expectedPrecheckId/expectedPlanSha256 mismatch",
        });
      }
      state.change42 = {
        ...state.change42,
        status: "approved",
        approvedByUserId: 1,
        approvedAt: "2026-12-13T08:20:00Z",
        approvedSqlPrecheckId: 101,
        approvedSqlExecutionPlanId: 501,
      };
      return json(200, state.change42);
    }
    if (path === "/changes/42/execution" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (body.expectedPlanSha256 !== PLAN_SHA || !body.totpCode) {
        return json(403, {
          error: "sql_exec_step_up_required",
          message: "Step-up TOTP required",
        });
      }
      state.change42 = {
        ...state.change42,
        status: "executing",
        startedAt: "2026-12-13T09:00:00Z",
      };
      state.exec42 = {
        id: 901,
        executionKey: "EXEC-2026-0901",
        changeRequestId: 42,
        planId: 501,
        precheckId: 101,
        targetResourceId: 22,
        canonicalDbKey: "22:orders_db",
        status: "awaiting_cutover",
        execCredentialId: 12,
        execCredentialPolicyVersion: 2,
        engine: "mysql",
        executionMode: "mysql_ghost",
        initiatedByUserId: 1,
        attemptEpoch: 1,
        progressPercent: 100,
        rowsMatched: 1000,
        rowsAffected: 1000,
        currentBatch: 2,
        controlSignal: "none",
        signalSeq: 0,
        ackedSignalSeq: 0,
        throttleState: {
          batchNo: 2,
          rowsProcessed: 1000,
          batchSize: 500,
          sleepMs: 100,
          maxLagMs: 2000,
          observedLagMs: 120,
          throttled: false,
        },
        startedAt: "2026-12-13T09:00:00Z",
        finishedAt: null,
        version: 1,
        createdAt: "2026-12-13T09:00:00Z",
        updatedAt: "2026-12-13T09:01:00Z",
        steps: [
          {
            id: 11,
            executionId: 901,
            stepOrdinal: 1,
            attemptNumber: 1,
            stepKind: "mysql_ghost",
            status: "running",
            rowsMatched: 1000,
            rowsAffected: 1000,
            startedAt: "2026-12-13T09:00:00Z",
            finishedAt: null,
            createdAt: "2026-12-13T09:00:00Z",
            updatedAt: "2026-12-13T09:01:00Z",
          },
        ],
      };
      return json(201, state.exec42);
    }
    if (path === "/changes/42/execution" && method === "GET") {
      return json(200, state.exec42);
    }
    if (path === "/changes/42/execution/cut-over" && method === "POST") {
      state.exec42 = {
        ...state.exec42,
        status: "unknown",
        version: 2,
        recoveryCoords: {
          engine: "mysql",
          orphanGuidance: {
            ghostTable: "_orders_gho",
            changelogTable: "_orders_ghc",
            oldTable: "_orders_del",
            inspectionHint: "Inspect SHOW TABLES LIKE '_orders_%' before reconciling.",
          },
        },
      };
      return json(200, state.exec42);
    }
    if (path === "/changes/42/execution/reconcile" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      state.exec42 = {
        ...state.exec42,
        status: String(body.finalOutcome ?? "rolled_back"),
        version: 3,
        reconciledByUserId: 1,
        reconciledAt: "2026-12-13T09:10:00Z",
        reconciliationNote: String(body.note ?? ""),
      };
      state.change42 = {
        ...state.change42,
        status: "rolled_back",
        completedAt: "2026-12-13T09:10:00Z",
      };
      return json(200, state.exec42);
    }

    // --- Change #43 flashback-plan & rollback ---
    if (path === "/changes/43" && method === "GET") {
      return json(200, state.change43);
    }
    if (path === "/changes/43/sql-prechecks" && method === "GET") {
      return json(200, {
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
    }
    if (path === "/changes/43/execution-plans" && method === "GET") {
      return json(200, {
        items: state.plans43,
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: state.plans43.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }
    if (path === "/changes/43/execution" && method === "GET") {
      if (state.flashbackPreviewQueued) {
        state.flashbackPreviewPolls += 1;
        if (state.flashbackPreviewPolls >= 1) {
          const planSummary = {
            planVersion: 2,
            planSha256: FLASHBACK_SHA,
            artifactSha256: ARTIFACT_SHA,
            transactions: 2,
            estimatedRows: 240,
            tables: [
              { table: "orders_db.orders", insert: 0, update: 240, delete: 0 },
            ],
            dmlCounts: { insert: 0, update: 240, delete: 0 },
            conflictMode: "guard",
            conflictCount: 0,
            guardedStatements: 240,
            wouldRefuse: false,
            warnings: [],
            sourceType: "binlog_server",
            generatedAtUtc: "2026-12-13T09:12:00Z",
          };
          state.exec43 = {
            ...state.exec43,
            version: 3,
            recoveryCoords: {
              ...(state.exec43.recoveryCoords as Record<string, unknown>),
              flashbackPlan: planSummary,
              flashbackPlanSha256: FLASHBACK_SHA,
            },
          };
          state.flashbackPreviewQueued = false;
        }
      } else if (state.rollbackQueued) {
        state.rollbackPolls += 1;
        if (state.rollbackPolls >= 1) {
          state.exec43 = {
            ...state.exec43,
            status: "rolled_back",
            progressPercent: 100,
            version: 5,
          };
          state.change43 = { ...state.change43, status: "rolled_back" };
          state.rollbackQueued = false;
        }
      }
      return json(200, state.exec43);
    }
    if (path === "/changes/43/execution/flashback-plan" && method === "POST") {
      if (req.postData() !== null) {
        return json(400, {
          error: "invalid_request",
          message: "flashback-plan endpoint expects no request body",
        });
      }
      state.flashbackPreviewQueued = true;
      state.flashbackPreviewPolls = 0;
      return json(202, {
        executionId: 902,
        executionKey: "EXEC-2026-0902",
        status: "queued",
      });
    }
    if (path === "/changes/43/execution/rollback" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (body.expectedFlashbackPlanSha256 !== FLASHBACK_SHA) {
        return json(409, {
          error: "sql_exec_plan_mismatch",
          message: "expectedFlashbackPlanSha256 mismatch",
        });
      }
      state.rollbackQueued = true;
      state.rollbackPolls = 0;
      state.exec43 = { ...state.exec43, status: "queued", version: 4 };
      state.change43 = { ...state.change43, status: "executing" };
      return json(202, {
        execution: state.exec43,
        rollback: {
          restoredRows: 0,
          skippedDriftedRows: 0,
          failedRows: 0,
          rollbackTable: "orders_db.orders",
          flashbackPlanSha256: FLASHBACK_SHA,
          rolledBackAtUtc: "2026-12-13T09:15:00Z",
        },
      });
    }

    // --- Scoped & Admin /settings/db-execution ---
    if (path === "/db-execution-credentials" && method === "GET") {
      const ridParam = url.searchParams.get("resourceId");
      const rid = ridParam ? Number(ridParam) : null;
      const items = rid
        ? state.credentials.filter((c) => c.resourceId === rid && c.enabled)
        : state.credentials.filter((c) => c.enabled);
      return json(200, { items });
    }
    if (path === "/admin/db-execution-credentials" && method === "GET") {
      return json(200, { items: state.credentials });
    }
    if (path === "/admin/db-execution-credentials" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      const created = {
        id: 13,
        name: String(body.name ?? "prod-pg-exec"),
        resourceId: Number(body.resourceId ?? 35),
        resourceName: "prod-pg-01",
        engine: String(body.engine ?? "postgresql"),
        boundHost: "10.0.0.35",
        boundPort: 5432,
        allowedDatabases: body.allowedDatabases ?? ["billing_db"],
        allowedModes: body.allowedModes ?? ["dml_single_tx", "pg_safe_ddl"],
        maxDmlRowsPerChange: Number(body.maxDmlRowsPerChange ?? 10000),
        keyId: "v1-primary",
        enabled: Boolean(body.enabled ?? true),
        version: 1,
        policyVersion: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        rotatedAt: "2026-12-13T09:20:00Z",
        createdAt: "2026-12-13T09:20:00Z",
        updatedAt: "2026-12-13T09:20:00Z",
      };
      state.credentials.push(created);
      return json(201, created);
    }
    if (path === "/admin/db-ddl-runners" && method === "GET") {
      return json(200, { items: state.runners });
    }
    if (path === "/admin/db-ddl-runners" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      const runner = {
        id: 8,
        name: String(body.name ?? "prod-ddl-runner-02"),
        runnerKey: "runner-us-west-02",
        scopeEnvironmentId: 1,
        allowedResourceIds: body.allowedResourceIds ?? [22],
        allowedModes: body.allowedModes ?? ["mysql_ghost", "binlogviz_flashback"],
        pinnedImageDigest: String(body.pinnedImageDigest ?? ""),
        lastHeartbeatAt: null,
        status: "active",
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        createdAt: "2026-12-13T09:25:00Z",
        updatedAt: "2026-12-13T09:25:00Z",
      };
      state.runners.push(runner);
      return json(201, { runner, token: ONE_TIME_RUNNER_TOKEN });
    }

    return json(200, { items: [] });
  });
}

for (const locale of ["en", "zh-CN"] as const) {
  test.describe(`v1.9.0 Managed SQL Execution & Admin Settings (${locale})`, () => {
    test(`walks /changes/:id plan -> approve -> Step-Up execute -> cut-over -> unknown reconcile -> flashback-plan rollback -> /settings/db-execution (${locale})`, async ({
      page,
      baseURL,
    }) => {
      const consoleMessages = collectConsoleMessages(page);
      const networkErrors = collectNetworkErrors(page);
      const state = createInitialMockState();

      await page.context().addCookies([
        {
          name: "controlhub.locale",
          value: locale,
          url: baseURL ?? "http://localhost:3100",
        },
      ]);
      if (!USE_MOCK_ONLY) {
        // Establish a real HttpOnly consolebff operator session cookie before
        // installing route stubs for the deterministic v1.9.0 scenarios.
        await loginViaUI(page, "admin");
        await page.goto("about:blank");
      }
      await installV190MockRoutes(page, state);

      // 1. /changes/42: compile plan -> submit -> approve (planSha256) -> execute -> cut-over -> unknown reconcile
      await page.goto("/changes/42");
      await expect(page.getByTestId("change-sql-execution-panel")).toBeVisible();
      await expect(
        page.getByTestId("sql-exec-plan-credential-select"),
      ).toHaveValue("12");
      await page
        .getByTestId("sql-exec-plan-mode-select")
        .selectOption("mysql_ghost");
      await page.getByTestId("sql-exec-plan-compile-button").click();
      await expect(page.getByTestId("sql-exec-plan-sha256")).toContainText(
        PLAN_SHA,
      );
      await expect(page.getByTestId("sql-exec-external-audit")).toBeVisible();

      // Submit & Approve with expectedPrecheckId + expectedPlanSha256
      await page.getByTestId("change-action-submit").click();
      await expect(
        page.getByTestId("change-managed-sql-im-disabled-badge"),
      ).toBeVisible();
      await page.getByTestId("change-action-approve").click();

      // Manual /start replaced by governed Step-Up Execute Admission
      await expect(
        page.getByTestId("change-managed-sql-controls-replaced"),
      ).toBeVisible();
      await expect(page.getByTestId("change-action-start")).toHaveCount(0);
      await page.getByTestId("sql-exec-admit-button").click();
      await page.getByTestId("sql-exec-admit-totp-input").fill("123456");
      await page.getByTestId("sql-exec-admit-submit").click();

      // Awaiting cut-over -> Step-Up TOTP cut-over gate
      await expect(page.getByTestId("sql-exec-cutover-banner")).toBeVisible();
      await page.getByTestId("sql-exec-cutover-open-button").click();
      await page.getByTestId("sql-exec-cutover-confirm-checkbox").check();
      await page.getByTestId("sql-exec-cutover-totp-input").fill("654321");
      await page.getByTestId("sql-exec-cutover-submit").click();

      // Unknown state with _orders_gho orphan guidance -> Global Admin reconcile
      await expect(page.getByTestId("sql-exec-unknown-banner")).toBeVisible();
      await expect(page.getByTestId("sql-exec-orphan-guidance")).toContainText(
        "_orders_gho",
      );
      await page.getByTestId("sql-exec-reconcile-open-button").click();
      await page
        .getByTestId("sql-exec-reconcile-outcome-select")
        .selectOption("rolled_back");
      await page
        .getByTestId("sql-exec-reconcile-note-input")
        .fill("Verified orphan _orders_gho cleaned up and table untouched.");
      await page.getByTestId("sql-exec-reconcile-totp-input").fill("111222");
      await page.getByTestId("sql-exec-reconcile-submit").click();
      await expect(page.getByTestId("sql-exec-status-badge")).toHaveAttribute(
        "data-exec-status",
        "rolled_back",
      );

      // 2. /changes/43: async 202 queued flashback-plan -> polled ready preview -> async 202 queued rollback -> polled rolled_back
      await page.goto("/changes/43");
      await expect(
        page.getByTestId("sql-exec-flashback-preview-button"),
      ).toBeVisible();
      await page.getByTestId("sql-exec-flashback-preview-button").click();
      await expect(
        page.getByTestId("sql-exec-flashback-polling"),
      ).toBeVisible();
      await expect(page.getByTestId("sql-exec-polling-badge")).toBeVisible();
      await expect(
        page.getByTestId("sql-exec-flashback-plan-sha"),
      ).toContainText(FLASHBACK_SHA, { timeout: 10000 });
      await expect(page.getByTestId("sql-exec-flashback-polling")).toHaveCount(
        0,
      );

      await page.getByTestId("sql-exec-flashback-apply-button").click();
      await page
        .getByTestId("sql-exec-rollback-reason-input")
        .fill("Revert batched status update after checkout alert");
      await page.getByTestId("sql-exec-rollback-totp-input").fill("222333");
      await page.getByTestId("sql-exec-rollback-submit").click();
      await expect(page.getByTestId("sql-exec-status-badge")).toHaveAttribute(
        "data-exec-status",
        "queued",
      );
      await expect(page.getByTestId("sql-exec-polling-badge")).toBeVisible();
      await expect(page.getByTestId("sql-exec-status-badge")).toHaveAttribute(
        "data-exec-status",
        "rolled_back",
        { timeout: 10000 },
      );
      await expect(page.getByTestId("sql-exec-polling-badge")).toHaveCount(0);

      // 3. /settings/db-execution: create execution credential + register DDL runner with one-time chdr_* token
      await page.goto("/settings/db-execution");
      await expect(page.getByTestId("db-exec-settings-page")).toBeVisible();
      await page.getByTestId("db-exec-cred-create-button").click();
      await page.getByTestId("db-exec-cred-name-input").fill("prod-pg-exec");
      await page.getByTestId("db-exec-cred-resource-select").selectOption("35");
      await page.getByTestId("db-exec-cred-dbs-input").fill("billing_db");
      await page.getByTestId("db-exec-cred-mode-pg_safe_ddl").check();
      const testSecretDsn =
        "execuser:e2e-secret@tcp(10.0.0.35:5432)/billing_db?sslmode=verify-full";
      await page.getByTestId("db-exec-cred-dsn-input").fill(testSecretDsn);
      await page.getByTestId("db-exec-cred-submit").click();
      await expect(page.getByTestId("db-exec-credentials-list")).toContainText(
        "prod-pg-exec",
      );

      await page.getByTestId("db-exec-settings-tab-runners").click();
      await page.getByTestId("db-ddl-runner-create-button").click();
      await page
        .getByTestId("db-ddl-runner-name-input")
        .fill("prod-ddl-runner-02");
      await page.getByTestId("db-ddl-runner-submit").click();
      await expect(
        page.getByTestId("db-ddl-runner-token-modal"),
      ).toBeVisible();
      await expect(
        page.getByTestId("db-ddl-runner-token-value"),
      ).toContainText(ONE_TIME_RUNNER_TOKEN);
      await page.getByTestId("db-ddl-runner-token-close").click();
      await expect(page.getByTestId("db-ddl-runner-token-modal")).toHaveCount(
        0,
      );

      // Zero browser storage of secrets (DSN, chdr_* token, TOTP)
      const storageDump = await page.evaluate(() => ({
        local: JSON.stringify(window.localStorage),
        session: JSON.stringify(window.sessionStorage),
      }));
      expect(storageDump.local).not.toContain("chdr_");
      expect(storageDump.session).not.toContain("chdr_");
      expect(storageDump.local).not.toContain("e2e-secret");
      expect(storageDump.session).not.toContain("e2e-secret");

      assertClean(consoleMessages, networkErrors);
    });
  });
}
