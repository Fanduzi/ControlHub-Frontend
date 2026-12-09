import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { PageHeader } from "@/components/blocks/page-header";
import { QueryCredentialSettings } from "@/components/settings/query-credential-settings";
import { getQueryTargets } from "@/services/query-targets";

export default function QueryCredentialsPage() {
  const t = useTranslations();

  const query = useQuery({
    queryKey: ["settings-query-credentials"],
    queryFn: () => getQueryTargets({ page: 1, pageSize: 25 }),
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
        eyebrow={t("queryCredentialSettings.eyebrow")}
        title={t("queryCredentialSettings.title")}
        description={t("queryCredentialSettings.description")}
      />
      <QueryCredentialSettings
        targets={query.data.items}
        pageInfo={query.data.pageInfo}
      />
    </div>
  );
}
