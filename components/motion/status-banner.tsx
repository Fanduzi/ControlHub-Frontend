"use client";

import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";

import { cn } from "@/lib/utils";

type StatusBannerVariant = "success" | "warning" | "error" | "info";

type StatusBannerProps = {
  variant: StatusBannerVariant;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
  "data-testid"?: string;
};

const variantStyles: Record<StatusBannerVariant, string> = {
  success:
    "border-[var(--status-success-border)] bg-[var(--status-success-subtle)] text-[var(--status-success)]",
  warning:
    "border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] text-[var(--status-warning)]",
  error:
    "border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] text-[var(--status-danger)]",
  info: "border-border bg-muted/50 text-foreground",
};

const variantIcons: Record<StatusBannerVariant, typeof CheckCircle2> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  info: Info,
};

/**
 * Semantic inline status/error banner decoupled from user's accent color, with
 * crisp restrained arrival and appropriate live-region semantics.
 */
export function StatusBanner({
  variant,
  children,
  action,
  className,
  "data-testid": dataTestId,
}: StatusBannerProps) {
  const Icon = variantIcons[variant];
  const isAlert = variant === "error" || variant === "warning";

  return (
    <div
      data-slot="status-banner"
      data-variant={variant}
      data-testid={dataTestId}
      role={isAlert ? "alert" : "status"}
      className={cn(
        "ch-arrival flex items-start justify-between gap-2.5 rounded-lg border px-3 py-2 text-xs leading-5",
        variantStyles[variant],
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <div className="min-w-0 text-foreground">{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
