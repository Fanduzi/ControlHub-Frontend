import { IntlProvider } from "use-intl";
import { render, screen, waitFor, within } from "@testing-library/react";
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

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: vi.fn(() => true),
}));

vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: vi.fn(),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn(),
}));

vi.mock("@/services/sql-audit-rules", () => ({
  getSQLAuditRules: vi.fn(),
  updateSQLAuditRules: vi.fn(),
  resetSQLAuditRules: vi.fn(),
}));

vi.mock("@/services/change-sql-prechecks", () => ({
  lintChangeSql: vi.fn(),
}));

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { SqlAuditRulesConsole } from "@/components/settings/sql-audit-rules-console";
import { useAdminRole } from "@/lib/auth-role";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import { lintChangeSql } from "@/services/change-sql-prechecks";
import { listEnvironments } from "@/services/settings";
import {
  getSQLAuditRules,
  resetSQLAuditRules,
  updateSQLAuditRules,
} from "@/services/sql-audit-rules";
import type {
  SQLAuditRuleEffectiveItem,
  SQLAuditRulePolicyResponse,
} from "@/types/sql-audit-rules";

const mockUseAdminRole = vi.mocked(useAdminRole);
const mockUseOperatorSession = vi.mocked(useOperatorSession);
const mockListEnvironments = vi.mocked(listEnvironments);
const mockGetSQLAuditRules = vi.mocked(getSQLAuditRules);
const mockUpdateSQLAuditRules = vi.mocked(updateSQLAuditRules);
const mockResetSQLAuditRules = vi.mocked(resetSQLAuditRules);
const mockLintChangeSql = vi.mocked(lintChangeSql);

const ALL_23_DEFAULT_RULES: readonly SQLAuditRuleEffectiveItem[] = [
  {
    ruleCode: "RCE_FILE_EXFIL",
    category: "security",
    locked: true,
    defaultEnabled: true,
    defaultSeverity: "critical",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "critical",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "PRIVILEGE_ESCALATION",
    category: "security",
    locked: true,
    defaultEnabled: true,
    defaultSeverity: "critical",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "critical",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "SQL_PARSE_ERROR",
    category: "syntax",
    locked: true,
    defaultEnabled: true,
    defaultSeverity: "high",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "high",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DESTRUCTIVE_DROP_DATABASE",
    category: "destructive",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "critical",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "critical",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DESTRUCTIVE_DROP_OR_TRUNCATE",
    category: "destructive",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "critical",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "critical",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DML_MISSING_WHERE",
    category: "destructive",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "critical",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "critical",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DML_TAUTOLOGY_WHERE",
    category: "destructive",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "critical",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "critical",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DDL_LOCK_RISK",
    category: "availability",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "high",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "high",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "MYSQL_EXECUTABLE_COMMENT",
    category: "security",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "high",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "high",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DYNAMIC_SQL_OR_DO_BLOCK",
    category: "security",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "high",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "high",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "MULTI_STATEMENT_DDL_DML_MIX",
    category: "transaction",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "high",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "high",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "LIVE_IMPACT_HIGH_ROWS",
    category: "availability",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "high",
    defaultThresholdInt: 100000,
    minThresholdInt: 1000,
    maxThresholdInt: 100000000,
    enabled: true,
    severity: "high",
    thresholdInt: 100000,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "MULTI_STATEMENT_SCRIPT",
    category: "transaction",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "medium",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "medium",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DDL_DROP_COLUMN_OR_INDEX",
    category: "destructive",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "medium",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "medium",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DML_UNBOUNDED_BATCH",
    category: "availability",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "medium",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "medium",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "LIVE_TARGET_TABLE_MISSING",
    category: "compatibility",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "medium",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "medium",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "SELECT_STAR_OR_MISSING_LIMIT",
    category: "performance",
    locked: false,
    defaultEnabled: true,
    defaultSeverity: "low",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: true,
    severity: "low",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DDL_REQUIRE_PRIMARY_KEY",
    category: "schema",
    locked: false,
    defaultEnabled: false,
    defaultSeverity: "high",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: false,
    severity: "high",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DDL_REQUIRE_TABLE_COMMENT",
    category: "schema",
    locked: false,
    defaultEnabled: false,
    defaultSeverity: "low",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: false,
    severity: "low",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DDL_REQUIRE_COLUMN_COMMENT",
    category: "schema",
    locked: false,
    defaultEnabled: false,
    defaultSeverity: "low",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: false,
    severity: "low",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DDL_REQUIRE_UTF8MB4",
    category: "schema",
    locked: false,
    defaultEnabled: false,
    defaultSeverity: "medium",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: false,
    severity: "medium",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DDL_MAX_INDEXES_PER_TABLE",
    category: "performance",
    locked: false,
    defaultEnabled: false,
    defaultSeverity: "medium",
    defaultThresholdInt: 5,
    minThresholdInt: 1,
    maxThresholdInt: 64,
    enabled: false,
    severity: "medium",
    thresholdInt: 5,
    source: "builtin",
    updatedAt: null,
  },
  {
    ruleCode: "DDL_DISALLOW_FOREIGN_KEY",
    category: "schema",
    locked: false,
    defaultEnabled: false,
    defaultSeverity: "medium",
    defaultThresholdInt: null,
    minThresholdInt: null,
    maxThresholdInt: null,
    enabled: false,
    severity: "medium",
    thresholdInt: null,
    source: "builtin",
    updatedAt: null,
  },
];

