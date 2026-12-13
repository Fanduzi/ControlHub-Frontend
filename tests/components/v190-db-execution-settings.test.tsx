import { QueryClientProvider } from "@tanstack/react-query";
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

vi.mock("@/services/sql-execution", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/sql-execution")
  >("@/services/sql-execution");
  return {
    ...actual,
    listDBExecutionCredentials: vi.fn(),
    createDBExecutionCredential: vi.fn(),
    updateDBExecutionCredential: vi.fn(),
    deleteDBExecutionCredential: vi.fn(),
    testDBExecutionCredential: vi.fn(),
    listDBDDLRunners: vi.fn(),
    createDBDDLRunner: vi.fn(),
    updateDBDDLRunner: vi.fn(),
    rotateDBDDLRunnerToken: vi.fn(),
    deleteDBDDLRunner: vi.fn(),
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
    {
      id: 35,
      resourceType: "database_instance",
      resourceSubtype: "postgresql",
      name: "prod-pg-01",
      displayName: "prod-pg-01",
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

import { DBExecutionSettingsPage } from "@/components/settings/db-execution/db-execution-settings-page";
import { createAppQueryClient } from "@/lib/query-client";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import { listAllResources } from "@/services/resources";
import {
  createDBDDLRunner,
  createDBExecutionCredential,
  deleteDBDDLRunner,
  deleteDBExecutionCredential,
  listDBDDLRunners,
  listDBExecutionCredentials,
  rotateDBDDLRunnerToken,
  testDBExecutionCredential,
  updateDBDDLRunner,
  updateDBExecutionCredential,
} from "@/services/sql-execution";
import type { Resource } from "@/types/resource";
import type { DBDDLRunner, DBExecCredential } from "@/types/sql-execution";

const mockListCreds = vi.mocked(listDBExecutionCredentials);
const mockCreateCred = vi.mocked(createDBExecutionCredential);
const mockUpdateCred = vi.mocked(updateDBExecutionCredential);
const mockDeleteCred = vi.mocked(deleteDBExecutionCredential);
const mockTestCred = vi.mocked(testDBExecutionCredential);
const mockListRunners = vi.mocked(listDBDDLRunners);
const mockCreateRunner = vi.mocked(createDBDDLRunner);
const mockUpdateRunner = vi.mocked(updateDBDDLRunner);
const mockRotateRunner = vi.mocked(rotateDBDDLRunnerToken);
const mockDeleteRunner = vi.mocked(deleteDBDDLRunner);
const mockListAllResources = vi.mocked(listAllResources);

const SAMPLE_CRED: DBExecCredential = {
  id: 12,
  name: "prod-orders-exec",
  resourceId: 22,
  resourceName: "prod-mysql-01",
  engine: "mysql",
  boundHost: "10.0.0.22",
  boundPort: 3306,
  allowedDatabases: ["orders_db"],
  allowedModes: ["dml_single_tx", "mysql_ghost"],
  maxDmlRowsPerChange: 25000,
  keyId: "v1-primary",
  enabled: true,
  version: 2,
  policyVersion: 3,
  createdByUserId: 1,
  updatedByUserId: null,
  rotatedAt: "2026-12-13T08:00:00Z",
  createdAt: "2026-12-13T08:00:00Z",
  updatedAt: "2026-12-13T08:00:00Z",
};

const SAMPLE_RUNNER: DBDDLRunner = {
  id: 7,
  name: "prod-ddl-runner-01",
  runnerKey: "runner-us-east-01",
  scopeEnvironmentId: 1,
  allowedResourceIds: [22],
  allowedModes: ["mysql_ghost", "binlogviz_flashback"],
  pinnedImageDigest: "sha256:abcdef1234567890",
  toolVersions: {
    runnerVersion: "1.9.0",
    ghOstVersion: "1.1.7",
    binlogvizVersion: "0.9.4",
  },
  lastHeartbeatAt: "2026-12-13T09:50:00Z",
  status: "active",
  version: 1,
  createdByUserId: 1,
  updatedByUserId: null,
  createdAt: "2026-12-13T08:00:00Z",
  updatedAt: "2026-12-13T09:50:00Z",
};

function renderPage() {
  return render(
    <QueryClientProvider client={createAppQueryClient()}>
      <IntlProvider locale="en" messages={enMessages}>
        <MemoryRouter>
          <DBExecutionSettingsPage />
        </MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.9.0 /settings/db-execution Admin Settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockUseAdminRole.mockReturnValue(true);
    mockListCreds.mockResolvedValue({ items: [SAMPLE_CRED] });
    mockListRunners.mockResolvedValue({ items: [SAMPLE_RUNNER] });
  });

  it("denies non-admin access and disables all admin API queries", () => {
    mockUseAdminRole.mockReturnValue(false);
    renderPage();

    expect(screen.getByTestId("db-exec-settings-restricted")).toBeVisible();
    expect(mockListCreds).not.toHaveBeenCalled();
    expect(mockListRunners).not.toHaveBeenCalled();
    expect(mockListAllResources).not.toHaveBeenCalled();
  });

  it("manages execution credentials (create with engine derivation, probe, edit/rotate with expectedVersion, 409 in-use delete, and zero secret storage)", async () => {
    const user = userEvent.setup();
    const secretDsn = "execuser:supersecret@tcp(10.0.0.35:5432)/billing_db?sslmode=verify-full";

    mockCreateCred.mockResolvedValueOnce({
      ...SAMPLE_CRED,
      id: 13,
      name: "prod-pg-exec",
      resourceId: 35,
      resourceName: "prod-pg-01",
      engine: "postgresql",
      allowedDatabases: ["billing_db"],
      allowedModes: ["dml_single_tx", "pg_safe_ddl"],
    });
    mockTestCred.mockResolvedValueOnce({
      credentialId: 12,
      reachable: true,
      engine: "mysql",
      serverFlavor: "mysql",
      engineVersion: "8.0.40",
      boundHost: "10.0.0.22",
      boundPort: 3306,
      testedAt: "2026-12-13T10:00:00Z",
    });
    mockUpdateCred.mockResolvedValueOnce({
      ...SAMPLE_CRED,
      version: 3,
      policyVersion: 4,
    });
    mockDeleteCred.mockRejectedValueOnce(
      new ApiError(409, "in use", undefined, "db_exec_credential_in_use"),
    );

    renderPage();

    expect(await screen.findByTestId("db-exec-cred-row-12")).toBeVisible();
    expect(screen.getByTestId("db-exec-cred-row-12")).toHaveTextContent(
      "Policy v3",
    );
    expect(screen.getByTestId("db-exec-cred-row-12")).toHaveTextContent(
      "10.0.0.22:3306",
    );

    // Probe connectivity
    await user.click(screen.getByTestId("db-exec-cred-test-12"));
    expect(
      await screen.findByTestId("db-exec-cred-probe-result-12"),
    ).toHaveTextContent("mysql 8.0.40");

    // Create credential bound to PostgreSQL resource #35 -> derives engine automatically
    await user.click(screen.getByTestId("db-exec-cred-create-button"));
    expect(await screen.findByTestId("db-exec-cred-dialog")).toBeVisible();
    await user.type(screen.getByTestId("db-exec-cred-name-input"), "prod-pg-exec");
    await user.selectOptions(
      screen.getByTestId("db-exec-cred-resource-select"),
      "35",
    );
    expect(screen.getByTestId("db-exec-cred-engine-select")).toHaveValue(
      "postgresql",
    );
    expect(screen.getByTestId("db-exec-cred-engine-select")).toBeDisabled();
    await user.type(screen.getByTestId("db-exec-cred-dbs-input"), "billing_db");
    await user.click(screen.getByTestId("db-exec-cred-mode-pg_safe_ddl"));
    await user.type(screen.getByTestId("db-exec-cred-dsn-input"), secretDsn);
    await user.click(screen.getByTestId("db-exec-cred-submit"));

    await waitFor(() => {
      expect(mockCreateCred).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "prod-pg-exec",
          resourceId: 35,
          engine: "postgresql",
          allowedDatabases: ["billing_db"],
          allowedModes: ["dml_single_tx", "pg_safe_ddl"],
          dsn: secretDsn,
        }),
      );
    });

    // Edit sends expectedVersion
    await user.click(screen.getByTestId("db-exec-cred-edit-12"));
    await user.click(screen.getByTestId("db-exec-cred-submit"));
    await waitFor(() => {
      expect(mockUpdateCred).toHaveBeenCalledWith(
        12,
        expect.objectContaining({ expectedVersion: 2 }),
      );
    });

    // Delete 409 db_exec_credential_in_use surfaces controlled error copy
    await user.click(screen.getByTestId("db-exec-cred-delete-12"));
    await user.click(screen.getByTestId("db-exec-cred-delete-confirm"));
    expect(
      await screen.findByTestId("db-exec-settings-error"),
    ).toHaveTextContent("cannot be deleted");

    // Zero secrets ever stored in browser storage
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("registers and rotates external DDL runner revealing one-time chdr_* token once, edits status, handles 409 in-use delete, and stores zero browser secrets", async () => {
    const user = userEvent.setup();
    const oneTimeToken = `chdr_${"f".repeat(64)}`;
    const rotatedToken = `chdr_${"9".repeat(64)}`;

    mockCreateRunner.mockResolvedValueOnce({
      runner: { ...SAMPLE_RUNNER, id: 8, name: "prod-ddl-runner-02" },
      token: oneTimeToken,
    });
    mockRotateRunner.mockResolvedValueOnce({
      runner: { ...SAMPLE_RUNNER, version: 2 },
      token: rotatedToken,
      previousTokenExpiresAt: "2026-12-13T10:15:00Z",
    });
    mockUpdateRunner.mockResolvedValueOnce({
      ...SAMPLE_RUNNER,
      status: "draining",
      version: 2,
    });
    mockDeleteRunner.mockRejectedValueOnce(
      new ApiError(409, "runner in use", undefined, "db_ddl_runner_in_use"),
    );

    renderPage();

    await user.click(screen.getByTestId("db-exec-settings-tab-runners"));
    expect(await screen.findByTestId("db-ddl-runner-row-7")).toBeVisible();
    expect(screen.getByTestId("db-ddl-runner-ghost-7")).toHaveTextContent(
      "gh-ost 1.1.7",
    );
    expect(screen.getByTestId("db-ddl-runner-binlogviz-7")).toHaveTextContent(
      "binlogviz 0.9.4",
    );

    // Register runner -> shows one-time chdr_* token modal, clears cleanly on close
    await user.click(screen.getByTestId("db-ddl-runner-create-button"));
    await user.type(
      screen.getByTestId("db-ddl-runner-name-input"),
      "prod-ddl-runner-02",
    );
    await user.click(screen.getByTestId("db-ddl-runner-submit"));

    expect(
      await screen.findByTestId("db-ddl-runner-token-modal"),
    ).toBeVisible();
    expect(screen.getByTestId("db-ddl-runner-token-warning")).toHaveTextContent(
      "Shown once, never stored in browser",
    );
    expect(screen.getByTestId("db-ddl-runner-token-value")).toHaveTextContent(
      oneTimeToken,
    );
    await user.click(screen.getByTestId("db-ddl-runner-token-close"));
    expect(screen.queryByTestId("db-ddl-runner-token-modal")).toBeNull();
    expect(document.body.textContent).not.toContain(oneTimeToken);

    // Rotate token -> reveals new token with grace notice
    await user.click(screen.getByTestId("db-ddl-runner-rotate-7"));
    await user.click(screen.getByTestId("db-ddl-runner-rotate-confirm"));
    expect(
      await screen.findByTestId("db-ddl-runner-token-value"),
    ).toHaveTextContent(rotatedToken);
    await user.click(screen.getByTestId("db-ddl-runner-token-close"));
    expect(document.body.textContent).not.toContain(rotatedToken);

    // Edit status to draining with expectedVersion
    await user.click(screen.getByTestId("db-ddl-runner-edit-7"));
    await user.selectOptions(
      screen.getByTestId("db-ddl-runner-status-select"),
      "draining",
    );
    await user.click(screen.getByTestId("db-ddl-runner-submit"));
    await waitFor(() => {
      expect(mockUpdateRunner).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ status: "draining", expectedVersion: 1 }),
      );
    });

    // Delete 409 db_ddl_runner_in_use
    await user.click(screen.getByTestId("db-ddl-runner-delete-7"));
    await user.click(screen.getByTestId("db-ddl-runner-delete-confirm"));
    expect(
      await screen.findByTestId("db-exec-settings-error"),
    ).toHaveTextContent("drain or revoke");

    // Assert zero browser storage of secrets
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("P1 #3: preserves user-typed runner resource ID [35] when CMDB inventory [22, 35] resolves", async () => {
    const user = userEvent.setup();
    let resolveInstances!: (items: Resource[]) => void;
    mockListAllResources.mockImplementationOnce(
      () =>
        new Promise<Resource[]>((resolve) => {
          resolveInstances = resolve;
        }),
    );
    mockCreateRunner.mockResolvedValueOnce({
      runner: { ...SAMPLE_RUNNER, id: 9, name: "runner-pg-35", allowedResourceIds: [35] },
      token: `chdr_${"a".repeat(64)}`,
    });

    renderPage();

    await user.click(screen.getByTestId("db-exec-settings-tab-runners"));
    await user.click(screen.getByTestId("db-ddl-runner-create-button"));

    expect(
      await screen.findByTestId("db-ddl-runner-resources-loading"),
    ).toBeVisible();
    await user.type(
      screen.getByTestId("db-ddl-runner-resource-ids-input"),
      "35",
    );

    // Now inventory arrives with [22, 35] -> typed 35 MUST be preserved, NOT overwritten with 22
    resolveInstances([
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
      {
        id: 35,
        resourceType: "database_instance",
        resourceSubtype: "postgresql",
        name: "prod-pg-01",
        displayName: "prod-pg-01",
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

    const cb22 = await screen.findByTestId("db-ddl-runner-resource-22");
    const cb35 = screen.getByTestId("db-ddl-runner-resource-35");
    expect(cb22).not.toBeChecked();
    expect(cb35).toBeChecked();

    await user.type(
      screen.getByTestId("db-ddl-runner-name-input"),
      "runner-pg-35",
    );
    await user.click(screen.getByTestId("db-ddl-runner-submit"));

    await waitFor(() => {
      expect(mockCreateRunner).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "runner-pg-35",
          allowedResourceIds: [35],
        }),
      );
    });
  });

  it("P2 #7: blocks delete confirmation dismissal while in-flight in both credentials and runners tabs", async () => {
    const user = userEvent.setup();
    let resolveCredDelete!: () => void;
    mockDeleteCred.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveCredDelete = resolve;
        }),
    );
    let resolveRunnerDelete!: () => void;
    mockDeleteRunner.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveRunnerDelete = resolve;
        }),
    );

    renderPage();

    // Credentials tab delete confirmation blocks Escape while in-flight
    await user.click(await screen.findByTestId("db-exec-cred-delete-12"));
    await user.click(screen.getByTestId("db-exec-cred-delete-confirm"));
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("db-exec-cred-delete-dialog")).toBeVisible();
    resolveCredDelete();
    await waitFor(() => {
      expect(screen.queryByTestId("db-exec-cred-delete-dialog")).toBeNull();
    });

    // Runners tab delete confirmation blocks Escape while in-flight
    await user.click(screen.getByTestId("db-exec-settings-tab-runners"));
    await user.click(await screen.findByTestId("db-ddl-runner-delete-7"));
    await user.click(screen.getByTestId("db-ddl-runner-delete-confirm"));
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("db-ddl-runner-delete-dialog")).toBeVisible();
    resolveRunnerDelete();
    await waitFor(() => {
      expect(screen.queryByTestId("db-ddl-runner-delete-dialog")).toBeNull();
    });
  });
});
