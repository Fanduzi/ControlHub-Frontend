import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import {
  archiveTestResource,
  createTestRelation,
  createTestResource,
  defaultResourceInput,
  deleteTestRelation,
  getAuthToken,
  testResourceName,
} from "./api.helpers";
import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

// Secret-bearing personal token flows must never persist traces, screenshots, or video.
test.use({ trace: "off", screenshot: "off", video: "off" });

const PROXY_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:8081";

const EXPECTED_FULL_COPILOT_SCOPES = [
  "governed-select",
  "inventory:read",
  "relations:read",
  "investigations:read",
] as const;

const EXPECTED_ALL_PERSONAL_SCOPES = [
  ...EXPECTED_FULL_COPILOT_SCOPES,
  "investigations:draft",
] as const;

test.describe("M13 scoped personal tokens & agent context handoff", () => {
  test("editor issues scoped personal token, views MCP guide, and admin cannot rotate but can revoke it", async ({
    browser,
    baseURL,
  }) => {
    const resolvedBaseURL = baseURL ?? "http://localhost:3100";
    const editorContext = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const adminContext = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
    });

    try {
      await editorContext.addCookies([
        { name: "controlhub.locale", value: "en", url: resolvedBaseURL },
      ]);
      await adminContext.addCookies([
        { name: "controlhub.locale", value: "en", url: resolvedBaseURL },
      ]);

      const editorPage = await editorContext.newPage();
      const editorConsole = collectConsoleMessages(editorPage);
      const editorNetwork = collectNetworkErrors(editorPage);

      await loginViaUI(editorPage, "editor");
      await editorPage.goto("/settings/machine-principals");
      const personal = editorPage.getByRole("region", { name: "My AI query tokens" });
      await expect(personal).toBeVisible();

      // Preset "Full read-only Copilot" selects the 4 read-only scopes and leaves
      // investigations:draft unchecked as an explicit opt-in.
      const fullCopilotButton = personal.getByRole("button", {
        name: "Full read-only Copilot",
        exact: true,
      });
      await fullCopilotButton.click();
      await expect(fullCopilotButton).toHaveAttribute("aria-pressed", "true");

      for (const scope of EXPECTED_FULL_COPILOT_SCOPES) {
        await expect(
          personal.getByRole("checkbox", { name: new RegExp(`^${scope}\\b`) }),
        ).toBeChecked();
      }
      const draftCheckbox = personal.getByRole("checkbox", {
        name: /^investigations:draft\b/,
      });
      await expect(draftCheckbox).not.toBeChecked();
      await draftCheckbox.check();
      await expect(draftCheckbox).toBeChecked();

      const tokenName = `copilot-e2e-${randomUUID().slice(0, 8)}`;
      await personal.getByLabel("Token name").fill(tokenName);
      await personal.getByLabel("Lifetime (days)").fill("30");

      const issuedPromise = editorPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/me/machine-principals"),
      );
      await personal.getByRole("button", { name: "Issue token" }).click();
      const issuedResponse = await issuedPromise;
      expect(issuedResponse.status()).toBe(201);

      const issuedBody = (await issuedResponse.json()) as {
        credential: { id: number; scopes: string[] };
        secret: string;
      };
      // Consume the plaintext secret only in memory; never log it.
      const shownSecret = await personal.getByRole("alert").locator("code").textContent();
      expect(
        typeof shownSecret === "string" &&
          shownSecret.length > 0 &&
          shownSecret === issuedBody.secret,
      ).toBe(true);
      expect(issuedBody.credential.scopes).toEqual([...EXPECTED_ALL_PERSONAL_SCOPES]);
      await personal.getByRole("button", { name: "Dismiss secret" }).click();

      // Reload and confirm all 5 scopes persist in the personal token lifecycle list.
      await editorPage.reload();
      await expect(personal).toBeVisible();
      const editorRow = personal
        .locator("li")
        .filter({ has: editorPage.getByText(tokenName, { exact: true }) });
      const editorScopes = editorRow.locator('[aria-label="Allowed scopes"]');
      await expect(editorScopes).toBeVisible();
      for (const scope of EXPECTED_ALL_PERSONAL_SCOPES) {
        await expect(editorScopes.getByText(scope, { exact: true })).toBeVisible();
      }

      // Expand MCP setup guide and verify Codex TOML uses env_vars without embedding plaintext secrets.
      await editorPage.getByTestId("mcp-setup-guide-toggle").click();
      const copyCodexButton = editorPage.getByTestId("mcp-setup-guide-copy-codex");
      await expect(copyCodexButton).toBeVisible();
      await copyCodexButton.click();
      await expect(
        copyCodexButton.locator('[data-slot="stable-pending-label"]'),
      ).toHaveAttribute("data-pending", "true");
      const codexSnippet = await editorPage.evaluate(() => navigator.clipboard.readText());
      expect(codexSnippet).toContain("[mcp_servers.controlhub]");
      expect(codexSnippet).toContain('command = "controlhub-mcp"');
      expect(codexSnippet).toContain(
        'env_vars = ["CONTROLHUB_MCP_URL", "CONTROLHUB_PERSONAL_TOKEN"]',
      );
      expect(codexSnippet.includes(issuedBody.secret)).toBe(false);

      // Verify the scoped personal token can actually read inventory through the live backend.
      const inventoryRes = await fetch(`${PROXY_BASE}/resources?pageSize=1`, {
        headers: { Authorization: `Bearer ${issuedBody.secret}` },
        redirect: "error",
      });
      expect(inventoryRes.status).toBe(200);

      // Verify admin sees the personal token with scopes, NO Rotate button, backend 403 on rotate,
      // and a working Revoke kill-switch.
      const adminPage = await adminContext.newPage();
      const adminConsole = collectConsoleMessages(adminPage);
      const adminNetwork = collectNetworkErrors(adminPage);

      await loginViaUI(adminPage, "admin");
      await adminPage.goto("/settings/machine-principals");
      await expect(
        adminPage.getByRole("heading", { name: "Issued principals" }),
      ).toBeVisible();

      const adminRow = adminPage
        .locator("tbody tr")
        .filter({ hasText: tokenName })
        .first();
      await expect(adminRow).toBeVisible();
      for (const scope of EXPECTED_ALL_PERSONAL_SCOPES) {
        await expect(adminRow.getByText(scope, { exact: true })).toBeVisible();
      }
      await expect(adminRow.getByRole("button", { name: "Rotate" })).toHaveCount(0);

      // Backend contract: admin Rotate on a personal credential must be forbidden (403).
      const adminToken = await getAuthToken("admin");
      const rotateRes = await fetch(
        `${PROXY_BASE}/admin/machine-credentials/${issuedBody.credential.id}/rotate`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${adminToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            scopes: ["governed-select"],
            expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          }),
          redirect: "error",
        },
      );
      expect(rotateRes.status).toBe(403);
      expect((await rotateRes.json()) as { error?: string }).toMatchObject({
        error: "forbidden",
      });

      // Admin Revoke kill-switch works through the real UI.
      const revokePromise = adminPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res
            .url()
            .endsWith(`/admin/machine-credentials/${issuedBody.credential.id}/revoke`),
      );
      adminPage.once("dialog", (dialog) => dialog.accept());
      await adminRow.getByRole("button", { name: "Revoke" }).click();
      expect((await revokePromise).status()).toBe(204);

      await adminPage.reload();
      const revokedRow = adminPage
        .locator("tbody tr")
        .filter({ hasText: tokenName })
        .first();
      await expect(revokedRow.getByText("Revoked", { exact: true })).toBeVisible();
      await expect(revokedRow.getByRole("button", { name: "Revoke" })).toBeDisabled();

      // Revoked personal token immediately loses backend access.
      const afterRevokeRes = await fetch(`${PROXY_BASE}/resources?pageSize=1`, {
        headers: { Authorization: `Bearer ${issuedBody.secret}` },
        redirect: "error",
      });
      expect(afterRevokeRes.status).toBe(401);

      assertClean(editorConsole, editorNetwork);
      assertClean(adminConsole, adminNetwork);
    } finally {
      await editorContext.close();
      await adminContext.close();
    }
  });

  test("topology copy agent context writes a valid controlhub.agent-context/v1 pack", async ({
    browser,
    baseURL,
  }) => {
    const resolvedBaseURL = baseURL ?? "http://localhost:3100";
    const adminToken = await getAuthToken("admin");
    const rootName = testResourceName("agentctx-root");
    const leafName = testResourceName("agentctx-leaf");

    let rootResourceId = 0;
    let leafResourceId = 0;
    let relationId = 0;

    const context = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
      permissions: ["clipboard-read", "clipboard-write"],
    });

    try {
      const root = await createTestResource(
        adminToken,
        defaultResourceInput({ name: rootName, displayName: `SecretFree ${rootName}` }),
      );
      rootResourceId = root.id;
      const leaf = await createTestResource(
        adminToken,
        defaultResourceInput({ name: leafName }),
      );
      leafResourceId = leaf.id;
      const relation = await createTestRelation(adminToken, rootResourceId, {
        toResourceId: leafResourceId,
        relationType: "depends_on",
      });
      relationId = relation.id;

      await context.addCookies([
        { name: "controlhub.locale", value: "en", url: resolvedBaseURL },
      ]);
      const page = await context.newPage();
      const consoleMessages = collectConsoleMessages(page);
      const networkErrors = collectNetworkErrors(page);

      await loginViaUI(page, "editor");
      await page.goto(`/resources/${rootResourceId}`);
      await expect(page.getByTestId("topology-graph").first()).toBeVisible({
        timeout: 15_000,
      });

      const copyButton = page.getByTestId("topology-copy-agent-context").first();
      await expect(copyButton).toBeVisible();
      await expect(copyButton).toBeEnabled();
      await copyButton.click();
      await expect(copyButton).toHaveAttribute("data-copy-state", "copied");

      const copiedText = await page.evaluate(() => navigator.clipboard.readText());
      const jsonMatch = copiedText.match(/```json\n([\s\S]*?)\n```/);
      expect(jsonMatch).not.toBeNull();
      const envelope = JSON.parse(jsonMatch![1]!) as {
        schema: string;
        kind: string;
        path: string;
        subject: { rootResourceId: number; depth: number };
        recommendedMcpTools: string[];
      };

      expect(envelope.schema).toBe("controlhub.agent-context/v1");
      expect(envelope.kind).toBe("topology");
      expect(envelope.path).toBe(`/resources/${rootResourceId}`);
      expect(envelope.subject.rootResourceId).toBe(rootResourceId);
      expect(envelope.recommendedMcpTools).toContain("traverse_topology");
      expect(envelope.recommendedMcpTools).toContain("get_resource_profile");
      // Privacy guard: editable free-text displayName must not be embedded in the context pack.
      expect(copiedText).not.toContain(`SecretFree ${rootName}`);

      assertClean(consoleMessages, networkErrors);
    } finally {
      await context.close();
      if (relationId) {
        try {
          await deleteTestRelation(adminToken, relationId);
        } catch {
          // Best-effort cleanup
        }
      }
      if (rootResourceId) {
        await archiveTestResource(adminToken, rootResourceId);
      }
      if (leafResourceId) {
        await archiveTestResource(adminToken, leafResourceId);
      }
    }
  });
});
