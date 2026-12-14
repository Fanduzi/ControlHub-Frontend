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

vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: vi.fn(),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: vi.fn(),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn(),
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: vi.fn(),
  getSchemaSchemas: vi.fn(),
  getSchemaObjects: vi.fn(),
}));

vi.mock("@/services/v110-schema-diff", () => ({
  computeSchemaDiff: vi.fn(),
  createChangeFromSchemaDiff: vi.fn(),
  discoverSensitiveDisclosureColumns: vi.fn(),
  applyDisclosureDiscoveryTightening: vi.fn(),
}));

import { SchemaDiffWorkbench } from "@/components/databases/schema-diff/schema-diff-workbench";
import { TableRepairDdlPanel } from "@/components/databases/schema-diff/table-repair-ddl-panel";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { DisclosureDiscoveryPanel } from "@/components/settings/query-disclosure/disclosure-discovery-panel";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import {
  getSchemaDatabases,
  getSchemaObjects,
  getSchemaSchemas,
} from "@/services/query-schema";
import { getQueryTargets } from "@/services/query-targets";
import { listPublicTeams } from "@/services/teams";
import {
  applyDisclosureDiscoveryTightening,
  computeSchemaDiff,
  createChangeFromSchemaDiff,
  discoverSensitiveDisclosureColumns,
} from "@/services/v110-schema-diff";
import type { QueryTarget } from "@/types/query-target";
import type {
  SchemaDiffCreateChangeRequest,
  SchemaDiffResponse,
} from "@/types/v110-schema-diff";

const mockSession = vi.mocked(useOperatorSession);
const mockGetTargets = vi.mocked(getQueryTargets);
const mockListTeams = vi.mocked(listPublicTeams);
const mockGetDatabases = vi.mocked(getSchemaDatabases);
const mockGetSchemas = vi.mocked(getSchemaSchemas);
const mockGetObjects = vi.mocked(getSchemaObjects);
const mockComputeDiff = vi.mocked(computeSchemaDiff);
const mockCreateDraft = vi.mocked(createChangeFromSchemaDiff);
const mockDiscover = vi.mocked(discoverSensitiveDisclosureColumns);
const mockApplyTighten = vi.mocked(applyDisclosureDiscoveryTightening);

function makeTarget(id: number, name: string, db = "app_db"): QueryTarget {
  return {
    resourceId: id,
    resourceName: name,
    displayName: name,
    resourceType: "database_instance",
    connectionContext: {
      environment: id === 1 ? "staging" : "production",
      owner: "core",
      engine: "mysql",
      host: "10.0.0.10",
      port: 3306,
    },
    connections: [
      {
        database: db,
        defaultSchema: "",
        enabled: true,
        environmentPolicy: "all_environments",
      },
    ],
    capability: {
      queryKind: "sql",
      editorMode: "sql",
      languageLabel: "MySQL",
    },
    readiness: "ready",
    missingFields: [],
    governance: {
      executionEnabled: true,
      credentialState: "configured",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: true,
      export: false,
      saveSheet: true,
      requestAccess: false,
    },
    schemaPreview: [],
  };
}

