import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { PageHeader } from "@/components/blocks/page-header";
import { OverviewContent } from "@/components/overview/overview-content";
import { useOptionalEnvironment } from "@/components/providers/environment-provider";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import {
  ENVIRONMENT_STORAGE_KEY,
  parseEnvironmentId,
  readStoredEnvironmentId,
} from "@/lib/preferences";
import { useSearchParams } from "@/lib/router";
import { readCookieValue } from "@/lib/search-params";
import { listOverviewResourceViewModels } from "@/lib/view-models";

export default function OverviewPage() {
  const t = useTranslations("pages.overview");
  const searchParams = useSearchParams();
  const environmentSlug = searchParams.get("environment")?.trim() || undefined;
  const envContext = useOptionalEnvironment();
  const persistedEnvironmentId = envContext
    ? envContext.currentEnvironmentId
    : (readStoredEnvironmentId() ??
      parseEnvironmentId(readCookieValue(ENVIRONMENT_STORAGE_KEY)));

  const query = useQuery({
    queryKey: ["overview", environmentSlug ?? null, persistedEnvironmentId],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const resolvedScope = environmentSlug
        ? await resolveEnvironmentSlugToId({ environmentSlug })
        : persistedEnvironmentId === null
          ? {}
          : { environmentId: persistedEnvironmentId };
      if (resolvedScope === null) {
        return {
          attentionResources: [],
          resources: [],
          metrics: { total: 0, critical: 0, warning: 0, pending: 0 },
          hasMissingHealthObservation: false,
        };
      }
      return listOverviewResourceViewModels(resolvedScope);
    },
  });

  if (query.isError) {
    throw query.error;
  }
  if (query.isPending || !query.data) {
    return <ConsoleLoading />;
  }

  const { attentionResources, resources, metrics, hasMissingHealthObservation } =
    query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
      />
      <OverviewContent
        resources={resources}
        attentionResources={attentionResources}
        metrics={metrics}
        hasMissingHealthObservation={hasMissingHealthObservation}
      />
    </div>
  );
}
