"use client";

import { AlertTriangle, Lock, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ARCHIVE_WHERE_MAX_UTF8_BYTES,
  utf8ByteLength,
} from "@/lib/byoa-sql-handoff";
import { cn } from "@/lib/utils";
import type {
  SQLExecArchiveAction,
  SQLExecGhostOrphanTableRef,
  SQLExecLagCheckMode,
} from "@/types/sql-execution";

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
  showArchiveOptions?: boolean;
  showGhostCleanupOptions?: boolean;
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
  archiveAction?: SQLExecArchiveAction;
  onArchiveActionChange?: (v: SQLExecArchiveAction) => void;
  archiveTableName?: string;
  onArchiveTableNameChange?: (v: string) => void;
  archiveTargetTable?: string;
  onArchiveTargetTableChange?: (v: string) => void;
  archiveWherePredicate?: string;
  onArchiveWherePredicateChange?: (v: string) => void;
  archiveMinBatchSize?: string;
  onArchiveMinBatchSizeChange?: (v: string) => void;
  archiveMaxBatchSize?: string;
  onArchiveMaxBatchSizeChange?: (v: string) => void;
  archiveTargetLatencyMs?: string;
  onArchiveTargetLatencyMsChange?: (v: string) => void;
  archiveMaxThreadsRunning?: string;
  onArchiveMaxThreadsRunningChange?: (v: string) => void;
  ghostTables?: readonly SQLExecGhostOrphanTableRef[];
  onGhostTablesChange?: (tables: SQLExecGhostOrphanTableRef[]) => void;
  ghostNewDb?: string;
  onGhostNewDbChange?: (v: string) => void;
  ghostNewTable?: string;
  onGhostNewTableChange?: (v: string) => void;
  onGhostAddTable?: () => void;
  ghostMinCooldownHours?: string;
  onGhostMinCooldownHoursChange?: (v: string) => void;
  ghostDrainLargeTables?: boolean;
  onGhostDrainLargeTablesChange?: (v: boolean) => void;
  ghostDrainBatchSize?: string;
  onGhostDrainBatchSizeChange?: (v: string) => void;
  ghostDrainSleepMs?: string;
  onGhostDrainSleepMsChange?: (v: string) => void;
};

