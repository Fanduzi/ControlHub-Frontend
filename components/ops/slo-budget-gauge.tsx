"use client";

import { AlertTriangle, Flame } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/lib/utils";
import { formatSreDuration, formatSreDurationSeconds } from "./sre-formatters";

export type SloBudgetStatus = "healthy" | "warning" | "exhausted" | "no_data";

export type SloSliKind =
  | "probe_availability"
  | "incident_availability"
  | "incident_mttr"
  | "change_failure_rate";

export type SloValueFormat =
  | "percent"
  | "duration_seconds"
  | "duration_ms";

export type SloBurnRateSeverity = "normal" | "warning" | "critical" | "no_data";

export type SloBurnRateThresholds = {
  warn1h?: number;
  critical1h?: number;
  warn6h?: number;
  critical6h?: number;
};

export type SloBurnRateStripProps = {
  burnRate1h: number | null | undefined;
  burnRate6h: number | null | undefined;
  thresholds?: SloBurnRateThresholds;
  className?: string;
  testId?: string;
};

export type SloBudgetGaugeProps = {
  name: string;
  serviceName?: string | null;
  sliKind?: SloSliKind | (string & {});
  windowDays?: number;
  /** Current measured SLI value. `null` or `undefined` enforces the zero-fake "No data" state. */
  currentValue: number | null | undefined;
  /** Configured SLO target value (e.g. `99.9` for 99.9% availability). */
  targetValue: number;
  /** Remaining error budget percentage (`0..100`, or `< 0` when overspent). `null` enforces "No data". */
  budgetRemainingPct: number | null | undefined;
  /** Optional explicit status tone; derived deterministically when omitted. */
  status?: SloBudgetStatus;
  valueFormat?: SloValueFormat;
  formatSliValue?: (value: number) => string;
  burnRate1h?: number | null;
  burnRate6h?: number | null;
  noDataReason?: string;
  ariaLabel?: string;
  className?: string;
  testId?: string;
};

const DEFAULT_BURN_THRESHOLDS: Required<SloBurnRateThresholds> = {
  warn1h: 2,
  critical1h: 14.4,
  warn6h: 2,
  critical6h: 6,
};

const GAUGE_VIEWBOX_WIDTH = 180;
const GAUGE_VIEWBOX_HEIGHT = 104;
const GAUGE_CX = 90;
const GAUGE_CY = 90;
const GAUGE_RADIUS = 70;
const GAUGE_ARC_LENGTH = Math.PI * GAUGE_RADIUS;
const GAUGE_ARC_PATH = `M ${GAUGE_CX - GAUGE_RADIUS} ${GAUGE_CY} A ${GAUGE_RADIUS} ${GAUGE_RADIUS} 0 0 1 ${GAUGE_CX + GAUGE_RADIUS} ${GAUGE_CY}`;

function trimTrailingZeros(value: number, decimals: number): string {
  return value
    .toFixed(decimals)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*?[1-9])0+$/, "$1");
}

/**
 * Formats an SLO percentage without falsely rounding high-nines values
 * like `99.95%` or `99.995%` up to `100%`.
 */
export function formatSloPercent(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return "—";
  const decimals =
    value > 99.9 && value < 100 ? Math.max(maxDecimals, 3) : maxDecimals;
  return `${trimTrailingZeros(value, decimals)}%`;
}

/** Formats an SLO burn-rate multiplier (`1.2x`, `14.4x`) or `—` when unavailable. */
export function formatSloBurnRate(rate: number | null | undefined): string {
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0) {
    return "—";
  }
  return `${trimTrailingZeros(rate, 1)}x`;
}

