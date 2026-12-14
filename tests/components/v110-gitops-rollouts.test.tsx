import { IntlProvider } from "use-intl";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("react-router", () => ({
  useParams: vi.fn(() => ({ id: "99" })),
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: vi.fn(() => true),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: vi.fn(),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn(),
}));

vi.mock("@/services/v110-gitops-rollouts", () => ({
  listGitOpsSQLIntegrations: vi.fn(),
  createGitOpsSQLIntegration: vi.fn(),
  updateGitOpsSQLIntegration: vi.fn(),
  deleteGitOpsSQLIntegration: vi.fn(),
  rotateGitOpsSQLIntegrationSecret: vi.fn(),
  listGitOpsSQLRevisions: vi.fn(),
  getGitOpsSQLRevision: vi.fn(),
  adoptGitOpsSQLRevision: vi.fn(),
  rejectGitOpsSQLRevision: vi.fn(),
  listSQLRolloutPipelines: vi.fn(),
  listSQLRollouts: vi.fn(),
  getSQLRollout: vi.fn(),
  compileSQLRolloutStage: vi.fn(),
  submitSQLRolloutStage: vi.fn(),
  approveSQLRolloutStage: vi.fn(),
  executeSQLRolloutStage: vi.fn(),
  pauseSQLRollout: vi.fn(),
  resumeSQLRollout: vi.fn(),
  cancelSQLRollout: vi.fn(),
}));

import { SqlRolloutDetailView } from "@/components/changes/rollouts/sql-rollout-detail-view";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { GitOpsSqlConsole } from "@/components/settings/gitops-sql/gitops-sql-console";
import enMessages from "@/messages/en.json";
import { listPublicTeams } from "@/services/teams";
import {
  adoptGitOpsSQLRevision,
  approveSQLRolloutStage,
  createGitOpsSQLIntegration,
  executeSQLRolloutStage,
  getSQLRollout,
  listGitOpsSQLIntegrations,
  listGitOpsSQLRevisions,
  listSQLRolloutPipelines,
} from "@/services/v110-gitops-rollouts";
import type { SQLRolloutRun } from "@/types/v110-gitops-rollouts";

const mockSession = vi.mocked(useOperatorSession);
const mockListTeams = vi.mocked(listPublicTeams);
const mockListIntegrations = vi.mocked(listGitOpsSQLIntegrations);
const mockCreateIntegration = vi.mocked(createGitOpsSQLIntegration);
const mockListRevisions = vi.mocked(listGitOpsSQLRevisions);
const mockAdoptRevision = vi.mocked(adoptGitOpsSQLRevision);
const mockListPipelines = vi.mocked(listSQLRolloutPipelines);
const mockGetRollout = vi.mocked(getSQLRollout);
const mockApproveStage = vi.mocked(approveSQLRolloutStage);
const mockExecuteStage = vi.mocked(executeSQLRolloutStage);

const DIGEST = "c".repeat(64);

