"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Bot, Sparkles } from "lucide-react";
import { useTranslations } from "use-intl";

import {
  byoaStatusDotClass,
  useByoaCopilotStatus,
} from "@/components/byoa/byoa-copilot-provider";
import type { AiFloatingPosition } from "@/lib/ai-assistant-prefs";
import { usePathname } from "@/lib/router";
import { cn } from "@/lib/utils";

const DRAG_THRESHOLD_PX = 5;
const MARGIN_PX = 16;
const DEFAULT_RIGHT_PX = 16;
const DEFAULT_BOTTOM_PX = 24;
const FOOTER_ZONE_HEIGHT_PX = 96;
const FOOTER_ZONE_WIDTH_PX = 240;
const MIN_LIFT_BOTTOM_PX = 88;
const MAX_LIFT_BOTTOM_PX = 144;
const FOOTER_CLEARANCE_PX = 14;
const DEFAULT_TRIGGER_SIZE_PX = 48;
const DOT_CAPSULE_WIDTH_PX = 72;
const DOT_CAPSULE_HEIGHT_PX = 44;
const INTERACTIVE_PAD_PX = 6;
const INTERACTIVE_GAP_PX = 10;
const PROBE_STEP_PX = 12;
const MAX_PROBE_STEPS = 12;
const THROTTLE_MS = 64;
const INTERACTIVE_ELEMENT_SELECTOR =
  'button, select, input, a, [role="combobox"]';
const PAGINATION_SELECTOR = '[data-pagination-controls="true"]';
const MUTATION_ATTRIBUTE_FILTER = [
  "class",
  "style",
  "hidden",
  "aria-hidden",
  "data-state",
  "data-pagination-controls",
];

type TriggerAvoidance = {
  readonly bottomPx: number;
  readonly avoidingFooter: boolean;
};

const DEFAULT_AVOIDANCE: TriggerAvoidance = {
  bottomPx: DEFAULT_BOTTOM_PX,
  avoidingFooter: false,
};

function getTriggerDimensions(
  mascotStyle: string,
  triggerEl?: HTMLButtonElement | null,
): { readonly width: number; readonly height: number } {
  const width =
    triggerEl && triggerEl.offsetWidth > 0
      ? triggerEl.offsetWidth
      : mascotStyle === "dot-capsule"
        ? DOT_CAPSULE_WIDTH_PX
        : DEFAULT_TRIGGER_SIZE_PX;
  const height =
    triggerEl && triggerEl.offsetHeight > 0
      ? triggerEl.offsetHeight
      : mascotStyle === "dot-capsule"
        ? DOT_CAPSULE_HEIGHT_PX
        : DEFAULT_TRIGGER_SIZE_PX;
  return { width, height };
}

function getLayoutViewportWidth(fallbackVw: number): number {
  if (typeof document !== "undefined") {
    const clientWidth = document.documentElement?.clientWidth ?? 0;
    if (clientWidth > 0) return clientWidth;
  }
  return fallbackVw;
}

function getLayoutViewportHeight(fallbackVh: number): number {
  if (typeof document !== "undefined") {
    const clientHeight = document.documentElement?.clientHeight ?? 0;
    if (clientHeight > 0) return clientHeight;
  }
  return fallbackVh;
}

function getTriggerColumnBounds(
  vw: number,
  mascotStyle: string,
  triggerEl?: HTMLButtonElement | null,
): {
  readonly colLeft: number;
  readonly colRight: number;
  readonly triggerHeight: number;
} {
  const layoutVw = getLayoutViewportWidth(vw);
  const { width, height } = getTriggerDimensions(mascotStyle, triggerEl);
  let colLeft = layoutVw - DEFAULT_RIGHT_PX - width - INTERACTIVE_PAD_PX;
  let colRight = layoutVw - DEFAULT_RIGHT_PX + INTERACTIVE_PAD_PX;
  let triggerHeight = height;
  if (triggerEl) {
    const triggerRect = triggerEl.getBoundingClientRect();
    if (triggerRect.width > 0) {
      colLeft = Math.min(colLeft, triggerRect.left - INTERACTIVE_PAD_PX);
      colRight = Math.max(colRight, triggerRect.right + INTERACTIVE_PAD_PX);
    }
    if (triggerRect.height > 0) {
      triggerHeight = Math.max(triggerHeight, triggerRect.height);
    }
  }
  return {
    colLeft,
    colRight,
    triggerHeight,
  };
}

