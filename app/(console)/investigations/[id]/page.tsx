import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/blocks/page-header";
import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { RerunInvestigationButton } from "@/components/investigations/rerun-investigation-button";
import { SavedInvestigationView } from "@/components/investigations/saved-investigation-view";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { buildSavedInvestigationContext } from "@/lib/agent-context";
import { getInvestigation } from "@/services/investigations";

export default async function InvestigationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const runId = Number(id);
  if (!Number.isSafeInteger(runId) || runId <= 0) {
    notFound();
  }
  const t = await getTranslations("pages.investigationDetail");
  const localeValue = await getLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const run = await getInvestigation(runId);
  if (!run) {
    notFound();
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
    executionId: canIncludePrivateExecution ? run.execution?.executionId : undefined,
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
      <SavedInvestigationView run={run} environment={t("environment", { id: run.environmentId })} locale={locale} />
      <p className="text-sm">
        <Link href="/investigations" className="underline underline-offset-4 hover:text-primary">{t("back")}</Link>
      </p>
    </div>
  );
}
