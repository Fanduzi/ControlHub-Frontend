import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/blocks/page-header";
import { formatDateTime } from "@/lib/format";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { listInvestigations } from "@/services/investigations";

export default async function InvestigationsPage() {
  const t = await getTranslations("pages.investigations");
  const localeValue = await getLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const runs = await listInvestigations();

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("eyebrow")} title={t("title")} description={t("description")} />
      {runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {runs.map((run) => (
            <li key={run.id} className="space-y-1 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/investigations/${run.id}`} className="font-semibold underline underline-offset-4">
                  {run.evidence.service.name} · {run.evidence.selected?.eventId ?? t("noDeployment")}
                </Link>
                <time className="text-xs text-muted-foreground" dateTime={run.capturedAt}>{formatDateTime(run.capturedAt, locale)}</time>
              </div>
              <p className="text-sm text-muted-foreground">{run.conclusion}</p>
              {run.parentRunId ? <p className="text-xs text-muted-foreground">{t("rerunOf", { id: run.parentRunId })}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
