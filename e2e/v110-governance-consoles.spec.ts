import { expect, test, type Page, type Route } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

const USE_MOCK_ONLY = process.env.V110_E2E_MOCK === "1";

const DIFF_SHA = "1".repeat(64);
const SCAN_SHA = "2".repeat(64);
const STAGE_DIGEST = "3".repeat(64);
const ONE_TIME_WEBHOOK_SECRET = "whsec_v110_e2e_ephemeral_secret_only_once";

async function installV110MockRoutes(page: Page) {
  let tightened = false;
  let adopted = false;
  let stageApproved = false;
  let stageExecuted = false;

  const integrations: Array<Record<string, unknown>> = [];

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
            name: "Staging",
            slug: "staging",
            tier: "staging",
            description: "Staging",
            createdAt: "2026-01-01T00:00:00Z",
          },
          {
            id: 2,
            name: "Production",
            slug: "prod",
            tier: "production",
            description: "Production",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      });
    }

    if (path === "/teams") {
      return json(200, {
        items: [
          {
            id: 7,
            slug: "dba",
            name: "DBA Team",
            description: "Database operations",
            ownerId: 1,
            version: 1,
          },
        ],
      });
    }

    if (path === "/query-targets" && method === "GET") {
      const target = (id: number, name: string, env: string) => ({
        resourceId: id,
        resourceName: name,
        displayName: name,
        resourceType: "database_instance",
        connectionContext: {
          environment: env,
          owner: "core",
          engine: "mysql",
          host: `10.0.0.${id}`,
          port: 3306,
        },
        connections: [
          {
            database: "app_db",
            defaultSchema: "",
            enabled: true,
            environmentPolicy: "approved",
          },
        ],
        capability: {
          queryKind: "sql",
          editorMode: "sql",
          languageLabel: "MySQL",
        },
        readiness: "ready",
        missingFields: [],
        governance: {
          executionEnabled: true,
          credentialState: "configured",
          auditRequired: true,
          safetyState: "readonly_sandbox_enabled",
          safetyNote: "",
          policyNotes: [],
        },
        availableActions: {
          run: true,
          explain: true,
          export: false,
          saveSheet: true,
          requestAccess: false,
        },
        schemaPreview: [],
      });
      return json(200, {
        items: [
          target(10, "staging-mysql", "staging"),
          target(20, "prod-mysql", "production"),
        ],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 2,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
        },
      });
    }

    if (path.match(/^\/query-targets\/\d+\/schema\/databases$/) && method === "GET") {
      return json(200, {
        items: [{ name: "app_db" }],
        pageInfo: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      });
    }

    if (path.match(/^\/query-targets\/\d+\/schema\/objects$/) && method === "GET") {
      const pageSize = Number(url.searchParams.get("pageSize") ?? "50");
      if (pageSize > 100) {
        return json(400, {
          error: "validation_failed",
          message: "pageSize must not exceed 100",
        });
      }
      return json(200, {
        items: [
          { name: "orders", kind: "table" },
          { name: "shipment_events", kind: "table" },
        ],
        pageInfo: { page: 1, pageSize: 100, totalItems: 2, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      });
    }

    if (path === "/query/schema-diff" && method === "POST") {
      return json(200, {
        contractVersion: "v1",
        engineFamily: "mysql",
        includeDestructive: false,
        source: {
          targetResourceId: 10,
          displayName: "staging-mysql",
          engine: "mysql",
          database: "app_db",
          tableCount: 2,
        },
        target: {
          targetResourceId: 20,
          displayName: "prod-mysql",
          engine: "mysql",
          database: "app_db",
          tableCount: 1,
        },
        sourceTruncated: false,
        targetTruncated: false,
        truncated: false,
        tablesMissingInTarget: 1,
        tablesModified: 1,
        tablesExtraInTarget: 0,
        diffSha256: DIFF_SHA,
        tableDiffs: [
          {
            tableName: "orders",
            status: "modified",
            destructive: false,
            summaryMessages: ["1 column added"],
            sourceCreateSql: [
              "CREATE TABLE `orders` (",
              "  `id` bigint NOT NULL,",
              "  `tracking_code` varchar(64) NULL COMMENT 'Tracking number'",
              ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;",
            ].join("\n"),
            targetCreateSql: [
              "CREATE TABLE `orders` (",
              "  `id` bigint NOT NULL",
              ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;",
            ].join("\n"),
            combinedAlter: {
              sql: "ALTER TABLE `orders`\n  ADD COLUMN `tracking_code` varchar(64) NULL COMMENT 'Tracking number' AFTER `id`",
              clauseCount: 1,
              destructive: false,
              risky: false,
              compileEligible: true,
              suggestedExecutionMode: "mysql_inplace",
            },
            columnDiffs: [
              {
                columnName: "tracking_code",
                status: "added",
                source: { dataType: "varchar", columnType: "varchar(64)" },
                changes: ["column missing in target"],
                destructive: false,
                risky: false,
              },
            ],
          },
          {
            tableName: "shipment_events",
            status: "missing_in_target",
            destructive: false,
            summaryMessages: ["table missing in target"],
            sourceCreateSql: "CREATE TABLE `shipment_events` (\n  `id` bigint NOT NULL\n) ENGINE=InnoDB;",
          },
        ],
        statements: [
          {
            ordinal: 1,
            tableName: "orders",
            operationKind: "add_column",
            sql: "ALTER TABLE `orders` ADD COLUMN `tracking_code` varchar(64) NULL;",
            destructive: false,
            risky: false,
            compileEligible: true,
            suggestedExecutionMode: "mysql_instant",
          },
          {
            ordinal: 2,
            tableName: "orders",
            operationKind: "drop_column",
            sql: "ALTER TABLE `orders` DROP COLUMN `legacy_col`;",
            destructive: true,
            risky: true,
            compileEligible: false,
            previewOnlyReason: "Destructive DDL is preview-only",
            suggestedExecutionMode: "mysql_ghost",
          },
        ],
      });
    }

    if (path === "/query/schema-diff/create-change" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (body.expectedDiffSha256 !== DIFF_SHA) {
        return json(409, {
          error: "schema_diff_stale",
          message: "diff digest mismatch",
        });
      }
      return json(201, {
        change: {
          id: 701,
          changeKey: "CHG-2026-0701",
          title: String(body.title ?? "Schema diff draft"),
          description: "",
          changeType: "database_ddl",
          executionKind: "managed_sql",
          riskLevel: "medium",
          status: "draft",
          resourceId: 20,
          scopeEnvironmentId: 2,
          scopeOwnerId: 1,
          owningTeamId: 7,
          plannedStartAt: null,
          plannedEndAt: null,
          rollbackPlan: null,
          specSha256: "a".repeat(64),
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
          createdAt: "2026-12-14T08:00:00Z",
          updatedAt: "2026-12-14T08:00:00Z",
        },
        precheck: {
          id: 901,
          sqlSha256: "b".repeat(64),
          engine: "mysql",
          statementCount: 1,
          findingCount: 0,
          targetResourceId: 20,
          riskLevel: "low",
          hasCriticalFindings: false,
          liveCheckStatus: "succeeded",
          createdByUserId: 1,
          createdAt: "2026-12-14T08:00:00Z",
        },
        suggestedExecutionMode: "mysql_instant",
        diffSha256: DIFF_SHA,
      });
    }

    if (path === "/query-disclosure-policies" && method === "GET") {
      return json(200, { items: [] });
    }

    if (path === "/admin/query-disclosure-policies/discover" && method === "POST") {
      return json(200, {
        ruleVersion: "v1.10.0-rules-1",
        targetResourceId: 10,
        engine: "mysql",
        databaseName: "app_db",
        truncated: false,
        scanSha256: SCAN_SHA,
        summary: {
          scannedTables: 3,
          scannedColumns: 24,
          sensitiveColumns: 2,
          exposedRawCount: tightened ? 0 : 1,
          unconfiguredBlockedCount: 1,
          alreadyMaskedCount: tightened ? 1 : 0,
          actionableExposedRawCount: tightened ? 0 : 1,
        },
        items: [
          {
            objectName: "users",
            columnName: "phone_number",
            dataType: "varchar(32)",
            ruleId: "pii.phone",
            category: "pii",
            confidence: "high",
            reason: "phone pattern",
            policyState: tightened ? "already_masked" : "exposed_raw",
            currentPolicyId: 88,
            currentMode: tightened ? "masked_no_copy" : "raw_copy_allowed",
            actionable: !tightened,
            allowedActions: tightened
              ? []
              : ["tighten_to_masked", "delete_policy"],
            recommendedAction: tightened
              ? "already_masked"
              : "tighten_to_masked",
          },
          {
            objectName: "users",
            columnName: "national_id",
            dataType: "varchar(32)",
            ruleId: "pii.national_id",
            category: "pii",
            confidence: "high",
            reason: "national id pattern",
            policyState: "unconfigured_blocked",
            currentPolicyId: null,
            currentMode: "blocked",
            actionable: false,
            allowedActions: [],
            recommendedAction: "keep_unconfigured_blocked",
          },
        ],
      });
    }

    if (
      path === "/admin/query-disclosure-policies/apply-suggestions" &&
      method === "POST"
    ) {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (body.expectedScanSha256 !== SCAN_SHA) {
        return json(409, {
          error: "disclosure_discovery_stale",
          message: "stale scan",
        });
      }
      tightened = true;
      return json(200, {
        updatedToMaskedCount: 1,
        deletedPolicyCount: 0,
        totalTightenedCount: 1,
      });
    }

    if (path === "/admin/gitops-sql-integrations" && method === "GET") {
      return json(200, { items: integrations });
    }

    if (path === "/admin/gitops-sql-integrations" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      const created = {
        id: 51,
        name: String(body.name ?? "Orders CI"),
        integrationKey: "gitops_orders",
        webhookPath: "/api/v1/gitops-sql-webhooks/gitops_orders",
        provider: String(body.provider ?? "github_actions"),
        repoFullName: String(body.repoFullName ?? "acme/orders-db"),
        sqlPathPrefix: String(body.sqlPathPrefix ?? "migrations/"),
        defaultTeamId: 7,
        secretKeyId: "k1",
        hasStatusToken: false,
        enabled: true,
        version: 1,
        createdByUserId: 1,
        rotatedAt: "2026-12-14T08:00:00Z",
        createdAt: "2026-12-14T08:00:00Z",
        updatedAt: "2026-12-14T08:00:00Z",
      };
      integrations.push(created);
      return json(201, {
        integration: created,
        webhookSecret: ONE_TIME_WEBHOOK_SECRET,
      });
    }

    if (path === "/gitops-sql-revisions" && method === "GET") {
      return json(200, {
        items: adopted
          ? []
          : [
              {
                id: 33,
                revisionKey: "GREV-2026-0033",
                integrationId: 51,
                owningTeamId: 7,
                defaultPipelineId: 5,
                status: "pending_adoption",
                gitRepo: "acme/orders-db",
                gitBranch: "feat/orders-idx",
                gitCommitSha: "abcdef1234567890abcdef1234567890abcdef12",
                gitFilePath: "migrations/001.sql",
                sqlDialect: "mysql",
                sqlSha256: "f".repeat(64),
                lintSummary: {
                  dialect: "mysql",
                  statementCount: 1,
                  criticalCount: 0,
                  warningCount: 0,
                  infoCount: 1,
                  hasErrors: false,
                },
                statusWritebackState: "skipped",
                version: 1,
                createdAt: "2026-12-14T08:00:00Z",
                updatedAt: "2026-12-14T08:00:00Z",
              },
            ],
      });
    }

    if (path === "/gitops-sql-revisions/33/adopt" && method === "POST") {
      adopted = true;
      return json(201, {
        id: 99,
        runKey: "RLT-2026-0099",
        pipelineId: 5,
        owningTeamId: 7,
        title: "Adopted PR rollout",
        description: "",
        changeType: "database_ddl",
        riskLevel: "medium",
        sqlSha256: "f".repeat(64),
        sourceKind: "gitops_pr",
        gitopsRevisionId: 33,
        status: "draft",
        currentStageOrdinal: 1,
        stageCount: 2,
        createdByUserId: 1,
        version: 1,
        createdAt: "2026-12-14T08:01:00Z",
        updatedAt: "2026-12-14T08:01:00Z",
      });
    }

    if (path === "/sql-rollout-pipelines" && method === "GET") {
      return json(200, {
        items: [
          {
            id: 5,
            name: "Staging -> Prod Canary",
            description: "2-stage rollout",
            owningTeamId: 7,
            enabled: true,
            version: 1,
            createdByUserId: 1,
            createdAt: "2026-12-14T07:00:00Z",
            updatedAt: "2026-12-14T07:00:00Z",
            stages: [
              {
                id: 1,
                stageOrdinal: 1,
                name: "staging",
                stageMode: "sequential",
                targets: [
                  {
                    id: 1,
                    targetOrdinal: 1,
                    targetResourceId: 10,
                    databaseName: "app_db",
                    execCredentialId: 1,
                    executionMode: "mysql_inplace",
                  },
                ],
              },
            ],
          },
        ],
      });
    }

    const buildRun99 = () => ({
      id: 99,
      runKey: "RLT-2026-0099",
      pipelineId: 5,
      owningTeamId: 7,
      title: "Add orders index across staging & prod",
      description: "Progressive rollout",
      changeType: "database_ddl",
      riskLevel: "high",
      sqlText: "ALTER TABLE orders ADD INDEX idx_created (created_at);",
      sqlSha256: "f".repeat(64),
      sourceKind: "gitops_pr",
      gitopsRevisionId: 33,
      status: stageExecuted ? "failed" : "in_progress",
      currentStageOrdinal: 2,
      stageCount: 2,
      createdByUserId: 2,
      createdByDisplayName: "Alice Editor",
      version: 2,
      createdAt: "2026-12-14T08:01:00Z",
      updatedAt: "2026-12-14T08:05:00Z",
      stages: [
        {
          stageOrdinal: 1,
          stageName: "staging",
          stageMode: "sequential",
          touchesProduction: false,
          allCompiled: true,
          allApproved: true,
          allSucceeded: true,
          awaitingCanaryConfirm: false,
          stagePlansDigestSha256: "4".repeat(64),
          targets: [
            {
              id: 1,
              stageOrdinal: 1,
              targetOrdinal: 1,
              targetResourceId: 10,
              targetDisplayName: "staging-mysql",
              environmentTier: "staging",
              databaseName: "app_db",
              canonicalDbKey: "app_db",
              execCredentialId: 1,
              executionMode: "mysql_inplace",
              changeRequestId: 501,
              changeKey: "CHG-2026-0501",
              changeStatus: "completed",
              executionStatus: "succeeded",
            },
          ],
        },
        {
          stageOrdinal: 2,
          stageName: "production",
          stageMode: "canary_then_rest",
          touchesProduction: true,
          allCompiled: true,
          allApproved: stageApproved,
          allSucceeded: false,
          awaitingCanaryConfirm: stageApproved,
          stagePlansDigestSha256: STAGE_DIGEST,
          targets: [
            {
              id: 2,
              stageOrdinal: 2,
              targetOrdinal: 1,
              targetResourceId: 20,
              targetDisplayName: "prod-canary",
              environmentTier: "production",
              databaseName: "app_db",
              canonicalDbKey: "app_db",
              execCredentialId: 2,
              executionMode: "mysql_inplace",
              changeRequestId: 502,
              changeKey: "CHG-2026-0502",
              changeStatus: stageApproved ? "completed" : "pending_approval",
              executionStatus: stageApproved ? "succeeded" : undefined,
            },
            {
              id: 3,
              stageOrdinal: 2,
              targetOrdinal: 2,
              targetResourceId: 21,
              targetDisplayName: "prod-main",
              environmentTier: "production",
              databaseName: "app_db",
              canonicalDbKey: "app_db",
              execCredentialId: 2,
              executionMode: "mysql_inplace",
              changeRequestId: 503,
              changeKey: "CHG-2026-0503",
              changeStatus: stageApproved ? "approved" : "pending_approval",
              executionStatus: stageExecuted ? "failed" : undefined,
            },
          ],
        },
      ],
    });

    const buildSelfCreatedRun98 = () => ({
      ...buildRun99(),
      id: 98,
      runKey: "RLT-2026-0098",
      title: "Self-created rollout blocked by SoD",
      status: "in_progress",
      createdByUserId: 1,
      createdByDisplayName: "Mock Global Admin",
      stages: buildRun99().stages.map((st) =>
        st.stageOrdinal === 2
          ? {
              ...st,
              allApproved: false,
              awaitingCanaryConfirm: false,
              targets: st.targets.map((tg) => ({
                ...tg,
                changeStatus: "pending_approval",
                executionStatus: undefined,
              })),
            }
          : st,
      ),
    });

    if (path === "/sql-rollouts" && method === "GET") {
      return json(200, { items: [buildRun99(), buildSelfCreatedRun98()] });
    }
    if (path === "/sql-rollouts/98" && method === "GET") {
      return json(200, buildSelfCreatedRun98());
    }
    if (path === "/sql-rollouts/99" && method === "GET") {
      return json(200, buildRun99());
    }
    if (path === "/sql-rollouts/99/stages/2/approve" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (body.expectedStagePlansDigestSha256 !== STAGE_DIGEST) {
        return json(409, {
          error: "sql_rollout_stage_digest_stale",
          message: "digest mismatch",
        });
      }
      stageApproved = true;
      return json(200, buildRun99());
    }
    if (path === "/sql-rollouts/99/stages/2/execute" && method === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (
        body.expectedStagePlansDigestSha256 !== STAGE_DIGEST ||
        !body.totpCode ||
        !body.confirmCanary
      ) {
        return json(403, {
          error: "sql_exec_step_up_required",
          message: "Step-up TOTP and canary confirmation required",
        });
      }
      stageExecuted = true;
      return json(202, {
        rolloutRun: buildRun99(),
        stageOrdinal: 2,
        targetOrdinal: 1,
        changeRequestId: 502,
        execution: { id: 800, status: "failed" },
      });
    }

    if (path === "/me/machine-principals" && method === "GET") {
      return json(200, { items: [] });
    }
    if (path === "/admin/machine-principals" && method === "GET") {
      return json(200, { items: [] });
    }
    if (path === "/mcp/capabilities" && method === "GET") {
      return json(200, {
        principalId: 0,
        personalOwnerId: 1,
        grantedScopes: ["governed-select"],
        nonProdSqlOnly: true,
        allowedActions: [
          {
            action: "schema_diff",
            toolName: "diff_database_schema",
            requiredScope: "governed-select",
            enabled: true,
          },
          {
            action: "sql_draft",
            toolName: "create_sql_change_draft",
            requiredScope: "sql_change:draft",
            enabled: false,
          },
        ],
        hardDeniedActions: [
          {
            action: "approve_change",
            reason: "Human-only in Web Console",
          },
        ],
        disclaimer: "MCP tokens never approve or execute changes.",
      });
    }

    return json(200, { items: [] });
  });
}

