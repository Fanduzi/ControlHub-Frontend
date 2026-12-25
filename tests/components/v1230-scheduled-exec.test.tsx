import { type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import type {
  ChangeRequest,
  ChangeScheduleStatus,
  GovernanceWindow,
} from "@/types/change";
import type { ChangeSQLExecutionPlan } from "@/types/sql-execution";

const {
  listGovernanceWindowsMock,
  admitChangeSQLExecutionMock,
  scheduleChangeSQLExecutionMock,
  cancelChangeSQLExecutionScheduleMock,
  getChangeSQLExecutionMock,
} = vi.hoisted(() => ({
  listGovernanceWindowsMock: vi.fn(),
  admitChangeSQLExecutionMock: vi.fn(),
  scheduleChangeSQLExecutionMock: vi.fn(),
  cancelChangeSQLExecutionScheduleMock: vi.fn(),
  getChangeSQLExecutionMock: vi.fn(),
}));

vi.mock("@/services/changes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/changes")>();
  return {
    ...actual,
    listGovernanceWindows: (...args: unknown[]) =>
      listGovernanceWindowsMock(...args),
  };
});

vi.mock("@/services/sql-execution", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/sql-execution")>();
  return {
    ...actual,
    admitChangeSQLExecution: (...args: unknown[]) =>
      admitChangeSQLExecutionMock(...args),
    scheduleChangeSQLExecution: (...args: unknown[]) =>
      scheduleChangeSQLExecutionMock(...args),
    cancelChangeSQLExecutionSchedule: (...args: unknown[]) =>
      cancelChangeSQLExecutionScheduleMock(...args),
    getChangeSQLExecution: (...args: unknown[]) =>
      getChangeSQLExecutionMock(...args),
  };
});

import { SqlExecLiveConsole } from "@/components/changes/sql-execution/sql-exec-live-console";

const PLAN_SHA = "e".repeat(64);

function renderIntl(ui: ReactElement, locale: "en" | "zh-CN" = "en") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <IntlProvider
        locale={locale}
        messages={locale === "zh-CN" ? zhMessages : enMessages}
      >
        {ui}
      </IntlProvider>
    </QueryClientProvider>,
  );
}

function makePlan(
  overrides: Partial<ChangeSQLExecutionPlan> = {},
): ChangeSQLExecutionPlan {
  return {
    id: 501,
    changeRequestId: 42,
    precheckId: 12,
    changeSpecSha256: "a".repeat(64),
    originalSqlSha256: "b".repeat(64),
    planSha256: PLAN_SHA,
    physicalEngine: "mysql",
    serverFlavor: "MySQL 8.0",
    engineVersion: "8.0.40",
    targetResourceId: 101,
    targetEnvironmentTier: "production",
    databaseName: "shop_demo",
    schemaName: "",
    execCredentialId: 3,
    execCredentialPolicyVersion: 1,
    executionMode: "mysql_inplace",
    renderedSteps: [],
    bounds: {
      maxAffectedRows: 1000,
      statementTimeoutSec: 60,
      batchSize: 500,
      maxLagMs: 5000,
      cutoverRequired: false,
    },
    createdByUserId: 10,
    createdAt: "2026-12-25T00:00:00Z",
    ...overrides,
  };
}

function makeApprovedChange(
  overrides: Partial<ChangeRequest> = {},
): ChangeRequest {
  const futureExpiry = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000,
  ).toISOString();
  return {
    id: 42,
    changeKey: "CHG-000042",
    title: "Prod DDL Scheduled Migration",
    description: "Add composite index during off-peak window",
    changeType: "database_ddl",
    executionKind: "managed_sql",
    riskLevel: "high",
    status: "approved",
    resourceId: 101,
    scopeEnvironmentId: 1,
    scopeOwnerId: null,
    owningTeamId: 2,
    environmentName: "Production",
    environmentTier: "production",
    plannedStartAt: null,
    plannedEndAt: null,
    rollbackPlan: null,
    specSha256: "a".repeat(64),
    approvedSqlPrecheckId: 12,
    approvedSqlExecutionPlanId: 501,
    requesterUserId: 10,
    approvedByUserId: 1,
    approvedAt: "2026-12-25T00:00:00Z",
    approvalExpiresAt: futureExpiry,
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
    version: 3,
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:05:00Z",
    ...overrides,
  };
}

