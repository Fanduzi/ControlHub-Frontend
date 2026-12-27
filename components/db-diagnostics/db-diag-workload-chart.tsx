"use client";

import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ExternalLink,
  Flame,
  GitBranch,
  RotateCcw,
  Rocket,
  ShieldAlert,
  Wrench,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import type {
  DBWorkloadLagPoint,
  DBWorkloadMetric,
  DBWorkloadSeries,
  DBWorkloadTimelineMarker,
  DBWorkloadTimelineMarkerKind,
} from "@/types/db-diagnostics";
import { formatMs } from "./db-diag-badges";
import {
  formatDateTimeSafe,
  normalizeSafeInternalHref,
} from "./db-workload-utils";

export type DBDiagWorkloadChartProps = {
  series: readonly DBWorkloadSeries[];
  replicationLagSeries?: readonly DBWorkloadLagPoint[];
  timelineMarkers?: readonly DBWorkloadTimelineMarker[];
  metric: DBWorkloadMetric;
  from: string;
  to: string;
  isCustomZoom?: boolean;
  onBrushRange?: (fromIso: string, toIso: string) => void;
  onResetZoom?: () => void;
};

const WORKLOAD_SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "#0ea5e9",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#f97316",
] as const;

const LAG_LINE_COLOR = "#f59e0b";

const VIEWBOX_WIDTH = 760;
const VIEWBOX_HEIGHT = 264;
const PAD_TOP = 24;
const PAD_BOTTOM = 34;
const PAD_LEFT = 62;
const PAD_RIGHT = 62;
const PLOT_WIDTH = VIEWBOX_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = VIEWBOX_HEIGHT - PAD_TOP - PAD_BOTTOM;
const MIN_BRUSH_PX = 8;

type BrushDragState = {
  pointerId: number;
  anchorX: number;
  currentX: number;
};

function normalizePointerId(event: { pointerId?: number }): number {
  return typeof event.pointerId === "number" && Number.isFinite(event.pointerId)
    ? event.pointerId
    : 0;
}

function buildUniqueAxisTicks(
  top: number,
  formatLabel: (value: number) => string,
): number[] {
  const bottomLabel = formatLabel(0);
  const topLabel = formatLabel(top);
  if (top <= 1) {
    return topLabel === bottomLabel ? [0] : [0, top];
  }
  const mid = top / 2;
  const midLabel = formatLabel(mid);
  if (midLabel === bottomLabel || midLabel === topLabel) {
    return topLabel === bottomLabel ? [0] : [0, top];
  }
  return [0, mid, top];
}

export function formatWorkloadMetricAxis(
  value: number,
  metric: DBWorkloadMetric,
): string {
  if (!Number.isFinite(value)) return "—";
  if (metric === "latency_ms") {
    return formatMs(value);
  }
  if (metric === "qps") {
    if (value >= 1000) return `${(value / 1000).toFixed(1)}k/s`;
    if (value >= 100) return `${Math.round(value)}/s`;
    return `${value.toFixed(1)}/s`;
  }
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return Math.round(value).toLocaleString();
}

export function formatWorkloadMetricExact(
  value: number,
  metric: DBWorkloadMetric,
): string {
  if (!Number.isFinite(value)) return "—";
  if (metric === "latency_ms") {
    return formatMs(value);
  }
  if (metric === "qps") {
    return `${value.toFixed(1)}/s`;
  }
  return Math.round(value).toLocaleString();
}

function formatShortTimeTick(ms: number, spanMs: number, locale: string): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "—";
  if (spanMs >= 24 * 60 * 60 * 1000) {
    return new Intl.DateTimeFormat(locale, {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  }
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: spanMs <= 20 * 60 * 1000 ? "2-digit" : undefined,
    hour12: false,
  }).format(d);
}

function markerColor(kind: DBWorkloadTimelineMarkerKind): string {
  switch (kind) {
    case "incident":
      return "#ef4444";
    case "alert":
      return "#f97316";
    case "change":
      return "#3b82f6";
    case "rollout":
      return "#8b5cf6";
    case "maintenance":
    default:
      return "#eab308";
  }
}