function isHiddenForAvoidance(el: HTMLElement): boolean {
  if (el.dataset.testid === "byoa-floating-trigger") return true;
  if (
    el.hasAttribute("hidden") ||
    el.closest("[hidden], [aria-hidden='true']")
  ) {
    return true;
  }
  if (
    typeof window !== "undefined" &&
    typeof window.getComputedStyle === "function"
  ) {
    const style = window.getComputedStyle(el);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.opacity === "0"
    ) {
      return true;
    }
  }
  return false;
}

function isKnownOffColumn(
  el: Element,
  colLeft: number,
  colRight: number,
  vh: number,
): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  return (
    rect.right <= colLeft ||
    rect.left >= colRight ||
    rect.bottom <= 0 ||
    rect.top >= vh
  );
}

function sampleAxis(start: number, end: number): number[] {
  if (end <= start) return [start];
  const steps = Math.max(3, Math.ceil((end - start) / PROBE_STEP_PX));
  const points: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    points.push(start + ((end - start) * i) / steps);
  }
  return points;
}

function avoidObstaclesViaElementsFromPoint(
  mainEl: HTMLElement,
  vw: number,
  vh: number,
  colLeft: number,
  colRight: number,
  triggerHeight: number,
  initialBottom: number,
  maxBottom: number,
  triggerEl?: HTMLButtonElement | null,
): number {
  let candidateBottom = initialBottom;
  const boxLeft = Math.max(0, Math.min(vw - 1, colLeft + 1));
  const boxRight = Math.max(boxLeft, Math.min(vw - 1, colRight - 1));
  const xs = sampleAxis(boxLeft, boxRight);

  for (let step = 0; step < MAX_PROBE_STEPS; step += 1) {
    const triggerBottomY = vh - candidateBottom;
    const triggerTopY = triggerBottomY - triggerHeight;
    const boxTop = Math.max(0, Math.min(vh - 1, triggerTopY - INTERACTIVE_PAD_PX));
    const boxBottom = Math.max(
      boxTop,
      Math.min(vh - 1, triggerBottomY + INTERACTIVE_PAD_PX),
    );
    const ys = sampleAxis(boxTop, boxBottom);
    const seenControls = new Set<HTMLElement>();
    let nextBottom = candidateBottom;

    for (const y of ys) {
      for (const x of xs) {
        const hitStack = document.elementsFromPoint(x, y);
        for (const el of hitStack) {
          if (triggerEl && (el === triggerEl || triggerEl.contains(el))) {
            continue;
          }
          const control = el.closest<HTMLElement>(INTERACTIVE_ELEMENT_SELECTOR);
          if (
            !control ||
            control === triggerEl ||
            seenControls.has(control) ||
            !mainEl.contains(control)
          ) {
            continue;
          }
          seenControls.add(control);
          if (isHiddenForAvoidance(control)) continue;
          const rect = control.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          if (rect.width <= 1 && rect.height <= 1) continue;
          if (rect.right <= colLeft || rect.left >= colRight) continue;
          if (
            rect.bottom > triggerTopY - INTERACTIVE_PAD_PX &&
            rect.top < triggerBottomY + INTERACTIVE_PAD_PX
          ) {
            const clearedBottom = Math.ceil(vh - rect.top + INTERACTIVE_GAP_PX);
            if (clearedBottom > nextBottom) {
              nextBottom = clearedBottom;
            }
          }
        }
      }
    }

    if (nextBottom === candidateBottom) break;
    candidateBottom = Math.min(maxBottom, nextBottom);
    if (candidateBottom >= maxBottom) break;
  }

  return candidateBottom;
}