export function SqlExecPlanBoundsFields(props: SqlExecPlanBoundsFieldsProps) {
  const t = useTranslations("sqlExecution.plan");
  const tLag = useTranslations("sqlExecution.lagCheckModes");

  const parsedArchiveMin = Number((props.archiveMinBatchSize ?? "").trim());
  const parsedArchiveMax = Number((props.archiveMaxBatchSize ?? "").trim());
  const effectiveBatchMin = props.showArchiveOptions
    ? Number.isSafeInteger(parsedArchiveMin) &&
      parsedArchiveMin >= 10 &&
      parsedArchiveMin <= 5000
      ? parsedArchiveMin
      : 10
    : 100;
  const effectiveBatchMax = props.showArchiveOptions
    ? Number.isSafeInteger(parsedArchiveMax) &&
      parsedArchiveMax >= effectiveBatchMin &&
      parsedArchiveMax <= 10000
      ? parsedArchiveMax
      : 10000
    : 5000;

  const archiveWhereByteCount = props.showArchiveOptions
    ? utf8ByteLength((props.archiveWherePredicate ?? "").trim())
    : 0;
  const archiveWhereBytesExceeded =
    props.showArchiveOptions &&
    archiveWhereByteCount > ARCHIVE_WHERE_MAX_UTF8_BYTES;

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

        {!props.showPgRepackOptions && !props.showGhostCleanupOptions ? (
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
                {props.showArchiveOptions
                  ? t("batchSizeLabelRange", {
                      min: effectiveBatchMin,
                      max: effectiveBatchMax,
                    })
                  : t("batchSizeLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-batch-size-input"
                type="number"
                min={effectiveBatchMin}
                max={effectiveBatchMax}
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

      {props.showArchiveOptions ? (
        <div
          data-testid="sql-exec-plan-archive-options"
          className="space-y-2.5 rounded-md border border-purple-500/30 bg-purple-500/5 p-2.5 text-xs"
        >
          <p className="font-semibold text-foreground">
            {t("archiveOptionsTitle")}
          </p>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("archiveActionLabel")}
              </span>
              <select
                data-testid="sql-exec-plan-archive-action-select"
                aria-label={t("archiveActionLabel")}
                value={props.archiveAction ?? "copy_then_delete"}
                onChange={(e) =>
                  props.onArchiveActionChange?.(
                    e.target.value as SQLExecArchiveAction,
                  )
                }
                disabled={props.disabled}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                <option value="copy_then_delete">
                  {t("archiveActions.copy_then_delete")}
                </option>
                <option value="purge">{t("archiveActions.purge")}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("archiveTableNameLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-archive-table-input"
                aria-label={t("archiveTableNameLabel")}
                value={props.archiveTableName ?? ""}
                onChange={(e) =>
                  props.onArchiveTableNameChange?.(e.target.value)
                }
                placeholder="orders"
                disabled={props.disabled}
                className="h-8 font-mono text-xs"
              />
            </label>
            {(props.archiveAction ?? "copy_then_delete") ===
            "copy_then_delete" ? (
              <label className="space-y-1">
                <span className="font-medium text-foreground">
                  {t("archiveTargetTableLabel")}
                </span>
                <Input
                  data-testid="sql-exec-plan-archive-target-table-input"
                  aria-label={t("archiveTargetTableLabel")}
                  value={props.archiveTargetTable ?? ""}
                  onChange={(e) =>
                    props.onArchiveTargetTableChange?.(e.target.value)
                  }
                  placeholder="orders_archive"
                  disabled={props.disabled}
                  className="h-8 font-mono text-xs"
                />
              </label>
            ) : null}
          </div>

          <label className="block space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                {t("archiveWhereLabel")}
              </span>
              <span
                data-testid="sql-exec-plan-archive-where-bytes"
                className={cn(
                  "font-mono text-[11px] tabular-nums",
                  archiveWhereBytesExceeded
                    ? "font-medium text-destructive"
                    : "text-muted-foreground",
                )}
              >
                {archiveWhereByteCount.toLocaleString()} /{" "}
                {ARCHIVE_WHERE_MAX_UTF8_BYTES.toLocaleString()} B
              </span>
            </div>
            <Textarea
              data-testid="sql-exec-plan-archive-where-input"
              aria-label={t("archiveWhereLabel")}
              rows={2}
              value={props.archiveWherePredicate ?? ""}
              onChange={(e) =>
                props.onArchiveWherePredicateChange?.(e.target.value)
              }
              placeholder={t("archiveWherePlaceholder")}
              disabled={props.disabled}
              className="font-mono text-xs"
            />
          </label>
          {archiveWhereBytesExceeded ? (
            <p
              role="alert"
              data-testid="sql-exec-plan-archive-where-error"
              className="flex items-center gap-1.5 text-[11px] font-medium text-destructive"
            >
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
              <span>
                {t("validation.archiveWhereTooLong", {
                  max: ARCHIVE_WHERE_MAX_UTF8_BYTES,
                })}
              </span>
            </p>
          ) : null}

          <div className="grid gap-2.5 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("archiveMinBatchLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-archive-min-batch-input"
                type="number"
                min={10}
                max={5000}
                value={props.archiveMinBatchSize ?? "50"}
                onChange={(e) =>
                  props.onArchiveMinBatchSizeChange?.(e.target.value)
                }
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("archiveMaxBatchLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-archive-max-batch-input"
                type="number"
                min={10}
                max={10000}
                value={props.archiveMaxBatchSize ?? "2000"}
                onChange={(e) =>
                  props.onArchiveMaxBatchSizeChange?.(e.target.value)
                }
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("archiveTargetLatencyLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-archive-target-latency-input"
                type="number"
                min={50}
                max={10000}
                value={props.archiveTargetLatencyMs ?? "250"}
                onChange={(e) =>
                  props.onArchiveTargetLatencyMsChange?.(e.target.value)
                }
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("archiveMaxThreadsLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-archive-max-threads-input"
                type="number"
                min={5}
                max={500}
                value={props.archiveMaxThreadsRunning ?? "40"}
                onChange={(e) =>
                  props.onArchiveMaxThreadsRunningChange?.(e.target.value)
                }
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
          </div>
        </div>
      ) : null}

      {props.showGhostCleanupOptions ? (
        <div
          data-testid="sql-exec-plan-ghost-cleanup-options"
          className="space-y-2.5 rounded-md border border-rose-500/30 bg-rose-500/5 p-2.5 text-xs"
        >
          <p className="font-semibold text-foreground">
            {t("ghostCleanupOptionsTitle")}
          </p>

          <div
            data-testid="sql-exec-plan-ghost-tables-list"
            className="space-y-1.5"
          >
            {(props.ghostTables ?? []).length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                {t("ghostCleanupNoTables")}
              </p>
            ) : (
              <ul className="space-y-1">
                {(props.ghostTables ?? []).map((tbl, idx) => (
                  <li
                    key={`${tbl.databaseName}.${tbl.tableName}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2 py-1 font-mono text-[11px]"
                  >
                    <span>
                      {tbl.databaseName}.{tbl.tableName}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={props.disabled}
                      data-testid={`sql-exec-plan-ghost-remove-${idx}`}
                      onClick={() => {
                        const next = (props.ghostTables ?? []).filter(
                          (_, i) => i !== idx,
                        );
                        props.onGhostTablesChange?.(next);
                      }}
                    >
                      <Trash2 className="size-3" aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                data-testid="sql-exec-plan-ghost-add-db-input"
                aria-label={t("databaseLabel")}
                value={props.ghostNewDb ?? ""}
                onChange={(e) => props.onGhostNewDbChange?.(e.target.value)}
                placeholder={t("databasePlaceholder")}
                disabled={props.disabled}
                className="h-7 w-36 font-mono text-xs"
              />
              <Input
                data-testid="sql-exec-plan-ghost-add-table-input"
                aria-label={t("ghostCleanupTableInputLabel")}
                value={props.ghostNewTable ?? ""}
                onChange={(e) => props.onGhostNewTableChange?.(e.target.value)}
                placeholder="_orders_gho"
                disabled={props.disabled}
                className="h-7 flex-1 min-w-36 font-mono text-xs"
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="sql-exec-plan-ghost-add-btn"
                disabled={props.disabled}
                onClick={() => props.onGhostAddTable?.()}
              >
                <Plus className="mr-1 size-3" aria-hidden />
                {t("ghostCleanupAddTableButton")}
              </Button>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("ghostCleanupMinCooldownLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-ghost-cooldown-input"
                type="number"
                min={24}
                max={720}
                value={props.ghostMinCooldownHours ?? "24"}
                onChange={(e) =>
                  props.onGhostMinCooldownHoursChange?.(e.target.value)
                }
                disabled={props.disabled}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("ghostCleanupDrainBatchLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-ghost-drain-batch-input"
                type="number"
                min={100}
                max={10000}
                value={props.ghostDrainBatchSize ?? "2000"}
                onChange={(e) =>
                  props.onGhostDrainBatchSizeChange?.(e.target.value)
                }
                disabled={props.disabled || !props.ghostDrainLargeTables}
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-foreground">
                {t("ghostCleanupDrainSleepLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-ghost-drain-sleep-input"
                type="number"
                min={0}
                max={5000}
                value={props.ghostDrainSleepMs ?? "100"}
                onChange={(e) =>
                  props.onGhostDrainSleepMsChange?.(e.target.value)
                }
                disabled={props.disabled || !props.ghostDrainLargeTables}
                className="h-8 text-xs"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 font-medium text-foreground">
            <input
              type="checkbox"
              data-testid="sql-exec-plan-ghost-drain-checkbox"
              checked={Boolean(props.ghostDrainLargeTables)}
              onChange={(e) =>
                props.onGhostDrainLargeTablesChange?.(e.target.checked)
              }
              disabled={props.disabled}
            />
            <span>{t("ghostCleanupDrainLargeLabel")}</span>
          </label>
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
