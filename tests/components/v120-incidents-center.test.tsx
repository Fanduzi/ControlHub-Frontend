import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/incidents", () => ({
  listIncidents: vi.fn(),
  createIncident: vi.fn(),
  getIncident: vi.fn(),
  acknowledgeIncident: vi.fn(),
  mitigateIncident: vi.fn(),
  resolveIncident: vi.fn(),
  reopenIncident: vi.fn(),
  addIncidentNote: vi.fn(),
  updateIncidentPostmortem: vi.fn(),
  linkIncidentInvestigation: vi.fn(),
  listAlertSilences: vi.fn(),
  createAlertSilence: vi.fn(),
  expireAlertSilence: vi.fn(),
  getIncidentForensics: vi.fn().mockResolvedValue({
    incidentId: 101,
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

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    { id: 1, name: "Production", slug: "prod", tier: "production", description: "", createdAt: "" },
  ]),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn().mockResolvedValue({
    items: [
      { id: 10, slug: "sre", name: "SRE Core", description: "", ownerId: null, version: 1 },
    ],
  }),
}));

vi.mock("@/services/resources", () => ({
  listResources: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: { page: 1, pageSize: 100, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
  }),
}));

import { IncidentDetailView } from "@/components/incidents/incident-detail-page";
import { IncidentsPage } from "@/components/incidents/incidents-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import {
  addIncidentNote,
  createAlertSilence,
  getIncident,
  listAlertSilences,
  listIncidents,
  resolveIncident,
  updateIncidentPostmortem,
} from "@/services/incidents";
import type { Incident, IncidentDetail } from "@/types/incident";

const mockListIncidents = vi.mocked(listIncidents);
const mockGetIncident = vi.mocked(getIncident);
const mockAddNote = vi.mocked(addIncidentNote);
const mockResolve = vi.mocked(resolveIncident);
const mockUpdatePostmortem = vi.mocked(updateIncidentPostmortem);
const mockListSilences = vi.mocked(listAlertSilences);
const mockCreateSilence = vi.mocked(createAlertSilence);

const SAMPLE_INCIDENT: Incident = {
  id: 101,
  incidentKey: "INC-2026-0101",
  integrationId: 7,
  title: "Primary MySQL replication lag",
  summary: "Replica lag > 30s on checkout-db",
  severity: "p1",
  status: "triggered",
  source: "alert",
  resourceId: 55,
  scopeEnvironmentId: 1,
  scopeOwnerId: 2,
  owningTeamId: 10,
  assigneeUserId: null,
  correlationSnapshotVersion: 1,
  postmortemSummary: null,
  postmortemRootCause: null,
  postmortemActionItems: null,
  postmortemUpdatedAt: null,
  triggeredAt: "2026-12-11T01:00:00Z",
  acknowledgedAt: null,
  mitigatedAt: null,
  resolvedAt: null,
  createdByUserId: null,
  acknowledgedByUserId: null,
  resolvedByUserId: null,
  version: 1,
  createdAt: "2026-12-11T01:00:00Z",
  updatedAt: "2026-12-11T01:05:00Z",
  environmentName: "Production",
  environmentTier: "production",
  owningTeamSlug: "sre",
  owningTeamName: "SRE Core",
  alertCount: 2,
};

const SAMPLE_DETAIL: IncidentDetail = {
  incident: SAMPLE_INCIDENT,
  alerts: [
    {
      id: 201,
      integrationId: 7,
      fingerprint: "fp-1",
      provider: "alertmanager",
      status: "firing",
      severity: "critical",
      title: "HighReplicationLag",
      summary: "Lag exceeded threshold",
      labels: { alertname: "HighReplicationLag" },
      generatorUrl: null,
      runbookUrl: "https://runbooks.example.com/mysql-lag",
      resourceId: 55,
      scopeEnvironmentId: 1,
      scopeOwnerId: 2,
      owningTeamId: 10,
      incidentId: 101,
      firedCount: 3,
      firstSeenAt: "2026-12-11T01:00:00Z",
      lastSeenAt: "2026-12-11T01:05:00Z",
      resolvedAt: null,
    },
  ],
  timeline: [
    {
      id: 301,
      incidentId: 101,
      eventType: "triggered",
      actorUserId: null,
      actorLabel: "Alertmanager",
      message: "Incident opened from alert",
      createdAt: "2026-12-11T01:00:00Z",
    },
  ],
  resource: { id: 55, restricted: true },
  owningTeam: { id: 10, slug: "sre", name: "SRE Core", description: "", ownerId: null, version: 1 },
  topologySummary: null,
  deploymentReceipts: [
    {
      eventId: "deploy-prod-42",
      serviceId: 55,
      environmentId: 1,
      deployedAt: "2026-12-11T00:30:00Z",
      sourceUrl: "https://github.com/org/repo/commit/0123456789abcdef0123456789abcdef01234567",
    },
  ],
  linkedInvestigation: null,
  linkedInvestigations: [],
  links: [],
};

