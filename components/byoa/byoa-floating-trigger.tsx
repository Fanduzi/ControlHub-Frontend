"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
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

function computeFooterAvoidanceBottomPx(vw: number, vh: number): number | null {
  if (typeof document === "undefined") return null;
  const nodes = document.querySelectorAll<HTMLElement>(
    '[data-pagination-controls="true"]',
  );
  let liftedBottom: number | null = null;
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (
      rect.bottom >= vh - FOOTER_ZONE_HEIGHT_PX &&
      rect.right >= vw - FOOTER_ZONE_WIDTH_PX &&
      rect.top <= vh
    ) {
      const candidate = Math.max(
        MIN_LIFT_BOTTOM_PX,
        Math.min(MAX_LIFT_BOTTOM_PX, Math.ceil(vh - rect.top + FOOTER_CLEARANCE_PX)),
      );
      liftedBottom =
        liftedBottom === null ? candidate : Math.max(liftedBottom, candidate);
    }
  }
  return liftedBottom;
}

function clampPosition(
  x: number,
  y: number,
  vw = typeof window !== "undefined" ? window.innerWidth || 1280 : 1280,
  vh = typeof window !== "undefined" ? window.innerHeight || 800 : 800,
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
    vw: typeof window !== "undefined" ? window.innerWidth || 1280 : 1280,
    vh: typeof window !== "undefined" ? window.innerHeight || 800 : 800,
  }));
  const [avoidFooterBottomPx, setAvoidFooterBottomPx] = useState<number | null>(
    null,
  );
  const [dragPos, setDragPos] = useState<AiFloatingPosition | null>(null);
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

  const measureFooterOverlap = useCallback(() => {
    if (typeof window === "undefined") return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    setAvoidFooterBottomPx(computeFooterAvoidanceBottomPx(vw, vh));
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || isHidden) return;
    const syncViewportAndFooter = () => {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      setViewport((prev) =>
        prev.vw === vw && prev.vh === vh ? prev : { vw, vh },
      );
      if (floatingPosition === null) {
        setAvoidFooterBottomPx(computeFooterAvoidanceBottomPx(vw, vh));
      }
    };
    syncViewportAndFooter();
    window.addEventListener("resize", syncViewportAndFooter);
    return () => window.removeEventListener("resize", syncViewportAndFooter);
  }, [floatingPosition, isHidden]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      isHidden ||
      floatingPosition !== null
    ) {
      setAvoidFooterBottomPx(null);
      return;
    }

    measureFooterOverlap();

    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measureFooterOverlap();
      });
    };

    window.addEventListener("scroll", scheduleMeasure, {
      passive: true,
      capture: true,
    });

    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined" && document.body) {
      observer = new MutationObserver(scheduleMeasure);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-pagination-controls", "class", "style", "hidden"],
      });
    }

    return () => {
      window.removeEventListener("scroll", scheduleMeasure, true);
      observer?.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [floatingPosition, isHidden, measureFooterOverlap, pathname, viewport.vh, viewport.vw]);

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
        window.innerWidth || viewport.vw,
        window.innerHeight || viewport.vh,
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

  const avoidingFooter = activePos === null && avoidFooterBottomPx !== null;
  const posStyle = activePos
    ? { left: `${activePos.x}px`, top: `${activePos.y}px` }
    : {
        right: `${DEFAULT_RIGHT_PX}px`,
        bottom: `${avoidFooterBottomPx ?? DEFAULT_BOTTOM_PX}px`,
      };

  return (
    <button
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
