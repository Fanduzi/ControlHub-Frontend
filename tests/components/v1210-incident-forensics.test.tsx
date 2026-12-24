import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import {
  IncidentPostmortemDraftSection,
  type IncidentPostmortemDraftExternalPrefill,
} from "@/components/incidents/incident-postmortem-draft-section";
import { IncidentTimelinePanel } from "@/components/incidents/incident-timeline-panel";
import { createAppQueryClient } from "@/lib/query-client";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  captureIncidentForensics,
  getIncident,
  getIncidentForensics,
  getPostmortemDraft,
  upsertPostmortemDraft,
} from "@/services/incidents";
import type {
  IncidentDetail,
  IncidentForensicsResponse,
  IncidentForensicsSnapshot,
  PostmortemDraft,
} from "@/types/incident";

const mockGetIncident = vi.mocked(getIncident);
const mockGetForensics = vi.mocked(getIncidentForensics);
const mockCaptureForensics = vi.mocked(captureIncidentForensics);
const mockGetDraft = vi.mocked(getPostmortemDraft);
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

  // P1 #1: Second draft save must preserve injected structured evidence (object & array).
  it("preserves injected forensics evidence across save -> reopen Edit draft -> edit -> second save and preserves array evidence", async () => {
    const user = userEvent.setup();
    mockGetIncident.mockResolvedValue(buildIncidentDetail(12));
    mockGetForensics.mockResolvedValue(buildForensicsResponse({ incidentId: 12 }));
    mockUpsertDraft.mockImplementation(async (incId, payload) => ({
      id: 50,
      incidentId: incId,
      ownerUserId: 7,
      summary: payload.summary ?? "",
      rootCause: payload.rootCause ?? "",
      actionItems: payload.actionItems ?? "",
      evidence: payload.evidence,
      actorMachinePrincipalId: null,
      status: "draft",
      promotedAt: null,
      createdAt: "2026-12-24T01:00:00Z",
      updatedAt: "2026-12-24T01:00:00Z",
    }));

    const { unmount } = renderWithProviders(
      <MemoryRouter initialEntries={["/incidents/12"]}>
        <Routes>
          <Route path="/incidents/:id" element={<IncidentDetailView />} />
        </Routes>
      </MemoryRouter>,
    );

    // 1. Inject snapshot #101 -> Save privately
    await user.click(
      await screen.findByTestId("incident-forensics-inject-draft-btn"),
    );
    await user.click(await screen.findByTestId("postmortem-draft-save-button"));

    await waitFor(() => {
      expect(mockUpsertDraft).toHaveBeenCalledTimes(1);
    });
    expect(mockUpsertDraft.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        evidence: expect.objectContaining({
          source: "alert_auto_forensics",
          snapshotId: 101,
        }),
      }),
    );

    // 2. Reopen Edit draft -> modify summary -> Save again
    await user.click(screen.getByTestId("postmortem-draft-open-editor"));
    const summaryInput = screen.getByTestId(
      "postmortem-draft-summary-input",
    ) as HTMLTextAreaElement;
    await user.type(summaryInput, "\nOperator verified timeline.");
    await user.click(screen.getByTestId("postmortem-draft-save-button"));

    await waitFor(() => {
      expect(mockUpsertDraft).toHaveBeenCalledTimes(2);
    });
    expect(mockUpsertDraft.mock.calls[1]?.[1]).toEqual(
      expect.objectContaining({
        summary: expect.stringContaining("Operator verified timeline."),
        evidence: expect.objectContaining({
          source: "alert_auto_forensics",
          snapshotId: 101,
        }),
      }),
    );

    unmount();
    vi.clearAllMocks();

    // 3. Array evidence loaded from server must also survive Edit draft -> Save
    const arrayEvidence = [
      { kind: "query_run", id: 9001 },
      { kind: "forensics_snapshot", snapshotId: 101 },
    ];
    mockGetDraft.mockResolvedValueOnce({
      id: 51,
      incidentId: 12,
      ownerUserId: 7,
      summary: "Initial BYOA summary",
      rootCause: "Initial cause",
      actionItems: "- Follow up",
      evidence: arrayEvidence,
      actorMachinePrincipalId: 3,
      status: "draft",
      promotedAt: null,
      createdAt: "2026-12-24T01:00:00Z",
      updatedAt: "2026-12-24T01:05:00Z",
    });
    mockUpsertDraft.mockImplementationOnce(async (incId, payload) => ({
      id: 51,
      incidentId: incId,
      ownerUserId: 7,
      summary: payload.summary ?? "",
      rootCause: payload.rootCause ?? "",
      actionItems: payload.actionItems ?? "",
      evidence: payload.evidence,
      actorMachinePrincipalId: 3,
      status: "draft",
      promotedAt: null,
      createdAt: "2026-12-24T01:00:00Z",
      updatedAt: "2026-12-24T01:06:00Z",
    }));

    renderWithProviders(
      <IncidentPostmortemDraftSection
        incident={buildIncidentDetail(12).incident}
        canMutate
        onPromoted={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId("postmortem-draft-check-button"));
    await waitFor(() => {
      expect(mockGetDraft).toHaveBeenCalledWith(
        12,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    await user.click(screen.getByTestId("postmortem-draft-open-editor"));
    await user.type(
      screen.getByTestId("postmortem-draft-summary-input"),
      " (edited)",
    );
    await user.click(screen.getByTestId("postmortem-draft-save-button"));

    await waitFor(() => {
      expect(mockUpsertDraft).toHaveBeenCalledWith(
        12,
        expect.objectContaining({
          summary: "Initial BYOA summary (edited)",
          evidence: arrayEvidence,
        }),
      );
    });
  });

  // P1 #1 (late Check draft race): A delayed Check draft response returning either
  // empty evidence or stale snapshot #100 must NEVER overwrite a newer saved draft (#101).
  it("discards delayed Check draft responses (empty-evidence and stale #100) after saving injected snapshot #101", async () => {
    const priorVariants: Array<{
      label: string;
      priorDraft: PostmortemDraft;
    }> = [
      {
        label: "empty-evidence prior draft",
        priorDraft: {
          id: 40,
          incidentId: 12,
          ownerUserId: 7,
          summary: "Prior draft without evidence",
          rootCause: "Prior cause",
          actionItems: "- Prior action",
          actorMachinePrincipalId: null,
          status: "draft",
          promotedAt: null,
          createdAt: "2026-12-24T00:10:00Z",
          updatedAt: "2026-12-24T00:10:00Z",
        },
      },
      {
        label: "stale snapshot #100 prior draft",
        priorDraft: {
          id: 41,
          incidentId: 12,
          ownerUserId: 7,
          summary: "Prior draft with snapshot #100",
          rootCause: "Old #100 cause",
          actionItems: "- Old #100 action",
          evidence: {
            source: "alert_auto_forensics",
            snapshotId: 100,
          },
          actorMachinePrincipalId: null,
          status: "draft",
          promotedAt: null,
          createdAt: "2026-12-24T00:10:00Z",
          updatedAt: "2026-12-24T00:10:00Z",
        },
      },
    ];

    for (const variant of priorVariants) {
      vi.clearAllMocks();
      const user = userEvent.setup();
      mockGetIncident.mockResolvedValue(buildIncidentDetail(12));
      mockGetForensics.mockResolvedValue(
        buildForensicsResponse({ incidentId: 12 }),
      );

      let resolveDelayedCheck!: (draft: PostmortemDraft | null) => void;
      let capturedSignal: AbortSignal | undefined;
      mockGetDraft.mockImplementationOnce((_incId, options) => {
        capturedSignal = options?.signal;
        return new Promise<PostmortemDraft | null>((resolve) => {
          resolveDelayedCheck = resolve;
        });
      });

      mockUpsertDraft.mockImplementation(async (incId, payload) => ({
        id: 55,
        incidentId: incId,
        ownerUserId: 7,
        summary: payload.summary ?? "",
        rootCause: payload.rootCause ?? "",
        actionItems: payload.actionItems ?? "",
        evidence: payload.evidence,
        actorMachinePrincipalId: null,
        status: "draft",
        promotedAt: null,
        createdAt: "2026-12-24T01:00:00Z",
        updatedAt: "2026-12-24T01:01:00Z",
      }));

      const { unmount } = renderWithProviders(
        <MemoryRouter initialEntries={["/incidents/12"]}>
          <Routes>
            <Route path="/incidents/:id" element={<IncidentDetailView />} />
          </Routes>
        </MemoryRouter>,
      );

      const injectBtn = await screen.findByTestId(
        "incident-forensics-inject-draft-btn",
      );

      // 1. Start Check draft (kept pending)
      await user.click(screen.getByTestId("postmortem-draft-check-button"));
      await waitFor(() => {
        expect(mockGetDraft).toHaveBeenCalledTimes(1);
      });
      expect(capturedSignal?.aborted).toBe(false);

      // 2. Inject snapshot #101 and save privately while Check draft is still pending
      await user.click(injectBtn);
      const initialSummaryInput = (await screen.findByTestId(
        "postmortem-draft-summary-input",
      )) as HTMLTextAreaElement;
      const saved101Summary = initialSummaryInput.value;
      expect(saved101Summary).toContain("#101");

      await user.click(screen.getByTestId("postmortem-draft-save-button"));

      await waitFor(() => {
        expect(mockUpsertDraft).toHaveBeenCalledTimes(1);
        expect(
          screen.queryByTestId("postmortem-draft-editor-form"),
        ).not.toBeInTheDocument();
      });
      expect(capturedSignal?.aborted).toBe(true);
      expect(mockUpsertDraft.mock.calls[0]?.[1]).toEqual(
        expect.objectContaining({
          evidence: expect.objectContaining({
            source: "alert_auto_forensics",
            snapshotId: 101,
          }),
        }),
      );

      // 3. Release the delayed Check draft response AFTER save completed
      await act(async () => {
        resolveDelayedCheck(variant.priorDraft);
        await Promise.resolve();
        await Promise.resolve();
      });

      // 4. Reopen Edit draft -> text must still belong to #101 (never rolled back)
      await user.click(screen.getByTestId("postmortem-draft-open-editor"));
      const reopenedSummary = screen.getByTestId(
        "postmortem-draft-summary-input",
      ) as HTMLTextAreaElement;
      expect(reopenedSummary.value).toBe(saved101Summary);
      expect(reopenedSummary.value).not.toContain("Prior draft");

      // 5. Append text and save 2nd time -> 2nd PUT must still belong to #101
      await user.type(reopenedSummary, " revised");
      await user.click(screen.getByTestId("postmortem-draft-save-button"));

      await waitFor(() => {
        expect(mockUpsertDraft).toHaveBeenCalledTimes(2);
      });
      expect(
        mockUpsertDraft.mock.calls[1]?.[1],
        `variant failed: ${variant.label}`,
      ).toEqual(
        expect.objectContaining({
          summary: `${saved101Summary} revised`,
          evidence: expect.objectContaining({
            source: "alert_auto_forensics",
            snapshotId: 101,
          }),
        }),
      );

      unmount();
    }
  });

  // P1 #3: Repeated injection preserves dirty edits, requires explicit replace confirmation,
  // supports clean re-injection after close, and guards against pending-save races.
  it("protects unsaved human edits on repeated injection, confirms replacement, allows clean re-inject, and guards pending saves", async () => {
    const user = userEvent.setup();
    mockGetIncident.mockResolvedValue(buildIncidentDetail(12));
    mockGetForensics.mockResolvedValue(buildForensicsResponse({ incidentId: 12 }));

    let resolveSave!: (draft: PostmortemDraft) => void;
    const pendingSave = new Promise<PostmortemDraft>((resolve) => {
      resolveSave = resolve;
    });
    mockUpsertDraft.mockReturnValueOnce(pendingSave);

    renderWithProviders(
      <MemoryRouter initialEntries={["/incidents/12"]}>
        <Routes>
          <Route path="/incidents/:id" element={<IncidentDetailView />} />
        </Routes>
      </MemoryRouter>,
    );

    const injectBtn = await screen.findByTestId(
      "incident-forensics-inject-draft-btn",
    );
    await user.click(injectBtn);

    const summaryInput = (await screen.findByTestId(
      "postmortem-draft-summary-input",
    )) as HTMLTextAreaElement;
    const originalInjectedSummary = summaryInput.value;
    await user.type(summaryInput, "\nmy additions");
    expect(summaryInput.value).toContain("my additions");

    // Repeat click while dirty -> must NOT overwrite; shows explicit confirmation prompt
    await user.click(injectBtn);
    expect(
      await screen.findByTestId("postmortem-draft-prefill-conflict"),
    ).toBeInTheDocument();
    expect(summaryInput.value).toContain("my additions");

    // Keep my edits -> dismisses confirmation and preserves human edits
    await user.click(screen.getByTestId("postmortem-draft-keep-edits"));
    expect(
      screen.queryByTestId("postmortem-draft-prefill-conflict"),
    ).not.toBeInTheDocument();
    expect(summaryInput.value).toContain("my additions");

    // Repeat click -> Replace unsaved edits -> explicitly replaces fields
    await user.click(injectBtn);
    expect(
      await screen.findByTestId("postmortem-draft-prefill-conflict"),
    ).toBeInTheDocument();
    await user.click(screen.getByTestId("postmortem-draft-replace-confirm"));
    expect(
      screen.queryByTestId("postmortem-draft-prefill-conflict"),
    ).not.toBeInTheDocument();
    expect(summaryInput.value).toBe(originalInjectedSummary);

    // Close clean editor -> repeat inject reopens smoothly with no conflict prompt
    await user.click(screen.getByTestId("postmortem-draft-open-editor"));
    expect(
      screen.queryByTestId("postmortem-draft-editor-form"),
    ).not.toBeInTheDocument();
    await user.click(injectBtn);
    expect(
      await screen.findByTestId("postmortem-draft-editor-form"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("postmortem-draft-prefill-conflict"),
    ).not.toBeInTheDocument();

    // Start save -> while pending, Inject button is disabled
    await user.click(screen.getByTestId("postmortem-draft-save-button"));
    await waitFor(() => {
      expect(injectBtn).toBeDisabled();
    });

    // Resolve save cleanly -> editor closes and Inject button re-enables
    resolveSave({
      id: 60,
      incidentId: 12,
      ownerUserId: 7,
      summary: originalInjectedSummary,
      rootCause: "root cause",
      actionItems: "action items",
      evidence: { source: "alert_auto_forensics", snapshotId: 101 },
      actorMachinePrincipalId: null,
      status: "draft",
      promotedAt: null,
      createdAt: "2026-12-24T01:00:00Z",
      updatedAt: "2026-12-24T01:00:00Z",
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("postmortem-draft-editor-form"),
      ).not.toBeInTheDocument();
      expect(injectBtn).not.toBeDisabled();
    });
  });

  // P1 #3 direct component race guard: externalPrefill arriving mid-save is blocked
  // and never overwrites in-flight fields.
  it("blocks externalPrefill delivered directly to IncidentPostmortemDraftSection while a save is pending", async () => {
    const user = userEvent.setup();
    let resolveSave!: (draft: PostmortemDraft) => void;
    mockUpsertDraft.mockReturnValueOnce(
      new Promise<PostmortemDraft>((resolve) => {
        resolveSave = resolve;
      }),
    );

    const incident = buildIncidentDetail(12).incident;
    const { rerender } = renderWithProviders(
      <IncidentPostmortemDraftSection
        incident={incident}
        canMutate
        externalPrefill={null}
        onPromoted={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId("postmortem-draft-open-editor"));
    await user.type(
      screen.getByTestId("postmortem-draft-summary-input"),
      "Human draft being saved",
    );
    await user.click(screen.getByTestId("postmortem-draft-save-button"));

    const incomingPrefill: IncidentPostmortemDraftExternalPrefill = {
      nonce: 1,
      summary: "Injected mid-save summary",
      rootCause: "Injected mid-save cause",
      actionItems: "- Injected action",
      evidence: { source: "alert_auto_forensics", snapshotId: 101 },
    };

    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <IntlProvider locale="en" messages={enMessages}>
          <IncidentPostmortemDraftSection
            incident={incident}
            canMutate
            externalPrefill={incomingPrefill}
            onPromoted={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Mid-save prefill is blocked and in-flight text stays untouched
    expect(
      await screen.findByTestId("postmortem-draft-feedback"),
    ).toHaveTextContent(/in progress/i);
    expect(
      (
        screen.getByTestId(
          "postmortem-draft-summary-input",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Human draft being saved");

    resolveSave({
      id: 61,
      incidentId: 12,
      ownerUserId: 7,
      summary: "Human draft being saved",
      rootCause: "",
      actionItems: "",
      actorMachinePrincipalId: null,
      status: "draft",
      promotedAt: null,
      createdAt: "2026-12-24T01:00:00Z",
      updatedAt: "2026-12-24T01:00:00Z",
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("postmortem-draft-editor-form"),
      ).not.toBeInTheDocument();
    });
  });
});

describe("v1.21.0 IncidentForensicsCard regression coverage (P1 #2, P2 #2, P2 #5)", () => {
  beforeEach(() => {
    mockGetIncident.mockReset();
    mockGetForensics.mockReset();
    mockCaptureForensics.mockReset();
    mockGetDraft.mockReset();
    mockUpsertDraft.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // P1 #2: Selecting historical #100 then Re-capture returning reused #101 must display,
  // refetch, and inject #101 (never #100).
  it("switches selection, refetches, and injects returned snapshot #101 when cooldown reuse fires while #100 is selected", async () => {
    const user = userEvent.setup();
    const onInject = vi.fn();
    const snap100 = buildSnapshot({
      id: 100,
      triggerSource: "manual",
      captureStatus: "partial",
      summaryHeadline: "Historical snapshot #100 headline",
    });
    const snap101 = buildSnapshot({
      id: 101,
      triggerSource: "alert_created",
      captureStatus: "succeeded",
      summaryHeadline: "Fresh reusable snapshot #101 headline",
    });

    mockGetForensics.mockImplementation(async (_incId, snapId) => {
      if (snapId === 100) {
        return buildForensicsResponse({ latest: snap100 });
      }
      return buildForensicsResponse({
        latest: snap101,
        cooldownRemainingSec: 54,
      });
    });
    mockCaptureForensics.mockResolvedValueOnce({
      snapshot: snap101,
      reusedExisting: true,
      cooldownRemainingSec: 54,
    });

    renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        incidentResourceType="database_instance"
        canMutate
        onInjectIntoPostmortemDraft={onInject}
      />,
    );

    // Switch to historical snapshot #100
    await user.click(
      await screen.findByTestId("incident-forensics-history-select"),
    );
    await user.click(await screen.findByRole("option", { name: /#100/ }));
    await waitFor(() => {
      expect(
        screen.getByTestId("incident-forensics-status-banner"),
      ).toHaveTextContent("Historical snapshot #100 headline");
    });

    mockGetForensics.mockClear();

    // Click Re-capture while #100 is selected -> server reuses #101
    await user.click(screen.getByTestId("incident-forensics-recapture-btn"));

    const feedback = await screen.findByTestId(
      "incident-forensics-capture-feedback",
    );
    expect(feedback).toHaveTextContent("#101");
    expect(feedback).toHaveTextContent("54");

    // Must refetch snapshot #101, NEVER refetch #100
    await waitFor(() => {
      expect(mockGetForensics).toHaveBeenCalledWith(12, 101, expect.anything());
    });
    expect(mockGetForensics).not.toHaveBeenCalledWith(
      12,
      100,
      expect.anything(),
    );

    // Displayed selector shows #101 and Inject binds strictly to snapshotId 101
    expect(
      screen.getByTestId("incident-forensics-history-select"),
    ).toHaveTextContent("#101");
    await user.click(screen.getByTestId("incident-forensics-inject-draft-btn"));
    expect(onInject).toHaveBeenCalledTimes(1);
    expect(onInject).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: expect.stringContaining("#101"),
        evidence: expect.objectContaining({ snapshotId: 101 }),
      }),
    );
  });

  // P2 #2: Host incidents with a resourceId must NEVER offer /databases/{id}/diagnostics links.
  it("never renders database diagnostics links for non-database (host) incidents", async () => {
    mockGetForensics.mockResolvedValueOnce(
      buildForensicsResponse({
        resourceId: 77,
        resourceName: "app-host-77",
        resourceType: "host",
        canManualCapture: false,
        latest: null,
        history: [],
      }),
    );

    const { unmount } = renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        incidentResourceType="host"
        canMutate
      />,
    );

    expect(
      await screen.findByTestId("incident-forensics-empty"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("incident-forensics-diagnostics-link"),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('a[href*="/databases/77/diagnostics"]'),
    ).toBeNull();
    unmount();

    // Even if a snapshot payload exists on a non-database resourceType, fallback links stay gated
    mockGetForensics.mockResolvedValueOnce(
      buildForensicsResponse({
        resourceId: 77,
        resourceName: "app-host-77",
        resourceType: "host",
        latest: buildSnapshot({
          resourceId: 77,
          rcaConclusions: [
            {
              code: "telemetry_incomplete",
              severity: "info",
              confidence: 50,
              title: "Host telemetry",
              summary: "Not a database instance",
              evidence: [],
              recommendedAction: "Inspect host metrics",
              diagnosticsPath: "",
            },
          ],
        }),
      }),
    );

    renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        incidentResourceType="host"
        canMutate
      />,
    );

    expect(
      await screen.findByTestId("incident-forensics-rca-telemetry_incomplete"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("incident-forensics-diagnostics-link"),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('a[href*="/databases/77/diagnostics"]'),
    ).toBeNull();
  });

  // P2 #5: Dynamic cooldown countdown ticks down cleanly to 0 and clears snapshot feedback on selection change.
  it("ticks down cooldown seconds dynamically to zero and clears snapshot feedback when switching snapshots", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T01:00:00Z"));

    mockGetForensics.mockImplementation(async (_incId, snapId) => {
      if (snapId === 100) {
        return buildForensicsResponse({
          latest: buildSnapshot({ id: 100, captureStatus: "partial" }),
          cooldownRemainingSec: 0,
        });
      }
      return buildForensicsResponse({ cooldownRemainingSec: 0 });
    });
    mockCaptureForensics.mockResolvedValueOnce({
      snapshot: buildSnapshot({ id: 101 }),
      reusedExisting: true,
      cooldownRemainingSec: 10,
    });

    const onInject = vi.fn();
    renderWithProviders(
      <IncidentForensicsCard
        incidentId={12}
        incidentKey="INC-2026-0012"
        incidentResourceType="database_instance"
        canMutate
        onInjectIntoPostmortemDraft={onInject}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(
      screen.getByTestId("incident-forensics-recapture-btn"),
    ).toBeInTheDocument();

    // Trigger cooldown reuse (10s remaining)
    await act(async () => {
      fireEvent.click(screen.getByTestId("incident-forensics-recapture-btn"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      screen.getByTestId("incident-forensics-cooldown-notice"),
    ).toHaveTextContent("10s");
    expect(
      screen.getByTestId("incident-forensics-capture-feedback"),
    ).toHaveTextContent("10");

    // Advance 4 seconds -> must tick down to 6s
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(
      screen.getByTestId("incident-forensics-cooldown-notice"),
    ).toHaveTextContent("6s");
    expect(
      screen.getByTestId("incident-forensics-capture-feedback"),
    ).toHaveTextContent("6");

    // Advance remaining 6 seconds -> cooldown reaches 0 and active badge clears cleanly
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(
      screen.queryByTestId("incident-forensics-cooldown-notice"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("incident-forensics-capture-feedback"),
    ).toHaveTextContent(/cooldown elapsed/i);
    expect(
      screen.getByTestId("incident-forensics-capture-feedback"),
    ).not.toHaveTextContent("10s");

    // Trigger inject feedback, then switch to historical snapshot #100 -> snapshot-specific feedback must clear
    await act(async () => {
      fireEvent.click(screen.getByTestId("incident-forensics-inject-draft-btn"));
    });
    expect(
      screen.getByTestId("incident-forensics-injected-feedback"),
    ).toBeInTheDocument();

    vi.useRealTimers();
    const user = userEvent.setup();
    await user.click(screen.getByTestId("incident-forensics-history-select"));
    await user.click(await screen.findByRole("option", { name: /#100/ }));

    await waitFor(() => {
      expect(
        screen.queryByTestId("incident-forensics-capture-feedback"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId("incident-forensics-injected-feedback"),
      ).not.toBeInTheDocument();
    });
  });

  // P2 #5 (cached revisit): Revisiting an incident within staleTime after cooldown
  // elapsed must compute expiry from dataUpdatedAt and NEVER restart the badge.
  it("does not restart an elapsed cooldown badge when remounting with a cached forensics query", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T01:00:00Z"));
    const appQueryClient = createAppQueryClient(); // 10s staleTime

    mockGetForensics.mockResolvedValueOnce(
      buildForensicsResponse({
        incidentId: 12,
        cooldownRemainingSec: 3,
      }),
    );

    const firstMount = render(
      <QueryClientProvider client={appQueryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <IncidentForensicsCard
            incidentId={12}
            incidentKey="INC-2026-0012"
            incidentResourceType="database_instance"
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(mockGetForensics).toHaveBeenCalledTimes(1);
    expect(
      screen.getByTestId("incident-forensics-cooldown-active"),
    ).toHaveTextContent("3s");

    // Unmount and advance clock 5s (past 3s cooldown, still within 10s staleTime)
    firstMount.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    const secondMount = render(
      <QueryClientProvider client={appQueryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <IncidentForensicsCard
            incidentId={12}
            incidentKey="INC-2026-0012"
            incidentResourceType="database_instance"
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    // Served from cache (single GET total), and expired cooldown must NOT restart
    expect(mockGetForensics).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId("incident-forensics-cooldown-active"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("incident-forensics-cooldown-notice"),
    ).not.toBeInTheDocument();
    secondMount.unmount();

    // Also verify partial elapsed revisit resumes remaining time (6s - 2s = 4s) instead of restarting to 6s
    mockGetForensics.mockResolvedValueOnce(
      buildForensicsResponse({
        incidentId: 13,
        latest: buildSnapshot({ id: 201, incidentId: 13 }),
        cooldownRemainingSec: 6,
      }),
    );

    const partialFirst = render(
      <QueryClientProvider client={appQueryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <IncidentForensicsCard
            incidentId={13}
            incidentKey="INC-2026-0013"
            incidentResourceType="database_instance"
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(
      screen.getByTestId("incident-forensics-cooldown-active"),
    ).toHaveTextContent("6s");

    partialFirst.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    const partialSecond = render(
      <QueryClientProvider client={appQueryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <IncidentForensicsCard
            incidentId={13}
            incidentKey="INC-2026-0013"
            incidentResourceType="database_instance"
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(
      screen.getByTestId("incident-forensics-cooldown-active"),
    ).toHaveTextContent("4s");
    partialSecond.unmount();
  });
});
