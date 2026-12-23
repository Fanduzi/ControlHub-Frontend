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
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

const BASE_ORIGIN =
  process.env.E2E_BACKEND_URL ??
  process.env.CONTROLHUB_API_PROXY_URL ??
  "http://localhost:3100";

test.describe("v1.3.0 Change Center, Governed Runbooks, Incident Suggested SOPs & SRE Dashboard", () => {
  test("exercises Change Center + freeze calendar + two-person approval -> Governed Runbooks target/publish/dry-run/execution -> Incident Suggested SOPs -> SRE Dashboard -> zh-CN", async ({
    browser,
    page,
  }) => {
    await checkBackendHealth();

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

    const adminToken = await getAuthToken("admin");
    const suffix = randomUUID().replaceAll("-", "").slice(0, 8);
    const freezeName = `E2E Freeze ${suffix}`;
    const changeTitle = `E2E Config Change ${suffix}`;
    const targetName = `e2e-hook-${suffix}`;
    const runbookSlug = `e2e-rb-${suffix}`;
    const runbookName = `E2E Staging SOP ${suffix}`;

    let createdSvcId: number | null = null;
    let createdIncidentId: number | null = null;
    let createdWindowId: number | null = null;
    let createdChangeId: number | null = null;
    let createdRunbookId: number | null = null;
    let createdExecutionId: number | null = null;
    let createdTargetId: number | null = null;

    const editorContext = await browser.newContext({ baseURL: BASE_ORIGIN });
    const editorPage = await editorContext.newPage();
    const editorConsole = collectConsoleMessages(editorPage);
    const editorNetwork = collectNetworkErrors(editorPage);

    try {
      await editorContext.addCookies([
        {
          name: "controlhub.locale",
          value: "en",
          domain: "localhost",
          path: "/",
        },
      ]);

      // Resolve environments (prefer staging/non-prod for clean two-person + target scoping)
      const envsRes = await apiFetch<{
        items: Array<{ id: number; slug: string; name: string; tier?: string }>;
      }>("/environments", { token: adminToken });
      const stagingEnv =
        envsRes.items.find((e) => e.tier === "staging" || e.slug === "staging") ??
        envsRes.items.find((e) => e.tier !== "production") ??
        envsRes.items[0];
      expect(stagingEnv).toBeDefined();

      // Seed a staging service CI + manual Incident to verify Suggested SOPs matching
      const svcName = testResourceName("v130-svc");
      const svcRes = await createTestResource(
        adminToken,
        defaultResourceInput({
          resourceType: "service",
          resourceSubtype: "api",
          environmentId: stagingEnv.id,
          name: svcName,
          displayName: `E2E V130 Service ${suffix}`,
          profile: { systemName: svcName },
        }),
      );
      createdSvcId = svcRes.id;

      const incident = await apiFetch<{ id: number; incidentKey: string }>(
        "/incidents",
        {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({
            title: `E2E V130 Incident ${suffix}`,
            summary: "Verifying Suggested SOPs matching by resourceType",
            severity: "p2",
            resourceId: svcRes.id,
            environmentId: stagingEnv.id,
          }),
        },
      );
      createdIncidentId = incident.id;

      // 1. Admin signs in via UI -> /changes: create change_freeze window & verify list + calendar
      await loginViaUI(page, "admin");
      await page.goto("/changes");
      await expect(
        page.getByRole("heading", { name: "Change Center", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.getByTestId("changes-tab-windows").click();
      await page.getByTestId("governance-window-create-button").click();
      const gwDialog = page.getByTestId("create-governance-window-dialog");
      await expect(gwDialog).toBeVisible();
      await gwDialog.getByTestId("gw-kind-select").selectOption("change_freeze");
      await gwDialog.getByTestId("gw-name-input").fill(freezeName);
      await gwDialog
        .getByTestId("gw-env-select")
        .selectOption(String(stagingEnv.id));
      await gwDialog
        .getByTestId("gw-reason-input")
        .fill("E2E freeze verification");

      const createWinRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/governance-windows"),
      );
      await gwDialog.getByTestId("gw-create-submit").click();
      const createWinResp = await createWinRespPromise;
      expect(createWinResp.status()).toBe(201);
      const createdWin = (await createWinResp.json()) as { id: number };
      createdWindowId = createdWin.id;

      await expect(gwDialog).toBeHidden({ timeout: 15_000 });
      await expect(
        page.getByTestId(`governance-window-row-${createdWin.id}`),
      ).toContainText(freezeName);

      // Verify freeze renders on Change Calendar tab
      await page.getByTestId("changes-tab-calendar").click();
      const calendar = page.getByTestId("change-calendar-grid");
      await expect(calendar).toBeVisible();
      await expect(
        calendar.getByTestId(`change-calendar-item-window-${createdWin.id}`),
      ).toContainText(freezeName);

      // 2. Second user (editor) creates Change Request, submits, verifies self-approval is rejected (403)
      await loginViaUI(editorPage, "editor");
      await editorPage.goto("/changes");
      await expect(
        editorPage.getByRole("heading", { name: "Change Center", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await editorPage.getByTestId("change-create-button").click();
      const chDialog = editorPage.getByTestId("change-form-dialog");
      await expect(chDialog).toBeVisible();
      await chDialog.getByTestId("change-title-input").fill(changeTitle);
      await chDialog
        .getByTestId("change-description-input")
        .fill("Automated v1.3.0 E2E two-person approval change");
      await chDialog
        .getByTestId("change-environment-select")
        .selectOption(String(stagingEnv.id));
      await chDialog
        .getByTestId("change-incident-input")
        .fill(String(incident.id));

      const createChangeRespPromise = editorPage.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/changes"),
      );
      await chDialog.getByTestId("change-form-submit").click();
      const createChangeResp = await createChangeRespPromise;
      expect(createChangeResp.status()).toBe(201);
      const createdChange = (await createChangeResp.json()) as {
        id: number;
        changeKey: string;
      };
      createdChangeId = createdChange.id;

      // Detail sheet opens automatically -> submit draft
      const editorSheet = editorPage.getByTestId("change-detail-sheet");
      await expect(editorSheet).toBeVisible({ timeout: 15_000 });
      await editorSheet.getByTestId("change-action-submit").click();
      // UI hides Approve/Reject buttons for the requester (fail-closed SoD)
      await expect(
        editorSheet.getByTestId("change-approval-readonly-notice"),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        editorSheet.getByTestId("change-action-approve"),
      ).toHaveCount(0);

      // Server-side SoD still strictly enforces 403 self_approval_forbidden
      const selfApproveUrl = `${BASE_ORIGIN}/api/proxy/changes/${createdChange.id}/approve`;
      const selfApproveResp = await editorPage.request.post(selfApproveUrl, {
        data: {},
      });
      expect(selfApproveResp.status()).toBe(403);

      // Admin approves the editor's change request cleanly!
      await page.goto(`/changes?changeId=${createdChange.id}`);
      const adminSheet = page.getByTestId("change-detail-sheet");
      await expect(adminSheet).toBeVisible({ timeout: 15_000 });
      await adminSheet.getByTestId("change-action-approve").click();
      await expect(
        adminSheet.getByTestId("change-action-start"),
      ).toBeVisible({ timeout: 15_000 });
      await page.keyboard.press("Escape");

      // Cancel the freeze window via UI (confirming the safety dialog)
      await page.getByTestId("changes-tab-windows").click();
      await page
        .getByTestId(`governance-window-cancel-${createdWin.id}`)
        .click();
      const cancelWinDialog = page.getByTestId("gw-cancel-confirm-dialog");
      await expect(cancelWinDialog).toBeVisible();
      const cancelWinRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res
            .url()
            .endsWith(`/api/proxy/governance-windows/${createdWin.id}/cancel`),
      );
      await cancelWinDialog.getByTestId("gw-cancel-confirm-submit").click();
      const cancelWinResp = await cancelWinRespPromise;
      expect(cancelWinResp.status()).toBe(200);
      await expect(cancelWinDialog).toBeHidden({ timeout: 15_000 });
      await expect(
        page.getByTestId("governance-windows-feedback"),
      ).toContainText(freezeName, { timeout: 15_000 });

      // 3. /runbooks: Admin creates webhook target -> creates & publishes Runbook -> Dry-Run -> Request Execution
      await page.goto("/runbooks");
      await expect(
        page.getByRole("heading", { name: "Runbooks & SOPs", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.getByTestId("runbooks-tab-targets").click();
      await expect(
        page.getByTestId("runbook-targets-zero-ssh-notice"),
      ).toContainText("Zero Raw SSH");

      await page.getByTestId("runbook-target-create-button").click();
      const targetDialog = page.getByTestId("runbook-target-form-dialog");
      await expect(targetDialog).toBeVisible();
      await targetDialog.getByTestId("target-name-input").fill(targetName);
      await targetDialog
        .getByTestId("target-env-select")
        .selectOption(String(stagingEnv.id));
      await targetDialog
        .getByTestId("target-webhook-url-input")
        .fill("https://hooks.example.com/v130-runbook?token=e2e-secret-token");

      const createTargetRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/admin/runbook-targets"),
      );
      await targetDialog.getByTestId("target-form-submit").click();
      const createTargetResp = await createTargetRespPromise;
      expect(createTargetResp.status()).toBe(201);
      const createdTarget = (await createTargetResp.json()) as { id: number };
      createdTargetId = createdTarget.id;

      await expect(targetDialog).toBeHidden({ timeout: 15_000 });
      await expect(
        page.getByTestId(`runbook-target-row-${createdTarget.id}`),
      ).toContainText(targetName);

      // Switch to Catalog -> Create typed webhook Runbook with SOP Markdown & parameter
      await page.getByTestId("runbooks-tab-catalog").click();
      await page.getByTestId("runbook-create-button").click();
      const rbDialog = page.getByTestId("runbook-create-dialog");
      await expect(rbDialog).toBeVisible();
      await rbDialog.getByTestId("runbook-slug-input").fill(runbookSlug);
      await rbDialog.getByTestId("runbook-name-input").fill(runbookName);
      await rbDialog
        .getByTestId("runbook-action-kind-select")
        .selectOption("webhook_call");
      await rbDialog
        .getByTestId("runbook-target-select")
        .selectOption(String(createdTarget.id));
      await rbDialog
        .getByTestId("runbook-env-select")
        .selectOption(String(stagingEnv.id));
      await rbDialog.getByTestId("runbook-resource-type-input").fill("service");
      await rbDialog
        .getByTestId("runbook-sop-markdown-input")
        .fill(
          "# E2E Remediation SOP\n\nVerify replica lag before flushing.\n\n<script>window.__xss=1</script>",
        );

      await rbDialog.getByTestId("runbook-param-add-button").click();
      await rbDialog.getByTestId("runbook-param-name-0").fill("namespace");
      await rbDialog
        .getByTestId("runbook-param-format-0")
        .selectOption("k8s_dns_label");
      await rbDialog.getByTestId("runbook-param-default-0").fill("staging");

      const createRbRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/runbooks"),
      );
      await rbDialog.getByTestId("runbook-create-submit").click();
      const createRbResp = await createRbRespPromise;
      expect(createRbResp.status()).toBe(201);
      const createdRbDetail = (await createRbResp.json()) as {
        runbook: { id: number };
      };
      createdRunbookId = createdRbDetail.runbook.id;

      // Runbook detail sheet opens -> verify safe Markdown (zero script tag) & Publish
      const rbSheet = page.getByTestId("runbook-detail-sheet");
      await expect(rbSheet).toBeVisible({ timeout: 15_000 });
      const sopViewer = rbSheet.getByTestId("safe-markdown-sop");
      await expect(sopViewer).toContainText("E2E Remediation SOP");
      expect(await sopViewer.locator("script").count()).toBe(0);

      await rbSheet.getByTestId("runbook-publish-button").click();
      await expect(
        rbSheet.getByTestId("runbook-execute-request-button"),
      ).toBeEnabled({ timeout: 15_000 });

      // Dry-Run preview -> verify redacted URL without secret query token
      await rbSheet.getByTestId("runbook-dryrun-button").click();
      const dryRunResult = rbSheet.getByTestId("runbook-dryrun-result");
      await expect(dryRunResult).toBeVisible({ timeout: 15_000 });
      const actionPreview = dryRunResult.getByTestId(
        "runbook-dryrun-action-preview",
      );
      await expect(actionPreview).toContainText("hooks.example.com");
      await expect(actionPreview).not.toContainText("e2e-secret-token");

      // Request execution -> switches to Executions tab & opens detail sheet
      const createExecRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith(`/api/proxy/runbooks/${createdRunbookId}/executions`),
      );
      await rbSheet.getByTestId("runbook-execute-request-button").click();
      const createExecResp = await createExecRespPromise;
      expect(createExecResp.status()).toBe(201);
      const createdExec = (await createExecResp.json()) as {
        id: number;
        executionKey: string;
      };
      createdExecutionId = createdExec.id;

      await expect(
        page.getByTestId(`execution-row-${createdExec.id}`),
      ).toContainText(createdExec.executionKey, { timeout: 15_000 });
      const execSheet = page.getByTestId("runbook-execution-detail-sheet");
      await expect(execSheet).toBeVisible({ timeout: 15_000 });
      await expect(
        execSheet.getByTestId("execution-pinned-integrity"),
      ).toContainText("v1");
      await page.keyboard.press("Escape");

      // 4. Incident Detail: Suggested SOPs surfaces the matching published Runbook!
      await page.goto(`/incidents/${incident.id}`);
      const sopCard = page.getByTestId("incident-suggested-runbooks-card");
      await expect(sopCard).toBeVisible({ timeout: 15_000 });
      await expect(
        sopCard.getByTestId(`incident-suggested-runbook-${createdRunbookId}`),
      ).toContainText(runbookName);
      await expect(
        sopCard.getByTestId(
          `incident-suggested-runbook-link-${createdRunbookId}`,
        ),
      ).toHaveAttribute(
        "href",
        `/runbooks?runbookId=${createdRunbookId}&incidentId=${incident.id}`,
      );

      // 5. SRE Operations Dashboard: KPIs, SVG trend charts, Auto-Discovery Runs & 7d/30d/90d toggle
      await page.goto("/sre-dashboard");
      await expect(
        page.getByRole("heading", {
          name: "SRE Operations Dashboard",
          level: 1,
        }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("sre-kpi-grid")).toBeVisible();
      await expect(page.getByTestId("sre-kpi-mtta")).toBeVisible();
      await expect(page.getByTestId("sre-kpi-cfr")).toBeVisible();
      await expect(page.getByTestId("sre-trend-incidents")).toBeVisible();
      await expect(page.getByTestId("sre-trend-delivery")).toBeVisible();
      await expect(page.getByTestId("sre-discovery-runs-panel")).toBeVisible();

      await page.getByTestId("sre-window-7d").click();
      await expect(page.getByTestId("sre-window-7d")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.getByTestId("sre-window-90d").click();
      await expect(page.getByTestId("sre-window-90d")).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      // 6. Bilingual zh-CN verification across all v1.3.0 surfaces
      await page.context().addCookies([
        {
          name: "controlhub.locale",
          value: "zh-CN",
          domain: "localhost",
          path: "/",
        },
      ]);

      await page.goto("/changes");
      await expect(
        page.getByRole("heading", { name: "变更中心", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.goto("/runbooks");
      await expect(
        page.getByRole("heading", { name: "受控编排与 SOP", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.goto("/sre-dashboard");
      await expect(
        page.getByRole("heading", { name: "SRE 运营大盘", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      assertClean(consoleMessages, networkErrors);
      assertClean(editorConsole, editorNetwork);
    } finally {
      await editorContext.close().catch(() => {});

      if (createdExecutionId !== null) {
        await apiFetch(`/runbook-executions/${createdExecutionId}/cancel`, {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({}),
        }).catch(() => {});
      }
      if (createdRunbookId !== null) {
        await apiFetch(`/runbooks/${createdRunbookId}/archive`, {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({}),
        }).catch(() => {});
      }
      if (createdChangeId !== null) {
        await apiFetch(`/changes/${createdChangeId}/cancel`, {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({ reason: "e2e cleanup" }),
        }).catch(() => {});
      }
      if (createdWindowId !== null) {
        await apiFetch(`/governance-windows/${createdWindowId}/cancel`, {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({ reason: "e2e cleanup" }),
        }).catch(() => {});
      }
      if (createdIncidentId !== null) {
        await apiFetch(`/incidents/${createdIncidentId}/resolve`, {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({ note: "e2e cleanup" }),
        }).catch(() => {});
      }
      if (createdSvcId !== null) {
        await archiveTestResource(
          adminToken,
          createdSvcId,
          "v1.3.0 e2e cleanup",
        ).catch(() => {});
      }
      if (createdTargetId !== null) {
        await apiFetch(`/admin/runbook-targets/${createdTargetId}`, {
          method: "PATCH",
          token: adminToken,
          body: JSON.stringify({ enabled: false }),
        }).catch(() => {});
      }
    }
  });
});
