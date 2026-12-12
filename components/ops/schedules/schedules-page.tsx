"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Clock,
  Globe,
  History,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Zap,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  deleteScheduledJob,
  listScheduledJobs,
  triggerScheduledJob,
  updateScheduledJob,
} from "@/services/schedules";
import { listEnvironments, listOwners } from "@/services/settings";
import { listPublicTeams } from "@/services/teams";
import {
  SCHEDULED_JOB_KINDS,
  type ScheduledJob,
  type ScheduledJobKind,
} from "@/types/schedules";
import { ScheduleFormDialog } from "./schedule-form-dialog";
import {
  formatRunDurationMs,
  runStatusBadgeClass,
  ScheduleRunsSheet,
} from "./schedule-runs-sheet";

function jobKindBadgeClass(kind: ScheduledJobKind): string {
  switch (kind) {
    case "active_health_probe":
      return "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300";
    case "tls_cert_scan":
      return "border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300";
    case "expiry_radar_sweep":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "runbook_dry_run":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
}

export function SchedulesPage() {
  const t = useTranslations("schedules");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const session = useOperatorSession();
  const queryClient = useQueryClient();

  const role = session.identity?.role ?? null;
  const isAdmin = role === "admin";
  const canMutate = role !== null && role !== "viewer";

  const [kindFilter, setKindFilter] = useState<"" | ScheduledJobKind>("");
  const [enabledFilter, setEnabledFilter] = useState<"" | "true" | "false">("");
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [formOpen, setFormOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<ScheduledJob | null>(null);
  const [runsTarget, setRunsTarget] = useState<ScheduledJob | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledJob | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyJobId, setBusyJobId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const refsQuery = useQuery({
    queryKey: ["schedules-refs"],
    queryFn: async () => {
      const [environments, teamsRes, owners] = await Promise.all([
        listEnvironments().catch(() => []),
        listPublicTeams().catch(() => ({ items: [] })),
        listOwners().catch(() => []),
      ]);
      return { environments, teams: teamsRes.items, owners };
    },
  });

  const queryParams = useMemo(
    () => ({
      ...(kindFilter ? { jobKind: kindFilter } : {}),
      ...(enabledFilter ? { enabled: enabledFilter === "true" } : {}),
      page,
      pageSize,
    }),
    [kindFilter, enabledFilter, page],
  );

  const jobsQuery = useQuery({
    queryKey: ["scheduled-jobs", queryParams],
    queryFn: ({ signal }) => listScheduledJobs(queryParams, { signal }),
  });

  const jobs = useMemo(() => jobsQuery.data?.items ?? [], [jobsQuery.data?.items]);
  const pageInfo = jobsQuery.data?.pageInfo;

  const summary = useMemo(() => {
    let enabledCount = 0;
    let runningCount = 0;
    let failedCount = 0;
    for (const job of jobs) {
      if (job.enabled) enabledCount += 1;
      if (job.status === "running") runningCount += 1;
      if (
        job.lastRunStatus === "failed" ||
        job.lastRunStatus === "lease_expired"
      ) {
        failedCount += 1;
      }
    }
    return {
      total: pageInfo?.totalItems ?? jobs.length,
      enabledCount,
      runningCount,
      failedCount,
    };
  }, [jobs, pageInfo?.totalItems]);

  async function invalidateJobs() {
    await queryClient.invalidateQueries({ queryKey: ["scheduled-jobs"] });
  }

  async function handleToggleEnabled(job: ScheduledJob) {
    setBannerError(null);
    setFeedback(null);
    setBusyJobId(job.id);
    try {
      const updated = await updateScheduledJob(job.id, {
        version: job.version,
        enabled: !job.enabled,
      });
      setFeedback(
        updated.enabled
          ? t("feedback.enabled", { name: updated.name })
          : t("feedback.paused", { name: updated.name }),
      );
      await invalidateJobs();
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleTriggerNow(job: ScheduledJob) {
    setBannerError(null);
    setFeedback(null);
    setBusyJobId(job.id);
    try {
      await triggerScheduledJob(job.id);
      setFeedback(t("feedback.triggered", { name: job.name }));
      await Promise.all([
        invalidateJobs(),
        queryClient.invalidateQueries({
          queryKey: ["scheduled-job-runs", job.id],
        }),
      ]);
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setBannerError(null);
    setFeedback(null);
    try {
      await deleteScheduledJob(deleteTarget.id);
      setFeedback(t("feedback.deleted", { name: deleteTarget.name }));
      setDeleteTarget(null);
      await invalidateJobs();
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="schedules-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="schedules-refresh-button"
              disabled={jobsQuery.isFetching}
              onClick={() => void jobsQuery.refetch()}
            >
              <RefreshCw
                className={`mr-1.5 size-3.5 ${jobsQuery.isFetching ? "animate-spin" : ""}`}
                aria-hidden
              />
              {t("actions.refresh")}
            </Button>
            {canMutate ? (
              <Button
                type="button"
                size="sm"
                data-testid="schedules-create-button"
                onClick={() => {
                  setEditingJob(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("actions.create")}
              </Button>
            ) : null}
          </div>
        }
      />

      {role === "viewer" ? (
        <div
          data-testid="schedules-viewer-notice"
          className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground"
        >
          <Shield className="size-4 shrink-0" aria-hidden />
          <span>{t("viewerReadOnlyNotice")}</span>
        </div>
      ) : null}

      <div
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        data-testid="schedules-summary-strip"
      >
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">{t("summary.total")}</p>
          <p
            data-testid="schedules-kpi-total"
            className="mt-1 font-mono text-2xl font-semibold text-foreground tabular-nums"
          >
            {summary.total}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">{t("summary.enabled")}</p>
          <p
            data-testid="schedules-kpi-enabled"
            className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-300"
          >
            {summary.enabledCount}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">{t("summary.running")}</p>
          <p
            data-testid="schedules-kpi-running"
            className="mt-1 font-mono text-2xl font-semibold text-primary tabular-nums"
          >
            {summary.runningCount}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            {t("summary.lastFailed")}
          </p>
          <p
            data-testid="schedules-kpi-failed"
            className="mt-1 font-mono text-2xl font-semibold text-destructive tabular-nums"
          >
            {summary.failedCount}
          </p>
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="schedules-feedback"
          className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {feedback}
        </p>
      ) : null}

      {bannerError ? (
        <p
          role="alert"
          data-testid="schedules-error-banner"
          className="rounded-md border border-destructive/35 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
        >
          {bannerError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex items-center gap-2">
          <label
            htmlFor="schedules-filter-kind"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("filters.kindLabel")}
          </label>
          <select
            id="schedules-filter-kind"
            data-testid="schedules-filter-kind"
            value={kindFilter}
            onChange={(e) => {
              setKindFilter(e.target.value as "" | ScheduledJobKind);
              setPage(1);
            }}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            <option value="">{t("filters.allKinds")}</option>
            {SCHEDULED_JOB_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`kinds.${kind}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="schedules-filter-enabled"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("filters.statusLabel")}
          </label>
          <select
            id="schedules-filter-enabled"
            data-testid="schedules-filter-enabled"
            value={enabledFilter}
            onChange={(e) => {
              setEnabledFilter(e.target.value as "" | "true" | "false");
              setPage(1);
            }}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            <option value="">{t("filters.allStatuses")}</option>
            <option value="true">{t("statuses.enabled")}</option>
            <option value="false">{t("statuses.paused")}</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card">
        {jobsQuery.isPending ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : jobsQuery.isError ? (
          <div className="p-6">
            <p role="alert" className="text-sm text-destructive">
              {jobsQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, jobsQuery.error)
                : tErrors("unexpected")}
            </p>
          </div>
        ) : jobs.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={t("empty.title")}
              description={
                canMutate ? t("empty.description") : t("empty.viewerDescription")
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="schedules-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("columns.job")}</TableHead>
                  <TableHead>{t("columns.schedule")}</TableHead>
                  <TableHead>{t("columns.scope")}</TableHead>
                  <TableHead>{t("columns.state")}</TableHead>
                  <TableHead>{t("columns.nextRun")}</TableHead>
                  <TableHead>{t("columns.lastRun")}</TableHead>
                  <TableHead className="text-right">
                    {t("columns.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => {
                  const isBusy = busyJobId === job.id;
                  const canEditJob = canMutate && (!job.isGlobal || isAdmin);
                  return (
                    <TableRow
                      key={job.id}
                      data-testid={`schedule-row-${job.id}`}
                    >
                      <TableCell className="max-w-xs">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground">
                              {job.name}
                            </span>
                            <Badge
                              variant="outline"
                              className={jobKindBadgeClass(job.jobKind)}
                            >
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
                              <Badge variant="outline">
                                {job.environmentName}
                              </Badge>
                            ) : job.scopeEnvironmentId ? (
                              <Badge variant="outline">
                                {t("scope.envId", {
                                  id: job.scopeEnvironmentId,
                                })}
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
                                {t("scope.ownerId", { id: job.scopeOwnerId })}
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
                            {job.enabled
                              ? t("statuses.enabled")
                              : t("statuses.paused")}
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
                        {job.enabled
                          ? formatDateTime(job.nextRunAt, locale)
                          : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {job.lastRunStatus ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className={runStatusBadgeClass(
                                  job.lastRunStatus,
                                )}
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
                            onClick={() => setRunsTarget(job)}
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
                                disabled={
                                  isBusy ||
                                  !job.enabled ||
                                  job.status === "running"
                                }
                                onClick={() => void handleTriggerNow(job)}
                              >
                                <Zap className="mr-1 size-3.5" aria-hidden />
                                {t("actions.triggerNow")}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={
                                  job.enabled
                                    ? t("actions.pause")
                                    : t("actions.enable")
                                }
                                data-testid={`schedule-toggle-button-${job.id}`}
                                disabled={isBusy}
                                onClick={() => void handleToggleEnabled(job)}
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
                                onClick={() => {
                                  setEditingJob(job);
                                  setFormOpen(true);
                                }}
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
                                onClick={() => setDeleteTarget(job)}
                              >
                                <Trash2
                                  className="size-3.5 text-destructive"
                                  aria-hidden
                                />
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {pageInfo && pageInfo.totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span>
              {t("pagination.summary", {
                page: pageInfo.page,
                totalPages: pageInfo.totalPages,
                total: pageInfo.totalItems,
              })}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pageInfo.hasPreviousPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t("pagination.previous")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pageInfo.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("pagination.next")}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <ScheduleFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editingJob}
        isAdmin={isAdmin}
        environments={refsQuery.data?.environments ?? []}
        teams={refsQuery.data?.teams ?? []}
        owners={refsQuery.data?.owners ?? []}
        onSaved={(saved, isEdit) => {
          setBannerError(null);
          setFeedback(
            isEdit
              ? t("feedback.updated", { name: saved.name })
              : t("feedback.created", { name: saved.name }),
          );
          void invalidateJobs();
        }}
      />

      <ScheduleRunsSheet job={runsTarget} onClose={() => setRunsTarget(null)} />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent data-testid="schedule-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDialog.description", {
                name: deleteTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              data-testid="schedule-delete-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteConfirm();
              }}
            >
              {deleting
                ? t("deleteDialog.deleting")
                : t("deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
