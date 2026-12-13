"use client";

import { AlertTriangle } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import type {
  ChangeSQLExecutionControlRequest,
  ChangeSQLExecutionStep,
  SQLExecFlashbackPlanSummary,
  SQLExecRecoveryCoords,
  SQLExecThrottleState,
} from "@/types/sql-execution";
import { SqlExecStepStatusBadge } from "./sql-exec-badges";

export type ThrottleDraftValues = {
  batchSize?: string;
  sleepMs?: string;
  maxLagMs?: string;
};

export type ThrottleBaselineValues = {
  batchSize: number | null;
  sleepMs: number | null;
  maxLagMs: number | null;
};

export type BuildThrottlePayloadResult =
  | { ok: true; payload: ChangeSQLExecutionControlRequest }
  | {
      ok: false;
      errorKey:
        | "throttleValidationError"
        | "throttleLagRequiredZeroError"
        | "throttleNoChangesError";
    };

export function buildThrottleUpdatePayload(
  draft: ThrottleDraftValues,
  baseline: ThrottleBaselineValues,
  lagCheckRequired: boolean,
): BuildThrottlePayloadResult {
  const payload: ChangeSQLExecutionControlRequest = {
    action: "throttle_update",
  };
  let hasAnyField = false;

  if (draft.batchSize !== undefined) {
    const raw = draft.batchSize.trim();
    const parsedBatch = raw ? Number(raw) : Number.NaN;
    if (
      !Number.isSafeInteger(parsedBatch) ||
      parsedBatch < 100 ||
      parsedBatch > 5000
    ) {
      return { ok: false, errorKey: "throttleValidationError" };
    }
    if (baseline.batchSize === null || parsedBatch !== baseline.batchSize) {
      payload.batchSize = parsedBatch;
      hasAnyField = true;
    }
  }

  if (draft.sleepMs !== undefined) {
    const raw = draft.sleepMs.trim();
    const parsedSleep = raw ? Number(raw) : Number.NaN;
    if (
      !Number.isSafeInteger(parsedSleep) ||
      parsedSleep < 0 ||
      parsedSleep > 10000
    ) {
      return { ok: false, errorKey: "throttleValidationError" };
    }
    if (baseline.sleepMs === null || parsedSleep !== baseline.sleepMs) {
      payload.sleepMs = parsedSleep;
      hasAnyField = true;
    }
  }

  if (draft.maxLagMs !== undefined) {
    const raw = draft.maxLagMs.trim();
    const parsedLag = raw ? Number(raw) : Number.NaN;
    if (
      !Number.isSafeInteger(parsedLag) ||
      parsedLag < 0 ||
      parsedLag > 60000
    ) {
      return { ok: false, errorKey: "throttleValidationError" };
    }
    if (lagCheckRequired && parsedLag === 0) {
      return { ok: false, errorKey: "throttleLagRequiredZeroError" };
    }
    if (baseline.maxLagMs === null || parsedLag !== baseline.maxLagMs) {
      payload.maxLagMs = parsedLag;
      hasAnyField = true;
    }
  }

  if (!hasAnyField) {
    return { ok: false, errorKey: "throttleNoChangesError" };
  }
  return { ok: true, payload };
}

export function SqlExecThrottleCard({
  throttleState,
}: {
  throttleState: SQLExecThrottleState;
}) {
  const t = useTranslations("sqlExecution.console");
  return (
    <div
      data-testid="sql-exec-throttle-card"
      className="space-y-1.5 rounded-md border border-border bg-muted/15 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-foreground">
          {t("throttleTitle")}
        </span>
        <Badge
          variant={throttleState.throttled ? "destructive" : "secondary"}
          className="text-[10px]"
        >
          {throttleState.throttled
            ? t("throttledBadge")
            : t("runningNormalBadge")}
        </Badge>
        {throttleState.throttleReason ? (
          <span className="text-muted-foreground">
            {throttleState.throttleReason}
          </span>
        ) : null}
      </div>
      <dl className="grid gap-2 font-mono text-[11px] sm:grid-cols-4">
        <div>
          <dt className="font-sans text-muted-foreground">
            {t("observedLagLabel")}
          </dt>
          <dd>
            {throttleState.observedLagMs !== undefined &&
            throttleState.observedLagMs !== null
              ? `${throttleState.observedLagMs} ms`
              : t("lagUnknown")}
          </dd>
        </div>
        <div>
          <dt className="font-sans text-muted-foreground">
            {t("maxLagLabel")}
          </dt>
          <dd>{throttleState.maxLagMs} ms</dd>
        </div>
        <div>
          <dt className="font-sans text-muted-foreground">
            {t("batchSizeLabel")}
          </dt>
          <dd>{throttleState.batchSize}</dd>
        </div>
        <div>
          <dt className="font-sans text-muted-foreground">
            {t("sleepMsLabel")}
          </dt>
          <dd>{throttleState.sleepMs} ms</dd>
        </div>
      </dl>
    </div>
  );
}

