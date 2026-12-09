import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { PageHeader } from "@/components/blocks/page-header";
import { ResourceTable } from "@/components/resources/resource-table";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import { parseResourceListSearchParams } from "@/lib/list-page-search-params";
import { useSearchParams } from "@/lib/router";
import { searchParamsToRecord } from "@/lib/search-params";
import { listResourceViewModels } from "@/lib/view-models";
import {
  listEnvironments,
  listHealthStatuses,
  listLifecycleStatuses,
  listOwners,
  listResourceTypes,
} from "@/services/settings";
import type { ResourceListParams } from "@/types/resource";

const SUBTYPE_OPTIONS_PAGE_SIZE = 500;

function buildSubtypeOptionsParams(
  params: ResourceListParams,
): ResourceListParams {
  return {
    resourceType: params.resourceType,
    environmentId: params.environmentId,
    environmentSlug: params.environmentSlug,
    page: 1,
    pageSize: SUBTYPE_OPTIONS_PAGE_SIZE,
  };
}

async function listAvailableSubtypes(params: ResourceListParams) {
  const firstPage = await listResourceViewModels(
    buildSubtypeOptionsParams(params),
  );
  const subtypes = new Set(
    firstPage.items
      .map((resource) => resource.resourceSubtype)
      .filter(Boolean),
  );
  if (params.resourceSubtype) {
    if (Array.isArray(params.resourceSubtype)) {
      for (const subtype of params.resourceSubtype) {
        if (subtype) subtypes.add(subtype);
      }
    } else {
      subtypes.add(params.resourceSubtype);
    }
  }
  return Array.from(subtypes).sort();
}

export default function ResourcesPage() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();

  const query = useQuery({
    queryKey: ["resources", queryString],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const parsedParams = await parseResourceListSearchParams(
        Promise.resolve(searchParamsToRecord(new URLSearchParams(queryString))),
      );
      const params = await resolveEnvironmentSlugToId(parsedParams);
      if (!params) {
        return {
          resources: [],
          pageInfo: {
            page: parsedParams.page ?? 1,
            pageSize: parsedParams.pageSize ?? 10,
            totalItems: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          resourceTypes: [],
          lifecycleStatuses: [],
          healthStatuses: [],
          environments: [],
          owners: [],
          availableSubtypes: [],
        };
      }
      const [
        { items: resources, pageInfo },
        resourceTypes,
        lifecycleStatuses,
        healthStatuses,
        environments,
        owners,
        availableSubtypes,
      ] = await Promise.all([
        listResourceViewModels(params),
        listResourceTypes().catch(() => []),
        listLifecycleStatuses(),
        listHealthStatuses(),
        listEnvironments().catch(() => []),
        listOwners().catch(() => []),
        listAvailableSubtypes(params),
      ]);
      return {
        resources,
        pageInfo,
        resourceTypes,
        lifecycleStatuses,
        healthStatuses,
        environments,
        owners,
        availableSubtypes,
      };
    },
  });

  if (query.isError) {
    throw query.error;
  }
  if (query.isPending || !query.data) {
    return <ConsoleLoading />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("pages.resources.eyebrow")}
        title={t("pages.resources.title")}
        description={t("pages.resources.description")}
      />

      <ResourceTable
        resources={query.data.resources}
        pageInfo={query.data.pageInfo}
        resourceTypes={query.data.resourceTypes}
        lifecycleStatuses={query.data.lifecycleStatuses}
        healthStatuses={query.data.healthStatuses}
        environments={query.data.environments}
        owners={query.data.owners}
        availableSubtypes={query.data.availableSubtypes}
      />
    </div>
  );
}
