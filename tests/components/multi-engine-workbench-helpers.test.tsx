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
  RedisWorkbenchHelper,
} from "@/components/query/redis-workbench-helper";
import { SchemaCatalog } from "@/lib/schema-catalog";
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
                ["region", "ap-east"],
                ["email", "a***@example.com"],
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
      expect(screen.getByText("ap-east")).toBeVisible();
      expect(screen.queryByRole("button", { name: "复制值" })).toBeNull();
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
        'db.orders.find({"<field>": "<value>"}).limit(20)',
      );

      await user.click(screen.getByTestId("mongo-template-projectFields"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        'db.orders.find({"<field>": "<value>"}, {"<field>": 1, "created_at": 1}).limit(20)',
      );

      await user.click(screen.getByTestId("mongo-template-sortLatest"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        'db.orders.find({"<field>": "<value>"}).sort({"created_at": -1}).limit(20)',
      );

      await user.click(screen.getByTestId("mongo-template-countDocs"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        expect.stringContaining('db.orders.aggregate(['),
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
                idx === 2 ? { ...col, copyAllowed: false } : col,
              ),
            }}
          />,
        ),
      );
      expect(screen.getByTestId("mongo-copy-doc-0")).toBeDisabled();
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
        "/ 64.0 KB budget",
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

      // Click analytical templates
      await user.click(screen.getByTestId("clickhouse-template-topPartitions"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        expect.stringContaining("FROM system.parts"),
      );

      await user.click(screen.getByTestId("clickhouse-template-hourlyTrend"));
      expect(onStatementChange).toHaveBeenLastCalledWith(
        expect.stringContaining("toStartOfHour(<time_col>)"),
      );

      await user.click(
        screen.getByTestId("clickhouse-template-systemTablesCheck"),
      );
      expect(onStatementChange).toHaveBeenLastCalledWith(
        expect.stringContaining("FROM system.tables"),
      );
    });
  });

  describe("Lazy engine helper mounting in ReadyWorksheet", () => {
    function renderWorksheet(engine: string, result: QueryExecuteResponse | null = null) {
      return render(
        wrapIntl(
          <ReadyWorksheet
            worksheetId={`ws-${engine}`}
            statement={engine === "redis" ? "GET demo:key:1" : "SELECT 1"}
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
            clickHouseGeneration={engine === "clickhouse" ? "ch-gen-01" : undefined}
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
            targetId={7}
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
        ),
      );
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
  });
});
