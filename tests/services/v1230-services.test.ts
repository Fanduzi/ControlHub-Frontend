import { beforeEach, describe, expect, it, vi } from "vitest";

const { apiClientMock } = vi.hoisted(() => ({
  apiClientMock: vi.fn(),
}));

vi.mock("@/services/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api-client")>();
  return {
    ...actual,
    apiClient: (...args: unknown[]) => apiClientMock(...args),
  };
});

import {
  approvalWorkflowQueryKeys,
  createApprovalWorkflow,
  deleteApprovalWorkflow,
  listApprovalWorkflows,
  updateApprovalWorkflow,
} from "@/services/approval-workflows";
import {
  changePreflightQueryKeys,
  getChangePreflight,
  getRolloutStagePreflight,
  listChangePreflightHistory,
  runAndSaveChangePreflight,
} from "@/services/change-preflight";
import { approveChange, rejectChange } from "@/services/changes";
import { approveDataExport, rejectDataExport } from "@/services/data-exports";
import {
  approveQueryAccessRequest,
  listQueryAccessRequests,
  rejectQueryAccessRequest,
} from "@/services/query-access-requests";
import {
  cancelChangeSQLExecutionSchedule,
  scheduleChangeSQLExecution,
} from "@/services/sql-execution";

describe("v1.23.0 Service Clients — Pre-Flight, Approval Workflows & Scheduled Execution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiClientMock.mockResolvedValue({});
  });

  it("calls Pre-Flight endpoints with AbortSignal and revision-aware query key factories", async () => {
    const controller = new AbortController();

    await getChangePreflight(42, { signal: controller.signal });
    expect(apiClientMock).toHaveBeenLastCalledWith("/changes/42/preflight", {
      signal: controller.signal,
    });

    await runAndSaveChangePreflight(42, { signal: controller.signal });
    expect(apiClientMock).toHaveBeenLastCalledWith("/changes/42/preflight", {
      method: "POST",
      body: "{}",
      signal: controller.signal,
    });

    await listChangePreflightHistory(
      42,
      { limit: 25 }, // capped to 20
      { signal: controller.signal },
    );
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/changes/42/preflight/history?limit=20",
      { signal: controller.signal },
    );

    await getRolloutStagePreflight(7, 2, { signal: controller.signal });
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/sql-rollouts/7/stages/2/preflight",
      { signal: controller.signal },
    );

    expect(changePreflightQueryKeys.forChange(42)).toEqual([
      "change-preflight",
      "change",
      42,
    ]);
    expect(
      changePreflightQueryKeys.latest(42, {
        specSha256: "abc",
        precheckId: 21,
        planId: 7,
        planSha256: "def",
      }),
    ).toEqual([
      "change-preflight",
      "change",
      42,
      "latest",
      "abc",
      21,
      7,
      "def",
    ]);
    expect(changePreflightQueryKeys.history(42, 10)).toEqual([
      "change-preflight",
      "change",
      42,
      "history",
      10,
    ]);
    expect(changePreflightQueryKeys.rolloutStage(7, 2, "digest1")).toEqual([
      "change-preflight",
      "rollout-stage",
      7,
      2,
      "digest1",
    ]);
  });

  it("calls Approval Workflow CRUD endpoints with canonical stage label (never stageLabel) and empty stages for auto-approve", async () => {
    const controller = new AbortController();

    await listApprovalWorkflows(
      { ticketKind: "change_request" },
      { signal: controller.signal },
    );
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/admin/approval-workflows?ticketKind=change_request",
      { signal: controller.signal },
    );

    await createApprovalWorkflow({
      name: "  Prod DDL Review  ",
      description: "  2-stage  ",
      ticketKind: "change_request",
      enabled: true,
      priority: 10,
      environmentTier: "production",
      minRiskLevel: "medium",
      requireCriticalSql: false,
      changeType: "database_ddl",
      autoApprove: false,
      stages: [
        {
          stageOrder: 99, // re-indexed to 1
          label: "  Lead Review ",
          approverKind: "team_lead",
          approverTeamId: 5,
          allowAdminFallback: true,
          requireDistinctApprover: true,
        },
        {
          stageOrder: 100, // re-indexed to 2
          label: "DBA Admin",
          approverKind: "admin",
          approverTeamId: 5, // cleared for admin
          allowAdminFallback: false, // normalized true for admin
          requireDistinctApprover: true,
        },
      ],
    });
    const [createPath, createOpts] = apiClientMock.mock.lastCall!;
    expect(createPath).toBe("/admin/approval-workflows");
    expect(createOpts.method).toBe("POST");
    const parsedCreate = JSON.parse(createOpts.body);
    expect(parsedCreate).toEqual({
      name: "Prod DDL Review",
      description: "2-stage",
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
          label: "Lead Review",
          approverKind: "team_lead",
          approverTeamId: 5,
          allowAdminFallback: true,
          requireDistinctApprover: true,
        },
        {
          stageOrder: 2,
          label: "DBA Admin",
          approverKind: "admin",
          approverTeamId: null,
          allowAdminFallback: true,
          requireDistinctApprover: true,
        },
      ],
    });
    expect("stageLabel" in parsedCreate.stages[0]).toBe(false);
    expect("stageLabel" in parsedCreate.stages[1]).toBe(false);

    // Auto-approve policies MUST always serialize stages: []
    await createApprovalWorkflow({
      name: "Dev Auto Approve",
      ticketKind: "change_request",
      enabled: true,
      priority: 5,
      environmentTier: "development",
      minRiskLevel: null,
      autoApprove: true,
      stages: [
        {
          stageOrder: 1,
          label: "Should Be Stripped",
          approverKind: "admin",
          allowAdminFallback: true,
          requireDistinctApprover: true,
        },
      ],
    });
    expect(JSON.parse(apiClientMock.mock.lastCall![1].body)).toMatchObject({
      name: "Dev Auto Approve",
      environmentTier: "development",
      minRiskLevel: null,
      autoApprove: true,
      stages: [],
    });

    await updateApprovalWorkflow(11, {
      name: "Updated Policy",
      ticketKind: "data_export",
      enabled: true,
      priority: 20,
      requirePii: true,
      expectedVersion: 3,
      stages: [
        {
          stageOrder: 1,
          label: "Admin Review",
          approverKind: "admin",
          allowAdminFallback: true,
          requireDistinctApprover: true,
        },
      ],
    });
    const [updatePath, updateOpts] = apiClientMock.mock.lastCall!;
    expect(updatePath).toBe("/admin/approval-workflows/11");
    expect(updateOpts.method).toBe("PUT");
    const parsedUpdate = JSON.parse(updateOpts.body);
    expect(parsedUpdate).toMatchObject({
      name: "Updated Policy",
      ticketKind: "data_export",
      requirePii: true,
      expectedVersion: 3,
      stages: [expect.objectContaining({ stageOrder: 1, label: "Admin Review" })],
    });
    expect("stageLabel" in parsedUpdate.stages[0]).toBe(false);

    await deleteApprovalWorkflow(11, { signal: controller.signal });
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/admin/approval-workflows/11",
      {
        method: "DELETE",
        signal: controller.signal,
      },
    );

    expect(approvalWorkflowQueryKeys.list("data_export")).toEqual([
      "approval-workflows",
      "list",
      "data_export",
    ]);
  });

  it("calls Scheduled Execution endpoints and forwards expectedStageOrder + expectedWorkflowRound across all 6 decisions", async () => {
    const controller = new AbortController();
    const sha = "A".repeat(64);

    await scheduleChangeSQLExecution(
      42,
      {
        scheduledExecuteAt: "2026-12-26T02:00:00.000Z",
        scheduledWindowId: 901,
        expectedPlanSha256: sha,
        totpCode: "123456",
      },
      { signal: controller.signal },
    );
    const [schedPath, schedOpts] = apiClientMock.mock.lastCall!;
    expect(schedPath).toBe("/changes/42/execution/schedule");
    expect(schedOpts.method).toBe("POST");
    expect(schedOpts.signal).toBe(controller.signal);
    expect(JSON.parse(schedOpts.body)).toEqual({
      scheduledExecuteAt: "2026-12-26T02:00:00.000Z",
      scheduledWindowId: 901,
      expectedPlanSha256: sha.toLowerCase(),
      totpCode: "123456",
    });

    await cancelChangeSQLExecutionSchedule(42, { signal: controller.signal });
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/changes/42/execution/schedule/cancel",
      {
        method: "POST",
        body: "{}",
        signal: controller.signal,
      },
    );

    await approveChange(42, { expectedStageOrder: 1, expectedWorkflowRound: 2 });
    expect(JSON.parse(apiClientMock.mock.lastCall![1].body)).toEqual({
      expectedStageOrder: 1,
      expectedWorkflowRound: 2,
    });

    await rejectChange(42, {
      reason: "Needs index",
      expectedStageOrder: 2,
      expectedWorkflowRound: 2,
    });
    expect(JSON.parse(apiClientMock.mock.lastCall![1].body)).toEqual({
      reason: "Needs index",
      expectedStageOrder: 2,
      expectedWorkflowRound: 2,
    });

    await approveDataExport(88, {
      expectedSpecSha256: "b".repeat(64),
      expectedStageOrder: 1,
      expectedWorkflowRound: 3,
    });
    expect(JSON.parse(apiClientMock.mock.lastCall![1].body)).toEqual({
      expectedSpecSha256: "b".repeat(64),
      expectedStageOrder: 1,
      expectedWorkflowRound: 3,
    });

    await rejectDataExport(88, {
      note: "No PII",
      expectedStageOrder: 2,
      expectedWorkflowRound: 3,
    });
    expect(JSON.parse(apiClientMock.mock.lastCall![1].body)).toEqual({
      note: "No PII",
      expectedStageOrder: 2,
      expectedWorkflowRound: 3,
    });

    await listQueryAccessRequests({ scope: "approvable" });
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/query-access-requests?scope=approvable",
      undefined,
    );

    await approveQueryAccessRequest(701, {
      approvedDurationMinutes: 60,
      expectedStageOrder: 1,
      expectedWorkflowRound: 4,
    });
    expect(JSON.parse(apiClientMock.mock.lastCall![1].body)).toEqual({
      approvedDurationMinutes: 60,
      expectedStageOrder: 1,
      expectedWorkflowRound: 4,
    });

    await rejectQueryAccessRequest(701, {
      decisionNote: "Too broad",
      expectedStageOrder: 2,
      expectedWorkflowRound: 4,
    });
    expect(JSON.parse(apiClientMock.mock.lastCall![1].body)).toEqual({
      decisionNote: "Too broad",
      expectedStageOrder: 2,
      expectedWorkflowRound: 4,
    });
  });
});
