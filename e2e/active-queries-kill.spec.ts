import { expect, test, type Page } from "@playwright/test";

import type {
  ActiveQueryListResponse,
  KillActiveQueryResponse,
} from "../types/active-query";
import type { AuditEventListResponse } from "../types/audit";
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
import { resolveFixtureIdentity } from "./harness/fixtures";
import {
  ensureResultContractFixture,
  withWideOrdersWriteLock,
} from "./harness/result-contract-fixture";
import { clearAndType, openConnectionNavigator } from "./harness/workbench";

const TARGET_DISPLAY_NAME = "Local MySQL Query Dev";
const BLOCKED_SQL = "SELECT id FROM query_e2e_aux.t13_wide_orders LIMIT 5";
const KILL_REASON = "e2e runaway query check";

const PROXY_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:8081";

type CleanupStep = { label: string; run: () => Promise<void> };

let adminToken: string | null = null;
let editorToken: string | null = null;
let adminUserId: number | null = null;
let mysqlTargetId: number | null = null;

async function resetWorkspace(token: string): Promise<void> {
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

async function selectMysqlTarget(page: Page, targetId: number): Promise<void> {
  await page.goto("/query");
  const dialog = await openConnectionNavigator(page);
  const item = dialog.getByRole("button", {
    name: TARGET_DISPLAY_NAME,
    exact: true,
  });
  await expect(item).toBeVisible({ timeout: 10_000 });
  if ((await item.getAttribute("aria-current")) === "true") {
    await page.keyboard.press("Escape");
  } else {
    await item.click();
  }
  await expect(dialog).toBeHidden({ timeout: 5_000 });
  await expect
    .poll(() => new URL(page.url()).searchParams.get("targetId"), {
      timeout: 5_000,
    })
    .toBe(String(targetId));
  await expect(
    page.getByRole("button", { name: "Run", exact: true }),
  ).toBeEnabled({ timeout: 10_000 });
}

test.describe("M15-1 Active Queries & Kill Query", () => {
  let cleanups: CleanupStep[] = [];

  test.beforeAll(async () => {
    await checkBackendHealth();

    adminToken = await getAuthToken("admin");
    editorToken = await getAuthToken("editor");

    const adminIdentity = resolveFixtureIdentity("admin");
    const loginRes = await fetch(`${PROXY_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(adminIdentity),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!loginRes.ok) {
      throw new Error(`Admin auth probe failed with HTTP ${loginRes.status}`);
    }
    const loginBody = (await loginRes.json()) as { userId: number };
    adminUserId = loginBody.userId;

    const { items } = await apiFetch<{
      items: Array<{
        resourceId: number;
        displayName: string;
        availableActions?: { run?: boolean };
      }>;
    }>("/query-targets?pageSize=100", { token: adminToken });

    const mysqlTarget = items.find(
      (item) =>
        item.displayName === TARGET_DISPLAY_NAME &&
        item.availableActions?.run === true,
    );
    if (!mysqlTarget) {
      throw new Error(
        `E2E fixture setup error: runnable "${TARGET_DISPLAY_NAME}" target not found.`,
      );
    }
    mysqlTargetId = mysqlTarget.resourceId;

    await ensureResultContractFixture(adminToken, mysqlTargetId);
  });

  test.beforeEach(async () => {
    cleanups = [];
    if (!adminToken || !editorToken) {
      throw new Error("E2E fixture tokens unavailable");
    }
    await resetWorkspace(editorToken);
    await resetWorkspace(adminToken);
  });

  test.afterEach(async () => {
    const testInfo = test.info();
    const steps = [...cleanups].reverse();
    cleanups = [];
    const failures: string[] = [];

    for (const step of steps) {
      try {
        await step.run();
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(`${step.label}: ${detail}`);
      }
    }

    if (failures.length > 0) {
      const summary = `Teardown failed:\n- ${failures.join("\n- ")}`;
      if (testInfo.status === testInfo.expectedStatus) {
        throw new Error(summary);
      }
      console.error(summary);
    }
  });

  test("admin inspects an editor's blocked MySQL query in Active Queries, kills it with a reason, and records a SQL-free audit event", async ({
    browser,
    baseURL,
  }) => {
    const resolvedBaseURL = baseURL ?? "http://localhost:3100";
    if (!adminToken || !editorToken || adminUserId === null || mysqlTargetId === null) {
      throw new Error("E2E fixture prerequisites were not initialized");
    }
    const targetId = mysqlTargetId;
    const expectedAdminUserId = adminUserId;
    const token = adminToken;
    const editorEmail = resolveFixtureIdentity("editor").email;

    // Register workspace resets first so LIFO teardown closes browser contexts before resetting workspaces.
    cleanups.push({
      label: "reset editor workspace",
      run: () => resetWorkspace(editorToken!),
    });
    cleanups.push({
      label: "reset admin workspace",
      run: () => resetWorkspace(adminToken!),
    });

    const editorContext = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
    });
    cleanups.push({
      label: "close editor context",
      run: () => editorContext.close(),
    });

    const adminContext = await browser.newContext({
      baseURL: resolvedBaseURL,
      locale: "en-US",
    });
    cleanups.push({
      label: "close admin context",
      run: () => adminContext.close(),
    });

    await editorContext.addCookies([
      { name: "controlhub.locale", value: "en", url: resolvedBaseURL },
    ]);
    await adminContext.addCookies([
      { name: "controlhub.locale", value: "en", url: resolvedBaseURL },
    ]);

    const editorPage = await editorContext.newPage();
    let editorConsole = collectConsoleMessages(editorPage);
    let editorNetwork = collectNetworkErrors(editorPage);

    const adminPage = await adminContext.newPage();
    const adminConsole = collectConsoleMessages(adminPage);
    const adminNetwork = collectNetworkErrors(adminPage);

    await loginViaUI(editorPage, "editor");
    await selectMysqlTarget(editorPage, targetId);
    await clearAndType(editorPage, BLOCKED_SQL);

    await loginViaUI(adminPage, "admin");
    await selectMysqlTarget(adminPage, targetId);

    const auditQueryPath = `/audit-events?targetResourceId=${targetId}&eventType=query_execution.killed&pageSize=50`;
    const initialKilledAudits = new Set(
      (await apiFetch<AuditEventListResponse>(auditQueryPath, { token })).items.map(
        (event) => event.id,
      ),
    );

    const executePath = `/api/proxy/query-targets/${targetId}/execute`;
    let executeResponse!: Awaited<ReturnType<Page["waitForResponse"]>>;

    await withWideOrdersWriteLock(async () => {
      const executeRequestPromise = editorPage.waitForRequest(
        (req) =>
          req.method() === "POST" &&
          new URL(req.url()).pathname === executePath,
      );
      const executeResponsePromise = editorPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          new URL(res.url()).pathname === executePath,
        { timeout: 25_000 },
      );

      await editorPage.getByRole("button", { name: "Run", exact: true }).click();
      await executeRequestPromise;

      // Wait for the query to register in ActiveQueryRegistry before opening
      // the sheet so the initial fetch sees it immediately without waiting for
      // the 3s sheet poll interval against the 5s default query timeout.
      await expect
        .poll(
          async () => {
            const active = await apiFetch<ActiveQueryListResponse>(
              "/query-executions/active",
              { token },
            );
            return active.items.some(
              (item) =>
                item.targetResourceId === targetId &&
                item.engine === "mysql" &&
                item.actorEmail === editorEmail,
            );
          },
          {
            intervals: [100],
            timeout: 4_000,
            message: "Expected editor MySQL query to register as active",
          },
        )
        .toBe(true);

      await adminPage.getByTestId("active-queries-trigger").click();
      const matchingRow = adminPage
        .locator('[data-testid^="active-query-row-"]')
        .filter({ hasText: TARGET_DISPLAY_NAME })
        .filter({ hasText: "mysql" })
        .filter({ hasText: editorEmail });
      await expect(matchingRow).toHaveCount(1, { timeout: 15_000 });
      await expect(matchingRow).toBeVisible();

      const rowTestId = await matchingRow.getAttribute("data-testid");
      expect(rowTestId).toMatch(/^active-query-row-.+/);
      const activeId = rowTestId!.slice("active-query-row-".length);

      await matchingRow.getByTestId(`active-query-kill-${activeId}`).click();
      await matchingRow.getByTestId("active-query-kill-reason").fill(KILL_REASON);

      const killPath = `/api/proxy/query-executions/active/${encodeURIComponent(activeId)}/kill`;
      const killResponsePromise = adminPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          new URL(res.url()).pathname === killPath,
        { timeout: 15_000 },
      );
      await matchingRow.getByTestId("active-query-kill-confirm").click();

      const killResponse = await killResponsePromise;
      expect(killResponse.status()).toBe(200);
      const killBody = (await killResponse.json()) as KillActiveQueryResponse;
      expect(killBody).toMatchObject({
        activeId,
        status: "cancel_requested",
        killedByUserId: expectedAdminUserId,
      });
      expect(typeof killBody.killedAt).toBe("string");
      expect(killBody.killedAt.length).toBeGreaterThan(0);

      // Verify the blocked execution terminates with 502 while the write lock
      // is still held, proving server-side cancellation ended the query.
      executeResponse = await executeResponsePromise;
      expect(executeResponse.status()).toBe(502);
    });

    await expect(
      editorPage.getByRole("button", { name: "Run", exact: true }),
    ).toBeEnabled({ timeout: 15_000 });
    await expect(editorPage.getByTestId("cancel-execution")).toHaveCount(0);

    await adminPage.getByRole("button", { name: "Close" }).click();

    let killedEvent: AuditEventListResponse["items"][number] | null = null;
    await expect
      .poll(
        async () => {
          const list = await apiFetch<AuditEventListResponse>(auditQueryPath, {
            token,
          });
          const created = list.items.find(
            (event) => !initialKilledAudits.has(event.id),
          );
          killedEvent = created ?? null;
          return killedEvent !== null;
        },
        {
          timeout: 10_000,
          message: "Expected a persisted query_execution.killed audit event",
        },
      )
      .toBe(true);

    expect(killedEvent).toMatchObject({
      eventType: "query_execution.killed",
      targetResourceId: targetId,
      actorUserId: expectedAdminUserId,
    });
    const serializedAudit = JSON.stringify(killedEvent).toLowerCase();
    expect(serializedAudit).not.toContain("t13_wide_orders");
    expect(serializedAudit).not.toContain("select id");

    editorNetwork = takeExpectedNetworkError(editorNetwork, {
      method: "POST",
      url: executeResponse.url(),
      status: executeResponse.status(),
    });
    editorConsole = takeExpectedConsoleStatusError(
      editorConsole,
      executeResponse.status(),
    );

    assertClean(editorConsole, editorNetwork);
    assertClean(adminConsole, adminNetwork);
  });
});
