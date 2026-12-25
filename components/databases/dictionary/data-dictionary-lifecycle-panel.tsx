"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FileCode2,
  GitCommitHorizontal,
  HardDrive,
  Info,
  Lock,
  Network,
  RefreshCw,
  Shield,
  Wrench,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { formatBytes, formatPct } from "@/components/db-diagnostics/db-diag-badges";
import {
  formatDateTimeSafe,
  normalizeSafeInternalHref,
} from "@/components/db-diagnostics/db-workload-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  getDatabaseTableLifecycle,
} from "@/services/db-diagnostics";
import {
  DB_TABLE_LIFECYCLE_EVENT_TYPES,
  isPostgresDiagEngine,
  type DBHealthCapabilityStatus,
  type DBTableLifecycleEvent,
  type DBTableLifecycleEventType,
  type DBTableLifecycleResponse,
  type DBTableLifecycleSchemaVersion,
  type DBTableLifecycleStoragePoint,
} from "@/types/db-diagnostics";

type LifecycleTranslator = {
  (key: string, values?: Record<string, string | number>): string;
  has: (key: string) => boolean;
};

const KNOWN_LIFECYCLE_CAPABILITY_REASONS: Readonly<Record<string, string>> = {
  "Single-table lifecycle timeline supports MySQL, TiDB, and PostgreSQL targets.":
    "capabilityReasons.unsupportedEngine",
  "No database diagnostic target is bound; showing governance history and upstream blast radius only.":
    "capabilityReasons.unconfiguredTarget",
  "Database diagnostic target is disabled; showing persisted lifecycle history.":
    "capabilityReasons.disabledTarget",
  "Diagnostic target endpoint drifted from live CMDB profile.":
    "capabilityReasons.driftedTarget",
  "Permission denied executing SHOW CREATE TABLE during single-table refresh.":
    "capabilityReasons.mysqlDdlDenied",
  "Unable to capture SHOW CREATE TABLE DDL during single-table refresh.":
    "capabilityReasons.mysqlDdlUnavailable",
  "Permission denied reading pg_catalog metadata for canonical DDL synthesis during single-table refresh.":
    "capabilityReasons.pgDdlDenied",
  "Unable to synthesize canonical PostgreSQL DDL during single-table refresh.":
    "capabilityReasons.pgDdlUnavailable",
  "Failed to normalize captured table DDL during single-table refresh.":
    "capabilityReasons.ddlNormalizeFailed",
  "Live DDL capture returned empty output during single-table refresh.":
    "capabilityReasons.ddlEmpty",
};

function resolveLifecycleCapabilityReason(
  rawReason: string | null | undefined,
  t: LifecycleTranslator,
): string | null {
  const trimmed = (rawReason ?? "").trim();
  if (!trimmed) return null;
  const mappedKey = KNOWN_LIFECYCLE_CAPABILITY_REASONS[trimmed];
  if (mappedKey && t.has(mappedKey)) {
    return t(mappedKey);
  }
  const truncMatch = trimmed.match(
    /^Showing the latest (\d+) schema version\(s\) within the bounded lifecycle payload limit\.$/,
  );
  if (truncMatch?.[1] && t.has("capabilityReasons.versionsTruncated")) {
    return t("capabilityReasons.versionsTruncated", {
      count: Number(truncMatch[1]),
    });
  }
  return trimmed;
}

function resolveLifecycleStatusLabel(
  status: string,
  t: LifecycleTranslator,
): string {
  const normalized = status.trim().toLowerCase();
  const canonical = normalized === "canceled" ? "cancelled" : normalized;
  const key = `events.statuses.${canonical}`;
  return t.has(key) ? t(key) : status;
}

function resolveLifecycleChangeTypeLabel(
  changeType: string,
  t: LifecycleTranslator,
): string {
  const normalized = changeType.trim().toLowerCase();
  const key = `events.changeTypes.${normalized}`;
  return t.has(key) ? t(key) : changeType;
}

function resolveLifecycleRiskLabel(
  risk: string,
  t: LifecycleTranslator,
): string {
  const normalized = risk.trim().toLowerCase();
  const key = `events.riskLevels.${normalized}`;
  return t.has(key) ? t(key) : risk;
}

function resolveLifecycleEventTitle(
  ev: DBTableLifecycleEvent,
  schemaVersion: DBTableLifecycleSchemaVersion | undefined,
  t: LifecycleTranslator,
): string {
  const trimmed = ev.title.trim();
  if (ev.eventType === "schema_change") {
    const baselineMatch = trimmed.match(/^Schema v(\d+) captured$/);
    if (baselineMatch?.[1] && t.has("events.schemaTitleBaseline")) {
      return t("events.schemaTitleBaseline", {
        version: schemaVersion?.versionNumber ?? Number(baselineMatch[1]),
      });
    }
    const changedMatch = trimmed.match(
      /^Schema v(\d+) \(\+(\d+) \/ -(\d+) lines\)$/,
    );
    if (changedMatch?.[1] && t.has("events.schemaTitleChanged")) {
      return t("events.schemaTitleChanged", {
        version: schemaVersion?.versionNumber ?? Number(changedMatch[1]),
        added: schemaVersion?.addedLines ?? Number(changedMatch[2]),
        removed: schemaVersion?.removedLines ?? Number(changedMatch[3]),
      });
    }
    return ev.title;
  }

  if (ev.eventType === "sql_change" || ev.eventType === "sql_rollout") {
    const keyMatch = trimmed.match(
      /^([A-Z]+-\d+)\s*·\s*([a-z0-9_]+)\s*\(([a-z0-9_]+)\)$/,
    );
    if (keyMatch && t.has("events.sqlChangeTitle")) {
      return t("events.sqlChangeTitle", {
        key: keyMatch[1],
        changeType: resolveLifecycleChangeTypeLabel(keyMatch[2], t),
        status: resolveLifecycleStatusLabel(keyMatch[3], t),
      });
    }
    return ev.title;
  }

  if (ev.eventType === "disclosure_policy") {
    const discMatch = trimmed.match(
      /^Disclosure policy (created|updated|removed|bulk updated)(?: \((.+)\))?$/,
    );
    if (discMatch) {
      const actionKey =
        discMatch[1] === "bulk updated" ? "bulk_updated" : discMatch[1];
      const actionI18nKey = `events.disclosureActions.${actionKey}`;
      if (t.has(actionI18nKey)) {
        const actionLabel = t(actionI18nKey);
        if (discMatch[2] && t.has("events.disclosureTitleWithColumn")) {
          return t("events.disclosureTitleWithColumn", {
            action: actionLabel,
            column: discMatch[2],
          });
        }
        return actionLabel;
      }
    }
    return ev.title;
  }

  return ev.title;
}

