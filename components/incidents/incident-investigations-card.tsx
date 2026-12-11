"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ExternalLink,
  FileSearch,
  Link2,
  Lock,
  SquareTerminal,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { linkIncidentInvestigation } from "@/services/incidents";
import { listInvestigations } from "@/services/investigations";
import type { IncidentInvestigationSummary } from "@/types/incident";

export type IncidentInvestigationsCardProps = {
  incidentId: number;
  resourceId: number | null;
  linkedInvestigations: IncidentInvestigationSummary[];
  canMutate: boolean;
  onLinked: () => void;
};

export function IncidentInvestigationsCard({
  incidentId,
  resourceId,
  linkedInvestigations,
  canMutate,
  onLinked,
}: IncidentInvestigationsCardProps) {
  const t = useTranslations("incidents.investigations");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const operatorSession = useOperatorSession();
  const investigationsEnabled =
    !operatorSession.provided ||
    operatorSession.features.deploymentInvestigation === true;

  const [selectedRunId, setSelectedRunId] = useState("");
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sharedQuery = useQuery({
    queryKey: ["shared-investigations-for-incident"],
    queryFn: () => listInvestigations("shared"),
    enabled: canMutate && investigationsEnabled,
    retry: false,
  });

  const linkedIds = new Set(linkedInvestigations.map((item) => item.id));
  const availableRuns = (sharedQuery.data ?? []).filter(
    (run) => run.visibility === "shared" && !linkedIds.has(run.id),
  );

  async function handleLink() {
    const runId = Number(selectedRunId);
    if (!Number.isSafeInteger(runId) || runId <= 0) return;
    setError(null);
    setLinking(true);
    try {
      await linkIncidentInvestigation(incidentId, runId);
      setSelectedRunId("");
      onLinked();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setLinking(false);
    }
  }

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <div className="space-y-3" data-testid="incident-investigations-card">
        {linkedInvestigations.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {linkedInvestigations.map((inv) => (
              <li
                key={inv.id}
                data-testid={`incident-linked-investigation-${inv.id}`}
                className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                {inv.restricted ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Lock className="size-3.5" aria-hidden />
                    {t("restricted", { id: inv.id })}
                  </span>
                ) : (
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileSearch
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden
                      />
                      <Link
                        href={`/investigations/${inv.id}`}
                        className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
                      >
                        {t("runLabel", { id: inv.id })}
                      </Link>
                      {inv.visibility ? (
                        <Badge variant="outline" className="text-[10px]">
                          {inv.visibility}
                        </Badge>
                      ) : null}
                    </div>
                    {inv.conclusion ? (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {inv.conclusion}
                      </p>
                    ) : null}
                    <p className="text-[11px] text-muted-foreground">
                      {[
                        inv.authorLabel,
                        inv.capturedAt
                          ? formatDateTime(inv.capturedAt, locale)
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                )}
                {!inv.restricted ? (
                  <Link
                    href={`/investigations/${inv.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline shrink-0"
                  >
                    {t("openInvestigation")}
                    <ExternalLink className="size-3" aria-hidden />
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canMutate && investigationsEnabled ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <select
              aria-label={t("selectLabel")}
              data-testid="incident-link-investigation-select"
              value={selectedRunId}
              onChange={(e) => setSelectedRunId(e.target.value)}
              disabled={linking}
              className="h-8 min-w-[200px] flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("selectPlaceholder")}</option>
              {availableRuns.map((run) => (
                <option key={run.id} value={String(run.id)}>
                  #{run.id} · {run.evidence?.service?.name ?? `Service #${run.serviceId}`}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              disabled={!selectedRunId || linking}
              data-testid="incident-link-investigation-button"
              onClick={() => void handleLink()}
            >
              <Link2 className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={linking}
                idle={t("linkButton")}
                pendingLabel={t("linking")}
              />
            </Button>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3 text-xs">
          <Link
            href={resourceId ? `/query?targetId=${resourceId}` : "/query"}
            data-testid="incident-query-workbench-handoff"
            className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
          >
            <SquareTerminal className="size-3.5" aria-hidden />
            {t("openQueryWorkbench")}
          </Link>
          <Link
            href="/investigations"
            className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground hover:underline"
          >
            <FileSearch className="size-3.5" aria-hidden />
            {t("browseInvestigations")}
          </Link>
        </div>
      </div>
    </DetailPanel>
  );
}
