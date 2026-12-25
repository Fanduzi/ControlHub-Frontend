import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRightLeft, RefreshCw, X } from "lucide-react";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { PageHeader } from "@/components/blocks/page-header";
import { DatabaseTable } from "@/components/databases/database-table";
import {
  healthItemMatchesGradeBucket,
  isDBHealthGradeBucket,
  type DBHealthGradeBucket,
} from "@/components/db-diagnostics/db-health-utils";
import { DBOnboardingHubTrigger } from "@/components/settings/db-onboarding-hub-entry";
import { Button } from "@/components/ui/button";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import Link from "@/lib/link";
import { parseResourceListSearchParams } from "@/lib/list-page-search-params";
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import { searchParamsToRecord } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import {
  getDatabasePostureCounts,
  listDatabaseResourceViewModels,
} from "@/lib/view-models";
import {
  dbDiagnosticsQueryKeys,
  getDatabaseFleetHealthSummary,
} from "@/services/db-diagnostics";
import type { DBFleetHealthSummaryItem } from "@/types/db-diagnostics";
import type { ResourceListViewModel } from "@/types/view-models";

const MAX_HEALTH_FILTER_ID_BATCH = 200;

function parsePositiveEnvId(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === "string" && /^[1-9]\d*$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return undefined;
}

