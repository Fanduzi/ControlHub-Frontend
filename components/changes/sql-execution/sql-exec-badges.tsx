"use client";

import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type {
  SQLExecExternalAudit,
  SQLExecMode,
  SQLExecStatus,
  SQLExecStepStatus,
} from "@/types/sql-execution";

const MODE_STYLE: Record<SQLExecMode, string> = {
  dml_single_tx:
    "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  dml_batched:
    "border-indigo-500/40 bg-indigo-500/10 text-indigo-800 dark:text-indigo-300",
  mysql_instant:
    "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  mysql_inplace:
    "border-teal-500/40 bg-teal-500/10 text-teal-800 dark:text-teal-300",
  mysql_ghost:
    "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  tidb_native_ddl:
    "border-violet-500/40 bg-violet-500/10 text-violet-800 dark:text-violet-300",
  pg_safe_ddl:
    "border-blue-500/40 bg-blue-500/10 text-blue-800 dark:text-blue-300",
  pg_repack:
    "border-cyan-500/45 bg-cyan-500/12 text-cyan-800 dark:text-cyan-300",
  throttled_archive:
    "border-purple-500/45 bg-purple-500/12 text-purple-800 dark:text-purple-300",
  ghost_orphan_cleanup:
    "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-300",
};

const STATUS_STYLE: Record<SQLExecStatus, string> = {
  queued: "border-border bg-muted text-muted-foreground",
  running:
    "border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300",
  paused:
    "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  awaiting_cutover:
    "border-orange-500/55 bg-orange-500/15 text-orange-800 dark:text-orange-200",
  succeeded:
    "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  failed:
    "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
  cancelled: "border-border bg-muted/60 text-muted-foreground line-through",
  unknown:
    "border-rose-600/60 bg-rose-600/15 text-rose-800 dark:text-rose-200 font-semibold",
  rolled_back:
    "border-orange-500/45 bg-orange-500/12 text-orange-800 dark:text-orange-300",
};

const STEP_STYLE: Record<SQLExecStepStatus, string> = {
  pending: "border-border bg-muted text-muted-foreground",
  running:
    "border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300",
  succeeded:
    "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  failed:
    "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
  cancelled: "border-border bg-muted/60 text-muted-foreground",
  unknown:
    "border-rose-600/60 bg-rose-600/15 text-rose-800 dark:text-rose-200",
  skipped: "border-border bg-muted/40 text-muted-foreground",
};

export function SqlExecModeBadge({
  mode,
  className,
}: {
  mode: SQLExecMode;
  className?: string;
}) {
  const t = useTranslations("sqlExecution.modes");
  return (
    <Badge
      variant="outline"
      data-testid="sql-exec-mode-badge"
      className={cn("font-mono text-[11px]", MODE_STYLE[mode], className)}
    >
      {t(mode)}
    </Badge>
  );
}

export function SqlExecStatusBadge({
  status,
  className,
}: {
  status: SQLExecStatus;
  className?: string;
}) {
  const t = useTranslations("sqlExecution.statuses");
  return (
    <Badge
      variant="outline"
      data-testid="sql-exec-status-badge"
      data-exec-status={status}
      className={cn("font-mono text-[11px]", STATUS_STYLE[status], className)}
    >
      {t(status)}
    </Badge>
  );
}

export function SqlExecStepStatusBadge({
  status,
  className,
}: {
  status: SQLExecStepStatus;
  className?: string;
}) {
  const t = useTranslations("sqlExecution.stepStatuses");
  return (
    <Badge
      variant="outline"
      className={cn("font-mono text-[10px]", STEP_STYLE[status], className)}
    >
      {t(status)}
    </Badge>
  );
}

export function SqlExecAuditVerdictBadge({
  audit,
  className,
}: {
  audit: SQLExecExternalAudit;
  className?: string;
}) {
  const t = useTranslations("sqlExecution.audit");
  if (audit.status === "audited" && audit.verdict) {
    const tone =
      audit.verdict === "pass"
        ? "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
        : audit.verdict === "review"
          ? "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300"
          : "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300";
    const key =
      audit.verdict === "pass"
        ? "verdictPass"
        : audit.verdict === "review"
          ? "verdictReview"
          : "verdictReject";
    return (
      <Badge
        variant="outline"
        data-testid="sql-exec-audit-verdict-badge"
        className={cn("font-mono text-[11px]", tone, className)}
      >
        {t(key)}
      </Badge>
    );
  }
  const statusKey =
    audit.status === "denied"
      ? "statusDenied"
      : audit.status === "unreachable"
        ? "statusUnreachable"
        : audit.status === "audited"
          ? "statusAudited"
          : "statusNotConfigured";
  return (
    <Badge
      variant="outline"
      data-testid="sql-exec-audit-verdict-badge"
      className={cn("font-mono text-[11px]", className)}
    >
      {t(statusKey)}
    </Badge>
  );
}
