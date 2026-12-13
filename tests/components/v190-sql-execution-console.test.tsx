import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getChangeMock,
  approveChangeMock,
  createChangeMock,
  listChangeSqlPrechecksMock,
  getQueryTargetsMock,
  listDBExecutionCredentialsMock,
  listChangeSQLExecutionPlansMock,
  compileChangeSQLExecutionPlanMock,
  getChangeSQLExecutionMock,
  admitChangeSQLExecutionMock,
  controlChangeSQLExecutionMock,
  approveChangeSQLExecutionCutoverMock,
  reconcileChangeSQLExecutionMock,
  requestChangeSQLFlashbackPlanMock,
  rollbackChangeSQLExecutionMock,
} = vi.hoisted(() => ({
  getChangeMock: vi.fn(),
  approveChangeMock: vi.fn(),
  createChangeMock: vi.fn(),
  listChangeSqlPrechecksMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  listDBExecutionCredentialsMock: vi.fn(),
  listChangeSQLExecutionPlansMock: vi.fn(),
  compileChangeSQLExecutionPlanMock: vi.fn(),
  getChangeSQLExecutionMock: vi.fn(),
  admitChangeSQLExecutionMock: vi.fn(),
  controlChangeSQLExecutionMock: vi.fn(),
  approveChangeSQLExecutionCutoverMock: vi.fn(),
  reconcileChangeSQLExecutionMock: vi.fn(),
  requestChangeSQLFlashbackPlanMock: vi.fn(),
  rollbackChangeSQLExecutionMock: vi.fn(),
}));

vi.mock("@/services/changes", () => ({
  getChange: (...args: unknown[]) => getChangeMock(...args),
  approveChange: (...args: unknown[]) => approveChangeMock(...args),
  createChange: (...args: unknown[]) => createChangeMock(...args),
  patchChange: vi.fn(),
  submitChange: vi.fn(),
  rejectChange: vi.fn(),
  startChange: vi.fn(),
  completeChange: vi.fn(),
  cancelChange: vi.fn(),
  listChanges: vi.fn(),
  listGovernanceWindows: vi.fn(),
  getGovernanceWindow: vi.fn(),
  createGovernanceWindow: vi.fn(),
  cancelGovernanceWindow: vi.fn(),
}));

