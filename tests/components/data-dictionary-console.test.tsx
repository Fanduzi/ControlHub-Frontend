import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  routerPushMock,
  searchDataDictionaryMock,
  listCatalogNotesMock,
  upsertCatalogNoteMock,
  deleteCatalogNoteMock,
  listFavoriteTablesMock,
  addFavoriteTableMock,
  removeFavoriteTableMock,
  getDatabaseERGraphMock,
  getQueryTargetsMock,
  getSchemaDatabasesMock,
  getSchemaSchemasMock,
} = vi.hoisted(() => ({
  routerPushMock: vi.fn(),
  searchDataDictionaryMock: vi.fn(),
  listCatalogNotesMock: vi.fn(),
  upsertCatalogNoteMock: vi.fn(),
  deleteCatalogNoteMock: vi.fn(),
  listFavoriteTablesMock: vi.fn(),
  addFavoriteTableMock: vi.fn(),
  removeFavoriteTableMock: vi.fn(),
  getDatabaseERGraphMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  getSchemaDatabasesMock: vi.fn(),
  getSchemaSchemasMock: vi.fn(),
}));

let currentSearchParams = new URLSearchParams();

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPushMock, replace: vi.fn() }),
  useSearchParams: () => currentSearchParams,
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", theme: "light", setTheme: vi.fn() }),
}));

vi.mock("@xyflow/react", () => ({
  ReactFlow: ({
    nodeTypes,
    nodes,
    edges,
    onEdgeClick,
    onNodesChange,
    ariaLabelConfig,
    edgesFocusable,
  }: {
    nodeTypes: Record<string, React.ComponentType<Record<string, unknown>>>;
    nodes: Array<{
      id: string;
      type?: string;
      position: { x: number; y: number };
      data: Record<string, unknown>;
    }>;
    edges: Array<{
      id: string;
      label?: string;
      animated?: boolean;
      ariaLabel?: string;
      style?: { strokeDasharray?: string; strokeWidth?: number; opacity?: number };
    }>;
    onEdgeClick?: (event: React.MouseEvent, edge: { id: string }) => void;
    onNodesChange?: (
      changes: Array<{
        id: string;
        type: "position";
        position: { x: number; y: number };
      }>,
    ) => void;
    ariaLabelConfig?: Record<string, string>;
    edgesFocusable?: boolean;
  }) => (
    <div
      data-testid="react-flow-mock"
      data-edges-focusable={String(edgesFocusable ?? true)}
      data-zoom-in-label={ariaLabelConfig?.["controls.zoomIn.ariaLabel"] ?? ""}
      data-zoom-out-label={ariaLabelConfig?.["controls.zoomOut.ariaLabel"] ?? ""}
      data-fit-view-label={ariaLabelConfig?.["controls.fitView.ariaLabel"] ?? ""}
      data-controls-label={ariaLabelConfig?.["controls.ariaLabel"] ?? ""}
    >
      <div data-testid="react-flow-nodes">
        {nodes?.map((node) => {
          const NodeComponent = nodeTypes?.[node.type ?? "erDatabaseTable"];
          return NodeComponent ? (
            <div
              key={node.id}
              data-testid={`flow-node-wrapper-${node.id}`}
              data-pos-x={String(node.position.x)}
              data-pos-y={String(node.position.y)}
            >
              <button
                type="button"
                data-testid={`simulate-drag-${node.id}`}
                onClick={() =>
                  onNodesChange?.([
                    { id: node.id, type: "position", position: { x: 420, y: 260 } },
                  ])
                }
              >
                drag-{node.id}
              </button>
              <NodeComponent data={node.data} />
            </div>
          ) : null;
        })}
      </div>
      <div data-testid="react-flow-edges">
        {edges?.map((edge) => (
          <button
            key={edge.id}
            type="button"
            data-testid={`flow-edge-${edge.id}`}
            data-dashed={edge.style?.strokeDasharray ? "true" : "false"}
            data-animated={edge.animated ? "true" : "false"}
            data-aria-label={edge.ariaLabel ?? ""}
            onClick={(event) => onEdgeClick?.(event, edge)}
          >
            {edge.label ?? edge.id}
          </button>
        ))}
      </div>
    </div>
  ),
  Background: () => null,
  Controls: ({ "aria-label": ariaLabel }: { "aria-label"?: string }) => (
    <div data-testid="react-flow-controls" aria-label={ariaLabel} />
  ),
  Handle: () => null,
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
  MarkerType: { ArrowClosed: "arrowclosed" },
}));

vi.mock("@/services/data-dictionary", () => ({
  searchDataDictionary: searchDataDictionaryMock,
  listCatalogNotes: listCatalogNotesMock,
  upsertCatalogNote: upsertCatalogNoteMock,
  deleteCatalogNote: deleteCatalogNoteMock,
  listFavoriteTables: listFavoriteTablesMock,
  addFavoriteTable: addFavoriteTableMock,
  removeFavoriteTable: removeFavoriteTableMock,
  getDatabaseERGraph: getDatabaseERGraphMock,
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: getQueryTargetsMock,
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: getSchemaDatabasesMock,
  getSchemaSchemas: getSchemaSchemasMock,
}));

import { DataDictionaryConsole } from "@/components/databases/dictionary/data-dictionary-console";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { consumePendingQuerySql } from "@/lib/byoa-sql-handoff";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import type { DatabaseERGraphResponse } from "@/types/data-dictionary";
import type { QueryTarget } from "@/types/query-target";

const MYSQL_TARGET: QueryTarget = {
  resourceId: 12,
  resourceName: "mysql-shop",
  displayName: "Shop MySQL",
  resourceType: "database_instance",
  readiness: "ready",
  capability: {
    queryKind: "sql",
    supportsSchemaBrowser: true,
    supportsExplain: true,
  },
  connectionContext: {
    engine: "mysql",
    environment: "staging",
    host: "10.0.0.12",
    port: 3306,
  },
  connections: [{ database: "shop_demo", defaultSchema: "", enabled: true }],
  governance: {
    executionEnabled: true,
    approvalRequired: false,
    maxRows: 500,
    timeoutSeconds: 30,
  },
  availableActions: {
    run: true,
    explain: true,
    export: true,
    requestAccess: false,
  },
} as unknown as QueryTarget;

const PG_TARGET_99: QueryTarget = {
  resourceId: 99,
  resourceName: "pg-commerce",
  displayName: "Commerce PG",
  resourceType: "database_instance",
  readiness: "ready",
  capability: {
    queryKind: "sql",
    supportsSchemaBrowser: true,
    supportsExplain: true,
  },
  connectionContext: {
    engine: "postgresql",
    environment: "production",
    host: "10.0.0.99",
    port: 5432,
  },
  connections: [
    { database: "legacy_disabled", defaultSchema: "old", enabled: false },
    { database: "store", defaultSchema: "sales", enabled: true },
    { database: "warehouse", defaultSchema: "analytics", enabled: true },
  ],
  governance: {
    executionEnabled: true,
    approvalRequired: false,
    maxRows: 500,
    timeoutSeconds: 30,
  },
  availableActions: {
    run: true,
    explain: true,
    export: true,
    requestAccess: false,
  },
} as unknown as QueryTarget;

