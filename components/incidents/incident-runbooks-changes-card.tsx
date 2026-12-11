"use client";

import {
  BookOpenCheck,
  ExternalLink,
  GitPullRequestArrow,
  Sparkles,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { Badge } from "@/components/ui/badge";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import type { IncidentLink, IncidentSuggestedRunbook } from "@/types/incident";

export type IncidentRunbooksChangesCardProps = {
  incidentId: number;
  suggestedRunbooks: readonly IncidentSuggestedRunbook[];
  links: readonly IncidentLink[];
};

export function IncidentRunbooksChangesCard({
  incidentId,
  suggestedRunbooks,
  links,
}: IncidentRunbooksChangesCardProps) {
  const t = useTranslations("incidents.suggestedRunbooks");
  const tKinds = useTranslations("runbooks.actionKinds");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const opsLinks = links.filter(
    (link) => link.linkType === "change" || link.linkType === "runbook",
  );

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <div
        className="space-y-4"
        data-testid="incident-suggested-runbooks-card"
      >
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Sparkles className="size-3.5 text-primary" aria-hidden />
            <span>{t("suggestedSectionTitle")}</span>
          </div>

          {suggestedRunbooks.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("suggestedEmpty")}
            </p>
          ) : (
            <ul
              data-testid="incident-suggested-runbooks-list"
              className="divide-y divide-border"
            >
              {suggestedRunbooks.map((rb) => {
                const actionLabel = tKinds.has(rb.actionKind)
                  ? tKinds(rb.actionKind)
                  : rb.actionKind;
                return (
                  <li
                    key={rb.id}
                    data-testid={`incident-suggested-runbook-${rb.id}`}
                    className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <BookOpenCheck
                          className="size-3.5 shrink-0 text-primary"
                          aria-hidden
                        />
                        <span className="font-medium text-foreground text-sm">
                          {rb.name}
                        </span>
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {actionLabel}
                        </Badge>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          v{rb.publishedVersion}
                        </Badge>
                        {rb.requiresApproval ? (
                          <Badge variant="outline" className="text-[10px]">
                            {t("approvalRequired")}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {rb.slug} · {t("matchedBy", { reason: rb.matchReason })}
                      </p>
                    </div>
                    <Link
                      href={`/runbooks?runbookId=${rb.id}&incidentId=${incidentId}`}
                      data-testid={`incident-suggested-runbook-link-${rb.id}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-muted/60"
                    >
                      <span>{t("inspectDryRun")}</span>
                      <ExternalLink className="size-3" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <GitPullRequestArrow className="size-3.5 text-primary" aria-hidden />
            <span>{t("linkedOpsSectionTitle")}</span>
          </div>

          {opsLinks.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("linkedOpsEmpty")}</p>
          ) : (
            <ul
              data-testid="incident-ops-links-list"
              className="divide-y divide-border"
            >
              {opsLinks.map((link) => {
                const isChange = link.linkType === "change";
                const href = isChange
                  ? `/changes?changeId=${link.targetId}`
                  : `/runbooks?runbookId=${link.targetId}&incidentId=${incidentId}`;
                return (
                  <li
                    key={link.id}
                    data-testid={`incident-ops-link-${link.linkType}-${link.targetId}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {isChange ? t("linkTypes.change") : t("linkTypes.runbook")}
                      </Badge>
                      <span className="font-mono font-medium text-foreground">
                        #{link.targetId}
                        {link.targetVersion !== null
                          ? ` (v${link.targetVersion})`
                          : ""}
                      </span>
                      <span className="text-muted-foreground">
                        {formatDateTime(link.createdAt, locale)}
                      </span>
                    </div>
                    <Link
                      href={href}
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <span>{isChange ? t("openChange") : t("openRunbook")}</span>
                      <ExternalLink className="size-3" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3 text-xs">
          <Link
            href="/runbooks"
            className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
          >
            <BookOpenCheck className="size-3.5" aria-hidden />
            {t("browseRunbooks")}
          </Link>
          <Link
            href="/changes"
            className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground hover:underline"
          >
            <GitPullRequestArrow className="size-3.5" aria-hidden />
            {t("openChangeCenter")}
          </Link>
        </div>
      </div>
    </DetailPanel>
  );
}
