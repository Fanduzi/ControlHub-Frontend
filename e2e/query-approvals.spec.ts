import { expect, test, type Page } from "@playwright/test";

import type { AuditEventListResponse } from "../types/audit";
import type {
  QueryAccessRequest,
  QueryAccessRequestListResponse,
} from "../types/query-access-request";
import { apiFetch, getAuthToken } from "./api.helpers";
import { loginViaUI } from "./harness/auth";
import { checkBackendHealth } from "./harness/backend-health";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";
import { openConnectionNavigator } from "./harness/workbench";

const TARGET_DISPLAY_NAME = "Local MySQL Query Dev";

type CleanupStep = { label: string; run: () => Promise<void> };

let adminToken: string | null = null;
let editorToken: string | null = null;
let mysqlTargetId: number | null = null;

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
    page.getByTestId("app-shell-main-region").getByTestId("governance-request-access-trigger"),
  ).toBeVisible({
    timeout: 10_000,
  });
}

async function cleanupRequestIfNeeded(
  requestId: number,
  currentAdminToken: string,
  currentEditorToken: string,
): Promise<void> {
  const listed = await apiFetch<QueryAccessRequestListResponse>(
    "/query-access-requests?scope=all",
    { token: currentAdminToken },
  );
  const current = listed.items.find((item) => item.id === requestId);
  if (!current) return;

  if (current.effectiveStatus === "pending") {
    await apiFetch<QueryAccessRequest>(
      `/query-access-requests/${requestId}/cancel`,
      {
        method: "POST",
        token: currentEditorToken,
        body: JSON.stringify({}),
      },
    );
  } else if (current.effectiveStatus === "active") {
    await apiFetch<QueryAccessRequest>(
      `/query-access-requests/${requestId}/revoke`,
      {
        method: "POST",
        token: currentAdminToken,
        body: JSON.stringify({ decisionNote: "e2e teardown cleanup" }),
      },
    );
  }
}

function hasRequestIdChange(
  event: AuditEventListResponse["items"][number],
  requestId: number,
): boolean {
  return (event.changes ?? []).some(
    (change) =>
      change.field === "requestId" && Number(change.after) === requestId,
  );
}