function renderWithRouter(initialEntry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <OperatorSessionProvider
          initialIdentity={{
            email: "admin@example.com",
            displayName: "Admin",
            role: "admin",
          }}
        >
          <MemoryRouter initialEntries={[initialEntry]}>
            <AppNavigationProvider>
              <Routes>
                <Route path="/incidents" element={<IncidentsPage />} />
                <Route path="/incidents/:id" element={<IncidentDetailView />} />
              </Routes>
            </AppNavigationProvider>
          </MemoryRouter>
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("Incident Command Center", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListIncidents.mockResolvedValue({
      items: [SAMPLE_INCIDENT],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    mockListSilences.mockResolvedValue({ items: [] });
    mockGetIncident.mockResolvedValue(SAMPLE_DETAIL);
  });

  it("renders incident list, restricted resource indicator, and creates an alert silence", async () => {
    const user = userEvent.setup();
    mockCreateSilence.mockResolvedValueOnce({
      id: 9,
      kind: "silence",
      name: "Planned failover",
      reason: "CHG-100",
      scopeEnvironmentId: null,
      scopeOwnerId: null,
      teamId: null,
      resourceId: null,
      severity: null,
      matchers: {},
      startsAt: "2026-12-11T01:00:00Z",
      endsAt: "2026-12-11T05:00:00Z",
      createdByUserId: 1,
      approvedByUserId: null,
      expiredByUserId: null,
      expiredAt: null,
      active: true,
      createdAt: "2026-12-11T01:00:00Z",
    });

    renderWithRouter("/incidents");

    expect(await screen.findByText("INC-2026-0101")).toBeInTheDocument();
    expect(screen.getByTestId("incident-resource-stub-101")).toHaveTextContent(
      "Restricted resource",
    );

    await user.click(screen.getByTestId("incidents-tab-silences"));
    await user.click(await screen.findByTestId("silence-create-button"));
    const dialog = await screen.findByTestId("create-silence-dialog");
    await user.type(
      within(dialog).getByTestId("silence-name-input"),
      "Planned failover",
    );
    await user.selectOptions(
      within(dialog).getByTestId("silence-severity-select"),
      "warning",
    );
    await user.click(within(dialog).getByTestId("silence-create-submit"));

    await waitFor(() => {
      expect(mockCreateSilence).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Planned failover" }),
      );
    });
  });

  it("renders incident detail with restricted CI stub, 24h deployments, timeline note, and P1 resolve postmortem prompt", async () => {
    const user = userEvent.setup();
    mockAddNote.mockResolvedValueOnce({
      id: 302,
      incidentId: 101,
      eventType: "note",
      actorUserId: 1,
      actorLabel: "Admin",
      message: "Checked replication status",
      createdAt: "2026-12-11T01:06:00Z",
    });
    mockUpdatePostmortem.mockResolvedValueOnce({
      ...SAMPLE_INCIDENT,
      postmortemSummary: "Failover completed cleanly",
    });
    mockResolve.mockResolvedValueOnce({
      ...SAMPLE_INCIDENT,
      status: "resolved",
    });

    renderWithRouter("/incidents/101");

    expect(await screen.findByText("Primary MySQL replication lag")).toBeInTheDocument();
    expect(screen.getByTestId("incident-correlated-ci-restricted")).toBeInTheDocument();
    expect(screen.getByText("deploy-prod-42")).toBeInTheDocument();
    expect(screen.getByText("HighReplicationLag")).toBeInTheDocument();

    // Add timeline note
    await user.type(
      screen.getByTestId("incident-note-input"),
      "Checked replication status",
    );
    await user.click(screen.getByTestId("incident-note-submit"));
    await waitFor(() => {
      expect(mockAddNote).toHaveBeenCalledWith(101, "Checked replication status");
    });

    // Trigger Resolve on P1 incident -> shows P1/P2 postmortem prompt
    await user.click(screen.getByTestId("incident-action-resolve"));
    const resolveDialog = await screen.findByTestId("incident-transition-dialog");
    expect(
      within(resolveDialog).getByTestId("incident-resolve-postmortem-prompt"),
    ).toBeInTheDocument();
    await user.type(
      within(resolveDialog).getByTestId("incident-resolve-postmortem-input"),
      "Failover completed cleanly",
    );
    await user.click(within(resolveDialog).getByTestId("incident-transition-confirm"));

    await waitFor(() => {
      expect(mockUpdatePostmortem).toHaveBeenCalledWith(101, {
        summary: "Failover completed cleanly",
      });
      expect(mockResolve).toHaveBeenCalledWith(101, "");
    });
  });
});
