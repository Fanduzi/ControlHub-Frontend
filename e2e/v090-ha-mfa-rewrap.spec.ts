import { createHmac, randomUUID } from "node:crypto";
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

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[\s=]+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character in TOTP secret: ${ch}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpForStep(secret: string, step: number): string {
  const key = decodeBase32(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step), 0);
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binCode =
    (((digest[offset]! & 0x7f) << 24) |
      ((digest[offset + 1]! & 0xff) << 16) |
      ((digest[offset + 2]! & 0xff) << 8) |
      (digest[offset + 3]! & 0xff)) %
    1_000_000;
  return String(binCode).padStart(6, "0");
}

async function safeCurrentTotpStep(): Promise<number> {
  const msRemaining = 30_000 - (Date.now() % 30_000);
  if (msRemaining < 3_000) {
    await new Promise((resolve) => setTimeout(resolve, msRemaining + 150));
  }
  return Math.floor(Date.now() / 1000 / 30);
}

test.describe("v0.9.0 Vault rewrap, RFC 6238 TOTP MFA, admin MFA reset, and workbook engine diagnostics", () => {
  test("admin verifies workbook engines & vault rewrap, operator enrolls & signs in with TOTP MFA, and admin resets MFA", async ({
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

    const suffix = randomUUID().replaceAll("-", "").slice(0, 8);
    const upperSuffix = suffix.toUpperCase();

    // 1. Admin signs in and verifies Workbook Engine Governance diagnostics on /settings.
    await loginViaUI(page, "admin");
    await page.goto("/settings");
    const enginesPanel = page.getByTestId("workbook-engines-diagnostics");
    await expect(enginesPanel).toBeVisible({ timeout: 15_000 });
    await expect(
      enginesPanel.getByTestId("workbook-engine-card-redis"),
    ).toBeVisible();
    await expect(
      enginesPanel.getByTestId("workbook-engine-card-mongodb"),
    ).toBeVisible();
    await expect(
      enginesPanel.getByTestId("workbook-engine-card-clickhouse"),
    ).toBeVisible();

    // 2. Admin stores a managed vault secret, runs Rewrap all secrets, verifies metadata summary, and cleans up.
    await page.goto("/settings/query-credentials");
    await expect(
      page.getByTestId("managed-vault-secrets-section"),
    ).toBeVisible({ timeout: 15_000 });

    const vaultRef = `E2E_REWRAP_${upperSuffix}`;
    const dsnSecret = `RewrapPass_${suffix}`;

    await page.getByRole("button", { name: "Store vault secret" }).click();
    const storeDialog = page.getByRole("dialog");
    await expect(storeDialog).toBeVisible();
    await expect(
      storeDialog.getByLabel("Credential reference", { exact: true }),
    ).toBeFocused();
    await storeDialog
      .getByLabel("Credential reference", { exact: true })
      .fill(vaultRef);
    await storeDialog
      .getByLabel("Write-only DSN", { exact: true })
      .fill(`mysql://ro_e2e:${dsnSecret}@127.0.0.1:3306/e2e_db`);
    await storeDialog.getByRole("button", { name: "Store secret" }).click();

    const vaultRow = page.getByTestId(`vault-secret-row-${vaultRef}`);
    await expect(vaultRow).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("vault-rewrap-button").click();
    const rewrapDialog = page.getByRole("alertdialog");
    await expect(rewrapDialog).toBeVisible();

    const rewrapRespPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().endsWith("/api/proxy/admin/query-credential-secrets/rewrap"),
    );
    await rewrapDialog.getByTestId("vault-rewrap-confirm").click();
    const rewrapResp = await rewrapRespPromise;
    expect(rewrapResp.status()).toBe(200);
    const rewrapBody = (await rewrapResp.json()) as {
      primaryKeyId: string;
      totalCount: number;
      rewrappedCount: number;
      skippedCount: number;
    };
    expect(rewrapBody.primaryKeyId.length).toBeGreaterThan(0);
    expect(rewrapBody.totalCount).toBeGreaterThanOrEqual(1);
    expect(rewrapBody.rewrappedCount + rewrapBody.skippedCount).toBe(
      rewrapBody.totalCount,
    );

    const expectedSummary = `Rewrapped ${rewrapBody.rewrappedCount} of ${rewrapBody.totalCount} vault secrets under primary key ${rewrapBody.primaryKeyId} (${rewrapBody.skippedCount} skipped).`;
    await expect(page.getByText(expectedSummary)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator("body")).not.toContainText(dsnSecret);

    // Delete temporary vault secret cleanly.
    await vaultRow.getByRole("button", { name: "Delete" }).click();
    const deleteDialog = page.getByRole("alertdialog");
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole("button", { name: "Delete secret" }).click();
    await expect(vaultRow).toHaveCount(0, { timeout: 15_000 });

    // 3. Admin creates a dedicated temporary operator on /settings/users for TOTP MFA lifecycle.
    await page.goto("/settings/users");
    await expect(
      page.getByRole("heading", { name: "Team members", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });

    const mfaEmail = `v090-mfa-${suffix}@controlhub.invalid`;
    const mfaPass = `MfaPass-${suffix}!`;

    await page.getByRole("button", { name: "Add member" }).click();
    const createDialog = page.getByRole("dialog");
    await expect(createDialog).toBeVisible();
    await expect(
      createDialog.getByLabel("Email", { exact: true }),
    ).toBeFocused();
    await createDialog.getByLabel("Email", { exact: true }).fill(mfaEmail);
    await createDialog
      .getByLabel("Display name", { exact: true })
      .fill(`MFA Operator ${suffix}`);
    await createDialog
      .getByLabel("Initial password", { exact: true })
      .fill(mfaPass);
    await createDialog
      .getByLabel("Confirm password", { exact: true })
      .fill(mfaPass);
    await createDialog.getByRole("button", { name: "Create member" }).click();

    await expect(
      page.getByText(`Created operator account ${mfaEmail}.`),
    ).toBeVisible({ timeout: 15_000 });

    // 4. Dedicated operator signs in, confirms non-admin never calls /ops/workbook-engines, and enrolls TOTP MFA.
    const origin = new URL(page.url()).origin;
    const enrollContext = await page.context().browser()!.newContext({
      baseURL: origin,
    });
    const enrollPage = await enrollContext.newPage();
    const enrollConsole = collectConsoleMessages(enrollPage);
    const enrollNetwork = collectNetworkErrors(enrollPage);
    let enrolledSecret = "";
    let verifyCode = "";
    let baseStep = 0;

    try {
      await enrollContext.addCookies([
        {
          name: "controlhub.locale",
          value: "en",
          domain: "localhost",
          path: "/",
        },
      ]);

      const forbiddenPaths: string[] = [];
      enrollPage.on("request", (req) => {
        const pathname = new URL(req.url()).pathname;
        if (pathname.includes("/ops/workbook-engines")) {
          forbiddenPaths.push(pathname);
        }
      });

      await loginViaUI(enrollPage, { email: mfaEmail, password: mfaPass });
      await enrollPage.goto("/settings");

      await expect(
        enrollPage.getByTestId("account-mfa-section"),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        enrollPage.getByTestId("mfa-status-badge"),
      ).toHaveText("Not enabled", { timeout: 15_000 });
      await expect(
        enrollPage.getByTestId("workbook-engines-diagnostics"),
      ).toHaveCount(0);
      expect(forbiddenPaths).toEqual([]);

      await enrollPage.getByTestId("mfa-enroll-button").click();
      await expect(
        enrollPage.getByTestId("mfa-enroll-panel"),
      ).toBeVisible({ timeout: 15_000 });

      enrolledSecret = (
        await enrollPage.getByTestId("mfa-enroll-secret").innerText()
      ).trim();
      expect(enrolledSecret.length).toBeGreaterThanOrEqual(16);
      const otpauthText = (
        await enrollPage.getByTestId("mfa-enroll-otpauth").innerText()
      ).trim();
      expect(otpauthText).toContain("otpauth://totp/");

      baseStep = await safeCurrentTotpStep();
      verifyCode = generateTotpForStep(enrolledSecret, baseStep);

      await enrollPage.getByTestId("mfa-verify-code-input").fill(verifyCode);
      await enrollPage.getByTestId("mfa-verify-submit").click();

      await expect(
        enrollPage.getByTestId("mfa-status-badge"),
      ).toHaveText("Enabled", { timeout: 15_000 });
      await expect(
        enrollPage.getByTestId("mfa-enroll-panel"),
      ).toHaveCount(0);

      assertClean(enrollConsole, enrollNetwork);
    } finally {
      await enrollContext.close();
    }

    // 5. Fresh browser context logs in as the MFA-enabled operator: mfa_required -> replay rejected -> valid step+1 succeeds.
    const mfaLoginContext = await page.context().browser()!.newContext({
      baseURL: origin,
    });
    const mfaLoginPage = await mfaLoginContext.newPage();
    let mfaLoginConsole = collectConsoleMessages(mfaLoginPage);
    let mfaLoginNetwork = collectNetworkErrors(mfaLoginPage);

    try {
      await mfaLoginContext.addCookies([
        {
          name: "controlhub.locale",
          value: "en",
          domain: "localhost",
          path: "/",
        },
      ]);

      await mfaLoginPage.goto("/login");
      await expect(mfaLoginPage.getByTestId("login-totp-input")).toHaveCount(0);

      await mfaLoginPage.locator("#email").fill(mfaEmail);
      await mfaLoginPage.locator("#password").fill(mfaPass);

      const mfaRequiredRespPromise = mfaLoginPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/operator-session"),
      );
      await mfaLoginPage.locator('button[type="submit"]').click();
      const mfaRequiredResp = await mfaRequiredRespPromise;
      expect(mfaRequiredResp.status()).toBe(401);
      expect((await mfaRequiredResp.json()) as { error?: string }).toMatchObject({
        error: "mfa_required",
      });
      const mfaRequiredUrl = mfaRequiredResp.url();

      const totpInput = mfaLoginPage.getByTestId("login-totp-input");
      await expect(totpInput).toBeVisible({ timeout: 15_000 });
      await expect(
        mfaLoginPage.getByText(
          "Enter the 6-digit code from your authenticator app.",
        ),
      ).toBeVisible();

      // Replaying the already-used verification step code is rejected with 401 invalid_mfa_code.
      await totpInput.fill(verifyCode);
      const replayRespPromise = mfaLoginPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/operator-session"),
      );
      await mfaLoginPage.locator('button[type="submit"]').click();
      const replayResp = await replayRespPromise;
      expect(replayResp.status()).toBe(401);
      expect((await replayResp.json()) as { error?: string }).toMatchObject({
        error: "invalid_mfa_code",
      });
      const replayUrl = replayResp.url();
      await expect(
        mfaLoginPage.getByText(/Invalid or already-used verification code/i),
      ).toBeVisible({ timeout: 10_000 });

      // Submitting the next valid step code succeeds and lands on /overview.
      const loginStep = Math.max(
        Math.floor(Date.now() / 1000 / 30),
        baseStep + 1,
      );
      const loginCode = generateTotpForStep(enrolledSecret, loginStep);
      await totpInput.fill(loginCode);
      await mfaLoginPage.locator('button[type="submit"]').click();
      await expect(mfaLoginPage).toHaveURL(/\/overview/, { timeout: 20_000 });

      // Verify wrong currentPassword on self-service disable keeps session intact (403 invalid_credentials).
      await mfaLoginPage.goto("/settings");
      await expect(
        mfaLoginPage.getByTestId("mfa-status-badge"),
      ).toHaveText("Enabled", { timeout: 15_000 });
      await mfaLoginPage.getByTestId("mfa-disable-button").click();
      const disableDialog = mfaLoginPage.getByRole("dialog");
      await expect(disableDialog).toBeVisible();
      await expect(
        disableDialog.getByLabel("Current password", { exact: true }),
      ).toBeFocused();
      await disableDialog
        .getByLabel("Current password", { exact: true })
        .fill("WrongCurrentPass!");
      await disableDialog
        .getByTestId("mfa-disable-code-input")
        .fill(loginCode);
      const wrongDisableRespPromise = mfaLoginPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/me/mfa/totp/disable"),
      );
      await disableDialog.getByTestId("mfa-disable-confirm").click();
      const wrongDisableResp = await wrongDisableRespPromise;
      expect(wrongDisableResp.status()).toBe(403);
      const wrongDisableUrl = wrongDisableResp.url();
      await expect(
        disableDialog.getByText("Current password is incorrect."),
      ).toBeVisible({ timeout: 10_000 });

      // Consume the three intentional HTTP error responses right before assertClean
      // so the live array collected by collectNetworkErrors stays attached until done.
      mfaLoginNetwork = takeExpectedNetworkError(mfaLoginNetwork, {
        method: "POST",
        url: mfaRequiredUrl,
        status: 401,
      });
      mfaLoginConsole = takeExpectedConsoleStatusError(mfaLoginConsole, 401);
      mfaLoginNetwork = takeExpectedNetworkError(mfaLoginNetwork, {
        method: "POST",
        url: replayUrl,
        status: 401,
      });
      mfaLoginConsole = takeExpectedConsoleStatusError(mfaLoginConsole, 401);
      mfaLoginNetwork = takeExpectedNetworkError(mfaLoginNetwork, {
        method: "POST",
        url: wrongDisableUrl,
        status: 403,
      });
      mfaLoginConsole = takeExpectedConsoleStatusError(mfaLoginConsole, 403);

      assertClean(mfaLoginConsole, mfaLoginNetwork);
    } finally {
      await mfaLoginContext.close();
    }

    // 6. Admin reloads /settings/users, verifies MFA badge, resets MFA, and disables temporary account.
    await page.goto("/settings/users");
    await page.getByLabel("Search members").fill(mfaEmail);
    const mfaRow = page.locator("tr", { hasText: mfaEmail });
    await expect(mfaRow).toBeVisible({ timeout: 15_000 });
    await expect(mfaRow.getByText("MFA", { exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await mfaRow.getByRole("button", { name: "Reset MFA" }).click();
    const resetMfaDialog = page.getByRole("alertdialog");
    await expect(resetMfaDialog).toBeVisible();

    const resetMfaRespPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        /\/api\/proxy\/admin\/users\/\d+\/reset-mfa$/.test(res.url()),
    );
    await resetMfaDialog.getByTestId("confirm-reset-mfa-button").click();
    const resetMfaResp = await resetMfaRespPromise;
    expect(resetMfaResp.status()).toBe(200);
    expect(
      (await resetMfaResp.json()) as {
        status?: string;
        sessionsRevoked?: boolean;
      },
    ).toEqual({
      status: "mfa_reset",
      sessionsRevoked: true,
    });

    await expect(
      page.getByText(
        `Reset two-factor authentication and revoked active sessions for ${mfaEmail}.`,
      ),
    ).toBeVisible({ timeout: 15_000 });
    await expect(mfaRow.getByText("MFA", { exact: true })).toHaveCount(0, {
      timeout: 15_000,
    });

    // Disable temporary user cleanly.
    await mfaRow.getByRole("button", { name: "Edit" }).click();
    const editDialog = page.getByRole("dialog");
    await expect(editDialog).toBeVisible();
    await expect(
      editDialog.getByLabel("Display name", { exact: true }),
    ).toBeFocused();
    await editDialog.getByLabel("Status", { exact: true }).selectOption("disabled");
    await editDialog.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByText(`Updated operator account ${mfaEmail}.`),
    ).toBeVisible({ timeout: 15_000 });

    assertClean(consoleMessages, networkErrors);
  });
});
