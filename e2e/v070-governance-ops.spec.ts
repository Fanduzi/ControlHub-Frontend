import { expect, test } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  takeExpectedConsoleStatusError,
  takeExpectedNetworkError,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("v0.7.0 Governance operations, audit export, diagnostics, and webhooks", () => {
  test("admin exports audits, views system diagnostics, manages webhooks with SSRF protection, and editor stays restricted", async ({
    page,
  }) => {
    let consoleMessages = collectConsoleMessages(page);
    let networkErrors = collectNetworkErrors(page);

    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);

    // 1. Verify BFF auth-methods endpoint responds cleanly without leaking secrets.
    const authMethodsRes = await page.request.get(
      "/api/operator-session/auth-methods",
    );
    expect(authMethodsRes.status()).toBe(200);
    const authMethods = (await authMethodsRes.json()) as {
      local?: boolean;
      oidc?: { enabled?: boolean };
    };
    expect(authMethods.local).toBe(true);
    expect(typeof authMethods.oidc?.enabled).toBe("boolean");

    // 2. Admin signs in and checks Settings -> System diagnostics panel.
    await loginViaUI(page, "admin");
    await page.goto("/settings");
    await expect(
      page.getByRole("heading", { name: "System diagnostics" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Ready", { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/v\d+ \/ v\d+/)).toBeVisible({
      timeout: 15_000,
    });

    // 3. Admin opens Audits and triggers CSV + JSON governed export (verifying download + headers).
    await page.goto("/audits");
    await expect(
      page.getByRole("button", { name: "Export CSV" }),
    ).toBeVisible({ timeout: 15_000 });

    const [csvResp, csvDownload] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          res.url().includes("/api/proxy/audit-events/export") &&
          res.url().includes("format=csv"),
      ),
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    expect(csvResp.status()).toBe(200);
    expect(csvResp.headers()["content-type"]).toContain("text/csv");
    expect(csvDownload.suggestedFilename()).toMatch(
      /^controlhub-audit-events-\d{8}\.csv$/,
    );
    await expect(
      page.getByText(/Exported \d+.*audit events/i),
    ).toBeVisible({ timeout: 15_000 });

    const [jsonResp, jsonDownload] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          res.url().includes("/api/proxy/audit-events/export") &&
          res.url().includes("format=json"),
      ),
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export JSON" }).click(),
    ]);
    expect(jsonResp.status()).toBe(200);
    expect(jsonResp.headers()["content-type"]).toContain("application/json");
    expect(jsonDownload.suggestedFilename()).toMatch(
      /^controlhub-audit-events-\d{8}\.json$/,
    );

    // 4. Admin opens Settings -> Governance Webhooks, verifies SSRF rejection, then creates, updates, and deletes a webhook.
    await page.goto("/settings");
    await page.getByRole("link", { name: "Manage webhooks" }).click();
    await expect(page).toHaveURL(/\/settings\/webhooks/, { timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Governance webhooks", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });

    const suffix = crypto.randomUUID().slice(0, 8);
    const hookName = `E2E Hook ${suffix}`;
    const renamedHook = `E2E Hook Updated ${suffix}`;

    // Verify SSRF private IP rejection in default production-like fixture mode.
    await page.getByRole("button", { name: "Add webhook" }).click();
    const createDialog = page.getByRole("dialog");
    await expect(createDialog).toBeVisible();
    await expect(createDialog.getByLabel("Name", { exact: true })).toBeFocused();
    await createDialog.getByLabel("Name", { exact: true }).fill(hookName);
    await createDialog
      .getByLabel("Destination URL", { exact: true })
      .fill("https://127.0.0.1/ssrf-blocked");
    await createDialog
      .getByLabel("Signing secret (HMAC-SHA256)", { exact: true })
      .fill(`whsec_e2e_${suffix}_0123456789`);

    const ssrfRespPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().endsWith("/api/proxy/admin/webhooks"),
    );
    await page.getByRole("button", { name: "Save webhook" }).click();
    const ssrfResp = await ssrfRespPromise;
    expect(ssrfResp.status()).toBe(400);
    await expect(page.getByText(/blocked by SSRF policy/i)).toBeVisible({
      timeout: 15_000,
    });
    consoleMessages = takeExpectedConsoleStatusError(consoleMessages, 400);
    networkErrors = takeExpectedNetworkError(networkErrors, {
      method: "POST",
      url: ssrfResp.url(),
      status: 400,
    });

    // Replace URL with valid public HTTPS destination and save.
    await page
      .getByLabel("Destination URL", { exact: true })
      .fill(`https://hooks.example.com/controlhub/${suffix}`);
    await page.getByRole("button", { name: "Save webhook" }).click();
    await expect(
      page.getByText(`Created webhook "${hookName}".`),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(hookName, { exact: true })).toBeVisible({
      timeout: 15_000,
    });

    // Edit webhook name & pause it.
    const hookRow = page
      .locator("div.flex.flex-col", { hasText: hookName })
      .first();
    await hookRow.getByRole("button", { name: "Edit" }).click();
    const editDialog = page.getByRole("dialog");
    await expect(editDialog).toBeVisible();
    await expect(editDialog.getByLabel("Name", { exact: true })).toBeFocused();
    await editDialog.getByLabel("Name", { exact: true }).fill(renamedHook);
    await editDialog
      .getByLabel("Active (deliver matching events)", { exact: true })
      .uncheck();
    await editDialog.getByRole("button", { name: "Save webhook" }).click();
    await expect(
      page.getByText(`Updated webhook "${renamedHook}".`),
    ).toBeVisible({ timeout: 15_000 });

    // Delete webhook cleanly.
    const updatedRow = page
      .locator("div.flex.flex-col", { hasText: renamedHook })
      .first();
    await updatedRow.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete webhook" }).click();
    await expect(
      page.getByText(`Deleted webhook "${renamedHook}".`),
    ).toBeVisible({ timeout: 15_000 });

    assertClean(consoleMessages, networkErrors);

    // 5. Editor session never fires admin diagnostics or webhook API requests.
    const editorContext = await page.context().browser()!.newContext({
      baseURL: new URL(page.url()).origin,
    });
    const editorPage = await editorContext.newPage();
    const editorConsole = collectConsoleMessages(editorPage);
    const editorNetwork = collectNetworkErrors(editorPage);
    try {
      await editorContext.addCookies([
        {
          name: "controlhub.locale",
          value: "en",
          domain: "localhost",
          path: "/",
        },
      ]);
      await loginViaUI(editorPage, "editor");

      const forbiddenAdminPaths: string[] = [];
      editorPage.on("request", (req) => {
        const pathname = new URL(req.url()).pathname;
        if (
          pathname.includes("/ops/auth-audit-metrics") ||
          pathname.includes("/ops/query-evidence-metrics") ||
          pathname.includes("/admin/legacy-hash-count") ||
          pathname.includes("/admin/webhooks")
        ) {
          forbiddenAdminPaths.push(pathname);
        }
      });

      await editorPage.goto("/settings");
      const adminCollapsed = editorPage.getByTestId(
        "settings-admin-collapsed-section",
      );
      await expect(adminCollapsed).toBeVisible({ timeout: 15_000 });
      await adminCollapsed.locator("summary").click();
      await expect(
        adminCollapsed.getByText("Governance webhooks", { exact: true }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        editorPage.getByRole("heading", { name: "System diagnostics" }),
      ).toHaveCount(0);

      await editorPage.goto("/settings/webhooks");
      await expect(
        editorPage.getByText("Administrator access required"),
      ).toBeVisible({ timeout: 15_000 });
      expect(forbiddenAdminPaths).toEqual([]);
      assertClean(editorConsole, editorNetwork);
    } finally {
      await editorContext.close();
    }
  });
});
