import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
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

vi.mock("@/services/incidents", () => ({
  getIncident: vi.fn(),
  getIncidentForensics: vi.fn(),
  captureIncidentForensics: vi.fn(),
  addIncidentNote: vi.fn(),
  updateIncidentPostmortem: vi.fn(),
  linkIncidentInvestigation: vi.fn(),
  getPostmortemDraft: vi.fn(),
  upsertPostmortemDraft: vi.fn(),
  deletePostmortemDraft: vi.fn(),
  promotePostmortemDraft: vi.fn(),
}));

vi.mock("@/services/investigations", () => ({
  listInvestigations: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/services/status-page", () => ({
  listIncidentStatusUpdates: vi.fn().mockResolvedValue({ items: [] }),
  createIncidentStatusUpdate: vi.fn(),
  updateIncidentStatusUpdate: vi.fn(),
}));

const mockOperatorSession = vi.fn();
vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: () => mockOperatorSession(),
}));

import { IncidentDetailView } from "@/components/incidents/incident-detail-page";
import { IncidentForensicsCard } from "@/components/incidents/incident-forensics-card";
import { IncidentTimelinePanel } from "@/components/incidents/incident-timeline-panel";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  captureIncidentForensics,
  getIncident,
  getIncidentForensics,
  upsertPostmortemDraft,
} from "@/services/incidents";
import type {
  IncidentDetail,
  IncidentForensicsResponse,
  IncidentForensicsSnapshot,
} from "@/types/incident";

const mockGetIncident = vi.mocked(getIncident);
const mockGetForensics = vi.mocked(getIncidentForensics);
const mockCaptureForensics = vi.mocked(captureIncidentForensics);
const mockUpsertDraft = vi.mocked(upsertPostmortemDraft);

function buildSnapshot(
  overrides: Partial<IncidentForensicsSnapshot> = {},
): IncidentForensicsSnapshot {
  return {
    id: 101,
    incidentId: 12,
    alertId: 88,
    resourceId: 42,
    targetGeneration: 1,
    engine: "mysql",
    triggerSource: "alert_created",
    captureStatus: "succeeded",
    capturedAt: "2026-12-24T00:55:12Z",
    captureDurationMs: 420,
    summaryHeadline: "Lock blocking chain (6 blocked sessions, max wait 18400ms)",
    primaryRootCauseCode: "lock_blocking_chain",
    primaryConfidence: 92,
    errorCode: null,
    errorSummary: null,
    createdByUserId: null,
    rcaConclusions: [
      {
        code: "lock_blocking_chain",
        severity: "critical",
        confidence: 92,
        title: "Lock Blocking Chain Detected",
        summary: "6 sessions blocked up to 18.4s behind root blocker session #9012.",
        evidence: [
          { label: "blockedSessions", value: "6" },
          { label: "maxLockWaitMs", value: "18400" },
        ],
        recommendedAction:
          "Inspect active blockers and long transactions in Database Diagnostics.",
        diagnosticsPath: "/databases/42/diagnostics?tab=workload",
      },
    ],
    snapshot: {
      overviewStatus: "critical",
      activeSessions: 48,
      blockedSessions: 6,
      maxLockWaitMs: 18400,
      maxTrxAgeSec: 145,
      replicationLagMs: 4200,
      deadlockDelta: 1,
      sessionStates: [
        { state: "Waiting for table metadata lock", count: 6 },
        { state: "Sending data", count: 14 },
      ],
      rootBlockers: [
        {
          sessionId: "9012",
          command: "Sleep",
          state: "In transaction",
          durationSec: 145,
          blockedCount: 6,
          sqlDigestText: "UPDATE `orders` SET `status` = ? WHERE `id` = ?",
        },
      ],
      longTransactions: [
        {
          trxId: "44210",
          sessionId: "9012",
          ageSec: 145,
          state: "RUNNING",
          sqlDigestText: "UPDATE `orders` SET `status` = ? WHERE `id` = ?",
        },
      ],
      replication: {
        role: "replica",
        status: "available",
        maxLagMs: 4200,
        pgInactiveSlotCount: 2,
        pgMaxXidFreezeRatioPct: 71.4,
      },
      writeStormTables: [
        {
          tableKey: "shop_demo.orders",
          databaseName: "shop_demo",
          tableName: "orders",
          dominantOp: "update",
          rowsAffected: 148200,
          writeSharePct: 74.5,
          surgeRatio: 4.8,
        },
      ],
      correlatedChanges: [
        {
          kind: "change",
          id: 5,
          key: "CHG-000005",
          title: "Add composite index on orders",
          status: "executing",
          occurredAt: "2026-12-24T00:42:00Z",
          href: "/changes/5",
        },
      ],
      cooldownReused: false,
    },
    ...overrides,
  };
}

