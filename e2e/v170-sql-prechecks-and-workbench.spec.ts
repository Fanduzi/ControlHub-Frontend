import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Route } from "@playwright/test";

import { apiFetch, getAuthToken } from "./api.helpers";
import { loginViaUI } from "./harness/auth";
import { checkBackendHealth } from "./harness/backend-health";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  takeExpectedConsoleStatusError,
  takeExpectedNetworkError,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

const USE_MOCK = process.env.V170_E2E_MOCK === "1";

type MockState = {
  role: "admin" | "viewer";
  userId: number;
  change: {
    id: number;
    changeKey: string;
    title: string;
    description: string;
    changeType: string;
    riskLevel: string;
    status: string;
    resourceId: number | null;
    scopeEnvironmentId: number;
    scopeOwnerId: number;
    owningTeamId: number;
    plannedStartAt: string | null;
    plannedEndAt: string | null;
    rollbackPlan: string;
    specSha256: string;
    approvedSqlPrecheckId: number | null;
    latestSqlPrecheck: Record<string, unknown> | null;
    requesterUserId: number;
    approvedByUserId: number | null;
    approvedAt: string | null;
    approvalExpiresAt: string | null;
    rejectedByUserId: number | null;
    rejectionReason: string | null;
    freezeOverride: boolean;
    freezeOverrideWindowId: number | null;
    freezeOverrideByUserId: number | null;
    freezeOverrideReason: string | null;
    freezeOverrideAt: string | null;
    linkedIncidentId: number | null;
    startedAt: string | null;
    completedAt: string | null;
    outcomeSummary: string | null;
    version: number;
    createdAt: string;
    updatedAt: string;
    environmentName: string;
    environmentTier: string;
    owningTeamName: string;
  };
  prechecks: Array<Record<string, unknown>>;
  snippets: Array<Record<string, unknown>>;
  executeCount: number;
};