for (const locale of ["en", "zh-CN"] as const) {
  test.describe(`v1.10.0 Governance Consoles (${locale})`, () => {
    test(`walks schema diff -> disclosure discovery -> gitops sql -> progressive rollouts -> MCP capabilities (${locale})`, async ({
      page,
      baseURL,
    }) => {
      const consoleMessages = collectConsoleMessages(page);
      const networkErrors = collectNetworkErrors(page);

      await page.context().addCookies([
        {
          name: "controlhub.locale",
          value: locale,
          url: baseURL ?? "http://localhost:3100",
        },
      ]);
      if (!USE_MOCK_ONLY) {
        await loginViaUI(page, "admin");
        await page.goto("about:blank");
      }
      await installV110MockRoutes(page);

      // 1. /databases/schema-diff (table picker pageSize<=100 + GitHub Split/Unified DDL diff + Combined ALTER + Atomic draft)
      await page.goto("/databases/schema-diff");
      await expect(page.getByTestId("schema-diff-workbench")).toBeVisible();
      await page.getByTestId("schema-diff-table-picker-toggle").click();
      await expect(page.getByTestId("schema-diff-pick-table-orders")).toBeVisible();
      await page.getByTestId("schema-diff-pick-table-orders").click();
      await page.getByTestId("schema-diff-run-button").click();
      await expect(page.getByTestId("schema-diff-table-orders")).toBeVisible();
      await expect(
        page.getByTestId("schema-diff-create-combined-orders"),
      ).toBeEnabled();
      await page.getByTestId("schema-diff-mode-unified").click();
      await page.getByTestId("schema-diff-mode-split").click();
      await page.getByTestId("schema-diff-next-table").click();
      await expect(
        page.getByTestId("schema-diff-missing-empty-shipment_events"),
      ).toBeVisible();
      await page.getByTestId("schema-diff-prev-table").click();
      await page.getByTestId("schema-diff-ddl-mode-atomic-orders").click();
      await expect(
        page.getByTestId("schema-diff-create-draft-2"),
      ).toBeDisabled();
      await page.getByTestId("schema-diff-create-draft-1").click();
      await page.getByTestId("schema-diff-draft-submit").click();
      await expect(page.getByTestId("schema-diff-draft-created")).toBeVisible();

      // 2. /settings/query-disclosure-policies (tightening-only discovery)
      await page.goto("/settings/query-disclosure-policies");
      await expect(page.getByTestId("disclosure-discovery-panel")).toBeVisible();
      await page.getByTestId("disclosure-discovery-scan-button").click();
      await expect(
        page.getByTestId("discovery-check-users-phone_number"),
      ).toBeChecked();
      await expect(
        page.getByTestId("discovery-check-users-national_id"),
      ).toHaveCount(0);
      await page.getByTestId("disclosure-discovery-apply-button").click();
      await expect(
        page.getByTestId("disclosure-discovery-success"),
      ).toBeVisible();

      // 3. /settings/gitops-sql (one-time secret zero-storage + adopt revision)
      await page.goto("/settings/gitops-sql");
      await expect(page.getByTestId("gitops-sql-console")).toBeVisible();
      await page.getByTestId("gitops-tab-integrations").click();
      await page.getByTestId("gitops-new-integration-button").click();
      await page.getByTestId("gitops-int-name").fill("Orders CI");
      await page.getByTestId("gitops-int-repo").fill("acme/orders-db");
      await page.getByTestId("gitops-int-submit").click();
      await expect(
        page.getByTestId("gitops-onetime-secret-value"),
      ).toContainText(ONE_TIME_WEBHOOK_SECRET);
      await page.getByTestId("gitops-onetime-secret-dismiss").click();
      await expect(
        page.getByTestId("gitops-onetime-secret-panel"),
      ).toHaveCount(0);

      await page.getByTestId("gitops-tab-revisions").click();
      await page.getByTestId("gitops-adopt-33").click();
      await page.getByTestId("gitops-adopt-submit").click();
      await expect(page.getByTestId("gitops-sql-feedback")).toBeVisible();

      // 4. /changes/rollouts & /changes/rollouts/99 (distinct reviewer approves) + /98 (creator SoD blocks self-approval)
      await page.goto("/changes/rollouts");
      await expect(page.getByTestId("sql-rollouts-console")).toBeVisible();
      await page.getByTestId("rollout-run-open-99").click();
      await expect(page.getByTestId("sql-rollout-detail")).toBeVisible();
      await page.getByTestId("rollout-stage-approve-2").click();
      await expect(page.getByTestId("rollout-stage-execute-2")).toBeDisabled();
      await page.getByTestId("rollout-stage-canary-confirm-2").check();
      await page.getByTestId("rollout-stage-totp-2").fill("654321");
      await page.getByTestId("rollout-stage-execute-2").click();
      await expect(page.getByTestId("rollout-failstop-banner")).toBeVisible();

      // Negative SoD check: self-created rollout hides stage Approve and surfaces SoD notice
      await page.goto("/changes/rollouts/98");
      await expect(page.getByTestId("sql-rollout-detail")).toBeVisible();
      await expect(
        page.getByTestId("rollout-stage-sod-notice-2"),
      ).toBeVisible();
      await expect(
        page.getByTestId("rollout-stage-approve-2"),
      ).toHaveCount(0);

      // 5. /settings/machine-principals (MCP capabilities + SQL Change Copilot preset)
      await page.goto("/settings/machine-principals");
      await expect(page.getByTestId("mcp-capabilities-matrix")).toBeVisible();
      await expect(page.getByTestId("mcp-capabilities-matrix")).toContainText(
        "diff_database_schema",
      );
      await expect(page.getByTestId("mcp-capabilities-matrix")).toContainText(
        "approve_change",
      );
      await page.getByTestId("personal-preset-sql-change-copilot").click();

      // Zero browser storage of one-time secrets or TOTP codes
      const storageDump = await page.evaluate(() => ({
        local: JSON.stringify(window.localStorage),
        session: JSON.stringify(window.sessionStorage),
      }));
      expect(storageDump.local).not.toContain(ONE_TIME_WEBHOOK_SECRET);
      expect(storageDump.session).not.toContain(ONE_TIME_WEBHOOK_SECRET);
      expect(storageDump.local).not.toContain("654321");
      expect(storageDump.session).not.toContain("654321");

      assertClean(consoleMessages, networkErrors);
    });
  });
}
