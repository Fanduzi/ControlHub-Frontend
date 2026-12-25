"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Flame,
  HardDrive,
  History,
  Info,
  RefreshCw,
  Shield,
  Snowflake,
  Wrench,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { savePendingChangeSql } from "@/lib/byoa-sql-handoff";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { useRouter } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  getDatabaseHealthProfile,
} from "@/services/db-diagnostics";
import {
  DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
  isPostgresDiagEngine,
  type DBDiagEngine,
  type DBHealthCapabilityStatus,
  type DBHealthCapacitySeriesPoint,
  type DBHealthDiurnalHourBucket,
  type DBHealthFinding,
  type DBHealthFindingSeverity,
  type DBHealthProfileResponse,
  type DBHealthScoreHistoryPoint,
} from "@/types/db-diagnostics";
import { formatBytes, formatPct } from "./db-diag-badges";
import {
  formatLocalizedMetricBadge,
  resolveHealthActionLabel,
  resolveHealthCapabilityDescription,
  resolveHealthCapacityReason,
  resolveHealthCheckLabel,
  resolveHealthCheckReason,
  resolveHealthDimensionSummary,
  resolveHealthFindingSummary,
  resolveHealthFindingTitle,
} from "./db-health-i18n";
import {
  buildTableLifecycleHref,
  formatScoreDelta,
  healthCheckStatusToneClass,
  healthFindingSeverityToneClass,
  healthGradeStrokeColor,
  healthGradeToneClass,
} from "./db-health-utils";
import {
  formatDateTimeSafe,
  normalizeSafeInternalHref,
} from "./db-workload-utils";

export type DBDiagHealthTabProps = {
  resourceId: number;
  engine?: DBDiagEngine | string | null;
  targetGeneration: number | null;
  persistedOnly?: boolean;
  canCreateChange?: boolean;
  onTargetGenerationChanged?: (nextGeneration: number) => void;
};

type FindingSeverityFilter = "all" | DBHealthFindingSeverity;

type DraftChangeTarget = {
  resourceId: number;
  changeType: "database_ddl" | "database_dml";
};

function buildHealthMaintenanceHref(
  resourceId: number,
  effectiveEngine: string,
  finding: DBHealthFinding,
): string | null {
  if (!Number.isSafeInteger(resourceId) || resourceId <= 0) return null;
  if (isPostgresDiagEngine(effectiveEngine)) {
    if (
      finding.code === "table_bloat_fragmentation" ||
      finding.code === "pg_xid_wraparound"
    ) {
      return `/databases/${resourceId}/diagnostics?tab=maintenance`;
    }
    return null;
  }
  if (
    finding.code === "large_table" ||
    finding.code === "table_bloat_fragmentation" ||
    finding.code === "capacity_runway_risk"
  ) {
    const params = new URLSearchParams();
    params.set("tab", "maintenance");
    params.set("action", "archive");
    if (finding.databaseName?.trim()) {
      params.set("database", finding.databaseName.trim());
    }
    if (finding.tableName?.trim()) {
      params.set("table", finding.tableName.trim());
    }
    return `/databases/${resourceId}/diagnostics?${params.toString()}`;
  }
  return null;
}

function normalizeHealthPrimaryHref(href: string | null): string | null {
  const safe = normalizeSafeInternalHref(href);
  if (!safe) return null;
  if (!safe.includes("tab=pgMaintenance")) return safe;
  try {
    const parsed = new URL(safe, "http://controlhub.local");
    if (parsed.searchParams.get("tab") === "pgMaintenance") {
      parsed.searchParams.set("tab", "maintenance");
      const qs = parsed.searchParams.toString();
      return qs ? `${parsed.pathname}?${qs}${parsed.hash}` : parsed.pathname;
    }
  } catch {
    // Keep original safe href if URL parsing fails.
  }
  return safe;
}

function parseDraftChangeTarget(
  finding: DBHealthFinding,
  safeHref: string | null,
  fallbackResourceId: number,
): DraftChangeTarget | null {
  if (!safeHref) return null;
  const kind = finding.actionHint.kind;
  const isDraftKind =
    kind === "draft_ddl_change" ||
    kind === "draft_index_change" ||
    kind === "plan_archive_or_cleanup";
  if (!isDraftKind) return null;
  if (safeHref !== "/changes" && !safeHref.startsWith("/changes?")) {
    return null;
  }
  try {
    const parsed = new URL(safeHref, "http://controlhub.local");
    if (parsed.pathname !== "/changes") return null;
    const rawResId = parsed.searchParams.get("resourceId");
    const parsedId =
      rawResId && /^[1-9]\d*$/.test(rawResId) ? Number(rawResId) : NaN;
    const targetResourceId =
      Number.isSafeInteger(parsedId) && parsedId > 0
        ? parsedId
        : fallbackResourceId;
    const rawType = parsed.searchParams.get("changeType");
    const changeType: "database_ddl" | "database_dml" =
      rawType === "database_dml"
        ? "database_dml"
        : rawType === "database_ddl"
          ? "database_ddl"
          : kind === "plan_archive_or_cleanup"
            ? "database_dml"
            : "database_ddl";
    return { resourceId: targetResourceId, changeType };
  } catch {
    return null;
  }
}

const GAUGE_VIEWBOX_WIDTH = 180;
const GAUGE_VIEWBOX_HEIGHT = 104;
const GAUGE_CX = 90;
const GAUGE_CY = 90;
const GAUGE_RADIUS = 70;
const GAUGE_ARC_LENGTH = Math.PI * GAUGE_RADIUS;
const GAUGE_ARC_PATH = `M ${GAUGE_CX - GAUGE_RADIUS} ${GAUGE_CY} A ${GAUGE_RADIUS} ${GAUGE_RADIUS} 0 0 1 ${GAUGE_CX + GAUGE_RADIUS} ${GAUGE_CY}`;

function capabilityBannerToneClass(status: DBHealthCapabilityStatus): string {
  switch (status) {
    case "permission_denied":
    case "drift":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "partial":
    case "unavailable":
      return "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200";
    case "unconfigured":
    case "unsupported":
    default:
      return "border-border bg-muted/40 text-muted-foreground";
  }
}

function formatHourUtc(hour: number): string {
  return String(Math.max(0, Math.min(23, Math.floor(hour)))).padStart(2, "0");
}

function formatSignedBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const sign = bytes > 0 ? "+" : "-";
  return `${sign}${formatBytes(Math.abs(bytes))}`;
}

function formatShortAxisDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 10);
  const d = new Date(ms);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

