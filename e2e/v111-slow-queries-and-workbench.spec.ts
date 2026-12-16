import { expect, test, type Page, type Route } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

const USE_MOCK_ONLY = process.env.V111_E2E_MOCK === "1";

async function installV111MockRoutes(page: Page) {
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
          updatedAt: "2026-12-16T00:00:00Z",
        },
        profile: {},
      });
    }

    if (path === "/databases/22/diagnostics/overview" && method === "GET") {
      return json(200, {
        resourceId: 22,
        resourceName: "prod-mysql-01",
        targetGeneration: 3,
        engine: "mysql",
        serverFlavor: "mysql",
        serverVersion: "8.0.40",
        status: "warning",
        capturedAt: "2026-12-16T08:00:00Z",
        detailRedactedByScope: false,
        capabilities: {
          sessions: "available",
          locks: "available",
          replication: "available",
          deadlocks: "available",
          slowDigests: "available",
          galera: "unsupported",
          binlogBackup: "unsupported",
          globalKill: false,
        },
        locks: {
          status: "available",
          activeSessions: 4,
          blockedSessions: 0,
          rootBlockerCount: 0,
          maxLockWaitMs: 0,
          maxTrxAgeSec: 2,
          partialTree: false,
          sessions: [],
          blockingWaits: [],
          metadataLockWaits: [],
        },
        replication: {
          status: "available",
          role: "primary",
          maxLagMs: 0,
          channels: [],
          groupMembers: [],
          galera: null,
        },
        deadlocks: {
          status: "available",
          totalCount: 0,
          delta: 0,
          metricEnabled: true,
          observationMode: "cumulative_delta",
        },
        slowDigests: {
          status: "available",
          items: [
            {
              schemaName: "shop",
              digest: "dig_orders_fullscan",
              digestText: "SELECT * FROM `orders` WHERE `status` = ? ORDER BY `created_at` DESC",
              textUnavailable: false,
              countStar: 840,
              totalLatencyMs: 42150,
              avgLatencyMs: 50.18,
              maxLatencyMs: 412.5,
              rowsExamined: 1950000,
              rowsSent: 16800,
              tmpDiskTables: 12,
              fullScanCount: 840,
            },
          ],
        },
      });
    }

    if (path === "/databases/22/diagnostics/history" && method === "GET") {
      return json(200, { items: [], targetGeneration: 3 });
    }
    if (path === "/databases/22/diagnostics/remediations" && method === "GET") {
      return json(200, { items: [], detailRedactedByScope: false });
    }

    if (path === "/databases/22/slow-queries/top" && method === "GET") {
      return json(200, {
        resourceId: 22,
        resourceName: "prod-mysql-01",
        targetGeneration: 3,
        engine: "mysql",
        serverFlavor: "mysql",
        serverVersion: "8.0.40",
        capturedAt: "2026-12-16T08:05:00Z",
        detailRedactedByScope: false,
        capabilityStatus: "available",
        sortBy: url.searchParams.get("sortBy") ?? "total_latency",
        schemaFilter: url.searchParams.get("schema") ?? "",
        limit: 20,
        totalLatencyMs: 42150,
        totalExecutions: 840,
        fullScanDigests: 1,
        snapshotPersisted: true,
        items: [
          {
            schemaName: "shop",
            digest: "dig_orders_fullscan",
            digestText: "SELECT * FROM `orders` WHERE `status` = ? ORDER BY `created_at` DESC",
            textUnavailable: false,
            countStar: 840,
            totalLatencyMs: 42150,
            avgLatencyMs: 50.18,
            maxLatencyMs: 412.5,
            rowsExamined: 1950000,
            rowsSent: 16800,
            tmpDiskTables: 12,
            fullScanCount: 840,
            latencySharePct: 100,
            riskTags: ["full_table_scan", "temp_disk_table", "high_rows_examined"],
            deltaCountStar: 440,
            deltaTotalLatencyMs: 22150,
            deltaRowsExamined: 1050000,
            deltaFullScanCount: 440,
            counterResetDetected: false,
          },
        ],
      });
    }

    if (path === "/databases/22/slow-queries/trends" && method === "GET") {
      return json(200, {
        resourceId: 22,
        targetGeneration: 3,
        engine: "mysql",
        hours: Number(url.searchParams.get("hours") ?? 24),
        digestFilter: url.searchParams.get("digest") ?? "",
        schemaFilter: url.searchParams.get("schema") ?? "",
        detailRedactedByScope: false,
        points: [
          {
            capturedAt: "2026-12-16T07:00:00Z",
            digestCount: 1,
            deltaCountStar: 400,
            deltaTotalLatencyMs: 20000,
            deltaRowsExamined: 900000,
            deltaFullScanCount: 400,
            cumulativeTotalLatencyMs: 20000,
            cumulativeCountStar: 400,
            counterResetDetected: false,
          },
          {
            capturedAt: "2026-12-16T08:00:00Z",
            digestCount: 1,
            deltaCountStar: 440,
            deltaTotalLatencyMs: 22150,
            deltaRowsExamined: 1050000,
            deltaFullScanCount: 440,
            cumulativeTotalLatencyMs: 42150,
            cumulativeCountStar: 840,
            counterResetDetected: false,
          },
        ],
      });
    }

    if (path === "/databases/22/slow-queries/draft-index-change" && method === "POST") {
      return json(201, {
        change: {
          id: 508,
          title: "Add index on shop.orders",
          description: "Mitigate full table scan",
          changeType: "database_ddl",
          riskLevel: "medium",
          status: "draft",
          executionKind: "managed_sql",
          resourceId: 22,
          environmentId: 1,
          requestedByUserId: 1,
          createdAt: "2026-12-16T08:06:00Z",
          updatedAt: "2026-12-16T08:06:00Z",
        },
        precheck: {
          id: 91,
          changeRequestId: 508,
          targetResourceId: 22,
          engine: "mysql",
          databaseName: "shop",
          statementCount: 1,
          highestSeverity: "info",
          blockingCount: 0,
          warningCount: 0,
          infoCount: 1,
          findings: [],
          createdAt: "2026-12-16T08:06:00Z",
        },
        reviewPath: "/changes/508",
        suggestedExecutionMode: "mysql_inplace",
      });
    }

    // Query Workbench mocks (D1-D4)
    if (path === "/query-targets" && method === "GET") {
      return json(200, {
        items: [
          {
            resourceId: 22,
            resourceName: "prod-mysql-01",
            displayName: "Prod MySQL 01",
            resourceType: "database_instance",
            connectionContext: {
              environment: "Production",
              owner: "DBA",
              engine: "mysql",
              host: "10.0.0.22",
              port: 3306,
              clusterName: "",
            },
            capability: { queryKind: "sql", editorMode: "sql", languageLabel: "SQL" },
            readiness: "ready",
            governance: {
              executionEnabled: true,
              credentialState: "configured_readonly_credential",
              auditRequired: true,
              safetyState: "readonly_sandbox_enabled",
              safetyNote: "Read-only sandbox enabled.",
              policyNotes: [],
            },
            availableActions: {
              run: true,
              explain: true,
              export: true,
              saveSheet: true,
              requestAccess: false,
            },
            missingFields: [],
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
      return json(200, { version: 1, worksheets: [], activeWorksheetId: null });
    }
    if (path === "/query-workspace" && method === "PUT") {
      return json(200, { version: 2, status: "saved" });
    }
    if (path === "/query-targets/22/executions" && method === "GET") {
      return json(200, { items: [], nextCursor: null });
    }
    if (path === "/query-targets/22/saved-statements" && method === "GET") {
      return json(200, { items: [] });
    }
    if (path === "/query-targets/22/schema/databases" && method === "GET") {
      return json(200, {
        targetResourceId: 22,
        defaultDatabase: "shop",
        items: [{ name: "shop", isDefault: true }],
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
    if (path === "/query-targets/22/schema/objects" && method === "GET") {
      return json(200, {
        targetResourceId: 22,
        database: "shop",
        items: [
          { database: "shop", name: "orders", kind: "table" },
          { database: "shop", name: "users", kind: "table" },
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
    if (path === "/query-targets/22/schema/object-details" && method === "GET") {
      return json(200, {
        targetResourceId: 22,
        database: "shop",
        name: "orders",
        kind: "table",
        columns: [
          { name: "id", databaseType: "bigint", ordinalPosition: 1, nullable: false, primaryKey: true, autoIncrement: true },
          { name: "user_id", databaseType: "bigint", ordinalPosition: 2, nullable: false, primaryKey: false, autoIncrement: false },
          { name: "status", databaseType: "varchar(32)", ordinalPosition: 3, nullable: false, primaryKey: false, autoIncrement: false },
        ],
        indexes: [{ name: "PRIMARY", unique: true, primary: true, columns: ["id"] }],
        foreignKeys: [
          {
            name: "fk_orders_user",
            columns: ["user_id"],
            referencedDatabase: "shop",
            referencedObject: "users",
            referencedColumns: ["id"],
            onUpdate: "CASCADE",
            onDelete: "RESTRICT",
          },
        ],
        truncated: { columns: false, indexes: false, foreignKeys: false },
      });
    }
    if (path === "/query-targets/22/schema/relationship-map" && method === "GET") {
      const table = url.searchParams.get("name") ?? "orders";
      if (table === "users") {
        return json(200, {
          targetResourceId: 22,
          root: { id: "t-users", database: "shop", name: "users", kind: "table", role: "root" },
          nodes: [{ id: "t-orders", database: "shop", name: "orders", kind: "table", role: "related" }],
          edges: [
            {
              id: "fk-1",
              direction: "inbound",
              sourceId: "t-orders",
              targetId: "t-users",
              columns: ["user_id"],
              referencedColumns: ["id"],
              onUpdate: "CASCADE",
              onDelete: "RESTRICT",
            },
          ],
          truncated: false,
        });
      }
      return json(200, {
        targetResourceId: 22,
        root: { id: "t-orders", database: "shop", name: "orders", kind: "table", role: "root" },
        nodes: [{ id: "t-users", database: "shop", name: "users", kind: "table", role: "related" }],
        edges: [
          {
            id: "fk-1",
            direction: "outbound",
            sourceId: "t-orders",
            targetId: "t-users",
            columns: ["user_id"],
            referencedColumns: ["id"],
            onUpdate: "CASCADE",
            onDelete: "RESTRICT",
          },
        ],
        truncated: false,
      });
    }
    if (path === "/query-targets/22/execute" && method === "POST") {
      return json(200, {
        executionId: 777,
        targetResourceId: 22,
        engine: "mysql",
        status: "success",
        columns: [
          { name: "id", databaseType: "BIGINT", nullable: false, displayMode: "raw_copy_allowed", copyAllowed: true },
          { name: "status", databaseType: "VARCHAR", nullable: false, displayMode: "raw_copy_allowed", copyAllowed: true },
        ],
        rows: [
          [1001, "paid"],
          [1002, "pending"],
        ],
        cellTruncated: [
          [false, false],
          [false, false],
        ],
        rowCount: 2,
        truncated: false,
        limitApplied: 100,
        durationMs: 14,
        executedAt: "2026-12-16T08:07:00Z",
      });
    }
    if (path === "/query-targets/22/explain" && method === "POST") {
      return json(200, {
        targetResourceId: 22,
        engine: "mysql",
        formatVersion: 1,
        risks: [{ code: "full_table_scan", severity: "critical" }],
        truncated: false,
        nodes: [
          {
            id: "n0",
            parentId: null,
            operation: "hash_join",
            access: "unknown",
            label: "Hash Join",
            estimatedRows: 500,
            startupCost: 12,
            totalCost: 1400,
          },
          {
            id: "n1",
            parentId: "n0",
            operation: "table_access",
            access: "full_scan",
            label: "Table Scan",
            relation: "orders",
            estimatedRows: 240000,
            startupCost: 0,
            totalCost: 1150,
            usesIndex: false,
          },
          {
            id: "n2",
            parentId: "n0",
            operation: "index_access",
            access: "index",
            label: "Index Lookup",
            relation: "users",
            index: "PRIMARY",
            estimatedRows: 50,
            startupCost: 1,
            totalCost: 35,
            usesIndex: true,
          },
        ],
      });
    }

    return json(200, { items: [] });
  });
}

for (const locale of ["en", "zh-CN"] as const) {
  test.describe(`v1.11.0 Slow Queries & Workbench Upgrades (${locale})`, () => {
    test(`walks Slow Query Top SQL + Trends + Index Draft -> Query Workbench Markdown Export + Visual EXPLAIN Tree + ER Graph + Split Pane (${locale})`, async ({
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
      await installV111MockRoutes(page);

      // 1. /databases/22/diagnostics -> Top SQL Slow Queries tab -> Trend drill-down -> Index Draft Dialog
      await page.goto("/databases/22/diagnostics");
      await expect(page.getByTestId("db-diag-tab-slowDigests")).toBeVisible();
      await page.getByTestId("db-diag-tab-slowDigests").click();
      await expect(page.getByTestId("db-diag-slow-digests-table")).toBeVisible();
      await expect(page.getByTestId("slow-query-row-dig_orders_fullscan")).toBeVisible();

      await page.getByTestId("slow-query-trend-btn-dig_orders_fullscan").click();
      await expect(page.getByTestId("slow-queries-clear-digest-drilldown")).toBeVisible();

      await page.getByTestId("slow-query-draft-index-btn-dig_orders_fullscan").click();
      await expect(page.getByTestId("db-diag-index-draft-dialog")).toBeVisible();
      await page
        .getByTestId("slow-idx-sql-input")
        .fill("ALTER TABLE `orders` ADD INDEX `idx_orders_status_created` (`status`, `created_at`)");
      await page
        .getByTestId("slow-idx-rollback-input")
        .fill("ALTER TABLE `orders` DROP INDEX `idx_orders_status_created`");
      await page.getByTestId("db-diag-index-draft-submit").click();
      await expect(page.getByTestId("db-diag-index-draft-success")).toBeVisible();
      await expect(page.getByTestId("db-diag-index-draft-review-link")).toHaveAttribute(
        "href",
        "/changes/508",
      );

      // 2. /query -> Run -> Markdown export -> Visual EXPLAIN Tree -> ER Graph -> Split-Pane Dual Worksheet
      await page.goto("/query");
      await expect(page.getByTestId("toggle-split-pane")).toBeVisible();

      // Run query & verify governed Markdown export button is enabled
      const runBtn = page.getByRole("button", { name: locale === "zh-CN" ? /^执行$/ : /^Run$/ });
      await runBtn.click();
      await expect(page.getByTestId("export-markdown")).toBeEnabled();

      // EXPLAIN -> switch to Visual Tree & inspect child node
      await page.getByTestId("explain-trigger").click();
      await expect(page.getByTestId("explain-view-tree")).toBeVisible();
      await page.getByTestId("explain-view-tree").click();
      await expect(page.getByTestId("explain-visual-tree")).toBeVisible();
      await page.getByTestId("explain-tree-node-n2").getByRole("button").last().click();
      await expect(page.getByTestId("explain-tree-inspector")).toContainText("PRIMARY");

      // Open Object Explorer -> Definition -> Relationships -> Interactive ER Graph + drill-down
      const objectsBtn = page.getByRole("button", {
        name: locale === "zh-CN" ? "对象" : "Objects",
        exact: true,
      });
      await objectsBtn.click();
      await page.getByRole("treeitem", { name: "shop" }).click();
      await page.getByRole("treeitem", { name: "orders" }).click();
      await page
        .getByRole("button", { name: locale === "zh-CN" ? "查看定义" : "View definition" })
        .click();
      await page.getByTestId("view-relationships-button").click();
      await expect(page.getByTestId("relationship-view-graph")).toBeVisible();
      await page.getByTestId("relationship-view-graph").click();
      await expect(page.getByTestId("relationship-er-diagram")).toBeVisible();
      await page.getByTestId("er-node-users").click();
      await expect(page.getByTestId("relationship-reset-root")).toBeVisible();
      await page.getByTestId("relationship-reset-root").click();
      await page.keyboard.press("Escape");

      // Toggle Split-Pane Dual Worksheet -> swap -> close
      await page.getByTestId("toggle-split-pane").click();
      await expect(page.getByTestId("split-worksheet-pane")).toBeVisible();
      await page.getByTestId("split-pane-swap").click();
      await page.getByTestId("split-pane-close").click();
      await expect(page.getByTestId("split-worksheet-pane")).toHaveCount(0);

      assertClean(consoleMessages, networkErrors);
    });
  });
}
