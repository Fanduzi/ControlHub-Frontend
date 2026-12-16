"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  Search,
  Shield,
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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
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
      if (current.length > 0) {
        segments.push(current.join(" "));
        current = [];
      }
      return;
    }
    const y = height - 4 - (v / maxVal) * (height - 10);
    current.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  if (current.length > 0) {
    segments.push(current.join(" "));
  }

  const latest = numeric.length > 0 ? numeric[numeric.length - 1] : null;
  const hasReset = resetMarkers.length > 0;

  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span className="font-mono font-semibold tabular-nums text-foreground">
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

  const [sortBy, setSortBy] = useState<DBSlowQuerySortBy>("total_latency");
  const [schemaInput, setSchemaInput] = useState("");
  const [submittedSchema, setSubmittedSchema] = useState("");
  const [trendHours, setTrendHours] = useState<number>(24);
  const [selectedDigest, setSelectedDigest] = useState<string>("");
  const [draftItem, setDraftItem] = useState<DBSlowQueryTopItem | null>(null);

  const isDefaultView = sortBy === "total_latency" && submittedSchema === "";
  const limit = 20;

  const topQuery = useQuery({
    queryKey: dbSlowQueriesQueryKeys.top(
      resourceId,
      sortBy,
      submittedSchema,
      limit,
    ),
    queryFn: ({ signal }) =>
      getDatabaseSlowQueriesTop(
        resourceId,
        {
          sortBy,
          schema: submittedSchema || undefined,
          limit,
        },
        { signal },
      ),
    retry: false,
  });

  const redactedByScope =
    overview.detailRedactedByScope ||
    topQuery.data?.detailRedactedByScope === true;

  const effectiveTrendDigest = redactedByScope ? "" : selectedDigest;
  const effectiveTrendSchema = redactedByScope ? "" : submittedSchema;

  const trendsQuery = useQuery({
    queryKey: dbSlowQueriesQueryKeys.trends(
      resourceId,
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

  const fallbackItems = useMemo(
    () => fallbackTopItemsFromOverview(overview.slowDigests.items),
    [overview.slowDigests.items],
  );

  const items: DBSlowQueryTopItem[] = useMemo(() => {
    if (redactedByScope) return [];
    if (topQuery.data) return topQuery.data.items;
    if (isDefaultView) return fallbackItems;
    return [];
  }, [redactedByScope, topQuery.data, isDefaultView, fallbackItems]);

  const capabilityStatus =
    topQuery.data?.capabilityStatus ?? overview.slowDigests.status;
  const totalLatencyMs =
    topQuery.data?.totalLatencyMs ??
    items.reduce((acc, it) => acc + it.totalLatencyMs, 0);
  const totalExecutions =
    topQuery.data?.totalExecutions ??
    items.reduce((acc, it) => acc + it.countStar, 0);
  const fullScanDigests =
    topQuery.data?.fullScanDigests ??
    items.filter((it) => it.fullScanCount > 0).length;

  const handleSchemaSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmittedSchema(schemaInput.trim());
    setSelectedDigest("");
  };

  const clearSchemaFilter = () => {
    setSchemaInput("");
    setSubmittedSchema("");
    setSelectedDigest("");
  };

  const trendPoints = trendsQuery.data?.points ?? [];
  const showTopError = topQuery.isError && (!isDefaultView || fallbackItems.length === 0);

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
          {topQuery.data?.snapshotPersisted ? (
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
              <SelectValue />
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
          className="flex flex-1 min-w-[200px] items-center gap-1.5"
        >
          <div className="relative flex-1 max-w-xs">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={schemaInput}
              onChange={(e) => setSchemaInput(e.target.value)}
              placeholder={t("schemaPlaceholder")}
              className="h-8 pl-8 pr-7 text-xs"
              data-testid="slow-queries-schema-input"
              aria-label={t("schemaPlaceholder")}
              disabled={redactedByScope}
            />
            {schemaInput ? (
              <button
                type="button"
                onClick={clearSchemaFilter}
                aria-label={t("clearFilter")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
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
              className="h-8 w-[92px] text-xs"
              data-testid="slow-queries-hours-select"
              aria-label={t("lookbackLabel")}
            >
              <SelectValue />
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
                    digest: effectiveTrendDigest.slice(0, 16),
                    hours: trendHours,
                  })
                : t("trends.instanceHeading", { hours: trendHours })}
            </span>
          </div>
          {selectedDigest && !redactedByScope ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() => setSelectedDigest("")}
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
      ) : showTopError ? (
        <p role="alert" className="text-sm text-destructive">
          {topQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, topQuery.error)
            : tErrors("unexpected")}
        </p>
      ) : topQuery.isPending && items.length === 0 ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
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
                const isSelected = selectedDigest === item.digest;
                const shareWidth = Math.min(
                  100,
                  Math.max(2, item.latencySharePct),
                );
                const queryHref = `/query?targetId=${resourceId}`;
                return (
                  <TableRow
                    key={`${item.schemaName}:${item.digest}:${idx}`}
                    data-testid={`slow-query-row-${item.digest}`}
                    className={
                      isSelected ? "bg-primary/5" : undefined
                    }
                  >
                    <TableCell className="font-mono text-xs">
                      {item.schemaName || "—"}
                    </TableCell>
                    <TableCell className="max-w-md space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedDigest((cur) =>
                              cur === item.digest ? "" : item.digest,
                            )
                          }
                          data-testid={`slow-query-trend-btn-${item.digest}`}
                          className="font-mono text-[11px] text-primary underline-offset-2 hover:underline"
                          title={t("actions.inspectTrend")}
                        >
                          {item.digest}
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
                        <p className="line-clamp-2 font-mono text-xs text-foreground">
                          {item.digestText}
                        </p>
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
                    <TableCell className="min-w-[170px] font-mono text-xs tabular-nums space-y-1">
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
                        <Link
                          href={queryHref}
                          className={`${buttonVariants({ variant: "outline", size: "sm" })} h-7 px-2 text-xs`}
                          data-testid={`slow-query-workbench-btn-${item.digest}`}
                        >
                          {t("actions.analyzeInWorkbench")}
                          <ExternalLink
                            className="ml-1 size-3"
                            aria-hidden
                          />
                        </Link>
                        {canDraftIndex ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-7 px-2 text-xs"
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

      {topQuery.data?.capturedAt ? (
        <p className="text-right text-[11px] text-muted-foreground">
          {t("capturedAt", {
            time: formatDateTime(topQuery.data.capturedAt, locale),
          })}
        </p>
      ) : null}

      <DBDiagIndexDraftDialog
        open={draftItem !== null}
        onOpenChange={(open) => {
          if (!open) setDraftItem(null);
        }}
        resourceId={resourceId}
        resourceName={overview.resourceName}
        engine={overview.engine}
        item={draftItem}
      />
    </div>
  );
}
