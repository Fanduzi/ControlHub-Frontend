import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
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

const mockUseAdminRole = vi.fn();
vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => mockUseAdminRole(),
}));

vi.mock("@/services/db-diagnostics", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/db-diagnostics")
  >("@/services/db-diagnostics");
  return {
    ...actual,
    listDBDiagnosticCredentials: vi.fn(),
    createDBDiagnosticCredential: vi.fn(),
    updateDBDiagnosticCredential: vi.fn(),
    deleteDBDiagnosticCredential: vi.fn(),
    testDBDiagnosticCredential: vi.fn(),
    listDBDiagnosticTargets: vi.fn(),
    createDBDiagnosticTarget: vi.fn(),
    updateDBDiagnosticTarget: vi.fn(),
    deleteDBDiagnosticTarget: vi.fn(),
  };
});

vi.mock("@/services/resources", () => ({
  listAllResources: vi.fn().mockResolvedValue([
    {
      id: 22,
      resourceType: "database_instance",
      resourceSubtype: "mysql",
      name: "prod-mysql-01",
      displayName: "prod-mysql-01",
      environmentId: 1,
      ownerId: 2,
      lifecycleStatus: "running",
      healthStatus: "healthy",
      source: "manual",
      externalId: "",
      labels: {},
      createdAt: "",
      updatedAt: "",
    },
  ]),
}));

vi.mock("@/services/schedules", () => ({
  createScheduledJob: vi.fn(),
  updateScheduledJob: vi.fn(),
}));

vi.mock("@/services/runbooks", () => ({
  listRunbooks: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: {
      page: 1,
      pageSize: 100,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
}));

import { DatabaseTable } from "@/components/databases/database-table";
import { ScheduleFormDialog } from "@/components/ops/schedules/schedule-form-dialog";
import { DBDiagnosticsSettingsPage } from "@/components/settings/db-diagnostics/db-diagnostics-settings-page";
import { createAppQueryClient } from "@/lib/query-client";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  createDBDiagnosticCredential,
  createDBDiagnosticTarget,
  dbDiagnosticsQueryKeys,
  listDBDiagnosticCredentials,
  listDBDiagnosticTargets,
  testDBDiagnosticCredential,
  updateDBDiagnosticCredential,
  updateDBDiagnosticTarget,
} from "@/services/db-diagnostics";
import { listAllResources } from "@/services/resources";
import { createScheduledJob } from "@/services/schedules";
import {
  DEFAULT_DB_DIAG_THRESHOLDS,
  type DBDiagCredential,
  type DBDiagTarget,
} from "@/types/db-diagnostics";
import type { Resource } from "@/types/resource";
import type { ResourceListViewModel } from "@/types/view-models";

const mockListCreds = vi.mocked(listDBDiagnosticCredentials);
const mockCreateCred = vi.mocked(createDBDiagnosticCredential);
const mockUpdateCred = vi.mocked(updateDBDiagnosticCredential);
const mockTestCred = vi.mocked(testDBDiagnosticCredential);
const mockListTargets = vi.mocked(listDBDiagnosticTargets);
const mockCreateTarget = vi.mocked(createDBDiagnosticTarget);
const mockUpdateTarget = vi.mocked(updateDBDiagnosticTarget);
const mockListAllResources = vi.mocked(listAllResources);
const mockCreateSchedule = vi.mocked(createScheduledJob);

const sampleCredential: DBDiagCredential = {
  id: 5,
  name: "prod-mysql-ro",
  engine: "mysql",
  credentialKind: "diagnostic_ro",
  keyId: "v1-primary",
  lastTestedAt: null,
  lastTestFlavor: null,
  lastTestVersion: null,
  lastCapabilities: null,
  version: 1,
  createdByUserId: 1,
  updatedByUserId: null,
  rotatedAt: "2026-12-13T08:00:00Z",
  createdAt: "2026-12-13T08:00:00Z",
  updatedAt: "2026-12-13T08:00:00Z",
};

