import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const roleState = vi.hoisted(() => ({ isAdmin: true as boolean | null }));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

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

vi.mock("@/lib/router", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/providers/environment-provider", () => ({
  useEnvironment: () => ({ environments: [], currentEnvironmentId: "" }),
}));

vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: () => ({
    loading: false,
    authenticated: true,
    identity: {
      userId: 10,
      email: "admin@example.com",
      role: "admin",
      displayName: "Admin",
    },
  }),
}));

vi.mock("@/services/machine-principals", () => ({
  listOwnMachinePrincipals: vi.fn().mockResolvedValue({ items: [] }),
  createOwnMachinePrincipal: vi.fn(),
  revokeOwnMachineCredential: vi.fn(),
}));

vi.mock("@/services/v110-mcp", () => ({
  getMCPCapabilities: vi.fn().mockResolvedValue({
    principalId: 0,
    personalOwnerId: 10,
    grantedScopes: ["governed-select"],
    nonProdSqlOnly: true,
    allowedActions: [
      {
        action: "schema_diff",
        toolName: "diff_database_schema",
        requiredScope: "governed-select",
        enabled: true,
      },
    ],
    hardDeniedActions: [
      {
        action: "change.approve",
        reason: "Two-person human approval and separation of duties are strictly enforced in ControlHub Console.",
      },
      {
        action: "change.sql_execution.admit",
        reason: "Managed SQL DML/DDL execution requires human approval and fresh Step-Up TOTP in ControlHub Console.",
      },
    ],
    disclaimer:
      "Capabilities reflect granted credential scopes only and never imply access to specific CMDB resources, databases, or production targets.",
  }),
}));

