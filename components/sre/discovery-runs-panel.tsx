"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Radar, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import {
  CloudProviderBadge,
  type CloudVendor,
} from "@/components/ops/integration-provider-badges";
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
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { listDiscoveryRuns } from "@/services/sre";
import type {
  DiscoveryRunSource,
  DiscoveryRunStatus,
  DiscoveryScanResult,
} from "@/types/sre";

const SOURCES: readonly DiscoveryRunSource[] = [
  "k8s",
  "host",
  "cloud",
  "collector",
  "manual",
];

function detectCloudVendor(principalName: string): CloudVendor | null {
  const lower = principalName.toLowerCase();
  if (lower.includes("aws")) return "aws";
  if (lower.includes("aliyun") || lower.includes("alibaba")) return "aliyun";
  if (lower.includes("tencent")) return "tencent";
  return null;
}

const STATUSES: readonly DiscoveryRunStatus[] = [
  "completed",
  "partial",
  "failed",
];

function scanResultBadgeClass(result: DiscoveryScanResult | null): string {
  if (result === "complete") {
    return "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  }
  if (result === "incomplete") {
    return "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300";
  }
  if (result === "failed") {
    return "border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-300";
  }
  return "border-border bg-muted text-muted-foreground";
}

function runStatusBadgeClass(status: DiscoveryRunStatus): string {
  if (status === "completed") {
    return "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  }
  if (status === "partial") {
    return "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300";
  }
  return "border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-300";
}

export type DiscoveryRunsPanelProps = {
  environmentId?: number;
};

export function DiscoveryRunsPanel({ environmentId }: DiscoveryRunsPanelProps) {
  const t = useTranslations("sreDashboard.discoveryRuns");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [sourceFilter, setSourceFilter] = useState<"" | DiscoveryRunSource>("");
  const [statusFilter, setStatusFilter] = useState<"" | DiscoveryRunStatus>("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const query = useQuery({
    queryKey: [
      "sre-discovery-runs",
      sourceFilter,
      statusFilter,
      environmentId ?? null,
      page,
      pageSize,
    ],
    queryFn: ({ signal }) =>
      listDiscoveryRuns(
        {
          ...(sourceFilter ? { source: sourceFilter } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(environmentId ? { environmentId } : {}),
          page,
          pageSize,
        },
        { signal },
      ),
  });

  const items = query.data?.items ?? [];
  const pageInfo = query.data?.pageInfo;

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <div className="space-y-4" data-testid="sre-discovery-runs-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("filters.source")}
              data-testid="discovery-runs-source-filter"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as "" | DiscoveryRunSource);
                setPage(1);
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allSources")}</option>
              {SOURCES.map((src) => (
                <option key={src} value={src}>
                  {t(`sources.${src}`)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.status")}
              data-testid="discovery-runs-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as "" | DiscoveryRunStatus);
                setPage(1);
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allStatuses")}</option>
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {t(`statuses.${st}`)}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void query.refetch()}
          >
            <RefreshCw className="mr-1 size-3" aria-hidden />
            {t("refresh")}
          </Button>
        </div>

        {query.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {query.error instanceof ApiError
              ? controlledErrorCopy(tErrors, query.error)
              : tErrors("unexpected")}
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="sre-discovery-runs-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("columns.collector")}</TableHead>
                  <TableHead>{t("columns.environment")}</TableHead>
                  <TableHead>{t("columns.scanResult")}</TableHead>
                  <TableHead>{t("columns.counts")}</TableHead>
                  <TableHead>{t("columns.status")}</TableHead>
                  <TableHead>{t("columns.completedAt")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((run) => (
                  <TableRow
                    key={run.id}
                    data-testid={`discovery-run-row-${run.id}`}
                  >
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Radar
                          className="size-3.5 shrink-0 text-primary"
                          aria-hidden
                        />
                        <span className="font-medium text-foreground text-xs">
                          {run.principalName}
                        </span>
                        <CloudProviderBadge
                          source={run.source}
                          vendor={
                            run.source === "cloud"
                              ? detectCloudVendor(run.principalName)
                              : null
                          }
                          testId={`discovery-run-source-badge-${run.id}`}
                        />
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        {run.batchScanId}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {run.environmentName ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn(
                          "font-mono text-[10px]",
                          scanResultBadgeClass(run.collectorScanResult),
                        )}
                      >
                        {run.collectorScanResult
                          ? t(`scanResults.${run.collectorScanResult}`)
                          : "—"}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-[11px] text-muted-foreground">
                      {t("countsSummary", {
                        discovered: run.discoveredCount,
                        created: run.createdCount,
                        updated: run.updatedCount,
                        omitted: run.omittedCount,
                        skipped: run.skippedCount,
                      })}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn(
                          "font-mono text-[10px]",
                          runStatusBadgeClass(run.status),
                        )}
                      >
                        {t(`statuses.${run.status}`)}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                      {formatDateTime(run.completedAt, locale)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {pageInfo && pageInfo.totalItems > 0 ? (
          <PaginationControls
            pageInfo={pageInfo}
            onPageChange={(nextPage) => setPage(nextPage)}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize);
              setPage(1);
            }}
          />
        ) : null}
      </div>
    </DetailPanel>
  );
}
