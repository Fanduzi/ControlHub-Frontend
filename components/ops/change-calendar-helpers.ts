import type { AppLocale } from "@/i18n/locales";

export type ChangeCalendarWindowDays = 7 | 14 | 30;
export type ChangeCalendarTimeZoneMode = "utc" | "local";
export type ChangeCalendarItemKind =
  | "change_freeze"
  | "maintenance_window"
  | "change_request";

export type ChangeRequestStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "scheduled"
  | "in_progress"
  | "completed"
  | "rolled_back"
  | "cancelled"
  | "rejected";

export type ChangeCalendarItem = {
  id: string;
  kind: ChangeCalendarItemKind;
  title: string;
  startsAt: string;
  endsAt: string;
  status?: ChangeRequestStatus | string;
  environmentName?: string;
  ownerName?: string;
  summary?: string;
};

export type CalendarBarLayout = {
  leftPercent: number;
  widthPercent: number;
  clippedStart: boolean;
  clippedEnd: boolean;
};

export type CalendarKindPresentation = {
  badgeClass: string;
  barClass: string;
  rowHoverClass: string;
  statusClass: string;
};

export const KNOWN_CHANGE_STATUSES: ReadonlySet<string> = new Set([
  "draft",
  "pending_approval",
  "approved",
  "scheduled",
  "in_progress",
  "completed",
  "rolled_back",
  "cancelled",
  "rejected",
]);

export function resolveLocalTimeZone(explicit?: string): string {
  if (explicit && explicit.trim().length > 0) return explicit.trim();
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function parseAnchorDate(value?: string | Date): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(value.getTime());
  }
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

export function startOfCalendarDay(
  date: Date,
  mode: ChangeCalendarTimeZoneMode,
): Date {
  if (mode === "utc") {
    return new Date(
      Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate(),
        0,
        0,
        0,
        0,
      ),
    );
  }
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    0,
    0,
    0,
    0,
  );
}

export function addCalendarDays(
  date: Date,
  offset: number,
  mode: ChangeCalendarTimeZoneMode,
): Date {
  if (mode === "utc") {
    return new Date(
      Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate() + offset,
        0,
        0,
        0,
        0,
      ),
    );
  }
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + offset,
    0,
    0,
    0,
    0,
  );
}

export function formatCalendarDayHeader(
  date: Date,
  locale: AppLocale,
  timeZone: string,
  compact: boolean,
): { primary: string; secondary: string; key: string } {
  const key = date.toISOString().slice(0, 10);
  try {
    const primary = new Intl.DateTimeFormat(locale, {
      timeZone,
      month: compact ? "numeric" : "short",
      day: "numeric",
    }).format(date);
    const secondary = new Intl.DateTimeFormat(locale, {
      timeZone,
      weekday: "short",
    }).format(date);
    return { primary, secondary, key };
  } catch {
    return { primary: key.slice(5), secondary: "", key };
  }
}

export function formatCalendarItemRange(
  startsAt: string,
  endsAt: string,
  locale: AppLocale,
  timeZone: string,
): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `${startsAt} – ${endsAt}`;
  }
  const opts: Intl.DateTimeFormatOptions = {
    timeZone,
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  try {
    const fmt = new Intl.DateTimeFormat(locale, opts);
    return `${fmt.format(start)} – ${fmt.format(end)}`;
  } catch {
    const fallback = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return `${fallback.format(start)} – ${fallback.format(end)}`;
  }
}

/**
 * Computes clamped horizontal bar offsets for a calendar item against a window.
 * Returns `null` when the item does not overlap `[windowStartMs, windowEndMs]`.
 */
export function computeCalendarBarLayout(
  startsAt: string,
  endsAt: string,
  windowStartMs: number,
  windowEndMs: number,
): CalendarBarLayout | null {
  const itemStart = Date.parse(startsAt);
  const itemEnd = Date.parse(endsAt);
  const totalSpan = windowEndMs - windowStartMs;
  if (
    !Number.isFinite(itemStart) ||
    !Number.isFinite(itemEnd) ||
    totalSpan <= 0
  ) {
    return null;
  }
  const effectiveEnd = Math.max(itemEnd, itemStart);
  if (effectiveEnd <= windowStartMs || itemStart >= windowEndMs) {
    return null;
  }

  const clampedStart = Math.max(itemStart, windowStartMs);
  const clampedEnd = Math.min(effectiveEnd, windowEndMs);
  const leftPercent = ((clampedStart - windowStartMs) / totalSpan) * 100;
  const rawWidth = ((clampedEnd - clampedStart) / totalSpan) * 100;
  const widthPercent = Math.min(100 - leftPercent, Math.max(rawWidth, 2));

  return {
    leftPercent,
    widthPercent,
    clippedStart: itemStart < windowStartMs,
    clippedEnd: effectiveEnd > windowEndMs,
  };
}

export function getCalendarKindPresentation(
  kind: ChangeCalendarItemKind,
  status?: string,
): CalendarKindPresentation {
  if (kind === "change_freeze") {
    return {
      badgeClass:
        "border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-300",
      barClass:
        "border-rose-500/60 bg-rose-500/20 text-rose-900 dark:text-rose-100",
      rowHoverClass: "hover:border-rose-500/50 hover:bg-rose-500/5",
      statusClass:
        "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300",
    };
  }
  if (kind === "maintenance_window") {
    return {
      badgeClass:
        "border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-300",
      barClass:
        "border-amber-500/60 bg-amber-500/20 text-amber-950 dark:text-amber-100",
      rowHoverClass: "hover:border-amber-500/50 hover:bg-amber-500/5",
      statusClass:
        "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    };
  }

  const normalized = (status ?? "scheduled").toLowerCase();
  let statusClass =
    "border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
  let barClass =
    "border-indigo-500/55 bg-indigo-500/18 text-indigo-950 dark:text-indigo-100";

  if (normalized === "in_progress") {
    statusClass =
      "border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300";
    barClass =
      "border-blue-500/65 bg-blue-500/22 text-blue-950 dark:text-blue-100";
  } else if (normalized === "completed") {
    statusClass =
      "border-sky-500/45 bg-sky-500/12 text-sky-700 dark:text-sky-300";
    barClass = "border-sky-500/50 bg-sky-500/16 text-sky-950 dark:text-sky-100";
  } else if (normalized === "draft" || normalized === "pending_approval") {
    statusClass =
      "border-blue-400/40 bg-blue-500/8 text-blue-700 dark:text-blue-300";
    barClass =
      "border-blue-400/50 bg-blue-500/12 text-blue-950 dark:text-blue-100";
  } else if (
    normalized === "rolled_back" ||
    normalized === "rejected" ||
    normalized === "cancelled"
  ) {
    statusClass =
      "border-indigo-400/35 bg-muted text-muted-foreground line-through";
    barClass = "border-indigo-400/40 bg-indigo-500/10 text-muted-foreground";
  }

  return {
    badgeClass:
      "border-blue-500/45 bg-blue-500/12 text-blue-700 dark:text-blue-300",
    barClass,
    rowHoverClass: "hover:border-blue-500/45 hover:bg-blue-500/5",
    statusClass,
  };
}
