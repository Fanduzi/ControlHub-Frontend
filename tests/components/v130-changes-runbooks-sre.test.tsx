import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/changes", () => ({
  listChanges: vi.fn(),
  getChange: vi.fn(),
  createChange: vi.fn(),
  patchChange: vi.fn(),
  submitChange: vi.fn(),
  approveChange: vi.fn(),
  rejectChange: vi.fn(),
  startChange: vi.fn(),
  completeChange: vi.fn(),
  cancelChange: vi.fn(),
  listGovernanceWindows: vi.fn(),
  getGovernanceWindow: vi.fn(),
  createGovernanceWindow: vi.fn(),
  cancelGovernanceWindow: vi.fn(),
}));

vi.mock("@/services/runbooks", () => ({
  listRunbooks: vi.fn(),
  getRunbook: vi.fn(),
  createRunbook: vi.fn(),
  createRunbookVersion: vi.fn(),
  publishRunbook: vi.fn(),
  archiveRunbook: vi.fn(),
  dryRunRunbook: vi.fn(),
  createRunbookExecution: vi.fn(),
  listRunbookExecutions: vi.fn(),
  getRunbookExecution: vi.fn(),
  approveRunbookExecution: vi.fn(),
  rejectRunbookExecution: vi.fn(),
  executeRunbookExecution: vi.fn(),
  cancelRunbookExecution: vi.fn(),
  listRunbookTargets: vi.fn(),
  getRunbookTarget: vi.fn(),
  createRunbookTarget: vi.fn(),
  updateRunbookTarget: vi.fn(),
  deleteRunbookTarget: vi.fn(),
  rewrapRunbookTargets: vi.fn(),
}));

vi.mock("@/services/status-page", () => ({
  listIncidentStatusUpdates: vi.fn().mockResolvedValue({ items: [] }),
  createIncidentStatusUpdate: vi.fn(),
  updateIncidentStatusUpdate: vi.fn(),
}));

vi.mock("@/services/sre", () => ({
  getSREMetrics: vi.fn(),
  getSRETrends: vi.fn(),
  listDiscoveryRuns: vi.fn(),
  listServiceSLOs: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: {
      page: 1,
      pageSize: 50,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
  createServiceSLO: vi.fn(),
  updateServiceSLO: vi.fn(),
  deleteServiceSLO: vi.fn(),
}));

vi.mock("@/services/incidents", () => ({
  getIncident: vi.fn(),
  listIncidents: vi.fn(),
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
      {
        id: 10,
        slug: "sre",
        name: "SRE Core",
        description: "",
        ownerId: null,
        version: 1,
      },
    ],
  }),
}));