export default function DatabasesPage() {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();

  const rawUrlGrade = searchParams.get("healthGrade");
  const urlGradeBucket: DBHealthGradeBucket = isDBHealthGradeBucket(rawUrlGrade)
    ? rawUrlGrade
    : "all";
  const [healthGradeFilter, setHealthGradeFilter] =
    useState<DBHealthGradeBucket>(urlGradeBucket);

  useEffect(() => {
    setHealthGradeFilter(urlGradeBucket);
  }, [urlGradeBucket]);

  const paramsQuery = useQuery({
    queryKey: ["databases-params", queryString],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const parsedParams = await parseResourceListSearchParams(
        Promise.resolve(searchParamsToRecord(new URLSearchParams(queryString))),
      );
      const params = await resolveEnvironmentSlugToId(parsedParams);
      if (!params) {
        return {
          resolved: false as const,
          params: null,
          environmentId: undefined as number | undefined,
        };
      }
      return {
        resolved: true as const,
        params,
        environmentId: parsePositiveEnvId(params.environmentId),
      };
    },
  });

  const resolvedParams = paramsQuery.data?.resolved
    ? paramsQuery.data.params
    : null;
  const resolvedEnvId = paramsQuery.data?.resolved
    ? paramsQuery.data.environmentId
    : undefined;

  const fleetHealthQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.fleetHealthSummary(resolvedEnvId ?? null),
    enabled: paramsQuery.data?.resolved === true,
    queryFn: ({ signal }) =>
      getDatabaseFleetHealthSummary(
        resolvedEnvId !== undefined
          ? { environmentId: resolvedEnvId }
          : undefined,
        { signal },
      ),
    retry: false,
  });

  const fleetHealth = fleetHealthQuery.isSuccess ? fleetHealthQuery.data : null;
  const fleetHealthUnavailable = fleetHealthQuery.isError;
  const isGradeFilterSuspended =
    healthGradeFilter !== "all" && fleetHealth === null;
  const effectiveHealthGradeFilter: DBHealthGradeBucket = fleetHealth
    ? healthGradeFilter
    : "all";

  const healthSummaryByResourceId = useMemo(() => {
    if (!fleetHealth) return undefined;
    const map = new Map<number, DBFleetHealthSummaryItem>();
    for (const item of fleetHealth.items) {
      map.set(item.resourceId, item);
    }
    return map;
  }, [fleetHealth]);

  const matchingHealthIds = useMemo(() => {
    if (effectiveHealthGradeFilter === "all" || !fleetHealth) return null;
    return fleetHealth.items
      .filter((item) =>
        healthItemMatchesGradeBucket(item, effectiveHealthGradeFilter),
      )
      .map((item) => item.resourceId);
  }, [effectiveHealthGradeFilter, fleetHealth]);

  const matchingIdsKey =
    matchingHealthIds === null ? "unfiltered" : matchingHealthIds.join(",");

  const inventoryQuery = useQuery({
    queryKey: [
      "databases",
      queryString,
      effectiveHealthGradeFilter,
      matchingIdsKey,
    ],
    enabled:
      resolvedParams !== null &&
      (healthGradeFilter === "all" || !fleetHealthQuery.isPending),
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const params = resolvedParams!;
      if (matchingHealthIds !== null) {
        if (matchingHealthIds.length === 0) {
          const posture = await getDatabasePostureCounts(params);
          const pageSize = params.pageSize ?? 10;
          return {
            databaseResources: [] as ResourceListViewModel[],
            pageInfo: {
              page: 1,
              pageSize,
              totalItems: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
            clusters: posture.clusters,
            instances: posture.instances,
            totalInventory:
              posture.total ??
              posture.clusters + posture.instances + (posture.proxies ?? 0),
          };
        }
        if (matchingHealthIds.length <= MAX_HEALTH_FILTER_ID_BATCH) {
          const effectivePage =
            healthGradeFilter !== urlGradeBucket ? 1 : params.page;
          const [{ items: databaseResources, pageInfo }, posture] =
            await Promise.all([
              listDatabaseResourceViewModels({
                ...params,
                page: effectivePage,
                id: matchingHealthIds,
              }),
              getDatabasePostureCounts(params),
            ]);
          return {
            databaseResources,
            pageInfo,
            clusters: posture.clusters,
            instances: posture.instances,
            totalInventory:
              posture.total ??
              posture.clusters + posture.instances + (posture.proxies ?? 0),
          };
        }

        const chunks: number[][] = [];
        for (
          let i = 0;
          i < matchingHealthIds.length;
          i += MAX_HEALTH_FILTER_ID_BATCH
        ) {
          chunks.push(
            matchingHealthIds.slice(i, i + MAX_HEALTH_FILTER_ID_BATCH),
          );
        }
        const [chunkResponses, posture] = await Promise.all([
          Promise.all(
            chunks.map((chunk) =>
              listDatabaseResourceViewModels({
                ...params,
                id: chunk,
                page: 1,
                pageSize: chunk.length,
              }),
            ),
          ),
          getDatabasePostureCounts(params),
        ]);
        const deduped = new Map<number, ResourceListViewModel>();
        for (const resp of chunkResponses) {
          for (const item of resp.items) {
            deduped.set(item.id, item);
          }
        }
        const allMatched = Array.from(deduped.values());
        const pageSize = params.pageSize ?? 10;
        const totalItems = allMatched.length;
        const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
        const safePage = Math.min(Math.max(1, params.page ?? 1), totalPages);
        const start = (safePage - 1) * pageSize;
        return {
          databaseResources: allMatched.slice(start, start + pageSize),
          pageInfo: {
            page: safePage,
            pageSize,
            totalItems,
            totalPages,
            hasNextPage: safePage < totalPages,
            hasPreviousPage: safePage > 1,
          },
          clusters: posture.clusters,
          instances: posture.instances,
          totalInventory:
            posture.total ??
            posture.clusters + posture.instances + (posture.proxies ?? 0),
        };
      }

      const [{ items: databaseResources, pageInfo }, posture] =
        await Promise.all([
          listDatabaseResourceViewModels(params),
          getDatabasePostureCounts(params),
        ]);
      return {
        databaseResources,
        pageInfo,
        clusters: posture.clusters,
        instances: posture.instances,
        totalInventory:
          posture.total ??
          posture.clusters + posture.instances + (posture.proxies ?? 0),
      };
    },
  });

  function handleSelectHealthGrade(nextBucket: DBHealthGradeBucket) {
    setHealthGradeFilter(nextBucket);
    const params = new URLSearchParams(queryString);
    if (nextBucket === "all") {
      params.delete("healthGrade");
    } else {
      params.set("healthGrade", nextBucket);
    }
    params.delete("page");
    const nextQs = params.toString();
    router.replace(nextQs ? `${pathname}?${nextQs}` : pathname);
  }

  if (paramsQuery.isError) {
    throw paramsQuery.error;
  }
  if (paramsQuery.isPending || !paramsQuery.data) {
    return <ConsoleLoading />;
  }

  if (!paramsQuery.data.resolved) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("pages.databases.eyebrow")}
          title={t("pages.databases.title")}
          description={t("pages.databases.description")}
        />
        <DatabaseTable resources={[]} />
      </div>
    );
  }

  if (inventoryQuery.isError) {
    throw inventoryQuery.error;
  }
  if (inventoryQuery.isPending || !inventoryQuery.data) {
    return <ConsoleLoading />;
  }

  const { databaseResources, pageInfo, clusters, instances, totalInventory } =
    inventoryQuery.data;
  const healthCounts = fleetHealth?.counts;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          eyebrow={t("pages.databases.eyebrow")}
          title={t("pages.databases.title")}
          description={t("pages.databases.description")}
        />
        <div className="flex flex-wrap items-center gap-2">
          <DBOnboardingHubTrigger />
          <Link
            href="/databases/schema-diff"
            data-testid="databases-schema-diff-link"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
          >
            <ArrowRightLeft className="size-3.5" aria-hidden />
            {t("pages.databases.schemaDiffButton")}
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex items-center gap-6">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-foreground">
              {clusters}
            </span>
            <span className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
              {t("pages.databases.posture.clusters")}
            </span>
          </div>
          <div className="h-6 w-px bg-border" />
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-foreground">
              {instances}
            </span>
            <span className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
              {t("pages.databases.posture.instances")}
            </span>
          </div>
        </div>

        {healthCounts ? (
          <div
            role="group"
            aria-label={t("pages.databases.posture.healthLabel", {
              count: healthCounts.total,
            })}
            data-testid="databases-health-grade-strip"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="mr-1 text-xs uppercase tracking-[0.12em] text-muted-foreground">
              {t("pages.databases.posture.healthLabel", {
                count: healthCounts.total,
              })}
            </span>
            {(
              [
                {
                  bucket: "all" as const,
                  label: t("pages.databases.posture.healthAll", {
                    count: totalInventory,
                  }),
                  tone: "border-border bg-background text-foreground",
                },
                {
                  bucket: "ab" as const,
                  label: t("pages.databases.posture.healthAB", {
                    count: healthCounts.gradeA + healthCounts.gradeB,
                  }),
                  tone: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                },
                {
                  bucket: "c" as const,
                  label: t("pages.databases.posture.healthC", {
                    count: healthCounts.gradeC,
                  }),
                  tone: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                },
                {
                  bucket: "df" as const,
                  label: t("pages.databases.posture.healthDF", {
                    count: healthCounts.gradeD + healthCounts.gradeF,
                  }),
                  tone: "border-rose-500/45 bg-rose-500/10 text-rose-700 dark:text-rose-300",
                },
                {
                  bucket: "unscored" as const,
                  label: t("pages.databases.posture.healthUnscored", {
                    count: healthCounts.unscored,
                  }),
                  title: t("pages.databases.posture.healthUnscoredHint"),
                  tone: "border-border bg-muted text-muted-foreground",
                },
              ] as readonly {
                bucket: DBHealthGradeBucket;
                label: string;
                title?: string;
                tone: string;
              }[]
            ).map((chip) => {
              const active = healthGradeFilter === chip.bucket;
              return (
                <button
                  key={chip.bucket}
                  type="button"
                  data-testid={`databases-health-filter-${chip.bucket}`}
                  aria-pressed={active}
                  title={chip.title}
                  onClick={() => handleSelectHealthGrade(chip.bucket)}
                  className={cn(
                    "h-7 cursor-pointer rounded-md border px-2.5 font-mono text-xs font-medium tabular-nums transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : cn(chip.tone, "hover:opacity-85"),
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {fleetHealthUnavailable ? (
        <div
          role="alert"
          data-testid="databases-health-degraded-banner"
          data-filter-suspended={isGradeFilterSuspended ? "true" : "false"}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {isGradeFilterSuspended
                ? t("pages.databases.posture.healthFilterSuspended")
                : t("pages.databases.posture.healthUnavailable")}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="databases-health-retry-btn"
              disabled={fleetHealthQuery.isFetching}
              onClick={() => void fleetHealthQuery.refetch()}
              className="h-7 border-amber-500/40 bg-background text-xs text-foreground hover:bg-accent"
            >
              <RefreshCw
                className={cn(
                  "mr-1 size-3",
                  fleetHealthQuery.isFetching && "animate-spin",
                )}
                aria-hidden
              />
              {t("pages.databases.posture.healthRetry")}
            </Button>
            {healthGradeFilter !== "all" ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="databases-health-clear-filter-btn"
                onClick={() => handleSelectHealthGrade("all")}
                className="h-7 border-amber-500/40 bg-background text-xs text-foreground hover:bg-accent"
              >
                <X className="mr-1 size-3" aria-hidden />
                {t("pages.databases.posture.healthClearFilter")}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <DatabaseTable
        resources={databaseResources}
        pageInfo={pageInfo}
        healthSummaryByResourceId={healthSummaryByResourceId}
        healthGradeFilter={effectiveHealthGradeFilter}
      />
    </div>
  );
}