/** Classifies a burn-rate sample against SRE multi-window thresholds. */
export function classifySloBurnRate(
  rate: number | null | undefined,
  window: "1h" | "6h",
  thresholds: SloBurnRateThresholds = {},
): SloBurnRateSeverity {
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0) {
    return "no_data";
  }
  const warn =
    window === "1h"
      ? (thresholds.warn1h ?? DEFAULT_BURN_THRESHOLDS.warn1h)
      : (thresholds.warn6h ?? DEFAULT_BURN_THRESHOLDS.warn6h);
  const critical =
    window === "1h"
      ? (thresholds.critical1h ?? DEFAULT_BURN_THRESHOLDS.critical1h)
      : (thresholds.critical6h ?? DEFAULT_BURN_THRESHOLDS.critical6h);

  if (rate >= critical) return "critical";
  if (rate >= warn) return "warning";
  return "normal";
}

/**
 * Resolves the effective SLO budget status while enforcing the zero-fake contract:
 * missing or non-finite SLI or remaining budget always resolves to `"no_data"`.
 */
export function resolveSloBudgetStatus(
  currentValue: number | null | undefined,
  budgetRemainingPct: number | null | undefined,
  explicitStatus?: SloBudgetStatus,
): SloBudgetStatus {
  const hasCurrent =
    typeof currentValue === "number" && Number.isFinite(currentValue);
  const hasBudget =
    typeof budgetRemainingPct === "number" &&
    Number.isFinite(budgetRemainingPct);

  if (explicitStatus === "no_data" || !hasCurrent || !hasBudget) {
    return "no_data";
  }
  if (explicitStatus) {
    return explicitStatus;
  }
  if (budgetRemainingPct <= 0) return "exhausted";
  if (budgetRemainingPct <= 25) return "warning";
  return "healthy";
}

function formatSloMetric(
  value: number,
  format: SloValueFormat,
  customFormatter?: (value: number) => string,
): string {
  if (!Number.isFinite(value)) return "—";
  if (customFormatter) return customFormatter(value);
  switch (format) {
    case "duration_ms":
      return formatSreDuration(value);
    case "duration_seconds":
      return formatSreDurationSeconds(value);
    case "percent":
    default:
      return formatSloPercent(value, 2);
  }
}

function resolveDefaultFormat(
  sliKind: SloBudgetGaugeProps["sliKind"],
  valueFormat?: SloValueFormat,
): SloValueFormat {
  if (valueFormat) return valueFormat;
  if (sliKind === "incident_mttr") return "duration_seconds";
  return "percent";
}

const STATUS_STYLES: Record<
  SloBudgetStatus,
  {
    card: string;
    badge: string;
    dot: string;
    arcStroke: string;
    readoutText: string;
  }
> = {
  healthy: {
    card: "border-emerald-500/30",
    badge:
      "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
    arcStroke: "var(--status-success)",
    readoutText: "text-foreground",
  },
  warning: {
    card: "border-amber-500/40",
    badge:
      "border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-300",
    dot: "bg-amber-500",
    arcStroke: "var(--status-warning)",
    readoutText: "text-amber-800 dark:text-amber-300",
  },
  exhausted: {
    card: "border-rose-500/45",
    badge:
      "border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-300",
    dot: "bg-rose-500",
    arcStroke: "var(--status-danger)",
    readoutText: "text-rose-700 dark:text-rose-300",
  },
  no_data: {
    card: "border-border border-dashed",
    badge: "border-border bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/50",
    arcStroke: "var(--muted-foreground)",
    readoutText: "text-muted-foreground",
  },
};

const BURN_RATE_STYLES: Record<SloBurnRateSeverity, string> = {
  normal:
    "border-border bg-muted/50 text-foreground",
  warning:
    "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  critical:
    "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold",
  no_data:
    "border-border/80 bg-muted/35 text-muted-foreground",
};

/**
 * Compact horizontal badge strip rendering `1h` and `6h` SLO error-budget burn
 * rates with SRE severity highlighting and screen-reader accessible labels.
 */
