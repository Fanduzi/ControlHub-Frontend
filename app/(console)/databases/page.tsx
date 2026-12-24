import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRightLeft } from "lucide-react";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { PageHeader } from "@/components/blocks/page-header";
import { DatabaseTable } from "@/components/databases/database-table";
import {
  isDBHealthGradeBucket,
  type DBHealthGradeBucket,
} from "@/components/db-diagnostics/db-health-utils";
import { DBOnboardingHubTrigger } from "@/components/settings/db-onboarding-hub-entry";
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

  const query = useQuery({
    queryKey: ["databases", queryString],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const parsedParams = await parseResourceListSearchParams(
        Promise.resolve(searchParamsToRecord(new URLSearchParams(queryString))),
      );
      const params = await resolveEnvironmentSlugToId(parsedParams);
      if (!params) {
        return {
          resolved: false as const,
          environmentId: undefined as number | undefined,
          databaseResources: [],
          pageInfo: undefined,
          clusters: 0,
          instances: 0,
        };
      }
      const [
        { items: databaseResources, pageInfo },
        { clusters, instances },
      ] = await Promise.all([
        listDatabaseResourceViewModels(params),
        getDatabasePostureCounts(params),
      ]);
      return {
        resolved: true as const,
        environmentId: parsePositiveEnvId(params.environmentId),
        databaseResources,
        pageInfo,
        clusters,
        instances,
      };
    },
  });

  const resolvedEnvId = query.data?.resolved
    ? query.data.environmentId
    : undefined;

  const fleetHealthQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.fleetHealthSummary(resolvedEnvId ?? null),
    enabled: query.data?.resolved === true,
    queryFn: async ({ signal }) => {
      try {
        return await getDatabaseFleetHealthSummary(
          resolvedEnvId !== undefined
            ? { environmentId: resolvedEnvId }
            : undefined,
          { signal },
        );
      } catch {
        return null;
      }
    },
    retry: false,
  });

  const fleetHealth = fleetHealthQuery.data ?? null;

  const healthSummaryByResourceId = useMemo(() => {
    if (!fleetHealth) return undefined;
    const map = new Map<number, DBFleetHealthSummaryItem>();
    for (const item of fleetHealth.items) {
      map.set(item.resourceId, item);
    }
    return map;
  }, [fleetHealth]);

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

  if (query.isError) {
    throw query.error;
  }
  if (query.isPending || !query.data) {
    return <ConsoleLoading />;
  }

  if (!query.data.resolved) {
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

  const { databaseResources, pageInfo, clusters, instances } = query.data;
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
            aria-label={t("pages.databases.posture.healthLabel")}
            data-testid="databases-health-grade-strip"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="mr-1 text-xs uppercase tracking-[0.12em] text-muted-foreground">
              {t("pages.databases.posture.healthLabel")}
            </span>
            {(
              [
                {
                  bucket: "all" as const,
                  label: t("pages.databases.posture.healthAll", {
                    count: healthCounts.total,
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
                  tone: "border-border bg-muted text-muted-foreground",
                },
              ] as const
            ).map((chip) => {
              const active = healthGradeFilter === chip.bucket;
              return (
                <button
                  key={chip.bucket}
                  type="button"
                  data-testid={`databases-health-filter-${chip.bucket}`}
                  aria-pressed={active}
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

      <DatabaseTable
        resources={databaseResources}
        pageInfo={pageInfo}
        healthSummaryByResourceId={healthSummaryByResourceId}
        healthGradeFilter={healthGradeFilter}
      />
    </div>
  );
}
