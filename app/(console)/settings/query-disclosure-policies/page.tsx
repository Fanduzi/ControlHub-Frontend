import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/blocks/page-header";
import { QueryDisclosureSettings } from "@/components/settings/query-disclosure-settings";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import { getQueryTargets } from "@/services/query-targets";

export default async function QueryDisclosurePoliciesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations();
  const resolved = await searchParams;
  const parsedEnvironmentId = parsePositiveDecimalInteger(resolved.environmentId);
  const scope = resolved.environmentId !== undefined && parsedEnvironmentId === undefined
    ? null
    : await resolveEnvironmentSlugToId({
        environmentId: parsedEnvironmentId,
        environmentSlug: Array.isArray(resolved.environment) ? resolved.environment[0] : resolved.environment,
      });
  const environmentId = typeof scope?.environmentId === "number" ? scope.environmentId : undefined;
  const targetId = parsePositiveDecimalInteger(resolved.targetId);
  const initialDatabase = typeof resolved.database === "string" ? resolved.database : undefined;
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

  const pinned = scope && targetId !== undefined && !targetResponse.items.some((item) => item.resourceId === targetId)
    ? (await getQueryTargets({ targetId, ...(environmentId !== undefined && { environmentId }) })).items.find((item) => item.resourceId === targetId)
    : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("queryDisclosureSettings.eyebrow")}
        title={t("queryDisclosureSettings.title")}
        description={t("queryDisclosureSettings.description")}
      />
      <QueryDisclosureSettings
        key={JSON.stringify([environmentId ?? null, scope !== null, targetId ?? null, initialDatabase ?? null])}
        targets={pinned ? [pinned, ...targetResponse.items] : targetResponse.items}
        initialTargetId={targetId}
        initialDatabase={initialDatabase}
        openCatalog={resolved.catalog === "1"}
        pageInfo={targetResponse.pageInfo}
        environmentId={scope ? environmentId : null}
      />
    </div>
  );
}