function makeDiffResponse(
  diffSha: string,
  overrides: Partial<SchemaDiffResponse> = {},
): SchemaDiffResponse {
  return {
    contractVersion: "v1.10.0-schema-diff-1",
    engineFamily: "mysql",
    includeDestructive: false,
    source: {
      targetResourceId: 1,
      displayName: "staging-mysql",
      engine: "mysql",
      database: "app_db",
      tableCount: 2,
    },
    target: {
      targetResourceId: 2,
      displayName: "prod-mysql",
      engine: "mysql",
      database: "app_db",
      tableCount: 2,
    },
    sourceTruncated: false,
    targetTruncated: false,
    truncated: false,
    tablesMissingInTarget: 0,
    tablesModified: 1,
    tablesExtraInTarget: 0,
    diffSha256: diffSha,
    tableDiffs: [
      {
        tableName: "orders",
        status: "modified",
        destructive: false,
        summaryMessages: ["1 column added"],
        sourceCreateSql: [
          "CREATE TABLE `orders` (",
          "  `id` bigint NOT NULL,",
          "  `tracking_code` varchar(64) NULL COMMENT 'Tracking number'",
          ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;",
        ].join("\n"),
        targetCreateSql: [
          "CREATE TABLE `orders` (",
          "  `id` bigint NOT NULL",
          ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;",
        ].join("\n"),
        combinedAlter: {
          sql: "ALTER TABLE `orders`\n  ADD COLUMN `tracking_code` varchar(64) NULL COMMENT 'Tracking number' AFTER `id`",
          clauseCount: 1,
          destructive: false,
          risky: false,
          compileEligible: true,
          suggestedExecutionMode: "mysql_inplace",
        },
        columnDiffs: [
          {
            columnName: "tracking_code",
            status: "added",
            source: {
              name: "tracking_code",
              ordinalPosition: 2,
              dataType: "varchar",
              columnType: "varchar(64)",
              nullable: true,
              defaultKind: "none",
            },
            changes: ["column missing in target"],
            destructive: false,
            risky: false,
          },
        ],
      },
      {
        tableName: "shipment_events",
        status: "missing_in_target",
        destructive: false,
        summaryMessages: ["table missing in target"],
        sourceCreateSql: [
          "CREATE TABLE `shipment_events` (",
          "  `id` bigint NOT NULL",
          ") ENGINE=InnoDB;",
        ].join("\n"),
      },
    ],
    statements: [
      {
        ordinal: 1,
        tableName: "orders",
        operationKind: "add_column",
        sql: "ALTER TABLE `orders` ADD COLUMN `tracking_code` varchar(64) NULL;",
        destructive: false,
        risky: false,
        compileEligible: true,
        suggestedExecutionMode: "mysql_instant",
      },
      {
        ordinal: 2,
        tableName: "orders",
        operationKind: "drop_column",
        sql: "ALTER TABLE `orders` DROP COLUMN `legacy_col`;",
        destructive: true,
        risky: true,
        compileEligible: false,
        previewOnlyReason: "Destructive statement requires manual review",
        suggestedExecutionMode: "mysql_ghost",
      },
    ],
    ...overrides,
  };
}