export function SqlExecStepsList({
  steps,
}: {
  steps: readonly ChangeSQLExecutionStep[];
}) {
  const t = useTranslations("sqlExecution.console");
  return (
    <div data-testid="sql-exec-steps-list" className="space-y-1.5">
      <p className="font-semibold text-foreground">
        {t("stepsTitle", { count: steps.length })}
      </p>
      {steps.length === 0 ? (
        <p className="text-muted-foreground">{t("noSteps")}</p>
      ) : (
        <div className="divide-y divide-border rounded-md border border-border">
          {steps.map((step) => (
            <div
              key={step.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-medium">
                  #{step.stepOrdinal} ({step.stepKind})
                </span>
                <SqlExecStepStatusBadge status={step.status} />
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                {step.rowsMatched}/{step.rowsAffected}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SqlExecRecoveryCoordsCard({
  coords,
}: {
  coords: SQLExecRecoveryCoords;
}) {
  const t = useTranslations("sqlExecution.console");
  return (
    <div
      data-testid="sql-exec-recovery-coords"
      className="space-y-1.5 rounded-md border border-border bg-muted/15 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-foreground">
          {t("recoveryCoordsTitle")}
        </span>
        <Badge
          variant={
            coords.coordinatesIncomplete || coords.gtidTruncated
              ? "destructive"
              : "secondary"
          }
          className="text-[10px]"
        >
          {coords.coordinatesIncomplete || coords.gtidTruncated
            ? t("gtidIncompleteBadge")
            : t("gtidCompleteBadge")}
        </Badge>
      </div>
      <dl className="grid gap-1 font-mono text-[11px] text-muted-foreground">
        {coords.gtidScope || coords.mysqlGtidExecuted ? (
          <div>
            <dt className="inline font-sans font-medium text-foreground">
              {t("gtidScopeLabel")}:{" "}
            </dt>
            <dd className="inline break-all">
              {coords.gtidScope ?? "session"}{" "}
              {coords.mysqlGtidExecuted ? `· ${coords.mysqlGtidExecuted}` : ""}
            </dd>
          </div>
        ) : null}
        {coords.binlogFormat ? (
          <div>
            <dt className="inline font-sans font-medium text-foreground">
              {t("binlogFormatLabel")}:{" "}
            </dt>
            <dd className="inline">
              {coords.binlogFormat}
              {coords.binlogRowImage ? ` (${coords.binlogRowImage})` : ""}
            </dd>
          </div>
        ) : null}
        {coords.tidbStartTso ? (
          <div>
            <dt className="inline font-sans font-medium text-foreground">
              {t("tidbStartTsoLabel")}:{" "}
            </dt>
            <dd className="inline">
              {coords.tidbStartTso}
              {coords.tidbGcLifeTime
                ? ` · ${t("tidbGcLifetimeLabel")}: ${coords.tidbGcLifeTime}`
                : ""}
            </dd>
          </div>
        ) : null}
        {coords.pgWalLsn ? (
          <div>
            <dt className="inline font-sans font-medium text-foreground">
              {t("pgWalLsnLabel")}:{" "}
            </dt>
            <dd className="inline">{coords.pgWalLsn}</dd>
          </div>
        ) : null}
        {coords.pgRollbackTable ? (
          <div>
            <dt className="inline font-sans font-medium text-foreground">
              {t("pgRollbackTableLabel")}:{" "}
            </dt>
            <dd className="inline">
              {coords.pgRollbackSchema}.{coords.pgRollbackTable}
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

export function SqlExecFlashbackPlanCard({
  plan,
}: {
  plan: SQLExecFlashbackPlanSummary;
}) {
  const t = useTranslations("sqlExecution.rollback");
  return (
    <div
      data-testid="sql-exec-flashback-plan-card"
      className="space-y-2 rounded-md border border-border/80 bg-muted/20 p-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" className="font-mono text-[10px]">
          {t("previewReadyBadge", {
            version: plan.planVersion,
          })}
        </Badge>
        <Badge variant="outline" className="text-[10px]">
          {t("sourceTypeLabel")}: {t(`sourceTypes.${plan.sourceType}`)}
        </Badge>
      </div>
      <dl className="grid gap-1.5 font-mono text-[11px] sm:grid-cols-2">
        <div className="sm:col-span-2">
          <dt className="inline font-sans font-medium text-foreground">
            {t("planShaLabel")}:{" "}
          </dt>
          <dd
            data-testid="sql-exec-flashback-plan-sha"
            className="inline break-all text-muted-foreground"
          >
            {plan.planSha256}
          </dd>
        </div>
        {plan.artifactSha256 ? (
          <div className="sm:col-span-2">
            <dt className="inline font-sans font-medium text-foreground">
              {t("artifactShaLabel")}:{" "}
            </dt>
            <dd className="inline break-all text-muted-foreground">
              {plan.artifactSha256}
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="inline font-sans font-medium text-foreground">
            {t("estimatedRowsLabel")}:{" "}
          </dt>
          <dd className="inline">{plan.estimatedRows}</dd>
        </div>
        <div>
          <dt className="inline font-sans font-medium text-foreground">
            {t("transactionsLabel")}:{" "}
          </dt>
          <dd className="inline">{plan.transactions}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="inline font-sans font-medium text-foreground">
            {t("dmlCountsLabel")}:{" "}
          </dt>
          <dd className="inline">
            {t("dmlCountsSummary", {
              insert: plan.dmlCounts.insert,
              update: plan.dmlCounts.update,
              delete: plan.dmlCounts.delete,
            })}
          </dd>
        </div>
      </dl>
      <p className="text-[11px] text-muted-foreground">
        {t("conflictSummary", {
          mode: plan.conflictMode,
          conflicts: plan.conflictCount,
          guarded: plan.guardedStatements,
        })}
      </p>
      {plan.wouldRefuse ? (
        <div
          role="alert"
          data-testid="sql-exec-flashback-refused"
          className="flex items-start gap-2 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            {t("wouldRefuseBanner", {
              reason: plan.refusalReason ?? "",
            })}
          </span>
        </div>
      ) : null}
      {plan.warnings.length > 0 ? (
        <div className="space-y-1 text-[11px] text-amber-800 dark:text-amber-300">
          <p className="font-medium">{t("warningsTitle")}</p>
          <ul className="list-disc pl-4">
            {plan.warnings.map((w, idx) => (
              <li key={`${w.code}-${idx}`}>
                [{w.code}] {w.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
