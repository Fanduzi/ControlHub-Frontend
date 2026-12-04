"use client";

import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";

import { cn } from "@/lib/utils";

type IconMorphProps = {
  active: boolean;
  idleIcon: ReactNode;
  activeIcon: ReactNode;
  className?: string;
};

/**
 * Crossfades and micro-scales two icons in a locked grid cell so state flips
 * (Copy -> Check, Play -> Spinner) never shift surrounding controls.
 */
export function IconMorph({
  active,
  idleIcon,
  activeIcon,
  className,
}: IconMorphProps) {
  return (
    <span
      data-slot="icon-morph"
      data-active={active ? "true" : "false"}
      className={cn(
        "relative inline-grid size-4 shrink-0 place-items-center [&>*]:col-start-1 [&>*]:row-start-1",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex items-center justify-center transition-[opacity,scale] duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
          active ? "scale-75 opacity-0" : "scale-100 opacity-100",
        )}
      >
        {idleIcon}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex items-center justify-center transition-[opacity,scale] duration-[var(--motion-enter-fast)] ease-[var(--ease-spring-micro)]",
          active ? "scale-100 opacity-100" : "scale-75 opacity-0",
        )}
      >
        {activeIcon}
      </span>
    </span>
  );
}

type CopyMorphIconProps = {
  copied: boolean;
  className?: string;
  iconClassName?: string;
};

export function CopyMorphIcon({
  copied,
  className,
  iconClassName = "size-3.5",
}: CopyMorphIconProps) {
  return (
    <IconMorph
      active={copied}
      className={cn("size-3.5", className)}
      idleIcon={<Copy className={iconClassName} />}
      activeIcon={
        <Check
          className={cn(iconClassName, "text-[var(--status-success)]")}
        />
      }
    />
  );
}