function avoidObstaclesViaMainFallback(
  mainEl: HTMLElement,
  vh: number,
  colLeft: number,
  colRight: number,
  triggerHeight: number,
  initialBottom: number,
  maxBottom: number,
): number {
  let candidateBottom = initialBottom;
  const interactiveNodes = mainEl.querySelectorAll<HTMLElement>(
    INTERACTIVE_ELEMENT_SELECTOR,
  );
  const columnObstacles: DOMRect[] = [];
  for (const el of interactiveNodes) {
    if (
      el.dataset.testid === "byoa-floating-trigger" ||
      el.hasAttribute("hidden") ||
      el.getAttribute("aria-hidden") === "true"
    ) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (rect.width <= 1 && rect.height <= 1) continue;
    if (rect.bottom <= 0 || rect.top >= vh) continue;
    if (rect.right <= colLeft || rect.left >= colRight) continue;
    if (isHiddenForAvoidance(el)) continue;
    columnObstacles.push(rect);
  }

  if (columnObstacles.length > 0) {
    for (let pass = 0; pass <= columnObstacles.length; pass += 1) {
      const triggerBottomY = vh - candidateBottom;
      const triggerTopY = triggerBottomY - triggerHeight;
      let nextBottom = candidateBottom;
      for (const rect of columnObstacles) {
        if (
          rect.bottom > triggerTopY - INTERACTIVE_PAD_PX &&
          rect.top < triggerBottomY + INTERACTIVE_PAD_PX
        ) {
          const clearedBottom = Math.ceil(vh - rect.top + INTERACTIVE_GAP_PX);
          if (clearedBottom > nextBottom) {
            nextBottom = clearedBottom;
          }
        }
      }
      if (nextBottom === candidateBottom) break;
      candidateBottom = Math.min(maxBottom, nextBottom);
      if (candidateBottom >= maxBottom) break;
    }
  }

  return candidateBottom;
}

function computeTriggerAvoidance(
  vw: number,
  vh: number,
  mascotStyle: string,
  triggerEl?: HTMLButtonElement | null,
): TriggerAvoidance {
  const layoutVw = getLayoutViewportWidth(vw);
  const layoutVh = getLayoutViewportHeight(vh);
  if (typeof document === "undefined" || layoutVw <= 0 || layoutVh <= 0) {
    return DEFAULT_AVOIDANCE;
  }

  const paginationNodes =
    document.querySelectorAll<HTMLElement>(PAGINATION_SELECTOR);
  let liftedBottom: number | null = null;
  for (const el of paginationNodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (
      rect.bottom >= layoutVh - FOOTER_ZONE_HEIGHT_PX &&
      rect.right >= layoutVw - FOOTER_ZONE_WIDTH_PX &&
      rect.top <= layoutVh
    ) {
      const candidate = Math.max(
        MIN_LIFT_BOTTOM_PX,
        Math.min(
          MAX_LIFT_BOTTOM_PX,
          Math.ceil(layoutVh - rect.top + FOOTER_CLEARANCE_PX),
        ),
      );
      liftedBottom =
        liftedBottom === null ? candidate : Math.max(liftedBottom, candidate);
    }
  }

  const avoidingFooter = liftedBottom !== null;
  let candidateBottom = liftedBottom ?? DEFAULT_BOTTOM_PX;
  const maxBottom = Math.max(DEFAULT_BOTTOM_PX, layoutVh - 148);
  const mainEl = document.querySelector<HTMLElement>("main");

  if (mainEl) {
    const { colLeft, colRight, triggerHeight } = getTriggerColumnBounds(
      layoutVw,
      mascotStyle,
      triggerEl,
    );
    candidateBottom =
      typeof document.elementsFromPoint === "function"
        ? avoidObstaclesViaElementsFromPoint(
            mainEl,
            layoutVw,
            layoutVh,
            colLeft,
            colRight,
            triggerHeight,
            candidateBottom,
            maxBottom,
            triggerEl,
          )
        : avoidObstaclesViaMainFallback(
            mainEl,
            layoutVh,
            colLeft,
            colRight,
            triggerHeight,
            candidateBottom,
            maxBottom,
          );
  }

  return {
    bottomPx: Math.max(DEFAULT_BOTTOM_PX, Math.min(maxBottom, candidateBottom)),
    avoidingFooter,
  };
}

