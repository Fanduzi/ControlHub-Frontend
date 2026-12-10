import { keepPreviousData, useQuery } from "@tanstack/react-query";

import ConsoleLoading from "@/app/(console)/loading";
import { QueryWorkbench } from "@/components/query/query-workbench";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import { isAllFilter } from "@/lib/query-target-display";
import { parseQueryWorkbenchSearchParams } from "@/lib/query-workbench-search-params";
import { useSearchParams } from "@/lib/router";
import { searchParamsToRecord } from "@/lib/search-params";
import { getQueryTargets } from "@/services/query-targets";
import type { QueryTarget } from "@/types/query-target";

function mergeTargets(
  navigatorItems: QueryTarget[],
  selected: QueryTarget | undefined,
): QueryTarget[] {
  if (!selected) return navigatorItems;
  if (navigatorItems.some((t) => t.resourceId === selected.resourceId)) {
    return navigatorItems;
  }
  return [...navigatorItems, selected];
}

export default function QueryWorkbenchPage() {
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();

  const query = useQuery({
    queryKey: ["query-workbench", queryString],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const resolved = searchParamsToRecord(new URLSearchParams(queryString));
      const hasExplicitTargetId = resolved.targetId !== undefined;
      const targetId =
        typeof resolved.targetId === "string"
          ? parsePositiveDecimalInteger(resolved.targetId)
          : undefined;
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
      const initialFilters = await parseQueryWorkbenchSearchParams(
        Promise.resolve(resolved),
      );

      if (!scope) {
        return {
          targets: [] as QueryTarget[],
          pageInfo: {
            page: 1,
            pageSize: 50,
            totalItems: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          initialFilters,
          initialActiveTargetId: null as number | null | undefined,
          environmentId: null as number | null | undefined,
        };
      }

      const environmentId =
        typeof scope.environmentId === "number" ? scope.environmentId : undefined;

      const { items: navigatorItems, pageInfo } = await getQueryTargets({
        page: 1,
        pageSize: 50,
        ...(environmentId !== undefined && { environmentId }),
        ...(initialFilters.q && { q: initialFilters.q }),
        ...(!isAllFilter(initialFilters.engine) && {
          engine: initialFilters.engine,
        }),
      });

      let selectedTarget: QueryTarget | undefined;
      if (targetId !== undefined) {
        const response = await getQueryTargets({
          targetId,
          ...(environmentId !== undefined && { environmentId }),
        });
        selectedTarget = response.items.find(
          (target) => target.resourceId === targetId,
        );
      }

      return {
        targets: mergeTargets(navigatorItems, selectedTarget),
        pageInfo,
        initialFilters,
        initialActiveTargetId: hasExplicitTargetId
          ? selectedTarget?.resourceId ?? null
          : undefined,
        environmentId,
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
    <div className="min-h-0 min-w-0 max-w-full">
      <QueryWorkbench
        // Environment switches change the whole target scope; remount so a
        // pinned target/database from the previous scope cannot leak through
        // component state back into the URL.
        key={query.data.environmentId ?? "all"}
        targets={query.data.targets}
        pageInfo={query.data.pageInfo}
        initialFilters={query.data.initialFilters}
        initialActiveTargetId={query.data.initialActiveTargetId}
        environmentId={query.data.environmentId}
      />
    </div>
  );
}
