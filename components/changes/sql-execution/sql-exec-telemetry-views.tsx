"use client";

import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import type {
  ChangeSQLExecutionStep,
  SQLExecRecoveryCoords,
  SQLExecThrottleState,
} from "@/types/sql-execution";
import { SqlExecStepStatusBadge } from "./sql-exec-badges";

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
