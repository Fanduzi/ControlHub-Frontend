import { render, screen, waitFor } from "@testing-library/react";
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
  }: {
    nodeTypes: Record<string, React.ComponentType<Record<string, unknown>>>;
    nodes: Array<{ id: string; type?: string; data: Record<string, unknown> }>;
    edges: Array<{
      id: string;
      label?: string;
      style?: { strokeDasharray?: string };
    }>;
    onEdgeClick?: (event: React.MouseEvent, edge: { id: string }) => void;
  }) => (
    <div data-testid="react-flow-mock">
      <div data-testid="react-flow-nodes">
        {nodes?.map((node) => {
          const NodeComponent = nodeTypes?.[node.type ?? "erDatabaseTable"];
          return NodeComponent ? (
            <div key={node.id}>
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
            onClick={(event) => onEdgeClick?.(event, edge)}
          >
            {edge.label ?? edge.id}
          </button>
        ))}
      </div>
    </div>
  ),
  Background: () => null,
  Controls: () => null,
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
  connections: [{ database: "shop_demo", defaultSchema: "" }],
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
  totalTables: 3,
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
        },
        {
          name: "user_id",
          dataType: "bigint",
          isPrimaryKey: false,
          isForeignKey: true,
        },
        {
          name: "merchant_id",
          dataType: "bigint",
          isPrimaryKey: false,
          isForeignKey: false,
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

function renderConsole(options?: {
  role?: "admin" | "editor" | "viewer";
  locale?: "en" | "zh-CN";
  search?: string;
}) {
  const role = options?.role ?? "editor";
  const locale = options?.locale ?? "en";
  currentSearchParams = new URLSearchParams(options?.search ?? "");
  const messages = locale === "zh-CN" ? zhMessages : enMessages;

  return render(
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
    </IntlProvider>,
  );
}

describe("v1.15.0 DataDictionaryConsole (/databases/dictionary)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    currentSearchParams = new URLSearchParams();

    listFavoriteTablesMock.mockResolvedValue({
      items: [
        {
          id: 1,
          resourceId: 12,
          database: "shop_demo",
          schema: "",
          table: "orders",
          resourceDisplayName: "Shop MySQL",
          engine: "mysql",
          environment: "staging",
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

    // WHY: rapid operator typing must abort the previous in-flight search so
    // an older slow response cannot overwrite fresher dictionary matches.
    expect(signals[0]?.aborted).toBe(true);
    expect(await screen.findByText("shop_demo.payments")).toBeVisible();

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

    await new Promise((r) => setTimeout(r, 30));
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

    // Viewer role: strictly read-only in inspector (no edit textarea or save/delete buttons)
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
      id: 2,
      resourceId: 12,
      database: "shop_demo",
      schema: "",
      table: "users",
      resourceDisplayName: "Shop MySQL",
      engine: "mysql",
      environment: "staging",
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

  it("renders ER graph physical + inferred edges, toggles *_id inferred edges, and hands off JOIN SQL to /query", async () => {
    const user = userEvent.setup();
    renderConsole({ locale: "zh-CN" });

    await user.click(screen.getByTestId("dictionary-tab-er"));

    await waitFor(() => {
      expect(getDatabaseERGraphMock).toHaveBeenCalledWith(
        12,
        { database: "shop_demo" },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    expect(await screen.findByTestId("database-er-canvas")).toBeVisible();
    expect(
      screen.getByTestId("flow-edge-orders.user_id->users.id"),
    ).toHaveAttribute("data-dashed", "false");
    expect(
      screen.getByTestId("flow-edge-orders.merchant_id->merchants.id"),
    ).toHaveAttribute("data-dashed", "true");

    // Select the inferred edge and verify JOIN SQL preview + handoff to /query
    await user.click(
      screen.getByTestId("er-edge-item-orders.merchant_id->merchants.id"),
    );
    expect(screen.getByTestId("er-join-sql-snippet")).toHaveTextContent(
      "INNER JOIN `merchants` AS b ON a.`merchant_id` = b.`id`",
    );

    // Toggle OFF "显示 *_id 推断关联": inferred edge disappears, physical FK stays
    const inferredToggle = screen.getByTestId("er-toggle-inferred");
    expect(inferredToggle).toBeChecked();
    await user.click(inferredToggle);
    expect(inferredToggle).not.toBeChecked();
    expect(
      screen.queryByTestId("flow-edge-orders.merchant_id->merchants.id"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("flow-edge-orders.user_id->users.id"),
    ).toBeInTheDocument();
    // Selected edge cleanly falls back to the remaining physical FK edge
    expect(screen.getByTestId("er-join-sql-snippet")).toHaveTextContent(
      "INNER JOIN `users` AS b ON a.`user_id` = b.`id`",
    );

    // Click "生成 JOIN 查询进工作台" and verify sessionStorage handoff + router navigation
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
});