export function SloBurnRateStrip({
  burnRate1h,
  burnRate6h,
  thresholds,
  className,
  testId = "slo-burn-rate-strip",
}: SloBurnRateStripProps) {
  const t = useTranslations("ops.slo.burnRate");

  const items: ReadonlyArray<{
    window: "1h" | "6h";
    rate: number | null | undefined;
    windowLabel: string;
    testId: string;
  }> = [
    {
      window: "1h",
      rate: burnRate1h,
      windowLabel: t("window1h"),
      testId: "slo-burn-rate-1h",
    },
    {
      window: "6h",
      rate: burnRate6h,
      windowLabel: t("window6h"),
      testId: "slo-burn-rate-6h",
    },
  ];

  return (
    <div
      role="group"
      aria-label={t("groupLabel")}
      data-testid={testId}
      className={cn("inline-flex flex-wrap items-center gap-1.5", className)}
    >
      {items.map((item) => {
        const severity = classifySloBurnRate(
          item.rate,
          item.window,
          thresholds,
        );
        const formatted =
          severity === "no_data" ? t("noValue") : formatSloBurnRate(item.rate);
        const severityLabel = t(`severities.${severity}`);
        const ariaLabel =
          severity === "no_data"
            ? item.window === "1h"
              ? t("aria1hNoData")
              : t("aria6hNoData")
            : item.window === "1h"
              ? t("aria1h", { value: formatted, severity: severityLabel })
              : t("aria6h", { value: formatted, severity: severityLabel });

        return (
          <span
            key={item.window}
            data-testid={item.testId}
            data-window={item.window}
            data-severity={severity}
            aria-label={ariaLabel}
            title={ariaLabel}
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] leading-tight tabular-nums",
              BURN_RATE_STYLES[severity],
            )}
          >
            {severity === "critical" ? (
              <Flame className="size-3 shrink-0" aria-hidden="true" />
            ) : severity === "warning" ? (
              <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
            ) : null}
            <span className="text-[10px] opacity-75">{item.windowLabel}</span>
            <span>{formatted}</span>
          </span>
        );
      })}
    </div>
  );
}

/**
 * Pure-SVG semicircular SLO & Error Budget gauge primitive.
 * Enforces the zero-fake contract: when current SLI or remaining budget is
 * `null` (zero denominator), renders an explicit neutral "No data" state and
 * never fabricates `0%` or `100%`.
 */
