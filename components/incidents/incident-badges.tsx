"use client";

import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import type {
  AlertSilenceSeverity,
  IncidentAlertStatus,
  IncidentSeverity,
  IncidentStatus,
} from "@/types/incident";

export type IncidentTransitionAction =
  | "acknowledge"
  | "mitigate"
  | "resolve"
  | "reopen";

export function IncidentSeverityBadge({
  severity,
}: {
  severity: IncidentSeverity;
}) {
  const styles: Record<IncidentSeverity, string> = {
    p1: "border-destructive/50 bg-destructive/15 text-destructive",
    p2: "border-orange-500/50 bg-orange-500/15 text-orange-700 dark:text-orange-300",
    p3: "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300",
    p4: "border-border bg-muted text-muted-foreground",
  };
  return (
    <span
      data-severity={severity}
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase ${styles[severity]}`}
    >
      {severity.toUpperCase()}
    </span>
  );
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const t = useTranslations("incidents.status");
  const styles: Record<IncidentStatus, string> = {
    triggered: "border-destructive/40 bg-destructive/10 text-destructive",
    acknowledged:
      "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    mitigated:
      "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    resolved:
      "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  };
  return (
    <span
      data-status={status}
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {t(status)}
    </span>
  );
}

export function AlertStatusBadge({ status }: { status: IncidentAlertStatus }) {
  const t = useTranslations("incidents.alertStatus");
  const variant =
    status === "firing"
      ? "destructive"
      : status === "suppressed"
        ? "secondary"
        : "outline";
  return <Badge variant={variant}>{t(status)}</Badge>;
}

export function AlertSeverityBadge({
  severity,
}: {
  severity: AlertSilenceSeverity;
}) {
  const t = useTranslations("incidents.alertSeverity");
  const styles: Record<AlertSilenceSeverity, string> = {
    critical: "border-destructive/40 bg-destructive/10 text-destructive",
    high: "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300",
    warning:
      "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    info: "border-border bg-muted text-muted-foreground",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${styles[severity]}`}
    >
      {t(severity)}
    </span>
  );
}

export function getAvailableTransitions(
  status: IncidentStatus,
): IncidentTransitionAction[] {
  switch (status) {
    case "triggered":
      return ["acknowledge", "mitigate", "resolve"];
    case "acknowledged":
      return ["mitigate", "resolve"];
    case "mitigated":
      return ["resolve"];
    case "resolved":
      return ["reopen"];
  }
}

export function isSafeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}
