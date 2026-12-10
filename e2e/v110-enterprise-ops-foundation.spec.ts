import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import {
  apiFetch,
  archiveTestResource,
  createTestResource,
  defaultResourceInput,
  getAuthToken,
  testResourceName,
} from "./api.helpers";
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

const PROBE_API_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ?? "http://localhost:3100";

test.describe("v1.1.0 Enterprise Ops Governance foundation", () => {
  test("admin manages teams & scopes, validates MFA security policy anti-lockout, configures DB workbook engine, and creates a redacted WeCom webhook", async ({
    page,
  }) => {
    await checkBackendHealth();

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

    const adminToken = await getAuthToken("admin");
    const suffix = randomUUID().replaceAll("-", "").slice(0, 8);
    const teamSlug = `e2e-ops-${suffix}`;
    const teamName = `E2E Ops Team ${suffix}`;
    const wecomName = `E2E WeCom Bot ${suffix}`;
    const wecomSecretToken = `e2e-wecom-secret-${suffix}abcd`;

    let createdTeamId: number | null = null;
    let createdRedisResourceId: number | null = null;
    let createdWorkbookConfigResourceId: number | null = null;
    let createdWebhookId: number | null = null;

    try {
      await loginViaUI(page, "admin");

      // 1. Teams & Scoped RBAC: create team, add member, bind scope rule, verify GET /teams
      await page.goto("/settings/teams");
      await expect(
        page.getByRole("heading", { name: "Teams & scoped RBAC", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.getByTestId("teams-create-button").click();
      const teamDialog = page.getByTestId("team-form-dialog");
      await expect(teamDialog).toBeVisible();
      await teamDialog.getByTestId("team-slug-input").fill(teamSlug);
      await teamDialog.getByTestId("team-name-input").fill(teamName);
      await teamDialog
        .getByTestId("team-description-input")
        .fill("Automated v1.1.0 E2E governance team");
      await teamDialog.getByTestId("team-form-submit").click();
      await expect(teamDialog).toBeHidden({ timeout: 15_000 });

      const teamRow = page.getByTestId(`admin-team-row-${teamSlug}`);
      await expect(teamRow).toBeVisible({ timeout: 15_000 });
      await expect(teamRow).toContainText(teamName);

      // Verify GET /teams directory reflects the newly created active team
      const publicTeams = await apiFetch<{
        items: Array<{ id: number; slug: string; name: string }>;
      }>("/teams", { token: adminToken });
      const createdTeam = publicTeams.items.find((t) => t.slug === teamSlug);
      expect(createdTeam).toBeDefined();
      createdTeamId = createdTeam!.id;

      // Add a manual member to the team
      await teamRow.getByTestId(`team-members-btn-${teamSlug}`).click();
      const membersDialog = page.getByTestId("team-members-dialog");
      await expect(membersDialog).toBeVisible();
      const userOptions = membersDialog.locator(
        '[data-testid="team-member-user-select"] option',
      );
      const optionCount = await userOptions.count();
      expect(optionCount).toBeGreaterThan(1);
      const firstUserValue = await userOptions.nth(1).getAttribute("value");
      expect(firstUserValue).toBeTruthy();
      await membersDialog
        .getByTestId("team-member-user-select")
        .selectOption(firstUserValue!);
      await membersDialog.getByTestId("team-member-add-submit").click();
      await expect(
        membersDialog.getByTestId(`team-member-source-${firstUserValue}`),
      ).toHaveText("Manual", { timeout: 15_000 });
      await page.keyboard.press("Escape");
      await expect(membersDialog).toBeHidden({ timeout: 10_000 });

      // Configure a (environment, owner) scope rule on the team
      await teamRow.getByTestId(`team-scopes-btn-${teamSlug}`).click();
      const scopesDialog = page.getByTestId("team-scopes-dialog");
      await expect(scopesDialog).toBeVisible();
      await scopesDialog.getByTestId("team-scope-add-rule").click();
      const envOptions = scopesDialog.locator(
        '[data-testid="team-scope-env-0"] option',
      );
      const envValue = await envOptions.nth(1).getAttribute("value");
      expect(envValue).toBeTruthy();
      await scopesDialog.getByTestId("team-scope-env-0").selectOption(envValue!);
      await scopesDialog.getByTestId("team-scopes-save").click();
      await expect(scopesDialog).toBeHidden({ timeout: 15_000 });
      await expect(
        teamRow.getByTestId(`team-scope-chip-${teamSlug}-0`),
      ).toBeVisible({ timeout: 15_000 });

      // 2. Admin Security Policy anti-lockout guard (409 actor_mfa_enrollment_required)
      await page.goto("/settings/security");
      await expect(
        page.getByRole("heading", { name: "Security & MFA policy", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByTestId("security-policy-local-scope-badge"),
      ).toBeVisible();

      const adminMfaStatus = await apiFetch<{ enabled: boolean }>("/me/mfa/totp", {
        token: adminToken,
      });
      if (!adminMfaStatus.enabled) {
        const policyPutPromise = page.waitForResponse(
          (res) =>
            res.request().method() === "PUT" &&
            res.url().endsWith("/api/proxy/admin/security-policy"),
        );
        await page.getByTestId("policy-require-mfa-admins").check();
        await page.getByTestId("security-policy-save-button").click();
        const policyPutRes = await policyPutPromise;
        expect(policyPutRes.status()).toBe(409);
        const body = (await policyPutRes.json()) as { error?: string };
        expect(body.error).toBe("actor_mfa_enrollment_required");

        await expect(
          page.getByTestId("security-policy-actor-mfa-required"),
        ).toBeVisible();
        await expect(
          page.getByTestId("security-policy-enroll-now-cta"),
        ).toBeVisible();

        networkErrors = takeExpectedNetworkError(networkErrors, {
          method: "PUT",
          url: policyPutRes.url(),
          status: 409,
        });
        consoleMessages = takeExpectedConsoleStatusError(consoleMessages, 409);
      }

      // 3. DB-managed multi-engine workbook config (Redis database_instance CI)
      const redisName = testResourceName("v110-redis");
      const redisRes = await createTestResource(
        adminToken,
        defaultResourceInput({
          resourceType: "database_instance",
          resourceSubtype: "redis",
          name: redisName,
          displayName: `E2E Redis ${suffix}`,
          profile: {
            engine: "redis",
            host: `${redisName}.internal`,
            port: 6379,
          },
        }),
      );
      createdRedisResourceId = redisRes.id;

      await page.goto("/settings/workbook-engines");
      await expect(
        page.getByRole("heading", { name: "Workbook engine targets", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.getByTestId("workbook-engine-add-button").click();
      const wbDialog = page.getByTestId("workbook-engine-form-dialog");
      await expect(wbDialog).toBeVisible();
      await wbDialog
        .getByTestId("workbook-engine-resource-select")
        .selectOption(String(redisRes.id));
      await expect(
        wbDialog.getByTestId("workbook-engine-type-select"),
      ).toHaveValue("redis");
      await wbDialog.getByTestId("workbook-engine-insert-template").click();
      await wbDialog
        .getByTestId("workbook-engine-credential-ref-input")
        .fill(`E2E_REDIS_${suffix.toUpperCase()}`);
      await wbDialog.getByTestId("workbook-engine-save-submit").click();
      await expect(wbDialog).toBeHidden({ timeout: 15_000 });
      createdWorkbookConfigResourceId = redisRes.id;

      const wbRow = page.getByTestId(`workbook-engine-config-row-${redisRes.id}`);
      await expect(wbRow).toBeVisible({ timeout: 15_000 });
      await expect(
        wbRow.getByTestId(`workbook-engine-secret-source-${redisRes.id}`),
      ).toBeVisible();
      await expect(
        wbRow.getByTestId(`workbook-engine-enabled-badge-${redisRes.id}`),
      ).toHaveText("Enabled");

      // Toggle disabled kill-switch override and verify state updates
      await wbRow.getByTestId(`workbook-engine-toggle-${redisRes.id}`).click();
      await expect(
        wbRow.getByTestId(`workbook-engine-enabled-badge-${redisRes.id}`),
      ).toHaveText("Disabled", { timeout: 15_000 });

      // 4. WeCom webhook creation with encrypted & redacted URL verification
      await page.goto("/settings/webhooks");
      await expect(
        page.getByRole("heading", { name: "Governance webhooks", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.getByRole("button", { name: "Add webhook" }).click();
      const hookDialog = page.getByRole("dialog");
      await expect(hookDialog).toBeVisible();
      await hookDialog.getByLabel("Name").fill(wecomName);
      await hookDialog.getByLabel("Payload format").selectOption("wecom");
      await expect(
        hookDialog.getByTestId("webhook-wecom-url-hint"),
      ).toBeVisible();
      await hookDialog
        .getByLabel("Destination URL")
        .fill(
          `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${wecomSecretToken}`,
        );
      await hookDialog
        .getByLabel("Signing secret (HMAC-SHA256)")
        .fill(`whsec_wecom_e2e_${suffix}_123456`);
      await hookDialog.getByText("Security policy updated").click();
      await hookDialog.getByText("Team membership changed").click();
      await hookDialog.getByText("Workbook engine config updated").click();
      await hookDialog.getByRole("button", { name: "Save webhook" }).click();
      await expect(hookDialog).toBeHidden({ timeout: 15_000 });

      await expect(
        page.getByText(wecomName, { exact: true }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("key=****abcd")).toBeVisible();
      await expect(page.getByText(wecomSecretToken)).toHaveCount(0);

      // Capture webhook ID via API so cleanup is deterministic
      const hooks = await apiFetch<{
        items: Array<{ id: number; name: string; url: string; payloadFormat: string }>;
      }>("/admin/webhooks", { token: adminToken });
      const createdHook = hooks.items.find((h) => h.name === wecomName);
      expect(createdHook).toBeDefined();
      expect(createdHook!.payloadFormat).toBe("wecom");
      expect(createdHook!.url).not.toContain(wecomSecretToken);
      expect(createdHook!.url).toContain("key=****abcd");
      createdWebhookId = createdHook!.id;

      assertClean(consoleMessages, networkErrors);
    } finally {
      // Deterministic cleanup — leave backend state completely isolated
      if (createdWebhookId !== null) {
        await apiFetch(`/admin/webhooks/${createdWebhookId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
      if (createdWorkbookConfigResourceId !== null) {
        await apiFetch(
          `/admin/workbook-engines/${createdWorkbookConfigResourceId}`,
          {
            method: "DELETE",
            token: adminToken,
          },
        ).catch(() => {});
      }
      if (createdRedisResourceId !== null) {
        await archiveTestResource(
          adminToken,
          createdRedisResourceId,
          "v1.1.0 e2e cleanup",
        ).catch(() => {});
      }
      if (createdTeamId !== null) {
        await apiFetch(`/admin/teams/${createdTeamId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
      // Always ensure global MFA security policy stays reset to defaults (all false)
      await fetch(`${PROBE_API_BASE}/admin/security-policy`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          requireMfaForAdmins: false,
          requireMfaForProductionAccess: false,
          requireMfaForAllUsers: false,
        }),
      }).catch(() => {});
    }
  });
});
