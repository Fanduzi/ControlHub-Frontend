import { type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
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

import { ApprovalWorkflowStepper } from "@/components/approvals/approval-workflow-stepper";
import { ChangeApproveControls } from "@/components/changes/change-approve-controls";
import { DataExportDetailDrawer } from "@/components/query/data-exports/data-export-detail-drawer";
import { QueryApprovalsPage } from "@/components/settings/query-approvals-page";

function renderApp(
  ui: ReactElement,
  options?: {
    locale?: "en" | "zh-CN";
    route?: string;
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
  return render(
    <QueryClientProvider client={queryClient}>
      <IntlProvider
        locale={locale}
        messages={locale === "zh-CN" ? zhMessages : enMessages}
      >
        <OperatorSessionProvider initialIdentity={identity}>
          <MemoryRouter initialEntries={[options?.route ?? "/"]}>
            <AppNavigationProvider>{ui}</AppNavigationProvider>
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
    completedStages: 0,
    canApproveCurrentStage: true,
    cannotApproveReason: null,
    steps: [
      {
        id: 101,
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
        stageLabel: "Team Lead Review",
        approverKind: "team_lead",
        approverTeamId: 5,
        approverTeamName: "Core Platform",
        allowAdminFallback: true,
        requireDistinctApprover: true,
      },
      {
        stageOrder: 2,
        stageLabel: "DBA Admin Sign-Off",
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
  });

  it("enforces fail-closed auto-approve safety rules both in helper and Workflows tab dialog CRUD", async () => {
    // Pure helper guard verification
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
        ticketKind: "data_export",
        environmentTier: "staging",
        minRiskLevel: null,
        requireCriticalSql: false,
        requirePii: true,
      }),
    ).toBe(false);

    const user = userEvent.setup();
    const existing = makePolicy();
    const created = makePolicy({
      id: 12,
      name: "Dev Low-Risk Auto",
      environmentTier: "development",
      minRiskLevel: "low",
      autoApprove: true,
    });
    listApprovalWorkflowsMock
      .mockResolvedValueOnce({ items: [existing] })
      .mockResolvedValueOnce({ items: [existing, created] })
      .mockResolvedValueOnce({ items: [created] });
    createApprovalWorkflowMock.mockResolvedValueOnce(created);
    deleteApprovalWorkflowMock.mockResolvedValueOnce(undefined);

    renderApp(<QueryApprovalsPage />, {
      route: "/settings/query-approvals?tab=workflows",
      identity: { userId: 1, email: "admin@example.com", role: "admin" },
    });

    // Workflows tab is active via ?tab=workflows
    expect(await screen.findByTestId("approval-workflows-tab")).toBeVisible();
    expect(
      await screen.findByTestId("approval-workflow-row-11"),
    ).toHaveTextContent("Production DDL Two-Stage Review");

    // Open Create dialog and test auto-approve safety lock
    await user.click(screen.getByTestId("approval-workflow-create-btn"));
    const dialog = await screen.findByTestId("approval-workflow-dialog");
    const autoApproveToggle = within(dialog).getByTestId(
      "approval-workflow-auto-approve-toggle",
    );
    expect(autoApproveToggle).toBeDisabled();
    expect(
      within(dialog).getByTestId("approval-workflow-auto-approve-guard"),
    ).toBeVisible();

    // Production + low risk -> still disabled
    await user.selectOptions(
      within(dialog).getByTestId("approval-workflow-env-tier-select"),
      "production",
    );
    await user.selectOptions(
      within(dialog).getByTestId("approval-workflow-min-risk-select"),
      "low",
    );
    expect(autoApproveToggle).toBeDisabled();

    // Development + low risk + no critical SQL -> enabled!
    await user.selectOptions(
      within(dialog).getByTestId("approval-workflow-env-tier-select"),
      "development",
    );
    expect(autoApproveToggle).toBeEnabled();
    await user.click(autoApproveToggle);
    expect(autoApproveToggle).toBeChecked();

    // Toggling critical SQL ON immediately clears & disables autoApprove!
    await user.click(
      within(dialog).getByTestId("approval-workflow-critical-sql-toggle"),
    );
    expect(autoApproveToggle).toBeDisabled();
    expect(autoApproveToggle).not.toBeChecked();

    // Turn critical SQL back off, re-enable autoApprove, fill name + 2nd stage, submit
    await user.click(
      within(dialog).getByTestId("approval-workflow-critical-sql-toggle"),
    );
    await user.click(autoApproveToggle);
    await user.type(
      within(dialog).getByTestId("approval-workflow-name-input"),
      "Dev Low-Risk Auto",
    );
    await user.click(within(dialog).getByTestId("approval-workflow-add-stage"));
    expect(
      within(dialog).getByTestId("approval-workflow-stage-editor-1"),
    ).toBeVisible();
    await user.click(within(dialog).getByTestId("approval-workflow-submit"));

    await waitFor(() =>
      expect(createApprovalWorkflowMock).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Dev Low-Risk Auto",
          ticketKind: "change_request",
          environmentTier: "development",
          minRiskLevel: "low",
          autoApprove: true,
          stages: expect.arrayContaining([
            expect.objectContaining({ stageOrder: 1 }),
            expect.objectContaining({ stageOrder: 2 }),
          ]),
        }),
      ),
    );

    // Delete policy 11 via AlertDialog confirmation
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

  it("allows non-admin Team Lead to approve Stage 1 on ChangeApproveControls with expectedStageOrder, and enforces distinct approver & SoD blocks on Stage 2", async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn();
    const onReject = vi.fn();

    // Stage 1: non-admin Team Lead is eligible!
    const stage1Change = makeChange({
      approvalWorkflow: makeTwoStageWorkflow({
        currentStageOrder: 1,
        canApproveCurrentStage: true,
      }),
    });

    const { unmount } = renderApp(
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

    expect(screen.getByTestId("approval-workflow-stepper")).toBeVisible();
    expect(screen.getByTestId("approval-workflow-step-1")).toHaveAttribute(
      "data-current-stage",
      "true",
    );
    await user.click(screen.getByTestId("change-action-approve"));
    expect(onApprove).toHaveBeenCalledWith(
      expect.objectContaining({ expectedStageOrder: 1 }),
    );
    unmount();

    // Stage 2: same user already approved Stage 1 -> blocked by distinct_approver_required
    const stage2BlockedChange = makeChange({
      approvalWorkflow: makeTwoStageWorkflow({
        currentStageOrder: 2,
        completedStages: 1,
        canApproveCurrentStage: false,
        cannotApproveReason: "distinct_approver_required",
        steps: [
          {
            id: 101,
            stageOrder: 1,
            stageLabel: "Team Lead Review",
            approverKind: "team_lead",
            approverTeamId: 5,
            approverTeamName: "Core Platform",
            allowAdminFallback: true,
            requireDistinctApprover: true,
            status: "approved",
            decidedByUserId: 2,
            decidedByDisplayName: "Team Lead",
            decidedAt: "2026-12-25T01:00:00Z",
          },
          {
            id: 102,
            stageOrder: 2,
            stageLabel: "DBA Admin Sign-Off",
            approverKind: "admin",
            approverTeamId: null,
            allowAdminFallback: true,
            requireDistinctApprover: true,
            status: "pending",
          },
        ],
      }),
    });

    renderApp(
      <ChangeApproveControls
        change={stage2BlockedChange}
        isAdmin={true}
        currentUserId={2}
        currentUserEmail="lead@example.com"
        busyAction={null}
        onApprove={onApprove}
        onReject={onReject}
      />,
    );

    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    expect(
      screen.getByTestId("approval-workflow-blocked-reason"),
    ).toHaveTextContent(/distinct approver/i);
  });

  it("renders stepper and honors server-driven stage eligibility on DataExportDetailDrawer for a non-admin Team Lead", async () => {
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
        currentStageOrder: 1,
        canApproveCurrentStage: true,
      }),
    };

    approveDataExportMock.mockResolvedValueOnce({
      ...exportTicket,
      approvalWorkflow: makeTwoStageWorkflow({
        currentStageOrder: 2,
        completedStages: 1,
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

    expect(screen.getByTestId("approval-workflow-stepper")).toBeVisible();
    await user.click(screen.getByTestId("approve-data-export"));
    await waitFor(() =>
      expect(approveDataExportMock).toHaveBeenCalledWith(88, {
        expectedSpecSha256: "f".repeat(64),
        expectedStageOrder: 1,
      }),
    );
  });

  it("falls back to mine when a non-admin visits ?tab=workflows, lets them inspect approvable queue, and renders zh-CN stepper without English leaks", async () => {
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
        currentStageOrder: 1,
        canApproveCurrentStage: true,
      }),
    };

    listQueryAccessRequestsMock
      .mockResolvedValueOnce({ items: [] }) // initial mine fallback
      .mockResolvedValueOnce({ items: [assignedReq] }) // approvable tab
      .mockResolvedValueOnce({ items: [] }); // post-approve refresh
    approveQueryAccessRequestMock.mockResolvedValueOnce({
      ...assignedReq,
      approvalWorkflow: makeTwoStageWorkflow({
        currentStageOrder: 2,
        completedStages: 1,
        canApproveCurrentStage: false,
      }),
    });

    renderApp(<QueryApprovalsPage />, {
      route: "/settings/query-approvals?tab=workflows",
      identity: { userId: 2, email: "lead@example.com", role: "editor" },
    });

    // Admin-only tabs hidden; falls back to mine
    expect(screen.queryByTestId("query-approval-tab-workflows")).toBeNull();
    expect(screen.queryByTestId("query-approval-tab-queue")).toBeNull();
    await waitFor(() =>
      expect(listQueryAccessRequestsMock).toHaveBeenCalledWith(
        { scope: "mine" },
        expect.anything(),
      ),
    );

    // Non-admin Team Lead switches to Assigned to Me (approvable) tab
    await user.click(screen.getByTestId("query-approval-tab-approvable"));
    const row = await screen.findByTestId("query-approval-row-701");
    expect(
      within(row).getByTestId("approval-workflow-stepper"),
    ).toBeVisible();

    await user.click(within(row).getByTestId("query-approval-approve-701"));
    await user.click(screen.getByTestId("query-approval-confirm"));
    await waitFor(() =>
      expect(approveQueryAccessRequestMock).toHaveBeenCalledWith(701, {
        approvedDurationMinutes: 60,
        decisionNote: undefined,
        expectedStageOrder: 1,
      }),
    );

    // zh-CN autoApproved stepper localization check
    renderApp(
      <ApprovalWorkflowStepper
        workflow={makeTwoStageWorkflow({
          autoApproved: true,
          currentStageOrder: null,
          completedStages: 1,
          totalStages: 1,
          steps: [
            {
              stageOrder: 1,
              stageLabel: "自动放行",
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

    expect(
      screen.getByTestId("approval-workflow-auto-approved-badge"),
    ).toHaveTextContent("策略自动审批");
    const zhStepperText =
      screen.getAllByTestId("approval-workflow-stepper").at(-1)?.textContent ??
      "";
    expect(zhStepperText).toContain("已跳过");
    expect(zhStepperText).toContain("团队负责人");
    expect(zhStepperText).toContain("命中非生产低风险安全策略");
    expect(zhStepperText).not.toContain("auto_approved_by_policy");
    expect(zhStepperText).not.toContain("team_lead");
  });
});
