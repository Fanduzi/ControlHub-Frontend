"use client";

import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import {
  AreaChart,
  BarChart3,
  LineChart,
  PieChart,
  ShieldAlert,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  analyzeChartColumns,
  buildResultChartData,
  formatChartNumber,
  RESULT_CHART_MAX_SERIES,
  RESULT_CHART_TOP_N_OPTIONS,
  type ResultChartAggregation,
  type ResultChartSeries,
  type ResultChartTopN,
  type ResultChartType,
} from "@/lib/query-result-chart";
import { cn } from "@/lib/utils";
import type {
  QueryResultCellValue,
  QueryResultColumn,
} from "@/types/query-execution";

const VIEWBOX_WIDTH = 720;
const VIEWBOX_HEIGHT = 188;
const PAD_TOP = 12;
const PAD_RIGHT = 18;
const PAD_BOTTOM = 28;
const PAD_LEFT = 62;

const PIE_SIZE = 176;
const PIE_CX = 88;
const PIE_CY = 88;
const PIE_OUTER_R = 72;
const PIE_INNER_R = 34;

const ROW_INDEX_X_SENTINEL = "__row_index__" as const;
type SelectedXOption = number | typeof ROW_INDEX_X_SENTINEL | undefined;

function formatSeriesCellDisplay(
  series: ResultChartSeries,
  index: number,
  locale: string,
  nullLabel: string,
): string {
  const exact = series.exactValues?.[index];
  if (exact) return exact;
  const val = series.values[index];
  if (val !== null && val !== undefined && Number.isFinite(val)) {
    return formatChartNumber(val, locale);
  }
  return nullLabel;
}

const CHART_TYPES: ReadonlyArray<{
  readonly id: ResultChartType;
  readonly icon: typeof BarChart3;
}> = [
  { id: "bar", icon: BarChart3 },
  { id: "line", icon: LineChart },
  { id: "area", icon: AreaChart },
  { id: "pie", icon: PieChart },
];

const AGGREGATIONS: readonly ResultChartAggregation[] = [
  "raw",
  "sum",
  "avg",
  "count",
];

function selectXAxisTickIndices(count: number, maxTicks = 8): number[] {
  if (count <= 0) return [];
  if (count <= maxTicks) {
    return Array.from({ length: count }, (_, i) => i);
  }
  const indices = new Set<number>([0, count - 1]);
  const step = (count - 1) / (maxTicks - 1);
  for (let i = 1; i < maxTicks - 1; i += 1) {
    indices.add(Math.round(i * step));
  }
  return [...indices].sort((a, b) => a - b);
}

function truncateAxisLabel(label: string, maxLen = 14): string {
  if (label.length <= maxLen) return label;
  return `${label.slice(0, maxLen - 1)}…`;
}

