import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import {
  apiFetch,
  createTestRelation,
  createTestResource,
  defaultResourceInput,
  getAuthToken,
  testResourceName,
} from "./api.helpers";
import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";
import { resolveFixtureIdentity } from "./harness/fixtures";

// Secret-bearing personal token flows must never persist traces, screenshots, or video.
test.use({ trace: "off", screenshot: "off", video: "off" });

const PROXY_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:8081";

const TEARDOWN_REQUEST_TIMEOUT_MS = 5_000;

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

type CleanupStep = { label: string; run: () => Promise<void> };

function sortedStrings(values: readonly string[]): string[] {
  return [...values].sort();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function getBoundedAdminToken(): Promise<string> {
  const { email, password } = resolveFixtureIdentity("admin");
  const res = await fetch(`${PROXY_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    redirect: "error",
    signal: AbortSignal.timeout(TEARDOWN_REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`admin login returned HTTP ${res.status}`);
  }
  const { token } = (await res.json()) as { token: string };
  return token;
}

async function revokeActiveCredentialsByPrincipalName(
  principalName: string,
  knownToken: string | null,
): Promise<void> {
  const token = knownToken ?? (await getBoundedAdminToken());
  const listRes = await fetch(`${PROXY_BASE}/admin/machine-principals`, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(TEARDOWN_REQUEST_TIMEOUT_MS),
  });
  if (!listRes.ok) {
    throw new Error(`list machine principals returned HTTP ${listRes.status}`);
  }
  const { items } = (await listRes.json()) as {
    items?: Array<{
      name?: string;
      credentials?: Array<{ id?: number; revokedAt?: string | null }>;
    }>;
  };
  const failures: string[] = [];
  for (const principal of items ?? []) {
    if (principal.name !== principalName) continue;
    for (const credential of principal.credentials ?? []) {
      if (!credential.id || credential.revokedAt) continue;
      try {
        const revokeRes = await fetch(
          `${PROXY_BASE}/admin/machine-credentials/${credential.id}/revoke`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            redirect: "error",
            signal: AbortSignal.timeout(TEARDOWN_REQUEST_TIMEOUT_MS),
          },
        );
        if (revokeRes.status !== 204 && revokeRes.status !== 404) {
          failures.push(`credential #${credential.id}: HTTP ${revokeRes.status}`);
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(`credential #${credential.id}: ${detail}`);
      }
    }
  }
  if (failures.length > 0) {
    throw new Error(failures.join("; "));
  }
  // Confirm zero active credentials remain for this principal after revocation.
  const verifyRes = await fetch(`${PROXY_BASE}/admin/machine-principals`, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(TEARDOWN_REQUEST_TIMEOUT_MS),
  });
  if (!verifyRes.ok) {
    throw new Error(`verify machine principals returned HTTP ${verifyRes.status}`);
  }
  const verifyBody = (await verifyRes.json()) as {
    items?: Array<{
      name?: string;
      credentials?: Array<{ id?: number; revokedAt?: string | null }>;
    }>;
  };
  const remaining = (verifyBody.items ?? [])
    .filter((principal) => principal.name === principalName)
    .flatMap((principal) => principal.credentials ?? [])
    .filter((credential) => Boolean(credential.id) && !credential.revokedAt)
    .map((credential) => `#${credential.id}`);
  if (remaining.length > 0) {
    throw new Error(`active credentials still remain: ${remaining.join(", ")}`);
  }
}

