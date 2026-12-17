import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  routerPushMock,
  routerReplaceMock,
  copyToClipboardMock,
  listScheduledJobsMock,
  createScheduledJobMock,
  getDBHealthDigestPreviewMock,
  listGovernanceWebhooksMock,
  createGovernanceWebhookMock,
  discoverSensitiveDisclosureColumnsMock,
  applyDisclosureDiscoveryTighteningMock,
  getQueryTargetsMock,
  listFavoriteTablesMock,
  listCatalogNotesMock,
  searchDataDictionaryMock,
  getDatabaseERGraphMock,
} = vi.hoisted(() => ({
  routerPushMock: vi.fn(),
  routerReplaceMock: vi.fn(),
  copyToClipboardMock: vi.fn(),
  listScheduledJobsMock: vi.fn(),
  createScheduledJobMock: vi.fn(),
  getDBHealthDigestPreviewMock: vi.fn(),
  listGovernanceWebhooksMock: vi.fn(),
  createGovernanceWebhookMock: vi.fn(),
  discoverSensitiveDisclosureColumnsMock: vi.fn(),
  applyDisclosureDiscoveryTighteningMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  listFavoriteTablesMock: vi.fn(),
  listCatalogNotesMock: vi.fn(),
  searchDataDictionaryMock: vi.fn(),
  getDatabaseERGraphMock: vi.fn(),
}));

let currentSearchParams = new URLSearchParams();

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPushMock, replace: routerReplaceMock }),
  useSearchParams: () => currentSearchParams,
}));

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: copyToClipboardMock,
}));

vi.mock("@/services/schedules", async () => {
  const actual = await vi.importActual("@/services/schedules");
  return {
    ...actual,
    listScheduledJobs: listScheduledJobsMock,
    createScheduledJob: createScheduledJobMock,
    getDBHealthDigestPreview: getDBHealthDigestPreviewMock,
  };
});

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    {
      id: 1,
      name: "Production",
      slug: "prod",
      tier: "production",
      description: "",
      createdAt: "",
    },
  ]),
  listOwners: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn().mockResolvedValue({ items: [] }),
}));

vi.mock("@/services/runbooks", () => ({
  listRunbooks: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: {
      page: 1,
      pageSize: 100,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
}));

vi.mock("@/services/webhooks", async () => {
  const actual = await vi.importActual("@/services/webhooks");
  return {
    ...actual,
    listGovernanceWebhooks: listGovernanceWebhooksMock,
    createGovernanceWebhook: createGovernanceWebhookMock,
  };
});

vi.mock("@/services/v110-schema-diff", async () => {
  const actual = await vi.importActual("@/services/v110-schema-diff");
  return {
    ...actual,
    discoverSensitiveDisclosureColumns: discoverSensitiveDisclosureColumnsMock,
    applyDisclosureDiscoveryTightening: applyDisclosureDiscoveryTighteningMock,
  };
});

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: getQueryTargetsMock,
}));

vi.mock("@/services/data-dictionary", () => ({
  listFavoriteTables: listFavoriteTablesMock,
  listCatalogNotes: listCatalogNotesMock,
  searchDataDictionary: searchDataDictionaryMock,
  addFavoriteTable: vi.fn(),
  removeFavoriteTable: vi.fn(),
  upsertCatalogNote: vi.fn(),
  deleteCatalogNote: vi.fn(),
  getDatabaseERGraph: getDatabaseERGraphMock,
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", theme: "light", setTheme: vi.fn() }),
}));

vi.mock("@xyflow/react", () => ({
  ReactFlow: ({ nodes }: { nodes?: Array<{ id: string }> }) => (
    <div data-testid="react-flow-mock">
      {(nodes ?? []).map((n) => (
        <span key={n.id} data-testid={`er-node-${n.id}`}>
          {n.id}
        </span>
      ))}
    </div>
  ),
  Background: () => null,
  Controls: () => null,
  MiniMap: () => null,
  Handle: () => null,
  MarkerType: { ArrowClosed: "arrowclosed" },
  Position: { Left: "left", Right: "right" },
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: vi.fn().mockResolvedValue({ items: [] }),
  getSchemaSchemas: vi.fn().mockResolvedValue({ items: [] }),
}));

import { DataDictionaryConsole } from "@/components/databases/dictionary/data-dictionary-console";
import { DBHealthDigestPreviewDialog } from "@/components/ops/schedules/db-health-digest-preview-dialog";
import { ScheduleFormDialog } from "@/components/ops/schedules/schedule-form-dialog";
import { SchedulesPage } from "@/components/ops/schedules/schedules-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { DisclosureDiscoveryPanel } from "@/components/settings/query-disclosure/disclosure-discovery-panel";
import { GovernanceWebhooksPage } from "@/components/settings/webhooks-page";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import { FALLBACK_RELEASE_TAG } from "@/services/agent-bridge";
import type { QueryTarget } from "@/types/query-target";
import type { DBHealthDigestSummary } from "@/types/schedules";
import {
  GOVERNANCE_WEBHOOK_EVENTS,
  IM_INTERACTIVE_APPROVAL_WEBHOOK_EVENTS,
} from "@/types/webhook";

function makeTarget(id = 12, name = "prod-mysql-1", db = "orders_db"): QueryTarget {
  return {
    resourceId: id,
    displayName: name,
    readiness: "ready",
    readinessSummary: "ready",
    capability: {
      queryKind: "sql",
      supportsMultiDatabase: true,
      supportsSchemaSelector: false,
      supportsExplain: true,
      supportsExport: true,
    },
    connectionContext: {
      engine: "mysql",
      environment: "production",
      environmentTier: "production",
      host: "10.0.0.12",
      port: 3306,
      database: db,
    },
    connections: [
      {
        id: 1,
        database: db,
        defaultSchema: "",
        enabled: true,
      },
    ],
  } as unknown as QueryTarget;
}

function makePgTarget(
  id: number,
  name: string,
  connections: Array<{
    id: number;
    database: string;
    defaultSchema: string;
    enabled: boolean;
  }>,
): QueryTarget {
  return {
    resourceId: id,
    displayName: name,
    readiness: "ready",
    readinessSummary: "ready",
    capability: {
      queryKind: "sql",
      supportsMultiDatabase: true,
      supportsSchemaSelector: true,
      supportsExplain: true,
      supportsExport: true,
    },
    connectionContext: {
      engine: "postgresql",
      environment: "production",
      environmentTier: "production",
      host: "10.0.0.50",
      port: 5432,
      database: connections.find((c) => c.enabled)?.database ?? "",
    },
    connections,
  } as unknown as QueryTarget;
}