vi.mock("@/services/query-disclosure", () => ({
  listDisclosurePolicies: vi.fn().mockResolvedValue({ items: [] }),
  createDisclosurePolicy: vi.fn(),
  updateDisclosurePolicy: vi.fn(),
  deleteDisclosurePolicy: vi.fn(),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: {
      page: 1,
      pageSize: 25,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
}));

const listChangeSqlPrechecksMock = vi.hoisted(() => vi.fn());
const listDBExecutionCredentialsMock = vi.hoisted(() => vi.fn());

vi.mock("@/services/change-sql-prechecks", () => ({
  listChangeSqlPrechecks: (...args: unknown[]) =>
    listChangeSqlPrechecksMock(...args),
}));

vi.mock("@/services/sql-execution", async () => {
  const actual = await vi.importActual<typeof import("@/services/sql-execution")>(
    "@/services/sql-execution",
  );
  return {
    ...actual,
    listDBExecutionCredentials: (...args: unknown[]) =>
      listDBExecutionCredentialsMock(...args),
    compileChangeSQLExecutionPlan: vi.fn(),
  };
});

import { Sidebar } from "@/components/app-shell/sidebar";
import {
  defaultSqlExecModeForChange,
  SqlExecPlanCard,
} from "@/components/changes/sql-execution/sql-exec-plan-card";
import { ExecuteErrorPanel } from "@/components/query/worksheet-panels/worksheet-feedback-panels";
import { MachinePersonalTokens } from "@/components/settings/machine-personal-tokens";
import { QueryDisclosureSettings } from "@/components/settings/query-disclosure-settings";
import { credentialStateLabel } from "@/lib/query-target-display";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { QueryExecuteError } from "@/services/query-executions";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { ChangeRequest } from "@/types/change";

describe("v1.10.2 dogfood polish regressions (A1–A6)", () => {
  beforeEach(() => {
    roleState.isAdmin = true;
    listChangeSqlPrechecksMock.mockReset();
    listDBExecutionCredentialsMock.mockReset();
  });

  it("A1: renders compact single-line expanded sidebar links with description in title attribute", () => {
    render(
      <IntlProvider locale="zh-CN" messages={zhMessages}>
        <Sidebar pathname="/databases" collapsed={false} />
      </IntlProvider>,
    );

    const databasesLink = screen.getByRole("link", {
      name: zhMessages.navigation.databases.title,
    });
    expect(databasesLink).toHaveTextContent(zhMessages.navigation.databases.title);
    expect(databasesLink.textContent).not.toContain(
      zhMessages.navigation.databases.description,
    );
    expect(databasesLink).toHaveAttribute(
      "title",
      zhMessages.navigation.databases.description,
    );
  });

  it("A2: shows direct disclosure settings link for admins and safe guidance for non-admins on query_result_disclosure_blocked", () => {
    const error = new QueryExecuteError(
      403,
      "query_result_disclosure_blocked",
      "raw backend detail must not leak",
    );

    const { rerender } = render(
      <IntlProvider locale="zh-CN" messages={zhMessages}>
        <ExecuteErrorPanel
          error={error}
          onRetry={vi.fn()}
          targetId={42}
          targetEngine="mysql"
          isSqlInsertTarget={true}
          database="orders_db"
          schema={null}
        />
      </IntlProvider>,
    );

    const link = screen.getByTestId("query-error-configure-disclosure");
    expect(link).toHaveAttribute(
      "href",
      "/settings/query-disclosure-policies?targetId=42&catalog=1&database=orders_db",
    );
    expect(screen.getByTestId("query-error-disclosure-hint")).toHaveTextContent(
      zhMessages.queryWorkbench.error.disclosureBlockedAdminHint,
    );

    roleState.isAdmin = false;
    rerender(
      <IntlProvider locale="zh-CN" messages={zhMessages}>
        <ExecuteErrorPanel
          error={error}
          onRetry={vi.fn()}
          targetId={42}
          targetEngine="mysql"
          isSqlInsertTarget={true}
          database="orders_db"
          schema={null}
        />
      </IntlProvider>,
    );

    expect(
      screen.queryByTestId("query-error-configure-disclosure"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("query-error-disclosure-hint")).toHaveTextContent(
      zhMessages.queryWorkbench.error.disclosureBlockedNonAdminHint,
    );
  });

  it("A3: resolves missing_metadata and runtime credential states to localized labels instead of raw English", () => {
    const zhLookup = (key: string) => {
      const stateKey = key.replace("credentialStateValues.", "") as keyof typeof zhMessages.queryWorkbench.credentialStateValues;
      return zhMessages.queryWorkbench.credentialStateValues[stateKey];
    };
    expect(credentialStateLabel(zhLookup, "missing_metadata")).toBe(
      "未配置凭据元数据",
    );
    expect(credentialStateLabel(zhLookup, "disabled")).toBe("凭据已禁用");
    expect(credentialStateLabel(zhLookup, "policy_blocked")).toBe(
      "被环境策略阻止",
    );
    expect(credentialStateLabel(zhLookup, "invalid_ref")).toBe("无效的凭据引用");
  });

  it("A4: defaults executionMode by changeType/engine and hydrates precheck database & schema in SqlExecPlanCard", async () => {
    expect(defaultSqlExecModeForChange("database_ddl", "mysql")).toBe(
      "mysql_inplace",
    );
    expect(defaultSqlExecModeForChange("database_ddl", "postgresql")).toBe(
      "pg_safe_ddl",
    );
    expect(defaultSqlExecModeForChange("database_ddl", "tidb")).toBe(
      "tidb_native_ddl",
    );
    expect(
      defaultSqlExecModeForChange("database_ddl", "mysql", [
        "dml_single_tx",
        "mysql_ghost",
      ]),
    ).toBe("mysql_ghost");
    expect(defaultSqlExecModeForChange("database_dml", "postgresql")).toBe(
      "dml_single_tx",
    );

    listDBExecutionCredentialsMock.mockResolvedValue({
      items: [
        {
          id: 9,
          name: "pg-exec",
          resourceId: 30,
          resourceName: "pg-prod",
          engine: "postgresql",
          boundHost: "10.0.0.30",
          boundPort: 5432,
          allowedDatabases: ["other_db", "billing_db"],
          allowedModes: ["dml_single_tx", "pg_safe_ddl"],
          maxDmlRowsPerChange: 10000,
          keyId: "v1",
          enabled: true,
          version: 1,
          policyVersion: 1,
          createdByUserId: 1,
          updatedByUserId: null,
          rotatedAt: "2026-12-16T00:00:00Z",
          createdAt: "2026-12-16T00:00:00Z",
          updatedAt: "2026-12-16T00:00:00Z",
        },
      ],
    });
    listChangeSqlPrechecksMock.mockResolvedValue({
      items: [
        {
          id: 77,
          changeRequestId: 500,
          changeSpecSha256: "a".repeat(64),
          engine: "postgresql",
          targetResourceId: 30,
          targetEnvironmentTier: "staging",
          databaseName: "billing_db",
          schemaName: "finance",
          sqlText: "ALTER TABLE finance.invoices ADD COLUMN note text;",
          sqlSha256: "b".repeat(64),
          statementCount: 1,
          riskLevel: "low",
          hasCriticalFindings: false,
          findingsTruncated: false,
          findings: [],
          liveCheckStatus: "succeeded",
          impact: null,
          createdByUserId: 10,
          createdAt: "2026-12-16T00:00:00Z",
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

    const change: ChangeRequest = {
      id: 500,
      changeKey: "CHG-2026-0500",
      title: "Add invoice note column",
      description: "DDL change",
      changeType: "database_ddl",
      executionKind: "managed_sql",
      riskLevel: "medium",
      status: "draft",
      resourceId: 30,
      scopeEnvironmentId: 2,
      scopeOwnerId: 1,
      owningTeamId: 1,
      plannedStartAt: null,
      plannedEndAt: null,
      rollbackPlan: null,
      specSha256: "a".repeat(64),
      latestSqlPrecheck: {
        id: 77,
        engine: "postgresql",
        sqlSha256: "b".repeat(64),
        statementCount: 1,
        riskLevel: "low",
        hasCriticalFindings: false,
        findingCount: 0,
        liveCheckStatus: "succeeded",
        targetResourceId: 30,
        createdByUserId: 10,
        createdAt: "2026-12-16T00:00:00Z",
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
      createdAt: "2026-12-16T00:00:00Z",
      updatedAt: "2026-12-16T00:00:00Z",
    };

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={enMessages}>
          <SqlExecPlanCard
            change={change}
            plans={[]}
            plansLoading={false}
            canMutate={true}
            isAdmin={true}
            onPlanCompiled={vi.fn()}
          />
        </IntlProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("sql-exec-plan-mode-select")).toHaveValue(
        "pg_safe_ddl",
      );
      expect(screen.getByTestId("sql-exec-plan-database-input")).toHaveValue(
        "billing_db",
      );
      expect(screen.getByTestId("sql-exec-plan-schema-input")).toHaveValue(
        "finance",
      );
    });
  });

  it("A5: localizes MCP Capabilities disclaimer and hard-denied reasons in Chinese", async () => {
    render(
      <IntlProvider locale="zh-CN" messages={zhMessages}>
        <MachinePersonalTokens />
      </IntlProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("mcp-capabilities-matrix")).toHaveTextContent(
        "能力矩阵仅反映凭证已授予的权限范围",
      );
    });
    expect(screen.getByTestId("mcp-capabilities-matrix")).toHaveTextContent(
      "双人人工审批与职责分离红线严格限定在 ControlHub Web 控制台内执行",
    );
    expect(screen.getByTestId("mcp-capabilities-matrix")).not.toHaveTextContent(
      "Capabilities reflect granted credential scopes only",
    );
  });

  it("A6: sorts ready targets first and toggles ready-only filter in QueryDisclosureSettings", async () => {
    const user = userEvent.setup();
    const unreadyTarget = buildQueryTarget({
      resourceId: 101,
      displayName: "Unready Staging DB",
      readiness: "credential_required",
    });
    const readyTarget = buildQueryTarget({
      resourceId: 102,
      displayName: "Ready Prod MySQL",
      readiness: "ready",
    });

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryDisclosureSettings
          targets={[unreadyTarget, readyTarget]}
          pageInfo={{
            page: 1,
            pageSize: 25,
            totalItems: 2,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          }}
        />
      </IntlProvider>,
    );

    await waitFor(() => {
      const options = screen.getAllByRole("option");
      expect(options[0]).toHaveTextContent("Ready Prod MySQL");
      expect(options[1]).toHaveTextContent("Unready Staging DB");
    });

    await user.click(screen.getByTestId("disclosure-ready-only-toggle"));
    const filteredOptions = screen.getAllByRole("option");
    expect(filteredOptions).toHaveLength(1);
    expect(filteredOptions[0]).toHaveTextContent("Ready Prod MySQL");
  });
});
