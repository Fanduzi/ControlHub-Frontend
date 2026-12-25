import {
  type DBHealthActionKind,
  type DBHealthCapabilityStatus,
  type DBHealthDimensionScore,
  type DBHealthFinding,
  type DBHealthFindingActionHint,
} from "@/types/db-diagnostics";
import { formatBytes } from "./db-diag-badges";

export type HealthProfileTranslator = {
  (key: string, values?: Record<string, string | number>): string;
  has: (key: string) => boolean;
};

const KNOWN_ACTION_KINDS: ReadonlySet<DBHealthActionKind> = new Set([
  "draft_index_change",
  "draft_ddl_change",
  "open_pg_advisor",
  "inspect_workload",
  "inspect_lifecycle",
  "plan_archive_or_cleanup",
]);

const KNOWN_CAPABILITY_REASON_MAP: Readonly<Record<string, string>> = {
  "All scored health profile checks were denied by target database privileges.":
    "capabilityDescriptions.permission_denied",
  "No scored health profile dimensions succeeded against the target database.":
    "capabilityDescriptions.unavailable",
  "One or more diagnostic checks were permission-denied or unavailable; overall score reflects measurable dimensions only.":
    "capabilityDescriptions.partial",
  "Database health profile supports MySQL, TiDB, and PostgreSQL targets.":
    "capabilityDescriptions.unsupported",
  "No database diagnostic target is bound to this database instance.":
    "capabilityDescriptions.unconfigured",
  "Diagnostic target endpoint drifted from live CMDB host/port binding.":
    "capabilityDescriptions.drift",
  "Database diagnostic target is currently disabled.":
    "capabilityReasons.targetDisabled",
  "No health profile snapshot has been captured yet. Run a refresh or wait for the scheduled diagnostics sweep.":
    "capabilityReasons.noSnapshotYet",
};

const CHECK_KEY_ALIASES: Readonly<Record<string, string>> = {
  unused_index: "unused_indexes",
  redundant_index: "redundant_indexes",
};

