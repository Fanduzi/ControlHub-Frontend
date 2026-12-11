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

test.describe("v1.4.0 Service SLOs, BYOA SRE Handoff & Draft Promote, IM Callbacks, CI Integrations & Cloud Discovery", () => {
  test("verifies Service SLOs zero-denominator gauge + cloud filter -> Incident BYOA handoff & personal postmortem draft promote/discard -> IM callbacks + identities + Vault rewrap -> CI one-time chci_ secret -> personal scopes & zh-CN", async ({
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
    const sloName = `E2E Probe SLO ${suffix}`;
    const imChannelName = `E2E Slack Staging ${suffix}`;
    const imTenantId = `T_E2E_${suffix}`;
    const imExternalUserId = `U_E2E_${suffix}`;
    const ciName = `E2E GitHub Staging ${suffix}`;
    const draftSummary = `E2E personal draft summary ${suffix}`;
    const draftRootCause = `E2E connection pool exhaustion ${suffix}`;
    const draftActions = `E2E add pool saturation alert ${suffix}`;

    let createdSvcId: number | null = null;
    let createdIncidentId: number | null = null;
    let createdSloId: number | null = null;
    let createdImCallbackId: number | null = null;
    let createdImIdentityId: number | null = null;
    let createdCiIntegrationId: number | null = null;

    try {
      const envsRes = await apiFetch<{
        items: Array<{ id: number; slug: string; name: string; tier?: string }>;
      }>("/environments", { token: adminToken });
      const stagingEnv =
        envsRes.items.find((e) => e.tier === "staging" || e.slug === "staging") ??
        envsRes.items.find((e) => e.tier !== "production") ??
        envsRes.items[0];
      expect(stagingEnv).toBeDefined();

      const svcName = testResourceName("v140-svc");
      const svcRes = await createTestResource(
        adminToken,
        defaultResourceInput({
          resourceType: "service",
          resourceSubtype: "api",
          environmentId: stagingEnv.id,
          name: svcName,
          displayName: `E2E V140 Service ${suffix}`,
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
            title: `E2E V140 Incident ${suffix}`,
            summary: "Verifying BYOA Agent Handoff and personal postmortem draft promotion",
            severity: "p2",
            resourceId: svcRes.id,
            environmentId: stagingEnv.id,
          }),
        },
      );
      createdIncidentId = incident.id;

      // 1. Admin signs in via UI -> /sre-dashboard: create Service SLO & verify zero-denominator honest gauge + cloud filter
      await loginViaUI(page, "admin");
      await page.goto("/sre-dashboard");
      await expect(page.getByTestId("sre-slos-panel")).toBeVisible({
        timeout: 15_000,
      });

      await page.getByTestId("sre-slo-create-button").click();
      const sloDialog = page.getByTestId("service-slo-form-dialog");
      await expect(sloDialog).toBeVisible();
      await sloDialog
        .getByTestId("slo-service-select")
        .selectOption(String(svcRes.id));
      await sloDialog.getByTestId("slo-name-input").fill(sloName);
      await sloDialog
        .getByTestId("slo-sli-kind-select")
        .selectOption("probe_availability");
      await sloDialog.getByTestId("slo-target-input").fill("99.9");
      await sloDialog.getByTestId("slo-window-select").selectOption("30");

      const createSloRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/ops/slos"),
      );
      await sloDialog.getByTestId("service-slo-form-submit").click();
      const createSloResp = await createSloRespPromise;
      expect(createSloResp.status()).toBe(201);
      const createdSlo = (await createSloResp.json()) as { id: number };
      createdSloId = createdSlo.id;

      await expect(sloDialog).toBeHidden({ timeout: 15_000 });
      const sloGauge = page.getByTestId(`sre-slo-gauge-${createdSlo.id}`);
      await expect(sloGauge).toBeVisible({ timeout: 15_000 });
      await expect(sloGauge).toHaveAttribute("data-status", "no_data");
      await expect(
        sloGauge.getByTestId("slo-budget-no-data"),
      ).toHaveText("No data");
      await expect(sloGauge.getByTestId("slo-current-sli")).toHaveText("—");
      await expect(sloGauge).not.toContainText("100%");

      // Cloud source filter on Auto-Discovery Runs
      const cloudDiscoveryPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          res.url().includes("/api/proxy/ops/discovery-runs") &&
          res.url().includes("source=cloud"),
      );
      await page
        .getByTestId("discovery-runs-source-filter")
        .selectOption("cloud");
      const cloudDiscoveryResp = await cloudDiscoveryPromise;
      expect(cloudDiscoveryResp.status()).toBe(200);

      // 2. /incidents/:id: BYOA Agent Handoff JSON envelope + Personal Postmortem Draft save -> reload -> Promote -> Discard
      await page.goto(`/incidents/${incident.id}`);
      const handoffCard = page.getByTestId("incident-agent-handoff-card");
      await expect(handoffCard).toBeVisible({ timeout: 15_000 });
      await handoffCard.getByTestId("incident-handoff-toggle-json").click();
      const jsonPreview = handoffCard.getByTestId("incident-handoff-json-preview");
      await expect(jsonPreview).toBeVisible();
      await expect(jsonPreview).toContainText('"schema": "controlhub.agent-context/v1"');
      await expect(jsonPreview).toContainText('"kind": "incident"');
      await expect(jsonPreview).toContainText(incident.incidentKey);
      await expect(jsonPreview).toContainText("save_postmortem_draft");

      // Save personal draft via UI
      await page.getByTestId("postmortem-draft-open-editor").click();
      await page.getByTestId("postmortem-draft-summary-input").fill(draftSummary);
      await page
        .getByTestId("postmortem-draft-root-cause-input")
        .fill(draftRootCause);
      await page
        .getByTestId("postmortem-draft-action-items-input")
        .fill(draftActions);

      const upsertDraftRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "PUT" &&
          res
            .url()
            .endsWith(`/api/proxy/incidents/${incident.id}/postmortem-draft`),
      );
      await page.getByTestId("postmortem-draft-save-button").click();
      expect((await upsertDraftRespPromise).status()).toBe(200);

      const compareBanner = page.getByTestId("postmortem-draft-compare-banner");
      await expect(compareBanner).toBeVisible({ timeout: 15_000 });
      await expect(compareBanner).toContainText(draftSummary);

      // Reload & pull persisted draft via GET
      await page.reload();
      await expect(page.getByTestId("incident-detail-page")).toBeVisible({
        timeout: 15_000,
      });
      const getDraftRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          res
            .url()
            .endsWith(`/api/proxy/incidents/${incident.id}/postmortem-draft`),
      );
      await page.getByTestId("postmortem-draft-check-button").click();
      expect((await getDraftRespPromise).status()).toBe(200);
      await expect(compareBanner).toBeVisible({ timeout: 15_000 });

      // Human 1-click Promote to Postmortem -> shared postmortem updates immediately
      const promoteRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res
            .url()
            .endsWith(
              `/api/proxy/incidents/${incident.id}/postmortem-draft/promote`,
            ),
      );
      await compareBanner.getByTestId("postmortem-draft-promote").click();
      expect((await promoteRespPromise).status()).toBe(200);

      await expect(
        page.getByTestId("postmortem-draft-promoted-status"),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("postmortem-summary-input")).toHaveValue(
        draftSummary,
        { timeout: 15_000 },
      );
      await expect(page.getByTestId("postmortem-root-cause-input")).toHaveValue(
        draftRootCause,
      );
      await expect(
        page.getByTestId("postmortem-action-items-input"),
      ).toHaveValue(draftActions);

      // Save another personal draft and verify Discard (DELETE)
      await page.getByTestId("postmortem-draft-open-editor").click();
      await page
        .getByTestId("postmortem-draft-summary-input")
        .fill(`Disposable draft ${suffix}`);
      await page.getByTestId("postmortem-draft-save-button").click();
      await expect(compareBanner).toBeVisible({ timeout: 15_000 });
      const deleteDraftRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "DELETE" &&
          res
            .url()
            .endsWith(`/api/proxy/incidents/${incident.id}/postmortem-draft`),
      );
      await compareBanner.getByTestId("postmortem-draft-discard").click();
      expect((await deleteDraftRespPromise).status()).toBe(204);
      await expect(compareBanner).toBeHidden({ timeout: 15_000 });

      // 3. /settings/im-callbacks: ADR-7 notice, create IM callback, bind IM identity & Vault Rewrap
      await page.goto("/settings");
      await page.getByTestId("settings-im-callbacks-link").click();
      await expect(page.getByTestId("im-callbacks-page")).toBeVisible({
        timeout: 15_000,
      });
      await expect(
        page.getByTestId("im-callbacks-nonprod-notice"),
      ).toContainText("ADR-7");

      await page.getByTestId("im-callback-create-button").click();
      const imDialog = page.getByTestId("im-callback-form-dialog");
      await expect(imDialog).toBeVisible();
      await imDialog.getByTestId("im-cb-name-input").fill(imChannelName);
      await imDialog.getByTestId("im-cb-provider-select").selectOption("slack");
      await imDialog.getByTestId("im-cb-tenant-input").fill(imTenantId);
      const imSecret = `e2e-slack-signing-secret-${suffix}`;
      await imDialog.getByTestId("im-cb-secret-input").fill(imSecret);

      const createImRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/admin/im-callbacks"),
      );
      await imDialog.getByTestId("im-cb-form-submit").click();
      const createImResp = await createImRespPromise;
      expect(createImResp.status()).toBe(201);
      const createdIm = (await createImResp.json()) as { id: number };
      createdImCallbackId = createdIm.id;

      await expect(imDialog).toBeHidden({ timeout: 15_000 });
      const imRow = page.getByTestId(`im-callback-row-${createdIm.id}`);
      await expect(imRow).toContainText(imChannelName);
      await expect(imRow).not.toContainText(imSecret);

      // Bind user IM identity
      await page.getByTestId("im-identity-create-button").click();
      const idDialog = page.getByTestId("im-identity-form-dialog");
      await expect(idDialog).toBeVisible();
      await idDialog.getByTestId("im-id-provider-select").selectOption("slack");
      await idDialog.getByTestId("im-id-tenant-input").fill(imTenantId);
      await idDialog
        .getByTestId("im-id-ext-user-input")
        .fill(imExternalUserId);
      await idDialog.getByTestId("im-id-handle-input").fill(`@e2e-${suffix}`);

      const createIdRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/admin/im-identities"),
      );
      await idDialog.getByTestId("im-id-form-submit").click();
      const createIdResp = await createIdRespPromise;
      expect(createIdResp.status()).toBe(201);
      const createdIdentity = (await createIdResp.json()) as { id: number };
      createdImIdentityId = createdIdentity.id;

      await expect(idDialog).toBeHidden({ timeout: 15_000 });
      await expect(
        page.getByTestId(`im-identity-row-${createdIdentity.id}`),
      ).toContainText(imExternalUserId);

      // Vault Rewrap on IM callbacks
      await page.getByTestId("im-callbacks-rewrap-button").click();
      const imRewrapRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/admin/im-callbacks/rewrap"),
      );
      await page.getByTestId("im-callbacks-rewrap-confirm").click();
      expect((await imRewrapRespPromise).status()).toBe(200);
      await expect(page.getByTestId("im-callbacks-feedback")).toContainText(
        "Vault rewrap complete",
      );

      // 4. /settings/ci-integrations: create CI integration -> verify one-time chci_ secret appears ONCE & NOT after reload
      await page.goto("/settings/ci-integrations");
      await expect(page.getByTestId("ci-integrations-page")).toBeVisible({
        timeout: 15_000,
      });

      await page.getByTestId("ci-integration-create-button").click();
      const ciDialog = page.getByTestId("ci-integration-form-dialog");
      await expect(ciDialog).toBeVisible();
      await ciDialog.getByTestId("ci-name-input").fill(ciName);
      await ciDialog
        .getByTestId("ci-provider-select")
        .selectOption("github_actions");
      await ciDialog
        .getByTestId("ci-allowed-env-select")
        .selectOption(String(stagingEnv.id));
      await ciDialog
        .getByTestId("ci-source-prefix-input")
        .fill("https://github.com/acme/");
      await ciDialog.getByTestId("ci-auto-incident-checkbox").check();

      const createCiRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/admin/ci-integrations"),
      );
      await ciDialog.getByTestId("ci-form-submit").click();
      const createCiResp = await createCiRespPromise;
      expect(createCiResp.status()).toBe(201);
      const createdCiBody = (await createCiResp.json()) as {
        integration: { id: number; integrationKey: string };
        secret: string;
      };
      createdCiIntegrationId = createdCiBody.integration.id;

      const secretDialog = page.getByTestId("ci-integration-secret-dialog");
      await expect(secretDialog).toBeVisible({ timeout: 15_000 });
      const revealedSecret = (
        await secretDialog
          .getByTestId("ci-integration-revealed-secret")
          .textContent()
      )?.trim();
      expect(revealedSecret).toMatch(/^chci_[0-9a-f]{64}$/);
      expect(revealedSecret).toBe(createdCiBody.secret);
      await expect(
        secretDialog.getByTestId("ci-integration-intake-url"),
      ).toContainText(
        `/api/v1/ci-webhooks/${createdCiBody.integration.integrationKey}`,
      );

      await secretDialog.getByTestId("ci-integration-secret-ack").check();
      await secretDialog.getByTestId("ci-integration-secret-done").click();
      await expect(secretDialog).toBeHidden({ timeout: 15_000 });

      // Reload -> integration row persists, one-time secret is NEVER echoed again
      await page.reload();
      const ciRow = page.getByTestId(
        `ci-integration-row-${createdCiBody.integration.id}`,
      );
      await expect(ciRow).toBeVisible({ timeout: 15_000 });
      await expect(ciRow).toContainText(ciName);
      await expect(
        page.getByTestId("ci-integration-secret-dialog"),
      ).toHaveCount(0);
      const bodyTextAfterReload = await page.locator("body").innerText();
      expect(bodyTextAfterReload).not.toContain(createdCiBody.secret);

      // Vault Rewrap on CI integrations
      await page.getByTestId("ci-integrations-rewrap-button").click();
      const ciRewrapRespPromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/proxy/admin/ci-integrations/rewrap"),
      );
      await page.getByTestId("ci-integrations-rewrap-confirm").click();
      expect((await ciRewrapRespPromise).status()).toBe(200);
      await expect(page.getByTestId("ci-integrations-feedback")).toContainText(
        "Vault rewrap complete",
      );

      // 5. /settings/machine-principals: ops:read & postmortem:draft ONLY on personal tokens (ADR-1)
      await page.goto("/settings/machine-principals");
      const personalRegion = page.getByRole("region", {
        name: "My AI query tokens",
      });
      await expect(personalRegion).toBeVisible({ timeout: 15_000 });
      await expect(
        personalRegion.getByRole("checkbox", { name: /^ops:read\b/ }),
      ).toBeVisible();
      await expect(
        personalRegion.getByRole("checkbox", { name: /^postmortem:draft\b/ }),
      ).toBeVisible();
      const serviceScopesGroup = page.getByRole("group", {
        name: "Canonical scopes",
      });
      await expect(serviceScopesGroup).toBeVisible();
      await expect(
        serviceScopesGroup.getByRole("checkbox", { name: /ops:read/ }),
      ).toHaveCount(0);
      await expect(
        serviceScopesGroup.getByRole("checkbox", { name: /postmortem:draft/ }),
      ).toHaveCount(0);

      // 6. Bilingual zh-CN verification across all new v1.4.0 surfaces
      await page.context().addCookies([
        {
          name: "controlhub.locale",
          value: "zh-CN",
          domain: "localhost",
          path: "/",
        },
      ]);

      await page.goto("/sre-dashboard");
      await expect(page.getByTestId("sre-slos-panel")).toContainText(
        "暂无数据",
        { timeout: 15_000 },
      );

      await page.goto("/settings/im-callbacks");
      await expect(
        page.getByRole("heading", { name: "IM 交互审批回调", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.goto("/settings/ci-integrations");
      await expect(
        page.getByRole("heading", { name: "CI/CD Webhook 集成", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      assertClean(consoleMessages, networkErrors);
    } finally {
      if (createdSloId !== null) {
        await apiFetch(`/ops/slos/${createdSloId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
      if (createdImIdentityId !== null) {
        await apiFetch(`/admin/im-identities/${createdImIdentityId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
      if (createdImCallbackId !== null) {
        await apiFetch(`/admin/im-callbacks/${createdImCallbackId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
      if (createdCiIntegrationId !== null) {
        await apiFetch(`/admin/ci-integrations/${createdCiIntegrationId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
      if (createdIncidentId !== null) {
        await apiFetch(`/incidents/${createdIncidentId}/resolve`, {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({ note: "v1.4.0 e2e cleanup" }),
        }).catch(() => {});
      }
      if (createdSvcId !== null) {
        await archiveTestResource(
          adminToken,
          createdSvcId,
          "v1.4.0 e2e cleanup",
        ).catch(() => {});
      }
    }
  });
});
