"use client";

import { useState } from "react";

import { getAvatarSrc } from "@/lib/avatar-catalog";
import { cn } from "@/lib/utils";

export function deriveOperatorInitials(input: {
  displayName?: string | null;
  email?: string | null;
} | null | undefined): string {
  const displayName = input?.displayName?.trim();
  if (displayName) {
    const parts = displayName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${Array.from(parts[0]!)[0] ?? ""}${Array.from(parts[parts.length - 1]!)[0] ?? ""}`.toUpperCase();
    }
    return Array.from(displayName).slice(0, 2).join("").toUpperCase();
  }
  const email = input?.email?.trim();
  if (email) {
    const local = email.split("@")[0] ?? email;
    const cleaned = local.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "") || local;
    return Array.from(cleaned).slice(0, 2).join("").toUpperCase();
  }
  return "CH";
}

export type OperatorAvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<OperatorAvatarSize, string> = {
  xs: "size-5 text-[9px]",
  sm: "size-6 text-[11px]",
  md: "size-8 text-xs",
  lg: "size-10 text-sm",
  xl: "size-14 text-base",
};

export interface OperatorAvatarProps {
  avatarKey?: string | null;
  displayName?: string | null;
  email?: string | null;
  size?: OperatorAvatarSize;
  online?: boolean;
  className?: string;
  fallbackClassName?: string;
}

export function OperatorAvatar({
  avatarKey,
  displayName,
  email,
  size = "sm",
  online = false,
  className,
  fallbackClassName,
}: OperatorAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = getAvatarSrc(avatarKey);
  const showImage = Boolean(src && failedSrc !== src);
  const initials = deriveOperatorInitials({ displayName, email });

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full border border-border bg-primary/10 font-semibold text-foreground select-none",
        SIZE_CLASSES[size],
        className,
      )}
      data-avatar-key={avatarKey || ""}
    >
      {showImage && src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src)}
          className="size-full rounded-full object-cover"
        />
      ) : (
        <span
          className={cn(
            "flex size-full items-center justify-center rounded-full leading-none",
            fallbackClassName,
          )}
        >
          {initials}
        </span>
      )}
      {online ? (
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-emerald-500 ring-2 ring-background"
        />
      ) : null}
    </span>
  );
}
