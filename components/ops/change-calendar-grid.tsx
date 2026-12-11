"use client";

import { useMemo, useState } from "react";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  GitCommitHorizontal,
  Globe,
  ShieldBan,
  Wrench,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from "@/i18n/locales";
import { cn } from "@/lib/utils";
import {
  addCalendarDays,
  computeCalendarBarLayout,
  formatCalendarDayHeader,
  formatCalendarItemRange,
  getCalendarKindPresentation,
  KNOWN_CHANGE_STATUSES,
  parseAnchorDate,
  resolveLocalTimeZone,
  startOfCalendarDay,
  type CalendarBarLayout,
  type ChangeCalendarItem,
  type ChangeCalendarItemKind,
  type ChangeCalendarTimeZoneMode,
  type ChangeCalendarWindowDays,
  type ChangeRequestStatus,
} from "./change-calendar-helpers";

export {
  computeCalendarBarLayout,
  type CalendarBarLayout,
  type ChangeCalendarItem,
  type ChangeCalendarItemKind,
  type ChangeCalendarTimeZoneMode,
  type ChangeCalendarWindowDays,
  type ChangeRequestStatus,
};

export type ChangeCalendarGridProps = {
  items: readonly ChangeCalendarItem[];
  title?: string;
  windowDays?: ChangeCalendarWindowDays;
  defaultWindowDays?: ChangeCalendarWindowDays;
  onWindowDaysChange?: (days: ChangeCalendarWindowDays) => void;
  startDate?: string | Date;
  onStartDateChange?: (nextStart: Date) => void;
  timeZoneMode?: ChangeCalendarTimeZoneMode;
  defaultTimeZoneMode?: ChangeCalendarTimeZoneMode;
  onTimeZoneModeChange?: (mode: ChangeCalendarTimeZoneMode) => void;
  localTimeZone?: string;
  onSelectItem?: (item: ChangeCalendarItem) => void;
  className?: string;
  testId?: string;
};

const WINDOW_OPTIONS: readonly ChangeCalendarWindowDays[] = [7, 14, 30];

function KindIcon({ kind }: { kind: ChangeCalendarItemKind }) {
  if (kind === "change_freeze") {
    return <ShieldBan className="size-3.5 shrink-0" aria-hidden="true" />;
  }
  if (kind === "maintenance_window") {
    return <Wrench className="size-3.5 shrink-0" aria-hidden="true" />;
  }
  return (
    <GitCommitHorizontal className="size-3.5 shrink-0" aria-hidden="true" />
  );
}

