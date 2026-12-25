import { type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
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

import {
  ChangePreflightPanel,
  normalizeSafePreflightHref,
} from "@/components/changes/change-preflight-panel";
import { ChangeSqlReviewCard } from "@/components/changes/change-sql-review-card";
import { SqlRolloutDetailView } from "@/components/changes/rollouts/sql-rollout-detail-view";

function renderApp(
  ui: ReactElement,
  options?: {
    locale?: "en" | "zh-CN";
    route?: string;
    routePattern?: string;
    queryClient?: QueryClient;
    identity?: {
      userId: number;
      email: string;
      displayName?: string;
      role: string;
    };
  },
) {
  const queryClient =
    options?.queryClient ??
    new QueryClient({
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
  const result = render(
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
  return { ...result, queryClient };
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
    reportId: null,
    changeRequestId: 505,
    changeKey: "CHG-000505",
    changeSpecSha256: "a".repeat(64),
    precheckId: 21,
    planId: 7,
    targetResourceId: 101,
    targetDisplayName: "Shop MySQL Primary",
    verdict: "red",
    hardBlockCount: 1,
    warningCount: 2,
    unknownCount: 1,
    durationMs: 412,
    timedOut: false,
    evaluatedAt: "2026-12-25T03:00:00Z",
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
        href: "/databases/101/workload",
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
        detailCode: "diagnostics_snapshot_stale",
        metrics: { snapshotAgeSec: 2700 },
        href: "/databases/101/diagnostics",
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
        metrics: { blockingFreezeCount: 1, inMaintenanceWindow: false },
        href: "/governance-windows",
      },
      {
        checkKey: "readonly_impact",
        status: "green",
        severity: "info",
        durationMs: 41,
        summary: "Within bounds",
        detailCode: "impact_within_bounds",
        metrics: { maxExplainRows: 1200, fullTableScanCount: 0 },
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
        href: "javascript:alert(1)",
      },
    ],
    affectedOwners: [
      {
        teamId: 8,
        teamSlug: "payments",
        teamName: "Payments Team",
        leadNames: ["Alice Chen", "Bob Lin"],
        serviceNames: ["checkout-api", "billing-worker"],
      },
      {
        teamId: 9,
        teamSlug: "analytics",
        teamName: "Analytics Team",
        leadNames: [],
        serviceNames: [],
      },
    ],
    restrictedImpactedCount: 3,
    notificationDraft: "Raw English Server Draft",
    latestSavedReportId: 70,
    latestSavedAt: "2026-12-25T02:00:00Z",
    ...overrides,
  };
}

describe("v1.23.0 Feature 1 — 3-Second Change Pre-Flight & Rollout Stage Pre-Flight", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    copyToClipboardMock.mockResolvedValue(true);
    listChangePreflightHistoryMock.mockResolvedValue({ items: [] });
  });

  it("normalizes internal preflight links and rejects unsupported or unsafe routes", () => {
    expect(normalizeSafePreflightHref("/governance-windows")).toBe(
      "/changes?tab=windows",
    );
    expect(normalizeSafePreflightHref("/databases/101/workload")).toBe(
      "/databases/101/diagnostics?tab=workload",
    );
    expect(normalizeSafePreflightHref("/databases/101/diagnostics?tab=workload")).toBe(
      "/databases/101/diagnostics?tab=workload",
    );
    expect(normalizeSafePreflightHref("/changes?tab=windows")).toBe(
      "/changes?tab=windows",
    );
    expect(normalizeSafePreflightHref("/sql-rollouts/77")).toBe(
      "/changes/rollouts/77",
    );
    expect(normalizeSafePreflightHref("javascript:alert(1)")).toBeNull();
    expect(normalizeSafePreflightHref("//evil.example/changes")).toBeNull();
    expect(normalizeSafePreflightHref("/unknown-broken-route")).toBeNull();
  });

  it("renders canonical reportId/evaluatedAt, normalized links, affected owners (leadNames/serviceNames/restrictedImpactedCount), snapshot banner with Back to Live, and Run & Save", async () => {
    const user = userEvent.setup();
    const liveReport = makeFullPreflightReport({
      reportId: null,
      latestSavedReportId: 70,
      verdict: "red",
    });
    const savedReport = makeFullPreflightReport({
      reportId: 88,
      verdict: "green",
      hardBlockCount: 0,
      warningCount: 0,
      unknownCount: 0,
      evaluatedAt: "2026-12-25T03:10:00Z",
      createdAt: "2026-12-25T03:10:00Z",
      latestSavedReportId: 88,
      latestSavedAt: "2026-12-25T03:10:00Z",
    });
    const olderSnapshot = makeFullPreflightReport({
      reportId: 70,
      verdict: "yellow",
      hardBlockCount: 0,
      warningCount: 1,
      unknownCount: 0,
      evaluatedAt: "2026-12-25T02:00:00Z",
      createdAt: "2026-12-25T02:00:00Z",
    });

    getChangePreflightMock.mockResolvedValue(liveReport);
    runAndSaveChangePreflightMock.mockResolvedValue(savedReport);
    listChangePreflightHistoryMock.mockResolvedValue({
      items: [savedReport, olderSnapshot],
    });

    renderApp(<ChangeSqlReviewCard change={makeChange()} canMutate />);

    expect(await screen.findByTestId("change-preflight-panel")).toBeVisible();
    expect(await screen.findByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "red",
    );
    // Live report has reportId: null -> NOT treated as saved snapshot #70!
    expect(screen.queryByTestId("preflight-viewing-snapshot-banner")).toBeNull();
    expect(screen.queryByTestId("preflight-persisted-badge")).toBeNull();
    expect(screen.getByTestId("preflight-evaluated-at")).toBeVisible();

    // Canonical 8-check order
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

    // Normalized links: /governance-windows -> /changes?tab=windows, /databases/101/workload -> /databases/101/diagnostics?tab=workload
    expect(
      screen.getByTestId("preflight-check-link-governance_windows"),
    ).toHaveAttribute("href", "/changes?tab=windows");
    expect(
      screen.getByTestId("preflight-check-link-table_write_peak"),
    ).toHaveAttribute("href", "/databases/101/diagnostics?tab=workload");
    expect(
      screen.queryByTestId("preflight-check-link-sql_static_audit"),
    ).toBeNull();

    // Canonical affectedOwners: teamName, teamSlug, serviceNames, leadNames, restrictedImpactedCount
    const ownersBox = screen.getByTestId("preflight-affected-owners");
    expect(ownersBox).toHaveTextContent("Payments Team");
    expect(ownersBox).toHaveTextContent("@payments");
    expect(ownersBox).toHaveTextContent("checkout-api, billing-worker");
    expect(ownersBox).toHaveTextContent("Alice Chen, Bob Lin");
    expect(ownersBox).toHaveTextContent("Analytics Team");
    expect(
      screen.getByTestId("preflight-restricted-owners-badge"),
    ).toHaveTextContent("+3 out-of-scope restricted");

    // Inspect historical snapshot #70 -> explicit banner + Back to live check button!
    await user.click(screen.getByTestId("preflight-history-toggle"));
    expect(
      await screen.findByTestId("preflight-history-item-70"),
    ).toHaveTextContent("Snapshot #70");
    await user.click(screen.getByTestId("preflight-history-inspect-70"));
    expect(
      screen.getByTestId("preflight-viewing-snapshot-banner"),
    ).toHaveTextContent("Viewing saved snapshot #70");
    expect(screen.getByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "yellow",
    );
    await user.click(screen.getByTestId("preflight-back-to-live-button"));
    expect(screen.queryByTestId("preflight-viewing-snapshot-banner")).toBeNull();
    expect(screen.getByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "red",
    );

    // Run & Save Pre-Flight -> toast uses reportId (#88)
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
  });

  it("re-fetches live preflight when SQL evidence changes and isolates in-flight Save callbacks across change switches", async () => {
    const user = userEvent.setup();
    const greenReport505 = makeFullPreflightReport({
      changeRequestId: 505,
      verdict: "green",
      hardBlockCount: 0,
      warningCount: 0,
      unknownCount: 0,
    });
    const redReport505Updated = makeFullPreflightReport({
      changeRequestId: 505,
      precheckId: 22,
      verdict: "red",
      hardBlockCount: 1,
      warningCount: 0,
      unknownCount: 0,
    });
    const yellowReport506 = makeFullPreflightReport({
      changeRequestId: 506,
      changeKey: "CHG-000506",
      verdict: "yellow",
      hardBlockCount: 0,
      warningCount: 1,
      unknownCount: 0,
    });

    getChangePreflightMock
      .mockResolvedValueOnce(greenReport505)
      .mockResolvedValueOnce(redReport505Updated)
      .mockResolvedValueOnce(yellowReport506);

    let resolveSave505!: (r: ChangePreflightReport) => void;
    runAndSaveChangePreflightMock.mockImplementationOnce(
      () =>
        new Promise<ChangePreflightReport>((resolve) => {
          resolveSave505 = resolve;
        }),
    );

    const change505v1 = makeChange({ id: 505 });
    const change505v2 = makeChange({
      id: 505,
      latestSqlPrecheck: {
        ...change505v1.latestSqlPrecheck!,
        id: 22,
      },
    });
    const change506 = makeChange({ id: 506, changeKey: "CHG-000506" });

    const { rerender, queryClient } = renderApp(
      <ChangePreflightPanel change={change505v1} canMutate />,
    );

    expect(await screen.findByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "green",
    );

    // Replacing precheck 21 -> 22 on same mounted change MUST trigger fresh GET and update verdict!
    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ userId: 10, email: "dba@example.com", role: "editor" }}
          >
            <MemoryRouter>
              <AppNavigationProvider>
                <ChangePreflightPanel change={change505v2} canMutate />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("preflight-verdict-pill")).toHaveAttribute(
        "data-verdict",
        "red",
      ),
    );
    expect(getChangePreflightMock).toHaveBeenCalledTimes(2);

    // Start Save on 505, switch to 506 before Save resolves -> 505 toast MUST NOT leak onto 506!
    await user.click(screen.getByTestId("preflight-run-save-button"));
    rerender(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <OperatorSessionProvider
            initialIdentity={{ userId: 10, email: "dba@example.com", role: "editor" }}
          >
            <MemoryRouter>
              <AppNavigationProvider>
                <ChangePreflightPanel change={change506} canMutate />
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("preflight-verdict-pill")).toHaveAttribute(
        "data-verdict",
        "yellow",
      ),
    );

    resolveSave505(
      makeFullPreflightReport({
        reportId: 99,
        changeRequestId: 505,
        verdict: "green",
      }),
    );

    await waitFor(() =>
      expect(screen.getByTestId("preflight-verdict-pill")).toHaveAttribute(
        "data-verdict",
        "yellow",
      ),
    );
    expect(screen.queryByTestId("preflight-save-feedback")).toBeNull();
  });

  it("surfaces failed live refresh as unknown alongside dated previous evidence and gives history its own error/retry UI", async () => {
    const user = userEvent.setup();
    getChangePreflightMock
      .mockResolvedValueOnce(
        makeFullPreflightReport({
          verdict: "green",
          hardBlockCount: 0,
          warningCount: 0,
          unknownCount: 0,
        }),
      )
      .mockRejectedValueOnce(new Error("backend timeout"));

    const liveView = renderApp(
      <ChangePreflightPanel change={makeChange()} canMutate />,
    );
    expect(await screen.findByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "green",
    );

    await user.click(screen.getByTestId("preflight-refresh-button"));
    expect(await screen.findByTestId("preflight-refresh-error")).toBeVisible();
    // MUST NOT continue presenting unqualified all-clear green!
    expect(screen.getByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "gray",
    );
    expect(screen.getByTestId("preflight-refresh-retry")).toBeVisible();
    liveView.unmount();

    // Terminal change with failed history request MUST show history error + retry, NEVER empty snapshot notice!
    listChangePreflightHistoryMock.mockRejectedValueOnce(new Error("db error"));
    const termView = renderApp(
      <ChangePreflightPanel
        change={makeChange({ status: "completed" })}
        canMutate
      />,
    );
    expect(await screen.findByTestId("preflight-history-error")).toBeVisible();
    expect(screen.getByTestId("preflight-history-retry")).toBeVisible();
    expect(screen.queryByTestId("preflight-terminal-empty")).toBeNull();
    termView.unmount();

    // Terminal change with persisted history snapshot explicitly shows historical snapshot banner
    listChangePreflightHistoryMock.mockResolvedValueOnce({
      items: [
        makeFullPreflightReport({
          reportId: 88,
          verdict: "green",
          hardBlockCount: 0,
          warningCount: 0,
          unknownCount: 0,
        }),
      ],
    });
    renderApp(
      <ChangePreflightPanel
        change={makeChange({ status: "completed" })}
        canMutate
      />,
    );
    expect(
      await screen.findByTestId("preflight-viewing-snapshot-banner"),
    ).toHaveTextContent("Viewing saved snapshot #88");
    expect(getChangePreflightMock).toHaveBeenCalledTimes(2); // no live auto-fetch on terminal
  });

  it("localizes all emitted detailCodes and metricLabels in zh-CN without English leaks and reveals selectable fallback textarea when clipboard fails", async () => {
    const user = userEvent.setup();

    // Verify 100% coverage of all 17 newly added detailCodes and 31 newly added metricLabels in BOTH locales
    const requiredDetailCodes = [
      "blast_radius_unavailable",
      "check_panic",
      "check_unavailable",
      "diagnostics_no_snapshot",
      "diagnostics_snapshot_stale",
      "diagnostics_target_drift",
      "diagnostics_target_unreachable",
      "live_impact_failed",
      "live_impact_missing",
      "live_impact_not_requested",
      "live_impact_unknown",
      "live_impact_unsupported",
      "no_sql_tables_detected",
      "precheck_stale",
      "upstream_services_nonprod",
      "workload_telemetry_unavailable",
      "target_eval_unavailable",
    ] as const;
    for (const code of requiredDetailCodes) {
      expect(enMessages.changePreflight.detailCodes[code]).toBeTruthy();
      expect(zhMessages.changePreflight.detailCodes[code]).toBeTruthy();
    }

    const requiredMetrics = [
      "activeNowFreezeCount",
      "activeSessions",
      "allowEmergencyOverride",
      "blockingFreezeCount",
      "changeType",
      "clusterResourceCount",
      "configured",
      "currentHourUtc",
      "enabled",
      "endpointDrift",
      "failureCode",
      "fullTableScanCount",
      "hasPrecheck",
      "hasSnapshot",
      "highestTier",
      "impactedTeamCount",
      "maintenanceWindowCount",
      "maxExplainRows",
      "maxTableRows",
      "plannedOverlapCount",
      "precheckId",
      "riskLevel",
      "rowBound",
      "snapshotAgeSec",
      "snapshotStatus",
      "specMatches",
      "tablesEvaluated",
      "timeoutMs",
      "visibleExecutionKeys",
      "visibleIncidentKeys",
      "writePeakRatioPct",
    ] as const;
    for (const metric of requiredMetrics) {
      expect(enMessages.changePreflight.metricLabels[metric]).toBeTruthy();
      expect(zhMessages.changePreflight.metricLabels[metric]).toBeTruthy();
    }

    const zhReport = makeFullPreflightReport({
      verdict: "gray",
      hardBlockCount: 0,
      warningCount: 0,
      unknownCount: 2,
      durationMs: 3001,
      timedOut: true,
      checks: [
        {
          checkKey: "readonly_impact",
          status: "gray",
          severity: "unknown",
          durationMs: 12,
          summary: "RAW ENGLISH SUMMARY THAT MUST NEVER LEAK",
          detailCode: "live_impact_not_requested",
          metrics: { currentHourUtc: 14, tablesEvaluated: 2 },
          href: null,
        },
        {
          checkKey: "runtime_health",
          status: "gray",
          severity: "unknown",
          durationMs: 3000,
          summary: "UNTRANSLATED ENGLISH FALLBACK LEAK",
          detailCode: "some_future_unknown_code",
          metrics: { snapshotAgeSec: 1900 },
          href: null,
        },
      ],
      affectedOwners: [
        {
          teamId: 8,
          teamSlug: "payments",
          teamName: "支付核心组",
          leadNames: ["张主管"],
          serviceNames: ["orders-api"],
        },
      ],
      restrictedImpactedCount: 1,
      notificationDraft: "Raw English Server Draft Should Not Be Copied In ZH",
    });
    getChangePreflightMock.mockResolvedValue(zhReport);

    renderApp(<ChangePreflightPanel change={makeChange()} canMutate={false} />, {
      locale: "zh-CN",
    });

    const panel = await screen.findByTestId("change-preflight-panel");
    expect(await screen.findByTestId("preflight-verdict-pill")).toHaveAttribute(
      "data-verdict",
      "gray",
    );
    expect(panel.textContent).toContain("本次预检未请求执行实时只读影响评估");
    expect(panel.textContent).toContain("当前时段 (UTC)");
    expect(panel.textContent).toContain("UTC 14:00");
    expect(panel.textContent).toContain("快照距今 (秒)");
    expect(panel.textContent).not.toContain("RAW ENGLISH SUMMARY");
    expect(panel.textContent).not.toContain("UNTRANSLATED ENGLISH FALLBACK LEAK");

    // Copy Notice generates localized Chinese notice (not English server draft!)
    await user.click(screen.getByTestId("preflight-copy-notice-button"));
    await waitFor(() => expect(copyToClipboardMock).toHaveBeenCalledTimes(1));
    const copiedText = copyToClipboardMock.mock.calls[0]![0] as string;
    expect(copiedText).toContain("【ControlHub 变更预检通知】");
    expect(copiedText).toContain("支付核心组");
    expect(copiedText).toContain("orders-api");
    expect(copiedText).not.toContain("Raw English Server Draft");

    // When clipboard fails, reveal selectable read-only textarea fallback
    copyToClipboardMock.mockResolvedValueOnce(false);
    await user.click(screen.getByTestId("preflight-copy-notice-button"));
    const fallbackArea = (await screen.findByTestId(
      "preflight-copy-notice-fallback",
    )) as HTMLTextAreaElement;
    expect(fallbackArea).toHaveAttribute("readonly");
    expect(fallbackArea.value).toContain("【ControlHub 变更预检通知】");
  });

  it("guards rollout stage preflight across rollout ID switches, plan digest changes, and failed rechecks, and renders topDetailCodes", async () => {
    const user = userEvent.setup();
    const makeRun = (id: number, digest: string): SQLRolloutRun => ({
      id,
      runKey: `RLT-0000${id}`,
      pipelineId: 1,
      pipelineName: "Core MySQL Pipeline",
      owningTeamId: 2,
      currentStageOrdinal: 1,
      stageCount: 1,
      sourceKind: "manual",
      title: `Rollout #${id}`,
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
          stagePlansDigestSha256: digest,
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
    });

    const stageSummary77: RolloutStagePreflightSummary = {
      rolloutRunId: 77,
      stageOrdinal: 1,
      verdict: "yellow",
      hardBlockCount: 0,
      warningCount: 1,
      unknownCount: 0,
      durationMs: 280,
      timedOut: false,
      evaluatedAt: "2026-12-25T03:00:00Z",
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
          timedOut: false,
          topDetailCodes: ["live_impact_not_requested", "target_eval_unavailable"],
        },
      ],
    };

    getChangeMock.mockResolvedValue(null);
    getSQLRolloutMock.mockImplementation((id: number) =>
      Promise.resolve(makeRun(id, id === 77 ? "d".repeat(64) : "e".repeat(64))),
    );

    let resolveRun77Preflight!: (s: RolloutStagePreflightSummary) => void;
    getRolloutStagePreflightMock
      .mockImplementationOnce(
        () =>
          new Promise<RolloutStagePreflightSummary>((resolve) => {
            resolveRun77Preflight = resolve;
          }),
      )
      .mockResolvedValueOnce(stageSummary77)
      .mockRejectedValueOnce(new Error("recheck failed"));

    function RolloutHarness() {
      const navigate = useNavigate();
      return (
        <div>
          <button
            type="button"
            data-testid="goto-run-78"
            onClick={() => navigate("/changes/rollouts/78")}
          >
            Go 78
          </button>
          <button
            type="button"
            data-testid="goto-run-77"
            onClick={() => navigate("/changes/rollouts/77")}
          >
            Go 77
          </button>
          <Routes>
            <Route
              path="/changes/rollouts/:id"
              element={<SqlRolloutDetailView />}
            />
          </Routes>
        </div>
      );
    }

    renderApp(<RolloutHarness />, { route: "/changes/rollouts/77" });

    // Start stage 1 preflight on run 77, then navigate to run 78 before 77 resolves
    await user.click(
      await screen.findByTestId("rollout-stage-preflight-btn-1"),
    );
    await user.click(screen.getByTestId("goto-run-78"));
    expect(await screen.findByText("Rollout #78")).toBeVisible();

    resolveRun77Preflight(stageSummary77);
    await waitFor(() =>
      expect(
        screen.queryByTestId("rollout-stage-preflight-badge-1"),
      ).toBeNull(),
    );

    // Return to run 77, run stage 1 preflight -> renders evaluatedAt + localized topDetailCodes!
    await user.click(screen.getByTestId("goto-run-77"));
    expect(await screen.findByText("Rollout #77")).toBeVisible();
    await user.click(screen.getByTestId("rollout-stage-preflight-btn-1"));

    await waitFor(() =>
      expect(getRolloutStagePreflightMock).toHaveBeenLastCalledWith(
        77,
        1,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    expect(
      await screen.findByTestId("rollout-stage-preflight-badge-1"),
    ).toHaveAttribute("data-verdict", "yellow");
    const details = screen.getByTestId("rollout-stage-preflight-details-1");
    expect(
      screen.getByTestId("rollout-stage-preflight-evaluated-at-1"),
    ).toBeVisible();
    expect(details).toHaveTextContent(
      enMessages.changePreflight.detailCodes.live_impact_not_requested,
    );
    expect(details).toHaveTextContent(
      enMessages.changePreflight.detailCodes.target_eval_unavailable,
    );

    // Failed recheck on stage 1 MUST turn badge to gray (unknown) and show Retry!
    await user.click(screen.getByTestId("rollout-stage-preflight-btn-1"));
    expect(
      await screen.findByTestId("rollout-stage-preflight-error-1"),
    ).toBeVisible();
    expect(
      screen.getByTestId("rollout-stage-preflight-badge-1"),
    ).toHaveAttribute("data-verdict", "gray");
    expect(
      screen.getByTestId("rollout-stage-preflight-retry-1"),
    ).toBeVisible();

    // Changing stage 1 plan digest via run refresh MUST clear/invalidate stale stage preflight badge & error!
    getSQLRolloutMock.mockResolvedValueOnce(makeRun(77, "f".repeat(64)));
    await user.click(screen.getByRole("button", { name: /refresh/i }));
    await waitFor(() =>
      expect(
        screen.queryByTestId("rollout-stage-preflight-badge-1"),
      ).toBeNull(),
    );
    expect(
      screen.queryByTestId("rollout-stage-preflight-error-1"),
    ).toBeNull();
  });
});