function isMutationRecordRelevant(
  record: MutationRecord,
  triggerEl: HTMLButtonElement | null,
  colLeft: number,
  colRight: number,
  vh: number,
  isCurrentlyLifted: boolean,
): boolean {
  if (
    triggerEl &&
    (record.target === triggerEl || triggerEl.contains(record.target))
  ) {
    return false;
  }

  if (record.type === "attributes") {
    const target = record.target;
    if (!(target instanceof Element)) return false;
    if (
      record.attributeName === "data-pagination-controls" ||
      target.matches(PAGINATION_SELECTOR) ||
      target.closest(PAGINATION_SELECTOR) !== null
    ) {
      return true;
    }
    if (
      target.childElementCount === 0 &&
      !target.matches(INTERACTIVE_ELEMENT_SELECTOR)
    ) {
      return false;
    }
    if (isKnownOffColumn(target, colLeft, colRight, vh)) {
      return false;
    }
    if (
      !isCurrentlyLifted &&
      (target.hasAttribute("hidden") ||
        target.getAttribute("aria-hidden") === "true")
    ) {
      return false;
    }
    return true;
  }

  if (record.type === "childList") {
    const target = record.target;
    if (
      target instanceof Element &&
      (target.matches(PAGINATION_SELECTOR) ||
        target.closest(PAGINATION_SELECTOR) !== null)
    ) {
      return true;
    }
    const targetOffColumn =
      target instanceof Element &&
      isKnownOffColumn(target, colLeft, colRight, vh);

    for (const node of record.removedNodes) {
      if (!(node instanceof Element) || node === triggerEl) continue;
      if (node.matches(PAGINATION_SELECTOR)) return true;
      if (targetOffColumn) continue;
      if (
        node.matches(INTERACTIVE_ELEMENT_SELECTOR) ||
        node.childElementCount > 0
      ) {
        return true;
      }
    }

    for (const node of record.addedNodes) {
      if (!(node instanceof Element) || node === triggerEl) continue;
      if (node.matches(PAGINATION_SELECTOR)) return true;
      const nodeRect = node.getBoundingClientRect();
      const hasLayout = nodeRect.width > 0 && nodeRect.height > 0;
      if (
        hasLayout &&
        (nodeRect.right <= colLeft ||
          nodeRect.left >= colRight ||
          nodeRect.bottom <= 0 ||
          nodeRect.top >= vh)
      ) {
        continue;
      }
      if (targetOffColumn && !hasLayout) {
        continue;
      }
      if (
        node.matches(INTERACTIVE_ELEMENT_SELECTOR) ||
        node.childElementCount > 0
      ) {
        return true;
      }
    }
  }

  return false;
}

function clampPosition(
  x: number,
  y: number,
  vw = typeof window !== "undefined"
    ? getLayoutViewportWidth(window.innerWidth || 1280)
    : 1280,
  vh = typeof window !== "undefined"
    ? getLayoutViewportHeight(window.innerHeight || 800)
    : 800,
): AiFloatingPosition {
  const maxX = Math.max(MARGIN_PX, vw - 72);
  const maxY = Math.max(72, vh - 72);
  return {
    x: Math.max(MARGIN_PX, Math.min(maxX, Math.round(x))),
    y: Math.max(72, Math.min(maxY, Math.round(y))),
  };
}