const KNOWN_CHECK_REASON_MAP: Readonly<Record<string, string>> = {
  "TiDB uses TiKV LSM-tree storage; MySQL DATA_FREE fragmentation metrics do not apply.":
    "tidbLsmTreeUnsupported",
  "TiDB does not expose MySQL performance_schema.table_io_waits_summary_by_index_usage.":
    "tidbUnusedIndexesUnsupported",
  "Permission denied reading mysql.stats_meta.":
    "tidbStatsMetaPermissionDenied",
  "mysql.stats_meta or TIDB_TABLE_ID unavailable on this TiDB build.":
    "tidbStatsMetaUnsupported",
  "Unable to query TiDB stats_meta.": "tidbStatsMetaUnavailable",
  "Failed scanning TiDB stats_meta.": "tidbStatsMetaUnavailable",
  "Permission denied reading INFORMATION_SCHEMA.TIKV_REGION_STATUS.":
    "tidbRegionStatusPermissionDenied",
  "INFORMATION_SCHEMA.TIKV_REGION_STATUS unavailable (e.g. unistore or unsupported build).":
    "tidbRegionStatusUnsupported",
  "Unable to query TiKV region status.": "tidbRegionStatusUnavailable",
  "Failed scanning TiKV region status.": "tidbRegionStatusUnavailable",
  "Permission denied reading information_schema.TABLE_CONSTRAINTS.":
    "mysqlMissingPkPermissionDenied",
  "Unable to query tables without PRIMARY KEY.": "mysqlMissingPkUnavailable",
  "Failed scanning tables without PRIMARY KEY.": "mysqlMissingPkUnavailable",
  "Permission denied reading information_schema.TABLES.":
    "mysqlTablesPermissionDenied",
  "Unable to query information_schema.TABLES.": "mysqlTablesUnavailable",
  "Failed scanning information_schema.TABLES.": "mysqlTablesUnavailable",
  "Permission denied checking performance_schema.":
    "mysqlPerfSchemaPermissionDenied",
  "Unable to inspect performance_schema status.": "mysqlPerfSchemaUnavailable",
  "performance_schema is disabled on this MySQL instance.":
    "mysqlPerfSchemaDisabled",
  "Permission denied reading performance_schema.table_io_waits_summary_by_index_usage.":
    "mysqlUnusedIndexPermissionDenied",
  "Unused index telemetry unavailable on this server.":
    "mysqlUnusedIndexUnavailable",
  "Failed scanning unused indexes.": "mysqlUnusedIndexUnavailable",
  "Unused secondary indexes were detected via performance_schema, but mysql.innodb_index_stats was unreadable; unusedIndexMinMib threshold could not be evaluated.":
    "mysqlInnodbIndexStatsUnreadable",
  "One or more unused secondary indexes lacked mysql.innodb_index_stats size telemetry; unusedIndexMinMib threshold applied only where size was known.":
    "mysqlInnodbIndexStatsPartial",
  "Permission denied reading information_schema.STATISTICS.":
    "mysqlStatisticsPermissionDenied",
  "Unable to query information_schema.STATISTICS.":
    "mysqlStatisticsUnavailable",
  "Failed scanning information_schema.STATISTICS.":
    "mysqlStatisticsUnavailable",
  "Index catalog scan reached the 3,000 key-part limit; trailing incomplete index definitions were excluded.":
    "redundantIndexCatalogTruncated",
  "Permission denied reading auto_increment columns.":
    "mysqlAutoIncPermissionDenied",
  "Unable to query auto_increment saturation.": "mysqlAutoIncUnavailable",
  "Failed scanning auto_increment saturation.": "mysqlAutoIncUnavailable",
  "Skipped DDL capture because table size discovery did not succeed.":
    "schemaSnapshotSkippedSizeFailed",
  "Skipped DDL synthesis because table size discovery did not succeed.":
    "schemaSnapshotSkippedSizeFailed",
  "Permission denied executing SHOW CREATE TABLE on user tables.":
    "mysqlShowCreatePermissionDenied",
  "SHOW CREATE TABLE denied on one or more user tables.":
    "mysqlShowCreatePartial",
  "PostgreSQL track_counts is off; index scan statistics are disabled.":
    "pgTrackCountsOffUnused",
  "track_counts is off; dead-tuple bloat ratio is unavailable while table sizes are measured.":
    "pgTrackCountsOffBloat",
  "Permission denied reading pg_class / pg_stat_user_tables.":
    "pgTablesPermissionDenied",
  "Permission denied reading pg_index.": "pgIndexPermissionDenied",
  "Unable to query PostgreSQL table sizes.": "pgTablesUnavailable",
  "Unable to query PostgreSQL primary keys.": "pgPrimaryKeysUnavailable",
  "Unable to query PostgreSQL index definitions.": "pgIndexDefsUnavailable",
  "Permission denied reading pg_catalog.pg_sequences.":
    "pgSequencesPermissionDenied",
  "Unable to query PostgreSQL sequence headroom.": "pgSequencesUnavailable",
  "Permission denied reading pg_stat_user_indexes / pg_index.":
    "pgUnusedIndexPermissionDenied",
  "Unable to query PostgreSQL unused indexes.": "pgUnusedIndexUnavailable",
  "Permission denied reading pg_database XID wraparound age.":
    "pgXidPermissionDenied",
  "Unable to query PostgreSQL XID wraparound age.": "pgXidUnavailable",
  "Permission denied reading pg_catalog metadata for canonical DDL synthesis.":
    "pgDdlSynthesisPermissionDenied",
  "Canonical DDL synthesis denied on one or more user tables.":
    "pgDdlSynthesisPartial",
};

const KNOWN_CAPACITY_REASON_MAP: Readonly<Record<string, string>> = {
  "No table size snapshots captured yet.": "noSnapshots",
  "At least 2 size snapshots spanning >= 1 hour are required to project daily growth.":
    "needTwoSnapshots",
  "Elapsed snapshot span is under 1 hour; collecting additional samples before projecting daily growth.":
    "spanUnderOneHour",
  "Insufficient timestamp separation to fit storage growth trend.":
    "insufficientSeparation",
};