test.describe("M15-2 Controlled Query Access & Export Approvals", () => {
  let cleanups: CleanupStep[] = [];

  test.beforeAll(async () => {
    await checkBackendHealth();

    adminToken = await getAuthToken("admin");
    editorToken = await getAuthToken("editor");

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
  });

  test.beforeEach(async () => {
    cleanups = [];
    if (!adminToken || !editorToken) {
      throw new Error("E2E fixture tokens unavailable");
    }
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

  test("editor submits target access request from workbench, admin approves and revokes it, active grant reflects on /query, and audit events persist", async ({
    browser,
    baseURL,
  }) => {
    const resolvedBaseURL = baseURL ?? "http://localhost:3100";
    if (!adminToken || !editorToken || mysqlTargetId === null) {
      throw new Error("E2E fixture prerequisites were not initialized");
    }
    const targetId = mysqlTargetId;
    const currentAdminToken = adminToken;
    const currentEditorToken = editorToken;
    const uniqueReason = `e2e target access verification ${Date.now()}`;
    const approvalNote = "e2e approved for bounded verification";
    const revocationNote = "e2e revoked after verification";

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
    const editorConsole = collectConsoleMessages(editorPage);
    const editorNetwork = collectNetworkErrors(editorPage);

    const adminPage = await adminContext.newPage();
    const adminConsole = collectConsoleMessages(adminPage);
    const adminNetwork = collectNetworkErrors(adminPage);

    await loginViaUI(editorPage, "editor");
    await selectMysqlTarget(editorPage, targetId);

    // Editor opens quick request dialog on Local MySQL Query Dev and submits a 60m target_access request.
    const editorMain = editorPage.getByTestId("app-shell-main-region");
    await editorMain.getByTestId("governance-request-access-trigger").click();
    const requestDialog = editorPage.getByTestId("query-access-request-dialog");
    await expect(requestDialog).toBeVisible({ timeout: 5_000 });
    await requestDialog.getByTestId("query-access-kind").selectOption("target_access");
    await requestDialog.getByTestId("query-access-duration").selectOption("60");
    await requestDialog.getByTestId("query-access-reason").fill(uniqueReason);

    const createResponsePromise = editorPage.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname === "/api/proxy/query-access-requests",
      { timeout: 15_000 },
    );
    await requestDialog.getByTestId("query-access-submit").click();
    const createResponse = await createResponsePromise;
    expect(createResponse.status()).toBe(201);
    const created = (await createResponse.json()) as QueryAccessRequest;
    expect(created.id).toBeGreaterThan(0);
    expect(created.kind).toBe("target_access");
    expect(created.effectiveStatus).toBe("pending");

    const requestId = created.id;
    cleanups.push({
      label: `cleanup query access request #${requestId}`,
      run: () =>
        cleanupRequestIfNeeded(requestId, currentAdminToken, currentEditorToken),
    });

    // Editor verifies the pending request appears under /settings/query-approvals.
    await editorPage.goto("/settings/query-approvals");
    const editorRow = editorPage.getByTestId(`query-approval-row-${requestId}`);
    await expect(editorRow).toBeVisible({ timeout: 15_000 });
    await expect(editorRow).toContainText(uniqueReason);
    await expect(editorRow).toContainText("Pending");

    // Admin signs in, inspects the Approval queue, and approves the pending request.
    await loginViaUI(adminPage, "admin");
    await adminPage.goto("/settings/query-approvals");
    const adminPendingRow = adminPage.getByTestId(
      `query-approval-row-${requestId}`,
    );
    await expect(adminPendingRow).toBeVisible({ timeout: 15_000 });
    await expect(adminPendingRow).toContainText(uniqueReason);

    await adminPendingRow.getByTestId(`query-approval-approve-${requestId}`).click();
    await adminPage.getByTestId("query-approval-decision-note").fill(approvalNote);

    const approveResponsePromise = adminPage.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname ===
          `/api/proxy/query-access-requests/${requestId}/approve`,
      { timeout: 15_000 },
    );
    await adminPage.getByTestId("query-approval-confirm").click();
    const approveResponse = await approveResponsePromise;
    expect(approveResponse.status()).toBe(200);
    const approved = (await approveResponse.json()) as QueryAccessRequest;
    expect(approved.effectiveStatus).toBe("active");

    // Admin switches to Active grants filter and sees the grant active.
    await adminPage.getByTestId("query-approval-filter-active").click();
    const adminActiveRow = adminPage.getByTestId(
      `query-approval-row-${requestId}`,
    );
    await expect(adminActiveRow).toBeVisible({ timeout: 15_000 });
    await expect(adminActiveRow).toContainText("Active");

    // Editor opens /query on Local MySQL Query Dev and sees the active access grant badge.
    await editorPage.goto(`/query?targetId=${targetId}`);
    await expect(
      editorMain.getByTestId("governance-active-access-grant"),
    ).toBeVisible({ timeout: 15_000 });

    // Admin revokes the active grant and verifies it leaves Active grants and shows revoked in All history.
    await adminActiveRow.getByTestId(`query-approval-revoke-${requestId}`).click();
    await adminPage
      .getByTestId("query-approval-decision-note")
      .fill(revocationNote);

    const revokeResponsePromise = adminPage.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname ===
          `/api/proxy/query-access-requests/${requestId}/revoke`,
      { timeout: 15_000 },
    );
    await adminPage.getByTestId("query-approval-confirm").click();
    const revokeResponse = await revokeResponsePromise;
    expect(revokeResponse.status()).toBe(200);
    const revoked = (await revokeResponse.json()) as QueryAccessRequest;
    expect(revoked.effectiveStatus).toBe("revoked");

    await expect(adminActiveRow).toHaveCount(0, { timeout: 15_000 });

    await adminPage.getByTestId("query-approval-filter-all").click();
    const adminHistoryRow = adminPage.getByTestId(
      `query-approval-row-${requestId}`,
    );
    await expect(adminHistoryRow).toBeVisible({ timeout: 15_000 });
    await expect(adminHistoryRow).toContainText("Revoked");

    // Editor reloads /query on Local MySQL Query Dev and verifies the active access grant badge is gone.
    await editorPage.reload();
    await expect(
      editorMain.getByTestId("governance-request-access-trigger"),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      editorMain.getByTestId("governance-active-access-grant"),
    ).toHaveCount(0);

    // Verify all three audit events persisted for this requestId.
    const auditPath = `/audit-events?targetResourceId=${targetId}&pageSize=50`;
    await expect
      .poll(
        async () => {
          const auditList = await apiFetch<AuditEventListResponse>(auditPath, {
            token: currentAdminToken,
          });
          const matching = auditList.items.filter((event) =>
            hasRequestIdChange(event, requestId),
          );
          const types = new Set(matching.map((event) => event.eventType));
          return (
            types.has("query_access_request.submitted") &&
            types.has("query_access_request.approved") &&
            types.has("query_access_request.revoked")
          );
        },
        {
          timeout: 10_000,
          message:
            "Expected persisted submitted, approved, and revoked audit events for the query access request",
        },
      )
      .toBe(true);

    assertClean(editorConsole, editorNetwork);
    assertClean(adminConsole, adminNetwork);
  });
});
