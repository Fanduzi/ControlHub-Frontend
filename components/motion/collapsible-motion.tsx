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
 * Smoothly expands/collapses inline content using CSS Grid row fractions
 * (`0fr` <-> `1fr`) with compositor-friendly opacity fade and `inert` when
 * closed so hidden controls leave tab order cleanly.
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
        "grid transition-[grid-template-rows,opacity] duration-[var(--motion-enter-standard)] ease-[var(--ease-out-fluid)]",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        !open && "duration-[var(--motion-exit-standard)] ease-[var(--ease-in-exit)]",
        className,
      )}
    >
      <div className={cn("min-h-0 overflow-hidden", innerClassName)}>
        {children}
      </div>
    </div>
  );
}
