"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  RefreshCw,
  Search,
  Shield,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { useRouter } from "@/lib/router";
import { saveQueryWorkbenchHandoff } from "@/lib/query-workbench-handoff";
import { ApiError } from "@/services/api-client";
import { dbDiagnosticsQueryKeys } from "@/services/db-diagnostics";
import {
  dbSlowQueriesQueryKeys,
  getDatabaseSlowQueriesTop,
  getDatabaseSlowQueriesTrends,
} from "@/services/db-slow-queries";
import type {
  DBDiagOverviewResponse,
  DBDiagSlowDigestItem,
} from "@/types/db-diagnostics";
import type {
  DBSlowQueryDraftIndexResponse,
  DBSlowQueryRiskTag,
  DBSlowQuerySortBy,
  DBSlowQueryTopItem,
  DBSlowQueryTrendPoint,
} from "@/types/db-slow-queries";
import { DBDiagCapabilityBadge, formatMs } from "./db-diag-badges";
import { DBDiagIndexDraftDialog } from "./db-diag-index-draft-dialog";

const SORT_OPTIONS: readonly DBSlowQuerySortBy[] = [
  "total_latency",
  "avg_latency",
  "count",
  "rows_examined",
  "full_scan",
];

const LOOKBACK_HOURS: readonly number[] = [6, 24, 72, 168];

const SYSTEM_SCHEMAS = new Set([
  "mysql",
  "information_schema",
  "performance_schema",
  "sys",
  "pg_catalog",
  "pg_toast",
]);

function isIndexDraftEligibleItem(item: DBSlowQueryTopItem): boolean {
  const schema = (item.schemaName || "").trim().toLowerCase();
  if (schema && SYSTEM_SCHEMAS.has(schema)) {
    return false;
  }
  const sql = (item.digestText || "").trim();
  if (!sql) return true;
  const cleaned = sql.replace(/^(?:\/\*[\s\S]*?\*\/\s*|--[^\n]*\n\s*)+/, "");
  return /^(?:SELECT|UPDATE|DELETE|WITH)\b/i.test(cleaned);
}

function formatShortDigest(digest: string): string {
  const trimmed = digest.trim();
  return trimmed.length > 10 ? `${trimmed.slice(0, 10)}…` : trimmed;
}

type SelectedDigestDrilldown = {
  digest: string;
  schemaName: string;
};

function isHardRefusalError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return (
    error.status === 401 ||
    error.status === 403 ||
    error.status === 404 ||
    error.status === 409 ||
    error.code === "db_diag_target_drift" ||
    error.code === "db_diag_target_not_found" ||
    error.code === "mfa_enrollment_required"
  );
}

function riskTagToneClass(tag: DBSlowQueryRiskTag): string {
  switch (tag) {
    case "full_table_scan":
    case "temp_disk_table":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "high_rows_examined":
    case "high_avg_latency":
    case "low_cache_hit_ratio":
    case "high_cop_tasks":
      return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
    case "high_call_volume":
    default:
      return "border-primary/35 bg-primary/10 text-primary";
  }
}

function fallbackTopItemsFromOverview(
  items: readonly DBDiagSlowDigestItem[],
): DBSlowQueryTopItem[] {
  const totalLatency = items.reduce((acc, it) => acc + it.totalLatencyMs, 0);
  return items.map((it) => ({
    ...it,
    latencySharePct:
      totalLatency > 0
        ? Math.round((it.totalLatencyMs / totalLatency) * 10000) / 100
        : 0,
    riskTags: [],
    counterResetDetected: false,
  }));
}

