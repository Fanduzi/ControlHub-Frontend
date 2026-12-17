"use client";

import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Runbook } from "@/types/runbook";
import type {
  ScheduledJobConfigJson,
  ScheduledJobKind,
} from "@/types/schedules";

export type ScheduleKindConfigValues = {
  includeDefaultTargets: boolean;
  timeoutSeconds: string;
  maxTargets: string;
  horizonDays: string;
  autoCreateProdTlsIncidents: boolean;
  runbookId: string;
  runbookVersion: string;
  runbookResourceId: string;
  runbookParamsText: string;
  maxTargetsPerRun: string;
  retentionDays: string;
  digestLookbackHours: string;
  digestTopLimit: string;
};

export const INITIAL_KIND_CONFIG: ScheduleKindConfigValues = {
  includeDefaultTargets: false,
  timeoutSeconds: "5",
  maxTargets: "200",
  horizonDays: "30",
  autoCreateProdTlsIncidents: false,
  runbookId: "",
  runbookVersion: "",
  runbookResourceId: "",
  runbookParamsText: "",
  maxTargetsPerRun: "20",
  retentionDays: "30",
  digestLookbackHours: "24",
  digestTopLimit: "5",
};

function readBool(
  cfg: Record<string, unknown>,
  key: string,
  fallback: boolean,
): boolean {
  return typeof cfg[key] === "boolean" ? (cfg[key] as boolean) : fallback;
}

function readNum(
  cfg: Record<string, unknown>,
  key: string,
  fallback: string,
): string {
  return typeof cfg[key] === "number" && Number.isFinite(cfg[key])
    ? String(cfg[key])
    : fallback;
}

export function extractKindConfigValues(
  cfg: Record<string, unknown> | undefined,
): ScheduleKindConfigValues {
  const safe = cfg ?? {};
  return {
    includeDefaultTargets: readBool(safe, "includeDefaultTargets", false),
    timeoutSeconds: readNum(safe, "timeoutSeconds", "5"),
    maxTargets: readNum(safe, "maxTargets", "200"),
    horizonDays: readNum(safe, "horizonDays", "30"),
    autoCreateProdTlsIncidents: readBool(
      safe,
      "autoCreateProdTlsIncidents",
      false,
    ),
    runbookId: readNum(safe, "runbookId", ""),
    runbookVersion: readNum(safe, "version", ""),
    runbookResourceId: readNum(safe, "resourceId", ""),
    runbookParamsText:
      safe.params && typeof safe.params === "object"
        ? JSON.stringify(safe.params, null, 2)
        : "",
    maxTargetsPerRun: readNum(safe, "maxTargetsPerRun", "20"),
    retentionDays: readNum(safe, "retentionDays", "30"),
    digestLookbackHours: readNum(safe, "lookbackHours", "24"),
    digestTopLimit: readNum(safe, "topLimit", "5"),
  };
}

export function buildScheduledJobConfigJson(
  jobKind: ScheduledJobKind,
  values: ScheduleKindConfigValues,
  t: (key: string) => string,
): { config?: ScheduledJobConfigJson; error?: string } {
  switch (jobKind) {
    case "active_health_probe": {
      const timeout = Number(values.timeoutSeconds);
      const max = Number(values.maxTargets);
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > 15) {
        return { error: t("validation.timeoutSeconds") };
      }
      if (!Number.isInteger(max) || max < 1 || max > 200) {
        return { error: t("validation.maxTargets") };
      }
      return {
        config: {
          includeDefaultTargets: values.includeDefaultTargets,
          timeoutSeconds: timeout,
          maxTargets: max,
        },
      };
    }
    case "tls_cert_scan": {
      const timeout = Number(values.timeoutSeconds);
      const max = Number(values.maxTargets);
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > 15) {
        return { error: t("validation.timeoutSeconds") };
      }
      if (!Number.isInteger(max) || max < 1 || max > 200) {
        return { error: t("validation.maxTargets") };
      }
      return {
        config: {
          timeoutSeconds: timeout,
          maxTargets: max,
        },
      };
    }
    case "expiry_radar_sweep": {
      const horizon = Number(values.horizonDays);
      if (!Number.isInteger(horizon) || horizon < 1 || horizon > 90) {
        return { error: t("validation.horizonDays") };
      }
      return {
        config: {
          horizonDays: horizon,
          autoCreateProdTlsIncidents: values.autoCreateProdTlsIncidents,
        },
      };
    }
    case "runbook_dry_run": {
      const parsedRb = Number(values.runbookId);
      if (!Number.isInteger(parsedRb) || parsedRb < 1) {
        return { error: t("validation.runbookRequired") };
      }
      const cfg: Record<string, unknown> = { runbookId: parsedRb };
      if (values.runbookVersion.trim()) {
        const v = Number(values.runbookVersion.trim());
        if (!Number.isInteger(v) || v < 1) {
          return { error: t("validation.positiveInteger") };
        }
        cfg.version = v;
      }
      if (values.runbookResourceId.trim()) {
        const rid = Number(values.runbookResourceId.trim());
        if (!Number.isInteger(rid) || rid < 1) {
          return { error: t("validation.positiveInteger") };
        }
        cfg.resourceId = rid;
      }
      if (values.runbookParamsText.trim()) {
        try {
          const parsed = JSON.parse(values.runbookParamsText.trim()) as unknown;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return { error: t("validation.paramsJsonObject") };
          }
          cfg.params = parsed as Record<string, unknown>;
        } catch {
          return { error: t("validation.paramsJsonObject") };
        }
      }
      return { config: cfg };
    }
    case "db_diagnostics_sweep": {
      const maxTargets = Number(values.maxTargetsPerRun);
      const retention = Number(values.retentionDays);
      if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > 100) {
        return { error: t("validation.maxTargetsPerRun") };
      }
      if (!Number.isInteger(retention) || retention < 1 || retention > 365) {
        return { error: t("validation.retentionDays") };
      }
      return {
        config: {
          maxTargetsPerRun: maxTargets,
          retentionDays: retention,
        },
      };
    }
    case "db_health_digest": {
      const lookback = Number(values.digestLookbackHours);
      const topLimit = Number(values.digestTopLimit);
      if (!Number.isInteger(lookback) || lookback < 1 || lookback > 168) {
        return { error: t("validation.digestLookbackHours") };
      }
      if (!Number.isInteger(topLimit) || topLimit < 1 || topLimit > 10) {
        return { error: t("validation.digestTopLimit") };
      }
      return {
        config: {
          lookbackHours: lookback,
          topLimit,
        },
      };
    }
  }
}

