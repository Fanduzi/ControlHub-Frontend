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
});
