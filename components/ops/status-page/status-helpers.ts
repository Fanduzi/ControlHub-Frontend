import type {
  StatusOverviewSLOSummary,
  StatusPageOperationalStatus,
  StatusUpdateImpactLevel,
  StatusUpdatePhase,
} from "@/types/status-page";

export function hasHtmlAngleBrackets(value: string): boolean {
  return value.includes("<") || value.includes(">");
}

export function operationalStatusBannerClass(
  status: StatusPageOperationalStatus,
): string {
  switch (status) {
    case "operational":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100";
    case "maintenance":
      return "border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-100";
    case "degraded":
      return "border-amber-500/45 bg-amber-500/10 text-amber-950 dark:text-amber-100";
    case "partial_outage":
      return "border-orange-500/45 bg-orange-500/10 text-orange-950 dark:text-orange-100";
    case "major_outage":
      return "border-destructive/50 bg-destructive/12 text-destructive";
  }
}

export function operationalStatusBadgeClass(
  status: StatusPageOperationalStatus,
): string {
  switch (status) {
    case "operational":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "maintenance":
      return "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300";
    case "degraded":
      return "border-amber-500/45 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "partial_outage":
      return "border-orange-500/45 bg-orange-500/12 text-orange-800 dark:text-orange-300";
    case "major_outage":
      return "border-destructive/50 bg-destructive/12 text-destructive";
  }
}

export function operationalStatusDotClass(
  status: StatusPageOperationalStatus,
): string {
  switch (status) {
    case "operational":
      return "bg-emerald-500";
    case "maintenance":
      return "bg-sky-500";
    case "degraded":
      return "bg-amber-500";
    case "partial_outage":
      return "bg-orange-500";
    case "major_outage":
      return "bg-destructive";
  }
}

export function statusPhaseBadgeClass(phase: StatusUpdatePhase): string {
  switch (phase) {
    case "investigating":
      return "border-destructive/45 bg-destructive/10 text-destructive";
    case "identified":
      return "border-amber-500/45 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "monitoring":
      return "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300";
    case "resolved":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
}

export function impactLevelBadgeClass(impact: StatusUpdateImpactLevel): string {
  switch (impact) {
    case "critical":
      return "border-destructive/50 bg-destructive/15 text-destructive font-semibold";
    case "major":
      return "border-orange-500/45 bg-orange-500/12 text-orange-800 dark:text-orange-300";
    case "minor":
      return "border-amber-500/45 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "none":
      return "border-border bg-muted/60 text-muted-foreground";
  }
}

export function sloBarFillClass(
  budgetStatus: StatusOverviewSLOSummary["budgetStatus"],
): string {
  switch (budgetStatus) {
    case "healthy":
      return "bg-emerald-500";
    case "warning":
      return "bg-amber-500";
    case "critical":
    case "exhausted":
      return "bg-destructive";
    case "insufficient_data":
      return "bg-muted-foreground/30";
  }
}

export function formatSloPercent(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}%`;
}