function buildForensicsResponse(
  overrides: Partial<IncidentForensicsResponse> = {},
): IncidentForensicsResponse {
  const latest =
    overrides.latest !== undefined ? overrides.latest : buildSnapshot();
  return {
    incidentId: 12,
    resourceId: 42,
    resourceName: "Shop Demo MySQL",
    resourceType: "database_instance",
    resourceRestricted: false,
    wholeInstanceRedacted: false,
    canManualCapture: true,
    cooldownRemainingSec: 0,
    latest,
    history: latest
      ? [
          {
            id: 101,
            triggerSource: "alert_created",
            captureStatus: "succeeded",
            capturedAt: "2026-12-24T00:55:12Z",
            captureDurationMs: 420,
            summaryHeadline: latest.summaryHeadline,
            primaryRootCauseCode: latest.primaryRootCauseCode,
            primaryConfidence: latest.primaryConfidence,
          },
          {
            id: 100,
            triggerSource: "manual",
            captureStatus: "partial",
            capturedAt: "2026-12-24T00:40:00Z",
            captureDurationMs: 910,
            summaryHeadline: "Earlier partial capture",
            primaryRootCauseCode: "table_write_storm",
            primaryConfidence: 76,
          },
        ]
      : [],
    ...overrides,
  };
}

function buildIncidentDetail(id = 12): IncidentDetail {
  return {
    incident: {
      id,
      incidentKey: `INC-2026-00${id}`,
      integrationId: 7,
      title: `Database lock storm #${id}`,
      summary: "Blocked checkout sessions",
      severity: "p1",
      status: "triggered",
      source: "alert",
      resourceId: 42,
      scopeEnvironmentId: 1,
      scopeOwnerId: 2,
      owningTeamId: 10,
      assigneeUserId: null,
      correlationSnapshotVersion: 1,
      postmortemSummary: null,
      postmortemRootCause: null,
      postmortemActionItems: null,
      postmortemUpdatedAt: null,
      triggeredAt: "2026-12-24T00:55:00Z",
      acknowledgedAt: null,
      mitigatedAt: null,
      resolvedAt: null,
      createdByUserId: null,
      acknowledgedByUserId: null,
      resolvedByUserId: null,
      version: 1,
      createdAt: "2026-12-24T00:55:00Z",
      updatedAt: "2026-12-24T00:55:12Z",
      environmentName: "Production",
      environmentTier: "production",
      owningTeamSlug: "sre",
      owningTeamName: "SRE Core",
      alertCount: 1,
    },
    alerts: [],
    timeline: [
      {
        id: 901,
        incidentId: id,
        eventType: "forensics_captured",
        actorUserId: null,
        actorLabel: "System",
        message: "Auto-forensics snapshot #101 captured",
        createdAt: "2026-12-24T00:55:12Z",
      },
    ],
    resource: {
      id: 42,
      restricted: false,
      name: "shop-demo-mysql",
      displayName: "Shop Demo MySQL",
      resourceType: "database_instance",
      environmentId: 1,
      environmentName: "Production",
    },
    owningTeam: null,
    topologySummary: null,
    deploymentReceipts: [],
    linkedInvestigation: null,
    linkedInvestigations: [],
    links: [],
    suggestedRunbooks: [],
  };
}

