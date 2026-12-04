import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { ErrorRateEvidence } from "@/components/resources/error-rate-evidence";
import { LatencyEvidence } from "@/components/resources/latency-evidence";
import { Badge } from "@/components/ui/badge";
import type { AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { SavedInvestigationRun } from "@/types/investigation";

type Props = {
  run: SavedInvestigationRun;
  environment: string;
  locale: AppLocale;
};

const KNOWN_EXECUTION_STATUSES = new Set(["succeeded", "failed", "timeout", "cancelled"]);

export async function SavedInvestigationView({ run, environment, locale }: Props) {
  const t = await getTranslations("pages.investigationDetail");
  const format = (value: string) => formatDateTime(value, locale);
  const evidence = run.evidence;
  const selected = evidence.selected;
  const visibility = run.visibility === "shared" ? "shared" : "personal";
  const canShowPrivateExecution = !run.execution?.ownerOnlyRedacted && run.ownedByCaller !== false;
  const formatExecutionStatus = (status: string) =>
    KNOWN_EXECUTION_STATUSES.has(status) ? t(`executionStatus.${status}`) : status;

  return (
    <div className="space-y-4">
      <DetailPanel title={t("snapshot")} description={t("immutable")}>
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <p>
              <time dateTime={run.capturedAt} className="tabular-nums">{t("captured", { at: format(run.capturedAt) })}</time>{" · "}
              {t("scope", { environment, service: evidence.service.name })}
            </p>
            <Badge variant={visibility === "shared" ? "secondary" : "outline"}>
              {t(`visibility.${visibility}`)}
            </Badge>
            {run.authorLabel ? <span>{t("author", { author: run.authorLabel })}</span> : null}
          </div>
          {run.parentRunId ? (
            <p className="text-muted-foreground">
              {t("rerunOf")}{" "}
              <Link href={`/investigations/${run.parentRunId}`} className="tabular-nums underline underline-offset-4 hover:text-primary">#{run.parentRunId}</Link>
            </p>
          ) : null}
          <div className="rounded-md border border-border p-3">
            <h3 className="font-semibold">{t("conclusion")}</h3>
            <p className="whitespace-pre-wrap">{run.conclusion}</p>
          </div>
          {selected ? (
            <div className="space-y-1 rounded-md border border-border p-3">
              <h3 className="font-semibold">{t("deployment")}</h3>
              <p><time dateTime={selected.deployedAt} className="tabular-nums">{format(selected.deployedAt)}</time>{" · "}<span className="font-mono text-xs tabular-nums">{selected.eventId}</span></p>
              <a href={selected.sourceUrl} className="text-primary underline underline-offset-4 hover:text-primary/80">{t("source")}</a>
            </div>
          ) : null}
          {run.execution ? (
            <div className="space-y-1 rounded-md border border-border p-3">
              <h3 className="font-semibold">{t("execution")}</h3>
              {canShowPrivateExecution && run.execution.executionId ? (
                <p className="font-mono text-xs tabular-nums">#{run.execution.executionId}</p>
              ) : null}
              {run.execution.summary ? (
                <p className="text-muted-foreground tabular-nums">
                  <Link href={`/resources/${run.execution.summary.targetId}`} className="text-primary underline underline-offset-4 hover:text-primary/80">
                    {run.execution.summary.targetName || `#${run.execution.summary.targetId}`}
                  </Link>
                  {" · "}
                  {t("executionSummary", {
                    engine: run.execution.summary.engine,
                    status: formatExecutionStatus(run.execution.summary.status),
                    rowCount: run.execution.summary.rowCount,
                  })}
                  {" · "}
                  <time dateTime={run.execution.summary.recordedAt} className="tabular-nums">{format(run.execution.summary.recordedAt)}</time>
                </p>
              ) : null}
              {run.execution.ownerOnlyRedacted ? (
                <p className="text-muted-foreground">{t("executionRedacted")}</p>
              ) : null}
              {canShowPrivateExecution && run.execution.lockEvidence ? (
                <div className="space-y-1">
                  <p className="text-muted-foreground tabular-nums">
                    {t(`lock.${run.execution.lockEvidence.status}`, { at: format(run.execution.lockEvidence.recordedAt) })}
                  </p>
                  {run.execution.lockEvidence.wait ? (
                    <p className="text-muted-foreground tabular-nums">
                      <time dateTime={run.execution.lockEvidence.wait.observedAt} className="tabular-nums">
                        {t("lockDetail", {
                          at: format(run.execution.lockEvidence.wait.observedAt),
                          sessions: run.execution.lockEvidence.wait.blockingSessions,
                        })}
                      </time>
                    </p>
                  ) : null}
                  <Link href={`/resources/${run.execution.lockEvidence.targetId}`} className="text-primary underline underline-offset-4 hover:text-primary/80">
                    {t("databaseEvidence")}
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="space-y-2">
            <h3 className="font-semibold">{t("dependencies")}</h3>
            {evidence.dependencies.length === 0 ? (
              <p>{t("noDependencies")}</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {evidence.dependencies.map((dependency) => (
                  <li key={dependency.resourceId} className="flex flex-wrap items-baseline justify-between gap-2 p-3 transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45">
                    <Link href={`/resources/${dependency.resourceId}`} className="font-semibold underline underline-offset-4 hover:text-primary">{dependency.name}</Link>
                    <span className={dependency.freshness === "current" ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300"}>
                      {t(`freshness.${dependency.freshness}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {evidence.latency && selected
            ? await LatencyEvidence({ latency: evidence.latency, deployedAt: selected.deployedAt, locale })
            : null}
          {evidence.errorRate && selected
            ? await ErrorRateEvidence({ errorRate: evidence.errorRate, deployedAt: selected.deployedAt, locale })
            : null}
        </div>
      </DetailPanel>
    </div>
  );
}