function MarkerKindIcon({
  kind,
  className,
}: {
  kind: DBWorkloadTimelineMarkerKind;
  className?: string;
}) {
  switch (kind) {
    case "incident":
      return <Flame className={className} aria-hidden />;
    case "alert":
      return <ShieldAlert className={className} aria-hidden />;
    case "change":
      return <GitBranch className={className} aria-hidden />;
    case "rollout":
      return <Rocket className={className} aria-hidden />;
    case "maintenance":
    default:
      return <Wrench className={className} aria-hidden />;
  }
}

export function DBDiagWorkloadChart({
  series,
  replicationLagSeries = [],
  timelineMarkers = [],
  metric,
  from,
  to,
  isCustomZoom = false,
  onBrushRange,
  onResetZoom,
}: DBDiagWorkloadChartProps) {
  const t = useTranslations("dbDiagnostics.workload.chart");
  const tFilters = useTranslations("dbDiagnostics.workload.filters");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [soloTableKey, setSoloTableKey] = useState<string | null>(null);
  const [showLagOverlay, setShowLagOverlay] = useState(true);
  const [hoverMs, setHoverMs] = useState<number | null>(null);
  const [hoveredMarkerId, setHoveredMarkerId] = useState<string | null>(null);
  const [pinnedMarkerId, setPinnedMarkerId] = useState<string | null>(null);
  const [brushDrag, setBrushDrag] = useState<BrushDragState | null>(null);
  const brushDragRef = useRef<BrushDragState | null>(null);
  const activeMarkerId = pinnedMarkerId ?? hoveredMarkerId;

  // Clear solo selection if the soloed table is no longer present in the new series list.
  const effectiveSoloKey =
    soloTableKey && series.some((s) => s.tableKey === soloTableKey)
      ? soloTableKey
      : null;

  const coloredSeries = useMemo(
    () =>
      series.map((s, idx) => ({
        ...s,
        color: WORKLOAD_SERIES_COLORS[idx % WORKLOAD_SERIES_COLORS.length],
        parsedPoints: s.points
          .map((pt) => ({
            ...pt,
            ms: Date.parse(pt.capturedAt),
          }))
          .filter((pt) => Number.isFinite(pt.ms) && Number.isFinite(pt.value))
          .sort((a, b) => a.ms - b.ms),
      })),
    [series],
  );

  const visibleSeries = useMemo(
    () =>
      effectiveSoloKey
        ? coloredSeries.filter((s) => s.tableKey === effectiveSoloKey)
        : coloredSeries,
    [coloredSeries, effectiveSoloKey],
  );

  const parsedLagPoints = useMemo(
    () =>
      replicationLagSeries
        .map((pt) => ({
          ...pt,
          ms: Date.parse(pt.capturedAt),
        }))
        .filter(
          (pt) =>
            Number.isFinite(pt.ms) &&
            pt.maxLagMs !== null &&
            Number.isFinite(pt.maxLagMs),
        )
        .sort((a, b) => a.ms - b.ms),
    [replicationLagSeries],
  );

  const hasLagData = parsedLagPoints.length > 0;
  const lagOverlayActive = showLagOverlay && hasLagData;

  const hasChartData = useMemo(
    () =>
      coloredSeries.some((s) => s.parsedPoints.length > 0) ||
      parsedLagPoints.length > 0,
    [coloredSeries, parsedLagPoints],
  );

  const { startMs, endMs } = useMemo(() => {
    const parsedFrom = Date.parse(from);
    const parsedTo = Date.parse(to);
    let minMs = Number.isFinite(parsedFrom) ? parsedFrom : Infinity;
    let maxMs = Number.isFinite(parsedTo) ? parsedTo : -Infinity;

    for (const s of coloredSeries) {
      for (const pt of s.parsedPoints) {
        if (pt.ms < minMs) minMs = pt.ms;
        if (pt.ms > maxMs) maxMs = pt.ms;
      }
    }
    for (const lp of parsedLagPoints) {
      if (lp.ms < minMs) minMs = lp.ms;
      if (lp.ms > maxMs) maxMs = lp.ms;
    }

    if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) {
      const now = Date.now();
      return { startMs: now - 3600_000, endMs: now };
    }
    if (maxMs <= minMs) {
      return { startMs: minMs - 60_000, endMs: maxMs + 60_000 };
    }
    return { startMs: minMs, endMs: maxMs };
  }, [from, to, coloredSeries, parsedLagPoints]);

  const spanMs = Math.max(1, endMs - startMs);

  const xOfMs = useCallback(
    (ms: number): number => {
      const clamped = Math.max(startMs, Math.min(endMs, ms));
      return PAD_LEFT + ((clamped - startMs) / spanMs) * PLOT_WIDTH;
    },
    [startMs, endMs, spanMs],
  );

  const msOfX = useCallback(
    (x: number): number => {
      const clampedX = Math.max(PAD_LEFT, Math.min(PAD_LEFT + PLOT_WIDTH, x));
      return Math.round(startMs + ((clampedX - PAD_LEFT) / PLOT_WIDTH) * spanMs);
    },
    [startMs, spanMs],
  );

  const { maxY, yTicks } = useMemo(() => {
    let peak = 0;
    for (const s of visibleSeries) {
      for (const pt of s.parsedPoints) {
        if (pt.value > peak) peak = pt.value;
      }
    }
    const top = peak > 0 ? peak * 1.08 : 1;
    return {
      maxY: top,
      yTicks: buildUniqueAxisTicks(top, (v) =>
        formatWorkloadMetricAxis(v, metric),
      ),
    };
  }, [visibleSeries, metric]);

  const { maxLagY, lagTicks } = useMemo(() => {
    let peak = 0;
    for (const lp of parsedLagPoints) {
      if (lp.maxLagMs !== null && lp.maxLagMs > peak) {
        peak = lp.maxLagMs;
      }
    }
    const top = peak > 0 ? peak * 1.1 : 1000;
    return {
      maxLagY: top,
      lagTicks: buildUniqueAxisTicks(top, formatMs),
    };
  }, [parsedLagPoints]);

  const yOfValue = (value: number): number => {
    const clamped = Math.max(0, value);
    return PAD_TOP + PLOT_HEIGHT - (clamped / maxY) * PLOT_HEIGHT;
  };

  const yOfLag = (lagMs: number): number => {
    const clamped = Math.max(0, lagMs);
    return PAD_TOP + PLOT_HEIGHT - (clamped / maxLagY) * PLOT_HEIGHT;
  };

  const xTicks = useMemo(() => {
    const count = 5;
    return Array.from({ length: count }, (_, i) => {
      const ms = startMs + (i / (count - 1)) * spanMs;
      return {
        ms,
        x: xOfMs(ms),
        label: formatShortTimeTick(ms, spanMs, locale),
      };
    });
  }, [startMs, spanMs, xOfMs, locale]);

  const parsedMarkers = useMemo(
    () =>
      timelineMarkers
        .map((m) => ({
          ...m,
          ms: Date.parse(m.occurredAt),
        }))
        .filter((m) => Number.isFinite(m.ms) && m.ms >= startMs && m.ms <= endMs)
        .sort((a, b) => a.ms - b.ms),
    [timelineMarkers, startMs, endMs],
  );

  const activeMarker =
    activeMarkerId !== null
      ? (parsedMarkers.find((m) => m.id === activeMarkerId) ?? null)
      : null;

  const clientToSvgX = useCallback((clientX: number, clientY = 0): number => {
    const svgEl = svgRef.current;
    if (!svgEl) return PAD_LEFT;

    if (typeof svgEl.getScreenCTM === "function") {
      const ctm = svgEl.getScreenCTM();
      if (ctm && Number.isFinite(ctm.a) && ctm.a !== 0) {
        const inv = typeof ctm.inverse === "function" ? ctm.inverse() : null;
        if (inv) {
          const svgX = clientX * inv.a + clientY * inv.c + inv.e;
          if (Number.isFinite(svgX)) {
            return Math.max(PAD_LEFT, Math.min(PAD_LEFT + PLOT_WIDTH, svgX));
          }
        }
      }
    }

    const rect = svgEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      // Account for centered preserveAspectRatio="xMidYMid meet" horizontal letterboxing.
      const scale = Math.min(
        rect.width / VIEWBOX_WIDTH,
        rect.height / VIEWBOX_HEIGHT,
      );
      const renderedWidth = VIEWBOX_WIDTH * scale;
      const offsetX = (rect.width - renderedWidth) / 2;
      const svgX = (clientX - rect.left - offsetX) / scale;
      return Math.max(PAD_LEFT, Math.min(PAD_LEFT + PLOT_WIDTH, svgX));
    }
    if (rect.width > 0) {
      const ratio = (clientX - rect.left) / rect.width;
      return Math.max(
        PAD_LEFT,
        Math.min(PAD_LEFT + PLOT_WIDTH, ratio * VIEWBOX_WIDTH),
      );
    }
    return Math.max(PAD_LEFT, Math.min(PAD_LEFT + PLOT_WIDTH, clientX));
  }, []);

  const clearBrush = useCallback(() => {
    brushDragRef.current = null;
    setBrushDrag(null);
  }, []);

  const commitBrush = useCallback(
    (drag: { anchorX: number; currentX: number } | null) => {
      brushDragRef.current = null;
      setBrushDrag(null);
      if (!drag || !onBrushRange) return;
      const dx = Math.abs(drag.currentX - drag.anchorX);
      if (dx < MIN_BRUSH_PX) return;
      const x1 = Math.min(drag.anchorX, drag.currentX);
      const x2 = Math.max(drag.anchorX, drag.currentX);
      const fromMs = msOfX(x1);
      const toMs = msOfX(x2);
      if (toMs > fromMs) {
        onBrushRange(new Date(fromMs).toISOString(), new Date(toMs).toISOString());
      }
    },
    [msOfX, onBrushRange],
  );

  useEffect(() => {
    if (!brushDrag) return;
    function handleWindowPointerUp(event: PointerEvent) {
      const active = brushDragRef.current;
      if (!active || active.pointerId !== normalizePointerId(event)) return;
      commitBrush(active);
    }
    function handleWindowPointerCancel(event: PointerEvent) {
      const active = brushDragRef.current;
      if (!active || active.pointerId !== normalizePointerId(event)) return;
      clearBrush();
    }
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerCancel);
    return () => {
      window.removeEventListener("pointerup", handleWindowPointerUp);
      window.removeEventListener("pointercancel", handleWindowPointerCancel);
    };
  }, [brushDrag, clearBrush, commitBrush]);

  function handlePlotPointerDown(event: ReactPointerEvent<SVGRectElement>) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    if (brushDragRef.current !== null) return;
    const pointerId = normalizePointerId(event);
    if (
      typeof event.pointerId === "number" &&
      typeof event.currentTarget.setPointerCapture === "function"
    ) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Ignore synthetic test events without an active browser pointer ID.
      }
    }
    const svgX = clientToSvgX(event.clientX, event.clientY);
    const next: BrushDragState = {
      pointerId,
      anchorX: svgX,
      currentX: svgX,
    };
    brushDragRef.current = next;
    setBrushDrag(next);
    setHoverMs(msOfX(svgX));
  }

  function handlePlotPointerMove(event: ReactPointerEvent<SVGRectElement>) {
    const svgX = clientToSvgX(event.clientX, event.clientY);
    const active = brushDragRef.current;
    if (active) {
      if (active.pointerId !== normalizePointerId(event)) return;
      const next: BrushDragState = {
        pointerId: active.pointerId,
        anchorX: active.anchorX,
        currentX: svgX,
      };
      brushDragRef.current = next;
      setBrushDrag(next);
    }
    setHoverMs(msOfX(svgX));
  }

  function handlePlotPointerUp(event: ReactPointerEvent<SVGRectElement>) {
    const active = brushDragRef.current;
    if (!active || active.pointerId !== normalizePointerId(event)) return;
    if (
      typeof event.pointerId === "number" &&
      typeof event.currentTarget.releasePointerCapture === "function"
    ) {
      try {
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore synthetic test events without active capture.
      }
    }
    const svgX = clientToSvgX(event.clientX, event.clientY);
    commitBrush({ anchorX: active.anchorX, currentX: svgX });
  }

  function handlePlotPointerCancel(event: ReactPointerEvent<SVGRectElement>) {
    const active = brushDragRef.current;
    if (!active || active.pointerId !== normalizePointerId(event)) return;
    clearBrush();
  }

  function handlePlotLostPointerCapture(
    event: ReactPointerEvent<SVGRectElement>,
  ) {
    const active = brushDragRef.current;
    if (!active || active.pointerId !== normalizePointerId(event)) return;
    clearBrush();
  }

  const hoverSnapshot = useMemo(() => {
    if (hoverMs === null) return null;
    // Snap to closest point timestamp across visible series for crisp tooltip readout
    const candidateMs: number[] = [];
    for (const s of visibleSeries) {
      for (const pt of s.parsedPoints) {
        candidateMs.push(pt.ms);
      }
    }
    if (lagOverlayActive) {
      for (const lp of parsedLagPoints) {
        candidateMs.push(lp.ms);
      }
    }
    let snappedMs = hoverMs;
    if (candidateMs.length > 0) {
      let bestDist = Infinity;
      for (const tMs of candidateMs) {
        const dist = Math.abs(tMs - hoverMs);
        if (dist < bestDist) {
          bestDist = dist;
          snappedMs = tMs;
        }
      }
    }
    const toleranceMs = Math.max(spanMs * 0.08, 60_000);
    const rows = visibleSeries.map((s) => {
      let closest: (typeof s.parsedPoints)[number] | null = null;
      let bestDist = Infinity;
      for (const pt of s.parsedPoints) {
        const d = Math.abs(pt.ms - snappedMs);
        if (d < bestDist && d <= toleranceMs) {
          bestDist = d;
          closest = pt;
        }
      }
      return {
        tableKey: s.tableKey,
        color: s.color,
        value: closest ? closest.value : null,
        counterReset: closest?.counterReset ?? false,
      };
    });

    let lagMs: number | null = null;
    if (lagOverlayActive) {
      let bestDist = Infinity;
      for (const lp of parsedLagPoints) {
        const d = Math.abs(lp.ms - snappedMs);
        if (d < bestDist && d <= toleranceMs) {
          bestDist = d;
          lagMs = lp.maxLagMs;
        }
      }
    }

    return {
      ms: snappedMs,
      x: xOfMs(snappedMs),
      rows,
      lagMs,
    };
  }, [hoverMs, visibleSeries, lagOverlayActive, parsedLagPoints, spanMs, xOfMs]);

  return (
    <figure
      data-testid="db-diag-workload-chart"
      className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
    >
      <figcaption className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-foreground">
              {t("title")}
            </h4>
            {isCustomZoom && onResetZoom ? (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                data-testid="workload-chart-reset-zoom"
                onClick={onResetZoom}
              >
                <RotateCcw className="mr-1 size-3" aria-hidden />
                {tFilters("resetZoom")}
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">{t("dragHint")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasLagData ? (
            <button
              type="button"
              data-testid="workload-lag-toggle"
              aria-pressed={lagOverlayActive}
              onClick={() => setShowLagOverlay((prev) => !prev)}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs transition-colors",
                lagOverlayActive
                  ? "border-amber-500/45 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                  : "border-border bg-background text-muted-foreground hover:bg-muted/50",
              )}
            >
              <span
                className="inline-block w-3 border-t-2 border-dashed"
                style={{ borderColor: LAG_LINE_COLOR }}
                aria-hidden
              />
              <span>{t("toggleLag")}</span>
            </button>
          ) : null}
        </div>
      </figcaption>

      {/* Interactive Table Legend */}
      {coloredSeries.length > 0 ? (
        <div
          data-testid="workload-chart-legend"
          className="flex flex-wrap items-center gap-1.5"
        >
          {effectiveSoloKey ? (
            <button
              type="button"
              data-testid="workload-legend-show-all"
              onClick={() => setSoloTableKey(null)}
              className="inline-flex cursor-pointer items-center rounded-md border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              {t("soloReset", { count: coloredSeries.length })}
            </button>
          ) : null}
          {coloredSeries.map((s) => {
            const isSolo = effectiveSoloKey === s.tableKey;
            const isDimmed = effectiveSoloKey !== null && !isSolo;
            const hasSurge = s.surgeRatio !== null && s.surgeRatio >= 2;
            return (
              <button
                key={s.tableKey}
                type="button"
                data-testid={`workload-legend-item-${s.tableKey}`}
                aria-pressed={isSolo || effectiveSoloKey === null}
                onClick={() =>
                  setSoloTableKey((prev) =>
                    prev === s.tableKey ? null : s.tableKey,
                  )
                }
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs transition-opacity",
                  isSolo
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : isDimmed
                      ? "border-border/60 bg-muted/35 text-muted-foreground opacity-50 hover:opacity-80"
                      : "border-border bg-background text-foreground hover:bg-muted/50",
                )}
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: s.color }}
                  aria-hidden
                />
                <span className="font-mono text-[11px]">{s.tableKey}</span>
                {hasSurge ? (
                  <span className="rounded bg-destructive/15 px-1 font-mono text-[10px] font-semibold text-destructive">
                    {s.surgeRatio!.toFixed(1)}×
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {!hasChartData ? (
        <div
          data-testid="workload-chart-empty"
          className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 py-10 text-center"
        >
          <p className="text-sm font-medium text-foreground">
            {t("emptyTitle")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("emptyDescription")}
          </p>
        </div>
      ) : (
        <div
          className="relative space-y-2"
          onPointerLeave={() => {
            if (!brushDragRef.current) {
              setHoverMs(null);
            }
          }}
        >
          {/* Hover Tooltip Strip */}
          <div className="min-h-8">
            {hoverSnapshot ? (
              <div
                role="status"
                data-testid="workload-chart-tooltip"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-xs"
              >
                <span className="font-mono font-medium text-foreground">
                  {formatDateTimeSafe(
                    new Date(hoverSnapshot.ms).toISOString(),
                    locale,
                  )}
                </span>
                {hoverSnapshot.rows.map((row) => (
                  <span
                    key={row.tableKey}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: row.color }}
                      aria-hidden
                    />
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {row.tableKey}:
                    </span>
                    <span className="font-mono font-semibold text-foreground">
                      {row.value !== null
                        ? formatWorkloadMetricExact(row.value, metric)
                        : "—"}
                    </span>
                    {row.counterReset ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-600 dark:text-amber-300">
                        <AlertTriangle className="size-2.5" aria-hidden />
                        {t("counterResetDot")}
                      </span>
                    ) : null}
                  </span>
                ))}
                {lagOverlayActive && hoverSnapshot.lagMs !== null ? (
                  <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                    <span
                      className="inline-block w-2.5 border-t-2 border-dashed"
                      style={{ borderColor: LAG_LINE_COLOR }}
                      aria-hidden
                    />
                    <span>{t("lagSeriesLabel")}:</span>
                    <span className="font-mono font-semibold">
                      {formatMs(hoverSnapshot.lagMs)}
                    </span>
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          <svg
            ref={svgRef}
            role="img"
            aria-label={t("ariaLabel")}
            viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-[250px] w-full select-none overflow-visible"
            data-testid="workload-chart-svg"
          >
            {/* Horizontal grid lines & Primary Left Y-axis ticks */}
            {yTicks.map((tick, idx) => {
              const yPos = yOfValue(tick);
              return (
                <g key={`y-tick-${idx}`}>
                  <line
                    x1={PAD_LEFT}
                    y1={yPos}
                    x2={PAD_LEFT + PLOT_WIDTH}
                    y2={yPos}
                    className={idx === 0 ? "stroke-border" : "stroke-border/60"}
                    strokeWidth={1}
                    strokeDasharray={idx === 0 ? undefined : "3 3"}
                  />
                  <text
                    data-testid="workload-y-tick-label"
                    x={PAD_LEFT - 8}
                    y={yPos + 3}
                    textAnchor="end"
                    className="fill-muted-foreground font-mono text-[10px]"
                  >
                    {formatWorkloadMetricAxis(tick, metric)}
                  </text>
                </g>
              );
            })}

            {/* Secondary Right Y-axis ticks for Replication Lag */}
            {lagOverlayActive
              ? lagTicks.map((tick, idx) => {
                  const yPos = yOfLag(tick);
                  return (
                    <text
                      key={`lag-y-tick-${idx}`}
                      x={PAD_LEFT + PLOT_WIDTH + 8}
                      y={yPos + 3}
                      textAnchor="start"
                      className="fill-amber-700 font-mono text-[10px] dark:fill-amber-300"
                    >
                      {formatMs(tick)}
                    </text>
                  );
                })
              : null}

            {/* Timeline Event Marker Vertical Lines */}
            {parsedMarkers.map((marker) => {
              const mx = xOfMs(marker.ms);
              const color = markerColor(marker.kind);
              const isSelected = activeMarkerId === marker.id;
              return (
                <g key={`marker-line-${marker.id}`}>
                  <line
                    x1={mx}
                    y1={PAD_TOP}
                    x2={mx}
                    y2={PAD_TOP + PLOT_HEIGHT}
                    stroke={color}
                    strokeWidth={isSelected ? 2 : 1.25}
                    strokeDasharray="4 3"
                    strokeOpacity={isSelected ? 0.95 : 0.65}
                  />
                </g>
              );
            })}

            {/* Multi-Table Curves */}
            {visibleSeries.map((s) => {
              const pts = s.parsedPoints;
              const polyPoints = pts
                .map(
                  (pt) =>
                    `${xOfMs(pt.ms).toFixed(1)},${yOfValue(pt.value).toFixed(1)}`,
                )
                .join(" ");
              return (
                <g
                  key={s.tableKey}
                  data-testid={`workload-series-${s.tableKey}`}
                >
                  {pts.length >= 2 ? (
                    <polyline
                      points={polyPoints}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}
                  {pts.map((pt, idx) => (
                    <circle
                      key={`${s.tableKey}-pt-${idx}`}
                      cx={xOfMs(pt.ms)}
                      cy={yOfValue(pt.value)}
                      r={pt.counterReset ? 4 : 2.8}
                      fill={pt.counterReset ? "#f59e0b" : s.color}
                      className="stroke-card"
                      strokeWidth={1.4}
                    />
                  ))}
                </g>
              );
            })}

            {/* Replication Lag Secondary Dashed Curve */}
            {lagOverlayActive ? (
              <g data-testid="workload-lag-overlay-line">
                {parsedLagPoints.length >= 2 ? (
                  <polyline
                    points={parsedLagPoints
                      .map(
                        (lp) =>
                          `${xOfMs(lp.ms).toFixed(1)},${yOfLag(lp.maxLagMs!).toFixed(1)}`,
                      )
                      .join(" ")}
                    fill="none"
                    stroke={LAG_LINE_COLOR}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}
                {parsedLagPoints.map((lp, idx) => (
                  <circle
                    key={`lag-pt-${idx}`}
                    cx={xOfMs(lp.ms)}
                    cy={yOfLag(lp.maxLagMs!)}
                    r={2.5}
                    fill={LAG_LINE_COLOR}
                    className="stroke-card"
                    strokeWidth={1.2}
                  />
                ))}
              </g>
            ) : null}

            {/* Active Hover Crosshair */}
            {hoverSnapshot ? (
              <line
                data-testid="workload-chart-crosshair"
                x1={hoverSnapshot.x}
                y1={PAD_TOP}
                x2={hoverSnapshot.x}
                y2={PAD_TOP + PLOT_HEIGHT}
                className="stroke-primary/55"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            ) : null}

            {/* Drag-Brush Selection Highlight */}
            {brushDrag && Math.abs(brushDrag.currentX - brushDrag.anchorX) >= 2 ? (
              <rect
                data-testid="workload-chart-brush-rect"
                x={Math.min(brushDrag.anchorX, brushDrag.currentX)}
                y={PAD_TOP}
                width={Math.abs(brushDrag.currentX - brushDrag.anchorX)}
                height={PLOT_HEIGHT}
                className="fill-primary/20 stroke-primary/60"
                strokeWidth={1}
              />
            ) : null}

            {/* X-axis tick labels */}
            {xTicks.map((tick, idx) => (
              <text
                key={`x-tick-${idx}`}
                x={tick.x}
                y={VIEWBOX_HEIGHT - 10}
                textAnchor={
                  idx === 0
                    ? "start"
                    : idx === xTicks.length - 1
                      ? "end"
                      : "middle"
                }
                className="fill-muted-foreground font-mono text-[10px]"
              >
                {tick.label}
              </text>
            ))}

            {/* Interactive Plot Overlay for Hover & Drag-Brush */}
            <rect
              data-testid="workload-chart-plot-area"
              x={PAD_LEFT}
              y={PAD_TOP}
              width={PLOT_WIDTH}
              height={PLOT_HEIGHT}
              fill="transparent"
              className="cursor-crosshair"
              onPointerDown={handlePlotPointerDown}
              onPointerMove={handlePlotPointerMove}
              onPointerUp={handlePlotPointerUp}
              onPointerCancel={handlePlotPointerCancel}
              onLostPointerCapture={handlePlotLostPointerCapture}
            />

            {/* Interactive Marker Dots along top rail (above plot rect so clickable) */}
            {parsedMarkers.map((marker) => {
              const mx = xOfMs(marker.ms);
              const color = markerColor(marker.kind);
              const isSelected = activeMarkerId === marker.id;
              return (
                <circle
                  key={`marker-cap-${marker.id}`}
                  data-testid={`workload-marker-dot-${marker.id}`}
                  cx={mx}
                  cy={PAD_TOP - 8}
                  r={isSelected ? 6 : 5}
                  fill={color}
                  className="cursor-pointer stroke-card"
                  strokeWidth={1.5}
                  role="button"
                  tabIndex={0}
                  aria-label={`${t(`markerKinds.${marker.kind}`)}: ${marker.title}`}
                  onMouseEnter={() => setHoveredMarkerId(marker.id)}
                  onMouseLeave={() =>
                    setHoveredMarkerId((prev) =>
                      prev === marker.id ? null : prev,
                    )
                  }
                  onClick={() =>
                    setPinnedMarkerId((prev) =>
                      prev === marker.id ? null : marker.id,
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setPinnedMarkerId((prev) =>
                        prev === marker.id ? null : marker.id,
                      );
                    }
                  }}
                />
              );
            })}
          </svg>
        </div>
      )}

      {/* Interactive Event Markers Rail & Detail Popover (rendered even when numeric samples are absent) */}
      {parsedMarkers.length > 0 ? (
        <div
          data-testid="workload-markers-bar"
          className="space-y-2 border-t border-border/70 pt-2.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              {t("timelineMarkersLabel", { count: parsedMarkers.length })}
            </span>
            {parsedMarkers.map((marker) => {
              const isSelected = activeMarkerId === marker.id;
              const color = markerColor(marker.kind);
              return (
                <button
                  key={marker.id}
                  type="button"
                  data-testid={`workload-marker-chip-${marker.id}`}
                  aria-expanded={isSelected}
                  onMouseEnter={() => setHoveredMarkerId(marker.id)}
                  onMouseLeave={() =>
                    setHoveredMarkerId((prev) =>
                      prev === marker.id ? null : prev,
                    )
                  }
                  onClick={() =>
                    setPinnedMarkerId((prev) =>
                      prev === marker.id ? null : marker.id,
                    )
                  }
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors",
                    isSelected
                      ? "border-primary/50 bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                  )}
                >
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                    aria-hidden
                  />
                  <MarkerKindIcon kind={marker.kind} className="size-3 shrink-0" />
                  <span className="font-medium">
                    {t(`markerKinds.${marker.kind}`)}
                  </span>
                  <span className="max-w-[140px] truncate font-mono">
                    {marker.title}
                  </span>
                </button>
              );
            })}
          </div>

          {activeMarker ? (
            <div
              role="region"
              data-testid="workload-marker-popover"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="gap-1 text-[11px]">
                  <MarkerKindIcon kind={activeMarker.kind} className="size-3" />
                  {t(`markerKinds.${activeMarker.kind}`)}
                </Badge>
                <span className="font-medium text-foreground">
                  {activeMarker.title}
                </span>
                {activeMarker.status ? (
                  <Badge variant="secondary" className="text-[10px]">
                    {activeMarker.status}
                  </Badge>
                ) : null}
                {activeMarker.severity ? (
                  <Badge variant="outline" className="text-[10px] uppercase">
                    {activeMarker.severity}
                  </Badge>
                ) : null}
                <span className="font-mono text-[11px] text-muted-foreground">
                  {formatDateTimeSafe(activeMarker.occurredAt, locale)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {(() => {
                  const safeHref = normalizeSafeInternalHref(activeMarker.href);
                  if (!safeHref) return null;
                  return (
                    <Link
                      href={safeHref}
                      data-testid="workload-marker-link"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      {t("openEvent")}
                      <ExternalLink className="size-3" aria-hidden />
                    </Link>
                  );
                })()}
                <button
                  type="button"
                  aria-label={t("closeMarker")}
                  onClick={() => {
                    setPinnedMarkerId(null);
                    setHoveredMarkerId(null);
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </figure>
  );
}
