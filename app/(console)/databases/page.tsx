import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { PageHeader } from "@/components/blocks/page-header";
import { DatabaseTable } from "@/components/databases/database-table";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import { parseResourceListSearchParams } from "@/lib/list-page-search-params";
import { useSearchParams } from "@/lib/router";
import { searchParamsToRecord } from "@/lib/search-params";
import {
  getDatabasePostureCounts,
  listDatabaseResourceViewModels,
} from "@/lib/view-models";

export default function DatabasesPage() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();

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
        databaseResources,
        pageInfo,
        clusters,
        instances,
      };
    },
  });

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

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("pages.databases.eyebrow")}
        title={t("pages.databases.title")}
        description={t("pages.databases.description")}
      />

      <div className="flex items-center gap-6 rounded-xl border border-border bg-card px-4 py-3">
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

      <DatabaseTable resources={databaseResources} pageInfo={pageInfo} />
    </div>
  );
}
