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
import type { ChangeRequest } from "@/types/change";
import type {
  ChangePreflightReport,
  RolloutStagePreflightSummary,
} from "@/types/change-preflight";
import type { SQLRolloutRun } from "@/types/v110-gitops-rollouts";

const {
  getChangePreflightMock,
  runAndSaveChangePreflightMock,
  listChangePreflightHistoryMock,
  getRolloutStagePreflightMock,
  copyToClipboardMock,
  getSQLRolloutMock,
  getChangeMock,
} = vi.hoisted(() => ({
  getChangePreflightMock: vi.fn(),
  runAndSaveChangePreflightMock: vi.fn(),
  listChangePreflightHistoryMock: vi.fn(),
  getRolloutStagePreflightMock: vi.fn(),
  copyToClipboardMock: vi.fn(),
  getSQLRolloutMock: vi.fn(),
  getChangeMock: vi.fn(),
}));

vi.mock("@/services/change-preflight", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/change-preflight")>();
  return {
    ...actual,
    getChangePreflight: (...args: unknown[]) =>
      getChangePreflightMock(...args),
    runAndSaveChangePreflight: (...args: unknown[]) =>
      runAndSaveChangePreflightMock(...args),
    listChangePreflightHistory: (...args: unknown[]) =>
      listChangePreflightHistoryMock(...args),
    getRolloutStagePreflight: (...args: unknown[]) =>
      getRolloutStagePreflightMock(...args),
  };
});

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: (...args: unknown[]) => copyToClipboardMock(...args),
}));

vi.mock("@/services/v110-gitops-rollouts", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/v110-gitops-rollouts")>();
  return {
    ...actual,
    getSQLRollout: (...args: unknown[]) => getSQLRolloutMock(...args),
  };
});

vi.mock("@/services/changes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/changes")>();
  return {
    ...actual,
    getChange: (...args: unknown[]) => getChangeMock(...args),
  };
});

import { ChangePreflightPanel } from "@/components/changes/change-preflight-panel";
import { ChangeSqlReviewCard } from "@/components/changes/change-sql-review-card";
import { SqlRolloutDetailView } from "@/components/changes/rollouts/sql-rollout-detail-view";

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
    userId: 10,
    email: "dba@example.com",
    displayName: "DBA Lead",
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