function readFiniteNumber(
  metrics: Record<string, unknown>,
  key: string,
): number | null {
  const val = metrics[key];
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function readNonEmptyString(
  metrics: Record<string, unknown>,
  key: string,
): string | null {
  const val = metrics[key];
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readStringList(
  metrics: Record<string, unknown>,
  key: string,
): string[] | null {
  const val = metrics[key];
  if (!Array.isArray(val)) return null;
  const parts = val
    .filter(
      (item): item is string | number | boolean =>
        typeof item === "string" ||
        typeof item === "number" ||
        typeof item === "boolean",
    )
    .map(String);
  return parts.length > 0 ? parts : null;
}

export function resolveHealthCapabilityDescription(
  status: DBHealthCapabilityStatus,
  rawReason: string | null | undefined,
  t: HealthProfileTranslator,
): string {
  const trimmed = (rawReason ?? "").trim();
  if (!trimmed) {
    return t(`capabilityDescriptions.${status}`);
  }
  const mappedKey = KNOWN_CAPABILITY_REASON_MAP[trimmed];
  if (mappedKey && t.has(mappedKey)) {
    return t(mappedKey);
  }
  return trimmed;
}

const KNOWN_DIMENSION_CLEAN_SUMMARY_MAP: Readonly<Record<string, string>> = {
  "Schema checks passed with no primary-key or auto-increment issues.":
    "dimensions.summaries.clean.schema_design",
  "Index hygiene checks passed with no unused or redundant indexes.":
    "dimensions.summaries.clean.index_hygiene",
  "Table size and bloat checks are within configured thresholds.":
    "dimensions.summaries.clean.storage_bloat",
  "Projected storage runway is within configured capacity limits.":
    "dimensions.summaries.clean.capacity_runway",
  "Runtime locks, replication, and transaction health are stable.":
    "dimensions.summaries.clean.runtime_stability",
};

const CANONICAL_DIMENSION_FINDINGS_RE =
  /^(\d+)\s+actionable finding\(s\) reducing dimension score by (\d+)\.$/;

const AUTO_INC_EXACT_PAIR_RE = /\((\d+)\s*\/\s*(\d+)\)\.?$/;

function extractAutoIncExactPair(
  summary: string | null | undefined,
): { current: string; max: string } | null {
  const trimmed = (summary ?? "").trim();
  if (!trimmed) return null;
  const match = trimmed.match(AUTO_INC_EXACT_PAIR_RE);
  if (!match?.[1] || !match[2]) return null;
  return { current: match[1], max: match[2] };
}

function formatExactIntegerDigits(digits: string): string {
  try {
    return BigInt(digits).toLocaleString();
  } catch {
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
}

export function resolveHealthDimensionSummary(
  dim: DBHealthDimensionScore,
  t: HealthProfileTranslator,
): string {
  const trimmed = (dim.summary ?? "").trim();

  const findingsMatch = trimmed.match(CANONICAL_DIMENSION_FINDINGS_RE);
  if (findingsMatch?.[1] && findingsMatch[2]) {
    return t("dimensions.summaries.findings", {
      count: Number(findingsMatch[1]),
      deduction: Number(findingsMatch[2]),
    });
  }

  const cleanKey = KNOWN_DIMENSION_CLEAN_SUMMARY_MAP[trimmed];
  if (cleanKey && t.has(cleanKey)) {
    return t(cleanKey);
  }

  if (
    trimmed === "Required telemetry checks were unavailable or unsupported."
  ) {
    if (dim.status === "permission_denied") {
      return t("dimensions.summaries.permissionDenied");
    }
    return t("dimensions.summaries.unavailable");
  }

  if (trimmed.length > 0) {
    return dim.summary;
  }

  if (dim.status === "permission_denied") {
    return t("dimensions.summaries.permissionDenied");
  }
  if (
    dim.status === "unavailable" ||
    dim.status === "unsupported" ||
    dim.score === null
  ) {
    return t("dimensions.summaries.unavailable");
  }
  if (dim.deduction > 0) {
    return t("dimensions.summaries.deducted", {
      deduction: dim.deduction,
    });
  }
  const fallbackCleanKey = `dimensions.summaries.clean.${dim.key}`;
  if (t.has(fallbackCleanKey)) {
    return t(fallbackCleanKey);
  }
  return dim.summary;
}

export function resolveHealthCheckLabel(
  checkKey: string,
  t: HealthProfileTranslator,
): string {
  const canonical = CHECK_KEY_ALIASES[checkKey] ?? checkKey;
  const i18nKey = `checks.labels.${canonical}`;
  return t.has(i18nKey) ? t(i18nKey) : checkKey;
}

export function resolveHealthCheckReason(
  rawReason: string | null | undefined,
  t: HealthProfileTranslator,
): string | null {
  const trimmed = (rawReason ?? "").trim();
  if (!trimmed) return null;
  const mapped = KNOWN_CHECK_REASON_MAP[trimmed];
  if (mapped) {
    const i18nKey = `checks.reasons.${mapped}`;
    if (t.has(i18nKey)) {
      return t(i18nKey);
    }
  }
  return trimmed;
}

export function resolveHealthCapacityReason(
  rawReason: string | null | undefined,
  t: HealthProfileTranslator,
): string | null {
  const trimmed = (rawReason ?? "").trim();
  if (!trimmed) return null;
  const mapped = KNOWN_CAPACITY_REASON_MAP[trimmed];
  if (mapped) {
    const i18nKey = `capacity.reasons.${mapped}`;
    if (t.has(i18nKey)) {
      return t(i18nKey);
    }
  }
  return trimmed;
}

export function resolveHealthActionLabel(
  actionHint: DBHealthFindingActionHint,
  t: HealthProfileTranslator,
): string {
  if (KNOWN_ACTION_KINDS.has(actionHint.kind)) {
    const key = `findings.actionKinds.${actionHint.kind}`;
    if (t.has(key)) {
      return t(key);
    }
  }
  return actionHint.label;
}

export function resolveHealthFindingTitle(
  finding: DBHealthFinding,
  t: HealthProfileTranslator,
): string {
  const metrics = finding.metrics ?? {};
  if (finding.code === "capacity_runway_risk") {
    const days = readFiniteNumber(metrics, "daysUntilThreshold");
    const total = readFiniteNumber(metrics, "totalStorageBytes");
    const threshold = readFiniteNumber(metrics, "thresholdBytes");
    const exceeded =
      days === null &&
      total !== null &&
      threshold !== null &&
      threshold > 0 &&
      total >= threshold;
    if (exceeded && t.has("findings.codes.capacity_runway_risk.titleExceeded")) {
      return t("findings.codes.capacity_runway_risk.titleExceeded");
    }
  }
  const key = `findings.codes.${finding.code}.title`;
  return t.has(key) ? t(key) : finding.title;
}

export function resolveHealthFindingSummary(
  finding: DBHealthFinding,
  t: HealthProfileTranslator,
): string {
  const metrics = finding.metrics ?? {};
  const tableRef = [finding.databaseName, finding.tableName]
    .filter(Boolean)
    .join(".");
  const objectRef = [finding.databaseName, finding.tableName, finding.objectName]
    .filter(Boolean)
    .join(".");

  switch (finding.code) {
    case "missing_primary_key": {
      if (tableRef && t.has("findings.codes.missing_primary_key.summary")) {
        return t("findings.codes.missing_primary_key.summary", {
          table: tableRef,
        });
      }
      return finding.summary;
    }

    case "auto_increment_saturation": {
      const pct = readFiniteNumber(metrics, "saturationPct");
      const current = readFiniteNumber(metrics, "currentValue");
      const max = readFiniteNumber(metrics, "maxValue");
      const columnType = readNonEmptyString(metrics, "columnType");
      if (
        objectRef &&
        pct !== null &&
        current !== null &&
        max !== null &&
        columnType &&
        t.has("findings.codes.auto_increment_saturation.summary")
      ) {
        let currentFormatted: string | null = null;
        let maxFormatted: string | null = null;
        if (Number.isSafeInteger(current) && Number.isSafeInteger(max)) {
          currentFormatted = current.toLocaleString();
          maxFormatted = max.toLocaleString();
        } else {
          const exactPair = extractAutoIncExactPair(finding.summary);
          if (exactPair) {
            currentFormatted = formatExactIntegerDigits(exactPair.current);
            maxFormatted = formatExactIntegerDigits(exactPair.max);
          }
        }
        if (currentFormatted !== null && maxFormatted !== null) {
          return t("findings.codes.auto_increment_saturation.summary", {
            object: objectRef,
            columnType,
            pct: pct.toFixed(2),
            current: currentFormatted,
            max: maxFormatted,
          });
        }
      }
      return finding.summary;
    }

    case "unused_index": {
      const index =
        readNonEmptyString(metrics, "indexName") ??
        (finding.objectName?.trim() || null);
      if (tableRef && index) {
        if (
          metrics.indexSizeKnown === false &&
          t.has("findings.codes.unused_index.summarySizeUnknown")
        ) {
          return t("findings.codes.unused_index.summarySizeUnknown", {
            index,
            table: tableRef,
          });
        }
        if (t.has("findings.codes.unused_index.summary")) {
          return t("findings.codes.unused_index.summary", {
            index,
            table: tableRef,
          });
        }
      }
      return finding.summary;
    }

    case "redundant_index": {
      const index = finding.objectName?.trim() || null;
      const coveredBy = readNonEmptyString(metrics, "coveredByIndex");
      const indexCols = readStringList(metrics, "indexColumns");
      const coveredCols = readStringList(metrics, "coveredByColumns");
      if (
        tableRef &&
        index &&
        coveredBy &&
        indexCols &&
        coveredCols &&
        t.has("findings.codes.redundant_index.summary")
      ) {
        return t("findings.codes.redundant_index.summary", {
          index,
          indexColumns: indexCols.join(", "),
          table: tableRef,
          coveredBy,
          coveredByColumns: coveredCols.join(", "),
        });
      }
      return finding.summary;
    }

    case "tidb_stale_stats": {
      const stalePct = readFiniteNumber(metrics, "stalePct");
      const modifyCount = readFiniteNumber(metrics, "modifyCount");
      const rowCount = readFiniteNumber(metrics, "rowCount");
      if (
        tableRef &&
        stalePct !== null &&
        modifyCount !== null &&
        rowCount !== null &&
        Number.isSafeInteger(modifyCount) &&
        Number.isSafeInteger(rowCount) &&
        t.has("findings.codes.tidb_stale_stats.summary")
      ) {
        return t("findings.codes.tidb_stale_stats.summary", {
          table: tableRef,
          stalePct: stalePct.toFixed(2),
          modifyCount: modifyCount.toLocaleString(),
          rowCount: rowCount.toLocaleString(),
        });
      }
      return finding.summary;
    }

    case "large_table": {
      const totalBytes = readFiniteNumber(metrics, "totalBytes");
      if (tableRef && totalBytes !== null) {
        const thresholdMatch = finding.summary.match(
          /exceeding the (\d+(?:\.\d+)?) GiB/i,
        );
        if (
          thresholdMatch?.[1] &&
          t.has("findings.codes.large_table.summaryWithThreshold")
        ) {
          return t("findings.codes.large_table.summaryWithThreshold", {
            table: tableRef,
            totalSize: formatBytes(totalBytes),
            threshold: thresholdMatch[1],
          });
        }
        if (t.has("findings.codes.large_table.summary")) {
          return t("findings.codes.large_table.summary", {
            table: tableRef,
            totalSize: formatBytes(totalBytes),
          });
        }
      }
      return finding.summary;
    }

    case "table_bloat_fragmentation": {
      const bloatPct = readFiniteNumber(metrics, "bloatRatioPct");
      const freeOrDead = readFiniteNumber(metrics, "freeOrDeadBytes");
      if (tableRef && bloatPct !== null) {
        if (
          freeOrDead !== null &&
          t.has("findings.codes.table_bloat_fragmentation.summaryWithReclaimable")
        ) {
          return t(
            "findings.codes.table_bloat_fragmentation.summaryWithReclaimable",
            {
              table: tableRef,
              bloatPct: bloatPct.toFixed(2),
              reclaimable: formatBytes(freeOrDead),
            },
          );
        }
        if (t.has("findings.codes.table_bloat_fragmentation.summary")) {
          return t("findings.codes.table_bloat_fragmentation.summary", {
            table: tableRef,
            bloatPct: bloatPct.toFixed(2),
          });
        }
      }
      return finding.summary;
    }

    case "tidb_mvcc_or_region_skew": {
      const regionCount = readFiniteNumber(metrics, "regionCount");
      const emptyRegionCount = readFiniteNumber(metrics, "emptyRegionCount");
      if (
        tableRef &&
        regionCount !== null &&
        emptyRegionCount !== null &&
        t.has("findings.codes.tidb_mvcc_or_region_skew.summary")
      ) {
        return t("findings.codes.tidb_mvcc_or_region_skew.summary", {
          table: tableRef,
          regionCount: regionCount.toLocaleString(),
          emptyRegionCount: emptyRegionCount.toLocaleString(),
        });
      }
      return finding.summary;
    }

    case "capacity_runway_risk": {
      const days = readFiniteNumber(metrics, "daysUntilThreshold");
      const current = readFiniteNumber(metrics, "totalStorageBytes");
      const threshold = readFiniteNumber(metrics, "thresholdBytes");
      if (days !== null) {
        if (
          threshold !== null &&
          t.has("findings.codes.capacity_runway_risk.summaryProjected")
        ) {
          return t("findings.codes.capacity_runway_risk.summaryProjected", {
            threshold: formatBytes(threshold),
            days: days.toLocaleString(),
          });
        }
        if (
          t.has(
            "findings.codes.capacity_runway_risk.summaryProjectedNoThreshold",
          )
        ) {
          return t(
            "findings.codes.capacity_runway_risk.summaryProjectedNoThreshold",
            { days: days.toLocaleString() },
          );
        }
      }
      if (
        current !== null &&
        threshold !== null &&
        t.has("findings.codes.capacity_runway_risk.summaryExceeded")
      ) {
        return t("findings.codes.capacity_runway_risk.summaryExceeded", {
          current: formatBytes(current),
          threshold: formatBytes(threshold),
        });
      }
      return finding.summary;
    }

    case "pg_xid_wraparound": {
      const xidAge = readFiniteNumber(metrics, "xidAge");
      const xidPct = readFiniteNumber(metrics, "xidWraparoundPct");
      if (
        xidAge !== null &&
        xidPct !== null &&
        t.has("findings.codes.pg_xid_wraparound.summary")
      ) {
        return t("findings.codes.pg_xid_wraparound.summary", {
          pct: xidPct.toFixed(2),
          xidAge: xidAge.toLocaleString(),
        });
      }
      return finding.summary;
    }

    case "replication_or_lock_instability": {
      const rawStatus = readNonEmptyString(metrics, "diagnosticStatus");
      if (
        rawStatus &&
        t.has("findings.codes.replication_or_lock_instability.summary")
      ) {
        const statusKey = `findings.runtimeStatuses.${rawStatus.toLowerCase()}`;
        const statusLabel = t.has(statusKey) ? t(statusKey) : rawStatus;
        return t("findings.codes.replication_or_lock_instability.summary", {
          status: statusLabel,
        });
      }
      return finding.summary;
    }

    default:
      return finding.summary;
  }
}

export function formatLocalizedMetricBadge(
  key: string,
  value: unknown,
  t: HealthProfileTranslator,
  finding?: DBHealthFinding,
): string | null {
  if (value === null || value === undefined) return null;
  const labelKey = `findings.metricLabels.${key}`;
  const label = t.has(labelKey) ? t(labelKey) : key;

  if (typeof value === "boolean") {
    const valText = value
      ? t("findings.metricValues.yes")
      : t("findings.metricValues.no");
    return `${label}: ${valText}`;
  }
  if (typeof value === "string") {
    if (key === "diagnosticStatus") {
      const statusKey = `findings.runtimeStatuses.${value.trim().toLowerCase()}`;
      const statusLabel = t.has(statusKey) ? t(statusKey) : value;
      return `${label}: ${statusLabel}`;
    }
    return `${label}: ${value}`;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const lower = key.toLowerCase();
    if (lower.includes("bytes")) {
      return `${label}: ${formatBytes(value)}`;
    }
    if (lower.includes("pct") || lower.includes("ratio")) {
      return `${label}: ${value.toFixed(1)}%`;
    }
    if (key === "replicationLagMs" || key === "maxLockWaitMs") {
      if (Math.abs(value) > Number.MAX_SAFE_INTEGER) return null;
      return `${label}: ${value.toLocaleString()} ms`;
    }
    if (key === "daysUntilThreshold") {
      if (Math.abs(value) > Number.MAX_SAFE_INTEGER) return null;
      return `${label}: ${t("capacity.runwayDays", { days: value })}`;
    }
    if (Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      if (
        finding?.code === "auto_increment_saturation" &&
        (key === "currentValue" || key === "maxValue")
      ) {
        const exactPair = extractAutoIncExactPair(finding.summary);
        if (exactPair) {
          const exactDigits =
            key === "currentValue" ? exactPair.current : exactPair.max;
          return `${label}: ${formatExactIntegerDigits(exactDigits)}`;
        }
      }
      return null;
    }
    return `${label}: ${value.toLocaleString()}`;
  }
  if (Array.isArray(value)) {
    const parts = value.filter(
      (item): item is string | number | boolean =>
        typeof item === "string" ||
        typeof item === "number" ||
        typeof item === "boolean",
    );
    if (parts.length > 0) {
      return `${label}: ${parts.join(", ")}`;
    }
  }
  return null;
}
