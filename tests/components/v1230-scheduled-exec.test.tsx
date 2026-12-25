import { type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getScheduledExecutionPollIntervalMs,
  resolveLocalDateTimeCandidates,
} from "@/components/changes/change-badges";
import { requiresStepUpTotpForTiers } from "@/components/changes/sql-execution/sql-exec-admit-modal";
import { AppNavigationProvider } from "@/lib/router";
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

function renderIntl(
  ui: ReactElement,
  locale: "en" | "zh-CN" = "en",
  queryClient?: QueryClient,
) {
  const qc =
    queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  const result = render(
    <QueryClientProvider client={qc}>
      <IntlProvider
        locale={locale}
        messages={locale === "zh-CN" ? zhMessages : enMessages}
      >
        <MemoryRouter>
          <AppNavigationProvider>{ui}</AppNavigationProvider>
        </MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );
  return { ...result, queryClient: qc };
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

function makeWindow(
  overrides: Partial<GovernanceWindow> = {},
): GovernanceWindow {
  const startIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const endIso = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
  return {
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
    ...overrides,
  };
}

describe("v1.23.0 Feature 3 — Scheduled Maintenance Window Auto-Execution UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filters out scope-conflicting & expired windows, surfaces window fetch errors with Retry, and blocks silent fallback when a selected window is cancelled", async () => {
    const user = userEvent.setup();
    const pastIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const validWindow = makeWindow({ id: 901, name: "Nightly Prod Maintenance" });
    const expiredWindow = makeWindow({
      id: 902,
      name: "Expired Window",
      startsAt: pastIso,
      endsAt: pastIso,
    });
    const wrongEnvWindow = makeWindow({
      id: 903,
      name: "Other Env Window",
      scopeEnvironmentId: 12,
    });
    const wrongTeamWindow = makeWindow({
      id: 904,
      name: "Other Team Window",
      teamId: 99,
    });
    const wrongResourceWindow = makeWindow({
      id: 905,
      name: "Other Resource Window",
      resourceId: 888,
    });
    const cancelledWindow = makeWindow({
      id: 901,
      name: "Nightly Prod Maintenance",
      cancelledAt: new Date().toISOString(),
    });

    // First fetch fails -> error + Retry; retry loads windows; later refresh cancels 901
    listGovernanceWindowsMock
      .mockRejectedValueOnce(new Error("windows unavailable"))
      .mockResolvedValueOnce({
        items: [
          validWindow,
          expiredWindow,
          wrongEnvWindow,
          wrongTeamWindow,
          wrongResourceWindow,
        ],
      })
      .mockResolvedValueOnce({ items: [cancelledWindow] });

    scheduleChangeSQLExecutionMock.mockResolvedValue(
      makeApprovedChange({
        scheduledExecution: {
          status: "armed",
          scheduledExecuteAt: validWindow.startsAt,
          scheduledWindowId: null,
          expectedPlanSha256: PLAN_SHA,
        },
      }),
    );

    const onChangeMutated = vi.fn();
    const { queryClient } = renderIntl(
      <SqlExecLiveConsole
        change={makeApprovedChange()}
        latestPlan={makePlan()}
        canMutate
        isAdmin
        onChangeMutated={onChangeMutated}
      />,
    );

    await user.click(screen.getByTestId("sql-exec-admit-button"));
    await user.click(screen.getByTestId("sql-exec-admit-mode-schedule"));

    // Window fetch error shown (NOT "no windows found") with Retry button!
    expect(
      await screen.findByTestId("sql-exec-schedule-windows-error"),
    ).toBeVisible();
    await user.click(screen.getByTestId("sql-exec-schedule-windows-retry"));

    const select = await screen.findByTestId(
      "sql-exec-schedule-window-select",
    );
    expect(select.textContent).toContain("Nightly Prod Maintenance");
    expect(select.textContent).not.toContain("Expired Window");
    expect(select.textContent).not.toContain("Other Env Window");
    expect(select.textContent).not.toContain("Other Team Window");
    expect(select.textContent).not.toContain("Other Resource Window");

    // Select window 901 and enter valid TOTP
    await user.selectOptions(select, "901");
    await user.type(screen.getByTestId("sql-exec-admit-totp-input"), "654321");

    // Switch to Execute Now, invalidate windows (simulating 901 cancellation while editing), switch back to Schedule
    await user.click(screen.getByTestId("sql-exec-admit-mode-now"));
    await queryClient.invalidateQueries({
      queryKey: ["governance-windows", "maintenance_window", "schedule-picker"],
    });
    await user.click(screen.getByTestId("sql-exec-admit-mode-schedule"));

    // Vanished window warning appears & Submit MUST BE BLOCKED (never silently omits scheduledWindowId!)
    expect(
      await screen.findByTestId("sql-exec-schedule-window-missing"),
    ).toBeVisible();
    await user.click(screen.getByTestId("sql-exec-admit-submit"));
    expect(await screen.findByTestId("sql-exec-admit-error")).toHaveTextContent(
      enMessages.sqlExecution.admit.validation.scheduleWindowUnavailable,
    );
    expect(scheduleChangeSQLExecutionMock).not.toHaveBeenCalled();

    // Operator explicitly switches to Custom Time -> now submission succeeds cleanly!
    await user.selectOptions(
      screen.getByTestId("sql-exec-schedule-window-select"),
      "",
    );
    await user.click(screen.getByTestId("sql-exec-admit-submit"));
    await waitFor(() =>
      expect(scheduleChangeSQLExecutionMock).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          expectedPlanSha256: PLAN_SHA,
          totpCode: "654321",
        }),
      ),
    );
    expect(
      "scheduledWindowId" in scheduleChangeSQLExecutionMock.mock.calls[0]![1],
    ).toBe(false);
  });

  it("disables Schedule mode for rollout child changes with link to rollout run, and enforces independent parent/target tier step-up checks", async () => {
    const user = userEvent.setup();

    // Pure helper verification for independent tier checks
    expect(requiresStepUpTotpForTiers("production", "staging")).toBe(true);
    expect(requiresStepUpTotpForTiers("staging", "production")).toBe(true);
    expect(requiresStepUpTotpForTiers("staging", "")).toBe(true);
    expect(requiresStepUpTotpForTiers(null, "staging")).toBe(true);
    expect(requiresStepUpTotpForTiers("staging", "staging")).toBe(false);
    expect(requiresStepUpTotpForTiers("development", "test")).toBe(false);

    // Rollout child change hides Schedule button and links to /changes/rollouts/77
    const rolloutChild = makeApprovedChange({
      rolloutRunId: 77,
      environmentTier: "production",
    });
    const stagingTargetPlan = makePlan({ targetEnvironmentTier: "staging" });

    renderIntl(
      <SqlExecLiveConsole
        change={rolloutChild}
        latestPlan={stagingTargetPlan}
        canMutate
        isAdmin
        onChangeMutated={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("sql-exec-schedule-open-button")).toBeNull();
    expect(
      screen.getByTestId("sql-exec-rollout-schedule-disabled-note"),
    ).toBeVisible();
    expect(screen.getByTestId("sql-exec-rollout-child-link")).toHaveAttribute(
      "href",
      "/changes/rollouts/77",
    );

    // Admit modal on rollout child hides Schedule tab and requires TOTP for production parent + staging target!
    await user.click(screen.getByTestId("sql-exec-admit-button"));
    expect(screen.queryByTestId("sql-exec-admit-mode-schedule")).toBeNull();
    expect(screen.getByTestId("sql-exec-admit-rollout-link")).toHaveAttribute(
      "href",
      "/changes/rollouts/77",
    );
    await user.click(screen.getByTestId("sql-exec-admit-submit"));
    expect(await screen.findByTestId("sql-exec-admit-error")).toHaveTextContent(
      enMessages.sqlExecution.admit.validation.totpRequired,
    );
    expect(admitChangeSQLExecutionMock).not.toHaveBeenCalled();
  });

  it("localizes real backend English hold sentences in zh-CN without English leaks, supports manual refresh, polls on armed/held, and starts execution fetch on dispatched", async () => {
    const user = userEvent.setup();
    const targetIso = "2026-12-26T02:30:00Z";

    // Polling interval helper checks
    const now = Date.parse("2026-12-26T02:00:00Z");
    expect(
      getScheduledExecutionPollIntervalMs(
        makeApprovedChange({
          scheduledExecution: {
            status: "armed",
            scheduledExecuteAt: "2026-12-26T02:30:00Z",
          },
        }),
        now,
      ),
    ).toBe(15_000);
    expect(
      getScheduledExecutionPollIntervalMs(
        makeApprovedChange({
          scheduledExecution: {
            status: "armed",
            scheduledExecuteAt: "2026-12-26T02:01:00Z",
          },
        }),
        now,
      ),
    ).toBe(5_000);
    expect(
      getScheduledExecutionPollIntervalMs(
        makeApprovedChange({
          scheduledExecution: {
            status: "held_freeze",
            scheduledExecuteAt: "2026-12-26T02:30:00Z",
          },
        }),
        now,
      ),
    ).toBe(5_000);
    expect(
      getScheduledExecutionPollIntervalMs(
        makeApprovedChange({
          scheduledExecution: {
            status: "dispatched",
            scheduledExecuteAt: "2026-12-26T02:00:00Z",
          },
        }),
        now,
      ),
    ).toBe(false);

    const holdCases: Array<{
      status: Extract<
        ChangeScheduleStatus,
        "held_freeze" | "held_lag" | "held_busy"
      >;
      rawServerReason: string;
      expectedZhSnippet: string;
    }> = [
      {
        status: "held_freeze",
        rawServerReason:
          "Active change freeze window blocked scheduled execution",
        expectedZhSnippet: "变更冻结窗口",
      },
      {
        status: "held_lag",
        rawServerReason:
          "Target replication lag (12000ms) exceeded threshold (5000ms)",
        expectedZhSnippet: "12000ms",
      },
      {
        status: "held_lag",
        rawServerReason:
          "Target critical lock contention (7 blocked sessions) held scheduled execution",
        expectedZhSnippet: "7 个阻塞会话",
      },
      {
        status: "held_busy",
        rawServerReason:
          "Another active or unreconciled SQL execution is running on target or cluster",
        expectedZhSnippet: "并发运行中的 SQL 执行",
      },
      {
        status: "held_freeze",
        rawServerReason: "Some unexpected raw English backend sentence",
        expectedZhSnippet: "自动派发已被安全挂起",
      },
    ];

    for (const c of holdCases) {
      const view = renderIntl(
        <SqlExecLiveConsole
          change={makeApprovedChange({
            scheduledExecution: {
              status: c.status,
              scheduledExecuteAt: targetIso,
              scheduledWindowId: 901,
              scheduledWindowName: "凌晨维护窗",
              statusReason: c.rawServerReason,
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
      const reasonText =
        screen.getByTestId("sql-exec-scheduled-reason").textContent ?? "";
      expect(reasonText).toContain(c.expectedZhSnippet);
      expect(reasonText).not.toContain("Active change freeze window");
      expect(reasonText).not.toContain("Some unexpected raw English");
      expect(getChangeSQLExecutionMock).not.toHaveBeenCalled();
      view.unmount();
    }

    // Manual Refresh in scheduled banner + transition from armed -> dispatched starts execution polling & clears local feedback
    const onMutated = vi.fn();
    getChangeSQLExecutionMock.mockResolvedValue({
      id: 9001,
      executionKey: "EXEC-009001",
      changeRequestId: 42,
      planId: 501,
      precheckId: 12,
      targetResourceId: 101,
      canonicalDbKey: "mysql://101/shop_demo",
      status: "running",
      execCredentialId: 3,
      execCredentialPolicyVersion: 1,
      engine: "mysql",
      executionMode: "mysql_inplace",
      initiatedByUserId: 1,
      attemptEpoch: 1,
      progressPercent: 10,
      rowsMatched: 0,
      rowsAffected: 0,
      currentBatch: 1,
      controlSignal: "none",
      signalSeq: 0,
      ackedSignalSeq: 0,
      startedAt: "2026-12-26T02:30:01Z",
      finishedAt: null,
      version: 1,
      createdAt: "2026-12-26T02:30:01Z",
      updatedAt: "2026-12-26T02:30:01Z",
      steps: [],
    });

    const armedChange = makeApprovedChange({
      scheduledExecution: {
        status: "armed",
        scheduledExecuteAt: targetIso,
        scheduledWindowId: 901,
        scheduledWindowName: "Nightly Window",
        scheduledByUserId: 1,
        scheduledByDisplayName: "Admin User",
        expectedPlanSha256: PLAN_SHA,
      },
    });
    const { rerender, queryClient } = renderIntl(
      <SqlExecLiveConsole
        change={armedChange}
        latestPlan={makePlan()}
        canMutate
        isAdmin
        onChangeMutated={onMutated}
      />,
    );

    expect(screen.getByTestId("sql-exec-polling-badge")).toBeVisible();
    await user.click(screen.getByTestId("sql-exec-scheduled-refresh-button"));
    expect(onMutated).toHaveBeenCalledTimes(1);

    // Transition detail to dispatched -> starts fetching execution immediately
    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <SqlExecLiveConsole
                change={makeApprovedChange({
                  scheduledExecution: {
                    status: "dispatched",
                    scheduledExecuteAt: targetIso,
                    scheduledWindowId: 901,
                    scheduledWindowName: "Nightly Window",
                  },
                })}
                latestPlan={makePlan()}
                canMutate
                isAdmin
                onChangeMutated={onMutated}
              />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(getChangeSQLExecutionMock).toHaveBeenCalledWith(
        42,
        expect.anything(),
      ),
    );
    expect(await screen.findByText(/EXEC-009001/)).toBeVisible();
  });

  it("preserves exact maintenance window UTC instant and disambiguates DST fall-back repeated hours without silent 1-hour shifts", async () => {
    const user = userEvent.setup();

    // Freeze clock to 2027-11-01 so 2027-11-07 is within the 30-day schedule horizon!
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2027-11-01T12:00:00Z"));
    try {
      const dstWindowStart = "2027-11-07T06:30:00.000Z";
      const dstWindowEnd = "2027-11-07T07:00:00.000Z";
      const dstWindow = makeWindow({
        id: 950,
        name: "DST Fall-Back Window",
        startsAt: dstWindowStart,
        endsAt: dstWindowEnd,
      });

      listGovernanceWindowsMock.mockResolvedValue({ items: [dstWindow] });
      scheduleChangeSQLExecutionMock.mockResolvedValue(
        makeApprovedChange({
          approvalExpiresAt: "2027-11-10T00:00:00.000Z",
          scheduledExecution: {
            status: "armed",
            scheduledExecuteAt: dstWindowStart,
            scheduledWindowId: 950,
            scheduledWindowName: "DST Fall-Back Window",
          },
        }),
      );

      renderIntl(
        <SqlExecLiveConsole
          change={makeApprovedChange({
            approvalExpiresAt: "2027-11-10T00:00:00.000Z",
            environmentTier: "staging",
          })}
          latestPlan={makePlan({ targetEnvironmentTier: "staging" })}
          canMutate
          isAdmin
          onChangeMutated={vi.fn()}
        />,
      );

      await user.click(screen.getByTestId("sql-exec-schedule-open-button"));
      const select = await screen.findByTestId(
        "sql-exec-schedule-window-select",
      );
      await user.selectOptions(select, "950");

      // Submit immediately without editing datetime-local -> MUST preserve exact 2027-11-07T06:30:00.000Z!
      await user.click(screen.getByTestId("sql-exec-admit-submit"));
      await waitFor(() =>
        expect(scheduleChangeSQLExecutionMock).toHaveBeenCalledWith(
          42,
          expect.objectContaining({
            scheduledExecuteAt: "2027-11-07T06:30:00.000Z",
            scheduledWindowId: 950,
          }),
        ),
      );

      // When running in America/New_York (or any TZ where 2027-11-07T01:30 is repeated),
      // verify explicit disambiguation catches both 05:30Z and 06:30Z!
      const candidates = resolveLocalDateTimeCandidates("2027-11-07T01:30");
      if (candidates.length > 1) {
        expect(candidates.map((c) => c.iso)).toEqual([
          "2027-11-07T05:30:00.000Z",
          "2027-11-07T06:30:00.000Z",
        ]);
        await user.click(screen.getByTestId("sql-exec-schedule-open-button"));
        const dtInput = await screen.findByTestId(
          "sql-exec-schedule-datetime-input",
        );
        fireEvent.change(dtInput, { target: { value: "2027-11-07T01:30" } });

        // Submitting without selecting occurrence MUST be blocked!
        await user.click(screen.getByTestId("sql-exec-admit-submit"));
        expect(
          await screen.findByTestId("sql-exec-admit-error"),
        ).toHaveTextContent(
          enMessages.sqlExecution.admit.validation.scheduleAmbiguousDstTime,
        );

        // Selecting later occurrence (06:30Z) submits exact 2027-11-07T06:30:00.000Z!
        await user.selectOptions(
          screen.getByTestId("sql-exec-schedule-dst-offset-select"),
          "2027-11-07T06:30:00.000Z",
        );
        await user.click(screen.getByTestId("sql-exec-admit-submit"));
        await waitFor(() =>
          expect(scheduleChangeSQLExecutionMock).toHaveBeenLastCalledWith(
            42,
            expect.objectContaining({
              scheduledExecuteAt: "2027-11-07T06:30:00.000Z",
            }),
          ),
        );
      }
    } finally {
      vi.restoreAllMocks();
    }
  });
});
