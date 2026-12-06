import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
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
import { ensureReadyTargetSelected } from "./harness/workbench";

// Pairing codes and bridge session tokens must never be persisted to traces,
// screenshots, or videos.
test.use({ trace: "off", screenshot: "off", video: "off" });

const PROBE_API_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:8081";

const DRAFT_SQL = "SELECT 1 AS byoa_draft_check";

type CleanupStep = { label: string; run: () => Promise<void> };

interface StartedBridge {
  bridgeUrl: string;
  pairingCode: string;
  stop: () => Promise<void>;
}

let bridgeTempDir: string | null = null;
let bridgeBinaryPath: string | null = null;
let readyTargetDisplayName: string | null = null;
let readyTargetResourceId: number | null = null;
let fixtureAdminToken: string | null = null;

function resolveBackendDir(): string {
  const configured =
    process.env.BACKEND_DIR ?? process.env.CONTROLHUB_BACKEND_DIR;
  if (configured) {
    return path.resolve(process.cwd(), configured);
  }
  return path.resolve(process.cwd(), "../ControlHub-Backend");
}

async function resetAdminQueryWorkspace(token: string): Promise<void> {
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
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes("query_workspace_conflict") || attempt === 4) {
        throw error;
      }
    }
  }
}

async function stopChildProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      clearTimeout(hardTimer);
      resolve();
    };
    child.once("exit", finish);
    child.once("close", finish);
    child.kill("SIGTERM");
    const killTimer = setTimeout(() => {
      if (!settled) {
        child.kill("SIGKILL");
      }
    }, 3_000);
    const hardTimer = setTimeout(finish, 5_000);
  });
}