const SAMPLE_ER_GRAPH: DatabaseERGraphResponse = {
  targetId: 12,
  engine: "mysql",
  database: "shop_demo",
  schema: "",
  truncated: false,
  totalTables: 4,
  nodes: [
    {
      table: "orders",
      comment: "订单主表",
      businessNote: "核心交易主表",
      tags: ["核心业务"],
      isFavorite: true,
      columns: [
        {
          name: "id",
          dataType: "bigint",
          isPrimaryKey: true,
          isForeignKey: false,
          comment: "",
          businessNote: "",
        },
        {
          name: "user_id",
          dataType: "bigint",
          isPrimaryKey: false,
          isForeignKey: true,
          comment: "",
          businessNote: "",
        },
        {
          name: "merchant_id",
          dataType: "bigint",
          isPrimaryKey: false,
          isForeignKey: false,
          comment: "",
          businessNote: "",
        },
      ],
    },
    {
      table: "users",
      comment: "用户表",
      businessNote: "买家账户",
      tags: [],
      isFavorite: false,
      columns: [
        {
          name: "id",
          dataType: "bigint",
          isPrimaryKey: true,
          isForeignKey: false,
          comment: "",
          businessNote: "",
        },
      ],
    },
    {
      table: "merchants",
      comment: "商户表",
      businessNote: "",
      tags: [],
      isFavorite: false,
      columns: [
        {
          name: "id",
          dataType: "bigint",
          isPrimaryKey: true,
          isForeignKey: false,
          comment: "",
          businessNote: "",
        },
      ],
    },
    {
      table: "audit_logs",
      comment: "独立审计日志表",
      businessNote: "",
      tags: [],
      isFavorite: false,
      columns: [
        {
          name: "id",
          dataType: "bigint",
          isPrimaryKey: true,
          isForeignKey: false,
          comment: "",
          businessNote: "",
        },
      ],
    },
  ],
  edges: [
    {
      id: "orders.user_id->users.id",
      sourceTable: "orders",
      sourceColumn: "user_id",
      targetTable: "users",
      targetColumn: "id",
      relationType: "foreign_key",
      joinSqlSnippet:
        "SELECT a.*, b.*\nFROM `orders` AS a\nINNER JOIN `users` AS b ON a.`user_id` = b.`id`\nLIMIT 50;",
    },
    {
      id: "orders.merchant_id->merchants.id",
      sourceTable: "orders",
      sourceColumn: "merchant_id",
      targetTable: "merchants",
      targetColumn: "id",
      relationType: "inferred",
      joinSqlSnippet:
        "SELECT a.*, b.*\nFROM `orders` AS a\nINNER JOIN `merchants` AS b ON a.`merchant_id` = b.`id`\nLIMIT 50;",
    },
  ],
};

function makeConsoleElement(options?: {
  role?: "admin" | "editor" | "viewer";
  locale?: "en" | "zh-CN";
}) {
  const role = options?.role ?? "editor";
  const locale = options?.locale ?? "en";
  const messages = locale === "zh-CN" ? zhMessages : enMessages;

  return (
    <IntlProvider locale={locale} messages={messages}>
      <OperatorSessionProvider
        initialIdentity={{
          userId: 42,
          email: `${role}@example.com`,
          displayName: "Demo Operator",
          role,
        }}
      >
        <DataDictionaryConsole />
      </OperatorSessionProvider>
    </IntlProvider>
  );
}

function renderConsole(options?: {
  role?: "admin" | "editor" | "viewer";
  locale?: "en" | "zh-CN";
  search?: string;
}) {
  currentSearchParams = new URLSearchParams(options?.search ?? "");
  return render(makeConsoleElement(options));
}