async function installV170MockRoutes(page: Page, state: MockState) {
  await page.route("**/api/operator-session", async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        userId: state.userId,
        email: `${state.role}@controlhub.invalid`,
        displayName: state.role === "admin" ? "Mock Global Admin" : "Mock Viewer",
        role: state.role,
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
            name: "Staging",
            slug: "staging",
            tier: "staging",
            description: "",
            createdAt: "2026-12-12T00:00:00Z",
          },
        ],
      });
    }
    if (path === "/teams") {
      return json(200, {
        items: [{ id: 5, slug: "core-platform", name: "Core Platform" }],
      });
    }
    if (path === "/query-targets" && method === "GET") {
      return json(200, {
        items: [
          {
            resourceId: 7,
            resourceName: "staging-mysql",
            displayName: "Staging MySQL",
            resourceType: "database_instance",
            lifecycleStatus: "running",
            healthStatus: "healthy",
            readiness: "ready",
            missingFields: [],
            capability: {
              queryKind: "sql",
              editorMode: "sql",
              languageLabel: "SQL",
            },
            connectionContext: {
              environment: "Staging",
              owner: "DBA Team",
              engine: "mysql",
              host: "mysql-stg.internal",
              port: 3306,
              clusterId: null,
              clusterName: null,
            },
            governance: {
              executionEnabled: true,
              credentialState: "readonly_credential_bound",
              auditRequired: true,
              safetyState: "readonly_ready",
              safetyNote: "Read-only sandbox ready.",
              policyNotes: [],
            },
            availableActions: {
              run: true,
              explain: true,
              export: true,
              saveSheet: true,
              requestAccess: false,
            },
          },
        ],
        pageInfo: {
          page: 1,
          pageSize: 50,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }
    if (path === "/query-workspace" && method === "GET") {
      return json(200, {
        worksheets: [],
        version: 1,
        updatedAt: "2026-12-12T00:00:00Z",
      });
    }
    if (path === "/query-workspace" && method === "PUT") {
      const body = req.postDataJSON() as { worksheets: unknown[]; version: number };
      return json(200, {
        worksheets: body.worksheets,
        version: (body.version ?? 1) + 1,
        updatedAt: "2026-12-12T00:00:00Z",
      });
    }
    if (path.startsWith("/query-targets/7/schema/databases")) {
      return json(200, { items: ["app_staging"], defaultDatabase: "app_staging" });
    }
    if (path.startsWith("/query-targets/7/schema/objects")) {
      return json(200, { items: [] });
    }
    if (path.startsWith("/query-targets/7/executions") && method === "GET") {
      return json(200, { items: [], nextCursor: null });
    }
    if (path === "/me/ai-query-executions") {
      return json(200, { items: [] });
    }
    if (path === "/query-targets/7/execute" && method === "POST") {
      state.executeCount += 1;
      const runNum = state.executeCount;
      return json(200, {
        executionId: 1700 + runNum,
        targetResourceId: 7,
        engine: "mysql",
        status: "success",
        rowCount: runNum === 1 ? 2 : 3,
        durationMs: 12,
        limitApplied: 100,
        truncated: false,
        executedAt: "2026-12-12T08:00:00Z",
        columns: [
          {
            name: "id",
            databaseType: "bigint",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "payload",
            databaseType: "json",
            nullable: true,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "email",
            databaseType: "varchar",
            nullable: true,
            displayMode: "masked_no_copy",
            copyAllowed: false,
          },
        ],
        rows:
          runNum === 1
            ? [
                [1, '{"tier":"gold","state":"open"}', "[MASKED]"],
                [2, '{"tier":"silver","state":"open"}', "[MASKED]"],
              ]
            : [
                [1, '{"tier":"gold","state":"open"}', "[MASKED]"],
                [2, '{"tier":"silver","state":"closed"}', "[MASKED]"],
                [3, '{"tier":"bronze","state":"new"}', "[MASKED]"],
              ],
        cellTruncated:
          runNum === 1
            ? [
                [false, false, false],
                [false, false, false],
              ]
            : [
                [false, false, false],
                [false, false, false],
                [false, false, false],
              ],
      });
    }

    if (path === `/changes/${state.change.id}` && method === "GET") {
      return json(200, state.change);
    }
    if (path === "/changes/sql-lint" && method === "POST") {
      const body = req.postDataJSON() as { engine: string; sql: string };
      const critical = /DELETE\s+FROM/i.test(body.sql) && !/WHERE/i.test(body.sql);
      return json(200, {
        engine: body.engine,
        sqlSha256: "e".repeat(64),
        statementCount: 1,
        riskLevel: critical ? "critical" : "low",
        hasCriticalFindings: critical,
        findingsTruncated: false,
        findings: critical
          ? [
              {
                ruleCode: "DML_MISSING_WHERE",
                severity: "critical",
                category: "destructive",
                statementIndex: 1,
                message: "DELETE statement has no WHERE clause.",
                suggestion: "Add an indexed WHERE clause.",
              },
            ]
          : [],
      });
    }
    if (path === `/changes/${state.change.id}/sql-prechecks` && method === "GET") {
      return json(200, {
        items: state.prechecks,
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: state.prechecks.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }
    if (path === `/changes/${state.change.id}/sql-prechecks` && method === "POST") {
      const body = req.postDataJSON() as { engine: string; sql: string; targetResourceId?: number };
      const id = 100 + state.prechecks.length + 1;
      const record = {
        id,
        changeRequestId: state.change.id,
        changeSpecSha256: state.change.specSha256,
        engine: body.engine,
        targetResourceId: body.targetResourceId ?? null,
        targetEnvironmentTier: body.targetResourceId ? "staging" : null,
        databaseName: "",
        schemaName: "",
        sqlText: body.sql,
        sqlSha256: "f".repeat(64),
        statementCount: 1,
        riskLevel: "critical",
        hasCriticalFindings: true,
        findingsTruncated: false,
        findings: [
          {
            ruleCode: "DML_MISSING_WHERE",
            severity: "critical",
            category: "destructive",
            statementIndex: 1,
            message: "DELETE statement has no WHERE clause.",
          },
        ],
        liveCheckStatus: body.targetResourceId ? "succeeded" : "not_requested",
        impact: body.targetResourceId
          ? {
              targetResourceId: body.targetResourceId,
              targetEngine: "mysql",
              targetEnvironmentTier: "staging",
              tables: [
                {
                  tableName: "orders",
                  exists: true,
                  engine: "InnoDB",
                  estimatedRows: 120000,
                  dataBytes: 20971520,
                  indexBytes: 4194304,
                  indexCount: 2,
                },
              ],
              explains: [
                {
                  statementIndex: 1,
                  kind: "delete",
                  status: "skipped_unfiltered_dml",
                  fullTableScan: true,
                  truncated: false,
                },
              ],
            }
          : null,
        createdByUserId: 10,
        createdAt: "2026-12-12T08:00:00Z",
      };
      state.prechecks.unshift(record);
      state.change.latestSqlPrecheck = {
        id: record.id,
        engine: record.engine,
        sqlSha256: record.sqlSha256,
        statementCount: record.statementCount,
        riskLevel: record.riskLevel,
        hasCriticalFindings: record.hasCriticalFindings,
        findingCount: record.findings.length,
        liveCheckStatus: record.liveCheckStatus,
        targetResourceId: record.targetResourceId,
        createdByUserId: record.createdByUserId,
        createdAt: record.createdAt,
      };
      return json(201, record);
    }
    if (path === `/changes/${state.change.id}/submit` && method === "POST") {
      state.change.status = "pending_approval";
      return json(200, state.change);
    }
    if (path === `/changes/${state.change.id}/approve` && method === "POST") {
      const body = req.postDataJSON() as {
        acknowledgeCriticalSql?: boolean;
        criticalPrecheckId?: number;
      };
      const latestId = (state.change.latestSqlPrecheck as { id?: number } | null)?.id;
      if (!body.acknowledgeCriticalSql || body.criticalPrecheckId !== latestId) {
        return json(409, {
          error: "change_sql_critical_ack_required",
          message: "ack required",
        });
      }
      state.change.status = "approved";
      state.change.approvedSqlPrecheckId = latestId ?? null;
      state.change.approvedByUserId = state.userId;
      state.change.approvedAt = "2026-12-12T08:05:00Z";
      return json(200, state.change);
    }

    if (path === "/query/team-snippets" && method === "GET") {
      return json(200, {
        items: state.snippets,
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: state.snippets.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }
    if (path === "/query/team-snippets" && method === "POST") {
      const body = req.postDataJSON() as {
        name: string;
        description?: string;
        engineType: string;
        statement: string;
        tags?: string[];
        isGlobal?: boolean;
        owningTeamId?: number;
      };
      if (!/^\s*SELECT\b/i.test(body.statement)) {
        return json(400, {
          error: "query_not_allowed",
          message: "only read-only SELECT allowed",
        });
      }
      const created = {
        id: state.snippets.length + 1,
        name: body.name,
        description: body.description ?? "",
        engineType: body.engineType,
        statement: body.statement,
        tags: body.tags ?? [],
        isGlobal: body.isGlobal === true,
        owningTeamId: body.isGlobal ? null : (body.owningTeamId ?? 5),
        scopeEnvironmentId: null,
        scopeOwnerId: null,
        teamName: body.isGlobal ? null : "Core Platform",
        environmentName: null,
        version: 1,
        createdByUserId: state.userId,
        updatedByUserId: state.userId,
        createdAt: "2026-12-12T08:00:00Z",
        updatedAt: "2026-12-12T08:00:00Z",
      };
      state.snippets.unshift(created);
      return json(201, created);
    }

    return json(200, { items: [] });
  });
}

test.describe("v1.7.0 SQL Change Prechecks, /changes/:id & Query Workbench Upgrades", () => {
  test("verifies /changes/:id SQL lint + critical approval ack, Team Snippets CRUD & viewer read-only, multi-tab ergonomics, Cell Inspector, Result Diff masking exclusion, and zh-CN parity", async ({
    page,
  }) => {
    const consoleMessages = collectConsoleMessages(page);
    let networkErrors = collectNetworkErrors(page);

    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);

    const suffix = randomUUID().replaceAll("-", "").slice(0, 8);
    let changeId = 42;
    let mockState: MockState | null = null;
    let createdViewerId: number | null = null;
    let adminToken: string | null = null;

    if (USE_MOCK) {
      mockState = {
        role: "admin",
        userId: 99,
        change: {
          id: 42,
          changeKey: `CHG-V170-${suffix}`,
          title: `V170 SQL Migration ${suffix}`,
          description: "Validate SQL change precheck and critical approval gate",
          changeType: "database_ddl",
          riskLevel: "high",
          status: "draft",
          resourceId: 7,
          scopeEnvironmentId: 1,
          scopeOwnerId: 1,
          owningTeamId: 5,
          plannedStartAt: null,
          plannedEndAt: null,
          rollbackPlan: "Restore snapshot",
          specSha256: "a".repeat(64),
          approvedSqlPrecheckId: null,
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
          createdAt: "2026-12-12T08:00:00Z",
          updatedAt: "2026-12-12T08:00:00Z",
          environmentName: "Staging",
          environmentTier: "staging",
          owningTeamName: "Core Platform",
        },
        prechecks: [],
        snippets: [],
        executeCount: 0,
      };
      await installV170MockRoutes(page, mockState);
    } else {
      await checkBackendHealth();
      adminToken = await getAuthToken("admin");
      const editorToken = await getAuthToken("editor");
      const envs = await apiFetch<{
        items: Array<{ id: number; tier: string }>;
      }>("/environments", { token: adminToken });
      const owners = await apiFetch<{ items: Array<{ id: number }> }>(
        "/owners",
        { token: adminToken },
      );
      const nonProdEnv =
        envs.items.find((e) => e.tier !== "production") ?? envs.items[0]!;
      const createdChange = await apiFetch<{ id: number }>("/changes", {
        method: "POST",
        token: editorToken,
        body: JSON.stringify({
          title: `V170 E2E SQL Change ${suffix}`,
          description: "E2E critical SQL precheck workflow",
          changeType: "database_ddl",
          riskLevel: "high",
          scopeEnvironmentId: nonProdEnv.id,
          scopeOwnerId: owners.items[0]!.id,
        }),
      });
      changeId = createdChange.id;

      const viewerEmail = `v170-viewer-${suffix}@controlhub.invalid`;
      const viewerRes = await apiFetch<{ id: number }>("/admin/users", {
        method: "POST",
        token: adminToken,
        body: JSON.stringify({
          email: viewerEmail,
          displayName: `V170 Viewer ${suffix}`,
          role: "viewer",
          password: `ViewerPass-${suffix}!9`,
        }),
      });
      createdViewerId = viewerRes.id;

      await loginViaUI(page, "admin");
    }

    try {
      // 1. Deep-link directly to lazy /changes/:id route
      await page.goto(`/changes/${changeId}`);
      await expect(page.getByTestId("change-detail-page")).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId("change-back-link")).toBeVisible();

      // Lint Preview -> critical DML_MISSING_WHERE finding
      await page
        .getByTestId("sql-precheck-sql-input")
        .fill("DELETE FROM orders;");
      await page.getByTestId("sql-precheck-lint-button").click();
      await expect(page.getByTestId("sql-precheck-preview-result")).toBeVisible();
      await expect(page.getByTestId("sql-precheck-findings")).toContainText(
        "DML_MISSING_WHERE",
      );

      // Attach immutable precheck
      await page.getByTestId("sql-precheck-attach-button").click();
      await expect(page.getByTestId("sql-precheck-feedback")).toBeVisible();
      await expect(page.getByTestId("sql-precheck-active-record")).toBeVisible();

      // Submit draft -> pending_approval
      await page.getByTestId("change-action-submit").click();
      await expect(page.getByTestId("sql-precheck-pending-notice")).toBeVisible();

      // Critical SQL approval gate: Approve disabled until admin checks ack box
      const approveBtn = page.getByTestId("change-action-approve");
      await expect(approveBtn).toBeDisabled();
      await page.getByTestId("change-critical-sql-ack-checkbox").check();
      await expect(approveBtn).toBeEnabled();
      await approveBtn.click();
      await expect(page.getByTestId("change-detail-feedback")).toBeVisible();

      // 2. Query Workbench: Team SQL Snippets, Multi-Tab, Cell Inspector, Result Diff
      await page.goto("/query");
      await expect(page.getByTestId("team-snippets-trigger")).toBeVisible({
        timeout: 15_000,
      });

      // Open Team SQL Snippets Drawer
      await page.getByTestId("team-snippets-trigger").click();
      await expect(page.getByTestId("team-snippets-drawer")).toBeVisible();

      // Reject write SQL cleanly (400 query_not_allowed)
      await page.getByTestId("team-snippet-new-button").click();
      await page
        .getByTestId("team-snippet-name-input")
        .fill(`Orders Check ${suffix}`);
      await page.getByTestId("team-snippet-global-toggle").check();
      await page
        .getByTestId("team-snippet-statement-input")
        .fill("DELETE FROM orders;");
      await page.getByTestId("team-snippet-submit-button").click();
      await expect(page.getByTestId("team-snippet-form-error")).toBeVisible();

      const snippetPostUrl = new URL(
        "/api/proxy/query/team-snippets",
        page.url(),
      ).href;
      networkErrors = takeExpectedNetworkError(networkErrors, {
        method: "POST",
        url: snippetPostUrl,
        status: 400,
      });
      const trimmedConsole = takeExpectedConsoleStatusError(consoleMessages, 400);
      consoleMessages.length = 0;
      consoleMessages.push(...trimmedConsole);

      // Save valid read-only SELECT snippet
      await page
        .getByTestId("team-snippet-statement-input")
        .fill("SELECT id, payload, email FROM orders LIMIT 10;");
      await page.getByTestId("team-snippet-submit-button").click();
      await expect(page.getByTestId("team-snippets-list")).toContainText(
        `Orders Check ${suffix}`,
      );

      // Insert at cursor (NEVER auto-executes)
      const countBeforeInsert = mockState?.executeCount ?? 0;
      await page.locator('[data-testid^="team-snippet-insert-"]').first().click();
      await expect(page.getByTestId("team-snippets-feedback")).toContainText(
        "not executed",
      );
      if (mockState) {
        expect(mockState.executeCount).toBe(countBeforeInsert);
      }

      // Close drawer
      await page.keyboard.press("Escape");

      // Multi-tab Duplicate & Close Tabs to the Right
      await page.getByTestId("worksheet-tab-actions-trigger").click();
      await page.getByTestId("worksheet-action-duplicate").click();
      await expect(page.getByRole("tab")).toHaveCount(5); // 2 worksheet tabs + 3 section tabs

      if (USE_MOCK) {
        // Execute twice to verify Cell Inspector upgrades & Side-by-Side Result Diff masking exclusion
        await page.getByRole("button", { name: "Run", exact: true }).click();
        await expect(page.getByTestId("result-pin-snapshot")).toBeVisible();
        await page.getByTestId("result-pin-snapshot").click();

        // Inspect JSON cell -> stats, JSON Object hint, line-number gutter
        const jsonCell = page.getByRole("gridcell", {
          name: /"tier":"gold"/,
        });
        await jsonCell.click();
        await page.getByRole("button", { name: "View value" }).click();
        await expect(page.getByTestId("result-cell-hint-json_object")).toBeVisible();
        await page.getByTestId("result-cell-toggle-line-numbers").click();
        await expect(page.getByTestId("result-cell-line-gutter")).toBeVisible();
        await page.keyboard.press("Escape");

        // Second run -> Compare against Pinned Snapshot
        await page.getByRole("button", { name: "Run", exact: true }).click();
        await page.getByTestId("result-compare-open").click();
        const diffDialog = page.getByTestId("result-diff-dialog");
        await expect(diffDialog).toBeVisible();
        await expect(
          diffDialog.getByTestId("result-diff-exclusion-notice"),
        ).toBeVisible();
        await expect(diffDialog.getByTestId("result-diff-table")).toContainText(
          "Excluded (masked/truncated)",
        );
        await expect(diffDialog.getByTestId("result-diff-table")).not.toContainText(
          "[MASKED]",
        );

        // Verify ZERO row values persisted to localStorage / sessionStorage
        const storageDump = await page.evaluate(() => ({
          local: JSON.stringify(window.localStorage),
          session: JSON.stringify(window.sessionStorage),
        }));
        expect(storageDump.local).not.toContain("[MASKED]");
        expect(storageDump.local).not.toContain("gold");
        expect(storageDump.session).not.toContain("[MASKED]");
        expect(storageDump.session).not.toContain("gold");
        await page.keyboard.press("Escape");

        // Viewer read-only check in mock mode
        mockState!.role = "viewer";
        mockState!.userId = 105;
        await page.reload();
        await page.getByTestId("team-snippets-trigger").click();
        await expect(page.getByTestId("team-snippets-viewer-notice")).toBeVisible();
        await expect(page.getByTestId("team-snippet-new-button")).toHaveCount(0);
        await page.keyboard.press("Escape");
      }

      // 3. Bilingual zh-CN parity check on /changes/:id
      await page.context().addCookies([
        {
          name: "controlhub.locale",
          value: "zh-CN",
          domain: "localhost",
          path: "/",
        },
      ]);
      await page.goto(`/changes/${changeId}`);
      await expect(page.getByTestId("change-back-link")).toContainText(
        "返回变更列表",
      );
      await expect(
        page.getByTestId("change-sql-precheck-panel"),
      ).toContainText("SQL 变更静态检查与只读影响预检");

      assertClean(consoleMessages, networkErrors);
    } finally {
      if (adminToken && createdViewerId !== null) {
        await apiFetch(`/admin/users/${createdViewerId}`, {
          method: "PATCH",
          token: adminToken,
          body: JSON.stringify({ isActive: false }),
        }).catch(() => {});
      }
    }
  });
});