export function ByoaFloatingTrigger() {
  const t = useTranslations("aiAssistant");
  const pathname = usePathname();
  const {
    open,
    toggleOpen,
    connectionStatus,
    turnStatus,
    hasPendingApprovals,
    mascotStyle,
    floatingPosition,
    setFloatingPosition,
  } = useByoaCopilotStatus();

  const [viewport, setViewport] = useState(() => ({
    vw:
      typeof window !== "undefined"
        ? getLayoutViewportWidth(window.innerWidth || 1280)
        : 1280,
    vh:
      typeof window !== "undefined"
        ? getLayoutViewportHeight(window.innerHeight || 800)
        : 800,
  }));
  const [avoidance, setAvoidance] = useState<TriggerAvoidance>(DEFAULT_AVOIDANCE);
  const avoidanceRef = useRef<TriggerAvoidance>(DEFAULT_AVOIDANCE);
  avoidanceRef.current = avoidance;
  const [dragPos, setDragPos] = useState<AiFloatingPosition | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const didDragRef = useRef(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
    lastPos: AiFloatingPosition | null;
  } | null>(null);

  const isHidden = mascotStyle === "topbar-only" || open;
  const isDragging = dragPos !== null;

  useEffect(() => {
    if (typeof window === "undefined" || isHidden) return;

    if (floatingPosition !== null || isDragging) {
      if (floatingPosition !== null) {
        setAvoidance((prev) =>
          prev.bottomPx === DEFAULT_AVOIDANCE.bottomPx && !prev.avoidingFooter
            ? prev
            : DEFAULT_AVOIDANCE,
        );
      }
      let resizeRafId: number | null = null;
      const scheduleViewportSync = () => {
        if (resizeRafId !== null) return;
        resizeRafId = window.requestAnimationFrame(() => {
          resizeRafId = null;
          const vw = getLayoutViewportWidth(window.innerWidth || 1280);
          const vh = getLayoutViewportHeight(window.innerHeight || 800);
          setViewport((prev) =>
            prev.vw === vw && prev.vh === vh ? prev : { vw, vh },
          );
        });
      };
      window.addEventListener("resize", scheduleViewportSync);
      return () => {
        window.removeEventListener("resize", scheduleViewportSync);
        if (resizeRafId !== null) {
          window.cancelAnimationFrame(resizeRafId);
        }
      };
    }

    let rafId: number | null = null;
    let throttleTimerId: number | null = null;
    let lastMeasureAt = 0;

    const runMeasure = () => {
      rafId = null;
      lastMeasureAt = performance.now();
      const vw = getLayoutViewportWidth(window.innerWidth || 1280);
      const vh = getLayoutViewportHeight(window.innerHeight || 800);
      setViewport((prev) =>
        prev.vw === vw && prev.vh === vh ? prev : { vw, vh },
      );
      const next = computeTriggerAvoidance(
        vw,
        vh,
        mascotStyle,
        buttonRef.current,
      );
      setAvoidance((prev) =>
        prev.bottomPx === next.bottomPx &&
        prev.avoidingFooter === next.avoidingFooter
          ? prev
          : next,
      );
    };

    const scheduleMeasure = (throttled = false) => {
      if (rafId !== null) return;
      if (throttled && lastMeasureAt > 0) {
        const elapsed = performance.now() - lastMeasureAt;
        if (elapsed < THROTTLE_MS) {
          if (throttleTimerId === null) {
            throttleTimerId = window.setTimeout(() => {
              throttleTimerId = null;
              scheduleMeasure(false);
            }, THROTTLE_MS - elapsed);
          }
          return;
        }
      }
      if (throttleTimerId !== null) {
        window.clearTimeout(throttleTimerId);
        throttleTimerId = null;
      }
      rafId = window.requestAnimationFrame(runMeasure);
    };

    // Single coalesced frame measurement on mount, route change, or mascot switch.
    scheduleMeasure(false);

    const handleResize = () => scheduleMeasure(false);
    const handleScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Element) {
        const vw = getLayoutViewportWidth(window.innerWidth || 1280);
        const vh = getLayoutViewportHeight(window.innerHeight || 800);
        const { colLeft, colRight } = getTriggerColumnBounds(
          vw,
          mascotStyle,
          buttonRef.current,
        );
        if (isKnownOffColumn(target, colLeft, colRight, vh)) {
          return;
        }
      }
      scheduleMeasure(true);
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll, {
      passive: true,
      capture: true,
    });

    const mainEl = document.querySelector<HTMLElement>("main");
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && mainEl) {
      resizeObserver = new ResizeObserver(() => {
        scheduleMeasure(true);
      });
      resizeObserver.observe(mainEl);
      const firstChild = mainEl.firstElementChild;
      if (
        firstChild instanceof HTMLElement &&
        firstChild !== buttonRef.current
      ) {
        resizeObserver.observe(firstChild);
      }
    }

    let observer: MutationObserver | null = null;
    const observeTarget = mainEl ?? document.body;
    if (typeof MutationObserver !== "undefined" && observeTarget) {
      observer = new MutationObserver((records) => {
        const vw = getLayoutViewportWidth(window.innerWidth || 1280);
        const vh = getLayoutViewportHeight(window.innerHeight || 800);
        const { colLeft, colRight } = getTriggerColumnBounds(
          vw,
          mascotStyle,
          buttonRef.current,
        );
        const current = avoidanceRef.current;
        const isCurrentlyLifted =
          current.bottomPx > DEFAULT_BOTTOM_PX || current.avoidingFooter;
        for (const record of records) {
          if (
            isMutationRecordRelevant(
              record,
              buttonRef.current,
              colLeft,
              colRight,
              vh,
              isCurrentlyLifted,
            )
          ) {
            scheduleMeasure(true);
            return;
          }
        }
      });
      observer.observe(observeTarget, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: MUTATION_ATTRIBUTE_FILTER,
      });
    }

    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll, true);
      resizeObserver?.disconnect();
      observer?.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (throttleTimerId !== null) {
        window.clearTimeout(throttleTimerId);
      }
    };
  }, [floatingPosition, isDragging, isHidden, mascotStyle, pathname]);

  if (isHidden) return null;

  const isStreaming = turnStatus === "starting" || turnStatus === "streaming";
  const dotStatus = hasPendingApprovals
    ? "approval"
    : isStreaming
      ? "streaming"
      : connectionStatus === "connected"
        ? "connected"
        : "idle";
  const clampedSavedPos = floatingPosition
    ? clampPosition(floatingPosition.x, floatingPosition.y, viewport.vw, viewport.vh)
    : null;
  const activePos = dragPos ?? clampedSavedPos;

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    didDragRef.current = false;
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
      lastPos: null,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore in JSDOM.
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      drag.moved = true;
      didDragRef.current = true;
    }
    if (drag.moved) {
      const next = clampPosition(
        drag.originX + dx,
        drag.originY + dy,
        getLayoutViewportWidth(window.innerWidth || viewport.vw),
        getLayoutViewportHeight(window.innerHeight || viewport.vh),
      );
      drag.lastPos = next;
      setDragPos(next);
    }
  }

  function handlePointerUp(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore in JSDOM.
    }
    if (drag.moved) {
      didDragRef.current = true;
      if (drag.lastPos) {
        setFloatingPosition(drag.lastPos);
      }
      setDragPos(null);
      return;
    }
    setDragPos(null);
  }

  function handlePointerCancel(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) {
      didDragRef.current = true;
    }
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore in JSDOM.
    }
    setDragPos(null);
  }

  function handleClick() {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    toggleOpen();
  }

  const avoidingFooter = activePos === null && avoidance.avoidingFooter;
  const posStyle = activePos
    ? { left: `${activePos.x}px`, top: `${activePos.y}px` }
    : {
        right: `${DEFAULT_RIGHT_PX}px`,
        bottom: `${avoidance.bottomPx}px`,
      };

  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="byoa-floating-trigger"
      data-mascot-style={mascotStyle}
      data-avoiding-footer={avoidingFooter ? "true" : undefined}
      aria-label={t("floatingTriggerAriaLabel")}
      title={t("floatingTriggerTitle")}
      style={posStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onClick={handleClick}
      className={cn(
        "fixed z-40 flex cursor-grab items-center justify-center shadow-lg transition-[transform,bottom] duration-150 hover:scale-105 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        mascotStyle === "dot-capsule"
          ? "h-11 gap-2 rounded-full border border-primary/40 bg-card/95 px-3.5 text-primary backdrop-blur-sm"
          : "size-12 rounded-full border border-primary/35 bg-card/95 backdrop-blur-sm",
      )}
    >
      {mascotStyle === "shiba" ? (
        <img
          src="/avatars/ip-as-logo/shiba.webp"
          alt=""
          draggable={false}
          className="size-10 rounded-full object-cover"
        />
      ) : mascotStyle === "penguin" ? (
        <img
          src="/avatars/ip-as-logo/penguin.webp"
          alt=""
          draggable={false}
          className="size-10 rounded-full object-cover"
        />
      ) : mascotStyle === "dot-capsule" ? (
        <>
          <span className="flex items-center gap-1" aria-hidden="true">
            <span className="size-1.5 rounded-full bg-primary" />
            <span className="size-1.5 rounded-full bg-primary/70" />
            <span className="size-1.5 rounded-full bg-primary/40" />
          </span>
          <span className="text-xs font-semibold text-foreground">AI</span>
        </>
      ) : mascotStyle === "geo-dots" ? (
        <span
          className="grid size-7 grid-cols-2 gap-1 rounded-lg bg-violet-500/15 p-1.5"
          aria-hidden="true"
        >
          <span className="rounded-full bg-violet-500" />
          <span className="rounded-full bg-indigo-400" />
          <span className="rounded-full bg-indigo-400" />
          <span className="rounded-full bg-violet-600" />
        </span>
      ) : mascotStyle === "particle-ring" ? (
        <span
          className="flex size-9 items-center justify-center rounded-full border-2 border-dashed border-violet-500/80 bg-violet-500/10 text-violet-600 dark:text-violet-300"
          aria-hidden="true"
        >
          <Sparkles className="size-4" />
        </span>
      ) : (
        <span
          className="flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground"
          aria-hidden="true"
        >
          <Bot className="size-5" />
        </span>
      )}
      <span
        aria-hidden="true"
        className={cn(
          "absolute -top-0.5 -right-0.5 size-3 rounded-full ring-2 ring-background",
          byoaStatusDotClass(dotStatus),
        )}
      />
    </button>
  );
}
