import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/services/schedules", () => ({
  listScheduledJobs: vi.fn(),
  createScheduledJob: vi.fn(),
  updateScheduledJob: vi.fn(),
  deleteScheduledJob: vi.fn(),
  listScheduledJobRuns: vi.fn(),
  triggerScheduledJob: vi.fn(),
}));

vi.mock("@/services/expiry-radar", () => ({
  listExpiryRadar: vi.fn(),
}));

vi.mock("@/services/status-page", () => ({
  getStatusOverview: vi.fn(),
  listStatusPageComponents: vi.fn(),
  createStatusPageComponent: vi.fn(),
  updateStatusPageComponent: vi.fn(),
  deleteStatusPageComponent: vi.fn(),
  listIncidentStatusUpdates: vi.fn(),
  createIncidentStatusUpdate: vi.fn(),
  updateIncidentStatusUpdate: vi.fn(),
}));

vi.mock("@/services/blast-radius", () => ({
  listResourceProbeConfigs: vi.fn(),
  upsertResourceProbeConfig: vi.fn(),
  deleteResourceProbeConfig: vi.fn(),
}));

vi.mock("@/services/incidents", () => ({
  getIncident: vi.fn(),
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

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn(),
  listOwners: vi.fn(),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn(),
}));

vi.mock("@/services/resources", () => ({
  listResources: vi.fn(),
}));

vi.mock("@/services/runbooks", () => ({
  listRunbooks: vi.fn(),
}));

import { IncidentDetailView } from "@/components/incidents/incident-detail-page";
import { IncidentStatusUpdatesPanel } from "@/components/incidents/incident-status-updates-panel";
import { IncidentTimelinePanel } from "@/components/incidents/incident-timeline-panel";
import {
  ExpiryRadarPage,
  formatExpiryCountdown,
} from "@/components/ops/expiry-radar/expiry-radar-page";
import { TlsDetailSheet } from "@/components/ops/expiry-radar/tls-detail-sheet";
import { ScheduleFormDialog } from "@/components/ops/schedules/schedule-form-dialog";
import { ScheduleRunsSheet } from "@/components/ops/schedules/schedule-runs-sheet";
import { SchedulesPage } from "@/components/ops/schedules/schedules-page";
import { ManageComponentsSheet } from "@/components/ops/status-page/manage-components-sheet";
import { StatusOverviewPage } from "@/components/ops/status-page/status-overview-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { ResourceProbeConfigCard } from "@/components/resources/resource-probe-config-card";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import {
  listResourceProbeConfigs,
  upsertResourceProbeConfig,
} from "@/services/blast-radius";
import { listExpiryRadar } from "@/services/expiry-radar";
import { getIncident } from "@/services/incidents";
import { listResources } from "@/services/resources";
import { listRunbooks } from "@/services/runbooks";
import {
  createScheduledJob,
  listScheduledJobRuns,
  listScheduledJobs,
} from "@/services/schedules";
import { listEnvironments, listOwners } from "@/services/settings";
import {
  createIncidentStatusUpdate,
  createStatusPageComponent,
  getStatusOverview,
  listIncidentStatusUpdates,
  listStatusPageComponents,
  updateIncidentStatusUpdate,
  updateStatusPageComponent,
} from "@/services/status-page";
import { listPublicTeams } from "@/services/teams";
import type { IncidentDetail } from "@/types/incident";
import type { Resource } from "@/types/resource";
import type { ScheduledJob } from "@/types/schedules";
import type {
  IncidentStatusUpdate,
  StatusOverviewResponse,
  StatusPageComponent,
} from "@/types/status-page";

const mockListJobs = vi.mocked(listScheduledJobs);
const mockCreateJob = vi.mocked(createScheduledJob);
const mockListRuns = vi.mocked(listScheduledJobRuns);
const mockListRadar = vi.mocked(listExpiryRadar);
const mockGetStatusOverview = vi.mocked(getStatusOverview);
const mockListStatusComponents = vi.mocked(listStatusPageComponents);
const mockCreateStatusComponent = vi.mocked(createStatusPageComponent);
const mockUpdateStatusComponent = vi.mocked(updateStatusPageComponent);
const mockListUpdates = vi.mocked(listIncidentStatusUpdates);
const mockCreateUpdate = vi.mocked(createIncidentStatusUpdate);
const mockPatchUpdate = vi.mocked(updateIncidentStatusUpdate);
const mockListProbes = vi.mocked(listResourceProbeConfigs);
const mockUpsertProbe = vi.mocked(upsertResourceProbeConfig);
const mockGetIncident = vi.mocked(getIncident);
const mockListEnvs = vi.mocked(listEnvironments);
const mockListOwners = vi.mocked(listOwners);
const mockListTeams = vi.mocked(listPublicTeams);
const mockListResources = vi.mocked(listResources);
const mockListRunbooks = vi.mocked(listRunbooks);

function makeIncidentDetail(
  id: number,
  resourceId: number | null = 42,
): IncidentDetail {
  return {
    incident: {
      id,
      incidentKey: `INC-2026-0${id}`,
      integrationId: null,
      title: `Incident ${id}`,
      summary: "",
      severity: "p2",
      status: "acknowledged",
      source: "manual",
      resourceId,
      scopeEnvironmentId: 1,
      scopeOwnerId: 2,
      owningTeamId: null,
      assigneeUserId: null,
      correlationSnapshotVersion: 1,
      postmortemSummary: null,
      postmortemRootCause: null,
      postmortemActionItems: null,
      postmortemUpdatedAt: null,
      triggeredAt: "2026-12-12T00:00:00Z",
      acknowledgedAt: null,
      mitigatedAt: null,
      resolvedAt: null,
      createdByUserId: 1,
      acknowledgedByUserId: null,
      resolvedByUserId: null,
      version: 1,
      createdAt: "2026-12-12T00:00:00Z",
      updatedAt: "2026-12-12T00:00:00Z",
      alertCount: 0,
    },
    alerts: [],
    timeline: [],
    resource: null,
    owningTeam: null,
    topologySummary: null,
    deploymentReceipts: [],
    linkedInvestigation: null,
    linkedInvestigations: [],
    links: [],
  };
}

