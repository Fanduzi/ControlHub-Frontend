import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { ErrorRateEvidence } from "@/components/resources/error-rate-evidence";
import { LatencyEvidence } from "@/components/resources/latency-evidence";
import { SaveInvestigationForm } from "@/components/investigations/save-investigation-form";
import type { AppLocale } from "@/i18n/locales";
import { buildServiceInvestigationContext } from "@/lib/agent-context";
import { formatDateTime } from "@/lib/format";
import type { ServiceInvestigation } from "@/types/resource";

type Props = {
  investigation: ServiceInvestigation;
  environment: string;
  locale: AppLocale;
};

export async function ServiceInvestigationPanel({ investigation, environment, locale }: Props) {
  const t = await getTranslations("pages.resourceDetail.serviceInvestigation");
  const format = (value: string) => formatDateTime(value, locale);
  const { service, selected } = investigation;
  const agentContextEnvelope = buildServiceInvestigationContext({
    serviceId: service.serviceId,
    environmentId: investigation.environmentId,
    windowStart: investigation.windowStart,
    windowEnd: investigation.windowEnd,
    deploymentEventId: selected?.eventId,
    dependencyIds: investigation.dependencies.map((dependency) => dependency.resourceId),
    topologyTruncated: investigation.topologyTruncated,
    deploymentTruncated: investigation.deploymentTruncated,
    latencyState: investigation.latency?.state,
    errorRateState: investigation.errorRate?.state,
  });

  return (
    <div id="service-investigation" className="scroll-mt-20" role="region" aria-label={t("title")}>
      <DetailPanel title={t("title")} description={t("causality")}>
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground">{t("scope", { environment, service: service.name })}</p>
            <div className="flex flex-wrap items-center gap-3">
              <CopyAgentContextButton
                envelope={agentContextEnvelope}
                locale={locale}
                compact
                data-testid="service-investigation-copy-agent-context"
              />
              <ByoaTriggerButton
                action="investigation_draft"
                envelope={agentContextEnvelope}
                compact
                data-testid="service-investigation-byoa-trigger"
              />
              <Link href="/investigations" className="text-primary underline underline-offset-4">{t("history")}</Link>
            </div>
          </div>
          <p className="text-muted-foreground">
            {t("window")} <time dateTime={investigation.windowStart}>{format(investigation.windowStart)}</time>
            {" – "}<time dateTime={investigation.windowEnd}>{format(investigation.windowEnd)}</time>
          </p>
          {service.declaredTeam ? <p>{t("team", { team: service.declaredTeam })}</p> : null}
          {service.owner ? <p>{t("owner", { owner: service.owner })}</p> : null}
          {!service.declaredTeam && !service.owner ? <p>{t("unassigned")}</p> : null}
          {investigation.deploymentTruncated && <p className="font-medium text-amber-700 dark:text-amber-300">{t("deploymentsTruncated")}</p>}
          {investigation.deployments.length === 0 ? (
            <p>{t(investigation.deploymentTruncated ? "emptyDisplayedDeployments" : "emptyDeployments")}</p>
          ) : (
            <div className="space-y-2">
              <h3 className="font-semibold">{t("selectReceipt")}</h3>
              <ul className="divide-y divide-border rounded-md border border-border">
                {investigation.deployments.map((deployment) => {
                  const isSelected = selected?.eventId === deployment.eventId;
                  return (
                    <li key={deployment.eventId}>
                      <Link
                        href={`?deployment=${encodeURIComponent(deployment.eventId)}#service-investigation`}
                        prefetch={false}
                        aria-current={isSelected ? "true" : undefined}
                        className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 underline-offset-4 hover:underline aria-[current=true]:font-semibold"
                      >
                        <time dateTime={deployment.deployedAt}>{format(deployment.deployedAt)}</time>
                        <span className="font-mono text-xs text-muted-foreground">{deployment.eventId}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {selected ? (
            <div className="space-y-1 rounded-md border border-border p-3">
              <h3 className="font-semibold">{t("selectedReceipt")}</h3>
              <p>
                <time dateTime={selected.deployedAt}>{format(selected.deployedAt)}</time>
              </p>
              <a href={selected.sourceUrl} className="text-primary underline underline-offset-4">{t("source")}</a>
            </div>
          ) : (
            <p className="text-muted-foreground">{t("selectHint")}</p>
          )}
          {investigation.latency && selected
            ? await LatencyEvidence({ latency: investigation.latency, deployedAt: selected.deployedAt, locale })
            : null}
          {investigation.errorRate && selected
            ? await ErrorRateEvidence({ errorRate: investigation.errorRate, deployedAt: selected.deployedAt, locale })
            : null}
          {selected && investigation.captureToken ? (
            <SaveInvestigationForm
              key={selected.eventId}
              resourceId={service.serviceId}
              reviewed={investigation}
              deployment={selected.eventId}
              captureToken={investigation.captureToken}
            />
          ) : null}
          {investigation.topologyTruncated && <p className="font-medium text-amber-700 dark:text-amber-300">{t("topologyTruncated")}</p>}
          <div className="space-y-2">
            <h3 className="font-semibold">{t("dependencies")}</h3>
            {investigation.dependencies.length === 0 ? (
              <p>{t("emptyDependencies")}</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {investigation.dependencies.map((dependency) => (
                  <li key={dependency.resourceId} className="flex flex-wrap items-baseline justify-between gap-2 p-3">
                    <Link href={`/resources/${dependency.resourceId}`} className="font-semibold underline underline-offset-4">{dependency.name}</Link>
                    <span className={dependency.freshness === "current" ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300"}>
                      {t(`freshness.${dependency.freshness}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </DetailPanel>
    </div>
  );
}
