import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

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
import { ensureResultContractFixture } from "./harness/result-contract-fixture";
import { clearAndType } from "./harness/workbench";

test.use({ trace: "off", screenshot: "off", video: "off" });

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_CODE_RE = /^[A-Z0-9]{5}-[A-Z0-9]{5}$/;
const PROBE_API_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ?? "http://localhost:3100";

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

async function uiSignOut(page: Page): Promise<void> {
  await page.locator('header [data-slot="dropdown-menu-trigger"]').click();
  await page.getByRole("menuitem", { name: /^Sign out$/i }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
}

async function resetAdminWorkspace(token: string): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const workspace = await apiFetch<{ worksheets: unknown[]; version: number }>(
      "/query-workspace",
      { token },
    );
    if (workspace.worksheets.length === 0) return;
    try {
      await apiFetch("/query-workspace", {
        method: "PUT",
        token,
        body: JSON.stringify({
          expectedVersion: workspace.version,
          worksheets: [],
        }),
      });
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes("query_workspace_conflict") || attempt === 4) {
        throw err;
      }
    }
  }
}

test.describe("v1.0.0 GA TOTP recovery codes and M16 Query Workbench polish", () => {
  test("operator enrolls TOTP, saves 8 recovery codes, logs in with recovery code, blocks replay, and regenerates", async ({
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
    const userEmail = `v100-recovery-${suffix}@controlhub.invalid`;
    const userPass = `RecoveryPass-${suffix}!`;

    // 1. Admin creates a disposable operator on /settings/users.
    await loginViaUI(page, "admin");
    await page.goto("/settings/users");
    await expect(
      page.getByRole("heading", { name: "Team members", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Add member" }).click();
    const createDialog = page.getByRole("dialog");
    await expect(createDialog).toBeVisible();
    await expect(
      createDialog.getByLabel("Email", { exact: true }),
    ).toBeFocused();
    await createDialog.getByLabel("Email", { exact: true }).fill(userEmail);
    await createDialog
      .getByLabel("Display name", { exact: true })
      .fill(`Recovery Operator ${suffix}`);
    await createDialog
      .getByLabel("Initial password", { exact: true })
      .fill(userPass);
    await createDialog
      .getByLabel("Confirm password", { exact: true })
      .fill(userPass);
    await createDialog.getByRole("button", { name: "Create member" }).click();
    await expect(
      page.getByText(`Created operator account ${userEmail}.`),
    ).toBeVisible({ timeout: 15_000 });

    // 2. Disposable operator signs in, enrolls TOTP, verifies, captures 8 recovery codes,
    //    signs out, logs in via recovery code #1, verifies replay rejection, logs in via #2,
    //    and regenerates 8 fresh codes with currentPassword + next-step TOTP.
    const origin = new URL(page.url()).origin;
    const operatorContext = await page.context().browser()!.newContext({
      baseURL: origin,
    });
    const opPage = await operatorContext.newPage();
    let opConsole = collectConsoleMessages(opPage);
    let opNetwork = collectNetworkErrors(opPage);

    try {
      await operatorContext.addCookies([
        {
          name: "controlhub.locale",
          value: "en",
          domain: "localhost",
          path: "/",
        },
      ]);

      await loginViaUI(opPage, { email: userEmail, password: userPass });
      await opPage.goto("/settings");
      await expect(opPage.getByTestId("mfa-status-badge")).toHaveText(
        "Not enabled",
        { timeout: 15_000 },
      );

      await opPage.getByTestId("mfa-enroll-button").click();
      await expect(opPage.getByTestId("mfa-enroll-panel")).toBeVisible({
        timeout: 15_000,
      });

      const secret = (
        await opPage.getByTestId("mfa-enroll-secret").innerText()
      ).trim();
      expect(secret.length).toBeGreaterThanOrEqual(16);

      const baseStep = await safeCurrentTotpStep();
      const verifyCode = generateTotpForStep(secret, baseStep);

      await opPage.getByTestId("mfa-verify-code-input").fill(verifyCode);
      await opPage.getByTestId("mfa-verify-submit").click();

      // One-time 8-code recovery modal appears immediately on verify.
      const revealDialog = opPage.getByTestId("mfa-recovery-codes-dialog");
      await expect(revealDialog).toBeVisible({ timeout: 15_000 });

      const initialCodeItems = revealDialog.locator(
        '[data-testid="mfa-recovery-codes-list"] li',
      );
      await expect(initialCodeItems).toHaveCount(8);
      const initialCodes = (await initialCodeItems.allInnerTexts()).map((s) =>
        s.trim(),
      );
      for (const code of initialCodes) {
        expect(code).toMatch(RECOVERY_CODE_RE);
      }

      const doneButton = revealDialog.getByTestId("mfa-recovery-codes-done");
      await expect(doneButton).toBeDisabled();
      await revealDialog.getByTestId("mfa-recovery-codes-ack").check();
      await expect(doneButton).toBeEnabled();
      await doneButton.click();
      await expect(revealDialog).toBeHidden({ timeout: 10_000 });

      await expect(opPage.getByTestId("mfa-status-badge")).toHaveText("Enabled");
      await expect(
        opPage.getByTestId("mfa-recovery-codes-remaining-badge"),
      ).toHaveText("Recovery codes: 8 / 8 remaining");

      // Sign out and sign back in using recovery code #1.
      await uiSignOut(opPage);

      await opPage.locator("#email").fill(userEmail);
      await opPage.locator("#password").fill(userPass);
      const mfaReq1Promise = opPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/operator-session"),
      );
      await opPage.locator('button[type="submit"]').click();
      const mfaReq1 = await mfaReq1Promise;
      expect(mfaReq1.status()).toBe(401);
      expect((await mfaReq1.json()) as { error?: string }).toMatchObject({
        error: "mfa_required",
      });
      const mfaReq1Url = mfaReq1.url();

      await expect(opPage.getByTestId("login-totp-input")).toBeVisible();
      await opPage.getByTestId("login-mfa-method-toggle").click();
      const recoveryInput = opPage.getByTestId("login-recovery-input");
      await expect(recoveryInput).toBeVisible();
      await expect(recoveryInput).toBeFocused();

      await recoveryInput.fill(initialCodes[0]!);
      await opPage.locator('button[type="submit"]').click();
      await expect(opPage).toHaveURL(/\/overview/, { timeout: 20_000 });

      // Remaining count dropped from 8 to 7.
      await opPage.goto("/settings");
      await expect(
        opPage.getByTestId("mfa-recovery-codes-remaining-badge"),
      ).toHaveText("Recovery codes: 7 / 8 remaining", { timeout: 15_000 });

      // Sign out, retry consumed recovery code #1 -> 401 invalid_mfa_code, then sign in with code #2.
      await uiSignOut(opPage);

      await opPage.locator("#email").fill(userEmail);
      await opPage.locator("#password").fill(userPass);
      const mfaReq2Promise = opPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/operator-session"),
      );
      await opPage.locator('button[type="submit"]').click();
      const mfaReq2 = await mfaReq2Promise;
      expect(mfaReq2.status()).toBe(401);
      const mfaReq2Url = mfaReq2.url();

      await opPage.getByTestId("login-mfa-method-toggle").click();
      await expect(opPage.getByTestId("login-recovery-input")).toBeFocused();
      await opPage.getByTestId("login-recovery-input").fill(initialCodes[0]!);
      const replayPromise = opPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/operator-session"),
      );
      await opPage.locator('button[type="submit"]').click();
      const replayResp = await replayPromise;
      expect(replayResp.status()).toBe(401);
      expect((await replayResp.json()) as { error?: string }).toMatchObject({
        error: "invalid_mfa_code",
      });
      const replayUrl = replayResp.url();
      await expect(
        opPage.getByText(/Invalid or already-used recovery code/i),
      ).toBeVisible({ timeout: 10_000 });

      // Sign in with unused recovery code #2.
      await opPage.getByTestId("login-recovery-input").fill(initialCodes[1]!);
      await opPage.locator('button[type="submit"]').click();
      await expect(opPage).toHaveURL(/\/overview/, { timeout: 20_000 });

      // Visit /settings -> remaining is 6 / 8 -> regenerate with password + live TOTP (step + 1).
      await opPage.goto("/settings");
      await expect(
        opPage.getByTestId("mfa-recovery-codes-remaining-badge"),
      ).toHaveText("Recovery codes: 6 / 8 remaining", { timeout: 15_000 });

      await opPage.getByTestId("mfa-regenerate-recovery-button").click();
      const regenDialog = opPage.getByTestId("mfa-regenerate-dialog");
      await expect(regenDialog).toBeVisible();
      await expect(
        regenDialog.getByTestId("mfa-regenerate-password-input"),
      ).toBeFocused();

      const regenStep = Math.max(
        Math.floor(Date.now() / 1000 / 30),
        baseStep + 1,
      );
      const regenTotp = generateTotpForStep(secret, regenStep);
      await regenDialog
        .getByTestId("mfa-regenerate-password-input")
        .fill(userPass);
      await regenDialog
        .getByTestId("mfa-regenerate-code-input")
        .fill(regenTotp);

      const regenRespPromise = opPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/me/mfa/totp/recovery-codes/regenerate"),
      );
      await regenDialog.getByTestId("mfa-regenerate-confirm").click();
      const regenResp = await regenRespPromise;
      expect(regenResp.status()).toBe(200);

      const freshRevealDialog = opPage.getByTestId("mfa-recovery-codes-dialog");
      await expect(freshRevealDialog).toBeVisible({ timeout: 15_000 });
      const freshCodeItems = freshRevealDialog.locator(
        '[data-testid="mfa-recovery-codes-list"] li',
      );
      await expect(freshCodeItems).toHaveCount(8);
      const freshCodes = (await freshCodeItems.allInnerTexts()).map((s) =>
        s.trim(),
      );
      expect(freshCodes).not.toEqual(initialCodes);
      for (const code of freshCodes) {
        expect(code).toMatch(RECOVERY_CODE_RE);
      }

      await freshRevealDialog.getByTestId("mfa-recovery-codes-ack").check();
      await freshRevealDialog.getByTestId("mfa-recovery-codes-done").click();
      await expect(freshRevealDialog).toBeHidden({ timeout: 10_000 });

      await expect(
        opPage.getByTestId("mfa-recovery-codes-remaining-badge"),
      ).toHaveText("Recovery codes: 8 / 8 remaining");

      // Consume the three intentional 401 responses before assertClean.
      opNetwork = takeExpectedNetworkError(opNetwork, {
        method: "POST",
        url: mfaReq1Url,
        status: 401,
      });
      opConsole = takeExpectedConsoleStatusError(opConsole, 401);
      opNetwork = takeExpectedNetworkError(opNetwork, {
        method: "POST",
        url: mfaReq2Url,
        status: 401,
      });
      opConsole = takeExpectedConsoleStatusError(opConsole, 401);
      opNetwork = takeExpectedNetworkError(opNetwork, {
        method: "POST",
        url: replayUrl,
        status: 401,
      });
      opConsole = takeExpectedConsoleStatusError(opConsole, 401);

      assertClean(opConsole, opNetwork);
    } finally {
      await operatorContext.close();
    }

    // 3. Admin disables temporary user cleanly.
    await page.goto("/settings/users");
    await page.getByLabel("Search members").fill(userEmail);
    const userRow = page.locator("tr", { hasText: userEmail });
    await expect(userRow).toBeVisible({ timeout: 15_000 });
    await userRow.getByRole("button", { name: "Edit" }).click();
    const editDialog = page.getByRole("dialog");
    await expect(editDialog).toBeVisible();
    await expect(
      editDialog.getByLabel("Display name", { exact: true }),
    ).toBeFocused();
    await editDialog
      .getByLabel("Status", { exact: true })
      .selectOption("disabled");
    await editDialog.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByText(`Updated operator account ${userEmail}.`),
    ).toBeVisible({ timeout: 15_000 });

    assertClean(consoleMessages, networkErrors);
  });

  test("Cmd/Ctrl+K jumps to a MySQL query target, profiles numeric column, and renders collapsible JSON tree", async ({
    page,
  }) => {
    await checkBackendHealth();
    const token = await getAuthToken();
    await resetAdminWorkspace(token);

    // Probe a ready MySQL query target so the test knows which target to select.
    const targetsRes = await fetch(`${PROBE_API_BASE}/query-targets`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    expect(targetsRes.ok).toBe(true);
    const targetsBody = (await targetsRes.json()) as {
      items?: Array<{
        resourceId: number;
        displayName?: string;
        availableActions?: { run?: boolean };
        connectionContext?: { engine?: string };
      }>;
    };
    const mysqlTarget = (targetsBody.items ?? []).find(
      (item) =>
        item.availableActions?.run === true &&
        item.displayName &&
        item.connectionContext?.engine?.toLowerCase() === "mysql",
    );
    if (!mysqlTarget?.displayName) {
      throw new Error(
        "E2E fixture setup error: no ready MySQL query target found for M16 workbench verification.",
      );
    }

    await ensureResultContractFixture(token, mysqlTarget.resourceId);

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

    await loginViaUI(page, "admin");
    await expect(page).toHaveURL(/\/overview/);

    // 1. Open Command Palette with Cmd/Ctrl+K, confirm Query targets group, and jump directly to /query?targetId=...
    await page.keyboard.press(
      process.platform === "darwin" ? "Meta+k" : "Control+k",
    );
    const paletteDialog = page.getByRole("dialog", {
      name: "Open command palette",
    });
    await expect(paletteDialog).toBeVisible({ timeout: 15_000 });
    await expect(
      paletteDialog.getByText("Query targets", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });

    const targetOption = paletteDialog.locator("[cmdk-item]", {
      hasText: mysqlTarget.displayName,
    });
    await expect(targetOption.first()).toBeVisible({ timeout: 15_000 });
    await targetOption.first().click();

    await expect(page).toHaveURL(
      new RegExp(`/query\\?.*targetId=${mysqlTarget.resourceId}`),
      { timeout: 15_000 },
    );
    const runButton = page.getByRole("button", { name: /^Run$/i });
    await expect(runButton).toBeEnabled({ timeout: 15_000 });

    // 2. Execute governed MySQL SELECT returning numeric `id` (11, 13) + JSON string `pad`.
    const sql =
      "SELECT id, pad FROM query_e2e_aux.t13_cells WHERE id IN (11, 13) ORDER BY id";
    await clearAndType(page, sql);

    const execPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res
          .url()
          .endsWith(`/api/proxy/query-targets/${mysqlTarget.resourceId}/execute`) &&
        res.ok(),
      { timeout: 15_000 },
    );
    await runButton.click();
    await execPromise;

    const grid = page.getByRole("grid");
    await expect(grid).toBeVisible({ timeout: 15_000 });

    // 3. Open 1-click Column profile popover on `id` and verify min/max/avg/sum/distinct.
    const idHeader = grid.locator("thead th").first();
    await idHeader.click();
    await grid.getByTestId("column-profile-header-0").click();

    const profilePopover = page.getByTestId("column-profile-popover");
    await expect(profilePopover).toBeVisible({ timeout: 10_000 });
    await expect(
      profilePopover.getByTestId("column-profile-distinct"),
    ).toContainText("2");
    await expect(profilePopover.getByTestId("column-profile-min")).toContainText(
      "11",
    );
    await expect(profilePopover.getByTestId("column-profile-max")).toContainText(
      "13",
    );
    await expect(profilePopover.getByTestId("column-profile-avg")).toContainText(
      "12",
    );
    await expect(profilePopover.getByTestId("column-profile-sum")).toContainText(
      "24",
    );

    await page.keyboard.press("Escape");
    await expect(profilePopover).toBeHidden({ timeout: 5_000 });

    // 4. Select JSON cell -> open View value -> switch to Tree mode -> verify expanded nodes + collapse/expand.
    const jsonCell = grid.locator("tbody tr").first().locator("td").nth(1);
    await jsonCell.click();

    await page.getByRole("button", { name: "View value" }).click();
    const viewerDialog = page.getByRole("dialog", { name: "View value" });
    await expect(viewerDialog).toBeVisible({ timeout: 10_000 });

    await viewerDialog.getByTestId("result-cell-mode-tree").click();
    const jsonTree = viewerDialog.getByTestId("result-cell-json-tree");
    await expect(jsonTree).toBeVisible({ timeout: 10_000 });
    await expect(jsonTree.getByTestId("json-tree-node-$.orderNo")).toContainText(
      "orderNo",
    );
    await expect(jsonTree.getByTestId("json-tree-node-$.status")).toContainText(
      "open",
    );

    await viewerDialog.getByTestId("json-tree-collapse-all").click();
    await expect(jsonTree.getByTestId("json-tree-node-$.status")).toHaveCount(0);
    await viewerDialog.getByTestId("json-tree-expand-all").click();
    await expect(jsonTree.getByTestId("json-tree-node-$.status")).toContainText(
      "open",
    );

    await page.keyboard.press("Escape");
    await expect(viewerDialog).toBeHidden({ timeout: 5_000 });

    assertClean(consoleMessages, networkErrors);
  });
});
