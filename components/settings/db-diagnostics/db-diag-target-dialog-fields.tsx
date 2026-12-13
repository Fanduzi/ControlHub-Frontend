"use client";

import { ShieldAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { Input } from "@/components/ui/input";
import type { DBDiagEngine, DBDiagThresholds } from "@/types/db-diagnostics";

export const THRESHOLD_PAIRS: ReadonlyArray<{
  warnKey: keyof DBDiagThresholds;
  critKey: keyof DBDiagThresholds;
}> = [
  { warnKey: "lockWaitWarningMs", critKey: "lockWaitCriticalMs" },
  { warnKey: "trxAgeWarningSec", critKey: "trxAgeCriticalSec" },
  { warnKey: "replicationLagWarningMs", critKey: "replicationLagCriticalMs" },
  { warnKey: "blockedSessionsWarning", critKey: "blockedSessionsCritical" },
  { warnKey: "deadlockDeltaWarning", critKey: "deadlockDeltaCritical" },
];

export type ThresholdDraft = Record<keyof DBDiagThresholds, string>;

export function toThresholdDraft(src: DBDiagThresholds): ThresholdDraft {
  return {
    lockWaitWarningMs: String(src.lockWaitWarningMs),
    lockWaitCriticalMs: String(src.lockWaitCriticalMs),
    trxAgeWarningSec: String(src.trxAgeWarningSec),
    trxAgeCriticalSec: String(src.trxAgeCriticalSec),
    replicationLagWarningMs: String(src.replicationLagWarningMs),
    replicationLagCriticalMs: String(src.replicationLagCriticalMs),
    blockedSessionsWarning: String(src.blockedSessionsWarning),
    blockedSessionsCritical: String(src.blockedSessionsCritical),
    deadlockDeltaWarning: String(src.deadlockDeltaWarning),
    deadlockDeltaCritical: String(src.deadlockDeltaCritical),
  };
}

export function parseThresholds(draft: ThresholdDraft): DBDiagThresholds | null {
  const out: Partial<DBDiagThresholds> = {};
  for (const { warnKey, critKey } of THRESHOLD_PAIRS) {
    const rawWarn = draft[warnKey].trim();
    const rawCrit = draft[critKey].trim();
    // Reject blank or non-integer strings before numeric conversion (never coerce "" -> 0).
    if (!/^\d+$/.test(rawWarn) || !/^\d+$/.test(rawCrit)) {
      return null;
    }
    const warn = Number(rawWarn);
    const crit = Number(rawCrit);
    if (!Number.isSafeInteger(warn) || !Number.isSafeInteger(crit)) {
      return null;
    }
    // Match backend ValidateDBDiagThresholds: 0 disables a check; enforce warning <= critical only when critical > 0.
    if (crit > 0 && warn > crit) {
      return null;
    }
    out[warnKey] = warn;
    out[critKey] = crit;
  }
  return out as DBDiagThresholds;
}

export type DBDiagTargetThresholdsFieldsProps = {
  thresholds: ThresholdDraft;
  onChange: (key: keyof DBDiagThresholds, value: string) => void;
  disabled: boolean;
};

export function DBDiagTargetThresholdsFields({
  thresholds,
  onChange,
  disabled,
}: DBDiagTargetThresholdsFieldsProps) {
  const t = useTranslations("dbDiagnostics.settings.targets.dialog");
  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
      <div>
        <p className="text-sm font-medium text-foreground">
          {t("thresholdsTitle")}
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {t("thresholdsHint")}
        </p>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {THRESHOLD_PAIRS.flatMap(({ warnKey, critKey }) => [
          warnKey,
          critKey,
        ]).map((key) => (
          <div key={key} className="space-y-1">
            <label
              htmlFor={`db-diag-threshold-${key}`}
              className="text-xs font-medium text-muted-foreground"
            >
              {t(`thresholds.${key}`)}
            </label>
            <Input
              id={`db-diag-threshold-${key}`}
              data-testid={`db-diag-threshold-${key}`}
              type="number"
              min={0}
              value={thresholds[key]}
              onChange={(e) => onChange(key, e.target.value)}
              disabled={disabled}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export type DBDiagTargetExternalFieldsProps = {
  engine: DBDiagEngine;
  ticdcBaseUrl: string;
  onTicdcBaseUrlChange: (v: string) => void;
  ticdcChangefeedId: string;
  onTicdcChangefeedIdChange: (v: string) => void;
  ticdcNamespace: string;
  onTicdcNamespaceChange: (v: string) => void;
  binlogBaseUrl: string;
  onBinlogBaseUrlChange: (v: string) => void;
  binlogLookupHost: string;
  onBinlogLookupHostChange: (v: string) => void;
  binlogLookupPort: string;
  onBinlogLookupPortChange: (v: string) => void;
  binlogTaskId: string;
  onBinlogTaskIdChange: (v: string) => void;
  disabled: boolean;
};

export function DBDiagTargetExternalFields({
  engine,
  ticdcBaseUrl,
  onTicdcBaseUrlChange,
  ticdcChangefeedId,
  onTicdcChangefeedIdChange,
  ticdcNamespace,
  onTicdcNamespaceChange,
  binlogBaseUrl,
  onBinlogBaseUrlChange,
  binlogLookupHost,
  onBinlogLookupHostChange,
  binlogLookupPort,
  onBinlogLookupPortChange,
  binlogTaskId,
  onBinlogTaskIdChange,
  disabled,
}: DBDiagTargetExternalFieldsProps) {
  const t = useTranslations("dbDiagnostics.settings.targets.dialog");

  if (engine !== "tidb" && engine !== "mysql") {
    return null;
  }

  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
      <p className="text-sm font-medium text-foreground">
        {engine === "tidb" ? t("ticdcTitle") : t("binlogTitle")}
      </p>
      <p
        data-testid="db-diag-target-nonsecret-notice"
        className="flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300"
      >
        <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
        <span>{t("externalNonSecretNotice")}</span>
      </p>

      {engine === "tidb" ? (
        <div className="grid gap-2.5 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-3">
            <label
              htmlFor="db-diag-ticdc-url"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("ticdcBaseUrl")}
            </label>
            <Input
              id="db-diag-ticdc-url"
              data-testid="db-diag-ticdc-url-input"
              value={ticdcBaseUrl}
              onChange={(e) => onTicdcBaseUrlChange(e.target.value)}
              placeholder="http://ticdc.internal:8300"
              disabled={disabled}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label
              htmlFor="db-diag-ticdc-cf"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("ticdcChangefeedId")}
            </label>
            <Input
              id="db-diag-ticdc-cf"
              value={ticdcChangefeedId}
              onChange={(e) => onTicdcChangefeedIdChange(e.target.value)}
              disabled={disabled}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="db-diag-ticdc-ns"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("ticdcNamespace")}
            </label>
            <Input
              id="db-diag-ticdc-ns"
              value={ticdcNamespace}
              onChange={(e) => onTicdcNamespaceChange(e.target.value)}
              disabled={disabled}
            />
          </div>
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-3">
            <label
              htmlFor="db-diag-binlog-url"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("binlogBaseUrl")}
            </label>
            <Input
              id="db-diag-binlog-url"
              data-testid="db-diag-binlog-url-input"
              value={binlogBaseUrl}
              onChange={(e) => onBinlogBaseUrlChange(e.target.value)}
              placeholder="http://binlog-server.internal:8080"
              disabled={disabled}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="db-diag-binlog-host"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("binlogLookupHost")}
            </label>
            <Input
              id="db-diag-binlog-host"
              value={binlogLookupHost}
              onChange={(e) => onBinlogLookupHostChange(e.target.value)}
              disabled={disabled}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="db-diag-binlog-port"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("binlogLookupPort")}
            </label>
            <Input
              id="db-diag-binlog-port"
              type="number"
              min={0}
              max={65535}
              value={binlogLookupPort}
              onChange={(e) => onBinlogLookupPortChange(e.target.value)}
              disabled={disabled}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="db-diag-binlog-task"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("binlogTaskId")}
            </label>
            <Input
              id="db-diag-binlog-task"
              value={binlogTaskId}
              onChange={(e) => onBinlogTaskIdChange(e.target.value)}
              disabled={disabled}
            />
          </div>
        </div>
      )}
    </div>
  );
}
