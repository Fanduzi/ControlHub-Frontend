"use client";

import { lazy, Suspense, useState } from "react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { copyToClipboard } from "@/lib/clipboard";
import type { ChangeRequest } from "@/types/change";
import type { ChangeSQLExecutionPlanSummary } from "@/types/change-sql-precheck";
import type { ChangeSQLExecutionPlan } from "@/types/sql-execution";
import { SqlPrecheckRiskBadge } from "./change-sql-precheck-views";
import { SqlExecModeBadge } from "./sql-execution/sql-exec-badges";

const ChangePreflightPanel = lazy(() => import("./change-preflight-panel"));

export type ResolvedChangeSqlPlanState = {
  currentFullPlan: ChangeSQLExecutionPlan | null;
  currentPlanSummary: ChangeSQLExecutionPlanSummary | null;
  hasCurrentPlan: boolean;
  isPlanSuperseded: boolean;
  supersededPlanId: number | null;
};

export function isExecutionPlanCurrentForChange(
  change: Pick<ChangeRequest, "specSha256" | "latestSqlPrecheck">,
  plan:
    | {
        id: number;
        precheckId?: number | null;
        changeSpecSha256?: string | null;
      }
    | null
    | undefined,
): boolean {
  if (!plan) return false;
  const precheck = change.latestSqlPrecheck ?? null;
  if (!precheck || precheck.id <= 0) return false;
  if (
    typeof plan.precheckId === "number" &&
    plan.precheckId > 0 &&
    plan.precheckId !== precheck.id
  ) {
    return false;
  }
  if (
    plan.changeSpecSha256 &&
    change.specSha256 &&
    plan.changeSpecSha256 !== change.specSha256
  ) {
    return false;
  }
  if (
    precheck.changeSpecSha256 &&
    change.specSha256 &&
    precheck.changeSpecSha256 !== change.specSha256
  ) {
    return false;
  }
  return true;
}

export function resolveCurrentExecutionPlan(
  change: Pick<
    ChangeRequest,
    "specSha256" | "latestSqlPrecheck" | "latestSqlExecutionPlan"
  >,
  latestExecutionPlan: ChangeSQLExecutionPlan | null = null,
): ResolvedChangeSqlPlanState {
  const fullPlan = latestExecutionPlan ?? null;
  const planSummary = change.latestSqlExecutionPlan ?? null;

  if (!fullPlan && !planSummary) {
    return {
      currentFullPlan: null,
      currentPlanSummary: null,
      hasCurrentPlan: false,
      isPlanSuperseded: false,
      supersededPlanId: null,
    };
  }

  if (fullPlan && planSummary) {
    if (fullPlan.id === planSummary.id) {
      const current = isExecutionPlanCurrentForChange(change, fullPlan);
      return current
        ? {
            currentFullPlan: fullPlan,
            currentPlanSummary: planSummary,
            hasCurrentPlan: true,
            isPlanSuperseded: false,
            supersededPlanId: null,
          }
        : {
            currentFullPlan: null,
            currentPlanSummary: null,
            hasCurrentPlan: false,
            isPlanSuperseded: true,
            supersededPlanId: fullPlan.id,
          };
    }
    if (fullPlan.id > planSummary.id) {
      const current = isExecutionPlanCurrentForChange(change, fullPlan);
      return current
        ? {
            currentFullPlan: fullPlan,
            currentPlanSummary: null,
            hasCurrentPlan: true,
            isPlanSuperseded: false,
            supersededPlanId: null,
          }
        : {
            currentFullPlan: null,
            currentPlanSummary: null,
            hasCurrentPlan: false,
            isPlanSuperseded: true,
            supersededPlanId: fullPlan.id,
          };
    }
    const current = isExecutionPlanCurrentForChange(change, planSummary);
    return current
      ? {
          currentFullPlan: null,
          currentPlanSummary: planSummary,
          hasCurrentPlan: true,
          isPlanSuperseded: false,
          supersededPlanId: null,
        }
      : {
          currentFullPlan: null,
          currentPlanSummary: null,
          hasCurrentPlan: false,
          isPlanSuperseded: true,
          supersededPlanId: planSummary.id,
        };
  }

  if (fullPlan) {
    const current = isExecutionPlanCurrentForChange(change, fullPlan);
    return current
      ? {
          currentFullPlan: fullPlan,
          currentPlanSummary: null,
          hasCurrentPlan: true,
          isPlanSuperseded: false,
          supersededPlanId: null,
        }
      : {
          currentFullPlan: null,
          currentPlanSummary: null,
          hasCurrentPlan: false,
          isPlanSuperseded: true,
          supersededPlanId: fullPlan.id,
        };
  }

  const current = isExecutionPlanCurrentForChange(change, planSummary);
  return current
    ? {
        currentFullPlan: null,
        currentPlanSummary: planSummary,
        hasCurrentPlan: true,
        isPlanSuperseded: false,
        supersededPlanId: null,
      }
    : {
        currentFullPlan: null,
        currentPlanSummary: null,
        hasCurrentPlan: false,
        isPlanSuperseded: true,
        supersededPlanId: planSummary!.id,
      };
}

