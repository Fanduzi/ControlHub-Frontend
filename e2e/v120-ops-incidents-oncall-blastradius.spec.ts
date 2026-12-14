import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import {
  apiFetch,
  archiveTestResource,
  createTestRelation,
  createTestResource,
  defaultResourceInput,
  deleteTestRelation,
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

const PROBE_API_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ?? "http://localhost:3100";

test.describe("v1.2.0 Company Ops: Incidents, On-Call, Alert Integrations, Blast Radius & Probe Config", () => {
  test("runs end-to-end Alertmanager intake -> Incident lifecycle & silences -> On-Call & Escalation -> Blast Radius & Probe Config -> zh-CN parity", async ({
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
    const teamSlug = `e2e-v120-${suffix}`;
    const teamName = `E2E V120 Team ${suffix}`;
    const integrationName = `E2E Alertmanager ${suffix}`;
    const alertTitle = `E2E HighLatency ${suffix}`;
    const scheduleName = `E2E SRE Primary ${suffix}`;
    const policyName = `E2E Default Escalation ${suffix}`;
    const silenceName = `E2E Maintenance ${suffix}`;

    let createdTeamId: number | null = null;
    let createdDbId: number | null = null;
    let createdSvcId: number | null = null;
    let createdRelationId: number | null = null;
    let createdIntegrationId: number | null = null;
    let createdScheduleId: number | null = null;
    let createdPolicyId: number | null = null;

    try {
      // Seed baseline team (with admin member), environment lookup, and DB <- Service topology
      const [envsRes, usersRes] = await Promise.all([
        apiFetch<{ items: Array<{ id: number; slug: string; name: string }> }>(
          "/environments",
          { token: adminToken },
        ),
        apiFetch<{
          items: Array<{
            id: number;
            email: string;
            role: string;
            isActive: boolean;
          }>;
        }>("/admin/users", { token: adminToken }),
      ]);
      const primaryEnv = envsRes.items[0];
      expect(primaryEnv).toBeDefined();
      const adminUser = usersRes.items.find(
        (u) => u.role === "admin" && u.isActive,
      );
      expect(adminUser).toBeDefined();

      const team = await apiFetch<{ id: number; slug: string; name: string }>(
        "/admin/teams",
        {
          method: "POST",
          token: adminToken,
          body: JSON.stringify({
            slug: teamSlug,
            name: teamName,
            description: "Automated v1.2.0 E2E team",
          }),
        },
      );
      createdTeamId = team.id;

      await apiFetch(`/admin/teams/${team.id}/members/${adminUser!.id}`, {
        method: "PUT",
        token: adminToken,
        body: JSON.stringify({ role: "lead" }),
      });

      const dbName = testResourceName("v120-db");
      const svcName = testResourceName("v120-svc");

      const dbRes = await createTestResource(
        adminToken,
        defaultResourceInput({
          resourceType: "database_cluster",
          resourceSubtype: "mysql",
          environmentId: primaryEnv.id,
          name: dbName,
          displayName: `E2E DB ${suffix}`,
          profile: {
            engine: "mysql",
            primaryEndpoint: `${dbName}.internal:3306`,
          },
        }),
      );
      createdDbId = dbRes.id;

      const svcRes = await createTestResource(
        adminToken,
        defaultResourceInput({
          resourceType: "service",
          resourceSubtype: "api",
          environmentId: primaryEnv.id,
          name: svcName,
          displayName: `E2E Service ${suffix}`,
          profile: {
            systemName: svcName,
          },
        }),
      );
      createdSvcId = svcRes.id;

      const rel = await createTestRelation(adminToken, svcRes.id, {
        toResourceId: dbRes.id,
        relationType: "depends_on",
      });
      createdRelationId = rel.id;

      // Sign in via real UI form
      await loginViaUI(page, "admin");

      // 1. Alert Integrations Admin UI: create Alertmanager integration & capture one-time chai_ secret
      await page.goto("/settings/alert-integrations");
      await expect(
        page.getByRole("heading", { name: "Alert integrations", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.getByTestId("alert-integration-create-button").click();
      const intDialog = page.getByTestId("alert-integration-form-dialog");
      await expect(intDialog).toBeVisible();
      await intDialog
        .getByTestId("alert-integration-name-input")
        .fill(integrationName);
      await intDialog
        .getByTestId("alert-integration-provider-select")
        .selectOption("alertmanager");
      await intDialog
        .getByTestId("alert-integration-default-env-select")
        .selectOption(String(primaryEnv.id));
      await intDialog
        .getByTestId("alert-integration-default-team-select")
        .selectOption(String(team.id));
      await intDialog.getByTestId("alert-integration-submit").click();

      const secretDialog = page.getByTestId("alert-integration-secret-dialog");
      await expect(secretDialog).toBeVisible({ timeout: 15_000 });

      const revealedSecret = (
        await secretDialog
          .getByTestId("alert-integration-revealed-secret")
          .innerText()
      ).trim();
      const revealedUrl = (
        await secretDialog
          .getByTestId("alert-integration-intake-url")
          .innerText()
      ).trim();
      expect(revealedSecret.startsWith("chai_")).toBe(true);
      expect(revealedUrl).toContain("/api/v1/alert-webhooks/");

      await expect(
        secretDialog.getByTestId("alert-integration-secret-done"),
      ).toBeDisabled();
      await secretDialog.getByTestId("alert-integration-secret-ack").check();
      await secretDialog.getByTestId("alert-integration-secret-done").click();
      await expect(secretDialog).toBeHidden({ timeout: 10_000 });

      const listInts = await apiFetch<{
        items: Array<{ id: number; name: string; intakePath: string }>;
      }>("/admin/alert-integrations", { token: adminToken });
      const createdInt = listInts.items.find((i) => i.name === integrationName);
      expect(createdInt).toBeDefined();
      createdIntegrationId = createdInt!.id;

      // 2. Send a real Alertmanager webhook POST to the live backend intake endpoint
      const ingestRes = await fetch(`${PROBE_API_BASE}${createdInt!.intakePath}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${revealedSecret}`,
        },
        body: JSON.stringify({
          version: "4",
          groupKey: `{}:{alertname="${alertTitle}"}`,
          status: "firing",
          alerts: [
            {
              status: "firing",
              labels: {
                alertname: alertTitle,
                severity: "critical",
                environment: primaryEnv.slug,
                service: svcName,
              },
              annotations: {
                summary: `${alertTitle} impacting ${svcName}`,
                description: "Automated v1.2.0 E2E Alertmanager firing alert",
              },
              startsAt: new Date().toISOString(),
              endsAt: "0001-01-01T00:00:00Z",
            },
          ],
        }),
      });
      expect(ingestRes.status).toBe(200);
      const ingestBody = (await ingestRes.json()) as {
        incidentsCreated: number;
        incidentKeys: string[];
      };
      expect(ingestBody.incidentsCreated).toBe(1);
      expect(ingestBody.incidentKeys.length).toBe(1);
      const incidentKey = ingestBody.incidentKeys[0];

      // 3. Incident Command Center: locate incident, inspect detail, add note, Acknowledge -> Mitigate -> Resolve
      await page.goto("/incidents");
      await expect(
        page.getByRole("heading", { name: "Incident command center", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      const incidentLink = page.getByRole("link", { name: incidentKey });
      await expect(incidentLink).toBeVisible({ timeout: 15_000 });
      await incidentLink.click();

      await expect(page.getByTestId("incident-detail-page")).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId("incident-correlated-ci-link")).toContainText(
        `E2E Service ${suffix}`,
      );
      await expect(page.getByTestId("incident-alerts-table")).toContainText(
        alertTitle,
      );

      // Add timeline note
      await page
        .getByTestId("incident-note-input")
        .fill(`E2E triage note ${suffix}`);
      await page.getByTestId("incident-note-submit").click();
      await expect(page.getByTestId("incident-timeline-panel")).toContainText(
        `E2E triage note ${suffix}`,
        { timeout: 15_000 },
      );

      // Acknowledge -> Mitigate -> Resolve (with P1/P2 postmortem summary)
      await page.getByTestId("incident-action-acknowledge").click();
      await page.getByTestId("incident-transition-confirm").click();
      await expect(page.getByTestId("incident-action-mitigate")).toBeVisible({
        timeout: 15_000,
      });

      await page.getByTestId("incident-action-mitigate").click();
      await page.getByTestId("incident-transition-confirm").click();
      await expect(page.getByTestId("incident-action-resolve")).toBeVisible({
        timeout: 15_000,
      });

      await page.getByTestId("incident-action-resolve").click();
      const resolveDialog = page.getByTestId("incident-transition-dialog");
      await expect(resolveDialog).toBeVisible();
      const pmInput = resolveDialog.getByTestId(
        "incident-resolve-postmortem-input",
      );
      if (await pmInput.isVisible()) {
        await pmInput.fill(`E2E postmortem summary ${suffix}`);
      }
      await resolveDialog.getByTestId("incident-transition-confirm").click();
      await expect(page.getByTestId("incident-action-reopen")).toBeVisible({
        timeout: 15_000,
      });

      // Alert Silences tab on /incidents
      await page.goto("/incidents");
      await page.getByTestId("incidents-tab-silences").click();
      await expect(page.getByTestId("alert-silences-panel")).toBeVisible({
        timeout: 15_000,
      });
      await page.getByTestId("silence-create-button").click();
      const silenceDialog = page.getByTestId("create-silence-dialog");
      await silenceDialog.getByTestId("silence-name-input").fill(silenceName);
      await silenceDialog
        .getByTestId("silence-team-select")
        .selectOption(String(team.id));
      await silenceDialog
        .getByTestId("silence-reason-input")
        .fill("Automated v1.2.0 E2E silence");
      await silenceDialog.getByTestId("silence-create-submit").click();
      await expect(silenceDialog).toBeHidden({ timeout: 15_000 });

      // Verify silence row renders and expire it immediately
      const silencesRes = await apiFetch<{
        items: Array<{ id: number; name: string }>;
      }>("/alert-silences", { token: adminToken });
      const createdSilence = silencesRes.items.find(
        (s) => s.name === silenceName,
      );
      expect(createdSilence).toBeDefined();
      const silenceRow = page.getByTestId(
        `alert-silence-row-${createdSilence!.id}`,
      );
      await expect(silenceRow).toBeVisible({ timeout: 15_000 });
      await expect(silenceRow).toContainText(silenceName);
      await silenceRow
        .getByTestId(`silence-expire-${createdSilence!.id}`)
        .click();
      await expect(silenceRow).toBeHidden({ timeout: 15_000 });

      // 4. On-Call Schedules & Escalation Policies (/oncall)
      await page.goto("/oncall");
      await expect(
        page.getByRole("heading", {
          name: "On-call schedules & escalation",
          level: 1,
        }),
      ).toBeVisible({ timeout: 15_000 });

      await page.getByTestId("oncall-create-schedule-button").click();
      const schedDialog = page.getByTestId("oncall-schedule-dialog");
      await expect(schedDialog).toBeVisible();
      await schedDialog
        .getByTestId("oncall-schedule-team-select")
        .selectOption(String(team.id));
      await schedDialog
        .getByTestId("oncall-schedule-name-input")
        .fill(scheduleName);
      await schedDialog
        .getByTestId("oncall-schedule-timezone-select")
        .selectOption("Asia/Shanghai");
      // Anchor the rotation 2 days in the past so the schedule always has an
      // active current shift regardless of UTC wall-clock hour (defaults to
      // today 09:00 Asia/Shanghai, which is in the future between 00:00Z-01:00Z).
      const rotationStartDate = new Date(Date.now() - 2 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      await schedDialog
        .getByTestId("oncall-schedule-start-date-input")
        .fill(rotationStartDate);
      await schedDialog
        .getByTestId("oncall-schedule-member-select")
        .selectOption(String(adminUser!.id));
      await schedDialog.getByTestId("oncall-schedule-member-add").click();
      await schedDialog.getByTestId("oncall-schedule-submit").click();
      await expect(schedDialog).toBeHidden({ timeout: 15_000 });

      const schedulesRes = await apiFetch<{
        items: Array<{ id: number; name: string }>;
      }>(`/oncall/schedules?teamId=${team.id}`, { token: adminToken });
      const createdSched = schedulesRes.items.find(
        (s) => s.name === scheduleName,
      );
      expect(createdSched).toBeDefined();
      createdScheduleId = createdSched!.id;

      await expect(
        page.getByTestId(`oncall-current-responder-${createdSched!.id}`),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByTestId(`oncall-segment-${createdSched!.id}-0`),
      ).toBeVisible({ timeout: 15_000 });

      // Add a shift override
      await page.getByTestId(`oncall-add-override-${createdSched!.id}`).click();
      const overrideDialog = page.getByTestId("oncall-override-dialog");
      await expect(overrideDialog).toBeVisible();
      await overrideDialog
        .getByTestId("oncall-override-reason-input")
        .fill(`E2E override ${suffix}`);
      await overrideDialog.getByTestId("oncall-override-submit").click();
      await expect(overrideDialog).toBeHidden({ timeout: 15_000 });
      await expect(
        page.getByText(`E2E override ${suffix}`),
      ).toBeVisible({ timeout: 15_000 });

      // Create an Escalation Policy referencing the new schedule
      await page.getByTestId("oncall-tab-policies").click();
      await page.getByTestId("oncall-create-policy-button").click();
      const policyDialog = page.getByTestId("escalation-policy-dialog");
      await expect(policyDialog).toBeVisible();
      await policyDialog
        .getByTestId("escalation-policy-team-select")
        .selectOption(String(team.id));
      await policyDialog
        .getByTestId("escalation-policy-name-input")
        .fill(policyName);
      await policyDialog
        .getByTestId("escalation-step-type-0")
        .selectOption("oncall_schedule");
      await policyDialog
        .getByTestId("escalation-step-target-0")
        .selectOption(String(createdSched!.id));
      await policyDialog.getByTestId("escalation-policy-submit").click();
      await expect(policyDialog).toBeHidden({ timeout: 15_000 });

      const policiesRes = await apiFetch<{
        items: Array<{ id: number; name: string }>;
      }>(`/escalation-policies?teamId=${team.id}`, { token: adminToken });
      const createdPol = policiesRes.items.find((p) => p.name === policyName);
      expect(createdPol).toBeDefined();
      createdPolicyId = createdPol!.id;
      await expect(
        page.getByTestId(`escalation-policy-card-${createdPol!.id}`),
      ).toContainText(policyName, { timeout: 15_000 });

      // 5. Resource Detail: Probe Config CRUD & Blast Radius Panel
      await page.goto(`/resources/${dbRes.id}`);
      await expect(
        page.getByRole("heading", { name: `E2E DB ${suffix}`, level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      // Configure and then delete a read-only TCP probe config
      await page.getByTestId("probe-config-create-button").click();
      const probeDialog = page.getByTestId("probe-config-dialog");
      await expect(probeDialog).toBeVisible();
      await probeDialog
        .getByTestId("probe-protocol-select")
        .selectOption("tcp");
      await probeDialog.getByTestId("probe-port-input").fill("3306");
      await probeDialog.getByTestId("probe-config-submit").click();
      await expect(probeDialog).toBeHidden({ timeout: 15_000 });
      await expect(
        page.getByTestId("probe-config-protocol-badge"),
      ).toContainText(/tcp/i);

      await page.getByTestId("probe-config-delete-button").click();
      await page.getByTestId("probe-config-delete-confirm").click();
      await expect(
        page.getByTestId("probe-config-create-button"),
      ).toBeVisible({ timeout: 15_000 });

      // Inspect Blast Radius on the DB cluster -> shows dependent service with Manual provenance
      await page.getByTestId("resource-blast-radius-button").click();
      const blastSheet = page.getByTestId("blast-radius-sheet");
      await expect(blastSheet).toBeVisible({ timeout: 15_000 });
      await expect(
        blastSheet.getByTestId("blast-radius-kpi-services"),
      ).toContainText("1");
      await expect(
        blastSheet.getByTestId(`blast-radius-node-${svcRes.id}`),
      ).toContainText(`E2E Service ${suffix}`);
      await expect(
        blastSheet.getByTestId(`blast-radius-node-${svcRes.id}`),
      ).toContainText("Hard outage");
      await expect(
        blastSheet.getByTestId(`blast-radius-node-${svcRes.id}`),
      ).toContainText("Manual");
      await page.keyboard.press("Escape");

      // 6. Bilingual zh-CN rendering check across all new company-ops surfaces
      await page.context().addCookies([
        {
          name: "controlhub.locale",
          value: "zh-CN",
          domain: "localhost",
          path: "/",
        },
      ]);

      await page.goto("/incidents");
      await expect(
        page.getByRole("heading", { name: "事故指挥中心", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.goto("/oncall");
      await expect(
        page.getByRole("heading", { name: "值班排班与升级策略", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await page.goto("/settings/alert-integrations");
      await expect(
        page.getByRole("heading", { name: "告警集成", level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      assertClean(consoleMessages, networkErrors);
    } finally {
      if (createdPolicyId !== null) {
        await apiFetch(`/escalation-policies/${createdPolicyId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
      if (createdScheduleId !== null) {
        await apiFetch(`/oncall/schedules/${createdScheduleId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
      if (createdIntegrationId !== null) {
        await apiFetch(`/admin/alert-integrations/${createdIntegrationId}`, {
          method: "PATCH",
          token: adminToken,
          body: JSON.stringify({ isActive: false }),
        }).catch(() => {});
      }
      if (createdRelationId !== null) {
        await deleteTestRelation(adminToken, createdRelationId).catch(() => {});
      }
      if (createdSvcId !== null) {
        await archiveTestResource(
          adminToken,
          createdSvcId,
          "v1.2.0 e2e cleanup",
        ).catch(() => {});
      }
      if (createdDbId !== null) {
        await archiveTestResource(
          adminToken,
          createdDbId,
          "v1.2.0 e2e cleanup",
        ).catch(() => {});
      }
      if (createdTeamId !== null) {
        await apiFetch(`/admin/teams/${createdTeamId}`, {
          method: "DELETE",
          token: adminToken,
        }).catch(() => {});
      }
    }
  });
});