vi.mock("@/services/resources", () => ({
  listResources: vi.fn().mockResolvedValue({
    items: [
      {
        id: 55,
        resourceType: "service",
        name: "checkout-api",
        displayName: "Checkout API",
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

import { ChangesPage } from "@/components/changes/changes-page";
import { IncidentDetailView } from "@/components/incidents/incident-detail-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { RunbooksPage } from "@/components/runbooks/runbooks-page";
import { SreDashboardPage } from "@/components/sre/sre-dashboard-page";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import {
  approveChange,
  cancelGovernanceWindow,
  createGovernanceWindow,
  getChange,
  listChanges,
  listGovernanceWindows,
  submitChange,
} from "@/services/changes";
import { getIncident } from "@/services/incidents";
import {
  createRunbookExecution,
  dryRunRunbook,
  getRunbook,
  getRunbookExecution,
  listRunbookExecutions,
  listRunbooks,
  listRunbookTargets,
  rewrapRunbookTargets,
} from "@/services/runbooks";
import { getSREMetrics, getSRETrends, listDiscoveryRuns } from "@/services/sre";
import type { ChangeRequest, GovernanceWindow } from "@/types/change";
import type { IncidentDetail } from "@/types/incident";
import type {
  RunbookDetail,
  RunbookExecution,
  RunbookTarget,
} from "@/types/runbook";
import type {
  DiscoveryRun,
  SREMetricsResponse,
  SRETrendsResponse,
} from "@/types/sre";

const mockListChanges = vi.mocked(listChanges);
const mockGetChange = vi.mocked(getChange);
const mockSubmitChange = vi.mocked(submitChange);
const mockApproveChange = vi.mocked(approveChange);
const mockListWindows = vi.mocked(listGovernanceWindows);
const mockCreateWindow = vi.mocked(createGovernanceWindow);
const mockCancelWindow = vi.mocked(cancelGovernanceWindow);

const mockListRunbooks = vi.mocked(listRunbooks);
const mockGetRunbook = vi.mocked(getRunbook);
const mockDryRun = vi.mocked(dryRunRunbook);
const mockCreateExec = vi.mocked(createRunbookExecution);
const mockListExecs = vi.mocked(listRunbookExecutions);
const mockGetExec = vi.mocked(getRunbookExecution);
const mockListTargets = vi.mocked(listRunbookTargets);
const mockRewrapTargets = vi.mocked(rewrapRunbookTargets);

const mockGetIncident = vi.mocked(getIncident);
const mockGetSREMetrics = vi.mocked(getSREMetrics);
const mockGetSRETrends = vi.mocked(getSRETrends);
const mockListDiscoveryRuns = vi.mocked(listDiscoveryRuns);

const EMPTY_PAGE = {
  page: 1,
  pageSize: 20,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const NOW_ISO = new Date().toISOString();
const PLUS_4H_ISO = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
const MINUS_1H_ISO = new Date(Date.now() - 3600 * 1000).toISOString();

const SAMPLE_CHANGE: ChangeRequest = {
  id: 11,
  changeKey: "CHG-2026-0011",
  title: "Scale checkout connection pool",
  description: "Raise max connections from 100 to 150",
  changeType: "config",
  riskLevel: "high",
  status: "draft",
  resourceId: 55,
  scopeEnvironmentId: 1,
  scopeOwnerId: null,
  owningTeamId: 10,
  plannedStartAt: NOW_ISO,
  plannedEndAt: PLUS_4H_ISO,
  rollbackPlan: "Revert config map revision",
  specSha256: "abcdef1234567890abcdef1234567890",
  requesterUserId: 1,
  approvedByUserId: null,
  approvedAt: null,
  approvalExpiresAt: null,
  rejectedByUserId: null,
  rejectionReason: null,
  freezeOverride: false,
  freezeOverrideWindowId: null,
  freezeOverrideByUserId: null,
  freezeOverrideReason: null,
  freezeOverrideAt: null,
  linkedIncidentId: 101,
  startedAt: null,
  completedAt: null,
  outcomeSummary: null,
  version: 1,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
  environmentName: "Production",
  environmentTier: "production",
  owningTeamSlug: "sre",
  owningTeamName: "SRE Core",
};

const SAMPLE_FREEZE: GovernanceWindow = {
  id: 21,
  windowKind: "change_freeze",
  name: "Holiday Release Freeze",
  reason: "Peak traffic event",
  suppressAlerts: false,
  blockChanges: true,
  allowEmergencyOverride: true,
  scopeEnvironmentId: 1,
  scopeOwnerId: null,
  teamId: null,
  resourceId: null,
  startsAt: MINUS_1H_ISO,
  endsAt: PLUS_4H_ISO,
  createdByUserId: 1,
  cancelledByUserId: null,
  cancelledAt: null,
  createdAt: MINUS_1H_ISO,
  updatedAt: MINUS_1H_ISO,
  environmentName: "Production",
  environmentTier: "production",
  teamName: null,
};

const SAMPLE_TARGET: RunbookTarget = {
  id: 31,
  name: "staging-ops-hook",
  targetType: "webhook",
  description: "Staging cache flush webhook",
  scopeEnvironmentId: 2,
  environmentName: "Staging",
  environmentTier: "staging",
  config: {
    webhook: {
      url: "https://hooks.example.com/runbook",
      method: "POST",
      authMode: "bearer",
      timeoutSeconds: 10,
    },
  },
  hasSecret: true,
  enabled: true,
  version: 2,
  createdByUserId: 1,
  updatedByUserId: 1,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

const SAMPLE_RUNBOOK_DETAIL: RunbookDetail = {
  runbook: {
    id: 41,
    slug: "staging-cache-flush",
    name: "Flush Staging Cache",
    description: "Safely flush edge cache",
    owningTeamId: 10,
    scopeEnvironmentId: 2,
    scopeOwnerId: null,
    isGlobal: false,
    targetId: 31,
    actionKind: "webhook_call",
    requiresApproval: true,
    ruleKey: "high_latency",
    resourceType: "service",
    latestVersion: 1,
    publishedVersion: 1,
    status: "published",
    createdByUserId: 1,
    updatedByUserId: 1,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    targetName: "staging-ops-hook",
    targetType: "webhook",
    environmentName: "Staging",
    environmentTier: "staging",
    owningTeamName: "SRE Core",
  },
  versions: [
    {
      id: 410,
      runbookId: 41,
      version: 1,
      targetId: 31,
      actionKind: "webhook_call",
      sopMarkdown: "# Flush SOP\n\nCheck metrics first.\n\n<script>alert(1)</script>",
      parametersSchema: [
        {
          name: "namespace",
          format: "k8s_dns_label",
          required: true,
          default: "staging",
          description: "Target namespace",
        },
      ],
      actionConfig: {},
      specSha256: "99887766554433221100",
      createdByUserId: 1,
      createdAt: NOW_ISO,
    },
  ],
};

const SAMPLE_EXECUTION: RunbookExecution = {
  id: 51,
  executionKey: "RBX-2026-0051",
  runbookId: 41,
  runbookSlug: "staging-cache-flush",
  runbookName: "Flush Staging Cache",
  actionKind: "webhook_call",
  runbookVersion: 1,
  targetId: 31,
  targetVersion: 2,
  resourceId: 55,
  scopeEnvironmentId: 2,
  scopeOwnerId: null,
  owningTeamId: 10,
  linkedIncidentId: 101,
  linkedChangeId: null,
  dryRun: false,
  params: { namespace: "staging" },
  paramsSha256: "1234567890abcdef",
  status: "pending_approval",
  requestedByUserId: 1,
  approvedByUserId: null,
  approvedAt: null,
  approvalExpiresAt: null,
  rejectedByUserId: null,
  rejectionReason: null,
  executedByUserId: null,
  freezeOverride: false,
  freezeOverrideWindowId: null,
  freezeOverrideByUserId: null,
  freezeOverrideReason: null,
  freezeOverrideAt: null,
  leaseExpiresAt: null,
  httpStatus: null,
  outputSummary: null,
  errorCode: null,
  startedAt: null,
  completedAt: null,
  createdAt: NOW_ISO,
  updatedAt: NOW_ISO,
};

function renderApp(initialEntry: string, locale: "en" | "zh-CN" = "en") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider
        locale={locale}
        messages={locale === "zh-CN" ? zhMessages : enMessages}
      >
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
                <Route path="/changes" element={<ChangesPage />} />
                <Route path="/runbooks" element={<RunbooksPage />} />
                <Route path="/sre-dashboard" element={<SreDashboardPage />} />
                <Route path="/incidents/:id" element={<IncidentDetailView />} />
              </Routes>
            </AppNavigationProvider>
          </MemoryRouter>
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.3.0 Change Center, Governed Runbooks, Incident Suggested SOPs & SRE Dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListChanges.mockResolvedValue({
      items: [SAMPLE_CHANGE],
      pageInfo: EMPTY_PAGE,
    });
    mockGetChange.mockResolvedValue(SAMPLE_CHANGE);
    mockListWindows.mockResolvedValue({ items: [SAMPLE_FREEZE] });
    mockListRunbooks.mockResolvedValue({
      items: [SAMPLE_RUNBOOK_DETAIL.runbook],
      pageInfo: EMPTY_PAGE,
    });
    mockGetRunbook.mockResolvedValue(SAMPLE_RUNBOOK_DETAIL);
    mockListExecs.mockResolvedValue({
      items: [SAMPLE_EXECUTION],
      pageInfo: EMPTY_PAGE,
    });
    mockGetExec.mockResolvedValue(SAMPLE_EXECUTION);
    mockListTargets.mockResolvedValue({ items: [SAMPLE_TARGET] });
  });

  it("renders Change Center KPIs, submits a draft, surfaces self-approval rejection, shows Change Calendar, and manages freeze windows", async () => {
    const user = userEvent.setup();
    const pendingChange: ChangeRequest = {
      ...SAMPLE_CHANGE,
      status: "pending_approval",
    };
    mockSubmitChange.mockResolvedValueOnce(pendingChange);
    mockGetChange
      .mockResolvedValueOnce(SAMPLE_CHANGE)
      .mockResolvedValueOnce(pendingChange);
    mockApproveChange.mockRejectedValueOnce(
      new ApiError(403, "self approval forbidden", undefined, "self_approval_forbidden"),
    );
    mockCancelWindow.mockResolvedValueOnce({
      ...SAMPLE_FREEZE,
      cancelledAt: NOW_ISO,
    });
    mockCreateWindow.mockResolvedValueOnce({
      ...SAMPLE_FREEZE,
      id: 22,
      name: "Weekend Freeze",
    });

    renderApp("/changes");

    expect(await screen.findByText("CHG-2026-0011")).toBeInTheDocument();
    expect(screen.getByTestId("changes-kpi-freezes")).toHaveTextContent("1");

    // Open change detail drawer & submit draft
    await user.click(screen.getByTestId("change-inspect-11"));
    const sheet = await screen.findByTestId("change-detail-sheet");
    await user.click(within(sheet).getByTestId("change-action-submit"));

    await waitFor(() => {
      expect(mockSubmitChange).toHaveBeenCalledWith(11);
    });

    // Attempt self-approval -> clean controlled error copy
    const approveBtn = await within(sheet).findByTestId("change-action-approve");
    await user.click(approveBtn);
    expect(
      await within(sheet).findByTestId("change-detail-error"),
    ).toBeInTheDocument();

    // Close sheet and inspect Change Calendar tab
    await user.keyboard("{Escape}");
    await user.click(screen.getByTestId("changes-tab-calendar"));
    expect(await screen.findByTestId("change-calendar-grid")).toBeInTheDocument();
    expect(screen.getByText("Holiday Release Freeze")).toBeInTheDocument();

    // Switch to Freeze & Maintenance Windows tab and cancel active freeze window (with confirmation)
    await user.click(screen.getByTestId("changes-tab-windows"));
    await user.click(await screen.findByTestId("governance-window-cancel-21"));
    await user.click(await screen.findByTestId("gw-cancel-confirm-submit"));
    await waitFor(() => {
      expect(mockCancelWindow).toHaveBeenCalledWith(21);
    });
  });

  it("renders Runbooks catalog, safe Markdown SOP without script execution, Dry-Run preview with freeze banner, execution creation, and admin target registry rewrap", async () => {
    const user = userEvent.setup();
    mockDryRun.mockResolvedValueOnce({
      runbookId: 41,
      runbookSlug: "staging-cache-flush",
      runbookVersion: 1,
      actionKind: "webhook_call",
      targetId: 31,
      targetName: "staging-ops-hook",
      targetType: "webhook",
      targetVersion: 2,
      validatedParams: { namespace: "staging" },
      paramsSha256: "deadbeef12345678",
      resolvedResource: null,
      blastRadius: {
        rootResourceId: 55,
        hardImpactCount: 2,
        degradedImpactCount: 1,
        riskImpactCount: 0,
        affectedEnvironments: 1,
        affectedTeams: 1,
        restrictedCount: 0,
        hasProductionResources: false,
      },
      activeBlockingFreezes: [
        {
          id: 21,
          windowKind: "change_freeze",
          name: "Holiday Release Freeze",
          reason: "Peak event",
          allowEmergencyOverride: true,
          startsAt: MINUS_1H_ISO,
          endsAt: PLUS_4H_ISO,
        },
      ],
      hiddenBlockingFreezeCount: 1,
      blockedByFreeze: true,
      requiresApproval: true,
      approvalPolicy: "two_person",
      requiresProductionMfa: false,
      actionPreview: {
        method: "POST",
        url: "https://hooks.example.com/***REDACTED***",
      },
    });
    mockCreateExec.mockResolvedValueOnce(SAMPLE_EXECUTION);
    mockRewrapTargets.mockResolvedValueOnce({
      primaryKeyId: "vault-v2",
      totalCount: 1,
      rewrappedCount: 1,
      skippedCount: 0,
    });

    renderApp("/runbooks");

    expect(await screen.findByText("Flush Staging Cache")).toBeInTheDocument();
    await user.click(screen.getByTestId("runbook-inspect-41"));

    const sheet = await screen.findByTestId("runbook-detail-sheet");
    // SafeMarkdownSop renders escaped text without injecting script tags
    const sop = within(sheet).getByTestId("safe-markdown-sop");
    expect(sop.querySelector("script")).toBeNull();
    expect(sop).toHaveTextContent("<script>alert(1)</script>");

    // Run Dry-Run preview
    await user.click(within(sheet).getByTestId("runbook-dryrun-button"));
    const preview = await within(sheet).findByTestId("runbook-dryrun-result");
    expect(
      within(preview).getByTestId("runbook-dryrun-freeze-banner"),
    ).toHaveTextContent("Holiday Release Freeze");
    expect(
      within(preview).getByTestId("runbook-dryrun-action-preview"),
    ).toHaveTextContent("***REDACTED***");

    // Request execution -> switches to Executions tab
    await user.click(
      within(sheet).getByTestId("runbook-execute-request-button"),
    );
    await waitFor(() => {
      expect(mockCreateExec).toHaveBeenCalledWith(
        41,
        expect.objectContaining({ params: { namespace: "staging" } }),
      );
    });
    expect(await screen.findByTestId("execution-row-51")).toHaveTextContent(
      "RBX-2026-0051",
    );
    expect(
      await screen.findByTestId("runbook-execution-detail-sheet"),
    ).toHaveTextContent("RBX-2026-0051");
    await user.keyboard("{Escape}");

    // Switch to Admin Target Registry tab, check zero-SSH notice & vault rewrap
    await user.click(screen.getByTestId("runbooks-tab-targets"));
    expect(
      await screen.findByTestId("runbook-targets-zero-ssh-notice"),
    ).toHaveTextContent("Zero Raw SSH");
    expect(screen.getByText("staging-ops-hook")).toBeInTheDocument();

    await user.click(screen.getByTestId("runbook-targets-rewrap-button"));
    await user.click(
      await screen.findByTestId("runbook-targets-rewrap-confirm"),
    );
    await waitFor(() => {
      expect(mockRewrapTargets).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByTestId("runbook-targets-feedback"),
    ).toHaveTextContent("vault-v2");
  });

  it("surfaces Suggested SOPs & Linked Changes/Runbooks on Incident Detail", async () => {
    const detail: IncidentDetail = {
      incident: {
        id: 101,
        incidentKey: "INC-2026-0101",
        integrationId: 7,
        title: "Checkout latency spike",
        summary: "p99 > 2s",
        severity: "p2",
        status: "triggered",
        source: "alert",
        ruleKey: "high_latency",
        resourceId: 55,
        scopeEnvironmentId: 2,
        scopeOwnerId: null,
        owningTeamId: 10,
        assigneeUserId: null,
        correlationSnapshotVersion: 1,
        postmortemSummary: null,
        postmortemRootCause: null,
        postmortemActionItems: null,
        postmortemUpdatedAt: null,
        triggeredAt: NOW_ISO,
        acknowledgedAt: null,
        mitigatedAt: null,
        resolvedAt: null,
        createdByUserId: 1,
        acknowledgedByUserId: null,
        resolvedByUserId: null,
        version: 1,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
        alertCount: 1,
      },
      alerts: [],
      timeline: [],
      resource: null,
      owningTeam: null,
      topologySummary: null,
      deploymentReceipts: [],
      linkedInvestigation: null,
      linkedInvestigations: [],
      links: [
        {
          id: 901,
          linkType: "change",
          targetId: 11,
          targetVersion: null,
          createdByUserId: 1,
          createdAt: NOW_ISO,
        },
        {
          id: 902,
          linkType: "runbook",
          targetId: 41,
          targetVersion: 1,
          createdByUserId: 1,
          createdAt: NOW_ISO,
        },
      ],
      suggestedRunbooks: [
        {
          id: 41,
          slug: "staging-cache-flush",
          name: "Flush Staging Cache",
          actionKind: "webhook_call",
          requiresApproval: true,
          publishedVersion: 1,
          matchReason: "ruleKey",
          ruleKey: "high_latency",
          resourceType: "service",
        },
      ],
    };
    mockGetIncident.mockResolvedValueOnce(detail);

    renderApp("/incidents/101");

    const card = await screen.findByTestId("incident-suggested-runbooks-card");
    expect(within(card).getByText("Flush Staging Cache")).toBeInTheDocument();
    expect(
      within(card).getByTestId("incident-suggested-runbook-link-41"),
    ).toHaveAttribute("href", "/runbooks?runbookId=41&incidentId=101");
    expect(
      within(card).getByTestId("incident-ops-link-change-11"),
    ).toBeInTheDocument();
    expect(
      within(card).getByTestId("incident-ops-link-runbook-41"),
    ).toBeInTheDocument();
  });

  it("renders SRE Dashboard with em-dash on null denominators, Scoped View badge, trend charts, and Auto-Discovery Runs", async () => {
    const user = userEvent.setup();
    const metrics: SREMetricsResponse = {
      window: "30d",
      from: MINUS_1H_ISO,
      to: NOW_ISO,
      scopeRestricted: true,
      incidents: {
        total: 0,
        open: 0,
        resolved: 0,
        bySeverity: { p1: 0, p2: 0, p3: 0, p4: 0 },
        mttaMedianSeconds: null,
        mttaP95Seconds: null,
        mttrMedianSeconds: null,
        mttrP95Seconds: null,
        p1p2PostmortemCompletionRate: null,
      },
      changes: {
        total: 0,
        completed: 0,
        failedOrRolledBack: 0,
        deploymentsTotal: 3,
        changeFailureRate: null,
        activeChangeFreezes: 1,
        activeMaintenanceWindows: 0,
      },
      runbooks: {
        executionsTotal: 0,
        succeeded: 0,
        failed: 0,
        successRate: null,
      },
      fleet: {
        activeResourcesTotal: 12,
        ciCompletenessRate: 0.917,
        healthBreakdown: { healthy: 10, warning: 1, critical: 0, unknown: 1 },
        probeConfiguredCount: 8,
      },
    };
    const trends: SRETrendsResponse = {
      window: "30d",
      from: MINUS_1H_ISO,
      to: NOW_ISO,
      points: [
        {
          date: "2026-12-10",
          incidentsOpened: 2,
          incidentsResolved: 1,
          mttrMedianSeconds: 1800,
          changesCompleted: 3,
          changesFailed: 0,
          deploymentsCount: 4,
          runbookExecutions: 2,
        },
        {
          date: "2026-12-11",
          incidentsOpened: 1,
          incidentsResolved: 2,
          mttrMedianSeconds: null,
          changesCompleted: 2,
          changesFailed: 1,
          deploymentsCount: 3,
          runbookExecutions: 1,
        },
      ],
    };
    const run: DiscoveryRun = {
      id: 701,
      batchScanId: "scan-k8s-001",
      source: "k8s",
      principalName: "k8s-prod-collector",
      machinePrincipalId: 9,
      environmentId: 1,
      environmentName: "Production",
      collectorScanResult: "complete",
      status: "completed",
      discoveredCount: 25,
      createdCount: 3,
      updatedCount: 22,
      omittedCount: 0,
      skippedCount: 0,
      startedAt: MINUS_1H_ISO,
      completedAt: NOW_ISO,
    };

    mockGetSREMetrics.mockResolvedValue(metrics);
    mockGetSRETrends.mockResolvedValue(trends);
    mockListDiscoveryRuns.mockResolvedValue({
      items: [run],
      pageInfo: EMPTY_PAGE,
    });

    renderApp("/sre-dashboard");

    expect(
      await screen.findByTestId("sre-scoped-view-badge"),
    ).toHaveTextContent("Scoped View");
    // Null denominators MUST render em-dash ("—"), never "0%" or "0s"
    expect(
      within(screen.getByTestId("sre-kpi-mtta")).getByTestId(
        "sre-metric-value",
      ),
    ).toHaveTextContent("—");
    expect(
      within(screen.getByTestId("sre-kpi-cfr")).getByTestId("sre-metric-value"),
    ).toHaveTextContent("—");
    expect(
      within(screen.getByTestId("sre-kpi-runbook-success")).getByTestId(
        "sre-metric-value",
      ),
    ).toHaveTextContent("—");
    expect(
      within(screen.getByTestId("sre-kpi-ci-completeness")).getByTestId(
        "sre-metric-value",
      ),
    ).toHaveTextContent("91.7%");

    // Trend charts & discovery runs render cleanly
    expect(screen.getByTestId("sre-trend-incidents")).toBeInTheDocument();
    expect(screen.getByTestId("sre-trend-mttr")).toBeInTheDocument();
    expect(screen.getByTestId("sre-trend-delivery")).toBeInTheDocument();
    expect(await screen.findByText("k8s-prod-collector")).toBeInTheDocument();

    // Switch rolling window to 7d
    await user.click(screen.getByTestId("sre-window-7d"));
    await waitFor(() => {
      expect(mockGetSREMetrics).toHaveBeenCalledWith(
        expect.objectContaining({ window: "7d" }),
        expect.anything(),
      );
    });
  });

  it("renders bilingual zh-CN labels cleanly across Change Center, Runbooks, and SRE Dashboard", async () => {
    mockGetSREMetrics.mockResolvedValue({
      window: "30d",
      from: MINUS_1H_ISO,
      to: NOW_ISO,
      scopeRestricted: true,
      incidents: {
        total: 0,
        open: 0,
        resolved: 0,
        bySeverity: { p1: 0, p2: 0, p3: 0, p4: 0 },
        mttaMedianSeconds: null,
        mttaP95Seconds: null,
        mttrMedianSeconds: null,
        mttrP95Seconds: null,
        p1p2PostmortemCompletionRate: null,
      },
      changes: {
        total: 0,
        completed: 0,
        failedOrRolledBack: 0,
        deploymentsTotal: 0,
        changeFailureRate: null,
        activeChangeFreezes: 0,
        activeMaintenanceWindows: 0,
      },
      runbooks: {
        executionsTotal: 0,
        succeeded: 0,
        failed: 0,
        successRate: null,
      },
      fleet: {
        activeResourcesTotal: 0,
        ciCompletenessRate: null,
        healthBreakdown: { healthy: 0, warning: 0, critical: 0, unknown: 0 },
        probeConfiguredCount: 0,
      },
    });
    mockGetSRETrends.mockResolvedValue({
      window: "30d",
      from: MINUS_1H_ISO,
      to: NOW_ISO,
      points: [],
    });
    mockListDiscoveryRuns.mockResolvedValue({
      items: [],
      pageInfo: { ...EMPTY_PAGE, totalItems: 0 },
    });

    const { unmount } = renderApp("/changes", "zh-CN");
    expect(
      await screen.findByRole("heading", { name: "变更中心", level: 1 }),
    ).toBeInTheDocument();
    unmount();

    const rbRender = renderApp("/runbooks", "zh-CN");
    expect(
      await screen.findByRole("heading", { name: "受控编排与 SOP", level: 1 }),
    ).toBeInTheDocument();
    rbRender.unmount();

    renderApp("/sre-dashboard", "zh-CN");
    expect(
      await screen.findByRole("heading", { name: "SRE 运营大盘", level: 1 }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("sre-scoped-view-badge")).toHaveTextContent(
      "受限作用域视图",
    );
  });
});
