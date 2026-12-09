import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { EnvironmentTopologyContent } from "@/components/blocks/environment-topology-content";
import { PageHeader } from "@/components/blocks/page-header";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import { useSearchParams } from "@/lib/router";

export default function TopologyPage() {
  const t = useTranslations("topology");
  const searchParams = useSearchParams();
  const hasEnvironment = searchParams.has("environment");
  const environmentSlug = searchParams.get("environment") ?? undefined;

  const query = useQuery({
    queryKey: ["topology-scope", environmentSlug ?? null],
    enabled: hasEnvironment,
    queryFn: () =>
      resolveEnvironmentSlugToId<{
        environmentSlug?: string;
        environmentId?: number;
      }>({
        environmentSlug,
      }),
  });

  if (hasEnvironment && query.isError) {
    throw query.error;
  }
  if (hasEnvironment && query.isPending) {
    return <ConsoleLoading />;
  }

  const resolvedEnvId = hasEnvironment
    ? typeof query.data?.environmentId === "number"
      ? query.data.environmentId
      : null
    : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("environmentTitle")}
        description={t("environmentDescription")}
      />
      <EnvironmentTopologyContent environmentId={resolvedEnvId} />
    </div>
  );
}
