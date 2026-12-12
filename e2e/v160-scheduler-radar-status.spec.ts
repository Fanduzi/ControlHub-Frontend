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

test.describe("v1.6.0 Built-In HA Scheduler, Expiry Radar, Company Service Status & Probe targetHost", () => {
  test("verifies admin CRUD/trigger/curation/retraction, viewer read-only & redaction boundaries, targetHost probe config, and zh-CN parity", async ({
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
    const svcName = testResourceName("v160-svc");
    const componentDisplayName = `E2E Checkout Status ${suffix}`;
    const componentGroup = `E2E Group ${suffix}`;
    const scheduleName = `E2E Probe Job ${suffix}`;
    const editedScheduleName = `E2E Probe Job Edited ${suffix}`;
    const internalIncidentTitle = `INTERNAL-ONLY-ALERT-10.250.99.1-${suffix}`;
    const curatedHeadline = `Curated Checkout Notice ${suffix}`;
    const curatedMessage = `Engineers are mitigating elevated latency for ${suffix}.`;
    const viewerEmail = `v160-viewer-${suffix}@controlhub.invalid`;
    const viewerPassword = `ViewerPass-${suffix}!9`;

    let createdSvcId: number | null = null;
    let createdComponentId: number | null = null;
    let createdScheduleId: number | null = null;
    let createdIncidentId: number | null = null;
    let createdIncidentPublishedUpdateId: number | null = null;
    let createdWorkspaceIncidentId: number | null = null;
    let wsAdminPublishedUpdateId: number | null = null;
    let createdViewerId: number | null = null;

    try {
      const [envsRes, ownersRes] = await Promise.all([
        apiFetch<{
          items: Array<{ id: number; slug: string; name: string; tier: string }>;
        }>("/environments", { token: adminToken }),
        apiFetch<{ items: Array<{ id: number; name: string }> }>("/owners", {
          token: adminToken,
        }),
      ]);
      const targetEnv =
        envsRes.items.find((e) => e.tier !== "production") ?? envsRes.items[0];
      expect(targetEnv).toBeDefined();
      const targetOwner = ownersRes.items[0];
      expect(targetOwner).toBeDefined();

      // Provision disposable service CI + disposable viewer user
      const svc = await createTestResource(
        adminToken,
        defaultResourceInput({
          resourceType: "service",
          name: svcName,
          displayName: `E2E Service ${suffix}`,
          environmentId: targetEnv.id,
          ownerId: targetOwner.id,
        }),
      );
      createdSvcId = svc.id;

      const viewerUser = await apiFetch<{ id: number; email: string }>(
        "/admin/users",
        {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({
            email: viewerEmail,
            displayName: `E2E V160 Viewer ${suffix}`,
            role: "viewer",
            password: viewerPassword,
          }),
        },
      );
      createdViewerId = viewerUser.id;

      await loginViaUI(page, "admin");

      // 1. Probe Config targetHost on service CI (/resources/:id)
      await page.goto(`/resources/${createdSvcId}`);
      await expect(page.getByTestId("resource-probe-config-card")).toBeVisible({
        timeout: 15_000,
      });
      await page.getByTestId("probe-config-create-button").click();
      const probeDialog = page.getByTestId("probe-config-dialog");
      await expect(probeDialog).toBeVisible();
      await probeDialog.getByTestId("probe-protocol-select").selectOption("https");
      await probeDialog.getByTestId("probe-port-input").fill("443");
      await probeDialog
        .getByTestId("probe-target-host-input")
        .fill("status-probe.example.com");

      const probeSaveResp = page.waitForResponse(
        (res) =>
          res.request().method() === "PUT" &&
          res.url().endsWith(`/api/proxy/resources/${createdSvcId}/probe-config`),
      );
      await probeDialog.getByTestId("probe-config-submit").click();
      expect((await probeSaveResp).status()).toBe(200);
      await expect(
        page.getByTestId("probe-config-target-host-value"),
      ).toHaveText("status-probe.example.com");

      // 2. Built-In HA Scheduler (/schedules) — Create, Pause/Enable, Trigger, Runs, Edit, Delete
      await page.goto("/schedules");
      await expect(page.getByTestId("schedules-page")).toBeVisible({
        timeout: 15_000,
      });
      await page.getByTestId("schedules-create-button").click();
      const schedDialog = page.getByTestId("schedule-form-dialog");
      await expect(schedDialog).toBeVisible();
      await schedDialog.getByTestId("schedule-name-input").fill(scheduleName);
      await schedDialog
        .getByTestId("schedule-kind-select")
        .selectOption("active_health_probe");
      await schedDialog.getByTestId("schedule-cron-preset-every15m").click();
      await expect(schedDialog.getByTestId("schedule-cron-input")).toHaveValue(
        "*/15 * * * *",
      );
      await schedDialog
        .getByTestId("schedule-timezone-select")
        .selectOption("Asia/Shanghai");
      await schedDialog
        .getByTestId("schedule-scope-env-select")
        .selectOption(String(targetEnv.id));

      const createSchedResp = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/ops/schedules"),
      );
      await schedDialog.getByTestId("schedule-form-submit").click();
      const schedRespObj = await createSchedResp;
      expect(schedRespObj.status()).toBe(201);
      const createdJob = (await schedRespObj.json()) as { id: number };
      createdScheduleId = createdJob.id;

      const schedRow = page.getByTestId(`schedule-row-${createdScheduleId}`);
      await expect(schedRow).toBeVisible({ timeout: 15_000 });
      await expect(schedRow).toContainText(scheduleName);
      await expect(schedRow).toContainText("Asia/Shanghai");

      // Pause then Re-enable
      const pauseResp = page.waitForResponse(
        (res) =>
          res.request().method() === "PATCH" &&
          res.url().endsWith(`/api/proxy/ops/schedules/${createdScheduleId}`),
      );
      await page
        .getByTestId(`schedule-toggle-button-${createdScheduleId}`)
        .click();
      expect((await pauseResp).status()).toBe(200);
      await expect(
        page.getByTestId(`schedule-enabled-badge-${createdScheduleId}`),
      ).toHaveText("Paused");

      const resumeResp = page.waitForResponse(
        (res) =>
          res.request().method() === "PATCH" &&
          res.url().endsWith(`/api/proxy/ops/schedules/${createdScheduleId}`),
      );
      await page
        .getByTestId(`schedule-toggle-button-${createdScheduleId}`)
        .click();
      expect((await resumeResp).status()).toBe(200);
      await expect(
        page.getByTestId(`schedule-enabled-badge-${createdScheduleId}`),
      ).toHaveText("Enabled");

      // Trigger Now -> 202 queued
      const triggerResp = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res
            .url()
            .endsWith(`/api/proxy/ops/schedules/${createdScheduleId}/trigger`),
      );
      await page
        .getByTestId(`schedule-trigger-button-${createdScheduleId}`)
        .click();
      expect((await triggerResp).status()).toBe(202);
      await expect(page.getByTestId("schedules-feedback")).toContainText(
        scheduleName,
      );

      // Open Recent Runs drawer
      await page
        .getByTestId(`schedule-runs-button-${createdScheduleId}`)
        .click();
      await expect(page.getByTestId("schedule-runs-sheet")).toBeVisible({
        timeout: 15_000,
      });
      await page.keyboard.press("Escape");

      // Edit schedule name
      await page
        .getByTestId(`schedule-edit-button-${createdScheduleId}`)
        .click();
      const editSchedDialog = page.getByTestId("schedule-form-dialog");
      await expect(editSchedDialog).toBeVisible();
      await editSchedDialog
        .getByTestId("schedule-name-input")
        .fill(editedScheduleName);
      const editResp = page.waitForResponse(
        (res) =>
          res.request().method() === "PATCH" &&
          res.url().endsWith(`/api/proxy/ops/schedules/${createdScheduleId}`),
      );
      await editSchedDialog.getByTestId("schedule-form-submit").click();
      expect((await editResp).status()).toBe(200);
      await expect(schedRow).toContainText(editedScheduleName);

      // 3. Expiry Radar (/expiry-radar) — verify KPIs, scope notice & filters
      await page.goto("/expiry-radar");
      await expect(page.getByTestId("expiry-radar-page")).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId("expiry-radar-scope-notice")).toBeVisible();
      await expect(
        page.getByTestId("expiry-radar-summary-strip"),
      ).toBeVisible();

      const radarFilterResp = page.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          res.url().includes("/api/proxy/ops/expiry-radar") &&
          res.url().includes("itemKind=tls_cert"),
      );
      await page.getByTestId("expiry-filter-kind").selectOption("tls_cert");
      expect((await radarFilterResp).status()).toBe(200);

      const radarHorizonResp = page.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          res.url().includes("/api/proxy/ops/expiry-radar") &&
          res.url().includes("horizonDays=60"),
      );
      await page.getByTestId("expiry-filter-horizon").selectOption("60");
      expect((await radarHorizonResp).status()).toBe(200);

      // 4. Company Service Status (/status) — Admin curates published component
      await page.goto("/status");
      await expect(page.getByTestId("status-overview-page")).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId("status-overall-banner")).toBeVisible();

      await page.getByTestId("status-manage-components-button").click();
      const manageSheet = page.getByTestId("status-manage-components-sheet");
      await expect(manageSheet).toBeVisible({ timeout: 15_000 });
      await manageSheet.getByTestId("status-component-add-button").click();
      await manageSheet
        .getByTestId("status-component-resource-select")
        .selectOption(String(createdSvcId));
      await manageSheet
        .getByTestId("status-component-display-name-input")
        .fill(componentDisplayName);
      await manageSheet
        .getByTestId("status-component-group-input")
        .fill(componentGroup);
      await manageSheet
        .getByTestId("status-component-description-input")
        .fill("Stakeholder-safe checkout pipeline");
      await manageSheet
        .getByTestId("status-component-published-checkbox")
        .check();

      const createCompResp = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/admin/status-page/components"),
      );
      await manageSheet.getByTestId("status-component-submit").click();
      const compRespObj = await createCompResp;
      expect(compRespObj.status()).toBe(201);
      const createdComp = (await compRespObj.json()) as { id: number };
      createdComponentId = createdComp.id;

      await page.keyboard.press("Escape");
      await expect(
        page.getByTestId(`status-component-row-${createdComponentId}`),
      ).toContainText(componentDisplayName, { timeout: 15_000 });

      // 5. Create incident with sensitive raw title, then publish curated stakeholder update via /incidents/:id
      const incident = await apiFetch<{ id: number; incidentKey: string }>(
        "/incidents",
        {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({
            title: internalIncidentTitle,
            summary: "Raw internal alert details 10.250.99.1",
            severity: "p2",
            resourceId: createdSvcId,
          }),
        },
      );
      createdIncidentId = incident.id;

      await page.goto(`/incidents/${createdIncidentId}`);
      await expect(
        page.getByTestId("incident-status-updates-panel"),
      ).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("incident-status-update-create-button").click();
      const updDialog = page.getByTestId("incident-status-update-dialog");
      await expect(updDialog).toBeVisible();
      await updDialog
        .getByTestId("status-update-impact-select")
        .selectOption("major");
      await updDialog
        .getByTestId("status-update-headline-input")
        .fill(curatedHeadline);
      await updDialog
        .getByTestId("status-update-message-input")
        .fill(curatedMessage);

      const postUpdResp = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res
            .url()
            .endsWith(`/api/proxy/incidents/${createdIncidentId}/status-updates`),
      );
      await updDialog.getByTestId("status-update-submit").click();
      const updRespObj = await postUpdResp;
      expect(updRespObj.status()).toBe(201);
      const createdUpd = (await updRespObj.json()) as { id: number };
      createdIncidentPublishedUpdateId = createdUpd.id;

      await expect(
        page.getByTestId(`incident-status-update-row-${createdUpd.id}`),
      ).toContainText(curatedHeadline);

      // 6. Independent Viewer Chromium context: verify strict read-only & zero raw leakage on /status, /schedules, /expiry-radar, /incidents/:id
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
        await loginViaUI(viewerPage, {
          email: viewerEmail,
          password: viewerPassword,
        });

        // Viewer on /status: sees curated update & published component, ZERO Manage Components button, ZERO raw internal title
        await viewerPage.goto("/status");
        await expect(
          viewerPage.getByTestId("status-overview-page"),
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          viewerPage.getByTestId("status-manage-components-button"),
        ).toHaveCount(0);
        await expect(
          viewerPage.getByTestId(`status-component-row-${createdComponentId}`),
        ).toContainText(componentDisplayName);
        await expect(
          viewerPage.getByTestId("status-active-incidents-list"),
        ).toContainText(curatedHeadline);
        const statusBodyText = await viewerPage
          .getByTestId("status-overview-page")
          .innerText();
        expect(statusBodyText).not.toContain(internalIncidentTitle);
        expect(statusBodyText).not.toContain("10.250.99.1");

        // Viewer on /schedules: strictly read-only
        await viewerPage.goto("/schedules");
        await expect(
          viewerPage.getByTestId("schedules-viewer-notice"),
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          viewerPage.getByTestId("schedules-create-button"),
        ).toHaveCount(0);
        await expect(
          viewerPage.getByTestId(`schedule-trigger-button-${createdScheduleId}`),
        ).toHaveCount(0);
        await expect(
          viewerPage.getByTestId(`schedule-edit-button-${createdScheduleId}`),
        ).toHaveCount(0);

        // Viewer on /expiry-radar: scope-isolated notice
        await viewerPage.goto("/expiry-radar");
        await expect(
          viewerPage.getByTestId("expiry-radar-scope-notice"),
        ).toContainText("Scope-isolated view", { timeout: 15_000 });

        // Viewer on /incidents/:id: read-only stakeholder updates
        await viewerPage.goto(`/incidents/${createdIncidentId}`);
        await expect(
          viewerPage.getByTestId("incident-status-updates-viewer-hint"),
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          viewerPage.getByTestId("incident-status-update-create-button"),
        ).toHaveCount(0);

        assertClean(viewerConsole, viewerNetwork);
      } finally {
        await viewerContext.close();
      }

      // 7. Editor on workspace-wide incident (resourceId == null): draft-only enforcement
      const wsIncident = await apiFetch<{ id: number; incidentKey: string }>(
        "/incidents",
        {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({
            title: `Workspace Wide Notice ${suffix}`,
            summary: "Uncorrelated workspace incident",
            severity: "p3",
            environmentId: targetEnv.id,
          }),
        },
      );
      createdWorkspaceIncidentId = wsIncident.id;

      const wsAdminPublished = await apiFetch<{ id: number }>(
        `/incidents/${createdWorkspaceIncidentId}/status-updates`,
        {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({
            statusPhase: "monitoring",
            impactLevel: "minor",
            headline: `Workspace Admin Published ${suffix}`,
            message: "Published workspace-wide update owned by global admin.",
            isPublished: true,
          }),
        },
      );
      wsAdminPublishedUpdateId = wsAdminPublished.id;

      const editorContext = await page.context().browser()!.newContext({
        baseURL: origin,
      });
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
        await loginViaUI(editorPage, "editor");
        await editorPage.goto(`/incidents/${createdWorkspaceIncidentId}`);
        await expect(
          editorPage.getByTestId("incident-status-updates-workspace-draft-notice"),
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          editorPage.getByTestId(
            `incident-status-update-row-${wsAdminPublished.id}`,
          ),
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          editorPage.getByTestId(
            `incident-status-update-edit-${wsAdminPublished.id}`,
          ),
        ).toHaveCount(0);
        await expect(
          editorPage.getByTestId(
            `incident-status-update-toggle-${wsAdminPublished.id}`,
          ),
        ).toHaveCount(0);
        await editorPage
          .getByTestId("incident-status-update-create-button")
          .click();
        const wsDialog = editorPage.getByTestId("incident-status-update-dialog");
        await expect(
          wsDialog.getByTestId("status-update-published-checkbox"),
        ).toBeDisabled();
        await expect(
          wsDialog.getByTestId("status-update-published-checkbox"),
        ).not.toBeChecked();
        await wsDialog
          .getByTestId("status-update-headline-input")
          .fill(`Editor Draft Only ${suffix}`);
        await wsDialog
          .getByTestId("status-update-message-input")
          .fill("Unpublished workspace draft by editor.");
        const draftResp = editorPage.waitForResponse(
          (res) =>
            res.request().method() === "POST" &&
            res
              .url()
              .endsWith(
                `/api/proxy/incidents/${createdWorkspaceIncidentId}/status-updates`,
              ),
        );
        await wsDialog.getByTestId("status-update-submit").click();
        expect((await draftResp).status()).toBe(201);
        assertClean(editorConsole, editorNetwork);
      } finally {
        await editorContext.close();
      }
      await apiFetch(
        `/incidents/${createdWorkspaceIncidentId}/status-updates/${wsAdminPublished.id}`,
        {
          method: "PATCH",
          token: adminToken,
          body: JSON.stringify({ isPublished: false }),
        },
      );
      wsAdminPublishedUpdateId = null;

      // 8. Admin retracts stakeholder update -> await loaded GET /status/overview before asserting absence
      await page.goto(`/incidents/${createdIncidentId}`);
      const retractResp = page.waitForResponse(
        (res) =>
          res.request().method() === "PATCH" &&
          res
            .url()
            .endsWith(
              `/api/proxy/incidents/${createdIncidentId}/status-updates/${createdUpd.id}`,
            ),
      );
      await page
        .getByTestId(`incident-status-update-toggle-${createdUpd.id}`)
        .click();
      expect((await retractResp).status()).toBe(200);
      createdIncidentPublishedUpdateId = null;
      await expect(
        page.getByTestId(`incident-status-update-pub-badge-${createdUpd.id}`),
      ).toHaveText("Draft / Retracted");

      const statusOverviewReload = page.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          res.url().endsWith("/api/proxy/status/overview"),
      );
      await page.goto("/status");
      expect((await statusOverviewReload).status()).toBe(200);
      await expect(page.getByTestId("status-overall-banner")).toBeVisible({
        timeout: 15_000,
      });
      await expect(
        page.getByTestId("status-overview-page"),
      ).not.toContainText(curatedHeadline);
      await expect(
        page.getByTestId("status-overview-page"),
      ).not.toContainText(`Editor Draft Only ${suffix}`);

      // 8. Admin deletes the scheduled job via UI
      await page.goto("/schedules");
      await page
        .getByTestId(`schedule-delete-button-${createdScheduleId}`)
        .click();
      const delSchedResp = page.waitForResponse(
        (res) =>
          res.request().method() === "DELETE" &&
          res.url().endsWith(`/api/proxy/ops/schedules/${createdScheduleId}`),
      );
      await page.getByTestId("schedule-delete-confirm").click();
      expect((await delSchedResp).status()).toBe(204);
      createdScheduleId = null;

      // 9. Bilingual zh-CN verification across all 3 new surfaces
      await page.context().addCookies([
        {
          name: "controlhub.locale",
          value: "zh-CN",
          domain: "localhost",
          path: "/",
        },
      ]);

      await page.goto("/schedules");
      await expect(
        page.getByRole("heading", { name: "定时运维任务", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.goto("/expiry-radar");
      await expect(
        page.getByRole("heading", { name: "到期雷达", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.goto("/status");
      await expect(
        page.getByRole("heading", { name: "企业服务状态页", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      assertClean(consoleMessages, networkErrors);
    } finally {
      const cleanupErrors: string[] = [];
      const runCleanup = async (label: string, fn: () => Promise<unknown>) => {
        try {
          await fn();
        } catch (err) {
          cleanupErrors.push(
            `${label}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      };

      if (createdScheduleId !== null) {
        await runCleanup("delete schedule", () =>
          apiFetch(`/ops/schedules/${createdScheduleId}`, {
            method: "DELETE",
            token: adminToken,
          }),
        );
      }
      if (createdComponentId !== null) {
        await runCleanup("delete status component", () =>
          apiFetch(`/admin/status-page/components/${createdComponentId}`, {
            method: "DELETE",
            token: adminToken,
          }),
        );
      }
      if (
        createdIncidentId !== null &&
        createdIncidentPublishedUpdateId !== null
      ) {
        await runCleanup("retract service incident status update", () =>
          apiFetch(
            `/incidents/${createdIncidentId}/status-updates/${createdIncidentPublishedUpdateId}`,
            {
              method: "PATCH",
              token: adminToken,
              body: JSON.stringify({ isPublished: false }),
            },
          ),
        );
      }
      if (
        createdWorkspaceIncidentId !== null &&
        wsAdminPublishedUpdateId !== null
      ) {
        await runCleanup("retract workspace incident status update", () =>
          apiFetch(
            `/incidents/${createdWorkspaceIncidentId}/status-updates/${wsAdminPublishedUpdateId}`,
            {
              method: "PATCH",
              token: adminToken,
              body: JSON.stringify({ isPublished: false }),
            },
          ),
        );
      }
      if (createdIncidentId !== null) {
        await runCleanup("resolve service incident", () =>
          apiFetch(`/incidents/${createdIncidentId}/resolve`, {
            method: "POST",
            token: adminToken,
            body: JSON.stringify({ note: "e2e cleanup" }),
          }),
        );
      }
      if (createdWorkspaceIncidentId !== null) {
        await runCleanup("resolve workspace incident", () =>
          apiFetch(`/incidents/${createdWorkspaceIncidentId}/resolve`, {
            method: "POST",
            token: adminToken,
            body: JSON.stringify({ note: "e2e cleanup" }),
          }),
        );
      }
      if (createdSvcId !== null) {
        await runCleanup("delete probe config", () =>
          apiFetch(`/resources/${createdSvcId}/probe-config`, {
            method: "DELETE",
            token: adminToken,
          }),
        );
        await runCleanup("archive service CI", () =>
          archiveTestResource(adminToken, createdSvcId!),
        );
      }
      if (createdViewerId !== null) {
        await runCleanup("deactivate viewer user", () =>
          apiFetch(`/admin/users/${createdViewerId}`, {
            method: "PATCH",
            token: adminToken,
            body: JSON.stringify({ isActive: false }),
          }),
        );
      }
      expect(cleanupErrors, "E2E teardown errors").toEqual([]);
    }
  });
});
