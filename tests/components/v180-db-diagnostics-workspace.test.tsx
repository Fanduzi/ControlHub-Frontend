import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-diagnostics")
  >("@/services/db-diagnostics");
  return {
    ...actual,
    getDatabaseDiagnosticsOverview: vi.fn(),
    getDatabaseDiagnosticsHistory: vi.fn(),
    getDatabasePGMaintenanceAdvisor: vi.fn(),
    getDatabaseWorkload: vi.fn(),
    listDatabaseRemediations: vi.fn(),
    executeDatabaseRemediation: vi.fn(),
  };
});

vi.mock("@/services/resources", () => ({
  getResourceById: vi.fn().mockResolvedValue({
    resource: { id: 10, environmentId: 1, displayName: "prod-mysql-01" },
  }),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    {
      id: 1,
      name: "Production",
      slug: "prod",
      tier: "production",
      description: "",
      createdAt: "",
    },
    {
      id: 2,
      name: "Staging",
      slug: "staging",
      tier: "staging",
      description: "",
      createdAt: "",
    },
  ]),
}));

const mockOperatorSession = vi.fn();
vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: () => mockOperatorSession(),
}));

import { DatabaseDiagnosticsPage } from "@/components/db-diagnostics/db-diagnostics-page";
import { DBDiagRemediationModal } from "@/components/db-diagnostics/db-diag-remediation-modal";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import {
  executeDatabaseRemediation,
  getDatabaseDiagnosticsHistory,
  getDatabaseDiagnosticsOverview,
  getDatabasePGMaintenanceAdvisor,
  getDatabaseWorkload,
  listDatabaseRemediations,
} from "@/services/db-diagnostics";
import { getResourceById } from "@/services/resources";
import type {
  DBDiagOverviewResponse,
  DBRemediationAction,
  PGMaintenanceAdvisorResponse,
} from "@/types/db-diagnostics";

const mockOverview = vi.mocked(getDatabaseDiagnosticsOverview);
const mockHistory = vi.mocked(getDatabaseDiagnosticsHistory);
const mockPGAdvisor = vi.mocked(getDatabasePGMaintenanceAdvisor);
const mockWorkload = vi.mocked(getDatabaseWorkload);
const mockRemediations = vi.mocked(listDatabaseRemediations);
const mockExecuteRemediation = vi.mocked(executeDatabaseRemediation);

