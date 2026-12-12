import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    {
      id: 1,
      name: "Production",
      slug: "prod",
      tier: "production",
      description: "",
      createdAt: "",
    },
  ]),
  listOwners: vi.fn().mockResolvedValue([
    { id: 2, name: "Platform SRE", contact: "", description: "", createdAt: "" },
  ]),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn().mockResolvedValue({
    items: [
      { id: 10, slug: "sre", name: "SRE Core", description: "", ownerId: 2, version: 1 },
    ],
  }),
}));

vi.mock("@/services/resources", () => ({
  listResources: vi.fn().mockResolvedValue({
    items: [
      {
        id: 42,
        resourceType: "service",
        name: "checkout-api",
        displayName: "Checkout API",
        environmentId: 1,
        environmentName: "Production",
        ownerId: 2,
        ownerName: "Platform SRE",
        lifecycleStatus: "running",
        healthStatus: "healthy",
        source: "manual",
        resourceSubtype: "api",
        externalId: "",
        labels: {},
        createdAt: "",
        updatedAt: "",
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
  }),
}));

vi.mock("@/services/runbooks", () => ({
  listRunbooks: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: {
      page: 1,
      pageSize: 100,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
}));

import { IncidentStatusUpdatesPanel } from "@/components/incidents/incident-status-updates-panel";
import { ExpiryRadarPage } from "@/components/ops/expiry-radar/expiry-radar-page";
import { SchedulesPage } from "@/components/ops/schedules/schedules-page";
import { StatusOverviewPage } from "@/components/ops/status-page/status-overview-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { ResourceProbeConfigCard } from "@/components/resources/resource-probe-config-card";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  listResourceProbeConfigs,
  upsertResourceProbeConfig,
} from "@/services/blast-radius";
import { listExpiryRadar } from "@/services/expiry-radar";
import {
  createScheduledJob,
  listScheduledJobRuns,
  listScheduledJobs,
  triggerScheduledJob,
} from "@/services/schedules";
import {
  createIncidentStatusUpdate,
  createStatusPageComponent,
  getStatusOverview,
  listIncidentStatusUpdates,
  listStatusPageComponents,
  updateIncidentStatusUpdate,
} from "@/services/status-page";
import type { ExpiryRadarListResponse } from "@/types/expiry-radar";
import type { ScheduledJob } from "@/types/schedules";
import type { StatusOverviewResponse } from "@/types/status-page";

const mockListJobs = vi.mocked(listScheduledJobs);
const mockCreateJob = vi.mocked(createScheduledJob);
const mockTriggerJob = vi.mocked(triggerScheduledJob);
const mockListRuns = vi.mocked(listScheduledJobRuns);
const mockListRadar = vi.mocked(listExpiryRadar);
const mockGetStatusOverview = vi.mocked(getStatusOverview);
const mockListStatusComponents = vi.mocked(listStatusPageComponents);
const mockCreateStatusComponent = vi.mocked(createStatusPageComponent);
const mockListUpdates = vi.mocked(listIncidentStatusUpdates);
const mockCreateUpdate = vi.mocked(createIncidentStatusUpdate);
const mockPatchUpdate = vi.mocked(updateIncidentStatusUpdate);
const mockListProbes = vi.mocked(listResourceProbeConfigs);
const mockUpsertProbe = vi.mocked(upsertResourceProbeConfig);

function wrap(ui: React.ReactNode, role: "admin" | "editor" | "viewer" = "admin") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <OperatorSessionProvider
          initialIdentity={{
            email: `${role}@example.com`,
            displayName: role,
            role,
          }}
        >
          {ui}
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

const SAMPLE_JOB: ScheduledJob = {
  id: 11,
  name: "Prod Health Probes",
  description: "Active probe loop",
  jobKind: "active_health_probe",
  cronExpr: "*/5 * * * *",
  timezone: "UTC",
  enabled: true,
  isGlobal: false,
  scopeEnvironmentId: 1,
  scopeOwnerId: null,
  owningTeamId: null,
  environmentName: "Production",
  configJson: { includeDefaultTargets: false, timeoutSeconds: 5, maxTargets: 100 },
  status: "idle",
  nextRunAt: "2026-12-12T12:05:00Z",
  lastRunId: 501,
  lastRunAt: "2026-12-12T12:00:00Z",
  lastRunStatus: "succeeded",
  lastRunDurationMs: 420,
  lastError: null,
  version: 1,
  createdByUserId: 1,
  updatedByUserId: null,
  createdAt: "2026-12-12T00:00:00Z",
  updatedAt: "2026-12-12T00:00:00Z",
};

const SAMPLE_RADAR: ExpiryRadarListResponse = {
  summary: {
    total: 2,
    expired: 1,
    critical: 1,
    warning: 0,
    healthy: 0,
    tlsCerts: 1,
    machineCredentials: 1,
    queryAccessGrants: 0,
  },
  items: [
    {
      itemKind: "tls_cert",
      itemId: 42,
      displayName: "checkout.example.com",
      resourceId: 42,
      resourceType: "service",
      environmentId: 1,
      environmentSlug: "prod",
      environmentTier: "production",
      ownerName: "Platform SRE",
      bucket: "expired",
      expiresAt: "2026-12-10T00:00:00Z",
      daysRemaining: -2,
      hoursRemaining: -48,
      tls: {
        targetHost: "checkout.example.com",
        port: 443,
        serverName: "checkout.example.com",
        subjectCn: "checkout.example.com",
        issuerCn: "Let's Encrypt R3",
        serialHex: "0a1b2c",
        fingerprintSha256: "a".repeat(64),
        tlsVersion: "TLS 1.3",
        notBefore: "2026-09-10T00:00:00Z",
        chainVerified: false,
        scanStatus: "ok",
        lastError: "cert_expired",
        scannedAt: "2026-12-12T11:00:00Z",
      },
    },
    {
      itemKind: "machine_credential",
      itemId: 77,
      displayName: "ci-bot-token",
      resourceId: null,
      resourceType: null,
      environmentId: null,
      environmentSlug: null,
      environmentTier: null,
      ownerName: null,
      bucket: "7d",
      expiresAt: "2026-12-17T00:00:00Z",
      daysRemaining: 5,
      hoursRemaining: 120,
      credential: {
        principalId: 9,
        principalName: "ci-bot",
        principalKind: "personal",
        scopes: ["ops:read"],
        lastUsedAt: "2026-12-12T08:00:00Z",
      },
    },
  ],
  pageInfo: {
    page: 1,
    pageSize: 20,
    totalItems: 2,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  },
};

const SAMPLE_STATUS_OVERVIEW: StatusOverviewResponse = {
  overallStatus: "degraded",
  generatedAt: "2026-12-12T12:00:00Z",
  groups: [
    {
      name: "Core Services",
      status: "degraded",
      components: [
        {
          id: 5,
          displayName: "Checkout API",
          componentGroup: "Core Services",
          description: "Customer checkout and payment orchestration",
          displayOrder: 0,
          status: "degraded",
          slo30d: {
            sliKind: "probe_availability",
            targetPercent: 99.9,
            actualPercent: null,
            budgetStatus: "insufficient_data",
            dataStatus: "insufficient_data",
          },
        },
      ],
    },
  ],
  activeIncidents: [
    {
      incidentId: 101,
      incidentKey: "INC-2026-0101",
      status: "acknowledged",
      severity: "p2",
      currentPhase: "investigating",
      currentImpact: "minor",
      headline: "Elevated checkout latency",
      latestUpdateAt: "2026-12-12T11:55:00Z",
      affectedComponentIds: [5],
      updates: [
        {
          id: 801,
          statusPhase: "investigating",
          impactLevel: "minor",
          headline: "Elevated checkout latency",
          message: "Engineers are investigating slower responses on checkout requests.",
          createdAt: "2026-12-12T11:55:00Z",
          updatedAt: "2026-12-12T11:55:00Z",
        },
      ],
    },
  ],
  recentIncidents: [],
  maintenanceWindows: [
    {
      id: 30,
      name: "Scheduled database failover drill",
      status: "scheduled",
      startsAt: "2026-12-14T02:00:00Z",
      endsAt: "2026-12-14T03:00:00Z",
      affectedComponentIds: [5],
    },
  ],
};

describe("v1.6.0 Scheduler, Expiry Radar, Status Page, Stakeholder Updates & Probe targetHost UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders /schedules with trigger 409 handling, runs drawer, role gating for editor vs viewer", async () => {
    const user = userEvent.setup();
    mockListJobs.mockResolvedValue({
      items: [SAMPLE_JOB],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    mockTriggerJob.mockRejectedValueOnce(
      new ApiError(409, "already running", undefined, "scheduled_job_already_running"),
    );
    mockListRuns.mockResolvedValueOnce({
      items: [
        {
          id: 501,
          jobId: 11,
          jobKind: "active_health_probe",
          triggerSource: "manual",
          triggeredByUserId: 1,
          replicaId: "ctrl-pod-a",
          status: "succeeded",
          startedAt: "2026-12-12T12:00:00Z",
          completedAt: "2026-12-12T12:00:01Z",
          durationMs: 420,
          summaryJson: { probedCount: 12, healthyCount: 11 },
          errorCode: null,
          errorSummary: null,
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
    mockCreateJob.mockResolvedValueOnce({ ...SAMPLE_JOB, id: 12, name: "TLS Scan" });

    // 1. Admin triggers -> 409 cooldown message shown cleanly, opens runs drawer, creates job
    const { unmount } = wrap(<SchedulesPage />, "admin");
    expect(await screen.findByText("Prod Health Probes")).toBeInTheDocument();

    await user.click(screen.getByTestId("schedule-trigger-button-11"));
    expect(await screen.findByTestId("schedules-error-banner")).toHaveTextContent(
      "15-second manual trigger cooldown",
    );

    await user.click(screen.getByTestId("schedule-runs-button-11"));
    const runsSheet = await screen.findByTestId("schedule-runs-sheet");
    expect(within(runsSheet).getByText("ctrl-pod-a")).toBeInTheDocument();
    expect(within(runsSheet).getByText("12")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await user.click(screen.getByTestId("schedules-create-button"));
    const dialog = await screen.findByTestId("schedule-form-dialog");
    expect(within(dialog).getByTestId("schedule-is-global-checkbox")).toBeInTheDocument();
    await user.type(within(dialog).getByTestId("schedule-name-input"), "TLS Scan");
    await user.selectOptions(
      within(dialog).getByTestId("schedule-kind-select"),
      "tls_cert_scan",
    );
    await user.click(within(dialog).getByTestId("schedule-cron-preset-hourly"));
    await user.click(within(dialog).getByTestId("schedule-form-submit"));

    await waitFor(() => {
      expect(mockCreateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "TLS Scan",
          jobKind: "tls_cert_scan",
          cronExpr: "0 * * * *",
          timezone: "UTC",
        }),
      );
    });
    unmount();

    // 2. Editor cannot select expiry_radar_sweep or toggle isGlobal
    const editorRender = wrap(<SchedulesPage />, "editor");
    await user.click(await screen.findByTestId("schedules-create-button"));
    const editorDialog = await screen.findByTestId("schedule-form-dialog");
    expect(within(editorDialog).queryByTestId("schedule-is-global-checkbox")).toBeNull();
    const kindOptions = within(editorDialog)
      .getByTestId("schedule-kind-select")
      .querySelectorAll("option");
    expect([...kindOptions].map((o) => o.value)).not.toContain("expiry_radar_sweep");
    editorRender.unmount();

    // 3. Viewer is strictly read-only
    wrap(<SchedulesPage />, "viewer");
    expect(await screen.findByTestId("schedule-runs-button-11")).toBeInTheDocument();
    expect(screen.getByTestId("schedules-viewer-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("schedules-create-button")).toBeNull();
    expect(screen.queryByTestId("schedule-trigger-button-11")).toBeNull();
    expect(screen.queryByTestId("schedule-edit-button-11")).toBeNull();
    expect(screen.queryByTestId("schedule-delete-button-11")).toBeNull();
  });

  it("renders /expiry-radar KPIs, filters, and TLS metadata detail drawer with zero secrets", async () => {
    const user = userEvent.setup();
    mockListRadar.mockResolvedValue(SAMPLE_RADAR);

    wrap(<ExpiryRadarPage />, "viewer");
    expect(await screen.findByTestId("expiry-row-tls_cert-42")).toBeInTheDocument();
    expect(screen.getByTestId("expiry-radar-scope-notice")).toHaveTextContent(
      "Scope-isolated view",
    );
    expect(screen.getByTestId("expiry-kpi-expired")).toHaveTextContent("1");
    expect(screen.getByTestId("expiry-row-machine_credential-77")).toBeInTheDocument();

    await user.click(screen.getByTestId("expiry-inspect-tls-42"));
    const tlsSheet = await screen.findByTestId("expiry-tls-detail-sheet");
    expect(within(tlsSheet).getByTestId("expiry-tls-subject-cn")).toHaveTextContent(
      "checkout.example.com",
    );
    expect(within(tlsSheet).getByTestId("expiry-tls-issuer-cn")).toHaveTextContent(
      "Let's Encrypt R3",
    );
    expect(within(tlsSheet).getByTestId("expiry-tls-last-error")).toHaveTextContent(
      "Certificate has expired",
    );
    expect(within(tlsSheet).getByTestId("expiry-tls-fingerprint")).toHaveTextContent(
      "a".repeat(64),
    );
  });

  it("renders /status with honest insufficient_data SLO (never fake 100%), curated incidents, and admin component manager conflict handling", async () => {
    const user = userEvent.setup();
    mockGetStatusOverview.mockResolvedValue(SAMPLE_STATUS_OVERVIEW);
    mockListStatusComponents.mockResolvedValue({ items: [] });
    mockCreateStatusComponent.mockRejectedValueOnce(
      new ApiError(409, "conflict", undefined, "status_component_conflict"),
    );

    // 1. Viewer sees overview cleanly with ZERO Manage Components button and honest SLO text
    const viewerRender = wrap(<StatusOverviewPage />, "viewer");
    const banner = await screen.findByTestId("status-overall-banner");
    expect(banner).toHaveAttribute("data-status", "degraded");
    expect(screen.queryByTestId("status-manage-components-button")).toBeNull();
    expect(
      screen.getByTestId("status-component-slo-insufficient-5"),
    ).toHaveTextContent("Insufficient data");
    expect(screen.getByTestId("status-component-slo-5").textContent).not.toContain(
      "100%",
    );
    expect(screen.getByTestId("status-incident-card-INC-2026-0101")).toHaveTextContent(
      "Elevated checkout latency",
    );
    expect(screen.getByTestId("status-maintenance-row-30")).toHaveTextContent(
      "Scheduled database failover drill",
    );
    viewerRender.unmount();

    // 2. Admin opens Manage Components drawer and surfaces 409 status_component_conflict
    wrap(<StatusOverviewPage />, "admin");
    await user.click(
      await screen.findByTestId("status-manage-components-button"),
    );
    const sheet = await screen.findByTestId("status-manage-components-sheet");
    await user.click(within(sheet).getByTestId("status-component-add-button"));
    await user.selectOptions(
      within(sheet).getByTestId("status-component-resource-select"),
      "42",
    );
    await user.type(
      within(sheet).getByTestId("status-component-display-name-input"),
      "Checkout API",
    );
    await user.click(within(sheet).getByTestId("status-component-submit"));
    expect(
      await within(sheet).findByTestId("status-component-form-error"),
    ).toHaveTextContent("already registered as a status page component");
  });

  it("renders IncidentStatusUpdatesPanel with publish/retract for editors and read-only for viewers", async () => {
    const user = userEvent.setup();
    mockListUpdates
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({
        items: [
          {
            id: 901,
            incidentId: 101,
            statusPhase: "investigating",
            impactLevel: "major",
            headline: "Checkout API degraded",
            message: "Mitigation in progress.",
            isPublished: true,
            authorUserId: 2,
            authorDisplayName: "SRE Editor",
            updatedByUserId: null,
            createdAt: "2026-12-12T12:00:00Z",
            updatedAt: "2026-12-12T12:00:00Z",
          },
        ],
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: 901,
            incidentId: 101,
            statusPhase: "investigating",
            impactLevel: "major",
            headline: "Checkout API degraded",
            message: "Mitigation in progress.",
            isPublished: false,
            authorUserId: 2,
            authorDisplayName: "SRE Editor",
            updatedByUserId: 2,
            createdAt: "2026-12-12T12:00:00Z",
            updatedAt: "2026-12-12T12:01:00Z",
          },
        ],
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: 901,
            incidentId: 101,
            statusPhase: "investigating",
            impactLevel: "major",
            headline: "Checkout API degraded",
            message: "Mitigation in progress.",
            isPublished: true,
            authorUserId: 2,
            authorDisplayName: "SRE Editor",
            updatedByUserId: null,
            createdAt: "2026-12-12T12:00:00Z",
            updatedAt: "2026-12-12T12:00:00Z",
          },
        ],
      });

    mockCreateUpdate.mockResolvedValueOnce({
      id: 901,
      incidentId: 101,
      statusPhase: "investigating",
      impactLevel: "major",
      headline: "Checkout API degraded",
      message: "Mitigation in progress.",
      isPublished: true,
      authorUserId: 2,
      authorDisplayName: "SRE Editor",
      updatedByUserId: null,
      createdAt: "2026-12-12T12:00:00Z",
      updatedAt: "2026-12-12T12:00:00Z",
    });
    mockPatchUpdate.mockResolvedValueOnce({
      id: 901,
      incidentId: 101,
      statusPhase: "investigating",
      impactLevel: "major",
      headline: "Checkout API degraded",
      message: "Mitigation in progress.",
      isPublished: false,
      authorUserId: 2,
      authorDisplayName: "SRE Editor",
      updatedByUserId: 2,
      createdAt: "2026-12-12T12:00:00Z",
      updatedAt: "2026-12-12T12:01:00Z",
    });

    const editorRender = wrap(
      <IncidentStatusUpdatesPanel incidentId={101} canMutate />,
      "editor",
    );
    await user.click(
      await screen.findByTestId("incident-status-update-create-button"),
    );
    const dialog = await screen.findByTestId("incident-status-update-dialog");
    await user.selectOptions(
      within(dialog).getByTestId("status-update-impact-select"),
      "major",
    );
    await user.type(
      within(dialog).getByTestId("status-update-headline-input"),
      "Checkout API degraded",
    );
    await user.type(
      within(dialog).getByTestId("status-update-message-input"),
      "Mitigation in progress.",
    );
    await user.click(within(dialog).getByTestId("status-update-submit"));

    await waitFor(() => {
      expect(mockCreateUpdate).toHaveBeenCalledWith(101, {
        statusPhase: "investigating",
        impactLevel: "major",
        headline: "Checkout API degraded",
        message: "Mitigation in progress.",
        isPublished: true,
      });
    });

    const retractBtn = await screen.findByTestId(
      "incident-status-update-toggle-901",
    );
    await user.click(retractBtn);
    await waitFor(() => {
      expect(mockPatchUpdate).toHaveBeenCalledWith(101, 901, {
        isPublished: false,
      });
    });
    editorRender.unmount();

    // Viewer is read-only and sees loaded rows without mutation controls
    wrap(
      <IncidentStatusUpdatesPanel
        incidentId={101}
        incidentResourceId={42}
        canMutate={false}
      />,
      "viewer",
    );
    expect(
      await screen.findByTestId("incident-status-update-row-901"),
    ).toHaveTextContent("Checkout API degraded");
    expect(
      screen.getByTestId("incident-status-updates-viewer-hint"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("incident-status-update-create-button"),
    ).toBeNull();
    expect(
      screen.queryByTestId("incident-status-update-toggle-901"),
    ).toBeNull();
    expect(
      screen.queryByTestId("incident-status-update-edit-901"),
    ).toBeNull();
  });

  it("shows and validates targetHost on ResourceProbeConfigCard strictly for service/database_cluster/control_plane_component CIs", async () => {
    const user = userEvent.setup();
    mockListProbes.mockResolvedValue({ items: [] });
    mockUpsertProbe.mockResolvedValueOnce({
      resourceId: 42,
      resourceType: "service",
      protocol: "https",
      port: 443,
      path: "/healthz",
      expectedStatus: 200,
      tlsServerName: "api.example.com",
      targetHost: "api.example.com",
      enabled: true,
      createdAt: "2026-12-12T00:00:00Z",
      updatedAt: "2026-12-12T00:00:00Z",
    });

    // Eligible: service
    const serviceRender = wrap(
      <ResourceProbeConfigCard resourceId={42} resourceType="service" />,
      "admin",
    );
    await user.click(await screen.findByTestId("probe-config-create-button"));
    const dialog = await screen.findByTestId("probe-config-dialog");
    const targetInput = within(dialog).getByTestId("probe-target-host-input");
    await user.type(targetInput, "https://bad.example.com:443/path");
    await user.click(within(dialog).getByTestId("probe-config-submit"));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "bare hostname or IP literal",
    );

    await user.clear(targetInput);
    await user.type(targetInput, "api.example.com");
    await user.click(within(dialog).getByTestId("probe-config-submit"));

    await waitFor(() => {
      expect(mockUpsertProbe).toHaveBeenCalledWith(42, {
        protocol: "http",
        port: null,
        path: "/healthz",
        expectedStatus: 200,
        tlsServerName: null,
        targetHost: "api.example.com",
        enabled: true,
      });
    });
    serviceRender.unmount();

    // Ineligible: database_instance must NOT render targetHost input
    wrap(
      <ResourceProbeConfigCard resourceId={99} resourceType="database_instance" />,
      "admin",
    );
    await user.click(await screen.findByTestId("probe-config-create-button"));
    const dbDialog = await screen.findByTestId("probe-config-dialog");
    expect(within(dbDialog).queryByTestId("probe-target-host-input")).toBeNull();
  });
});
