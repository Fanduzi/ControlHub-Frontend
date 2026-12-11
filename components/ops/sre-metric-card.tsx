"use client";

import { Minus, TrendingDown, TrendingUp } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatSreMetricValue, type SreValueFormat } from "./sre-formatters";

export type SreMetricTone = "neutral" | "healthy" | "warning" | "critical";
export type SreMetricDeltaDirection = "up" | "down" | "flat";

export type SreMetricCardProps = {
  label: string;
  value: string | number;
  valueFormat?: SreValueFormat;
  formatValue?: (value: number) => string;
  delta?: string;
  deltaDirection?: SreMetricDeltaDirection;
  caption?: string;
  tone?: SreMetricTone;
  sparkline?: readonly number[];
  sparklineLabel?: string;
  className?: string;
  testId?: string;
};

const TONE_STYLES: Record<
  SreMetricTone,
  {
    card: string;
    dot: string;
    value: string;
    delta: string;
    stroke: string;
  }
> = {
  neutral: {
    card: "border-border",
    dot: "bg-muted-foreground/60",
    value: "text-foreground",
    delta: "bg-muted text-muted-foreground",
    stroke: "var(--chart-1)",
  },
  healthy: {
    card: "border-emerald-500/30 border-l-2 border-l-emerald-500",
    dot: "bg-emerald-500",
    value: "text-foreground",
    delta: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    stroke: "var(--status-success)",
  },
  warning: {
    card: "border-amber-500/35 border-l-2 border-l-amber-500",
    dot: "bg-amber-500",
    value: "text-amber-700 dark:text-amber-300",
    delta: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
    stroke: "var(--status-warning)",
  },
  critical: {
    card: "border-rose-500/40 border-l-2 border-l-rose-500",
    dot: "bg-rose-500",
    value: "text-rose-700 dark:text-rose-300",
    delta: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
    stroke: "var(--status-danger)",
  },
};

function InlineSparkline({
  values,
  stroke,
  label,
}: {
  values: readonly number[];
  stroke: string;
  label?: string;
}) {
  const finiteValues = values.filter((v) => Number.isFinite(v));
  if (finiteValues.length < 2) return null;

  const width = 96;
  const height = 28;
  const pad = 3;
  const min = Math.min(...finiteValues);
  const max = Math.max(...finiteValues);
  const span = max - min;

  const coords = finiteValues.map((val, idx) => {
    const x =
      pad + (idx / (finiteValues.length - 1)) * (width - pad * 2);
    const ratio = span === 0 ? 0.5 : (val - min) / span;
    const y = height - pad - ratio * (height - pad * 2);
    return { x, y };
  });

  const polylinePoints = coords
    .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
  const last = coords[coords.length - 1];

  return (
    <svg
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-testid="sre-metric-sparkline"
      viewBox={`0 0 ${width} ${height}`}
      className="h-7 w-24 shrink-0 overflow-visible"
    >
      <polyline
        points={polylinePoints}
        fill="none"
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r={2.25} fill={stroke} />
    </svg>
  );
}

export function SreMetricCard({
  label,
  value,
  valueFormat = "count",
  formatValue,
  delta,
  deltaDirection,
  caption,
  tone = "neutral",
  sparkline,
  sparklineLabel,
  className,
  testId = "sre-metric-card",
}: SreMetricCardProps) {
  const style = TONE_STYLES[tone];
  const displayValue =
    typeof value === "number"
      ? formatValue
        ? formatValue(value)
        : formatSreMetricValue(value, valueFormat)
      : value;

  const DeltaIcon =
    deltaDirection === "up"
      ? TrendingUp
      : deltaDirection === "down"
        ? TrendingDown
        : deltaDirection === "flat"
          ? Minus
          : null;

  return (
    <div
      data-testid={testId}
      data-tone={tone}
      className={cn(
        "rounded-xl border bg-card p-4 text-card-foreground shadow-2xs",
        style.card,
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <span
            className={cn("size-1.5 shrink-0 rounded-full", style.dot)}
            aria-hidden="true"
          />
          {label}
        </span>
        {delta ? (
          <span
            data-testid="sre-metric-delta"
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium",
              style.delta,
            )}
          >
            {DeltaIcon ? (
              <DeltaIcon className="size-3 shrink-0" aria-hidden="true" />
            ) : null}
            {delta}
          </span>
        ) : null}
      </div>

      <div className="mt-2 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p
            data-testid="sre-metric-value"
            className={cn(
              "truncate font-mono text-2xl font-semibold tracking-tight",
              style.value,
            )}
          >
            {displayValue}
          </p>
          {caption ? (
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {caption}
            </p>
          ) : null}
        </div>
        {sparkline && sparkline.length >= 2 ? (
          <InlineSparkline
            values={sparkline}
            stroke={style.stroke}
            label={sparklineLabel}
          />
        ) : null}
      </div>
    </div>
  );
}