describe("v1.10.0 Schema Diff Workbench & Tightening-Only Disclosure Discovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    mockGetTargets.mockResolvedValue({
      items: [makeTarget(1, "staging-mysql"), makeTarget(2, "prod-mysql")],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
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
    mockGetDatabases.mockResolvedValue({
      items: [{ name: "app_db" }],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    } as never);
    mockGetSchemas.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    } as never);
    mockGetObjects.mockImplementation(async (_targetId, params) => {
      // Contract-enforcing stub: OpenAPI caps schema/objects pageSize at 100.
      if ((params.pageSize ?? 0) > 100) {
        throw new ApiError(400, "pageSize exceeds 100", undefined, "validation_failed");
      }
      if (params.page === 2) {
        return {
          items: [{ name: "z_page2_audit", kind: "table" }],
          pageInfo: {
            page: 2,
            pageSize: 100,
            totalItems: 101,
            totalPages: 2,
            hasNextPage: false,
            hasPreviousPage: true,
          },
        } as never;
      }
      return {
        items: [
          { name: "orders", kind: "table" },
          { name: "shipment_events", kind: "table" },
        ],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 101,
          totalPages: 2,
          hasNextPage: true,
          hasPreviousPage: false,
        },
      } as never;
    });
  });

  it("renders GitHub Split/Unified DDL diff, table picker, per-table combined ALTER & atomic drafts, and clears stale results on input change & 409", async () => {
    const user = userEvent.setup();
    const diffSha = "a".repeat(64);
    mockComputeDiff.mockResolvedValue(makeDiffResponse(diffSha));

    mockCreateDraft
      .mockResolvedValueOnce({
        change: {
          id: 901,
          changeKey: "CHG-2026-0901",
          title: "Combined ALTER orders",
        },
        precheck: { id: 1 },
        suggestedExecutionMode: "mysql_inplace",
        diffSha256: diffSha,
      } as never)
      .mockRejectedValueOnce(
        new ApiError(409, "stale", undefined, "schema_diff_stale"),
      );

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <SchemaDiffWorkbench />
      </IntlProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("schema-diff-run-button")).toBeEnabled(),
    );

    // Pick explicit table via TableScopePicker across page 1 and page 2 (pageSize <= 100 enforced by stub)
    await user.click(screen.getByTestId("schema-diff-table-picker-toggle"));
    await waitFor(() =>
      expect(screen.getByTestId("schema-diff-pick-table-orders")).toBeInTheDocument(),
    );
    await user.click(screen.getByTestId("schema-diff-pick-table-orders"));
    await user.click(screen.getByTestId("schema-diff-table-picker-next"));
    await waitFor(() =>
      expect(screen.getByTestId("schema-diff-pick-table-z_page2_audit")).toBeInTheDocument(),
    );
    await user.click(screen.getByTestId("schema-diff-pick-table-z_page2_audit"));
    expect(
      screen.getByTestId("schema-diff-selected-tables-count"),
    ).toHaveTextContent("2");

    await user.type(screen.getByTestId("schema-diff-table-prefix"), "ord");
    await user.click(screen.getByTestId("schema-diff-run-button"));
    await waitFor(() =>
      expect(screen.getByTestId("schema-diff-result")).toBeInTheDocument(),
    );
    expect(mockComputeDiff).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tablePrefix: "ord",
        tableNames: ["orders", "z_page2_audit"],
      }),
    );

    // GitHub Split & Unified code diff view + Combined ALTER draft creation forwarding tableNames + tablePrefix
    expect(screen.getByTestId("schema-diff-table-orders")).toHaveTextContent(
      "varchar(64)",
    );
    await user.click(screen.getByTestId("schema-diff-mode-unified"));
    await user.click(screen.getByTestId("schema-diff-only-changes"));
    await user.click(screen.getByTestId("schema-diff-mode-split"));

    // Navigate to missing-in-target table and verify clean empty state (no raw DB error in diff)
    await user.click(screen.getByTestId("schema-diff-next-table"));
    expect(
      screen.getByTestId("schema-diff-missing-empty-shipment_events"),
    ).toBeInTheDocument();
    await user.click(screen.getByTestId("schema-diff-prev-table"));

    // Promote combined per-table ALTER into governed draft
    await user.click(screen.getByTestId("schema-diff-create-combined-orders"));
    await user.click(screen.getByTestId("schema-diff-draft-submit"));
    await waitFor(() =>
      expect(mockCreateDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedDiffSha256: diffSha,
          selectedCombinedTable: "orders",
          tablePrefix: "ord",
          tableNames: ["orders", "z_page2_audit"],
        }),
      ),
    );
    const combinedPayload = mockCreateDraft.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(combinedPayload).not.toHaveProperty("selectedStatementOrdinal");
    expect(screen.getByTestId("schema-diff-draft-created")).toHaveTextContent(
      "CHG-2026-0901",
    );

    // P2 #6: editing scope immediately clears both the old result and the old draft-created banner
    await user.clear(screen.getByTestId("schema-diff-table-prefix"));
    expect(screen.queryByTestId("schema-diff-result")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("schema-diff-draft-created"),
    ).not.toBeInTheDocument();

    // Re-run, switch repair panel to Atomic statements, verify eligible vs preview-only & 409 stale clear
    await user.click(screen.getByTestId("schema-diff-clear-tables"));
    await user.click(screen.getByTestId("schema-diff-run-button"));
    await waitFor(() =>
      expect(screen.getByTestId("schema-diff-result")).toBeInTheDocument(),
    );
    await user.click(screen.getByTestId("schema-diff-ddl-mode-atomic-orders"));
    expect(screen.getByTestId("schema-diff-create-draft-1")).toBeEnabled();
    expect(screen.getByTestId("schema-diff-create-draft-2")).toBeDisabled();

    await user.click(screen.getByTestId("schema-diff-create-draft-1"));
    await user.click(screen.getByTestId("schema-diff-draft-submit"));

    await waitFor(() =>
      expect(mockCreateDraft).toHaveBeenLastCalledWith(
        expect.objectContaining({
          expectedDiffSha256: diffSha,
          selectedStatementOrdinal: 1,
          sourceTargetId: 1,
          targetTargetId: 2,
        }),
      ),
    );
    const atomicPayload = mockCreateDraft.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(atomicPayload).not.toHaveProperty("selectedCombinedTable");
    expect(screen.getByTestId("schema-diff-stale-banner")).toBeInTheDocument();
    expect(screen.queryByTestId("schema-diff-result")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("schema-diff-draft-created"),
    ).not.toBeInTheDocument();
  });

  it("preserves non-default target selection across locale switches and supports manual database entry & mode-keyed copy feedback", async () => {
    const user = userEvent.setup();
    const diffSha = "c".repeat(64);
    mockGetTargets.mockResolvedValue({
      items: [
        makeTarget(1, "staging-mysql", "db_1"),
        makeTarget(2, "prod-mysql", "db_2"),
        makeTarget(3, "dr-mysql", "db_3"),
      ],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 3,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    mockGetDatabases.mockImplementation(async (targetId) => ({
      items: [{ name: `db_${targetId}` }],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 101,
        totalPages: 2,
        hasNextPage: true,
        hasPreviousPage: false,
      },
    } as never));
    mockComputeDiff.mockResolvedValue(
      makeDiffResponse(diffSha, {
        source: {
          targetResourceId: 1,
          displayName: "staging-mysql",
          engine: "mysql",
          database: "db_1",
          tableCount: 1,
        },
        target: {
          targetResourceId: 3,
          displayName: "dr-mysql",
          engine: "mysql",
          database: "db_101_custom",
          tableCount: 1,
        },
      }),
    );

    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <SchemaDiffWorkbench />
      </IntlProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("schema-diff-target-target")).toHaveValue("2"),
    );

    // Select non-default target 3 and enter a database beyond page 1 via manual toggle (P2 #4)
    await user.selectOptions(screen.getByTestId("schema-diff-target-target"), "3");
    await waitFor(() =>
      expect(screen.getByTestId("schema-diff-target-database")).toHaveValue("db_3"),
    );
    await user.click(screen.getByTestId("schema-diff-target-database-manual-toggle"));
    await user.clear(screen.getByTestId("schema-diff-target-database"));
    await user.type(screen.getByTestId("schema-diff-target-database"), "db_101_custom");

    await user.click(screen.getByTestId("schema-diff-run-button"));
    await waitFor(() =>
      expect(screen.getByTestId("schema-diff-result")).toBeInTheDocument(),
    );

    // P1 #2: switching locale must NOT reload targets or reset target 3 back to target 2
    rerender(
      <IntlProvider locale="zh-CN" messages={zhMessages}>
        <SchemaDiffWorkbench />
      </IntlProvider>,
    );
    expect(screen.getByTestId("schema-diff-target-target")).toHaveValue("3");
    expect(screen.getByTestId("schema-diff-target-database")).toHaveValue("db_101_custom");
    expect(mockGetTargets).toHaveBeenCalledTimes(1);

    // P2 #5: panel copy confirmation is keyed to active DDL mode (switching Combined -> Atomic clears "Copied")
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const td = makeDiffResponse(diffSha).tableDiffs[0];
    const stmts = makeDiffResponse(diffSha).statements;
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <TableRepairDdlPanel
          tableDiff={td}
          statements={stmts}
          canCreateDraft={true}
          truncated={false}
          onCreateAtomicDraft={vi.fn()}
          onCreateCombinedDraft={vi.fn()}
        />
      </IntlProvider>,
    );
    const copyButtons = screen.getAllByTestId("schema-diff-copy-ddl-orders");
    const panelCopyBtn = copyButtons[copyButtons.length - 1];
    await user.click(panelCopyBtn);
    await waitFor(() => expect(panelCopyBtn).toHaveTextContent("Copied"));
    const atomicToggleBtns = screen.getAllByTestId("schema-diff-ddl-mode-atomic-orders");
    await user.click(atomicToggleBtns[atomicToggleBtns.length - 1]);
    expect(panelCopyBtn).toHaveTextContent("Copy DDL");

    // P2 #9: negative compile-time checks verifying SchemaDiffCreateChangeRequest selector mutual exclusion.
    const validCombined: SchemaDiffCreateChangeRequest = {
      sourceTargetId: 1,
      sourceDatabase: "a",
      targetTargetId: 2,
      targetDatabase: "b",
      expectedDiffSha256: diffSha,
      selectedCombinedTable: "orders",
    };
    const validOrdinal: SchemaDiffCreateChangeRequest = {
      sourceTargetId: 1,
      sourceDatabase: "a",
      targetTargetId: 2,
      targetDatabase: "b",
      expectedDiffSha256: diffSha,
      selectedStatementOrdinal: 1,
    };
    // @ts-expect-error neither selector is forbidden by OpenAPI oneOf
    const invalidNeither: SchemaDiffCreateChangeRequest = {
      sourceTargetId: 1,
      sourceDatabase: "a",
      targetTargetId: 2,
      targetDatabase: "b",
      expectedDiffSha256: diffSha,
    };
    // @ts-expect-error both selectors together are forbidden by OpenAPI oneOf
    const invalidBoth: SchemaDiffCreateChangeRequest = {
      sourceTargetId: 1,
      sourceDatabase: "a",
      targetTargetId: 2,
      targetDatabase: "b",
      expectedDiffSha256: diffSha,
      selectedCombinedTable: "orders",
      selectedStatementOrdinal: 1,
    };
    expect([validCombined, validOrdinal, invalidNeither, invalidBoth]).toHaveLength(4);
  });

  it("blocks viewer accounts from running Schema Diff", async () => {
    mockSession.mockReturnValue({
      loading: false,
      authenticated: true,
      identity: {
        userId: 12,
        email: "viewer@example.com",
        role: "viewer",
        displayName: "Viewer",
      },
    } as unknown as ReturnType<typeof useOperatorSession>);

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <SchemaDiffWorkbench />
      </IntlProvider>,
    );

    await waitFor(() =>
      expect(
        screen.getByTestId("schema-diff-viewer-readonly"),
      ).toBeInTheDocument(),
    );
    expect(screen.getByTestId("schema-diff-run-button")).toBeDisabled();
  });

  it("scans sensitive columns, clears stale scan when database changes, and only tightens exposed_raw policies", async () => {
    const user = userEvent.setup();
    const scanSha = "b".repeat(64);
    const onTightened = vi.fn();

    mockDiscover.mockResolvedValue({
      ruleVersion: "v1.10.0-rules-1",
      targetResourceId: 2,
      engine: "mysql",
      databaseName: "app_db",
      truncated: false,
      scanSha256: scanSha,
      summary: {
        scannedTables: 4,
        scannedColumns: 32,
        sensitiveColumns: 2,
        exposedRawCount: 1,
        unconfiguredBlockedCount: 1,
        alreadyMaskedCount: 0,
        actionableExposedRawCount: 1,
      },
      items: [
        {
          objectName: "users",
          columnName: "phone_number",
          dataType: "varchar(32)",
          ruleId: "pii.phone",
          category: "pii",
          confidence: "high",
          reason: "matches phone column pattern",
          policyState: "exposed_raw",
          currentPolicyId: 88,
          currentMode: "raw_copy_allowed",
          actionable: true,
          allowedActions: ["tighten_to_masked", "delete_policy"],
          recommendedAction: "tighten_to_masked",
        },
        {
          objectName: "users",
          columnName: "ssn_last4",
          dataType: "char(4)",
          ruleId: "pii.ssn",
          category: "pii",
          confidence: "high",
          reason: "matches ssn pattern",
          policyState: "unconfigured_blocked",
          currentPolicyId: null,
          currentMode: "blocked",
          actionable: false,
          allowedActions: [],
          recommendedAction: "keep_unconfigured_blocked",
        },
      ],
    });

    mockApplyTighten.mockResolvedValue({
      updatedToMaskedCount: 1,
      deletedPolicyCount: 0,
      totalTightenedCount: 1,
    });

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <DisclosureDiscoveryPanel
          target={makeTarget(2, "prod-mysql", "app_db")}
          onTightened={onTightened}
        />
      </IntlProvider>,
    );

    await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
    await waitFor(() =>
      expect(
        screen.getByTestId("disclosure-discovery-results"),
      ).toBeInTheDocument(),
    );

    // Changing database clears prior scan results so Apply cannot hit the wrong database
    await user.type(screen.getByTestId("disclosure-discovery-db-input"), "_v2");
    expect(
      screen.queryByTestId("disclosure-discovery-results"),
    ).not.toBeInTheDocument();

    // Restore app_db and re-scan
    await user.clear(screen.getByTestId("disclosure-discovery-db-input"));
    await user.type(screen.getByTestId("disclosure-discovery-db-input"), "app_db");
    await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
    await waitFor(() =>
      expect(
        screen.getByTestId("disclosure-discovery-results"),
      ).toBeInTheDocument(),
    );

    expect(
      screen.getByTestId("discovery-check-users-phone_number"),
    ).toBeChecked();
    expect(
      screen.queryByTestId("discovery-check-users-ssn_last4"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("disclosure-discovery-apply-button"));
    await waitFor(() =>
      expect(mockApplyTighten).toHaveBeenCalledWith({
        targetResourceId: 2,
        databaseName: "app_db",
        expectedScanSha256: scanSha,
        items: [
          {
            policyId: 88,
            objectName: "users",
            columnName: "phone_number",
            action: "tighten_to_masked",
          },
        ],
      }),
    );
    expect(onTightened).toHaveBeenCalledWith(2);
    expect(
      screen.getByTestId("disclosure-discovery-success"),
    ).toBeInTheDocument();
  });
});
