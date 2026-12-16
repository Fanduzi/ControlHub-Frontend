"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

type SlidingSegmentedControlProps = {
  activeKey: string;
  children: ReactNode;
  className?: string;
  indicatorClassName?: string;
  role?: string;
  "aria-label"?: string;
  "data-testid"?: string;
};

type IndicatorRect = {
  left: number;
  width: number;
  height: number;
  top: number;
};

type IndicatorState = {
  rect: IndicatorRect | null;
  animate: boolean;
};

const useIsoLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Wraps segmented/tab controls and slides a single indicator pill continuously
 * to the child marked with `data-segment-key={activeKey}`. Skips transition on
 * initial paint to avoid first-frame sliding.
 */
export function SlidingSegmentedControl({
  activeKey,
  children,
  className,
  indicatorClassName,
  role,
  "aria-label": ariaLabel,
  "data-testid": dataTestId,
}: SlidingSegmentedControlProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<IndicatorState>({
    rect: null,
    animate: false,
  });

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const escaped =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(activeKey)
        : activeKey.replace(/"/g, '\\"');
    const target = container.querySelector<HTMLElement>(
      `[data-segment-key="${escaped}"]`,
    );

    if (!target) {
      setIndicator((prev) => (prev.rect ? { rect: null, animate: false } : prev));
      return;
    }

    const next: IndicatorRect = {
      left: target.offsetLeft,
      top: target.offsetTop,
      width: target.offsetWidth,
      height: target.offsetHeight,
    };

    if (next.width <= 0 || next.height <= 0) {
      return;
    }

    setIndicator((prev) => {
      if (
        prev.rect &&
        prev.rect.left === next.left &&
        prev.rect.top === next.top &&
        prev.rect.width === next.width &&
        prev.rect.height === next.height
      ) {
        return prev;
      }
      return {
        rect: next,
        animate: prev.rect !== null,
      };
    });
  }, [activeKey]);

  useIsoLayoutEffect(() => {
    measure();
  }, [measure, children]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            measure();
          })
        : null;

    const observeBorderBox = (el: HTMLElement) => {
      if (!resizeObserver) return;
      try {
        resizeObserver.observe(el, { box: "border-box" });
      } catch {
        resizeObserver.observe(el);
      }
    };

    const syncObservedSegments = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      observeBorderBox(container);
      const segments = container.querySelectorAll<HTMLElement>(
        "[data-segment-key]",
      );
      for (const segment of segments) {
        observeBorderBox(segment);
      }
    };

    syncObservedSegments();

    const mutationObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            syncObservedSegments();
            measure();
          })
        : null;
    mutationObserver?.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [measure, children]);

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      data-testid={dataTestId}
      data-slot="sliding-segmented-control"
      className={cn(
        "relative inline-flex items-center rounded-lg border border-border bg-muted/60 p-0.5 dark:bg-muted/30",
        className,
      )}
    >
      {indicator.rect && (
        <span
          aria-hidden="true"
          data-slot="sliding-segmented-indicator"
          style={{
            translate: `${indicator.rect.left}px ${indicator.rect.top}px`,
            width: `${indicator.rect.width}px`,
            height: `${indicator.rect.height}px`,
          }}
          className={cn(
            "pointer-events-none absolute top-0 left-0 rounded-md bg-card shadow-xs ring-1 ring-border/80 dark:bg-accent dark:ring-foreground/15",
            indicator.animate &&
              "transition-[translate] duration-[var(--motion-enter-fast)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
            indicatorClassName,
          )}
        />
      )}
      {children}
    </div>
  );
}
