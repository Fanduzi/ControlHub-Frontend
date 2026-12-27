import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockBrowseRedisKeyTree,
  mockListMongoCollections,
  mockGetClickHouseSchema,
  mockListClickHousePartitions,
  mockApiClient,
} = vi.hoisted(() => ({
  mockBrowseRedisKeyTree: vi.fn(),
  mockListMongoCollections: vi.fn(),
  mockGetClickHouseSchema: vi.fn(),
  mockListClickHousePartitions: vi.fn(),
  mockApiClient: vi.fn(),
}));

let mockPathname = "/resources";
vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/services/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api-client")>();
  return {
    ...actual,
    apiClient: (...args: unknown[]) => mockApiClient(...args),
  };
});

vi.mock("@/services/query-explorers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/query-explorers")>();
  return {
    ...actual,
    browseRedisKeyTree: (...args: unknown[]) => mockBrowseRedisKeyTree(...args),
    listMongoCollections: (...args: unknown[]) => mockListMongoCollections(...args),
    getClickHouseSchema: (...args: unknown[]) => mockGetClickHouseSchema(...args),
    listClickHousePartitions: (...args: unknown[]) => mockListClickHousePartitions(...args),
  };
});

import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import { ByoaFloatingTrigger } from "@/components/byoa/byoa-floating-trigger";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { ClickHouseWorksheetObjects } from "@/components/query/clickhouse-worksheet-objects";
import { MongoCollectionExplorer } from "@/components/query/mongo-collection-explorer";
import { RedisKeySearch } from "@/components/query/redis-key-search";
import {
  RedisPrefixTree,
  splitBreadcrumbSegments,
} from "@/components/query/redis-prefix-tree";
import { WorkbenchObjectsPane } from "@/components/query/workbench/workbench-objects-pane";
import { WalkthroughProvider } from "@/components/walkthrough/walkthrough-provider";
import {
  deriveOperatorStorageScope,
  scopedAiPrefsStorageKey,
} from "@/lib/ai-assistant-prefs";
import { SchemaCatalog } from "@/lib/schema-catalog";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";
import { buildSmartRedisDraft } from "@/services/query-explorers";
import type { OperatorSessionIdentity } from "@/types/operator-session";
import type { QueryTarget } from "@/types/query-target";

function collectLeafKeysAndPlaceholders(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [subKey, placeholders] of collectLeafKeysAndPlaceholders(
        v as Record<string, unknown>,
        p,
      )) {
        out.set(subKey, placeholders);
      }
    } else if (typeof v === "string") {
      const placeholders = Array.from(
        new Set([...v.matchAll(/\{([a-zA-Z0-9_]+)(?:,|\})/g)].map((m) => m[1]!)),
      ).sort();
      out.set(p, placeholders);
    }
  }
  return out;
}

function makeBaseTarget(overrides: Partial<QueryTarget> = {}): QueryTarget {
  return {
    resourceId: 41,
    resourceName: "demo-target",
    displayName: "Demo Target",
    resourceType: "database_instance",
    connectionContext: {
      environment: "Staging",
      owner: "Platform",
      engine: "redis",
      host: "redis.internal",
      port: 6379,
    },
    capability: {
      queryKind: "redis",
      editorMode: "redis",
      languageLabel: "Redis command",
    },
    readiness: "ready",
    missingFields: [],
    governance: {
      executionEnabled: true,
      credentialState: "configured_readonly_credential",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "Read-only",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: false,
      export: false,
      saveSheet: false,
      requestAccess: false,
      redisKeySearch: true,
    },
    schemaPreview: [],
    ...overrides,
  };
}

function renderIntl(ui: React.ReactElement) {
  return render(
    <IntlProvider locale="en" messages={en}>
      {ui}
    </IntlProvider>,
  );
}