test.describe("M13 scoped personal tokens & agent context handoff", () => {
  let cleanups: CleanupStep[] = [];

  test.beforeEach(() => {
    cleanups = [];
  });

  test.afterEach(async () => {
    // Runs under Playwright's dedicated hook budget in LIFO order so a test timeout
    // cannot skip cleanup and every registered resource/context is torn down.
    const testInfo = test.info();
    const steps = [...cleanups].reverse();
    cleanups = [];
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
      if (testInfo.status === testInfo.expectedStatus) {
        throw new Error(summary);
      }
      console.error(summary);
    }
  });

  test("editor issues scoped personal token, views MCP guide, and admin cannot rotate but can revoke it", async ({
    browser,
    baseURL,
  }) => {
    const resolvedBaseURL = baseURL ?? "http://localhost:3100";
    const tokenName = `copilot-e2e-${randomUUID().slice(0, 8)}`;
    let adminToken: string | null = null;
    const rotateController = new AbortController();
    let inFlightRotate: Promise<unknown> | null = null;

    // Register principal-name revocation first (runs last in LIFO teardown after closing contexts)
    // so even a lost issuance response or unexpected rotation leaves zero active credentials.
    cleanups.push({
      label: `revoke any active credentials for principal ${tokenName}`,
      run: async () => {
        rotateController.abort();
        if (inFlightRotate) {
          await inFlightRotate.catch(() => undefined);
        }
        await revokeActiveCredentialsByPrincipalName(tokenName, adminToken);
      },
    });

    const editorContext = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
      permissions: ["clipboard-read", "clipboard-write"],
    });
    cleanups.push({ label: "close editor context", run: () => editorContext.close() });

    const adminContext = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
    });
    cleanups.push({ label: "close admin context", run: () => adminContext.close() });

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
    const issuedCredentialId = issuedBody.credential.id;
    expect(issuedCredentialId).toBeGreaterThan(0);

    // Poll alert <code> elements via evaluateAll so React render cannot race waitForResponse
    // and strict-mode selector failures can never print plaintext token text into test logs.
    await expect
      .poll(
        () =>
          personal
            .getByRole("alert")
            .locator("code")
            .evaluateAll((nodes, expectedSecret) => {
              const texts = nodes.map((node) => node.textContent ?? "");
              return {
                count: texts.length,
                exactMatch:
                  texts.length === 1 &&
                  texts[0]!.length > 0 &&
                  texts[0] === expectedSecret,
              };
            }, issuedBody.secret),
        {
          timeout: 10_000,
          message: "One-time alert must render exactly the issued plaintext secret",
        },
      )
      .toEqual({
        count: 1,
        exactMatch: true,
      });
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
    const rotatePromise = fetch(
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
        signal: AbortSignal.any([
          rotateController.signal,
          AbortSignal.timeout(10_000),
        ]),
      },
    );
    inFlightRotate = rotatePromise;
    let rotateRes: Response;
    try {
      rotateRes = await rotatePromise;
    } finally {
      inFlightRotate = null;
    }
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

    // Push fixture resources first, then relation, then context so LIFO teardown closes
    // the browser context, deletes the relation, and archives both resources with bounded timeouts.
    const root = await createTestResource(
      adminToken,
      defaultResourceInput({ name: rootName, displayName: sentinelDisplayName }),
    );
    const rootResourceId = root.id;
    cleanups.push({
      label: `archive root resource #${rootResourceId}`,
      run: async () => {
        await apiFetch(`/resources/${encodeURIComponent(rootResourceId)}/archive`, {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({ reason: "E2E test cleanup" }),
          signal: AbortSignal.timeout(TEARDOWN_REQUEST_TIMEOUT_MS),
        });
      },
    });

    const leaf = await createTestResource(
      adminToken,
      defaultResourceInput({ name: leafName }),
    );
    const leafResourceId = leaf.id;
    cleanups.push({
      label: `archive leaf resource #${leafResourceId}`,
      run: async () => {
        await apiFetch(`/resources/${encodeURIComponent(leafResourceId)}/archive`, {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({ reason: "E2E test cleanup" }),
          signal: AbortSignal.timeout(TEARDOWN_REQUEST_TIMEOUT_MS),
        });
      },
    });

    const relation = await createTestRelation(adminToken, rootResourceId, {
      toResourceId: leafResourceId,
      relationType: "depends_on",
    });
    const relationId = relation.id;
    cleanups.push({
      label: `delete relation #${relationId}`,
      run: async () => {
        await apiFetch(`/resource-relations/${encodeURIComponent(relationId)}`, {
          method: "DELETE",
          token: adminToken,
          signal: AbortSignal.timeout(TEARDOWN_REQUEST_TIMEOUT_MS),
        });
      },
    });

    const context = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
      permissions: ["clipboard-read", "clipboard-write"],
    });
    cleanups.push({ label: "close browser context", run: () => context.close() });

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

    // Poll clipboard and verify only boolean predicates so raw clipboard text is never printed on failure.
    let verdict: {
      schemaMatches: boolean;
      kindMatches: boolean;
      pathMatches: boolean;
      rootResourceIdMatches: boolean;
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
          verdict = {
            schemaMatches: envelope.schema === "controlhub.agent-context/v1",
            kindMatches: envelope.kind === "topology",
            pathMatches: envelope.path === `/resources/${rootResourceId}`,
            rootResourceIdMatches: envelope.subject?.rootResourceId === rootResourceId,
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

    expect(verdict).toEqual({
      schemaMatches: true,
      kindMatches: true,
      pathMatches: true,
      rootResourceIdMatches: true,
      hasTraverseTool: true,
      hasProfileTool: true,
      leakedDisplayName: false,
    });

    assertClean(consoleMessages, networkErrors);
  });
});
