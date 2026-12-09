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

test.describe("Team member management and self-service account security", () => {
  test("admin manages a team member lifecycle, self-service password/session rotation works, and editors are restricted", async ({
    page,
  }) => {
    const consoleMessages = collectConsoleMessages(page);
    const networkErrors = collectNetworkErrors(page);

    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);

    // 1. Verify /readyz direct API probe returns 200 ready on the live backend.
    const readyzRes = await page.request.get("/readyz");
    expect(readyzRes.status()).toBe(200);
    const readyzBody = (await readyzRes.json()) as {
      status?: string;
      schemaVersion?: number;
      expectedSchemaVersion?: number;
    };
    expect(readyzBody.status).toBe("ready");
    expect(readyzBody.schemaVersion).toBeGreaterThanOrEqual(45);
    expect(readyzBody.expectedSchemaVersion).toBe(readyzBody.schemaVersion);

    // 2. Admin signs in, opens Settings -> Team Members, and creates a disposable member.
    await loginViaUI(page, "admin");
    await page.goto("/settings");
    await expect(
      page.getByRole("link", { name: "Manage team members" }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole("link", { name: "Manage team members" }).click();
    await expect(page).toHaveURL(/\/settings\/users/, { timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: "Team members" }),
    ).toBeVisible({ timeout: 15_000 });

    const suffix = crypto.randomUUID().slice(0, 8);
    const memberEmail = `v060-e2e-${suffix}@controlhub.invalid`;
    const initialPass = `InitPass-${suffix}!`;
    const rotatedPass = `RotPass-${suffix}!`;

    await page.getByRole("button", { name: "Add member" }).click();
    await page.getByLabel("Email", { exact: true }).fill(memberEmail);
    await page.getByLabel("Display name", { exact: true }).fill(`E2E Member ${suffix}`);
    await page.getByLabel("Initial password", { exact: true }).fill(initialPass);
    await page.getByLabel("Confirm password", { exact: true }).fill(initialPass);
    await page.getByRole("button", { name: "Create member" }).click();

    await expect(
      page.getByText(`Created operator account ${memberEmail}.`),
    ).toBeVisible({ timeout: 15_000 });

    // Filter to locate the newly created member cleanly.
    await page.getByLabel("Search members").fill(memberEmail);
    const memberRow = page.locator("tr", { hasText: memberEmail });
    await expect(memberRow).toBeVisible({ timeout: 15_000 });

    // 3. Sign in as the newly created member in a fresh browser context and exercise self-service security.
    const memberContext = await page.context().browser()!.newContext({
      baseURL: new URL(page.url()).origin,
    });
    const memberPage = await memberContext.newPage();
    let memberConsole = collectConsoleMessages(memberPage);
    let memberNetwork = collectNetworkErrors(memberPage);
    try {
      await memberContext.addCookies([
        {
          name: "controlhub.locale",
          value: "en",
          domain: "localhost",
          path: "/",
        },
      ]);
      await loginViaUI(memberPage, { email: memberEmail, password: initialPass });

      // Non-admin direct visit to /settings/users is restricted without /admin/users requests.
      const adminUserPaths: string[] = [];
      memberPage.on("request", (req) => {
        const pathname = new URL(req.url()).pathname;
        if (pathname.includes("/admin/users")) adminUserPaths.push(pathname);
      });
      await memberPage.goto("/settings/users");
      await expect(
        memberPage.getByText("Only administrators can manage team member accounts."),
      ).toBeVisible({ timeout: 15_000 });
      expect(adminUserPaths).toEqual([]);

      // Navigate to /settings -> Account Security: wrong current password stays signed in (403 invalid_credentials).
      await memberPage.goto("/settings");
      await memberPage.getByRole("button", { name: "Change password" }).click();
      const pwDialog = memberPage.getByRole("dialog");
      await expect(pwDialog).toBeVisible();
      await expect(
        pwDialog.getByLabel("Current password", { exact: true }),
      ).toBeFocused();
      await pwDialog
        .getByLabel("Current password", { exact: true })
        .fill("WrongCurrentPass!");
      await pwDialog
        .getByLabel("New password", { exact: true })
        .fill(rotatedPass);
      await pwDialog
        .getByLabel("Confirm new password", { exact: true })
        .fill(rotatedPass);
      const wrongResp = memberPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/me/password"),
      );
      await memberPage.getByRole("button", { name: "Update password" }).click();
      const wrongPw = await wrongResp;
      expect(wrongPw.status()).toBe(403);
      await expect(
        memberPage.getByText("Current password is incorrect."),
      ).toBeVisible({ timeout: 10_000 });
      memberNetwork = takeExpectedNetworkError(memberNetwork, {
        method: "POST",
        url: wrongPw.url(),
        status: 403,
      });
      memberConsole = takeExpectedConsoleStatusError(memberConsole, 403);

      // Correct current password rotates password and redirects to /login?reason=password-changed.
      await memberPage.getByLabel("Current password", { exact: true }).fill(initialPass);
      await memberPage.getByRole("button", { name: "Update password" }).click();
      await expect(memberPage).toHaveURL(/\/login\?reason=password-changed/, {
        timeout: 15_000,
      });
      await expect(
        memberPage.getByText(
          "Password updated. Sign in with your new password.",
        ),
      ).toBeVisible({ timeout: 10_000 });

      // Sign in with rotated password and test "Sign out all sessions".
      await loginViaUI(memberPage, { email: memberEmail, password: rotatedPass });
      await memberPage.goto("/settings");
      await memberPage
        .getByRole("button", { name: "Sign out all sessions" })
        .click();
      await memberPage.getByLabel("Current password", { exact: true }).fill(rotatedPass);
      const revokeSubmit = memberPage
        .getByRole("dialog")
        .getByRole("button", { name: "Sign out all sessions" });
      await revokeSubmit.click();
      await expect(memberPage).toHaveURL(/\/login\?reason=sessions-revoked/, {
        timeout: 15_000,
      });
      await expect(
        memberPage.getByText(
          "All active sessions were signed out. Sign in again to continue.",
        ),
      ).toBeVisible({ timeout: 10_000 });

      assertClean(memberConsole, memberNetwork);
    } finally {
      await memberContext.close();
    }

    // 4. Admin disables the temporary member cleanly so the fixture stays tidy.
    await memberRow.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Status", { exact: true }).selectOption("disabled");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByText(`Updated operator account ${memberEmail}.`),
    ).toBeVisible({ timeout: 15_000 });
    await expect(memberRow.getByText("Disabled")).toBeVisible({
      timeout: 10_000,
    });

    assertClean(consoleMessages, networkErrors);
  });
});