export function ChangeCalendarGrid({
  items,
  title,
  windowDays: controlledWindowDays,
  defaultWindowDays = 7,
  onWindowDaysChange,
  startDate: controlledStartDate,
  onStartDateChange,
  timeZoneMode: controlledTimeZoneMode,
  defaultTimeZoneMode = "utc",
  onTimeZoneModeChange,
  localTimeZone,
  onSelectItem,
  className,
  testId = "change-calendar-grid",
}: ChangeCalendarGridProps) {
  const t = useTranslations("ops.calendar");
  const localeValue = useLocale();
  const locale: AppLocale = isAppLocale(localeValue)
    ? localeValue
    : DEFAULT_LOCALE;

  const [internalWindowDays, setInternalWindowDays] =
    useState<ChangeCalendarWindowDays>(defaultWindowDays);
  const [internalTimeZoneMode, setInternalTimeZoneMode] =
    useState<ChangeCalendarTimeZoneMode>(defaultTimeZoneMode);
  const [internalAnchor, setInternalAnchor] = useState<Date>(() =>
    parseAnchorDate(controlledStartDate),
  );

  const activeWindowDays = controlledWindowDays ?? internalWindowDays;
  const activeTimeZoneMode = controlledTimeZoneMode ?? internalTimeZoneMode;
  const anchorDate = controlledStartDate
    ? parseAnchorDate(controlledStartDate)
    : internalAnchor;

  const resolvedLocalTz = useMemo(
    () => resolveLocalTimeZone(localTimeZone),
    [localTimeZone],
  );
  const displayTimeZone =
    activeTimeZoneMode === "utc" ? "UTC" : resolvedLocalTz;

  const windowStart = useMemo(
    () => startOfCalendarDay(anchorDate, activeTimeZoneMode),
    [anchorDate, activeTimeZoneMode],
  );
  const windowEnd = useMemo(
    () => addCalendarDays(windowStart, activeWindowDays, activeTimeZoneMode),
    [windowStart, activeWindowDays, activeTimeZoneMode],
  );

  const days = useMemo(() => {
    const compact = activeWindowDays >= 14;
    return Array.from({ length: activeWindowDays }, (_, idx) => {
      const dayDate = addCalendarDays(windowStart, idx, activeTimeZoneMode);
      return {
        date: dayDate,
        ...formatCalendarDayHeader(dayDate, locale, displayTimeZone, compact),
      };
    });
  }, [
    activeWindowDays,
    windowStart,
    activeTimeZoneMode,
    locale,
    displayTimeZone,
  ]);

  const todayKey = useMemo(
    () =>
      startOfCalendarDay(new Date(), activeTimeZoneMode)
        .toISOString()
        .slice(0, 10),
    [activeTimeZoneMode],
  );

  const visibleEntries = useMemo(() => {
    const startMs = windowStart.getTime();
    const endMs = windowEnd.getTime();
    const kindOrder: Record<ChangeCalendarItemKind, number> = {
      change_freeze: 0,
      maintenance_window: 1,
      change_request: 2,
    };

    return items
      .map((item) => {
        const layout = computeCalendarBarLayout(
          item.startsAt,
          item.endsAt,
          startMs,
          endMs,
        );
        return layout ? { item, layout } : null;
      })
      .filter(
        (
          entry,
        ): entry is { item: ChangeCalendarItem; layout: CalendarBarLayout } =>
          entry !== null,
      )
      .sort((a, b) => {
        const kindDiff = kindOrder[a.item.kind] - kindOrder[b.item.kind];
        if (kindDiff !== 0) return kindDiff;
        return Date.parse(a.item.startsAt) - Date.parse(b.item.startsAt);
      });
  }, [items, windowStart, windowEnd]);

  const counts = useMemo(() => {
    let freezes = 0;
    let maintenance = 0;
    let changes = 0;
    for (const entry of visibleEntries) {
      if (entry.item.kind === "change_freeze") freezes += 1;
      else if (entry.item.kind === "maintenance_window") maintenance += 1;
      else changes += 1;
    }
    return { freezes, maintenance, changes };
  }, [visibleEntries]);

  function handleWindowDaysSelect(nextDays: ChangeCalendarWindowDays) {
    if (controlledWindowDays === undefined) {
      setInternalWindowDays(nextDays);
    }
    onWindowDaysChange?.(nextDays);
  }

  function handleTimeZoneSelect(nextMode: ChangeCalendarTimeZoneMode) {
    if (controlledTimeZoneMode === undefined) {
      setInternalTimeZoneMode(nextMode);
    }
    onTimeZoneModeChange?.(nextMode);
  }

  function shiftWindow(deltaDays: number) {
    const nextDate = addCalendarDays(
      windowStart,
      deltaDays,
      activeTimeZoneMode,
    );
    if (controlledStartDate === undefined) {
      setInternalAnchor(nextDate);
    }
    onStartDateChange?.(nextDate);
  }

  function jumpToToday() {
    const now = new Date();
    if (controlledStartDate === undefined) {
      setInternalAnchor(now);
    }
    onStartDateChange?.(now);
  }

  const labelStep =
    activeWindowDays === 30 ? 5 : activeWindowDays === 14 ? 2 : 1;

  return (
    <section
      data-testid={testId}
      data-window-days={activeWindowDays}
      data-timezone-mode={activeTimeZoneMode}
      aria-label={title ?? t("title")}
      className={cn(
        "space-y-4 rounded-xl border border-border bg-card p-4 text-card-foreground",
        className,
      )}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarRange
            className="size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <h3 className="text-sm font-semibold text-foreground">
            {title ?? t("title")}
          </h3>
          <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
            {t("itemsInWindow", { count: visibleEntries.length })}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("previousWindow")}
              onClick={() => shiftWindow(-activeWindowDays)}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={jumpToToday}
            >
              {t("today")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("nextWindow")}
              onClick={() => shiftWindow(activeWindowDays)}
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>

          <div
            role="group"
            aria-label={t("windowRangeLabel")}
            className="inline-flex items-center rounded-lg border border-border bg-background p-0.5"
          >
            {WINDOW_OPTIONS.map((option) => {
              const selected = activeWindowDays === option;
              const labelKey =
                option === 7
                  ? "window7d"
                  : option === 14
                    ? "window14d"
                    : "window30d";
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  data-testid={`calendar-window-${option}d`}
                  onClick={() => handleWindowDaysSelect(option)}
                  className={cn(
                    "rounded-md px-2 py-1 text-xs font-medium transition-colors",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(labelKey)}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label={t("timezoneToggleLabel")}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background p-0.5"
          >
            <Globe
              className="ml-1.5 size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            {(["utc", "local"] as const).map((mode) => {
              const selected = activeTimeZoneMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={selected}
                  data-testid={`calendar-tz-${mode}`}
                  onClick={() => handleTimeZoneSelect(mode)}
                  className={cn(
                    "rounded-md px-2 py-1 text-xs font-medium transition-colors",
                    selected
                      ? "bg-secondary text-secondary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode === "utc" ? t("timezoneUtc") : t("timezoneLocal")}
                </button>
              );
            })}
            <span
              data-testid="calendar-active-timezone"
              className="px-1.5 font-mono text-[11px] text-muted-foreground"
            >
              {displayTimeZone}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-rose-700 dark:text-rose-300">
          <ShieldBan className="size-3" aria-hidden="true" />
          {t("kinds.change_freeze")} ({counts.freezes})
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-800 dark:text-amber-300">
          <Wrench className="size-3" aria-hidden="true" />
          {t("kinds.maintenance_window")} ({counts.maintenance})
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-500/40 bg-blue-500/10 px-2 py-0.5 text-blue-700 dark:text-blue-300">
          <GitCommitHorizontal className="size-3" aria-hidden="true" />
          {t("kinds.change_request")} ({counts.changes})
        </span>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[540px] space-y-2">
          <div
            data-testid="change-calendar-days"
            className="grid border-b border-border pb-2"
            style={{
              gridTemplateColumns: `repeat(${activeWindowDays}, minmax(0, 1fr))`,
            }}
          >
            {days.map((day, idx) => {
              const showLabel =
                idx % labelStep === 0 || idx === activeWindowDays - 1;
              const isToday = day.key === todayKey;
              return (
                <div
                  key={day.key}
                  data-today={isToday ? "true" : undefined}
                  className={cn(
                    "border-l border-border/50 px-1 text-left first:border-l-0",
                    isToday && "font-semibold text-primary",
                  )}
                >
                  {showLabel ? (
                    <div className="truncate font-mono text-[11px] leading-tight">
                      <span className="block">{day.primary}</span>
                      {activeWindowDays === 7 && day.secondary ? (
                        <span className="text-[10px] font-normal text-muted-foreground">
                          {day.secondary}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <span className="sr-only">{day.primary}</span>
                  )}
                </div>
              );
            })}
          </div>

          {visibleEntries.length === 0 ? (
            <div
              data-testid="change-calendar-empty"
              className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/25 px-4 py-8 text-center"
            >
              <p className="text-sm font-medium text-foreground">
                {t("emptyTitle")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("emptyDescription", { days: activeWindowDays })}
              </p>
            </div>
          ) : (
            <div className="space-y-2" role="list">
              {visibleEntries.map(({ item, layout }) => {
                const styles = getCalendarKindPresentation(
                  item.kind,
                  item.status,
                );
                const formattedRange = formatCalendarItemRange(
                  item.startsAt,
                  item.endsAt,
                  locale,
                  displayTimeZone,
                );
                const statusLabel =
                  item.kind === "change_request" && item.status
                    ? KNOWN_CHANGE_STATUSES.has(item.status)
                      ? t(`statuses.${item.status}`)
                      : item.status
                    : t(`kindBadges.${item.kind}`);

                return (
                  <div key={item.id} role="listitem">
                    <button
                      type="button"
                      data-testid={`change-calendar-item-${item.id}`}
                      data-kind={item.kind}
                      data-status={item.status ?? ""}
                      aria-label={`${t(`kinds.${item.kind}`)}: ${item.title} (${statusLabel}, ${formattedRange})`}
                      onClick={() => onSelectItem?.(item)}
                      className={cn(
                        "w-full rounded-lg border border-border bg-background/70 p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        styles.rowHoverClass,
                        onSelectItem ? "cursor-pointer" : "cursor-default",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium",
                              styles.badgeClass,
                            )}
                          >
                            <KindIcon kind={item.kind} />
                            {t(`kinds.${item.kind}`)}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium",
                              styles.statusClass,
                            )}
                          >
                            {statusLabel}
                          </span>
                          <span className="truncate text-sm font-medium text-foreground">
                            {item.title}
                          </span>
                          {item.environmentName ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                              {item.environmentName}
                            </span>
                          ) : null}
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                          {formattedRange}
                        </span>
                      </div>

                      <div className="relative mt-2 h-4 w-full overflow-hidden rounded bg-muted/45">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 grid"
                          style={{
                            gridTemplateColumns: `repeat(${activeWindowDays}, minmax(0, 1fr))`,
                          }}
                        >
                          {days.map((day) => (
                            <div
                              key={day.key}
                              className="border-l border-border/35 first:border-l-0"
                            />
                          ))}
                        </div>
                        <div
                          data-testid={`change-calendar-bar-${item.id}`}
                          className={cn(
                            "absolute top-0.5 bottom-0.5 border text-[10px] leading-none",
                            styles.barClass,
                            layout.clippedStart
                              ? "rounded-l-none border-l-0"
                              : "rounded-l",
                            layout.clippedEnd
                              ? "rounded-r-none border-r-0"
                              : "rounded-r",
                          )}
                          style={{
                            left: `${layout.leftPercent.toFixed(2)}%`,
                            width: `${layout.widthPercent.toFixed(2)}%`,
                          }}
                        />
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
