import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/blocks/page-header";
import { RerunInvestigationButton } from "@/components/investigations/rerun-investigation-button";
import { SavedInvestigationView } from "@/components/investigations/saved-investigation-view";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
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

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow", { id: run.id })}
        title={run.evidence.service.name}
        description={t("description")}
      />
      <RerunInvestigationButton runId={run.id} />
      <SavedInvestigationView run={run} environment={t("environment", { id: run.environmentId })} locale={locale} />
      <p className="text-sm">
        <Link href="/investigations" className="underline underline-offset-4 hover:text-primary">{t("back")}</Link>
      </p>
    </div>
  );
}