function ScoreSparkline({
  points,
  ariaLabel,
}: {
  points: readonly DBHealthScoreHistoryPoint[];
  ariaLabel: string;
}) {
  const valid = points.filter(
    (p): p is DBHealthScoreHistoryPoint & { overallScore: number } =>
      typeof p.overallScore === "number" && Number.isFinite(p.overallScore),
  );
  if (valid.length < 2) return null;
  const w = 160;
  const h = 36;
  const pad = 4;
  const plotW = w - pad * 2;
  const plotH = h - pad * 2;
  const coords = valid.map((pt, idx) => {
    const x = pad + (idx / (valid.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, pt.overallScore));
    const y = pad + plotH - (clamped / 100) * plotH;
    return { x, y, pt };
  });
  const poly = coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const last = coords[coords.length - 1];

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      data-testid="health-score-sparkline"
      viewBox={`0 0 ${w} ${h}`}
      className="h-9 w-40 shrink-0 overflow-visible"
    >
      <polyline
        points={poly}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={last.x}
        cy={last.y}
        r={3}
        fill={healthGradeStrokeColor(last.pt.grade)}
      />
    </svg>
  );
}

function CapacityForecastChart({
  series,
  thresholdBytes,
  ariaLabel,
  emptyMessage,
  locale,
  totalLabel,
  dataLabel,
  indexLabel,
}: {
  series: readonly DBHealthCapacitySeriesPoint[];
  thresholdBytes: number | null;
  ariaLabel: string;
  emptyMessage: string;
  locale: "en" | "zh-CN";
  totalLabel: string;
  dataLabel: string;
  indexLabel: string;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div
        data-testid="health-capacity-empty"
        className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-6 text-center text-xs text-muted-foreground"
      >
        {emptyMessage}
      </div>
    );
  }

  const W = 520;
  const H = 172;
  const padL = 58;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  let peak = 0;
  for (const pt of series) {
    if (pt.totalBytes > peak) peak = pt.totalBytes;
  }
  const showThresholdLine =
    typeof thresholdBytes === "number" &&
    thresholdBytes > 0 &&
    (peak === 0 || thresholdBytes <= peak * 2.5);
  const maxY = Math.max(
    1,
    showThresholdLine && thresholdBytes ? Math.max(peak, thresholdBytes) : peak,
  );

  const getX = (idx: number) =>
    series.length === 1
      ? padL + plotW / 2
      : padL + (idx / (series.length - 1)) * plotW;
  const getY = (val: number) =>
    padT + plotH - (Math.max(0, val) / maxY) * plotH;

  const totalPts = series.map((pt, idx) => ({
    x: getX(idx),
    y: getY(pt.totalBytes),
  }));
  const dataPts = series.map((pt, idx) => ({
    x: getX(idx),
    y: getY(pt.dataBytes),
  }));

  const baselineY = padT + plotH;
  const areaPath =
    totalPts.length >= 2
      ? [
          `M ${totalPts[0].x.toFixed(1)} ${baselineY.toFixed(1)}`,
          ...totalPts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
          `L ${totalPts[totalPts.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)}`,
          "Z",
        ].join(" ")
      : null;

  const yTicks = [0, maxY / 2, maxY];
  const activePoint = activeIdx !== null ? series[activeIdx] : null;

  return (
    <div
      className="space-y-1.5"
      onMouseLeave={() => setActiveIdx(null)}
    >
      <div className="min-h-5 text-[11px]">
        {activePoint ? (
          <div
            role="status"
            data-testid="health-capacity-tooltip"
            className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded border border-border bg-popover px-2 py-0.5 font-mono text-popover-foreground"
          >
            <span>{formatDateTimeSafe(activePoint.capturedAt, locale)}</span>
            <span>
              {totalLabel}: {formatBytes(activePoint.totalBytes)}
            </span>
            <span>
              {dataLabel}: {formatBytes(activePoint.dataBytes)}
            </span>
            <span>
              {indexLabel}: {formatBytes(activePoint.indexBytes)}
            </span>
          </div>
        ) : null}
      </div>

      <svg
        role="img"
        aria-label={ariaLabel}
        data-testid="health-capacity-svg"
        viewBox={`0 0 ${W} ${H}`}
        className="h-44 w-full overflow-visible"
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
                {formatBytes(tick)}
              </text>
            </g>
          );
        })}

        {showThresholdLine && thresholdBytes ? (
          <line
            data-testid="health-capacity-threshold-line"
            x1={padL}
            y1={getY(thresholdBytes)}
            x2={W - padR}
            y2={getY(thresholdBytes)}
            stroke="var(--status-danger)"
            strokeWidth={1.25}
            strokeDasharray="5 4"
          />
        ) : null}

        {areaPath ? (
          <path d={areaPath} fill="var(--chart-1)" fillOpacity={0.14} />
        ) : null}

        {totalPts.length >= 2 ? (
          <polyline
            points={totalPts
              .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
              .join(" ")}
            fill="none"
            stroke="var(--chart-1)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {dataPts.length >= 2 ? (
          <polyline
            points={dataPts
              .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
              .join(" ")}
            fill="none"
            stroke="var(--chart-2)"
            strokeWidth={1.5}
            strokeDasharray="3 3"
          />
        ) : null}

        {totalPts.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={activeIdx === idx ? 4.5 : 3}
            fill="var(--chart-1)"
            className="cursor-pointer stroke-card"
            strokeWidth={1.5}
            tabIndex={0}
            aria-label={`${formatShortAxisDate(series[idx].capturedAt)} ${formatBytes(series[idx].totalBytes)}`}
            onMouseEnter={() => setActiveIdx(idx)}
            onFocus={() => setActiveIdx(idx)}
            onBlur={() => setActiveIdx(null)}
          />
        ))}

        {series.length > 0 ? (
          <>
            <text
              x={getX(0)}
              y={H - 6}
              textAnchor={series.length === 1 ? "middle" : "start"}
              className="fill-muted-foreground font-mono text-[9px]"
            >
              {formatShortAxisDate(series[0].capturedAt)}
            </text>
            {series.length > 1 ? (
              <text
                x={getX(series.length - 1)}
                y={H - 6}
                textAnchor="end"
                className="fill-muted-foreground font-mono text-[9px]"
              >
                {formatShortAxisDate(series[series.length - 1].capturedAt)}
              </text>
            ) : null}
          </>
        ) : null}
      </svg>
    </div>
  );
}

