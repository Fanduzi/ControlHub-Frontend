import { expect, test, type Page } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("Personal query credentials", () => {

  async function open(page: Page, role: "editor" | "admin") {
    await page.context().addCookies([{ name: "controlhub.locale", value: "en", domain: "localhost", path: "/" }]);
    await loginViaUI(page, role);
    await page.goto("/settings/machine-principals");
    await expect(page.getByRole("heading", { name: "My AI query tokens" })).toBeVisible();
  }

  test("an editor issues and revokes only personal credentials through the real BFF", async ({ page }) => {
    const paths: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.includes("/machine-principals") || path.includes("/machine-credentials/")) paths.push(path);
    });
    await open(page, "editor");
    await expect(page.getByRole("heading", { name: "Issue a machine credential" })).toHaveCount(0);
    const personal = page.getByRole("region", { name: "My AI query tokens" });
    const name = `fixture-client-${crypto.randomUUID()}`;
    await personal.getByLabel("Token name").fill(name);
    await personal.getByLabel("Lifetime (days)").fill("90");
    const issued = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/me/machine-principals"));
    await personal.getByRole("button", { name: "Issue token" }).click();
    const response = await issued;
    // Consume the fixture secret only in memory. Assertions/logs must never contain its value.
    const ok = response.status() === 201;
    expect(ok).toBe(true);
    const issue = await response.json();
    const shown = await personal.getByRole("alert").locator("code").textContent();
    await personal.getByRole("button", { name: "Dismiss secret" }).click();
    expect(typeof shown === "string" && shown.length > 0 && shown === issue.secret).toBe(true);
    expect(issue.credential.scopes).toEqual(["governed-select"]);
    expect(Date.parse(issue.credential.expiresAt) - Date.parse(issue.credential.createdAt)).toBe(90 * 86400000);
    await page.reload();
    await expect(personal.getByText(name, { exact: true })).toBeVisible();
    await expect(personal.getByRole("button", { name: "Dismiss secret" })).toHaveCount(0);
    const row = personal.locator("li").filter({ has: page.getByText(name, { exact: true }) });
    const revoked = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/me/machine-credentials/${issue.credential.id}/revoke`));
    page.once("dialog", (dialog) => dialog.accept());
    await row.getByRole("button", { name: "Revoke" }).click();
    expect((await revoked).status()).toBe(204);
    await page.reload();
    await expect(row.getByText("Revoked", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Revoke" })).toBeDisabled();
    expect(paths.filter((path) => path.includes("/admin/"))).toEqual([]);
  });

  test("an administrator retains service credential management alongside personal tokens", async ({ page }) => {
    await open(page, "admin");
    await expect(page.getByRole("heading", { name: "Issue a machine credential" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Issued principals" })).toBeVisible();
  });
});

test.describe("Settings page", () => {
  let consoleMessages: ReturnType<typeof collectConsoleMessages>;
  let networkErrors: string[];

  test.beforeEach(async ({ page }) => {
    consoleMessages = collectConsoleMessages(page);
    networkErrors = collectNetworkErrors(page);

    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);
    await loginViaUI(page);
    await page.locator('a[href="/settings"]').first().click();
    await expect(page).toHaveURL(/\/settings/, { timeout: 15_000 });
    // Wait for the Settings page content (inside <main>) to finish loading
    await expect(page.locator("main h1").first()).toBeVisible({
      timeout: 15_000,
    });
  });

  test("loads environments from backend", async ({ page }) => {
    const envSection = page.getByText("Environments").first();
    await expect(envSection).toBeVisible();

    const bodyText = await page.locator("body").textContent();
    const hasEnv =
      bodyText?.includes("Production") ||
      bodyText?.includes("Staging") ||
      bodyText?.includes("Development");
    expect(hasEnv).toBeTruthy();
  });

  test("loads owners from backend", async ({ page }) => {
    const ownerSection = page.getByText("Owners").first();
    await expect(ownerSection).toBeVisible();
  });

  test("loads roles from backend", async ({ page }) => {
    const roleSection = page.getByText("Roles").first();
    await expect(roleSection).toBeVisible();
  });

  test("loads dictionaries from backend", async ({ page }) => {
    const dictSection = page.getByText("Dictionaries").first();
    await expect(dictSection).toBeVisible();

    const bodyText = await page.locator("main").textContent();
    const hasDictValues =
      bodyText?.includes("Resource Type") ||
      bodyText?.includes("Relation Type") ||
      bodyText?.includes("Lifecycle Status") ||
      bodyText?.includes("Health Status") ||
      bodyText?.includes("resourceType") ||
      bodyText?.includes("relationType") ||
      bodyText?.includes("lifecycleStatus") ||
      bodyText?.includes("healthStatus");
    expect(hasDictValues).toBeTruthy();
  });

  test.afterEach(() => {
    assertClean(consoleMessages, networkErrors);
  });
});