function makeServiceResource(id: number, name: string, displayName: string): Resource {
  return {
    id,
    resourceType: "service",
    resourceSubtype: "api",
    name,
    displayName,
    environmentId: 1,
    ownerId: 2,
    lifecycleStatus: "running",
    healthStatus: "healthy",
    labels: {},
    createdAt: "2026-12-12T00:00:00Z",
    updatedAt: "2026-12-12T00:00:00Z",
    archivedAt: null,
    archivedBy: null,
    archiveReason: null,
  };
}

function makeJob(overrides: Partial<ScheduledJob>): ScheduledJob {
  return {
    id: 1,
    name: "Job 1",
    description: "",
    jobKind: "active_health_probe",
    cronExpr: "*/5 * * * *",
    timezone: "UTC",
    enabled: true,
    isGlobal: false,
    scopeEnvironmentId: 2,
    scopeOwnerId: null,
    owningTeamId: null,
    environmentName: "Staging",
    environmentTier: "staging",
    configJson: { includeDefaultTargets: false, timeoutSeconds: 5, maxTargets: 100 },
    status: "idle",
    nextRunAt: "2026-12-12T12:05:00Z",
    lastRunId: null,
    lastRunAt: null,
    lastRunStatus: null,
    lastRunDurationMs: null,
    lastError: null,
    version: 1,
    createdByUserId: 1,
    updatedByUserId: null,
    createdAt: "2026-12-12T00:00:00Z",
    updatedAt: "2026-12-12T00:00:00Z",
    ...overrides,
  };
}

