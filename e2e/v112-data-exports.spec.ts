import { expect, test, type Page, type Route } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

const USE_MOCK_ONLY = process.env.V112_E2E_MOCK === "1";

async function installV112MockRoutes(page: Page) {
  let ticketState = {
    id: 91,
    targetResourceId: 101,
    targetDisplayName: "prod-mysql-01",
    targetEnvironment: "production",
    targetTier: "tier1",
    engine: "mysql",
    databaseName: "orders",
    statement: "SELECT id, email FROM orders ORDER BY id",
    statementSha256: "a".repeat(64),
    statementPreview: "SELECT id, email FROM orders ORDER BY id",
    specSha256: "b".repeat(64),
    format: "csv",
    maxRows: 5000,
    maskingMode: "redact_masked",
    ttlHours: 24,
    maxDownloads: 1,
    reason: "Monthly finance reconciliation",
    status: "pending_approval",
    projectedColumns: ["id", "email"],
    maskedColumns: ["email"],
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
    requiresStepUpTotp: true,
    version: 1,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:00:00Z",
  };

  await page.route("**/api/operator-session", async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        userId: 1,
        email: "admin@controlhub.invalid",
        displayName: "Mock Admin",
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

    if (path === "/query-targets" && method === "GET") {
      return json(200, {
        items: [
          {
            resourceId: 101,
            resourceName: "prod-mysql-01",
            resourceType: "database_instance",
            readiness: "ready",
            connectionContext: {
              environment: "production",
              owner: "payments",
              engine: "mysql",
              host: "10.0.0.10",
              port: 3306,
            },
            capability: {
              queryKind: "sql",
              editorMode: "sql",
              languageLabel: "MySQL",
            },
            governance: {
              executionEnabled: true,
              credentialState: "ready",
              auditRequired: true,
              safetyState: "readonly_sandbox_enabled",
              safetyNote: "Read-only sandbox",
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
          },
        ],
        pagination: {
          page: 1,
          pageSize: 100,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }

    if (path === "/data-exports" && method === "GET") {
      return json(200, {
        items: [ticketState],
        pagination: {
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    }

    if (path === "/data-exports/91" && method === "GET") {
      return json(200, ticketState);
    }

    if (path === "/data-exports/91/approve" && method === "POST") {
      ticketState = {
        ...ticketState,
        status: "ready",
        rowCount: 42,
        artifactBytes: 1536,
        canApprove: false,
        canCancel: false,
        canRevoke: true,
        canDownload: true,
        requiresStepUpTotp: false,
        version: 2,
      };
      return json(200, ticketState);
    }

    if (path === "/data-exports/91/download" && method === "GET") {
      ticketState = {
        ...ticketState,
        status: "consumed",
        downloadCount: 1,
        canDownload: false,
        canRevoke: false,
        version: 3,
      };
      return route.fulfill({
        status: 200,
        contentType: "application/zip",
        headers: {
          "Content-Disposition": 'attachment; filename="controlhub-export-91.zip"',
          "X-ControlHub-Export-SHA256": "d".repeat(64),
        },
        body: Buffer.from("PK\x05\x06" + "\x00".repeat(18), "binary"),
      });
    }

    return json(200, { items: [] });
  });
}

for (const locale of ["en", "zh-CN"] as const) {
  test.describe(`v1.12.0 Governed Data Export Tickets (${locale})`, () => {
    test(`walks /query/exports list -> detail -> Step-Up TOTP approve -> ZIP download -> consumed (${locale})`, async ({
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
      await installV112MockRoutes(page);

      await page.goto("/query/exports");
      await expect(page.getByTestId("export-row-91")).toBeVisible();
      await page.getByTestId("open-export-detail-91").click();

      await expect(page.getByTestId("approve-data-export")).toBeVisible();
      await page.locator("#data-export-totp-code").fill("654321");
      await page.getByTestId("approve-data-export").click();

      await expect(page.getByTestId("download-data-export")).toBeVisible();
      await page.getByTestId("download-data-export").click();
      await expect(page.getByTestId("detail-export-feedback")).toBeVisible();

      assertClean(consoleMessages, networkErrors);
    });
  });
}
