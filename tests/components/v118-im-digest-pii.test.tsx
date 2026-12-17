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
  getDatabaseERGraph: vi.fn(),
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: vi.fn().mockResolvedValue({ databases: [] }),
  getSchemaSchemas: vi.fn().mockResolvedValue({ schemas: [] }),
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
  },
  topDegradedTargets: [
    {
      resourceId: 101,
      displayName: "prod-orders-mysql",
      engine: "mysql",
      environmentName: "Production",
      status: "critical",
      summary: "Replication lag 18.5s and 2 deadlocks",
      replicationLagMs: 18500,
      maxLockWaitMs: 4200,
      deadlockDelta: 2,
    },
    {
      databaseId: 102,
      databaseName: "analytics-pg-1",
      engine: "postgresql",
      environment: "Staging",
      status: "warning",
      summary: "XID wraparound approaching threshold",
      xidWraparoundPct: 68.4,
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
      avgLatencyMs: 1450,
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

  it("pins agent-bridge FALLBACK_RELEASE_TAG to v1.18.0", () => {
    expect(FALLBACK_RELEASE_TAG).toBe("v1.18.0");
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

      // First apply hits 409 stale snapshot -> surfaces Re-scan recovery button
      await user.click(screen.getByTestId("disclosure-discovery-apply-button"));
      expect(
        await screen.findByTestId("disclosure-discovery-rescan-button"),
      ).toBeInTheDocument();

      // Re-scan recovers cleanly, then batch-apply both exposed_raw & unconfigured_blocked
      await user.click(screen.getByTestId("disclosure-discovery-rescan-button"));
      await waitFor(() =>
        expect(discoverSensitiveDisclosureColumnsMock).toHaveBeenCalledTimes(2),
      );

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
  });

  describe("4. Data Dictionary Tab 3 (tab=pii) Lazy Mounting & Admin Gating", () => {
    it("mounts lazy Tab 3 on tab=pii for admins and syncs tab=search|er|pii URL state", async () => {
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
