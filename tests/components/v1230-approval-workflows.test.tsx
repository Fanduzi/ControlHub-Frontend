import { type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  isSafeAutoApproveConfig,
  type ApprovalWorkflowPolicy,
  type ApprovalWorkflowProgress,
} from "@/types/approval-workflow";
import type { ChangeRequest } from "@/types/change";
import type { DataExportTicket } from "@/types/data-export";
import type { QueryAccessRequest } from "@/types/query-access-request";

const roleState = vi.hoisted(() => ({ isAdmin: true as boolean | null }));

const {
  listApprovalWorkflowsMock,
  createApprovalWorkflowMock,
  updateApprovalWorkflowMock,
  deleteApprovalWorkflowMock,
  listPublicTeamsMock,
  listQueryAccessRequestsMock,
  approveQueryAccessRequestMock,
  rejectQueryAccessRequestMock,
  approveDataExportMock,
  rejectDataExportMock,
  getChangeMock,
  approveChangeMock,
  rejectChangeMock,
  getChangePreflightMock,
  listChangePreflightHistoryMock,
  listChangeSqlPrechecksMock,
} = vi.hoisted(() => ({
  listApprovalWorkflowsMock: vi.fn(),
  createApprovalWorkflowMock: vi.fn(),
  updateApprovalWorkflowMock: vi.fn(),
  deleteApprovalWorkflowMock: vi.fn(),
  listPublicTeamsMock: vi.fn(),
  listQueryAccessRequestsMock: vi.fn(),
  approveQueryAccessRequestMock: vi.fn(),
  rejectQueryAccessRequestMock: vi.fn(),
  approveDataExportMock: vi.fn(),
  rejectDataExportMock: vi.fn(),
  getChangeMock: vi.fn(),
  approveChangeMock: vi.fn(),
  rejectChangeMock: vi.fn(),
  getChangePreflightMock: vi.fn(),
  listChangePreflightHistoryMock: vi.fn(),
  listChangeSqlPrechecksMock: vi.fn(),
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@/services/approval-workflows", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/approval-workflows")>();
  return {
    ...actual,
    listApprovalWorkflows: (...args: unknown[]) =>
      listApprovalWorkflowsMock(...args),
    createApprovalWorkflow: (...args: unknown[]) =>
      createApprovalWorkflowMock(...args),
    updateApprovalWorkflow: (...args: unknown[]) =>
      updateApprovalWorkflowMock(...args),
    deleteApprovalWorkflow: (...args: unknown[]) =>
      deleteApprovalWorkflowMock(...args),
  };
});

vi.mock("@/services/teams", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/teams")>();
  return {
    ...actual,
    listPublicTeams: (...args: unknown[]) => listPublicTeamsMock(...args),
  };
});

vi.mock("@/services/query-access-requests", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/query-access-requests")>();
  return {
    ...actual,
    listQueryAccessRequests: (...args: unknown[]) =>
      listQueryAccessRequestsMock(...args),
    approveQueryAccessRequest: (...args: unknown[]) =>
      approveQueryAccessRequestMock(...args),
    rejectQueryAccessRequest: (...args: unknown[]) =>
      rejectQueryAccessRequestMock(...args),
  };
});

vi.mock("@/services/data-exports", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/data-exports")>();
  return {
    ...actual,
    approveDataExport: (...args: unknown[]) => approveDataExportMock(...args),
    rejectDataExport: (...args: unknown[]) => rejectDataExportMock(...args),
  };
});

vi.mock("@/services/changes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/changes")>();
  return {
    ...actual,
    getChange: (...args: unknown[]) => getChangeMock(...args),
    approveChange: (...args: unknown[]) => approveChangeMock(...args),
    rejectChange: (...args: unknown[]) => rejectChangeMock(...args),
  };
});

vi.mock("@/services/change-preflight", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/change-preflight")>();
  return {
    ...actual,
    getChangePreflight: (...args: unknown[]) =>
      getChangePreflightMock(...args),
    listChangePreflightHistory: (...args: unknown[]) =>
      listChangePreflightHistoryMock(...args),
  };
});

vi.mock("@/services/change-sql-prechecks", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/change-sql-prechecks")>();
  return {
    ...actual,
    listChangeSqlPrechecks: (...args: unknown[]) =>
      listChangeSqlPrechecksMock(...args),
  };
});