function buildMySQLOverview(
  overrides: Partial<DBDiagOverviewResponse> = {},
): DBDiagOverviewResponse {
  return {
    resourceId: 10,
    resourceName: "prod-mysql-01",
    targetGeneration: 3,
    engine: "mysql",
    serverFlavor: "percona",
    serverVersion: "8.4.2",
    status: "warning",
    capturedAt: "2026-12-13T10:00:00Z",
    detailRedactedByScope: false,
    capabilities: {
      sessions: "available",
      locks: "available",
      replication: "available",
      deadlocks: "denied",
      slowDigests: "available",
      galera: "available",
      binlogBackup: "available",
      globalKill: false,
    },
    locks: {
      status: "available",
      activeSessions: 12,
      blockedSessions: 2,
      rootBlockerCount: 1,
      maxLockWaitMs: 14500,
      maxTrxAgeSec: 95,
      partialTree: false,
      sessions: [
        {
          sessionId: "9001",
          threadId: 501,
          dbUser: "app_checkout",
          host: "10.1.2.8:49210",
          dbName: "orders",
          command: "Query",
          state: "Updating",
          timeSec: 95,
          trxId: "TRX-9001",
          trxAgeSec: 95,
          rowsLocked: 420,
          rowsModified: 15,
          lockType: "RECORD",
          lockMode: "X",
          lockStatus: "GRANTED",
          objectSchema: "orders",
          objectName: "order_items",
          indexName: "PRIMARY",
          blockingSessionId: null,
          isRootBlocker: true,
          blockedCount: 2,
          waitAgeMs: null,
          actionable: true,
          observationHandle: "sealed-handle-mysql-9001",
        },
        {
          sessionId: "9002",
          threadId: 502,
          dbUser: "app_worker",
          host: "10.1.2.9:41100",
          dbName: "orders",
          command: "Query",
          state: "Waiting for row lock",
          timeSec: 14,
          trxId: "TRX-9002",
          trxAgeSec: 14,
          rowsLocked: 0,
          rowsModified: 0,
          lockType: "RECORD",
          lockMode: "X",
          lockStatus: "WAITING",
          objectSchema: "orders",
          objectName: "order_items",
          indexName: "PRIMARY",
          blockingSessionId: "9001",
          isRootBlocker: false,
          blockedCount: 0,
          waitAgeMs: 14500,
          actionable: false,
          observationHandle: null,
        },
      ],
      blockingWaits: [
        {
          waiterSessionId: "9002",
          blockerSessionId: "9001",
          lockType: "RECORD",
          lockMode: "X",
          objectSchema: "orders",
          objectName: "order_items",
          indexName: "PRIMARY",
          waitAgeMs: 14500,
        },
      ],
      metadataLockWaits: [],
    },
    replication: {
      status: "available",
      role: "galera",
      maxLagMs: 120,
      channels: [
        {
          channelName: "primary-ch",
          sourceHost: "10.0.0.1",
          sourcePort: 3306,
          ioRunning: "yes",
          sqlRunning: "yes",
          lagMs: 120,
          lastIoErrno: 0,
          lastSqlErrno: 0,
          state: "healthy",
        },
      ],
      groupMembers: [],
      galera: {
        active: true,
        clusterSize: 3,
        localStateComment: "Synced",
        flowControlPaused: 0.015,
        localRecvQueue: 1,
        localSendQueue: 0,
      },
    },
    deadlocks: {
      status: "denied",
      totalCount: null,
      delta: null,
      metricEnabled: false,
      observationMode: "cumulative_delta",
    },
    slowDigests: {
      status: "available",
      items: [
        {
          schemaName: "orders",
          digest: "d91a0f8c12",
          digestText: "SELECT * FROM `order_items` WHERE `order_id` = ?",
          textUnavailable: false,
          countStar: 4200,
          totalLatencyMs: 85000,
          avgLatencyMs: 20.2,
          maxLatencyMs: 910,
          rowsExamined: 125000,
          rowsSent: 4200,
          createdTmpDiskTables: 2,
          fullScanCount: 1,
        },
      ],
    },
    binlogBackup: {
      status: "available",
      taskId: "binlog-prod-01",
      taskState: "RUNNING",
      replicationStatus: "NORMAL",
      workerId: "worker-a",
      lagSeconds: 4,
      lastEventAt: "2026-12-13T09:59:56Z",
      windowStartAt: "2026-12-06T00:00:00Z",
      windowEndAt: "2026-12-13T09:59:56Z",
      windowContinuous: true,
      windowBreakCount: 0,
      openFindingsCount: 1,
      criticalFindingsCount: 0,
      uploadFailureCount: 0,
    },
    remediationAvailable: true,
    errorCode: null,
    errorSummary: null,
    ...overrides,
  };
}

