import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/sre", () => ({
  getSREMetrics: vi.fn(),
  getSRETrends: vi.fn(),
  listDiscoveryRuns: vi.fn(),
  listServiceSLOs: vi.fn(),
  createServiceSLO: vi.fn(),
  updateServiceSLO: vi.fn(),
  deleteServiceSLO: vi.fn(),
}));

vi.mock("@/services/resources", () => ({
  listResources: vi.fn(),
}));

vi.mock("@/services/incidents", () => ({
  getIncident: vi.fn(),
  updateIncidentPostmortem: vi.fn(),
  addIncidentNote: vi.fn(),
  linkIncidentInvestigation: vi.fn(),
  getPostmortemDraft: vi.fn(),
  upsertPostmortemDraft: vi.fn(),
  deletePostmortemDraft: vi.fn(),
  promotePostmortemDraft: vi.fn(),
  getIncidentForensics: vi.fn().mockResolvedValue({
    incidentId: 0,
    resourceId: null,
    resourceName: null,
    resourceType: null,
    resourceRestricted: false,
    wholeInstanceRedacted: false,
    canManualCapture: false,
    cooldownRemainingSec: 0,
    latest: null,
    history: [],
  }),
  captureIncidentForensics: vi.fn(),
}));

vi.mock("@/services/investigations", () => ({
  listInvestigations: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/services/status-page", () => ({
  listIncidentStatusUpdates: vi.fn().mockResolvedValue({ items: [] }),
  createIncidentStatusUpdate: vi.fn(),
  updateIncidentStatusUpdate: vi.fn(),
}));

vi.mock("@/services/im-callbacks", () => ({
  listIMCallbacks: vi.fn(),
  createIMCallback: vi.fn(),
  updateIMCallback: vi.fn(),
  deleteIMCallback: vi.fn(),
  rewrapIMCallbacks: vi.fn(),
  listIMIdentities: vi.fn(),
  createIMIdentity: vi.fn(),
  deleteIMIdentity: vi.fn(),
}));

vi.mock("@/services/ci-integrations", () => ({
  listCIIntegrations: vi.fn(),
  createCIIntegration: vi.fn(),
  updateCIIntegration: vi.fn(),
  deleteCIIntegration: vi.fn(),
  rewrapCIIntegrations: vi.fn(),
}));

