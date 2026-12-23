"use client";

import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/lib/utils";
import {
  formatSreCount,
  formatSreDuration,
  formatSreDurationSeconds,
  formatSreMetricValue,
  formatSrePercent,
  type SreValueFormat,
} from "./sre-formatters";

export {
  formatSreCount,
  formatSreDuration,
  formatSreDurationSeconds,
  formatSreMetricValue,
  formatSrePercent,
  type SreValueFormat,
};

export type SreTrendChartVariant = "line" | "area" | "stacked-bar";

export type SreTrendPoint = {
  /** X-axis bucket label (e.g. "2026-12-01" or "Mon"). */
  label: string;
  /** Optional ISO timestamp or fuller period description. */
  timestamp?: string;
  /** Metric sample for this bucket; `null` represents a missing sample/gap. */
  value: number | null;
};

export type SreTrendSeries = {
  id: string;
  name: string;
  /** Optional CSS color string; defaults to `--chart-1`..`--chart-5`. */
  color?: string;
  points: readonly SreTrendPoint[];
};

export type SreTrendChartProps = {
  title?: string;
  description?: string;
  ariaLabel: string;
  series: readonly SreTrendSeries[];
  variant?: SreTrendChartVariant;
  valueFormat?: SreValueFormat;
  formatValue?: (value: number) => string;
  height?: number;
  showLegend?: boolean;
  showGrid?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
  testId?: string;
};

const DEFAULT_SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

const VIEWBOX_WIDTH = 680;
const PAD_TOP = 16;
const PAD_RIGHT = 16;
const PAD_BOTTOM = 30;
const PAD_LEFT = 56;

type ResolvedBucket = {
  label: string;
  timestamp?: string;
};

type ResolvedSeries = {
  id: string;
  name: string;
  color: string;
  values: (number | null)[];
};

function resolveBucketsAndSeries(
  series: readonly SreTrendSeries[],
): { buckets: ResolvedBucket[]; resolved: ResolvedSeries[] } {
  const bucketMap = new Map<string, ResolvedBucket>();
  const bucketOrder: string[] = [];

  for (const item of series) {
    for (const point of item.points) {
      if (!bucketMap.has(point.label)) {
        bucketMap.set(point.label, {
          label: point.label,
          timestamp: point.timestamp,
        });
        bucketOrder.push(point.label);
      }
    }
  }

  const buckets = bucketOrder.map((label) => bucketMap.get(label)!);
  const resolved: ResolvedSeries[] = series.map((item, idx) => {
    const byLabel = new Map<string, number | null>();
    for (const point of item.points) {
      byLabel.set(
        point.label,
        typeof point.value === "number" && Number.isFinite(point.value)
          ? point.value
          : null,
      );
    }
    return {
      id: item.id,
      name: item.name,
      color:
        item.color ??
        DEFAULT_SERIES_COLORS[idx % DEFAULT_SERIES_COLORS.length],
      values: buckets.map((bucket) => byLabel.get(bucket.label) ?? null),
    };
  });

  return { buckets, resolved };
}

