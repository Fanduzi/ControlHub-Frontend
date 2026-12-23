"use client";

import {
  Clock,
  Globe,
  History,
  Pause,
  Pencil,
  Play,
  Trash2,
  Zap,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import type { AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { ScheduledJob, ScheduledJobKind } from "@/types/schedules";
import {
  formatRunDurationMs,
  runStatusBadgeClass,
} from "./schedule-runs-sheet";

export function jobKindBadgeClass(kind: ScheduledJobKind): string {
  switch (kind) {
    case "active_health_probe":
      return "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300";
    case "tls_cert_scan":
      return "border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300";
    case "expiry_radar_sweep":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "runbook_dry_run":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "db_diagnostics_sweep":
      return "border-cyan-500/35 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300";
    case "db_health_digest":
      return "border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
  }
}

export type ScheduleTableRowProps = {
  job: ScheduledJob;
  locale: AppLocale;
  ownerName?: string;
  isBusy: boolean;
  canEditJob: boolean;
  onViewRuns: (job: ScheduledJob) => void;
  onTriggerNow: (job: ScheduledJob) => void;
  onToggleEnabled: (job: ScheduledJob) => void;
  onEdit: (job: ScheduledJob) => void;
  onDelete: (job: ScheduledJob) => void;
};

export function ScheduleTableRow({
  job,
  locale,
  ownerName,
  isBusy,
  canEditJob,
  onViewRuns,
  onTriggerNow,
  onToggleEnabled,
  onEdit,
  onDelete,
}: ScheduleTableRowProps) {
  const t = useTranslations("schedules");

  return (
    <TableRow data-testid={`schedule-row-${job.id}`}>
      <TableCell className="max-w-xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{job.name}</span>
            <Badge variant="outline" className={jobKindBadgeClass(job.jobKind)}>
              {t(`kinds.${job.jobKind}`)}
            </Badge>
          </div>
          {job.description ? (
            <p className="line-clamp-1 text-xs text-muted-foreground">
              {job.description}
            </p>
          ) : null}
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <div className="space-y-0.5">
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
            {job.cronExpr}
          </code>
          <p className="font-mono text-[11px] text-muted-foreground">
            {job.timezone}
          </p>
        </div>
      </TableCell>
      <TableCell>
        {job.isGlobal ? (
          <Badge
            variant="outline"
            className="inline-flex items-center gap-1 border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
          >
            <Globe className="size-3" aria-hidden />
            {t("scope.global")}
          </Badge>
        ) : (
          <div className="flex flex-wrap gap-1 text-xs">
            {job.environmentName ? (
              <Badge variant="outline">{job.environmentName}</Badge>
            ) : job.scopeEnvironmentId ? (
              <Badge variant="outline">
                {t("scope.envId", { id: job.scopeEnvironmentId })}
              </Badge>
            ) : null}
            {job.teamName ? (
              <Badge variant="secondary">{job.teamName}</Badge>
            ) : job.owningTeamId ? (
              <Badge variant="secondary">
                {t("scope.teamId", { id: job.owningTeamId })}
              </Badge>
            ) : null}
            {job.scopeOwnerId ? (
              <Badge variant="outline">
                {ownerName ?? t("scope.ownerId", { id: job.scopeOwnerId })}
              </Badge>
            ) : null}
          </div>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant={job.enabled ? "secondary" : "outline"}
            data-testid={`schedule-enabled-badge-${job.id}`}
          >
            {job.enabled ? t("statuses.enabled") : t("statuses.paused")}
          </Badge>
          {job.status === "running" ? (
            <Badge
              variant="outline"
              className="border-primary/40 bg-primary/10 text-primary"
            >
              {t("statuses.running")}
            </Badge>
          ) : null}
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
        {job.enabled ? formatDateTime(job.nextRunAt, locale) : "—"}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {job.lastRunStatus ? (
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5">
              <Badge
                variant="outline"
                className={runStatusBadgeClass(job.lastRunStatus)}
              >
                {t(`runStatuses.${job.lastRunStatus}`)}
              </Badge>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {formatRunDurationMs(job.lastRunDurationMs)}
              </span>
            </div>
            {job.lastRunAt ? (
              <p className="font-mono text-[11px] text-muted-foreground">
                {formatDateTime(job.lastRunAt, locale)}
              </p>
            ) : null}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Clock className="size-3" aria-hidden />
            {t("lastRunNever")}
          </span>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap text-right">
        <div className="inline-flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid={`schedule-runs-button-${job.id}`}
            onClick={() => onViewRuns(job)}
          >
            <History className="mr-1 size-3.5" aria-hidden />
            {t("actions.runs")}
          </Button>
          {canEditJob ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`schedule-trigger-button-${job.id}`}
                disabled={isBusy || !job.enabled || job.status === "running"}
                onClick={() => onTriggerNow(job)}
              >
                <Zap className="mr-1 size-3.5" aria-hidden />
                {t("actions.triggerNow")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={
                  job.enabled ? t("actions.pause") : t("actions.enable")
                }
                data-testid={`schedule-toggle-button-${job.id}`}
                disabled={isBusy}
                onClick={() => onToggleEnabled(job)}
              >
                {job.enabled ? (
                  <Pause className="size-3.5" aria-hidden />
                ) : (
                  <Play className="size-3.5" aria-hidden />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("actions.edit")}
                data-testid={`schedule-edit-button-${job.id}`}
                disabled={isBusy}
                onClick={() => onEdit(job)}
              >
                <Pencil className="size-3.5" aria-hidden />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("actions.delete")}
                data-testid={`schedule-delete-button-${job.id}`}
                disabled={isBusy}
                onClick={() => onDelete(job)}
              >
                <Trash2 className="size-3.5 text-destructive" aria-hidden />
              </Button>
            </>
          ) : null}
        </div>
      </TableCell>
    </TableRow>
  );
}