describe("v1.15.0 DataDictionaryConsole (/databases/dictionary)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    currentSearchParams = new URLSearchParams();

    listFavoriteTablesMock.mockResolvedValue({
      items: [
        {
          resourceId: 12,
          database: "shop_demo",
          schema: "",
          table: "orders",
          resourceDisplayName: "Shop MySQL",
          engine: "mysql",
          environment: "staging",
          createdAt: "2026-12-17T08:00:00Z",
        },
      ],
    });
    listCatalogNotesMock.mockResolvedValue({ items: [] });
    searchDataDictionaryMock.mockResolvedValue({
      items: [],
      skipped: [],
      targetsChecked: 1,
      targetLimit: 20,
      truncated: false,
    });
    getQueryTargetsMock.mockResolvedValue({
      items: [MYSQL_TARGET],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getSchemaDatabasesMock.mockResolvedValue({
      targetResourceId: 12,
      defaultDatabase: "shop_demo",
      items: [{ name: "shop_demo", isDefault: true }],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getSchemaSchemasMock.mockResolvedValue({
      targetResourceId: 12,
      database: "shop_demo",
      items: [{ name: "public" }],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getDatabaseERGraphMock.mockResolvedValue(SAMPLE_ER_GRAPH);
  });

  it("aborts superseded search requests and ignores stale late responses", async () => {
    const signals: AbortSignal[] = [];
    let resolveFirst!: (val: unknown) => void;
    searchDataDictionaryMock
      .mockImplementationOnce((_q: string, opts?: { signal?: AbortSignal }) => {
        if (opts?.signal) signals.push(opts.signal);
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      })
      .mockImplementationOnce((_q: string, opts?: { signal?: AbortSignal }) => {
        if (opts?.signal) signals.push(opts.signal);
        return Promise.resolve({
          items: [
            {
              targetId: 12,
              displayName: "Shop MySQL",
              engine: "mysql",
              environment: "staging",
              readiness: "ready",
              database: "shop_demo",
              object: "payments",
              kind: "table",
              businessNote: "Authoritative payment ledger",
            },
          ],
          skipped: [],
          targetsChecked: 1,
          targetLimit: 20,
          truncated: false,
        });
      });

    const user = userEvent.setup();
    renderConsole();

    const input = screen.getByTestId("dictionary-search-input");
    await user.type(input, "ord");
    await waitFor(() => expect(searchDataDictionaryMock).toHaveBeenCalledTimes(1));

    await user.clear(input);
    await user.type(input, "pay");
    await waitFor(() => expect(searchDataDictionaryMock).toHaveBeenCalledTimes(2));

    expect(signals[0]?.aborted).toBe(true);
    expect(await screen.findByText("shop_demo.payments")).toBeVisible();

    await act(async () => {
      resolveFirst({
        items: [
          {
            targetId: 12,
            displayName: "Shop MySQL",
            engine: "mysql",
            environment: "staging",
            readiness: "ready",
            database: "shop_demo",
            object: "stale_orders",
            kind: "table",
          },
        ],
        skipped: [],
        targetsChecked: 1,
        targetLimit: 20,
        truncated: false,
      });
    });

    expect(screen.queryByText("shop_demo.stale_orders")).not.toBeInTheDocument();
    expect(screen.getByText("shop_demo.payments")).toBeVisible();
  });

  it("allows editors to upsert & delete business notes with tags and syncs search rows, while gating viewers read-only", async () => {
    searchDataDictionaryMock.mockResolvedValue({
      items: [
        {
          targetId: 12,
          displayName: "Shop MySQL",
          engine: "mysql",
          environment: "staging",
          readiness: "ready",
          database: "shop_demo",
          object: "orders",
          kind: "table",
          column: "status",
          comment: "order status enum",
          businessNote: "",
          tags: [],
          isFavorite: true,
        },
      ],
      skipped: [],
      targetsChecked: 1,
      targetLimit: 20,
      truncated: false,
    });
    upsertCatalogNoteMock.mockResolvedValue({
      id: 77,
      resourceId: 12,
      database: "shop_demo",
      schema: "",
      table: "orders",
      column: "status",
      businessNote: "0=Pending, 1=Paid, 2=Refunded",
      tags: ["Core"],
      createdAt: "2026-12-17T08:00:00Z",
      updatedAt: "2026-12-17T08:00:00Z",
    });
    deleteCatalogNoteMock.mockResolvedValue(undefined);

    const user = userEvent.setup();
    const { unmount } = renderConsole({ role: "editor", search: "q=status" });

    expect(
      await screen.findByTestId("dictionary-result-orders-status"),
    ).toBeVisible();

    await user.click(screen.getByText("shop_demo.orders.status"));
    const textarea = await screen.findByTestId("inspector-note-textarea");
    await user.clear(textarea);
    await user.type(textarea, "0=Pending, 1=Paid, 2=Refunded");
    await user.type(screen.getByTestId("inspector-tag-input"), "Core");
    await user.click(screen.getByTestId("inspector-add-tag"));
    await user.click(screen.getByTestId("inspector-save-note"));

    await waitFor(() => {
      expect(upsertCatalogNoteMock).toHaveBeenCalledWith({
        resourceId: 12,
        database: "shop_demo",
        schema: "",
        table: "orders",
        column: "status",
        businessNote: "0=Pending, 1=Paid, 2=Refunded",
        tags: ["Core"],
      });
    });
    expect(await screen.findByTestId("inspector-note-feedback")).toHaveTextContent(
      "Business note saved.",
    );

    const deleteBtn = await screen.findByTestId("inspector-delete-note");
    await user.click(deleteBtn);
    await waitFor(() => {
      expect(deleteCatalogNoteMock).toHaveBeenCalledWith(77);
    });
    expect(await screen.findByTestId("inspector-note-feedback")).toHaveTextContent(
      "Business note deleted.",
    );

    unmount();

    // Viewer role: strictly read-only in inspector
    renderConsole({ role: "viewer", search: "q=status" });
    expect(
      await screen.findByTestId("dictionary-result-orders-status"),
    ).toBeVisible();
    await user.click(screen.getByText("shop_demo.orders.status"));

    expect(
      await screen.findByTestId("inspector-viewer-readonly"),
    ).toBeVisible();
    expect(screen.queryByTestId("inspector-note-textarea")).not.toBeInTheDocument();
    expect(screen.queryByTestId("inspector-save-note")).not.toBeInTheDocument();
    expect(screen.queryByTestId("inspector-delete-note")).not.toBeInTheDocument();
  });

  it("toggles favorite tables from the strip and search results", async () => {
    removeFavoriteTableMock.mockResolvedValue(undefined);
    addFavoriteTableMock.mockResolvedValue({
      resourceId: 12,
      database: "shop_demo",
      schema: "",
      table: "users",
      resourceDisplayName: "Shop MySQL",
      engine: "mysql",
      environment: "staging",
      createdAt: "2026-12-17T08:00:00Z",
    });
    searchDataDictionaryMock.mockResolvedValue({
      items: [
        {
          targetId: 12,
          displayName: "Shop MySQL",
          engine: "mysql",
          environment: "staging",
          readiness: "ready",
          database: "shop_demo",
          object: "users",
          kind: "table",
          isFavorite: false,
        },
      ],
      skipped: [],
      targetsChecked: 1,
      targetLimit: 20,
      truncated: false,
    });

    const user = userEvent.setup();
    renderConsole({ search: "q=users" });

    expect(await screen.findByTestId("favorite-chip-orders")).toBeVisible();
    await user.click(screen.getByTestId("favorite-unstar-orders"));
    await waitFor(() => {
      expect(removeFavoriteTableMock).toHaveBeenCalledWith({
        resourceId: 12,
        database: "shop_demo",
        schema: "",
        table: "orders",
      });
    });
    await waitFor(() => {
      expect(
        screen.queryByTestId("favorite-chip-orders"),
      ).not.toBeInTheDocument();
    });

    await user.click(await screen.findByTestId("result-star-users"));
    await waitFor(() => {
      expect(addFavoriteTableMock).toHaveBeenCalledWith({
        resourceId: 12,
        database: "shop_demo",
        schema: "",
        table: "users",
      });
    });
    expect(await screen.findByTestId("favorite-chip-users")).toBeVisible();
  });

  it("renders ER graph physical (solid, non-animated) + inferred edges, clears selected edge when hiding inferred links, and hands off JOIN SQL to /query", async () => {
    const user = userEvent.setup();
    renderConsole({ locale: "zh-CN" });

    // P1 #4: Strictly on search tab -> no ER selector metadata fetches!
    expect(getSchemaDatabasesMock).not.toHaveBeenCalled();
    expect(getSchemaSchemasMock).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("dictionary-tab-er"));

    await waitFor(() => {
      expect(getDatabaseERGraphMock).toHaveBeenCalledWith(
        12,
        { database: "shop_demo" },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    expect(await screen.findByTestId("database-er-canvas")).toBeVisible();

    // P2 #9: Physical FK edge must NEVER be animated or dashed even when selected!
    const fkEdge = screen.getByTestId("flow-edge-orders.user_id->users.id");
    expect(fkEdge).toHaveAttribute("data-dashed", "false");
    expect(fkEdge).toHaveAttribute("data-animated", "false");

    const inferredEdge = screen.getByTestId(
      "flow-edge-orders.merchant_id->merchants.id",
    );
    expect(inferredEdge).toHaveAttribute("data-dashed", "true");
    expect(inferredEdge).toHaveAttribute("data-animated", "false");

    // P2 #10: Localized Chinese controls and edge labels + aria-pressed on edge list
    const rfMock = screen.getByTestId("react-flow-mock");
    expect(rfMock).toHaveAttribute("data-zoom-in-label", "放大");
    expect(rfMock).toHaveAttribute("data-zoom-out-label", "缩小");
    expect(rfMock).toHaveAttribute("data-fit-view-label", "自适应视图");
    expect(rfMock).toHaveAttribute("data-edges-focusable", "false");
    expect(fkEdge.getAttribute("data-aria-label")).toContain("物理外键");
    expect(
      screen.getByTestId("er-edge-item-orders.user_id->users.id"),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByTestId("er-edge-item-orders.merchant_id->merchants.id"),
    ).toHaveAttribute("aria-pressed", "false");

    // P2 #10: Node dragging persists via onNodesChange
    await user.click(screen.getByTestId("simulate-drag-orders"));
    expect(screen.getByTestId("flow-node-wrapper-orders")).toHaveAttribute(
      "data-pos-x",
      "420",
    );
    expect(screen.getByTestId("flow-node-wrapper-orders")).toHaveAttribute(
      "data-pos-y",
      "260",
    );

    // Select the inferred edge and verify JOIN SQL preview
    await user.click(
      screen.getByTestId("er-edge-item-orders.merchant_id->merchants.id"),
    );
    expect(
      screen.getByTestId("er-edge-item-orders.merchant_id->merchants.id"),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("er-join-sql-snippet")).toHaveTextContent(
      "INNER JOIN `merchants` AS b ON a.`merchant_id` = b.`id`",
    );

    // P1 #6: Toggle OFF "显示 *_id 推断关联" -> clears selected hidden inferred edge
    // instead of silently sending an unrelated default edge!
    const inferredToggle = screen.getByTestId("er-toggle-inferred");
    expect(inferredToggle).toBeChecked();
    await user.click(inferredToggle);
    expect(inferredToggle).not.toBeChecked();
    expect(
      screen.queryByTestId("flow-edge-orders.merchant_id->merchants.id"),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("er-join-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("er-open-join-workbench")).not.toBeInTheDocument();

    // Explicitly select connected pair orders -> users to build JOIN SQL
    await user.click(screen.getByTestId("er-table-select-orders"));
    await user.click(screen.getByTestId("er-table-select-users"));
    expect(screen.getByTestId("er-join-sql-snippet")).toHaveTextContent(
      "INNER JOIN `users` AS b ON a.`user_id` = b.`id`",
    );

    await user.click(screen.getByTestId("er-open-join-workbench"));
    expect(routerPushMock).toHaveBeenCalledWith(
      "/query?targetId=12&database=shop_demo",
    );
    const pending = consumePendingQuerySql(
      deriveOperatorStorageScope({ userId: 42 }),
    );
    expect(pending).not.toBeNull();
    expect(pending?.sql).toContain("INNER JOIN `users` AS b");
    expect(pending?.queryBinding).toEqual({
      targetId: 12,
      engine: "mysql",
      database: "shop_demo",
      schema: null,
    });
  });

  // -------------------------------------------------------------------------
  // P1 #1: Cross-table note corruption protection & noteLoading abort reset
  // -------------------------------------------------------------------------
  describe("P1 #1: note mutation selection generation guard & noteLoading abort reset", () => {
    it("prevents delayed PUT/DELETE from corrupting another selected table or an A->B->A revisit, while updating background rows", async () => {
      searchDataDictionaryMock.mockResolvedValue({
        items: [
          {
            targetId: 12,
            displayName: "Commerce PG",
            engine: "postgresql",
            environment: "production",
            readiness: "ready",
            database: "store",
            schema: "sales",
            object: "orders",
            kind: "table",
            businessNote: "Note orders",
            tags: ["orders"],
          },
          {
            targetId: 12,
            displayName: "Commerce PG",
            engine: "postgresql",
            environment: "production",
            readiness: "ready",
            database: "store",
            schema: "sales",
            object: "payments",
            kind: "table",
            businessNote: "Note payments",
            tags: ["payments"],
          },
        ],
        skipped: [],
        targetsChecked: 1,
        targetLimit: 20,
        truncated: false,
      });

      listCatalogNotesMock.mockImplementation((params?: { table?: string }) => {
        if (params?.table === "orders") {
          return Promise.resolve({
            items: [
              {
                id: 101,
                resourceId: 12,
                database: "store",
                schema: "sales",
                table: "orders",
                column: "",
                businessNote: "Note orders",
                tags: ["orders"],
                createdAt: "2026-12-17T08:00:00Z",
                updatedAt: "2026-12-17T08:00:00Z",
              },
            ],
          });
        }
        if (params?.table === "payments") {
          return Promise.resolve({
            items: [
              {
                id: 102,
                resourceId: 12,
                database: "store",
                schema: "sales",
                table: "payments",
                column: "",
                businessNote: "Note payments",
                tags: ["payments"],
                createdAt: "2026-12-17T08:00:00Z",
                updatedAt: "2026-12-17T08:00:00Z",
              },
            ],
          });
        }
        return Promise.resolve({ items: [] });
      });

      let resolveOrdersPut!: (val: unknown) => void;
      upsertCatalogNoteMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOrdersPut = resolve;
          }),
      );

      const user = userEvent.setup();
      renderConsole({ role: "editor", search: "q=sales" });

      expect(await screen.findByText("store.sales.orders")).toBeVisible();
      await user.click(screen.getByText("store.sales.orders"));
      const textarea = await screen.findByTestId("inspector-note-textarea");
      await waitFor(() => expect(textarea).toHaveValue("Note orders"));

      await user.clear(textarea);
      await user.type(textarea, "Updated orders");
      await user.click(screen.getByTestId("inspector-save-note"));

      // Switch to payments while orders PUT is still in flight
      await user.click(screen.getByText("store.sales.payments"));
      await waitFor(() =>
        expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
          "Note payments",
        ),
      );

      // Release delayed orders PUT -> payments inspector MUST stay untouched!
      await act(async () => {
        resolveOrdersPut({
          id: 101,
          resourceId: 12,
          database: "store",
          schema: "sales",
          table: "orders",
          column: "",
          businessNote: "Updated orders",
          tags: ["orders"],
          createdAt: "2026-12-17T08:00:00Z",
          updatedAt: "2026-12-17T08:05:00Z",
        });
      });

      expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
        "Note payments",
      );
      expect(
        screen.queryByTestId("inspector-note-feedback"),
      ).not.toBeInTheDocument();
      // Background search row for orders WAS updated by full object key!
      expect(screen.getByTestId("dictionary-result-orders")).toHaveTextContent(
        "Updated orders",
      );

      // Now test delayed DELETE on orders after switching to payments (A -> B)
      await user.click(screen.getByText("store.sales.orders"));
      await waitFor(() =>
        expect(screen.getByTestId("inspector-delete-note")).toBeVisible(),
      );
      let resolveOrdersDelete!: () => void;
      deleteCatalogNoteMock.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveOrdersDelete = resolve;
          }),
      );
      await user.click(screen.getByTestId("inspector-delete-note"));

      await user.click(screen.getByText("store.sales.payments"));
      await waitFor(() =>
        expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
          "Note payments",
        ),
      );
      await act(async () => {
        resolveOrdersDelete();
      });

      expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
        "Note payments",
      );
      expect(screen.getByTestId("inspector-delete-note")).toBeVisible();
      expect(
        screen.queryByTestId("inspector-note-feedback"),
      ).not.toBeInTheDocument();

      // Now test A -> B -> A with a delayed failing PUT from gen A1
      let rejectOldPut!: (err: unknown) => void;
      upsertCatalogNoteMock.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectOldPut = reject;
          }),
      );
      await user.click(screen.getByText("store.sales.orders"));
      const areaA1 = screen.getByTestId("inspector-note-textarea");
      await user.clear(areaA1);
      await user.type(areaA1, "First attempt");
      await user.click(screen.getByTestId("inspector-save-note"));

      // Switch orders -> payments -> orders
      await user.click(screen.getByText("store.sales.payments"));
      await user.click(screen.getByText("store.sales.orders"));
      const areaA3 = screen.getByTestId("inspector-note-textarea");
      await waitFor(() => expect(areaA3).not.toBeDisabled());
      await user.clear(areaA3);
      await user.type(areaA3, "Fresh revisit draft");

      // Reject stale A1 PUT -> must NOT inject error or overwrite A3 draft!
      await act(async () => {
        rejectOldPut(new Error("stale failure"));
      });
      expect(screen.getByTestId("inspector-note-textarea")).toHaveValue(
        "Fresh revisit draft",
      );
      expect(screen.queryByText("Failed to save business note.")).toBeNull();
    });

    it("clears noteLoading immediately when saving aborts an in-flight note GET", async () => {
      searchDataDictionaryMock.mockResolvedValue({
        items: [
          {
            targetId: 12,
            displayName: "Shop MySQL",
            engine: "mysql",
            environment: "staging",
            readiness: "ready",
            database: "shop_demo",
            object: "orders",
            kind: "table",
            businessNote: "Initial preview",
            tags: [],
          },
        ],
        skipped: [],
        targetsChecked: 1,
        targetLimit: 20,
        truncated: false,
      });

      const getSignals: AbortSignal[] = [];
      listCatalogNotesMock.mockImplementation(
        (params?: { table?: string }, opts?: { signal?: AbortSignal }) => {
          if (params?.table === "orders") {
            if (opts?.signal) getSignals.push(opts.signal);
            return new Promise(() => {
              // Held indefinitely until aborted by Save
            });
          }
          return Promise.resolve({ items: [] });
        },
      );
      upsertCatalogNoteMock.mockResolvedValueOnce({
        id: 501,
        resourceId: 12,
        database: "shop_demo",
        schema: "",
        table: "orders",
        column: "",
        businessNote: "Saved while GET in flight",
        tags: [],
        createdAt: "2026-12-17T08:00:00Z",
        updatedAt: "2026-12-17T08:00:00Z",
      });

      const user = userEvent.setup();
      renderConsole({ role: "editor", search: "q=orders" });

      const ordersRow = await screen.findByTestId("dictionary-result-orders");
      await user.click(within(ordersRow).getByText("shop_demo.orders"));
      expect(screen.getByTestId("inspector-note-loading")).toBeVisible();

      const textarea = screen.getByTestId("inspector-note-textarea");
      await user.clear(textarea);
      await user.type(textarea, "Saved while GET in flight");
      await user.click(screen.getByTestId("inspector-save-note"));

      expect(getSignals[0]?.aborted).toBe(true);
      expect(await screen.findByTestId("inspector-note-feedback")).toHaveTextContent(
        "Business note saved.",
      );
      expect(
        screen.queryByTestId("inspector-note-loading"),
      ).not.toBeInTheDocument();
    });
  });

  // -------------------------------------------------------------------------
  // P1 #2 (dictionary links): Preserve schema in all /query URLs
  // -------------------------------------------------------------------------
  it("P1 #2: preserves schema in /query URLs across favorites, search rows, inspector, and ER JOIN handoff", async () => {
    listFavoriteTablesMock.mockResolvedValue({
      items: [
        {
          resourceId: 99,
          database: "store",
          schema: "sales",
          table: "orders",
          resourceDisplayName: "Commerce PG",
          engine: "postgresql",
          environment: "production",
          createdAt: "2026-12-17T08:00:00Z",
        },
      ],
    });
    searchDataDictionaryMock.mockResolvedValue({
      items: [
        {
          targetId: 99,
          displayName: "Commerce PG",
          engine: "postgresql",
          environment: "production",
          readiness: "ready",
          database: "store",
          schema: "sales",
          object: "orders",
          kind: "table",
          isFavorite: true,
        },
      ],
      skipped: [],
      targetsChecked: 1,
      targetLimit: 20,
      truncated: false,
    });
    getQueryTargetsMock.mockResolvedValue({
      items: [PG_TARGET_99],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getSchemaSchemasMock.mockResolvedValue({
      targetResourceId: 99,
      database: "store",
      items: [{ name: "sales" }, { name: "public" }],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getDatabaseERGraphMock.mockResolvedValue({
      ...SAMPLE_ER_GRAPH,
      targetId: 99,
      engine: "postgresql",
      database: "store",
      schema: "sales",
    });

    const user = userEvent.setup();
    renderConsole({ search: "q=orders" });

    expect(
      await screen.findByTestId("favorite-open-query-orders"),
    ).toHaveAttribute("href", "/query?targetId=99&database=store&schema=sales");

    const row = await screen.findByTestId("dictionary-result-orders");
    const rowQueryLink = row.querySelector('a[href*="/query"]');
    expect(rowQueryLink).toHaveAttribute(
      "href",
      "/query?targetId=99&database=store&schema=sales",
    );

    await user.click(within(row).getByText("store.sales.orders"));
    expect(screen.getByTestId("inspector-open-query")).toHaveAttribute(
      "href",
      "/query?targetId=99&database=store&schema=sales",
    );

    await user.click(screen.getByTestId("dictionary-tab-er"));
    expect(await screen.findByTestId("er-open-join-workbench")).toBeVisible();
    await user.click(screen.getByTestId("er-open-join-workbench"));
    expect(routerPushMock).toHaveBeenCalledWith(
      "/query?targetId=99&database=store&schema=sales",
    );
  });

  // -------------------------------------------------------------------------
  // P1 #3: Explicit pinned targetId never silently falls back to another target
  // -------------------------------------------------------------------------
  describe("P1 #3: explicit pinned targetId resolution without silent fallback", () => {
    it("resolves a second-page pinned target via getQueryTargets({ targetId }) and never queries target 12", async () => {
      getQueryTargetsMock.mockImplementation(
        (params?: { targetId?: number }) => {
          if (params?.targetId === 99) {
            return Promise.resolve({
              items: [PG_TARGET_99],
              pageInfo: {
                page: 1,
                pageSize: 50,
                totalItems: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPreviousPage: false,
              },
            });
          }
          return Promise.resolve({
            items: [MYSQL_TARGET],
            pageInfo: {
              page: 1,
              pageSize: 100,
              totalItems: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          });
        },
      );
      getSchemaSchemasMock.mockResolvedValue({
        targetResourceId: 99,
        database: "store",
        items: [{ name: "sales" }, { name: "public" }],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 2,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
      getDatabaseERGraphMock.mockResolvedValue({
        ...SAMPLE_ER_GRAPH,
        targetId: 99,
        engine: "postgresql",
        database: "store",
        schema: "sales",
      });

      renderConsole({
        search: "tab=er&targetId=99&database=store&schema=sales&table=orders",
      });

      await waitFor(() => {
        expect(getQueryTargetsMock).toHaveBeenCalledWith(
          { targetId: 99 },
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });
      await waitFor(() => {
        expect(getDatabaseERGraphMock).toHaveBeenCalledWith(
          99,
          { database: "store", schema: "sales" },
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });
      // Target 12 must NEVER be queried when target 99 was explicitly pinned!
      for (const call of getDatabaseERGraphMock.mock.calls) {
        expect(call[0]).toBe(99);
      }
      expect(screen.getByTestId("er-target-select")).toHaveValue("99");
    });

    it("shows unavailable state when a pinned target is removed and never queries another target", async () => {
      getQueryTargetsMock.mockImplementation(
        (params?: { targetId?: number }) => {
          if (params?.targetId === 99) {
            return Promise.resolve({
              items: [],
              pageInfo: {
                page: 1,
                pageSize: 50,
                totalItems: 0,
                totalPages: 0,
                hasNextPage: false,
                hasPreviousPage: false,
              },
            });
          }
          return Promise.resolve({
            items: [MYSQL_TARGET],
            pageInfo: {
              page: 1,
              pageSize: 100,
              totalItems: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          });
        },
      );

      renderConsole({
        search: "tab=er&targetId=99&database=store&schema=sales&table=orders",
      });

      expect(
        await screen.findByTestId("er-pinned-target-unavailable"),
      ).toBeVisible();
      expect(getDatabaseERGraphMock).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // P1 #4: PostgreSQL database picker populated from enabled target.connections
  // -------------------------------------------------------------------------
  it("P1 #4: populates PostgreSQL databases from enabled target.connections, skips disabled first row, and applies distinct default schemas", async () => {
    getQueryTargetsMock.mockResolvedValue({
      items: [PG_TARGET_99],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getSchemaSchemasMock.mockImplementation(
      (_id: number, params: { database: string }) => {
        const items =
          params.database === "warehouse"
            ? [{ name: "analytics" }, { name: "public" }]
            : [{ name: "sales" }, { name: "public" }];
        return Promise.resolve({
          targetResourceId: 99,
          database: params.database,
          items,
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: items.length,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        });
      },
    );
    getDatabaseERGraphMock.mockImplementation(
      (_id: number, params?: { database?: string; schema?: string }) =>
        Promise.resolve({
          ...SAMPLE_ER_GRAPH,
          targetId: 99,
          engine: "postgresql",
          database: params?.database ?? "store",
          schema: params?.schema ?? "sales",
        }),
    );

    const user = userEvent.setup();
    renderConsole();

    // Strictly on search tab: no schema/database fetches!
    expect(getSchemaDatabasesMock).not.toHaveBeenCalled();
    expect(getSchemaSchemasMock).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("dictionary-tab-er"));

    await waitFor(() => {
      expect(getDatabaseERGraphMock).toHaveBeenCalledWith(
        99,
        { database: "store", schema: "sales" },
        expect.any(Object),
      );
    });
    // PG must NEVER call /schema/databases!
    expect(getSchemaDatabasesMock).not.toHaveBeenCalled();

    const dbSelect = screen.getByTestId("er-database-select") as HTMLSelectElement;
    const optionValues = Array.from(dbSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(["store", "warehouse"]);
    expect(optionValues).not.toContain("legacy_disabled");
    expect(dbSelect).toHaveValue("store");
    expect(screen.getByTestId("er-schema-select")).toHaveValue("sales");

    // Switch connection to warehouse -> switches to warehouse's defaultSchema ("analytics")!
    await user.selectOptions(dbSelect, "warehouse");
    await waitFor(() => {
      expect(getSchemaSchemasMock).toHaveBeenCalledWith(
        99,
        expect.objectContaining({ database: "warehouse" }),
      );
      expect(getDatabaseERGraphMock).toHaveBeenCalledWith(
        99,
        { database: "warehouse", schema: "analytics" },
        expect.any(Object),
      );
    });
    expect(screen.getByTestId("er-schema-select")).toHaveValue("analytics");
  });

  // -------------------------------------------------------------------------
  // P1 #5: Repeated Cmd+K / URL navigations on already-mounted dictionary
  // -------------------------------------------------------------------------
  it("P1 #5: syncs repeated Cmd+K URL navigations without unmounting, switches from ER back to search, and rejects missing match", async () => {
    searchDataDictionaryMock.mockImplementation((q: string) => {
      if (q === "inv") {
        return Promise.resolve({
          items: [
            {
              targetId: 12,
              displayName: "Shop MySQL",
              engine: "mysql",
              environment: "staging",
              readiness: "ready",
              database: "store",
              schema: "sales",
              object: "invoices",
              kind: "table",
            },
          ],
          skipped: [],
          targetsChecked: 1,
          targetLimit: 20,
          truncated: false,
        });
      }
      return Promise.resolve({
        items: [
          {
            targetId: 12,
            displayName: "Shop MySQL",
            engine: "mysql",
            environment: "staging",
            readiness: "ready",
            database: "store",
            schema: "sales",
            object: "payments",
            kind: "table",
          },
          {
            targetId: 12,
            displayName: "Shop MySQL",
            engine: "mysql",
            environment: "staging",
            readiness: "ready",
            database: "store",
            schema: "sales",
            object: "orders",
            kind: "table",
          },
        ],
        skipped: [],
        targetsChecked: 1,
        targetLimit: 20,
        truncated: false,
      });
    });

    const user = userEvent.setup();
    const { rerender } = renderConsole({
      search: "q=pay&targetId=12&database=store&schema=sales&table=payments",
    });

    await waitFor(() => {
      expect(screen.getByTestId("dictionary-inspector")).toHaveTextContent(
        "store.sales.payments",
      );
    });

    // Second Cmd+K selection under the SAME `q=pay` without unmounting -> switches to orders!
    currentSearchParams = new URLSearchParams(
      "q=pay&targetId=12&database=store&schema=sales&table=orders",
    );
    rerender(makeConsoleElement());
    await waitFor(() => {
      expect(screen.getByTestId("dictionary-inspector")).toHaveTextContent(
        "store.sales.orders",
      );
    });

    // Switch locally to ER tab, then Cmd+K jumps to invoices -> returns to search tab & selects invoices!
    await user.click(screen.getByTestId("dictionary-tab-er"));
    expect(screen.getByTestId("dictionary-er-panel")).toBeVisible();

    currentSearchParams = new URLSearchParams(
      "q=inv&targetId=12&database=store&schema=sales&table=invoices",
    );
    rerender(makeConsoleElement());
    await waitFor(() => {
      expect(screen.getByTestId("dictionary-inspector")).toHaveTextContent(
        "store.sales.invoices",
      );
    });
    expect(screen.queryByTestId("dictionary-er-panel")).not.toBeInTheDocument();

    // Missing match rejects stale inspector selection visibly!
    currentSearchParams = new URLSearchParams(
      "q=inv&targetId=12&database=store&schema=sales&table=ghost_table",
    );
    rerender(makeConsoleElement());
    expect(
      await screen.findByTestId("dictionary-deeplink-not-found"),
    ).toHaveTextContent("store.sales.ghost_table");
    expect(screen.getByTestId("dictionary-inspector")).not.toHaveTextContent(
      "store.sales.invoices",
    );
  });

  // -------------------------------------------------------------------------
  // P1 #6: Interactive connected-table selection, multiple edges, disconnected table
  // -------------------------------------------------------------------------
  it("P1 #6: supports connected pair selection, disambiguating multiple edges, and disconnected table focus without default edge fallback", async () => {
    getDatabaseERGraphMock.mockResolvedValue({
      ...SAMPLE_ER_GRAPH,
      edges: [
        {
          id: "orders.buyer_id->users.id",
          sourceTable: "orders",
          sourceColumn: "buyer_id",
          targetTable: "users",
          targetColumn: "id",
          relationType: "foreign_key",
          joinSqlSnippet:
            "SELECT a.*, b.* FROM `orders` a INNER JOIN `users` b ON a.`buyer_id` = b.`id` LIMIT 50;",
        },
        {
          id: "orders.seller_id->users.id",
          sourceTable: "orders",
          sourceColumn: "seller_id",
          targetTable: "users",
          targetColumn: "id",
          relationType: "foreign_key",
          joinSqlSnippet:
            "SELECT a.*, b.* FROM `orders` a INNER JOIN `users` b ON a.`seller_id` = b.`id` LIMIT 50;",
        },
        {
          id: "orders.merchant_id->merchants.id",
          sourceTable: "orders",
          sourceColumn: "merchant_id",
          targetTable: "merchants",
          targetColumn: "id",
          relationType: "inferred",
          joinSqlSnippet:
            "SELECT a.*, b.* FROM `orders` a INNER JOIN `merchants` b ON a.`merchant_id` = b.`id` LIMIT 50;",
        },
      ],
    });

    const user = userEvent.setup();
    renderConsole({ search: "tab=er" });
    expect(await screen.findByTestId("database-er-canvas")).toBeVisible();

    // Click orders (focuses orders, clears default edge), then click users (2 edges between orders & users!)
    await user.click(screen.getByTestId("er-table-select-orders"));
    expect(screen.queryByTestId("er-join-preview")).not.toBeInTheDocument();
    expect(screen.getByTestId("er-selection-prompt")).toBeVisible();

    await user.click(screen.getByTestId("er-table-select-users"));
    expect(screen.getByTestId("er-pair-disambiguation")).toBeVisible();
    expect(screen.getByTestId("er-join-sql-snippet")).toHaveTextContent(
      "a.`buyer_id` = b.`id`",
    );

    // Choose the second connecting relationship between orders and users
    await user.click(
      screen.getByTestId("er-pair-edge-option-orders.seller_id->users.id"),
    );
    expect(screen.getByTestId("er-join-sql-snippet")).toHaveTextContent(
      "a.`seller_id` = b.`id`",
    );

    // Click disconnected table audit_logs -> switches focus cleanly with NO default edge!
    await user.click(screen.getByTestId("er-table-select-audit_logs"));
    expect(screen.queryByTestId("er-join-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("er-open-join-workbench")).not.toBeInTheDocument();
    expect(screen.getByTestId("er-selection-prompt")).toHaveTextContent(
      "audit_logs",
    );
  });

  // -------------------------------------------------------------------------
  // P2 #7: Late initial favorites & recent notes GETs cannot undo completed writes
  // -------------------------------------------------------------------------
  it("P2 #7: reconciles late initial favorites and recent-notes GETs against completed mutations", async () => {
    let resolveFavs!: (val: unknown) => void;
    let resolveNotes!: (val: unknown) => void;
    listFavoriteTablesMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFavs = resolve;
        }),
    );
    listCatalogNotesMock.mockImplementation((params?: { table?: string }) => {
      if (!params?.table) {
        return new Promise((resolve) => {
          resolveNotes = resolve;
        });
      }
      return Promise.resolve({ items: [] });
    });
    addFavoriteTableMock.mockResolvedValueOnce({
      resourceId: 12,
      database: "shop_demo",
      schema: "",
      table: "orders",
      resourceDisplayName: "Shop MySQL",
      engine: "mysql",
      environment: "staging",
      createdAt: "2026-12-17T08:00:00Z",
    });
    upsertCatalogNoteMock.mockResolvedValueOnce({
      id: 901,
      resourceId: 12,
      database: "shop_demo",
      schema: "",
      table: "orders",
      column: "",
      businessNote: "Created before initial GET returned",
      tags: ["Fresh"],
      createdAt: "2026-12-17T08:00:00Z",
      updatedAt: "2026-12-17T08:00:00Z",
    });
    searchDataDictionaryMock.mockResolvedValue({
      items: [
        {
          targetId: 12,
          displayName: "Shop MySQL",
          engine: "mysql",
          environment: "staging",
          readiness: "ready",
          database: "shop_demo",
          object: "orders",
          kind: "table",
          isFavorite: false,
        },
      ],
      skipped: [],
      targetsChecked: 1,
      targetLimit: 20,
      truncated: false,
    });

    const user = userEvent.setup();
    renderConsole({ search: "q=orders" });

    // Star orders & save a note while initial GETs are still pending
    await user.click(await screen.findByTestId("result-star-orders"));
    expect(await screen.findByTestId("favorite-chip-orders")).toBeVisible();

    const ordersRow = await screen.findByTestId("dictionary-result-orders");
    await user.click(within(ordersRow).getByText("shop_demo.orders"));
    const textarea = await screen.findByTestId("inspector-note-textarea");
    await user.type(textarea, "Created before initial GET returned");
    await user.click(screen.getByTestId("inspector-save-note"));
    expect(await screen.findByTestId("inspector-note-feedback")).toBeVisible();

    // Now release earlier empty initial GET responses -> starred state & note MUST remain!
    await act(async () => {
      resolveFavs({ items: [] });
      resolveNotes({ items: [] });
    });

    expect(screen.getByTestId("favorite-chip-orders")).toBeVisible();
    expect(screen.getByTestId("inspector-star-button")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("result-star-orders")).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Clear search to view recent notes -> newly saved note must still be listed!
    await user.click(screen.getByTestId("dictionary-search-clear"));
    expect(await screen.findByTestId("recent-note-901")).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // P2 #8: Shortening input below 2 chars & replacement search failure clear stale rows
  // -------------------------------------------------------------------------
  it("P2 #8: invalidates in-flight search on backspace below 2 chars, keeps explicit 1-char submit, and clears rows on failed replacement search", async () => {
    let resolveSlow!: (val: unknown) => void;
    const signals: AbortSignal[] = [];
    searchDataDictionaryMock
      .mockImplementationOnce((_q: string, opts?: { signal?: AbortSignal }) => {
        if (opts?.signal) signals.push(opts.signal);
        return new Promise((resolve) => {
          resolveSlow = resolve;
        });
      })
      .mockResolvedValueOnce({
        items: [
          {
            targetId: 12,
            displayName: "Shop MySQL",
            engine: "mysql",
            environment: "staging",
            readiness: "ready",
            database: "shop_demo",
            object: "single_char_hit",
            kind: "table",
          },
        ],
        skipped: [],
        targetsChecked: 1,
        targetLimit: 20,
        truncated: false,
      })
      .mockRejectedValueOnce(new Error("network failure"));

    const user = userEvent.setup();
    renderConsole();

    const input = screen.getByTestId("dictionary-search-input");
    await user.type(input, "slow");
    await waitFor(() => expect(searchDataDictionaryMock).toHaveBeenCalledTimes(1));

    // Backspace to "s" without clearing
    await user.type(input, "{Backspace}{Backspace}{Backspace}");
    expect(input).toHaveValue("s");
    expect(signals[0]?.aborted).toBe(true);

    // Releasing late "slow" response must NOT display stale rows!
    await act(async () => {
      resolveSlow({
        items: [
          {
            targetId: 12,
            displayName: "Shop MySQL",
            engine: "mysql",
            environment: "staging",
            readiness: "ready",
            database: "shop_demo",
            object: "slow_stale",
            kind: "table",
          },
        ],
        skipped: [],
        targetsChecked: 1,
        targetLimit: 20,
        truncated: false,
      });
    });
    expect(screen.queryByText("shop_demo.slow_stale")).not.toBeInTheDocument();

    // Explicit 1-char submit works
    await user.click(screen.getByTestId("dictionary-search-submit"));
    expect(await screen.findByText("shop_demo.single_char_hit")).toBeVisible();

    // Failed replacement search must clear previous results (never show error alongside old rows!)
    await user.type(input, "fail");
    await waitFor(() =>
      expect(
        screen.getByText("Dictionary search failed. Please try again."),
      ).toBeVisible(),
    );
    expect(
      screen.queryByText("shop_demo.single_char_hit"),
    ).not.toBeInTheDocument();
  });

  // -------------------------------------------------------------------------
  // P2 #11: Failure states never misrepresent loaded data
  // -------------------------------------------------------------------------
  describe("P2 #11: truthful error, retry, and externally deleted note states", () => {
    it("hides stale ER graph counts when switching to a failing schema and recovers on retry", async () => {
      getQueryTargetsMock.mockResolvedValue({
        items: [PG_TARGET_99],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
      getSchemaSchemasMock.mockResolvedValue({
        targetResourceId: 99,
        database: "store",
        items: [{ name: "sales" }, { name: "restricted" }],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 2,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
      getDatabaseERGraphMock
        .mockResolvedValueOnce({
          ...SAMPLE_ER_GRAPH,
          targetId: 99,
          engine: "postgresql",
          database: "store",
          schema: "sales",
        })
        .mockRejectedValueOnce(new Error("403 forbidden"))
        .mockResolvedValueOnce({
          targetId: 99,
          engine: "postgresql",
          database: "store",
          schema: "restricted",
          truncated: false,
          totalTables: 0,
          nodes: [],
          edges: [],
        });

      const user = userEvent.setup();
      renderConsole({ search: "tab=er" });
      expect(await screen.findByTestId("er-stats-bar")).toBeVisible();

      fireEvent.change(screen.getByTestId("er-schema-select"), {
        target: { value: "restricted" },
      });

      expect(
        await screen.findByText("Failed to load ER graph."),
      ).toBeVisible();
      // Stale stats bar from "sales" MUST be hidden above the error!
      expect(screen.queryByTestId("er-stats-bar")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Retry" }));
      expect(
        await screen.findByText("No tables found in this database"),
      ).toBeVisible();
    });

    it("distinguishes target-list load error from empty installation and recovers on retry", async () => {
      getQueryTargetsMock
        .mockRejectedValueOnce(new Error("targets unavailable"))
        .mockResolvedValueOnce({
          items: [MYSQL_TARGET],
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 1,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        });

      const user = userEvent.setup();
      renderConsole({ search: "tab=er" });

      expect(
        await screen.findByTestId("er-targets-load-error"),
      ).toBeVisible();
      expect(
        screen.queryByText("No SQL targets available"),
      ).not.toBeInTheDocument();

      await user.click(screen.getByTestId("er-targets-retry"));
      expect(await screen.findByTestId("database-er-canvas")).toBeVisible();
    });

    it("blocks editing on failed note read with retry and clears stale text when a note was externally deleted", async () => {
      searchDataDictionaryMock.mockResolvedValue({
        items: [
          {
            targetId: 12,
            displayName: "Shop MySQL",
            engine: "mysql",
            environment: "staging",
            readiness: "ready",
            database: "shop_demo",
            object: "orders",
            kind: "table",
            businessNote: "Stale preview note",
            tags: ["old-tag"],
          },
        ],
        skipped: [],
        targetsChecked: 1,
        targetLimit: 20,
        truncated: false,
      });
      listCatalogNotesMock.mockImplementation((params?: { table?: string }) => {
        if (!params?.table) return Promise.resolve({ items: [] });
        return Promise.reject(new Error("note read failed"));
      });

      const user = userEvent.setup();
      renderConsole({ role: "editor", search: "q=orders" });

      const ordersRow = await screen.findByTestId("dictionary-result-orders");
      await user.click(within(ordersRow).getByText("shop_demo.orders"));
      expect(
        await screen.findByTestId("inspector-note-load-error"),
      ).toBeVisible();
      expect(screen.getByTestId("inspector-note-textarea")).toBeDisabled();
      expect(screen.getByTestId("inspector-save-note")).toBeDisabled();

      // Retry returns empty list (externally deleted note) -> clears stale draft & re-enables editor!
      listCatalogNotesMock.mockResolvedValue({ items: [] });
      await user.click(screen.getByTestId("inspector-note-retry"));

      await waitFor(() => {
        expect(
          screen.queryByTestId("inspector-note-load-error"),
        ).not.toBeInTheDocument();
        expect(screen.getByTestId("inspector-note-textarea")).toHaveValue("");
        expect(screen.getByTestId("inspector-note-textarea")).not.toBeDisabled();
      });
    });
  });
});
