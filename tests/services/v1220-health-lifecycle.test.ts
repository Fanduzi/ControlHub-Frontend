import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/services/api-client")>(
    "@/services/api-client",
  );
  return { ...actual, apiClient: vi.fn() };
});

import {
  buildTableLifecycleHref,
  formatScoreDelta,
  healthItemMatchesGradeBucket,
  sumScoringWeights,
} from "@/components/db-diagnostics/db-health-utils";
import { apiClient } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  deleteDBHealthScoringPolicy,
  getDatabaseFleetHealthSummary,
  getDatabaseHealthProfile,
  getDatabaseTableLifecycle,
  listDBHealthScoringPolicies,
  upsertDBHealthScoringPolicy,
} from "@/services/db-diagnostics";
import {
  DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
  DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
  type DBFleetHealthSummaryItem,
  type DBHealthActionKind,
  type DBHealthCapacityForecast,
  type DBHealthCheckStatus,
  type DBHealthDimensionKey,
  type DBHealthFinding,
  type DBHealthFindingActionHint,
  type DBHealthFindingCode,
  type DBHealthGrade,
  type DBHealthProfileResponse,
  type DBHealthScoringPoliciesResponse,
  type DBHealthScoringPolicy,
  type DBHealthScoringScopeKey,
  type DBHealthWorkloadTableItem,
  type DBTableLifecycleDiffLineKind,
  type DBTableLifecycleEvent,
  type DBTableLifecycleEventType,
  type DBTableLifecycleResponse,
} from "@/types/db-diagnostics";
import type {
  DBHealthDigestCapacityRiskItem,
  DBHealthDigestScoreDropItem,
  DBHealthDigestSummary,
} from "@/types/schedules";

const mockApiClient = vi.mocked(apiClient);

