import { beforeEach, describe, expect, it, vi } from "vitest";

const { apiClientMock } = vi.hoisted(() => ({
  apiClientMock: vi.fn(),
}));

vi.mock("@/services/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api-client")>();
  return {
    ...actual,
    apiClient: (...args: unknown[]) => apiClientMock(...args),
  };
});

import { buildThrottleUpdatePayload } from "@/components/changes/sql-execution/sql-exec-telemetry-views";
import {
  consumePendingChangeSql,
  consumePendingSqlExecPlanDraft,
  savePendingChangeSql,
  savePendingSqlExecPlanDraft,
} from "@/lib/byoa-sql-handoff";
import {
  dbDiagnosticsQueryKeys,
  estimateDBArchive,
  getDBClusterMaintenanceLock,
  scanDBGhostOrphans,
} from "@/services/db-diagnostics";
import {
  DDL_RUNNER_MODES,
  getCompatibleModesForEngine,
  isDmlExecutionMode,
  SQL_EXEC_MODES,
} from "@/types/sql-execution";

describe("v1.24.0 Types, Services & Handoff Contracts — Cluster Lock, Archive & gh-ost Orphan Cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    apiClientMock.mockResolvedValue({});
  });

  it("defines the closed 10-value SQL_EXEC_MODES enum and exact engine compatibility without polluting DML or DDL_RUNNER_MODES", () => {
    expect(SQL_EXEC_MODES).toHaveLength(10);
    expect(SQL_EXEC_MODES).toContain("throttled_archive");
    expect(SQL_EXEC_MODES).toContain("ghost_orphan_cleanup");

    expect(getCompatibleModesForEngine("mysql")).toContain("throttled_archive");
    expect(getCompatibleModesForEngine("mysql")).toContain(
      "ghost_orphan_cleanup",
    );
    expect(getCompatibleModesForEngine("tidb")).toContain("throttled_archive");
    expect(getCompatibleModesForEngine("tidb")).not.toContain(
      "ghost_orphan_cleanup",
    );
    expect(getCompatibleModesForEngine("postgresql")).toContain(
      "throttled_archive",
    );
    expect(getCompatibleModesForEngine("postgresql")).not.toContain(
      "ghost_orphan_cleanup",
    );

    expect(isDmlExecutionMode("throttled_archive")).toBe(false);
    expect(isDmlExecutionMode("ghost_orphan_cleanup")).toBe(false);
    expect(DDL_RUNNER_MODES as readonly string[]).not.toContain(
      "throttled_archive",
    );
    expect(DDL_RUNNER_MODES as readonly string[]).not.toContain(
      "ghost_orphan_cleanup",
    );
  });

  it("calls Cluster Maintenance Lock, Archive Estimate, and gh-ost Orphan Scan endpoints with AbortSignal and validation", async () => {
    const controller = new AbortController();

    await getDBClusterMaintenanceLock(102, { signal: controller.signal });
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/databases/102/maintenance-lock",
      { signal: controller.signal },
    );

    await estimateDBArchive(
      102,
      {
        execCredentialId: 7,
        databaseName: "shop_demo",
        tableName: "orders",
        wherePredicate: "created_at < '2025-01-01 00:00:00'",
        archiveAction: "copy_then_delete",
        archiveTargetTable: "orders_archive",
      },
      { signal: controller.signal },
    );
    const [estPath, estOpts] = apiClientMock.mock.lastCall!;
    expect(estPath).toBe("/databases/102/maintenance/archive-estimate");
    expect(estOpts.method).toBe("POST");
    expect(estOpts.signal).toBe(controller.signal);
    expect(JSON.parse(estOpts.body)).toEqual({
      execCredentialId: 7,
      databaseName: "shop_demo",
      tableName: "orders",
      wherePredicate: "created_at < '2025-01-01 00:00:00'",
      archiveAction: "copy_then_delete",
      archiveTargetTable: "orders_archive",
    });

    await scanDBGhostOrphans(102, undefined, { signal: controller.signal });
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/databases/102/maintenance/ghost-orphans",
      { signal: controller.signal },
    );

    await scanDBGhostOrphans(
      102,
      { cooldownHours: 48 },
      { signal: controller.signal },
    );
    expect(apiClientMock).toHaveBeenLastCalledWith(
      "/databases/102/maintenance/ghost-orphans?cooldownHours=48",
      { signal: controller.signal },
    );

    expect(() => getDBClusterMaintenanceLock(0)).toThrow();
    expect(() => scanDBGhostOrphans(102, { cooldownHours: 12 })).toThrow();
    expect(() => scanDBGhostOrphans(102, { cooldownHours: 721 })).toThrow();

    expect(dbDiagnosticsQueryKeys.maintenanceLock(102)).toEqual([
      "db-diagnostics",
      "target",
      102,
      "maintenance-lock",
    ]);
    expect(dbDiagnosticsQueryKeys.ghostOrphans(102, 48)).toEqual([
      "db-diagnostics",
      "target",
      102,
      "ghost-orphans",
      48,
    ]);
  });

  it("round-trips scoped archiveDraft and ghostCleanupDraft handoffs and sanitizes invalid orphan table names", () => {
    const scope = "u:7";

    expect(
      savePendingChangeSql("DELETE FROM `shop_demo`.`orders` WHERE id < 100", scope, {
        source: "maintenance_archive",
        engine: "mysql",
        targetId: 102,
        database: "shop_demo",
        changeType: "database_dml",
        executionKind: "managed_sql",
        executionMode: "throttled_archive",
        archiveDraft: {
          execCredentialId: 9,
          archiveAction: "copy_then_delete",
          archiveTargetTable: "orders_archive",
          tableName: "orders",
          wherePredicate: "id < 100",
          recommendedBatchSize: 500,
          recommendedSleepMs: 100,
          estimatedRows: 12000,
          indexUsed: "PRIMARY",
        },
      }),
    ).toBe(true);

    // Wrong actor scope cannot consume another operator's draft
    expect(consumePendingChangeSql("u:99")).toBeNull();
    const consumedArchive = consumePendingChangeSql(scope);
    expect(consumedArchive?.changeMeta?.executionMode).toBe("throttled_archive");
    expect(consumedArchive?.changeMeta?.archiveDraft).toMatchObject({
      execCredentialId: 9,
      archiveAction: "copy_then_delete",
      archiveTargetTable: "orders_archive",
      tableName: "orders",
      wherePredicate: "id < 100",
    });

    // Ghost cleanup plan draft filters out non-orphan table names
    expect(
      savePendingSqlExecPlanDraft(55, scope, {
        executionMode: "ghost_orphan_cleanup",
        database: "shop_demo",
        ghostCleanupDraft: {
          tables: [
            { databaseName: "shop_demo", tableName: "_orders_gho" },
            { databaseName: "shop_demo", tableName: "orders" }, // invalid, must be dropped
            { databaseName: "shop_demo", tableName: "_orders_ghc" },
          ],
          minCooldownHours: 48,
          drainLargeTables: true,
          drainBatchSize: 2000,
          drainSleepMs: 100,
        },
      }),
    ).toBe(true);

    const consumedGhost = consumePendingSqlExecPlanDraft(55, scope);
    expect(consumedGhost?.executionMode).toBe("ghost_orphan_cleanup");
    expect(consumedGhost?.ghostCleanupDraft?.tables).toEqual([
      { databaseName: "shop_demo", tableName: "_orders_gho" },
      { databaseName: "shop_demo", tableName: "_orders_ghc" },
    ]);
    expect(consumedGhost?.ghostCleanupDraft?.minCooldownHours).toBe(48);
  });

  it("supports AIMD 10..10000 batch bounds in buildThrottleUpdatePayload for throttled_archive", () => {
    const archiveRes = buildThrottleUpdatePayload(
      { batchSize: "50" },
      { batchSize: 500, sleepMs: 100, maxLagMs: 2000 },
      false,
      "throttled_archive",
    );
    expect(archiveRes).toEqual({
      ok: true,
      payload: { action: "throttle_update", batchSize: 50 },
    });

    const dmlRes = buildThrottleUpdatePayload(
      { batchSize: "50" },
      { batchSize: 500, sleepMs: 100, maxLagMs: 2000 },
      false,
      "dml_batched",
    );
    expect(dmlRes).toEqual({
      ok: false,
      errorKey: "throttleValidationError",
    });
  });
});