import { ApprovalWorkflowStepper } from "@/components/approvals/approval-workflow-stepper";
import { ChangeApproveControls } from "@/components/changes/change-approve-controls";
import { ChangeDetailView } from "@/components/changes/change-detail-page";
import { ChangeDetailSheet } from "@/components/changes/change-detail-sheet";
import { DataExportDetailDrawer } from "@/components/query/data-exports/data-export-detail-drawer";
import { QueryApprovalsPage } from "@/components/settings/query-approvals-page";
import { ApprovalRequestRow } from "@/components/settings/query-approvals/approval-request-row";

function renderApp(
  ui: ReactElement,
  options?: {
    locale?: "en" | "zh-CN";
    route?: string;
    routePattern?: string;
    identity?: {
      userId: number;
      email: string;
      displayName?: string;
      role: string;
    };
  },
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const locale = options?.locale ?? "en";
  const identity = options?.identity ?? {
    userId: 2,
    email: "lead@example.com",
    displayName: "Team Lead",
    role: "editor",
  };
  const route = options?.route ?? "/";
  const content = options?.routePattern ? (
    <Routes>
      <Route path={options.routePattern} element={ui} />
    </Routes>
  ) : (
    ui
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <IntlProvider
        locale={locale}
        messages={locale === "zh-CN" ? zhMessages : enMessages}
      >
        <OperatorSessionProvider initialIdentity={identity}>
          <MemoryRouter initialEntries={[route]}>
            <AppNavigationProvider>{content}</AppNavigationProvider>
          </MemoryRouter>
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

function makeTwoStageWorkflow(
  overrides: Partial<ApprovalWorkflowProgress> = {},
): ApprovalWorkflowProgress {
  return {
    policyId: 11,
    policyName: "Production DDL Two-Stage Review",
    workflowRound: 1,
    autoApproved: false,
    currentStageOrder: 1,
    totalStages: 2,
    canApproveCurrentStage: true,
    cannotApproveReason: null,
    steps: [
      {
        id: 101,
        workflowRound: 1,
        stageOrder: 1,
        stageLabel: "Team Lead Review",
        approverKind: "team_lead",
        approverTeamId: 5,
        approverTeamName: "Core Platform",
        allowAdminFallback: true,
        requireDistinctApprover: true,
        status: "pending",
      },
      {
        id: 102,
        workflowRound: 1,
        stageOrder: 2,
        stageLabel: "DBA Admin Sign-Off",
        approverKind: "admin",
        approverTeamId: null,
        allowAdminFallback: true,
        requireDistinctApprover: true,
        status: "pending",
      },
    ],
    ...overrides,
  };
}

function makePolicy(
  overrides: Partial<ApprovalWorkflowPolicy> = {},
): ApprovalWorkflowPolicy {
  return {
    id: 11,
    name: "Production DDL Two-Stage Review",
    description: "Requires team lead then admin review",
    ticketKind: "change_request",
    enabled: true,
    priority: 10,
    environmentTier: "production",
    minRiskLevel: "medium",
    requireCriticalSql: false,
    requirePii: false,
    changeType: "database_ddl",
    autoApprove: false,
    stages: [
      {
        stageOrder: 1,
        label: "DBA",
        approverKind: "team_lead",
        approverTeamId: 5,
        approverTeamName: "Core Platform",
        allowAdminFallback: true,
        requireDistinctApprover: true,
      },
      {
        stageOrder: 2,
        label: "DBA Admin Sign-Off",
        approverKind: "admin",
        approverTeamId: null,
        allowAdminFallback: true,
        requireDistinctApprover: true,
      },
    ],
    version: 1,
    createdByUserId: 1,
    updatedByUserId: 1,
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:00:00Z",
    ...overrides,
  };
}

function makeChange(overrides: Partial<ChangeRequest> = {}): ChangeRequest {
  return {
    id: 401,
    changeKey: "CHG-000401",
    title: "Add column on orders",
    description: "Safe DDL",
    changeType: "database_ddl",
    executionKind: "manual",
    riskLevel: "high",
    status: "pending_approval",
    resourceId: 101,
    scopeEnvironmentId: 1,
    scopeOwnerId: null,
    owningTeamId: 5,
    plannedStartAt: null,
    plannedEndAt: null,
    rollbackPlan: null,
    specSha256: "a".repeat(64),
    requesterUserId: 99,
    requesterEmail: "author@example.com",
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
    linkedIncidentId: null,
    startedAt: null,
    completedAt: null,
    outcomeSummary: null,
    version: 2,
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:00:00Z",
    ...overrides,
  };
}

describe("v1.23.0 Feature 2 — Multi-Stage Approval Workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roleState.isAdmin = true;
    listPublicTeamsMock.mockResolvedValue({
      items: [
        {
          id: 5,
          slug: "core-platform",
          name: "Core Platform",
          description: "",
          ownerId: null,
          version: 1,
        },
        {
          id: 6,
          slug: "dba",
          name: "Core DBA",
          description: "",
          ownerId: null,
          version: 1,
        },
      ],
    });
    listQueryAccessRequestsMock.mockResolvedValue({ items: [] });
    getChangePreflightMock.mockResolvedValue({
      reportId: null,
      changeRequestId: 401,
      changeKey: "CHG-000401",
      changeSpecSha256: "a".repeat(64),
      precheckId: null,
      planId: null,
      targetResourceId: 101,
      verdict: "green",
      hardBlockCount: 0,
      warningCount: 0,
      unknownCount: 0,
      durationMs: 25,
      timedOut: false,
      evaluatedAt: "2026-12-25T01:00:00Z",
      checks: [],
      affectedOwners: [],
      restrictedImpactedCount: 0,
      notificationDraft: "",
      latestSavedReportId: null,
      latestSavedAt: null,
    });
    listChangePreflightHistoryMock.mockResolvedValue({ items: [] });
    listChangeSqlPrechecksMock.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 10,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  });

  it("supports real GET -> edit -> PUT with canonical stage label (never stageLabel) and tests manual vs auto-approve modes independently", async () => {
    // Pure helper guard verification (omitted minRiskLevel is valid on non-prod!)
    expect(
      isSafeAutoApproveConfig({
        ticketKind: "change_request",
        environmentTier: "production",
        minRiskLevel: "low",
        requireCriticalSql: false,
        requirePii: false,
      }),
    ).toBe(false);
    expect(
      isSafeAutoApproveConfig({
        ticketKind: "change_request",
        environmentTier: "staging",
        minRiskLevel: "medium",
        requireCriticalSql: false,
        requirePii: false,
      }),
    ).toBe(false);
    expect(
      isSafeAutoApproveConfig({
        ticketKind: "change_request",
        environmentTier: "development",
        minRiskLevel: "low",
        requireCriticalSql: false,
        requirePii: false,
      }),
    ).toBe(true);
    expect(
      isSafeAutoApproveConfig({
        ticketKind: "change_request",
        environmentTier: "development",
        minRiskLevel: null,
        requireCriticalSql: false,
        requirePii: false,
      }),
    ).toBe(true);
    expect(
      isSafeAutoApproveConfig({
        ticketKind: "data_export",
        environmentTier: "staging",
        minRiskLevel: null,
        requireCriticalSql: false,
        requirePii: true,
      }),
    ).toBe(false);

    const user = userEvent.setup();
    const existingManual = makePolicy({
      id: 11,
      stages: [
        {
          stageOrder: 1,
          label: "DBA",
          approverKind: "team_lead",
          approverTeamId: 5,
          approverTeamName: "Core Platform",
          allowAdminFallback: true,
          requireDistinctApprover: true,
        },
      ],
    });
    const savedAutoOmittedRisk = makePolicy({
      id: 12,
      name: "Dev Auto Omitted Risk",
      environmentTier: "development",
      minRiskLevel: null,
      autoApprove: true,
      stages: [],
      version: 4,
    });
    const createdAuto = makePolicy({
      id: 13,
      name: "Staging Auto",
      environmentTier: "staging",
      minRiskLevel: "low",
      autoApprove: true,
      stages: [],
    });

    listApprovalWorkflowsMock
      .mockResolvedValueOnce({ items: [existingManual, savedAutoOmittedRisk] })
      .mockResolvedValue({
        items: [existingManual, savedAutoOmittedRisk, createdAuto],
      });
    updateApprovalWorkflowMock.mockResolvedValue(existingManual);
    createApprovalWorkflowMock.mockResolvedValueOnce(createdAuto);
    deleteApprovalWorkflowMock.mockResolvedValueOnce(undefined);

    renderApp(<QueryApprovalsPage />, {
      route: "/settings/query-approvals?tab=workflows",
      identity: { userId: 1, email: "admin@example.com", role: "admin" },
    });

    expect(await screen.findByTestId("approval-workflows-tab")).toBeVisible();
    expect(
      await screen.findByTestId("approval-workflow-row-11"),
    ).toHaveTextContent("DBA");

    // 1) Real GET {stageOrder: 1, label: "DBA"} -> edit -> PUT round trip
    await user.click(screen.getByTestId("approval-workflow-edit-11"));
    const editDialog = await screen.findByTestId("approval-workflow-dialog");
    const stage0Input = within(editDialog).getByTestId(
      "approval-workflow-stage-label-0",
    ) as HTMLInputElement;
    expect(stage0Input.value).toBe("DBA");

    await user.clear(stage0Input);
    await user.type(stage0Input, "DBA Lead");
    await user.click(
      within(editDialog).getByTestId("approval-workflow-submit"),
    );

    await waitFor(() => expect(updateApprovalWorkflowMock).toHaveBeenCalled());
    const [updatedId, updatedPayload] =
      updateApprovalWorkflowMock.mock.calls[0]!;
    expect(updatedId).toBe(11);
    expect(updatedPayload.autoApprove).toBe(false);
    expect(updatedPayload.stages).toEqual([
      expect.objectContaining({
        stageOrder: 1,
        label: "DBA Lead",
        approverKind: "team_lead",
        approverTeamId: 5,
      }),
    ]);
    expect("stageLabel" in updatedPayload.stages[0]).toBe(false);

    // 2) Reopen saved auto-approve policy with minRiskLevel: null & stages: []
    await user.click(screen.getByTestId("approval-workflow-edit-12"));
    const reopenDialog = await screen.findByTestId("approval-workflow-dialog");
    const reopenAutoToggle = within(reopenDialog).getByTestId(
      "approval-workflow-auto-approve-toggle",
    );
    expect(reopenAutoToggle).toBeEnabled();
    expect(reopenAutoToggle).toBeChecked();
    expect(
      within(reopenDialog).getByTestId("approval-workflow-auto-stages-notice"),
    ).toBeVisible();
    expect(
      within(reopenDialog).queryByTestId("approval-workflow-stages-builder"),
    ).toBeNull();

    await user.click(
      within(reopenDialog).getByTestId("approval-workflow-submit"),
    );
    await waitFor(() =>
      expect(updateApprovalWorkflowMock).toHaveBeenCalledTimes(2),
    );
    expect(updateApprovalWorkflowMock).toHaveBeenLastCalledWith(
      12,
      expect.objectContaining({
        name: "Dev Auto Omitted Risk",
        environmentTier: "development",
        minRiskLevel: null,
        autoApprove: true,
        stages: [],
        expectedVersion: 4,
      }),
    );

    // 3) Create new auto-approve policy -> submits stages: [] without manual stage inputs
    await user.click(screen.getByTestId("approval-workflow-create-btn"));
    const createDialog = await screen.findByTestId("approval-workflow-dialog");
    const createAutoToggle = within(createDialog).getByTestId(
      "approval-workflow-auto-approve-toggle",
    );
    expect(createAutoToggle).toBeDisabled();

    await user.selectOptions(
      within(createDialog).getByTestId("approval-workflow-env-tier-select"),
      "staging",
    );
    await user.selectOptions(
      within(createDialog).getByTestId("approval-workflow-min-risk-select"),
      "low",
    );
    expect(createAutoToggle).toBeEnabled();
    await user.click(createAutoToggle);
    expect(createAutoToggle).toBeChecked();

    // Toggling critical SQL ON immediately clears & disables autoApprove and restores manual stage builder!
    await user.click(
      within(createDialog).getByTestId("approval-workflow-critical-sql-toggle"),
    );
    expect(createAutoToggle).toBeDisabled();
    expect(createAutoToggle).not.toBeChecked();
    expect(
      within(createDialog).getByTestId("approval-workflow-stages-builder"),
    ).toBeVisible();

    // Turn critical SQL back off, re-enable autoApprove, submit
    await user.click(
      within(createDialog).getByTestId("approval-workflow-critical-sql-toggle"),
    );
    await user.click(createAutoToggle);
    await user.type(
      within(createDialog).getByTestId("approval-workflow-name-input"),
      "Staging Auto",
    );
    await user.click(
      within(createDialog).getByTestId("approval-workflow-submit"),
    );

    await waitFor(() =>
      expect(createApprovalWorkflowMock).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Staging Auto",
          ticketKind: "change_request",
          environmentTier: "staging",
          minRiskLevel: "low",
          autoApprove: true,
          stages: [],
        }),
      ),
    );

    // 4) Delete policy 11
    await user.click(screen.getByTestId("approval-workflow-delete-11"));
    const confirmDialog = await screen.findByTestId(
      "approval-workflow-delete-dialog",
    );
    await user.click(
      within(confirmDialog).getByTestId("approval-workflow-delete-confirm"),
    );
    await waitFor(() =>
      expect(deleteApprovalWorkflowMock).toHaveBeenCalledWith(11),
    );
  });

  it("refreshes workflow policies and teams from visible page Refresh button and preserves unsaved draft on team fetch retry", async () => {
    const user = userEvent.setup();
    listApprovalWorkflowsMock.mockResolvedValue({ items: [makePolicy()] });
    listPublicTeamsMock
      .mockRejectedValueOnce(new Error("teams down"))
      .mockResolvedValue({
        items: [
          {
            id: 5,
            slug: "core-platform",
            name: "Core Platform",
            description: "",
            ownerId: null,
            version: 1,
          },
        ],
      });

    renderApp(<QueryApprovalsPage />, {
      route: "/settings/query-approvals?tab=workflows",
      identity: { userId: 1, email: "admin@example.com", role: "admin" },
    });

    expect(await screen.findByTestId("approval-workflows-tab")).toBeVisible();
    await waitFor(() =>
      expect(listApprovalWorkflowsMock).toHaveBeenCalledTimes(1),
    );

    // Click visible Refresh button on Workflows tab -> invalidates & refetches policies + teams
    await user.click(screen.getByTestId("query-approval-refresh"));
    await waitFor(() =>
      expect(listApprovalWorkflowsMock).toHaveBeenCalledTimes(2),
    );
    await waitFor(() =>
      expect(listPublicTeamsMock).toHaveBeenCalledTimes(2),
    );

    // Now simulate team load error while editing a draft and retry without losing draft
    listPublicTeamsMock
      .mockRejectedValueOnce(new Error("teams down again"))
      .mockResolvedValueOnce({
        items: [
          {
            id: 6,
            slug: "dba",
            name: "Core DBA",
            description: "",
            ownerId: null,
            version: 1,
          },
        ],
      });

    // Force refetch to fail
    await user.click(screen.getByTestId("query-approval-refresh"));
    await user.click(screen.getByTestId("approval-workflow-create-btn"));
    const dialog = await screen.findByTestId("approval-workflow-dialog");
    await user.type(
      within(dialog).getByTestId("approval-workflow-name-input"),
      "Unsaved Draft Policy",
    );

    expect(
      await within(dialog).findByTestId("approval-workflow-teams-error"),
    ).toBeVisible();
    await user.click(
      within(dialog).getByTestId("approval-workflow-teams-retry"),
    );

    await waitFor(() =>
      expect(
        within(dialog).queryByTestId("approval-workflow-teams-error"),
      ).toBeNull(),
    );
    expect(
      (
        within(dialog).getByTestId(
          "approval-workflow-name-input",
        ) as HTMLInputElement
      ).value,
    ).toBe("Unsaved Draft Policy");
    expect(
      within(dialog).getByTestId("approval-workflow-stage-team-0").textContent,
    ).toContain("Core DBA");
  });

  it("derives stepper completed count from steps, translates all backend blocked reason codes, and localizes generated Auto-Approved step while preserving custom labels", () => {
    // 1) Backend omits completedStages -> must render 1/2 stages, NEVER "/2 stages"!
    const wfWithoutCompleted: ApprovalWorkflowProgress = {
      policyId: 11,
      policyName: "Two-Stage Review",
      workflowRound: 2,
      autoApproved: false,
      currentStageOrder: 2,
      totalStages: 2,
      canApproveCurrentStage: false,
      cannotApproveReason: "already_approved_prior_stage",
      steps: [
        {
          id: 1,
          workflowRound: 2,
          stageOrder: 1,
          stageLabel: "Team Lead",
          approverKind: "team_lead",
          allowAdminFallback: true,
          requireDistinctApprover: true,
          status: "approved",
          decidedByUserId: 2,
          decidedByDisplayName: "Lead",
          decidedAt: "2026-12-25T01:00:00Z",
        },
        {
          id: 2,
          workflowRound: 2,
          stageOrder: 2,
          stageLabel: "Admin",
          approverKind: "admin",
          allowAdminFallback: true,
          requireDistinctApprover: true,
          status: "pending",
        },
      ],
    };

    const view1 = renderApp(
      <ApprovalWorkflowStepper workflow={wfWithoutCompleted} />,
      { locale: "zh-CN" },
    );
    expect(
      screen.getByTestId("approval-workflow-stage-fraction"),
    ).toHaveTextContent("已完成 1/2 级");
    expect(
      screen.getByTestId("approval-workflow-blocked-reason"),
    ).toHaveTextContent("您已审批过前置节点");
    view1.unmount();

    // 2) Check remaining backend reason codes in both locales
    for (const reason of [
      "already_approved_prior_stage",
      "viewer_read_only",
      "critical_sql_admin_required",
      "not_pending",
    ] as const) {
      expect(
        enMessages.approvalWorkflows.stepper.blockedReasons[reason],
      ).toBeTruthy();
      expect(
        zhMessages.approvalWorkflows.stepper.blockedReasons[reason],
      ).toBeTruthy();
    }

    // 3) Server-generated "Auto-Approved" translates in zh-CN, custom label preserved
    const view2 = renderApp(
      <ApprovalWorkflowStepper
        workflow={makeTwoStageWorkflow({
          autoApproved: true,
          currentStageOrder: null,
          totalStages: 1,
          steps: [
            {
              stageOrder: 1,
              stageLabel: "Auto-Approved",
              approverKind: "admin",
              allowAdminFallback: true,
              requireDistinctApprover: true,
              status: "skipped",
              decisionNote: "auto_approved_by_policy",
            },
          ],
        })}
      />,
      { locale: "zh-CN" },
    );
    const zhStepText =
      screen.getByTestId("approval-workflow-step-1").textContent ?? "";
    expect(zhStepText).toContain("策略自动审批");
    expect(zhStepText).not.toContain("Auto-Approved");
    view2.unmount();

    // Custom label preserved
    renderApp(
      <ApprovalWorkflowStepper
        workflow={makeTwoStageWorkflow({
          autoApproved: true,
          currentStageOrder: null,
          totalStages: 1,
          steps: [
            {
              stageOrder: 1,
              stageLabel: "核心团队放行",
              approverKind: "team_lead",
              allowAdminFallback: true,
              requireDistinctApprover: true,
              status: "skipped",
              decisionNote: "auto_approved_by_policy",
            },
          ],
        })}
      />,
      { locale: "zh-CN" },
    );
    expect(screen.getByTestId("approval-workflow-step-1")).toHaveTextContent(
      "核心团队放行",
    );
  });

  it("forwards expectedStageOrder + expectedWorkflowRound on ChangeApproveControls, reports stage-1 intermediate feedback on ChangeDetailPage, and shows read-only stepper to viewers on page and sheet", async () => {
    const user = userEvent.setup();
    const stage1Change = makeChange({
      approvalWorkflow: makeTwoStageWorkflow({
        workflowRound: 2,
        currentStageOrder: 1,
        canApproveCurrentStage: true,
      }),
    });
    const stage2PendingChange = makeChange({
      status: "pending_approval",
      approvalWorkflow: makeTwoStageWorkflow({
        workflowRound: 2,
        currentStageOrder: 2,
        canApproveCurrentStage: false,
        cannotApproveReason: "already_approved_prior_stage",
      }),
    });

    // 1) ChangeApproveControls direct check (approve & reject carry expectedWorkflowRound)
    const onApprove = vi.fn();
    const onReject = vi.fn();
    const ctrlView = renderApp(
      <ChangeApproveControls
        change={stage1Change}
        isAdmin={false}
        currentUserId={2}
        currentUserEmail="lead@example.com"
        busyAction={null}
        onApprove={onApprove}
        onReject={onReject}
      />,
    );
    await user.click(screen.getByTestId("change-action-approve"));
    expect(onApprove).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedStageOrder: 1,
        expectedWorkflowRound: 2,
      }),
    );
    await user.type(screen.getByTestId("change-reject-reason-input"), "No go");
    await user.click(screen.getByTestId("change-action-reject"));
    expect(onReject).toHaveBeenCalledWith("No go", 1, 2);
    ctrlView.unmount();

    // 2) Stage-1 approval on ChangeDetailView reports stage-advanced feedback, NOT final "Approved"
    getChangeMock
      .mockResolvedValueOnce(stage1Change)
      .mockResolvedValue(stage2PendingChange);
    approveChangeMock.mockResolvedValueOnce(stage2PendingChange);

    const pageView = renderApp(<ChangeDetailView />, {
      route: "/changes/401",
      routePattern: "/changes/:id",
      identity: { userId: 2, email: "lead@example.com", role: "editor" },
    });
    await user.click(await screen.findByTestId("change-action-approve"));
    await waitFor(() =>
      expect(approveChangeMock).toHaveBeenCalledWith(
        401,
        expect.objectContaining({
          expectedStageOrder: 1,
          expectedWorkflowRound: 2,
        }),
      ),
    );
    const fb = await screen.findByTestId("change-detail-feedback");
    expect(fb).toHaveTextContent(/Stage 1 approved/i);
    expect(fb.textContent).not.toBe("Approved CHG-000401.");
    pageView.unmount();

    // 2b) Stage-1 approval on ChangeDetailSheet also reports stage-advanced feedback & passes expectedWorkflowRound
    getChangeMock.mockResolvedValueOnce(stage1Change).mockResolvedValue(stage2PendingChange);
    approveChangeMock.mockResolvedValueOnce(stage2PendingChange);
    const onSheetUpdated = vi.fn();
    const sheetView = renderApp(
      <ChangeDetailSheet
        changeId={401}
        open
        onOpenChange={vi.fn()}
        canMutate
        isAdmin={false}
        onEditDraft={vi.fn()}
        onUpdated={onSheetUpdated}
      />,
      {
        identity: { userId: 2, email: "lead@example.com", role: "editor" },
      },
    );
    await user.click(await screen.findByTestId("change-action-approve"));
    await waitFor(() => expect(onSheetUpdated).toHaveBeenCalled());
    expect(onSheetUpdated.mock.calls[0]![1]).toMatch(/Stage 1 approved/i);
    expect(onSheetUpdated.mock.calls[0]![1]).not.toBe("Approved CHG-000401.");
    sheetView.unmount();

    // 3) Viewer sees read-only pending stepper on BOTH ChangeDetailView and ChangeDetailSheet
    const viewerChange = makeChange({
      status: "pending_approval",
      approvalWorkflow: makeTwoStageWorkflow({
        currentStageOrder: 1,
        canApproveCurrentStage: false,
        cannotApproveReason: "viewer_read_only",
      }),
    });
    getChangeMock.mockResolvedValue(viewerChange);

    const viewerPage = renderApp(<ChangeDetailView />, {
      route: "/changes/401",
      routePattern: "/changes/:id",
      identity: { userId: 3, email: "viewer@example.com", role: "viewer" },
    });
    expect(
      await screen.findByTestId("approval-workflow-stepper"),
    ).toBeVisible();
    expect(
      screen.getByTestId("approval-workflow-blocked-reason"),
    ).toHaveTextContent(/read-only/i);
    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    viewerPage.unmount();

    const viewerSheet = renderApp(
      <ChangeDetailSheet
        changeId={401}
        open
        onOpenChange={vi.fn()}
        canMutate={false}
        isAdmin={false}
        onEditDraft={vi.fn()}
        onUpdated={vi.fn()}
      />,
      {
        identity: { userId: 3, email: "viewer@example.com", role: "viewer" },
      },
    );
    expect(
      await screen.findByTestId("approval-workflow-stepper"),
    ).toBeVisible();
    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    viewerSheet.unmount();
  });

  it("reports stage-1 intermediate feedback and passes expectedWorkflowRound on DataExportDetailDrawer", async () => {
    const user = userEvent.setup();
    const exportTicket: DataExportTicket = {
      id: 88,
      targetResourceId: 101,
      targetDisplayName: "Shop MySQL Staging",
      targetEnvironment: "Staging",
      targetTier: "staging",
      engine: "mysql",
      databaseName: "shop_demo",
      statement: "SELECT id, total FROM orders LIMIT 100;",
      statementSha256: "e".repeat(64),
      statementPreview: "SELECT id, total FROM orders LIMIT 100;",
      specSha256: "f".repeat(64),
      format: "csv",
      maxRows: 1000,
      maskingMode: "redact_masked",
      ttlHours: 24,
      maxDownloads: 3,
      reason: "Monthly finance reconciliation",
      status: "pending_approval",
      projectedColumns: ["id", "total"],
      maskedColumns: [],
      requesterUserId: 99,
      requesterEmail: "analyst@example.com",
      rowCount: 0,
      truncated: false,
      artifactBytes: 0,
      downloadCount: 0,
      canApprove: true,
      canCancel: false,
      canRevoke: false,
      canDownload: false,
      requiresStepUpTotp: false,
      version: 1,
      createdAt: "2026-12-25T00:00:00Z",
      updatedAt: "2026-12-25T00:00:00Z",
      approvalWorkflow: makeTwoStageWorkflow({
        workflowRound: 3,
        currentStageOrder: 1,
        canApproveCurrentStage: true,
      }),
    };

    approveDataExportMock.mockResolvedValueOnce({
      ...exportTicket,
      status: "pending_approval",
      approvalWorkflow: makeTwoStageWorkflow({
        workflowRound: 3,
        currentStageOrder: 2,
        canApproveCurrentStage: false,
      }),
    });

    const onMutated = vi.fn();
    renderApp(
      <DataExportDetailDrawer
        open
        ticket={exportTicket}
        detailReady
        loading={false}
        loadError={null}
        isAdmin={false}
        onOpenChange={vi.fn()}
        onRefresh={vi.fn()}
        onMutated={onMutated}
      />,
    );

    await user.click(screen.getByTestId("approve-data-export"));
    await waitFor(() =>
      expect(approveDataExportMock).toHaveBeenCalledWith(88, {
        expectedSpecSha256: "f".repeat(64),
        expectedStageOrder: 1,
        expectedWorkflowRound: 3,
      }),
    );
    expect(onMutated).toHaveBeenCalledWith(expect.objectContaining({ id: 88 }));
    expect(
      await screen.findByText(/Stage 1 approved for ticket #88/i),
    ).toBeVisible();
    expect(screen.queryByText(/queued for background export/i)).toBeNull();
  });

  it("withholds stale approvable rows during delayed switch to Mine, guards Cancel by requesterUserId, and shows stage-1 feedback on QueryApprovalsPage", async () => {
    const user = userEvent.setup();
    roleState.isAdmin = false;

    const assignedReq: QueryAccessRequest = {
      id: 701,
      kind: "target_access",
      targetResourceId: 22,
      targetDisplayName: "Prod Analytics DB",
      targetEngine: "postgresql",
      targetEnvironment: "Production",
      targetTier: "production",
      databaseName: "analytics",
      schemaName: "",
      objectName: "",
      columnName: "",
      requesterUserId: 88,
      requesterEmail: "dev@example.com",
      reason: "Investigate billing discrepancy",
      requestedDurationMinutes: 60,
      status: "pending",
      effectiveStatus: "pending",
      reviewerUserId: null,
      reviewerEmail: null,
      decisionNote: "",
      approvedDurationMinutes: null,
      approvedAt: null,
      expiresAt: null,
      revokedAt: null,
      createdAt: "2026-12-25T00:00:00Z",
      updatedAt: "2026-12-25T00:00:00Z",
      approvalWorkflow: makeTwoStageWorkflow({
        workflowRound: 2,
        currentStageOrder: 1,
        canApproveCurrentStage: true,
      }),
    };

    let resolveMineDelayed!: (val: { items: QueryAccessRequest[] }) => void;
    const delayedMinePromise = new Promise<{ items: QueryAccessRequest[] }>(
      (resolve) => {
        resolveMineDelayed = resolve;
      },
    );

    listQueryAccessRequestsMock
      .mockResolvedValueOnce({ items: [assignedReq] }) // initial approvable tab
      .mockReturnValueOnce(delayedMinePromise) // delayed switch to mine!
      .mockResolvedValueOnce({ items: [assignedReq] }) // back to approvable
      .mockResolvedValueOnce({ items: [] }); // post-approve refresh

    approveQueryAccessRequestMock.mockResolvedValueOnce({
      ...assignedReq,
      status: "pending",
      effectiveStatus: "pending",
      approvalWorkflow: makeTwoStageWorkflow({
        workflowRound: 2,
        currentStageOrder: 2,
        canApproveCurrentStage: false,
      }),
    });

    const pageView = renderApp(<QueryApprovalsPage />, {
      route: "/settings/query-approvals?tab=approvable",
      identity: { userId: 2, email: "lead@example.com", role: "editor" },
    });

    expect(await screen.findByTestId("query-approval-row-701")).toBeVisible();

    // Switch to Mine while response is delayed -> stale row 701 MUST NOT remain visible with Cancel!
    await user.click(screen.getByTestId("query-approval-tab-mine"));
    expect(screen.queryByTestId("query-approval-row-701")).toBeNull();
    expect(screen.queryByTestId("query-approval-cancel-701")).toBeNull();

    resolveMineDelayed({ items: [] });
    expect(await screen.findByText(/No requests submitted yet/i)).toBeVisible();

    // Switch back to approvable and approve Stage 1 -> sends expectedWorkflowRound & shows stage-1 feedback
    await user.click(screen.getByTestId("query-approval-tab-approvable"));
    const row = await screen.findByTestId("query-approval-row-701");
    await user.click(within(row).getByTestId("query-approval-approve-701"));
    await user.click(screen.getByTestId("query-approval-confirm"));

    await waitFor(() =>
      expect(approveQueryAccessRequestMock).toHaveBeenCalledWith(701, {
        approvedDurationMinutes: 60,
        decisionNote: undefined,
        expectedStageOrder: 1,
        expectedWorkflowRound: 2,
      }),
    );
    expect(await screen.findByText(/Stage 1 approved/i)).toBeVisible();
    pageView.unmount();

    // Direct row defense-in-depth check: user 2 cannot cancel user 88's request even in "mine" tab
    renderApp(
      <ul>
        <ApprovalRequestRow
          request={assignedReq}
          isAdmin={false}
          currentUserId={2}
          currentUserEmail="lead@example.com"
          activeTab="mine"
          locale="en"
          cancelingId={null}
          onStartDecision={vi.fn()}
          onCancelRequest={vi.fn()}
        />
      </ul>,
    );
    expect(screen.queryByTestId("query-approval-cancel-701")).toBeNull();
  });
});