export type ChangeSqlReviewCardProps = {
  change: ChangeRequest;
  latestExecutionPlan?: ChangeSQLExecutionPlan | null;
  canMutate?: boolean;
};

export function ChangeSqlReviewCard({
  change,
  latestExecutionPlan = null,
  canMutate,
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

  const preflightSlot = (
    <Suspense fallback={<Skeleton className="h-24 w-full rounded-lg" />}>
      <ChangePreflightPanel change={change} canMutate={canMutate} />
    </Suspense>
  );

  if (!isSqlChange) {
    return preflightSlot;
  }

  const precheck = change.latestSqlPrecheck ?? null;
  const planState = resolveCurrentExecutionPlan(change, latestExecutionPlan);
  const activeFullPlan = planState.currentFullPlan;
  const activePlanSummary = planState.currentPlanSummary;

  const fullPlanSteps =
    activeFullPlan?.renderedSteps
      ?.map((step) => step.renderedSql.trim())
      .filter(Boolean) ?? [];
  const summaryPlanSteps =
    activePlanSummary?.renderedSteps?.map((step) => step.trim()).filter(Boolean) ??
    [];

  const compiledSteps =
    fullPlanSteps.length > 0 ? fullPlanSteps : summaryPlanSteps;
  const compiledSql = compiledSteps.join("\n\n");
  const precheckSql = (precheck?.sqlText || precheck?.sqlPreview || "").trim();

  const primarySql = compiledSql || precheckSql;
  const isCompiledSource = Boolean(compiledSql);
  const planId = activeFullPlan?.id ?? activePlanSummary?.id ?? null;
  const planSha = activeFullPlan?.planSha256 ?? activePlanSummary?.planSha256 ?? null;
  const executionMode =
    activeFullPlan?.executionMode ?? activePlanSummary?.executionMode ?? null;
  const databaseName =
    activeFullPlan?.databaseName ||
    activePlanSummary?.databaseName ||
    precheck?.databaseName ||
    "";
  const schemaName =
    activeFullPlan?.schemaName ||
    activePlanSummary?.schemaName ||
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
  const showStaleBanner = planState.isPlanSuperseded || isSpecStale;

  async function handleCopy() {
    if (!primarySql) return;
    const ok = await copyToClipboard(primarySql);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-3">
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

      {showStaleBanner ? (
        <div
          role="status"
          data-testid="change-sql-review-stale"
          className="flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            {planState.isPlanSuperseded && planState.supersededPlanId
              ? t("planSupersededWarning", {
                  planId: planState.supersededPlanId,
                })
              : t("specStaleWarning")}
          </span>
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
      {preflightSlot}
    </div>
  );
}
