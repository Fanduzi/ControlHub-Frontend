import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { DetailPanel } from "@/components/blocks/detail-panel";
import type { AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { DeploymentInvestigation } from "@/types/resource";

type Props = {
  investigation: DeploymentInvestigation;
  environment: string;
  locale: AppLocale;
};

export async function DeploymentInvestigationPanel({ investigation, environment, locale }: Props) {
  const t = await getTranslations("pages.resourceDetail.deploymentInvestigation");
  const format = (value: string) => formatDateTime(value, locale);

  return (
    <div id="deployment-investigation" role="region" aria-label={t("title")}>
      <DetailPanel title={t("title")} description={t("causality")}>
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">{t("scope", { environment })}</p>
          <p className="text-muted-foreground">
            {t("window")} <time dateTime={investigation.windowStart}>{format(investigation.windowStart)}</time>
            {" – "}<time dateTime={investigation.symptomAt}>{format(investigation.symptomAt)}</time>
          </p>
          {investigation.topologyTruncated && <p className="font-medium text-amber-700 dark:text-amber-300">{t("topologyTruncated")}</p>}
          {investigation.deploymentTruncated && <p className="font-medium text-amber-700 dark:text-amber-300">{t("deploymentTruncated")}</p>}
          {investigation.services.length === 0 ? (
            <p>{t(investigation.topologyTruncated ? "emptyDisplayedServices" : "emptyServices")}</p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {investigation.services.map((service) => (
                <li key={service.serviceId} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={`/resources/${service.serviceId}`} className="font-semibold underline underline-offset-4">{service.name}</Link>
                    <span className={service.freshness === "current" ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300"}>
                      {t(`freshness.${service.freshness}`)}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    {service.declaredTeam ? t("team", { team: service.declaredTeam }) : null}
                    {service.declaredTeam && service.owner ? " · " : null}
                    {service.owner ? t("owner", { owner: service.owner }) : null}
                    {!service.declaredTeam && !service.owner ? t("unassigned") : null}
                  </p>
                  {service.deployments.length === 0 ? (
                    <p>{t(investigation.deploymentTruncated ? "emptyDisplayedDeployments" : "emptyDeployments")}</p>
                  ) : (
                    <ul className="space-y-1">
                      {service.deployments.map((deployment) => (
                        <li key={deployment.eventId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <time dateTime={deployment.deployedAt}>{format(deployment.deployedAt)}</time>
                          <a href={deployment.sourceUrl} className="text-primary underline underline-offset-4">{t("source")}</a>
                          <Link href={`/resources/${service.serviceId}?deployment=${encodeURIComponent(deployment.eventId)}#service-investigation`} className="text-primary underline underline-offset-4">{t("investigate")}</Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </DetailPanel>
    </div>
  );
}