async function startRealBridge(
  binaryPath: string,
  allowedOrigin: string,
  fakeAcpAgentPath: string,
): Promise<StartedBridge> {
  const child = spawn(
    binaryPath,
    [
      "--listen",
      "127.0.0.1:0",
      "--allow-origin",
      allowedOrigin,
      // Disable external Codex detection so this spec deterministically
      // exercises the fake ACP v1 stdio agent even when Codex is installed.
      "--codex-bin",
      path.join(os.tmpdir(), "controlhub-e2e-nonexistent-codex-bin"),
      "--acp-allow-unsandboxed",
      "--acp-cmd",
      process.execPath,
      "--acp-arg",
      fakeAcpAgentPath,
    ],
    {
      stdio: ["ignore", "ignore", "pipe"],
    },
  );

  return await new Promise<StartedBridge>((resolve, reject) => {
    let stderrBuffer = "";
    let bridgeUrl: string | null = null;
    let pairingCode: string | null = null;
    let settled = false;

    const fail = (reason: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(startupTimer);
      void stopChildProcess(child).finally(() => reject(new Error(reason)));
    };

    const startupTimer = setTimeout(() => {
      fail("Timed out waiting for controlhub-agent-bridge startup banner.");
    }, 15_000);

    child.once("error", (err) => {
      fail(`Failed to spawn controlhub-agent-bridge: ${err.message}`);
    });

    child.once("exit", (code, signal) => {
      if (!settled) {
        fail(
          `controlhub-agent-bridge exited before ready (code=${String(code)}, signal=${String(signal)}).`,
        );
      }
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      if (settled) return;
      stderrBuffer += chunk;
      if (!bridgeUrl) {
        const urlMatch = stderrBuffer.match(
          /Listen URL:\s+(http:\/\/127\.0\.0\.1:\d+)/,
        );
        if (urlMatch) {
          bridgeUrl = urlMatch[1]!;
        }
      }
      if (!pairingCode) {
        const codeMatch = stderrBuffer.match(/Pairing code:\s+([^\s(]+)/);
        if (codeMatch) {
          pairingCode = codeMatch[1]!;
        }
      }
      if (bridgeUrl && pairingCode && !settled) {
        settled = true;
        clearTimeout(startupTimer);
        // Clear buffered banner containing the one-time pairing code.
        stderrBuffer = "";
        resolve({
          bridgeUrl,
          pairingCode,
          stop: () => stopChildProcess(child),
        });
      }
    });
  });
}

async function openQueryWorkbenchEn(page: Page): Promise<void> {
  await page.context().addCookies([
    {
      name: "controlhub.locale",
      value: "en",
      domain: "localhost",
      path: "/",
    },
  ]);
  await loginViaUI(page);
  await page.locator('a[href="/query"]').first().click();
  await expect(page).toHaveURL(/\/query/);
}

test.describe("M14 BYOA local agent bridge & Copilot drawer", () => {
  let cleanups: CleanupStep[] = [];

  test.beforeAll(async () => {
    await checkBackendHealth();

    const token = await getAuthToken();
    fixtureAdminToken = token;

    const targetsRes = await fetch(`${PROBE_API_BASE}/query-targets`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!targetsRes.ok) {
      throw new Error(
        `Fixture readiness probe failed: GET /query-targets returned ${targetsRes.status}.`,
      );
    }
    const targetsBody = (await targetsRes.json()) as {
      items?: Array<{
        resourceId: number;
        displayName?: string;
        availableActions?: { run?: boolean };
        capability?: { queryKind?: string };
      }>;
    };
    const readyTarget = (targetsBody.items ?? []).find(
      (target) =>
        target.availableActions?.run === true &&
        Boolean(target.displayName) &&
        (target.capability?.queryKind === undefined ||
          target.capability.queryKind === "sql"),
    );
    if (!readyTarget?.displayName) {
      throw new Error(
        "Fixture readiness probe failed: no ready SQL query target available.",
      );
    }
    readyTargetDisplayName = readyTarget.displayName;
    readyTargetResourceId = readyTarget.resourceId;

    const backendDir = resolveBackendDir();
    bridgeTempDir = mkdtempSync(path.join(os.tmpdir(), "chub-byoa-e2e-"));
    const binaryName =
      process.platform === "win32"
        ? "controlhub-agent-bridge.exe"
        : "controlhub-agent-bridge";
    const builtPath = path.join(bridgeTempDir, binaryName);
    execFileSync(
      "go",
      ["build", "-o", builtPath, "./cmd/controlhub-agent-bridge"],
      {
        cwd: backendDir,
        stdio: "pipe",
        timeout: 90_000,
      },
    );
    bridgeBinaryPath = builtPath;
  });

  test.afterAll(() => {
    if (bridgeTempDir) {
      rmSync(bridgeTempDir, { recursive: true, force: true });
      bridgeTempDir = null;
      bridgeBinaryPath = null;
    }
  });

  test.beforeEach(async () => {
    cleanups = [];
    if (fixtureAdminToken === null) {
      throw new Error("E2E fixture admin token is unavailable");
    }
    await resetAdminQueryWorkspace(fixtureAdminToken);
  });

  test.afterEach(async () => {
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
    if (fixtureAdminToken !== null) {
      try {
        await resetAdminQueryWorkspace(fixtureAdminToken);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        cleanupErrors.push(`reset admin query workspace: ${detail}`);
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

  test("pairs with real controlhub-agent-bridge, enforces loopback/401/no-storage invariants, approves a tool request, inserts draft SQL without executing, and disconnects cleanly", async ({
    page,
    baseURL,
  }) => {
    if (
      !bridgeBinaryPath ||
      !readyTargetDisplayName ||
      readyTargetResourceId === null
    ) {
      throw new Error("BYOA E2E fixture state is not initialized");
    }

    const consoleOrigin = new URL(baseURL ?? "http://localhost:3100").origin;
    const fakeAcpAgentPath = path.resolve(
      process.cwd(),
      "e2e/harness/fake-acp-agent.mjs",
    );

    const bridge = await startRealBridge(
      bridgeBinaryPath,
      consoleOrigin,
      fakeAcpAgentPath,
    );
    cleanups.push({
      label: "stop real controlhub-agent-bridge process",
      run: () => bridge.stop(),
    });

    const consoleMessages = collectConsoleMessages(page);
    const networkErrors = collectNetworkErrors(page);

    const evilRequests: string[] = [];
    const executeRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (url.includes("evil.example")) {
        evilRequests.push(`${req.method()} ${url}`);
      }
      if (/\/query-targets\/[^/]+\/execute(?:[/?#]|$)/.test(url)) {
        executeRequests.push(`${req.method()} ${url}`);
      }
    });

    await openQueryWorkbenchEn(page);
    await ensureReadyTargetSelected(
      page,
      readyTargetDisplayName,
      readyTargetResourceId,
    );

    // Open Copilot drawer grounded in the active Query Workbench worksheet.
    const trigger = page.getByTestId("query-workbench-byoa-trigger");
    await expect(trigger).toBeVisible();
    await trigger.click();

    const drawer = page.getByTestId("byoa-copilot-drawer");
    await expect(drawer).toHaveAttribute("data-state", "open");
    await expect(drawer).toHaveAttribute(
      "data-connection-status",
      "disconnected",
    );
    await expect(drawer.getByTestId("byoa-attached-context-card")).toBeVisible();

    const urlInput = drawer.getByTestId("byoa-bridge-url-input");
    const codeInput = drawer.getByTestId("byoa-pairing-code-input");
    const connectButton = drawer.getByTestId("byoa-connect-button");

    // 1. Non-loopback URL must be rejected fail-closed with zero outbound request.
    await urlInput.fill("https://evil.example");
    await codeInput.fill("wrong-code-0000");
    await expect(drawer.getByTestId("byoa-bridge-url-error")).toBeVisible();
    await expect(connectButton).toBeDisabled();
    expect(evilRequests).toHaveLength(0);

    // 2. Wrong one-time pairing code against real bridge must return 401 and show error.
    await urlInput.fill(bridge.bridgeUrl);
    await expect(drawer.getByTestId("byoa-bridge-url-error")).toHaveCount(0);
    await expect(connectButton).toBeEnabled();

    const rejectedPairPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url() === `${bridge.bridgeUrl}/v1/pair`,
    );
    await connectButton.click();
    const rejectedPairRes = await rejectedPairPromise;
    expect(rejectedPairRes.status()).toBe(401);
    await expect(drawer.getByTestId("byoa-pairing-error")).toBeVisible();

    const remainingNetworkErrorsAfter401 = takeExpectedNetworkError(
      networkErrors,
      {
        method: "POST",
        url: `${bridge.bridgeUrl}/v1/pair`,
        status: 401,
      },
    );
    networkErrors.length = 0;
    networkErrors.push(...remainingNetworkErrorsAfter401);

    const remainingConsoleAfter401 = takeExpectedConsoleStatusError(
      consoleMessages,
      401,
    );
    consoleMessages.length = 0;
    consoleMessages.push(...remainingConsoleAfter401);

    // 3. Pair with real one-time pairing code -> connected; secrets stay memory-only.
    let pairBearerToken: string | null = null;
    await codeInput.fill(bridge.pairingCode);
    const pairOkPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url() === `${bridge.bridgeUrl}/v1/pair`,
    );
    await connectButton.click();
    const pairOkRes = await pairOkPromise;
    expect(pairOkRes.status()).toBe(200);
    const pairPayload = (await pairOkRes.json()) as { sessionToken?: string };
    expect(pairPayload.sessionToken).toBeTruthy();
    pairBearerToken = pairPayload.sessionToken ?? null;

    await expect(drawer).toHaveAttribute("data-connection-status", "connected");
    await expect(drawer.getByTestId("byoa-adapter-select")).toHaveValue("acp");

    const storageDump = await page.evaluate(() => ({
      local: JSON.stringify(Object.entries(window.localStorage)),
      session: JSON.stringify(Object.entries(window.sessionStorage)),
      cookies: document.cookie,
    }));
    expect(storageDump.local).not.toContain(bridge.pairingCode);
    expect(storageDump.session).not.toContain(bridge.pairingCode);
    expect(storageDump.cookies).not.toContain(bridge.pairingCode);
    if (pairBearerToken) {
      expect(storageDump.local).not.toContain(pairBearerToken);
      expect(storageDump.session).not.toContain(pairBearerToken);
      expect(storageDump.cookies).not.toContain(pairBearerToken);
    }

    // 4. Send prompt -> verify SSE streaming, tool pill, and real Approval Card -> Approve.
    const promptInput = drawer.getByTestId("byoa-prompt-input");
    await promptInput.fill("Draft a safe read-only probe query for this target.");
    await drawer.getByTestId("byoa-send-button").click();

    const approvalCard = drawer.locator('[data-testid^="byoa-approval-card-"]');
    await expect(approvalCard).toBeVisible();
    await expect(drawer.getByTestId("byoa-tool-pill-tc_e2e_1")).toHaveAttribute(
      "data-tool-status",
      "completed",
    );

    const allowOnceButton = drawer.locator(
      '[data-testid^="byoa-approval-option-"][data-testid$="-opt-1"]',
    );
    await expect(allowOnceButton).toBeVisible();
    const resolveApprovalPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().startsWith(`${bridge.bridgeUrl}/v1/sessions/`) &&
        res.url().includes("/approvals/"),
    );
    await allowOnceButton.click();
    const resolveApprovalRes = await resolveApprovalPromise;
    expect(resolveApprovalRes.status()).toBe(200);

    await expect(drawer.getByTestId("byoa-approval-section")).toHaveCount(0);

    // 5. Verify SQL proposal card & click "Insert into worksheet" without firing /execute!
    const proposalCard = drawer.getByTestId("byoa-sql-proposal-card");
    await expect(proposalCard).toBeVisible();
    await expect(proposalCard).toContainText(DRAFT_SQL);

    const insertButton = proposalCard.getByTestId("byoa-insert-sql-button");
    await expect(insertButton).toBeEnabled();
    expect(executeRequests).toHaveLength(0);

    await insertButton.click();
    await expect(insertButton).toBeDisabled();

    // Active worksheet editor receives the drafted SQL; zero execute requests are made.
    await expect(page.locator("#worksheet-content .cm-content")).toContainText(
      DRAFT_SQL,
    );
    expect(executeRequests).toHaveLength(0);

    // 6. Disconnect revokes bridge auth session cleanly.
    const disconnectPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "DELETE" &&
        res.url() === `${bridge.bridgeUrl}/v1/auth/session`,
    );
    await drawer.getByTestId("byoa-disconnect-button").click();
    const disconnectRes = await disconnectPromise;
    expect(disconnectRes.status()).toBe(204);
    await expect(drawer).toHaveAttribute(
      "data-connection-status",
      "disconnected",
    );

    // Confirm zero unexpected console errors/warnings or 4xx/5xx responses.
    expect(evilRequests).toHaveLength(0);
    expect(executeRequests).toHaveLength(0);
    assertClean(consoleMessages, networkErrors);
  });
});
