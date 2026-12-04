"use client";

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

type StablePendingLabelProps = {
  pending: boolean;
  idle: ReactNode;
  pendingLabel: ReactNode;
  showSpinner?: boolean;
  className?: string;
};

/**
 * Renders idle and pending button labels in the same CSS Grid cell so the
 * button reserves max(idleWidth, pendingWidth) and never jumps horizontally
 * when transitioning into or out of a loading state.
 */
export function StablePendingLabel({
  pending,
  idle,
  pendingLabel,
  showSpinner = true,
  className,
}: StablePendingLabelProps) {
  return (
    <span
      data-slot="stable-pending-label"
      data-pending={pending ? "true" : "false"}
      className={cn(
        "inline-grid place-items-center [&>*]:col-start-1 [&>*]:row-start-1",
        className,
      )}
    >
      <span
        aria-hidden={pending || undefined}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
          pending ? "invisible opacity-0" : "visible opacity-100",
        )}
      >
        {idle}
      </span>
      <span
        aria-hidden={!pending || undefined}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
          pending ? "visible opacity-100" : "invisible opacity-0",
        )}
      >
        {showSpinner && (
          <Loader2
            aria-hidden="true"
            className="size-3.5 shrink-0 animate-spin"
          />
        )}
        <span>{pendingLabel}</span>
      </span>
    </span>
  );
}