describe("v1.22.0 health profile & table lifecycle services", () => {
  beforeEach(() => {
    mockApiClient.mockReset();
  });

  it("isolates React Query keys by resourceId, targetGeneration, environmentId, and table tuple", () => {
    expect(dbDiagnosticsQueryKeys.fleetHealthSummary(null)).not.toEqual(
      dbDiagnosticsQueryKeys.fleetHealthSummary(1),
    );
    expect(dbDiagnosticsQueryKeys.healthProfile(102, 1)).not.toEqual(
      dbDiagnosticsQueryKeys.healthProfile(102, 2),
    );
    expect(dbDiagnosticsQueryKeys.healthProfile(102, 1)).not.toEqual(
      dbDiagnosticsQueryKeys.healthProfile(102, null),
    );
    expect(dbDiagnosticsQueryKeys.healthProfile(102, 1)).not.toEqual(
      dbDiagnosticsQueryKeys.healthProfile(103, 1),
    );
    expect(
      dbDiagnosticsQueryKeys.tableLifecycle(102, {
        database: "shop_demo",
        table: "orders",
        days: 30,
      }),
    ).not.toEqual(
      dbDiagnosticsQueryKeys.tableLifecycle(102, {
        database: "shop_demo",
        table: "payments",
        days: 30,
      }),
    );
    expect(
      dbDiagnosticsQueryKeys.tableLifecycle(102, {
        database: "shop_demo",
        table: "orders",
        days: 7,
      }),
    ).not.toEqual(
      dbDiagnosticsQueryKeys.tableLifecycle(102, {
        database: "shop_demo",
        table: "orders",
        days: 90,
      }),
    );
    expect(dbDiagnosticsQueryKeys.adminScoringPolicies()).toEqual([
      "db-diagnostics",
      "admin",
      "scoring-policies",
    ]);
  });

  it("calls GET /databases/health-summary with optional environmentId and grade", async () => {
    const controller = new AbortController();
    mockApiClient.mockResolvedValueOnce({ items: [] });

    await getDatabaseFleetHealthSummary(undefined, {
      signal: controller.signal,
    });
    expect(mockApiClient).toHaveBeenCalledWith("/databases/health-summary", {
      signal: controller.signal,
    });

    mockApiClient.mockResolvedValueOnce({ items: [] });
    await getDatabaseFleetHealthSummary({ environmentId: 7, grade: "D" });
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/databases/health-summary?environmentId=7&grade=D",
      undefined,
    );

    expect(() =>
      getDatabaseFleetHealthSummary({ environmentId: 0 }),
    ).toThrow(/positive safe integer/i);
  });

  it("calls GET /databases/{id}/health-profile with optional refresh=true and validates resourceId", async () => {
    const controller = new AbortController();
    mockApiClient.mockResolvedValueOnce({ resourceId: 102 });

    await getDatabaseHealthProfile(102, undefined, {
      signal: controller.signal,
    });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/databases/102/health-profile",
      { signal: controller.signal },
    );

    mockApiClient.mockResolvedValueOnce({ resourceId: 102 });
    await getDatabaseHealthProfile(102, { refresh: true });
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/databases/102/health-profile?refresh=true",
      undefined,
    );

    expect(() => getDatabaseHealthProfile(0)).toThrow(/positive safe integer/i);
    expect(() => getDatabaseHealthProfile(-3)).toThrow(
      /positive safe integer/i,
    );
  });

  it("calls GET /databases/{id}/tables/lifecycle with validated query params", async () => {
    const controller = new AbortController();
    mockApiClient.mockResolvedValueOnce({ resourceId: 102, tableName: "orders" });

    await getDatabaseTableLifecycle(
      102,
      {
        database: "shop_demo",
        table: "orders",
        days: 30,
        eventType: ["schema_change", "sql_rollout"],
        refresh: true,
      },
      { signal: controller.signal },
    );

    expect(mockApiClient).toHaveBeenCalledWith(
      "/databases/102/tables/lifecycle?database=shop_demo&table=orders&days=30&eventType=schema_change%2Csql_rollout&refresh=true",
      { signal: controller.signal },
    );

    expect(() =>
      getDatabaseTableLifecycle(0, { table: "orders" }),
    ).toThrow(/positive safe integer/i);
    expect(() =>
      getDatabaseTableLifecycle(102, { table: "   " }),
    ).toThrow(/non-empty/i);
    expect(() =>
      getDatabaseTableLifecycle(102, { table: "orders", days: 0 }),
    ).toThrow(/between 1 and 90/i);
    expect(() =>
      getDatabaseTableLifecycle(102, { table: "orders", days: 91 }),
    ).toThrow(/between 1 and 90/i);
  });

  it("calls admin scoring policy list, upsert, and delete endpoints cleanly", async () => {
    const controller = new AbortController();
    mockApiClient.mockResolvedValueOnce({ items: [] });
    await listDBHealthScoringPolicies({ signal: controller.signal });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-health-scoring-policies",
      { signal: controller.signal },
    );

    const payload = {
      weights: DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
      thresholds: DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
      expectedVersion: 2,
    };
    mockApiClient.mockResolvedValueOnce({ scopeKey: "tier:production" });
    await upsertDBHealthScoringPolicy("tier:production", payload);
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/admin/db-health-scoring-policies/tier%3Aproduction",
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );

    mockApiClient.mockResolvedValueOnce(undefined);
    await deleteDBHealthScoringPolicy("engine:postgresql");
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/admin/db-health-scoring-policies/engine%3Apostgresql",
      {
        method: "DELETE",
      },
    );
  });

  it("computes health grade buckets, lifecycle hrefs, weight sums, and score deltas accurately", () => {
    const itemA: DBFleetHealthSummaryItem = {
      resourceId: 1,
      resourceName: "DB A",
      engine: "mysql",
      targetGeneration: 1,
      overallScore: 92,
      grade: "A",
      scoreDelta24h: 3,
      criticalFindings: 0,
      warningFindings: 0,
      totalStorageBytes: 1024,
      daysUntilCapacityThreshold: null,
      capabilityStatus: "available",
      capturedAt: "2026-12-24T10:00:00Z",
    };
    const itemUnscored: DBFleetHealthSummaryItem = {
      ...itemA,
      resourceId: 2,
      overallScore: null,
      grade: "unknown",
    };
    expect(healthItemMatchesGradeBucket(itemA, "ab")).toBe(true);
    expect(healthItemMatchesGradeBucket(itemA, "df")).toBe(false);
    expect(healthItemMatchesGradeBucket(itemUnscored, "unscored")).toBe(true);
    // Absence from /databases/health-summary (e.g. Redis / unbound DB) is NOT unscored
    expect(healthItemMatchesGradeBucket(undefined, "unscored")).toBe(false);
    expect(healthItemMatchesGradeBucket(undefined, "all")).toBe(true);

    // Server built-in threshold defaults (internal/model/db_health_profile.go)
    expect(DEFAULT_DB_HEALTH_SCORING_THRESHOLDS.unusedIndexMinMib).toBe(10);
    expect(DEFAULT_DB_HEALTH_SCORING_THRESHOLDS.capacityTargetGib).toBe(100);

    expect(
      buildTableLifecycleHref({
        targetId: 102,
        database: "shop_demo",
        table: "orders",
      }),
    ).toBe(
      "/databases/dictionary?targetId=102&database=shop_demo&table=orders&panel=lifecycle",
    );
    expect(
      buildTableLifecycleHref({
        targetId: 102,
        database: "app_db",
        schema: "public",
        table: "orders",
      }),
    ).toBe(
      "/databases/dictionary?targetId=102&database=app_db&schema=public&table=orders&panel=lifecycle",
    );
    expect(sumScoringWeights(DEFAULT_DB_HEALTH_SCORING_WEIGHTS)).toBe(100);
    expect(formatScoreDelta(4)).toBe("+4");
    expect(formatScoreDelta(-12)).toBe("-12");
    expect(formatScoreDelta(null)).toBe("");
  });

  it("enforces strict OpenAPI wire-type parity for v1.22.0 enums and payloads", () => {
    const grade: DBHealthGrade = "D";
    const dim: DBHealthDimensionKey = "capacity_runway";
    const checkStatus: DBHealthCheckStatus = "permission_denied";
    const findingCode: DBHealthFindingCode = "missing_primary_key";
    const actionKind: DBHealthActionKind = "draft_ddl_change";
    const scopeKey: DBHealthScoringScopeKey = "tier:production";
    const eventType: DBTableLifecycleEventType = "schema_change";
    const diffKind: DBTableLifecycleDiffLineKind = "added";

    // @ts-expect-error invalid grade outside A-F|unknown
    const badGrade: DBHealthGrade = "S";
    // @ts-expect-error invalid dimension key
    const badDim: DBHealthDimensionKey = "cpu_load";
    // @ts-expect-error invalid check status
    const badCheckStatus: DBHealthCheckStatus = "healthy";
    // @ts-expect-error invalid finding code
    const badFindingCode: DBHealthFindingCode = "arbitrary_code";
    // @ts-expect-error invalid action kind
    const badActionKind: DBHealthActionKind = "drop_table";
    // @ts-expect-error invalid scoring scope key
    const badScopeKey: DBHealthScoringScopeKey = "region:us-east";
    // @ts-expect-error invalid lifecycle event type
    const badEventType: DBTableLifecycleEventType = "backup_run";
    // @ts-expect-error invalid diff line kind
    const badDiffKind: DBTableLifecycleDiffLineKind = "modified";

    void [
      grade,
      dim,
      checkStatus,
      findingCode,
      actionKind,
      scopeKey,
      eventType,
      diffKind,
      badGrade,
      badDim,
      badCheckStatus,
      badFindingCode,
      badActionKind,
      badScopeKey,
      badEventType,
      badDiffKind,
    ];

    const sampleProfile: DBHealthProfileResponse = {
      resourceId: 102,
      resourceName: "Shop Demo MySQL",
      engine: "mysql",
      targetGeneration: 1,
      capturedAt: "2026-12-24T11:55:00Z",
      capabilityStatus: "available",
      capabilityReason: null,
      wholeInstanceRedacted: false,
      overallScore: 64,
      grade: "D",
      scoreDelta24h: -12,
      policyScopeKey: "default",
      policyVersion: 1,
      dimensions: [],
      checks: [],
      findings: [],
      capacityForecast: {
        totalStorageBytes: 2147483648,
        thresholdBytes: 107374182400,
        estimatedDailyGrowthBytes: null,
        daysUntilThreshold: null,
        sampleCount: 1,
        status: "partial",
        reason: "Fewer than 2 snapshots",
        series: [],
      },
      workloadProfile: {
        status: "available",
        hotTables: [],
        coldTables: [],
        diurnalUtcHours: [],
        peakHourUtc: null,
        quietHourUtc: null,
      },
      scoreHistory: [],
    };
    const sampleLifecycle: DBTableLifecycleResponse = {
      resourceId: 102,
      resourceName: "Shop Demo MySQL",
      engine: "mysql",
      targetGeneration: 1,
      databaseName: "shop_demo",
      tableName: "orders",
      days: 30,
      capabilityStatus: "available",
      capabilityReason: null,
      storageSummary: {
        currentDataBytes: 4000,
        currentIndexBytes: 2000,
        currentFreeOrDeadBytes: 500,
        currentEstimatedRows: 1000,
        currentBloatRatioPct: 10.5,
        estimatedDailyGrowthBytes: 128,
        series: [],
      },
      schemaVersions: [],
      events: [],
      upstreamServices: [],
      upstreamServicesTruncated: false,
    };
    expect(sampleProfile.grade).toBe("D");
    expect(sampleLifecycle.tableName).toBe("orders");

    // Strict Type Precision parity with OpenAPI 216b4431
    const samplePolicy: DBHealthScoringPolicy = {
      id: 1,
      scopeKey: "default",
      weights: DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
      thresholds: DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
      updatedByUserId: null,
      version: 1,
      createdAt: "2026-12-24T00:00:00Z",
      updatedAt: "2026-12-24T00:00:00Z",
    };
    const samplePolicyList: DBHealthScoringPoliciesResponse = {
      items: [samplePolicy],
      builtInDefault: {
        scopeKey: "default",
        weights: DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
        thresholds: DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
      },
    };
    const sampleActionHint: DBHealthFindingActionHint = {
      kind: "draft_ddl_change",
      label: "Draft Primary Key DDL",
      href: "/changes?create=1&resourceId=102&changeType=database_ddl",
      lifecycleHref: null,
      suggestedSql: null,
    };
    const sampleFinding: DBHealthFinding = {
      id: "redundant_index:shop.orders:idx_a",
      code: "redundant_index",
      dimension: "index_hygiene",
      severity: "warning",
      deduction: 10,
      databaseName: "shop",
      tableName: "orders",
      objectName: "idx_a",
      title: "Redundant index",
      summary: "Covered by idx_a_b",
      metrics: {
        indexColumns: ["customer_id"],
        coveredByColumns: ["customer_id", "created_at"],
      },
      actionHint: sampleActionHint,
    };
    const sampleForecast: DBHealthCapacityForecast = {
      totalStorageBytes: 1024,
      thresholdBytes: 107374182400,
      estimatedDailyGrowthBytes: 128,
      daysUntilThreshold: 10,
      sampleCount: 2,
      status: "available",
      reason: null,
      series: [],
    };
    const sampleWorkloadItem: DBHealthWorkloadTableItem = {
      tableKey: "shop.orders",
      databaseName: "shop",
      tableName: "orders",
      tier: "hot",
      totalWrites24h: 100,
      totalReads24h: 200,
      writeRatioPct: 33.3,
      lifecycleHref:
        "/databases/dictionary?targetId=102&database=shop&table=orders&panel=lifecycle",
    };
    const sampleEvent: DBTableLifecycleEvent = {
      id: "sql_rollout:1",
      eventType: "sql_rollout",
      occurredAt: "2026-12-24T00:00:00Z",
      title: "Rollout",
      status: "succeeded",
      actorLabel: null,
      summary: "Done",
      href: "/changes/1",
      schemaVersionNumber: null,
    };
    const sampleDrop: DBHealthDigestScoreDropItem = {
      resourceId: 102,
      resourceName: "Shop MySQL",
      engine: "mysql",
      environmentSlug: "prod",
      overallScore: 64,
      grade: "D",
      scoreDelta24h: -12,
      criticalFindings: 1,
      topFindingSummary: "Missing PK",
    };
    const sampleRisk: DBHealthDigestCapacityRiskItem = {
      resourceId: 102,
      resourceName: "Shop MySQL",
      engine: "mysql",
      totalStorageBytes: 2147483648,
      estimatedDailyGrowthBytes: 536870912,
      daysUntilThreshold: 12,
    };
    const backwardCompatibleDigest: DBHealthDigestSummary = {
      generatedAt: "2026-12-24T00:00:00Z",
      lookbackHours: 24,
      fleetHealth: {
        totalTargets: 1,
        healthyCount: 1,
        warningCount: 0,
        criticalCount: 0,
        unreachableCount: 0,
        noSnapshotCount: 0,
      },
      topDegradedTargets: [],
      topSlowQueries: [],
      pendingApprovals: {
        pendingChanges: 0,
        pendingDataExports: 0,
        pendingQueryAccessRequests: 0,
        pendingDisclosureReveals: 0,
        totalPending: 0,
      },
      openIncidentsCount: 0,
      markdownPreview: "# Digest",
    };

    // @ts-expect-error actionHint.href must be non-null string
    const badHref: DBHealthFindingActionHint["href"] = null;
    // @ts-expect-error thresholdBytes must be non-null number
    const badThresholdBytes: DBHealthCapacityForecast["thresholdBytes"] = null;
    // @ts-expect-error workload lifecycleHref must be non-null string
    const badWorkloadHref: DBHealthWorkloadTableItem["lifecycleHref"] = null;
    // @ts-expect-error policyScopeKey must be DBHealthScoringScopeKey
    const badProfileScope: DBHealthProfileResponse["policyScopeKey"] = "custom:bad";
    // @ts-expect-error digest score drop overallScore must be non-null number
    const badDropScore: DBHealthDigestScoreDropItem["overallScore"] = null;
    // @ts-expect-error digest score drop grade must be DBHealthGrade
    const badDropGrade: DBHealthDigestScoreDropItem["grade"] = "Z";
    // @ts-expect-error digest capacity risk daysUntilThreshold must be non-null number
    const badRiskDays: DBHealthDigestCapacityRiskItem["daysUntilThreshold"] = null;

    expect(samplePolicyList.builtInDefault.scopeKey).toBe("default");
    void [
      sampleFinding,
      sampleForecast,
      sampleWorkloadItem,
      sampleEvent,
      sampleDrop,
      sampleRisk,
      backwardCompatibleDigest,
      badHref,
      badThresholdBytes,
      badWorkloadHref,
      badProfileScope,
      badDropScore,
      badDropGrade,
      badRiskDays,
    ];
  });
});