const sampleTarget: DBDiagTarget = {
  id: 9,
  resourceId: 22,
  resourceName: "prod-mysql-01",
  environmentId: 1,
  environmentName: "Production",
  environmentTier: "production",
  targetGeneration: 1,
  engine: "mysql",
  boundHost: "10.0.0.22",
  boundPort: 3306,
  diagCredentialId: 5,
  diagCredentialName: "prod-mysql-ro",
  remediationCredentialId: null,
  remediationCredentialName: null,
  monitoredReplicaResourceIds: [],
  thresholds: DEFAULT_DB_DIAG_THRESHOLDS,
  autoIncidentEnabled: true,
  enabled: true,
  version: 1,
  createdByUserId: 1,
  updatedByUserId: null,
  createdAt: "2026-12-13T08:05:00Z",
  updatedAt: "2026-12-13T08:05:00Z",
};

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <MemoryRouter>{ui}</MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.8.0 /settings/db-diagnostics, /schedules sweep, and /databases entry links", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAdminRole.mockReturnValue(true);
    mockListCreds.mockResolvedValue({ items: [sampleCredential] });
    mockListTargets.mockResolvedValue({ items: [sampleTarget] });
    mockListAllResources.mockResolvedValue([
      {
        id: 22,
        resourceType: "database_instance",
        resourceSubtype: "mysql",
        name: "prod-mysql-01",
        displayName: "prod-mysql-01",
        environmentId: 1,
        ownerId: 2,
        lifecycleStatus: "running",
        healthStatus: "healthy",
        source: "manual",
        externalId: "",
        labels: {},
        archivedAt: null,
        archivedBy: null,
        archiveReason: null,
        createdAt: "",
        updatedAt: "",
      },
    ]);
  });

  it("blocks non-admin operators cleanly without issuing admin API calls", () => {
    mockUseAdminRole.mockReturnValue(false);
    renderWithProviders(<DBDiagnosticsSettingsPage />);

    expect(screen.getByTestId("db-diag-settings-restricted")).toBeInTheDocument();
    expect(mockListCreds).not.toHaveBeenCalled();
    expect(mockListTargets).not.toHaveBeenCalled();
  });

  it("creates a credential without displaying DSN, runs capability probe, and handles 422 overprivileged", async () => {
    const user = userEvent.setup();
    mockCreateCred.mockResolvedValueOnce({
      ...sampleCredential,
      id: 6,
      name: "prod-pg-ro",
      engine: "postgresql",
    });
    mockTestCred.mockResolvedValueOnce({
      credentialId: 5,
      reachable: true,
      flavor: "mysql",
      version: "8.4.2",
      galeraActive: false,
      capabilities: {
        sessions: "available",
        locks: "available",
        replication: "denied",
        deadlocks: "available",
        slowDigests: "unsupported",
        galera: "unsupported",
      },
      overprivileged: false,
      warnings: ["REPLICATION CLIENT not granted"],
      testedAt: "2026-12-13T10:00:00Z",
      errorCode: null,
      errorSummary: null,
    });

    renderWithProviders(<DBDiagnosticsSettingsPage />);

    expect(await screen.findByTestId("db-diag-cred-row-5")).toBeInTheDocument();

    // Probe capabilities
    await user.click(screen.getByTestId("db-diag-cred-test-5"));
    const probePanel = await screen.findByTestId("db-diag-cred-probe-result-5");
    expect(probePanel).toHaveTextContent("MySQL 8.4.2");
    expect(probePanel).toHaveTextContent("REPLICATION CLIENT not granted");

    // 422 overprivileged clears stale probe success and surfaces controlled error banner
    mockTestCred.mockRejectedValueOnce(
      new ApiError(
        422,
        "overprivileged",
        undefined,
        "db_diag_credential_overprivileged",
      ),
    );
    await user.click(screen.getByTestId("db-diag-cred-test-5"));
    expect(
      await screen.findByTestId("db-diag-settings-error"),
    ).toHaveTextContent(/least-privilege/i);
    expect(
      screen.queryByTestId("db-diag-cred-probe-result-5"),
    ).not.toBeInTheDocument();

    // Create credential (DSN never persisted or echoed)
    await user.click(screen.getByTestId("db-diag-cred-create-button"));
    await user.type(screen.getByTestId("db-diag-cred-name-input"), "prod-pg-ro");
    await user.selectOptions(
      screen.getByTestId("db-diag-cred-engine-select"),
      "postgresql",
    );
    const secretDsn = "postgres://ro:SuperSecret99@10.0.0.9:5432/postgres";
    await user.type(screen.getByTestId("db-diag-cred-dsn-input"), secretDsn);
    await user.click(screen.getByTestId("db-diag-cred-submit"));

    await waitFor(() => {
      expect(mockCreateCred).toHaveBeenCalledWith({
        name: "prod-pg-ro",
        engine: "postgresql",
        credentialKind: "diagnostic_ro",
        dsn: secretDsn,
      });
    });
    expect(document.body.textContent).not.toContain("SuperSecret99");
  });

  it("binds a target with all 10 thresholds, non-secret BinlogServer notice, and triggers rebindEndpoint", async () => {
    const user = userEvent.setup();
    mockUpdateTarget.mockResolvedValueOnce({
      ...sampleTarget,
      targetGeneration: 2,
      version: 2,
    });
    mockCreateTarget.mockResolvedValueOnce({
      ...sampleTarget,
      id: 10,
      binlogServerConfig: { baseUrl: "http://binlog.internal:8080" },
    });

    renderWithProviders(<DBDiagnosticsSettingsPage />);

    await user.click(screen.getByTestId("db-diag-settings-tab-targets"));
    expect(await screen.findByTestId("db-diag-target-row-9")).toBeInTheDocument();

    // Quick rebind endpoint button on CMDB drift
    await user.click(screen.getByTestId("db-diag-target-rebind-9"));
    await waitFor(() => {
      expect(mockUpdateTarget).toHaveBeenCalledWith(9, {
        rebindEndpoint: true,
        expectedVersion: 1,
      });
    });

    // Bind new target with BinlogServer URL + non-secret reminder
    await user.click(screen.getByTestId("db-diag-target-create-button"));
    expect(
      await screen.findByTestId("db-diag-target-nonsecret-notice"),
    ).toBeInTheDocument();
    await user.selectOptions(
      screen.getByTestId("db-diag-target-diag-cred-select"),
      "5",
    );
    await user.type(
      screen.getByTestId("db-diag-binlog-url-input"),
      "http://binlog.internal:8080",
    );
    await user.click(screen.getByTestId("db-diag-target-submit"));

    await waitFor(() => {
      expect(mockCreateTarget).toHaveBeenCalledWith(
        expect.objectContaining({
          resourceId: 22,
          engine: "mysql",
          diagCredentialId: 5,
          thresholds: DEFAULT_DB_DIAG_THRESHOLDS,
          binlogServerConfig: { baseUrl: "http://binlog.internal:8080" },
        }),
      );
    });
  });

  it("supports db_diagnostics_sweep in ScheduleFormDialog with >= 60s cadence note, maxTargetsPerRun, and retentionDays", async () => {
    const user = userEvent.setup();
    mockCreateSchedule.mockResolvedValueOnce({
      id: 77,
      name: "DB Diag Sweep",
      description: "",
      jobKind: "db_diagnostics_sweep",
      cronExpr: "*/1 * * * *",
      timezone: "UTC",
      enabled: true,
      isGlobal: true,
      scopeEnvironmentId: null,
      scopeOwnerId: null,
      owningTeamId: null,
      configJson: { maxTargetsPerRun: 25, retentionDays: 14 },
      status: "idle",
      nextRunAt: "2026-12-13T10:01:00Z",
      lastRunId: null,
      lastRunAt: null,
      lastRunStatus: null,
      lastRunDurationMs: null,
      lastError: null,
      version: 1,
      createdByUserId: 1,
      updatedByUserId: null,
      createdAt: "2026-12-13T10:00:00Z",
      updatedAt: "2026-12-13T10:00:00Z",
    });

    const onSaved = vi.fn();
    renderWithProviders(
      <ScheduleFormDialog
        open
        onOpenChange={vi.fn()}
        editing={null}
        isAdmin
        environments={[
          {
            id: 1,
            name: "Production",
            slug: "prod",
            tier: "production",
            description: "",
            createdAt: "",
          },
        ]}
        teams={[]}
        owners={[]}
        onSaved={onSaved}
      />,
    );

    await user.type(screen.getByTestId("schedule-name-input"), "DB Diag Sweep");
    await user.selectOptions(
      screen.getByTestId("schedule-kind-select"),
      "db_diagnostics_sweep",
    );

    // Minimum cadence hint must indicate 1 minute (>= 60s)
    expect(screen.getByTestId("schedule-form-dialog")).toHaveTextContent(
      /Minimum cadence: 1 minute/i,
    );

    const maxInput = screen.getByTestId("schedule-db-diag-max-targets-input");
    const retInput = screen.getByTestId("schedule-db-diag-retention-days-input");
    await user.clear(maxInput);
    await user.type(maxInput, "25");
    await user.clear(retInput);
    await user.type(retInput, "14");
    await user.click(screen.getByTestId("schedule-is-global-checkbox"));
    await user.click(screen.getByTestId("schedule-form-submit"));

    await waitFor(() => {
      expect(mockCreateSchedule).toHaveBeenCalledWith(
        expect.objectContaining({
          jobKind: "db_diagnostics_sweep",
          configJson: { maxTargetsPerRun: 25, retentionDays: 14 },
        }),
      );
    });
  });

  it("renders Diagnostics link in DatabaseTable only on active mysql/tidb/postgresql database_instance rows", () => {
    const base: ResourceListViewModel = {
      id: 1,
      resourceType: "database_instance",
      resourceSubtype: "mysql",
      name: "mysql-1",
      displayName: "mysql-1",
      environmentId: 1,
      environmentName: "Production",
      ownerId: 1,
      ownerName: "DBA",
      lifecycleStatus: "running",
      healthStatus: "healthy",
      source: "manual",
      externalId: "",
      labels: {},
      isArchived: false,
      archivedAt: null,
      archivedBy: null,
      archiveReason: null,
      createdAt: "2026-12-13T00:00:00Z",
      updatedAt: "2026-12-13T00:00:00Z",
    };

    const rows: ResourceListViewModel[] = [
      base,
      { ...base, id: 2, name: "redis-1", displayName: "redis-1", resourceSubtype: "redis" },
      { ...base, id: 3, name: "pg-archived", displayName: "pg-archived", resourceSubtype: "postgresql", isArchived: true },
      { ...base, id: 4, name: "cluster-1", displayName: "cluster-1", resourceType: "database_cluster" },
    ];

    renderWithProviders(<DatabaseTable resources={rows} />);

    expect(
      screen.getByTestId("database-row-diagnostics-link-1"),
    ).toHaveAttribute("href", "/databases/1/diagnostics");
    expect(
      screen.queryByTestId("database-row-diagnostics-link-2"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("database-row-diagnostics-link-3"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("database-row-diagnostics-link-4"),
    ).not.toBeInTheDocument();
  });

  it("clears cached probe result on credential rotation and blocks modal dismiss while credential submit is in-flight", async () => {
    const user = userEvent.setup();
    let resolveRotate!: (cred: DBDiagCredential) => void;
    mockTestCred.mockResolvedValueOnce({
      credentialId: 5,
      reachable: true,
      flavor: "mysql",
      version: "8.4.2",
      galeraActive: false,
      capabilities: {
        sessions: "available",
        locks: "available",
        replication: "available",
        deadlocks: "available",
        slowDigests: "available",
        galera: "unsupported",
      },
      overprivileged: false,
      warnings: [],
      testedAt: "2026-12-13T10:00:00Z",
      errorCode: null,
      errorSummary: null,
    });
    mockUpdateCred.mockImplementationOnce(
      () =>
        new Promise<DBDiagCredential>((resolve) => {
          resolveRotate = resolve;
        }),
    );

    renderWithProviders(<DBDiagnosticsSettingsPage />);
    expect(await screen.findByTestId("db-diag-cred-row-5")).toBeInTheDocument();

    await user.click(screen.getByTestId("db-diag-cred-test-5"));
    expect(
      await screen.findByTestId("db-diag-cred-probe-result-5"),
    ).toHaveTextContent("MySQL 8.4.2");

    // Rotate credential DSN
    await user.click(screen.getByTestId("db-diag-cred-edit-5"));
    await user.type(
      screen.getByTestId("db-diag-cred-dsn-input"),
      "ro2:NewSecret@tcp(10.0.0.22:3306)/?tls=true",
    );
    await user.click(screen.getByTestId("db-diag-cred-submit"));

    // Escape and close button must NOT dismiss dialog while submit is in-flight
    await user.keyboard("{Escape}");
    const closeBtn = document.querySelector<HTMLButtonElement>(
      '[data-slot="dialog-close"]',
    );
    if (closeBtn) await user.click(closeBtn);
    expect(screen.getByTestId("db-diag-cred-dialog")).toBeInTheDocument();

    mockListCreds.mockResolvedValueOnce({
      items: [{ ...sampleCredential, version: 2 }],
    });
    resolveRotate({ ...sampleCredential, version: 2 });

    await waitFor(() => {
      expect(
        screen.queryByTestId("db-diag-cred-dialog"),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.queryByTestId("db-diag-cred-probe-result-5"),
    ).not.toBeInTheDocument();
  });

  it("emits clearRemediationCredential when editing a bound target and choosing None", async () => {
    const user = userEvent.setup();
    const boundTarget: DBDiagTarget = {
      ...sampleTarget,
      remediationCredentialId: 6,
      remediationCredentialName: "prod-mysql-kill",
    };
    mockListCreds.mockResolvedValue({
      items: [
        sampleCredential,
        {
          ...sampleCredential,
          id: 6,
          name: "prod-mysql-kill",
          credentialKind: "remediation_kill",
        },
      ],
    });
    mockListTargets.mockResolvedValue({ items: [boundTarget] });
    mockUpdateTarget.mockResolvedValueOnce({
      ...boundTarget,
      remediationCredentialId: null,
      remediationCredentialName: null,
      version: 2,
    });

    renderWithProviders(<DBDiagnosticsSettingsPage />);
    await user.click(screen.getByTestId("db-diag-settings-tab-targets"));
    await user.click(await screen.findByTestId("db-diag-target-edit-9"));

    // Select "None (read-only diagnostics)" -> empty value
    await user.selectOptions(
      screen.getByTestId("db-diag-target-rem-cred-select"),
      "",
    );
    await user.click(screen.getByTestId("db-diag-target-submit"));

    await waitFor(() => {
      expect(mockUpdateTarget).toHaveBeenCalledTimes(1);
    });
    const payload = mockUpdateTarget.mock.calls[0]?.[1];
    expect(payload?.clearRemediationCredential).toBe(true);
    expect(payload?.remediationCredentialId).toBeUndefined();
  });

  it("evicts cached gen-1 target diagnostics under production staleTime (10s) on rebind", async () => {
    const user = userEvent.setup();
    const prodQueryClient = createAppQueryClient();
    prodQueryClient.setQueryData(dbDiagnosticsQueryKeys.overview(22), {
      resourceId: 22,
      targetGeneration: 1,
    });
    expect(
      prodQueryClient.getQueryData(dbDiagnosticsQueryKeys.overview(22)),
    ).toEqual({ resourceId: 22, targetGeneration: 1 });

    mockUpdateTarget.mockResolvedValueOnce({
      ...sampleTarget,
      targetGeneration: 2,
      version: 2,
    });

    render(
      <QueryClientProvider client={prodQueryClient}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter>
            <DBDiagnosticsSettingsPage />
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByTestId("db-diag-settings-tab-targets"));
    await user.click(await screen.findByTestId("db-diag-target-rebind-9"));

    await waitFor(() => {
      expect(
        prodQueryClient.getQueryData(dbDiagnosticsQueryKeys.overview(22)),
      ).toBeUndefined();
    });
  });

  it("loads page-2 resources via listAllResources and resolves typed fallback resource engine on async load", async () => {
    const user = userEvent.setup();
    const pgCred: DBDiagCredential = {
      ...sampleCredential,
      id: 12,
      name: "prod-pg-ro",
      engine: "postgresql",
    };
    mockListCreds.mockResolvedValue({ items: [sampleCredential, pgCred] });

    let resolveResources!: (items: Resource[]) => void;
    mockListAllResources.mockImplementationOnce(
      () =>
        new Promise<Resource[]>((resolve) => {
          resolveResources = resolve;
        }),
    );

    renderWithProviders(<DBDiagnosticsSettingsPage />);
    await user.click(screen.getByTestId("db-diag-settings-tab-targets"));
    await user.click(await screen.findByTestId("db-diag-target-create-button"));

    // While listAllResources is pending, type PostgreSQL resource ID 205 in fallback input
    const fallbackInput = await screen.findByTestId(
      "db-diag-target-resource-input",
    );
    await user.type(fallbackInput, "205");
    expect(screen.getByTestId("db-diag-target-engine-select")).toHaveValue(
      "mysql",
    );

    // Resolve >100 resources including page-2 PostgreSQL resource #205
    const pageOneAndTwo: Resource[] = Array.from({ length: 105 }, (_, i) => ({
      id: 101 + i,
      resourceType: "database_instance",
      resourceSubtype: i === 104 ? "postgresql" : "mysql",
      name: i === 104 ? "prod-pg-205" : `prod-mysql-${101 + i}`,
      displayName: i === 104 ? "prod-pg-205" : `prod-mysql-${101 + i}`,
      environmentId: 1,
      ownerId: 2,
      lifecycleStatus: "running",
      healthStatus: "healthy",
      source: "manual",
      externalId: "",
      labels: {},
      archivedAt: null,
      archivedBy: null,
      archiveReason: null,
      createdAt: "",
      updatedAt: "",
    }));
    resolveResources(pageOneAndTwo);

    // Engine must automatically resolve to postgresql and resource #205 must be available in select
    await waitFor(() => {
      expect(screen.getByTestId("db-diag-target-engine-select")).toHaveValue(
        "postgresql",
      );
    });
    expect(
      screen.getByTestId("db-diag-target-resource-select"),
    ).toHaveValue("205");
    expect(
      screen.getByTestId("db-diag-target-diag-cred-select"),
    ).toHaveTextContent("prod-pg-ro");
  });

  it("validates thresholds: rejects blank input, accepts warning-only (critical=0), and rejects inverted positive thresholds", async () => {
    const user = userEvent.setup();
    mockCreateTarget.mockResolvedValueOnce({
      ...sampleTarget,
      id: 11,
      thresholds: {
        ...DEFAULT_DB_DIAG_THRESHOLDS,
        lockWaitWarningMs: 5000,
        lockWaitCriticalMs: 0,
      },
    });

    renderWithProviders(<DBDiagnosticsSettingsPage />);
    await user.click(screen.getByTestId("db-diag-settings-tab-targets"));
    await user.click(await screen.findByTestId("db-diag-target-create-button"));

    await user.selectOptions(
      screen.getByTestId("db-diag-target-diag-cred-select"),
      "5",
    );

    const warnInput = screen.getByTestId("db-diag-threshold-lockWaitWarningMs");
    const critInput = screen.getByTestId("db-diag-threshold-lockWaitCriticalMs");

    // 1. Blank threshold input must be rejected (never coerced to 0)
    await user.clear(critInput);
    await user.click(screen.getByTestId("db-diag-target-submit"));
    expect(
      await screen.findByTestId("db-diag-target-form-error"),
    ).toHaveTextContent(/non-negative integers/i);
    expect(mockCreateTarget).not.toHaveBeenCalled();

    // 2. Inverted positive thresholds (warn=40000 > crit=30000) must be rejected
    await user.clear(warnInput);
    await user.type(warnInput, "40000");
    await user.type(critInput, "30000");
    await user.click(screen.getByTestId("db-diag-target-submit"));
    expect(
      await screen.findByTestId("db-diag-target-form-error"),
    ).toHaveTextContent(/warning must not exceed critical/i);
    expect(mockCreateTarget).not.toHaveBeenCalled();

    // 3. Warning-only config (warn=5000, crit=0) must be ACCEPTED
    await user.clear(warnInput);
    await user.type(warnInput, "5000");
    await user.clear(critInput);
    await user.type(critInput, "0");
    await user.click(screen.getByTestId("db-diag-target-submit"));

    await waitFor(() => {
      expect(mockCreateTarget).toHaveBeenCalledWith(
        expect.objectContaining({
          thresholds: expect.objectContaining({
            lockWaitWarningMs: 5000,
            lockWaitCriticalMs: 0,
          }),
        }),
      );
    });
  });

  it("blocks target dialog X close and Escape during in-flight submit and ignores stale late replies", async () => {
    const user = userEvent.setup();
    let resolveUpdate!: (target: DBDiagTarget) => void;
    mockUpdateTarget.mockImplementationOnce(
      () =>
        new Promise<DBDiagTarget>((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    const onOpenChange = vi.fn();
    const onSaved = vi.fn();
    const { DBDiagTargetDialog } = await import(
      "@/components/settings/db-diagnostics/db-diag-target-dialog"
    );

    const targetB: DBDiagTarget = {
      ...sampleTarget,
      id: 10,
      resourceId: 23,
      resourceName: "prod-mysql-02",
    };

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagTargetDialog
            open
            onOpenChange={onOpenChange}
            editing={sampleTarget}
            credentials={[sampleCredential]}
            databaseInstances={[]}
            onSaved={onSaved}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByTestId("db-diag-target-submit"));

    // Escape and top-right X button must not dismiss while submit is in-flight
    await user.keyboard("{Escape}");
    const closeBtn = document.querySelector<HTMLButtonElement>(
      '[data-slot="dialog-close"]',
    );
    expect(closeBtn).not.toBeNull();
    await user.click(closeBtn!);
    expect(onOpenChange).not.toHaveBeenCalled();

    // Switch dialog to target B before target A's late reply arrives
    rerender(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <DBDiagTargetDialog
            open
            onOpenChange={onOpenChange}
            editing={targetB}
            credentials={[sampleCredential]}
            databaseInstances={[]}
            onSaved={onSaved}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("db-diag-target-dialog")).toHaveTextContent(
      "prod-mysql-02",
    );

    resolveUpdate({ ...sampleTarget, version: 2 });
    await waitFor(() => {
      expect(screen.getByTestId("db-diag-target-submit")).toBeEnabled();
    });
    expect(onSaved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
