"use client";

import { useTranslations } from "use-intl";

import type { ChangeCalendarItem } from "@/components/ops/change-calendar-grid";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type {
  ChangeExecutionKind,
  ChangeRequest,
  ChangeRequestStatus,
  ChangeRiskLevel,
  ChangeType,
  GovernanceWindow,
  GovernanceWindowKind,
} from "@/types/change";

const STATUS_STYLE: Record<ChangeRequestStatus, string> = {
  draft: "border-border bg-muted text-muted-foreground",
  pending_approval:
    "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  approved:
    "border-indigo-500/45 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300",
  executing:
    "border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300",
  completed:
    "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  failed: "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
  rolled_back:
    "border-orange-500/45 bg-orange-500/12 text-orange-800 dark:text-orange-300",
  rejected: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  cancelled: "border-border bg-muted/60 text-muted-foreground line-through",
};

const RISK_STYLE: Record<ChangeRiskLevel, string> = {
  low: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  medium: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  high: "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  critical:
    "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

export function ChangeStatusBadge({
  status,
  className,
}: {
  status: ChangeRequestStatus;
  className?: string;
}) {
  const t = useTranslations("changes.statuses");
  return (
    <Badge
      variant="outline"
      className={cn("font-mono text-[11px]", STATUS_STYLE[status], className)}
    >
      {t(status)}
    </Badge>
  );
}

export function ChangeRiskBadge({
  riskLevel,
  className,
}: {
  riskLevel: ChangeRiskLevel;
  className?: string;
}) {
  const t = useTranslations("changes.riskLevels");
  return (
    <Badge
      variant="outline"
      className={cn("font-mono text-[11px]", RISK_STYLE[riskLevel], className)}
    >
      {t(riskLevel)}
    </Badge>
  );
}

export function ChangeTypeBadge({
  changeType,
  className,
}: {
  changeType: ChangeType;
  className?: string;
}) {
  const t = useTranslations("changes.types");
  return (
    <Badge variant="secondary" className={cn("text-[11px]", className)}>
      {t(changeType)}
    </Badge>
  );
}

export function ChangeExecutionKindBadge({
  executionKind,
  className,
}: {
  executionKind?: ChangeExecutionKind;
  className?: string;
}) {
  const t = useTranslations("changes.executionKinds");
  if (executionKind !== "managed_sql") return null;
  return (
    <Badge
      variant="outline"
      data-testid="change-execution-kind-badge"
      className={cn(
        "border-primary/45 bg-primary/10 font-mono text-[11px] text-primary",
        className,
      )}
    >
      {t("managed_sql")}
    </Badge>
  );
}

export function GovernanceWindowKindBadge({
  windowKind,
  className,
}: {
  windowKind: GovernanceWindowKind;
  className?: string;
}) {
  const t = useTranslations("changes.windows.kinds");
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[11px]",
        windowKind === "change_freeze"
          ? "border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-300"
          : "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
        className,
      )}
    >
      {t(windowKind)}
    </Badge>
  );
}

export type GovernanceWindowLifecycleState =
  | "active"
  | "scheduled"
  | "ended"
  | "cancelled";

export function getGovernanceWindowState(
  window: GovernanceWindow,
  nowMs = Date.now(),
): GovernanceWindowLifecycleState {
  if (window.cancelledAt) return "cancelled";
  const startMs = Date.parse(window.startsAt);
  const endMs = Date.parse(window.endsAt);
  if (Number.isFinite(startMs) && nowMs < startMs) return "scheduled";
  if (Number.isFinite(endMs) && nowMs >= endMs) return "ended";
  return "active";
}

export function isGovernanceWindowActive(
  window: GovernanceWindow,
  nowMs = Date.now(),
): boolean {
  return getGovernanceWindowState(window, nowMs) === "active";
}

/** Converts an ISO timestamp to `YYYY-MM-DDTHH:mm` in UTC for form inputs. */
export function isoToUtcDateTimeInput(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toISOString().slice(0, 16);
}

/** Parses a `YYYY-MM-DDTHH:mm` UTC input back to RFC 3339 (`...Z`). */
export function utcDateTimeInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const candidate = trimmed.endsWith("Z")
    ? trimmed
    : trimmed.length === 16
      ? `${trimmed}:00Z`
      : `${trimmed}Z`;
  const ms = Date.parse(candidate);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function mapChangesAndWindowsToCalendarItems(
  changes: readonly ChangeRequest[],
  windows: readonly GovernanceWindow[],
): ChangeCalendarItem[] {
  const items: ChangeCalendarItem[] = [];

  for (const win of windows) {
    if (win.cancelledAt) continue;
    items.push({
      id: `window-${win.id}`,
      kind: win.windowKind,
      title: win.name,
      startsAt: win.startsAt,
      endsAt: win.endsAt,
      environmentName: win.environmentName ?? undefined,
      ownerName: win.teamName ?? undefined,
      summary: win.reason || undefined,
    });
  }

  for (const change of changes) {
    if (change.status === "cancelled" || change.status === "rejected") {
      continue;
    }
    const startIso =
      change.plannedStartAt ?? change.startedAt ?? change.createdAt;
    const startMs = Date.parse(startIso);
    const fallbackEndIso = Number.isFinite(startMs)
      ? new Date(startMs + 2 * 60 * 60 * 1000).toISOString()
      : startIso;
    const endIso =
      change.plannedEndAt ?? change.completedAt ?? fallbackEndIso;

    items.push({
      id: `change-${change.id}`,
      kind: "change_request",
      title: `${change.changeKey} · ${change.title}`,
      startsAt: startIso,
      endsAt: endIso,
      status: change.status === "executing" ? "in_progress" : change.status,
      environmentName: change.environmentName ?? undefined,
      ownerName: change.owningTeamName ?? undefined,
      summary: change.description || undefined,
    });
  }

  return items;
}
