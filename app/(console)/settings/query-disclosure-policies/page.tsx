import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { PageHeader } from "@/components/blocks/page-header";
import { QueryDisclosureSettings } from "@/components/settings/query-disclosure-settings";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import { useSearchParams } from "@/lib/router";
import { searchParamsToRecord } from "@/lib/search-params";
import { getQueryTargets } from "@/services/query-targets";

export default function QueryDisclosurePoliciesPage() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();

  const query = useQuery({
    queryKey: ["settings-query-disclosure-policies", queryString],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const resolved = searchParamsToRecord(new URLSearchParams(queryString));
      const parsedEnvironmentId = parsePositiveDecimalInteger(
        resolved.environmentId,
      );
      const scope =
        resolved.environmentId !== undefined &&
        parsedEnvironmentId === undefined
          ? null
          : await resolveEnvironmentSlugToId({
              environmentId: parsedEnvironmentId,
              environmentSlug: Array.isArray(resolved.environment)
                ? resolved.environment[0]
                : resolved.environment,
            });
      const environmentId =
        typeof scope?.environmentId === "number" ? scope.environmentId : undefined;
      const targetId = parsePositiveDecimalInteger(resolved.targetId);
      const initialDatabase =
        typeof resolved.database === "string" ? resolved.database : undefined;
      const targetResponse = scope
        ? await getQueryTargets({
            page: 1,
            pageSize: 25,
            ...(environmentId !== undefined && { environmentId }),
          })
        : {
            items: [],
            pageInfo: {
              page: 1,
              pageSize: 25,
              totalItems: 0,
              totalPages: 0,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          };

      const pinned =
        scope &&
        targetId !== undefined &&
        !targetResponse.items.some((item) => item.resourceId === targetId)
          ? (
              await getQueryTargets({
                targetId,
                ...(environmentId !== undefined && { environmentId }),
              })
            ).items.find((item) => item.resourceId === targetId)
          : undefined;

      return {
        environmentId,
        hasScope: scope !== null,
        targetId,
        initialDatabase,
        openCatalog: resolved.catalog === "1",
        targets: pinned
          ? [pinned, ...targetResponse.items]
          : targetResponse.items,
        pageInfo: targetResponse.pageInfo,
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
        eyebrow={t("queryDisclosureSettings.eyebrow")}
        title={t("queryDisclosureSettings.title")}
        description={t("queryDisclosureSettings.description")}
      />
      <QueryDisclosureSettings
        key={JSON.stringify([
          query.data.environmentId ?? null,
          query.data.hasScope,
          query.data.targetId ?? null,
          query.data.initialDatabase ?? null,
        ])}
        targets={query.data.targets}
        initialTargetId={query.data.targetId}
        initialDatabase={query.data.initialDatabase}
        openCatalog={query.data.openCatalog}
        pageInfo={query.data.pageInfo}
        environmentId={query.data.hasScope ? query.data.environmentId : null}
      />
    </div>
  );
}