function renderWithApp(
  ui: React.ReactNode,
  opts: { locale?: "en" | "zh-CN"; role?: "admin" | "editor" | "viewer" } = {},
) {
  const locale = opts.locale ?? "en";
  const role = opts.role ?? "admin";
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider
        locale={locale}
        messages={locale === "en" ? enMessages : zhMessages}
      >
        <OperatorSessionProvider
          initialIdentity={{
            email: `${role}@example.com`,
            displayName: role.toUpperCase(),
            role,
          }}
        >
          {ui}
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

const SAMPLE_DIGEST: DBHealthDigestSummary = {
  generatedAt: "2026-12-17T09:00:00Z",
  lookbackHours: 24,
  fleetHealth: {
    totalTargets: 12,
    healthyCount: 9,
    warningCount: 2,
    criticalCount: 1,
    unreachableCount: 0,
    noSnapshotCount: 0,
  },
  topDegradedTargets: [
    {
      resourceId: 101,
      displayName: "prod-orders-mysql",
      engine: "mysql",
      environmentName: "Production",
      status: "critical",
      replicationLagMs: 18500,
      maxLockWaitMs: 4200,
      deadlockDelta: 2,
      capturedAt: "2026-12-17T08:55:00Z",
    },
    {
      resourceId: 102,
      displayName: "analytics-pg-1",
      engine: "postgresql",
      environmentName: "Staging",
      status: "warning",
      pgXidFreezeRatioPct: 68.4,
      capturedAt: "2026-12-17T08:55:00Z",
    },
  ],
  topSlowQueries: [
    {
      resourceId: 101,
      displayName: "prod-orders-mysql",
      engine: "mysql",
      schemaName: "orders_db",
      digest: "abc123",
      digestPreview: "SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC",
      countStar: 420,
      totalLatencyMs: 609000,
      avgLatencyMs: 1450,
      maxLatencyMs: 3200,
      fullScanCount: 12,
      capturedAt: "2026-12-17T08:55:00Z",
    },
  ],
  pendingApprovals: {
    pendingChanges: 3,
    pendingDataExports: 2,
    pendingQueryAccessRequests: 4,
    pendingDisclosureReveals: 1,
    totalPending: 10,
  },
  openIncidentsCount: 2,
  markdownPreview: "# Daily DB Health Digest\n- Healthy: 9 / 12\n- Critical: 1",
};

describe("v1.18.0 Release — Daily DB Health Digest, IM Approval Webhooks, and PII Auto-Discovery Closed Loop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = new URLSearchParams();
    copyToClipboardMock.mockResolvedValue(true);
    listScheduledJobsMock.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    listFavoriteTablesMock.mockResolvedValue({ items: [] });
    listCatalogNotesMock.mockResolvedValue({ items: [] });
    searchDataDictionaryMock.mockResolvedValue({
      items: [],
      truncated: false,
      checkedTargets: 1,
      targetLimit: 20,
      skippedTargets: [],
    });
    getDatabaseERGraphMock.mockResolvedValue({
      targetId: 12,
      database: "orders_db",
      schema: "",
      engine: "mysql",
      truncated: false,
      totalTables: 1,
      nodes: [
        {
          table: "orders",
          columns: [],
          isFavorite: true,
        },
      ],
      edges: [],
    });
    getQueryTargetsMock.mockResolvedValue({
      items: [makeTarget(12, "prod-mysql-1", "orders_db")],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  });

  it("pins agent-bridge FALLBACK_RELEASE_TAG to a valid release tag", () => {
    expect(FALLBACK_RELEASE_TAG).toMatch(/^v\d+\.\d+\.\d+$/);
  });

  describe("1. Scheduled Daily DB Health Digest (db_health_digest) & Preview Dialog", () => {
    it("allows creating a db_health_digest scheduled job with lookbackHours & topLimit config", async () => {
      const user = userEvent.setup();
      createScheduledJobMock.mockResolvedValueOnce({
        id: 88,
        name: "Daily DB Digest 09:00",
        description: "Morning fleet health summary",
        jobKind: "db_health_digest",
        cronExpr: "0 9 * * *",
        timezone: "Asia/Shanghai",
        enabled: true,
        isGlobal: true,
        scopeEnvironmentId: null,
        scopeOwnerId: null,
        owningTeamId: null,
        configJson: { lookbackHours: 48, topLimit: 8 },
        status: "idle",
        nextRunAt: "2026-12-18T01:00:00Z",
        lastRunId: null,
        lastRunAt: null,
        lastRunStatus: null,
        lastRunDurationMs: null,
        lastError: null,
        version: 1,
        createdByUserId: 1,
        updatedByUserId: null,
        createdAt: "2026-12-17T08:00:00Z",
        updatedAt: "2026-12-17T08:00:00Z",
      });

      const onSaved = vi.fn();
      renderWithApp(
        <ScheduleFormDialog
          open
          onOpenChange={vi.fn()}
          editing={null}
          isAdmin
          environments={[
            {
              id: 1,
              name: "Production",
              slug: "prod",
              tier: "production",
              description: "",
              createdAt: "",
            },
          ]}
          teams={[]}
          owners={[]}
          onSaved={onSaved}
        />,
      );

      await user.type(
        screen.getByTestId("schedule-name-input"),
        "Daily DB Digest 09:00",
      );
      await user.selectOptions(
        screen.getByTestId("schedule-kind-select"),
        "db_health_digest",
      );
      expect(
        screen.getByTestId("schedule-db-health-digest-note"),
      ).toBeInTheDocument();

      await user.click(screen.getByTestId("schedule-cron-preset-daily9"));
      await user.selectOptions(
        screen.getByTestId("schedule-timezone-select"),
        "Asia/Shanghai",
      );

      const lookbackInput = screen.getByTestId(
        "schedule-digest-lookback-hours-input",
      );
      const topLimitInput = screen.getByTestId(
        "schedule-digest-top-limit-input",
      );
      await user.clear(lookbackInput);
      await user.type(lookbackInput, "48");
      await user.clear(topLimitInput);
      await user.type(topLimitInput, "8");
      await user.click(screen.getByTestId("schedule-is-global-checkbox"));
      await user.click(screen.getByTestId("schedule-form-submit"));

      await waitFor(() => {
        expect(createScheduledJobMock).toHaveBeenCalledWith(
          expect.objectContaining({
            name: "Daily DB Digest 09:00",
            jobKind: "db_health_digest",
            cronExpr: "0 9 * * *",
            timezone: "Asia/Shanghai",
            isGlobal: true,
            configJson: { lookbackHours: 48, topLimit: 8 },
          }),
        );
      });
      expect(onSaved).toHaveBeenCalledTimes(1);
    });

    it("lazy-mounts DBHealthDigestPreviewDialog from SchedulesPage and renders KPIs, degraded targets, pending approvals, slow queries, and Copy Markdown", async () => {
      const user = userEvent.setup();
      getDBHealthDigestPreviewMock.mockResolvedValue(SAMPLE_DIGEST);

      renderWithApp(<SchedulesPage />, { locale: "zh-CN", role: "viewer" });

      const previewBtn = await screen.findByTestId(
        "schedules-digest-preview-button",
      );
      expect(previewBtn).toHaveTextContent("预览巡检日报");
      expect(getDBHealthDigestPreviewMock).not.toHaveBeenCalled();

      await user.click(previewBtn);

      await waitFor(() => {
        expect(screen.getByTestId("db-health-digest-content")).toBeInTheDocument();
      });
      expect(screen.getByTestId("digest-kpi-total")).toHaveTextContent("12");
      expect(screen.getByTestId("digest-kpi-healthy")).toHaveTextContent("9");
      expect(screen.getByTestId("digest-kpi-warning")).toHaveTextContent("2");
      expect(screen.getByTestId("digest-kpi-critical")).toHaveTextContent("1");
      expect(screen.getByTestId("digest-kpi-open-incidents")).toHaveTextContent("2");

      expect(screen.getByTestId("digest-pending-changes")).toHaveTextContent("3");
      expect(screen.getByTestId("digest-pending-exports")).toHaveTextContent("2");
      expect(screen.getByTestId("digest-pending-query-access")).toHaveTextContent("4");
      expect(screen.getByTestId("digest-pending-reveals")).toHaveTextContent("1");

      const degraded101 = screen.getByTestId("digest-degraded-target-101");
      expect(degraded101).toHaveTextContent("prod-orders-mysql");
      expect(degraded101).toHaveTextContent("18.5s");
      expect(degraded101).toHaveTextContent("4.20 s");

      const degraded102 = screen.getByTestId("digest-degraded-target-102");
      expect(degraded102).toHaveTextContent("analytics-pg-1");
      expect(degraded102).toHaveTextContent("68.4%");

      expect(screen.getByTestId("db-health-digest-slow-queries")).toHaveTextContent(
        "SELECT * FROM orders WHERE customer_id = ?",
      );
      expect(screen.getByTestId("db-health-digest-markdown")).toHaveTextContent(
        "# Daily DB Health Digest",
      );

      // Copy Markdown
      await user.click(screen.getByTestId("db-health-digest-copy"));
      expect(copyToClipboardMock).toHaveBeenCalledWith(
        SAMPLE_DIGEST.markdownPreview,
      );
      expect(screen.getByTestId("db-health-digest-copy")).toHaveTextContent(
        "已复制 Markdown",
      );
    });

    it("handles API error, retry, and AbortSignal cancellation cleanly in DBHealthDigestPreviewDialog", async () => {
      const user = userEvent.setup();
      let observedSignal: AbortSignal | undefined;

      getDBHealthDigestPreviewMock
        .mockImplementationOnce(
          (opts?: { signal?: AbortSignal }) => {
            observedSignal = opts?.signal;
            return new Promise<DBHealthDigestSummary>((_resolve, reject) => {
              opts?.signal?.addEventListener("abort", () => {
                reject(new DOMException("aborted", "AbortError"));
              });
            });
          },
        )
        .mockRejectedValueOnce(
          new ApiError(503, "backend unavailable", undefined, "service_unavailable"),
        )
        .mockResolvedValueOnce(SAMPLE_DIGEST);

      const { rerender } = renderWithApp(
        <DBHealthDigestPreviewDialog open onOpenChange={vi.fn()} />,
      );

      await waitFor(() => expect(getDBHealthDigestPreviewMock).toHaveBeenCalledTimes(1));
      expect(observedSignal?.aborted).toBe(false);

      // Closing aborts the in-flight request without surfacing an error
      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <DBHealthDigestPreviewDialog open={false} onOpenChange={vi.fn()} />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(observedSignal?.aborted).toBe(true);

      // Re-opening hits error, then clicking retry recovers cleanly
      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <DBHealthDigestPreviewDialog open onOpenChange={vi.fn()} />
          </IntlProvider>
        </QueryClientProvider>,
      );

      expect(await screen.findByTestId("db-health-digest-error")).toBeInTheDocument();
      await user.click(screen.getByTestId("db-health-digest-retry"));

      expect(
        await screen.findByTestId("db-health-digest-content"),
      ).toBeInTheDocument();
      expect(screen.getByTestId("digest-kpi-total")).toHaveTextContent("12");
    });
  });

  describe("2. IM Interactive Approval & Digest Webhook Event Pickers", () => {
    it("displays data_export.submitted, query_access_request.submitted, and db.health_digest with clear descriptions and one-click toggles", async () => {
      const user = userEvent.setup();
      listGovernanceWebhooksMock.mockResolvedValue({
        items: [],
        supportedEvents: [
          "query_access_request.submitted",
          "data_export.submitted",
          "change.submitted",
          "db.health_digest",
        ],
        supportedPayloadFormats: [
          "controlhub",
          "slack",
          "feishu",
          "dingtalk",
          "wecom",
        ],
      });
      createGovernanceWebhookMock.mockResolvedValueOnce({
        id: 22,
        name: "Feishu Governance Bot",
        url: "https://open.feishu.cn/open-apis/bot/v2/hook/***REDACTED***",
        hasSigningSecret: true,
        eventTypes: [
          "query_access_request.submitted",
          "data_export.submitted",
          "change.submitted",
          "db.health_digest",
        ],
        payloadFormat: "feishu",
        isActive: true,
        createdByUserId: 1,
        createdAt: "2026-12-17T09:00:00Z",
        updatedAt: "2026-12-17T09:00:00Z",
        lastDeliveryAt: null,
        lastDeliveryStatus: null,
        lastDeliveryCode: null,
      });

      renderWithApp(<GovernanceWebhooksPage />, { locale: "zh-CN", role: "admin" });

      await user.click(await screen.findByRole("button", { name: "新增 Webhook" }));
      const dialog = await screen.findByRole("dialog");

      // Descriptions for interactive approval & daily digest cards are visible
      const exportOption = within(dialog).getByTestId(
        "webhook-event-option-data_export.submitted",
      );
      expect(exportOption).toHaveTextContent("数据导出审批提交");
      expect(exportOption).toHaveTextContent("非生产环境数据导出交互式审批/驳回卡片");

      const queryAccessOption = within(dialog).getByTestId(
        "webhook-event-option-query_access_request.submitted",
      );
      expect(queryAccessOption).toHaveTextContent("disclosure_reveal");
      expect(queryAccessOption).toHaveTextContent("export_exception");

      const digestOption = within(dialog).getByTestId(
        "webhook-event-option-db.health_digest",
      );
      expect(digestOption).toHaveTextContent("数据库健康巡检日报");

      // Fill required fields and enable all IM approvals + digest in one click each
      await user.type(within(dialog).getByLabelText("名称"), "Feishu Governance Bot");
      await user.type(
        within(dialog).getByLabelText("目标 URL"),
        "https://open.feishu.cn/open-apis/bot/v2/hook/abc123456",
      );
      await user.type(
        within(dialog).getByLabelText("签名密钥（HMAC-SHA256）"),
        "whsec_feishu_v118_0123456789",
      );
      await user.selectOptions(
        within(dialog).getByLabelText("载荷格式"),
        "feishu",
      );

      await user.click(within(dialog).getByTestId("webhook-quick-im-approvals"));
      await user.click(within(dialog).getByTestId("webhook-quick-db-digest"));

      expect(
        within(dialog).getByTestId("webhook-event-checkbox-data_export.submitted"),
      ).toBeChecked();
      expect(
        within(dialog).getByTestId("webhook-event-checkbox-db.health_digest"),
      ).toBeChecked();

      await user.click(within(dialog).getByRole("button", { name: "保存 Webhook" }));

      await waitFor(() => {
        expect(createGovernanceWebhookMock).toHaveBeenCalledWith(
          expect.objectContaining({
            name: "Feishu Governance Bot",
            payloadFormat: "feishu",
            eventTypes: expect.arrayContaining([
              "query_access_request.submitted",
              "data_export.submitted",
              "change.submitted",
              "db.health_digest",
            ]),
          }),
        );
      });
    });
  });

  describe("3. PII Auto-Discovery Closed Loop (Business Note Badge + Batch Masking Unconfigured & Exposed)", () => {
    it("displays business-note badge, allows selecting both exposed_raw and unconfigured_blocked columns, and recovers cleanly from 409 stale snapshot", async () => {
      const user = userEvent.setup();
      const sha1 = "a".repeat(64);
      const sha2 = "b".repeat(64);
      const onTightened = vi.fn();

      discoverSensitiveDisclosureColumnsMock
        .mockResolvedValueOnce({
          ruleVersion: "v1.18",
          targetResourceId: 12,
          engine: "mysql",
          databaseName: "orders_db",
          truncated: false,
          scanSha256: sha1,
          summary: {
            scannedTables: 4,
            scannedColumns: 32,
            sensitiveColumns: 2,
            exposedRawCount: 1,
            unconfiguredBlockedCount: 1,
            alreadyMaskedCount: 0,
            actionableExposedRawCount: 1,
            businessNoteMatchedCount: 1,
          },
          items: [
            {
              objectName: "customers",
              columnName: "mobile",
              dataType: "varchar(32)",
              ruleId: "pii.phone",
              category: "pii",
              confidence: "high",
              reason: "column name matches phone",
              matchSource: "column_name",
              policyState: "exposed_raw",
              currentPolicyId: 501,
              currentMode: "raw_copy_allowed",
              actionable: true,
              allowedActions: ["tighten_to_masked", "delete_policy"],
              recommendedAction: "tighten_to_masked",
            },
            {
              objectName: "customers",
              columnName: "ext_1",
              dataType: "varchar(64)",
              ruleId: "pii.id_card",
              category: "pii",
              confidence: "high",
              reason: "matched team business note",
              matchSource: "business_note",
              businessNote: "客户身份证号（实名校验字段）",
              tags: ["PII", "合规"],
              policyState: "unconfigured_blocked",
              currentPolicyId: null,
              currentMode: "blocked",
              actionable: true,
              allowedActions: ["mask"],
              recommendedAction: "mask",
            },
          ],
        })
        .mockResolvedValueOnce({
          ruleVersion: "v1.18",
          targetResourceId: 12,
          engine: "mysql",
          databaseName: "orders_db",
          truncated: false,
          scanSha256: sha2,
          summary: {
            scannedTables: 4,
            scannedColumns: 32,
            sensitiveColumns: 2,
            exposedRawCount: 1,
            unconfiguredBlockedCount: 1,
            alreadyMaskedCount: 0,
            actionableExposedRawCount: 1,
            businessNoteMatchedCount: 1,
          },
          items: [
            {
              objectName: "customers",
              columnName: "mobile",
              dataType: "varchar(32)",
              ruleId: "pii.phone",
              category: "pii",
              confidence: "high",
              reason: "column name matches phone",
              matchSource: "column_name",
              policyState: "exposed_raw",
              currentPolicyId: 501,
              currentMode: "raw_copy_allowed",
              actionable: true,
              allowedActions: ["tighten_to_masked", "delete_policy"],
              recommendedAction: "tighten_to_masked",
            },
            {
              objectName: "customers",
              columnName: "ext_1",
              dataType: "varchar(64)",
              ruleId: "pii.id_card",
              category: "pii",
              confidence: "high",
              reason: "matched team business note",
              matchSource: "business_note",
              businessNote: "客户身份证号（实名校验字段）",
              tags: ["PII", "合规"],
              policyState: "unconfigured_blocked",
              currentPolicyId: null,
              currentMode: "blocked",
              actionable: true,
              allowedActions: ["mask"],
              recommendedAction: "mask",
            },
          ],
        })
        .mockResolvedValueOnce({
          ruleVersion: "v1.18",
          targetResourceId: 12,
          engine: "mysql",
          databaseName: "orders_db",
          truncated: false,
          scanSha256: "c".repeat(64),
          summary: {
            scannedTables: 4,
            scannedColumns: 32,
            sensitiveColumns: 2,
            exposedRawCount: 0,
            unconfiguredBlockedCount: 0,
            alreadyMaskedCount: 2,
            actionableExposedRawCount: 0,
            businessNoteMatchedCount: 1,
          },
          items: [],
        });

      applyDisclosureDiscoveryTighteningMock
        .mockRejectedValueOnce(
          new ApiError(409, "stale snapshot", undefined, "disclosure_discovery_stale"),
        )
        .mockResolvedValueOnce({
          updatedToMaskedCount: 1,
          createdMaskedCount: 1,
          deletedPolicyCount: 0,
          totalTightenedCount: 2,
        });

      renderWithApp(
        <DisclosureDiscoveryPanel
          target={makeTarget(12, "prod-mysql-1", "orders_db")}
          onTightened={onTightened}
        />,
        { locale: "zh-CN" },
      );

      await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
      await screen.findByTestId("disclosure-discovery-results");

      // Business-note badge & note preview shown for cryptic column ext_1
      expect(
        screen.getByTestId("discovery-business-note-badge-customers-ext_1"),
      ).toHaveTextContent("来自业务备注");
      expect(
        screen.getByTestId("discovery-business-note-text-customers-ext_1"),
      ).toHaveTextContent("客户身份证号");
      expect(
        screen.getByTestId("discovery-row-customers-ext_1"),
      ).toHaveTextContent("#PII");

      // Distinct visual action indicator for unconfigured_blocked vs exposed_raw
      expect(
        screen.getByTestId("discovery-action-customers-ext_1"),
      ).toHaveTextContent("新建脱敏策略 (masked_no_copy)");
      expect(
        screen.getByTestId("discovery-check-customers-mobile"),
      ).toBeChecked();
      expect(
        screen.getByTestId("discovery-check-customers-ext_1"),
      ).not.toBeChecked();

      // One-click select all blocked columns for masking
      await user.click(screen.getByTestId("discovery-select-all-unconfigured"));
      expect(
        screen.getByTestId("discovery-check-customers-ext_1"),
      ).toBeChecked();

      // First apply hits 409 stale snapshot -> surfaces Re-scan recovery button & disables Apply
      await user.click(screen.getByTestId("disclosure-discovery-apply-button"));
      expect(
        await screen.findByTestId("disclosure-discovery-rescan-button"),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId("disclosure-discovery-apply-button"),
      ).toBeDisabled();
      expect(applyDisclosureDiscoveryTighteningMock).toHaveBeenCalledTimes(1);

      // Re-scan recovers cleanly, then batch-apply both exposed_raw & unconfigured_blocked
      await user.click(screen.getByTestId("disclosure-discovery-rescan-button"));
      await waitFor(() =>
        expect(discoverSensitiveDisclosureColumnsMock).toHaveBeenCalledTimes(2),
      );
      expect(
        screen.getByTestId("disclosure-discovery-apply-button"),
      ).toBeEnabled();

      await user.click(screen.getByTestId("discovery-select-all-unconfigured"));
      await user.click(screen.getByTestId("disclosure-discovery-apply-button"));

      await waitFor(() => {
        expect(applyDisclosureDiscoveryTighteningMock).toHaveBeenLastCalledWith({
          targetResourceId: 12,
          databaseName: "orders_db",
          expectedScanSha256: sha2,
          items: [
            {
              policyId: 501,
              objectName: "customers",
              columnName: "mobile",
              action: "tighten_to_masked",
            },
            {
              objectName: "customers",
              columnName: "ext_1",
              action: "mask",
            },
          ],
        });
      });
      expect(onTightened).toHaveBeenCalledWith(12);
      expect(
        await screen.findByTestId("disclosure-discovery-success"),
      ).toHaveTextContent("1 条新建脱敏");
    });

    it("uses collision-proof row identity so PostgreSQL identifiers containing '::' never collide on check or apply", async () => {
      const user = userEvent.setup();
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      try {
        const sha = "d".repeat(64);
        discoverSensitiveDisclosureColumnsMock
          .mockResolvedValueOnce({
            ruleVersion: "v1.18",
            targetResourceId: 55,
            engine: "postgresql",
            databaseName: "warehouse",
            schemaName: "analytics",
            truncated: false,
            scanSha256: sha,
            summary: {
              scannedTables: 2,
              scannedColumns: 10,
              sensitiveColumns: 2,
              exposedRawCount: 0,
              unconfiguredBlockedCount: 2,
              alreadyMaskedCount: 0,
              actionableExposedRawCount: 0,
              businessNoteMatchedCount: 2,
            },
            items: [
              {
                objectName: "users",
                columnName: "alt::email",
                dataType: "text",
                ruleId: "pii.email",
                category: "pii",
                confidence: "high",
                reason: "matched note",
                matchSource: "business_note",
                businessNote: "alternate email",
                policyState: "unconfigured_blocked",
                currentPolicyId: null,
                currentMode: "blocked",
                actionable: true,
                allowedActions: ["tighten_to_masked"],
                recommendedAction: "tighten_to_masked",
              },
              {
                objectName: "users::alt",
                columnName: "email",
                dataType: "text",
                ruleId: "pii.email",
                category: "pii",
                confidence: "high",
                reason: "matched note",
                matchSource: "business_note",
                businessNote: "legacy email",
                policyState: "unconfigured_blocked",
                currentPolicyId: null,
                currentMode: "blocked",
                actionable: true,
                allowedActions: ["tighten_to_masked"],
                recommendedAction: "tighten_to_masked",
              },
            ],
          })
          .mockResolvedValueOnce({
            ruleVersion: "v1.18",
            targetResourceId: 55,
            engine: "postgresql",
            databaseName: "warehouse",
            schemaName: "analytics",
            truncated: false,
            scanSha256: "e".repeat(64),
            summary: {
              scannedTables: 2,
              scannedColumns: 10,
              sensitiveColumns: 2,
              exposedRawCount: 0,
              unconfiguredBlockedCount: 1,
              alreadyMaskedCount: 1,
              actionableExposedRawCount: 0,
            },
            items: [],
          });
        applyDisclosureDiscoveryTighteningMock.mockResolvedValueOnce({
          updatedToMaskedCount: 0,
          createdMaskedCount: 1,
          deletedPolicyCount: 0,
          totalTightenedCount: 1,
        });

        const pgTarget = makePgTarget(55, "pg-analytics", [
          { id: 1, database: "warehouse", defaultSchema: "analytics", enabled: true },
        ]);
        renderWithApp(
          <DisclosureDiscoveryPanel target={pgTarget} onTightened={vi.fn()} />,
        );

        await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
        await screen.findByTestId("disclosure-discovery-results");

        const firstCheck = screen.getByTestId("discovery-check-users-alt::email");
        const secondCheck = screen.getByTestId("discovery-check-users::alt-email");
        expect(firstCheck).not.toBeChecked();
        expect(secondCheck).not.toBeChecked();

        await user.click(firstCheck);
        expect(firstCheck).toBeChecked();
        expect(secondCheck).not.toBeChecked();

        await user.click(screen.getByTestId("disclosure-discovery-apply-button"));
        await waitFor(() => {
          expect(applyDisclosureDiscoveryTighteningMock).toHaveBeenCalledWith({
            targetResourceId: 55,
            databaseName: "warehouse",
            schemaName: "analytics",
            expectedScanSha256: sha,
            items: [
              {
                objectName: "users",
                columnName: "alt::email",
                action: "tighten_to_masked",
              },
            ],
          });
        });
        const duplicateKeyWarnings = consoleErrorSpy.mock.calls.filter((args) =>
          args.some((arg) => String(arg).includes("same key")),
        );
        expect(duplicateKeyWarnings).toHaveLength(0);
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });

    it("derives PostgreSQL default schema from the enabled connection matching the chosen database", async () => {
      const user = userEvent.setup();
      discoverSensitiveDisclosureColumnsMock.mockResolvedValue({
        ruleVersion: "v1.18",
        targetResourceId: 12,
        engine: "postgresql",
        databaseName: "warehouse",
        schemaName: "analytics",
        truncated: false,
        scanSha256: "f".repeat(64),
        summary: {
          scannedTables: 1,
          scannedColumns: 1,
          sensitiveColumns: 0,
          exposedRawCount: 0,
          unconfiguredBlockedCount: 0,
          alreadyMaskedCount: 0,
          actionableExposedRawCount: 0,
        },
        items: [],
      });

      const pgTarget = makePgTarget(12, "pg-multi", [
        { id: 1, database: "legacy_disabled", defaultSchema: "old", enabled: false },
        { id: 2, database: "store", defaultSchema: "sales", enabled: true },
        { id: 3, database: "warehouse", defaultSchema: "analytics", enabled: true },
      ]);

      const { unmount } = renderWithApp(
        <DisclosureDiscoveryPanel
          target={pgTarget}
          initialDatabase="warehouse"
          onTightened={vi.fn()}
        />,
      );

      expect(screen.getByTestId("disclosure-discovery-db-input")).toHaveValue(
        "warehouse",
      );
      expect(screen.getByTestId("disclosure-discovery-schema-input")).toHaveValue(
        "analytics",
      );

      await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
      await waitFor(() => {
        expect(discoverSensitiveDisclosureColumnsMock).toHaveBeenCalledWith({
          targetResourceId: 12,
          databaseName: "warehouse",
          schemaName: "analytics",
        });
      });

      unmount();

      // Default database & schema skip disabled connection
      const { unmount: unmount2 } = renderWithApp(
        <DisclosureDiscoveryPanel target={pgTarget} onTightened={vi.fn()} />,
      );
      expect(screen.getByTestId("disclosure-discovery-db-input")).toHaveValue(
        "store",
      );
      expect(screen.getByTestId("disclosure-discovery-schema-input")).toHaveValue(
        "sales",
      );
      unmount2();

      // Unknown database falls back to 'public', never inheriting disabled or another DB's schema
      renderWithApp(
        <DisclosureDiscoveryPanel
          target={pgTarget}
          initialDatabase="ad_hoc_db"
          onTightened={vi.fn()}
        />,
      );
      expect(screen.getByTestId("disclosure-discovery-schema-input")).toHaveValue(
        "public",
      );
    });

    it("honors wire matchSource strictly (business_note / singular tag) without crediting unrelated notes on column_name matches", async () => {
      const user = userEvent.setup();
      discoverSensitiveDisclosureColumnsMock.mockResolvedValueOnce({
        ruleVersion: "v1.18",
        targetResourceId: 12,
        engine: "mysql",
        databaseName: "orders_db",
        truncated: false,
        scanSha256: "1".repeat(64),
        summary: {
          scannedTables: 1,
          scannedColumns: 3,
          sensitiveColumns: 3,
          exposedRawCount: 0,
          unconfiguredBlockedCount: 3,
          alreadyMaskedCount: 0,
          actionableExposedRawCount: 0,
          businessNoteMatchedCount: 2,
        },
        items: [
          {
            objectName: "users",
            columnName: "email",
            dataType: "varchar(128)",
            ruleId: "pii.email",
            category: "pii",
            confidence: "high",
            reason: "matched column name",
            matchSource: "column_name",
            businessNote: "Maintained by Finance",
            tags: ["Finance"],
            policyState: "unconfigured_blocked",
            currentPolicyId: null,
            currentMode: "blocked",
            actionable: true,
            allowedActions: ["tighten_to_masked"],
            recommendedAction: "tighten_to_masked",
          },
          {
            objectName: "users",
            columnName: "ext_note",
            dataType: "varchar(64)",
            ruleId: "pii.id_card",
            category: "pii",
            confidence: "high",
            reason: "matched business note",
            matchSource: "business_note",
            businessNote: "National ID",
            policyState: "unconfigured_blocked",
            currentPolicyId: null,
            currentMode: "blocked",
            actionable: true,
            allowedActions: ["tighten_to_masked"],
            recommendedAction: "tighten_to_masked",
          },
          {
            objectName: "users",
            columnName: "ext_tag",
            dataType: "varchar(64)",
            ruleId: "pii.phone",
            category: "pii",
            confidence: "medium",
            reason: "matched tag",
            matchSource: "tag",
            tags: ["PII"],
            policyState: "unconfigured_blocked",
            currentPolicyId: null,
            currentMode: "blocked",
            actionable: true,
            allowedActions: ["tighten_to_masked"],
            recommendedAction: "tighten_to_masked",
          },
        ],
      });

      renderWithApp(
        <DisclosureDiscoveryPanel
          target={makeTarget(12, "prod-mysql-1", "orders_db")}
          onTightened={vi.fn()}
        />,
        { locale: "en" },
      );

      await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
      await screen.findByTestId("disclosure-discovery-results");

      // column_name match displays note & tag metadata, but NEVER claims From Business Note / From Tag
      expect(
        screen.queryByTestId("discovery-business-note-badge-users-email"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId("discovery-tag-badge-users-email"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByTestId("discovery-business-note-text-users-email"),
      ).toHaveTextContent("Maintained by Finance");
      expect(
        screen.getByTestId("discovery-row-users-email"),
      ).toHaveTextContent("#Finance");

      // business_note match shows From Business Note
      expect(
        screen.getByTestId("discovery-business-note-badge-users-ext_note"),
      ).toHaveTextContent("From Business Note");

      // singular tag match shows From Tag
      expect(
        screen.getByTestId("discovery-tag-badge-users-ext_tag"),
      ).toHaveTextContent("From Tag");
    });

    it("toggles bulk blocked selection cleanly above the 200-item cap and preserves existing raw selections", async () => {
      const user = userEvent.setup();
      const exposedItems = Array.from({ length: 50 }, (_, idx) => ({
        objectName: "raw_tbl",
        columnName: `phone_${idx}`,
        dataType: "varchar(32)",
        ruleId: "pii.phone",
        category: "pii",
        confidence: "high",
        reason: "column name",
        matchSource: "column_name" as const,
        policyState: "exposed_raw" as const,
        currentPolicyId: 1000 + idx,
        currentMode: "raw_copy_allowed" as const,
        actionable: true,
        allowedActions: ["tighten_to_masked", "delete_policy"],
        recommendedAction: "tighten_to_masked",
      }));
      const blockedItems = Array.from({ length: 180 }, (_, idx) => ({
        objectName: "blk_tbl",
        columnName: `email_${idx}`,
        dataType: "varchar(64)",
        ruleId: "pii.email",
        category: "pii",
        confidence: "high",
        reason: "column name",
        matchSource: "column_name" as const,
        policyState: "unconfigured_blocked" as const,
        currentPolicyId: null,
        currentMode: "blocked" as const,
        actionable: true,
        allowedActions: ["tighten_to_masked"],
        recommendedAction: "tighten_to_masked",
      }));

      discoverSensitiveDisclosureColumnsMock.mockResolvedValueOnce({
        ruleVersion: "v1.18",
        targetResourceId: 12,
        engine: "mysql",
        databaseName: "orders_db",
        truncated: false,
        scanSha256: "2".repeat(64),
        summary: {
          scannedTables: 2,
          scannedColumns: 230,
          sensitiveColumns: 230,
          exposedRawCount: 50,
          unconfiguredBlockedCount: 180,
          alreadyMaskedCount: 0,
          actionableExposedRawCount: 50,
        },
        items: [...exposedItems, ...blockedItems],
      });

      renderWithApp(
        <DisclosureDiscoveryPanel
          target={makeTarget(12, "prod-mysql-1", "orders_db")}
          onTightened={vi.fn()}
        />,
        { locale: "en" },
      );

      await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
      await screen.findByTestId("disclosure-discovery-results");

      // 50 raw items are preselected -> remaining capacity for blocked is 150 / 180
      const bulkBtn = screen.getByTestId("discovery-select-all-unconfigured");
      expect(bulkBtn).toHaveTextContent("Select blocked for masking (150 / 180)");

      // First click selects 150 blocked items (reaching 200 total) and switches to Deselect
      await user.click(bulkBtn);
      expect(bulkBtn).toHaveTextContent("Deselect blocked columns");
      expect(
        screen.getByTestId("disclosure-discovery-apply-button"),
      ).toHaveTextContent("Apply (50 tightened · 150 masked)");

      // Second click clears ONLY the 150 blocked items while preserving all 50 raw selections
      await user.click(bulkBtn);
      expect(bulkBtn).toHaveTextContent("Select blocked for masking (150 / 180)");
      expect(
        screen.getByTestId("disclosure-discovery-apply-button"),
      ).toHaveTextContent("Apply Tightening (50)");
      expect(
        screen.getByTestId("discovery-check-raw_tbl-phone_0"),
      ).toBeChecked();
      expect(
        screen.getByTestId("discovery-check-blk_tbl-email_0"),
      ).not.toBeChecked();
    });

    it("toggles cleanly for 201 blocked columns (0 raw): selects 200 on first click and clears all 200 on second click", async () => {
      const user = userEvent.setup();
      const blockedItems = Array.from({ length: 201 }, (_, idx) => ({
        objectName: "blk_only",
        columnName: `col_${idx}`,
        dataType: "varchar(64)",
        ruleId: "pii.email",
        category: "pii",
        confidence: "high",
        reason: "column name",
        matchSource: "column_name" as const,
        policyState: "unconfigured_blocked" as const,
        currentPolicyId: null,
        currentMode: "blocked" as const,
        actionable: true,
        allowedActions: ["tighten_to_masked"],
        recommendedAction: "tighten_to_masked",
      }));

      discoverSensitiveDisclosureColumnsMock.mockResolvedValueOnce({
        ruleVersion: "v1.18",
        targetResourceId: 12,
        engine: "mysql",
        databaseName: "orders_db",
        truncated: false,
        scanSha256: "4".repeat(64),
        summary: {
          scannedTables: 1,
          scannedColumns: 201,
          sensitiveColumns: 201,
          exposedRawCount: 0,
          unconfiguredBlockedCount: 201,
          alreadyMaskedCount: 0,
          actionableExposedRawCount: 0,
        },
        items: blockedItems,
      });

      renderWithApp(
        <DisclosureDiscoveryPanel
          target={makeTarget(12, "prod-mysql-1", "orders_db")}
          onTightened={vi.fn()}
        />,
        { locale: "en" },
      );

      await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
      await screen.findByTestId("disclosure-discovery-results");

      const bulkBtn = screen.getByTestId("discovery-select-all-unconfigured");
      expect(bulkBtn).toHaveTextContent("Select blocked for masking (200 / 201)");

      await user.click(bulkBtn);
      expect(bulkBtn).toHaveTextContent("Deselect blocked columns");
      expect(
        screen.getByTestId("disclosure-discovery-apply-button"),
      ).toHaveTextContent("Mask Selected (200)");

      await user.click(bulkBtn);
      expect(bulkBtn).toHaveTextContent("Select blocked for masking (200 / 201)");
      expect(
        screen.getByTestId("disclosure-discovery-apply-button"),
      ).toBeDisabled();
    });
  });

  describe("1b. DBHealthDigestPreviewDialog Telemetry & Error Hygiene", () => {
    it("shows unknown/no-snapshot and unreachable counts and never claims all-healthy when telemetry is missing or scope has zero targets", async () => {
      const noSnapshotDigest: DBHealthDigestSummary = {
        ...SAMPLE_DIGEST,
        fleetHealth: {
          totalTargets: 1,
          healthyCount: 0,
          warningCount: 0,
          criticalCount: 0,
          unreachableCount: 0,
          noSnapshotCount: 1,
        },
        topDegradedTargets: [],
      };
      getDBHealthDigestPreviewMock.mockResolvedValueOnce(noSnapshotDigest);

      const { unmount } = renderWithApp(
        <DBHealthDigestPreviewDialog open onOpenChange={vi.fn()} />,
        { locale: "en" },
      );

      await screen.findByTestId("db-health-digest-content");
      expect(screen.getByTestId("digest-kpi-no-snapshot")).toHaveTextContent("1");
      expect(screen.getByTestId("digest-kpi-unreachable")).toHaveTextContent("0");
      expect(
        screen.queryByTestId("digest-degraded-all-healthy"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByTestId("digest-degraded-incomplete-telemetry"),
      ).toHaveTextContent(/telemetry is incomplete/i);
      expect(
        screen.queryByText(/All governed database targets in your scope are healthy/i),
      ).not.toBeInTheDocument();

      unmount();

      // Zero targets in scope
      getDBHealthDigestPreviewMock.mockResolvedValueOnce({
        ...SAMPLE_DIGEST,
        fleetHealth: {
          totalTargets: 0,
          healthyCount: 0,
          warningCount: 0,
          criticalCount: 0,
          unreachableCount: 0,
          noSnapshotCount: 0,
        },
        topDegradedTargets: [],
      });

      const { unmount: unmount2 } = renderWithApp(
        <DBHealthDigestPreviewDialog open onOpenChange={vi.fn()} />,
        { locale: "en" },
      );

      await screen.findByTestId("db-health-digest-content");
      expect(
        screen.getByTestId("digest-degraded-no-targets"),
      ).toHaveTextContent(/No governed database targets/i);
      expect(
        screen.queryByTestId("digest-degraded-all-healthy"),
      ).not.toBeInTheDocument();

      unmount2();

      // Strictly all healthy (totalTargets > 0 && healthyCount === totalTargets)
      getDBHealthDigestPreviewMock.mockResolvedValueOnce({
        ...SAMPLE_DIGEST,
        fleetHealth: {
          totalTargets: 3,
          healthyCount: 3,
          warningCount: 0,
          criticalCount: 0,
          unreachableCount: 0,
          noSnapshotCount: 0,
        },
        topDegradedTargets: [],
      });

      renderWithApp(
        <DBHealthDigestPreviewDialog open onOpenChange={vi.fn()} />,
        { locale: "en" },
      );

      await screen.findByTestId("db-health-digest-content");
      expect(
        screen.getByTestId("digest-degraded-all-healthy"),
      ).toHaveTextContent(/All governed database targets in your scope are healthy/i);
    });

    it("clears stale digest & disables Copy on refresh failure, and restores Copy for the fresh digest after Retry", async () => {
      const user = userEvent.setup();
      const digestA: DBHealthDigestSummary = {
        ...SAMPLE_DIGEST,
        markdownPreview: "# Digest A",
      };
      const digestB: DBHealthDigestSummary = {
        ...SAMPLE_DIGEST,
        markdownPreview: "# Digest B",
      };
      getDBHealthDigestPreviewMock
        .mockResolvedValueOnce(digestA)
        .mockRejectedValueOnce(new ApiError(403, "forbidden", undefined, "forbidden"))
        .mockResolvedValueOnce(digestB);

      renderWithApp(
        <DBHealthDigestPreviewDialog open onOpenChange={vi.fn()} />,
        { locale: "en" },
      );

      await screen.findByTestId("db-health-digest-content");
      const copyBtn = screen.getByTestId("db-health-digest-copy");
      await user.click(copyBtn);
      expect(copyToClipboardMock).toHaveBeenCalledWith("# Digest A");
      expect(copyBtn).toHaveTextContent("Copied Markdown");

      // Refresh fails with 403 -> clears stale digest & copied label, disables Copy
      await user.click(screen.getByTestId("db-health-digest-refresh"));
      expect(
        await screen.findByTestId("db-health-digest-error"),
      ).toBeInTheDocument();
      expect(copyBtn).toBeDisabled();
      expect(copyBtn).toHaveTextContent("Copy Markdown");
      expect(copyToClipboardMock).toHaveBeenCalledTimes(1);

      // Retry loads Digest B -> Copy re-enables and copies Digest B
      await user.click(screen.getByTestId("db-health-digest-retry"));
      await screen.findByTestId("db-health-digest-content");
      expect(copyBtn).toBeEnabled();
      await user.click(copyBtn);
      expect(copyToClipboardMock).toHaveBeenLastCalledWith("# Digest B");
    });
  });

  describe("2b. Webhook Event Transport Hygiene", () => {
    it("excludes unsupported events from IM_INTERACTIVE_APPROVAL_WEBHOOK_EVENTS", () => {
      const supported = new Set<string>(GOVERNANCE_WEBHOOK_EVENTS);
      for (const evt of IM_INTERACTIVE_APPROVAL_WEBHOOK_EVENTS) {
        expect(supported.has(evt)).toBe(true);
      }
      expect(
        (IM_INTERACTIVE_APPROVAL_WEBHOOK_EVENTS as readonly string[]).includes(
          "query_access.requested",
        ),
      ).toBe(false);
    });
  });

  describe("4. Data Dictionary Tab 3 (tab=pii) Lazy Mounting, Pinned Targets, Links & ER Handoff", () => {
    it("mounts lazy Tab 3 on tab=pii for admins, links to /settings/query-disclosure-policies, and syncs tab=search|er|pii URL state", async () => {
      const user = userEvent.setup();
      currentSearchParams = new URLSearchParams("tab=pii&targetId=12&database=orders_db");

      renderWithApp(<DataDictionaryConsole />, { locale: "zh-CN", role: "admin" });

      expect(screen.getByTestId("dictionary-tab-pii")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(
        await screen.findByTestId("dictionary-pii-panel"),
      ).toBeInTheDocument();
      expect(
        await screen.findByTestId("disclosure-discovery-panel"),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId("disclosure-discovery-db-input"),
      ).toHaveValue("orders_db");
      expect(
        screen.getByTestId("dictionary-pii-settings-link"),
      ).toHaveAttribute("href", "/settings/query-disclosure-policies?targetId=12");

      // Switching tabs keeps URL ?tab= synced cleanly
      await user.click(screen.getByTestId("dictionary-tab-search"));
      expect(routerReplaceMock).toHaveBeenCalledWith(
        expect.stringContaining("tab=search"),
      );
      await user.click(screen.getByTestId("dictionary-tab-pii"));
      expect(routerReplaceMock).toHaveBeenCalledWith(
        expect.stringContaining("tab=pii"),
      );
    });

    it("resolves pinned ?tab=pii&targetId=999 outside page 1 via getQueryTargets({ targetId }) and never falls back to page 1's first target", async () => {
      const user = userEvent.setup();
      const page1Targets = Array.from({ length: 100 }, (_, i) => {
        const id = 12 + i;
        return makePgTarget(id, `orders${id}`, [
          { id: 1, database: `db${id}`, defaultSchema: "public", enabled: true },
        ]);
      });
      const target999 = makePgTarget(999, "orders999", [
        { id: 1, database: "db999", defaultSchema: "public", enabled: true },
      ]);

      let resolvePinned!: (val: {
        items: QueryTarget[];
        pageInfo: {
          page: number;
          pageSize: number;
          totalItems: number;
          totalPages: number;
          hasNextPage: boolean;
          hasPreviousPage: boolean;
        };
      }) => void;
      const pinnedPromise = new Promise<{
        items: QueryTarget[];
        pageInfo: {
          page: number;
          pageSize: number;
          totalItems: number;
          totalPages: number;
          hasNextPage: boolean;
          hasPreviousPage: boolean;
        };
      }>((resolve) => {
        resolvePinned = resolve;
      });

      getQueryTargetsMock.mockImplementation((params?: { targetId?: number }) => {
        if (params?.targetId === 999) {
          return pinnedPromise;
        }
        return Promise.resolve({
          items: page1Targets,
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 101,
            totalPages: 2,
            hasNextPage: true,
            hasPreviousPage: false,
          },
        });
      });

      discoverSensitiveDisclosureColumnsMock.mockResolvedValueOnce({
        ruleVersion: "v1.18",
        targetResourceId: 999,
        engine: "postgresql",
        databaseName: "db999",
        schemaName: "public",
        truncated: false,
        scanSha256: "3".repeat(64),
        summary: {
          scannedTables: 1,
          scannedColumns: 1,
          sensitiveColumns: 0,
          exposedRawCount: 0,
          unconfiguredBlockedCount: 0,
          alreadyMaskedCount: 0,
          actionableExposedRawCount: 0,
        },
        items: [],
      });

      currentSearchParams = new URLSearchParams(
        "tab=pii&targetId=999&database=db999&schema=public",
      );

      renderWithApp(<DataDictionaryConsole />, { locale: "en", role: "admin" });

      // While target 999 is resolving, Scan must be unavailable (must NEVER mount for orders100)
      await waitFor(() => {
        expect(getQueryTargetsMock).toHaveBeenCalledWith(
          { targetId: 999 },
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });
      expect(
        screen.queryByTestId("disclosure-discovery-scan-button"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByTestId("dictionary-pii-targets-loading"),
      ).toHaveTextContent("#999");

      // Once target 999 resolves, Scan targets 999/db999/public
      resolvePinned({
        items: [target999],
        pageInfo: {
          page: 1,
          pageSize: 50,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

      await screen.findByTestId("disclosure-discovery-panel");
      expect(
        screen.getByTestId("dictionary-pii-target-select"),
      ).toHaveValue("999");
      expect(
        screen.getByTestId("disclosure-discovery-db-input"),
      ).toHaveValue("db999");
      expect(
        screen.getByTestId("disclosure-discovery-schema-input"),
      ).toHaveValue("public");
      expect(
        screen.getByTestId("dictionary-pii-settings-link"),
      ).toHaveAttribute("href", "/settings/query-disclosure-policies?targetId=999");

      await user.click(screen.getByTestId("disclosure-discovery-scan-button"));
      await waitFor(() => {
        expect(discoverSensitiveDisclosureColumnsMock).toHaveBeenCalledWith({
          targetResourceId: 999,
          databaseName: "db999",
          schemaName: "public",
        });
      });
    });

    it("shows unavailable state when a pinned PII target cannot be loaded and keeps Scan unavailable until another target is chosen", async () => {
      const user = userEvent.setup();
      getQueryTargetsMock.mockImplementation((params?: { targetId?: number }) => {
        if (params?.targetId === 999) {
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
          items: [makeTarget(12, "prod-mysql-1", "orders_db")],
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 1,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        });
      });

      currentSearchParams = new URLSearchParams(
        "tab=pii&targetId=999&database=db999",
      );

      renderWithApp(<DataDictionaryConsole />, { locale: "en", role: "admin" });

      expect(
        await screen.findByTestId("pii-pinned-target-unavailable"),
      ).toHaveTextContent("#999");
      expect(
        screen.queryByTestId("disclosure-discovery-scan-button"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByTestId("dictionary-pii-settings-link"),
      ).toHaveAttribute("href", "/settings/query-disclosure-policies");

      // Selecting an eligible target clears the pin and renders discovery for that target
      await user.selectOptions(
        screen.getByTestId("dictionary-pii-target-select"),
        "12",
      );
      expect(
        await screen.findByTestId("disclosure-discovery-panel"),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId("disclosure-discovery-db-input"),
      ).toHaveValue("orders_db");
    });

    it("surfaces error + retry when resolving a pinned PII target fails and recovers on Retry", async () => {
      const user = userEvent.setup();
      let pinnedCalls = 0;
      const target999 = makePgTarget(999, "orders999", [
        { id: 1, database: "db999", defaultSchema: "analytics", enabled: true },
      ]);
      getQueryTargetsMock.mockImplementation((params?: { targetId?: number }) => {
        if (params?.targetId === 999) {
          pinnedCalls += 1;
          if (pinnedCalls === 1) {
            return Promise.reject(
              new ApiError(503, "temporarily unavailable", undefined, "service_unavailable"),
            );
          }
          return Promise.resolve({
            items: [target999],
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
          items: [makeTarget(12, "prod-mysql-1", "orders_db")],
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 1,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        });
      });

      currentSearchParams = new URLSearchParams("tab=pii&targetId=999");

      renderWithApp(<DataDictionaryConsole />, { locale: "en", role: "admin" });

      expect(
        await screen.findByTestId("pii-pinned-target-error"),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("disclosure-discovery-scan-button"),
      ).not.toBeInTheDocument();

      await user.click(screen.getByTestId("pii-pinned-target-retry"));
      await screen.findByTestId("disclosure-discovery-panel");
      expect(screen.getByTestId("dictionary-pii-target-select")).toHaveValue("999");
      expect(screen.getByTestId("disclosure-discovery-db-input")).toHaveValue("db999");
      expect(screen.getByTestId("disclosure-discovery-schema-input")).toHaveValue("analytics");
    });

    it("writes tab=er and destination target/database/table to the URL when opening a favorite in ER from ?tab=pii and restores that table on reload", async () => {
      const user = userEvent.setup();
      listFavoriteTablesMock.mockResolvedValue({
        items: [
          {
            id: 7,
            resourceId: 12,
            resourceDisplayName: "prod-mysql-1",
            engine: "mysql",
            environment: "production",
            database: "orders_db",
            schema: "",
            table: "orders",
            createdAt: "2026-12-17T08:00:00Z",
          },
        ],
      });

      currentSearchParams = new URLSearchParams(
        "tab=pii&targetId=99&database=pg_other&schema=analytics",
      );

      const { unmount } = renderWithApp(<DataDictionaryConsole />, {
        locale: "en",
        role: "admin",
      });

      const openErBtn = await screen.findByTestId("favorite-open-er-orders");
      await user.click(openErBtn);

      expect(routerReplaceMock).toHaveBeenCalledTimes(1);
      const replacedHref = routerReplaceMock.mock.calls[0][0] as string;
      const replacedUrl = new URL(replacedHref, "https://controlhub.local");
      expect(replacedUrl.pathname).toBe("/databases/dictionary");
      expect(replacedUrl.searchParams.get("tab")).toBe("er");
      expect(replacedUrl.searchParams.get("targetId")).toBe("12");
      expect(replacedUrl.searchParams.get("database")).toBe("orders_db");
      expect(replacedUrl.searchParams.get("table")).toBe("orders");
      expect(replacedUrl.searchParams.get("schema")).toBeNull();

      // Reloading the exact replaced URL restores ER tab and loads the destination table
      unmount();
      getDatabaseERGraphMock.mockClear();
      currentSearchParams = new URLSearchParams(replacedUrl.searchParams.toString());

      renderWithApp(<DataDictionaryConsole />, { locale: "en", role: "admin" });

      expect(screen.getByTestId("dictionary-tab-er")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await waitFor(() => {
        expect(getDatabaseERGraphMock).toHaveBeenCalledWith(
          12,
          { database: "orders_db" },
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });
    });

    it("renders a read-only explanation banner for non-admins on tab=pii and never fires admin discovery APIs", async () => {
      currentSearchParams = new URLSearchParams("tab=pii");

      renderWithApp(<DataDictionaryConsole />, { locale: "en", role: "editor" });

      const notice = await screen.findByTestId("dictionary-pii-non-admin-notice");
      expect(notice).toHaveTextContent(/Administrator access required/i);
      expect(
        screen.queryByTestId("disclosure-discovery-panel"),
      ).not.toBeInTheDocument();
      expect(discoverSensitiveDisclosureColumnsMock).not.toHaveBeenCalled();
      expect(applyDisclosureDiscoveryTighteningMock).not.toHaveBeenCalled();
    });
  });
});