describe("v1.23.0 Feature 3 — Scheduled Maintenance Window Auto-Execution UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("switches Admit modal to Schedule mode, loads upcoming maintenance windows, requires production Step-Up TOTP, and submits scheduleChangeSQLExecution", async () => {
    const user = userEvent.setup();
    const startIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const endIso = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    const pastIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

    const windows: GovernanceWindow[] = [
      {
        id: 901,
        windowKind: "maintenance_window",
        name: "Nightly Prod Maintenance",
        reason: "Scheduled DDL window",
        suppressAlerts: true,
        blockChanges: false,
        allowEmergencyOverride: false,
        scopeEnvironmentId: 1,
        scopeOwnerId: null,
        teamId: null,
        resourceId: null,
        startsAt: startIso,
        endsAt: endIso,
        createdByUserId: 1,
        cancelledByUserId: null,
        cancelledAt: null,
        createdAt: "2026-12-25T00:00:00Z",
        updatedAt: "2026-12-25T00:00:00Z",
      },
      {
        id: 902,
        windowKind: "maintenance_window",
        name: "Expired Window",
        reason: "Old",
        suppressAlerts: false,
        blockChanges: false,
        allowEmergencyOverride: false,
        scopeEnvironmentId: 1,
        scopeOwnerId: null,
        teamId: null,
        resourceId: null,
        startsAt: pastIso,
        endsAt: pastIso,
        createdByUserId: 1,
        cancelledByUserId: null,
        cancelledAt: null,
        createdAt: "2026-12-24T00:00:00Z",
        updatedAt: "2026-12-24T00:00:00Z",
      },
    ];

    listGovernanceWindowsMock.mockResolvedValue({ items: windows });
    scheduleChangeSQLExecutionMock.mockResolvedValue(
      makeApprovedChange({
        scheduledExecution: {
          status: "armed",
          scheduledExecuteAt: startIso,
          scheduledWindowId: 901,
          scheduledWindowName: "Nightly Prod Maintenance",
          scheduledByUserId: 1,
          scheduledByDisplayName: "Admin User",
          expectedPlanSha256: PLAN_SHA,
        },
      }),
    );

    const onChangeMutated = vi.fn();
    renderIntl(
      <SqlExecLiveConsole
        change={makeApprovedChange()}
        latestPlan={makePlan()}
        canMutate
        isAdmin
        onChangeMutated={onChangeMutated}
      />,
    );

    // Open Admit modal and switch to Schedule mode
    await user.click(screen.getByTestId("sql-exec-admit-button"));
    expect(screen.getByTestId("sql-exec-admit-modal")).toBeVisible();
    await user.click(screen.getByTestId("sql-exec-admit-mode-schedule"));

    await waitFor(() =>
      expect(listGovernanceWindowsMock).toHaveBeenCalledWith(
        { windowKind: "maintenance_window" },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );

    // Select upcoming maintenance window (expired window filtered out)
    const select = await screen.findByTestId(
      "sql-exec-schedule-window-select",
    );
    expect(select.textContent).toContain("Nightly Prod Maintenance");
    expect(select.textContent).not.toContain("Expired Window");

    await user.selectOptions(select, "901");
    const dtInput = screen.getByTestId(
      "sql-exec-schedule-datetime-input",
    ) as HTMLInputElement;
    expect(dtInput.value).not.toBe("");

    // Production Step-Up TOTP required before scheduling!
    await user.click(screen.getByTestId("sql-exec-admit-submit"));
    expect(await screen.findByTestId("sql-exec-admit-error")).toHaveTextContent(
      enMessages.sqlExecution.admit.validation.totpRequired,
    );
    expect(scheduleChangeSQLExecutionMock).not.toHaveBeenCalled();

    // Also validate outside-window rejection
    const outsideLocal = "2026-12-30T05:00";
    fireEvent.change(dtInput, { target: { value: outsideLocal } });
    await user.type(screen.getByTestId("sql-exec-admit-totp-input"), "654321");
    await user.click(screen.getByTestId("sql-exec-admit-submit"));
    expect(await screen.findByTestId("sql-exec-admit-error")).toHaveTextContent(
      enMessages.sqlExecution.admit.validation.scheduleOutsideWindow,
    );

    // Re-select window to fill valid timestamp inside [startsAt, endsAt), then submit
    await user.selectOptions(select, "");
    await user.selectOptions(select, "901");
    await user.click(screen.getByTestId("sql-exec-admit-submit"));

    await waitFor(() =>
      expect(scheduleChangeSQLExecutionMock).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          scheduledWindowId: 901,
          expectedPlanSha256: PLAN_SHA,
          totpCode: "654321",
          scheduledExecuteAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
        }),
      ),
    );
    expect(onChangeMutated).toHaveBeenCalled();
  });

  it("renders armed, held_freeze, held_lag, and held_busy banners without 404 polling, supports Cancel Schedule and Execute Now, and localizes cleanly in zh-CN", async () => {
    const user = userEvent.setup();
    const targetIso = "2026-12-26T02:30:00Z";
    const cases: Array<{
      status: Extract<
        ChangeScheduleStatus,
        "armed" | "held_freeze" | "held_lag" | "held_busy"
      >;
      reason: string | null;
      expectedZhStatus: string;
      expectedZhReason?: string;
    }> = [
      {
        status: "armed",
        reason: null,
        expectedZhStatus: "已预约待派发",
      },
      {
        status: "held_freeze",
        reason: "change_freeze_active",
        expectedZhStatus: "已挂起 — 变更冻结",
        expectedZhReason: "存在生效中的变更冻结窗口",
      },
      {
        status: "held_lag",
        reason: "replication_lag_exceeded",
        expectedZhStatus: "已挂起 — 主从延迟超限",
        expectedZhReason: "复制延迟或锁竞争超出",
      },
      {
        status: "held_busy",
        reason: "cluster_execution_busy",
        expectedZhStatus: "已挂起 — 集群执行冲突",
        expectedZhReason: "并发运行中的 SQL 执行",
      },
    ];

    for (const c of cases) {
      const view = renderIntl(
        <SqlExecLiveConsole
          change={makeApprovedChange({
            scheduledExecution: {
              status: c.status,
              scheduledExecuteAt: targetIso,
              scheduledWindowId: 901,
              scheduledWindowName: "凌晨维护窗",
              statusReason: c.reason,
              scheduledByUserId: 1,
              scheduledByDisplayName: "张运维",
              expectedPlanSha256: PLAN_SHA,
            },
          })}
          latestPlan={makePlan()}
          canMutate
          isAdmin
          onChangeMutated={vi.fn()}
        />,
        "zh-CN",
      );

      const banner = screen.getByTestId("sql-exec-scheduled-banner");
      expect(banner).toHaveAttribute("data-schedule-status", c.status);
      expect(screen.getByTestId("sql-exec-scheduled-status")).toHaveTextContent(
        c.expectedZhStatus,
      );
      expect(screen.getByTestId("sql-exec-scheduled-window")).toHaveTextContent(
        "凌晨维护窗",
      );
      if (c.expectedZhReason) {
        expect(
          screen.getByTestId("sql-exec-scheduled-reason"),
        ).toHaveTextContent(c.expectedZhReason);
        expect(
          screen.getByTestId("sql-exec-scheduled-reason").textContent,
        ).not.toContain(c.reason!);
      }
      // Must NOT fetch GET /changes/42/execution while approved & scheduled
      expect(getChangeSQLExecutionMock).not.toHaveBeenCalled();
      view.unmount();
    }

    // Verify Cancel Schedule & Execute Now actions on armed change
    cancelChangeSQLExecutionScheduleMock.mockResolvedValueOnce(
      makeApprovedChange({
        scheduledExecution: {
          status: "cancelled",
          scheduledExecuteAt: null,
        },
      }),
    );
    const onMutated = vi.fn();

    renderIntl(
      <SqlExecLiveConsole
        change={makeApprovedChange({
          scheduledExecution: {
            status: "armed",
            scheduledExecuteAt: targetIso,
            scheduledWindowId: 901,
            scheduledWindowName: "Nightly Window",
            scheduledByUserId: 1,
            scheduledByDisplayName: "Admin User",
            expectedPlanSha256: PLAN_SHA,
          },
        })}
        latestPlan={makePlan()}
        canMutate
        isAdmin
        onChangeMutated={onMutated}
      />,
    );

    // Execute Now opens Admit modal in "now" mode
    await user.click(screen.getByTestId("sql-exec-scheduled-execute-now-button"));
    expect(screen.getByTestId("sql-exec-admit-modal")).toBeVisible();
    expect(screen.getByTestId("sql-exec-admit-mode-now")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.keyboard("{Escape}");

    // Cancel Schedule calls cancelChangeSQLExecutionSchedule(42)
    await user.click(screen.getByTestId("sql-exec-cancel-schedule-button"));
    await waitFor(() =>
      expect(cancelChangeSQLExecutionScheduleMock).toHaveBeenCalledWith(42),
    );
    expect(
      await screen.findByTestId("sql-exec-console-feedback"),
    ).toHaveTextContent("Scheduled auto-execution cancelled.");
    expect(onMutated).toHaveBeenCalled();
  });
});
