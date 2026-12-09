import { expect, test } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

test.describe("v0.8.0 Managed credential vault, viewer RBAC, and webhook delivery replay", () => {
  test("admin manages encrypted vault secrets, enforces viewer read-only boundaries, and replays Slack/Feishu webhook deliveries", async ({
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

    const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
    const upperSuffix = suffix.toUpperCase();

    // 1. Admin signs in and verifies Managed Vault Secret lifecycle on /settings/query-credentials.
    await loginViaUI(page, "admin");
    await page.goto("/settings/query-credentials");
    await expect(
      page.getByRole("heading", {
        name: "Query credential administration",
        level: 1,
      }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByTestId("managed-vault-secrets-section"),
    ).toBeVisible({ timeout: 15_000 });

    const vaultRef = `E2E_VAULT_${upperSuffix}`;
    const initialSecretPass = `InitVaultSecret_${suffix}`;
    const rotatedSecretPass = `RotVaultSecret_${suffix}`;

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
      .fill(`mysql://ro_e2e:${initialSecretPass}@127.0.0.1:3306/e2e_db`);

    const storeRespPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "PUT" &&
        res.url().endsWith(`/api/proxy/admin/query-credential-secrets/${vaultRef}`),
    );
    await storeDialog.getByRole("button", { name: "Store secret" }).click();
    const storeResp = await storeRespPromise;
    expect(storeResp.status()).toBe(200);
    const storeBodyText = await storeResp.text();
    expect(storeBodyText).not.toContain(initialSecretPass);
    expect(storeBodyText).not.toContain("mysql://");

    await expect(
      page.getByText(`Stored managed vault secret for "${vaultRef}".`),
    ).toBeVisible({ timeout: 15_000 });
    const vaultRow = page.getByTestId(`vault-secret-row-${vaultRef}`);
    await expect(vaultRow).toBeVisible({ timeout: 15_000 });
    await expect(vaultRow.getByText("Managed Vault", { exact: true })).toBeVisible();
    await expect(vaultRow).not.toContainText(initialSecretPass);

    // Rotate the managed secret and verify write-only guarantee.
    await vaultRow.getByRole("button", { name: "Rotate" }).click();
    const rotateDialog = page.getByRole("dialog");
    await expect(rotateDialog).toBeVisible();
    await expect(
      rotateDialog.getByLabel("Write-only DSN", { exact: true }),
    ).toBeFocused();
    await rotateDialog
      .getByLabel("Write-only DSN", { exact: true })
      .fill(`mysql://ro_e2e:${rotatedSecretPass}@127.0.0.1:3306/e2e_db`);

    const rotateRespPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "PUT" &&
        res.url().endsWith(`/api/proxy/admin/query-credential-secrets/${vaultRef}`),
    );
    await rotateDialog.getByRole("button", { name: "Rotate secret" }).click();
    const rotateResp = await rotateRespPromise;
    expect(rotateResp.status()).toBe(200);
    const rotateBodyText = await rotateResp.text();
    expect(rotateBodyText).not.toContain(rotatedSecretPass);
    await expect(
      page.getByText(
        `Rotated managed vault secret for "${vaultRef}". Cached connection pools were evicted.`,
      ),
    ).toBeVisible({ timeout: 15_000 });

    // Delete the managed secret cleanly.
    await vaultRow.getByRole("button", { name: "Delete" }).click();
    const deleteSecretDialog = page.getByRole("alertdialog");
    await expect(deleteSecretDialog).toBeVisible();
    await deleteSecretDialog
      .getByRole("button", { name: "Delete secret" })
      .click();
    await expect(
      page.getByText(`Deleted managed vault secret for "${vaultRef}".`),
    ).toBeVisible({ timeout: 15_000 });
    await expect(vaultRow).toHaveCount(0);

    // 2. Admin creates a viewer user on /settings/users and verifies read-only UI + 403 boundaries.
    await page.goto("/settings/users");
    await expect(
      page.getByRole("heading", { name: "Team members", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });

    const viewerEmail = `v080-viewer-${suffix}@controlhub.invalid`;
    const viewerPass = `ViewerPass-${suffix}!`;

    await page.getByRole("button", { name: "Add member" }).click();
    const createUserDialog = page.getByRole("dialog");
    await expect(createUserDialog).toBeVisible();
    await expect(
      createUserDialog.getByLabel("Email", { exact: true }),
    ).toBeFocused();
    await createUserDialog
      .getByLabel("Email", { exact: true })
      .fill(viewerEmail);
    await createUserDialog
      .getByLabel("Display name", { exact: true })
      .fill(`E2E Viewer ${suffix}`);
    await createUserDialog
      .getByLabel("Role", { exact: true })
      .selectOption("viewer");
    await createUserDialog
      .getByLabel("Initial password", { exact: true })
      .fill(viewerPass);
    await createUserDialog
      .getByLabel("Confirm password", { exact: true })
      .fill(viewerPass);
    await createUserDialog
      .getByRole("button", { name: "Create member" })
      .click();

    await expect(
      page.getByText(`Created operator account ${viewerEmail}.`),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByLabel("Search members").fill(viewerEmail);
    const viewerRow = page.locator("tr", { hasText: viewerEmail });
    await expect(viewerRow).toBeVisible({ timeout: 15_000 });
    await expect(viewerRow.getByText("Viewer", { exact: true })).toBeVisible();

    const origin = new URL(page.url()).origin;
    const viewerContext = await page.context().browser()!.newContext({
      baseURL: origin,
    });
    const viewerPage = await viewerContext.newPage();
    const viewerConsole = collectConsoleMessages(viewerPage);
    const viewerNetwork = collectNetworkErrors(viewerPage);
    try {
      await viewerContext.addCookies([
        {
          name: "controlhub.locale",
          value: "en",
          domain: "localhost",
          path: "/",
        },
      ]);
      await loginViaUI(viewerPage, { email: viewerEmail, password: viewerPass });

      // /settings hides personal token management link and displays read-only notice.
      await viewerPage.goto("/settings");
      await expect(
        viewerPage.getByTestId("machine-principal-entry-viewer-readonly"),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        viewerPage.getByRole("link", { name: "Manage my AI query tokens" }),
      ).toHaveCount(0);

      // Direct visit to /settings/machine-principals hides create form with read-only notice.
      await viewerPage.goto("/settings/machine-principals");
      await expect(
        viewerPage.getByTestId("personal-tokens-viewer-readonly"),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        viewerPage.getByRole("button", { name: "Issue token" }),
      ).toHaveCount(0);

      // Server enforces 403 forbidden on personal machine token creation & inventory view writes.
      const tokenDenyRes = await viewerPage.request.post(
        `${origin}/api/proxy/me/machine-principals`,
        {
          headers: { Origin: origin },
          data: { name: `viewer-denied-${suffix}`, lifetimeDays: 7 },
        },
      );
      expect(tokenDenyRes.status()).toBe(403);
      expect((await tokenDenyRes.json()) as { error?: string }).toMatchObject({
        error: "forbidden",
      });

      const viewDenyRes = await viewerPage.request.post(
        `${origin}/api/proxy/inventory/views`,
        {
          headers: { Origin: origin },
          data: {
            name: `viewer-denied-view-${suffix}`,
            scope: "personal",
            state: {
              filters: {},
              sort: { field: "name", direction: "asc" },
              columns: ["displayName"],
            },
          },
        },
      );
      expect(viewDenyRes.status()).toBe(403);
      expect((await viewDenyRes.json()) as { error?: string }).toMatchObject({
        error: "forbidden",
      });

      // /resources shows read-only saved view notice and hides Save view button.
      await viewerPage.goto("/resources");
      await expect(
        viewerPage.getByTestId("saved-views-viewer-readonly"),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        viewerPage.getByRole("button", { name: "Save view" }),
      ).toHaveCount(0);

      // /query workbench loads read-only targets and hides saved-statement creation.
      const targetsRes = await viewerPage.request.get(
        `${origin}/api/proxy/query-targets`,
      );
      expect(targetsRes.status()).toBe(200);
      const targetsBody = (await targetsRes.json()) as {
        items?: Array<{
          resourceId: number;
          availableActions?: { run?: boolean };
        }>;
      };
      const readyTarget = (targetsBody.items ?? []).find(
        (item) => item.availableActions?.run === true,
      );
      if (readyTarget) {
        const savedDenyRes = await viewerPage.request.post(
          `${origin}/api/proxy/query-targets/${readyTarget.resourceId}/saved-statements`,
          {
            headers: { Origin: origin },
            data: {
              name: `viewer-denied-stmt-${suffix}`,
              statement: "SELECT 1",
              scope: "personal",
            },
          },
        );
        expect(savedDenyRes.status()).toBe(403);
        expect(
          (await savedDenyRes.json()) as { error?: string },
        ).toMatchObject({ error: "forbidden" });

        await viewerPage.goto(`/query?targetId=${readyTarget.resourceId}`);
        await expect(viewerPage).toHaveURL(/\/query/);
        await viewerPage.getByRole("tab", { name: /saved sheets/i }).click();
        await expect(
          viewerPage.getByTestId("saved-statements-viewer-readonly"),
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          viewerPage.locator('[aria-label*="Save current statement as personal"]'),
        ).toHaveCount(0);
      }

      assertClean(viewerConsole, viewerNetwork);
    } finally {
      await viewerContext.close();
    }

    // Disable temporary viewer account cleanly.
    await viewerRow.getByRole("button", { name: "Edit" }).click();
    const editViewerDialog = page.getByRole("dialog");
    await expect(editViewerDialog).toBeVisible();
    await expect(
      editViewerDialog.getByLabel("Display name", { exact: true }),
    ).toBeFocused();
    await editViewerDialog
      .getByLabel("Status", { exact: true })
      .selectOption("disabled");
    await editViewerDialog
      .getByRole("button", { name: "Save changes" })
      .click();
    await expect(
      page.getByText(`Updated operator account ${viewerEmail}.`),
    ).toBeVisible({ timeout: 15_000 });

    // 3. Admin creates a Slack webhook subscribed to credential.rotated, triggers Test Ping, opens Deliveries, and replays.
    await page.goto("/settings/webhooks");
    await expect(
      page.getByRole("heading", { name: "Governance webhooks", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });

    const hookName = `E2E Slack Hook ${suffix}`;
    await page.getByRole("button", { name: "Add webhook" }).click();
    const webhookDialog = page.getByRole("dialog");
    await expect(webhookDialog).toBeVisible();
    await expect(
      webhookDialog.getByLabel("Name", { exact: true }),
    ).toBeFocused();
    await webhookDialog.getByLabel("Name", { exact: true }).fill(hookName);
    await webhookDialog
      .getByLabel("Destination URL", { exact: true })
      .fill(`https://hooks.controlhub-e2e.invalid/slack/${suffix}`);
    await webhookDialog
      .getByLabel("Signing secret (HMAC-SHA256)", { exact: true })
      .fill(`whsec_v080_${suffix}_0123456789`);
    await webhookDialog
      .getByLabel("Payload format", { exact: true })
      .selectOption("slack");
    await webhookDialog
      .locator("label", { hasText: "credential.rotated" })
      .locator('input[type="checkbox"]')
      .check();

    const createHookPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().endsWith("/api/proxy/admin/webhooks"),
    );
    await webhookDialog.getByRole("button", { name: "Save webhook" }).click();
    const createHookResp = await createHookPromise;
    expect(createHookResp.status()).toBe(201);
    const createdHook = (await createHookResp.json()) as { id: number };

    await expect(
      page.getByText(`Created webhook "${hookName}".`),
    ).toBeVisible({ timeout: 15_000 });

    const hookRow = page
      .locator("div.flex.flex-col", { hasText: hookName })
      .first();
    await expect(
      page.getByTestId(`webhook-format-badge-${createdHook.id}`),
    ).toHaveText("Slack");
    await expect(hookRow.getByText("credential.rotated", { exact: true })).toBeVisible();

    // Trigger Test ping (persists a webhook.test delivery row even against .invalid NXDOMAIN).
    const testPingPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().endsWith(`/api/proxy/admin/webhooks/${createdHook.id}/test`),
    );
    await hookRow.getByRole("button", { name: "Test ping" }).click();
    const testPingResp = await testPingPromise;
    expect(testPingResp.status()).toBe(200);

    // Open Delivery History and verify the recorded delivery appears.
    const deliveriesPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "GET" &&
        res.url().includes(`/api/proxy/admin/webhooks/${createdHook.id}/deliveries`),
    );
    await hookRow.getByRole("button", { name: "Deliveries" }).click();
    const deliveriesResp = await deliveriesPromise;
    expect(deliveriesResp.status()).toBe(200);
    const deliveriesBody = (await deliveriesResp.json()) as {
      items: Array<{ id: number; eventType: string; payloadFormat: string }>;
    };
    expect(deliveriesBody.items.length).toBeGreaterThanOrEqual(1);
    const firstDelivery = deliveriesBody.items[0]!;
    expect(firstDelivery.payloadFormat).toBe("slack");

    const deliveriesPanel = page.getByTestId(
      `webhook-deliveries-panel-${createdHook.id}`,
    );
    await expect(deliveriesPanel).toBeVisible({ timeout: 15_000 });
    const deliveryRow = deliveriesPanel.getByTestId(
      `webhook-delivery-row-${firstDelivery.id}`,
    );
    await expect(deliveryRow).toBeVisible({ timeout: 15_000 });

    // Click Replay and verify a new persisted delivery with replayedFromId appears.
    const replayPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().endsWith(
          `/api/proxy/admin/webhooks/${createdHook.id}/deliveries/${firstDelivery.id}/replay`,
        ),
    );
    await deliveryRow.getByRole("button", { name: "Replay" }).click();
    const replayResp = await replayPromise;
    expect(replayResp.status()).toBe(200);
    const replayed = (await replayResp.json()) as {
      id: number;
      replayedFromId: number | null;
    };
    expect(replayed.replayedFromId).toBe(firstDelivery.id);

    await expect(
      deliveriesPanel.getByTestId(`delivery-replayed-from-${firstDelivery.id}`),
    ).toBeVisible({ timeout: 15_000 });

    // Delete temporary webhook cleanly.
    await hookRow.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete webhook" }).click();
    await expect(
      page.getByText(`Deleted webhook "${hookName}".`),
    ).toBeVisible({ timeout: 15_000 });

    assertClean(consoleMessages, networkErrors);
  });
});