function SlowQueryTrendChart({
  points,
  accessor,
  label,
  unit,
  strokeClass,
  resetLabel,
}: {
  points: readonly DBSlowQueryTrendPoint[];
  accessor: (pt: DBSlowQueryTrendPoint) => number | null;
  label: string;
  unit: string;
  strokeClass: string;
  resetLabel: string;
}) {
  const values = points.map(accessor);
  const numeric = values.filter((v): v is number => v !== null && v >= 0);
  const maxVal = numeric.length > 0 ? Math.max(...numeric, 1) : 1;
  const width = 260;
  const height = 46;
  const segments: string[] = [];
  const dots: Array<{ x: number; y: number }> = [];
  let current: string[] = [];
  const resetMarkers: number[] = [];

  points.forEach((pt, idx) => {
    const x =
      points.length === 1 ? width / 2 : (idx / (points.length - 1)) * width;
    if (pt.counterResetDetected) {
      resetMarkers.push(x);
    }
    const v = accessor(pt);
    if (v === null) {
      if (current.length > 1) {
        segments.push(current.join(" "));
      }
      current = [];
      return;
    }
    const y = height - 4 - (v / maxVal) * (height - 10);
    dots.push({ x, y });
    current.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  if (current.length > 1) {
    segments.push(current.join(" "));
  }

  // Headline reflects the most recent bucket so a reset at the end shows "—"
  // rather than a stale pre-reset delta.
  const latest = values.length > 0 ? values[values.length - 1] : null;
  const hasReset = resetMarkers.length > 0;

  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span
          data-testid={`slow-trend-headline-${label}`}
          className="font-mono font-semibold tabular-nums text-foreground"
        >
          {latest === null ? "—" : `${latest.toLocaleString()}${unit}`}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-12 w-full overflow-visible"
        role="img"
        aria-label={label}
      >
        {resetMarkers.map((x, idx) => (
          <line
            key={`rst-${idx}`}
            x1={x}
            x2={x}
            y1={2}
            y2={height - 2}
            stroke="currentColor"
            strokeDasharray="3 2"
            strokeWidth={1}
            className="text-amber-500"
          />
        ))}
        {segments.map((pts, idx) => (
          <polyline
            key={`seg-${idx}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={strokeClass}
            points={pts}
          />
        ))}
        {dots.map((dot, idx) => (
          <circle
            key={`dot-${idx}`}
            cx={dot.x}
            cy={dot.y}
            r={2.5}
            fill="currentColor"
            className={strokeClass}
          />
        ))}
      </svg>
      {hasReset ? (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
          <AlertTriangle className="size-3 shrink-0" aria-hidden />
          {resetLabel}
        </p>
      ) : null}
    </div>
  );
}

export type DBDiagSlowQueriesTabProps = {
  resourceId: number;
  overview: DBDiagOverviewResponse;
  canDraftIndex: boolean;
};

export function DBDiagSlowQueriesTab({
  resourceId,
  overview,
  canDraftIndex,
}: DBDiagSlowQueriesTabProps) {
  const t = useTranslations("dbDiagnostics.insights.slowDigests");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const router = useRouter();
  const queryClient = useQueryClient();

  const targetGeneration = overview.targetGeneration;
  const [sortBy, setSortBy] = useState<DBSlowQuerySortBy>("total_latency");
  const [schemaInput, setSchemaInput] = useState("");
  const [submittedSchema, setSubmittedSchema] = useState("");
  const [includeSystem, setIncludeSystem] = useState(false);
  const [trendHours, setTrendHours] = useState<number>(24);
  const [selectedDrilldown, setSelectedDrilldown] =
    useState<SelectedDigestDrilldown | null>(null);
  const [draftItem, setDraftItem] = useState<DBSlowQueryTopItem | null>(null);
  const [lastCreatedDraft, setLastCreatedDraft] =
    useState<DBSlowQueryDraftIndexResponse | null>(null);
  const [expandedDigests, setExpandedDigests] = useState<Record<string, boolean>>({});
  const [copiedDigest, setCopiedDigest] = useState<string | null>(null);
  const [copiedPgGuide, setCopiedPgGuide] = useState(false);
  const lastPersistedAtRef = useRef<number>(0);

  const isDefaultView =
    sortBy === "total_latency" && submittedSchema === "" && !includeSystem;
  const limit = 20;

  const topQuery = useQuery({
    queryKey: dbSlowQueriesQueryKeys.top(
      resourceId,
      targetGeneration,
      sortBy,
      submittedSchema,
      limit,
      includeSystem,
    ),
    queryFn: ({ signal }) =>
      getDatabaseSlowQueriesTop(
        resourceId,
        {
          sortBy,
          schema: submittedSchema || undefined,
          limit,
          ...(includeSystem ? { includeSystem: true } : {}),
        },
        { signal },
      ),
    retry: false,
  });

  // Ignore mismatched-generation responses and refresh parent overview if a rebind occurred.
  const topData =
    topQuery.data &&
    topQuery.data.resourceId === resourceId &&
    topQuery.data.targetGeneration === targetGeneration
      ? topQuery.data
      : undefined;

  const generationDrifted =
    (topQuery.data !== undefined &&
      topQuery.data.targetGeneration !== targetGeneration) ||
    false;

  useEffect(() => {
    if (generationDrifted) {
      void queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.overview(resourceId),
      });
    }
  }, [generationDrifted, queryClient, resourceId]);

  const preliminaryRedacted =
    overview.detailRedactedByScope || topData?.detailRedactedByScope === true;

  const effectiveTrendDigest = preliminaryRedacted
    ? ""
    : (selectedDrilldown?.digest ?? "");
  const effectiveTrendSchema = preliminaryRedacted
    ? ""
    : selectedDrilldown
      ? selectedDrilldown.schemaName
      : submittedSchema;

  const trendsQuery = useQuery({
    queryKey: dbSlowQueriesQueryKeys.trends(
      resourceId,
      targetGeneration,
      trendHours,
      effectiveTrendDigest,
      effectiveTrendSchema,
    ),
    queryFn: ({ signal }) =>
      getDatabaseSlowQueriesTrends(
        resourceId,
        {
          hours: trendHours,
          digest: effectiveTrendDigest || undefined,
          schema: effectiveTrendSchema || undefined,
        },
        { signal },
      ),
    retry: false,
  });

  const trendsData =
    trendsQuery.data &&
    trendsQuery.data.resourceId === resourceId &&
    trendsQuery.data.targetGeneration === targetGeneration
      ? trendsQuery.data
      : undefined;

  useEffect(() => {
    if (
      trendsQuery.data !== undefined &&
      trendsQuery.data.targetGeneration !== targetGeneration
    ) {
      void queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.overview(resourceId),
      });
    }
  }, [trendsQuery.data, targetGeneration, queryClient, resourceId]);

  const redactedByScope =
    preliminaryRedacted || trendsData?.detailRedactedByScope === true;

  const hardRefusal = topQuery.isError && isHardRefusalError(topQuery.error);

  // Close open draft dialog and clear drilldown immediately on redaction,
  // permission drop, generation drift, or hard authorization/drift refusal.
  useEffect(() => {
    if (redactedByScope || !canDraftIndex || hardRefusal || generationDrifted) {
      setDraftItem(null);
    }
    if (redactedByScope || hardRefusal || generationDrifted) {
      setSelectedDrilldown(null);
    }
  }, [redactedByScope, canDraftIndex, hardRefusal, generationDrifted]);

  // Refresh trend queries whenever a live default probe records a new snapshot
  // so charts never stay one sample behind the recorded badge.
  useEffect(() => {
    if (
      topData?.snapshotPersisted &&
      topQuery.dataUpdatedAt > 0 &&
      topQuery.dataUpdatedAt !== lastPersistedAtRef.current
    ) {
      lastPersistedAtRef.current = topQuery.dataUpdatedAt;
      void queryClient.invalidateQueries({
        queryKey: dbSlowQueriesQueryKeys.trendsPrefix(
          resourceId,
          targetGeneration,
        ),
      });
    }
  }, [
    topData?.snapshotPersisted,
    topQuery.dataUpdatedAt,
    queryClient,
    resourceId,
    targetGeneration,
  ]);

  const fallbackItems = useMemo(
    () => fallbackTopItemsFromOverview(overview.slowDigests.items),
    [overview.slowDigests.items],
  );

  // Keep immediate overview rows ONLY while the live probe is loading (or on a
  // transient non-refusal error when no live data arrived yet); suppress on hard
  // scope/policy/drift refusals and on filtered/custom-sorted views.
  const usingOverviewFallback =
    !redactedByScope &&
    !hardRefusal &&
    !generationDrifted &&
    !topData &&
    isDefaultView &&
    (topQuery.isPending || topQuery.isError) &&
    fallbackItems.length > 0;

  const items: DBSlowQueryTopItem[] = useMemo(() => {
    if (redactedByScope || hardRefusal || generationDrifted) return [];
    if (topQuery.isError && !usingOverviewFallback) return [];
    if (topData && !topQuery.isError) return topData.items;
    if (usingOverviewFallback) return fallbackItems;
    return [];
  }, [
    redactedByScope,
    hardRefusal,
    generationDrifted,
    topQuery.isError,
    topData,
    usingOverviewFallback,
    fallbackItems,
  ]);

  const capabilityStatus =
    topData && !topQuery.isError
      ? topData.capabilityStatus
      : overview.slowDigests.status;
  const totalLatencyMs =
    topData && !topQuery.isError
      ? topData.totalLatencyMs
      : items.reduce((acc, it) => acc + it.totalLatencyMs, 0);
  const totalExecutions =
    topData && !topQuery.isError
      ? topData.totalExecutions
      : items.reduce((acc, it) => acc + it.countStar, 0);
  const fullScanDigests =
    topData && !topQuery.isError
      ? topData.fullScanDigests
      : items.filter((it) => it.fullScanCount > 0).length;

  const handleSchemaSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmittedSchema(schemaInput.trim());
    setSelectedDrilldown(null);
  };

  const clearSchemaFilter = () => {
    setSchemaInput("");
    setSubmittedSchema("");
    setSelectedDrilldown(null);
  };

  const trendPoints =
    redactedByScope || hardRefusal ? [] : (trendsData?.points ?? []);
  const effectiveDraftItem =
    canDraftIndex && !redactedByScope && !hardRefusal && !generationDrifted
      ? draftItem
      : null;

  return (
    <div
      role="tabpanel"
      data-testid="db-diag-tabpanel-slowDigests"
      className="space-y-4"
    >
      {/* Top Safe Note & Capability Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t("safeNote")}</p>
        <div className="flex flex-wrap items-center gap-2">
          {topData?.snapshotPersisted && !topQuery.isError ? (
            <Badge
              variant="outline"
              className="text-[11px]"
              data-testid="slow-queries-snapshot-persisted"
            >
              {t("snapshotRecorded")}
            </Badge>
          ) : null}
          <DBDiagCapabilityBadge status={capabilityStatus} />
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/20 p-2.5">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">{t("sortLabel")}</span>
          <Select
            value={sortBy}
            onValueChange={(val) => setSortBy(val as DBSlowQuerySortBy)}
          >
            <SelectTrigger
              className="h-8 w-[165px] text-xs"
              data-testid="slow-queries-sort-select"
              aria-label={t("sortLabel")}
            >
              <SelectValue>{t(`sortOptions.${sortBy}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {t(`sortOptions.${opt}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <form
          onSubmit={handleSchemaSubmit}
          className="flex min-w-[200px] flex-1 items-center gap-1.5"
        >
          <div className="relative max-w-xs flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={schemaInput}
              onChange={(e) => setSchemaInput(e.target.value)}
              placeholder={t("schemaPlaceholder")}
              className="h-8 pr-7 pl-8 text-xs"
              data-testid="slow-queries-schema-input"
              aria-label={t("schemaPlaceholder")}
              disabled={redactedByScope}
            />
            {schemaInput ? (
              <button
                type="button"
                onClick={clearSchemaFilter}
                aria-label={t("clearFilter")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            className="h-8 text-xs"
            disabled={redactedByScope || topQuery.isFetching}
            data-testid="slow-queries-schema-apply"
          >
            {t("applyFilter")}
          </Button>
        </form>

        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            {t("lookbackLabel")}
          </span>
          <Select
            value={String(trendHours)}
            onValueChange={(val) => setTrendHours(Number(val))}
          >
            <SelectTrigger
              className="h-8 w-[96px] text-xs"
              data-testid="slow-queries-hours-select"
              aria-label={t("lookbackLabel")}
            >
              <SelectValue>{t("hoursOption", { hours: trendHours })}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {LOOKBACK_HOURS.map((h) => (
                <SelectItem key={h} value={String(h)}>
                  {t("hoursOption", { hours: h })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs text-foreground">
          <input
            type="checkbox"
            data-testid="slow-queries-include-system"
            checked={includeSystem}
            disabled={redactedByScope}
            onChange={(e) => setIncludeSystem(e.target.checked)}
            className="size-3.5 accent-primary"
          />
          <span>{t("includeSystemToggle")}</span>
        </label>

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 text-xs"
          onClick={() => {
            void topQuery.refetch();
            void trendsQuery.refetch();
          }}
          disabled={topQuery.isFetching}
          data-testid="slow-queries-refresh"
        >
          <RefreshCw
            className={`mr-1.5 size-3.5 ${topQuery.isFetching ? "animate-spin" : ""}`}
            aria-hidden
          />
          {t("refresh")}
        </Button>
      </div>

      {/* Live Probe Error Alert (always visible on error, never silently hidden by fallback) */}
      {topQuery.isError ? (
        <div
          role="alert"
          data-testid="slow-queries-live-error"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/35 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          <span>
            {topQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, topQuery.error)
              : tErrors("unexpected")}
          </span>
          {usingOverviewFallback ? (
            <span className="text-muted-foreground">
              {t("fallbackNotice", {
                time: formatDateTime(overview.capturedAt, locale),
              })}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Persistent banner after creating an index draft */}
      {lastCreatedDraft ? (
        <div
          role="status"
          data-testid="slow-query-created-draft-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"
        >
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            {t("createdDraftBanner", {
              key:
                lastCreatedDraft.change.changeKey ||
                `#${lastCreatedDraft.change.id}`,
            })}
          </span>
          <div className="flex items-center gap-2">
            <Link
              href={lastCreatedDraft.reviewPath}
              data-testid="slow-query-created-draft-link"
              className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
            >
              {t("createdDraftReviewCta")}
              <ExternalLink className="size-3" aria-hidden />
            </Link>
            <button
              type="button"
              aria-label={t("dismissBanner")}
              onClick={() => setLastCreatedDraft(null)}
              className="rounded p-0.5 hover:bg-emerald-500/15"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}

      {/* PostgreSQL pg_stat_statements actionable setup guide */}
      {overview.engine === "postgresql" &&
      (capabilityStatus === "unsupported" ||
        capabilityStatus === "disabled") ? (
        <div
          data-testid="slow-queries-pg-setup-guide"
          className="space-y-2.5 rounded-lg border border-amber-500/35 bg-amber-500/5 p-4 text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <Terminal
                className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden
              />
              <div>
                <p className="font-semibold text-foreground">
                  {t("pgSetupGuide.title")}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {t("pgSetupGuide.description")}
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 shrink-0 gap-1 px-2 text-xs"
              onClick={() => {
                void copyToClipboard(
                  "shared_preload_libraries = 'pg_stat_statements'\nCREATE EXTENSION IF NOT EXISTS pg_stat_statements;",
                ).then((ok) => {
                  if (ok) {
                    setCopiedPgGuide(true);
                    window.setTimeout(() => setCopiedPgGuide(false), 1800);
                  }
                });
              }}
            >
              {copiedPgGuide ? (
                <Check className="size-3" aria-hidden />
              ) : (
                <Copy className="size-3" aria-hidden />
              )}
              {copiedPgGuide
                ? t("pgSetupGuide.copied")
                : t("pgSetupGuide.copyCommands")}
            </Button>
          </div>
          <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
            <li>
              {t("pgSetupGuide.step1")}{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                shared_preload_libraries = &apos;pg_stat_statements&apos;
              </code>
            </li>
            <li>
              {t("pgSetupGuide.step2")}{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
              </code>
            </li>
          </ol>
        </div>
      ) : null}

      {/* Summary Cards */}
      <div
        className="grid gap-3 sm:grid-cols-3"
        data-testid="slow-queries-summary-strip"
      >
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {t("summary.totalLatency")}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
            {formatMs(totalLatencyMs)}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {t("summary.totalExecutions")}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
            {totalExecutions.toLocaleString()}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {t("summary.fullScanDigests")}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
            {fullScanDigests}
          </p>
        </div>
      </div>

      {/* Delta Trend Section */}
      <div
        className="space-y-2 rounded-lg border border-border bg-muted/10 p-3"
        data-testid="slow-queries-trends-section"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            <Activity className="size-3.5 text-primary" aria-hidden />
            <span>
              {effectiveTrendDigest
                ? t("trends.digestHeading", {
                    digest: effectiveTrendSchema
                      ? `${effectiveTrendSchema}.${effectiveTrendDigest.slice(0, 16)}`
                      : effectiveTrendDigest.slice(0, 16),
                    hours: trendHours,
                  })
                : t("trends.instanceHeading", { hours: trendHours })}
            </span>
          </div>
          {selectedDrilldown && !redactedByScope ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() => setSelectedDrilldown(null)}
              data-testid="slow-queries-clear-digest-drilldown"
            >
              <X className="mr-1 size-3" aria-hidden />
              {t("trends.backToInstance")}
            </Button>
          ) : null}
        </div>

        {trendsQuery.isPending ? (
          <div className="grid gap-3 md:grid-cols-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : trendsQuery.isError ? (
          <p className="text-xs text-muted-foreground">
            {trendsQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, trendsQuery.error)
              : tErrors("unexpected")}
          </p>
        ) : trendPoints.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("trends.empty")}</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            <SlowQueryTrendChart
              points={trendPoints}
              accessor={(pt) => pt.deltaTotalLatencyMs}
              label={t("trends.deltaLatency")}
              unit=" ms"
              strokeClass="text-primary"
              resetLabel={t("trends.resetDetected")}
            />
            <SlowQueryTrendChart
              points={trendPoints}
              accessor={(pt) => pt.deltaCountStar}
              label={t("trends.deltaExecutions")}
              unit=""
              strokeClass="text-amber-600 dark:text-amber-400"
              resetLabel={t("trends.resetDetected")}
            />
          </div>
        )}
      </div>

      {/* Scope Redaction Notice */}
      {redactedByScope ? (
        <div
          role="status"
          data-testid="slow-queries-redacted-banner"
          className="flex items-start gap-2.5 rounded-lg border border-primary/35 bg-primary/5 p-3 text-xs text-foreground"
        >
          <Shield className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>{t("redactedNotice")}</span>
        </div>
      ) : topQuery.isPending && items.length === 0 ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : items.length === 0 ? (
        !topQuery.isError ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : null
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table data-testid="db-diag-slow-digests-table">
            <TableHeader>
              <TableRow className="bg-muted/20">
                <TableHead>{t("columns.schema")}</TableHead>
                <TableHead>{t("columns.digest")}</TableHead>
                <TableHead>{t("columns.count")}</TableHead>
                <TableHead>{t("columns.latency")}</TableHead>
                <TableHead>{t("columns.rows")}</TableHead>
                <TableHead>{t("columns.tmpFullScan")}</TableHead>
                <TableHead className="text-right">
                  {t("columns.actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item, idx) => {
                const isSelected =
                  selectedDrilldown?.digest === item.digest &&
                  selectedDrilldown?.schemaName === item.schemaName;
                const shareWidth = Math.min(
                  100,
                  Math.max(2, item.latencySharePct),
                );
                const queryParams = new URLSearchParams({
                  targetId: String(resourceId),
                });
                if (item.schemaName) {
                  queryParams.set("database", item.schemaName);
                }
                const queryHref = `/query?${queryParams.toString()}`;
                const rowKey = `${item.schemaName}:${item.digest}`;
                const isExpanded = Boolean(expandedDigests[rowKey]);
                const canDraftThisRow =
                  canDraftIndex &&
                  !usingOverviewFallback &&
                  isIndexDraftEligibleItem(item);
                const hasLongSql = Boolean(
                  item.digestText && item.digestText.length > 96,
                );
                return (
                  <TableRow
                    key={`${rowKey}:${idx}`}
                    data-testid={`slow-query-row-${item.digest}`}
                    data-selected={isSelected ? "true" : "false"}
                    className={isSelected ? "bg-primary/5" : undefined}
                  >
                    <TableCell className="font-mono text-xs">
                      {item.schemaName || "—"}
                    </TableCell>
                    <TableCell className="max-w-md space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() =>
                            setSelectedDrilldown((cur) =>
                              cur &&
                              cur.digest === item.digest &&
                              cur.schemaName === item.schemaName
                                ? null
                                : {
                                    digest: item.digest,
                                    schemaName: item.schemaName,
                                  },
                            )
                          }
                          data-testid={`slow-query-trend-btn-${item.digest}`}
                          className="rounded border border-primary/25 bg-primary/5 px-1.5 py-0.5 text-left font-mono text-[11px] text-primary transition-colors hover:bg-primary/15"
                          title={`${t("actions.inspectTrend")} (${item.digest})`}
                        >
                          {formatShortDigest(item.digest)}
                        </button>
                        {item.counterResetDetected ? (
                          <Badge
                            variant="outline"
                            className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                          >
                            {t("counterResetBadge")}
                          </Badge>
                        ) : null}
                      </div>
                      {item.digestText ? (
                        <div className="space-y-1">
                          {isExpanded ? (
                            <pre
                              data-testid={`slow-query-full-sql-${item.digest}`}
                              className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-muted/30 p-2 font-mono text-[11px] text-foreground"
                            >
                              {item.digestText}
                            </pre>
                          ) : (
                            <p className="line-clamp-2 break-words font-mono text-xs text-foreground">
                              {item.digestText}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            {hasLongSql ? (
                              <button
                                type="button"
                                data-testid={`slow-query-expand-sql-${item.digest}`}
                                onClick={() =>
                                  setExpandedDigests((prev) => ({
                                    ...prev,
                                    [rowKey]: !prev[rowKey],
                                  }))
                                }
                                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronUp className="size-3" aria-hidden />
                                    {t("actions.collapseSql")}
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="size-3" aria-hidden />
                                    {t("actions.expandSql")}
                                  </>
                                )}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              data-testid={`slow-query-copy-sql-${item.digest}`}
                              onClick={() => {
                                void copyToClipboard(item.digestText!).then(
                                  (ok) => {
                                    if (ok) {
                                      setCopiedDigest(rowKey);
                                      window.setTimeout(
                                        () =>
                                          setCopiedDigest((cur) =>
                                            cur === rowKey ? null : cur,
                                          ),
                                        1800,
                                      );
                                    }
                                  },
                                );
                              }}
                              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                            >
                              {copiedDigest === rowKey ? (
                                <Check className="size-3 text-emerald-600" aria-hidden />
                              ) : (
                                <Copy className="size-3" aria-hidden />
                              )}
                              {copiedDigest === rowKey
                                ? t("actions.copiedSql")
                                : t("actions.copySql")}
                            </button>
                          </div>
                        </div>
                      ) : item.textUnavailable ? (
                        <Badge variant="outline" className="text-[10px]">
                          {t("textUnavailable")}
                        </Badge>
                      ) : null}
                      {item.riskTags.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {item.riskTags.map((tag) => (
                            <Badge
                              key={tag}
                              variant="outline"
                              data-testid={`slow-query-risk-${item.digest}-${tag}`}
                              className={`text-[10px] ${riskTagToneClass(tag)}`}
                            >
                              {t(`riskTags.${tag}`)}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">
                      <div>{item.countStar.toLocaleString()}</div>
                      {item.deltaCountStar !== undefined ? (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          +{item.deltaCountStar.toLocaleString()}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="min-w-[170px] space-y-1 font-mono text-xs tabular-nums">
                      <div>
                        {formatMs(item.totalLatencyMs)} /{" "}
                        {formatMs(item.avgLatencyMs)} /{" "}
                        {formatMs(item.maxLatencyMs)}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${shareWidth}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-muted-foreground">
                          {item.latencySharePct.toFixed(1)}%
                        </span>
                      </div>
                      {item.deltaTotalLatencyMs !== undefined ? (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          +{formatMs(item.deltaTotalLatencyMs)}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">
                      <div>
                        {item.rowsExamined.toLocaleString()} /{" "}
                        {item.rowsSent.toLocaleString()}
                      </div>
                      {item.deltaRowsExamined !== undefined ? (
                        <div className="text-[11px] text-muted-foreground">
                          +{item.deltaRowsExamined.toLocaleString()}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">
                      <div>
                        {item.createdTmpDiskTables} / {item.fullScanCount}
                      </div>
                      {item.sharedBlksHit !== undefined ||
                      item.sharedBlksRead !== undefined ? (
                        <div className="text-[11px] text-muted-foreground">
                          blks {item.sharedBlksHit ?? 0}/
                          {item.sharedBlksRead ?? 0}
                        </div>
                      ) : null}
                      {item.copTaskCount !== undefined ? (
                        <div className="text-[11px] text-muted-foreground">
                          cop {item.copTaskCount}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {!item.digestText || item.textUnavailable ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled
                            title={t("textUnavailableActionHint")}
                            className="h-7 px-2 text-xs"
                            data-testid={`slow-query-workbench-btn-${item.digest}`}
                          >
                            {t("actions.analyzeInWorkbench")}
                            <ExternalLink className="ml-1 size-3" aria-hidden />
                          </Button>
                        ) : (
                          <Link
                            href={queryHref}
                            onClick={(e) => {
                              if (
                                !item.digestText ||
                                e.metaKey ||
                                e.ctrlKey ||
                                e.shiftKey ||
                                e.altKey ||
                                e.button !== 0
                              ) {
                                return;
                              }
                              e.preventDefault();
                              const token = saveQueryWorkbenchHandoff({
                                targetId: resourceId,
                                ...(item.schemaName
                                  ? { database: item.schemaName }
                                  : {}),
                                sql: item.digestText,
                              });
                              const handoffParams = new URLSearchParams(
                                queryParams.toString(),
                              );
                              handoffParams.set("handoff", token);
                              router.push(`/query?${handoffParams.toString()}`);
                            }}
                            className={`${buttonVariants({ variant: "outline", size: "sm" })} h-7 px-2 text-xs`}
                            data-testid={`slow-query-workbench-btn-${item.digest}`}
                          >
                            {t("actions.analyzeInWorkbench")}
                            <ExternalLink className="ml-1 size-3" aria-hidden />
                          </Link>
                        )}
                        {canDraftThisRow ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-7 px-2 text-xs"
                            disabled={!item.digestText || item.textUnavailable}
                            title={
                              !item.digestText || item.textUnavailable
                                ? t("textUnavailableActionHint")
                                : undefined
                            }
                            onClick={() => setDraftItem(item)}
                            data-testid={`slow-query-draft-index-btn-${item.digest}`}
                          >
                            <Wrench className="mr-1 size-3" aria-hidden />
                            {t("actions.draftIndex")}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {topData?.capturedAt && !topQuery.isError ? (
        <p className="text-right text-[11px] text-muted-foreground">
          {t("capturedAt", {
            time: formatDateTime(topData.capturedAt, locale),
          })}
        </p>
      ) : null}

      <DBDiagIndexDraftDialog
        open={effectiveDraftItem !== null}
        onOpenChange={(open) => {
          if (!open) setDraftItem(null);
        }}
        resourceId={resourceId}
        targetGeneration={targetGeneration}
        resourceName={overview.resourceName}
        engine={overview.engine}
        canDraftIndex={canDraftIndex && !redactedByScope && !hardRefusal}
        item={effectiveDraftItem}
        onCreated={(resp) => setLastCreatedDraft(resp)}
      />
    </div>
  );
}
