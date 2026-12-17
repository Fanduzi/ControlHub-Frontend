import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCopyToClipboard } = vi.hoisted(() => ({
  mockCopyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: mockCopyToClipboard,
}));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (next: string) => void;
    ariaLabel: string;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import {
  ClickHouseWorkbenchHelper,
  formatClickHouseBytes,
  formatClickHouseDuration,
} from "@/components/query/clickhouse-workbench-helper";
import {
  extractMongoCollectionFromStatement,
  MongoWorkbenchHelper,
} from "@/components/query/mongo-workbench-helper";
import { ReadyWorksheet } from "@/components/query/query-worksheet-panels";
import {
  buildRedisCommandTemplate,
  extractRedisKeyFromStatement,
  formatRedisTtl,
  hasUnsafeJsonNumber,
  RedisWorkbenchHelper,
} from "@/components/query/redis-workbench-helper";
import { SchemaCatalog } from "@/lib/schema-catalog";
import { WorksheetSession } from "@/lib/worksheet-session";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import type { QueryExecuteResponse } from "@/types/query-execution";

function wrapIntl(ui: React.ReactNode, locale: "zh-CN" | "en" = "zh-CN") {
  return (
    <IntlProvider
      locale={locale}
      messages={locale === "en" ? enMessages : zhMessages}
    >
      {ui}
    </IntlProvider>
  );
}

function buildResult(
  overrides: Partial<QueryExecuteResponse> = {},
): QueryExecuteResponse {
  return {
    executionId: 1001,
    status: "success",
    targetResourceId: 7,
    engine: "redis",
    columns: [
      {
        name: "value",
        databaseType: "string",
        nullable: true,
        displayMode: "raw_copy_allowed",
        copyAllowed: true,
      },
    ],
    rows: [['{"orderId":101,"status":"paid"}']],
    rowCount: 1,
    cellTruncated: [[false]],
    truncated: false,
    durationMs: 12,
    limitApplied: 1,
    executedAt: "2026-12-17T08:00:00Z",
    ...overrides,
  };
}

