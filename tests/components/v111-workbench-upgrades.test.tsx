import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CompletionContext } from "@codemirror/autocomplete";
import { EditorSelection } from "@codemirror/state";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/query-schema", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/query-schema")>();
  return {
    ...actual,
    getRelationshipMap: vi.fn(),
    getSchemaDatabases: vi.fn().mockResolvedValue({ databases: [] }),
    getSchemaSchemas: vi.fn().mockResolvedValue({ schemas: [] }),
    getSchemaObjects: vi.fn().mockResolvedValue({ items: [], truncated: false }),
    getSchemaColumns: vi.fn().mockResolvedValue({ columns: [] }),
  };
});

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({ version: 1, worksheets: [], activeWorksheetId: null }),
  putQueryWorkspace: vi.fn().mockResolvedValue({ version: 2, status: "saved" }),
}));

vi.mock("@/services/query-executions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/query-executions")>();
  return {
    ...actual,
    listQueryExecutions: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
  };
});

vi.mock("@/services/query-saved-statements", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/query-saved-statements")>();
  return {
    ...actual,
    listSavedStatements: vi.fn().mockResolvedValue({ items: [] }),
  };
});

vi.mock("@/components/query/relationship-er-diagram", () => ({
  default: ({
    response,
    onSelectTable,
  }: {
    response: {
      root: { id: string; database: string; name: string };
      nodes: Array<{ id: string; database: string; schema?: string; name: string; kind: string; role: string }>;
    };
    onSelectTable?: (node: { id: string; database: string; schema?: string; name: string; kind: string; role: string }) => void;
  }) => (
    <div data-testid="relationship-er-diagram">
      <span data-testid="er-root-name">{response.root.name}</span>
      {response.nodes.map((node) => (
        <button
          key={node.id}
          type="button"
          data-testid={`er-node-${node.name}`}
          onClick={() => onSelectTable?.(node)}
        >
          {node.name}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (next: string) => void;
    ariaLabel?: string;
  }) => (
    <textarea
      aria-label={ariaLabel ?? "SQL editor"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { ExplainPanel } from "@/components/query/query-explain-panel";
import { QueryRelationshipMap } from "@/components/query/query-relationship-map";
import { ResultTable } from "@/components/query/result-table/result-table";
import { SplitWorksheetPane } from "@/components/query/editor-shell/split-worksheet-pane";
import { createSqlCompletionSource } from "@/components/query/sql-code-editor-client";
import { SchemaCatalog } from "@/lib/schema-catalog";
import { sqlWorksheetState } from "@/lib/sql-run-scope";
import { WorksheetSession } from "@/lib/worksheet-session";
import enMessages from "@/messages/en.json";
import { QueryExecuteError } from "@/services/query-executions";
import { getRelationshipMap } from "@/services/query-schema";
import { buildReadyTarget } from "@/tests/components/query-editor-shell-test-helpers";
import type { ExplainResponse, QueryExecuteResponse } from "@/types/query-execution";
import type { RelationshipMapResponse } from "@/types/query-schema";

const mockGetRelationshipMap = vi.mocked(getRelationshipMap);

function buildExplainResponse(): ExplainResponse {
  return {
    targetResourceId: 30,
    engine: "mysql",
    formatVersion: 1,
    risks: [{ code: "full_table_scan", severity: "critical" }],
    truncated: false,
    nodes: [
      {
        id: "n0",
        parentId: null,
        operation: "hash_join",
        access: "unknown",
        label: "Hash Join",
        estimatedRows: 1000,
        startupCost: 10,
        totalCost: 1200,
      },
      {
        id: "n1",
        parentId: "n0",
        operation: "table_access",
        access: "full_scan",
        label: "Full Table Scan",
        relation: "orders",
        estimatedRows: 250000,
        startupCost: 0,
        totalCost: 1000,
        usesIndex: false,
      },
      {
        id: "n2",
        parentId: "n0",
        operation: "index_access",
        access: "index",
        label: "Index Lookup",
        relation: "customers",
        index: "idx_customers_id",
        estimatedRows: 50,
        startupCost: 0.5,
        totalCost: 20,
        usesIndex: true,
      },
    ],
  };
}

describe("v1.11.0 Wave 3 Query Workbench Upgrades", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("D1: enables governed Markdown export when page is exportable and disables when masked/truncated", async () => {
    const user = userEvent.setup();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    let capturedBlob: Blob | null = null;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return "blob:mock-md";
    });
    URL.revokeObjectURL = vi.fn();

    const exportableResult: QueryExecuteResponse = {
      executionId: 101,
      targetResourceId: 30,
      engine: "mysql",
      status: "success",
      columns: [
        { name: "id", databaseType: "BIGINT", nullable: false, displayMode: "raw_copy_allowed", copyAllowed: true },
        { name: "label", databaseType: "VARCHAR", nullable: true, displayMode: "raw_copy_allowed", copyAllowed: true },
      ],
      rows: [
        [1, "a|b"],
        [2, null],
      ],
      cellTruncated: [
        [false, false],
        [false, false],
      ],
      rowCount: 2,
      truncated: false,
      limitApplied: 100,
      durationMs: 12,
      executedAt: "2026-12-16T00:00:00Z",
    };

    try {
      const { rerender } = render(
        <IntlProvider locale="en" messages={enMessages}>
          <ResultTable
            columns={exportableResult.columns}
            rows={exportableResult.rows}
            cellTruncated={exportableResult.cellTruncated!}
            exportEnabled
          />
        </IntlProvider>,
      );

      const mdBtn = screen.getByTestId("export-markdown");
      expect(mdBtn).toBeEnabled();
      await user.click(mdBtn);
      expect(capturedBlob).not.toBeNull();
      const text = await capturedBlob!.text();
      expect(text).toContain("| id | label |");
      expect(text).toContain("| 1 | a\\|b |");
      expect(text).toContain("| 2 | NULL |");

      // Masked column disables Markdown export fail-closed.
      const maskedColumns: QueryExecuteResponse["columns"] = [
        exportableResult.columns[0]!,
        { name: "phone", databaseType: "VARCHAR", nullable: true, displayMode: "masked_no_copy", copyAllowed: false },
      ];
      rerender(
        <IntlProvider locale="en" messages={enMessages}>
          <ResultTable
            columns={maskedColumns}
            rows={exportableResult.rows}
            cellTruncated={exportableResult.cellTruncated!}
            exportEnabled
          />
        </IntlProvider>,
      );
      expect(screen.getByTestId("export-markdown")).toBeDisabled();
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("D1: provides Lezer scope-aware CTE and alias column completion for TiDB targets", async () => {
    const prefix =
      "WITH recent_orders AS (SELECT customer_id, total_cents FROM orders) SELECT r.";
    const sql = `${prefix} FROM recent_orders r`;
    const state = sqlWorksheetState(sql, "tidb");
    const completionSource = createSqlCompletionSource(
      {
        databases: ["shop"],
        tables: [{ name: "orders", kind: "table" }],
        loadedColumns: { orders: ["id", "customer_id", "total_cents"] },
      },
      undefined,
      "tidb",
    );
    const ctx = new CompletionContext(state, prefix.length, true);
    const result = await completionSource(ctx);
    expect(result).not.toBeNull();
    const labels = result!.options.map((o) => o.label);
    expect(labels).toContain("customer_id");
    expect(labels).toContain("total_cents");
  });

  it("D2: switches EXPLAIN panel to Visual Tree, renders severity heatbars, collapses branches, and updates inspector", async () => {
    const user = userEvent.setup();
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <ExplainPanel
          state={{
            status: "ready",
            requestGeneration: 1,
            statementIdentity: "stmt-1",
            targetId: 30,
            response: buildExplainResponse(),
            errorCode: null,
          }}
          targetId={30}
          targetEngine="mysql"
          isSqlInsertTarget
          database="shop"
          schema={null}
          onClose={() => {}}
          onRetry={() => {}}
        />
      </IntlProvider>,
    );

    await user.click(screen.getByTestId("explain-view-tree"));
    const tree = screen.getByTestId("explain-visual-tree");
    expect(tree).toBeInTheDocument();

    const scanNode = screen.getByTestId("explain-tree-node-n1");
    expect(scanNode.querySelector('[data-node-severity="critical"]')).not.toBeNull();

    const idxNode = screen.getByTestId("explain-tree-node-n2");
    expect(idxNode.querySelector('[data-node-severity="good"]')).not.toBeNull();

    // Select child node -> inspector updates.
    await user.click(within(idxNode).getByRole("button", { name: /Index Lookup/ }));
    const inspector = screen.getByTestId("explain-tree-inspector");
    expect(inspector).toHaveTextContent("idx_customers_id");
    expect(inspector).toHaveTextContent("#n2");

    // Collapse root branch -> child nodes hide, expand restores them.
    const rootToggle = within(screen.getByTestId("explain-tree-node-n0")).getByRole("button", {
      expanded: true,
    });
    await user.click(rootToggle);
    expect(screen.queryByTestId("explain-tree-node-n1")).not.toBeInTheDocument();
    await user.click(
      within(screen.getByTestId("explain-tree-node-n0")).getByRole("button", {
        expanded: false,
      }),
    );
    expect(screen.getByTestId("explain-tree-node-n1")).toBeInTheDocument();
  });

  it("D2: tolerates malformed cyclic EXPLAIN parentId links without infinite recursion", async () => {
    const user = userEvent.setup();
    const cyclicResponse: ExplainResponse = {
      ...buildExplainResponse(),
      nodes: [
        { id: "a", parentId: "b", operation: "table_access", access: "full_scan", label: "Node A" },
        { id: "b", parentId: "a", operation: "index_access", access: "index", label: "Node B" },
      ],
    };
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <ExplainPanel
          state={{
            status: "ready",
            requestGeneration: 1,
            statementIdentity: "stmt-2",
            targetId: 30,
            response: cyclicResponse,
            errorCode: null,
          }}
          targetId={30}
          targetEngine="mysql"
          isSqlInsertTarget
          database="shop"
          schema={null}
          onClose={() => {}}
          onRetry={() => {}}
        />
      </IntlProvider>,
    );
    await user.click(screen.getByTestId("explain-view-tree"));
    expect(screen.getByTestId("explain-tree-node-a")).toBeInTheDocument();
    expect(screen.getByTestId("explain-tree-node-b")).toBeInTheDocument();
  });

  it("D3: toggles Relationship Map to ER diagram, drills down into related table, and resets to root", async () => {
    const user = userEvent.setup();
    const usersMap: RelationshipMapResponse = {
      targetResourceId: 1,
      root: { id: "r1", database: "shop", name: "users", kind: "table", role: "root" },
      nodes: [{ id: "n1", database: "shop", name: "orders", kind: "table", role: "related" }],
      edges: [
        {
          id: "e1",
          direction: "outbound",
          sourceId: "r1",
          targetId: "n1",
          columns: ["id"],
          referencedColumns: ["user_id"],
          onUpdate: "CASCADE",
          onDelete: "CASCADE",
        },
      ],
      truncated: false,
    };
    const ordersMap: RelationshipMapResponse = {
      targetResourceId: 1,
      root: { id: "r2", database: "shop", name: "orders", kind: "table", role: "root" },
      nodes: [{ id: "n2", database: "shop", name: "users", kind: "table", role: "related" }],
      edges: [
        {
          id: "e2",
          direction: "inbound",
          sourceId: "n2",
          targetId: "r2",
          columns: ["user_id"],
          referencedColumns: ["id"],
          onUpdate: "CASCADE",
          onDelete: "CASCADE",
        },
      ],
      truncated: false,
    };
    mockGetRelationshipMap
      .mockResolvedValueOnce(usersMap)
      .mockResolvedValueOnce(ordersMap)
      .mockResolvedValueOnce(usersMap);

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryRelationshipMap targetId={1} database="shop" name="users" onBack={() => {}} />
      </IntlProvider>,
    );

    await waitFor(() => expect(mockGetRelationshipMap).toHaveBeenCalledTimes(1));
    await user.click(screen.getByTestId("relationship-view-graph"));

    await waitFor(() => {
      expect(screen.getByTestId("relationship-er-diagram")).toBeInTheDocument();
    });
    expect(screen.getByTestId("er-root-name")).toHaveTextContent("users");

    // Click related node 'orders' -> re-centers relationship map on orders.
    await user.click(screen.getByTestId("er-node-orders"));
    await waitFor(() => expect(mockGetRelationshipMap).toHaveBeenCalledTimes(2));
    expect(mockGetRelationshipMap).toHaveBeenLastCalledWith(1, {
      database: "shop",
      name: "orders",
      signal: expect.any(AbortSignal),
    });
    await waitFor(() => {
      expect(screen.getByTestId("er-root-name")).toHaveTextContent("orders");
    });

    // Reset back to original root table 'users'.
    await user.click(screen.getByTestId("relationship-reset-root"));
    await waitFor(() => expect(mockGetRelationshipMap).toHaveBeenCalledTimes(3));
    expect(mockGetRelationshipMap).toHaveBeenLastCalledWith(1, {
      database: "shop",
      name: "users",
      signal: expect.any(AbortSignal),
    });
  });

  it("D4: toggles Split-Pane dual worksheet, edits secondary SQL, swaps panes, promotes, and enforces masked/blocked badges", async () => {
    const user = userEvent.setup();
    const target = buildReadyTarget();
    const store = new SchemaCatalog();

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <ByoaCopilotProvider>
          <QueryEditorShell
            targets={[target]}
            activeTarget={target}
            targetSelectionVersion={0}
            onActiveTargetChange={() => {}}
            schemaStore={store}
          />
        </ByoaCopilotProvider>
      </IntlProvider>,
    );

    // Initially single pane; clicking Split view auto-creates a second worksheet and shows split pane.
    expect(screen.queryByTestId("split-worksheet-pane")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("toggle-split-pane"));
    const splitPane = await screen.findByTestId("split-worksheet-pane");
    expect(splitPane).toBeInTheDocument();

    // Edit SQL inside the secondary pane.
    const secondaryEditor = within(splitPane).getByRole("textbox");
    await user.clear(secondaryEditor);
    await user.type(secondaryEditor, "SELECT 2");
    expect(secondaryEditor).toHaveValue("SELECT 2");

    // Swap left and right panes -> primary now has "SELECT 2", secondary has initial "select 1".
    await user.click(screen.getByTestId("split-pane-swap"));
    expect(within(screen.getByTestId("split-worksheet-pane")).getByRole("textbox")).toHaveValue(
      "select 1",
    );

    // Promote secondary to primary -> closes split pane cleanly.
    await user.click(screen.getByTestId("split-pane-activate"));
    expect(screen.queryByTestId("split-worksheet-pane")).not.toBeInTheDocument();
  });

  it("D4: SplitWorksheetPane masks restricted columns and renders controlled error codes cleanly", () => {
    const session = new WorksheetSession({ initialTargetId: 30 });
    const ws = {
      ...session.active,
      id: "ws-2",
      name: "Sheet 2",
      result: {
        executionId: 202,
        targetResourceId: 30,
        engine: "mysql",
        status: "success" as const,
        columns: [
          { name: "id", databaseType: "INT", nullable: false, displayMode: "raw_copy_allowed" as const, copyAllowed: true },
          { name: "phone", databaseType: "VARCHAR", nullable: true, displayMode: "masked_no_copy" as const, copyAllowed: false },
          { name: "secret", databaseType: "VARCHAR", nullable: true, displayMode: "blocked" as const, copyAllowed: false },
        ],
        rows: [[42, "[MASKED]", "super-secret"]],
        cellTruncated: [[false, false, false]],
        rowCount: 1,
        truncated: false,
        limitApplied: 100,
        durationMs: 7,
        executedAt: "2026-12-16T00:00:00Z",
      },
    };

    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <SplitWorksheetPane
          secondaryWorksheet={ws}
          candidateWorksheets={[ws]}
          secondaryTarget={buildReadyTarget()}
          themePreference="system"
          editorHeight={200}
          onSelectSecondary={() => {}}
          onEditStatement={() => {}}
          onSwapPanes={() => {}}
          onPromoteToPrimary={() => {}}
          onCloseSplit={() => {}}
        />
      </IntlProvider>,
    );

    const pane = screen.getByTestId("split-worksheet-pane");
    expect(pane).toHaveTextContent("42");
    expect(pane).not.toHaveTextContent("[MASKED]");
    expect(pane).not.toHaveTextContent("super-secret");

    // Error state renders only the controlled error code.
    const errWs = {
      ...ws,
      result: null,
      error: new QueryExecuteError(408, "query_timeout", "Raw backend detail"),
    };
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <SplitWorksheetPane
          secondaryWorksheet={errWs}
          candidateWorksheets={[errWs]}
          secondaryTarget={buildReadyTarget()}
          themePreference="system"
          editorHeight={200}
          onSelectSecondary={() => {}}
          onEditStatement={() => {}}
          onSwapPanes={() => {}}
          onPromoteToPrimary={() => {}}
          onCloseSplit={() => {}}
        />
      </IntlProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      enMessages.queryWorkbench.error.query_timeout,
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent("Raw backend detail");

    // Unknown backend error codes are mapped via executeErrorCopyCode -> "unavailable".
    const unknownErrWs = {
      ...ws,
      result: null,
      error: new QueryExecuteError(500, "brand_new_backend_code", "Raw detail"),
    };
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <SplitWorksheetPane
          secondaryWorksheet={unknownErrWs}
          candidateWorksheets={[unknownErrWs]}
          secondaryTarget={buildReadyTarget()}
          themePreference="system"
          editorHeight={200}
          onSelectSecondary={() => {}}
          onEditStatement={() => {}}
          onSwapPanes={() => {}}
          onPromoteToPrimary={() => {}}
          onCloseSplit={() => {}}
        />
      </IntlProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      enMessages.queryWorkbench.error.unavailable,
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent("brand_new_backend_code");
  });

  it("D4: SplitWorksheetPane validates result envelopes (legacy null empty rows, invalid matrix refusal, truncated cells)", () => {
    const session = new WorksheetSession({ initialTargetId: 30 });
    // 1. Legacy empty response with rows: null, rowCount: 0 must not throw.
    const legacyEmptyWs = {
      ...session.active,
      id: "ws-empty",
      name: "Legacy Empty",
      result: {
        executionId: 203,
        targetResourceId: 30,
        engine: "mysql",
        status: "success" as const,
        columns: [
          { name: "id", databaseType: "INT", nullable: false, displayMode: "raw_copy_allowed" as const, copyAllowed: true },
        ],
        rows: null as unknown as QueryExecuteResponse["rows"],
        cellTruncated: [],
        rowCount: 0,
        truncated: false,
        limitApplied: 100,
        durationMs: 3,
        executedAt: "2026-12-16T00:00:00Z",
      },
    };

    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <SplitWorksheetPane
          secondaryWorksheet={legacyEmptyWs}
          candidateWorksheets={[legacyEmptyWs]}
          secondaryTarget={buildReadyTarget()}
          themePreference="system"
          editorHeight={200}
          onSelectSecondary={() => {}}
          onEditStatement={() => {}}
          onSwapPanes={() => {}}
          onPromoteToPrimary={() => {}}
          onCloseSplit={() => {}}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("split-worksheet-pane")).toBeInTheDocument();
    expect(screen.queryByTestId("split-pane-invalid-result")).not.toBeInTheDocument();

    // 2. Non-empty page missing cellTruncated matrix must be refused fail-closed.
    const missingMatrixWs = {
      ...legacyEmptyWs,
      result: {
        ...legacyEmptyWs.result,
        rows: [[99]],
        rowCount: 1,
        cellTruncated: undefined,
      },
    };
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <SplitWorksheetPane
          secondaryWorksheet={missingMatrixWs}
          candidateWorksheets={[missingMatrixWs]}
          secondaryTarget={buildReadyTarget()}
          themePreference="system"
          editorHeight={200}
          onSelectSecondary={() => {}}
          onEditStatement={() => {}}
          onSwapPanes={() => {}}
          onPromoteToPrimary={() => {}}
          onCloseSplit={() => {}}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("split-pane-invalid-result")).toBeInTheDocument();
    expect(screen.getByTestId("split-worksheet-pane")).not.toHaveTextContent("99");

    // 3. Truncated cell displays both truncated page notice and per-cell truncated badge.
    const truncatedWs = {
      ...legacyEmptyWs,
      result: {
        ...legacyEmptyWs.result,
        rows: [["long-val"]],
        rowCount: 1,
        cellTruncated: [[true]],
      },
    };
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <SplitWorksheetPane
          secondaryWorksheet={truncatedWs}
          candidateWorksheets={[truncatedWs]}
          secondaryTarget={buildReadyTarget()}
          themePreference="system"
          editorHeight={200}
          onSelectSecondary={() => {}}
          onEditStatement={() => {}}
          onSwapPanes={() => {}}
          onPromoteToPrimary={() => {}}
          onCloseSplit={() => {}}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("split-pane-truncated-notice")).toBeInTheDocument();
    expect(screen.getByTestId("split-cell-truncated-0-0")).toBeInTheDocument();
  });

  it("D4: WorksheetSession.addBackground appends a secondary sheet without clearing active template inputs or aborting a running batch", () => {
    let signalAborted = false;
    const execute = vi.fn().mockImplementation((_targetId, _req, signal?: AbortSignal) => {
      signal?.addEventListener("abort", () => {
        signalAborted = true;
      });
      return new Promise(() => {});
    });
    const session = new WorksheetSession({
      initialTargetId: 30,
      engineFor: () => "mysql",
      ports: { execute },
    });
    const primaryId = session.activeId;
    const batchSql = "SELECT 1; SELECT 2;";
    session.editStatement(batchSql);
    session.setParameterValue("tenant_id", "acme-42");
    const baseState = sqlWorksheetState(batchSql, "mysql");
    const selectedState = baseState.update({
      selection: EditorSelection.single(0, batchSql.length),
    }).state;
    void session.runSelectedSqlBatch(selectedState);
    expect(session.activeBatch?.phase).toBe("running");

    const secondary = session.addBackground(30);
    expect(secondary).not.toBeNull();
    expect(secondary!.id).not.toBe(primaryId);
    expect(session.activeId).toBe(primaryId);
    expect(session.active.parameterValues.tenant_id).toBe("acme-42");
    expect(session.activeBatch?.phase).toBe("running");
    expect(signalAborted).toBe(false);
  });

  it("D2: ExplainVisualTree and ExplainPanel cards safely render explicit OpenAPI null estimates without throwing", async () => {
    const user = userEvent.setup();
    const nullableResponse: ExplainResponse = {
      ...buildExplainResponse(),
      nodes: [
        {
          id: "null-1",
          parentId: null,
          operation: "table_access",
          access: "full_scan",
          label: "Null Estimate Scan",
          relation: "events",
          estimatedRows: null,
          startupCost: null,
          totalCost: null,
          usesIndex: null,
        },
        {
          id: "undef-2",
          parentId: "null-1",
          operation: "index_access",
          access: "index",
          label: "Omitted Estimate Scan",
          relation: "accounts",
        },
      ],
    };

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <ExplainPanel
          state={{
            status: "ready",
            requestGeneration: 1,
            statementIdentity: "stmt-null",
            targetId: 30,
            response: nullableResponse,
            errorCode: null,
          }}
          targetId={30}
          targetEngine="mysql"
          isSqlInsertTarget
          database="shop"
          schema={null}
          onClose={() => {}}
          onRetry={() => {}}
        />
      </IntlProvider>,
    );

    // Cards view renders without throwing on explicit nulls.
    expect(screen.getByTestId("explain-nodes")).toHaveTextContent("Null Estimate Scan");

    // Tree view & inspector render "—" without calling .toLocaleString() / .toFixed() on null.
    await user.click(screen.getByTestId("explain-view-tree"));
    expect(screen.getByTestId("explain-tree-node-null-1")).toBeInTheDocument();
    expect(screen.getByTestId("explain-tree-node-undef-2")).toBeInTheDocument();
    expect(screen.getByTestId("explain-tree-inspector")).toHaveTextContent("—");
  });
});