function renderWithProviders(
  ui: React.ReactNode,
  locale: "en" | "zh-CN" = "en",
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    queryClient: qc,
    ...render(
      <QueryClientProvider client={qc}>
        <IntlProvider
          locale={locale}
          messages={locale === "zh-CN" ? zhMessages : enMessages}
        >
          {ui}
        </IntlProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("v1.21.0 IncidentForensicsCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders ranked RCA conclusions, confidence progress bar, all 4 inner scene tabs, and switches historical snapshots", async () => {
    const user = userEvent.setup();
    mockGetForensics.mockImplementation(async (_incId, snapId) => {
      if (snapId === 100) {
        return buildForensicsResponse({
          latest: buildSnapshot({
            id: 100,
            triggerSource: "manual",
            captureStatus: "partial",
            summaryHeadline: "Earlier partial capture",
            errorSummary: "PG slot collector timed out",
          }),
        });
      }
      return buildForensicsResponse();
    });

    renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        incidentResourceType="database_instance"
        canMutate
      />,
    );

    // RCA conclusion & confidence progressbar
    expect(
      await screen.findByTestId("incident-forensics-rca-lock_blocking_chain"),
    ).toBeInTheDocument();
    const bar = screen.getByTestId("rca-confidence-bar-lock_blocking_chain");
    expect(bar).toHaveAttribute("role", "progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "92");
    expect(
      screen.getByTestId("rca-diagnostics-link-lock_blocking_chain"),
    ).toHaveAttribute("href", "/databases/42/diagnostics?tab=workload");

    // Scene 1: Locks & Long Tx
    expect(screen.getByTestId("forensics-root-blockers-table")).toHaveTextContent(
      "9012",
    );
    expect(screen.getByTestId("forensics-long-tx-table")).toHaveTextContent(
      "44210",
    );

    // Scene 2: Write Storm
    await user.click(screen.getByTestId("forensics-scene-tab-writeStorm"));
    expect(screen.getByTestId("forensics-write-storm-table")).toHaveTextContent(
      "shop_demo.orders",
    );
    expect(
      screen.getByTestId("forensics-write-storm-link-shop_demo.orders"),
    ).toHaveAttribute(
      "href",
      "/databases/42/diagnostics?tab=workload&table=shop_demo.orders",
    );

    // Scene 3: Replication & Sessions
    await user.click(screen.getByTestId("forensics-scene-tab-replication"));
    const replPanel = screen.getByTestId("forensics-scene-panel-replication");
    expect(replPanel).toHaveTextContent("replica");
    expect(replPanel).toHaveTextContent("71.4%");
    expect(replPanel).toHaveTextContent("Waiting for table metadata lock");

    // Scene 4: Correlated 24h Changes
    await user.click(screen.getByTestId("forensics-scene-tab-changes"));
    expect(screen.getByTestId("forensics-change-link-change-5")).toHaveAttribute(
      "href",
      "/changes/5",
    );

    // Switch historical snapshot via dropdown
    await user.click(screen.getByTestId("incident-forensics-history-select"));
    const opt = await screen.findByText(/#100/);
    await user.click(opt);
    await waitFor(() => {
      expect(mockGetForensics).toHaveBeenCalledWith(12, 100, expect.anything());
    });
    expect(
      await screen.findByTestId("incident-forensics-status-banner"),
    ).toHaveTextContent("PG slot collector timed out");
  });

  it("handles manual re-capture with cooldown reuse feedback and hides capture controls for viewers", async () => {
    const user = userEvent.setup();
    const onCaptured = vi.fn();
    mockGetForensics.mockResolvedValue(buildForensicsResponse());
    mockCaptureForensics.mockResolvedValueOnce({
      snapshot: buildSnapshot(),
      reusedExisting: true,
      cooldownRemainingSec: 54,
    });

    const { unmount } = renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        canMutate
        onCaptured={onCaptured}
      />,
    );

    await user.click(
      await screen.findByTestId("incident-forensics-recapture-btn"),
    );
    expect(mockCaptureForensics).toHaveBeenCalledWith(12);
    expect(
      await screen.findByTestId("incident-forensics-capture-feedback"),
    ).toHaveTextContent("54");
    expect(
      screen.getByTestId("incident-forensics-cooldown-notice"),
    ).toBeInTheDocument();
    expect(onCaptured).toHaveBeenCalledTimes(1);

    unmount();

    // Viewer role sees no capture/re-capture or inject buttons
    renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        canMutate={false}
        onInjectIntoPostmortemDraft={vi.fn()}
      />,
    );
    expect(
      await screen.findByTestId("incident-forensics-rca-lock_blocking_chain"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("incident-forensics-recapture-btn"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("incident-forensics-inject-draft-btn"),
    ).not.toBeInTheDocument();
  });

  it("renders honest states for resourceRestricted, wholeInstanceRedacted, timeout, and unconfigured", async () => {
    // 1. resourceRestricted
    mockGetForensics.mockResolvedValueOnce(
      buildForensicsResponse({
        resourceRestricted: true,
        resourceName: null,
        canManualCapture: false,
        latest: null,
        history: [],
      }),
    );
    const r1 = renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        canMutate
      />,
    );
    expect(
      await screen.findByTestId("incident-forensics-restricted"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("incident-forensics-capture-btn"),
    ).not.toBeInTheDocument();
    r1.unmount();

    // 2. wholeInstanceRedacted + timeout status
    mockGetForensics.mockResolvedValueOnce(
      buildForensicsResponse({
        wholeInstanceRedacted: true,
        latest: buildSnapshot({
          captureStatus: "timeout",
          errorCode: "query_timeout",
          errorSummary: "Read-only capture hit 5s timeout",
          snapshot: {
            ...buildSnapshot().snapshot,
            rootBlockers: [],
            longTransactions: [],
            sessionStates: [],
          },
        }),
      }),
    );
    const r2 = renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        canMutate
      />,
    );
    const statusBanner = await screen.findByTestId(
      "incident-forensics-status-banner",
    );
    expect(statusBanner).toHaveAttribute("data-capture-status", "timeout");
    expect(statusBanner).toHaveTextContent("query_timeout");
    expect(
      screen.getByTestId("incident-forensics-redacted-banner"),
    ).toBeInTheDocument();
    r2.unmount();

    // 3. unconfigured status
    mockGetForensics.mockResolvedValueOnce(
      buildForensicsResponse({
        latest: buildSnapshot({
          captureStatus: "unconfigured",
          summaryHeadline: "Diagnostic target not bound",
          rcaConclusions: [],
        }),
      }),
    );
    renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        canMutate
      />,
    );
    expect(
      await screen.findByTestId("incident-forensics-status-banner"),
    ).toHaveAttribute("data-capture-status", "unconfigured");
  });

  it("localizes forensics_captured timeline event type in both en and zh-CN", () => {
    const rEn = renderWithProviders(
      <IncidentTimelinePanel
        incidentId={12}
        timeline={buildIncidentDetail(12).timeline}
        canMutate={false}
        onNoteAdded={vi.fn()}
      />,
      "en",
    );
    expect(screen.getByText("Forensics captured")).toBeInTheDocument();
    rEn.unmount();

    renderWithProviders(
      <IncidentTimelinePanel
        incidentId={12}
        timeline={buildIncidentDetail(12).timeline}
        canMutate={false}
        onNoteAdded={vi.fn()}
      />,
      "zh-CN",
    );
    expect(screen.getByText("已采集现场取证")).toBeInTheDocument();
  });
});