describe("v1.16.0 Multi-Datasource Workbench Helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Redis Inspector & Command Helper", () => {
    it("formats Redis TTL values cleanly across negative sentinels and positive durations", () => {
      const zhLabels = { neverExpires: "永不过期", missing: "键不存在" };
      const enLabels = { neverExpires: "Never expires", missing: "Missing" };

      expect(formatRedisTtl(-1, zhLabels)).toBe("永不过期");
      expect(formatRedisTtl(-1, enLabels)).toBe("Never expires");
      expect(formatRedisTtl(-2, zhLabels)).toBe("键不存在");
      expect(formatRedisTtl(-2, enLabels)).toBe("Missing");
      expect(formatRedisTtl(0, zhLabels)).toBe("0s");
      expect(formatRedisTtl(45, zhLabels)).toBe("45s");
      expect(formatRedisTtl(750, zhLabels)).toBe("12m 30s");
      expect(formatRedisTtl(8100, zhLabels)).toBe("2h 15m");
      expect(formatRedisTtl(90_000, zhLabels)).toBe("1d 1h");
      expect(formatRedisTtl(null, zhLabels)).toBe("—");
    });

    it("extracts typed Redis keys and inserts read-only command templates preserving the active key", async () => {
      expect(extractRedisKeyFromStatement("GET order:note:101")).toBe(
        "order:note:101",
      );
      expect(extractRedisKeyFromStatement("HGETALL <key>")).toBeNull();
      expect(extractRedisKeyFromStatement("session:user:42")).toBe(
        "session:user:42",
      );
      expect(extractRedisKeyFromStatement("SLOWLOG GET 10")).toBeNull();
      // Backend redisKeyPattern rejects dotted keys such as order.1
      expect(extractRedisKeyFromStatement("GET order.1")).toBeNull();
      expect(extractRedisKeyFromStatement("order.1")).toBeNull();
      expect(buildRedisCommandTemplate("GET", "order.1")).toBe("GET <key>");
      expect(buildRedisCommandTemplate("ZRANGE", "lb:daily")).toBe(
        "ZRANGE lb:daily 0 19 WITHSCORES",
      );

      const user = userEvent.setup();
      const onStatementChange = vi.fn();

      render(
        wrapIntl(
          <RedisWorkbenchHelper
            statement="GET order:note:101"
            onStatementChange={onStatementChange}
            targetId={7}
          />,
        ),
      );

      expect(screen.getByTestId("redis-preserved-key-hint")).toHaveTextContent(
        "order:note:101",
      );

      await user.click(screen.getByTestId("redis-cmd-chip-HGETALL"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        "HGETALL order:note:101",
      );

      await user.click(screen.getByTestId("redis-cmd-chip-LRANGE"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        "LRANGE order:note:101 0 19",
      );

      await user.click(screen.getByTestId("redis-cmd-chip-TTL"));
      expect(onStatementChange).toHaveBeenLastCalledWith("TTL order:note:101");

      await user.click(screen.getByTestId("redis-cmd-chip-TYPE"));
      expect(onStatementChange).toHaveBeenLastCalledWith("TYPE order:note:101");

      await user.click(screen.getByTestId("redis-cmd-chip-SMEMBERS"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        "SMEMBERS order:note:101",
      );
    });

    it("displays Key Metadata Strip (type & TTL) and toggles structured JSON / Hash / ZSet viewer", async () => {
      const user = userEvent.setup();

      const jsonResult = buildResult({
        rows: [['{"orderId":101,"meta":{"tier":"vip"}}']],
      });

      const { rerender } = render(
        wrapIntl(
          <RedisWorkbenchHelper
            statement="TTL order:note:101"
            onStatementChange={vi.fn()}
            targetId={7}
            result={buildResult({
              executionId: 1002,
              columns: [
                {
                  name: "ttl_seconds",
                  databaseType: "integer",
                  nullable: false,
                  displayMode: "raw_copy_allowed",
                  copyAllowed: true,
                },
              ],
              rows: [[750]],
            })}
          />,
        ),
      );

      expect(screen.getByTestId("redis-meta-key")).toHaveTextContent(
        "order:note:101",
      );
      expect(screen.getByTestId("redis-meta-ttl")).toHaveTextContent("12m 30s");

      // Next run GET on the same key: remembered TTL stays visible alongside string type + structured JSON viewer!
      rerender(
        wrapIntl(
          <RedisWorkbenchHelper
            statement="GET order:note:101"
            onStatementChange={vi.fn()}
            targetId={7}
            result={jsonResult}
          />,
        ),
      );

      expect(screen.getByTestId("redis-meta-type")).toHaveAttribute(
        "data-redis-type",
        "string",
      );
      expect(screen.getByTestId("redis-meta-ttl")).toHaveTextContent("12m 30s");

      await user.click(screen.getByTestId("redis-structured-toggle"));
      expect(screen.getByTestId("redis-structured-viewer")).toBeVisible();
      expect(screen.getByTestId("result-cell-json-tree")).toBeVisible();
      expect(screen.getByText(/vip/)).toBeVisible();

      // Hash structured view respects disclosure (copyAllowed=false hides copy button)
      rerender(
        wrapIntl(
          <RedisWorkbenchHelper
            statement="HGETALL user:profile:9"
            onStatementChange={vi.fn()}
            targetId={7}
            structuredViewOpen
            result={buildResult({
              executionId: 1003,
              columns: [
                {
                  name: "field",
                  databaseType: "string",
                  nullable: false,
                  displayMode: "raw_copy_allowed",
                  copyAllowed: true,
                },
                {
                  name: "value",
                  databaseType: "string",
                  nullable: true,
                  displayMode: "masked_no_copy",
                  copyAllowed: false,
                },
              ],
              rows: [
                ["region", "[MASKED]"],
                ["email", "[MASKED]"],
              ],
              rowCount: 2,
              cellTruncated: [
                [false, false],
                [false, false],
              ],
            })}
          />,
        ),
      );

      expect(screen.getByTestId("redis-meta-type")).toHaveAttribute(
        "data-redis-type",
        "hash",
      );
      expect(screen.getByText("region")).toBeVisible();
      expect(screen.getAllByText("[MASKED]").length).toBe(2);
      expect(screen.queryByRole("button", { name: "复制值" })).toBeNull();
    });

    it("labels HGET as hash (not string), shows truncation warning on capped hash, and preserves 64-bit JSON integers on display & copy", async () => {
      const user = userEvent.setup();
      expect(hasUnsafeJsonNumber('{"id":9007199254740993}')).toBe(true);
      expect(hasUnsafeJsonNumber('{"id":101,"note":"9007199254740993"}')).toBe(
        false,
      );

      const largeJson = '{"id":9007199254740993}';
      const { rerender } = render(
        wrapIntl(
          <RedisWorkbenchHelper
            statement="HGET user:profile:9 payload"
            executedStatement="HGET user:profile:9 payload"
            onStatementChange={vi.fn()}
            targetId={7}
            structuredViewOpen
            result={buildResult({
              executionId: 1010,
              rows: [[largeJson]],
            })}
          />,
        ),
      );

      // HGET returns single `value` column but MUST report `hash`, NOT `string`!
      expect(screen.getByTestId("redis-meta-type")).toHaveAttribute(
        "data-redis-type",
        "hash",
      );
      // Exact raw JSON shown without rounding 9007199254740993 -> 9007199254740992
      expect(screen.getByTestId("redis-structured-raw-json")).toHaveTextContent(
        largeJson,
      );
      await user.click(screen.getByTestId("redis-copy-structured-btn"));
      expect(mockCopyToClipboard).toHaveBeenLastCalledWith(largeJson);

      // Capped HGETALL shows truncation notice AND copies exact raw string for large IDs
      rerender(
        wrapIntl(
          <RedisWorkbenchHelper
            statement="HGETALL user:profile:9"
            executedStatement="HGETALL user:profile:9"
            onStatementChange={vi.fn()}
            targetId={7}
            structuredViewOpen
            result={buildResult({
              executionId: 1011,
              truncated: true,
              limitApplied: 50,
              columns: [
                {
                  name: "field",
                  databaseType: "string",
                  nullable: false,
                  displayMode: "raw_copy_allowed",
                  copyAllowed: true,
                },
                {
                  name: "value",
                  databaseType: "string",
                  nullable: true,
                  displayMode: "raw_copy_allowed",
                  copyAllowed: true,
                },
              ],
              rows: [["payload", largeJson]],
              rowCount: 1,
              cellTruncated: [[false, false]],
            })}
          />,
        ),
      );

      expect(
        screen.getByTestId("redis-structured-truncated-notice"),
      ).toBeVisible();
      expect(screen.getByText(largeJson)).toBeVisible();
      await user.click(screen.getByTestId("redis-hash-copy-0"));
      expect(mockCopyToClipboard).toHaveBeenLastCalledWith(largeJson);
    });
  });

  describe("MongoDB Document Tree Viewer & Filter Helper", () => {
    it("inserts read-only filter/projection/sort/count templates preserving collection name", async () => {
      expect(
        extractMongoCollectionFromStatement(
          'db.orders.find({"status": "paid"}).limit(10)',
        ),
      ).toBe("orders");
      expect(
        extractMongoCollectionFromStatement("db.<collection>.find({})"),
      ).toBeNull();

      const user = userEvent.setup();
      const onStatementChange = vi.fn();

      render(
        wrapIntl(
          <MongoWorkbenchHelper
            statement='db.orders.find({"status": "open"})'
            onStatementChange={onStatementChange}
          />,
        ),
      );

      await user.click(screen.getByTestId("mongo-template-filterByField"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        'db.orders.find({"<field>": "<value>"})',
      );

      await user.click(screen.getByTestId("mongo-template-projectFields"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        'db.orders.find({"<field>": "<value>"}, {"<field>": 1, "created_at": 1})',
      );

      await user.click(screen.getByTestId("mongo-template-sortLatest"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        'db.orders.find({"<field>": "<value>"}).sort({"created_at": -1})',
      );
      expect(screen.getByTestId("mongo-max-rows-hint")).toBeVisible();

      await user.click(screen.getByTestId("mongo-template-countDocs"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        'db.orders.aggregate([{"$match": {"<field>": {"$eq": "<value>"}}}, {"$group": {"_id": null, "count": {"$sum": 1}}}, {"$limit": 1}])',
      );
    });

    it("toggles Document Tree View, expands/collapses documents, copies Document JSON, and respects copyAllowed", async () => {
      const user = userEvent.setup();
      const mongoResult = buildResult({
        executionId: 2001,
        engine: "mongodb",
        columns: [
          {
            name: "_id",
            databaseType: "bson",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "status",
            databaseType: "bson",
            nullable: true,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "payload",
            databaseType: "bson",
            nullable: true,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
        ],
        rows: [
          ["6760a1b2c3d4e5f607080901", "paid", '{"total":128,"currency":"USD"}'],
          ["6760a1b2c3d4e5f607080902", "pending", '{"total":64,"currency":"EUR"}'],
        ],
        rowCount: 2,
        cellTruncated: [
          [false, false, false],
          [false, false, false],
        ],
      });

      const { rerender } = render(
        wrapIntl(
          <MongoWorkbenchHelper
            statement="db.orders.find({})"
            onStatementChange={vi.fn()}
            result={mongoResult}
          />,
        ),
      );

      // Default is Table View
      expect(screen.queryByTestId("mongo-document-tree-view")).toBeNull();

      // Switch to Document Tree View
      await user.click(screen.getByTestId("mongo-view-tree-btn"));
      expect(screen.getByTestId("mongo-document-tree-view")).toBeVisible();
      expect(screen.getByTestId("mongo-doc-card-0")).toBeVisible();
      expect(screen.getByTestId("mongo-doc-card-1")).toBeVisible();
      expect(screen.getByText(/USD/)).toBeVisible();

      // Copy Document JSON button copies full parsed JSON object
      await user.click(screen.getByTestId("mongo-copy-doc-0"));
      expect(mockCopyToClipboard).toHaveBeenCalledWith(
        expect.stringContaining('"currency": "USD"'),
      );

      // Collapse All collapses document cards
      await user.click(screen.getByTestId("mongo-tree-collapse-all"));
      expect(
        screen.getByTestId("mongo-doc-toggle-0"),
      ).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByText(/USD/)).toBeNull();

      // Expand All restores document cards
      await user.click(screen.getByTestId("mongo-tree-expand-all"));
      expect(
        screen.getByTestId("mongo-doc-toggle-0"),
      ).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByText(/USD/)).toBeVisible();

      // If any column disallows copy, whole-document Copy button must be disabled
      rerender(
        wrapIntl(
          <MongoWorkbenchHelper
            statement="db.orders.find({})"
            onStatementChange={vi.fn()}
            viewMode="tree"
            result={{
              ...mongoResult,
              executionId: 2002,
              columns: mongoResult.columns.map((col, idx) =>
                idx === 2
                  ? { ...col, displayMode: "masked_no_copy", copyAllowed: false }
                  : col,
              ),
              rows: [
                ["6760a1b2c3d4e5f607080901", "paid", "[MASKED]"],
                ["6760a1b2c3d4e5f607080902", "pending", "[MASKED]"],
              ],
            }}
          />,
        ),
      );
      expect(screen.getByTestId("mongo-copy-doc-0")).toBeDisabled();
    });

    it("tags cellTruncated fields instead of null, shows truncation notices, disables copy on truncated rows, and expands deep l1.l2.l3 nodes after Collapse All", async () => {
      const user = userEvent.setup();
      const deepTruncatedResult = buildResult({
        executionId: 2010,
        engine: "mongodb",
        truncated: true,
        limitApplied: 50,
        columns: [
          {
            name: "_id",
            databaseType: "bson",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "payload",
            databaseType: "bson",
            nullable: true,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
        ],
        rows: [
          ["doc-truncated", null],
          ["doc-deep", '{"l1":{"l2":{"l3":"deep-leaf-value"}}}'],
        ],
        rowCount: 2,
        cellTruncated: [
          [false, true],
          [false, false],
        ],
      });

      render(
        wrapIntl(
          <MongoWorkbenchHelper
            statement="db.orders.find({})"
            onStatementChange={vi.fn()}
            viewMode="tree"
            result={deepTruncatedResult}
          />,
        ),
      );

      // Page and cell truncation banners both appear in Document Tree view
      expect(screen.getByTestId("mongo-tree-truncated-notice")).toBeVisible();
      expect(
        screen.getByTestId("mongo-tree-cell-truncated-notice"),
      ).toBeVisible();

      // Truncated field tagged [已截断], NOT rendered as ordinary null; copy disabled on row 0, enabled on row 1
      expect(screen.getByTestId("mongo-doc-truncated-0")).toBeVisible();
      expect(
        screen.getByTestId("json-tree-truncated-$.payload"),
      ).toHaveTextContent("[已截断]");
      expect(screen.getByTestId("mongo-copy-doc-0")).toBeDisabled();
      expect(screen.getByTestId("mongo-copy-doc-1")).toBeEnabled();

      // P2 #9: Expand All -> Collapse All -> Expand All MUST expand deep payload.l1.l2.l3!
      await user.click(screen.getByTestId("mongo-tree-expand-all"));
      expect(screen.getByText(/deep-leaf-value/)).toBeVisible();

      await user.click(screen.getByTestId("mongo-tree-collapse-all"));
      expect(screen.queryByText(/deep-leaf-value/)).toBeNull();

      await user.click(screen.getByTestId("mongo-tree-expand-all"));
      expect(screen.getByText(/deep-leaf-value/)).toBeVisible();
    });
  });

  describe("ClickHouse Query Profile & Partition Card", () => {
    it("renders execution profile pills (rows, elapsed, byte budget, truncation, page, generation) and inserts analytical SQL templates", async () => {
      expect(formatClickHouseBytes(512)).toBe("512 B");
      expect(formatClickHouseBytes(4096)).toBe("4.0 KB");
      expect(formatClickHouseDuration(142)).toBe("142 ms");
      expect(formatClickHouseDuration(1520)).toBe("1.52 s");

      const user = userEvent.setup();
      const onStatementChange = vi.fn();

      const chResult = buildResult({
        executionId: 3001,
        engine: "clickhouse",
        columns: [
          {
            name: "partition",
            databaseType: "String",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "total_rows",
            databaseType: "UInt64",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
        ],
        rows: [
          ["202612", 120000],
          ["202611", 98000],
        ],
        rowCount: 2,
        limitApplied: 200,
        durationMs: 185,
        truncated: true,
        cellTruncated: [
          [false, false],
          [false, false],
        ],
        pagination: {
          page: 2,
          pageSize: 50,
          hasPreviousPage: true,
          hasNextPage: true,
        },
      });

      render(
        wrapIntl(
          <ClickHouseWorkbenchHelper
            onStatementChange={onStatementChange}
            result={chResult}
            clickHouseGeneration="gen-20261217-abcdef"
          />,
          "en",
        ),
      );

      expect(screen.getByTestId("clickhouse-profile-card")).toBeVisible();
      expect(screen.getByTestId("clickhouse-profile-rows")).toHaveTextContent(
        "2 / 200 rows",
      );
      expect(screen.getByTestId("clickhouse-profile-elapsed")).toHaveTextContent(
        "185 ms",
      );
      expect(screen.getByTestId("clickhouse-profile-budget")).toHaveTextContent(
        /Est\. row payload .* \(64\.0 KB cap\)/,
      );
      expect(
        screen.getByTestId("clickhouse-profile-truncation"),
      ).toHaveAttribute("data-truncated", "true");
      expect(screen.getByTestId("clickhouse-profile-page")).toHaveTextContent(
        "Page 2 · 50/page",
      );
      expect(
        screen.getByTestId("clickhouse-profile-generation"),
      ).toHaveTextContent("Gen gen-202612");

      // Click parser-valid analytical templates over unqualified user tables
      await user.click(screen.getByTestId("clickhouse-template-topRows"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        "SELECT id, created_at\nFROM <table_name>\nORDER BY created_at DESC\nLIMIT 50",
      );

      await user.click(screen.getByTestId("clickhouse-template-groupCount"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        "SELECT status, count() AS total\nFROM <table_name>\nGROUP BY status\nORDER BY total DESC\nLIMIT 50",
      );

      await user.click(screen.getByTestId("clickhouse-template-hourlyBucket"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        "SELECT hour_bucket, count() AS events\nFROM <table_name>\nGROUP BY hour_bucket\nORDER BY hour_bucket DESC\nLIMIT 50",
      );
    });

    it("captures executedClickHouseGeneration per delivered execution so refreshing target generation never relabels retained results", async () => {
      let currentTargetGeneration = "gen-v1-alpha";
      const execute = vi.fn().mockResolvedValue(
        buildResult({
          executionId: 3100,
          engine: "clickhouse",
          columns: [
            {
              name: "id",
              databaseType: "UInt64",
              nullable: false,
              displayMode: "raw_copy_allowed",
              copyAllowed: true,
            },
          ],
          rows: [[1]],
          rowCount: 1,
          cellTruncated: [[false]],
        }),
      );
      const session = new WorksheetSession({
        initialTargetId: 9,
        engineFor: () => "clickhouse",
        generationFor: () => currentTargetGeneration,
        clickHousePagingFor: () => false,
        ports: { execute },
      });
      session.editStatement("SELECT id FROM events LIMIT 10");
      await session.run();
      expect(session.active.executedClickHouseGeneration).toBe("gen-v1-alpha");

      // Target metadata later refreshes to gen-v2-beta without re-running
      currentTargetGeneration = "gen-v2-beta";
      expect(session.active.executedClickHouseGeneration).toBe("gen-v1-alpha");
    });
  });

  describe("Lazy engine helper mounting & worksheet-level regressions in ReadyWorksheet", () => {
    function buildWorksheetElement(options: {
      engine: string;
      worksheetId?: string;
      targetId?: number;
      statement?: string;
      executedStatement?: string | null;
      result?: QueryExecuteResponse | null;
      clickHouseGeneration?: string;
    }) {
      const {
        engine,
        worksheetId = `ws-${engine}`,
        targetId = 7,
        statement = engine === "redis" ? "GET demo:key:1" : "SELECT 1",
        executedStatement = statement,
        result = null,
        clickHouseGeneration = engine === "clickhouse" ? "ch-gen-01" : undefined,
      } = options;
      return wrapIntl(
        <ReadyWorksheet
          worksheetId={worksheetId}
          statement={statement}
          executedStatement={executedStatement}
          onStatementChange={vi.fn()}
          parameters={[]}
          parameterValues={{}}
          onParameterValueChange={vi.fn()}
          templateMode={false}
          templateFieldErrors={{}}
          maxRows={100}
          onMaxRowsChange={vi.fn()}
          onMaxRowsDraftValidityChange={vi.fn()}
          runEnabled
          isExecuting={false}
          onRun={vi.fn()}
          onRunBatch={vi.fn().mockResolvedValue(true)}
          batch={null}
          onCancel={vi.fn()}
          onRefreshCancellation={vi.fn()}
          cancellation={{ phase: "idle" }}
          explainEnabled={false}
          explainState={{
            status: "idle",
            requestGeneration: 0,
            statementIdentity: null,
            targetId: null,
            response: null,
            errorCode: null,
          }}
          onExplain={vi.fn()}
          onCloseExplain={vi.fn()}
          formatError={null}
          engine={engine}
          clickHouseGeneration={clickHouseGeneration}
          themePreference="light"
          editorHeight={200}
          onEditorResizePointerDown={vi.fn()}
          onEditorResizeHandleRef={vi.fn()}
          onEditorResizeCommit={vi.fn()}
          result={result}
          error={null}
          errorScope={null}
          isSqlInsertTarget={engine !== "redis" && engine !== "mongodb"}
          schemaStore={new SchemaCatalog()}
          targetId={targetId}
          activeDatabase={null}
          completionDatabase={null}
          activeSchema={null}
          metadataError={false}
          onRetryMetadata={vi.fn()}
          previewProvenance={null}
          relatedRecords={{ status: "idle", generation: 0 }}
          onRelatedRecordsNavigate={vi.fn()}
          onCloseRelatedRecords={vi.fn()}
          currentPage={1}
          resultPagination={null}
          pageSize={50}
          onNextPage={vi.fn()}
          onPreviousPage={vi.fn()}
          onPageSizeChange={vi.fn()}
          exportEnabled={false}
        />,
      );
    }

    function renderWorksheet(engine: string, result: QueryExecuteResponse | null = null) {
      return render(buildWorksheetElement({ engine, result }));
    }

    it("mounts only the active engine helper lazily and omits helpers on MySQL", async () => {
      const { unmount: unmountRedis } = renderWorksheet("redis", buildResult());
      expect(await screen.findByTestId("redis-command-helper")).toBeVisible();
      expect(screen.getByTestId("redis-key-metadata-strip")).toBeVisible();
      expect(screen.queryByTestId("mongo-filter-helper")).toBeNull();
      expect(screen.queryByTestId("clickhouse-template-helper")).toBeNull();
      unmountRedis();

      const { unmount: unmountMongo } = renderWorksheet(
        "mongodb",
        buildResult({ engine: "mongodb" }),
      );
      expect(await screen.findByTestId("mongo-filter-helper")).toBeVisible();
      expect(screen.getByTestId("mongo-result-toolbar")).toBeVisible();
      expect(screen.queryByTestId("redis-command-helper")).toBeNull();
      unmountMongo();

      const { unmount: unmountCh } = renderWorksheet(
        "clickhouse",
        buildResult({ engine: "clickhouse" }),
      );
      expect(
        await screen.findByTestId("clickhouse-template-helper"),
      ).toBeVisible();
      expect(screen.getByTestId("clickhouse-profile-card")).toBeVisible();
      unmountCh();

      renderWorksheet("mysql", buildResult({ engine: "mysql" }));
      await waitFor(() => {
        expect(screen.queryByTestId("redis-command-helper")).toBeNull();
        expect(screen.queryByTestId("mongo-filter-helper")).toBeNull();
        expect(screen.queryByTestId("clickhouse-template-helper")).toBeNull();
      });
    });

    it("attributes Redis metadata to executedStatement, retains TTL snapshot across loading unmount, isolates worksheets, and falls back to table grid for SLOWLOG + target switch", async () => {
      const user = userEvent.setup();
      const ttlResult = buildResult({
        executionId: 4001,
        columns: [
          {
            name: "ttl_seconds",
            databaseType: "integer",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
        ],
        rows: [[750]],
      });
      const getFirstResult = buildResult({
        executionId: 4002,
        rows: [['{"orderId":101}']],
      });
      const slowlogResult = buildResult({
        executionId: 4003,
        columns: [
          {
            name: "id",
            databaseType: "integer",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "timestamp_utc",
            databaseType: "string",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "duration_us",
            databaseType: "integer",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
          {
            name: "command_name",
            databaseType: "string",
            nullable: false,
            displayMode: "raw_copy_allowed",
            copyAllowed: true,
          },
        ],
        rows: [[11, "2026-12-17T08:00:00Z", 4200, "HGETALL"]],
        rowCount: 1,
        cellTruncated: [[false, false, false, false]],
      });

      // 1. Run `TTL first` on ws-1 / target 7
      const { rerender } = render(
        buildWorksheetElement({
          engine: "redis",
          worksheetId: "ws-1",
          targetId: 7,
          statement: "TTL first",
          executedStatement: "TTL first",
          result: ttlResult,
        }),
      );

      expect(await screen.findByTestId("redis-meta-key")).toHaveTextContent("first");
      expect(screen.getByTestId("redis-meta-ttl")).toHaveTextContent("12m 30s");

      // 2. Edit draft to `TTL second` without running: strip MUST stay attributed to `first`!
      rerender(
        buildWorksheetElement({
          engine: "redis",
          worksheetId: "ws-1",
          targetId: 7,
          statement: "TTL second",
          executedStatement: "TTL first",
          result: ttlResult,
        }),
      );
      expect(screen.getByTestId("redis-preserved-key-hint")).toHaveTextContent(
        "second",
      );
      expect(screen.getByTestId("redis-meta-key")).toHaveTextContent("first");
      expect(screen.getByTestId("redis-meta-ttl")).toHaveTextContent("12m 30s");

      // 3. Loading transition clears `result` (unmounting result helper), then `GET first` delivers:
      //    remembered TTL snapshot for `first` survives inside ws-1!
      rerender(
        buildWorksheetElement({
          engine: "redis",
          worksheetId: "ws-1",
          targetId: 7,
          statement: "GET first",
          executedStatement: "TTL first",
          result: null,
        }),
      );
      rerender(
        buildWorksheetElement({
          engine: "redis",
          worksheetId: "ws-1",
          targetId: 7,
          statement: "GET first",
          executedStatement: "GET first",
          result: getFirstResult,
        }),
      );
      expect(await screen.findByTestId("redis-meta-key")).toHaveTextContent("first");
      expect(screen.getByTestId("redis-meta-type")).toHaveAttribute(
        "data-redis-type",
        "string",
      );
      expect(screen.getByTestId("redis-meta-ttl")).toHaveTextContent("12m 30s");

      // 4. Switch to structured view on GET first, then run SLOWLOG GET 1:
      //    table grid MUST render SLOWLOG rows instead of hiding everything!
      await user.click(screen.getByTestId("redis-structured-toggle"));
      expect(screen.getByTestId("redis-structured-viewer")).toBeVisible();

      rerender(
        buildWorksheetElement({
          engine: "redis",
          worksheetId: "ws-1",
          targetId: 7,
          statement: "SLOWLOG GET 1",
          executedStatement: "SLOWLOG GET 1",
          result: slowlogResult,
        }),
      );
      expect(screen.queryByTestId("redis-structured-viewer")).toBeNull();
      expect(screen.getByText("4200")).toBeVisible();
      expect(screen.getAllByText("HGETALL").length).toBeGreaterThanOrEqual(2);

      // 5. Same-engine retarget (targetId 7 -> 8) resets structured view mode AND isolates metadata
      rerender(
        buildWorksheetElement({
          engine: "redis",
          worksheetId: "ws-1",
          targetId: 8,
          statement: "GET first",
          executedStatement: "GET first",
          result: buildResult({ executionId: 4004, targetResourceId: 8 }),
        }),
      );
      expect(screen.queryByTestId("redis-structured-viewer")).toBeNull();
      expect(screen.queryByTestId("redis-meta-ttl")).toBeNull();

      // 6. Switching to ws-2 on target 7 NEVER leaks ws-1's observed TTL for `first`
      rerender(
        buildWorksheetElement({
          engine: "redis",
          worksheetId: "ws-2",
          targetId: 7,
          statement: "GET first",
          executedStatement: "GET first",
          result: buildResult({ executionId: 4005, targetResourceId: 7 }),
        }),
      );
      expect(screen.queryByTestId("redis-meta-ttl")).toBeNull();
    });

    it("normalizes responses once and fails closed on malformed envelopes before mounting alternate views", async () => {
      const malformedResult = buildResult({
        executionId: 5001,
        engine: "mongodb",
        columns: [
          {
            name: "secret",
            databaseType: "bson",
            nullable: true,
            displayMode: "masked_no_copy",
            copyAllowed: false,
          },
        ],
        // Non-masked leak violates normalizeExecuteResponse contract!
        rows: [["leaked-plaintext"]],
        rowCount: 1,
        cellTruncated: [[false]],
      });

      render(
        buildWorksheetElement({
          engine: "mongodb",
          statement: "db.orders.find({})",
          result: malformedResult,
        }),
      );

      expect(screen.getByTestId("result-envelope-error")).toBeVisible();
      expect(screen.queryByText("leaked-plaintext")).toBeNull();
      expect(screen.queryByTestId("mongo-result-helper")).toBeNull();
    });
  });
});
