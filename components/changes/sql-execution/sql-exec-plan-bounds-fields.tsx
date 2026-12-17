"use client";

import { Lock } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { SQLExecLagCheckMode } from "@/types/sql-execution";

const LAG_CHECK_MODES: readonly SQLExecLagCheckMode[] = [
  "auto",
  "required",
  "off",
];

export type SqlExecPlanBoundsFieldsProps = {
  disabled: boolean;
  showDmlBounds: boolean;
  showThrottleBounds: boolean;
  showGhostOptions: boolean;
  showPgDdlOptions: boolean;
  showPgRollbackOptions: boolean;
  showPgRepackOptions?: boolean;
  maxAffectedRows: string;
  onMaxAffectedRowsChange: (v: string) => void;
  statementTimeoutSec: string;
  onStatementTimeoutSecChange: (v: string) => void;
  batchSize: string;
  onBatchSizeChange: (v: string) => void;
  sleepMs: string;
  onSleepMsChange: (v: string) => void;
  maxLagMs: string;
  onMaxLagMsChange: (v: string) => void;
  lagCheckMode: SQLExecLagCheckMode;
  onLagCheckModeChange: (v: SQLExecLagCheckMode) => void;
  lockTimeoutSec: string;
  onLockTimeoutSecChange: (v: string) => void;
  maxLockRetries: string;
  onMaxLockRetriesChange: (v: string) => void;
  enableLocalRollback: boolean;
  onEnableLocalRollbackChange: (v: boolean) => void;
  rollbackTtlHours: string;
  onRollbackTtlHoursChange: (v: string) => void;
  cutoverRequired: boolean;
  onCutoverRequiredChange: (v: boolean) => void;
  allowOnMaster: boolean;
  onAllowOnMasterChange: (v: boolean) => void;
  repackWaitTimeoutSec?: string;
  onRepackWaitTimeoutSecChange?: (v: string) => void;
  repackJobs?: string;
  onRepackJobsChange?: (v: string) => void;
  repackOnlyIndexes?: boolean;
  onRepackOnlyIndexesChange?: (v: boolean) => void;
};

