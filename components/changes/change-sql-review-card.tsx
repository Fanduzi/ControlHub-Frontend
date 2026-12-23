"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  FileCode2,
  ShieldAlert,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import type { ChangeRequest } from "@/types/change";
import type { ChangeSQLExecutionPlan } from "@/types/sql-execution";
import { SqlPrecheckRiskBadge } from "./change-sql-precheck-views";
import { SqlExecModeBadge } from "./sql-execution/sql-exec-badges";

export type ChangeSqlReviewCardProps = {
  change: ChangeRequest;
  latestExecutionPlan?: ChangeSQLExecutionPlan | null;
};

export function ChangeSqlReviewCard({
  change,
  latestExecutionPlan = null,
}: ChangeSqlReviewCardProps) {
  const t = useTranslations("changes.detail.sqlReview");
  const tPrecheck = useTranslations("changes.detail.sqlPrecheck");
  const [copied, setCopied] = useState(false);

  const isSqlChange =
    change.changeType === "database_ddl" ||
    change.changeType === "database_dml" ||
    change.executionKind === "managed_sql" ||
    Boolean(change.latestSqlPrecheck) ||
    Boolean(change.latestSqlExecutionPlan) ||
    Boolean(latestExecutionPlan);

  if (!isSqlChange) return null;

  const precheck = change.latestSqlPrecheck ?? null;
  const planSummary = change.latestSqlExecutionPlan ?? null;

  const fullPlanSteps =
    latestExecutionPlan?.renderedSteps
      ?.map((step) => step.renderedSql.trim())
      .filter(Boolean) ?? [];
  const summaryPlanSteps =
    planSummary?.renderedSteps?.map((step) => step.trim()).filter(Boolean) ?? [];

  const compiledSteps =
    fullPlanSteps.length > 0 ? fullPlanSteps : summaryPlanSteps;
  const compiledSql = compiledSteps.join("\n\n");
  const precheckSql = (precheck?.sqlText || precheck?.sqlPreview || "").trim();

  const primarySql = compiledSql || precheckSql;
  const isCompiledSource = Boolean(compiledSql);
  const planId = latestExecutionPlan?.id ?? planSummary?.id ?? null;
  const planSha = latestExecutionPlan?.planSha256 ?? planSummary?.planSha256 ?? null;
  const executionMode =
    latestExecutionPlan?.executionMode ?? planSummary?.executionMode ?? null;
  const databaseName =
    latestExecutionPlan?.databaseName ||
    planSummary?.databaseName ||
    precheck?.databaseName ||
    "";
  const schemaName =
    latestExecutionPlan?.schemaName ||
    planSummary?.schemaName ||
    precheck?.schemaName ||
    "";
  const targetLabel =
    change.resourceDisplayName ||
    change.resourceName ||
    (change.resourceId ? `#${change.resourceId}` : null);
  const isProduction =
    (change.environmentTier ?? "").trim().toLowerCase() === "production";
  const isSpecStale = Boolean(
    precheck?.changeSpecSha256 &&
      change.specSha256 &&
      precheck.changeSpecSha256 !== change.specSha256,
  );

  async function handleCopy() {
    if (!primarySql) return;
    const ok = await copyToClipboard(primarySql);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section
      data-testid="change-sql-review-card"
      className="space-y-3 rounded-lg border border-primary/35 bg-card p-3.5 text-xs shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <FileCode2 className="size-4 text-primary" aria-hidden />
          <h3 className="text-sm font-semibold text-foreground">
            {t("title")}
          </h3>
          {executionMode ? <SqlExecModeBadge mode={executionMode} /> : null}
          {precheck ? (
            <SqlPrecheckRiskBadge riskLevel={precheck.riskLevel} />
          ) : null}
          {precheck ? (
            <Badge variant="outline" className="font-mono text-[10px]">
              {precheck.engine}
            </Badge>
          ) : null}
        </div>
        {primarySql ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="change-sql-review-copy"
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <Check className="mr-1 size-3 text-emerald-600" aria-hidden />
            ) : (
              <Copy className="mr-1 size-3" aria-hidden />
            )}
            {copied ? t("copiedSql") : t("copySql")}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        {targetLabel ? (
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Database className="size-3 text-primary" aria-hidden />
            {targetLabel}
          </span>
        ) : null}
        {databaseName ? (
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
            {databaseName}
            {schemaName ? `.${schemaName}` : ""}
          </span>
        ) : null}
        {change.environmentName ? (
          <Badge
            variant="outline"
            className={
              isProduction
                ? "border-rose-500/50 bg-rose-500/12 text-[10px] font-semibold text-rose-700 dark:text-rose-300"
                : "text-[10px]"
            }
          >
            {change.environmentName}
          </Badge>
        ) : null}
        {precheck ? (
          <span className="tabular-nums">
            {t("findingsSummary", {
              count: precheck.findingCount,
              statements: precheck.statementCount,
            })}
          </span>
        ) : null}
        {planId && planSha ? (
          <span className="font-mono">
            {t("planRef", { id: planId, sha: planSha.slice(0, 12) })}
          </span>
        ) : null}
      </div>

      {isSpecStale ? (
        <div
          role="status"
          data-testid="change-sql-review-stale"
          className="flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{t("specStaleWarning")}</span>
        </div>
      ) : null}

      {primarySql ? (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">
            {isCompiledSource && planId
              ? t("compiledSqlSource", { id: planId })
              : precheck
                ? t("precheckSqlSource", { id: precheck.id })
                : tPrecheck("attachedSqlLabel")}
          </p>
          <pre
            data-testid="change-sql-review-payload"
            className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-2.5 font-mono text-xs leading-relaxed text-foreground"
          >
            <code>{primarySql}</code>
          </pre>
        </div>
      ) : (
        <div
          role="alert"
          data-testid="change-sql-review-missing"
          className="flex items-start gap-2 rounded-md border border-destructive/45 bg-destructive/10 px-3 py-2.5 text-xs font-medium text-destructive"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{t("missingSqlBanner")}</span>
        </div>
      )}
    </section>
  );
}
