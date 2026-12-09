import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { useLocale, useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import NotFound from "@/app/not-found";
import { PageHeader } from "@/components/blocks/page-header";
import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { RerunInvestigationButton } from "@/components/investigations/rerun-investigation-button";
import { SavedInvestigationView } from "@/components/investigations/saved-investigation-view";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { buildSavedInvestigationContext } from "@/lib/agent-context";
import { Link } from "@/lib/link";
import { getInvestigation } from "@/services/investigations";

export default function InvestigationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const runId = Number(id);
  const validId = Boolean(id) && Number.isSafeInteger(runId) && runId > 0;
  const t = useTranslations("pages.investigationDetail");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const query = useQuery({
    queryKey: ["investigation-detail", runId],
    enabled: validId,
    queryFn: () => getInvestigation(runId),
  });

  if (!validId) {
    return <NotFound />;
  }
  if (query.isError) {
    throw query.error;
  }
  if (query.isPending) {
    return <ConsoleLoading />;
  }
  const run = query.data;
  if (!run) {
    return <NotFound />;
  }

  const canIncludePrivateExecution =
    !run.execution?.ownerOnlyRedacted && run.ownedByCaller !== false;
  const agentContextEnvelope = buildSavedInvestigationContext({
    runId: run.id,
    serviceId: run.serviceId,
    environmentId: run.environmentId,
    visibility: run.visibility,
    windowStart: run.evidence.windowStart,
    windowEnd: run.evidence.windowEnd,
    deploymentEventId: run.evidence.selected?.eventId,
    topologyTruncated: run.evidence.topologyTruncated,
    deploymentTruncated: run.evidence.deploymentTruncated,
    executionId: canIncludePrivateExecution
      ? run.execution?.executionId
      : undefined,
    ownerOnlyRedacted: run.execution?.ownerOnlyRedacted,
    ownedByCaller: run.ownedByCaller,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow", { id: run.id })}
        title={run.evidence.service.name}
        description={t("description")}
      />
      <div className="flex flex-wrap items-start gap-3">
        <RerunInvestigationButton runId={run.id} />
        <CopyAgentContextButton
          envelope={agentContextEnvelope}
          locale={locale}
          data-testid="saved-investigation-copy-agent-context"
        />
        <ByoaTriggerButton
          action="investigation_draft"
          envelope={agentContextEnvelope}
          data-testid="saved-investigation-byoa-trigger"
        />
      </div>
      <SavedInvestigationView
        run={run}
        environment={t("environment", { id: run.environmentId })}
        locale={locale}
      />
      <p className="text-sm">
        <Link
          href="/investigations"
          className="underline underline-offset-4 hover:text-primary"
        >
          {t("back")}
        </Link>
      </p>
    </div>
  );
}
