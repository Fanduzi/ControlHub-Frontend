import fs from "node:fs";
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

import {
  buildThrottleUpdatePayload,
  resolveThrottleBatchBounds,
} from "@/components/changes/sql-execution/sql-exec-telemetry-views";
import {
  ARCHIVE_WHERE_MAX_UTF8_BYTES,
  clearPendingSqlExecPlanDraft,
  consumePendingChangeSql,
  consumePendingSqlExecPlanDraft,
  readPendingSqlExecPlanDraft,
  savePendingChangeSql,
  savePendingSqlExecPlanDraft,
  utf8ByteLength,
} from "@/lib/byoa-sql-handoff";
import {
  dbDiagnosticsQueryKeys,
  estimateDBArchive,
  getDBClusterMaintenanceLock,
  scanDBGhostOrphans,
} from "@/services/db-diagnostics";
import {
  DB_GHOST_ORPHAN_INELIGIBLE_REASONS,
  type DBArchiveEstimateResponse,
  type DBClusterMaintenanceLockInfo,
  type DBGhostOrphanItem,
  type DBGhostOrphanScanResponse,
} from "@/types/db-diagnostics";
import {
  DDL_RUNNER_MODES,
  getCompatibleModesForEngine,
  getRolloutCompatibleModesForEngine,
  isDmlExecutionMode,
  isRolloutCompatibleMode,
  SQL_EXEC_MODES,
  SQL_EXEC_THROTTLE_REASONS,
  SQL_ROLLOUT_COMPATIBLE_MODES,
  type SQLExecArchivePlanBounds,
  type SQLExecPlanStep,
  type SQLExecThrottleReason,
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

    // Plan-specific AIMD [minBatchSize, maxBatchSize] bounds override outer 10..10000 range
    expect(
      resolveThrottleBatchBounds("throttled_archive", {
        minBatchSize: 50,
        maxBatchSize: 2000,
      }),
    ).toEqual({ minBatch: 50, maxBatch: 2000 });

    expect(
      buildThrottleUpdatePayload(
        { batchSize: "3000" },
        { batchSize: 500, sleepMs: 100, maxLagMs: 2000 },
        false,
        "throttled_archive",
        { minBatchSize: 50, maxBatchSize: 2000 },
      ),
    ).toEqual({
      ok: false,
      errorKey: "throttleValidationError",
    });

    expect(
      buildThrottleUpdatePayload(
        { batchSize: "49" },
        { batchSize: 500, sleepMs: 100, maxLagMs: 2000 },
        false,
        "throttled_archive",
        { minBatchSize: 50, maxBatchSize: 2000 },
      ),
    ).toEqual({
      ok: false,
      errorKey: "throttleValidationError",
    });

    expect(
      buildThrottleUpdatePayload(
        { batchSize: "2000" },
        { batchSize: 500, sleepMs: 100, maxLagMs: 2000 },
        false,
        "throttled_archive",
        { minBatchSize: 50, maxBatchSize: 2000 },
      ),
    ).toEqual({
      ok: true,
      payload: { action: "throttle_update", batchSize: 2000 },
    });
  });

  it("P1 #1: preserves full 4,017-byte and exact 8,192-byte UTF-8 archive predicates without silent truncation and rejects 8,193-byte predicates", () => {
    const scope = "u:7";
    const predicate4017 = `${"id < 100".padEnd(4000, " ")}AND tenant_id = 7`;
    expect(utf8ByteLength(predicate4017)).toBe(4017);

    expect(
      savePendingChangeSql(
        `DELETE FROM \`shop_demo\`.\`orders\` WHERE ${predicate4017}`,
        scope,
        {
          source: "maintenance_archive",
          engine: "mysql",
          targetId: 102,
          database: "shop_demo",
          changeType: "database_dml",
          executionKind: "managed_sql",
          executionMode: "throttled_archive",
          archiveDraft: {
            archiveAction: "copy_then_delete",
            archiveTargetTable: "orders_archive",
            tableName: "orders",
            wherePredicate: predicate4017,
          },
        },
      ),
    ).toBe(true);
    const consumed4017 = consumePendingChangeSql(scope);
    expect(consumed4017?.changeMeta?.archiveDraft?.wherePredicate).toBe(
      predicate4017,
    );
    expect(consumed4017?.changeMeta?.archiveDraft?.wherePredicate).toContain(
      "AND tenant_id = 7",
    );

    // Multibyte UTF-8 at exact 8,192-byte boundary (2,725 × 3B Chinese chars + prefix = 8,192 bytes)
    const multibytePrefix = "note = '";
    const multibyteSuffix = "' AND tenant_id = 7";
    const remainingForHan =
      ARCHIVE_WHERE_MAX_UTF8_BYTES -
      utf8ByteLength(multibytePrefix) -
      utf8ByteLength(multibyteSuffix);
    const hanCount = Math.floor(remainingForHan / 3);
    const asciiPad = remainingForHan - hanCount * 3;
    const predicate8192 = `${multibytePrefix}${"订".repeat(hanCount)}${"a".repeat(asciiPad)}${multibyteSuffix}`;
    expect(utf8ByteLength(predicate8192)).toBe(8192);

    expect(
      savePendingSqlExecPlanDraft(88, scope, {
        executionMode: "throttled_archive",
        database: "shop_demo",
        archiveDraft: {
          archiveAction: "copy_then_delete",
          archiveTargetTable: "orders_archive",
          tableName: "orders",
          wherePredicate: predicate8192,
        },
      }),
    ).toBe(true);
    const read8192 = readPendingSqlExecPlanDraft(88, scope);
    expect(read8192?.archiveDraft?.wherePredicate).toBe(predicate8192);
    expect(read8192?.archiveDraft?.wherePredicate.endsWith("AND tenant_id = 7")).toBe(
      true,
    );
    clearPendingSqlExecPlanDraft(88, scope);

    // 8,193 UTF-8 bytes MUST be rejected cleanly without truncating or storing partial metadata
    const predicate8193 = `${predicate8192}1`;
    expect(utf8ByteLength(predicate8193)).toBe(8193);

    expect(
      savePendingChangeSql(
        `DELETE FROM \`shop_demo\`.\`orders\` WHERE ${predicate8193}`,
        scope,
        {
          source: "maintenance_archive",
          executionMode: "throttled_archive",
          archiveDraft: {
            archiveAction: "purge",
            tableName: "orders",
            wherePredicate: predicate8193,
          },
        },
      ),
    ).toBe(false);
    expect(consumePendingChangeSql(scope)).toBeNull();

    expect(
      savePendingSqlExecPlanDraft(89, scope, {
        executionMode: "throttled_archive",
        database: "shop_demo",
        archiveDraft: {
          archiveAction: "purge",
          tableName: "orders",
          wherePredicate: predicate8193,
        },
      }),
    ).toBe(false);
    expect(readPendingSqlExecPlanDraft(89, scope)).toBeNull();
  });

  it("P1 #3: readPendingSqlExecPlanDraft is non-destructive until explicitly cleared and reports storage failures", () => {
    const scope = "u:7";
    expect(
      savePendingSqlExecPlanDraft(77, scope, {
        executionMode: "throttled_archive",
        database: "shop_demo",
        archiveDraft: {
          archiveAction: "copy_then_delete",
          archiveTargetTable: "orders_archive",
          tableName: "orders",
          wherePredicate: "id < 100",
        },
      }),
    ).toBe(true);

    // Reading twice (e.g. reload / remount before compile) preserves the draft
    expect(readPendingSqlExecPlanDraft(77, scope)?.archiveDraft?.archiveAction).toBe(
      "copy_then_delete",
    );
    expect(readPendingSqlExecPlanDraft(77, scope)?.archiveDraft?.archiveTargetTable).toBe(
      "orders_archive",
    );

    // Explicit clear removes the draft
    clearPendingSqlExecPlanDraft(77, scope);
    expect(readPendingSqlExecPlanDraft(77, scope)).toBeNull();

    // Storage failure returns false cleanly
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementationOnce(() => {
        throw new Error("QuotaExceededError");
      });
    try {
      expect(
        savePendingSqlExecPlanDraft(78, scope, {
          executionMode: "throttled_archive",
          database: "shop_demo",
          archiveDraft: {
            archiveAction: "copy_then_delete",
            archiveTargetTable: "orders_archive",
            tableName: "orders",
            wherePredicate: "id < 100",
          },
        }),
      ).toBe(false);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("P2 #9 & #12: excludes maintenance modes from rollout compatibility and aligns closed enums & 29-field SQLExecPlanStep with OpenAPI", () => {
    // Rollout compatibility excludes throttled_archive & ghost_orphan_cleanup on every engine
    expect(isRolloutCompatibleMode("throttled_archive")).toBe(false);
    expect(isRolloutCompatibleMode("ghost_orphan_cleanup")).toBe(false);
    expect(SQL_ROLLOUT_COMPATIBLE_MODES).not.toContain("throttled_archive");
    expect(SQL_ROLLOUT_COMPATIBLE_MODES).not.toContain("ghost_orphan_cleanup");
    for (const engine of ["mysql", "tidb", "postgresql"] as const) {
      const rolloutModes = getRolloutCompatibleModesForEngine(engine);
      expect(rolloutModes).not.toContain("throttled_archive");
      expect(rolloutModes).not.toContain("ghost_orphan_cleanup");
      expect(rolloutModes.length).toBeGreaterThan(0);
    }

    // Closed cross-contract enum cardinalities
    expect(SQL_EXEC_THROTTLE_REASONS).toHaveLength(13);
    expect(new Set<SQLExecThrottleReason>(SQL_EXEC_THROTTLE_REASONS)).toEqual(
      new Set([
        "replica_lag",
        "threads_running",
        "batch_latency",
        "lag_hold",
        "manual_override",
        "healthy_recovery",
        "change_freeze_active",
        "control_plane_poll_failed",
        "paused_by_operator",
        "cancelled_by_operator",
        "replica_lag_unavailable",
        "replica_lag_unmeasured",
        "replica_lag_exceeded",
      ]),
    );
    expect(DB_GHOST_ORPHAN_INELIGIBLE_REASONS).toHaveLength(7);
    expect(new Set(DB_GHOST_ORPHAN_INELIGIBLE_REASONS)).toEqual(
      new Set([
        "active_controlhub_execution",
        "active_db_session_or_mdl",
        "recent_ghc_heartbeat",
        "cooldown_not_elapsed",
        "unknown_update_time",
        "paired_table_active",
        "activity_probe_failed",
      ]),
    );

    // Full 29-field SQLExecPlanStep parity fixture
    const fullStep: Required<SQLExecPlanStep> = {
      ordinal: 1,
      kind: "throttled_archive",
      dmlKind: "delete",
      ddlSubKind: "drop_table",
      databaseName: "shop_demo",
      schemaName: "public",
      tableName: "orders",
      objectName: "orders",
      storageEngine: "InnoDB",
      pkColumn: "id",
      pkType: "int64",
      modifiedColumns: ["status"],
      modifiedColumnTypes: { status: "varchar(32)" },
      wherePredicate: "id < 100",
      setClause: "",
      algorithmClause: "",
      lockClause: "",
      ghostAlterClause: "",
      lockSelectSql: "SELECT id FROM orders WHERE id < 100 FOR UPDATE",
      copySqlTemplate: "INSERT IGNORE INTO orders_archive SELECT * FROM orders WHERE id IN (?)",
      applySqlTemplate: "DELETE FROM orders WHERE id IN (?)",
      archiveAction: "copy_then_delete",
      archiveTargetTable: "orders_archive",
      baseTableName: "orders",
      orphanSuffix: "gho",
      estimatedRows: 12000,
      sizeBytes: 52428800,
      requiresPreDrain: true,
      renderedSql: "DELETE FROM `shop_demo`.`orders` WHERE id < 100",
    };
    expect(Object.keys(fullStep)).toHaveLength(29);

    // Tightened archive bounds, lock, estimate, and ghost scan shapes compile cleanly
    const archiveBounds: SQLExecArchivePlanBounds = {
      archiveAction: "copy_then_delete",
      archiveTargetTable: "orders_archive",
      tableName: "orders",
      pkColumn: "id",
      estimatedRows: 12000,
      indexUsed: null,
      minBatchSize: 50,
      maxBatchSize: 2000,
      targetBatchLatencyMs: 250,
      maxThreadsRunning: 40,
    };
    expect(archiveBounds.indexUsed).toBeNull();

    const lockInfo: DBClusterMaintenanceLockInfo = {
      id: 1,
      clusterLockKey: "cluster:100",
      lockState: "active",
      executionMode: "throttled_archive",
      holderExecutionId: 42,
      holderExecutionKey: "SQLEXEC-000042",
      holderChangeRequestId: 88,
      holderChangeKey: "CHG-000088",
      holderTargetResourceId: 102,
      holderTargetDisplayName: "Shop MySQL",
      holderRestricted: false,
      acquiredAt: "2026-12-25T10:00:00Z",
      updatedAt: "2026-12-25T10:01:00Z",
    };
    expect(lockInfo.executionMode).toBe("throttled_archive");

    const ghostItem: DBGhostOrphanItem = {
      databaseName: "shop_demo",
      tableName: "_orders_gho",
      baseTableName: "orders",
      suffix: "gho",
      estimatedRows: 100,
      sizeBytes: 16384,
      createdAt: null,
      updatedAt: null,
      idleHours: 0,
      activeMigrationDetected: true,
      activeMigrationReason: "activity_probe_failed",
      cooldownSatisfied: false,
      eligibleForCleanup: false,
      requiresPreDrain: false,
      ineligibleReason: "activity_probe_failed",
    };
    const ghostScan: DBGhostOrphanScanResponse = {
      resourceId: 102,
      engine: "mysql",
      clusterLockKey: "cluster:100",
      minCooldownHours: 24,
      scannedAt: "2026-12-25T10:00:00Z",
      totalOrphans: 1,
      eligibleCount: 0,
      totalReclaimableBytes: 0,
      items: [ghostItem],
    };
    expect(ghostScan.engine).toBe("mysql");

    const estimateResp: DBArchiveEstimateResponse = {
      resourceId: 102,
      engine: "mysql",
      databaseName: "shop_demo",
      schemaName: "",
      tableName: "orders",
      pkColumn: "id",
      pkType: "bigint",
      archiveAction: "purge",
      archiveTargetTable: "",
      safe: false,
      rejectionReasons: ["full_table_scan"],
      warnings: ["purge_irreversible"],
      estimatedRows: 50000,
      indexUsed: "",
      accessType: "ALL",
      fullTableScan: true,
      recommendedBatchSize: 500,
      recommendedSleepMs: 100,
      suggestedSql: "",
    };
    expect(estimateResp.engine).toBe("mysql");

    // Verify exact SQLExecPlanStep property set against OpenAPI YAML when available
    const openapiPath = process.env.CONTROLHUB_OPENAPI_PATH;
    if (openapiPath && fs.existsSync(openapiPath)) {
      const yaml = fs.readFileSync(openapiPath, "utf8");
      const stepMatch = yaml.match(
        /    SQLExecPlanStep:\n[\s\S]*?      properties:\n([\s\S]*?)\n    SQLExecExternalAuditSummary:/,
      );
      expect(stepMatch).not.toBeNull();
      const oasProps = Array.from(
        stepMatch![1]!.matchAll(/^        ([a-zA-Z0-9_]+):$/gm),
        (m) => m[1]!,
      );
      expect(new Set(oasProps)).toEqual(new Set(Object.keys(fullStep)));
    }
  });
});