vi.mock("@/services/change-sql-prechecks", () => ({
  lintChangeSql: vi.fn(),
  attachChangeSqlPrecheck: vi.fn(),
  getChangeSqlPrecheck: vi.fn(),
  listChangeSqlPrechecks: (...args: unknown[]) =>
    listChangeSqlPrechecksMock(...args),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

vi.mock("@/services/sql-execution", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/sql-execution")
  >("@/services/sql-execution");
  return {
    ...actual,
    listDBExecutionCredentials: (...args: unknown[]) =>
      listDBExecutionCredentialsMock(...args),
    listChangeSQLExecutionPlans: (...args: unknown[]) =>
      listChangeSQLExecutionPlansMock(...args),
    compileChangeSQLExecutionPlan: (...args: unknown[]) =>
      compileChangeSQLExecutionPlanMock(...args),
    getChangeSQLExecution: (...args: unknown[]) =>
      getChangeSQLExecutionMock(...args),
    admitChangeSQLExecution: (...args: unknown[]) =>
      admitChangeSQLExecutionMock(...args),
    controlChangeSQLExecution: (...args: unknown[]) =>
      controlChangeSQLExecutionMock(...args),
    approveChangeSQLExecutionCutover: (...args: unknown[]) =>
      approveChangeSQLExecutionCutoverMock(...args),
    reconcileChangeSQLExecution: (...args: unknown[]) =>
      reconcileChangeSQLExecutionMock(...args),
    requestChangeSQLFlashbackPlan: (...args: unknown[]) =>
      requestChangeSQLFlashbackPlanMock(...args),
    rollbackChangeSQLExecution: (...args: unknown[]) =>
      rollbackChangeSQLExecutionMock(...args),
  };
});

import { ChangeDetailView } from "@/components/changes/change-detail-page";
import { ChangeFormDialog } from "@/components/changes/change-form-dialog";
import { SqlExecLiveConsole } from "@/components/changes/sql-execution/sql-exec-live-console";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import type { ChangeRequest } from "@/types/change";
import type {
  ChangeSQLExecution,
  ChangeSQLExecutionPlan,
  DBExecCredential,
} from "@/types/sql-execution";

const PLAN_SHA = "a".repeat(64);
const FLASHBACK_SHA = "b".repeat(64);

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function makeChange(overrides: Partial<ChangeRequest> = {}): ChangeRequest {
  return {
    id: 42,
    changeKey: "CHG-2026-0042",
    title: "Add orders index via gh-ost",
    description: "Online schema migration for orders",
    changeType: "database_ddl",
    executionKind: "managed_sql",
    riskLevel: "high",
    status: "draft",
    resourceId: 22,
    scopeEnvironmentId: 1,
    scopeOwnerId: 1,
    owningTeamId: 1,
    plannedStartAt: null,
    plannedEndAt: null,
    rollbackPlan: "Drop index if degraded",
    specSha256: "c".repeat(64),
    approvedSqlPrecheckId: null,
    approvedSqlExecutionPlanId: null,
    latestSqlPrecheck: {
      id: 101,
      sqlSha256: "d".repeat(64),
      engine: "mysql",
      statementCount: 1,
      findingCount: 0,
      targetResourceId: 22,
      riskLevel: "medium",
      hasCriticalFindings: false,
      liveCheckStatus: "succeeded",
      createdByUserId: 10,
      createdAt: "2026-12-13T08:00:00Z",
    },
    requesterUserId: 10,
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
    version: 1,
    createdAt: "2026-12-13T08:00:00Z",
    updatedAt: "2026-12-13T08:00:00Z",
    environmentName: "Production",
    environmentTier: "production",
    owningTeamName: "DBA Team",
    ...overrides,
  };
}

function makePlan(
  overrides: Partial<ChangeSQLExecutionPlan> = {},
): ChangeSQLExecutionPlan {
  return {
    id: 501,
    changeRequestId: 42,
    precheckId: 101,
    changeSpecSha256: "c".repeat(64),
    originalSqlSha256: "d".repeat(64),
    planSha256: PLAN_SHA,
    physicalEngine: "mysql",
    serverFlavor: "mysql",
    engineVersion: "8.0.40",
    targetResourceId: 22,
    targetEnvironmentTier: "production",
    databaseName: "orders_db",
    schemaName: "",
    execCredentialId: 12,
    execCredentialPolicyVersion: 2,
    executionMode: "mysql_ghost",
    renderedSteps: [
      {
        ordinal: 1,
        kind: "mysql_ghost",
        databaseName: "orders_db",
        tableName: "orders",
        renderedSql: "ALTER TABLE `orders_db`.`orders` ADD INDEX `idx_status` (`status`)",
      },
    ],
    bounds: {
      maxAffectedRows: 0,
      statementTimeoutSec: 30,
      batchSize: 500,
      sleepMs: 100,
      maxLagMs: 2000,
      lagCheckMode: "required",
      cutoverRequired: true,
      allowOnMaster: false,
    },
    externalAudit: {
      provider: "deltascope",
      status: "audited",
      preset: "safety",
      verdict: "review",
      summary: { statements: 1, blockers: 0, warnings: 1, notices: 0 },
      findings: [
        {
          ruleId: "DDL_ONLINE_GHOST",
          level: "warning",
          message: "Table size exceeds threshold; gh-ost online DDL recommended.",
          suggestion: "Keep cutoverRequired enabled in production.",
        },
      ],
    },
    createdByUserId: 10,
    createdAt: "2026-12-13T08:10:00Z",
    ...overrides,
  };
}

function makeExecution(
  overrides: Partial<ChangeSQLExecution> = {},
): ChangeSQLExecution {
  return {
    id: 901,
    executionKey: "EXEC-2026-0901",
    changeRequestId: 42,
    planId: 501,
    precheckId: 101,
    targetResourceId: 22,
    canonicalDbKey: "22:orders_db",
    status: "running",
    execCredentialId: 12,
    execCredentialPolicyVersion: 2,
    engine: "mysql",
    executionMode: "mysql_ghost",
    initiatedByUserId: 99,
    attemptEpoch: 1,
    progressPercent: 45,
    rowsMatched: 1000,
    rowsAffected: 450,
    currentBatch: 3,
    controlSignal: "none",
    signalSeq: 0,
    ackedSignalSeq: 0,
    throttleState: {
      batchNo: 3,
      rowsProcessed: 450,
      batchSize: 500,
      sleepMs: 100,
      maxLagMs: 2000,
      observedLagMs: 180,
      throttled: false,
    },
    recoveryCoords: {
      engine: "mysql",
      serverFlavor: "mysql",
      mysqlGtidExecuted: "3e11fa47-71ca-11e1-9e33-c80aa9429562:1-10",
      gtidScope: "session",
      gtidTruncated: false,
      binlogFormat: "ROW",
      binlogRowImage: "FULL",
    },
    startedAt: "2026-12-13T09:00:00Z",
    finishedAt: null,
    version: 1,
    createdAt: "2026-12-13T09:00:00Z",
    updatedAt: "2026-12-13T09:01:00Z",
    steps: [
      {
        id: 1,
        executionId: 901,
        stepOrdinal: 1,
        attemptNumber: 1,
        stepKind: "mysql_ghost",
        status: "running",
        rowsMatched: 1000,
        rowsAffected: 450,
        startedAt: "2026-12-13T09:00:00Z",
        finishedAt: null,
        createdAt: "2026-12-13T09:00:00Z",
        updatedAt: "2026-12-13T09:01:00Z",
      },
    ],
    ...overrides,
  };
}

const SAMPLE_CRED: DBExecCredential = {
  id: 12,
  name: "prod-orders-mysql-exec",
  resourceId: 22,
  resourceName: "prod-mysql-01",
  engine: "mysql",
  boundHost: "10.0.0.22",
  boundPort: 3306,
  allowedDatabases: ["orders_db"],
  allowedModes: ["dml_single_tx", "dml_batched", "mysql_ghost"],
  maxDmlRowsPerChange: 50000,
  keyId: "v1-primary",
  enabled: true,
  version: 1,
  policyVersion: 2,
  createdByUserId: 1,
  updatedByUserId: null,
  rotatedAt: "2026-12-13T07:00:00Z",
  createdAt: "2026-12-13T07:00:00Z",
  updatedAt: "2026-12-13T07:00:00Z",
};

function renderChangeDetail(role: "admin" | "editor" | "viewer", userId = 99) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <OperatorSessionProvider
        initialIdentity={{ role, userId }}
        initialSecurityPolicy={null}
      >
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter initialEntries={["/changes/42"]}>
            <Routes>
              <Route path="/changes/:id" element={<ChangeDetailView />} />
            </Routes>
          </MemoryRouter>
        </IntlProvider>
      </OperatorSessionProvider>
    </QueryClientProvider>,
  );
}

