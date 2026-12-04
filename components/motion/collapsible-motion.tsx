"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type CollapsibleMotionProps = {
  open: boolean;
  children: ReactNode;
  className?: string;
  innerClassName?: string;
};

/**
 * Expands/collapses inline content by committing the CSS Grid row once
 * (`0fr` <-> `1fr`) while animating only compositor-friendly opacity/translate
 * on the inner layer, and marks closed content `inert` so hidden controls
 * leave tab order cleanly.
 */
export function CollapsibleMotion({
  open,
  children,
  className,
  innerClassName,
}: CollapsibleMotionProps) {
  return (
    <div
      data-slot="collapsible-motion"
      data-open={open ? "true" : "false"}
      aria-hidden={!open || undefined}
      inert={!open ? true : undefined}
      className={cn(
        "grid",
        open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        className,
      )}
    >
      <div
        className={cn(
          "min-h-0 overflow-hidden transition-[opacity,translate] duration-[var(--motion-enter-fast)] ease-[var(--ease-out-fluid)] motion-reduce:transition-opacity",
          open
            ? "translate-y-0 opacity-100"
            : "opacity-0 motion-safe:-translate-y-1 duration-[var(--motion-exit-fast)] ease-[var(--ease-in-exit)]",
          innerClassName,
        )}
      >
        {children}
      </div>
    </div>
  );
}