export type ScheduleKindConfigFieldsProps = {
  jobKind: ScheduledJobKind;
  values: ScheduleKindConfigValues;
  onChange: (patch: Partial<ScheduleKindConfigValues>) => void;
  publishedRunbooks: readonly Runbook[];
  runbooksLoading?: boolean;
  runbooksError?: string | null;
  onRetryRunbooks?: () => void;
  disabled: boolean;
};

export function ScheduleKindConfigFields({
  jobKind,
  values,
  onChange,
  publishedRunbooks,
  runbooksLoading = false,
  runbooksError = null,
  onRetryRunbooks,
  disabled,
}: ScheduleKindConfigFieldsProps) {
  const t = useTranslations("schedules");
  const [runbookSearch, setRunbookSearch] = useState("");

  const filteredRunbooks = useMemo(() => {
    const q = runbookSearch.trim().toLowerCase();
    if (!q) return publishedRunbooks;
    return publishedRunbooks.filter((rb) => {
      if (String(rb.id) === values.runbookId) return true;
      return (
        rb.name.toLowerCase().includes(q) ||
        rb.slug.toLowerCase().includes(q) ||
        String(rb.id) === q
      );
    });
  }, [publishedRunbooks, runbookSearch, values.runbookId]);

  const hasSelectedRunbookInList = useMemo(
    () =>
      !values.runbookId ||
      filteredRunbooks.some((rb) => String(rb.id) === values.runbookId),
    [filteredRunbooks, values.runbookId],
  );

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
      <span className="text-sm font-medium text-foreground">
        {t("fields.configTitle")}
      </span>

      {jobKind === "active_health_probe" || jobKind === "tls_cert_scan" ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="schedule-timeout-sec"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("config.timeoutSeconds")}
              </label>
              <Input
                id="schedule-timeout-sec"
                data-testid="schedule-timeout-input"
                type="number"
                min={1}
                max={15}
                value={values.timeoutSeconds}
                onChange={(e) => onChange({ timeoutSeconds: e.target.value })}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="schedule-max-targets"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("config.maxTargets")}
              </label>
              <Input
                id="schedule-max-targets"
                data-testid="schedule-max-targets-input"
                type="number"
                min={1}
                max={200}
                value={values.maxTargets}
                onChange={(e) => onChange({ maxTargets: e.target.value })}
                disabled={disabled}
              />
            </div>
          </div>
          {jobKind === "active_health_probe" ? (
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                data-testid="schedule-include-defaults-checkbox"
                checked={values.includeDefaultTargets}
                onChange={(e) =>
                  onChange({ includeDefaultTargets: e.target.checked })
                }
                disabled={disabled}
              />
              <span>{t("config.includeDefaultTargets")}</span>
            </label>
          ) : null}
        </div>
      ) : null}

      {jobKind === "expiry_radar_sweep" ? (
        <div className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="schedule-horizon-days"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("config.horizonDays")}
            </label>
            <Input
              id="schedule-horizon-days"
              data-testid="schedule-horizon-days-input"
              type="number"
              min={1}
              max={90}
              value={values.horizonDays}
              onChange={(e) => onChange({ horizonDays: e.target.value })}
              disabled={disabled}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              data-testid="schedule-auto-prod-tls-checkbox"
              checked={values.autoCreateProdTlsIncidents}
              onChange={(e) =>
                onChange({ autoCreateProdTlsIncidents: e.target.checked })
              }
              disabled={disabled}
            />
            <span>{t("config.autoCreateProdTlsIncidents")}</span>
          </label>
        </div>
      ) : null}

      {jobKind === "runbook_dry_run" ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="schedule-runbook-id"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("config.runbook")}
            </label>

            {runbooksError ? (
              <div
                role="alert"
                data-testid="schedule-runbooks-error"
                className="flex items-center justify-between gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <span>{runbooksError}</span>
                {onRetryRunbooks ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={onRetryRunbooks}
                  >
                    <RefreshCw className="mr-1 size-3" aria-hidden />
                    {t("actions.refresh")}
                  </Button>
                ) : null}
              </div>
            ) : null}

            {publishedRunbooks.length > 10 ? (
              <Input
                data-testid="schedule-runbook-search"
                value={runbookSearch}
                onChange={(e) => setRunbookSearch(e.target.value)}
                placeholder={t("config.searchRunbooksPlaceholder")}
                disabled={disabled || runbooksLoading}
                className="h-8 text-xs"
              />
            ) : null}

            {publishedRunbooks.length > 0 ? (
              <select
                id="schedule-runbook-id"
                data-testid="schedule-runbook-select"
                value={values.runbookId}
                onChange={(e) => onChange({ runbookId: e.target.value })}
                disabled={disabled || runbooksLoading}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("config.selectRunbook")}</option>
                {!hasSelectedRunbookInList && values.runbookId ? (
                  <option value={values.runbookId}>
                    {t("config.runbookIdOption", { id: values.runbookId })}
                  </option>
                ) : null}
                {filteredRunbooks.map((rb) => (
                  <option key={rb.id} value={String(rb.id)}>
                    {rb.name} (#{rb.id})
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id="schedule-runbook-id"
                data-testid="schedule-runbook-id-input"
                type="number"
                min={1}
                value={values.runbookId}
                onChange={(e) => onChange({ runbookId: e.target.value })}
                placeholder={
                  runbooksLoading
                    ? t("config.loadingRunbooks")
                    : t("config.runbookIdPlaceholder")
                }
                disabled={disabled}
              />
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="schedule-runbook-version"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("config.runbookVersion")}
              </label>
              <Input
                id="schedule-runbook-version"
                type="number"
                min={1}
                value={values.runbookVersion}
                onChange={(e) => onChange({ runbookVersion: e.target.value })}
                placeholder={t("config.optionalPlaceholder")}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="schedule-runbook-resource"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("config.resourceId")}
              </label>
              <Input
                id="schedule-runbook-resource"
                type="number"
                min={1}
                value={values.runbookResourceId}
                onChange={(e) =>
                  onChange({ runbookResourceId: e.target.value })
                }
                placeholder={t("config.optionalPlaceholder")}
                disabled={disabled}
              />
            </div>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="schedule-runbook-params"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("config.paramsJson")}
            </label>
            <Textarea
              id="schedule-runbook-params"
              rows={3}
              value={values.runbookParamsText}
              onChange={(e) =>
                onChange({ runbookParamsText: e.target.value })
              }
              placeholder='{"namespace": "prod"}'
              className="font-mono text-xs"
              disabled={disabled}
            />
          </div>
        </div>
      ) : null}

      {jobKind === "db_diagnostics_sweep" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor="schedule-db-diag-max-targets"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("config.maxTargetsPerRun")}
            </label>
            <Input
              id="schedule-db-diag-max-targets"
              data-testid="schedule-db-diag-max-targets-input"
              type="number"
              min={1}
              max={100}
              value={values.maxTargetsPerRun}
              onChange={(e) => onChange({ maxTargetsPerRun: e.target.value })}
              disabled={disabled}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="schedule-db-diag-retention-days"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("config.retentionDays")}
            </label>
            <Input
              id="schedule-db-diag-retention-days"
              data-testid="schedule-db-diag-retention-days-input"
              type="number"
              min={1}
              max={365}
              value={values.retentionDays}
              onChange={(e) => onChange({ retentionDays: e.target.value })}
              disabled={disabled}
            />
          </div>
        </div>
      ) : null}

      {jobKind === "db_health_digest" ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="schedule-digest-lookback-hours"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("config.digestLookbackHours")}
              </label>
              <Input
                id="schedule-digest-lookback-hours"
                data-testid="schedule-digest-lookback-hours-input"
                type="number"
                min={1}
                max={168}
                value={values.digestLookbackHours}
                onChange={(e) =>
                  onChange({ digestLookbackHours: e.target.value })
                }
                disabled={disabled}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="schedule-digest-top-limit"
                className="text-xs font-medium text-muted-foreground"
              >
                {t("config.digestTopLimit")}
              </label>
              <Input
                id="schedule-digest-top-limit"
                data-testid="schedule-digest-top-limit-input"
                type="number"
                min={1}
                max={10}
                value={values.digestTopLimit}
                onChange={(e) => onChange({ digestTopLimit: e.target.value })}
                disabled={disabled}
              />
            </div>
          </div>
          <p
            data-testid="schedule-db-health-digest-note"
            className="text-xs leading-relaxed text-muted-foreground"
          >
            {t("config.dbHealthDigestHint")}
          </p>
        </div>
      ) : null}
    </div>
  );
}