function resolveLifecycleEventSummary(
  ev: DBTableLifecycleEvent,
  engine: string,
  t: LifecycleTranslator,
): string {
  const trimmed = ev.summary.trim();
  if (!trimmed) return "";

  if (ev.eventType === "schema_change") {
    if (
      trimmed ===
        "Baseline canonical CREATE TABLE DDL captured (volatile options excluded)." &&
      t.has("events.schemaSummaryBaseline")
    ) {
      return t("events.schemaSummaryBaseline");
    }
    if (
      trimmed ===
        "Normalized DDL changed (volatile AUTO_INCREMENT excluded)." ||
      trimmed === "Normalized DDL changed (volatile table options excluded)."
    ) {
      const key = isPostgresDiagEngine(engine)
        ? "events.schemaSummaryChangedPg"
        : "events.schemaSummaryChangedMysql";
      if (t.has(key)) return t(key);
    }
    return ev.summary;
  }

  if (ev.eventType === "sql_change") {
    const m = trimmed.match(
      /^Governed ([a-z0-9_]+) change \(([a-z0-9_]+) risk, status ([a-z0-9_]+)\)\.$/,
    );
    if (m && t.has("events.sqlChangeSummary")) {
      return t("events.sqlChangeSummary", {
        changeType: resolveLifecycleChangeTypeLabel(m[1], t),
        risk: resolveLifecycleRiskLabel(m[2], t),
        status: resolveLifecycleStatusLabel(m[3], t),
      });
    }
    return ev.summary;
  }

  if (ev.eventType === "sql_rollout") {
    const m = trimmed.match(
      /^Progressive ([a-z0-9_]+) rollout \(stage (\d+), mode ([a-z0-9_-]+), status ([a-z0-9_]+)\)\.$/,
    );
    if (m && t.has("events.sqlRolloutSummary")) {
      return t("events.sqlRolloutSummary", {
        changeType: resolveLifecycleChangeTypeLabel(m[1], t),
        stage: Number(m[2]),
        mode: m[3],
        status: resolveLifecycleStatusLabel(m[4], t),
      });
    }
    return ev.summary;
  }

  if (ev.eventType === "maintenance_execution") {
    const m = trimmed.match(
      /^Managed SQL\/maintenance execution finished with status ([a-z0-9_]+) \((\d+) rows affected\)\.$/,
    );
    if (m && t.has("events.maintenanceExecSummary")) {
      return t("events.maintenanceExecSummary", {
        status: resolveLifecycleStatusLabel(m[1], t),
        rows: Number(m[2]).toLocaleString(),
      });
    }
    return ev.summary;
  }

  if (ev.eventType === "disclosure_policy") {
    const bulkMatch = trimmed.match(
      /^Bulk disclosure policy update included table (.+) \((.+)\)\.$/,
    );
    if (bulkMatch && t.has("events.disclosureSummaryBulk")) {
      return t("events.disclosureSummaryBulk", {
        table: bulkMatch[1],
        eventType: bulkMatch[2],
      });
    }
    const colModeMatch = trimmed.match(
      /^Column (.+) disclosure mode set to (.+) \((.+)\)\.$/,
    );
    if (colModeMatch && t.has("events.disclosureSummaryColumnMode")) {
      return t("events.disclosureSummaryColumnMode", {
        column: colModeMatch[1],
        mode: colModeMatch[2],
        eventType: colModeMatch[3],
      });
    }
    const colMatch = trimmed.match(
      /^Column (.+) disclosure policy updated \((.+)\)\.$/,
    );
    if (colMatch && t.has("events.disclosureSummaryColumn")) {
      return t("events.disclosureSummaryColumn", {
        column: colMatch[1],
        eventType: colMatch[2],
      });
    }
    const tblMatch = trimmed.match(
      /^Disclosure policy event (.+) recorded for table (.+)\.$/,
    );
    if (tblMatch && t.has("events.disclosureSummaryTable")) {
      return t("events.disclosureSummaryTable", {
        eventType: tblMatch[1],
        table: tblMatch[2],
      });
    }
    return ev.summary;
  }

  return ev.summary;
}

export type DataDictionaryLifecyclePanelProps = {
  resourceId: number;
  database: string;
  schema?: string;
  table: string;
  engine?: string;
};

type LifecycleDays = 7 | 30 | 90;
type LifecycleEventFilter = "all" | DBTableLifecycleEventType;
type LifecycleChartMetric = "bytes" | "rows";

const DAY_OPTIONS: readonly LifecycleDays[] = [7, 30, 90];

function formatCompactRowCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

function capabilityTone(status: DBHealthCapabilityStatus): string {
  switch (status) {
    case "permission_denied":
    case "drift":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "partial":
    case "unavailable":
      return "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200";
    default:
      return "border-border bg-muted/40 text-muted-foreground";
  }
}

function eventTypeBadgeTone(type: DBTableLifecycleEventType): string {
  switch (type) {
    case "schema_change":
      return "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300";
    case "sql_change":
      return "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300";
    case "sql_rollout":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "maintenance_execution":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "disclosure_policy":
      return "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300";
  }
}

function EventIcon({ type }: { type: DBTableLifecycleEventType }) {
  switch (type) {
    case "schema_change":
      return <FileCode2 className="size-3.5 shrink-0" aria-hidden />;
    case "sql_change":
    case "sql_rollout":
      return <GitCommitHorizontal className="size-3.5 shrink-0" aria-hidden />;
    case "maintenance_execution":
      return <Wrench className="size-3.5 shrink-0" aria-hidden />;
    case "disclosure_policy":
      return <Shield className="size-3.5 shrink-0" aria-hidden />;
  }
}

function formatShortDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 10);
  const d = new Date(ms);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function formatSignedBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "—";
  if (bytes === 0) return "0 B";
  return `${bytes > 0 ? "+" : "-"}${formatBytes(Math.abs(bytes))}`;
}

function LifecycleStorageChart({
  series,
  metric,
  ariaLabel,
  rowsAriaLabel,
  emptyMessage,
  locale,
  totalLabel,
  dataLabel,
  indexLabel,
  rowsLabel,
  rowsFormatter,
}: {
  series: readonly DBTableLifecycleStoragePoint[];
  metric: LifecycleChartMetric;
  ariaLabel: string;
  rowsAriaLabel: string;
  emptyMessage: string;
  locale: "en" | "zh-CN";
  totalLabel: string;
  dataLabel: string;
  indexLabel: string;
  rowsLabel: string;
  rowsFormatter: (rows: string) => string;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  useEffect(() => {
    setActiveIdx(null);
  }, [metric]);

  if (series.length === 0) {
    return (
      <div
        data-testid="lifecycle-storage-empty"
        className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-5 text-center text-xs text-muted-foreground"
      >
        {emptyMessage}
      </div>
    );
  }

  const W = 420;
  const H = 152;
  const padL = 54;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const isRowsMode = metric === "rows";
  const primaryValues = isRowsMode
    ? series.map((pt) => pt.estimatedRows)
    : series.map((pt) => pt.dataBytes + pt.indexBytes);
  const maxY = Math.max(1, ...primaryValues);

  const getX = (idx: number) =>
    series.length === 1
      ? padL + plotW / 2
      : padL + (idx / (series.length - 1)) * plotW;
  const getY = (val: number) =>
    padT + plotH - (Math.max(0, val) / maxY) * plotH;

  const primaryCoords = primaryValues.map((val, idx) => ({
    x: getX(idx),
    y: getY(val),
  }));
  const dataCoords = isRowsMode
    ? []
    : series.map((pt, idx) => ({
        x: getX(idx),
        y: getY(pt.dataBytes),
      }));

  const baselineY = padT + plotH;
  const areaPath =
    primaryCoords.length >= 2
      ? [
          `M ${primaryCoords[0].x.toFixed(1)} ${baselineY.toFixed(1)}`,
          ...primaryCoords.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
          `L ${primaryCoords[primaryCoords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)}`,
          "Z",
        ].join(" ")
      : null;

  const yTicks = [0, maxY / 2, maxY];
  const activePoint = activeIdx !== null ? series[activeIdx] : null;
  const primaryColor = isRowsMode ? "var(--chart-3, var(--chart-2))" : "var(--chart-1)";

  return (
    <div className="space-y-1.5" onMouseLeave={() => setActiveIdx(null)}>
      <div className="min-h-5 text-[11px]">
        {activePoint ? (
          <div
            role="status"
            data-testid="lifecycle-storage-tooltip"
            className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded border border-border bg-popover px-2 py-0.5 font-mono text-popover-foreground"
          >
            <span>{formatDateTimeSafe(activePoint.capturedAt, locale)}</span>
            {isRowsMode ? (
              <span>
                {rowsLabel}: {activePoint.estimatedRows.toLocaleString()}
              </span>
            ) : null}
            <span>
              {totalLabel}:{" "}
              {formatBytes(activePoint.dataBytes + activePoint.indexBytes)}
            </span>
            <span>
              {dataLabel}: {formatBytes(activePoint.dataBytes)}
            </span>
            <span>
              {indexLabel}: {formatBytes(activePoint.indexBytes)}
            </span>
            {!isRowsMode ? (
              <span>
                {rowsFormatter(activePoint.estimatedRows.toLocaleString())}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <svg
        role="img"
        aria-label={isRowsMode ? rowsAriaLabel : ariaLabel}
        data-testid="lifecycle-storage-svg"
        data-metric={metric}
        viewBox={`0 0 ${W} ${H}`}
        className="h-36 w-full overflow-visible"
      >
        {yTicks.map((tick, idx) => {
          const y = getY(tick);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                className={idx === 0 ? "stroke-border" : "stroke-border/60"}
                strokeWidth={1}
                strokeDasharray={idx === 0 ? undefined : "3 3"}
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-muted-foreground font-mono text-[9px]"
              >
                {isRowsMode ? formatCompactRowCount(tick) : formatBytes(tick)}
              </text>
            </g>
          );
        })}

        {areaPath ? (
          <path d={areaPath} fill={primaryColor} fillOpacity={0.14} />
        ) : null}

        {primaryCoords.length >= 2 ? (
          <polyline
            data-testid={
              isRowsMode
                ? "lifecycle-rows-polyline"
                : "lifecycle-bytes-polyline"
            }
            points={primaryCoords
              .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
              .join(" ")}
            fill="none"
            stroke={primaryColor}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {!isRowsMode && dataCoords.length >= 2 ? (
          <polyline
            points={dataCoords
              .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
              .join(" ")}
            fill="none"
            stroke="var(--chart-2)"
            strokeWidth={1.5}
            strokeDasharray="3 3"
          />
        ) : null}

        {primaryCoords.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={activeIdx === idx ? 4 : 2.8}
            fill={primaryColor}
            className="cursor-pointer stroke-card"
            strokeWidth={1.5}
            tabIndex={0}
            aria-label={
              isRowsMode
                ? `${formatShortDate(series[idx].capturedAt)} ${rowsFormatter(series[idx].estimatedRows.toLocaleString())}`
                : `${formatShortDate(series[idx].capturedAt)} ${formatBytes(primaryValues[idx])}`
            }
            onMouseEnter={() => setActiveIdx(idx)}
            onFocus={() => setActiveIdx(idx)}
            onBlur={() => setActiveIdx(null)}
          />
        ))}

        <text
          x={getX(0)}
          y={H - 5}
          textAnchor={series.length === 1 ? "middle" : "start"}
          className="fill-muted-foreground font-mono text-[9px]"
        >
          {formatShortDate(series[0].capturedAt)}
        </text>
        {series.length > 1 ? (
          <text
            x={getX(series.length - 1)}
            y={H - 5}
            textAnchor="end"
            className="fill-muted-foreground font-mono text-[9px]"
          >
            {formatShortDate(series[series.length - 1].capturedAt)}
          </text>
        ) : null}
      </svg>
    </div>
  );
}

export function DataDictionaryLifecyclePanel({
  resourceId,
  database,
  schema = "",
  table,
  engine = "",
}: DataDictionaryLifecyclePanelProps) {
  const t = useTranslations("dataDictionary.lifecycle");
  const tModes = useTranslations("sqlExecution.modes");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const queryDatabase = useMemo(() => {
    const trimmedSchema = schema.trim();
    const trimmedDatabase = database.trim();
    if (isPostgresDiagEngine(engine)) {
      return trimmedSchema || trimmedDatabase;
    }
    // Cold-mount deep links with an explicit schema param (e.g. ?database=shop&schema=public)
    // come from schema-qualified engines like PostgreSQL; prefer schema before async target
    // metadata resolves engine so the very first lifecycle GET hits the right schema.
    if (!engine.trim() && trimmedSchema) {
      return trimmedSchema;
    }
    return trimmedDatabase || trimmedSchema;
  }, [engine, database, schema]);

  const identityKey = `${resourceId}:${queryDatabase}:${table}`;

  const [daysState, setDaysState] = useState<{
    identity: string;
    value: LifecycleDays;
  }>({ identity: identityKey, value: 30 });
  const days: LifecycleDays =
    daysState.identity === identityKey ? daysState.value : 30;
  function setDays(next: LifecycleDays) {
    setDaysState({ identity: identityKey, value: next });
  }

  const [chartMetricState, setChartMetricState] = useState<{
    identity: string;
    value: LifecycleChartMetric;
  }>({ identity: identityKey, value: "bytes" });
  const chartMetric: LifecycleChartMetric =
    chartMetricState.identity === identityKey ? chartMetricState.value : "bytes";
  function setChartMetric(next: LifecycleChartMetric) {
    setChartMetricState({ identity: identityKey, value: next });
  }

  const [eventFilterState, setEventFilterState] = useState<{
    identity: string;
    value: LifecycleEventFilter;
  }>({ identity: identityKey, value: "all" });
  const eventFilter: LifecycleEventFilter =
    eventFilterState.identity === identityKey ? eventFilterState.value : "all";
  function setEventFilter(next: LifecycleEventFilter) {
    setEventFilterState({ identity: identityKey, value: next });
  }

  const [expandedState, setExpandedState] = useState<{
    identity: string;
    value: Record<number, boolean>;
  }>({ identity: identityKey, value: {} });
  const expandedVersions =
    expandedState.identity === identityKey ? expandedState.value : {};

  const [confirmedGenState, setConfirmedGenState] = useState<{
    identity: string;
    generation: number;
  }>({ identity: identityKey, generation: 0 });
  const confirmedGeneration =
    confirmedGenState.identity === identityKey
      ? confirmedGenState.generation
      : 0;

  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const activeIdentityRef = useRef(identityKey);
  const activeDaysRef = useRef<LifecycleDays>(days);
  const confirmedGenRef = useRef<{ identity: string; generation: number }>({
    identity: identityKey,
    generation: 0,
  });
  const staleRecoveryKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);
  const publishSeqRef = useRef(0);
  const manualPublishEpochByKeyRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      refreshAbortRef.current?.abort();
      refreshSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    activeIdentityRef.current = identityKey;
    activeDaysRef.current = days;
  }, [identityKey, days]);

  // Cancel any in-flight refresh and reset generation/error state when switching table or target.
  useEffect(() => {
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = null;
    refreshSeqRef.current += 1;
    confirmedGenRef.current = { identity: identityKey, generation: 0 };
    staleRecoveryKeyRef.current = null;
    setRefreshing(false);
    setRefreshError(null);
  }, [identityKey]);

  const queryKey = useMemo(
    () =>
      dbDiagnosticsQueryKeys.tableLifecycle(resourceId, {
        database: queryDatabase || undefined,
        table,
        days,
      }),
    [resourceId, queryDatabase, table, days],
  );

  function reconcileGeneration(
    nextGen: number,
    currentKey: readonly unknown[],
    targetIdentity: string,
    targetResourceId: number,
  ) {
    if (nextGen <= 0) return;
    const prevGen =
      confirmedGenRef.current.identity === targetIdentity
        ? confirmedGenRef.current.generation
        : 0;
    if (nextGen > prevGen) {
      confirmedGenRef.current = { identity: targetIdentity, generation: nextGen };
      setConfirmedGenState({ identity: targetIdentity, generation: nextGen });
      if (prevGen > 0) {
        // Evict all older-generation cached sibling windows across this target
        // and collapse expanded DDL diffs so no pre-rebind history can resurface.
        const currentKeyHash = JSON.stringify(currentKey);
        const cachedEntries =
          queryClient.getQueriesData<DBTableLifecycleResponse>({
            queryKey:
              dbDiagnosticsQueryKeys.tableLifecycleResourcePrefix(
                targetResourceId,
              ),
          });
        for (const [qKey, cached] of cachedEntries) {
          if (JSON.stringify(qKey) === currentKeyHash) continue;
          if (!cached || cached.targetGeneration !== nextGen) {
            queryClient.removeQueries({ queryKey: qKey, exact: true });
          }
        }
        setExpandedState({ identity: targetIdentity, value: {} });
        void queryClient.invalidateQueries({
          queryKey: dbDiagnosticsQueryKeys.overview(targetResourceId),
          exact: true,
          refetchType: "none",
        });
        void queryClient.invalidateQueries({
          queryKey: ["db-diagnostics", "fleet-health-summary"],
          refetchType: "none",
        });
      }
    }
  }

  function invalidateSiblingWindows(
    currentKey: readonly unknown[],
    targetResourceId: number,
    targetDatabase: string,
    targetTable: string,
  ) {
    const currentKeyHash = JSON.stringify(currentKey);
    void queryClient.invalidateQueries({
      queryKey: dbDiagnosticsQueryKeys.tableLifecyclePrefix(
        targetResourceId,
        targetDatabase || undefined,
        targetTable,
      ),
      predicate: (query) => JSON.stringify(query.queryKey) !== currentKeyHash,
      refetchType: "none",
    });
  }

  useEffect(() => {
    if (refreshAbortRef.current) {
      refreshAbortRef.current.abort();
      refreshAbortRef.current = null;
      refreshSeqRef.current += 1;
      setRefreshing(false);
    }
  }, [queryKey]);

  const lifecycleQuery = useQuery({
    queryKey,
    enabled: resourceId > 0 && table.trim().length > 0,
    queryFn: async ({ signal }) => {
      const reqIdentity = identityKey;
      const keyHash = JSON.stringify(queryKey);
      const startEpoch = manualPublishEpochByKeyRef.current.get(keyHash) ?? 0;
      const res = await getDatabaseTableLifecycle(
        resourceId,
        {
          database: queryDatabase || undefined,
          table,
          days,
        },
        { signal },
      );
      const latestEpoch = manualPublishEpochByKeyRef.current.get(keyHash) ?? 0;
      if (latestEpoch > startEpoch) {
        const cached =
          queryClient.getQueryData<DBTableLifecycleResponse>(queryKey);
        if (cached) return cached;
      }
      const currentConfirmed =
        confirmedGenRef.current.identity === reqIdentity
          ? confirmedGenRef.current.generation
          : 0;
      if (
        currentConfirmed > 0 &&
        res.targetGeneration > 0 &&
        res.targetGeneration < currentConfirmed
      ) {
        const cached =
          queryClient.getQueryData<DBTableLifecycleResponse>(queryKey);
        if (cached && cached.targetGeneration >= currentConfirmed) {
          return cached;
        }
      }
      return res;
    },
    retry: false,
  });

  // Track confirmed targetGeneration across windows and evict older-generation siblings.
  useEffect(() => {
    const fetched = lifecycleQuery.data;
    if (
      !fetched ||
      fetched.resourceId !== resourceId ||
      fetched.tableName !== table
    ) {
      return;
    }
    const prevGen =
      confirmedGenRef.current.identity === identityKey
        ? confirmedGenRef.current.generation
        : 0;
    if (fetched.targetGeneration > prevGen) {
      reconcileGeneration(
        fetched.targetGeneration,
        queryKey,
        identityKey,
        resourceId,
      );
    } else if (
      prevGen > 0 &&
      fetched.targetGeneration > 0 &&
      fetched.targetGeneration < prevGen
    ) {
      const staleKey = `${JSON.stringify(queryKey)}:${prevGen}:${fetched.targetGeneration}`;
      if (staleRecoveryKeyRef.current !== staleKey) {
        staleRecoveryKeyRef.current = staleKey;
        queryClient.removeQueries({ queryKey, exact: true });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lifecycleQuery.data, resourceId, table, identityKey, queryKey, queryClient]);

  const data =
    lifecycleQuery.data &&
    lifecycleQuery.data.resourceId === resourceId &&
    lifecycleQuery.data.tableName === table &&
    (confirmedGeneration === 0 ||
      lifecycleQuery.data.targetGeneration === 0 ||
      lifecycleQuery.data.targetGeneration >= confirmedGeneration)
      ? lifecycleQuery.data
      : null;

  async function handleRefresh() {
    if (resourceId <= 0 || !table.trim()) return;
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    refreshSeqRef.current += 1;
    const seq = refreshSeqRef.current;
    const reqResourceId = resourceId;
    const reqDatabase = queryDatabase;
    const reqTable = table;
    const reqIdentity = identityKey;
    const reqDays = days;
    const reqQueryKey = queryKey;
    const reqKeyHash = JSON.stringify(reqQueryKey);

    setRefreshing(true);
    setRefreshError(null);
    try {
      const fresh = await getDatabaseTableLifecycle(
        reqResourceId,
        {
          database: reqDatabase || undefined,
          table: reqTable,
          days: reqDays,
          refresh: true,
        },
        { signal: controller.signal },
      );
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        refreshSeqRef.current !== seq ||
        activeIdentityRef.current !== reqIdentity ||
        activeDaysRef.current !== reqDays
      ) {
        return;
      }
      if (fresh.resourceId !== reqResourceId || fresh.tableName !== reqTable) {
        return;
      }
      const currentConfirmed =
        confirmedGenRef.current.identity === reqIdentity
          ? confirmedGenRef.current.generation
          : 0;
      // Reject responses older than an already confirmed generation.
      if (
        currentConfirmed > 0 &&
        fresh.targetGeneration > 0 &&
        fresh.targetGeneration < currentConfirmed
      ) {
        return;
      }
      await queryClient.cancelQueries({ queryKey: reqQueryKey, exact: true });
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        refreshSeqRef.current !== seq ||
        activeIdentityRef.current !== reqIdentity ||
        activeDaysRef.current !== reqDays
      ) {
        return;
      }
      reconcileGeneration(
        fresh.targetGeneration,
        reqQueryKey,
        reqIdentity,
        reqResourceId,
      );
      publishSeqRef.current += 1;
      manualPublishEpochByKeyRef.current.set(reqKeyHash, publishSeqRef.current);
      queryClient.setQueryData(reqQueryKey, fresh);
      invalidateSiblingWindows(reqQueryKey, reqResourceId, reqDatabase, reqTable);
    } catch (err) {
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        refreshSeqRef.current !== seq ||
        activeIdentityRef.current !== reqIdentity
      ) {
        return;
      }
      if (err instanceof DOMException && err.name === "AbortError") return;
      setRefreshError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (mountedRef.current && refreshSeqRef.current === seq) {
        refreshAbortRef.current = null;
        setRefreshing(false);
      }
    }
  }

  const versionsByNumber = useMemo(() => {
    const map = new Map<number, DBTableLifecycleSchemaVersion>();
    for (const v of data?.schemaVersions ?? []) {
      map.set(v.versionNumber, v);
    }
    return map;
  }, [data?.schemaVersions]);

  const events = useMemo(() => data?.events ?? [], [data?.events]);
  const eventCounts = useMemo(() => {
    const counts: Record<LifecycleEventFilter, number> = {
      all: events.length,
      schema_change: 0,
      sql_change: 0,
      sql_rollout: 0,
      maintenance_execution: 0,
      disclosure_policy: 0,
    };
    for (const ev of events) {
      counts[ev.eventType] += 1;
    }
    return counts;
  }, [events]);

  const filteredEvents = useMemo(() => {
    if (eventFilter === "all") return events;
    return events.filter((ev) => ev.eventType === eventFilter);
  }, [events, eventFilter]);

  function toggleVersionDiff(versionNumber: number) {
    setExpandedState((prev) => {
      const current = prev.identity === identityKey ? prev.value : {};
      return {
        identity: identityKey,
        value: {
          ...current,
          [versionNumber]: !current[versionNumber],
        },
      };
    });
  }

  const isBusy = refreshing || lifecycleQuery.isFetching;
  const localizedCapabilityReason = data
    ? resolveLifecycleCapabilityReason(data.capabilityReason, t)
    : null;
  const effectiveEngine = (data?.engine || engine || "").trim();
  const maintenanceHref = useMemo(() => {
    if (!Number.isSafeInteger(resourceId) || resourceId <= 0) return null;
    if (isPostgresDiagEngine(effectiveEngine)) {
      return `/databases/${resourceId}/diagnostics?tab=maintenance`;
    }
    const params = new URLSearchParams();
    params.set("tab", "maintenance");
    params.set("action", "archive");
    if (queryDatabase) {
      params.set("database", queryDatabase);
    }
    if (table.trim()) {
      params.set("table", table.trim());
    }
    return `/databases/${resourceId}/diagnostics?${params.toString()}`;
  }, [resourceId, effectiveEngine, queryDatabase, table]);

  function detectMaintenanceMode(
    ev: DBTableLifecycleEvent,
  ): "throttled_archive" | "ghost_orphan_cleanup" | "pg_repack" | null {
    if (ev.eventType !== "maintenance_execution") return null;
    const haystack = `${ev.title} ${ev.summary}`;
    if (/\bthrottled_archive\b/i.test(haystack)) return "throttled_archive";
    if (/\bghost_orphan_cleanup\b/i.test(haystack)) {
      return "ghost_orphan_cleanup";
    }
    if (/\bpg_repack\b/i.test(haystack)) return "pg_repack";
    return null;
  }

  return (
    <div
      data-testid="dictionary-lifecycle-panel"
      data-resource-id={resourceId}
      data-table={table}
      className="min-w-0 space-y-4"
    >
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={t("title")}
          className="inline-flex items-center gap-1"
        >
          {DAY_OPTIONS.map((d) => {
            const active = days === d;
            return (
              <button
                key={d}
                type="button"
                data-testid={`lifecycle-days-${d}`}
                aria-pressed={active}
                onClick={() => setDays(d)}
                className={cn(
                  "h-7 cursor-pointer rounded-md px-2 text-xs font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {t(`days${d}`)}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {maintenanceHref ? (
            <Link
              href={maintenanceHref}
              data-testid="lifecycle-maintenance-cta"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary hover:bg-primary/15"
            >
              <Wrench className="size-3" aria-hidden />
              {isPostgresDiagEngine(effectiveEngine)
                ? t("openMaintenancePg")
                : t("openMaintenanceArchive")}
            </Link>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            data-testid="lifecycle-refresh-btn"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
          >
            <RefreshCw
              className={cn("mr-1 size-3", isBusy && "animate-spin")}
              aria-hidden
            />
            {refreshing ? t("refreshing") : t("refresh")}
          </Button>
        </div>
      </div>

      {lifecycleQuery.isError || refreshError ? (
        <div
          role="alert"
          data-testid="lifecycle-error-alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            {refreshError ??
              (lifecycleQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, lifecycleQuery.error)
                : tErrors("unexpected"))}
          </span>
        </div>
      ) : null}

      {lifecycleQuery.isPending && !data ? (
        <div className="space-y-3" data-testid="lifecycle-loading">
          <Skeleton className="h-36 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-lg" />
        </div>
      ) : data ? (
        <>
          {data.capabilityStatus !== "available" ? (
            <div
              role="status"
              data-testid="lifecycle-capability-banner"
              data-capability-status={data.capabilityStatus}
              className={cn(
                "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs",
                capabilityTone(data.capabilityStatus),
              )}
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <div>
                <p className="font-semibold">
                  {t("capabilityTitle", {
                    status: t(`capabilityStatuses.${data.capabilityStatus}`),
                  })}
                </p>
                {localizedCapabilityReason ? (
                  <p className="mt-0.5">{localizedCapabilityReason}</p>
                ) : null}
              </div>
            </div>
          ) : localizedCapabilityReason ? (
            <div
              role="status"
              data-testid="lifecycle-capability-notice"
              data-capability-status={data.capabilityStatus}
              className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            >
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <p>{localizedCapabilityReason}</p>
            </div>
          ) : null}

          {/* 1. Storage & Row Curve */}
          <section
            data-testid="lifecycle-storage-section"
            className="space-y-2.5 rounded-lg border border-border bg-background/60 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <HardDrive className="size-3.5 text-primary" aria-hidden />
                {t("storage.title")}
              </h4>
              <div
                role="group"
                aria-label={t("storage.metricLabel")}
                className="inline-flex items-center gap-1"
              >
                {(["bytes", "rows"] as const).map((metricOption) => {
                  const active = chartMetric === metricOption;
                  return (
                    <button
                      key={metricOption}
                      type="button"
                      data-testid={`lifecycle-chart-metric-${metricOption}`}
                      aria-pressed={active}
                      onClick={() => setChartMetric(metricOption)}
                      className={cn(
                        "h-6 cursor-pointer rounded px-2 text-[11px] font-medium transition-colors",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {metricOption === "bytes"
                        ? t("storage.metricBytes")
                        : t("storage.metricRows")}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
              <div className="rounded border border-border/80 bg-card px-2 py-1.5">
                <p className="text-[10px] text-muted-foreground">
                  {t("storage.dataBytes")}
                </p>
                <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {formatBytes(data.storageSummary.currentDataBytes)}
                </p>
              </div>
              <div className="rounded border border-border/80 bg-card px-2 py-1.5">
                <p className="text-[10px] text-muted-foreground">
                  {t("storage.indexBytes")}
                </p>
                <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {formatBytes(data.storageSummary.currentIndexBytes)}
                </p>
              </div>
              <div className="rounded border border-border/80 bg-card px-2 py-1.5">
                <p className="text-[10px] text-muted-foreground">
                  {t("storage.freeOrDeadBytes")}
                </p>
                <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {formatBytes(data.storageSummary.currentFreeOrDeadBytes)}
                </p>
              </div>
              <div className="rounded border border-border/80 bg-card px-2 py-1.5">
                <p className="text-[10px] text-muted-foreground">
                  {t("storage.estimatedRows")}
                </p>
                <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {data.storageSummary.currentEstimatedRows !== null
                    ? data.storageSummary.currentEstimatedRows.toLocaleString()
                    : "—"}
                </p>
              </div>
              <div className="rounded border border-border/80 bg-card px-2 py-1.5">
                <p className="text-[10px] text-muted-foreground">
                  {t("storage.bloatRatio")}
                </p>
                <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {formatPct(data.storageSummary.currentBloatRatioPct)}
                </p>
              </div>
              <div className="rounded border border-border/80 bg-card px-2 py-1.5">
                <p className="text-[10px] text-muted-foreground">
                  {t("storage.dailyGrowth")}
                </p>
                <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {formatSignedBytes(
                    data.storageSummary.estimatedDailyGrowthBytes,
                  )}
                </p>
              </div>
            </div>

            <LifecycleStorageChart
              series={data.storageSummary.series}
              metric={chartMetric}
              ariaLabel={t("storage.chartAriaLabel")}
              rowsAriaLabel={t("storage.rowsChartAriaLabel")}
              emptyMessage={t("storage.emptySeries")}
              locale={locale}
              totalLabel={t("storage.totalSeries")}
              dataLabel={t("storage.dataSeries")}
              indexLabel={t("storage.indexSeries")}
              rowsLabel={t("storage.rowsSeries")}
              rowsFormatter={(rows) => t("storage.rowsTooltip", { rows })}
            />
          </section>

          {/* 2. Upstream Impacted Services Strip */}
          <section
            data-testid="lifecycle-upstream-services"
            className="space-y-2 rounded-lg border border-border bg-background/60 p-3"
          >
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Network className="size-3.5 text-primary" aria-hidden />
              {t("upstream.title")}
            </h4>

            {data.upstreamServices.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("upstream.empty")}
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {data.upstreamServices.map((svc) =>
                  svc.restricted ? (
                    <span
                      key={`restricted-${svc.resourceId}`}
                      data-testid={`lifecycle-upstream-restricted-${svc.resourceId}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-border bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground"
                    >
                      <Lock className="size-3 shrink-0" aria-hidden />
                      <span>{t("upstream.restrictedLabel")}</span>
                      <Badge
                        variant="outline"
                        className="font-mono text-[10px]"
                      >
                        {t("upstream.hopBadge", { hops: svc.hopDistance })}
                      </Badge>
                    </span>
                  ) : (
                    <Link
                      key={svc.resourceId}
                      href={`/resources/${svc.resourceId}`}
                      data-testid={`lifecycle-upstream-service-${svc.resourceId}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
                    >
                      <span>{svc.displayName ?? `#${svc.resourceId}`}</span>
                      {svc.environmentSlug ? (
                        <Badge variant="secondary" className="text-[10px]">
                          {svc.environmentSlug}
                        </Badge>
                      ) : null}
                      {svc.owningTeamName ? (
                        <span className="text-[10px] text-muted-foreground">
                          {svc.owningTeamName}
                        </span>
                      ) : null}
                      <Badge
                        variant="outline"
                        className="font-mono text-[10px]"
                      >
                        {t("upstream.hopBadge", { hops: svc.hopDistance })}
                      </Badge>
                    </Link>
                  ),
                )}
              </div>
            )}

            {data.upstreamServicesTruncated ? (
              <p className="text-[11px] text-muted-foreground">
                {t("upstream.truncatedNotice")}
              </p>
            ) : null}
          </section>

          {/* 3. Unified Chronological Lifecycle Feed */}
          <section
            data-testid="lifecycle-events-section"
            className="space-y-2.5"
          >
            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Clock className="size-3.5 text-primary" aria-hidden />
                {t("events.title")}
              </h4>
              <div
                role="group"
                aria-label={t("events.title")}
                className="flex flex-wrap gap-1"
              >
                {(
                  ["all", ...DB_TABLE_LIFECYCLE_EVENT_TYPES] as const
                ).map((filterKey) => {
                  const active = eventFilter === filterKey;
                  return (
                    <button
                      key={filterKey}
                      type="button"
                      data-testid={`lifecycle-event-filter-${filterKey}`}
                      aria-pressed={active}
                      onClick={() => setEventFilter(filterKey)}
                      className={cn(
                        "h-6 cursor-pointer rounded px-2 text-[11px] font-medium transition-colors",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {t(`events.filters.${filterKey}`, {
                        count: eventCounts[filterKey],
                      })}
                    </button>
                  );
                })}
              </div>
            </div>

            {events.length === 0 ? (
              <p
                data-testid="lifecycle-events-empty"
                className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-5 text-center text-xs text-muted-foreground"
              >
                {t("events.empty")}
              </p>
            ) : filteredEvents.length === 0 ? (
              <p
                data-testid="lifecycle-events-filtered-empty"
                className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-5 text-center text-xs text-muted-foreground"
              >
                {t("events.emptyFiltered")}
              </p>
            ) : (
              <ol className="space-y-2">
                {filteredEvents.map((ev) => {
                  const safeHref = normalizeSafeInternalHref(ev.href);
                  const schemaVersion =
                    ev.eventType === "schema_change" &&
                    typeof ev.schemaVersionNumber === "number"
                      ? versionsByNumber.get(ev.schemaVersionNumber)
                      : undefined;
                  const isDiffExpanded = schemaVersion
                    ? Boolean(expandedVersions[schemaVersion.versionNumber])
                    : false;
                  const localizedStatus = resolveLifecycleStatusLabel(
                    ev.status,
                    t,
                  );
                  const localizedEventTitle = resolveLifecycleEventTitle(
                    ev,
                    schemaVersion,
                    t,
                  );
                  const localizedEventSummary = resolveLifecycleEventSummary(
                    ev,
                    data.engine || engine,
                    t,
                  );
                  const maintenanceMode = detectMaintenanceMode(ev);
                  const maintenanceModeTone =
                    maintenanceMode === "throttled_archive"
                      ? "border-purple-500/45 bg-purple-500/12 text-purple-800 dark:text-purple-300"
                      : maintenanceMode === "ghost_orphan_cleanup"
                        ? "border-rose-500/45 bg-rose-500/12 text-rose-800 dark:text-rose-300"
                        : "border-cyan-500/45 bg-cyan-500/12 text-cyan-800 dark:text-cyan-300";

                  return (
                    <li
                      key={ev.id}
                      data-testid={`lifecycle-event-${ev.id}`}
                      data-event-type={ev.eventType}
                      className="min-w-0 space-y-2 rounded-lg border border-border bg-card p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={cn(
                              "gap-1 text-[10px]",
                              eventTypeBadgeTone(ev.eventType),
                            )}
                          >
                            <EventIcon type={ev.eventType} />
                            {t(`events.types.${ev.eventType}`)}
                          </Badge>
                          {maintenanceMode ? (
                            <Badge
                              variant="outline"
                              data-testid={`lifecycle-event-mode-badge-${ev.id}`}
                              data-exec-mode={maintenanceMode}
                              className={cn(
                                "font-mono text-[10px]",
                                maintenanceModeTone,
                              )}
                            >
                              {tModes.has(maintenanceMode)
                                ? tModes(maintenanceMode)
                                : maintenanceMode}
                            </Badge>
                          ) : null}
                          <Badge variant="outline" className="text-[10px]">
                            {localizedStatus}
                          </Badge>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {formatDateTimeSafe(ev.occurredAt, locale)}
                          </span>
                        </div>

                        {safeHref ? (
                          <Link
                            href={safeHref}
                            data-testid={`lifecycle-event-link-${ev.id}`}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                          >
                            {t("events.openLink")}
                            <ExternalLink className="size-3" aria-hidden />
                          </Link>
                        ) : null}
                      </div>

                      <div className="space-y-0.5">
                        <p className="font-medium text-foreground">
                          {localizedEventTitle}
                        </p>
                        {localizedEventSummary ? (
                          <p className="text-[11px] text-muted-foreground">
                            {localizedEventSummary}
                          </p>
                        ) : null}
                        {ev.actorLabel ? (
                          <p className="text-[10px] text-muted-foreground">
                            {t("events.actor", { actor: ev.actorLabel })}
                          </p>
                        ) : null}
                      </div>

                      {schemaVersion ? (
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-mono text-[11px]">
                              <Badge variant="secondary" className="text-[10px]">
                                {schemaVersion.previousVersionNumber !== null
                                  ? t("events.comparedToVersion", {
                                      prev: schemaVersion.previousVersionNumber,
                                      curr: schemaVersion.versionNumber,
                                    })
                                  : t("events.versionLabel", {
                                      version: schemaVersion.versionNumber,
                                    })}
                              </Badge>
                              <span className="text-emerald-600 dark:text-emerald-400">
                                +{schemaVersion.addedLines}
                              </span>
                              <span className="text-rose-600 dark:text-rose-400">
                                -{schemaVersion.removedLines}
                              </span>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[11px]"
                              data-testid={`lifecycle-toggle-diff-${schemaVersion.versionNumber}`}
                              aria-expanded={isDiffExpanded}
                              onClick={() =>
                                toggleVersionDiff(schemaVersion.versionNumber)
                              }
                            >
                              {isDiffExpanded ? (
                                <ChevronDown className="mr-1 size-3" aria-hidden />
                              ) : (
                                <ChevronRight className="mr-1 size-3" aria-hidden />
                              )}
                              {isDiffExpanded
                                ? t("events.hideDiff")
                                : t("events.showDiff")}
                            </Button>
                          </div>

                          {isDiffExpanded ? (
                            <div
                              data-testid={`lifecycle-ddl-diff-${schemaVersion.versionNumber}`}
                              className="max-w-full overflow-x-auto rounded-md border border-border bg-background font-mono text-[11px] leading-5"
                            >
                              {schemaVersion.diffLines.length > 0 ? (
                                <table className="min-w-full border-collapse">
                                  <tbody>
                                    {schemaVersion.diffLines.map((dl, idx) => (
                                      <tr
                                        key={idx}
                                        data-diff-kind={dl.kind}
                                        className={
                                          dl.kind === "added"
                                            ? "bg-emerald-500/12 text-foreground"
                                            : dl.kind === "removed"
                                              ? "bg-rose-500/12 text-foreground"
                                              : "text-foreground/85"
                                        }
                                      >
                                        <td
                                          className={cn(
                                            "w-5 select-none px-1.5 py-0.5 text-center font-semibold",
                                            dl.kind === "added"
                                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                              : dl.kind === "removed"
                                                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                                : "text-muted-foreground",
                                          )}
                                        >
                                          {dl.kind === "added"
                                            ? "+"
                                            : dl.kind === "removed"
                                              ? "-"
                                              : " "}
                                        </td>
                                        <td className="whitespace-pre px-2 py-0.5">
                                          {dl.line}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              ) : (
                                <div className="space-y-1 p-2">
                                  <p className="font-sans text-[10px] font-medium text-muted-foreground">
                                    {t("events.initialSnapshotLabel")}
                                  </p>
                                  <pre className="max-w-full overflow-x-auto whitespace-pre text-[11px] text-foreground">
                                    <code>{schemaVersion.canonicalDdl}</code>
                                  </pre>
                                </div>
                              )}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

export default DataDictionaryLifecyclePanel;
