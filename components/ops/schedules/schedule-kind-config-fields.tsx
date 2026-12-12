"use client";

import { useTranslations } from "use-intl";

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
  }
}

export type ScheduleKindConfigFieldsProps = {
  jobKind: ScheduledJobKind;
  values: ScheduleKindConfigValues;
  onChange: (patch: Partial<ScheduleKindConfigValues>) => void;
  publishedRunbooks: readonly Runbook[];
  disabled: boolean;
};

export function ScheduleKindConfigFields({
  jobKind,
  values,
  onChange,
  publishedRunbooks,
  disabled,
}: ScheduleKindConfigFieldsProps) {
  const t = useTranslations("schedules");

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
          <div className="space-y-1">
            <label
              htmlFor="schedule-runbook-id"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("config.runbook")}
            </label>
            {publishedRunbooks.length > 0 ? (
              <select
                id="schedule-runbook-id"
                data-testid="schedule-runbook-select"
                value={values.runbookId}
                onChange={(e) => onChange({ runbookId: e.target.value })}
                disabled={disabled}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("config.selectRunbook")}</option>
                {publishedRunbooks.map((rb) => (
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
                placeholder={t("config.runbookIdPlaceholder")}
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
    </div>
  );
}
