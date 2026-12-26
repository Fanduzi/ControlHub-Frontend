import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

      // Clicking hash leaf emits HGETALL command!
      await user.click(screen.getByTestId("redis-tree-leaf-demo:profile"));
      expect(onOpenKey).toHaveBeenCalledWith("demo:profile", "HGETALL demo:profile");

      // Verify smart draft respects allowedCommands restriction
      expect(buildSmartRedisDraft("k:1", "list")).toBe("LRANGE k:1 0 20");
      expect(buildSmartRedisDraft("k:1", "set")).toBe("SMEMBERS k:1");
      expect(buildSmartRedisDraft("k:1", "zset")).toBe("ZRANGE k:1 0 20 WITHSCORES");
      expect(buildSmartRedisDraft("k:1", "hash", ["GET"])).toBe("GET k:1");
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

      // Expand Prefix Tree sibling panel -> uses role="tree" OUTSIDE keysList!
      const treePanel = screen.getByTestId("redis-sidebar-tree-panel");
      expect(keysList.contains(treePanel)).toBe(false);
      await user.click(screen.getByTestId("redis-sidebar-tree-toggle"));
      expect(await screen.findByRole("tree")).toBeInTheDocument();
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
              { name: "customerEmail", disclosureMode: "masked_no_copy", filterable: false },
            ],
            indexesAvailable: true,
            hiddenUnapprovedIndexCount: 1,
            indexes: [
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

      // Clicking index pill prefills indexed find draft
      await user.click(indexPill);
      expect(onPrefill).toHaveBeenCalledWith(
        'db.orders.find({ "status": "<value>" })',
      );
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
      expect(partRow).toHaveTextContent("2026-12-25");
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