function makeRolloutRun(overrides: Partial<SQLRolloutRun> = {}): SQLRolloutRun {
  return {
    id: 99,
    runKey: "RLT-2026-0099",
    pipelineId: 5,
    owningTeamId: 7,
    title: "Add orders index across staging & prod",
    description: "Progressive rollout",
    changeType: "database_ddl",
    riskLevel: "high",
    sqlText: "ALTER TABLE orders ADD INDEX idx_created (created_at);",
    sqlSha256: "d".repeat(64),
    sourceKind: "gitops_pr",
    gitopsRevisionId: 33,
    status: "in_progress",
    currentStageOrdinal: 2,
    stageCount: 2,
    createdByUserId: 10,
    version: 3,
    createdAt: "2026-12-14T08:00:00Z",
    updatedAt: "2026-12-14T08:05:00Z",
    stages: [
      {
        stageOrdinal: 1,
        stageName: "staging",
        stageMode: "sequential",
        touchesProduction: false,
        allCompiled: true,
        allApproved: true,
        allSucceeded: true,
        awaitingCanaryConfirm: false,
        stagePlansDigestSha256: "e".repeat(64),
        targets: [
          {
            id: 1,
            stageOrdinal: 1,
            targetOrdinal: 1,
            targetResourceId: 11,
            targetDisplayName: "staging-mysql",
            environmentTier: "staging",
            databaseName: "app_db",
            canonicalDbKey: "app_db",
            execCredentialId: 1,
            executionMode: "mysql_inplace",
            changeRequestId: 501,
            changeKey: "CHG-2026-0501",
            changeStatus: "completed",
            executionStatus: "succeeded",
          },
        ],
      },
      {
        stageOrdinal: 2,
        stageName: "production",
        stageMode: "canary_then_rest",
        touchesProduction: true,
        allCompiled: true,
        allApproved: true,
        allSucceeded: false,
        awaitingCanaryConfirm: true,
        stagePlansDigestSha256: DIGEST,
        targets: [
          {
            id: 2,
            stageOrdinal: 2,
            targetOrdinal: 1,
            targetResourceId: 21,
            targetDisplayName: "prod-canary",
            environmentTier: "production",
            databaseName: "app_db",
            canonicalDbKey: "app_db",
            execCredentialId: 2,
            executionMode: "mysql_inplace",
            changeRequestId: 502,
            changeKey: "CHG-2026-0502",
            changeStatus: "completed",
            executionStatus: "succeeded",
          },
          {
            id: 3,
            stageOrdinal: 2,
            targetOrdinal: 2,
            targetResourceId: 22,
            targetDisplayName: "prod-main",
            environmentTier: "production",
            databaseName: "app_db",
            canonicalDbKey: "app_db",
            execCredentialId: 2,
            executionMode: "mysql_inplace",
            changeRequestId: 503,
            changeKey: "CHG-2026-0503",
            changeStatus: "approved",
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("v1.10.0 GitOps SQL Console & Progressive Rollout Detail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockSession.mockReturnValue({
      loading: false,
      authenticated: true,
      identity: {
        userId: 10,
        email: "admin@example.com",
        role: "admin",
        displayName: "Admin",
      },
    } as unknown as ReturnType<typeof useOperatorSession>);
    mockListTeams.mockResolvedValue({
      items: [
        {
          id: 7,
          slug: "dba",
          name: "DBA Team",
          description: "",
          ownerId: 1,
          version: 1,
        },
      ],
    });
    mockListPipelines.mockResolvedValue({
      items: [
        {
          id: 5,
          name: "Standard Staging -> Prod",
          description: "",
          owningTeamId: 7,
          enabled: true,
          version: 1,
          createdByUserId: 10,
          createdAt: "2026-12-14T00:00:00Z",
          updatedAt: "2026-12-14T00:00:00Z",
          stages: [],
        },
      ],
    });
  });

  it("shows copy-once GitOps webhook secret in memory only (zero browser storage) and adopts pending revision", async () => {
    const user = userEvent.setup();
    const oneTimeSecret = "whsec_ephemeral_test_secret_999";

    mockListIntegrations.mockResolvedValue({ items: [] });
    mockListRevisions.mockResolvedValue({
      items: [
        {
          id: 33,
          revisionKey: "GREV-2026-0033",
          integrationId: 1,
          owningTeamId: 7,
          defaultPipelineId: 5,
          status: "pending_adoption",
          gitRepo: "acme/orders-db",
          gitBranch: "feat/add-index",
          gitCommitSha: "1234567890abcdef1234567890abcdef12345678",
          gitFilePath: "migrations/001.sql",
          sqlDialect: "mysql",
          sqlSha256: "f".repeat(64),
          lintSummary: {
            dialect: "mysql",
            statementCount: 1,
            criticalCount: 0,
            warningCount: 1,
            infoCount: 0,
            hasErrors: false,
          },
          statusWritebackState: "skipped",
          version: 1,
          createdAt: "2026-12-14T07:00:00Z",
          updatedAt: "2026-12-14T07:00:00Z",
        },
      ],
    });
    mockCreateIntegration.mockResolvedValue({
      integration: {
        id: 1,
        name: "Orders GitHub Actions",
        integrationKey: "gitops_orders",
        webhookPath: "/api/v1/gitops-sql-webhooks/gitops_orders",
        provider: "github_actions",
        repoFullName: "acme/orders-db",
        sqlPathPrefix: "migrations/",
        defaultTeamId: 7,
        secretKeyId: "k1",
        hasStatusToken: false,
        enabled: true,
        version: 1,
        createdByUserId: 10,
        rotatedAt: "2026-12-14T07:00:00Z",
        createdAt: "2026-12-14T07:00:00Z",
        updatedAt: "2026-12-14T07:00:00Z",
      },
      webhookSecret: oneTimeSecret,
    });
    mockAdoptRevision.mockResolvedValue(makeRolloutRun());

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <GitOpsSqlConsole />
      </IntlProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("gitops-revision-card-33")).toBeInTheDocument(),
    );

    // Create integration -> inspect one-time secret -> dismiss -> verify zero storage persistence
    await user.click(screen.getByTestId("gitops-tab-integrations"));
    await user.click(screen.getByTestId("gitops-new-integration-button"));
    await user.type(screen.getByTestId("gitops-int-name"), "Orders GitHub");
    await user.type(screen.getByTestId("gitops-int-repo"), "acme/orders-db");
    await user.click(screen.getByTestId("gitops-int-submit"));

    await waitFor(() =>
      expect(
        screen.getByTestId("gitops-onetime-secret-value"),
      ).toHaveTextContent(oneTimeSecret),
    );
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    await user.click(screen.getByTestId("gitops-onetime-secret-dismiss"));
    expect(
      screen.queryByTestId("gitops-onetime-secret-panel"),
    ).not.toBeInTheDocument();

    // Adopt pending revision
    await user.click(screen.getByTestId("gitops-tab-revisions"));
    await user.click(screen.getByTestId("gitops-adopt-33"));
    await user.click(screen.getByTestId("gitops-adopt-submit"));

    await waitFor(() =>
      expect(mockAdoptRevision).toHaveBeenCalledWith(
        33,
        expect.objectContaining({ pipelineId: 5, changeType: "database_ddl" }),
      ),
    );
  });

  it("enforces Step-Up TOTP + Canary Confirmation + pinned stagePlansDigestSha256 on production stage execution and renders fail-stop banner", async () => {
    const user = userEvent.setup();
    const run = makeRolloutRun();
    mockGetRollout.mockResolvedValue(run);
    mockApproveStage.mockResolvedValue(run);
    mockExecuteStage.mockResolvedValue({
      rolloutRun: makeRolloutRun({ status: "failed" }),
      stageOrdinal: 2,
      targetOrdinal: 2,
      changeRequestId: 503,
      execution: {
        id: 700,
        executionKey: "EXEC-700",
        changeRequestId: 503,
        planId: 10,
        planSha256: "a".repeat(64),
        engine: "mysql",
        executionMode: "mysql_inplace",
        status: "failed",
        version: 1,
        createdAt: "2026-12-14T08:10:00Z",
        updatedAt: "2026-12-14T08:10:00Z",
      } as never,
    });

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <SqlRolloutDetailView />
      </IntlProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("rollout-stage-2")).toBeInTheDocument(),
    );

    const execBtn = screen.getByTestId("rollout-stage-execute-2");
    // Disabled until BOTH canary confirmation checkbox AND 6-digit TOTP are provided
    expect(execBtn).toBeDisabled();

    await user.click(screen.getByTestId("rollout-stage-canary-confirm-2"));
    expect(execBtn).toBeDisabled();

    await user.type(screen.getByTestId("rollout-stage-totp-2"), "654321");
    expect(execBtn).toBeEnabled();

    await user.click(execBtn);
    await waitFor(() =>
      expect(mockExecuteStage).toHaveBeenCalledWith(99, 2, {
        expectedStagePlansDigestSha256: DIGEST,
        totpCode: "654321",
        confirmCanary: true,
      }),
    );

    // Fail-stop banner appears immediately when returned run status is failed
    expect(screen.getByTestId("rollout-failstop-banner")).toBeInTheDocument();
  });

  it("resets canary confirmation and TOTP code when stagePlansDigestSha256 changes", async () => {
    const user = userEvent.setup();
    const initial = makeRolloutRun();
    const redigested = makeRolloutRun({
      stages: initial.stages?.map((st) =>
        st.stageOrdinal === 2
          ? { ...st, stagePlansDigestSha256: "9".repeat(64) }
          : st,
      ),
    });
    mockGetRollout
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(redigested);

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <SqlRolloutDetailView />
      </IntlProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("rollout-stage-2")).toBeInTheDocument(),
    );

    await user.click(screen.getByTestId("rollout-stage-canary-confirm-2"));
    await user.type(screen.getByTestId("rollout-stage-totp-2"), "123456");
    expect(screen.getByTestId("rollout-stage-execute-2")).toBeEnabled();

    // Refresh loads a new stage digest -> confirmation and TOTP reset immediately
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() =>
      expect(screen.getByTestId("rollout-stage-digest-2")).toHaveAttribute(
        "title",
        "9".repeat(64),
      ),
    );
    expect(
      screen.getByTestId("rollout-stage-canary-confirm-2"),
    ).not.toBeChecked();
    expect(screen.getByTestId("rollout-stage-totp-2")).toHaveValue("");
    expect(screen.getByTestId("rollout-stage-execute-2")).toBeDisabled();
  });
});