function DiurnalWorkloadChart({
  buckets,
  peakHourUtc,
  quietHourUtc,
  ariaLabel,
  emptyMessage,
  writesLabel,
  readsLabel,
}: {
  buckets: readonly DBHealthDiurnalHourBucket[];
  peakHourUtc: number | null;
  quietHourUtc: number | null;
  ariaLabel: string;
  emptyMessage: string;
  writesLabel: string;
  readsLabel: string;
}) {
  const [activeHour, setActiveHour] = useState<number | null>(null);

  const byHour = useMemo(() => {
    const map = new Map<number, DBHealthDiurnalHourBucket>();
    for (const b of buckets) {
      map.set(b.hourUtc, b);
    }
    return map;
  }, [buckets]);

  if (buckets.length === 0) {
    return (
      <div
        data-testid="health-diurnal-empty"
        className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-6 text-center text-xs text-muted-foreground"
      >
        {emptyMessage}
      </div>
    );
  }

  const hours = Array.from({ length: 24 }, (_, h) => {
    const found = byHour.get(h);
    return {
      hourUtc: h,
      writeRows: found?.writeRows ?? 0,
      readRows: found?.readRows ?? 0,
      sampleCount: found?.sampleCount ?? 0,
    };
  });

  const maxTotal = Math.max(
    1,
    ...hours.map((h) => h.writeRows + h.readRows),
  );

  const W = 520;
  const H = 160;
  const padL = 12;
  const padR = 12;
  const padT = 14;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const slotW = plotW / 24;
  const barW = Math.max(8, slotW * 0.68);
  const activeBucket = activeHour !== null ? hours[activeHour] : null;

  return (
    <div className="space-y-1.5" onMouseLeave={() => setActiveHour(null)}>
      <div className="min-h-5 text-[11px]">
        {activeBucket ? (
          <div
            role="status"
            data-testid="health-diurnal-tooltip"
            className="flex flex-wrap items-center gap-x-3 rounded border border-border bg-popover px-2 py-0.5 font-mono text-popover-foreground"
          >
            <span>{formatHourUtc(activeBucket.hourUtc)}:00 UTC</span>
            <span>
              {writesLabel}: {activeBucket.writeRows.toLocaleString()}
            </span>
            <span>
              {readsLabel}: {activeBucket.readRows.toLocaleString()}
            </span>
          </div>
        ) : null}
      </div>

      <svg
        role="img"
        aria-label={ariaLabel}
        data-testid="health-diurnal-svg"
        viewBox={`0 0 ${W} ${H}`}
        className="h-40 w-full overflow-visible"
      >
        <line
          x1={padL}
          y1={padT + plotH}
          x2={W - padR}
          y2={padT + plotH}
          className="stroke-border"
          strokeWidth={1}
        />

        {hours.map((h) => {
          const cx = padL + h.hourUtc * slotW + slotW / 2;
          const total = h.writeRows + h.readRows;
          const totalH = total > 0 ? Math.max(2, (total / maxTotal) * plotH) : 0;
          const writeH =
            total > 0 ? (h.writeRows / total) * totalH : 0;
          const readH = Math.max(0, totalH - writeH);
          const isPeak = peakHourUtc === h.hourUtc;
          const isQuiet = quietHourUtc === h.hourUtc;

          return (
            <g
              key={h.hourUtc}
              data-testid={`health-diurnal-hour-${h.hourUtc}`}
              data-peak={isPeak ? "true" : "false"}
              data-quiet={isQuiet ? "true" : "false"}
            >
              {isPeak || isQuiet ? (
                <rect
                  x={cx - slotW / 2 + 1}
                  y={padT}
                  width={slotW - 2}
                  height={plotH}
                  rx={2}
                  fill={isPeak ? "var(--status-danger)" : "var(--status-success)"}
                  fillOpacity={0.12}
                />
              ) : null}
              {readH > 0 ? (
                <rect
                  x={cx - barW / 2}
                  y={padT + plotH - totalH}
                  width={barW}
                  height={readH}
                  rx={1.5}
                  fill="var(--chart-2)"
                  fillOpacity={0.75}
                />
              ) : null}
              {writeH > 0 ? (
                <rect
                  x={cx - barW / 2}
                  y={padT + plotH - writeH}
                  width={barW}
                  height={writeH}
                  rx={1.5}
                  fill={isPeak ? "var(--status-danger)" : "var(--chart-1)"}
                  fillOpacity={0.9}
                />
              ) : null}
              <rect
                x={cx - slotW / 2}
                y={padT}
                width={slotW}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-label={`${formatHourUtc(h.hourUtc)}:00 UTC ${writesLabel} ${h.writeRows}, ${readsLabel} ${h.readRows}`}
                className="cursor-pointer outline-none focus-visible:stroke-ring"
                onMouseEnter={() => setActiveHour(h.hourUtc)}
                onFocus={() => setActiveHour(h.hourUtc)}
                onBlur={() => setActiveHour(null)}
              />
              {h.hourUtc % 4 === 0 || h.hourUtc === 23 ? (
                <text
                  x={cx}
                  y={H - 6}
                  textAnchor="middle"
                  className="fill-muted-foreground font-mono text-[9px]"
                >
                  {formatHourUtc(h.hourUtc)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function DBDiagHealthTab({
  resourceId,
  engine = null,
  targetGeneration,
  persistedOnly = false,
  canCreateChange,
  onTargetGenerationChanged,
}: DBDiagHealthTabProps) {
  const t = useTranslations("dbDiagnostics.healthProfile");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();
  const router = useRouter();
  const session = useOperatorSession();

  const operatorScope = deriveOperatorStorageScope(session.identity);
  const role = session.loading ? null : (session.identity?.role ?? null);
  const effectiveCanCreateChange =
    canCreateChange ?? (role === "admin" || role === "editor");

  const [severityFilter, setSeverityFilter] =
    useState<FindingSeverityFilter>("all");
  const [checksOpen, setChecksOpen] = useState(true);
  const [copiedFindingId, setCopiedFindingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [reboundPendingGen, setReboundPendingGen] = useState<number | null>(
    null,
  );

  const mountedRef = useRef(true);
  const activeResourceIdRef = useRef(resourceId);
  const activeTargetGenerationRef = useRef<number | null>(targetGeneration);
  const onTargetGenerationChangedRef = useRef(onTargetGenerationChanged);
  onTargetGenerationChangedRef.current = onTargetGenerationChanged;
  const notifiedReboundGenRef = useRef<number | null>(null);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);
  const publishSeqRef = useRef(0);
  const manualPublishEpochByKeyRef = useRef<Map<string, number>>(new Map());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      refreshAbortRef.current?.abort();
      refreshSeqRef.current += 1;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    activeResourceIdRef.current = resourceId;
    activeTargetGenerationRef.current = targetGeneration;
  }, [resourceId, targetGeneration]);

  const queryKey = useMemo(
    () => dbDiagnosticsQueryKeys.healthProfile(resourceId, targetGeneration),
    [resourceId, targetGeneration],
  );

  useEffect(() => {
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = null;
    refreshSeqRef.current += 1;
    notifiedReboundGenRef.current = null;
    setRefreshing(false);
    setRefreshError(null);
    setHandoffError(null);
    setReboundPendingGen(null);
    setSeverityFilter("all");
    setCopiedFindingId(null);
  }, [resourceId, targetGeneration]);

  const profileQuery = useQuery({
    queryKey,
    ...(targetGeneration === null
      ? {
          staleTime: 0,
          gcTime: 0,
          refetchOnMount: "always" as const,
        }
      : {}),
    queryFn: async ({ signal }) => {
      const keyHash = JSON.stringify(queryKey);
      const startEpoch = manualPublishEpochByKeyRef.current.get(keyHash) ?? 0;
      const result = await getDatabaseHealthProfile(resourceId, undefined, {
        signal,
      });
      const latestEpoch = manualPublishEpochByKeyRef.current.get(keyHash) ?? 0;
      if (latestEpoch > startEpoch) {
        const cached =
          queryClient.getQueryData<DBHealthProfileResponse>(queryKey);
        if (cached) return cached;
      }
      return result;
    },
    retry: false,
  });

  // Detect verified target rebind on normal persisted GET and initiate recovery.
  useEffect(() => {
    const fetched = profileQuery.data;
    if (
      !fetched ||
      fetched.resourceId !== resourceId ||
      targetGeneration === null ||
      fetched.targetGeneration <= 0 ||
      fetched.targetGeneration === targetGeneration
    ) {
      return;
    }
    const nextGen = fetched.targetGeneration;
    setReboundPendingGen(nextGen);
    queryClient.removeQueries({ queryKey, exact: true });
    if (nextGen > targetGeneration) {
      const nextKey = dbDiagnosticsQueryKeys.healthProfile(resourceId, nextGen);
      queryClient.setQueryData(nextKey, fetched);
    }
    if (notifiedReboundGenRef.current !== nextGen) {
      notifiedReboundGenRef.current = nextGen;
      onTargetGenerationChangedRef.current?.(nextGen);
    }
  }, [profileQuery.data, resourceId, targetGeneration, queryKey, queryClient]);

  const data =
    reboundPendingGen === null &&
    profileQuery.data &&
    profileQuery.data.resourceId === resourceId &&
    (targetGeneration === null ||
      profileQuery.data.targetGeneration === targetGeneration ||
      profileQuery.data.targetGeneration === 0)
      ? profileQuery.data
      : null;

  async function handleRefresh() {
    if (persistedOnly) return;
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    refreshSeqRef.current += 1;
    const seq = refreshSeqRef.current;
    const reqResourceId = resourceId;
    const reqTargetGeneration = targetGeneration;
    const reqQueryKey = queryKey;
    const reqKeyHash = JSON.stringify(reqQueryKey);

    setRefreshing(true);
    setRefreshError(null);
    try {
      const fresh = await getDatabaseHealthProfile(
        reqResourceId,
        { refresh: true },
        { signal: controller.signal },
      );
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        refreshSeqRef.current !== seq ||
        activeResourceIdRef.current !== reqResourceId ||
        activeTargetGenerationRef.current !== reqTargetGeneration
      ) {
        return;
      }
      if (fresh.resourceId !== reqResourceId) {
        return;
      }
      const matchesGen =
        reqTargetGeneration === null ||
        fresh.targetGeneration === reqTargetGeneration ||
        fresh.targetGeneration === 0;
      if (matchesGen) {
        await queryClient.cancelQueries({ queryKey: reqQueryKey, exact: true });
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          refreshSeqRef.current !== seq ||
          activeResourceIdRef.current !== reqResourceId ||
          activeTargetGenerationRef.current !== reqTargetGeneration
        ) {
          return;
        }
        publishSeqRef.current += 1;
        manualPublishEpochByKeyRef.current.set(reqKeyHash, publishSeqRef.current);
        queryClient.setQueryData(reqQueryKey, fresh);
        void queryClient.invalidateQueries({
          queryKey: ["db-diagnostics", "fleet-health-summary"],
          refetchType: "none",
        });
      } else {
        // Verified target rebind (e.g. gen 1 -> gen 2): suppress stale gen-1 data,
        // seed the confirmed generation cache when advancing, and revalidate overview.
        await queryClient.cancelQueries({ queryKey: reqQueryKey, exact: true });
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          refreshSeqRef.current !== seq ||
          activeResourceIdRef.current !== reqResourceId ||
          activeTargetGenerationRef.current !== reqTargetGeneration
        ) {
          return;
        }
        publishSeqRef.current += 1;
        manualPublishEpochByKeyRef.current.set(reqKeyHash, publishSeqRef.current);
        queryClient.removeQueries({ queryKey: reqQueryKey, exact: true });
        setReboundPendingGen(fresh.targetGeneration);
        if (fresh.targetGeneration > reqTargetGeneration) {
          const nextQueryKey = dbDiagnosticsQueryKeys.healthProfile(
            reqResourceId,
            fresh.targetGeneration,
          );
          queryClient.setQueryData(nextQueryKey, fresh);
        }
        void queryClient.invalidateQueries({
          queryKey: ["db-diagnostics", "fleet-health-summary"],
          refetchType: "none",
        });
        if (notifiedReboundGenRef.current !== fresh.targetGeneration) {
          notifiedReboundGenRef.current = fresh.targetGeneration;
          onTargetGenerationChangedRef.current?.(fresh.targetGeneration);
        }
      }
    } catch (err) {
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        refreshSeqRef.current !== seq ||
        activeResourceIdRef.current !== reqResourceId ||
        activeTargetGenerationRef.current !== reqTargetGeneration
      ) {
        return;
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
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

  function handleDraftFindingChange(
    finding: DBHealthFinding,
    target: DraftChangeTarget,
  ) {
    if (!effectiveCanCreateChange) return;
    const effectiveEng = engine ?? data?.engine ?? "";
    const isPg = isPostgresDiagEngine(effectiveEng);
    const objectLabel = [
      finding.databaseName,
      finding.tableName,
      finding.objectName,
    ]
      .filter(Boolean)
      .join(".");
    const localizedActionLabel = resolveHealthActionLabel(
      finding.actionHint,
      t,
    );
    const localizedFindingTitle = resolveHealthFindingTitle(finding, t);
    const localizedFindingSummary = resolveHealthFindingSummary(finding, t);
    const title = [
      localizedActionLabel || localizedFindingTitle,
      objectLabel,
    ]
      .filter(Boolean)
      .join(": ")
      .slice(0, 200);
    const description = [localizedFindingTitle, localizedFindingSummary]
      .filter(Boolean)
      .join(" — ");
    const suggestedSql = finding.actionHint.suggestedSql?.trim() ?? "";

    if (suggestedSql) {
      const saved = savePendingChangeSql(suggestedSql, operatorScope, {
        source: "health_profile",
        engine: effectiveEng || null,
        targetId: target.resourceId,
        database: isPg ? null : finding.databaseName || null,
        schema: isPg ? finding.databaseName || null : null,
        title,
        description,
        changeType: target.changeType,
        executionKind: "managed_sql",
      });
      if (!saved) {
        setHandoffError(t("findings.handoffFailed"));
        return;
      }
    }
    setHandoffError(null);
    const params = new URLSearchParams();
    params.set("newChange", "1");
    params.set("resourceId", String(target.resourceId));
    params.set("changeType", target.changeType);
    router.push(`/changes?${params.toString()}`);
  }

  async function handleCopySql(findingId: string, sql: string) {
    const ok = await copyToClipboard(sql);
    if (!ok) return;
    setCopiedFindingId(findingId);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedFindingId(null);
      copyTimerRef.current = null;
    }, 2000);
  }

  const findings = useMemo(() => data?.findings ?? [], [data?.findings]);
  const findingCounts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let info = 0;
    for (const f of findings) {
      if (f.severity === "critical") critical += 1;
      else if (f.severity === "warning") warning += 1;
      else info += 1;
    }
    return { all: findings.length, critical, warning, info };
  }, [findings]);

  const filteredFindings = useMemo(() => {
    if (severityFilter === "all") return findings;
    return findings.filter((f) => f.severity === severityFilter);
  }, [findings, severityFilter]);

  const checks = data?.checks ?? [];
  const availableCheckCount = checks.filter(
    (c) => c.status === "available",
  ).length;

  const isBusy = refreshing || profileQuery.isFetching;
  const effectiveEngine = engine ?? data?.engine ?? "";

  return (
    <div
      role="tabpanel"
      data-testid="db-diag-tabpanel-health"
      data-engine={effectiveEngine}
      data-target-generation={targetGeneration ?? ""}
      className="space-y-4"
    >
      {/* Top description + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{t("description")}</span>
        <div className="flex flex-wrap items-center gap-2">
          {data?.capturedAt ? (
            <span className="font-mono text-[11px]">
              {t("capturedAt", {
                time: formatDateTimeSafe(data.capturedAt, locale),
              })}
            </span>
          ) : null}
          {!persistedOnly ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              data-testid="health-profile-refresh-btn"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
            >
              <RefreshCw
                className={cn("mr-1.5 size-3.5", isBusy && "animate-spin")}
                aria-hidden
              />
              {refreshing ? t("refreshing") : t("refresh")}
            </Button>
          ) : null}
        </div>
      </div>

      {persistedOnly ? (
        <div
          role="status"
          data-testid="health-persisted-only-notice"
          className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{t("persistedOnlyTitle")}</p>
            <p className="mt-0.5">{t("persistedOnlyDescription")}</p>
          </div>
        </div>
      ) : null}

      {reboundPendingGen !== null ? (
        <div
          role="status"
          data-testid="health-rebound-syncing"
          className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <RefreshCw className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />
          <span>{t("reboundSyncing", { generation: reboundPendingGen })}</span>
        </div>
      ) : null}

      {profileQuery.isError || refreshError || handoffError ? (
        <div
          role="alert"
          data-testid="health-profile-error-alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {handoffError ??
              refreshError ??
              (profileQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, profileQuery.error)
                : tErrors("unexpected"))}
          </span>
        </div>
      ) : null}

      {profileQuery.isPending && !data ? (
        <div className="space-y-4" data-testid="health-profile-loading">
          <Skeleton className="h-40 w-full rounded-xl" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      ) : data ? (
        <>
          {/* Honest capability degradation banner */}
          {data.capabilityStatus !== "available" ? (
            <div
              role="status"
              data-testid="health-capability-banner"
              data-capability-status={data.capabilityStatus}
              className={cn(
                "flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs",
                capabilityBannerToneClass(data.capabilityStatus),
              )}
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {t("capabilityTitle", {
                    status: t(`capabilityStatuses.${data.capabilityStatus}`),
                  })}
                </p>
                <p>
                  {resolveHealthCapabilityDescription(
                    data.capabilityStatus,
                    data.capabilityReason,
                    t,
                  )}
                </p>
              </div>
            </div>
          ) : null}

          {data.wholeInstanceRedacted ? (
            <div
              role="status"
              data-testid="health-redacted-banner"
              className="flex items-start gap-2.5 rounded-lg border border-primary/35 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground"
            >
              <Shield className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <div>
                <p className="font-semibold">{t("redactedTitle")}</p>
                <p className="mt-0.5 text-muted-foreground">
                  {t("redactedDescription")}
                </p>
              </div>
            </div>
          ) : null}

          {/* Hero Score Gauge + Metadata */}
          {(() => {
            const isScored =
              typeof data.overallScore === "number" &&
              Number.isFinite(data.overallScore) &&
              data.grade !== "unknown";
            const clampedScore = isScored
              ? Math.max(0, Math.min(100, data.overallScore as number))
              : 0;
            const dashOffset = GAUGE_ARC_LENGTH * (1 - clampedScore / 100);
            const deltaText = formatScoreDelta(data.scoreDelta24h);
            const strokeColor = healthGradeStrokeColor(data.grade);

            return (
              <section
                data-testid="health-hero-section"
                className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 md:flex-row md:items-center md:justify-between"
              >
                <div className="flex flex-col items-center gap-4 sm:flex-row">
                  <div className="flex flex-col items-center">
                    <svg
                      role="img"
                      aria-label={
                        isScored
                          ? `${t("scoreLabel")}: ${data.overallScore} (${data.grade})`
                          : `${t("scoreLabel")}: ${t("unscored")}`
                      }
                      data-testid="health-score-gauge"
                      viewBox={`0 0 ${GAUGE_VIEWBOX_WIDTH} ${GAUGE_VIEWBOX_HEIGHT}`}
                      className="h-28 w-48 max-w-full overflow-visible"
                    >
                      <path
                        d={GAUGE_ARC_PATH}
                        fill="none"
                        className={isScored ? "stroke-muted" : "stroke-border"}
                        strokeWidth={12}
                        strokeLinecap="round"
                        strokeDasharray={isScored ? undefined : "5 6"}
                      />
                      {isScored && clampedScore > 0 ? (
                        <path
                          data-testid="health-score-gauge-fill"
                          d={GAUGE_ARC_PATH}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={12}
                          strokeLinecap="round"
                          strokeDasharray={GAUGE_ARC_LENGTH.toFixed(2)}
                          strokeDashoffset={dashOffset.toFixed(2)}
                        />
                      ) : null}
                      {isScored ? (
                        <>
                          <text
                            x={GAUGE_CX}
                            y={GAUGE_CY - 20}
                            textAnchor="middle"
                            data-testid="health-score-value"
                            className="fill-foreground font-mono text-2xl font-bold tabular-nums"
                          >
                            {data.overallScore}
                          </text>
                          <text
                            x={GAUGE_CX}
                            y={GAUGE_CY - 3}
                            textAnchor="middle"
                            className="fill-muted-foreground text-[11px]"
                          >
                            {t("scoreOutOf", { score: data.overallScore as number })}
                          </text>
                        </>
                      ) : (
                        <text
                          x={GAUGE_CX}
                          y={GAUGE_CY - 12}
                          textAnchor="middle"
                          data-testid="health-score-unscored"
                          className="fill-muted-foreground text-sm font-medium"
                        >
                          {t("unscored")}
                        </text>
                      )}
                    </svg>
                  </div>

                  <div className="space-y-2 text-center sm:text-left">
                    <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                      <h3 className="text-sm font-semibold text-foreground">
                        {t("scoreLabel")}
                      </h3>
                      <Badge
                        variant="outline"
                        data-testid="health-grade-pill"
                        data-grade={data.grade}
                        className={cn(
                          "font-mono text-xs font-semibold",
                          healthGradeToneClass(data.grade),
                        )}
                      >
                        {isScored
                          ? t("gradeLabel", { grade: data.grade })
                          : t("unscored")}
                      </Badge>
                      {deltaText ? (
                        <Badge
                          variant="outline"
                          data-testid="health-score-delta"
                          className={cn(
                            "gap-0.5 font-mono text-[11px] tabular-nums",
                            (data.scoreDelta24h ?? 0) > 0
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : (data.scoreDelta24h ?? 0) < 0
                                ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                : "border-border bg-muted text-muted-foreground",
                          )}
                        >
                          {(data.scoreDelta24h ?? 0) > 0 ? (
                            <ArrowUpRight className="size-3" aria-hidden />
                          ) : (data.scoreDelta24h ?? 0) < 0 ? (
                            <ArrowDownRight className="size-3" aria-hidden />
                          ) : null}
                          {t("delta24h", { delta: deltaText })}
                        </Badge>
                      ) : null}
                    </div>

                    {!isScored ? (
                      <p className="text-xs text-muted-foreground">
                        {t("unscoredHint")}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground sm:justify-start">
                      <Badge
                        variant="secondary"
                        data-testid="health-policy-scope-badge"
                        className="font-mono text-[11px]"
                      >
                        {t("policyScope", {
                          scope: data.policyScopeKey,
                          version: data.policyVersion,
                        })}
                      </Badge>
                    </div>
                  </div>
                </div>

                {data.scoreHistory.length >= 2 ? (
                  <div className="flex flex-col items-center gap-1 md:items-end">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {t("scoreHistoryTitle")}
                    </span>
                    <ScoreSparkline
                      points={data.scoreHistory}
                      ariaLabel={t("scoreHistoryTitle")}
                    />
                  </div>
                ) : null}
              </section>
            );
          })()}

          {/* 5-Dimension Breakdown Cards */}
          <section className="space-y-2.5" data-testid="health-dimensions-section">
            <h4 className="text-sm font-semibold text-foreground">
              {t("dimensions.title")}
            </h4>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {data.dimensions.map((dim) => {
                const dimScored =
                  typeof dim.score === "number" && Number.isFinite(dim.score);
                const pct = dimScored
                  ? Math.max(0, Math.min(100, dim.score as number))
                  : 0;
                return (
                  <div
                    key={dim.key}
                    data-testid={`health-dimension-${dim.key}`}
                    data-status={dim.status}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-card p-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="text-xs font-semibold text-foreground">
                          {t(`dimensions.keys.${dim.key}`)}
                        </span>
                        <Badge
                          variant="outline"
                          className={cn(
                            "shrink-0 text-[10px]",
                            healthCheckStatusToneClass(dim.status),
                          )}
                        >
                          {t(`checks.statuses.${dim.status}`)}
                        </Badge>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-xl font-semibold tabular-nums text-foreground">
                          {dimScored ? dim.score : "—"}
                        </span>
                        <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                          <span>{t("dimensions.weight", { weight: dim.weight })}</span>
                          {dim.deduction > 0 ? (
                            <span className="text-destructive">
                              {t("dimensions.deduction", {
                                deduction: dim.deduction,
                              })}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            !dimScored
                              ? "bg-muted-foreground/30"
                              : pct >= 80
                                ? "bg-emerald-500"
                                : pct >= 60
                                  ? "bg-amber-500"
                                  : "bg-rose-500",
                          )}
                          style={{ width: `${dimScored ? pct : 0}%` }}
                        />
                      </div>
                    </div>
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {resolveHealthDimensionSummary(dim, t)}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Honest Check Availability Matrix */}
          <section
            data-testid="health-checks-section"
            className="rounded-xl border border-border bg-card p-3.5 space-y-2.5"
          >
            <button
              type="button"
              data-testid="health-checks-toggle"
              aria-expanded={checksOpen}
              onClick={() => setChecksOpen((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-2">
                {checksOpen ? (
                  <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
                ) : (
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                )}
                <h4 className="text-xs font-semibold text-foreground">
                  {t("checks.title")}
                </h4>
              </div>
              <Badge variant="outline" className="font-mono text-[11px]">
                {t("checks.toggle", {
                  available: availableCheckCount,
                  total: checks.length,
                })}
              </Badge>
            </button>

            {checksOpen ? (
              checks.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("checks.empty")}</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {checks.map((chk) => {
                    const localizedCheckLabel = resolveHealthCheckLabel(
                      chk.checkKey,
                      t,
                    );
                    const localizedCheckReason = resolveHealthCheckReason(
                      chk.reason,
                      t,
                    );
                    return (
                      <div
                        key={chk.checkKey}
                        data-testid={`health-check-${chk.checkKey}`}
                        data-check-status={chk.status}
                        className="flex flex-col gap-1 rounded-lg border border-border/80 bg-background/60 px-2.5 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            title={chk.checkKey}
                            className="text-[11px] font-medium text-foreground"
                          >
                            {localizedCheckLabel}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "shrink-0 text-[10px]",
                              healthCheckStatusToneClass(chk.status),
                            )}
                          >
                            {t(`checks.statuses.${chk.status}`)}
                          </Badge>
                        </div>
                        {localizedCheckReason ? (
                          <p className="text-[11px] text-muted-foreground">
                            {localizedCheckReason}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )
            ) : null}
          </section>

          {/* Capacity Forecast + 24h Diurnal Workload & Hot/Cold Tables */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Capacity Forecast Card */}
            <section
              data-testid="health-capacity-forecast"
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <HardDrive className="size-4 text-primary" aria-hidden />
                  {t("capacity.title")}
                </h4>
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {t("capacity.samples", {
                      count: data.capacityForecast.sampleCount,
                    })}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px]",
                      healthCheckStatusToneClass(data.capacityForecast.status),
                    )}
                  >
                    {t(`checks.statuses.${data.capacityForecast.status}`)}
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-lg border border-border bg-background/60 p-2.5">
                  <p className="text-[11px] text-muted-foreground">
                    {t("capacity.currentStorage")}
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                    {formatBytes(data.capacityForecast.totalStorageBytes)}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background/60 p-2.5">
                  <p className="text-[11px] text-muted-foreground">
                    {t("capacity.threshold")}
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                    {formatBytes(data.capacityForecast.thresholdBytes)}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background/60 p-2.5">
                  <p className="text-[11px] text-muted-foreground">
                    {t("capacity.dailyGrowth")}
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                    {formatSignedBytes(
                      data.capacityForecast.estimatedDailyGrowthBytes,
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background/60 p-2.5">
                  <p className="text-[11px] text-muted-foreground">
                    {t("capacity.runway")}
                  </p>
                  {(() => {
                    const thresholdExceeded =
                      data.capacityForecast.totalStorageBytes !== null &&
                      data.capacityForecast.thresholdBytes > 0 &&
                      data.capacityForecast.totalStorageBytes >=
                        data.capacityForecast.thresholdBytes;
                    const capacityRiskFinding = data.findings.find(
                      (f) => f.code === "capacity_runway_risk",
                    );
                    const capacityDim = data.dimensions.find(
                      (d) => d.key === "capacity_runway",
                    );
                    const runwaySeverity: "critical" | "warning" | "normal" =
                      thresholdExceeded
                        ? "critical"
                        : capacityRiskFinding?.severity === "critical"
                          ? "critical"
                          : capacityRiskFinding?.severity === "warning"
                            ? "warning"
                            : data.capacityForecast.daysUntilThreshold !== null
                              ? capacityDim &&
                                capacityDim.status === "available" &&
                                capacityDim.deduction === 0
                                ? "normal"
                                : data.capacityForecast.daysUntilThreshold <=
                                    DEFAULT_DB_HEALTH_SCORING_THRESHOLDS.runwayDaysCrit
                                  ? "critical"
                                  : data.capacityForecast.daysUntilThreshold <=
                                      DEFAULT_DB_HEALTH_SCORING_THRESHOLDS.runwayDaysWarn
                                    ? "warning"
                                    : "normal"
                              : "normal";
                    const runwayToneClass =
                      runwaySeverity === "critical"
                        ? "text-destructive"
                        : runwaySeverity === "warning"
                          ? "text-amber-700 dark:text-amber-300"
                          : "text-foreground";
                    const runwayState = thresholdExceeded
                      ? "exceeded"
                      : data.capacityForecast.daysUntilThreshold !== null
                        ? "projected"
                        : "unavailable";
                    return (
                      <p
                        data-testid="health-capacity-runway"
                        data-runway-state={runwayState}
                        data-runway-severity={runwaySeverity}
                        className={cn(
                          "mt-0.5 font-mono text-sm font-semibold tabular-nums",
                          runwayToneClass,
                        )}
                      >
                        {thresholdExceeded
                          ? t("capacity.thresholdExceeded")
                          : data.capacityForecast.daysUntilThreshold !== null
                            ? t("capacity.runwayDays", {
                                days: data.capacityForecast.daysUntilThreshold,
                              })
                            : t("capacity.runwayUnavailable")}
                      </p>
                    );
                  })()}
                </div>
              </div>

              {(() => {
                const capacityReason = resolveHealthCapacityReason(
                  data.capacityForecast.reason,
                  t,
                );
                return capacityReason ? (
                  <p
                    data-testid="health-capacity-reason"
                    className="text-xs text-muted-foreground"
                  >
                    {capacityReason}
                  </p>
                ) : null;
              })()}

              <CapacityForecastChart
                series={data.capacityForecast.series}
                thresholdBytes={data.capacityForecast.thresholdBytes}
                ariaLabel={t("capacity.seriesLabel")}
                emptyMessage={t("capacity.emptySeries")}
                locale={locale}
                totalLabel={t("capacity.totalSeries")}
                dataLabel={t("capacity.dataSeries")}
                indexLabel={t("capacity.indexSeries")}
              />
            </section>

            {/* 24h Diurnal Workload & Hot/Cold Tables */}
            <section
              data-testid="health-workload-profile"
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Clock className="size-4 text-primary" aria-hidden />
                  {t("workload.title")}
                </h4>
                <div className="flex flex-wrap items-center gap-1.5">
                  {data.workloadProfile.peakHourUtc !== null ? (
                    <Badge
                      variant="outline"
                      data-testid="health-peak-hour-badge"
                      className="border-rose-500/40 bg-rose-500/10 font-mono text-[10px] text-rose-700 dark:text-rose-300"
                    >
                      {t("workload.peakHour", {
                        hour: formatHourUtc(data.workloadProfile.peakHourUtc),
                      })}
                    </Badge>
                  ) : null}
                  {data.workloadProfile.quietHourUtc !== null ? (
                    <Badge
                      variant="outline"
                      data-testid="health-quiet-hour-badge"
                      className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-700 dark:text-emerald-300"
                    >
                      {t("workload.quietHour", {
                        hour: formatHourUtc(data.workloadProfile.quietHourUtc),
                      })}
                    </Badge>
                  ) : null}
                </div>
              </div>

              <DiurnalWorkloadChart
                buckets={data.workloadProfile.diurnalUtcHours}
                peakHourUtc={data.workloadProfile.peakHourUtc}
                quietHourUtc={data.workloadProfile.quietHourUtc}
                ariaLabel={t("workload.diurnalAriaLabel")}
                emptyMessage={t("workload.noDiurnalData")}
                writesLabel={t("workload.writes")}
                readsLabel={t("workload.reads")}
              />

              {/* Hot & Cold Tables */}
              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                <div data-testid="health-hot-tables" className="space-y-1.5">
                  <p className="flex items-center gap-1 text-xs font-semibold text-foreground">
                    <Flame className="size-3.5 text-orange-500" aria-hidden />
                    {t("workload.hotTablesTitle")}
                  </p>
                  {data.workloadProfile.hotTables.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      {t("workload.emptyHotTables")}
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {data.workloadProfile.hotTables.map((item) => {
                        const lifecycleHref =
                          normalizeSafeInternalHref(item.lifecycleHref) ??
                          buildTableLifecycleHref({
                            targetId: resourceId,
                            database: item.databaseName,
                            table: item.tableName,
                          });
                        return (
                          <li
                            key={item.tableKey}
                            className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-mono text-[11px] font-medium text-foreground">
                                {item.tableKey}
                              </p>
                              <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                {t("workload.writes24h", {
                                  count: item.totalWrites24h.toLocaleString(),
                                })}{" "}
                                ·{" "}
                                {t("workload.writeRatio", {
                                  pct: formatPct(item.writeRatioPct),
                                })}
                              </p>
                            </div>
                            <Link
                              href={lifecycleHref}
                              data-testid={`health-hot-table-lifecycle-${item.tableKey}`}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent"
                            >
                              <History className="size-3" aria-hidden />
                              {t("workload.openLifecycle")}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div data-testid="health-cold-tables" className="space-y-1.5">
                  <p className="flex items-center gap-1 text-xs font-semibold text-foreground">
                    <Snowflake className="size-3.5 text-sky-500" aria-hidden />
                    {t("workload.coldTablesTitle")}
                  </p>
                  {data.workloadProfile.coldTables.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      {t("workload.emptyColdTables")}
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {data.workloadProfile.coldTables.map((item) => {
                        const lifecycleHref =
                          normalizeSafeInternalHref(item.lifecycleHref) ??
                          buildTableLifecycleHref({
                            targetId: resourceId,
                            database: item.databaseName,
                            table: item.tableName,
                          });
                        return (
                          <li
                            key={item.tableKey}
                            className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-mono text-[11px] font-medium text-foreground">
                                {item.tableKey}
                              </p>
                              <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                {t("workload.reads24h", {
                                  count: item.totalReads24h.toLocaleString(),
                                })}
                              </p>
                            </div>
                            <Link
                              href={lifecycleHref}
                              data-testid={`health-cold-table-lifecycle-${item.tableKey}`}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent"
                            >
                              <History className="size-3" aria-hidden />
                              {t("workload.openLifecycle")}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Actionable Findings List */}
          <section className="space-y-3" data-testid="health-findings-section">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Database className="size-4 text-primary" aria-hidden />
                {t("findings.title")}
              </h4>
              <div
                role="group"
                aria-label={t("findings.title")}
                className="flex flex-wrap items-center gap-1"
              >
                {(["all", "critical", "warning", "info"] as const).map(
                  (sev) => {
                    const active = severityFilter === sev;
                    return (
                      <button
                        key={sev}
                        type="button"
                        data-testid={`health-finding-filter-${sev}`}
                        aria-pressed={active}
                        onClick={() => setSeverityFilter(sev)}
                        className={cn(
                          "h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors",
                          active
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                      >
                        {t(`findings.filters.${sev}`, {
                          count: findingCounts[sev],
                        })}
                      </button>
                    );
                  },
                )}
              </div>
            </div>

            {findings.length === 0 ? (
              <div
                data-testid="health-findings-empty"
                className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-3 text-xs text-emerald-800 dark:text-emerald-200"
              >
                <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                <span>{t("findings.empty")}</span>
              </div>
            ) : filteredFindings.length === 0 ? (
              <p
                data-testid="health-findings-filtered-empty"
                className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-5 text-center text-xs text-muted-foreground"
              >
                {t("findings.emptyFiltered")}
              </p>
            ) : (
              <div className="space-y-2.5">
                {filteredFindings.map((finding) => {
                  const objectLabel = [
                    finding.databaseName,
                    finding.tableName,
                    finding.objectName,
                  ]
                    .filter(Boolean)
                    .join(".");
                  const primaryHref = normalizeHealthPrimaryHref(
                    finding.actionHint.href,
                  );
                  const maintenanceHref = buildHealthMaintenanceHref(
                    resourceId,
                    effectiveEngine,
                    finding,
                  );
                  const draftTarget = parseDraftChangeTarget(
                    finding,
                    primaryHref,
                    resourceId,
                  );
                  const lifecycleHref =
                    normalizeSafeInternalHref(
                      finding.actionHint.lifecycleHref,
                    ) ??
                    (finding.tableName
                      ? buildTableLifecycleHref({
                          targetId: resourceId,
                          database: finding.databaseName,
                          table: finding.tableName,
                        })
                      : null);
                  const metricEntries = Object.entries(finding.metrics ?? {})
                    .map(([k, v]) => formatLocalizedMetricBadge(k, v, t, finding))
                    .filter((item): item is string => item !== null);
                  const localizedTitle = resolveHealthFindingTitle(finding, t);
                  const localizedSummary = resolveHealthFindingSummary(
                    finding,
                    t,
                  );
                  const localizedActionLabel = resolveHealthActionLabel(
                    finding.actionHint,
                    t,
                  );
                  const showPrimaryLink =
                    !draftTarget &&
                    Boolean(primaryHref) &&
                    primaryHref !== lifecycleHref &&
                    primaryHref !== maintenanceHref;
                  const isCopied = copiedFindingId === finding.id;

                  return (
                    <article
                      key={finding.id}
                      data-testid={`health-finding-${finding.id}`}
                      data-severity={finding.severity}
                      className="space-y-2.5 rounded-xl border border-border bg-card p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] font-semibold uppercase",
                                healthFindingSeverityToneClass(finding.severity),
                              )}
                            >
                              {t(`findings.severities.${finding.severity}`)}
                            </Badge>
                            <Badge variant="secondary" className="text-[10px]">
                              {t(`dimensions.keys.${finding.dimension}`)}
                            </Badge>
                            {finding.deduction > 0 ? (
                              <Badge
                                variant="outline"
                                className="border-destructive/30 font-mono text-[10px] text-destructive tabular-nums"
                              >
                                {t("findings.deduction", {
                                  deduction: finding.deduction,
                                })}
                              </Badge>
                            ) : null}
                            {objectLabel ? (
                              <span className="font-mono text-xs font-medium text-foreground">
                                {objectLabel}
                              </span>
                            ) : null}
                          </div>
                          <h5 className="text-sm font-semibold text-foreground">
                            {localizedTitle}
                          </h5>
                          <p className="text-xs text-muted-foreground">
                            {localizedSummary}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {draftTarget ? (
                            effectiveCanCreateChange ? (
                              <button
                                type="button"
                                data-testid={`health-finding-action-${finding.id}`}
                                onClick={() =>
                                  handleDraftFindingChange(finding, draftTarget)
                                }
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary hover:bg-primary/15"
                              >
                                <ExternalLink className="size-3" aria-hidden />
                                {localizedActionLabel}
                              </button>
                            ) : null
                          ) : showPrimaryLink && primaryHref ? (
                            <Link
                              href={primaryHref}
                              data-testid={`health-finding-action-${finding.id}`}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary hover:bg-primary/15"
                            >
                              <ExternalLink className="size-3" aria-hidden />
                              {localizedActionLabel}
                            </Link>
                          ) : null}
                          {maintenanceHref ? (
                            <Link
                              href={maintenanceHref}
                              data-testid={`health-finding-maintenance-${finding.code}`}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-purple-500/40 bg-purple-500/10 px-2.5 text-xs font-medium text-purple-800 hover:bg-purple-500/15 dark:text-purple-200"
                            >
                              <Wrench className="size-3" aria-hidden />
                              {isPostgresDiagEngine(effectiveEngine)
                                ? t("findings.openMaintenancePg")
                                : t("findings.openMaintenanceArchive")}
                            </Link>
                          ) : null}
                          {lifecycleHref ? (
                            <Link
                              href={lifecycleHref}
                              data-testid={`health-finding-lifecycle-${finding.id}`}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-accent"
                            >
                              <History className="size-3" aria-hidden />
                              {t("findings.openLifecycle")}
                            </Link>
                          ) : null}
                        </div>
                      </div>

                      {metricEntries.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {metricEntries.map((chip) => (
                            <span
                              key={chip}
                              className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      {finding.actionHint?.suggestedSql ? (
                        <div className="space-y-1 rounded-lg border border-border bg-muted/35 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {t("findings.suggestedSql")}
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2 text-[11px]"
                              data-testid={`health-finding-copy-sql-${finding.id}`}
                              onClick={() =>
                                void handleCopySql(
                                  finding.id,
                                  finding.actionHint!.suggestedSql!,
                                )
                              }
                            >
                              {isCopied ? (
                                <Check
                                  className="mr-1 size-3 text-emerald-600"
                                  aria-hidden
                                />
                              ) : (
                                <Copy className="mr-1 size-3" aria-hidden />
                              )}
                              {isCopied
                                ? t("findings.copiedSql")
                                : t("findings.copySql")}
                            </Button>
                          </div>
                          <pre className="overflow-x-auto font-mono text-[11px] text-foreground">
                            <code>{finding.actionHint.suggestedSql}</code>
                          </pre>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

export default DBDiagHealthTab;