function renderWorkspace({
  route = "/databases/10/diagnostics",
  locale = "en",
  queryClient,
}: {
  route?: string;
  locale?: "en" | "zh-CN";
  queryClient?: QueryClient;
} = {}) {
  const qc =
    queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  return {
    queryClient: qc,
    ...render(
      <QueryClientProvider client={qc}>
        <IntlProvider
          locale={locale}
          messages={locale === "zh-CN" ? zhMessages : enMessages}
        >
          <MemoryRouter initialEntries={[route]}>
            <Routes>
              <Route
                path="/databases/:id/diagnostics"
                element={<DatabaseDiagnosticsPage />}
              />
            </Routes>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("v1.8.0 /databases/:id/diagnostics workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOperatorSession.mockReturnValue({
      provided: true,
      loading: false,
      identity: { userId: 1, role: "admin", email: "admin@example.com" },
      features: {},
    });
    mockWorkload.mockResolvedValue({
      resourceId: 10,
      resourceName: "prod-mysql-01",
      engine: "mysql",
      targetGeneration: 3,
      window: "1h",
      from: "2026-12-13T09:00:00Z",
      to: "2026-12-13T10:00:00Z",
      op: "all",
      metric: "rows_affected",
      capabilityStatus: "available",
      capabilityReason: null,
      wholeInstanceRedacted: false,
      counterResetDetected: false,
      sampleCount: 0,
      latestCapturedAt: null,
      binlogIntegration: {
        configured: false,
        provider: null,
        recommendedFrom: "2026-12-13T09:00:00Z",
        recommendedTo: "2026-12-13T10:00:00Z",
        focusTable: null,
      },
      series: [],
      replicationLagSeries: [],
      timelineMarkers: [],
      tables: [],
      replicationLagCulprits: [],
    });
    mockHistory.mockResolvedValue({
      resourceId: 10,
      targetGeneration: 3,
      items: [
        {
          id: 101,
          resourceId: 10,
          targetGeneration: 3,
          engine: "mysql",
          serverFlavor: "percona",
          capturedAt: "2026-12-13T09:55:00Z",
          status: "warning",
          activeSessions: 12,
          blockedSessions: 2,
          maxLockWaitMs: 14500,
          maxTrxAgeSec: 95,
          replicationLagMs: 120,
          deadlockDelta: 0,
          pgXidFreezeRatioPct: null,
          pgInactiveSlotCount: null,
          summaryJson: {},
          errorCode: null,
        },
      ],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    mockRemediations.mockResolvedValue({
      resourceId: 10,
      targetGeneration: 3,
      detailRedactedByScope: false,
      items: [
        {
          id: 501,
          actionKey: "REM-2026-0001",
          idempotencyKey: "rem-10-init",
          resourceId: 10,
          targetGeneration: 3,
          engine: "mysql",
          actionKind: "mysql_kill_query",
          targetSessionRef: "9001",
          fingerprintJson: {},
          reason: "Unblock checkout table lock",
          actorUserId: 1,
          stepUpProofRef: "totp-verified",
          status: "observed_ended",
          outcomeCode: null,
          outcomeSummary: "session ended",
          linkedIncidentId: null,
          createdAt: "2026-12-13T09:50:00Z",
          updatedAt: "2026-12-13T09:50:01Z",
        },
      ],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  });

  it("renders MySQL/Percona Galera, BinlogServer, explicit denied capability, blocking tree, slow digests, history, and ledger", async () => {
    mockOverview.mockResolvedValueOnce(buildMySQLOverview());
    const user = userEvent.setup();

    renderWorkspace();

    expect(
      await screen.findByTestId("db-diag-flavor-badge"),
    ).toHaveTextContent("Percona 8.4.2");
    expect(screen.getByTestId("db-diag-galera-badge")).toBeInTheDocument();
    expect(screen.getByTestId("db-diag-cap-deadlocks")).toHaveAttribute(
      "data-capability-status",
      "denied",
    );
    expect(screen.getByTestId("db-diag-blocking-edges-table")).toHaveTextContent(
      "9002",
    );
    expect(screen.getByTestId("db-diag-galera-card")).toHaveTextContent(
      "Synced",
    );
    expect(screen.getByTestId("db-diag-binlog-card")).toHaveTextContent(
      "RUNNING",
    );
    expect(
      screen.getByTestId("db-diag-cancel-query-9001"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("db-diag-cancel-query-9002"),
    ).not.toBeInTheDocument();

    // Switch to Slow Digests tab
    await user.click(screen.getByTestId("db-diag-tab-slowDigests"));
    expect(
      screen.getByTestId("db-diag-slow-digests-table"),
    ).toHaveTextContent("d91a0f8c12");

    // Switch to Trend History tab
    await user.click(screen.getByTestId("db-diag-tab-history"));
    expect(
      await screen.findByTestId("db-diag-history-table"),
    ).toHaveTextContent("14.5 s");

    // Switch to Remediation Ledger tab
    await user.click(screen.getByTestId("db-diag-tab-remediations"));
    expect(
      await screen.findByTestId("db-diag-remediations-table"),
    ).toHaveTextContent("REM-2026-0001");
  });

  it("renders PostgreSQL slots, dual-denominator XID headroom, and dead tuple bloat", async () => {
    mockOverview.mockResolvedValueOnce({
      ...buildMySQLOverview({
        resourceId: 11,
        resourceName: "prod-pg-01",
        engine: "postgresql",
        serverFlavor: "postgresql",
        serverVersion: "17.2",
        capabilities: {
          sessions: "available",
          locks: "available",
          replication: "available",
          deadlocks: "available",
          slowDigests: "available",
          galera: "unsupported",
          slots: "available",
          bloat: "available",
        },
        binlogBackup: undefined,
      }),
      replication: {
        status: "available",
        role: "primary",
        maxLagMs: 45,
        channels: [],
        groupMembers: [],
        galera: null,
        pgReplicas: [
          {
            applicationName: "standby-az2",
            state: "streaming",
            syncState: "sync",
            syncPriority: 1,
            replayLagBytes: 1024,
            writeLagMs: 12,
            flushLagMs: 25,
            replayLagMs: 45,
            caughtUpIdle: false,
          },
        ],
        pgSlots: [
          {
            slotName: "debezium_orders",
            slotType: "logical",
            active: false,
            walStatus: "extended",
            retainedWalBytes: 536870912,
          },
        ],
        pgInactiveSlotCount: 1,
        pgCriticalInactiveSlotCount: 1,
        pgMaxSlotRetainedBytes: 536870912,
      },
      pgBloatAndXid: {
        status: "available",
        deadTuplesEstimated: true,
        maxXidFreezeRatioPct: 72.5,
        maxXidWraparoundPct: 7.3,
        databases: [
          {
            datname: "orders",
            xidAge: 145000000,
            autovacuumFreezeMaxAge: 200000000,
            xidFreezeRatioPct: 72.5,
            xidWraparoundPct: 7.3,
          },
        ],
        topDeadTupleTables: [
          {
            schemaName: "public",
            tableName: "order_events",
            deadTuples: 450000,
            liveTuples: 1000000,
            deadRatioPct: 31.0,
            lastAutovacuum: "2026-12-13T08:00:00Z",
            lastVacuum: null,
          },
        ],
      },
    });

    renderWorkspace({ route: "/databases/11/diagnostics" });

    expect(
      await screen.findByTestId("db-diag-pg-slots-table"),
    ).toHaveTextContent("debezium_orders");
    expect(screen.getByTestId("db-diag-pg-max-freeze-ratio")).toHaveTextContent(
      "72.5%",
    );
    expect(screen.getByTestId("db-diag-pg-max-wraparound")).toHaveTextContent(
      "7.3%",
    );
    expect(screen.getByTestId("db-diag-pg-bloat-table")).toHaveTextContent(
      "public.order_events",
    );
  });

  it("renders TiDB opaque 64-bit sessionId, TiCDC clockSkewCount notice, DDL jobs, and nullable deadlock occurTime", async () => {
    const bigSessionId = "18446744073709551615";
    mockOverview.mockResolvedValueOnce({
      ...buildMySQLOverview({
        resourceId: 12,
        resourceName: "prod-tidb-01",
        engine: "tidb",
        serverFlavor: "tidb",
        serverVersion: "8.1.0",
        capabilities: {
          sessions: "available",
          locks: "available",
          replication: "available",
          deadlocks: "available",
          slowDigests: "available",
          galera: "unsupported",
          ddlJobs: "available",
          ticdc: "available",
          globalKill: true,
        },
        binlogBackup: undefined,
      }),
      locks: {
        ...buildMySQLOverview().locks,
        partialTree: true,
        sessions: [
          {
            ...buildMySQLOverview().locks.sessions[0]!,
            sessionId: bigSessionId,
            instance: "tidb-0:4000",
          },
        ],
        blockingWaits: [
          {
            waiterSessionId: "18446744073709551614",
            blockerSessionId: bigSessionId,
            waiterInstance: "tidb-1:4000",
            blockerInstance: "tidb-0:4000",
            lockType: "KEY",
            lockMode: "X",
            objectSchema: "shop",
            objectName: "ledger",
            indexName: "PRIMARY",
            waitAgeMs: 4200,
          },
        ],
      },
      replication: {
        status: "available",
        role: "cluster",
        maxLagMs: 1800,
        channels: [],
        groupMembers: [],
        galera: null,
        ticdc: {
          status: "available",
          maxLagMs: 1800,
          totalChangefeeds: 2,
          failedOrStoppedCount: 0,
          warningCount: 1,
          clockSkewCount: 1,
          truncated: false,
          changefeeds: [
            {
              changefeedId: "orders-to-dw",
              namespace: "default",
              state: "normal",
              checkpointPhysicalAt: "2026-12-13T09:59:58Z",
              lagMs: 1800,
              clockSkewDetected: true,
            },
          ],
        },
      },
      deadlocks: {
        status: "available",
        totalCount: 1,
        delta: 1,
        metricEnabled: true,
        observationMode: "bounded_events",
        observedEvents: [
          {
            instance: "tidb-0:4000",
            deadlockId: 88,
            occurTime: null,
            tryLockTrxId: "45000001",
            trxHoldingLock: "45000002",
            currentSqlDigest: "abc123digest",
            edgeCount: 2,
          },
        ],
      },
      tidbDdlJobs: {
        status: "available",
        items: [
          {
            jobId: 777,
            dbName: "shop",
            tableName: "ledger",
            jobType: "add index",
            schemaState: "write reorganization",
            state: "running",
            rowCount: 120000,
            startTime: "2026-12-13T09:40:00Z",
            endTime: null,
          },
        ],
      },
    });

    renderWorkspace({ route: "/databases/12/diagnostics" });

    expect(
      await screen.findByTestId(`db-diag-session-row-${bigSessionId}`),
    ).toHaveTextContent(bigSessionId);
    expect(screen.getByTestId("db-diag-partial-tree-banner")).toBeInTheDocument();
    expect(
      screen.getByTestId("db-diag-ticdc-clock-skew-notice"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("db-diag-tidb-ddl-table")).toHaveTextContent(
      "add index",
    );
    expect(
      screen.getByTestId("db-diag-deadlock-events-table"),
    ).toHaveTextContent("abc123digest");
  });

  it("enforces scoped redaction banner and omits session rows when detailRedactedByScope is true", async () => {
    mockOverview.mockResolvedValueOnce(
      buildMySQLOverview({
        detailRedactedByScope: true,
        locks: {
          ...buildMySQLOverview().locks,
          sessions: [],
          blockingWaits: [],
        },
      }),
    );

    renderWorkspace({ locale: "zh-CN" });

    expect(await screen.findByTestId("db-diag-redacted-banner")).toHaveTextContent(
      "已启用范围脱敏",
    );
    expect(screen.getByTestId("db-diag-locks-redacted-note")).toBeInTheDocument();
    expect(screen.queryByTestId("db-diag-sessions-table")).not.toBeInTheDocument();
  });

  it("validates remediation modal reason + production Step-Up TOTP, handles unknown outcome without auto-retry, and maps 409/404", async () => {
    mockOverview.mockResolvedValue(buildMySQLOverview());
    const user = userEvent.setup();

    renderWorkspace();

    const cancelBtn = await screen.findByTestId("db-diag-cancel-query-9001");
    await user.click(cancelBtn);

    expect(
      await screen.findByTestId("db-diag-remediation-modal"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("remediation-target-session-id"),
    ).toHaveTextContent("9001");

    // Reason too short -> validation error
    await user.type(screen.getByTestId("remediation-reason-input"), "short");
    await user.click(screen.getByTestId("remediation-submit-button"));
    expect(screen.getByTestId("remediation-error-alert")).toHaveTextContent(
      /10 and 500/,
    );
    expect(mockExecuteRemediation).not.toHaveBeenCalled();

    // Valid reason, missing Step-Up TOTP on production -> validation error
    await user.clear(screen.getByTestId("remediation-reason-input"));
    await user.type(
      screen.getByTestId("remediation-reason-input"),
      "Cancel stuck root blocker for incident INC-404",
    );
    await user.click(screen.getByTestId("remediation-submit-button"));
    expect(screen.getByTestId("remediation-error-alert")).toHaveTextContent(
      /Step-Up TOTP/i,
    );

    // Server returns 409 db_session_changed
    mockExecuteRemediation.mockRejectedValueOnce(
      new ApiError(409, "session changed", undefined, "db_session_changed"),
    );
    await user.type(screen.getByTestId("remediation-totp-input"), "654321");
    await user.click(screen.getByTestId("remediation-submit-button"));
    expect(
      await screen.findByTestId("remediation-error-alert"),
    ).toHaveAttribute("data-error-code", "db_session_changed");

    // Server returns 201 unknown -> amber warning, form replaced, never auto-retries
    mockExecuteRemediation.mockResolvedValueOnce({
      id: 700,
      actionKey: "REM-2026-0700",
      idempotencyKey: "rem-10-key",
      resourceId: 10,
      targetGeneration: 3,
      engine: "mysql",
      actionKind: "mysql_kill_query",
      targetSessionRef: "9001",
      fingerprintJson: {},
      reason: "Cancel stuck root blocker for incident INC-404",
      actorUserId: 1,
      stepUpProofRef: "totp-1",
      status: "unknown",
      outcomeCode: "timeout",
      outcomeSummary: "signal status indeterminate",
      linkedIncidentId: null,
      createdAt: "2026-12-13T10:01:00Z",
      updatedAt: "2026-12-13T10:01:05Z",
    });
    await user.type(screen.getByTestId("remediation-totp-input"), "654321");
    await user.click(screen.getByTestId("remediation-submit-button"));

    expect(
      await screen.findByTestId("remediation-unknown-warning"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("remediation-submit-button"),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mockExecuteRemediation).toHaveBeenCalledTimes(2);
    });
  });

  it("hides admin-only hard terminate action for non-admin editors", async () => {
    mockOperatorSession.mockReturnValue({
      provided: true,
      loading: false,
      identity: { userId: 2, role: "editor", email: "editor@example.com" },
      features: {},
    });
    mockOverview.mockResolvedValueOnce(buildMySQLOverview());

    renderWorkspace();

    expect(
      await screen.findByTestId("db-diag-cancel-query-9001"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("db-diag-terminate-session-9001"),
    ).not.toBeInTheDocument();
  });

  it("blocks modal X close button and Escape while remediation is in-flight and isolates late replies across sessions", async () => {
    let resolveFirst!: (action: DBRemediationAction) => void;
    mockExecuteRemediation.mockImplementationOnce(
      () =>
        new Promise<DBRemediationAction>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    const session9001 = buildMySQLOverview().locks.sessions[0]!;
    const session9002 = {
      ...session9001,
      sessionId: "9002",
      observationHandle: "sealed-handle-mysql-9002",
    };

    const onOpenChange = vi.fn();
    const onCompleted = vi.fn();
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagRemediationModal
            open
            onOpenChange={onOpenChange}
            resourceId={10}
            engine="mysql"
            environmentTier="staging"
            session={session9001}
            initialMode="soft"
            isAdmin
            onCompleted={onCompleted}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    // P2: Non-prod policy label says "May be required by policy" (never "Optional on Non-Prod")
    expect(
      screen.getByTestId("remediation-totp-policy-badge"),
    ).toHaveTextContent("May be required by policy");

    await user.type(
      screen.getByTestId("remediation-reason-input"),
      "Cancel stuck session 9001 during load spike",
    );
    await user.click(screen.getByTestId("remediation-submit-button"));

    // While submitting, Escape and top-right X button must NOT dismiss the modal.
    await user.keyboard("{Escape}");
    const closeBtn = document.querySelector<HTMLButtonElement>(
      '[data-slot="dialog-close"]',
    );
    expect(closeBtn).not.toBeNull();
    await user.click(closeBtn!);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByTestId("db-diag-remediation-modal")).toBeInTheDocument();

    // Switch dialog to session 9002 before session 9001's delayed reply lands.
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagRemediationModal
            open
            onOpenChange={onOpenChange}
            resourceId={10}
            engine="mysql"
            environmentTier="staging"
            session={session9002}
            initialMode="soft"
            isAdmin
            onCompleted={onCompleted}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(
      screen.getByTestId("remediation-target-session-id"),
    ).toHaveTextContent("9002");

    // Resolve session 9001's late reply: must NOT overwrite session 9002's form or call onCompleted.
    resolveFirst({
      id: 901,
      actionKey: "REM-STALE-9001",
      idempotencyKey: "k-9001",
      resourceId: 10,
      targetGeneration: 3,
      engine: "mysql",
      actionKind: "mysql_kill_query",
      targetSessionRef: "9001",
      fingerprintJson: {},
      reason: "Cancel stuck session 9001 during load spike",
      actorUserId: 1,
      stepUpProofRef: "",
      status: "delivered",
      outcomeCode: null,
      outcomeSummary: "delivered",
      linkedIncidentId: null,
      createdAt: "2026-12-13T10:01:00Z",
      updatedAt: "2026-12-13T10:01:01Z",
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("remediation-outcome-panel"),
      ).not.toBeInTheDocument();
    });
    expect(onCompleted).not.toHaveBeenCalled();
    expect(
      screen.getByTestId("remediation-target-session-id"),
    ).toHaveTextContent("9002");
    expect(screen.getByTestId("remediation-submit-button")).toBeEnabled();
  });

  it("keeps 201 unknown outcome, actionKey, and do-not-retry warning visible even when subsequent overview refresh returns 502", async () => {
    mockOverview
      .mockResolvedValueOnce(buildMySQLOverview())
      .mockRejectedValueOnce(
        new ApiError(502, "target unreachable", undefined, "db_diag_unreachable"),
      );
    mockExecuteRemediation.mockResolvedValueOnce({
      id: 999,
      actionKey: "REM-2026-0999",
      idempotencyKey: "rem-10-unknown",
      resourceId: 10,
      targetGeneration: 3,
      engine: "mysql",
      actionKind: "mysql_kill_query",
      targetSessionRef: "9001",
      fingerprintJson: {},
      reason: "Cancel hung transaction on checkout",
      actorUserId: 1,
      stepUpProofRef: "totp-1",
      status: "unknown",
      outcomeCode: "timeout",
      outcomeSummary: "connection dropped before acknowledgement",
      linkedIncidentId: null,
      createdAt: "2026-12-13T10:01:00Z",
      updatedAt: "2026-12-13T10:01:05Z",
    });

    const user = userEvent.setup();
    renderWorkspace();

    await user.click(await screen.findByTestId("db-diag-cancel-query-9001"));
    await user.type(
      screen.getByTestId("remediation-reason-input"),
      "Cancel hung transaction on checkout",
    );
    await user.type(screen.getByTestId("remediation-totp-input"), "123456");
    await user.click(screen.getByTestId("remediation-submit-button"));

    // Wait for background overview refetch to hit 502 db_diag_unreachable.
    await waitFor(() => {
      expect(screen.getByTestId("db-diag-error-state")).toHaveAttribute(
        "data-error-code",
        "db_diag_unreachable",
      );
    });

    // Modal + actionKey + do-not-retry warning must remain mounted and visible.
    expect(screen.getByTestId("db-diag-remediation-modal")).toBeInTheDocument();
    expect(screen.getByTestId("remediation-outcome-panel")).toHaveTextContent(
      "REM-2026-0999",
    );
    expect(
      screen.getByTestId("remediation-unknown-warning"),
    ).toBeInTheDocument();
  });

  it("distinguishes unavailable/redacted PG slots from empty server and uses neutral Read-only badge", async () => {
    vi.mocked(getResourceById).mockResolvedValueOnce({
      resource: { id: 11, environmentId: 2, displayName: "stage-pg-01" },
    } as never);
    mockOverview.mockResolvedValueOnce({
      ...buildMySQLOverview({
        resourceId: 11,
        resourceName: "stage-pg-01",
        engine: "postgresql",
        serverFlavor: "postgresql",
        serverVersion: "17.2",
        remediationAvailable: false,
        capabilities: {
          sessions: "available",
          locks: "available",
          replication: "available",
          deadlocks: "available",
          slowDigests: "available",
          galera: "unsupported",
          slots: "denied",
        },
        binlogBackup: undefined,
      }),
      replication: {
        status: "available",
        role: "primary",
        maxLagMs: 0,
        channels: [],
        groupMembers: [],
        galera: null,
        pgSlots: [],
        pgInactiveSlotCount: 2,
      },
    });

    renderWorkspace({ route: "/databases/11/diagnostics" });

    // P2: Neutral Read-only badge (not "No Remediation Credential")
    expect(
      await screen.findByTestId("db-diag-remediation-readiness"),
    ).toHaveTextContent("Read-only");
    expect(
      screen.getByTestId("db-diag-remediation-readiness").textContent,
    ).not.toContain("No Remediation Credential");

    // P2: Unavailable slots notice (NOT "No replication slots configured.") + aggregate count preserved
    expect(
      screen.getByTestId("db-diag-pg-slots-unavailable"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("db-diag-pg-slots-card")).toHaveTextContent(
      "Inactive Slots: 2",
    );
    expect(
      screen.queryByTestId("db-diag-pg-slots-empty"),
    ).not.toBeInTheDocument();
  });

  it("renders PG slots redacted notice when detailRedactedByScope is true and empty notice only when unredacted and available", async () => {
    const pgBase = buildMySQLOverview({
      resourceId: 11,
      resourceName: "prod-pg-01",
      engine: "postgresql",
      serverFlavor: "postgresql",
      serverVersion: "17.2",
      capabilities: {
        sessions: "available",
        locks: "available",
        replication: "available",
        deadlocks: "available",
        slowDigests: "available",
        galera: "unsupported",
        slots: "available",
      },
      binlogBackup: undefined,
    });

    mockOverview.mockResolvedValueOnce({
      ...pgBase,
      detailRedactedByScope: true,
      replication: {
        status: "available",
        role: "primary",
        maxLagMs: 0,
        channels: [],
        groupMembers: [],
        galera: null,
        pgSlots: [],
        pgInactiveSlotCount: 1,
      },
    });
    const { unmount } = renderWorkspace({ route: "/databases/11/diagnostics" });
    expect(
      await screen.findByTestId("db-diag-pg-slots-redacted"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("db-diag-pg-slots-empty"),
    ).not.toBeInTheDocument();
    unmount();

    mockOverview.mockResolvedValueOnce({
      ...pgBase,
      detailRedactedByScope: false,
      replication: {
        status: "available",
        role: "primary",
        maxLagMs: 0,
        channels: [],
        groupMembers: [],
        galera: null,
        pgSlots: [],
        pgInactiveSlotCount: 0,
      },
    });
    renderWorkspace({ route: "/databases/11/diagnostics" });
    expect(
      await screen.findByTestId("db-diag-pg-slots-empty"),
    ).toBeInTheDocument();
  });

  it("closes pending remediation modal when background overview updates generation/redaction, and refetches PG advisor after observed_ended", async () => {
    const basePgOverview = buildMySQLOverview({
      resourceId: 10,
      resourceName: "prod-pg-10",
      targetGeneration: 3,
      engine: "postgresql",
      serverFlavor: "postgresql",
      serverVersion: "16.4",
      detailRedactedByScope: false,
      remediationAvailable: true,
      binlogBackup: undefined,
    });
    const basePgAdvisor: PGMaintenanceAdvisorResponse = {
      databaseId: 10,
      databaseName: "prod-pg-10",
      catalogDatabase: "ledger",
      engine: "postgresql",
      collectedAt: "2026-12-17T12:00:00Z",
      detailRedactedByScope: false,
      summary: {
        tablesAnalyzed: 12,
        bloatWarningCount: 0,
        bloatCriticalCount: 0,
        unusedIndexCount: 0,
        unusedIndexReclaimableBytes: 0,
        seqScanHotspotCount: 0,
      },
      tables: [],
      unusedIndexes: [],
      seqScanHotspots: [],
      idleInTxSummary: {
        idleInTxCount: 1,
        maxIdleInTxSec: 920,
        oldestXminAgeSec: 920,
        status: "critical",
        sessions: [
          {
            pid: 48210,
            backendStart: "2026-12-17T10:15:30.123456Z",
            dbName: "ledger",
            usename: "checkout_app",
            applicationName: "checkout-worker",
            state: "idle in transaction",
            xactDurationSec: 950,
            idleDurationSec: 920,
            holdingBackendXmin: true,
            queryPreview: "UPDATE orders SET status = $1",
            observationHandle: "cv1.advisor-handle-48210",
          },
        ],
      },
    };

    // Case 1 (P1 #4): Background overview generation 3 -> 4 + redaction closes pending modal immediately
    mockOverview.mockResolvedValue(basePgOverview);
    mockPGAdvisor.mockResolvedValue(basePgAdvisor);

    const user = userEvent.setup();
    const { queryClient, unmount } = renderWorkspace({
      route: "/databases/10/diagnostics",
    });

    await user.click(await screen.findByTestId("db-diag-tab-pgMaintenance"));
    await user.click(
      await screen.findByTestId("pg-advisor-idle-terminate-btn-48210"),
    );

    expect(
      await screen.findByTestId("db-diag-remediation-modal"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("remediation-target-session-id"),
    ).toHaveTextContent("48210");
    expect(
      screen.getByTestId("remediation-target-database"),
    ).toHaveTextContent("ledger");
    expect(
      screen.getByTestId("remediation-target-resource"),
    ).toHaveTextContent("prod-pg-10");
    expect(screen.getByTestId("remediation-submit-button")).toBeEnabled();

    mockOverview.mockResolvedValue({
      ...basePgOverview,
      targetGeneration: 4,
      detailRedactedByScope: true,
      remediationAvailable: false,
    });
    mockPGAdvisor.mockResolvedValue({
      ...basePgAdvisor,
      detailRedactedByScope: true,
      idleInTxSummary: {
        ...basePgAdvisor.idleInTxSummary!,
        sessions: [],
      },
    });
    await queryClient.invalidateQueries({
      queryKey: ["db-diagnostics", "target", 10],
    });

    expect(
      await screen.findByTestId("pg-advisor-idle-in-tx-redacted"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByTestId("db-diag-remediation-modal"),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.queryByTestId("remediation-target-session-id"),
    ).not.toBeInTheDocument();
    unmount();

    // Case 2 (P2 #5): Completing observed_ended invalidates & refetches PG Maintenance Advisor and removes terminated PID
    mockOverview.mockClear();
    mockPGAdvisor.mockClear();
    mockExecuteRemediation.mockClear();

    mockOverview.mockResolvedValue(basePgOverview);
    mockPGAdvisor
      .mockResolvedValueOnce(basePgAdvisor)
      .mockResolvedValueOnce({
        ...basePgAdvisor,
        idleInTxSummary: {
          ...basePgAdvisor.idleInTxSummary!,
          idleInTxCount: 0,
          maxIdleInTxSec: 0,
          oldestXminAgeSec: 0,
          status: "healthy",
          sessions: [],
        },
      });
    mockExecuteRemediation.mockResolvedValueOnce({
      id: 99,
      actionKey: "REM-2026-0099",
      idempotencyKey: "rem-10-pg",
      resourceId: 10,
      targetGeneration: 3,
      engine: "postgresql",
      actionKind: "pg_terminate_backend",
      targetSessionRef: "48210",
      fingerprintJson: {},
      reason: "End long idle transaction blocking autovacuum",
      actorUserId: 1,
      stepUpProofRef: "totp-verified",
      status: "observed_ended",
      outcomeCode: null,
      outcomeSummary: "backend terminated and exited",
      linkedIncidentId: null,
      createdAt: "2026-12-17T12:01:00Z",
      updatedAt: "2026-12-17T12:01:01Z",
    });

    renderWorkspace({ route: "/databases/10/diagnostics" });

    await user.click(await screen.findByTestId("db-diag-tab-pgMaintenance"));
    await user.click(
      await screen.findByTestId("pg-advisor-idle-terminate-btn-48210"),
    );
    await user.type(
      screen.getByTestId("remediation-reason-input"),
      "End long idle transaction blocking autovacuum",
    );
    await user.type(screen.getByTestId("remediation-totp-input"), "123456");
    await user.click(screen.getByTestId("remediation-submit-button"));

    expect(
      await screen.findByTestId("remediation-outcome-panel"),
    ).toHaveAttribute("data-outcome-status", "observed_ended");

    await user.click(await screen.findByTestId("remediation-close-button"));

    await waitFor(() => {
      expect(mockOverview).toHaveBeenCalledTimes(2);
      expect(mockPGAdvisor).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.queryByTestId("pg-advisor-idle-terminate-btn-48210"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("pg-advisor-idle-in-tx-empty"),
    ).toBeInTheDocument();
  });
});