function describeDonutSlice(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  // Full circle fallback: draw two half-arcs to keep valid SVG path geometry.
  if (sweep >= Math.PI * 2 - 1e-4) {
    const mid = startAngle + Math.PI;
    return [
      describeDonutSlice(cx, cy, innerR, outerR, startAngle, mid),
      describeDonutSlice(cx, cy, innerR, outerR, mid, endAngle - 1e-4),
    ].join(" ");
  }
  const x1 = cx + outerR * Math.cos(startAngle);
  const y1 = cy + outerR * Math.sin(startAngle);
  const x2 = cx + outerR * Math.cos(endAngle);
  const y2 = cy + outerR * Math.sin(endAngle);
  const x3 = cx + innerR * Math.cos(endAngle);
  const y3 = cy + innerR * Math.sin(endAngle);
  const x4 = cx + innerR * Math.cos(startAngle);
  const y4 = cy + innerR * Math.sin(startAngle);
  const largeArc = sweep > Math.PI ? 1 : 0;
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export type ResultChartViewProps = {
  columns: readonly QueryResultColumn[];
  rows: readonly (readonly QueryResultCellValue[])[];
  cellTruncated: readonly (readonly boolean[])[];
  hiddenColumns?: ReadonlySet<number>;
  columnLabel: (index: number) => string;
};

export function ResultChartView({
  columns,
  rows,
  cellTruncated,
  hiddenColumns,
  columnLabel,
}: ResultChartViewProps) {
  const t = useTranslations("queryWorkbench.result");
  const locale = useLocale();

  const summary = useMemo(
    () => analyzeChartColumns(columns, rows, cellTruncated, hiddenColumns),
    [columns, rows, cellTruncated, hiddenColumns],
  );

  const [chartType, setChartType] = useState<ResultChartType>("bar");
  const [selectedXOption, setSelectedXOption] =
    useState<SelectedXOption>(undefined);
  const [selectedYCols, setSelectedYCols] = useState<number[]>(() => [
    ...summary.defaultYCols,
  ]);
  const [aggregation, setAggregation] = useState<ResultChartAggregation>(() =>
    summary.numericColumns.length === 0 ? "count" : "raw",
  );
  const [topN, setTopN] = useState<ResultChartTopN>(24);
  const [hiddenSeriesIds, setHiddenSeriesIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const hitTargetRefs = useRef<(SVGElement | null)[]>([]);

  // Preserve explicit Row index selection (`__row_index__`); only fall back to
  // `summary.defaultXCol` when unset or when a previously chosen column disappeared.
  const effectiveXCol: number | null =
    selectedXOption === ROW_INDEX_X_SENTINEL
      ? null
      : typeof selectedXOption === "number" &&
          summary.eligibleColumns.includes(selectedXOption)
        ? selectedXOption
        : summary.defaultXCol;

  const effectiveYCols = useMemo(() => {
    const valid = selectedYCols.filter((idx) =>
      summary.numericColumns.includes(idx),
    );
    const chosen =
      valid.length > 0 ? valid : [...summary.defaultYCols];
    return chartType === "pie" ? chosen.slice(0, 1) : chosen.slice(0, RESULT_CHART_MAX_SERIES);
  }, [selectedYCols, summary.numericColumns, summary.defaultYCols, chartType]);

  const chartData = useMemo(
    () =>
      buildResultChartData({
        columns,
        rows,
        cellTruncated,
        hiddenColumns,
        chartType,
        xCol: effectiveXCol,
        yCols: effectiveYCols,
        aggregation,
        topN,
        nullLabel: t("nullMarker"),
        otherLabel: t("chartOther"),
        countSeriesLabel: t("chartAggCount"),
        rowPrefix: t("chartRowPrefix"),
      }),
    [
      columns,
      rows,
      cellTruncated,
      hiddenColumns,
      chartType,
      effectiveXCol,
      effectiveYCols,
      aggregation,
      topN,
      t,
    ],
  );

  // Reconcile hidden legend series IDs whenever active Y series change so
  // removing a visible pill never leaves all remaining series hidden.
  const effectiveHiddenSeriesIds = useMemo(() => {
    const activeIds = new Set(chartData.series.map((s) => s.id));
    const pruned = new Set<string>();
    for (const id of hiddenSeriesIds) {
      if (activeIds.has(id)) {
        pruned.add(id);
      }
    }
    if (chartData.series.length > 0 && pruned.size >= chartData.series.length) {
      pruned.delete(chartData.series[0]!.id);
    }
    return pruned;
  }, [chartData.series, hiddenSeriesIds]);

  const visibleSeries = useMemo(
    () => chartData.series.filter((s) => !effectiveHiddenSeriesIds.has(s.id)),
    [chartData.series, effectiveHiddenSeriesIds],
  );

  const plotWidth = VIEWBOX_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = VIEWBOX_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const { minY, maxY, yTicks } = useMemo(() => {
    let minVal = 0;
    let maxVal = 0;
    let seen = false;
    for (const s of visibleSeries) {
      for (const val of s.values) {
        if (val === null || !Number.isFinite(val)) continue;
        if (!seen) {
          minVal = Math.min(0, val);
          maxVal = Math.max(0, val);
          seen = true;
        } else {
          if (val < minVal) minVal = val;
          if (val > maxVal) maxVal = val;
        }
      }
    }
    if (!seen || (minVal === 0 && maxVal === 0)) {
      return { minY: 0, maxY: 1, yTicks: [0, 0.5, 1] };
    }
    if (minVal === maxVal) {
      const pad = Math.abs(maxVal) * 0.2 || 1;
      if (Number.isFinite(minVal - pad) && Number.isFinite(maxVal + pad)) {
        minVal -= pad;
        maxVal += pad;
      }
    }
    const mid = minVal / 2 + maxVal / 2;
    return {
      minY: minVal,
      maxY: maxVal,
      yTicks: Number.isFinite(mid) ? [minVal, mid, maxVal] : [minVal, maxVal],
    };
  }, [visibleSeries]);

  const categoryCount = chartData.categories.length;
  const slotWidth = plotWidth / Math.max(categoryCount, 1);

  const getX = (index: number): number => {
    if (chartType === "bar") {
      return PAD_LEFT + slotWidth * index + slotWidth / 2;
    }
    if (categoryCount <= 1) {
      return PAD_LEFT + plotWidth / 2;
    }
    return PAD_LEFT + (index / (categoryCount - 1)) * plotWidth;
  };

  const getY = (value: number): number => {
    const span = maxY - minY;
    if (Number.isFinite(span) && span !== 0) {
      const ratio = (value - minY) / span;
      if (Number.isFinite(ratio)) {
        return PAD_TOP + plotHeight - ratio * plotHeight;
      }
    }
    // Safe half-scaled fallback when `maxY - minY` overflows float64 range.
    const halfSpan = maxY / 2 - minY / 2;
    if (!Number.isFinite(halfSpan) || halfSpan === 0) {
      return PAD_TOP + plotHeight / 2;
    }
    const ratio = (value / 2 - minY / 2) / halfSpan;
    return (
      PAD_TOP + plotHeight - Math.max(0, Math.min(1, ratio)) * plotHeight
    );
  };

  const zeroY = getY(Math.max(minY, Math.min(maxY, 0)));

  const xTickIndices = useMemo(
    () => selectXAxisTickIndices(categoryCount, 8),
    [categoryCount],
  );

  function handleToggleYColumn(colIndex: number) {
    setActiveIndex(null);
    if (chartType === "pie") {
      setSelectedYCols([colIndex]);
      return;
    }
    const current = selectedYCols.length > 0 ? selectedYCols : [...effectiveYCols];
    let nextCols: number[];
    if (current.includes(colIndex)) {
      if (current.length <= 1) return;
      nextCols = current.filter((c) => c !== colIndex);
    } else if (current.length >= RESULT_CHART_MAX_SERIES) {
      nextCols = [...current.slice(1), colIndex];
    } else {
      nextCols = [...current, colIndex];
    }
    setSelectedYCols(nextCols);
    // Keep hiddenSeriesIds reconciled immediately with the remaining Y series.
    const nextIds = new Set(nextCols.map((c) => `col-${c}`));
    setHiddenSeriesIds((prev) => {
      const pruned = new Set<string>();
      for (const id of prev) {
        if (nextIds.has(id)) pruned.add(id);
      }
      if (nextCols.length > 0 && pruned.size >= nextCols.length) {
        pruned.delete(`col-${nextCols[0]!}`);
      }
      return pruned;
    });
  }

  function handleToggleLegendSeries(seriesId: string) {
    if (chartData.series.length <= 1) return;
    setHiddenSeriesIds(() => {
      const next = new Set(effectiveHiddenSeriesIds);
      if (next.has(seriesId)) {
        next.delete(seriesId);
      } else if (chartData.series.length - next.size > 1) {
        next.add(seriesId);
      }
      return next;
    });
  }

  function handleKeyDown(
    event: KeyboardEvent<SVGElement>,
    index: number,
    total: number,
  ) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const nextIndex = Math.min(total - 1, index + 1);
      setActiveIndex(nextIndex);
      hitTargetRefs.current[nextIndex]?.focus();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prevIndex = Math.max(0, index - 1);
      setActiveIndex(prevIndex);
      hitTargetRefs.current[prevIndex]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setActiveIndex(null);
    }
  }

  const activeCategory =
    activeIndex !== null && activeIndex < categoryCount
      ? chartData.categories[activeIndex]
      : null;
  const anchorReadoutLeft =
    activeIndex !== null &&
    categoryCount > 1 &&
    activeIndex >= categoryCount / 2;

  const pieGeometry = useMemo(() => {
    if (chartType !== "pie") return [];
    let angle = -Math.PI / 2;
    return chartData.pieSlices.map((slice) => {
      const delta = (slice.percent / 100) * Math.PI * 2;
      const start = angle;
      const end = angle + delta;
      angle = end;
      return {
        slice,
        path: describeDonutSlice(
          PIE_CX,
          PIE_CY,
          PIE_INNER_R,
          PIE_OUTER_R,
          start,
          end,
        ),
      };
    });
  }, [chartType, chartData.pieSlices]);

  const activePieSlice =
    chartType === "pie" &&
    activeIndex !== null &&
    activeIndex < chartData.pieSlices.length
      ? chartData.pieSlices[activeIndex]
      : null;

  return (
    <figure
      data-testid="result-chart-view"
      className="space-y-1.5 rounded-xl border border-border bg-card p-2 text-card-foreground"
    >
      {/* Controls bar */}
      <figcaption className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border pb-1.5 pr-14">
        <div
          role="group"
          aria-label={t("chartTypeLabel")}
          className="inline-flex items-center rounded-md border border-border bg-muted/30 p-0.5"
        >
          {CHART_TYPES.map(({ id, icon: Icon }) => {
            const active = chartType === id;
            const labelKey =
              id === "bar"
                ? "chartTypeBar"
                : id === "line"
                  ? "chartTypeLine"
                  : id === "area"
                    ? "chartTypeArea"
                    : "chartTypePie";
            return (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={active ? "secondary" : "ghost"}
                aria-pressed={active}
                data-testid={`result-chart-type-${id}`}
                onClick={() => {
                  setChartType(id);
                  setActiveIndex(null);
                }}
                className="h-6 gap-1 px-2 text-xs"
              >
                <Icon className="size-3.5" aria-hidden />
                {t(labelKey)}
              </Button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span>{t("chartXAxis")}</span>
            <select
              aria-label={t("chartXAxis")}
              data-testid="result-chart-x-select"
              value={
                effectiveXCol === null
                  ? ROW_INDEX_X_SENTINEL
                  : String(effectiveXCol)
              }
              onChange={(event) => {
                const raw = event.target.value;
                setSelectedXOption(
                  raw === ROW_INDEX_X_SENTINEL
                    ? ROW_INDEX_X_SENTINEL
                    : Number(raw),
                );
                setActiveIndex(null);
              }}
              className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              <option value={ROW_INDEX_X_SENTINEL}>
                {t("chartRowNumber")}
              </option>
              {summary.eligibleColumns.map((colIdx) => (
                <option key={colIdx} value={colIdx}>
                  {columnLabel(colIdx)}
                </option>
              ))}
            </select>
          </label>

          {summary.numericColumns.length > 0 ? (
            <label className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span>{t("chartYAxis")}</span>
              <select
                aria-label={t("chartYAxis")}
                data-testid="result-chart-y-select"
                value={
                  effectiveYCols[0] !== undefined
                    ? String(effectiveYCols[0])
                    : ""
                }
                onChange={(event) => {
                  const nextCol = Number(event.target.value);
                  if (!Number.isInteger(nextCol)) return;
                  setSelectedYCols((prev) => {
                    if (chartType === "pie") return [nextCol];
                    const rest = prev.filter((idx) => idx !== nextCol);
                    return [nextCol, ...rest].slice(0, RESULT_CHART_MAX_SERIES);
                  });
                  setActiveIndex(null);
                }}
                className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                {summary.numericColumns.map((colIdx) => (
                  <option key={colIdx} value={colIdx}>
                    {columnLabel(colIdx)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span>{t("chartAggregation")}</span>
            <select
              aria-label={t("chartAggregation")}
              data-testid="result-chart-agg-select"
              value={aggregation}
              onChange={(event) => {
                setAggregation(event.target.value as ResultChartAggregation);
                setActiveIndex(null);
              }}
              className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              {AGGREGATIONS.map((agg) => (
                <option key={agg} value={agg}>
                  {t(
                    agg === "raw"
                      ? "chartAggRaw"
                      : agg === "sum"
                        ? "chartAggSum"
                        : agg === "avg"
                          ? "chartAggAvg"
                          : "chartAggCount",
                  )}
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span>{t("chartTopN")}</span>
            <select
              aria-label={t("chartTopN")}
              data-testid="result-chart-topn-select"
              value={String(topN)}
              onChange={(event) => {
                setTopN(Number(event.target.value) as ResultChartTopN);
                setActiveIndex(null);
              }}
              className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground tabular-nums"
            >
              {RESULT_CHART_TOP_N_OPTIONS.map((cap) => (
                <option key={cap} value={cap}>
                  {t("chartTopNOption", { count: cap })}
                </option>
              ))}
            </select>
          </label>
        </div>
      </figcaption>

      {/* Multi-series Y pills (for bar/line/area when >1 numeric column exists) */}
      {chartType !== "pie" && summary.numericColumns.length > 1 ? (
        <div
          className="flex flex-wrap items-center gap-1.5 text-xs"
          role="group"
          aria-label={t("chartSeriesSelector")}
        >
          <span className="text-muted-foreground">{t("chartSeriesLimit")}:</span>
          {summary.numericColumns.map((colIdx) => {
            const selected = effectiveYCols.includes(colIdx);
            return (
              <button
                key={colIdx}
                type="button"
                aria-pressed={selected}
                data-testid={`result-chart-y-pill-${colIdx}`}
                onClick={() => handleToggleYColumn(colIdx)}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-xs transition-colors",
                  selected
                    ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted/50",
                )}
              >
                {columnLabel(colIdx)}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Governance, precision/overflow & truncation notices + interactive series legend */}
      {(summary.excludedProtectedCount > 0 ||
        chartData.skippedTruncatedCount > 0 ||
        chartData.skippedOverflowCount > 0 ||
        chartData.precisionWarningCount > 0 ||
        chartData.truncatedByTopN ||
        chartData.series.length > 1) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {summary.excludedProtectedCount > 0 ? (
              <Badge
                variant="outline"
                data-testid="result-chart-masked-excluded-badge"
                className="gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] font-normal text-amber-800 dark:text-amber-300"
              >
                <ShieldAlert className="size-3" aria-hidden />
                {t("chartExcludedProtected", {
                  count: summary.excludedProtectedCount,
                })}
              </Badge>
            ) : null}
            {chartData.skippedTruncatedCount > 0 ? (
              <Badge
                variant="outline"
                data-testid="result-chart-truncated-skipped-badge"
                className="text-[11px] font-normal text-muted-foreground"
              >
                {t("chartSkippedTruncated", {
                  count: chartData.skippedTruncatedCount,
                })}
              </Badge>
            ) : null}
            {chartData.skippedOverflowCount > 0 ? (
              <Badge
                variant="outline"
                data-testid="result-chart-overflow-badge"
                className="border-amber-500/40 bg-amber-500/10 text-[11px] font-normal text-amber-800 dark:text-amber-300"
              >
                {t("chartOverflowSkipped", {
                  count: chartData.skippedOverflowCount,
                })}
              </Badge>
            ) : null}
            {chartData.precisionWarningCount > 0 ? (
              <Badge
                variant="outline"
                data-testid="result-chart-precision-badge"
                className="border-amber-500/40 bg-amber-500/10 text-[11px] font-normal text-amber-800 dark:text-amber-300"
              >
                {t("chartPrecisionNotice", {
                  count: chartData.precisionWarningCount,
                })}
              </Badge>
            ) : null}
            {chartData.truncatedByTopN ? (
              <Badge
                variant="secondary"
                data-testid="result-chart-topn-badge"
                className="text-[11px] font-normal"
              >
                {t("chartTopNApplied", { count: topN })}
              </Badge>
            ) : null}
          </div>

          {chartType !== "pie" && chartData.series.length > 0 ? (
            <div
              data-testid="result-chart-legend"
              className="flex flex-wrap items-center gap-1.5"
            >
              {chartData.series.map((s) => {
                const isHidden = effectiveHiddenSeriesIds.has(s.id);
                const interactive = chartData.series.length > 1;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!interactive}
                    aria-pressed={!isHidden}
                    onClick={() => handleToggleLegendSeries(s.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs transition-opacity",
                      isHidden
                        ? "border-border/60 bg-muted/40 text-muted-foreground opacity-55"
                        : "border-border bg-background text-foreground",
                      interactive && "cursor-pointer hover:bg-muted/60",
                    )}
                  >
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color }}
                      aria-hidden="true"
                    />
                    <span>{s.name}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      )}

      {!chartData.hasPlottableData ? (
        <div
          data-testid="result-chart-empty"
          className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center"
        >
          <p className="text-sm font-medium text-foreground">
            {t("chartEmptyTitle")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("chartEmptyDescription")}
          </p>
        </div>
      ) : chartType === "pie" ? (
        <div
          className="flex flex-col items-center gap-3 sm:flex-row sm:items-start"
          onMouseLeave={() => setActiveIndex(null)}
        >
          <div
            className="relative shrink-0"
            data-testid="result-chart-pie-graphic"
          >
            <svg
              role="img"
              aria-label={t("chartAriaLabel", {
                type: t("chartTypePie"),
                count: chartData.pieSlices.length,
              })}
              viewBox={`0 0 ${PIE_SIZE} ${PIE_SIZE}`}
              className="size-[168px] shrink-0 overflow-visible"
            >
              {pieGeometry.map(({ slice, path }, idx) => {
                const focused = activeIndex === idx;
                const displayVal =
                  slice.exactValue ?? formatChartNumber(slice.value, locale);
                return (
                  <path
                    key={slice.id}
                    ref={(node) => {
                      hitTargetRefs.current[idx] = node;
                    }}
                    d={path}
                    fill={slice.color}
                    fillOpacity={activeIndex === null || focused ? 1 : 0.45}
                    stroke="var(--foreground)"
                    strokeOpacity={0.22}
                    strokeWidth={1}
                    className="cursor-pointer outline-none transition-opacity focus-visible:stroke-ring focus-visible:stroke-2"
                    tabIndex={0}
                    role="button"
                    data-testid={`result-chart-pie-slice-${idx}`}
                    aria-label={`${slice.label}: ${displayVal} (${slice.percent.toFixed(1)}%)`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onFocus={() => setActiveIndex(idx)}
                    onBlur={() => setActiveIndex(null)}
                    onKeyDown={(event) =>
                      handleKeyDown(event, idx, chartData.pieSlices.length)
                    }
                  />
                );
              })}
            </svg>
            {activePieSlice ? (
              <div
                role="status"
                data-testid="result-chart-readout"
                className="pointer-events-none absolute top-1 left-1/2 z-10 inline-flex max-w-[164px] -translate-x-1/2 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-md border border-border bg-popover/95 px-2 py-0.5 text-[11px] text-popover-foreground shadow-xs backdrop-blur-xs"
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: activePieSlice.color }}
                  aria-hidden="true"
                />
                <span className="max-w-full truncate font-mono font-medium text-foreground">
                  {activePieSlice.label}
                </span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {activePieSlice.exactValue ??
                    formatChartNumber(activePieSlice.value, locale)}
                </span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  ({activePieSlice.percent.toFixed(1)}%)
                </span>
              </div>
            ) : null}
          </div>

          <div
            data-testid="result-chart-pie-legend"
            className="grid min-w-0 flex-1 grid-cols-1 gap-1.5 sm:grid-cols-2"
          >
            {chartData.pieSlices.map((slice, idx) => (
              <button
                key={slice.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onFocus={() => setActiveIndex(idx)}
                onMouseLeave={() => setActiveIndex(null)}
                onBlur={() => setActiveIndex(null)}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-left text-xs transition-colors",
                  activeIndex === idx
                    ? "border-primary/40 bg-muted/50"
                    : "border-border/70 bg-background",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate font-mono text-foreground">
                    {slice.label}
                  </span>
                </span>
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  {slice.exactValue ?? formatChartNumber(slice.value, locale)}{" "}
                  ({slice.percent.toFixed(1)}%)
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div
          className="relative"
          onMouseLeave={() => setActiveIndex(null)}
        >
          {activeCategory !== null && activeIndex !== null ? (
            <div
              role="status"
              data-testid="result-chart-readout"
              data-readout-align={anchorReadoutLeft ? "left" : "right"}
              className={cn(
                "pointer-events-none absolute top-0.5 z-10 flex max-w-[70%] flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-popover/95 px-2.5 py-1 text-xs text-popover-foreground shadow-xs backdrop-blur-xs",
                anchorReadoutLeft ? "left-16 right-auto" : "right-2 left-auto",
              )}
            >
              <span className="font-mono font-medium text-foreground">
                {activeCategory}
              </span>
              {visibleSeries.map((s) => (
                <span
                  key={s.id}
                  className="inline-flex items-center gap-1.5"
                >
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  <span className="text-muted-foreground">{s.name}:</span>
                  <span className="font-mono font-semibold tabular-nums text-foreground">
                    {formatSeriesCellDisplay(
                      s,
                      activeIndex,
                      locale,
                      t("nullMarker"),
                    )}
                  </span>
                </span>
              ))}
            </div>
          ) : null}

          <svg
            role="img"
            aria-label={t("chartAriaLabel", {
              type: t(
                chartType === "bar"
                  ? "chartTypeBar"
                  : chartType === "line"
                    ? "chartTypeLine"
                    : "chartTypeArea",
              ),
              count: categoryCount,
            })}
            viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
            className="h-[168px] w-full overflow-visible"
          >
            {/* Horizontal grid lines & Y-axis labels */}
            {yTicks.map((tick, idx) => {
              const yPos = getY(tick);
              return (
                <g key={`y-tick-${idx}`}>
                  <line
                    x1={PAD_LEFT}
                    y1={yPos}
                    x2={VIEWBOX_WIDTH - PAD_RIGHT}
                    y2={yPos}
                    className={
                      idx === 0 ? "stroke-border" : "stroke-border/60"
                    }
                    strokeWidth={1}
                    strokeDasharray={idx === 0 ? undefined : "3 3"}
                  />
                  <text
                    x={PAD_LEFT - 8}
                    y={yPos + 3}
                    textAnchor="end"
                    className="fill-muted-foreground font-mono text-[10px]"
                  >
                    {formatChartNumber(tick, locale)}
                  </text>
                </g>
              );
            })}

            {/* Zero baseline when negative values exist */}
            {minY < 0 && maxY > 0 ? (
              <line
                x1={PAD_LEFT}
                y1={zeroY}
                x2={VIEWBOX_WIDTH - PAD_RIGHT}
                y2={zeroY}
                className="stroke-border"
                strokeWidth={1.25}
              />
            ) : null}

            {/* Active vertical guide */}
            {activeIndex !== null && activeIndex < categoryCount ? (
              <line
                x1={getX(activeIndex)}
                y1={PAD_TOP}
                x2={getX(activeIndex)}
                y2={PAD_TOP + plotHeight}
                className="stroke-primary/45"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            ) : null}

            {/* Grouped Bar geometry */}
            {chartType === "bar"
              ? chartData.categories.map((_, cIdx) => {
                  const seriesCount = Math.max(visibleSeries.length, 1);
                  const groupWidth = Math.max(8, Math.min(48, slotWidth * 0.7));
                  const singleBarWidth = Math.max(
                    3,
                    (groupWidth - (seriesCount - 1) * 2) / seriesCount,
                  );
                  const groupLeft = getX(cIdx) - groupWidth / 2;

                  return (
                    <g key={`bar-group-${cIdx}`}>
                      {visibleSeries.map((s, sIdx) => {
                        const val = s.values[cIdx];
                        if (
                          val === null ||
                          val === undefined ||
                          !Number.isFinite(val)
                        ) {
                          return null;
                        }
                        const yVal = getY(val);
                        const yTop = Math.min(yVal, zeroY);
                        const barHeight = Math.max(1.5, Math.abs(zeroY - yVal));
                        const xPos = groupLeft + sIdx * (singleBarWidth + 2);
                        return (
                          <rect
                            key={`${s.id}-${cIdx}`}
                            data-series-id={s.id}
                            x={xPos}
                            y={yTop}
                            width={singleBarWidth}
                            height={barHeight}
                            rx={2}
                            fill={s.color}
                            fillOpacity={
                              activeIndex === null || activeIndex === cIdx
                                ? 1
                                : 0.45
                            }
                            stroke="var(--foreground)"
                            strokeOpacity={0.22}
                            strokeWidth={1}
                          />
                        );
                      })}
                    </g>
                  );
                })
              : null}

            {/* Line & Area geometry (gaps strictly preserved on null!) */}
            {chartType === "line" || chartType === "area"
              ? visibleSeries.map((s) => {
                  const segments: { x: number; y: number; index: number }[][] =
                    [];
                  let current: { x: number; y: number; index: number }[] = [];

                  s.values.forEach((val, idx) => {
                    if (
                      val === null ||
                      val === undefined ||
                      !Number.isFinite(val)
                    ) {
                      if (current.length > 0) {
                        segments.push(current);
                        current = [];
                      }
                      return;
                    }
                    current.push({ x: getX(idx), y: getY(val), index: idx });
                  });
                  if (current.length > 0) {
                    segments.push(current);
                  }

                  return (
                    <g key={s.id} data-series-id={s.id}>
                      {chartType === "area"
                        ? segments.map((seg, segIdx) => {
                            if (seg.length < 2) return null;
                            const first = seg[0]!;
                            const last = seg[seg.length - 1]!;
                            const path = [
                              `M ${first.x.toFixed(1)} ${zeroY.toFixed(1)}`,
                              ...seg.map(
                                (pt) =>
                                  `L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`,
                              ),
                              `L ${last.x.toFixed(1)} ${zeroY.toFixed(1)}`,
                              "Z",
                            ].join(" ");
                            return (
                              <path
                                key={`${s.id}-area-${segIdx}`}
                                d={path}
                                fill={s.color}
                                fillOpacity={0.16}
                              />
                            );
                          })
                        : null}

                      {segments.map((seg, segIdx) =>
                        seg.length >= 2 ? (
                          <polyline
                            key={`${s.id}-line-${segIdx}`}
                            points={seg
                              .map(
                                (pt) =>
                                  `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`,
                              )
                              .join(" ")}
                            fill="none"
                            stroke={s.color}
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        ) : null,
                      )}

                      {segments.flat().map((pt) => {
                        const isFocused = activeIndex === pt.index;
                        return (
                          <circle
                            key={`${s.id}-pt-${pt.index}`}
                            cx={pt.x}
                            cy={pt.y}
                            r={isFocused ? 4.5 : 3}
                            fill={s.color}
                            className="stroke-card"
                            strokeWidth={1.5}
                          />
                        );
                      })}
                    </g>
                  );
                })
              : null}

            {/* X-axis tick labels */}
            {xTickIndices.map((idx) => (
              <text
                key={`x-tick-${idx}`}
                x={getX(idx)}
                y={VIEWBOX_HEIGHT - 9}
                textAnchor={
                  idx === 0 && chartType !== "bar"
                    ? "start"
                    : idx === categoryCount - 1 && chartType !== "bar"
                      ? "end"
                      : "middle"
                }
                className="fill-muted-foreground font-mono text-[10px]"
              >
                {truncateAxisLabel(chartData.categories[idx] ?? "")}
              </text>
            ))}

            {/* Keyboard & pointer hit targets (contiguous midpoint partitioning — zero dead gaps) */}
            {chartData.categories.map((cat, idx) => {
              const plotLeft = PAD_LEFT;
              const plotRight = VIEWBOX_WIDTH - PAD_RIGHT;
              const cx = getX(idx);
              const leftBound =
                idx === 0 ? plotLeft : (getX(idx - 1) + cx) / 2;
              const rightBound =
                idx === categoryCount - 1
                  ? plotRight
                  : (cx + getX(idx + 1)) / 2;
              const hitX = Math.max(plotLeft, Math.min(plotRight, leftBound));
              const clampedRight = Math.max(
                hitX,
                Math.min(plotRight, rightBound),
              );
              const hitW = Math.max(1, clampedRight - hitX);
              const summaryText = visibleSeries
                .map(
                  (s) =>
                    `${s.name}: ${formatSeriesCellDisplay(s, idx, locale, t("nullMarker"))}`,
                )
                .join(", ");
              return (
                <rect
                  key={`hit-${idx}`}
                  ref={(node) => {
                    hitTargetRefs.current[idx] = node;
                  }}
                  x={hitX}
                  y={PAD_TOP}
                  width={hitW}
                  height={plotHeight}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  data-bucket-index={idx}
                  aria-label={`${cat} — ${summaryText}`}
                  className="cursor-pointer outline-none focus-visible:stroke-ring focus-visible:stroke-1"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onFocus={() => setActiveIndex(idx)}
                  onBlur={() => setActiveIndex(null)}
                  onKeyDown={(event) =>
                    handleKeyDown(event, idx, categoryCount)
                  }
                />
              );
            })}
          </svg>
        </div>
      )}

      {/* Accessible screen-reader data table fallback */}
      <table className="sr-only" data-testid="result-chart-sr-table">
        <caption>{t("chartSrCaption")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("chartXAxis")}</th>
            {chartData.series.map((s) => (
              <th key={s.id} scope="col">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chartData.categories.map((cat, idx) => (
            <tr key={`${cat}-${idx}`}>
              <th scope="row">{cat}</th>
              {chartData.series.map((s) => (
                <td key={`${s.id}-${idx}`}>
                  {formatSeriesCellDisplay(s, idx, locale, t("nullMarker"))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export default ResultChartView;
