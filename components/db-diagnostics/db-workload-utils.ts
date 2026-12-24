import type { AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";

export const MAX_CUSTOM_WORKLOAD_SPAN_MS = 7 * 24 * 60 * 60 * 1000;

export type CustomWorkloadRangeErrorReason =
  | "missing"
  | "invalid_timestamp"
  | "invalid_order"
  | "exceeds_max_span";

export type CustomWorkloadRangeValidation =
  | {
      ok: true;
      fromIso: string;
      toIso: string;
      fromMs: number;
      toMs: number;
    }
  | {
      ok: false;
      reason: CustomWorkloadRangeErrorReason;
    };

const RFC3339_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/;

const DATETIME_LOCAL_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2}))?$/;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Strictly validates an RFC3339 timestamp string and returns epoch ms,
 * or null if malformed or representing a rolled-over calendar date.
 */
export function parseStrictRFC3339(value: string | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = RFC3339_PATTERN.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (!isValidCalendarDate(year, month, day)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  if (match[8] !== undefined) {
    const offHour = Number(match[9]);
    const offMin = Number(match[10]);
    if (offHour > 23 || offMin > 59) return null;
  }

  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

export function validateCustomWorkloadRange(
  fromRaw: string | null | undefined,
  toRaw: string | null | undefined,
): CustomWorkloadRangeValidation {
  const fromTrimmed = (fromRaw ?? "").trim();
  const toTrimmed = (toRaw ?? "").trim();
  if (!fromTrimmed || !toTrimmed) {
    return { ok: false, reason: "missing" };
  }

  const fromMs = parseStrictRFC3339(fromTrimmed);
  const toMs = parseStrictRFC3339(toTrimmed);
  if (fromMs === null || toMs === null) {
    return { ok: false, reason: "invalid_timestamp" };
  }
  if (fromMs >= toMs) {
    return { ok: false, reason: "invalid_order" };
  }
  if (toMs - fromMs > MAX_CUSTOM_WORKLOAD_SPAN_MS) {
    return { ok: false, reason: "exceeds_max_span" };
  }

  return {
    ok: true,
    fromIso: fromTrimmed,
    toIso: toTrimmed,
    fromMs,
    toMs,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Formats a valid RFC3339 timestamp as a UTC `datetime-local` input value (YYYY-MM-DDTHH:MM:SS).
 * Formatting explicitly in UTC prevents local DST fall-back repeated-hour shifts.
 * Returns empty string for invalid inputs without throwing.
 */
export function toDateTimeLocalInputValue(value: string | null | undefined): string {
  const ms = parseStrictRFC3339(value);
  if (ms === null) return "";
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

/**
 * Converts a UTC `datetime-local` value or RFC3339 string into an RFC3339 UTC ISO string.
 * When `preservedOriginalIso` is provided and the input matches its formatted UTC value,
 * the original RFC3339 instant (including sub-second precision) is returned verbatim.
 * Unrecognized strings are returned trimmed so `validateCustomWorkloadRange` rejects them cleanly.
 */
export function normalizeCustomRangeInputToRFC3339(
  raw: string,
  preservedOriginalIso?: string | null,
): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (preservedOriginalIso) {
    const origTrimmed = preservedOriginalIso.trim();
    if (parseStrictRFC3339(origTrimmed) !== null) {
      const formattedOriginal = toDateTimeLocalInputValue(origTrimmed);
      if (
        trimmed === formattedOriginal ||
        (formattedOriginal.endsWith(":00") &&
          `${trimmed}:00` === formattedOriginal)
      ) {
        return origTrimmed;
      }
    }
  }
  if (parseStrictRFC3339(trimmed) !== null) {
    return trimmed;
  }
  const match = DATETIME_LOCAL_PATTERN.exec(trimmed);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  if (!isValidCalendarDate(year, month, day)) return trimmed;
  if (hour > 23 || minute > 59 || second > 59) return trimmed;
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  if (!Number.isFinite(utcMs)) return trimmed;
  return new Date(utcMs).toISOString();
}

export function formatDateTimeSafe(
  value: string | null | undefined,
  locale: AppLocale,
): string {
  if (!value) return "—";
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return "—";
  try {
    return formatDateTime(value, locale);
  } catch {
    return "—";
  }
}

const ORIGIN_SENTINEL = "https://controlhub.local";

/**
 * Validates that an internal destination is a strict single-leading-slash same-origin relative path
 * and normalizes legacy `/governance-windows` destinations to the SPA route `/changes?tab=windows`.
 */
export function normalizeSafeInternalHref(
  href: string | null | undefined,
): string | null {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return null;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed, ORIGIN_SENTINEL);
  } catch {
    return null;
  }
  if (parsed.origin !== ORIGIN_SENTINEL) {
    return null;
  }
  if (parsed.pathname === "/governance-windows") {
    const nextParams = new URLSearchParams(parsed.search);
    nextParams.set("tab", "windows");
    return `/changes?${nextParams.toString()}${parsed.hash}`;
  }
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
