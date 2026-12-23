import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Compass, Settings2 } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { Link } from "@/lib/link";
import { useSearchParams } from "@/lib/router";
import { cn } from "@/lib/utils";
import { listInvestigations } from "@/services/investigations";
import type { InvestigationScope } from "@/types/investigation";

const SCOPES: InvestigationScope[] = ["all", "personal", "shared"];

function parseScope(raw: string | null): InvestigationScope {
  if (raw === "personal" || raw === "shared" || raw === "all") {
    return raw;
  }
  return "all";
}

export default function InvestigationsPage() {
  const t = useTranslations("pages.investigations");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const searchParams = useSearchParams();
  const scope = parseScope(searchParams.get("scope"));
  const session = useOperatorSession();

  const featureEnabled =
    !session.provided ||
    session.features.deploymentInvestigation === true;
  const isAdmin = !session.loading && session.identity?.role === "admin";

  const query = useQuery({
    queryKey: ["investigations", scope],
    enabled: !session.loading && featureEnabled,
    placeholderData: keepPreviousData,
    queryFn: () => listInvestigations(scope),
  });

  if (session.loading) {
    return <ConsoleLoading />;
  }

  if (!featureEnabled) {
    return (
      <div className="space-y-6" data-testid="investigations-feature-disabled">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
        />
        <EmptyState
          icon={<Compass className="size-5" aria-hidden />}
          title={t("featureDisabledTitle")}
          description={t("featureDisabledDescription")}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {isAdmin ? (
                <Link
                  href="/settings/onboarding"
                  data-testid="investigations-onboarding-link"
                  className={buttonVariants({ size: "sm" })}
                >
                  <Settings2 className="mr-1.5 size-3.5" aria-hidden />
                  {t("goToOnboarding")}
                </Link>
              ) : null}
              <Link
                href="/resources"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                {t("browseResources")}
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  if (query.isError) {
    throw query.error;
  }
  if (query.isPending || !query.data) {
    return <ConsoleLoading />;
  }

  const runs = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
      />
      <nav aria-label={t("scopeLabel")} className="flex flex-wrap items-center">
        <SlidingSegmentedControl activeKey={scope} className="flex-wrap gap-0.5">
          {SCOPES.map((option) => {
            const active = option === scope;
            const href =
              option === "all"
                ? "/investigations"
                : `/investigations?scope=${option}`;
            return (
              <Link
                key={option}
                href={href}
                data-segment-key={option}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "ch-interactive relative z-10 rounded-md px-3 py-1 text-sm font-medium",
                  active
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`scopes.${option}`)}
              </Link>
            );
          })}
        </SlidingSegmentedControl>
      </nav>
      {runs.length === 0 ? (
        <EmptyState
          icon={<Compass className="size-5" aria-hidden />}
          title={t("emptyTitle")}
          description={t("empty")}
          action={
            <Link
              href="/resources"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {t("browseResources")}
            </Link>
          }
        />
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {runs.map((run) => {
            const visibility =
              run.visibility === "shared" ? "shared" : "personal";
            return (
              <li
                key={run.id}
                className="space-y-1 p-3 transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/investigations/${run.id}`}
                      className="font-semibold underline underline-offset-4 hover:text-primary"
                    >
                      {run.evidence.service.name} ·{" "}
                      {run.evidence.selected?.eventId ?? t("noDeployment")}
                    </Link>
                    <Badge
                      variant={
                        visibility === "shared" ? "secondary" : "outline"
                      }
                    >
                      {t(`visibility.${visibility}`)}
                    </Badge>
                    {run.authorLabel ? (
                      <span className="text-xs text-muted-foreground">
                        {t("author", { author: run.authorLabel })}
                      </span>
                    ) : null}
                  </div>
                  <time
                    className="text-xs text-muted-foreground tabular-nums"
                    dateTime={run.capturedAt}
                  >
                    {formatDateTime(run.capturedAt, locale)}
                  </time>
                </div>
                <p className="text-sm text-muted-foreground">
                  {run.conclusion}
                </p>
                {run.parentRunId ? (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t("rerunOf", { id: run.parentRunId })}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