describe("v1.6.0 Wave 3 review regression tests (P1-1..P1-7 & P2-8..P2-12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListEnvs.mockResolvedValue([
      {
        id: 1,
        name: "Production",
        slug: "prod",
        tier: "production",
        description: "",
        createdAt: "",
      },
      {
        id: 2,
        name: "Staging",
        slug: "staging",
        tier: "staging",
        description: "",
        createdAt: "",
      },
    ]);
    mockListOwners.mockResolvedValue([
      { id: 2, name: "Platform SRE", email: "sre@example.com", createdAt: "" },
    ]);
    mockListTeams.mockResolvedValue({
      items: [
        { id: 10, slug: "sre", name: "SRE Core", description: "", ownerId: 2, version: 1 },
      ],
    });
    mockListUpdates.mockResolvedValue({ items: [] });
    mockListProbes.mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("P1-1: back navigation between cached incident/resource details closes and resets forms so stale drafts cannot submit to wrong record", async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["incident-detail", 202], makeIncidentDetail(202));
    qc.setQueryData(["incident-detail", 101], makeIncidentDetail(101));
    mockGetIncident.mockImplementation(async (id) => makeIncidentDetail(id));

    function NavControls() {
      const navigate = useNavigate();
      return (
        <div>
          <button type="button" data-testid="go-101" onClick={() => navigate("/incidents/101")}>
            Go 101
          </button>
          <button type="button" data-testid="go-back" onClick={() => navigate(-1)}>
            Back
          </button>
        </div>
      );
    }

    const incRender = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <MemoryRouter initialEntries={["/incidents/202", "/incidents/101"]} initialIndex={1}>
              <AppNavigationProvider>
                <NavControls />
                <Routes>
                  <Route path="/incidents/:id" element={<IncidentDetailView />} />
                </Routes>
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("incident-status-update-create-button"));
    const dialog = await screen.findByTestId("incident-status-update-dialog");
    await user.type(within(dialog).getByTestId("status-update-headline-input"), "Draft for 101");
    await user.type(within(dialog).getByTestId("status-update-message-input"), "Only for 101");

    // Navigate back to cached 202 before submitting -> dialog MUST close & reset
    await user.click(screen.getByTestId("go-back"));
    await waitFor(() => {
      expect(screen.queryByTestId("incident-status-update-dialog")).toBeNull();
    });
    expect(mockCreateUpdate).not.toHaveBeenCalled();
    incRender.unmount();

    // Same back-navigation safety for ResourceProbeConfigCard switching 101 -> 202
    const probeQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={probeQc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <ResourceProbeConfigCard resourceId={101} resourceType="service" />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("probe-config-create-button"));
    const probeDialog = await screen.findByTestId("probe-config-dialog");
    await user.type(within(probeDialog).getByTestId("probe-target-host-input"), "svc101.example.com");

    rerender(
      <QueryClientProvider client={probeQc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <ResourceProbeConfigCard resourceId={202} resourceType="service" />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByTestId("probe-config-dialog")).toBeNull();
    });
    expect(mockUpsertProbe).not.toHaveBeenCalled();
  });

  it("P1-2: stakeholder panel fails closed while identity is loading/failed and enforces draft-only for editors on workspace-wide incidents; ManageComponentsSheet hides Add on pending/403", async () => {
    const user = userEvent.setup();
    const pendingFetch = new Promise<Response>(() => {});
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockReturnValue(pendingFetch);

    // 1. Loading identity: no create button rendered
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const loadingRender = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider>
            <IncidentStatusUpdatesPanel
              incidentId={101}
              incidentResourceId={42}
              canMutate
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );
    await screen.findByTestId("incident-status-updates-empty");
    expect(screen.queryByTestId("incident-status-update-create-button")).toBeNull();
    loadingRender.unmount();
    fetchSpy.mockRestore();

    // 2. Failed identity (initialIdentity={null}): no create button rendered
    const failedRender = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider initialIdentity={null}>
            <IncidentStatusUpdatesPanel
              incidentId={101}
              incidentResourceId={42}
              canMutate
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );
    await screen.findByTestId("incident-status-updates-empty");
    expect(screen.queryByTestId("incident-status-update-create-button")).toBeNull();
    failedRender.unmount();

    // 3. Editor on workspace-wide incident (resourceId === null): draft-only + published rows locked
    mockListUpdates.mockResolvedValueOnce({
      items: [
        {
          id: 501,
          incidentId: 101,
          statusPhase: "investigating",
          impactLevel: "major",
          headline: "Global Published Notice",
          message: "Published by global admin.",
          isPublished: true,
          authorUserId: 1,
          authorDisplayName: "Admin",
          updatedByUserId: null,
          createdAt: "2026-12-12T00:00:00Z",
          updatedAt: "2026-12-12T00:00:00Z",
        },
        {
          id: 502,
          incidentId: 101,
          statusPhase: "identified",
          impactLevel: "minor",
          headline: "Editor Draft",
          message: "Draft only.",
          isPublished: false,
          authorUserId: 2,
          authorDisplayName: "Editor",
          updatedByUserId: null,
          createdAt: "2026-12-12T00:05:00Z",
          updatedAt: "2026-12-12T00:05:00Z",
        },
      ],
    });
    mockCreateUpdate.mockResolvedValueOnce({
      id: 503,
      incidentId: 101,
      statusPhase: "investigating",
      impactLevel: "minor",
      headline: "Workspace Draft",
      message: "Draft body",
      isPublished: false,
      authorUserId: 2,
      authorDisplayName: "Editor",
      updatedByUserId: null,
      createdAt: "2026-12-12T00:10:00Z",
      updatedAt: "2026-12-12T00:10:00Z",
    });

    const editorWsRender = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "ed@example.com", displayName: "Editor", role: "editor" }}
          >
            <IncidentStatusUpdatesPanel
              incidentId={101}
              incidentResourceId={null}
              canMutate
              isAdmin={false}
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("incident-status-update-edit-502"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("incident-status-updates-workspace-draft-notice"),
    ).toBeInTheDocument();
    // Published row 501 has NO edit or retract controls for editor
    expect(screen.queryByTestId("incident-status-update-toggle-501")).toBeNull();
    expect(screen.queryByTestId("incident-status-update-edit-501")).toBeNull();
    // Draft row 502 can be edited, but cannot be published
    expect(screen.queryByTestId("incident-status-update-toggle-502")).toBeNull();

    await user.click(screen.getByTestId("incident-status-update-create-button"));
    const dialog = await screen.findByTestId("incident-status-update-dialog");
    const pubCheckbox = within(dialog).getByTestId("status-update-published-checkbox");
    expect(pubCheckbox).toBeDisabled();
    expect(pubCheckbox).not.toBeChecked();

    await user.type(within(dialog).getByTestId("status-update-headline-input"), "Workspace Draft");
    await user.type(within(dialog).getByTestId("status-update-message-input"), "Draft body");
    await user.click(within(dialog).getByTestId("status-update-submit"));

    await waitFor(() => {
      expect(mockCreateUpdate).toHaveBeenCalledWith(
        101,
        expect.objectContaining({ isPublished: false, headline: "Workspace Draft" }),
      );
    });
    editorWsRender.unmount();

    // 4. ManageComponentsSheet hides Add button while pending and on 403 scoped-admin denial
    let rejectComponents!: (err: unknown) => void;
    mockListStatusComponents.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectComponents = reject;
      }),
    );

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <ManageComponentsSheet open onOpenChange={vi.fn()} />
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(screen.queryByTestId("status-component-add-button")).toBeNull();
    rejectComponents(new ApiError(403, "forbidden", undefined, "forbidden"));
    expect(await screen.findByTestId("status-manage-forbidden")).toBeInTheDocument();
    expect(screen.queryByTestId("status-component-add-button")).toBeNull();
  });

  it("P1-3 & P1-4: service A -> B switch never leaks Service A internal name; closing resets drawer & description edit sends sparse PATCH without republishing", async () => {
    const user = userEvent.setup();
    const existingComp: StatusPageComponent = {
      id: 7,
      resourceId: 10,
      resourceName: "payments-core",
      environmentSlug: "prod",
      environmentTier: "production",
      displayName: "Payments",
      componentGroup: "Core Services",
      description: "Old description",
      displayOrder: 1,
      isPublished: false,
      createdByUserId: 1,
      updatedByUserId: null,
      createdAt: "2026-12-12T00:00:00Z",
      updatedAt: "2026-12-12T00:00:00Z",
    };
    mockListStatusComponents.mockResolvedValue({ items: [existingComp] });
    mockListResources.mockResolvedValue({
      items: [
        makeServiceResource(1, "secret-project-alpha", "Confidential Alpha"),
        makeServiceResource(2, "public-storefront", "Storefront"),
      ],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    mockCreateStatusComponent.mockResolvedValueOnce({ ...existingComp, id: 8, resourceId: 2, displayName: "Storefront Status" });
    mockUpdateStatusComponent.mockResolvedValueOnce({ ...existingComp, description: "New description" });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <ManageComponentsSheet open onOpenChange={vi.fn()} />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // P1-3: Select confidential A -> displayName remains blank; switch to B -> displayName still blank; isPublished defaults false
    await user.click(await screen.findByTestId("status-component-add-button"));
    const select = await screen.findByTestId("status-component-resource-select");
    await user.selectOptions(select, "1");
    expect(screen.getByTestId("status-component-display-name-input")).toHaveValue("");
    await user.type(screen.getByTestId("status-component-display-name-input"), "Alpha Label");
    await user.selectOptions(select, "2");
    expect(screen.getByTestId("status-component-display-name-input")).toHaveValue("");
    expect(screen.getByTestId("status-component-published-checkbox")).not.toBeChecked();
    await user.type(screen.getByTestId("status-component-display-name-input"), "Storefront Status");
    await user.click(screen.getByTestId("status-component-submit"));

    await waitFor(() => {
      expect(mockCreateStatusComponent).toHaveBeenCalledWith(
        expect.objectContaining({
          resourceId: 2,
          displayName: "Storefront Status",
          isPublished: false,
        }),
      );
    });

    // P1-4: Edit existing hidden component -> row quick actions disabled while editing; close & reopen resets state; description-only edit omits isPublished
    await user.click(screen.getByTestId("status-manage-edit-7"));
    expect(screen.getByTestId("status-manage-toggle-7")).toBeDisabled();
    expect(screen.getByTestId("status-manage-delete-7")).toBeDisabled();

    // Close and reopen sheet -> form must reset closed
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <ManageComponentsSheet open={false} onOpenChange={vi.fn()} />
        </IntlProvider>
      </QueryClientProvider>,
    );
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <ManageComponentsSheet open onOpenChange={vi.fn()} />
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(screen.queryByTestId("status-component-form")).toBeNull();

    // Edit description only on hidden component 7 -> PATCH must NOT send isPublished
    await user.click(await screen.findByTestId("status-manage-edit-7"));
    const descInput = screen.getByTestId("status-component-description-input");
    await user.clear(descInput);
    await user.type(descInput, "New description");
    await user.click(screen.getByTestId("status-component-submit"));

    await waitFor(() => {
      expect(mockUpdateStatusComponent).toHaveBeenCalledWith(7, {
        description: "New description",
      });
    });
  });

  it("P1-5: retracting an update removes cached /status/overview so returning via SPA navigation never flashes retracted text while refetching", async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const cachedOverview: StatusOverviewResponse = {
      overallStatus: "degraded",
      generatedAt: "2026-12-12T12:00:00Z",
      groups: [],
      activeIncidents: [
        {
          incidentId: 101,
          incidentKey: "INC-2026-0101",
          status: "acknowledged",
          severity: "p2",
          currentPhase: "investigating",
          currentImpact: "minor",
          headline: "Retracted Sensitive Notice",
          latestUpdateAt: "2026-12-12T12:00:00Z",
          affectedComponentIds: [],
          updates: [
            {
              id: 901,
              statusPhase: "investigating",
              impactLevel: "minor",
              headline: "Retracted Sensitive Notice",
              message: "Should never flash again",
              createdAt: "2026-12-12T12:00:00Z",
              updatedAt: "2026-12-12T12:00:00Z",
            },
          ],
        },
      ],
      recentIncidents: [],
      maintenanceWindows: [],
    };
    qc.setQueryData(["status-overview"], cachedOverview);

    mockListUpdates.mockResolvedValue({
      items: [
        {
          id: 901,
          incidentId: 101,
          statusPhase: "investigating",
          impactLevel: "minor",
          headline: "Retracted Sensitive Notice",
          message: "Should never flash again",
          isPublished: true,
          authorUserId: 1,
          authorDisplayName: "Admin",
          updatedByUserId: null,
          createdAt: "2026-12-12T12:00:00Z",
          updatedAt: "2026-12-12T12:00:00Z",
        },
      ],
    });
    mockPatchUpdate.mockResolvedValueOnce({
      id: 901,
      incidentId: 101,
      statusPhase: "investigating",
      impactLevel: "minor",
      headline: "Retracted Sensitive Notice",
      message: "Should never flash again",
      isPublished: false,
      authorUserId: 1,
      authorDisplayName: "Admin",
      updatedByUserId: 1,
      createdAt: "2026-12-12T12:00:00Z",
      updatedAt: "2026-12-12T12:01:00Z",
    });

    const incView = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <IncidentStatusUpdatesPanel
              incidentId={101}
              incidentResourceId={42}
              canMutate
              isAdmin
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("incident-status-update-toggle-901"));
    await waitFor(() => {
      expect(mockPatchUpdate).toHaveBeenCalledWith(101, 901, { isPublished: false });
    });
    incView.unmount();

    // Return to /status with next GET /status/overview held pending
    let resolveNextOverview!: (resp: StatusOverviewResponse) => void;
    mockGetStatusOverview.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveNextOverview = resolve;
      }),
    );

    render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "viewer@example.com", displayName: "Viewer", role: "viewer" }}
          >
            <StatusOverviewPage />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Must NOT flash retracted text while pending!
    expect(screen.queryByText("Retracted Sensitive Notice")).toBeNull();
    expect(screen.queryByTestId("status-overall-banner")).toBeNull();

    resolveNextOverview({
      overallStatus: "operational",
      generatedAt: "2026-12-12T12:02:00Z",
      groups: [],
      activeIncidents: [],
      recentIncidents: [],
      maintenanceWindows: [],
    });

    expect(await screen.findByTestId("status-overall-banner")).toHaveAttribute(
      "data-status",
      "unconfigured",
    );
    expect(screen.queryByText("Retracted Sensitive Notice")).toBeNull();
  });

  it("P1-6 & P2-9: toggling through expiry_radar_sweep preserves staging scope and late environments never wipe typed draft name", async () => {
    const user = userEvent.setup();
    mockCreateJob.mockResolvedValueOnce(makeJob({ id: 55, name: "Staging TLS", jobKind: "tls_cert_scan" }));

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <ScheduleFormDialog
            open
            onOpenChange={vi.fn()}
            editing={null}
            isAdmin
            environments={[]}
            teams={[]}
            owners={[]}
            onSaved={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Type name BEFORE environments arrive (P2-9)
    await user.type(await screen.findByTestId("schedule-name-input"), "Staging TLS");

    // Late environments arrive -> typed name MUST stay intact!
    const envs = [
      { id: 1, name: "Production", slug: "prod", tier: "production" as const, description: "", createdAt: "" },
      { id: 2, name: "Staging", slug: "staging", tier: "staging" as const, description: "", createdAt: "" },
    ];
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <ScheduleFormDialog
            open
            onOpenChange={vi.fn()}
            editing={null}
            isAdmin
            environments={envs}
            teams={[]}
            owners={[]}
            onSaved={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("schedule-name-input")).toHaveValue("Staging TLS");

    // Select Staging, switch to expiry_radar_sweep, then switch back to tls_cert_scan (P1-6)
    await user.selectOptions(screen.getByTestId("schedule-scope-env-select"), "2");
    await user.selectOptions(screen.getByTestId("schedule-kind-select"), "expiry_radar_sweep");
    expect(screen.getByTestId("schedule-is-global-checkbox")).toBeChecked();
    await user.selectOptions(screen.getByTestId("schedule-kind-select"), "tls_cert_scan");

    expect(screen.getByTestId("schedule-is-global-checkbox")).not.toBeChecked();
    expect(screen.getByTestId("schedule-scope-env-select")).toHaveValue("2");

    await user.click(screen.getByTestId("schedule-form-submit"));
    await waitFor(() => {
      expect(mockCreateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Staging TLS",
          jobKind: "tls_cert_scan",
          isGlobal: false,
          scopeEnvironmentId: 2,
        }),
      );
    });
  });

  it("P1-7: computes accurate signed sub-hour/hour/day expiry countdowns, handles invalid dates without NaN, and advances on live clock", async () => {
    const baseMs = Date.parse("2026-12-12T12:00:00Z");
    const tMock = (key: string, values?: Record<string, number>) => {
      const table: Record<string, string> = {
        "countdown.expiredJustNow": "Expired < 1m ago",
        "countdown.expiredMinutes": `Expired ${values?.minutes}m ago`,
        "countdown.expiredHours": `Expired ${values?.hours}h ago`,
        "countdown.expiredDays": `Expired ${values?.days}d ago`,
        "countdown.inUnderMinute": "In < 1m",
        "countdown.inMinutes": `In ${values?.minutes}m`,
        "countdown.inHours": `In ${values?.hours}h`,
        "countdown.inDays": `In ${values?.days}d`,
        "countdown.unknown": "Unknown",
      };
      return table[key] ?? key;
    };

    // 10m past -> Expired 10m ago (not 1d ago!)
    expect(
      formatExpiryCountdown("2026-12-12T11:50:00Z", baseMs, tMock),
    ).toBe("Expired 10m ago");
    // 25h past -> Expired 1d ago (not 2d ago!)
    expect(
      formatExpiryCountdown("2026-12-11T11:00:00Z", baseMs, tMock),
    ).toBe("Expired 1d ago");
    // 30m ahead -> In 30m (not In 0h!)
    expect(
      formatExpiryCountdown("2026-12-12T12:30:00Z", baseMs, tMock),
    ).toBe("In 30m");
    // Exact 24h boundary ahead -> In 1d; exact 24h boundary past -> Expired 1d ago
    expect(
      formatExpiryCountdown("2026-12-13T12:00:00Z", baseMs, tMock),
    ).toBe("In 1d");
    expect(
      formatExpiryCountdown("2026-12-11T12:00:00Z", baseMs, tMock),
    ).toBe("Expired 1d ago");
    // Invalid date -> Unknown (no NaN)
    const invalid = formatExpiryCountdown("not-a-date", baseMs, tMock);
    expect(invalid).toBe("Unknown");
    expect(invalid).not.toContain("NaN");

    // Live mounted page advances countdown and refetches at bounded 60s interval
    vi.useFakeTimers();
    vi.setSystemTime(baseMs);
    mockListRadar.mockResolvedValue({
      summary: {
        total: 1,
        expired: 0,
        critical: 1,
        warning: 0,
        healthy: 0,
        tlsCerts: 0,
        machineCredentials: 0,
        queryAccessGrants: 1,
      },
      items: [
        {
          itemKind: "query_access_grant",
          itemId: 5,
          displayName: "prod-db grant",
          resourceId: 5,
          resourceType: "database_instance",
          environmentId: 1,
          environmentSlug: "prod",
          environmentTier: "production",
          ownerName: "DBA",
          bucket: "expiring_1h",
          expiresAt: "2026-12-12T12:01:00Z",
          daysRemaining: 0,
          hoursRemaining: 0,
          queryGrant: {
            grantKind: "target_access",
            databaseName: "orders",
            approvedDurationMinutes: 240,
          },
        },
      ],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <ExpiryRadarPage />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByTestId("expiry-row-query_access_grant-5")).toHaveTextContent(
      "In 1m",
    );

    // Advance 2 minutes -> live clock ticks past expiry & 60s refetch runs!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(screen.getByTestId("expiry-row-query_access_grant-5")).toHaveTextContent(
      "Expired 1m ago",
    );
    expect(mockListRadar.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("P2-8 & P2-10: hides prod/unbounded/sweep actions for editors and clamps pagination when results shrink", async () => {
    const user = userEvent.setup();
    const prodJob = makeJob({
      id: 1,
      name: "Prod Probe",
      scopeEnvironmentId: 1,
      environmentName: "Production",
      environmentTier: "production",
    });
    const unboundedJob = makeJob({
      id: 2,
      name: "Owner Only Job",
      scopeEnvironmentId: null,
      scopeOwnerId: 2,
      environmentName: undefined,
      environmentTier: undefined,
    });
    const stagingJob = makeJob({
      id: 3,
      name: "Staging Probe",
      scopeEnvironmentId: 2,
      environmentName: "Staging",
      environmentTier: "staging",
    });

    mockListJobs
      .mockResolvedValueOnce({
        items: [prodJob, unboundedJob, stagingJob],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 3,
          totalPages: 2,
          hasNextPage: true,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValueOnce({
        items: [],
        pageInfo: {
          page: 2,
          pageSize: 100,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValue({
        items: [stagingJob],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "ed@example.com", displayName: "Editor", role: "editor" }}
          >
            <SchedulesPage />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("schedule-row-3")).toBeInTheDocument();
    // Filter hides expiry_radar_sweep for non-admin editors
    const filterOptions = [...screen.getByTestId("schedules-filter-kind").querySelectorAll("option")].map(
      (o) => o.value,
    );
    expect(filterOptions).not.toContain("expiry_radar_sweep");

    // Prod (1) and unbounded (2) rows hide edit/trigger/delete for editor; staging (3) exposes them
    expect(screen.queryByTestId("schedule-edit-button-1")).toBeNull();
    expect(screen.queryByTestId("schedule-trigger-button-1")).toBeNull();
    expect(screen.queryByTestId("schedule-edit-button-2")).toBeNull();
    expect(screen.getByTestId("schedule-edit-button-3")).toBeInTheDocument();

    // Create dialog excludes production env for editor and requires non-prod env
    await user.click(screen.getByTestId("schedules-create-button"));
    const dialog = await screen.findByTestId("schedule-form-dialog");
    const envOptions = [...within(dialog).getByTestId("schedule-scope-env-select").querySelectorAll("option")].map(
      (o) => o.value,
    );
    expect(envOptions).not.toContain("1");
    expect(envOptions).toContain("2");
    await user.selectOptions(within(dialog).getByTestId("schedule-scope-env-select"), "");
    await user.type(within(dialog).getByTestId("schedule-name-input"), "Bad Unbounded");
    await user.click(within(dialog).getByTestId("schedule-form-submit"));
    expect(within(dialog).getByTestId("schedule-form-error")).toHaveTextContent(
      "non-production environment",
    );
    await user.keyboard("{Escape}");

    // Pagination shrinks from page 2 -> totalPages=1 -> clamps cleanly back to page 1 (P2-10)
    await user.click(screen.getByTestId("schedules-pagination-next"));
    await waitFor(() => {
      expect(mockListJobs).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1 }),
        expect.anything(),
      );
    });
  });

  it("P2-11: pages beyond 100 services/runbooks and surfaces picker lookup errors cleanly", async () => {
    const user = userEvent.setup();
    const page1Services = Array.from({ length: 100 }, (_, i) =>
      makeServiceResource(i + 1, `svc-${i + 1}`, `Service ${i + 1}`),
    );
    const page2Services = [makeServiceResource(101, "svc-101", "Service 101")];

    mockListStatusComponents.mockResolvedValue({ items: [] });
    mockListResources
      .mockResolvedValueOnce({
        items: page1Services,
        pageInfo: { page: 1, pageSize: 100, totalItems: 101, totalPages: 2, hasNextPage: true, hasPreviousPage: false },
      })
      .mockResolvedValueOnce({
        items: page2Services,
        pageInfo: { page: 2, pageSize: 100, totalItems: 101, totalPages: 2, hasNextPage: false, hasPreviousPage: true },
      });

    const svcRender = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <ManageComponentsSheet open onOpenChange={vi.fn()} />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("status-component-add-button"));
    const select = await screen.findByTestId("status-component-resource-select");
    await waitFor(() => {
      expect(within(select).getByRole("option", { name: /Service 101/ })).toBeInTheDocument();
    });
    svcRender.unmount();

    // Runbooks lookup error surfaces error banner cleanly in ScheduleFormDialog
    mockListRunbooks.mockRejectedValueOnce(
      new ApiError(503, "down", undefined, "service_unavailable"),
    );

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <ScheduleFormDialog
            open
            onOpenChange={vi.fn()}
            editing={null}
            isAdmin
            environments={[]}
            teams={[]}
            owners={[]}
            onSaved={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.selectOptions(
      await screen.findByTestId("schedule-kind-select"),
      "runbook_dry_run",
    );
    expect(await screen.findByTestId("schedule-runbooks-error")).toHaveTextContent(
      "temporarily unavailable",
    );
  });

  it("P2-12: translates timeline status_update events, TLS verification errors, and schedule run diagnostic codes in both en and zh-CN", async () => {
    mockListRuns.mockResolvedValue({
      items: [
        {
          id: 77,
          jobId: 11,
          jobKind: "active_health_probe",
          triggerSource: "schedule",
          triggeredByUserId: null,
          replicaId: "pod-1",
          status: "lease_expired",
          startedAt: "2026-12-12T12:00:00Z",
          completedAt: "2026-12-12T12:01:30Z",
          durationMs: 90000,
          summaryJson: {
            discovered: 5,
            probed: 4,
            valid: true,
            actionKind: "k8s_rollout_restart",
          },
          errorCode: "scheduler_lease_expired",
          errorSummary: "Previous replica failed to finish before lease TTL.",
        },
      ],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });

    for (const [
      locale,
      messages,
      expectedTimeline,
      expectedTls,
      expectedRunErr,
      expectedSummaryKey,
      expectedActionKind,
    ] of [
      [
        "en",
        enMessages,
        "Stakeholder update posted",
        "Certificate has expired",
        "Scheduler lease expired",
        "Discovered:",
        "K8s rollout restart",
      ],
      [
        "zh-CN",
        zhMessages,
        "发布对外通报",
        "证书已过期",
        "调度租约已过期",
        "发现目标:",
        "K8s 滚动重启",
      ],
    ] as const) {
      const view = render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <IntlProvider locale={locale} messages={messages}>
            <IncidentTimelinePanel
              incidentId={101}
              canMutate={false}
              timeline={[
                {
                  id: 1,
                  incidentId: 101,
                  eventType: "status_update_posted",
                  actorUserId: 1,
                  actorLabel: "Admin",
                  message: "Published notice",
                  createdAt: "2026-12-12T12:00:00Z",
                },
              ]}
              onNoteAdded={vi.fn()}
            />
            <TlsDetailSheet
              item={{
                itemKind: "tls_cert",
                itemId: 1,
                displayName: "api.example.com",
                resourceId: 1,
                resourceType: "service",
                environmentId: 1,
                environmentSlug: "prod",
                environmentTier: "production",
                ownerName: "SRE",
                bucket: "expired",
                expiresAt: "2026-12-10T00:00:00Z",
                daysRemaining: -2,
                hoursRemaining: -48,
                tls: {
                  targetHost: "api.example.com",
                  port: 443,
                  serverName: "api.example.com",
                  subjectCn: "api.example.com",
                  issuerCn: "Test CA",
                  serialHex: "01",
                  fingerprintSha256: "b".repeat(64),
                  tlsVersion: "TLS 1.3",
                  notBefore: "2026-09-10T00:00:00Z",
                  chainVerified: false,
                  scanStatus: "ok",
                  lastError: "cert_expired",
                  scannedAt: "2026-12-12T12:00:00Z",
                },
              }}
              onClose={vi.fn()}
            />
            <ScheduleRunsSheet job={makeJob({ id: 11 })} onClose={vi.fn()} />
          </IntlProvider>
        </QueryClientProvider>,
      );

      expect(screen.getByText(expectedTimeline)).toBeInTheDocument();
      expect(screen.getByTestId("expiry-tls-last-error")).toHaveTextContent(expectedTls);
      expect(await screen.findByTestId("schedule-run-error-77")).toHaveTextContent(
        expectedRunErr,
      );
      expect(screen.getByTestId("schedule-run-row-77")).toHaveTextContent(
        expectedSummaryKey,
      );
      expect(screen.getByTestId("schedule-run-row-77")).toHaveTextContent(
        expectedActionKind,
      );
      expect(screen.getByTestId("schedule-run-row-77")).not.toHaveTextContent(
        "k8s_rollout_restart",
      );
      view.unmount();
    }
  });

  it("Blocker #1: resetQueries clears retracted headline immediately when Back navigates to /status before retract PATCH resolves", async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
    });

    const staleOverview: StatusOverviewResponse = {
      overallStatus: "degraded",
      generatedAt: "2026-12-12T12:00:00Z",
      groups: [],
      activeIncidents: [
        {
          incidentId: 101,
          incidentKey: "INC-101",
          status: "triggered",
          severity: "p2",
          currentPhase: "investigating",
          currentImpact: "minor",
          headline: "Retracted Race Notice",
          latestUpdateAt: "2026-12-12T12:00:00Z",
          affectedComponentIds: [],
          updates: [
            {
              id: 902,
              statusPhase: "investigating",
              impactLevel: "minor",
              headline: "Retracted Race Notice",
              message: "Visible before retract settles",
              createdAt: "2026-12-12T12:00:00Z",
              updatedAt: "2026-12-12T12:00:00Z",
            },
          ],
        },
      ],
      recentIncidents: [],
      maintenanceWindows: [],
    };
    qc.setQueryData(["status-overview"], staleOverview);

    mockListUpdates.mockResolvedValue({
      items: [
        {
          id: 902,
          incidentId: 101,
          statusPhase: "investigating",
          impactLevel: "minor",
          headline: "Retracted Race Notice",
          message: "Visible before retract settles",
          isPublished: true,
          authorUserId: 1,
          authorDisplayName: "Admin",
          updatedByUserId: null,
          createdAt: "2026-12-12T12:00:00Z",
          updatedAt: "2026-12-12T12:00:00Z",
        },
      ],
    });

    let resolveRetract!: (val: IncidentStatusUpdate) => void;
    mockPatchUpdate.mockReturnValueOnce(
      new Promise<IncidentStatusUpdate>((resolve) => {
        resolveRetract = resolve;
      }),
    );

    const incView = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <IncidentStatusUpdatesPanel
              incidentId={101}
              incidentResourceId={42}
              canMutate
              isAdmin
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Click Retract, then IMMEDIATELY click Back to /status before PATCH resolves
    await user.click(await screen.findByTestId("incident-status-update-toggle-902"));
    incView.unmount();

    let resolveRefetch!: (resp: StatusOverviewResponse) => void;
    mockGetStatusOverview.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRefetch = resolve;
      }),
    );

    render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <StatusOverviewPage />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Before PATCH completes, fresh cached data was visible on /status
    expect(screen.getAllByText("Retracted Race Notice").length).toBeGreaterThan(0);

    // Now PATCH resolves -> resetQueries must IMMEDIATELY clear retracted headline and trigger fresh GET!
    await act(async () => {
      resolveRetract({
        id: 902,
        incidentId: 101,
        statusPhase: "investigating",
        impactLevel: "minor",
        headline: "Retracted Race Notice",
        message: "Visible before retract settles",
        isPublished: false,
        authorUserId: 1,
        authorDisplayName: "Admin",
        updatedByUserId: 1,
        createdAt: "2026-12-12T12:00:00Z",
        updatedAt: "2026-12-12T12:01:00Z",
      });
    });

    await waitFor(() => {
      expect(screen.queryAllByText("Retracted Race Notice")).toHaveLength(0);
    });
    expect(mockGetStatusOverview).toHaveBeenCalledTimes(1);

    resolveRefetch({
      overallStatus: "operational",
      generatedAt: "2026-12-12T12:02:00Z",
      groups: [],
      activeIncidents: [],
      recentIncidents: [],
      maintenanceWindows: [],
    });

    expect(await screen.findByTestId("status-overall-banner")).toHaveAttribute(
      "data-status",
      "unconfigured",
    );
    expect(screen.queryByText("Retracted Race Notice")).toBeNull();
  });

  it("Blocker #2: disables Edit while retract is pending and omits unchanged isPublished on text-only PATCH", async () => {
    const user = userEvent.setup();
    const initialRow = {
      id: 903,
      incidentId: 101,
      statusPhase: "investigating" as const,
      impactLevel: "minor" as const,
      headline: "Original Headline",
      message: "Original message",
      isPublished: true,
      authorUserId: 1,
      authorDisplayName: "Admin",
      updatedByUserId: null,
      createdAt: "2026-12-12T12:00:00Z",
      updatedAt: "2026-12-12T12:00:00Z",
    };

    mockListUpdates
      .mockResolvedValueOnce({ items: [initialRow] })
      .mockResolvedValue({ items: [{ ...initialRow, isPublished: false }] });

    let resolveToggle!: (val: IncidentStatusUpdate) => void;
    mockPatchUpdate.mockReturnValueOnce(
      new Promise<IncidentStatusUpdate>((resolve) => {
        resolveToggle = resolve;
      }),
    );

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <IncidentStatusUpdatesPanel
              incidentId={101}
              incidentResourceId={42}
              canMutate
              isAdmin
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const toggleBtn = await screen.findByTestId("incident-status-update-toggle-903");
    const editBtn = screen.getByTestId("incident-status-update-edit-903");
    expect(editBtn).not.toBeDisabled();

    // Trigger Retract -> Edit button must immediately disable while PATCH is pending
    await user.click(toggleBtn);
    expect(toggleBtn).toBeDisabled();
    expect(editBtn).toBeDisabled();

    await act(async () => {
      resolveToggle({ ...initialRow, isPublished: false });
    });

    // Wait for list refetch to reflect Draft / Retracted and re-enable Edit
    await waitFor(() => {
      expect(screen.getByTestId("incident-status-update-pub-badge-903")).toHaveTextContent(
        "Draft / Retracted",
      );
      expect(screen.getByTestId("incident-status-update-edit-903")).not.toBeDisabled();
    });

    // Open Edit, change ONLY message, save -> PATCH must OMIT isPublished!
    mockPatchUpdate.mockResolvedValueOnce({
      ...initialRow,
      isPublished: false,
      message: "Clarified internal draft text",
    });

    await user.click(screen.getByTestId("incident-status-update-edit-903"));
    const dialog = await screen.findByTestId("incident-status-update-dialog");
    const msgInput = within(dialog).getByTestId("status-update-message-input");
    await user.clear(msgInput);
    await user.type(msgInput, "Clarified internal draft text");
    await user.click(within(dialog).getByTestId("status-update-submit"));

    await waitFor(() => {
      expect(mockPatchUpdate).toHaveBeenCalledTimes(2);
    });
    const textPatchBody = mockPatchUpdate.mock.calls[1][2] as Record<string, unknown>;
    expect(textPatchBody).toEqual({ message: "Clarified internal draft text" });
    expect("isPublished" in textPatchBody).toBe(false);
  });

  it("P1-7 mounted guard: renders invalid timestamps safely without throwing RangeError on ExpiryRadarPage and TlsDetailSheet", async () => {
    const badItem = {
      itemKind: "tls_cert" as const,
      itemId: 99,
      displayName: "bad-date.example.com",
      resourceId: 99,
      resourceType: "service" as const,
      environmentId: 1,
      environmentSlug: "prod",
      environmentTier: "production",
      ownerName: "SRE",
      bucket: "expired" as const,
      expiresAt: "not-a-date",
      daysRemaining: 0,
      hoursRemaining: 0,
      tls: {
        targetHost: "bad-date.example.com",
        port: 443,
        serverName: "bad-date.example.com",
        subjectCn: "bad-date.example.com",
        issuerCn: "Test CA",
        serialHex: "01",
        fingerprintSha256: "c".repeat(64),
        tlsVersion: "TLS 1.3",
        notBefore: "not-a-date",
        chainVerified: true,
        scanStatus: "ok" as const,
        lastError: null,
        scannedAt: "not-a-date",
      },
    };

    mockListRadar.mockResolvedValue({
      summary: {
        total: 1,
        expired: 1,
        critical: 0,
        warning: 0,
        healthy: 0,
        tlsCerts: 1,
        machineCredentials: 0,
        queryAccessGrants: 0,
      },
      items: [badItem],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "admin@example.com", displayName: "Admin", role: "admin" }}
          >
            <ExpiryRadarPage />
            <TlsDetailSheet item={badItem} onClose={vi.fn()} />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    const row = await screen.findByTestId("expiry-row-tls_cert-99");
    expect(row).toHaveTextContent("Unknown");
    expect(row).not.toHaveTextContent("NaN");
    expect(screen.getByTestId("expiry-tls-detail-sheet")).toHaveTextContent("Unknown");
  });

  it("P2-8 fail-closed: hides editor schedule row actions when environmentTier is omitted until environments resolve", async () => {
    const jobWithoutTier = makeJob({
      id: 31,
      name: "Omitted Tier Job",
      scopeEnvironmentId: 2,
      environmentName: undefined,
      environmentTier: undefined,
    });
    mockListJobs.mockResolvedValue({
      items: [jobWithoutTier],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    let resolveEnvs!: (val: Awaited<ReturnType<typeof listEnvironments>>) => void;
    mockListEnvs.mockReturnValueOnce(
      new Promise<Awaited<ReturnType<typeof listEnvironments>>>((resolve) => {
        resolveEnvs = resolve;
      }),
    );

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ email: "ed@example.com", displayName: "Editor", role: "editor" }}
          >
            <SchedulesPage />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Row rendered, but environments still pending -> fail closed (hide edit/trigger/delete!)
    expect(await screen.findByTestId("schedule-row-31")).toBeInTheDocument();
    expect(screen.queryByTestId("schedule-edit-button-31")).toBeNull();
    expect(screen.queryByTestId("schedule-trigger-button-31")).toBeNull();

    // Once environments resolve with id=2 -> tier="staging", actions unlock
    await act(async () => {
      resolveEnvs([
        {
          id: 1,
          slug: "prod",
          name: "Production",
          tier: "production",
          description: "",
          createdAt: "2026-01-01T00:00:00Z",
        },
        {
          id: 2,
          slug: "staging",
          name: "Staging",
          tier: "staging",
          description: "",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ]);
    });

    expect(await screen.findByTestId("schedule-edit-button-31")).toBeInTheDocument();
    expect(screen.getByTestId("schedule-trigger-button-31")).toBeInTheDocument();
  });
});