function selectXAxisTickIndices(count: number, maxTicks = 6): number[] {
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

export function SreTrendChart({
  title,
  description,
  ariaLabel,
  series,
  variant = "line",
  valueFormat = "count",
  formatValue,
  height = 220,
  showLegend = true,
  showGrid = true,
  emptyTitle,
  emptyDescription,
  className,
  testId = "sre-trend-chart",
}: SreTrendChartProps) {
  const t = useTranslations("ops.chart");
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [activeBucketIndex, setActiveBucketIndex] = useState<number | null>(
    null,
  );
  const hitTargetRefs = useRef<(SVGRectElement | null)[]>([]);

  const formatMetric = useMemo(() => {
    if (formatValue) return formatValue;
    return (value: number) => formatSreMetricValue(value, valueFormat);
  }, [formatValue, valueFormat]);

  const { buckets, resolved } = useMemo(
    () => resolveBucketsAndSeries(series),
    [series],
  );

  const visibleSeries = useMemo(
    () => resolved.filter((s) => !hiddenIds.has(s.id)),
    [resolved, hiddenIds],
  );

  const hasAnyData = useMemo(
    () => resolved.some((s) => s.values.some((v) => v !== null)),
    [resolved],
  );

  const viewBoxHeight = Math.max(150, height);
  const plotWidth = VIEWBOX_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = viewBoxHeight - PAD_TOP - PAD_BOTTOM;

  const { maxY, yTicks } = useMemo(() => {
    let peak = 0;
    if (variant === "stacked-bar") {
      for (let i = 0; i < buckets.length; i += 1) {
        let sum = 0;
        for (const s of visibleSeries) {
          const val = s.values[i];
          if (val !== null && val > 0) sum += val;
        }
        if (sum > peak) peak = sum;
      }
    } else {
      for (const s of visibleSeries) {
        for (const val of s.values) {
          if (val !== null && val > peak) peak = val;
        }
      }
    }
    if (valueFormat === "percent" && peak > 0 && peak <= 100) {
      const top = Math.min(100, Math.max(peak, 10));
      return { maxY: top, yTicks: [0, top / 2, top] };
    }
    if (valueFormat === "count") {
      const rawTop = Math.max(1, Math.ceil(peak));
      if (rawTop === 1) {
        return { maxY: 1, yTicks: [0, 1] };
      }
      const evenTop = rawTop % 2 === 0 ? rawTop : rawTop + 1;
      return { maxY: evenTop, yTicks: [0, evenTop / 2, evenTop] };
    }
    const top = peak > 0 ? peak : 1;
    return { maxY: top, yTicks: [0, top / 2, top] };
  }, [buckets.length, valueFormat, variant, visibleSeries]);

  const bucketCount = buckets.length;
  const getX = (index: number): number => {
    if (variant === "stacked-bar") {
      const slot = plotWidth / Math.max(bucketCount, 1);
      return PAD_LEFT + slot * index + slot / 2;
    }
    if (bucketCount <= 1) {
      return PAD_LEFT + plotWidth / 2;
    }
    return PAD_LEFT + (index / (bucketCount - 1)) * plotWidth;
  };

  const getY = (value: number): number => {
    const clamped = Math.max(0, value);
    return PAD_TOP + plotHeight - (clamped / maxY) * plotHeight;
  };

  const xTickIndices = useMemo(
    () => selectXAxisTickIndices(bucketCount, 6),
    [bucketCount],
  );

  function handleToggleSeries(id: string) {
    if (resolved.length <= 1) return;
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else if (resolved.length - next.size > 1) {
        next.add(id);
      }
      return next;
    });
  }

  function handleBucketKeyDown(
    event: KeyboardEvent<SVGRectElement>,
    index: number,
  ) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const nextIndex = Math.min(bucketCount - 1, index + 1);
      setActiveBucketIndex(nextIndex);
      hitTargetRefs.current[nextIndex]?.focus();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prevIndex = Math.max(0, index - 1);
      setActiveBucketIndex(prevIndex);
      hitTargetRefs.current[prevIndex]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setActiveBucketIndex(null);
    }
  }

  const activeBucket =
    activeBucketIndex !== null && activeBucketIndex < bucketCount
      ? buckets[activeBucketIndex]
      : null;

  const slotWidth = plotWidth / Math.max(bucketCount, 1);
  const barWidth = Math.max(6, Math.min(36, slotWidth * 0.62));

  return (
    <figure
      data-testid={testId}
      className={cn(
        "rounded-xl border border-border bg-card p-4 text-card-foreground space-y-3",
        className,
      )}
    >
      {(title || description || (showLegend && resolved.length > 0)) && (
        <figcaption className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-0.5">
            {title ? (
              <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            ) : null}
            {description ? (
              <p className="text-xs text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {showLegend && resolved.length > 0 ? (
            <div
              data-testid="sre-trend-legend"
              className="flex flex-wrap items-center gap-1.5"
            >
              {resolved.map((item) => {
                const isHidden = hiddenIds.has(item.id);
                const interactive = resolved.length > 1;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!interactive}
                    aria-pressed={!isHidden}
                    aria-label={t("toggleSeries", { series: item.name })}
                    onClick={() => handleToggleSeries(item.id)}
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
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span>{item.name}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </figcaption>
      )}

      {!hasAnyData ? (
        <div
          data-testid="sre-trend-empty"
          className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/25 px-4 py-8 text-center"
        >
          <p className="text-sm font-medium text-foreground">
            {emptyTitle ?? t("emptyTitle")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {emptyDescription ?? t("emptyDescription")}
          </p>
        </div>
      ) : (
        <div
          className="relative space-y-2"
          onMouseLeave={() => setActiveBucketIndex(null)}
        >
          <div className="min-h-7">
            {activeBucket && activeBucketIndex !== null ? (
              <div
                role="status"
                data-testid="sre-trend-tooltip"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-popover px-2.5 py-1 text-xs text-popover-foreground shadow-xs"
              >
                <span className="font-mono font-medium text-foreground">
                  {activeBucket.timestamp ?? activeBucket.label}
                </span>
                {visibleSeries.map((s) => {
                  const val = s.values[activeBucketIndex];
                  return (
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
                      <span className="font-mono font-semibold text-foreground">
                        {val !== null ? formatMetric(val) : t("noValue")}
                      </span>
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>

          <svg
            role="img"
            aria-label={ariaLabel}
            viewBox={`0 0 ${VIEWBOX_WIDTH} ${viewBoxHeight}`}
            className="w-full overflow-visible"
            style={{ height: `${height}px` }}
          >
            {/* Horizontal grid lines & Y-axis labels */}
            {yTicks.map((tick, idx) => {
              const yPos = getY(tick);
              return (
                <g key={`y-tick-${idx}`}>
                  {showGrid ? (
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
                  ) : null}
                  <text
                    x={PAD_LEFT - 8}
                    y={yPos + 3}
                    textAnchor="end"
                    className="fill-muted-foreground font-mono text-[10px]"
                  >
                    {formatMetric(tick)}
                  </text>
                </g>
              );
            })}

            {/* Active vertical guide */}
            {activeBucketIndex !== null ? (
              <line
                x1={getX(activeBucketIndex)}
                y1={PAD_TOP}
                x2={getX(activeBucketIndex)}
                y2={PAD_TOP + plotHeight}
                className="stroke-primary/45"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            ) : null}

            {/* Stacked bar geometry */}
            {variant === "stacked-bar"
              ? buckets.map((bucket, bIdx) => {
                  const cx = getX(bIdx);
                  let runningSum = 0;
                  return (
                    <g key={`bar-${bucket.label}`}>
                      {visibleSeries.map((s) => {
                        const val = s.values[bIdx];
                        if (val === null || val <= 0) return null;
                        const yBottom = getY(runningSum);
                        runningSum += val;
                        const yTop = getY(runningSum);
                        const segHeight = Math.max(1, yBottom - yTop);
                        return (
                          <rect
                            key={`${s.id}-${bIdx}`}
                            data-series-id={s.id}
                            x={cx - barWidth / 2}
                            y={yTop}
                            width={barWidth}
                            height={segHeight}
                            rx={2}
                            fill={s.color}
                            fillOpacity={
                              activeBucketIndex === null ||
                              activeBucketIndex === bIdx
                                ? 0.9
                                : 0.45
                            }
                          />
                        );
                      })}
                    </g>
                  );
                })
              : null}

            {/* Line & Area geometry */}
            {variant !== "stacked-bar"
              ? visibleSeries.map((s) => {
                  const segments: { x: number; y: number; index: number }[][] =
                    [];
                  let current: { x: number; y: number; index: number }[] = [];

                  s.values.forEach((val, idx) => {
                    if (val === null) {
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

                  const baselineY = PAD_TOP + plotHeight;
                  return (
                    <g key={s.id} data-series-id={s.id}>
                      {variant === "area"
                        ? segments.map((seg, segIdx) => {
                            if (seg.length < 2) return null;
                            const first = seg[0];
                            const last = seg[seg.length - 1];
                            const path = [
                              `M ${first.x.toFixed(1)} ${baselineY.toFixed(1)}`,
                              ...seg.map(
                                (pt) =>
                                  `L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`,
                              ),
                              `L ${last.x.toFixed(1)} ${baselineY.toFixed(1)}`,
                              "Z",
                            ].join(" ");
                            return (
                              <path
                                key={`${s.id}-area-${segIdx}`}
                                d={path}
                                fill={s.color}
                                fillOpacity={0.14}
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
                        const isFocused = activeBucketIndex === pt.index;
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
                y={viewBoxHeight - 8}
                textAnchor={
                  idx === 0
                    ? "start"
                    : idx === bucketCount - 1
                      ? "end"
                      : "middle"
                }
                className="fill-muted-foreground font-mono text-[10px]"
              >
                {buckets[idx].label}
              </text>
            ))}

            {/* Keyboard-focusable and pointer-hoverable bucket hit targets */}
            {buckets.map((bucket, idx) => {
              const cx = getX(idx);
              const hitX = Math.max(PAD_LEFT, cx - slotWidth / 2);
              const hitW = Math.min(
                VIEWBOX_WIDTH - PAD_RIGHT - hitX,
                slotWidth,
              );
              const summaryValues = visibleSeries
                .map((s) => {
                  const val = s.values[idx];
                  return `${s.name} ${val !== null ? formatMetric(val) : t("noValue")}`;
                })
                .join(", ");
              return (
                <rect
                  key={`hit-${bucket.label}`}
                  ref={(node) => {
                    hitTargetRefs.current[idx] = node;
                  }}
                  x={hitX}
                  y={PAD_TOP}
                  width={Math.max(8, hitW)}
                  height={plotHeight}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  data-bucket-index={idx}
                  aria-label={t("seriesSummary", {
                    bucket: bucket.timestamp ?? bucket.label,
                    values: summaryValues,
                  })}
                  className="cursor-pointer outline-none focus-visible:stroke-ring focus-visible:stroke-1"
                  onMouseEnter={() => setActiveBucketIndex(idx)}
                  onFocus={() => setActiveBucketIndex(idx)}
                  onBlur={() => setActiveBucketIndex(null)}
                  onKeyDown={(event) => handleBucketKeyDown(event, idx)}
                />
              );
            })}
          </svg>

          {/* Accessible screen-reader data table fallback */}
          <table className="sr-only" data-testid="sre-trend-sr-table">
            <caption>{ariaLabel}</caption>
            <thead>
              <tr>
                <th scope="col">{t("bucketHeader")}</th>
                {resolved.map((s) => (
                  <th key={s.id} scope="col">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {buckets.map((bucket, idx) => (
                <tr key={bucket.label}>
                  <th scope="row">{bucket.timestamp ?? bucket.label}</th>
                  {resolved.map((s) => {
                    const val = s.values[idx];
                    return (
                      <td key={`${s.id}-${idx}`}>
                        {val !== null ? formatMetric(val) : t("noValue")}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
