import { expect, test, type Page, type Route } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

const USE_MOCK_ONLY = process.env.V180_E2E_MOCK === "1";

type MockState = {
  credentials: Array<Record<string, unknown>>;
  targets: Array<Record<string, unknown>>;
  remediations: Array<Record<string, unknown>>;
  scheduledJobs: Array<Record<string, unknown>>;
};

function createInitialMockState(): MockState {
  return {
    credentials: [
      {
        id: 5,
        name: "prod-mysql-ro",
        engine: "mysql",
        credentialKind: "diagnostic_ro",
        keyId: "v1-primary",
        lastTestedAt: null,
        lastTestFlavor: null,
        lastTestVersion: null,
        lastCapabilities: null,
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        rotatedAt: "2026-12-13T08:00:00Z",
        createdAt: "2026-12-13T08:00:00Z",
        updatedAt: "2026-12-13T08:00:00Z",
      },
      {
        id: 6,
        name: "prod-mysql-kill",
        engine: "mysql",
        credentialKind: "remediation_kill",
        keyId: "v1-primary",
        lastTestedAt: null,
        lastTestFlavor: null,
        lastTestVersion: null,
        lastCapabilities: null,
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        rotatedAt: "2026-12-13T08:00:00Z",
        createdAt: "2026-12-13T08:00:00Z",
        updatedAt: "2026-12-13T08:00:00Z",
      },
    ],
    targets: [
      {
        id: 9,
        resourceId: 22,
        resourceName: "prod-mysql-01",
        environmentId: 1,
        environmentName: "Production",
        environmentTier: "production",
        targetGeneration: 1,
        engine: "mysql",
        boundHost: "10.0.0.22",
        boundPort: 3306,
        diagCredentialId: 5,
        diagCredentialName: "prod-mysql-ro",
        remediationCredentialId: 6,
        remediationCredentialName: "prod-mysql-kill",
        monitoredReplicaResourceIds: [],
        thresholds: {
          lockWaitWarningMs: 5000,
          lockWaitCriticalMs: 30000,
          trxAgeWarningSec: 60,
          trxAgeCriticalSec: 300,
          replicationLagWarningMs: 5000,
          replicationLagCriticalMs: 30000,
          blockedSessionsWarning: 1,
          blockedSessionsCritical: 5,
          deadlockDeltaWarning: 1,
          deadlockDeltaCritical: 10,
        },
        autoIncidentEnabled: true,
        enabled: true,
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        createdAt: "2026-12-13T08:05:00Z",
        updatedAt: "2026-12-13T08:05:00Z",
      },
    ],
    remediations: [],
    scheduledJobs: [],
  };
}

