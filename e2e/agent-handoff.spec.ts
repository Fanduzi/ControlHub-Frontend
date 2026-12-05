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

function sortedStrings(values: readonly string[]): string[] {
  return [...values].sort();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function runAllCleanups(
  steps: ReadonlyArray<{ label: string; run: () => Promise<void> }>,
  primaryError: unknown,
): Promise<void> {
  const cleanupErrors: string[] = [];
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      cleanupErrors.push(`${step.label}: ${detail}`);
    }
  }
  if (cleanupErrors.length > 0) {
    const summary = `Teardown failed:\n- ${cleanupErrors.join("\n- ")}`;
    if (primaryError === undefined) {
      throw new Error(summary);
    }
    console.error(summary);
  }
}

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

    let issuedCredentialId = 0;
    let credentialRevoked = false;
    let adminToken: string | null = null;
    let primaryError: unknown;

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
      // Record the credential ID immediately so teardown revokes it if any later assertion fails.
      issuedCredentialId = issuedBody.credential.id;
      expect(issuedCredentialId).toBeGreaterThan(0);

      // Consume the plaintext secret only in memory; never pass it into assertions that print values.
      const shownSecret = await personal.getByRole("alert").locator("code").textContent();
      expect(
        typeof shownSecret === "string" &&
          shownSecret.length > 0 &&
          shownSecret === issuedBody.secret,
        "One-time alert must display the issued plaintext secret",
      ).toBe(true);
      expect(sortedStrings(issuedBody.credential.scopes)).toEqual(
        sortedStrings(EXPECTED_ALL_PERSONAL_SCOPES),
      );
      await personal.getByRole("button", { name: "Dismiss secret" }).click();

      // Reload and confirm all 5 scopes persist in the personal token lifecycle list.
      await editorPage.reload();
      await expect(personal).toBeVisible();
      const editorRow = personal
        .locator("li")
        .filter({ has: editorPage.getByText(tokenName, { exact: true }) })
        .filter({ has: editorPage.getByText(`#${issuedCredentialId}`, { exact: true }) });
      await expect(editorRow).toHaveCount(1);
      const editorScopes = editorRow.locator('[aria-label="Allowed scopes"]');
      await expect(editorScopes).toBeVisible();
      for (const scope of EXPECTED_ALL_PERSONAL_SCOPES) {
        await expect(editorScopes.getByText(scope, { exact: true })).toBeVisible();
      }

      // Expand MCP setup guide and verify Codex TOML uses env_vars without embedding plaintext secrets.
      // Clear clipboard first and poll a secret-safe status so transient 2s button feedback cannot flake
      // and failures never dump clipboard text.
      await editorPage.getByTestId("mcp-setup-guide-toggle").click();
      const copyCodexButton = editorPage.getByTestId("mcp-setup-guide-copy-codex");
      await expect(copyCodexButton).toBeVisible();
      await editorPage.evaluate(() => navigator.clipboard.writeText(""));
      await copyCodexButton.click();

      await expect
        .poll(
          async () => {
            const text = await editorPage.evaluate(() => navigator.clipboard.readText());
            if (!text) return "empty";
            if (text.includes(issuedBody.secret)) return "secret-leaked";
            const hasHeader = text.includes("[mcp_servers.controlhub]");
            const hasCommand = text.includes('command = "controlhub-mcp"');
            const hasEnvVars = text.includes(
              'env_vars = ["CONTROLHUB_MCP_URL", "CONTROLHUB_PERSONAL_TOKEN"]',
            );
            return hasHeader && hasCommand && hasEnvVars ? "valid" : "unexpected-content";
          },
          {
            timeout: 10_000,
            message:
              "Codex TOML clipboard snippet must contain controlhub-mcp env_vars and never include the plaintext secret",
          },
        )
        .toBe("valid");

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

      const exactNameRe = new RegExp(`^${escapeRegExp(tokenName)}$`);
      const credentialLabel = `Credential #${issuedCredentialId}`;
      const adminRow = adminPage
        .locator("tbody tr")
        .filter({ has: adminPage.locator('th[scope="row"]', { hasText: exactNameRe }) })
        .filter({ has: adminPage.getByText(credentialLabel, { exact: true }) });
      await expect(adminRow).toHaveCount(1);
      for (const scope of EXPECTED_ALL_PERSONAL_SCOPES) {
        await expect(adminRow.getByText(scope, { exact: true })).toBeVisible();
      }
      await expect(adminRow.getByRole("button", { name: "Rotate" })).toHaveCount(0);

      // Backend contract: admin Rotate on a personal credential must be forbidden (403).
      adminToken = await getAuthToken("admin");
      const rotateRes = await fetch(
        `${PROXY_BASE}/admin/machine-credentials/${issuedCredentialId}/rotate`,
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
            .endsWith(`/admin/machine-credentials/${issuedCredentialId}/revoke`),
      );
      adminPage.once("dialog", (dialog) => dialog.accept());
      await adminRow.getByRole("button", { name: "Revoke" }).click();
      expect((await revokePromise).status()).toBe(204);
      credentialRevoked = true;

      await adminPage.reload();
      const revokedRow = adminPage
        .locator("tbody tr")
        .filter({ has: adminPage.locator('th[scope="row"]', { hasText: exactNameRe }) })
        .filter({ has: adminPage.getByText(credentialLabel, { exact: true }) });
      await expect(revokedRow).toHaveCount(1);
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
    } catch (error) {
      primaryError = error;
      throw error;
    } finally {
      const cleanupSteps: Array<{ label: string; run: () => Promise<void> }> = [
        { label: "close editor context", run: () => editorContext.close() },
        { label: "close admin context", run: () => adminContext.close() },
      ];
      if (issuedCredentialId > 0 && !credentialRevoked) {
        cleanupSteps.push({
          label: `revoke fallback personal credential #${issuedCredentialId}`,
          run: async () => {
            const token = adminToken ?? (await getAuthToken("admin"));
            const res = await fetch(
              `${PROXY_BASE}/admin/machine-credentials/${issuedCredentialId}/revoke`,
              {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
                redirect: "error",
              },
            );
            if (res.status !== 204 && res.status !== 404) {
              throw new Error(`unexpected HTTP ${res.status}`);
            }
          },
        });
      }
      await runAllCleanups(cleanupSteps, primaryError);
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
    const sentinelDisplayName = `SecretFree ${rootName}`;

    let rootResourceId = 0;
    let leafResourceId = 0;
    let relationId = 0;
    let primaryError: unknown;

    const context = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
      permissions: ["clipboard-read", "clipboard-write"],
    });

    try {
      const root = await createTestResource(
        adminToken,
        defaultResourceInput({ name: rootName, displayName: sentinelDisplayName }),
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

      const topologySurface = page.locator(
        '[data-resource-topology-surface="prominent"]',
      );
      await expect(topologySurface).toHaveCount(1);
      await expect(topologySurface.getByTestId("topology-graph")).toBeVisible({
        timeout: 15_000,
      });

      const copyButton = topologySurface.getByTestId("topology-copy-agent-context");
      await expect(copyButton).toBeVisible();
      await expect(copyButton).toBeEnabled();

      await page.evaluate(() => navigator.clipboard.writeText(""));
      await copyButton.click();

      // Poll clipboard directly and parse without exposing raw clipboard payloads on failure.
      let parsedSummary: {
        schema: string;
        kind: string;
        path: string;
        rootResourceId: number | null;
        hasTraverseTool: boolean;
        hasProfileTool: boolean;
        leakedDisplayName: boolean;
      } | null = null;

      await expect
        .poll(
          async () => {
            const copiedText = await page.evaluate(() => navigator.clipboard.readText());
            if (!copiedText) return "empty";
            const jsonMatch = copiedText.match(/```json\n([\s\S]*?)\n```/);
            if (!jsonMatch) return "missing-json-fence";
            let envelope: {
              schema?: unknown;
              kind?: unknown;
              path?: unknown;
              subject?: { rootResourceId?: unknown };
              recommendedMcpTools?: unknown;
            };
            try {
              envelope = JSON.parse(jsonMatch[1]!) as typeof envelope;
            } catch {
              return "invalid-json";
            }
            const tools = Array.isArray(envelope.recommendedMcpTools)
              ? envelope.recommendedMcpTools
              : [];
            parsedSummary = {
              schema: typeof envelope.schema === "string" ? envelope.schema : "",
              kind: typeof envelope.kind === "string" ? envelope.kind : "",
              path: typeof envelope.path === "string" ? envelope.path : "",
              rootResourceId:
                typeof envelope.subject?.rootResourceId === "number"
                  ? envelope.subject.rootResourceId
                  : null,
              hasTraverseTool: tools.includes("traverse_topology"),
              hasProfileTool: tools.includes("get_resource_profile"),
              leakedDisplayName: copiedText.includes(sentinelDisplayName),
            };
            return "parsed";
          },
          {
            timeout: 10_000,
            message: "Topology clipboard copy must write a valid fenced JSON context pack",
          },
        )
        .toBe("parsed");

      expect(parsedSummary).toEqual({
        schema: "controlhub.agent-context/v1",
        kind: "topology",
        path: `/resources/${rootResourceId}`,
        rootResourceId,
        hasTraverseTool: true,
        hasProfileTool: true,
        leakedDisplayName: false,
      });

      assertClean(consoleMessages, networkErrors);
    } catch (error) {
      primaryError = error;
      throw error;
    } finally {
      const cleanupSteps: Array<{ label: string; run: () => Promise<void> }> = [
        { label: "close browser context", run: () => context.close() },
      ];
      if (relationId) {
        cleanupSteps.push({
          label: `delete relation #${relationId}`,
          run: () => deleteTestRelation(adminToken, relationId),
        });
      }
      if (rootResourceId) {
        cleanupSteps.push({
          label: `archive root resource #${rootResourceId}`,
          run: async () => {
            await archiveTestResource(adminToken, rootResourceId);
          },
        });
      }
      if (leafResourceId) {
        cleanupSteps.push({
          label: `archive leaf resource #${leafResourceId}`,
          run: async () => {
            await archiveTestResource(adminToken, leafResourceId);
          },
        });
      }
      await runAllCleanups(cleanupSteps, primaryError);
    }
  });
});
