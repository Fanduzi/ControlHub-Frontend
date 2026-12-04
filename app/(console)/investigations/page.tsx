import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/blocks/page-header";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { listInvestigations } from "@/services/investigations";
import type { InvestigationScope } from "@/types/investigation";

const SCOPES: InvestigationScope[] = ["all", "personal", "shared"];

type Props = {
  searchParams?: Promise<{ scope?: string | string[] }>;
};

function parseScope(raw: string | string[] | undefined): InvestigationScope {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === "personal" || value === "shared" || value === "all") {
    return value;
  }
  return "all";
}

export default async function InvestigationsPage({ searchParams }: Props = {}) {
  const t = await getTranslations("pages.investigations");
  const localeValue = await getLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const resolvedParams = searchParams ? await searchParams : undefined;
  const scope = parseScope(resolvedParams?.scope);
  const runs = await listInvestigations(scope);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("eyebrow")} title={t("title")} description={t("description")} />
      <nav aria-label={t("scopeLabel")} className="flex flex-wrap items-center gap-2">
        {SCOPES.map((option) => {
          const active = option === scope;
          const href = option === "all" ? "/investigations" : `/investigations?scope=${option}`;
          return (
            <Link
              key={option}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-md border px-3 py-1 text-sm font-medium transition-colors",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t(`scopes.${option}`)}
            </Link>
          );
        })}
      </nav>
      {runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {runs.map((run) => {
            const visibility = run.visibility === "shared" ? "shared" : "personal";
            return (
              <li key={run.id} className="space-y-1 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/investigations/${run.id}`} className="font-semibold underline underline-offset-4">
                      {run.evidence.service.name} · {run.evidence.selected?.eventId ?? t("noDeployment")}
                    </Link>
                    <Badge variant={visibility === "shared" ? "secondary" : "outline"}>
                      {t(`visibility.${visibility}`)}
                    </Badge>
                    {run.authorLabel ? (
                      <span className="text-xs text-muted-foreground">{t("author", { author: run.authorLabel })}</span>
                    ) : null}
                  </div>
                  <time className="text-xs text-muted-foreground" dateTime={run.capturedAt}>{formatDateTime(run.capturedAt, locale)}</time>
                </div>
                <p className="text-sm text-muted-foreground">{run.conclusion}</p>
                {run.parentRunId ? <p className="text-xs text-muted-foreground">{t("rerunOf", { id: run.parentRunId })}</p> : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
