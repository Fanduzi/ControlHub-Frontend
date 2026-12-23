import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  lintChangeSqlMock,
  listChangeSqlPrechecksMock,
  attachChangeSqlPrecheckMock,
  getQueryTargetsMock,
  getChangeMock,
  approveChangeMock,
} = vi.hoisted(() => ({
  lintChangeSqlMock: vi.fn(),
  listChangeSqlPrechecksMock: vi.fn(),
  attachChangeSqlPrecheckMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  getChangeMock: vi.fn(),
  approveChangeMock: vi.fn(),
}));

vi.mock("@/services/change-sql-prechecks", () => ({
  lintChangeSql: (...args: unknown[]) => lintChangeSqlMock(...args),
  listChangeSqlPrechecks: (...args: unknown[]) =>
    listChangeSqlPrechecksMock(...args),
  attachChangeSqlPrecheck: (...args: unknown[]) =>
    attachChangeSqlPrecheckMock(...args),
  getChangeSqlPrecheck: vi.fn(),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

vi.mock("@/services/changes", () => ({
  getChange: (...args: unknown[]) => getChangeMock(...args),
  approveChange: (...args: unknown[]) => approveChangeMock(...args),
  submitChange: vi.fn(),
  rejectChange: vi.fn(),
  startChange: vi.fn(),
  completeChange: vi.fn(),
  cancelChange: vi.fn(),
  listChanges: vi.fn(),
  createChange: vi.fn(),
  patchChange: vi.fn(),
  listGovernanceWindows: vi.fn(),
  getGovernanceWindow: vi.fn(),
  createGovernanceWindow: vi.fn(),
  cancelGovernanceWindow: vi.fn(),
}));

import { ChangeApproveControls } from "@/components/changes/change-approve-controls";
import { ChangeDetailView } from "@/components/changes/change-detail-page";
import { ChangeSqlPrecheckPanel } from "@/components/changes/change-sql-precheck-panel";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import type { ChangeRequest } from "@/types/change";
import type { ChangeSQLPrecheck } from "@/types/change-sql-precheck";

function makeChange(overrides: Partial<ChangeRequest> = {}): ChangeRequest {
  return {
    id: 42,
    changeKey: "CHG-2026-0042",
    title: "Add orders status index",
    description: "Online schema migration for orders table",
    changeType: "database_ddl",
    riskLevel: "high",
    status: "draft",
    resourceId: null,
    scopeEnvironmentId: 1,
    scopeOwnerId: 1,
    owningTeamId: 1,
    plannedStartAt: null,
    plannedEndAt: null,
    rollbackPlan: "Drop added index",
    specSha256: "a".repeat(64),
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
    createdAt: "2026-12-12T00:00:00Z",
    updatedAt: "2026-12-12T00:00:00Z",
    environmentName: "Production",
    environmentTier: "production",
    owningTeamName: "Core Platform",
    ...overrides,
  };
}

function makePrecheck(
  overrides: Partial<ChangeSQLPrecheck> = {},
): ChangeSQLPrecheck {
  return {
    id: 101,
    changeRequestId: 42,
    changeSpecSha256: "a".repeat(64),
    engine: "mysql",
    targetResourceId: 7,
    targetEnvironmentTier: "staging",
    databaseName: "orders_db",
    schemaName: "",
    sqlText: "DELETE FROM orders;",
    sqlSha256: "f".repeat(64),
    statementCount: 1,
    riskLevel: "critical",
    hasCriticalFindings: true,
    findingsTruncated: false,
    findings: [
      {
        ruleCode: "DML_MISSING_WHERE",
        severity: "critical",
        category: "destructive",
        statementIndex: 1,
        message: "DELETE statement lacks a WHERE clause.",
        suggestion: "Add an indexed WHERE filter before running.",
      },
    ],
    liveCheckStatus: "succeeded",
    impact: {
      targetResourceId: 7,
      targetEngine: "mysql",
      targetEnvironmentTier: "staging",
      databaseName: "orders_db",
      tables: [
        {
          tableName: "orders",
          exists: true,
          engine: "InnoDB",
          estimatedRows: 250000,
          dataBytes: 41943040,
          indexBytes: 8388608,
          indexCount: 3,
        },
      ],
      explains: [
        {
          statementIndex: 1,
          kind: "delete",
          status: "skipped_unfiltered_dml",
          fullTableScan: true,
          truncated: false,
        },
      ],
    },
    createdByUserId: 10,
    createdAt: "2026-12-12T01:00:00Z",
    ...overrides,
  };
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

describe("ChangeSqlPrecheckPanel, ChangeApproveControls & /changes/:id", () => {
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
    getQueryTargetsMock.mockResolvedValue({
      items: [
        {
          resourceId: 7,
          resourceName: "staging-mysql",
          displayName: "Staging MySQL",
          readiness: "ready",
          capability: { queryKind: "sql", editorMode: "sql" },
          connectionContext: {
            engine: "mysql",
            environment: "staging",
            host: "db-stg",
          },
          availableActions: { run: true, explain: true, export: true },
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
    });
  });

  it("runs Lint Preview and Attach Immutable Precheck with Tier A/B impact display", async () => {
    const user = userEvent.setup();
    lintChangeSqlMock.mockResolvedValue({
      engine: "mysql",
      sqlSha256: "e".repeat(64),
      statementCount: 1,
      riskLevel: "critical",
      hasCriticalFindings: true,
      findingsTruncated: false,
      findings: [
        {
          ruleCode: "DML_MISSING_WHERE",
          severity: "critical",
          category: "destructive",
          statementIndex: 1,
          message: "DELETE lacks WHERE clause",
        },
      ],
    });
    const attached = makePrecheck();
    attachChangeSqlPrecheckMock.mockResolvedValue(attached);

    const onAttached = vi.fn();
    render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            key={42}
            change={makeChange({ resourceId: 7 })}
            canMutate
            onPrecheckAttached={onAttached}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Target picker defaults to locked change.resourceId
    expect(screen.getByTestId("sql-precheck-target-select")).toHaveValue("7");

    await user.type(
      screen.getByTestId("sql-precheck-sql-input"),
      "DELETE FROM orders;",
    );
    await user.click(screen.getByTestId("sql-precheck-lint-button"));

    await waitFor(() => {
      expect(screen.getByTestId("sql-precheck-preview-result")).toBeInTheDocument();
    });
    expect(screen.getByTestId("sql-precheck-findings")).toHaveTextContent(
      "DML_MISSING_WHERE",
    );

    listChangeSqlPrechecksMock.mockResolvedValue({
      items: [attached],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    await user.click(screen.getByTestId("sql-precheck-attach-button"));
    await waitFor(() => {
      expect(attachChangeSqlPrecheckMock).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          engine: "mysql",
          sql: "DELETE FROM orders;",
          targetResourceId: 7,
        }),
        expect.any(Object),
      );
    });
    expect(onAttached).toHaveBeenCalledWith(attached);
    expect(await screen.findByTestId("sql-precheck-impact")).toHaveTextContent(
      "250,000",
    );
  });

  it("locks SQL editing in pending_approval to latest attached SQL and keeps viewer read-only", async () => {
    const precheck = makePrecheck({ id: 55, sqlText: "UPDATE orders SET s=1 WHERE id=1;" });
    listChangeSqlPrechecksMock.mockResolvedValue({
      items: [precheck],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    const change = makeChange({
      status: "pending_approval",
      latestSqlPrecheck: {
        id: 55,
        engine: "mysql",
        sqlSha256: precheck.sqlSha256,
        statementCount: 1,
        riskLevel: "critical",
        hasCriticalFindings: true,
        findingCount: 1,
        liveCheckStatus: "succeeded",
        targetResourceId: 7,
        createdByUserId: 10,
        createdAt: precheck.createdAt,
      },
    });

    const { rerender } = render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel key={change.id} change={change} canMutate />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // On pending_approval, the live re-run editor starts collapsed behind a toggle.
    expect(screen.queryByTestId("sql-precheck-sql-input")).toBeNull();
    const user = userEvent.setup();
    await user.click(await screen.findByTestId("sql-precheck-rerun-toggle"));

    await waitFor(() => {
      expect(screen.getByTestId("sql-precheck-sql-input")).toHaveValue(
        "UPDATE orders SET s=1 WHERE id=1;",
      );
    });
    expect(screen.getByTestId("sql-precheck-sql-input")).toHaveAttribute(
      "readonly",
    );
    expect(screen.getByTestId("sql-precheck-pending-notice")).toBeInTheDocument();

    // Viewer sees strictly read-only panel
    rerender(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            key={change.id}
            change={change}
            canMutate={false}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("sql-precheck-viewer-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("sql-precheck-lint-button")).toBeNull();
    expect(screen.queryByTestId("sql-precheck-attach-button")).toBeNull();
  });

  it("enforces critical SQL admin acknowledgement gate and Separation-of-Duties notices", async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn();
    const criticalChange = makeChange({
      status: "pending_approval",
      requesterUserId: 10,
      latestSqlPrecheck: {
        id: 77,
        engine: "mysql",
        sqlSha256: "f".repeat(64),
        statementCount: 1,
        riskLevel: "critical",
        hasCriticalFindings: true,
        findingCount: 1,
        liveCheckStatus: "not_requested",
        targetResourceId: null,
        createdByUserId: 15,
        createdAt: "2026-12-12T01:00:00Z",
      },
    });

    // Non-admin reviewer sees Admin-required alert + read-only waiting notice, and Approve/Reject buttons are hidden
    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <ChangeApproveControls
          change={criticalChange}
          isAdmin={false}
          currentUserId={20}
          busyAction={null}
          onApprove={onApprove}
          onReject={vi.fn()}
        />
      </IntlProvider>,
    );
    expect(
      screen.getByTestId("change-critical-sql-admin-required"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("change-approval-readonly-notice"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    expect(screen.queryByTestId("change-action-reject")).toBeNull();

    // Admin who authored the precheck sees Separation-of-Duties notice and Approve/Reject buttons are hidden
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <ChangeApproveControls
          change={criticalChange}
          isAdmin
          currentUserId={15}
          busyAction={null}
          onApprove={onApprove}
          onReject={vi.fn()}
        />
      </IntlProvider>,
    );
    expect(
      screen.getByTestId("change-sod-precheck-author-notice"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("change-approval-readonly-notice"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("change-action-approve")).toBeNull();
    expect(screen.queryByTestId("change-action-reject")).toBeNull();

    // Different Admin must tick the critical SQL acknowledgement checkbox before approving
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <ChangeApproveControls
          change={criticalChange}
          isAdmin
          currentUserId={99}
          busyAction={null}
          onApprove={onApprove}
          onReject={vi.fn()}
        />
      </IntlProvider>,
    );
    const approveBtn = screen.getByTestId("change-action-approve");
    expect(approveBtn).toBeDisabled();

    await user.click(screen.getByTestId("change-critical-sql-ack-checkbox"));
    expect(approveBtn).toBeEnabled();
    await user.click(approveBtn);
    expect(onApprove).toHaveBeenCalledWith({
      approvalTtlHours: 24,
      acknowledgeCriticalSql: true,
      criticalPrecheckId: 77,
    });
  });

  it("guards against stale in-flight lint responses when switching records quickly", async () => {
    const user = userEvent.setup();
    const resolverBox: { resolve: ((val: unknown) => void) | null } = {
      resolve: null,
    };
    lintChangeSqlMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolverBox.resolve = resolve;
        }),
    );

    const qc = createQueryClient();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            key={1}
            change={makeChange({ id: 1 })}
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.type(screen.getByTestId("sql-precheck-sql-input"), "DROP TABLE a;");
    await user.click(screen.getByTestId("sql-precheck-lint-button"));

    // Switch immediately to change #2 while change #1 lint is still in flight
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            key={2}
            change={makeChange({ id: 2 })}
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // Resolve stale lint from change #1 — must NEVER render inside change #2
    resolverBox.resolve?.({
      engine: "mysql",
      sqlSha256: "d".repeat(64),
      statementCount: 1,
      riskLevel: "critical",
      hasCriticalFindings: true,
      findingsTruncated: false,
      findings: [],
    });

    await waitFor(() => {
      expect(screen.queryByTestId("sql-precheck-preview-result")).toBeNull();
    });
  });

  it("renders dedicated /changes/:id page with zh-CN bilingual parity", async () => {
    getChangeMock.mockResolvedValue(makeChange({ id: 42 }));
    render(
      <QueryClientProvider client={createQueryClient()}>
        <OperatorSessionProvider
          initialIdentity={{ role: "admin", userId: 99 }}
          initialSecurityPolicy={null}
        >
          <IntlProvider locale="zh-CN" messages={zhMessages}>
            <MemoryRouter initialEntries={["/changes/42"]}>
              <Routes>
                <Route path="/changes/:id" element={<ChangeDetailView />} />
              </Routes>
            </MemoryRouter>
          </IntlProvider>
        </OperatorSessionProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("change-detail-page")).toBeInTheDocument();
    expect(screen.getByTestId("change-back-link")).toHaveTextContent(
      "返回变更列表",
    );
    expect(screen.getByTestId("change-sql-precheck-panel")).toHaveTextContent(
      "SQL 变更静态检查与只读影响预检",
    );
  });

  it("invalidates stale lint preview on SQL edit, clears hidden database/schema when switching to static-only, and hides cancel on executing changes", async () => {
    const user = userEvent.setup();
    lintChangeSqlMock.mockResolvedValueOnce({
      engine: "mysql",
      sqlSha256: "e".repeat(64),
      statementCount: 1,
      riskLevel: "high",
      hasCriticalFindings: false,
      findingsTruncated: false,
      findings: [],
    });
    attachChangeSqlPrecheckMock.mockResolvedValueOnce(
      makePrecheck({ id: 205, targetResourceId: null, databaseName: "", schemaName: "" }),
    );

    render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            key={42}
            change={makeChange({ resourceId: 7 })}
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.type(screen.getByTestId("sql-precheck-database-input"), "orders_db");
    await user.type(screen.getByTestId("sql-precheck-sql-input"), "SELECT 1;");
    await user.click(screen.getByTestId("sql-precheck-lint-button"));
    expect(await screen.findByTestId("sql-precheck-preview-result")).toBeInTheDocument();

    // Editing SQL immediately invalidates the stale preview
    await user.type(screen.getByTestId("sql-precheck-sql-input"), " -- edited");
    expect(screen.queryByTestId("sql-precheck-preview-result")).toBeNull();

    // Switching back to static-only clears database/schema and omits them from attach payload
    await user.selectOptions(screen.getByTestId("sql-precheck-target-select"), "");
    await user.click(screen.getByTestId("sql-precheck-attach-button"));
    await waitFor(() => {
      expect(attachChangeSqlPrecheckMock).toHaveBeenCalledWith(
        42,
        {
          engine: "mysql",
          sql: "SELECT 1; -- edited",
        },
        expect.any(Object),
      );
    });

    // Executing change hides cancel button on ChangeDetailView
    getChangeMock.mockResolvedValueOnce(makeChange({ id: 43, status: "executing" }));
    render(
      <QueryClientProvider client={createQueryClient()}>
        <OperatorSessionProvider
          initialIdentity={{ role: "admin", userId: 99 }}
          initialSecurityPolicy={null}
        >
          <IntlProvider locale="en" messages={enMessages}>
            <MemoryRouter initialEntries={["/changes/43"]}>
              <Routes>
                <Route path="/changes/:id" element={<ChangeDetailView key="43" />} />
              </Routes>
            </MemoryRouter>
          </IntlProvider>
        </OperatorSessionProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("change-action-complete")).toBeInTheDocument();
    expect(screen.queryByTestId("change-action-cancel")).toBeNull();
  });

  it("drops stale in-flight lint preview on edit, requires positive latestSummary in pending_approval, and resets historyPage when latest precheck ID advances", async () => {
    const user = userEvent.setup();
    let resolveInflightLint!: (value: unknown) => void;
    lintChangeSqlMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInflightLint = resolve;
        }),
    );

    const queryClient = createQueryClient();
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel change={makeChange({ status: "draft" })} canMutate />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.type(screen.getByTestId("sql-precheck-sql-input"), "SELECT 1;");
    await user.click(screen.getByTestId("sql-precheck-lint-button"));
    // Edit SQL while lint preview is still in flight -> invalidates lintGenRef
    await user.type(screen.getByTestId("sql-precheck-sql-input"), " -- changed");
    resolveInflightLint({
      engine: "mysql",
      sqlSha256: "e".repeat(64),
      statementCount: 1,
      riskLevel: "critical",
      hasCriticalFindings: true,
      findingsTruncated: false,
      findings: [],
    });
    await waitFor(() => {
      expect(screen.queryByTestId("sql-precheck-preview-result")).toBeNull();
    });

    // pending_approval with missing latestSqlPrecheck summary MUST fail closed even if history returns items
    const p21 = makePrecheck({ id: 21, sqlSha256: "1".repeat(64) });
    const p22 = makePrecheck({ id: 22, sqlSha256: "2".repeat(64) });
    listChangeSqlPrechecksMock.mockResolvedValue({
      items: [p21],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 25,
        totalPages: 2,
        hasNextPage: true,
        hasPreviousPage: false,
      },
    });
    await queryClient.invalidateQueries({ queryKey: ["change-sql-prechecks", 42] });

    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            change={makeChange({ status: "pending_approval", latestSqlPrecheck: null })}
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("sql-precheck-rerun-toggle"));
    await waitFor(() => {
      expect(screen.getByTestId("sql-precheck-attach-button")).toBeDisabled();
    });

    // Navigate to history page 2 while latest precheck is #21, then advance latestSqlPrecheck.id -> 22
    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            change={makeChange({
              status: "pending_approval",
              latestSqlPrecheck: {
                id: 21,
                engine: "mysql",
                sqlSha256: "1".repeat(64),
                statementCount: 1,
                riskLevel: "low",
                hasCriticalFindings: false,
                findingCount: 0,
                liveCheckStatus: "not_requested",
                targetResourceId: null,
                createdByUserId: 10,
                createdAt: "2026-12-12T08:00:00Z",
              },
            })}
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByTestId("sql-precheck-history-next"));
    listChangeSqlPrechecksMock.mockResolvedValue({
      items: [p22],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 26,
        totalPages: 2,
        hasNextPage: true,
        hasPreviousPage: false,
      },
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            change={makeChange({
              status: "pending_approval",
              latestSqlPrecheck: {
                id: 22,
                engine: "mysql",
                sqlSha256: "2".repeat(64),
                statementCount: 1,
                riskLevel: "high",
                hasCriticalFindings: false,
                findingCount: 0,
                liveCheckStatus: "not_requested",
                targetResourceId: null,
                createdByUserId: 10,
                createdAt: "2026-12-12T08:05:00Z",
              },
            })}
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(listChangeSqlPrechecksMock).toHaveBeenLastCalledWith(
        42,
        { page: 1, pageSize: 20 },
        expect.any(Object),
      );
      expect(screen.getByTestId("sql-precheck-attach-button")).toBeEnabled();
    });
  });

  it("passes scopeEnvironmentId to lintChangeSql for scoped changes and omits environmentId for unscoped changes", async () => {
    const user = userEvent.setup();
    lintChangeSqlMock.mockResolvedValue({
      engine: "postgresql",
      sqlSha256: "e".repeat(64),
      statementCount: 1,
      riskLevel: "high",
      hasCriticalFindings: false,
      findingsTruncated: false,
      findings: [],
    });

    const { unmount } = render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            key={101}
            change={makeChange({ id: 101, scopeEnvironmentId: 2 })}
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.selectOptions(
      screen.getByTestId("sql-precheck-engine-select"),
      "postgresql",
    );
    await user.type(
      screen.getByTestId("sql-precheck-sql-input"),
      "CREATE TABLE audit_test (id INT);",
    );
    await user.click(screen.getByTestId("sql-precheck-lint-button"));

    await waitFor(() => {
      expect(lintChangeSqlMock).toHaveBeenCalledWith(
        {
          engine: "postgresql",
          sql: "CREATE TABLE audit_test (id INT);",
          environmentId: 2,
        },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    unmount();
    lintChangeSqlMock.mockClear();

    render(
      <QueryClientProvider client={createQueryClient()}>
        <IntlProvider locale="en" messages={enMessages}>
          <ChangeSqlPrecheckPanel
            key={102}
            change={makeChange({ id: 102, scopeEnvironmentId: null })}
            canMutate
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.type(
      screen.getByTestId("sql-precheck-sql-input"),
      "SELECT 1;",
    );
    await user.click(screen.getByTestId("sql-precheck-lint-button"));

    await waitFor(() => {
      expect(lintChangeSqlMock).toHaveBeenCalledWith(
        {
          engine: "mysql",
          sql: "SELECT 1;",
        },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    const unscopedPayload = lintChangeSqlMock.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect("environmentId" in unscopedPayload).toBe(false);
  });
});
