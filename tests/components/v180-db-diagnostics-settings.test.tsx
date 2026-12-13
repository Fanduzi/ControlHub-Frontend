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
  listResources: vi.fn().mockResolvedValue({
    items: [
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
    ],
    pageInfo: {
      page: 1,
      pageSize: 100,
      totalItems: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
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
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  createDBDiagnosticCredential,
  createDBDiagnosticTarget,
  listDBDiagnosticCredentials,
  listDBDiagnosticTargets,
  testDBDiagnosticCredential,
  updateDBDiagnosticTarget,
} from "@/services/db-diagnostics";
import { createScheduledJob } from "@/services/schedules";
import {
  DEFAULT_DB_DIAG_THRESHOLDS,
  type DBDiagCredential,
  type DBDiagTarget,
} from "@/types/db-diagnostics";
import type { ResourceListViewModel } from "@/types/view-models";

const mockListCreds = vi.mocked(listDBDiagnosticCredentials);
const mockCreateCred = vi.mocked(createDBDiagnosticCredential);
const mockTestCred = vi.mocked(testDBDiagnosticCredential);
const mockListTargets = vi.mocked(listDBDiagnosticTargets);
const mockCreateTarget = vi.mocked(createDBDiagnosticTarget);
const mockUpdateTarget = vi.mocked(updateDBDiagnosticTarget);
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

    // 422 overprivileged surfaces controlled localized error banner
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
});