describe("v1.25.0 Multi-Engine Explorers & BYOA Floating Footer Avoidance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockPathname = "/resources";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  describe("1. Redis Prefix Tree & Sidebar DOM Invariant", () => {
    it("supports flat mode compat, tree virtual roots, folder drill-down, TYPE/TTL badges, Load More, and smart command drafting", async () => {
      const user = userEvent.setup();
      const onOpenKey = vi.fn();

      // Flat mode response
      mockApiClient.mockResolvedValueOnce({
        keys: ["demo:status"],
        truncated: false,
      });

      // Tree mode: root -> virtual folder -> drill down -> cursor load more
      mockBrowseRedisKeyTree
        .mockResolvedValueOnce({
          mode: "tree",
          prefix: "",
          delimiter: ":",
          nextCursor: "0",
          keys: [],
          truncated: false,
          folders: [
            { prefix: "demo:", name: "demo", keyCount: null, virtual: true },
          ],
          leaves: [],
        })
        .mockResolvedValueOnce({
          mode: "tree",
          prefix: "demo:",
          delimiter: ":",
          nextCursor: "42",
          keys: ["demo:profile"],
          truncated: true,
          folders: [
            { prefix: "demo:order:", name: "order", keyCount: 3, virtual: false },
          ],
          leaves: [
            {
              key: "demo:profile",
              name: "profile",
              type: "hash",
              ttlSeconds: 750,
            },
          ],
        })
        .mockResolvedValueOnce({
          mode: "tree",
          prefix: "demo:",
          delimiter: ":",
          nextCursor: "0",
          keys: ["demo:secret_ttl"],
          truncated: false,
          folders: [],
          leaves: [
            {
              key: "demo:secret_ttl",
              name: "secret_ttl",
              type: "string",
              ttlSeconds: null,
            },
          ],
        });

      renderIntl(<RedisKeySearch targetId={41} onOpenKey={onOpenKey} />);

      await user.click(screen.getByRole("button", { name: "Find Redis keys" }));

      // Flat mode stays default and works identically
      await user.type(screen.getByPlaceholderText("order:*"), "demo:*");
      await user.click(screen.getByRole("button", { name: "Search" }));
      expect(await screen.findByText("demo:status")).toBeInTheDocument();

      // Switch to Tree mode -> loads virtual scope root
      await user.click(screen.getByTestId("redis-key-search-mode-tree"));
      const rootFolder = await screen.findByTestId("redis-tree-folder-demo:");
      expect(rootFolder).toHaveTextContent("Scope");

      // Drill into demo: -> displays folder + hash leaf with TYPE & humanized TTL + Load More
      await user.click(rootFolder);
      expect(await screen.findByTestId("redis-leaf-type-demo:profile")).toHaveTextContent(
        /hash/i,
      );
      expect(screen.getByTestId("redis-leaf-ttl-demo:profile")).toHaveTextContent(
        "12m 30s",
      );

      // Load more via cursor="42"
      await user.click(screen.getByTestId("redis-tree-load-more"));
      expect(
        await screen.findByTestId("redis-leaf-ttl-demo:secret_ttl"),
      ).toHaveTextContent("Restricted");

      // Without explicit allowedCommands (unknown authority), hash leaf uses conservative GET fallback (P2 #6)!
      await user.click(screen.getByTestId("redis-tree-leaf-demo:profile"));
      expect(onOpenKey).toHaveBeenCalledWith("demo:profile", "GET demo:profile");

      // Verify buildSmartRedisDraft conservative fallback & explicit allowlist rules (P2 #6)
      expect(buildSmartRedisDraft("k:1", "hash")).toBe("GET k:1");
      expect(buildSmartRedisDraft("k:1", "list")).toBe("GET k:1");
      expect(buildSmartRedisDraft("k:1", "set")).toBe("GET k:1");
      expect(buildSmartRedisDraft("k:1", "zset")).toBe("GET k:1");
      expect(buildSmartRedisDraft("k:1", "hash", [])).toBe("GET k:1");
      expect(buildSmartRedisDraft("k:1", "hash", ["GET", "HGET"])).toBe("GET k:1");
      expect(buildSmartRedisDraft("k:1", "hash", ["GET", "HGETALL"])).toBe("HGETALL k:1");
      expect(buildSmartRedisDraft("k:1", "list", ["LRANGE"])).toBe("LRANGE k:1 0 20");
      expect(buildSmartRedisDraft("k:1", "set", ["SMEMBERS"])).toBe("SMEMBERS k:1");
      expect(buildSmartRedisDraft("k:1", "zset", ["ZRANGE"])).toBe("ZRANGE k:1 0 20 WITHSCORES");
    });

    it("P2 #6, #10, #11: supports explicit Redis allowedCommands, preserves exact breadcrumb slices, and keeps loaded tree visible with Retry on failed Load More", async () => {
      const user = userEvent.setup();
      const onSelectLeaf = vi.fn();

      // Unit assertions for exact breadcrumb slicing (P2 #10)
      expect(splitBreadcrumbSegments("demo:", "_")).toEqual([
        { label: "demo:", prefix: "demo:" },
      ]);
      expect(splitBreadcrumbSegments("demo::orders:", ":")).toEqual([
        { label: "demo", prefix: "demo:" },
        { label: ":", prefix: "demo::" },
        { label: "orders", prefix: "demo::orders:" },
      ]);

      // 1. Initial load returns truncated page with cursor="42"
      mockBrowseRedisKeyTree
        .mockResolvedValueOnce({
          mode: "tree",
          prefix: "",
          delimiter: ":",
          nextCursor: "42",
          keys: ["demo:profile"],
          truncated: true,
          folders: [
            { prefix: "demo::orders:", name: "orders", keyCount: 2, virtual: false },
          ],
          leaves: [
            { key: "demo:profile", name: "profile", type: "hash", ttlSeconds: 60 },
          ],
        })
        // 2. First Load More fails -> tree MUST remain visible with inline Retry!
        .mockRejectedValueOnce(new Error("transient timeout"))
        // 3. Retry Load More with exact cursor="42" succeeds -> appends new leaf!
        .mockResolvedValueOnce({
          mode: "tree",
          prefix: "",
          delimiter: ":",
          nextCursor: "0",
          keys: ["demo:more"],
          truncated: false,
          folders: [],
          leaves: [
            { key: "demo:more", name: "more", type: "string", ttlSeconds: -1 },
          ],
        })
        // 4. Drill into consecutive-delimiter folder "demo::orders:"
        .mockResolvedValueOnce({
          mode: "tree",
          prefix: "demo::orders:",
          delimiter: ":",
          nextCursor: "0",
          keys: [],
          truncated: false,
          folders: [],
          leaves: [],
        })
        // 5. Switch delimiter to "_" -> root returns virtual folder "demo:" without trailing "_"
        .mockResolvedValueOnce({
          mode: "tree",
          prefix: "",
          delimiter: "_",
          nextCursor: "0",
          keys: [],
          truncated: false,
          folders: [
            { prefix: "demo:", name: "demo:", keyCount: null, virtual: true },
          ],
          leaves: [],
        })
        // 6. Drill into virtual "demo:" under "_"
        .mockResolvedValueOnce({
          mode: "tree",
          prefix: "demo:",
          delimiter: "_",
          nextCursor: "0",
          keys: [],
          truncated: false,
          folders: [],
          leaves: [],
        });

      renderIntl(
        <RedisPrefixTree
          targetId={41}
          allowedCommands={["GET", "HGETALL"]}
          onSelectLeaf={onSelectLeaf}
        />,
      );

      // Explicit HGETALL allowlist emits HGETALL
      const hashLeaf = await screen.findByTestId("redis-tree-leaf-demo:profile");
      await user.click(hashLeaf);
      expect(onSelectLeaf).toHaveBeenCalledWith(
        "demo:profile",
        "HGETALL demo:profile",
        expect.objectContaining({ key: "demo:profile" }),
      );

      // P2 #11: Failed Load More keeps accumulated tree visible & allows retrying cursor "42"
      await user.click(screen.getByTestId("redis-tree-load-more"));
      expect(await screen.findByTestId("redis-tree-append-error")).toBeInTheDocument();
      expect(screen.getByTestId("redis-tree-leaf-demo:profile")).toBeInTheDocument();
      expect(screen.getByTestId("redis-tree-folder-demo::orders:")).toBeInTheDocument();

      await user.click(screen.getByTestId("redis-tree-load-more-retry"));
      expect(await screen.findByTestId("redis-tree-leaf-demo:more")).toBeInTheDocument();
      expect(screen.queryByTestId("redis-tree-append-error")).toBeNull();
      expect(mockBrowseRedisKeyTree).toHaveBeenNthCalledWith(
        3,
        41,
        expect.objectContaining({ cursor: "42" }),
        expect.any(AbortSignal),
      );

      // P2 #10: Consecutive delimiter breadcrumb preserves exact "demo::orders:"
      await user.click(screen.getByTestId("redis-tree-folder-demo::orders:"));
      const nav = screen.getByTestId("redis-tree-breadcrumb");
      await waitFor(() => expect(within(nav).getByText("orders")).toBeInTheDocument());
      expect(within(nav).getByText(":")).toBeInTheDocument();

      // Switch to "_" and drill into virtual folder "demo:" without mutating to "demo:_"
      await user.click(screen.getByTestId("redis-tree-delim-_"));
      const virtualFolder = await screen.findByTestId("redis-tree-folder-demo:");
      expect(virtualFolder).toHaveTextContent("demo:");
      expect(virtualFolder).not.toHaveTextContent("demo:_");
      await user.click(virtualFolder);
      await waitFor(() =>
        expect(mockBrowseRedisKeyTree).toHaveBeenLastCalledWith(
          41,
          expect.objectContaining({ prefix: "demo:", delimiter: "_" }),
          expect.any(AbortSignal),
        ),
      );
      expect(within(screen.getByTestId("redis-tree-breadcrumb")).getByText("demo:")).toBeInTheDocument();
    });

    it("v1.25.2: drafts authority-exact, type-aware Redis commands from per-leaf allowedCommands and defaultHashField", async () => {
      const user = userEvent.setup();
      const onSelectLeaf = vi.fn();

      // Unit coverage for buildSmartRedisDraft per-type + defaultHashField + fallback hierarchy
      expect(
        buildSmartRedisDraft("demo:order:101", "hash", ["HGET", "TTL", "TYPE"], "region"),
      ).toBe("HGET demo:order:101 region");
      expect(
        buildSmartRedisDraft(
          "demo:session:alpha",
          "hash",
          ["HGET", "HGETALL", "TTL", "TYPE"],
          "theme",
        ),
      ).toBe("HGETALL demo:session:alpha");
      expect(
        buildSmartRedisDraft("demo:order:events", "list", ["LRANGE", "TTL", "TYPE"]),
      ).toBe("LRANGE demo:order:events 0 20");
      expect(
        buildSmartRedisDraft("demo:order:tags", "set", ["SMEMBERS", "TTL", "TYPE"]),
      ).toBe("SMEMBERS demo:order:tags");
      expect(
        buildSmartRedisDraft("demo:order:scores", "zset", ["ZRANGE", "TTL", "TYPE"]),
      ).toBe("ZRANGE demo:order:scores 0 20 WITHSCORES");
      expect(
        buildSmartRedisDraft("demo:meta", "hash", ["TTL", "TYPE"]),
      ).toBe("TTL demo:meta");
      expect(
        buildSmartRedisDraft("demo:type-only", "hash", ["TYPE"]),
      ).toBe("TYPE demo:type-only");
      expect(
        buildSmartRedisDraft("demo:unapproved", "hash", [], "region"),
      ).toBe("GET demo:unapproved");
      // BE Astra P2 #1: unknown-type leaves (e.g., reader lacks TYPE ACL) with explicit
      // non-empty allowedCommands pick the first usable advertised command deterministically
      expect(
        buildSmartRedisDraft("Demo:key", "unknown", ["HGET"], "Status_A"),
      ).toBe("HGET Demo:key Status_A");
      expect(
        buildSmartRedisDraft("Demo:key", "unknown", ["LRANGE"]),
      ).toBe("LRANGE Demo:key 0 20");
      expect(
        buildSmartRedisDraft("Demo:key", "unknown", ["HGETALL"]),
      ).toBe("HGETALL Demo:key");
      expect(
        buildSmartRedisDraft("Demo:key", "unknown", ["SMEMBERS"]),
      ).toBe("SMEMBERS Demo:key");
      expect(
        buildSmartRedisDraft("Demo:key", "unknown", ["ZRANGE"]),
      ).toBe("ZRANGE Demo:key 0 20 WITHSCORES");
      expect(
        buildSmartRedisDraft("Demo:key", "unknown", ["GET", "HGETALL"]),
      ).toBe("GET Demo:key");
      expect(
        buildSmartRedisDraft("Demo:key", "unknown", ["HGET"]),
      ).toBe("GET Demo:key");

      mockBrowseRedisKeyTree.mockResolvedValueOnce({
        mode: "tree",
        prefix: "demo:",
        delimiter: ":",
        nextCursor: "0",
        keys: [
          "demo:order:101",
          "demo:session:alpha",
          "demo:order:events",
          "demo:order:tags",
          "demo:order:scores",
          "demo:meta",
          "demo:unapproved",
          "demo:legacy",
        ],
        truncated: false,
        folders: [],
        leaves: [
          {
            key: "demo:order:101",
            name: "order:101",
            type: "hash",
            ttlSeconds: 300,
            allowedCommands: ["HGET", "TTL", "TYPE"],
            defaultHashField: "region",
          },
          {
            key: "demo:session:alpha",
            name: "session:alpha",
            type: "hash",
            ttlSeconds: 120,
            allowedCommands: ["HGET", "HGETALL", "TTL", "TYPE"],
            defaultHashField: "theme",
          },
          {
            key: "demo:order:events",
            name: "order:events",
            type: "list",
            ttlSeconds: -1,
            allowedCommands: ["LRANGE", "TTL", "TYPE"],
          },
          {
            key: "demo:order:tags",
            name: "order:tags",
            type: "set",
            ttlSeconds: -1,
            allowedCommands: ["SMEMBERS", "TTL", "TYPE"],
          },
          {
            key: "demo:order:scores",
            name: "order:scores",
            type: "zset",
            ttlSeconds: -1,
            allowedCommands: ["ZRANGE", "TTL", "TYPE"],
          },
          {
            key: "demo:meta",
            name: "meta",
            type: "hash",
            ttlSeconds: 60,
            allowedCommands: ["TTL", "TYPE"],
          },
          {
            key: "demo:unapproved",
            name: "unapproved",
            type: "hash",
            ttlSeconds: null,
            allowedCommands: [],
          },
          {
            key: "demo:legacy",
            name: "legacy",
            type: "list",
            ttlSeconds: -1,
          },
        ],
      });

      // Broad prop allowlist verifies per-leaf allowedCommands (including []) always takes precedence,
      // while legacy leaves omitting allowedCommands still fall back cleanly to the prop allowlist.
      renderIntl(
        <RedisPrefixTree
          targetId={41}
          allowedCommands={["GET", "HGETALL", "LRANGE"]}
          onSelectLeaf={onSelectLeaf}
        />,
      );

      await user.click(await screen.findByTestId("redis-tree-leaf-demo:order:101"));
      expect(onSelectLeaf).toHaveBeenLastCalledWith(
        "demo:order:101",
        "HGET demo:order:101 region",
        expect.objectContaining({ key: "demo:order:101", defaultHashField: "region" }),
      );

      await user.click(screen.getByTestId("redis-tree-leaf-demo:session:alpha"));
      expect(onSelectLeaf).toHaveBeenLastCalledWith(
        "demo:session:alpha",
        "HGETALL demo:session:alpha",
        expect.objectContaining({ key: "demo:session:alpha" }),
      );

      await user.click(screen.getByTestId("redis-tree-leaf-demo:order:events"));
      expect(onSelectLeaf).toHaveBeenLastCalledWith(
        "demo:order:events",
        "LRANGE demo:order:events 0 20",
        expect.objectContaining({ key: "demo:order:events" }),
      );

      await user.click(screen.getByTestId("redis-tree-leaf-demo:order:tags"));
      expect(onSelectLeaf).toHaveBeenLastCalledWith(
        "demo:order:tags",
        "SMEMBERS demo:order:tags",
        expect.objectContaining({ key: "demo:order:tags" }),
      );

      await user.click(screen.getByTestId("redis-tree-leaf-demo:order:scores"));
      expect(onSelectLeaf).toHaveBeenLastCalledWith(
        "demo:order:scores",
        "ZRANGE demo:order:scores 0 20 WITHSCORES",
        expect.objectContaining({ key: "demo:order:scores" }),
      );

      await user.click(screen.getByTestId("redis-tree-leaf-demo:meta"));
      expect(onSelectLeaf).toHaveBeenLastCalledWith(
        "demo:meta",
        "TTL demo:meta",
        expect.objectContaining({ key: "demo:meta" }),
      );

      await user.click(screen.getByTestId("redis-tree-leaf-demo:unapproved"));
      expect(onSelectLeaf).toHaveBeenLastCalledWith(
        "demo:unapproved",
        "GET demo:unapproved",
        expect.objectContaining({ key: "demo:unapproved", allowedCommands: [] }),
      );

      await user.click(screen.getByTestId("redis-tree-leaf-demo:legacy"));
      expect(onSelectLeaf).toHaveBeenLastCalledWith(
        "demo:legacy",
        "LRANGE demo:legacy 0 20",
        expect.objectContaining({ key: "demo:legacy" }),
      );
    });

    it("keeps Redis sidebar <ul aria-label='Approved Redis keys'> untouched while rendering collapsible sibling Prefix Tree", async () => {
      const user = userEvent.setup();
      const onDraftCommand = vi.fn();
      mockBrowseRedisKeyTree.mockResolvedValueOnce({
        mode: "tree",
        prefix: "",
        delimiter: ":",
        nextCursor: "0",
        keys: [],
        truncated: false,
        folders: [{ prefix: "demo:", name: "demo", keyCount: null, virtual: true }],
        leaves: [],
      });

      const redisTarget = makeBaseTarget({
        schemaPreview: [
          {
            kind: "redis_key",
            name: "demo:order:101",
            children: [
              { kind: "redis_hash_field", name: "region" },
              { kind: "redis_hash_field", name: "status" },
            ],
          },
          { kind: "redis_key", name: "demo:order:note:101" },
        ],
      });

      renderIntl(
        <WorkbenchObjectsPane
          activeTarget={redisTarget}
          chCatalog={undefined}
          schemaStore={new SchemaCatalog()}
          objectsOpen
          compactObjectsLayout={false}
          inlineObjectsWidth={280}
          maxObjectsResizeWidth={420}
          isResizingObjects={false}
          mobileObjectsOpen={false}
          desktopObjectsTriggerRef={{ current: null }}
          mobileObjectsTriggerRef={{ current: null }}
          onCloseDesktopObjects={() => {}}
          onMobileObjectsOpenChange={() => {}}
          onResizeHandleRef={() => {}}
          onResizePointerDown={() => {}}
          onResizeKeyDown={() => {}}
          onPreviewRequest={() => {}}
          onInsertObject={() => {}}
          onDraftCommand={onDraftCommand}
        />,
      );

      const keysList = screen.getByRole("list", { name: "Approved Redis keys" });
      expect(within(keysList).getAllByRole("list")).toHaveLength(1);

      // Expand Prefix Tree sibling panel -> hoisted ABOVE keysList & uses role="tree" OUTSIDE keysList!
      const treePanel = screen.getByTestId("redis-sidebar-tree-panel");
      expect(keysList.contains(treePanel)).toBe(false);
      expect(
        Boolean(
          treePanel.compareDocumentPosition(keysList) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ).toBe(true);
      await user.click(screen.getByTestId("redis-sidebar-tree-toggle"));
      const treeBody = await screen.findByTestId("redis-sidebar-tree-body");
      expect(treeBody.parentElement?.className).toContain("max-h-64");
      expect(treeBody.parentElement?.className).toContain("overflow-y-auto");
      expect(screen.getByRole("tree")).toBeInTheDocument();
      expect(within(keysList).getAllByRole("list")).toHaveLength(1);
    });
  });

  describe("2. MongoDB Governed Collection & Index Browser", () => {
    it("renders stats, index badges, hidden/unavailable notices, prefill click, and keeps nested <ul> invariant", async () => {
      const user = userEvent.setup();
      const onPrefill = vi.fn();

      mockListMongoCollections.mockResolvedValueOnce({
        database: "catalog_demo",
        allowAggregate: true,
        collections: [
          {
            name: "orders",
            fields: [
              { name: "orderNo", disclosureMode: "raw_copy_allowed", filterable: true },
              { name: "status", disclosureMode: "raw_copy_allowed", filterable: true },
              { name: "region", disclosureMode: "raw_copy_allowed", filterable: true },
              { name: "customer.name", disclosureMode: "raw_copy_allowed", filterable: true },
              { name: "customerEmail", disclosureMode: "masked_no_copy", filterable: false },
            ],
            indexesAvailable: true,
            hiddenUnapprovedIndexCount: 1,
            indexes: [
              {
                name: "_id_",
                keys: [{ field: "_id", direction: "1", filterable: true }],
                unique: true,
                sparse: false,
                compound: false,
                partial: false,
                ttlSeconds: null,
              },
              {
                name: "customer_name_1",
                keys: [{ field: "customer.name", direction: "1", filterable: true }],
                unique: false,
                sparse: false,
                compound: false,
                partial: false,
                ttlSeconds: null,
              },
              {
                name: "status_1_region_1",
                keys: [
                  { field: "status", direction: "1", filterable: true },
                  { field: "region", direction: "1", filterable: true },
                ],
                unique: true,
                sparse: false,
                compound: true,
                partial: true,
                ttlSeconds: 3600,
              },
            ],
            statsAvailable: true,
            estimatedDocuments: 120,
            storageBytes: 36864,
          },
          {
            name: "sessions",
            fields: [],
            indexesAvailable: false,
            hiddenUnapprovedIndexCount: 0,
            indexes: [],
            statsAvailable: false,
            estimatedDocuments: null,
            storageBytes: null,
          },
        ],
      });

      const mongoTarget = makeBaseTarget({
        resourceId: 42,
        connectionContext: {
          environment: "Staging",
          owner: "Platform",
          engine: "mongodb",
          host: "mongo.internal",
          port: 27017,
        },
        capability: {
          queryKind: "mongo",
          editorMode: "mongo",
          languageLabel: "MongoDB find",
        },
        schemaPreview: [
          {
            kind: "mongo_collection",
            name: "orders",
            children: [{ kind: "mongo_field", name: "orderNo" }],
          },
          { kind: "mongo_collection", name: "sessions" },
        ],
      });

      renderIntl(
        <MongoCollectionExplorer
          target={mongoTarget}
          label="Approved MongoDB collections"
          onPrefillStatement={onPrefill}
        />,
      );

      const list = screen.getByRole("list", { name: "Approved MongoDB collections" });
      expect(await screen.findByTestId("mongo-collection-stats-orders")).toHaveTextContent(
        "120 docs · 36.0 KB",
      );

      // CRITICAL DOM INVARIANT: only `orders` has fields -> strictly ONE nested <ul>!
      const nestedLists = within(list).getAllByRole("list");
      expect(nestedLists).toHaveLength(1);
      expect(within(nestedLists[0]!).getByText("orderNo")).toBeInTheDocument();
      expect(within(nestedLists[0]!).getByText("customerEmail")).toBeInTheDocument();

      // Index badges & hidden count & unavailable degradation
      const indexPill = screen.getByTestId("mongo-index-pill-orders-status_1_region_1");
      expect(indexPill).toHaveTextContent("unique");
      expect(indexPill).toHaveTextContent("TTL 3600s");
      expect(indexPill).toHaveTextContent("compound");
      expect(indexPill).toHaveTextContent("partial");
      expect(screen.getByTestId("mongo-indexes-hidden-orders")).toHaveTextContent(
        "1 index(es) hidden by column scope",
      );
      expect(screen.getByTestId("mongo-indexes-unavailable-sessions")).toBeInTheDocument();

      // Clicking approved flat raw index pill prefills indexed find draft
      await user.click(indexPill);
      expect(onPrefill).toHaveBeenCalledWith(
        'db.orders.find({ "status": "<value>" })',
      );

      // P2 #8: `_id_` (when _id not in approved fields) and dotted `customer.name` stay read-only!
      expect(screen.getByTestId("mongo-index-pill-orders-_id_")).toBeDisabled();
      expect(screen.getByTestId("mongo-index-pill-orders-customer_name_1")).toBeDisabled();
      // Dotted field `customer.name` and masked `customerEmail` render as non-clickable <span>
      expect(within(nestedLists[0]!).getByText("customer.name").tagName).toBe("SPAN");
      expect(within(nestedLists[0]!).getByText("customerEmail").tagName).toBe("SPAN");
      expect(within(nestedLists[0]!).getByText("orderNo").tagName).toBe("BUTTON");
    });

    it("P2 #7: renders fallback schemaPreview fields strictly read-only when /mongo/collections is pending or fails", async () => {
      const onPrefill = vi.fn();
      mockListMongoCollections.mockRejectedValueOnce(new Error("network down"));

      const mongoTarget = makeBaseTarget({
        resourceId: 43,
        connectionContext: {
          environment: "Staging",
          owner: "Platform",
          engine: "mongodb",
          host: "mongo.internal",
          port: 27017,
        },
        capability: {
          queryKind: "mongo",
          editorMode: "mongo",
          languageLabel: "MongoDB find",
        },
        schemaPreview: [
          {
            kind: "mongo_collection",
            name: "orders",
            children: [
              { kind: "mongo_field", name: "orderNo" },
              { kind: "mongo_field", name: "customerEmail" },
            ],
          },
        ],
      });

      renderIntl(
        <MongoCollectionExplorer
          target={mongoTarget}
          label="Approved MongoDB collections"
          onPrefillStatement={onPrefill}
        />,
      );

      await waitFor(() => expect(mockListMongoCollections).toHaveBeenCalledTimes(1));
      const list = screen.getByRole("list", { name: "Approved MongoDB collections" });
      expect(within(list).queryAllByRole("button")).toHaveLength(0);
      expect(within(list).getByText("customerEmail").tagName).toBe("SPAN");
      expect(within(list).getByText("orderNo").tagName).toBe("SPAN");
      fireEvent.click(within(list).getByText("customerEmail"));
      expect(onPrefill).not.toHaveBeenCalled();
    });
  });

  describe("3. ClickHouse Deep Schema & Active Partition Explorer", () => {
    it("preserves exact table name text node, shows engine/keys/columns, inserts identifiers, and loads Active Partitions on demand", async () => {
      const user = userEvent.setup();
      const onInsert = vi.fn();

      mockGetClickHouseSchema.mockResolvedValueOnce({
        generation: "gen-1",
        database: "telemetry_demo",
        tables: [
          {
            name: "events",
            engine: "MergeTree",
            sortingKey: "event_date, service",
            partitionKey: "event_date",
            primaryKey: "event_date",
            totalRows: 250,
            totalBytes: 18432,
            worksheet: true,
            columns: [
              {
                name: "event_date",
                type: "Date",
                defaultKind: "",
                comment: "",
                disclosureMode: "raw_copy_allowed",
              },
              {
                name: "client_ip",
                type: "String",
                defaultKind: "",
                comment: "",
                disclosureMode: "masked_no_copy",
              },
            ],
          },
        ],
      });

      mockListClickHousePartitions.mockResolvedValueOnce({
        generation: "gen-1",
        database: "telemetry_demo",
        table: "events",
        partitionsAvailable: true,
        truncated: false,
        totalActiveParts: 5,
        totalActiveRows: 250,
        totalActiveBytes: 18432,
        partitions: [
          {
            partitionId: "20261225",
            partition: "2026-12-25",
            partCount: 1,
            rows: 50,
            bytesOnDisk: 3686,
            uncompressedBytes: 9216,
            minTime: null,
            maxTime: null,
          },
        ],
      });

      renderIntl(
        <ClickHouseWorksheetObjects
          targetId={55}
          catalog={{
            identity: { targetId: 55, generation: "gen-1" },
            namespace: {
              tables: [{ name: "events", kind: "table" }],
              loadedColumns: { events: ["event_date", "client_ip"] },
            },
          }}
          onInsertIdentifier={onInsert}
        />,
      );

      // CRITICAL DOM INVARIANT: exact table name text node visible immediately!
      expect(screen.getByText("events", { exact: true })).toBeInTheDocument();
      expect(await screen.findByTestId("clickhouse-engine-events")).toHaveTextContent(
        "MergeTree",
      );

      // Metadata chips & column types
      const meta = screen.getByTestId("clickhouse-table-meta-events");
      expect(meta).toHaveTextContent("ORDER BY event_date, service");
      expect(meta).toHaveTextContent("PARTITION BY event_date");
      expect(meta).toHaveTextContent("PRIMARY KEY event_date");
      expect(meta).toHaveTextContent("250 rows · 18.0 KB");

      // Click column to insert identifier
      await user.click(screen.getByTestId("clickhouse-insert-col-events-event_date"));
      expect(onInsert).toHaveBeenCalledWith("event_date");

      // Active partitions only fetched on demand
      expect(mockListClickHousePartitions).not.toHaveBeenCalled();
      await user.click(screen.getByTestId("clickhouse-partitions-toggle-events"));

      const partRow = await screen.findByTestId("clickhouse-partition-row-20261225");
      // P2 #13: both expression AND distinct partitionId are visibly displayed
      expect(partRow).toHaveTextContent("2026-12-25");
      expect(partRow).toHaveTextContent("20261225");
      expect(partRow).toHaveTextContent("1 parts");
      expect(partRow).toHaveTextContent("50 rows");
      expect(partRow).toHaveTextContent("2.5x");
      expect(mockListClickHousePartitions).toHaveBeenCalledWith(
        55,
        "events",
        { limit: 30 },
        expect.any(AbortSignal),
      );
    });

    it("P1 #2 & P2 #12: keys ClickHouse schema & partitions by generation, falls back on mismatch, and never reopens a collapsed partition panel", async () => {
      const user = userEvent.setup();

      // Gen A returns old_col
      mockGetClickHouseSchema.mockResolvedValueOnce({
        generation: "gen-A",
        database: "telemetry_demo",
        tables: [
          {
            name: "events",
            engine: "MergeTree",
            sortingKey: "old_col",
            partitionKey: "",
            primaryKey: "",
            totalRows: 10,
            totalBytes: 1024,
            worksheet: true,
            columns: [
              {
                name: "old_col",
                type: "String",
                defaultKind: "",
                comment: "",
                disclosureMode: "raw_copy_allowed",
              },
            ],
          },
        ],
      });

      // Gen B schema returns mismatched generation "gen-A" -> MUST fall back to gen-B catalog columns!
      mockGetClickHouseSchema.mockResolvedValueOnce({
        generation: "gen-A",
        database: "telemetry_demo",
        tables: [
          {
            name: "events",
            engine: "MergeTree",
            sortingKey: "old_col",
            partitionKey: "",
            primaryKey: "",
            totalRows: 10,
            totalBytes: 1024,
            worksheet: true,
            columns: [
              {
                name: "old_col",
                type: "String",
                defaultKind: "",
                comment: "",
                disclosureMode: "raw_copy_allowed",
              },
            ],
          },
        ],
      });

      let partitionSignal: AbortSignal | undefined;
      let resolvePartitions!: (value: unknown) => void;
      mockListClickHousePartitions.mockImplementationOnce(
        (_t: number, _tbl: string, _p: unknown, signal?: AbortSignal) => {
          partitionSignal = signal;
          return new Promise((resolve) => {
            resolvePartitions = resolve;
          });
        },
      );

      const { rerender } = renderIntl(
        <ClickHouseWorksheetObjects
          targetId={55}
          catalog={{
            identity: { targetId: 55, generation: "gen-A" },
            namespace: {
              tables: [{ name: "events", kind: "table" }],
              loadedColumns: { events: ["old_col"] },
            },
          }}
        />,
      );

      expect(await screen.findByText("old_col")).toBeInTheDocument();
      expect(mockGetClickHouseSchema).toHaveBeenCalledTimes(1);

      // P2 #12: Open partitions, immediately close before response, then resolve -> stays closed & aborted!
      await user.click(screen.getByTestId("clickhouse-partitions-toggle-events"));
      expect(screen.getByTestId("clickhouse-partitions-panel-events")).toBeInTheDocument();
      await user.click(screen.getByTestId("clickhouse-partitions-toggle-events"));
      expect(screen.queryByTestId("clickhouse-partitions-panel-events")).toBeNull();
      expect(partitionSignal?.aborted).toBe(true);

      resolvePartitions({
        generation: "gen-A",
        database: "telemetry_demo",
        table: "events",
        partitionsAvailable: true,
        truncated: false,
        totalActiveParts: 1,
        totalActiveRows: 10,
        totalActiveBytes: 100,
        partitions: [],
      });
      await Promise.resolve();
      expect(screen.queryByTestId("clickhouse-partitions-panel-events")).toBeNull();

      // P1 #2: Advance to generation B with only `new_col` -> refetches schema, rejects stale gen-A payload, renders `new_col`!
      rerender(
        <IntlProvider locale="en" messages={en}>
          <ClickHouseWorksheetObjects
            targetId={55}
            catalog={{
              identity: { targetId: 55, generation: "gen-B" },
              namespace: {
                tables: [{ name: "events", kind: "table" }],
                loadedColumns: { events: ["new_col"] },
              },
            }}
          />
        </IntlProvider>,
      );

      await waitFor(() => expect(mockGetClickHouseSchema).toHaveBeenCalledTimes(2));
      expect(screen.getByText("new_col")).toBeInTheDocument();
      expect(screen.queryByText("old_col")).toBeNull();

      // Partition response with mismatched generation or table is rejected cleanly
      mockListClickHousePartitions.mockResolvedValueOnce({
        generation: "gen-A",
        database: "telemetry_demo",
        table: "events",
        partitionsAvailable: true,
        truncated: false,
        totalActiveParts: 99,
        totalActiveRows: 9999,
        totalActiveBytes: 9999,
        partitions: [
          {
            partitionId: "stale-part",
            partition: "stale",
            partCount: 1,
            rows: 9999,
            bytesOnDisk: 100,
            uncompressedBytes: 200,
            minTime: null,
            maxTime: null,
          },
        ],
      });
      await user.click(screen.getByTestId("clickhouse-partitions-toggle-events"));
      expect(await screen.findByText("Could not load active partitions.")).toBeInTheDocument();
      expect(screen.queryByTestId("clickhouse-partition-row-stale-part")).toBeNull();
    });
  });

  describe("4. BYOA Floating Trigger Pagination Footer Avoidance", () => {
    const identity: OperatorSessionIdentity = {
      userId: 101,
      email: "op@controlhub.local",
      displayName: "Op",
      role: "admin",
    };

    function renderTrigger(extraContent?: React.ReactNode) {
      return render(
        <IntlProvider locale="en" messages={en}>
          <OperatorSessionProvider initialIdentity={identity}>
            <WalkthroughProvider>
              <ByoaCopilotProvider>
                {extraContent}
                <ByoaFloatingTrigger />
              </ByoaCopilotProvider>
            </WalkthroughProvider>
          </OperatorSessionProvider>
        </IntlProvider>,
      );
    }

    it("rests at right:16px bottom:24px by default and smoothly lifts above bottom-right pagination controls on 1440x900", async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });

      const { unmount } = renderTrigger();
      const defaultTrigger = screen.getByTestId("byoa-floating-trigger");
      expect(defaultTrigger.style.right).toBe("16px");
      expect(defaultTrigger.style.bottom).toBe("24px");
      expect(defaultTrigger).not.toHaveAttribute("data-avoiding-footer");
      unmount();

      // Render with a visible pagination bar intersecting bottom-right exclusion zone
      const paginationEl = document.createElement("div");
      paginationEl.setAttribute("data-pagination-controls", "true");
      vi.spyOn(paginationEl, "getBoundingClientRect").mockReturnValue({
        x: 1180,
        y: 830,
        top: 830,
        left: 1180,
        right: 1420,
        bottom: 874,
        width: 240,
        height: 44,
        toJSON: () => ({}),
      });
      document.body.appendChild(paginationEl);

      try {
        renderTrigger();
        const liftedTrigger = screen.getByTestId("byoa-floating-trigger");
        await waitFor(() =>
          expect(liftedTrigger).toHaveAttribute("data-avoiding-footer", "true"),
        );
        // Math.max(88, Math.min(144, Math.ceil(900 - 830 + 14))) = Math.max(88, 84) = 88px
        expect(liftedTrigger.style.right).toBe("16px");
        expect(liftedTrigger.style.bottom).toBe("88px");

        // Trigger resize and verify re-measurement when footer leaves exclusion zone
        vi.spyOn(paginationEl, "getBoundingClientRect").mockReturnValue({
          x: 1180,
          y: 500,
          top: 500,
          left: 1180,
          right: 1420,
          bottom: 544,
          width: 240,
          height: 44,
          toJSON: () => ({}),
        });
        fireEvent(window, new Event("resize"));
        await waitFor(() =>
          expect(liftedTrigger).not.toHaveAttribute("data-avoiding-footer"),
        );
        expect(liftedTrigger.style.bottom).toBe("24px");
      } finally {
        paginationEl.remove();
      }
    });

    it("never overrides user-dragged floatingPosition even when pagination footer is in the bottom-right zone", () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
      const scope = deriveOperatorStorageScope(identity)!;
      window.localStorage.setItem(
        scopedAiPrefsStorageKey(scope),
        JSON.stringify({
          engineMode: "local-agent",
          layoutMode: "docked",
          mascotStyle: "bot-default",
          floatingPosition: { x: 1300, y: 780 },
          codexEphemeral: true,
          selectedModel: "",
          selectedEffort: "",
        }),
      );

      const paginationEl = document.createElement("div");
      paginationEl.setAttribute("data-pagination-controls", "true");
      vi.spyOn(paginationEl, "getBoundingClientRect").mockReturnValue({
        x: 1180,
        y: 830,
        top: 830,
        left: 1180,
        right: 1420,
        bottom: 874,
        width: 240,
        height: 44,
        toJSON: () => ({}),
      });
      document.body.appendChild(paginationEl);

      try {
        renderTrigger();
        const pinnedTrigger = screen.getByTestId("byoa-floating-trigger");
        expect(pinnedTrigger.style.left).toBe("1300px");
        expect(pinnedTrigger.style.top).toBe("780px");
        expect(pinnedTrigger).not.toHaveAttribute("data-avoiding-footer");
      } finally {
        paginationEl.remove();
      }
    });

    it("P2 #19: skips footer DOM measurement and resize/scroll listeners while hidden in topbar-only or open-drawer mode", async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
      const scope = deriveOperatorStorageScope(identity)!;
      window.localStorage.setItem(
        scopedAiPrefsStorageKey(scope),
        JSON.stringify({
          engineMode: "local-agent",
          layoutMode: "docked",
          mascotStyle: "topbar-only",
          floatingPosition: null,
          codexEphemeral: true,
          selectedModel: "",
          selectedEffort: "",
        }),
      );

      const paginationEl = document.createElement("div");
      paginationEl.setAttribute("data-pagination-controls", "true");
      const rectSpy = vi.spyOn(paginationEl, "getBoundingClientRect").mockReturnValue({
        x: 100,
        y: 780,
        top: 780,
        left: 100,
        right: 380,
        bottom: 824,
        width: 280,
        height: 44,
        toJSON: () => ({}),
      });
      document.body.appendChild(paginationEl);

      try {
        const { unmount } = renderTrigger();
        expect(screen.queryByTestId("byoa-floating-trigger")).toBeNull();
        fireEvent(window, new Event("resize"));
        fireEvent(window, new Event("scroll"));
        expect(rectSpy).toHaveBeenCalledTimes(0);
        unmount();

        // Also verify hidden via open copilot drawer skips resize measurement and refreshes when closed
        window.localStorage.setItem(
          scopedAiPrefsStorageKey(scope),
          JSON.stringify({
            engineMode: "local-agent",
            layoutMode: "docked",
            mascotStyle: "bot-default",
            floatingPosition: null,
            codexEphemeral: true,
            selectedModel: "",
            selectedEffort: "",
          }),
        );
        renderTrigger();
        const visibleTrigger = screen.getByTestId("byoa-floating-trigger");
        await waitFor(() =>
          expect(visibleTrigger).toHaveAttribute("data-avoiding-footer", "true"),
        );
        // Click trigger to open copilot (hides trigger)
        fireEvent.click(visibleTrigger);
        expect(screen.queryByTestId("byoa-floating-trigger")).toBeNull();
        rectSpy.mockClear();
        fireEvent(window, new Event("resize"));
        fireEvent(window, new Event("scroll"));
        expect(rectSpy).toHaveBeenCalledTimes(0);
      } finally {
        paginationEl.remove();
      }
    });

    it("v1.25.1: steps upward cleanly with >=10px gap to avoid overlapping bottom-right interactive <select> and <button> controls inside <main>", async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1854 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 905 });

      const mainEl = document.createElement("main");
      const chartSelect = document.createElement("select");
      chartSelect.setAttribute("data-testid", "result-chart-topn-select");
      vi.spyOn(chartSelect, "getBoundingClientRect").mockReturnValue({
        x: 1740,
        y: 830,
        top: 830,
        left: 1740,
        right: 1830,
        bottom: 858,
        width: 90,
        height: 28,
        toJSON: () => ({}),
      });
      const detailBtn = document.createElement("button");
      detailBtn.setAttribute("data-testid", "open-export-detail-2");
      vi.spyOn(detailBtn, "getBoundingClientRect").mockReturnValue({
        x: 1770,
        y: 770,
        top: 770,
        left: 1770,
        right: 1834,
        bottom: 802,
        width: 64,
        height: 32,
        toJSON: () => ({}),
      });
      mainEl.appendChild(chartSelect);
      mainEl.appendChild(detailBtn);
      document.body.appendChild(mainEl);

      try {
        renderTrigger();
        const trigger = screen.getByTestId("byoa-floating-trigger");
        // First lifts above select (top=830 -> bottom=85px, trigger Y=[772..820]),
        // which still overlaps detailBtn (top=770, bottom=802), so it steps again to
        // ceil(905 - 770 + 10) = 145px -> triggerBottomY = 760 (10px clear above 770)!
        await waitFor(() => expect(trigger.style.bottom).toBe("145px"));
        expect(trigger).not.toHaveAttribute("data-avoiding-footer");
        const triggerBottomY = 905 - Number.parseInt(trigger.style.bottom, 10);
        expect(triggerBottomY).toBeLessThanOrEqual(770 - 10);

        // Once controls move out of the right-edge column, trigger returns to default 24px
        vi.spyOn(chartSelect, "getBoundingClientRect").mockReturnValue({
          x: 200,
          y: 830,
          top: 830,
          left: 200,
          right: 290,
          bottom: 858,
          width: 90,
          height: 28,
          toJSON: () => ({}),
        });
        vi.spyOn(detailBtn, "getBoundingClientRect").mockReturnValue({
          x: 200,
          y: 770,
          top: 770,
          left: 200,
          right: 264,
          bottom: 802,
          width: 64,
          height: 32,
          toJSON: () => ({}),
        });
        fireEvent(window, new Event("resize"));
        await waitFor(() => expect(trigger.style.bottom).toBe("24px"));
      } finally {
        mainEl.remove();
      }
    });

    it("v1.25.1: coalesces mount, resize, and scroll into a single rAF with zero synchronous mount/resize scans", async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });

      const mainEl = document.createElement("main");
      const btn = document.createElement("button");
      const rectSpy = vi.spyOn(btn, "getBoundingClientRect").mockReturnValue({
        x: 1380,
        y: 830,
        top: 830,
        left: 1380,
        right: 1430,
        bottom: 862,
        width: 50,
        height: 32,
        toJSON: () => ({}),
      });
      mainEl.appendChild(btn);
      document.body.appendChild(mainEl);

      const pendingFrames = new Map<number, FrameRequestCallback>();
      let nextFrameId = 1;
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((cb) => {
          const id = nextFrameId++;
          pendingFrames.set(id, cb);
          return id;
        });
      const cancelSpy = vi
        .spyOn(window, "cancelAnimationFrame")
        .mockImplementation((id) => {
          pendingFrames.delete(id);
        });

      try {
        renderTrigger();
        // Mount schedules exactly one rAF and performs zero synchronous geometry reads
        expect(rafSpy).toHaveBeenCalledTimes(1);
        expect(rectSpy).toHaveBeenCalledTimes(0);

        // Resize + scroll within the same frame coalesce into the existing rAF
        fireEvent(window, new Event("resize"));
        fireEvent(window, new Event("scroll"));
        expect(rafSpy).toHaveBeenCalledTimes(1);
        expect(rectSpy).toHaveBeenCalledTimes(0);

        // Flushing the single frame measures exactly once
        const callbacks = [...pendingFrames.values()];
        pendingFrames.clear();
        act(() => {
          callbacks.forEach((cb) => cb(16));
        });

        expect(rectSpy).toHaveBeenCalledTimes(1);
        const trigger = screen.getByTestId("byoa-floating-trigger");
        await waitFor(() => expect(trigger.style.bottom).toBe("80px"));
      } finally {
        rafSpy.mockRestore();
        cancelSpy.mockRestore();
        mainEl.remove();
      }
    });

    it("v1.25.1: incurs zero layout scans and zero rAFs on unrelated off-column mutations", async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });

      const mainEl = document.createElement("main");
      const leftPanel = document.createElement("div");
      vi.spyOn(leftPanel, "getBoundingClientRect").mockReturnValue({
        x: 20,
        y: 40,
        top: 40,
        left: 20,
        right: 420,
        bottom: 860,
        width: 400,
        height: 820,
        toJSON: () => ({}),
      });
      const offColumnSpies: Array<ReturnType<typeof vi.spyOn>> = [];
      for (let i = 0; i < 200; i += 1) {
        const b = document.createElement("button");
        offColumnSpies.push(
          vi.spyOn(b, "getBoundingClientRect").mockReturnValue({
            x: 40,
            y: 60 + (i % 10) * 36,
            top: 60 + (i % 10) * 36,
            left: 40,
            right: 160,
            bottom: 92 + (i % 10) * 36,
            width: 120,
            height: 32,
            toJSON: () => ({}),
          }),
        );
        leftPanel.appendChild(b);
      }
      const badge = document.createElement("span");
      leftPanel.appendChild(badge);
      mainEl.appendChild(leftPanel);
      document.body.appendChild(mainEl);

      // Sibling outside <main> (e.g., sidebar/header)
      const outsideMain = document.createElement("aside");
      document.body.appendChild(outsideMain);

      const rafSpy = vi.spyOn(window, "requestAnimationFrame");
      try {
        renderTrigger();
        // Let initial mount rAF settle
        await new Promise((r) => setTimeout(r, 40));

        rafSpy.mockClear();
        for (const spy of offColumnSpies) spy.mockClear();

        // Trigger off-column mutations: attribute changes on off-column control
        // & leaf span, child add/remove inside leftPanel, and outside-<main> mutation
        const firstBtn = leftPanel.querySelector("button")!;
        firstBtn.className = "highlighted";
        badge.className = "pulse";
        const transientBtn = document.createElement("button");
        vi.spyOn(transientBtn, "getBoundingClientRect").mockReturnValue({
          x: 40,
          y: 120,
          top: 120,
          left: 40,
          right: 160,
          bottom: 152,
          width: 120,
          height: 32,
          toJSON: () => ({}),
        });
        leftPanel.appendChild(transientBtn);
        transientBtn.remove();
        outsideMain.className = "collapsed";

        // Allow MutationObserver microtasks to deliver records
        await new Promise((r) => setTimeout(r, 40));

        expect(rafSpy).toHaveBeenCalledTimes(0);
        // None of the other 199 unrelated off-column controls were ever measured
        const unrelatedReads = offColumnSpies
          .slice(1)
          .reduce((sum, spy) => sum + spy.mock.calls.length, 0);
        expect(unrelatedReads).toBe(0);
      } finally {
        rafSpy.mockRestore();
        mainEl.remove();
        outsideMain.remove();
      }
    });

    it("v1.25.1: uses O(1) document.elementsFromPoint probing in real browsers without scanning 500 unrelated controls", async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1854 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 905 });

      const mainEl = document.createElement("main");
      const offColumnSpies: Array<ReturnType<typeof vi.spyOn>> = [];
      for (let i = 0; i < 500; i += 1) {
        const b = document.createElement("button");
        offColumnSpies.push(
          vi.spyOn(b, "getBoundingClientRect").mockReturnValue({
            x: 20,
            y: 40 + (i % 20) * 32,
            top: 40 + (i % 20) * 32,
            left: 20,
            right: 140,
            bottom: 70 + (i % 20) * 32,
            width: 120,
            height: 30,
            toJSON: () => ({}),
          }),
        );
        mainEl.appendChild(b);
      }

      const chartSelect = document.createElement("select");
      const selectRect = {
        x: 1740,
        y: 830,
        top: 830,
        left: 1740,
        right: 1830,
        bottom: 858,
        width: 90,
        height: 28,
        toJSON: () => ({}),
      };
      vi.spyOn(chartSelect, "getBoundingClientRect").mockReturnValue(selectRect);

      const detailBtn = document.createElement("button");
      const detailIcon = document.createElement("span");
      detailBtn.appendChild(detailIcon);
      const btnRect = {
        x: 1770,
        y: 770,
        top: 770,
        left: 1770,
        right: 1834,
        bottom: 802,
        width: 64,
        height: 32,
        toJSON: () => ({}),
      };
      vi.spyOn(detailBtn, "getBoundingClientRect").mockReturnValue(btnRect);

      mainEl.appendChild(chartSelect);
      mainEl.appendChild(detailBtn);
      document.body.appendChild(mainEl);

      const originalElementsFromPoint = (
        document as Document & { elementsFromPoint?: (x: number, y: number) => Element[] }
      ).elementsFromPoint;
      const elementsFromPointSpy = vi.fn((x: number, y: number): Element[] => {
        const hits: Element[] = [];
        const triggerEl = document.querySelector('[data-testid="byoa-floating-trigger"]');
        if (triggerEl) hits.push(triggerEl);
        if (x >= selectRect.left && x <= selectRect.right && y >= selectRect.top && y <= selectRect.bottom) {
          hits.push(chartSelect);
        }
        if (x >= btnRect.left && x <= btnRect.right && y >= btnRect.top && y <= btnRect.bottom) {
          // Simulate hitting a nested icon child inside the button
          hits.push(detailIcon);
        }
        hits.push(mainEl, document.body);
        return hits;
      });
      Object.defineProperty(document, "elementsFromPoint", {
        configurable: true,
        writable: true,
        value: elementsFromPointSpy,
      });

      try {
        renderTrigger();
        const trigger = screen.getByTestId("byoa-floating-trigger");
        await waitFor(() => expect(trigger.style.bottom).toBe("145px"));
        expect(elementsFromPointSpy).toHaveBeenCalled();

        // Zero getBoundingClientRect calls on ANY of the 500 unrelated off-column buttons!
        const totalOffColumnReads = offColumnSpies.reduce(
          (sum, spy) => sum + spy.mock.calls.length,
          0,
        );
        expect(totalOffColumnReads).toBe(0);
      } finally {
        if (originalElementsFromPoint === undefined) {
          Reflect.deleteProperty(document, "elementsFromPoint");
        } else {
          Object.defineProperty(document, "elementsFromPoint", {
            configurable: true,
            writable: true,
            value: originalElementsFromPoint,
          });
        }
        mainEl.remove();
      }
    });

    it("v1.25.2: aligns column bounds to layout viewport clientWidth (scrollbar desync) and re-measures via main ResizeObserver on async growth", async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1854 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 905 });

      const originalClientWidthDesc = Object.getOwnPropertyDescriptor(
        document.documentElement,
        "clientWidth",
      );
      const originalClientHeightDesc = Object.getOwnPropertyDescriptor(
        document.documentElement,
        "clientHeight",
      );
      // Simulate an 8px vertical scrollbar (layout viewport width = 1846 < innerWidth = 1854)
      Object.defineProperty(document.documentElement, "clientWidth", {
        configurable: true,
        value: 1846,
      });
      Object.defineProperty(document.documentElement, "clientHeight", {
        configurable: true,
        value: 905,
      });

      const observedElements: Element[] = [];
      let resizeCallback: ResizeObserverCallback | null = null;
      const disconnectSpy = vi.fn();
      const OriginalResizeObserver = globalThis.ResizeObserver;
      class ControllableResizeObserver {
        constructor(cb: ResizeObserverCallback) {
          resizeCallback = cb;
        }
        observe(target: Element) {
          observedElements.push(target);
        }
        unobserve() {}
        disconnect() {
          disconnectSpy();
        }
      }
      globalThis.ResizeObserver =
        ControllableResizeObserver as unknown as typeof ResizeObserver;

      const mainEl = document.createElement("main");
      const contentWrapper = document.createElement("div");
      const cardBtn = document.createElement("button");
      cardBtn.setAttribute("data-testid", "change-plan-card-2");
      // Initially card button #2 sits well above the bottom-right trigger zone
      let cardRect = {
        x: 1026,
        y: 400,
        top: 400,
        left: 1026,
        right: 1793,
        bottom: 420,
        width: 767,
        height: 20,
        toJSON: () => ({}),
      };
      vi.spyOn(cardBtn, "getBoundingClientRect").mockImplementation(() => cardRect);
      contentWrapper.appendChild(cardBtn);
      mainEl.appendChild(contentWrapper);
      document.body.appendChild(mainEl);

      const originalElementsFromPoint = (
        document as Document & { elementsFromPoint?: (x: number, y: number) => Element[] }
      ).elementsFromPoint;
      const elementsFromPointSpy = vi.fn((x: number, y: number): Element[] => {
        const hits: Element[] = [];
        const triggerEl = document.querySelector('[data-testid="byoa-floating-trigger"]');
        if (triggerEl) hits.push(triggerEl);
        if (
          x >= cardRect.left &&
          x <= cardRect.right &&
          y >= cardRect.top &&
          y <= cardRect.bottom
        ) {
          hits.push(cardBtn);
        }
        hits.push(mainEl, document.body);
        return hits;
      });
      Object.defineProperty(document, "elementsFromPoint", {
        configurable: true,
        writable: true,
        value: elementsFromPointSpy,
      });

      try {
        const { unmount } = renderTrigger();
        const trigger = screen.getByTestId("byoa-floating-trigger");
        // Rendered trigger sits at left=1782..1830 (1846 - 16 - 48 = 1782)
        vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
          x: 1782,
          y: 833,
          top: 833,
          left: 1782,
          right: 1830,
          bottom: 881,
          width: 48,
          height: 48,
          toJSON: () => ({}),
        });

        await waitFor(() => expect(elementsFromPointSpy).toHaveBeenCalled());
        expect(trigger.style.bottom).toBe("24px");
        expect(observedElements).toContain(mainEl);

        // Simulate async API content above #2 growing <main> and pushing cardBtn #2
        // into the exact 11x18px bottom-left corner overlap observed live on /changes/5!
        cardRect = {
          x: 1026,
          y: 863,
          top: 863,
          left: 1026,
          right: 1793,
          bottom: 883,
          width: 767,
          height: 20,
          toJSON: () => ({}),
        };

        act(() => {
          resizeCallback?.(
            [] as unknown as ResizeObserverEntry[],
            {} as ResizeObserver,
          );
        });

        // Must lift to ceil(905 - 863 + 10) = 52px -> triggerBottomY = 853 (0px overlap, 10px clearance!)
        await waitFor(() => expect(trigger.style.bottom).toBe("52px"));
        const triggerBottomY = 905 - Number.parseInt(trigger.style.bottom, 10);
        expect(triggerBottomY).toBeLessThanOrEqual(863 - 10);

        unmount();
        expect(disconnectSpy).toHaveBeenCalledTimes(1);
      } finally {
        globalThis.ResizeObserver = OriginalResizeObserver;
        if (originalClientWidthDesc) {
          Object.defineProperty(
            document.documentElement,
            "clientWidth",
            originalClientWidthDesc,
          );
        } else {
          Reflect.deleteProperty(document.documentElement, "clientWidth");
        }
        if (originalClientHeightDesc) {
          Object.defineProperty(
            document.documentElement,
            "clientHeight",
            originalClientHeightDesc,
          );
        } else {
          Reflect.deleteProperty(document.documentElement, "clientHeight");
        }
        if (originalElementsFromPoint === undefined) {
          Reflect.deleteProperty(document, "elementsFromPoint");
        } else {
          Object.defineProperty(document, "elementsFromPoint", {
            configurable: true,
            writable: true,
            value: originalElementsFromPoint,
          });
        }
        mainEl.remove();
      }
    });

    it("v1.25.2 Astra P2 #2: suspends obstacle avoidance during active pointer drag and restores clean default bottom:24px after pointercancel", async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });

      const mainEl = document.createElement("main");
      const offColumnBtn = document.createElement("button");
      offColumnBtn.setAttribute("data-testid", "off-column-action");
      const offColumnRect = {
        x: 180,
        y: 820,
        top: 820,
        left: 180,
        right: 280,
        bottom: 856,
        width: 100,
        height: 36,
        toJSON: () => ({}),
      };
      const offColumnRectSpy = vi
        .spyOn(offColumnBtn, "getBoundingClientRect")
        .mockReturnValue(offColumnRect);
      mainEl.appendChild(offColumnBtn);
      document.body.appendChild(mainEl);

      try {
        renderTrigger();
        const trigger = screen.getByTestId("byoa-floating-trigger");
        let triggerRect = {
          x: 1376,
          y: 828,
          top: 828,
          left: 1376,
          right: 1424,
          bottom: 876,
          width: 48,
          height: 48,
          toJSON: () => ({}),
        };
        vi.spyOn(trigger, "getBoundingClientRect").mockImplementation(() => triggerRect);

        // Initial mount rests cleanly at default right:16px bottom:24px
        await new Promise((r) => setTimeout(r, 40));
        expect(trigger.style.right).toBe("16px");
        expect(trigger.style.bottom).toBe("24px");

        // Begin dragging trigger horizontally over off-column button (x=206, y=818)
        fireEvent.pointerDown(trigger, {
          button: 0,
          pointerId: 7,
          clientX: 1400,
          clientY: 850,
        });
        fireEvent.pointerMove(trigger, {
          pointerId: 7,
          clientX: 230,
          clientY: 840,
        });
        expect(trigger.style.left).toBe("206px");
        expect(trigger.style.top).toBe("818px");

        // Trigger DOM rect now overlaps off-column button during active drag
        triggerRect = {
          x: 206,
          y: 818,
          top: 818,
          left: 206,
          right: 254,
          bottom: 866,
          width: 48,
          height: 48,
          toJSON: () => ({}),
        };
        offColumnRectSpy.mockClear();

        // Resize fires while dragging -> avoidance MUST be suspended (zero obstacle scans)
        fireEvent(window, new Event("resize"));
        await new Promise((r) => setTimeout(r, 40));
        expect(offColumnRectSpy).toHaveBeenCalledTimes(0);

        // Cancel drag -> trigger snaps back to default right-edge column with zero stale lift
        triggerRect = {
          x: 1376,
          y: 828,
          top: 828,
          left: 1376,
          right: 1424,
          bottom: 876,
          width: 48,
          height: 48,
          toJSON: () => ({}),
        };
        fireEvent.pointerCancel(trigger, { pointerId: 7 });

        await waitFor(() => expect(trigger.style.right).toBe("16px"));
        await new Promise((r) => setTimeout(r, 40));
        expect(trigger.style.bottom).toBe("24px");
        expect(trigger).not.toHaveAttribute("data-avoiding-footer");
      } finally {
        mainEl.remove();
      }
    });
  });

  describe("5. EN / zh-CN i18n Key & ICU Placeholder Parity for v1.25.0 Namespaces", () => {
    it("maintains 100% key and ICU placeholder parity across queryWorkbench and dataExports", () => {
      for (const ns of ["queryWorkbench", "dataExports"] as const) {
        const enMap = collectLeafKeysAndPlaceholders(
          en[ns] as unknown as Record<string, unknown>,
        );
        const zhMap = collectLeafKeysAndPlaceholders(
          zhCN[ns] as unknown as Record<string, unknown>,
        );
        expect([...enMap.keys()].sort(), `Missing/extra keys in ${ns}`).toEqual(
          [...zhMap.keys()].sort(),
        );
        for (const [key, enPlaceholders] of enMap) {
          expect(
            zhMap.get(key),
            `ICU placeholder mismatch in ${ns}.${key}`,
          ).toEqual(enPlaceholders);
        }
      }
    });
  });
});