vi.mock("@/services/users", () => ({
  listManagedUsers: vi.fn(),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    {
      id: 2,
      name: "Staging",
      slug: "staging",
      tier: "staging",
      description: "",
      createdAt: "",
    },
  ]),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn().mockResolvedValue({
    items: [
      { id: 10, slug: "sre", name: "SRE Core", description: "", ownerId: null, version: 1 },
    ],
  }),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

import { IncidentDetailView } from "@/components/incidents/incident-detail-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { CiIntegrationsPage } from "@/components/settings/ci-integrations/ci-integrations-page";
import { ImCallbacksPage } from "@/components/settings/im-callbacks/im-callbacks-page";
import { DiscoveryRunsPanel } from "@/components/sre/discovery-runs-panel";
import { ServiceSlosPanel } from "@/components/sre/service-slos-panel";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import {
  createCIIntegration,
  listCIIntegrations,
  rewrapCIIntegrations,
} from "@/services/ci-integrations";
import {
  createIMCallback,
  createIMIdentity,
  listIMCallbacks,
  listIMIdentities,
  rewrapIMCallbacks,
} from "@/services/im-callbacks";
import {
  deletePostmortemDraft,
  getIncident,
  getPostmortemDraft,
  promotePostmortemDraft,
  upsertPostmortemDraft,
} from "@/services/incidents";
import { listResources } from "@/services/resources";
import {
  createServiceSLO,
  listDiscoveryRuns,
  listServiceSLOs,
} from "@/services/sre";
import { listManagedUsers } from "@/services/users";
import { MACHINE_PRINCIPAL_SCOPES, PERSONAL_MACHINE_SCOPES } from "@/types/machine-principal";

function renderApp(
  ui: React.ReactNode,
  {
    role = "admin",
    initialEntries = ["/"],
  }: { role?: "admin" | "editor" | "viewer"; initialEntries?: string[] } = {},
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <MemoryRouter initialEntries={initialEntries}>
          <AppNavigationProvider>
            <OperatorSessionProvider
              initialIdentity={{
                email: `${role}@example.com`,
                displayName: role,
                role,
              }}
            >
              {ui}
            </OperatorSessionProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.4.0 Wave 4 Frontend Integrations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders zero-denominator Service SLOs honestly as No data, creates an SLO, and hides mutations for viewer", async () => {
    const user = userEvent.setup();
    vi.mocked(listResources).mockResolvedValue({
      items: [
        {
          id: 55,
          resourceType: "service",
          resourceSubtype: "api",
          name: "checkout-api",
          displayName: "Checkout API",
          environmentId: 2,
          ownerId: 1,
          lifecycleStatus: "running",
          healthStatus: "healthy",
          source: "manual",
          externalId: "",
          labels: {},
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
          archivedAt: null,
          archivedBy: null,
          archiveReason: null,
        },
      ],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.mocked(listServiceSLOs).mockResolvedValue({
      items: [
        {
          id: 9,
          resourceId: 55,
          resourceName: "checkout-api",
          resourceDisplayName: "Checkout API",
          environmentId: 2,
          environmentSlug: "staging",
          environmentName: "Staging",
          environmentTier: "staging",
          ownerId: 1,
          name: "Checkout Probe 99.9%",
          description: "",
          sliKind: "probe_availability",
          targetValue: 99.9,
          windowDays: 30,
          severityFilter: "p1_p2",
          burnRateFastThreshold: 14.4,
          burnRateSlowThreshold: 6,
          isActive: true,
          version: 1,
          createdByUserId: 1,
          updatedByUserId: 1,
          createdAt: "2026-12-10T00:00:00Z",
          updatedAt: "2026-12-10T00:00:00Z",
          evaluation: {
            windowStart: "2026-11-11T00:00:00Z",
            windowEnd: "2026-12-11T00:00:00Z",
            dataStatus: "insufficient_data",
            budgetStatus: "insufficient_data",
            targetMet: null,
            actualPercent: null,
            actualSeconds: null,
            p95Seconds: null,
            attainmentPercent: null,
            budgetRemainingPercent: null,
            burnRate1h: null,
            burnRate6h: null,
            burnRateOverall: null,
            goodCount: 0,
            badCount: 0,
            totalCount: 0,
            unknownCount: 0,
            downtimeSeconds: null,
            observedWindowSeconds: null,
          },
        },
      ],
      pageInfo: {
        page: 1,
        pageSize: 50,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.mocked(createServiceSLO).mockResolvedValue({
      id: 10,
      resourceId: 55,
      resourceName: "checkout-api",
      resourceDisplayName: "Checkout API",
      environmentId: 2,
      environmentSlug: "staging",
      environmentName: "Staging",
      environmentTier: "staging",
      ownerId: 1,
      name: "MTTR 30m",
      description: "",
      sliKind: "incident_mttr",
      targetValue: 1800,
      windowDays: 30,
      severityFilter: "p1_p2",
      burnRateFastThreshold: 14.4,
      burnRateSlowThreshold: 6,
      isActive: true,
      version: 1,
      createdByUserId: 1,
      updatedByUserId: 1,
      createdAt: "2026-12-11T00:00:00Z",
      updatedAt: "2026-12-11T00:00:00Z",
      evaluation: {
        windowStart: "2026-11-11T00:00:00Z",
        windowEnd: "2026-12-11T00:00:00Z",
        dataStatus: "insufficient_data",
        budgetStatus: "insufficient_data",
        targetMet: null,
        actualPercent: null,
        actualSeconds: null,
        p95Seconds: null,
        attainmentPercent: null,
        budgetRemainingPercent: null,
        burnRate1h: null,
        burnRate6h: null,
        burnRateOverall: null,
        goodCount: 0,
        badCount: 0,
        totalCount: 0,
        unknownCount: 0,
        downtimeSeconds: null,
        observedWindowSeconds: null,
      },
    });

    const { unmount } = renderApp(<ServiceSlosPanel />, { role: "editor" });
    const gauge = await screen.findByTestId("sre-slo-gauge-9");
    expect(gauge).toHaveAttribute("data-status", "no_data");
    expect(within(gauge).getByTestId("slo-budget-no-data")).toHaveTextContent("No data");
    expect(within(gauge).getByTestId("slo-current-sli")).toHaveTextContent("—");

    await user.click(screen.getByTestId("sre-slo-create-button"));
    const dialog = screen.getByTestId("service-slo-form-dialog");
    await user.type(within(dialog).getByTestId("slo-name-input"), "MTTR 30m");
    await user.selectOptions(within(dialog).getByTestId("slo-sli-kind-select"), "incident_mttr");
    await user.click(within(dialog).getByTestId("service-slo-form-submit"));
    await waitFor(() =>
      expect(createServiceSLO).toHaveBeenCalledWith(
        expect.objectContaining({
          resourceId: 55,
          name: "MTTR 30m",
          sliKind: "incident_mttr",
          targetValue: 1800,
        }),
      ),
    );
    unmount();

    renderApp(<ServiceSlosPanel />, { role: "viewer" });
    await screen.findByTestId("sre-slo-gauge-9");
    expect(screen.queryByTestId("sre-slo-create-button")).toBeNull();
    expect(screen.queryByTestId("sre-slo-edit-9")).toBeNull();
  });

  it("supports cloud source filter and CloudProviderBadge in DiscoveryRunsPanel", async () => {
    const user = userEvent.setup();
    vi.mocked(listDiscoveryRuns).mockResolvedValue({
      items: [
        {
          id: 4,
          batchScanId: "cloud-aws-1",
          source: "cloud",
          principalName: "cloud-sync-aws-prod",
          machinePrincipalId: 3,
          environmentId: 2,
          environmentName: "Staging",
          collectorScanResult: "complete",
          status: "completed",
          discoveredCount: 12,
          createdCount: 2,
          updatedCount: 10,
          omittedCount: 0,
          skippedCount: 0,
          startedAt: "2026-12-11T00:00:00Z",
          completedAt: "2026-12-11T00:01:00Z",
        },
      ],
      pageInfo: {
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    renderApp(<DiscoveryRunsPanel />);
    const badge = await screen.findByTestId("discovery-run-source-badge-4");
    expect(badge).toHaveAttribute("data-source", "cloud");
    expect(badge).toHaveAttribute("data-vendor", "aws");

    await user.selectOptions(
      screen.getByTestId("discovery-runs-source-filter"),
      "cloud",
    );
    await waitFor(() =>
      expect(listDiscoveryRuns).toHaveBeenLastCalledWith(
        expect.objectContaining({ source: "cloud" }),
        expect.anything(),
      ),
    );
  });

  it("renders IncidentAgentHandoffCard and wires personal postmortem draft save, promote & discard", async () => {
    const user = userEvent.setup();
    const baseIncident = {
      id: 42,
      incidentKey: "INC-20261211-0042",
      integrationId: null,
      title: "Checkout latency spike",
      summary: "p99 > 4s",
      severity: "p2" as const,
      status: "acknowledged" as const,
      source: "manual" as const,
      resourceId: 55,
      scopeEnvironmentId: 2,
      scopeOwnerId: 1,
      owningTeamId: 10,
      assigneeUserId: null,
      correlationSnapshotVersion: 1,
      postmortemSummary: null,
      postmortemRootCause: null,
      postmortemActionItems: null,
      postmortemUpdatedAt: null,
      triggeredAt: "2026-12-11T00:00:00Z",
      acknowledgedAt: "2026-12-11T00:05:00Z",
      mitigatedAt: null,
      resolvedAt: null,
      createdByUserId: 1,
      acknowledgedByUserId: 1,
      resolvedByUserId: null,
      version: 1,
      createdAt: "2026-12-11T00:00:00Z",
      updatedAt: "2026-12-11T00:05:00Z",
      environmentName: "Staging",
      environmentTier: "staging",
      alertCount: 0,
    };

    const baseDetail = {
      incident: baseIncident,
      alerts: [],
      timeline: [],
      resource: {
        id: 55,
        restricted: false,
        name: "checkout-api",
        displayName: "Checkout API",
        resourceType: "service",
        environmentId: 2,
        environmentName: "Staging",
      },
      owningTeam: null,
      topologySummary: null,
      deploymentReceipts: [],
      linkedInvestigation: null,
      linkedInvestigations: [],
      links: [],
      suggestedRunbooks: [
        {
          id: 8,
          slug: "restart-checkout",
          name: "Restart Checkout",
          actionKind: "webhook_call",
          requiresApproval: true,
          publishedVersion: 1,
          matchReason: "resourceType",
        },
      ],
    };
    const promotedIncident = {
      ...baseIncident,
      postmortemSummary: "AI drafted summary",
      postmortemRootCause: "Connection leak",
      postmortemActionItems: "Add pool guard",
      postmortemUpdatedAt: "2026-12-11T01:05:00Z",
    };
    vi.mocked(getIncident)
      .mockResolvedValueOnce(baseDetail)
      .mockResolvedValue({
        ...baseDetail,
        incident: promotedIncident,
      });

    vi.mocked(upsertPostmortemDraft).mockResolvedValue({
      id: 1,
      incidentId: 42,
      ownerUserId: 1,
      summary: "AI drafted summary",
      rootCause: "Connection leak",
      actionItems: "Add pool guard",
      actorMachinePrincipalId: null,
      status: "draft",
      promotedAt: null,
      createdAt: "2026-12-11T01:00:00Z",
      updatedAt: "2026-12-11T01:00:00Z",
    });

    vi.mocked(promotePostmortemDraft).mockResolvedValue({
      incident: promotedIncident,
      draft: {
        id: 1,
        incidentId: 42,
        ownerUserId: 1,
        summary: "AI drafted summary",
        rootCause: "Connection leak",
        actionItems: "Add pool guard",
        actorMachinePrincipalId: null,
        status: "promoted",
        promotedAt: "2026-12-11T01:05:00Z",
        createdAt: "2026-12-11T01:00:00Z",
        updatedAt: "2026-12-11T01:05:00Z",
      },
    });
    vi.mocked(deletePostmortemDraft).mockResolvedValue(undefined);
    vi.mocked(getPostmortemDraft).mockResolvedValue(null);

    renderApp(
      <Routes>
        <Route path="/incidents/:id" element={<IncidentDetailView />} />
      </Routes>,
      { role: "editor", initialEntries: ["/incidents/42"] },
    );

    const handoffCard = await screen.findByTestId("incident-agent-handoff-card");
    await user.click(within(handoffCard).getByTestId("incident-handoff-toggle-json"));
    const jsonPreview = within(handoffCard).getByTestId("incident-handoff-json-preview");
    expect(jsonPreview).toHaveTextContent('"schema": "controlhub.agent-context/v1"');
    expect(jsonPreview).toHaveTextContent('"kind": "incident"');
    expect(jsonPreview).toHaveTextContent("restart-checkout");
    // Does not fire unsolicited GET /postmortem-draft on mount
    expect(getPostmortemDraft).not.toHaveBeenCalled();

    // Save personal draft -> banner renders diff -> human clicks Promote
    await user.click(screen.getByTestId("postmortem-draft-open-editor"));
    await user.type(screen.getByTestId("postmortem-draft-summary-input"), "AI drafted summary");
    await user.type(screen.getByTestId("postmortem-draft-root-cause-input"), "Connection leak");
    await user.click(screen.getByTestId("postmortem-draft-save-button"));

    const compareBanner = await screen.findByTestId("postmortem-draft-compare-banner");
    expect(compareBanner).toHaveTextContent("AI drafted summary");

    await user.click(within(compareBanner).getByTestId("postmortem-draft-promote"));
    await waitFor(() => expect(promotePostmortemDraft).toHaveBeenCalledWith(42));
    expect(await screen.findByTestId("postmortem-draft-promoted-status")).toBeVisible();
    expect(screen.getByTestId("postmortem-summary-input")).toHaveValue("AI drafted summary");
  });

  it("renders IM Callbacks non-prod notice, Vault Rewrap, and IM Identities CRUD (and blocks non-admin)", async () => {
    const user = userEvent.setup();
    vi.mocked(listIMCallbacks).mockResolvedValue({ items: [] });
    vi.mocked(listIMIdentities).mockResolvedValue({ items: [] });
    vi.mocked(listManagedUsers).mockResolvedValue({
      items: [
        {
          id: 7,
          email: "alice@example.com",
          displayName: "Alice",
          role: "editor",
          accessMode: "global",
          isActive: true,
          mfaEnabled: false,
          createdAt: "2026-12-01T00:00:00Z",
        },
      ],
    });
    vi.mocked(createIMCallback).mockResolvedValue({
      id: 1,
      callbackKey: "cbkey_1234567890abcdef",
      name: "Staging Slack",
      provider: "slack",
      expectedTenantId: "T01234",
      hasSigningSecret: true,
      hasVerificationToken: false,
      isActive: true,
      version: 1,
      createdByUserId: 1,
      updatedByUserId: null,
      lastReceivedAt: null,
      createdAt: "2026-12-11T00:00:00Z",
      updatedAt: "2026-12-11T00:00:00Z",
    });
    vi.mocked(rewrapIMCallbacks).mockResolvedValue({
      primaryKeyId: "v2",
      totalCount: 1,
      rewrappedCount: 1,
      skippedCount: 0,
    });
    vi.mocked(createIMIdentity).mockResolvedValue({
      id: 3,
      userId: 7,
      userEmail: "alice@example.com",
      userDisplayName: "Alice",
      provider: "slack",
      externalTenantId: "T01234",
      externalUserId: "U99999",
      displayHandle: "@alice",
      verifiedByUserId: 1,
      createdAt: "2026-12-11T00:00:00Z",
      updatedAt: "2026-12-11T00:00:00Z",
    });

    const { unmount } = renderApp(<ImCallbacksPage />, { role: "admin" });
    expect(await screen.findByTestId("im-callbacks-nonprod-notice")).toHaveTextContent(
      "ADR-7",
    );

    await user.click(screen.getByTestId("im-callback-create-button"));
    const cbDialog = screen.getByTestId("im-callback-form-dialog");
    await user.type(within(cbDialog).getByTestId("im-cb-name-input"), "Staging Slack");
    await user.type(within(cbDialog).getByTestId("im-cb-tenant-input"), "T01234");
    await user.type(within(cbDialog).getByTestId("im-cb-secret-input"), "super-secret-value");
    await user.click(within(cbDialog).getByTestId("im-cb-form-submit"));
    await waitFor(() => expect(createIMCallback).toHaveBeenCalled());

    await user.click(screen.getByTestId("im-callbacks-rewrap-button"));
    await user.click(screen.getByTestId("im-callbacks-rewrap-confirm"));
    await waitFor(() => expect(rewrapIMCallbacks).toHaveBeenCalled());
    expect(await screen.findByTestId("im-callbacks-feedback")).toHaveTextContent("v2");

    await user.click(screen.getByTestId("im-identity-create-button"));
    const idDialog = screen.getByTestId("im-identity-form-dialog");
    await user.type(within(idDialog).getByTestId("im-id-tenant-input"), "T01234");
    await user.type(within(idDialog).getByTestId("im-id-ext-user-input"), "U99999");
    await user.click(within(idDialog).getByTestId("im-id-form-submit"));
    await waitFor(() => expect(createIMIdentity).toHaveBeenCalled());
    unmount();

    vi.clearAllMocks();
    renderApp(<ImCallbacksPage />, { role: "editor" });
    expect(screen.getByText("Administrator access required")).toBeVisible();
    expect(listIMCallbacks).not.toHaveBeenCalled();
  });

  it("shows one-time chci_ secret dialog ONLY upon CI integration create and supports Vault Rewrap", async () => {
    const user = userEvent.setup();
    vi.mocked(listCIIntegrations).mockResolvedValue({ items: [] });
    vi.mocked(createCIIntegration).mockResolvedValue({
      integration: {
        id: 21,
        integrationKey: "cikey_1234567890abcdef",
        name: "GitHub Staging",
        provider: "github_actions",
        allowedEnvironmentId: 2,
        defaultEnvironmentId: 2,
        defaultTeamId: 10,
        allowedSourceUrlPrefix: "https://github.com/acme/",
        autoCreateIncidentOnFailure: true,
        isActive: true,
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        lastIngestedAt: null,
        createdAt: "2026-12-11T00:00:00Z",
        updatedAt: "2026-12-11T00:00:00Z",
      },
      secret: "chci_0123456789abcdef0123456789abcdef",
    });
    vi.mocked(rewrapCIIntegrations).mockResolvedValue({
      primaryKeyId: "v2",
      totalCount: 1,
      rewrappedCount: 1,
      skippedCount: 0,
    });

    renderApp(<CiIntegrationsPage />, { role: "admin" });
    await user.click(await screen.findByTestId("ci-integration-create-button"));
    const dialog = screen.getByTestId("ci-integration-form-dialog");
    await user.type(within(dialog).getByTestId("ci-name-input"), "GitHub Staging");
    await user.click(within(dialog).getByTestId("ci-form-submit"));

    const secretDialog = await screen.findByTestId("ci-integration-secret-dialog");
    expect(within(secretDialog).getByTestId("ci-integration-revealed-secret")).toHaveTextContent(
      "chci_0123456789abcdef0123456789abcdef",
    );
    const doneBtn = within(secretDialog).getByTestId("ci-integration-secret-done");
    expect(doneBtn).toBeDisabled();
    await user.click(within(secretDialog).getByTestId("ci-integration-secret-ack"));
    expect(doneBtn).toBeEnabled();
    await user.click(doneBtn);
    await waitFor(() =>
      expect(screen.queryByTestId("ci-integration-secret-dialog")).toBeNull(),
    );

    await user.click(screen.getByTestId("ci-integrations-rewrap-button"));
    await user.click(screen.getByTestId("ci-integrations-rewrap-confirm"));
    await waitFor(() => expect(rewrapCIIntegrations).toHaveBeenCalled());
  });

  it("enforces ADR-1 scope separation: ops:read & postmortem:draft exist ONLY on personal tokens, never service principals", () => {
    const personalValues = PERSONAL_MACHINE_SCOPES.map((s) => s.value);
    const serviceValues = MACHINE_PRINCIPAL_SCOPES.map((s) => s.value);

    expect(personalValues).toContain("ops:read");
    expect(personalValues).toContain("postmortem:draft");
    expect(serviceValues).not.toContain("ops:read");
    expect(serviceValues).not.toContain("postmortem:draft");
    expect(serviceValues).not.toContain("investigations:read");
    expect(serviceValues).not.toContain("investigations:draft");
  });
});