function makeChange(overrides: Partial<ChangeRequest> = {}): ChangeRequest {
  return {
    id: 505,
    changeKey: "CHG-000505",
    title: "Add idx_orders_created on shop_demo.orders",
    description: "Online DDL index migration",
    changeType: "database_ddl",
    executionKind: "managed_sql",
    riskLevel: "high",
    status: "pending_approval",
    resourceId: 101,
    resourceName: "shop-mysql-prod",
    resourceDisplayName: "Shop MySQL Primary",
    scopeEnvironmentId: 1,
    scopeOwnerId: null,
    owningTeamId: 2,
    owningTeamName: "Core DBA",
    environmentName: "Production",
    environmentTier: "production",
    plannedStartAt: "2026-12-26T02:00:00Z",
    plannedEndAt: "2026-12-26T03:00:00Z",
    rollbackPlan: "ALTER TABLE orders DROP INDEX idx_orders_created;",
    specSha256: "a".repeat(64),
    latestSqlPrecheck: {
      id: 21,
      engine: "mysql",
      sqlSha256: "b".repeat(64),
      statementCount: 1,
      riskLevel: "medium",
      hasCriticalFindings: false,
      findingCount: 1,
      liveCheckStatus: "succeeded",
      targetResourceId: 101,
      databaseName: "shop_demo",
      sqlText: "ALTER TABLE orders ADD INDEX idx_orders_created (created_at);",
      createdByUserId: 10,
      createdAt: "2026-12-25T02:00:00Z",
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
    createdAt: "2026-12-25T01:00:00Z",
    updatedAt: "2026-12-25T01:30:00Z",
    ...overrides,
  };
}

function makeFullPreflightReport(
  overrides: Partial<ChangePreflightReport> = {},
): ChangePreflightReport {
  return {
    id: null,
    changeRequestId: 505,
    changeKey: "CHG-000505",
    changeSpecSha256: "a".repeat(64),
    precheckId: 21,
    planId: 7,
    targetResourceId: 101,
    verdict: "red",
    hardBlockCount: 1,
    warningCount: 2,
    unknownCount: 1,
    durationMs: 412,
    timedOut: false,
    // Intentionally shuffled to verify canonical ordering in UI
    checks: [
      {
        checkKey: "blast_radius",
        status: "yellow",
        severity: "warning",
        durationMs: 95,
        summary: "2 upstream services impacted",
        detailCode: "upstream_services_impacted",
        metrics: { upstreamServiceCount: 2, restrictedImpactedCount: 1 },
        href: "/resources/101?tab=topology",
      },
      {
        checkKey: "table_write_peak",
        status: "yellow",
        severity: "warning",
        durationMs: 64,
        summary: "Write peak active",
        detailCode: "write_peak_active",
        metrics: { peakRatioPct: 86, quietHourUtc: 3 },
        href: "/databases/101?tab=workload",
      },
      {
        checkKey: "cluster_conflicts",
        status: "green",
        severity: "info",
        durationMs: 28,
        summary: "No active conflicts",
        detailCode: "no_cluster_conflicts",
        metrics: { conflictCount: 0 },
        href: null,
      },
      {
        checkKey: "runtime_health",
        status: "gray",
        severity: "unknown",
        durationMs: 52,
        summary: "Snapshot stale",
        detailCode: "diagnostics_stale",
        metrics: { snapshotAgeMin: 45 },
        href: "/resources/101?tab=diagnostics",
      },
      {
        checkKey: "active_incidents",
        status: "green",
        severity: "info",
        durationMs: 31,
        summary: "No open P1/P2",
        detailCode: "no_active_incidents",
        metrics: { p1Count: 0, p2Count: 0 },
        href: "/incidents",
      },
      {
        checkKey: "governance_windows",
        status: "red",
        severity: "hard_block",
        durationMs: 18,
        summary: "Freeze window active",
        detailCode: "change_freeze_active",
        metrics: { activeFreezeCount: 1, inMaintenanceWindow: false },
        href: "/changes?tab=windows",
      },
      {
        checkKey: "readonly_impact",
        status: "green",
        severity: "info",
        durationMs: 41,
        summary: "Within bounds",
        detailCode: "impact_within_bounds",
        metrics: { estimatedRows: 1200, fullTableScan: false },
        href: null,
      },
      {
        checkKey: "sql_static_audit",
        status: "green",
        severity: "info",
        durationMs: 12,
        summary: "Clean SQL audit",
        detailCode: "clean",
        metrics: { findingCount: 0, statementCount: 1 },
        href: "javascript:alert(1)", // Unsafe href must NOT be rendered as link!
      },
    ],
    affectedOwners: [
      {
        serviceResourceId: 301,
        serviceName: "checkout-api",
        teamId: 8,
        teamName: "Payments Team",
        leadDisplayNames: ["Alice Chen", "Bob Lin"],
        environmentTier: "production",
        hopDistance: 1,
        restricted: false,
      },
      {
        restricted: true,
      },
    ],
    restrictedOwnerCount: 2,
    notificationDraft:
      "[CHG-000505] Pre-Flight Verdict: RED | Target: Shop MySQL Primary | Impacted: checkout-api (Payments Team)",
    persisted: false,
    latestSavedReportId: null,
    latestSavedAt: null,
    ...overrides,
  };
}

describe("v1.23.0 Feature 1 — 3-Second Change Pre-Flight & Rollout Stage Pre-Flight", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    copyToClipboardMock.mockResolvedValue(true);
    listChangePreflightHistoryMock.mockResolvedValue({ items: [] });
  });

  it("renders all 8 checks in canonical order with green/yellow/red/gray badges, affected owners + restricted count, safe links, Copy Notice, and Run & Save persistence", async () => {
    const user = userEvent.setup();
    const report = makeFullPreflightReport();
    const savedReport = makeFullPreflightReport({
      id: 88,
      persisted: true,
      verdict: "green",
      hardBlockCount: 0,
      warningCount: 0,
      unknownCount: 0,
      createdAt: "2026-12-25T03:10:00Z",
      triggeredByDisplayName: "DBA Lead",
    });

    getChangePreflightMock.mockResolvedValue(report);
    runAndSaveChangePreflightMock.mockResolvedValue(savedReport);
    listChangePreflightHistoryMock.mockResolvedValue({
      items: [savedReport],
    });

    renderApp(<ChangeSqlReviewCard change={makeChange()} canMutate />);

    // Lazy ChangePreflightPanel loads automatically inside ChangeSqlReviewCard
    const panel = await screen.findByTestId("change-preflight-panel");
    expect(panel).toBeVisible();
    expect(getChangePreflightMock).toHaveBeenCalledWith(
      505,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    // Overall verdict & counters
    const verdict = await screen.findByTestId("preflight-verdict-pill");
    expect(verdict).toHaveAttribute("data-verdict", "red");
    expect(verdict).toHaveTextContent("Hard Block");
    expect(screen.getByTestId("preflight-counters")).toHaveTextContent(
      "1 hard blocks",
    );
    expect(screen.getByTestId("preflight-counters")).toHaveTextContent(
      "2 warnings",
    );
    expect(screen.getByTestId("preflight-counters")).toHaveTextContent(
      "1 unknown",
    );
    expect(screen.getByTestId("preflight-elapsed-ms")).toHaveTextContent(
      "412 ms",
    );

    // Verify canonical 8-check order
    const listItems = within(
      screen.getByTestId("preflight-checks-list"),
    ).getAllByRole("listitem");
    expect(listItems.map((el) => el.getAttribute("data-testid"))).toEqual([
      "preflight-check-sql_static_audit",
      "preflight-check-readonly_impact",
      "preflight-check-governance_windows",
      "preflight-check-active_incidents",
      "preflight-check-runtime_health",
      "preflight-check-cluster_conflicts",
      "preflight-check-table_write_peak",
      "preflight-check-blast_radius",
    ]);

    // Safe internal link rendered; unsafe javascript: href rejected
    expect(
      screen.getByTestId("preflight-check-link-governance_windows"),
    ).toHaveAttribute("href", "/changes?tab=windows");
    expect(
      screen.queryByTestId("preflight-check-link-sql_static_audit"),
    ).toBeNull();

    // Affected owners + redacted restricted count badge
    const ownersBox = screen.getByTestId("preflight-affected-owners");
    expect(ownersBox).toHaveTextContent("checkout-api");
    expect(ownersBox).toHaveTextContent("Payments Team");
    expect(ownersBox).toHaveTextContent("Alice Chen, Bob Lin");
    expect(
      screen.getByTestId("preflight-restricted-owners-badge"),
    ).toHaveTextContent("+2 out-of-scope restricted");

    // Copy Affected Owners Notice
    await user.click(screen.getByTestId("preflight-copy-notice-button"));
    await waitFor(() =>
      expect(copyToClipboardMock).toHaveBeenCalledWith(
        report.notificationDraft,
      ),
    );
    expect(
      screen.getByTestId("preflight-copy-notice-button"),
    ).toHaveTextContent("Copied Notice");

    // Run & Save Pre-Flight persists snapshot and updates verdict
    await user.click(screen.getByTestId("preflight-run-save-button"));
    await waitFor(() =>
      expect(runAndSaveChangePreflightMock).toHaveBeenCalledWith(505),
    );
    expect(
      await screen.findByTestId("preflight-save-feedback"),
    ).toHaveTextContent("Pre-Flight snapshot #88 saved.");
    expect(screen.getByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "green",
    );

    // Toggle persisted history list
    await user.click(screen.getByTestId("preflight-history-toggle"));
    expect(
      await screen.findByTestId("preflight-history-item-88"),
    ).toBeVisible();
  });

  it("renders honest gray timeout state and 100% Chinese localization without English leaks", async () => {
    const timedOutReport = makeFullPreflightReport({
      verdict: "gray",
      hardBlockCount: 0,
      warningCount: 0,
      unknownCount: 2,
      durationMs: 3001,
      timedOut: true,
      checks: [
        {
          checkKey: "sql_static_audit",
          status: "green",
          severity: "info",
          durationMs: 10,
          summary: "raw english summary should be overridden by detailCode",
          detailCode: "clean",
          metrics: { findingCount: 0, statementCount: 1 },
          href: null,
        },
        {
          checkKey: "runtime_health",
          status: "gray",
          severity: "unknown",
          durationMs: 3000,
          summary: "deadline exceeded",
          detailCode: "check_timeout",
          metrics: { inMaintenanceWindow: false },
          href: null,
        },
      ],
      affectedOwners: [{ restricted: true }],
      restrictedOwnerCount: 1,
    });
    getChangePreflightMock.mockResolvedValue(timedOutReport);

    renderApp(<ChangePreflightPanel change={makeChange()} canMutate={false} />, {
      locale: "zh-CN",
    });

    const verdict = await screen.findByTestId("preflight-verdict-pill");
    expect(verdict).toHaveAttribute("data-verdict", "gray");
    expect(verdict).toHaveTextContent("未知 / 待确认");
    expect(screen.getByTestId("preflight-timeout-badge")).toHaveTextContent(
      "部分超时（3s 上限）",
    );
    expect(screen.getByTestId("preflight-timed-out-notice")).toHaveTextContent(
      "3 秒时间上限",
    );

    // Viewer cannot Run & Save
    expect(screen.queryByTestId("preflight-run-save-button")).toBeNull();

    // Check localized zh-CN check titles, detailCodes, and metric labels (zero raw English leaks!)
    const panelText = screen.getByTestId("change-preflight-panel").textContent ?? "";
    expect(panelText).toContain("SQL 静态审计");
    expect(panelText).toContain("数据库运行健康");
    expect(panelText).toContain("该检查项超出 3 秒预检时间预算");
    expect(panelText).toContain("告警数");
    expect(panelText).not.toContain("raw english summary");
    expect(panelText).not.toContain("check_timeout");
    expect(panelText).not.toContain("findingCount");
  });

  it("shows persisted snapshot or on-demand button for terminal changes without auto-fetching live preflight", async () => {
    const user = userEvent.setup();
    listChangePreflightHistoryMock.mockResolvedValue({ items: [] });
    getChangePreflightMock.mockResolvedValue(
      makeFullPreflightReport({ verdict: "green", hardBlockCount: 0, warningCount: 0, unknownCount: 0 }),
    );

    renderApp(
      <ChangePreflightPanel
        change={makeChange({ status: "completed" })}
        canMutate
      />,
    );

    expect(
      await screen.findByTestId("preflight-terminal-empty"),
    ).toBeVisible();
    expect(getChangePreflightMock).not.toHaveBeenCalled();

    // Clicking on-demand runs live read-only preflight
    await user.click(screen.getByTestId("preflight-run-ondemand-button"));
    await waitFor(() => expect(getChangePreflightMock).toHaveBeenCalledWith(505, expect.anything()));
    expect(await screen.findByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "green",
    );
  });

  it("triggers compact stage-level Pre-Flight summary and expandable target breakdown in SqlRolloutDetailView", async () => {
    const user = userEvent.setup();
    const rolloutRun: SQLRolloutRun = {
      id: 77,
      runKey: "RLT-000077",
      pipelineId: 1,
      pipelineName: "Core MySQL Pipeline",
      owningTeamId: 2,
      currentStageOrdinal: 1,
      stageCount: 1,
      sourceKind: "manual",
      title: "Rollout index across prod shards",
      description: "Staged rollout",
      changeType: "database_ddl",
      riskLevel: "high",
      status: "in_progress",
      sqlText: "ALTER TABLE orders ADD INDEX idx_c (created_at);",
      sqlSha256: "c".repeat(64),
      rollbackPlan: "DROP INDEX idx_c ON orders;",
      createdByUserId: 10,
      createdByDisplayName: "DBA Lead",
      version: 1,
      createdAt: "2026-12-25T01:00:00Z",
      updatedAt: "2026-12-25T01:05:00Z",
      stages: [
        {
          stageOrdinal: 1,
          stageName: "Prod Canary",
          stageMode: "canary_then_rest",
          touchesProduction: true,
          allCompiled: true,
          allApproved: false,
          allSucceeded: false,
          awaitingCanaryConfirm: false,
          stagePlansDigestSha256: "d".repeat(64),
          targets: [
            {
              id: 1,
              stageOrdinal: 1,
              targetOrdinal: 1,
              changeRequestId: 505,
              changeKey: "CHG-000505",
              targetResourceId: 101,
              targetDisplayName: "shard-a-prod",
              canonicalDbKey: "mysql://101/shop_demo",
              databaseName: "shop_demo",
              execCredentialId: 3,
              executionMode: "mysql_inplace",
              changeStatus: "pending_approval",
            },
          ],
        },
      ],
    };

    const stageSummary: RolloutStagePreflightSummary = {
      rolloutRunId: 77,
      stageOrdinal: 1,
      stageName: "Prod Canary",
      verdict: "yellow",
      hardBlockCount: 0,
      warningCount: 1,
      unknownCount: 0,
      durationMs: 280,
      timedOut: false,
      targets: [
        {
          targetOrdinal: 1,
          changeRequestId: 505,
          changeKey: "CHG-000505",
          targetResourceId: 101,
          targetDisplayName: "shard-a-prod",
          databaseName: "shop_demo",
          verdict: "yellow",
          hardBlockCount: 0,
          warningCount: 1,
          unknownCount: 0,
        },
      ],
    };

    getSQLRolloutMock.mockResolvedValue(rolloutRun);
    getChangeMock.mockResolvedValue(null);
    getRolloutStagePreflightMock.mockResolvedValue(stageSummary);

    renderApp(<SqlRolloutDetailView />, {
      route: "/changes/rollouts/77",
      routePattern: "/changes/rollouts/:id",
    });

    const preflightBtn = await screen.findByTestId(
      "rollout-stage-preflight-btn-1",
    );
    await user.click(preflightBtn);

    await waitFor(() =>
      expect(getRolloutStagePreflightMock).toHaveBeenCalledWith(77, 1),
    );
    const badge = await screen.findByTestId("rollout-stage-preflight-badge-1");
    expect(badge).toHaveAttribute("data-verdict", "yellow");
    expect(badge).toHaveTextContent("Warnings · 0B / 1W / 0U");

    // Yellow/Red auto-expands target breakdown
    const details = screen.getByTestId("rollout-stage-preflight-details-1");
    expect(details).toHaveTextContent("CHG-000505");
    expect(details).toHaveTextContent("shard-a-prod");
  });
});