async function installV180MockRoutes(page: Page, state: MockState) {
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
    if (path === "/owners") {
      return json(200, {
        items: [
          {
            id: 2,
            name: "Platform DBA",
            contact: "dba@controlhub.invalid",
            description: "",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      });
    }
    if (path === "/teams") {
      return json(200, {
        items: [
          {
            id: 10,
            slug: "dba",
            name: "DBA Team",
            description: "",
            ownerId: 2,
            version: 1,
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
            id: 23,
            resourceType: "database_instance",
            resourceSubtype: "mysql",
            name: "prod-mysql-02",
            displayName: "prod-mysql-02",
            environmentId: 1,
            ownerId: 2,
            lifecycleStatus: "running",
            healthStatus: "healthy",
            source: "manual",
            externalId: "mysql-23",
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
    if (path === "/resources/22" && method === "GET") {
      return json(200, {
        resource: {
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
        profile: {},
      });
    }

    if (path === "/databases/22/diagnostics/overview" && method === "GET") {
      return json(200, {
        resourceId: 22,
        resourceName: "prod-mysql-01",
        targetGeneration: 1,
        engine: "mysql",
        serverFlavor: "mysql",
        serverVersion: "8.4.3",
        status: "warning",
        capturedAt: "2026-12-13T10:00:00Z",
        detailRedactedByScope: false,
        capabilities: {
          sessions: "available",
          locks: "available",
          replication: "available",
          deadlocks: "available",
          slowDigests: "available",
          galera: "unsupported",
          binlogBackup: "available",
          globalKill: false,
        },
        locks: {
          status: "available",
          activeSessions: 8,
          blockedSessions: 1,
          rootBlockerCount: 1,
          maxLockWaitMs: 12400,
          maxTrxAgeSec: 84,
          partialTree: false,
          sessions: [
            {
              sessionId: "4201",
              threadId: 301,
              dbUser: "orders_rw",
              host: "10.0.1.5:51200",
              dbName: "orders",
              command: "Query",
              state: "Updating",
              timeSec: 84,
              trxId: "TRX-4201",
              trxAgeSec: 84,
              rowsLocked: 180,
              rowsModified: 12,
              lockType: "RECORD",
              lockMode: "X",
              lockStatus: "GRANTED",
              objectSchema: "orders",
              objectName: "orders",
              indexName: "PRIMARY",
              blockingSessionId: null,
              isRootBlocker: true,
              blockedCount: 1,
              waitAgeMs: null,
              actionable: true,
              observationHandle: "sealed-handle-e2e-4201",
            },
          ],
          blockingWaits: [
            {
              waiterSessionId: "4202",
              blockerSessionId: "4201",
              lockType: "RECORD",
              lockMode: "X",
              objectSchema: "orders",
              objectName: "orders",
              indexName: "PRIMARY",
              waitAgeMs: 12400,
            },
          ],
          metadataLockWaits: [],
        },
        replication: {
          status: "available",
          role: "replica",
          maxLagMs: 320,
          channels: [
            {
              channelName: "",
              sourceHost: "10.0.0.10",
              sourcePort: 3306,
              ioRunning: "yes",
              sqlRunning: "yes",
              lagMs: 320,
              lastIoErrno: 0,
              lastSqlErrno: 0,
              state: "healthy",
            },
          ],
          groupMembers: [],
          galera: null,
        },
        deadlocks: {
          status: "available",
          totalCount: 3,
          delta: 1,
          metricEnabled: true,
          observationMode: "cumulative_delta",
        },
        slowDigests: {
          status: "available",
          items: [
            {
              schemaName: "orders",
              digest: "ef89ab1200",
              digestText: "SELECT * FROM `orders` WHERE `status` = ?",
              textUnavailable: false,
              countStar: 1500,
              totalLatencyMs: 42000,
              avgLatencyMs: 28,
              maxLatencyMs: 640,
              rowsExamined: 90000,
              rowsSent: 1500,
              createdTmpDiskTables: 0,
              fullScanCount: 1,
            },
          ],
        },
        binlogBackup: {
          status: "available",
          taskId: "bs-22",
          taskState: "RUNNING",
          replicationStatus: "NORMAL",
          lagSeconds: 2,
          lastEventAt: "2026-12-13T09:59:58Z",
          windowStartAt: "2026-12-06T00:00:00Z",
          windowEndAt: "2026-12-13T09:59:58Z",
          windowContinuous: true,
          windowBreakCount: 0,
          openFindingsCount: 0,
          criticalFindingsCount: 0,
          uploadFailureCount: 0,
        },
        remediationAvailable: true,
        errorCode: null,
        errorSummary: null,
      });
    }

    if (path === "/databases/22/diagnostics/history" && method === "GET") {
      return json(200, {
        resourceId: 22,
        targetGeneration: 1,
        items: [
          {
            id: 901,
            resourceId: 22,
            targetGeneration: 1,
            engine: "mysql",
            serverFlavor: "mysql",
            capturedAt: "2026-12-13T09:55:00Z",
            status: "warning",
            activeSessions: 8,
            blockedSessions: 1,
            maxLockWaitMs: 12400,
            maxTrxAgeSec: 84,
            replicationLagMs: 320,
            deadlockDelta: 1,
            pgXidFreezeRatioPct: null,
            pgInactiveSlotCount: null,
            summaryJson: {},
            errorCode: null,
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
    }

    if (path === "/databases/22/remediations" && method === "GET") {
      return json(200, {
        resourceId: 22,
        targetGeneration: 1,
        detailRedactedByScope: false,
        items: state.remediations,
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: state.remediations.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }

    if (path === "/databases/22/remediations" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      const created = {
        id: 700 + state.remediations.length + 1,
        actionKey: `REM-E2E-${state.remediations.length + 1}`,
        idempotencyKey: String(body.idempotencyKey ?? "k1"),
        resourceId: 22,
        targetGeneration: 1,
        engine: "mysql",
        actionKind: String(body.actionKind ?? "mysql_kill_query"),
        targetSessionRef: "4201",
        fingerprintJson: {},
        reason: String(body.reason ?? ""),
        actorUserId: 1,
        stepUpProofRef: body.totpCode ? "totp-verified" : "",
        status: "observed_ended",
        outcomeCode: null,
        outcomeSummary: "Query cancelled and observed ended",
        linkedIncidentId: null,
        createdAt: "2026-12-13T10:01:00Z",
        updatedAt: "2026-12-13T10:01:01Z",
      };
      state.remediations.unshift(created);
      return json(201, created);
    }

    if (path === "/admin/db-diagnostic-credentials" && method === "GET") {
      return json(200, { items: state.credentials });
    }

    if (path === "/admin/db-diagnostic-credentials/5/test" && method === "POST") {
      return json(200, {
        credentialId: 5,
        reachable: true,
        flavor: "mysql",
        version: "8.4.3",
        galeraActive: false,
        capabilities: {
          sessions: "available",
          locks: "available",
          replication: "available",
          deadlocks: "available",
          slowDigests: "available",
          galera: "unsupported",
        },
        overprivileged: false,
        warnings: [],
        testedAt: "2026-12-13T10:02:00Z",
        errorCode: null,
        errorSummary: null,
      });
    }

    if (path === "/admin/db-diagnostic-targets" && method === "GET") {
      return json(200, { items: state.targets });
    }

    if (path === "/admin/db-diagnostic-targets" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      const created = {
        id: 10 + state.targets.length,
        resourceId: Number(body.resourceId ?? 23),
        resourceName: "prod-mysql-02",
        environmentId: 1,
        environmentName: "Production",
        environmentTier: "production",
        targetGeneration: 1,
        engine: String(body.engine ?? "mysql"),
        boundHost: "10.0.0.23",
        boundPort: 3306,
        diagCredentialId: Number(body.diagCredentialId ?? 5),
        diagCredentialName: "prod-mysql-ro",
        remediationCredentialId: null,
        remediationCredentialName: null,
        monitoredReplicaResourceIds: [],
        thresholds: body.thresholds,
        autoIncidentEnabled: Boolean(body.autoIncidentEnabled),
        enabled: Boolean(body.enabled ?? true),
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        createdAt: "2026-12-13T10:03:00Z",
        updatedAt: "2026-12-13T10:03:00Z",
      };
      state.targets.push(created);
      return json(201, created);
    }

    if (path === "/ops/schedules" && method === "GET") {
      return json(200, {
        items: state.scheduledJobs,
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: state.scheduledJobs.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }

    if (path === "/ops/schedules" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      const created = {
        id: 80 + state.scheduledJobs.length,
        name: String(body.name ?? "DB Sweep"),
        description: String(body.description ?? ""),
        jobKind: String(body.jobKind ?? "db_diagnostics_sweep"),
        cronExpr: String(body.cronExpr ?? "*/5 * * * *"),
        timezone: String(body.timezone ?? "UTC"),
        enabled: Boolean(body.enabled ?? true),
        isGlobal: Boolean(body.isGlobal ?? true),
        scopeEnvironmentId: null,
        scopeOwnerId: null,
        owningTeamId: null,
        configJson: (body.configJson as Record<string, unknown>) ?? {},
        status: "idle",
        nextRunAt: "2026-12-13T10:05:00Z",
        lastRunId: null,
        lastRunAt: null,
        lastRunStatus: null,
        lastRunDurationMs: null,
        lastError: null,
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        createdAt: "2026-12-13T10:04:00Z",
        updatedAt: "2026-12-13T10:04:00Z",
      };
      state.scheduledJobs.push(created);
      return json(201, created);
    }

    if (path === "/runbooks" && method === "GET") {
      return json(200, {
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
    }

    return json(200, { items: [] });
  });
}

for (const locale of ["en", "zh-CN"] as const) {
  test.describe(`v1.8.0 DB Diagnostics Console (${locale})`, () => {
    test(`walks overview -> blocking tree -> Step-Up TOTP remediation -> history -> /settings/db-diagnostics probe & bind -> /schedules sweep (${locale})`, async ({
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
        // installing route stubs for the deterministic DB diagnostics scenarios.
        await loginViaUI(page, "admin");
        await page.goto("about:blank");
      }
      await installV180MockRoutes(page, state);

      // 1. Live diagnostics overview -> blocking tree -> Step-Up TOTP remediation -> history & ledger
      await page.goto("/databases/22/diagnostics");
      await expect(page.getByTestId("db-diagnostics-page")).toBeVisible();
      await expect(page.getByTestId("db-diag-flavor-badge")).toContainText(
        "MySQL 8.4.3",
      );
      await expect(
        page.getByTestId("db-diag-blocking-edges-table"),
      ).toContainText("4202");
      await expect(page.getByTestId("db-diag-binlog-card")).toContainText(
        "RUNNING",
      );

      // Open controlled remediation modal on actionable session 4201
      await page.getByTestId("db-diag-cancel-query-4201").click();
      await expect(page.getByTestId("db-diag-remediation-modal")).toBeVisible();
      await page
        .getByTestId("remediation-reason-input")
        .fill("Cancel root blocker locking checkout orders table");
      await page.getByTestId("remediation-totp-input").fill("123456");
      await page.getByTestId("remediation-submit-button").click();

      await expect(page.getByTestId("remediation-outcome-panel")).toHaveAttribute(
        "data-outcome-status",
        "observed_ended",
      );
      await page.getByTestId("remediation-close-button").click();

      // Verify Trend History & Remediation Ledger tabs
      await page.getByTestId("db-diag-tab-history").click();
      await expect(page.getByTestId("db-diag-history-table")).toContainText(
        "12.4 s",
      );
      await page.getByTestId("db-diag-tab-remediations").click();
      await expect(page.getByTestId("db-diag-remediations-table")).toContainText(
        "REM-E2E-1",
      );

      // 2. Admin /settings/db-diagnostics: capability probe & target binding
      await page.goto("/settings/db-diagnostics");
      await expect(page.getByTestId("db-diag-settings-page")).toBeVisible();
      await page.getByTestId("db-diag-cred-test-5").click();
      await expect(
        page.getByTestId("db-diag-cred-probe-result-5"),
      ).toContainText("MySQL 8.4.3");

      await page.getByTestId("db-diag-settings-tab-targets").click();
      await expect(page.getByTestId("db-diag-target-row-9")).toBeVisible();
      await page.getByTestId("db-diag-target-create-button").click();
      await expect(
        page.getByTestId("db-diag-target-nonsecret-notice"),
      ).toBeVisible();
      await page
        .getByTestId("db-diag-target-resource-select")
        .selectOption("23");
      await page
        .getByTestId("db-diag-target-diag-cred-select")
        .selectOption("5");
      await page.getByTestId("db-diag-target-submit").click();
      await expect(page.getByTestId("db-diag-targets-list")).toContainText(
        "prod-mysql-02",
      );

      // 3. /schedules db_diagnostics_sweep kind creation
      await page.goto("/schedules");
      await expect(page.getByTestId("schedules-page")).toBeVisible();
      await page.getByTestId("schedules-create-button").click();
      await page
        .getByTestId("schedule-name-input")
        .fill(`DB Sweep ${locale}`);
      await page
        .getByTestId("schedule-kind-select")
        .selectOption("db_diagnostics_sweep");
      await page.getByTestId("schedule-db-diag-max-targets-input").fill("30");
      await page.getByTestId("schedule-db-diag-retention-days-input").fill("14");
      await page.getByTestId("schedule-is-global-checkbox").check();
      await page.getByTestId("schedule-form-submit").click();
      await expect(page.getByTestId("schedules-table")).toContainText(
        `DB Sweep ${locale}`,
      );

      assertClean(consoleMessages, networkErrors);
    });
  });
}