export function SqlExecPlanBoundsFields(props: SqlExecPlanBoundsFieldsProps) {
  const t = useTranslations("sqlExecution.plan");
  const tLag = useTranslations("sqlExecution.lagCheckModes");

  return (
    <div className="space-y-3">
      <div className="grid gap-2.5 sm:grid-cols-3">
        {props.showDmlBounds ? (
          <label className="space-y-1 text-xs">
            <span className="font-medium text-foreground">
              {t("maxAffectedRowsLabel")}
            </span>
            <Input
              data-testid="sql-exec-plan-max-rows-input"
              type="number"
              min={1}
              max={500000}
              value={props.maxAffectedRows}
              onChange={(e) => props.onMaxAffectedRowsChange(e.target.value)}
              disabled={props.disabled}
              className="h-8 text-xs"
            />
          </label>
        ) : null}

        {!props.showPgRepackOptions ? (
          <label className="space-y-1 text-xs">
            <span className="font-medium text-foreground">
              {t("statementTimeoutSecLabel")}
            </span>
            <Input
              data-testid="sql-exec-plan-timeout-input"
              type="number"
              min={1}
              max={300}
              value={props.statementTimeoutSec}
              onChange={(e) => props.onStatementTimeoutSecChange(e.target.value)}
              disabled={props.disabled}
              className="h-8 text-xs"
            />
          </label>
        ) : null}

        {props.showPgRepackOptions ? (
          <>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("repackWaitTimeoutSecLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-repack-wait-timeout-input"
                type="number"
                min={10}
                max={300}
                value={props.repackWaitTimeoutSec ?? "60"}
                onChange={(e) =>
                  props.onRepackWaitTimeoutSecChange?.(e.target.value)
                }
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("repackJobsLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-repack-jobs-input"
                type="number"
                min={1}
                max={4}
                value={props.repackJobs ?? "1"}
                onChange={(e) => props.onRepackJobsChange?.(e.target.value)}
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
          </>
        ) : null}

        {props.showThrottleBounds ? (
          <>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("batchSizeLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-batch-size-input"
                type="number"
                min={100}
                max={5000}
                value={props.batchSize}
                onChange={(e) => props.onBatchSizeChange(e.target.value)}
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("sleepMsLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-sleep-ms-input"
                type="number"
                min={0}
                max={10000}
                value={props.sleepMs}
                onChange={(e) => props.onSleepMsChange(e.target.value)}
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("maxLagMsLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-max-lag-input"
                type="number"
                min={0}
                max={60000}
                value={props.maxLagMs}
                onChange={(e) => props.onMaxLagMsChange(e.target.value)}
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("lagCheckModeLabel")}
              </span>
              <select
                data-testid="sql-exec-plan-lag-mode-select"
                value={props.lagCheckMode}
                onChange={(e) =>
                  props.onLagCheckModeChange(
                    e.target.value as SQLExecLagCheckMode,
                  )
                }
                disabled={props.disabled}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                {LAG_CHECK_MODES.map((m) => (
                  <option key={m} value={m}>
                    {tLag(m)}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}

        {props.showPgDdlOptions ? (
          <>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("lockTimeoutSecLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-lock-timeout-input"
                type="number"
                min={1}
                max={30}
                value={props.lockTimeoutSec}
                onChange={(e) => props.onLockTimeoutSecChange(e.target.value)}
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("maxLockRetriesLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-lock-retries-input"
                type="number"
                min={0}
                max={20}
                value={props.maxLockRetries}
                onChange={(e) => props.onMaxLockRetriesChange(e.target.value)}
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
          </>
        ) : null}
      </div>

      {props.showPgRollbackOptions ? (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2 font-medium text-foreground">
            <input
              type="checkbox"
              data-testid="sql-exec-plan-local-rollback-checkbox"
              checked={props.enableLocalRollback}
              onChange={(e) =>
                props.onEnableLocalRollbackChange(e.target.checked)
              }
              disabled={props.disabled}
            />
            <span>{t("enableLocalRollbackLabel")}</span>
          </label>
          {props.enableLocalRollback ? (
            <label className="flex items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">
                {t("rollbackTtlHoursLabel")}:
              </span>
              <Input
                type="number"
                min={1}
                max={168}
                value={props.rollbackTtlHours}
                onChange={(e) =>
                  props.onRollbackTtlHoursChange(e.target.value)
                }
                disabled={props.disabled}
                className="h-7 w-20 text-xs"
              />
            </label>
          ) : null}
        </div>
      ) : null}

      {props.showPgRepackOptions ? (
        <div
          data-testid="sql-exec-plan-repack-options"
          className="flex flex-wrap items-center gap-3 rounded-md border border-cyan-500/30 bg-cyan-500/5 px-2.5 py-2 text-xs"
        >
          <label className="flex items-center gap-2 font-medium text-foreground">
            <input
              type="checkbox"
              data-testid="sql-exec-plan-repack-only-indexes-checkbox"
              checked={Boolean(props.repackOnlyIndexes)}
              onChange={(e) =>
                props.onRepackOnlyIndexesChange?.(e.target.checked)
              }
              disabled={props.disabled}
            />
            <span>{t("repackOnlyIndexesLabel")}</span>
          </label>
          <Badge
            variant="outline"
            data-testid="sql-exec-plan-repack-no-kill-badge"
            className="gap-1 border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-800 dark:text-emerald-300"
          >
            <Lock className="size-3" aria-hidden />
            {t("repackNoKillBackendLockedBadge")}
          </Badge>
        </div>
      ) : null}

      {props.showGhostOptions ? (
        <div className="space-y-1.5 text-xs">
          <label className="flex items-center gap-2 font-medium text-foreground">
            <input
              type="checkbox"
              data-testid="sql-exec-plan-cutover-checkbox"
              checked={props.cutoverRequired}
              onChange={(e) => props.onCutoverRequiredChange(e.target.checked)}
              disabled={props.disabled}
            />
            <span>{t("cutoverRequiredLabel")}</span>
          </label>
          <label className="flex items-center gap-2 font-medium text-foreground">
            <input
              type="checkbox"
              data-testid="sql-exec-plan-allow-master-checkbox"
              checked={props.allowOnMaster}
              onChange={(e) => props.onAllowOnMasterChange(e.target.checked)}
              disabled={props.disabled}
            />
            <span>{t("allowOnMasterLabel")}</span>
          </label>
        </div>
      ) : null}
    </div>
  );
}