function buildPolicy(
  environmentId: number,
  environmentName: string,
  overrides: Partial<
    Record<string, Partial<SQLAuditRuleEffectiveItem>>
  > = {},
): SQLAuditRulePolicyResponse {
  return {
    environmentId,
    environmentName,
    isGlobalDefault: environmentId === 0,
    rules: ALL_23_DEFAULT_RULES.map((rule) => ({
      ...rule,
      ...(overrides[rule.ruleCode] ?? {}),
    })),
  };
}

function renderConsole() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <SqlAuditRulesConsole />
    </IntlProvider>,
  );
}

function makeSession(role: "admin" | "editor" | "viewer") {
  return {
    provided: true,
    liveSession: true,
    loading: false,
    identity: {
      email: `${role}@example.com`,
      displayName: role,
      role,
    },
    features: {},
    securityPolicy: null,
    mfaEnrollmentRequired: false,
    refreshSecurityPolicy: vi.fn().mockResolvedValue(undefined),
    refreshIdentity: vi.fn().mockResolvedValue(undefined),
    updateLocalIdentity: vi.fn(),
  };
}

describe("v1.14.0 SqlAuditRulesConsole (/settings/sql-audit-rules)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAdminRole.mockReturnValue(true);
    mockUseOperatorSession.mockReturnValue(makeSession("admin"));
    mockListEnvironments.mockResolvedValue([
      {
        id: 1,
        name: "Staging",
        slug: "staging",
        tier: "staging",
        description: "Staging env",
        createdAt: "2026-01-01T00:00:00Z",
      },
      {
        id: 2,
        name: "Production",
        slug: "production",
        tier: "production",
        description: "Production env",
        createdAt: "2026-01-01T00:00:00Z",
      },
    ]);
    mockGetSQLAuditRules.mockImplementation(async (envId = 0) => {
      if (envId === 1) {
        return buildPolicy(1, "Staging", {
          DDL_REQUIRE_PRIMARY_KEY: {
            enabled: true,
            severity: "high",
            source: "global_override",
          },
        });
      }
      if (envId === 2) {
        return buildPolicy(2, "Production", {
          DDL_REQUIRE_PRIMARY_KEY: {
            enabled: true,
            severity: "critical",
            source: "environment_override",
          },
          DDL_DISALLOW_FOREIGN_KEY: {
            enabled: true,
            severity: "high",
            source: "environment_override",
          },
        });
      }
      return buildPolicy(0, "Global Default");
    });
  });

  it("renders all 23 rules across Global Default and environment tabs while keeping locked security rules disabled from toggling off or downgrading", async () => {
    const user = userEvent.setup();
    renderConsole();

    const list = await screen.findByTestId("sql-audit-rule-list");
    expect(within(list).getAllByRole("switch")).toHaveLength(23);

    // Locked security rules have shield badges, cannot be toggled off, and block downgrades.
    for (const lockedCode of [
      "RCE_FILE_EXFIL",
      "PRIVILEGE_ESCALATION",
      "SQL_PARSE_ERROR",
    ]) {
      expect(screen.getByTestId(`sql-audit-locked-${lockedCode}`)).toBeInTheDocument();
      const toggle = screen.getByTestId(`sql-audit-toggle-${lockedCode}`);
      expect(toggle).toBeDisabled();
      expect(toggle).toHaveAttribute("aria-checked", "true");
    }

    expect(screen.getByTestId("sql-audit-severity-RCE_FILE_EXFIL")).toBeDisabled();
    expect(
      screen.getByTestId("sql-audit-severity-PRIVILEGE_ESCALATION"),
    ).toBeDisabled();

    // SQL_PARSE_ERROR starts at high: low/medium options are disabled (no downgrade), critical stays available.
    const parseSeverity = screen.getByTestId(
      "sql-audit-severity-SQL_PARSE_ERROR",
    ) as HTMLSelectElement;
    expect(parseSeverity).not.toBeDisabled();
    const parseOptions = Array.from(parseSeverity.options);
    expect(parseOptions.find((o) => o.value === "low")?.disabled).toBe(true);
    expect(parseOptions.find((o) => o.value === "medium")?.disabled).toBe(true);
    expect(parseOptions.find((o) => o.value === "high")?.disabled).toBe(false);
    expect(parseOptions.find((o) => o.value === "critical")?.disabled).toBe(
      false,
    );

    // Switch to Production tab and confirm environment override badge and rule state
    await user.click(await screen.findByTestId("sql-audit-env-tab-2"));

    await waitFor(() => {
      expect(mockGetSQLAuditRules).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(
      await screen.findByTestId("sql-audit-source-DDL_REQUIRE_PRIMARY_KEY"),
    ).toHaveTextContent("Environment override");
    expect(
      screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_PRIMARY_KEY"),
    ).toHaveAttribute("aria-checked", "true");

    // Category filter & search work cleanly
    await user.click(screen.getByTestId("sql-audit-category-schema"));
    expect(within(screen.getByTestId("sql-audit-rule-list")).getAllByRole("switch")).toHaveLength(5);

    await user.type(screen.getByTestId("sql-audit-search"), "utf8mb4");
    expect(within(screen.getByTestId("sql-audit-rule-list")).getAllByRole("switch")).toHaveLength(1);
    expect(screen.getByTestId("sql-audit-rule-DDL_REQUIRE_UTF8MB4")).toBeInTheDocument();
  });

  it("ignores stale responses and aborts superseded requests during rapid environment switching", async () => {
    const user = userEvent.setup();
    let resolveStaging!: (value: SQLAuditRulePolicyResponse) => void;
    let resolveProd!: (value: SQLAuditRulePolicyResponse) => void;
    let stagingSignal: AbortSignal | undefined;

    mockGetSQLAuditRules.mockImplementation((envId = 0, options) => {
      if (envId === 0) {
        return Promise.resolve(buildPolicy(0, "Global Default"));
      }
      if (envId === 1) {
        stagingSignal = options?.signal;
        return new Promise((resolve) => {
          resolveStaging = resolve;
        });
      }
      return new Promise((resolve) => {
        resolveProd = resolve;
      });
    });

    renderConsole();
    await screen.findByTestId("sql-audit-rule-list");

    const stagingTab = await screen.findByTestId("sql-audit-env-tab-1");
    const prodTab = await screen.findByTestId("sql-audit-env-tab-2");

    // Click Staging (in flight), then immediately switch to Production before Staging resolves
    await user.click(stagingTab);
    await waitFor(() => expect(stagingSignal).toBeDefined());

    await user.click(prodTab);
    expect(stagingSignal?.aborted).toBe(true);

    // Production resolves first with Production overrides
    resolveProd(
      buildPolicy(2, "Production", {
        DDL_REQUIRE_PRIMARY_KEY: {
          enabled: true,
          severity: "critical",
          source: "environment_override",
        },
      }),
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_PRIMARY_KEY"),
      ).toHaveAttribute("aria-checked", "true");
    });

    // Now Staging resolves LATE with disabled DDL_REQUIRE_PRIMARY_KEY — must be ignored!
    resolveStaging(
      buildPolicy(1, "Staging", {
        DDL_REQUIRE_PRIMARY_KEY: {
          enabled: false,
          severity: "low",
          source: "builtin",
        },
      }),
    );

    // Give microtasks a chance to flush and confirm Production state was NOT overwritten
    await new Promise((r) => setTimeout(r, 20));
    expect(
      screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_PRIMARY_KEY"),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByTestId("sql-audit-source-DDL_REQUIRE_PRIMARY_KEY"),
    ).toHaveTextContent("Environment override");
  });

  it("supports admin preset application, bounded threshold validation, dirty rule save, and discard", async () => {
    const user = userEvent.setup();
    const strictPolicy = buildPolicy(0, "Global Default", {
      DDL_REQUIRE_PRIMARY_KEY: {
        enabled: true,
        severity: "critical",
        source: "global_override",
      },
      DDL_MAX_INDEXES_PER_TABLE: {
        enabled: true,
        severity: "high",
        thresholdInt: 5,
        source: "global_override",
      },
    });
    mockResetSQLAuditRules.mockResolvedValueOnce(strictPolicy);
    mockUpdateSQLAuditRules.mockResolvedValueOnce(
      buildPolicy(0, "Global Default", {
        DDL_REQUIRE_PRIMARY_KEY: {
          enabled: true,
          severity: "critical",
          source: "global_override",
        },
        DDL_MAX_INDEXES_PER_TABLE: {
          enabled: true,
          severity: "medium",
          thresholdInt: 8,
          source: "global_override",
        },
        DDL_REQUIRE_UTF8MB4: {
          enabled: true,
          severity: "high",
          source: "global_override",
        },
      }),
    );

    renderConsole();
    await screen.findByTestId("sql-audit-rule-list");

    // 1. Apply one-click preset
    await user.click(screen.getByTestId("sql-audit-preset-prod_strict"));
    await waitFor(() => {
      expect(mockResetSQLAuditRules).toHaveBeenCalledWith({
        environmentId: 0,
        preset: "prod_strict",
      });
    });
    expect(screen.getByTestId("sql-audit-feedback")).toHaveTextContent(
      'Applied "Strict Prod" preset to "Global Default".',
    );

    // 2. Edit a rule + threshold and verify dirty bar + unsaved dry-run warning
    await user.click(screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_UTF8MB4"));
    await user.selectOptions(
      screen.getByTestId("sql-audit-severity-DDL_REQUIRE_UTF8MB4"),
      "high",
    );

    const thresholdInput = screen.getByTestId(
      "sql-audit-threshold-DDL_MAX_INDEXES_PER_TABLE",
    );
    await user.clear(thresholdInput);
    await user.type(thresholdInput, "999");

    // Out-of-range threshold disables save button
    expect(screen.getByTestId("sql-audit-dirty-count")).toHaveTextContent(
      "2 rule(s) modified",
    );
    expect(
      screen.getByTestId("sql-audit-dry-run-unsaved-warning"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("sql-audit-save-btn")).toBeDisabled();

    // Fix threshold within [1, 64] and change severity
    await user.clear(thresholdInput);
    await user.type(thresholdInput, "8");
    await user.selectOptions(
      screen.getByTestId("sql-audit-severity-DDL_MAX_INDEXES_PER_TABLE"),
      "medium",
    );
    expect(screen.getByTestId("sql-audit-save-btn")).not.toBeDisabled();

    // 3. Save dirty changes — only modified rules sent, non-threshold rule omits thresholdInt
    await user.click(screen.getByTestId("sql-audit-save-btn"));
    await waitFor(() => {
      expect(mockUpdateSQLAuditRules).toHaveBeenCalledWith({
        environmentId: 0,
        rules: [
          {
            ruleCode: "DDL_REQUIRE_UTF8MB4",
            enabled: true,
            severity: "high",
          },
          {
            ruleCode: "DDL_MAX_INDEXES_PER_TABLE",
            enabled: true,
            severity: "medium",
            thresholdInt: 8,
          },
        ],
      });
    });
    expect(screen.queryByTestId("sql-audit-save-bar")).toBeNull();
    expect(screen.getByTestId("sql-audit-feedback")).toHaveTextContent(
      'Saved SQL audit rules for "Global Default".',
    );

    // 4. Discard restores unmodified state
    await user.click(screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_TABLE_COMMENT"));
    expect(screen.getByTestId("sql-audit-save-bar")).toBeInTheDocument();
    await user.click(screen.getByTestId("sql-audit-discard-btn"));
    expect(screen.queryByTestId("sql-audit-save-bar")).toBeNull();
  });

  it("enforces non-admin read-only gating for editors and viewers", async () => {
    // Non-admin editor: read-only on rules, but dry-run stays enabled
    mockUseAdminRole.mockReturnValue(false);
    mockUseOperatorSession.mockReturnValue(makeSession("editor"));

    const { unmount } = renderConsole();
    await screen.findByTestId("sql-audit-rule-list");

    expect(screen.getByTestId("sql-audit-readonly-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("sql-audit-presets-bar")).toBeNull();
    expect(
      screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_PRIMARY_KEY"),
    ).toBeDisabled();
    expect(
      screen.getByTestId("sql-audit-severity-DDL_REQUIRE_PRIMARY_KEY"),
    ).toBeDisabled();
    expect(
      screen.getByTestId("sql-audit-threshold-DDL_MAX_INDEXES_PER_TABLE"),
    ).toBeDisabled();
    expect(screen.getByTestId("sql-audit-dry-run-btn")).not.toBeDisabled();

    unmount();

    // Viewer: read-only on rules AND dry-run button disabled with viewer notice
    mockUseOperatorSession.mockReturnValue(makeSession("viewer"));

    renderConsole();
    await screen.findByTestId("sql-audit-rule-list");

    expect(screen.getByTestId("sql-audit-readonly-notice")).toBeInTheDocument();
    expect(
      screen.getByTestId("sql-audit-dry-run-viewer-notice"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("sql-audit-dry-run-btn")).toBeDisabled();
  });

  it("runs the live SQL dry-run tester with selected environmentId and renders localized findings", async () => {
    const user = userEvent.setup();
    mockLintChangeSql.mockResolvedValueOnce({
      engine: "postgresql",
      sqlSha256: "d".repeat(64),
      statementCount: 1,
      riskLevel: "high",
      hasCriticalFindings: false,
      findingsTruncated: false,
      findings: [
        {
          ruleCode: "DDL_DISALLOW_FOREIGN_KEY",
          severity: "high",
          category: "schema",
          statementIndex: 1,
          message: "FOREIGN KEY constraints are prohibited in Production.",
          suggestion: "Maintain referential integrity at the application layer.",
        },
        {
          ruleCode: "DDL_MAX_INDEXES_PER_TABLE",
          severity: "medium",
          category: "performance",
          statementIndex: 1,
          message: "Table defines 6 secondary indexes, exceeding limit 5.",
          suggestion: "Consolidate composite indexes.",
        },
      ],
    });

    renderConsole();
    await screen.findByTestId("sql-audit-rule-list");

    // Switch to Production (environmentId = 2)
    await user.click(await screen.findByTestId("sql-audit-env-tab-2"));
    await waitFor(() =>
      expect(mockGetSQLAuditRules).toHaveBeenCalledWith(
        2,
        expect.any(Object),
      ),
    );

    // Choose PostgreSQL + FK & many indexes sample and run dry-run
    await user.click(screen.getByTestId("sql-audit-engine-postgresql"));
    await user.click(screen.getByTestId("sql-audit-sample-fk-indexes"));
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));

    await waitFor(() => {
      expect(mockLintChangeSql).toHaveBeenCalledWith(
        expect.objectContaining({
          engine: "postgresql",
          environmentId: 2,
          sql: expect.stringContaining("FOREIGN KEY"),
        }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    const pgFkSql = mockLintChangeSql.mock.calls[0]?.[0]?.sql ?? "";
    expect(pgFkSql).not.toContain("KEY idx_");
    expect(pgFkSql).not.toContain("DATETIME");
    expect(pgFkSql.match(/\bUNIQUE\b/g)).toHaveLength(6);

    const result = await screen.findByTestId("sql-audit-dry-run-result");
    expect(result).toHaveTextContent('Dry-run for "Production": 1 statement(s) · 2 finding(s)');
    const findings = within(result).getAllByTestId("sql-audit-dry-run-finding");
    expect(findings).toHaveLength(2);
    expect(findings[0]).toHaveTextContent("DDL_DISALLOW_FOREIGN_KEY");
    expect(findings[0]).toHaveTextContent("Disallow FOREIGN KEY constraints");
    expect(findings[0]).toHaveTextContent(
      "Maintain referential integrity at the application layer.",
    );
    expect(findings[1]).toHaveTextContent("DDL_MAX_INDEXES_PER_TABLE");

    // Switching back to Global Default clears stale Production dry-run results
    await user.click(screen.getByTestId("sql-audit-env-tab-0"));
    await waitFor(() => {
      expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();
    });
  });

  it("invalidates dry-run results and ignores delayed responses across SQL edits, sample picks, engine switches, reruns, and saves/resets", async () => {
    const user = userEvent.setup();
    const passResponse = {
      engine: "mysql" as const,
      sqlSha256: "a".repeat(64),
      statementCount: 1,
      riskLevel: "low" as const,
      hasCriticalFindings: false,
      findingsTruncated: false,
      findings: [],
    };

    renderConsole();
    await screen.findByTestId("sql-audit-rule-list");

    // 1. Run default MySQL sample -> green pass appears; selecting another sample immediately clears it
    mockLintChangeSql.mockResolvedValueOnce(passResponse);
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    expect(await screen.findByTestId("sql-audit-dry-run-pass")).toBeInTheDocument();

    await user.click(screen.getByTestId("sql-audit-sample-update-no-where"));
    expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();

    // 2. Previous passing verdict is cleared at the start of a failed rerun (never remains beside an error)
    mockLintChangeSql.mockResolvedValueOnce(passResponse);
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    expect(await screen.findByTestId("sql-audit-dry-run-pass")).toBeInTheDocument();

    mockLintChangeSql.mockRejectedValueOnce(new Error("boom"));
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    expect(await screen.findByTestId("sql-audit-dry-run-error")).toBeInTheDocument();
    expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();

    // 3. Delayed response aborted & ignored on SQL edit
    let resolveEditLint!: (value: typeof passResponse) => void;
    let editLintSignal: AbortSignal | undefined;
    mockLintChangeSql.mockImplementationOnce((_req, options) => {
      editLintSignal = options?.signal;
      return new Promise((resolve) => {
        resolveEditLint = resolve;
      });
    });
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    await waitFor(() => expect(editLintSignal).toBeDefined());

    await user.type(screen.getByTestId("sql-audit-dry-run-input"), " -- edited");
    expect(editLintSignal?.aborted).toBe(true);
    resolveEditLint(passResponse);
    await new Promise((r) => setTimeout(r, 15));
    expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();

    // 4. Delayed error aborted & ignored on sample pick
    let rejectSampleLint!: (err: unknown) => void;
    let sampleLintSignal: AbortSignal | undefined;
    mockLintChangeSql.mockImplementationOnce((_req, options) => {
      sampleLintSignal = options?.signal;
      return new Promise((_resolve, reject) => {
        rejectSampleLint = reject;
      });
    });
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    await waitFor(() => expect(sampleLintSignal).toBeDefined());

    await user.click(screen.getByTestId("sql-audit-sample-missing-pk"));
    expect(sampleLintSignal?.aborted).toBe(true);
    rejectSampleLint(new Error("late failure"));
    await new Promise((r) => setTimeout(r, 15));
    expect(screen.queryByTestId("sql-audit-dry-run-error")).toBeNull();

    // 5. Delayed response aborted & ignored on engine switch
    let resolveEngineLint!: (value: typeof passResponse) => void;
    let engineLintSignal: AbortSignal | undefined;
    mockLintChangeSql.mockImplementationOnce((_req, options) => {
      engineLintSignal = options?.signal;
      return new Promise((resolve) => {
        resolveEngineLint = resolve;
      });
    });
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    await waitFor(() => expect(engineLintSignal).toBeDefined());

    await user.click(screen.getByTestId("sql-audit-engine-postgresql"));
    expect(engineLintSignal?.aborted).toBe(true);
    resolveEngineLint(passResponse);
    await new Promise((r) => setTimeout(r, 15));
    expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();

    // 6. Delayed response aborted & ignored on Save, and Run button stays disabled while Save is in flight
    let resolveSaveLint!: (value: typeof passResponse) => void;
    let saveLintSignal: AbortSignal | undefined;
    mockLintChangeSql.mockImplementationOnce((_req, options) => {
      saveLintSignal = options?.signal;
      return new Promise((resolve) => {
        resolveSaveLint = resolve;
      });
    });
    let resolveSave!: (value: SQLAuditRulePolicyResponse) => void;
    mockUpdateSQLAuditRules.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );

    await user.click(screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_PRIMARY_KEY"));
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    await waitFor(() => expect(saveLintSignal).toBeDefined());

    await user.click(screen.getByTestId("sql-audit-save-btn"));
    expect(saveLintSignal?.aborted).toBe(true);
    expect(screen.getByTestId("sql-audit-dry-run-btn")).toBeDisabled();

    resolveSaveLint(passResponse);
    await new Promise((r) => setTimeout(r, 15));
    expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();

    resolveSave(
      buildPolicy(0, "Global Default", {
        DDL_REQUIRE_PRIMARY_KEY: {
          enabled: true,
          severity: "high",
          source: "global_override",
        },
      }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("sql-audit-dry-run-btn")).toBeEnabled();
    });
    expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();

    // 7. Preset Reset also clears prior passing verdict and aborts/ignores delayed dry-run
    mockLintChangeSql.mockResolvedValueOnce(passResponse);
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    expect(await screen.findByTestId("sql-audit-dry-run-pass")).toBeInTheDocument();

    let resolveResetLint!: (value: typeof passResponse) => void;
    let resetLintSignal: AbortSignal | undefined;
    mockLintChangeSql.mockImplementationOnce((_req, options) => {
      resetLintSignal = options?.signal;
      return new Promise((resolve) => {
        resolveResetLint = resolve;
      });
    });
    mockResetSQLAuditRules.mockResolvedValueOnce(
      buildPolicy(0, "Global Default"),
    );

    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    await waitFor(() => expect(resetLintSignal).toBeDefined());
    await user.click(screen.getByTestId("sql-audit-preset-default"));
    expect(resetLintSignal?.aborted).toBe(true);
    resolveResetLint(passResponse);
    await new Promise((r) => setTimeout(r, 15));
    expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();

    // 8. Validation failure on whitespace-only SQL clears prior verdict and shows emptySqlError
    await user.clear(screen.getByTestId("sql-audit-dry-run-input"));
    await user.type(screen.getByTestId("sql-audit-dry-run-input"), "   ");
    await user.click(screen.getByTestId("sql-audit-dry-run-btn"));
    expect(screen.getByTestId("sql-audit-dry-run-error")).toBeInTheDocument();
    expect(screen.queryByTestId("sql-audit-dry-run-result")).toBeNull();
  });

  it("gates presets on loaded active policy and serializes scope switching/reads against in-flight writes", async () => {
    const user = userEvent.setup();

    let stagingLoadAttempts = 0;
    let resolveStaleProdGet!: (value: SQLAuditRulePolicyResponse) => void;
    let staleProdSignal: AbortSignal | undefined;
    mockGetSQLAuditRules.mockImplementation((envId = 0, options) => {
      if (envId === 0) {
        return Promise.resolve(buildPolicy(0, "Global Default"));
      }
      if (envId === 1) {
        stagingLoadAttempts += 1;
        if (stagingLoadAttempts === 1) {
          return Promise.reject(new ApiError(500, "staging failed"));
        }
        return Promise.resolve(buildPolicy(1, "Staging"));
      }
      staleProdSignal = options?.signal;
      return new Promise((resolve) => {
        resolveStaleProdGet = resolve;
      });
    });

    renderConsole();
    await screen.findByTestId("sql-audit-rule-list");

    // 1. Switch to Staging -> GET fails -> presets MUST stay disabled until Staging loads cleanly
    await user.click(await screen.findByTestId("sql-audit-env-tab-1"));
    expect(await screen.findByTestId("sql-audit-load-error")).toBeInTheDocument();
    expect(screen.getByTestId("sql-audit-preset-default")).toBeDisabled();
    expect(screen.getByTestId("sql-audit-preset-prod_strict")).toBeDisabled();
    expect(mockResetSQLAuditRules).not.toHaveBeenCalled();

    // Retry recovers Staging -> presets re-enable
    await user.click(screen.getByTestId("sql-audit-retry-btn"));
    await screen.findByTestId("sql-audit-rule-list");
    expect(screen.getByTestId("sql-audit-preset-prod_strict")).toBeEnabled();

    // Start an in-flight Production GET, then return to Staging and let Staging load cleanly
    await user.click(screen.getByTestId("sql-audit-env-tab-2"));
    await waitFor(() => expect(staleProdSignal).toBeDefined());
    await user.click(screen.getByTestId("sql-audit-env-tab-1"));
    expect(staleProdSignal?.aborted).toBe(true);
    await screen.findByTestId("sql-audit-rule-list");
    expect(screen.getByTestId("sql-audit-preset-prod_strict")).toBeEnabled();

    // 2. Start preset write on Staging -> scope tabs and dry-run button are disabled while write is in flight
    let resolvePreset!: (value: SQLAuditRulePolicyResponse) => void;
    mockResetSQLAuditRules.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePreset = resolve;
        }),
    );

    await user.click(screen.getByTestId("sql-audit-preset-prod_strict"));
    expect(screen.getByTestId("sql-audit-env-tab-0")).toBeDisabled();
    expect(screen.getByTestId("sql-audit-env-tab-1")).toBeDisabled();
    expect(screen.getByTestId("sql-audit-env-tab-2")).toBeDisabled();
    expect(screen.getByTestId("sql-audit-dry-run-btn")).toBeDisabled();

    resolvePreset(
      buildPolicy(1, "Staging", {
        DDL_REQUIRE_PRIMARY_KEY: {
          enabled: true,
          severity: "critical",
          source: "environment_override",
        },
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("sql-audit-env-tab-0")).toBeEnabled();
      expect(screen.getByTestId("sql-audit-env-tab-2")).toBeEnabled();
    });

    // Stale earlier GET resolving AFTER preset write completes MUST NOT overwrite saved rules
    resolveStaleProdGet(
      buildPolicy(1, "Staging", {
        DDL_REQUIRE_PRIMARY_KEY: {
          enabled: false,
          severity: "low",
          source: "builtin",
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 15));

    expect(
      screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_PRIMARY_KEY"),
    ).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByTestId("sql-audit-load-error")).toBeNull();

    // 3. Also verify Save (PUT) disables scope tabs while in flight
    let resolveSave!: (value: SQLAuditRulePolicyResponse) => void;
    mockUpdateSQLAuditRules.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    await user.click(screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_UTF8MB4"));
    await user.click(screen.getByTestId("sql-audit-save-btn"));
    expect(screen.getByTestId("sql-audit-env-tab-0")).toBeDisabled();
    expect(screen.getByTestId("sql-audit-env-tab-1")).toBeDisabled();
    expect(screen.getByTestId("sql-audit-env-tab-2")).toBeDisabled();

    resolveSave(
      buildPolicy(1, "Staging", {
        DDL_REQUIRE_PRIMARY_KEY: {
          enabled: true,
          severity: "critical",
          source: "environment_override",
        },
        DDL_REQUIRE_UTF8MB4: {
          enabled: true,
          severity: "medium",
          source: "environment_override",
        },
      }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("sql-audit-env-tab-0")).toBeEnabled();
    });
  });

  it("preserves unsaved rule drafts and does not re-fetch when switching UI language between en and zh-CN", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <SqlAuditRulesConsole />
      </IntlProvider>,
    );
    await screen.findByTestId("sql-audit-rule-list");
    expect(mockGetSQLAuditRules).toHaveBeenCalledTimes(1);

    // Edit a rule so unsaved draft exists
    const pkToggle = screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_PRIMARY_KEY");
    expect(pkToggle).toHaveAttribute("aria-checked", "false");
    await user.click(pkToggle);
    expect(pkToggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("sql-audit-save-bar")).toBeInTheDocument();

    // Switch UI locale from en -> zh-CN
    rerender(
      <IntlProvider locale="zh-CN" messages={zhMessages}>
        <SqlAuditRulesConsole />
      </IntlProvider>,
    );

    // Must NOT trigger a re-fetch and MUST preserve unsaved rule draft
    expect(mockGetSQLAuditRules).toHaveBeenCalledTimes(1);
    expect(
      screen.getByTestId("sql-audit-toggle-DDL_REQUIRE_PRIMARY_KEY"),
    ).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("sql-audit-save-bar")).toBeInTheDocument();
  });

  it("uses engine-specific dry-run sample SQL for MySQL vs PostgreSQL and preserves custom SQL across engine switches", async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findByTestId("sql-audit-rule-list");

    const sqlInput = screen.getByTestId(
      "sql-audit-dry-run-input",
    ) as HTMLTextAreaElement;
    // Initial MySQL missing-PK sample includes MySQL table options
    expect(sqlInput.value).toContain("ENGINE=InnoDB DEFAULT CHARSET=latin1");

    // Switching to PostgreSQL swaps the unmodified built-in sample to valid PostgreSQL DDL
    await user.click(screen.getByTestId("sql-audit-engine-postgresql"));
    expect(sqlInput.value).toContain("CREATE TABLE orders_audit");
    expect(sqlInput.value).not.toContain("ENGINE=InnoDB");
    expect(sqlInput.value).not.toContain("DEFAULT CHARSET");

    // PostgreSQL FK + indexes sample uses 6 UNIQUE constraints & TIMESTAMPTZ (no MySQL KEY syntax)
    await user.click(screen.getByTestId("sql-audit-sample-fk-indexes"));
    expect(sqlInput.value).toContain("FOREIGN KEY");
    expect(sqlInput.value).toContain("TIMESTAMPTZ");
    expect(sqlInput.value).not.toContain("KEY idx_");
    expect(sqlInput.value.match(/\bUNIQUE\b/g)).toHaveLength(6);

    // Custom SQL is preserved when switching back to MySQL
    await user.clear(sqlInput);
    await user.type(sqlInput, "SELECT 42;");
    await user.click(screen.getByTestId("sql-audit-engine-mysql"));
    expect(sqlInput.value).toBe("SELECT 42;");
  });
});