export function SloBudgetGauge({
  name,
  serviceName,
  sliKind,
  windowDays,
  currentValue,
  targetValue,
  budgetRemainingPct,
  status: explicitStatus,
  valueFormat,
  formatSliValue,
  burnRate1h,
  burnRate6h,
  noDataReason,
  ariaLabel,
  className,
  testId = "slo-budget-gauge",
}: SloBudgetGaugeProps) {
  const t = useTranslations("ops.slo");

  const resolvedStatus = resolveSloBudgetStatus(
    currentValue,
    budgetRemainingPct,
    explicitStatus,
  );
  const isNoData = resolvedStatus === "no_data";
  const style = STATUS_STYLES[resolvedStatus];
  const effectiveFormat = resolveDefaultFormat(sliKind, valueFormat);

  const formattedTarget = formatSloMetric(
    targetValue,
    effectiveFormat,
    formatSliValue,
  );
  const formattedCurrent =
    !isNoData && typeof currentValue === "number"
      ? formatSloMetric(currentValue, effectiveFormat, formatSliValue)
      : "—";
  const formattedBudget =
    !isNoData && typeof budgetRemainingPct === "number"
      ? formatSloPercent(budgetRemainingPct, 1)
      : null;

  const clampedBudget =
    !isNoData && typeof budgetRemainingPct === "number"
      ? Math.max(0, Math.min(100, budgetRemainingPct))
      : 0;
  const strokeDashoffset = GAUGE_ARC_LENGTH * (1 - clampedBudget / 100);

  const statusLabel = t(`statuses.${resolvedStatus}`);
  const computedAriaLabel =
    ariaLabel ??
    (isNoData
      ? t("gaugeNoDataAriaLabel", { name, target: formattedTarget })
      : t("gaugeAriaLabel", {
          name,
          status: statusLabel,
          current: formattedCurrent,
          target: formattedTarget,
          budget: formattedBudget ?? "",
        }));

  const showBurnRates =
    burnRate1h !== undefined || burnRate6h !== undefined;

  return (
    <section
      data-testid={testId}
      data-status={resolvedStatus}
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-2xs",
        style.card,
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h3 className="truncate text-sm font-semibold text-foreground">
            {name}
          </h3>
          {(serviceName || typeof windowDays === "number") && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {serviceName ? (
                <span className="truncate font-mono text-[11px]">
                  {serviceName}
                </span>
              ) : null}
              {typeof windowDays === "number" && windowDays > 0 ? (
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {t("windowDays", { days: windowDays })}
                </span>
              ) : null}
            </div>
          )}
        </div>

        <span
          data-testid="slo-budget-status-badge"
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium",
            style.badge,
          )}
        >
          <span
            className={cn("size-1.5 shrink-0 rounded-full", style.dot)}
            aria-hidden="true"
          />
          {statusLabel}
        </span>
      </div>

      <div className="flex flex-col items-center">
        <svg
          role="img"
          aria-label={computedAriaLabel}
          data-testid="slo-budget-svg"
          viewBox={`0 0 ${GAUGE_VIEWBOX_WIDTH} ${GAUGE_VIEWBOX_HEIGHT}`}
          className="h-28 w-48 max-w-full overflow-visible"
        >
          <path
            d={GAUGE_ARC_PATH}
            fill="none"
            className={isNoData ? "stroke-border" : "stroke-muted"}
            strokeWidth={12}
            strokeLinecap="round"
            strokeDasharray={isNoData ? "5 6" : undefined}
          />

          {!isNoData && clampedBudget > 0 ? (
            <path
              data-testid="slo-budget-arc-fill"
              d={GAUGE_ARC_PATH}
              fill="none"
              stroke={style.arcStroke}
              strokeWidth={12}
              strokeLinecap="round"
              strokeDasharray={GAUGE_ARC_LENGTH.toFixed(2)}
              strokeDashoffset={strokeDashoffset.toFixed(2)}
            />
          ) : null}

          {isNoData ? (
            <text
              x={GAUGE_CX}
              y={GAUGE_CY - 12}
              textAnchor="middle"
              data-testid="slo-budget-no-data"
              className="fill-muted-foreground text-sm font-medium"
            >
              {t("noData")}
            </text>
          ) : (
            <>
              <text
                x={GAUGE_CX}
                y={GAUGE_CY - 20}
                textAnchor="middle"
                data-testid="slo-budget-remaining"
                className={cn(
                  "font-mono text-2xl font-semibold tabular-nums",
                  resolvedStatus === "exhausted"
                    ? "fill-rose-700 dark:fill-rose-300"
                    : resolvedStatus === "warning"
                      ? "fill-amber-800 dark:fill-amber-300"
                      : "fill-foreground",
                )}
              >
                {formattedBudget}
              </text>
              <text
                x={GAUGE_CX}
                y={GAUGE_CY - 3}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px]"
              >
                {t("budgetLeft")}
              </text>
            </>
          )}
        </svg>

        {isNoData ? (
          <p
            data-testid="slo-budget-no-data-hint"
            className="text-center text-xs text-muted-foreground"
          >
            {noDataReason ?? t("noDataHint")}
          </p>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-2 border-t border-border/70 pt-2.5 text-xs">
        <div className="min-w-0">
          <dt className="text-muted-foreground">{t("currentSli")}</dt>
          <dd
            data-testid="slo-current-sli"
            className={cn(
              "mt-0.5 truncate font-mono text-sm font-semibold tabular-nums",
              style.readoutText,
            )}
          >
            {formattedCurrent}
          </dd>
        </div>
        <div className="min-w-0 text-right">
          <dt className="text-muted-foreground">{t("targetSli")}</dt>
          <dd
            data-testid="slo-target-sli"
            className="mt-0.5 truncate font-mono text-sm font-semibold text-foreground tabular-nums"
          >
            {formattedTarget}
          </dd>
        </div>
      </dl>

      {showBurnRates ? (
        <div className="border-t border-border/70 pt-2.5">
          <SloBurnRateStrip
            burnRate1h={burnRate1h}
            burnRate6h={burnRate6h}
          />
        </div>
      ) : null}
    </section>
  );
}
