"use client";

import { Lock, ShieldAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { formatBytes } from "@/components/db-diagnostics/db-diag-badges";
import { Badge } from "@/components/ui/badge";
import type { ChangeSQLExecutionPlan } from "@/types/sql-execution";
import {
  SqlExecAuditVerdictBadge,
  SqlExecModeBadge,
} from "./sql-exec-badges";

export function SqlExecPlanSummary({
  plan,
}: {
  plan: ChangeSQLExecutionPlan;
}) {
  const t = useTranslations("sqlExecution.plan");
  const tAudit = useTranslations("sqlExecution.audit");

  return (
    <div
      data-testid="sql-exec-latest-plan"
      className="space-y-3 rounded-md border border-border bg-muted/20 p-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-foreground">
          {t("latestPlanTitle", { id: plan.id })}
        </span>
        <SqlExecModeBadge mode={plan.executionMode} />
        <Badge variant="outline" className="font-mono text-[10px]">
          {plan.serverFlavor} {plan.engineVersion}
        </Badge>
        <Badge variant="secondary" className="font-mono text-[10px]">
          {t("policyVersionLabel", {
            id: plan.execCredentialId,
            version: plan.execCredentialPolicyVersion,
          })}
        </Badge>
      </div>

      <div className="space-y-1 font-mono text-[11px] text-muted-foreground">
        <div>
          <span className="font-sans font-medium text-foreground">
            {t("planShaLabel")}:{" "}
          </span>
          <code data-testid="sql-exec-plan-sha256" className="break-all">
            {plan.planSha256}
          </code>
        </div>
        <div>
          <span className="font-sans font-medium text-foreground">
            {t("targetLabel")}:{" "}
          </span>
          {plan.databaseName}
          {plan.schemaName ? `.${plan.schemaName}` : ""} ·{" "}
          {plan.targetEnvironmentTier}
        </div>
        <div data-testid="sql-exec-plan-bounds-summary">
          {plan.executionMode === "pg_repack" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span data-testid="sql-exec-plan-repack-bounds">
                {t("boundsSummaryPgRepack", {
                  waitTimeout: plan.bounds.pgRepackOptions?.waitTimeoutSec ?? 60,
                  jobs: plan.bounds.pgRepackOptions?.jobs ?? 1,
                  scope: plan.bounds.pgRepackOptions?.onlyIndexes
                    ? t("repackScopeOnlyIndexes")
                    : t("repackScopeTableAndIndexes"),
                })}
              </span>
              {plan.renderedSteps[0]?.objectName ? (
                <Badge variant="outline" className="font-mono text-[10px]">
                  {plan.renderedSteps[0].objectName}
                </Badge>
              ) : null}
              <Badge
                variant="outline"
                data-testid="sql-exec-plan-summary-no-kill-badge"
                className="gap-1 border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-800 dark:text-emerald-300"
              >
                <Lock className="size-3" aria-hidden />
                {t("repackNoKillBackendLockedBadge")}
              </Badge>
            </div>
          ) : plan.executionMode === "throttled_archive" &&
            plan.bounds.archiveOptions ? (
            <div
              data-testid="sql-exec-plan-archive-bounds"
              className="space-y-1.5"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {plan.bounds.archiveOptions.archiveAction === "purge" ? (
                  <Badge
                    variant="outline"
                    data-testid="sql-exec-plan-archive-purge-badge"
                    className="border-rose-500/50 bg-rose-500/12 font-sans text-[10px] font-semibold text-rose-800 dark:text-rose-200"
                  >
                    {t("archiveActionPurgeBadge")}
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    data-testid="sql-exec-plan-archive-dest-badge"
                    className="border-purple-500/45 bg-purple-500/10 font-mono text-[10px] text-purple-800 dark:text-purple-200"
                  >
                    {t("archiveDestinationBadge", {
                      target:
                        plan.bounds.archiveOptions.archiveTargetTable || "—",
                    })}
                  </Badge>
                )}
                <Badge variant="outline" className="font-mono text-[10px]">
                  {plan.bounds.archiveOptions.tableName} (PK:{" "}
                  {plan.bounds.archiveOptions.pkColumn || "id"})
                </Badge>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {t("archiveEstimatedRowsBadge", {
                    rows: plan.bounds.archiveOptions.estimatedRows.toLocaleString(),
                  })}
                </Badge>
                {plan.bounds.archiveOptions.indexUsed ? (
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {t("archiveIndexUsedBadge", {
                      index: plan.bounds.archiveOptions.indexUsed,
                    })}
                  </Badge>
                ) : null}
              </div>
              <div>
                {t("boundsSummaryArchiveAimd", {
                  minBatch: plan.bounds.archiveOptions.minBatchSize,
                  maxBatch: plan.bounds.archiveOptions.maxBatchSize,
                  latency: plan.bounds.archiveOptions.targetBatchLatencyMs,
                  threads: plan.bounds.archiveOptions.maxThreadsRunning,
                  lag: plan.bounds.maxLagMs,
                })}
              </div>
            </div>
          ) : plan.executionMode === "ghost_orphan_cleanup" &&
            plan.bounds.ghostOrphanCleanupOptions ? (
            <div
              data-testid="sql-exec-plan-ghost-cleanup-bounds"
              className="space-y-1.5"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {t("ghostCleanupCountBadge", {
                    count: plan.bounds.ghostOrphanCleanupOptions.tables.length,
                  })}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-700 dark:text-emerald-300"
                >
                  {t("ghostCleanupReclaimableBadge", {
                    bytes: formatBytes(
                      plan.bounds.ghostOrphanCleanupOptions
                        .totalReclaimableBytes,
                    ),
                  })}
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {t("ghostCleanupCooldownBadge", {
                    hours:
                      plan.bounds.ghostOrphanCleanupOptions.minCooldownHours,
                  })}
                </Badge>
                <Badge variant="outline" className="font-sans text-[10px]">
                  {plan.bounds.ghostOrphanCleanupOptions.drainLargeTables
                    ? t("ghostCleanupPreDrainOn", {
                        batch:
                          plan.bounds.ghostOrphanCleanupOptions.drainBatchSize,
                        sleep:
                          plan.bounds.ghostOrphanCleanupOptions.drainSleepMs,
                      })
                    : t("ghostCleanupPreDrainOff")}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-1">
                {plan.bounds.ghostOrphanCleanupOptions.tables.map((tbl) => (
                  <Badge
                    key={`${tbl.databaseName}.${tbl.tableName}`}
                    variant="outline"
                    className="font-mono text-[10px]"
                  >
                    {tbl.databaseName}.{tbl.tableName} ({formatBytes(tbl.sizeBytes)}
                    {tbl.requiresPreDrain ? ` · ${t("ghostCleanupPreDrainTag")}` : ""})
                  </Badge>
                ))}
              </div>
            </div>
          ) : plan.executionMode === "dml_single_tx" ||
            (plan.bounds.batchSize <= 0 && plan.bounds.maxLagMs <= 0) ? (
            t("boundsSummarySingleTx", {
              maxRows: plan.bounds.maxAffectedRows,
              timeout: plan.bounds.statementTimeoutSec,
            })
          ) : (
            t("boundsSummary", {
              maxRows: plan.bounds.maxAffectedRows,
              timeout: plan.bounds.statementTimeoutSec,
              batch: plan.bounds.batchSize,
              lag: plan.bounds.maxLagMs,
            })
          )}
        </div>
      </div>

      {plan.externalAudit ? (
        <div
          data-testid="sql-exec-external-audit"
          className="space-y-1.5 rounded-md border border-border bg-background p-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <ShieldAlert className="size-3.5 text-primary" aria-hidden />
            <span className="font-semibold text-foreground">
              {tAudit("title")} ({plan.externalAudit.provider})
            </span>
            <SqlExecAuditVerdictBadge audit={plan.externalAudit} />
            {plan.externalAudit.preset ? (
              <Badge variant="outline" className="font-mono text-[10px]">
                {tAudit("presetLabel", {
                  preset: plan.externalAudit.preset,
                })}
              </Badge>
            ) : null}
          </div>
          {plan.externalAudit.summary ? (
            <p className="text-[11px] text-muted-foreground">
              {tAudit("summaryCounts", {
                statements: plan.externalAudit.summary.statements,
                blockers: plan.externalAudit.summary.blockers,
                warnings: plan.externalAudit.summary.warnings,
                notices: plan.externalAudit.summary.notices,
              })}
            </p>
          ) : null}
          {plan.externalAudit.findings &&
          plan.externalAudit.findings.length > 0 ? (
            <ul className="space-y-1 pt-1">
              {plan.externalAudit.findings.map((finding, idx) => (
                <li
                  key={`${finding.ruleId}-${idx}`}
                  className="rounded border border-border/70 bg-muted/20 px-2 py-1 text-[11px]"
                >
                  <span className="font-mono font-semibold text-foreground">
                    [{finding.level}] {finding.ruleId}:
                  </span>{" "}
                  <span className="text-foreground">{finding.message}</span>
                  {finding.suggestion ? (
                    <p className="mt-0.5 text-muted-foreground">
                      {finding.suggestion}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {plan.externalAudit.truncated ? (
            <p className="text-[11px] text-muted-foreground">
              {tAudit("truncatedNotice")}
            </p>
          ) : null}
        </div>
      ) : null}

      <div data-testid="sql-exec-plan-rendered-steps" className="space-y-1.5">
        <p className="font-medium text-foreground">
          {t("renderedStepsTitle", {
            count: plan.renderedSteps.length,
          })}
        </p>
        {plan.renderedSteps.map((step) => (
          <div
            key={step.ordinal}
            className="space-y-1 rounded-md border border-border/70 bg-background p-2"
          >
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <Badge variant="outline" className="text-[10px]">
                #{step.ordinal}
              </Badge>
              <span>
                {step.databaseName}
                {step.schemaName ? `.${step.schemaName}` : ""}.{step.tableName}
              </span>
              {step.algorithmClause ? (
                <Badge variant="secondary" className="text-[10px]">
                  {step.algorithmClause}
                </Badge>
              ) : null}
              {step.lockClause ? (
                <Badge variant="secondary" className="text-[10px]">
                  {step.lockClause}
                </Badge>
              ) : null}
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-muted/40 p-2 font-mono text-[11px] text-foreground">
              {step.renderedSql}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}
