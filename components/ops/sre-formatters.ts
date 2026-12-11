export type SreValueFormat =
  | "duration_ms"
  | "duration_seconds"
  | "percent"
  | "percent_ratio"
  | "count";

function trimTrailingZero(value: number, decimals: number): string {
  const fixed = value.toFixed(decimals);
  return fixed.replace(/\.0+$/, "").replace(/(\.\d*?[1-9])0+$/, "$1");
}

/**
 * Formats a duration in milliseconds into a compact human-readable string
 * suitable for MTTA / MTTR charts and KPI cards (ms, s, m, h, d).
 */
export function formatSreDuration(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const sign = ms < 0 ? "-" : "";
  const abs = Math.abs(ms);

  if (abs === 0) return "0ms";
  if (abs < 1_000) {
    return `${sign}${Math.round(abs)}ms`;
  }
  if (abs < 60_000) {
    const seconds = abs / 1_000;
    return `${sign}${trimTrailingZero(seconds, seconds < 10 ? 1 : 0)}s`;
  }
  if (abs < 3_600_000) {
    const minutes = abs / 60_000;
    return `${sign}${trimTrailingZero(minutes, minutes < 10 ? 1 : 0)}m`;
  }
  if (abs < 86_400_000) {
    const hours = abs / 3_600_000;
    return `${sign}${trimTrailingZero(hours, 1)}h`;
  }
  const days = abs / 86_400_000;
  return `${sign}${trimTrailingZero(days, 1)}d`;
}

/** Formats a duration expressed in seconds using `formatSreDuration`. */
export function formatSreDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds)) return "—";
  return formatSreDuration(seconds * 1_000);
}

/**
 * Formats a percentage metric such as Change Failure Rate or CI Completeness.
 * Set `isRatio: true` when the numeric value is in [0, 1] rather than [0, 100].
 */
export function formatSrePercent(
  value: number,
  options: { isRatio?: boolean; decimals?: number } = {},
): string {
  if (!Number.isFinite(value)) return "—";
  const { isRatio = false, decimals = 1 } = options;
  const pct = isRatio ? value * 100 : value;
  return `${trimTrailingZero(pct, decimals)}%`;
}

/** Formats incident/change counts cleanly, compacting large totals (`k`, `M`). */
export function formatSreCount(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);

  if (abs >= 1_000_000) {
    return `${sign}${trimTrailingZero(abs / 1_000_000, 1)}M`;
  }
  if (abs >= 10_000) {
    return `${sign}${trimTrailingZero(abs / 1_000, 1)}k`;
  }
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 1,
  }).format(value);
}

/** Formats a numeric SRE metric value according to the requested format kind. */
export function formatSreMetricValue(
  value: number,
  format: SreValueFormat = "count",
): string {
  switch (format) {
    case "duration_ms":
      return formatSreDuration(value);
    case "duration_seconds":
      return formatSreDurationSeconds(value);
    case "percent":
      return formatSrePercent(value);
    case "percent_ratio":
      return formatSrePercent(value, { isRatio: true });
    case "count":
    default:
      return formatSreCount(value);
  }
}