describe("v1.9.0 Managed SQL Execution & Rollback Console", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listChangeSqlPrechecksMock.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getQueryTargetsMock.mockResolvedValue({ items: [] });
    listDBExecutionCredentialsMock.mockResolvedValue({ items: [SAMPLE_CRED] });
    listChangeSQLExecutionPlansMock.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  });

  it("supports database_dml and executionKind selection in ChangeFormDialog without sending executionKind to POST /changes", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    createChangeMock.mockResolvedValueOnce(
      makeChange({ id: 77, changeType: "database_dml", executionKind: "manual" }),
    );

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <ChangeFormDialog
          open
          onOpenChange={vi.fn()}
          editing={null}
          environments={[]}
          teams={[]}
          resources={[]}
          onSaved={onSaved}
        />
      </IntlProvider>,
    );

    await user.type(
      screen.getByTestId("change-title-input"),
      "Backfill order status",
    );
    await user.selectOptions(
      screen.getByTestId("change-type-select"),
      "database_dml",
    );
    await user.selectOptions(
      screen.getByTestId("change-execution-kind-select"),
      "managed_sql",
    );
    expect(
      screen.getByTestId("change-managed-sql-draft-hint"),
    ).toBeInTheDocument();
    await user.type(
      screen.getByTestId("change-description-input"),
      "Update archived orders",
    );
    await user.click(screen.getByTestId("change-form-submit"));

    await waitFor(() => {
      expect(createChangeMock).toHaveBeenCalledTimes(1);
    });
    const sentPayload = createChangeMock.mock.calls[0]![0] as Record<
      string,
      unknown
    >;
    expect(sentPayload.changeType).toBe("database_dml");
    expect("executionKind" in sentPayload).toBe(false);
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ id: 77 }),
      "created",
      { executionKind: "managed_sql" },
    );
  });

  it("compiles an immutable plan with DeltaScope audit summary on /changes/:id", async () => {
    const user = userEvent.setup();
    getChangeMock.mockResolvedValue(makeChange({ status: "draft" }));
    const compiled = makePlan();
    compileChangeSQLExecutionPlanMock.mockImplementationOnce(async () => {
      listChangeSQLExecutionPlansMock.mockResolvedValue({
        items: [compiled],
        pageInfo: {
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
      return compiled;
    });

    renderChangeDetail("admin", 10);

    expect(
      await screen.findByTestId("change-sql-execution-panel"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByTestId("sql-exec-plan-credential-select"),
      ).toHaveValue("12");
    });

    await user.selectOptions(
      screen.getByTestId("sql-exec-plan-mode-select"),
      "mysql_ghost",
    );
    await user.click(screen.getByTestId("sql-exec-plan-compile-button"));

    await waitFor(() => {
      expect(compileChangeSQLExecutionPlanMock).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          execCredentialId: 12,
          databaseName: "orders_db",
          executionMode: "mysql_ghost",
          precheckId: 101,
          cutoverRequired: true,
        }),
        expect.any(Object),
      );
    });

    expect(await screen.findByTestId("sql-exec-latest-plan")).toBeVisible();
    expect(screen.getByTestId("sql-exec-plan-sha256")).toHaveTextContent(
      PLAN_SHA,
    );
    expect(screen.getByTestId("sql-exec-external-audit")).toHaveTextContent(
      "DDL_ONLINE_GHOST",
    );
    expect(screen.getByTestId("sql-exec-plan-rendered-steps")).toHaveTextContent(
      "ALTER TABLE",
    );
  });

  it("enforces managed SQL approval (expectedPrecheckId, expectedPlanSha256), plan-author SoD, IM-disabled badge, and replaces manual /start and /complete", async () => {
    const user = userEvent.setup();
    const plan = makePlan({ createdByUserId: 20 });
    listChangeSQLExecutionPlansMock.mockResolvedValue({
      items: [plan],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    // 1. Plan author cannot approve their own plan (SoD)
    getChangeMock.mockResolvedValueOnce(
      makeChange({ status: "pending_approval", requesterUserId: 10 }),
    );
    const { unmount } = renderChangeDetail("admin", 20);
    expect(
      await screen.findByTestId("change-managed-sql-im-disabled-badge"),
    ).toBeInTheDocument();
    expect(
      await screen.findByTestId("change-sod-plan-author-notice"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("change-action-approve")).toBeDisabled();
    unmount();

    // 2. Independent reviewer binds BOTH expectedPrecheckId and expectedPlanSha256
    getChangeMock.mockResolvedValue(
      makeChange({ status: "pending_approval", requesterUserId: 10 }),
    );
    approveChangeMock.mockResolvedValueOnce(
      makeChange({ status: "approved", approvedSqlExecutionPlanId: 501 }),
    );
    const view2 = renderChangeDetail("admin", 99);
    await waitFor(() => {
      expect(screen.getByTestId("change-action-approve")).toBeEnabled();
    });
    await user.click(screen.getByTestId("change-action-approve"));
    await waitFor(() => {
      expect(approveChangeMock).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          expectedPrecheckId: 101,
          expectedPlanSha256: PLAN_SHA,
        }),
      );
    });
    view2.unmount();

    // 3. Approved managed_sql replaces manual /start with governed execution controls
    getChangeMock.mockResolvedValueOnce(
      makeChange({ status: "approved", approvedSqlExecutionPlanId: 501 }),
    );
    renderChangeDetail("admin", 99);
    expect(
      await screen.findByTestId("change-managed-sql-controls-replaced"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("change-action-start")).toBeNull();
    expect(screen.queryByTestId("change-action-complete")).toBeNull();
    expect(
      await screen.findByTestId("sql-exec-admit-button"),
    ).toBeInTheDocument();
  });

  it("handles Step-Up TOTP admission with inline 401 invalid_mfa_code retry and blocks in-flight modal dismissal", async () => {
    const user = userEvent.setup();
    const plan = makePlan();
    getChangeSQLExecutionMock.mockResolvedValue(
      makeExecution({ status: "queued" }),
    );
    let resolveAdmit!: (v: ChangeSQLExecution) => void;
    admitChangeSQLExecutionMock
      .mockRejectedValueOnce(
        new ApiError(401, "invalid code", undefined, "invalid_mfa_code"),
      )
      .mockImplementationOnce(
        () =>
          new Promise<ChangeSQLExecution>((resolve) => {
            resolveAdmit = resolve;
          }),
      );

    render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecLiveConsole
            change={makeChange({ status: "approved" })}
            latestPlan={plan}
            canMutate
            isAdmin
            onChangeMutated={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByTestId("sql-exec-admit-button"));
    expect(screen.getByTestId("sql-exec-admit-modal")).toBeVisible();

    // First attempt -> 401 invalid_mfa_code renders inline, scrubs code, keeps modal open
    await user.type(screen.getByTestId("sql-exec-admit-totp-input"), "000000");
    await user.click(screen.getByTestId("sql-exec-admit-submit"));
    const alert = await screen.findByTestId("sql-exec-admit-error");
    expect(alert).toHaveAttribute("data-error-code", "invalid_mfa_code");
    expect(screen.getByTestId("sql-exec-admit-totp-input")).toHaveValue("");

    // Second attempt -> stays open while in-flight even on Escape
    await user.type(screen.getByTestId("sql-exec-admit-totp-input"), "123456");
    await user.click(screen.getByTestId("sql-exec-admit-submit"));
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("sql-exec-admit-modal")).toBeVisible();

    resolveAdmit(makeExecution({ status: "queued" }));
    await waitFor(() => {
      expect(screen.queryByTestId("sql-exec-admit-modal")).toBeNull();
    });
    expect(admitChangeSQLExecutionMock).toHaveBeenLastCalledWith(42, {
      expectedPlanSha256: PLAN_SHA,
      totpCode: "123456",
    });
  });

  it("supports live controls, rejects maxLagMs=0 when lagCheckMode=required, and hides mutation controls for viewers", async () => {
    const user = userEvent.setup();
    const plan = makePlan({
      bounds: {
        maxAffectedRows: 1000,
        statementTimeoutSec: 30,
        batchSize: 500,
        sleepMs: 100,
        maxLagMs: 2000,
        lagCheckMode: "required",
        cutoverRequired: false,
      },
    });
    getChangeSQLExecutionMock.mockResolvedValue(
      makeExecution({ status: "running" }),
    );
    controlChangeSQLExecutionMock
      .mockResolvedValueOnce(makeExecution({ status: "running" }))
      .mockResolvedValueOnce(makeExecution({ status: "paused" }))
      .mockResolvedValueOnce(makeExecution({ status: "running" }))
      .mockResolvedValueOnce(makeExecution({ status: "cancelled" }));

    const { unmount } = render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecLiveConsole
            change={makeChange({ status: "executing" })}
            latestPlan={plan}
            canMutate
            isAdmin={false}
            onChangeMutated={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("sql-exec-live-controls"),
    ).toBeInTheDocument();

    // Reject maxLagMs == 0 when lagCheckMode === "required"
    const lagInput = screen.getByTestId("sql-exec-throttle-lag-input");
    await user.clear(lagInput);
    await user.type(lagInput, "0");
    await user.click(screen.getByTestId("sql-exec-control-throttle-submit"));
    expect(screen.getByTestId("sql-exec-console-error")).toHaveTextContent(
      "maxLagMs cannot be 0",
    );
    expect(controlChangeSQLExecutionMock).not.toHaveBeenCalled();

    // Valid throttle update
    await user.clear(lagInput);
    await user.type(lagInput, "1500");
    await user.click(screen.getByTestId("sql-exec-control-throttle-submit"));
    await waitFor(() => {
      expect(controlChangeSQLExecutionMock).toHaveBeenCalledWith(42, {
        action: "throttle_update",
        batchSize: 500,
        sleepMs: 100,
        maxLagMs: 1500,
      });
    });

    // Pause -> Resume -> Cancel
    await user.click(screen.getByTestId("sql-exec-control-pause"));
    expect(
      await screen.findByTestId("sql-exec-control-resume"),
    ).toBeInTheDocument();
    await user.click(screen.getByTestId("sql-exec-control-resume"));
    await user.click(await screen.findByTestId("sql-exec-control-cancel"));
    expect(controlChangeSQLExecutionMock).toHaveBeenCalledWith(42, {
      action: "cancel",
    });
    unmount();

    // Viewer read-only hiding
    getChangeSQLExecutionMock.mockResolvedValue(
      makeExecution({ status: "awaiting_cutover" }),
    );
    render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecLiveConsole
            change={makeChange({ status: "executing" })}
            latestPlan={plan}
            canMutate={false}
            isAdmin={false}
            onChangeMutated={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(
      await screen.findByTestId("sql-exec-cutover-banner"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("sql-exec-cutover-open-button")).toBeNull();
    expect(screen.queryByTestId("sql-exec-live-controls")).toBeNull();
  });

  it("handles awaiting_cutover Step-Up TOTP gate and unknown reconciliation with orphan guidance and rolled_back outcome", async () => {
    const user = userEvent.setup();
    const plan = makePlan();
    getChangeSQLExecutionMock.mockResolvedValueOnce(
      makeExecution({ status: "awaiting_cutover", progressPercent: 100 }),
    );
    approveChangeSQLExecutionCutoverMock.mockResolvedValueOnce(
      makeExecution({
        status: "unknown",
        recoveryCoords: {
          engine: "mysql",
          orphanGuidance: {
            ghostTable: "_orders_gho",
            changelogTable: "_orders_ghc",
            oldTable: "_orders_del",
            inspectionHint:
              "Inspect SHOW TABLES LIKE '_orders_%' before reconciling.",
          },
        },
      }),
    );
    reconcileChangeSQLExecutionMock.mockResolvedValueOnce(
      makeExecution({
        status: "rolled_back",
        reconciledByUserId: 99,
        reconciliationNote:
          "Verified _orders_gho dropped and primary table untouched.",
      }),
    );

    render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecLiveConsole
            change={makeChange({ status: "executing" })}
            latestPlan={plan}
            canMutate
            isAdmin
            onChangeMutated={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("sql-exec-cutover-open-button"));
    await user.click(screen.getByTestId("sql-exec-cutover-confirm-checkbox"));
    await user.type(screen.getByTestId("sql-exec-cutover-totp-input"), "654321");
    await user.click(screen.getByTestId("sql-exec-cutover-submit"));

    await waitFor(() => {
      expect(approveChangeSQLExecutionCutoverMock).toHaveBeenCalledWith(42, {
        totpCode: "654321",
      });
    });

    // Now execution is unknown with orphan guidance
    expect(
      await screen.findByTestId("sql-exec-unknown-banner"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("sql-exec-orphan-guidance")).toHaveTextContent(
      "_orders_gho",
    );

    await user.click(screen.getByTestId("sql-exec-reconcile-open-button"));
    await user.selectOptions(
      screen.getByTestId("sql-exec-reconcile-outcome-select"),
      "rolled_back",
    );
    await user.type(
      screen.getByTestId("sql-exec-reconcile-note-input"),
      "Verified _orders_gho dropped and primary table untouched.",
    );
    await user.type(
      screen.getByTestId("sql-exec-reconcile-totp-input"),
      "111222",
    );
    await user.click(screen.getByTestId("sql-exec-reconcile-submit"));

    await waitFor(() => {
      expect(reconcileChangeSQLExecutionMock).toHaveBeenCalledWith(42, {
        finalOutcome: "rolled_back",
        note: "Verified _orders_gho dropped and primary table untouched.",
        totpCode: "111222",
      });
    });
  });

  it("supports MySQL binlogviz flashback preview -> expectedFlashbackPlanSha256 rollback, PG CAS rollback telemetry, and TiDB AS OF TIMESTAMP guidance", async () => {
    const user = userEvent.setup();

    // 1. MySQL flashback two-step rollback
    getChangeSQLExecutionMock.mockResolvedValueOnce(
      makeExecution({
        status: "succeeded",
        engine: "mysql",
        executionMode: "dml_batched",
      }),
    );
    requestChangeSQLFlashbackPlanMock.mockResolvedValueOnce({
      executionId: 901,
      executionKey: "EXEC-2026-0901",
      status: "ready",
      flashbackPlan: {
        planVersion: 2,
        planSha256: FLASHBACK_SHA,
        artifactSha256: "e".repeat(64),
        transactions: 2,
        estimatedRows: 120,
        tables: [{ table: "orders_db.orders", insert: 0, update: 120, delete: 0 }],
        dmlCounts: { insert: 0, update: 120, delete: 0 },
        conflictMode: "guard",
        conflictCount: 0,
        guardedStatements: 120,
        wouldRefuse: false,
        warnings: [],
        sourceType: "binlog_server",
      },
    });
    rollbackChangeSQLExecutionMock.mockResolvedValueOnce({
      execution: makeExecution({ status: "queued", engine: "mysql" }),
      rollback: {
        restoredRows: 0,
        skippedDriftedRows: 0,
        failedRows: 0,
        rollbackTable: "orders_db.orders",
        flashbackPlanSha256: FLASHBACK_SHA,
        rolledBackAtUtc: "2026-12-13T10:00:00Z",
      },
    });

    const mysqlView = render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecLiveConsole
            change={makeChange({ status: "completed" })}
            latestPlan={makePlan({ executionMode: "dml_batched" })}
            canMutate
            isAdmin
            onChangeMutated={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(
      await screen.findByTestId("sql-exec-flashback-preview-button"),
    );
    expect(
      await screen.findByTestId("sql-exec-flashback-plan-sha"),
    ).toHaveTextContent(FLASHBACK_SHA);

    await user.click(screen.getByTestId("sql-exec-flashback-apply-button"));
    await user.type(
      screen.getByTestId("sql-exec-rollback-reason-input"),
      "Revert batch update after checkout anomaly",
    );
    await user.type(screen.getByTestId("sql-exec-rollback-totp-input"), "222333");
    await user.click(screen.getByTestId("sql-exec-rollback-submit"));

    await waitFor(() => {
      expect(rollbackChangeSQLExecutionMock).toHaveBeenCalledWith(42, {
        reason: "Revert batch update after checkout anomaly",
        totpCode: "222333",
        expectedFlashbackPlanSha256: FLASHBACK_SHA,
      });
    });
    mysqlView.unmount();

    // 2. PostgreSQL local CAS rollback telemetry
    getChangeSQLExecutionMock.mockResolvedValueOnce(
      makeExecution({
        status: "succeeded",
        engine: "postgresql",
        executionMode: "dml_batched",
        recoveryCoords: {
          engine: "postgresql",
          pgWalLsn: "0/16B3748",
          pgRollbackSchema: "_controlhub_rollback",
          pgRollbackTable: "rb_exec_901",
          pgRollbackExpiresAt: "2026-12-14T10:00:00Z",
        },
      }),
    );
    rollbackChangeSQLExecutionMock.mockResolvedValueOnce({
      execution: makeExecution({
        status: "rolled_back",
        engine: "postgresql",
        executionMode: "dml_batched",
      }),
      rollback: {
        restoredRows: 42,
        skippedDriftedRows: 3,
        failedRows: 0,
        rollbackTable: "_controlhub_rollback.rb_exec_901",
        rolledBackAtUtc: "2026-12-13T10:05:00Z",
      },
    });

    const pgView = render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecLiveConsole
            change={makeChange({ status: "completed" })}
            latestPlan={makePlan({
              physicalEngine: "postgresql",
              executionMode: "dml_batched",
            })}
            canMutate
            isAdmin
            onChangeMutated={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("sql-exec-pg-rollback-button"));
    await user.type(
      screen.getByTestId("sql-exec-rollback-reason-input"),
      "Restore PG rows via CAS",
    );
    await user.type(screen.getByTestId("sql-exec-rollback-totp-input"), "333444");
    await user.click(screen.getByTestId("sql-exec-rollback-submit"));

    expect(
      await screen.findByTestId("sql-exec-rollback-restored"),
    ).toHaveTextContent("42");
    expect(screen.getByTestId("sql-exec-rollback-skipped")).toHaveTextContent(
      "3",
    );
    pgView.unmount();

    // 3. TiDB AS OF TIMESTAMP guidance
    getChangeSQLExecutionMock.mockResolvedValueOnce(
      makeExecution({
        status: "succeeded",
        engine: "tidb",
        executionMode: "dml_single_tx",
        recoveryCoords: {
          engine: "tidb",
          tidbStartTso: "454000123456",
          tidbGcLifeTime: "24h",
          tidbRecoveryHint:
            "SELECT * FROM orders AS OF TIMESTAMP '2026-12-13 09:00:00';",
        },
      }),
    );

    render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecLiveConsole
            change={makeChange({ status: "completed" })}
            latestPlan={makePlan({
              physicalEngine: "tidb",
              executionMode: "dml_single_tx",
            })}
            canMutate
            isAdmin
            onChangeMutated={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByTestId("sql-exec-tidb-recovery-card"),
    ).toHaveTextContent("454000123456");
    expect(screen.getByTestId("sql-exec-tidb-recovery-card")).toHaveTextContent(
      "24h",
    );
  });
});
