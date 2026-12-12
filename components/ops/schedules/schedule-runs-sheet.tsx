"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime, formatLabel } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import { listScheduledJobRuns } from "@/services/schedules";
import type { ScheduledJob, ScheduledJobRunStatus } from "@/types/schedules";

export function formatRunDurationMs(durationMs: number | null): string {
  if (durationMs === null || durationMs === undefined) return "—";
  if (durationMs < 1000) return `${durationMs} ms`;
  return `${(durationMs / 1000).toFixed(durationMs < 10_000 ? 2 : 1)} s`;
}

export function runStatusBadgeClass(status: ScheduledJobRunStatus): string {
  switch (status) {
    case "succeeded":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "failed":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "lease_expired":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "running":
      return "border-primary/40 bg-primary/10 text-primary";
  }
}

function RunStatusIcon({ status }: { status: ScheduledJobRunStatus }) {
  switch (status) {
    case "succeeded":
      return <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />;
    case "failed":
      return <XCircle className="size-3.5 shrink-0" aria-hidden />;
    case "lease_expired":
      return <AlertTriangle className="size-3.5 shrink-0" aria-hidden />;
    case "running":
      return <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />;
  }
}

function formatFallbackSummaryKey(key: string): string {
  return formatLabel(key.replace(/([a-z0-9])([A-Z])/g, "$1 $2"));
}

export type ScheduleRunsSheetProps = {
  job: ScheduledJob | null;
  onClose: () => void;
};

export function ScheduleRunsSheet({ job, onClose }: ScheduleRunsSheetProps) {
  const t = useTranslations("schedules");
  const tActionKinds = useTranslations("runbooks.actionKinds");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [page, setPage] = useState(1);
  const pageSize = 20;

  const query = useQuery({
    queryKey: ["scheduled-job-runs", job?.id ?? null, page, pageSize],
    enabled: job !== null,
    queryFn: ({ signal }) =>
      listScheduledJobRuns(job!.id, { page, pageSize }, { signal }),
    retry: false,
  });

  const runs = query.data?.items ?? [];
  const pageInfo = query.data?.pageInfo;

  function localizeSummaryKey(key: string): string {
    const k = `runSummaryKeys.${key}`;
    return t.has(k) ? t(k) : formatFallbackSummaryKey(key);
  }

  function localizeSummaryValue(key: string, value: unknown): string {
    if (value === null || value === undefined) return "—";
    if (typeof value === "boolean") {
      return value ? t("booleanValues.yes") : t("booleanValues.no");
    }
    if (key === "actionKind" && typeof value === "string") {
      return tActionKinds.has(value) ? tActionKinds(value) : value;
    }
    if (typeof value === "number" || typeof value === "string") {
      return String(value);
    }
    return JSON.stringify(value);
  }

  function localizeErrorCode(code: string): string {
    const k = `runErrorCodes.${code}`;
    return t.has(k) ? t(k) : code;
  }

  return (
    <Sheet
      open={job !== null}
      onOpenChange={(open) => {
        if (!open) {
          setPage(1);
          onClose();
        }
      }}
    >
      <SheetContent
        data-testid="schedule-runs-sheet"
        className="flex flex-col gap-4 overflow-y-auto p-6"
      >
        <SheetHeader className="p-0 pr-8">
          <SheetTitle className="flex flex-wrap items-center gap-2">
            <span>{t("runs.title")}</span>
            {job ? (
              <Badge variant="outline" className="font-mono text-xs">
                {job.name}
              </Badge>
            ) : null}
          </SheetTitle>
          <SheetDescription>{t("runs.description")}</SheetDescription>
        </SheetHeader>

        <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
          {job ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary">{t(`kinds.${job.jobKind}`)}</Badge>
              <span className="font-mono">{job.cronExpr}</span>
              <span>·</span>
              <span className="font-mono">{job.timezone}</span>
            </div>
          ) : (
            <span />
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="schedule-runs-refresh"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw
              className={`mr-1.5 size-3.5 ${query.isFetching ? "animate-spin" : ""}`}
              aria-hidden
            />
            {t("actions.refresh")}
          </Button>
        </div>

        {query.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {query.error instanceof ApiError
              ? controlledErrorCopy(tErrors, query.error)
              : tErrors("unexpected")}
          </p>
        ) : runs.length === 0 ? (
          <EmptyState
            title={t("runs.emptyTitle")}
            description={t("runs.emptyDescription")}
          />
        ) : (
          <div className="space-y-3" data-testid="schedule-runs-list">
            {runs.map((run) => {
              const summaryEntries = run.summaryJson
                ? Object.entries(run.summaryJson)
                : [];
              return (
                <div
                  key={run.id}
                  data-testid={`schedule-run-row-${run.id}`}
                  className="space-y-2.5 rounded-lg border border-border bg-card p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className={`inline-flex items-center gap-1 ${runStatusBadgeClass(run.status)}`}
                      >
                        <RunStatusIcon status={run.status} />
                        {t(`runStatuses.${run.status}`)}
                      </Badge>
                      <Badge variant="secondary">
                        {t(`triggerSources.${run.triggerSource}`)}
                      </Badge>
                      <span className="font-mono text-xs text-muted-foreground">
                        #{run.id}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums">
                      <Clock className="size-3" aria-hidden />
                      {formatRunDurationMs(run.durationMs)}
                    </span>
                  </div>

                  <dl className="grid gap-2 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-muted-foreground">
                        {t("runs.fields.startedAt")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-foreground">
                        {formatDateTime(run.startedAt, locale)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("runs.fields.completedAt")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-foreground">
                        {run.completedAt
                          ? formatDateTime(run.completedAt, locale)
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("runs.fields.replica")}
                      </dt>
                      <dd className="mt-0.5 truncate font-mono text-foreground">
                        {run.replicaId || "—"}
                      </dd>
                    </div>
                  </dl>

                  {summaryEntries.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 border-t border-border/70 pt-2">
                      {summaryEntries.map(([key, val]) => (
                        <span
                          key={key}
                          className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2 py-0.5 text-[11px] text-foreground"
                        >
                          <span className="text-muted-foreground">
                            {localizeSummaryKey(key)}:
                          </span>
                          <span className="font-mono font-medium tabular-nums">
                            {localizeSummaryValue(key, val)}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {run.errorSummary || run.errorCode ? (
                    <div
                      role="alert"
                      data-testid={`schedule-run-error-${run.id}`}
                      className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                    >
                      {run.errorCode ? (
                        <span className="mr-2 font-semibold">
                          [{localizeErrorCode(run.errorCode)}]
                        </span>
                      ) : null}
                      <span>{run.errorSummary ?? t("runs.errorFallback")}</span>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {pageInfo && pageInfo.totalPages > 1 ? (
              <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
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
        )}
      </SheetContent>
    </Sheet>
  );
}