describe("v1.21.0 IncidentDetailView Forensics -> Postmortem Draft Injection & Incident Switch Isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOperatorSession.mockReturnValue({
      provided: true,
      loading: false,
      identity: { userId: 7, role: "editor", email: "sre@example.com" },
      features: {},
    });
  });

  it("injects forensics RCA & sanitized evidence into private postmortem draft editor and resets cleanly on incident switch", async () => {
    const user = userEvent.setup();
    mockGetIncident.mockImplementation(async (id) => buildIncidentDetail(id));
    mockGetForensics.mockImplementation(async (id) =>
      id === 12
        ? buildForensicsResponse({ incidentId: 12 })
        : buildForensicsResponse({
            incidentId: 13,
            latest: null,
            history: [],
          }),
    );
    mockUpsertDraft.mockResolvedValue({
      id: 50,
      incidentId: 12,
      ownerUserId: 7,
      summary: "Saved summary",
      rootCause: "Saved root cause",
      actionItems: "Saved actions",
      actorMachinePrincipalId: null,
      status: "draft",
      promotedAt: null,
      createdAt: "2026-12-24T01:00:00Z",
      updatedAt: "2026-12-24T01:00:00Z",
    });

    function SwitchIncidentButton() {
      const navigate = useNavigate();
      return (
        <button
          type="button"
          data-testid="switch-incident-13"
          onClick={() => navigate("/incidents/13")}
        >
          Go to 13
        </button>
      );
    }

    renderWithProviders(
      <MemoryRouter initialEntries={["/incidents/12"]}>
        <SwitchIncidentButton />
        <Routes>
          <Route path="/incidents/:id" element={<IncidentDetailView />} />
        </Routes>
      </MemoryRouter>,
    );

    // Wait for lazy IncidentForensicsCard
    const injectBtn = await screen.findByTestId(
      "incident-forensics-inject-draft-btn",
    );
    await user.click(injectBtn);

    // Private postmortem draft editor opens pre-filled
    expect(
      await screen.findByTestId("postmortem-draft-editor-form"),
    ).toBeInTheDocument();
    expect(
      (screen.getByTestId("postmortem-draft-summary-input") as HTMLTextAreaElement)
        .value,
    ).toContain("Lock blocking chain");
    expect(
      (
        screen.getByTestId(
          "postmortem-draft-root-cause-input",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("Lock Blocking Chain Detected");
    expect(
      (
        screen.getByTestId(
          "postmortem-draft-action-items-input",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("Inspect active blockers");

    // Saving private draft sends structured evidence without auto-promoting
    await user.click(screen.getByTestId("postmortem-draft-save-button"));
    await waitFor(() => {
      expect(mockUpsertDraft).toHaveBeenCalledWith(
        12,
        expect.objectContaining({
          summary: expect.stringContaining("Lock blocking chain"),
          rootCause: expect.stringContaining("Lock Blocking Chain Detected"),
          actionItems: expect.stringContaining("Inspect active blockers"),
          evidence: expect.objectContaining({
            source: "alert_auto_forensics",
            snapshotId: 101,
            primaryRootCauseCode: "lock_blocking_chain",
          }),
        }),
      );
    });

    // Re-click inject -> opens again via monotonic nonce, then switch to incident 13 -> must reset editor
    await user.click(injectBtn);
    expect(
      await screen.findByTestId("postmortem-draft-editor-form"),
    ).toBeInTheDocument();

    await user.click(screen.getByTestId("switch-incident-13"));
    expect(
      await screen.findByTestId("incident-forensics-empty"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("postmortem-draft-editor-form"),
    ).not.toBeInTheDocument();
  });
});
