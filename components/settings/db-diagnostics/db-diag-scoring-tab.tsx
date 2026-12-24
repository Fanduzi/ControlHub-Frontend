"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { sumScoringWeights } from "@/components/db-diagnostics/db-health-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  deleteDBHealthScoringPolicy,
  listDBHealthScoringPolicies,
  upsertDBHealthScoringPolicy,
} from "@/services/db-diagnostics";
import {
  DB_HEALTH_SCORING_SCOPE_KEYS,
  DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
  DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
  type DBHealthScoringPolicy,
  type DBHealthScoringScopeKey,
  type DBHealthScoringThresholds,
  type DBHealthScoringWeights,
} from "@/types/db-diagnostics";

export type DBDiagScoringTabProps = {
  onFeedback: (message: string) => void;
  onError: (message: string) => void;
};

const WEIGHT_FIELDS: ReadonlyArray<keyof DBHealthScoringWeights> = [
  "schemaDesign",
  "indexHygiene",
  "storageBloat",
  "capacityRunway",
  "runtimeStability",
];

const THRESHOLD_FIELDS: ReadonlyArray<keyof DBHealthScoringThresholds> = [
  "largeTableGib",
  "bloatPctWarn",
  "bloatPctCrit",
  "autoIncPctWarn",
  "autoIncPctCrit",
  "unusedIndexMinMib",
  "capacityTargetGib",
  "runwayDaysWarn",
  "runwayDaysCrit",
];

function validatePolicyDraft(
  weights: DBHealthScoringWeights,
  thresholds: DBHealthScoringThresholds,
):
  | { ok: true }
  | { ok: false; reason: "weights_value" | "weights_sum" | "threshold_invalid" | "threshold_order"; sum: number } {
  for (const key of WEIGHT_FIELDS) {
    const val = weights[key];
    if (!Number.isInteger(val) || val < 0 || val > 100) {
      return { ok: false, reason: "weights_value", sum: sumScoringWeights(weights) };
    }
  }
  const sum = sumScoringWeights(weights);
  if (sum !== 100) {
    return { ok: false, reason: "weights_sum", sum };
  }

  for (const key of THRESHOLD_FIELDS) {
    const val = thresholds[key];
    if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) {
      return { ok: false, reason: "threshold_invalid", sum };
    }
  }
  if (
    thresholds.bloatPctWarn > 100 ||
    thresholds.bloatPctCrit > 100 ||
    thresholds.autoIncPctWarn > 100 ||
    thresholds.autoIncPctCrit > 100
  ) {
    return { ok: false, reason: "threshold_invalid", sum };
  }
  if (
    thresholds.bloatPctWarn >= thresholds.bloatPctCrit ||
    thresholds.autoIncPctWarn >= thresholds.autoIncPctCrit ||
    thresholds.runwayDaysWarn <= thresholds.runwayDaysCrit
  ) {
    return { ok: false, reason: "threshold_order", sum };
  }
  return { ok: true };
}

export function DBDiagScoringTab({
  onFeedback,
  onError,
}: DBDiagScoringTabProps) {
  const t = useTranslations("dbDiagnostics.settings.scoring");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();

  const [selectedScope, setSelectedScope] =
    useState<DBHealthScoringScopeKey>("default");
  const [weights, setWeights] = useState<DBHealthScoringWeights>({
    ...DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
  });
  const [thresholds, setThresholds] = useState<DBHealthScoringThresholds>({
    ...DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
  });
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  const policiesQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.adminScoringPolicies(),
    queryFn: ({ signal }) => listDBHealthScoringPolicies({ signal }),
    retry: false,
  });

  const policyByScope = useMemo(() => {
    const map = new Map<DBHealthScoringScopeKey, DBHealthScoringPolicy>();
    for (const item of policiesQuery.data?.items ?? []) {
      map.set(item.scopeKey, item);
    }
    return map;
  }, [policiesQuery.data]);

  const defaultTemplate = useMemo(
    () => ({
      weights:
        policiesQuery.data?.defaultTemplate?.weights ??
        DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
      thresholds:
        policiesQuery.data?.defaultTemplate?.thresholds ??
        DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
    }),
    [policiesQuery.data],
  );

  const activePolicy = policyByScope.get(selectedScope);
  const isCustomized = Boolean(
    activePolicy && (activePolicy.customized ?? true),
  );

  useEffect(() => {
    if (activePolicy) {
      setWeights({ ...activePolicy.weights });
      setThresholds({ ...activePolicy.thresholds });
    } else {
      setWeights({ ...defaultTemplate.weights });
      setThresholds({ ...defaultTemplate.thresholds });
    }
  }, [selectedScope, activePolicy, defaultTemplate]);

  const weightSum = sumScoringWeights(weights);
  const validation = useMemo(
    () => validatePolicyDraft(weights, thresholds),
    [weights, thresholds],
  );

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validation.ok || saving || resetting) return;
    setSaving(true);
    try {
      const saved = await upsertDBHealthScoringPolicy(selectedScope, {
        weights,
        thresholds,
        ...(isCustomized && activePolicy?.version
          ? { expectedVersion: activePolicy.version }
          : {}),
      });
      await queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.adminScoringPolicies(),
      });
      setWeights({ ...saved.weights });
      setThresholds({ ...saved.thresholds });
      onFeedback(t("savedFeedback", { scope: t(`scopes.${selectedScope}`) }));
    } catch (err) {
      onError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (!isCustomized || saving || resetting) return;
    setResetting(true);
    try {
      await deleteDBHealthScoringPolicy(selectedScope);
      await queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.adminScoringPolicies(),
      });
      onFeedback(t("resetFeedback", { scope: t(`scopes.${selectedScope}`) }));
    } catch (err) {
      onError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setResetting(false);
    }
  }

  if (policiesQuery.isPending) {
    return (
      <div className="space-y-4" data-testid="scoring-tab-loading">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (policiesQuery.isError) {
    return (
      <DetailPanel title={t("title")} description={t("description")}>
        <p
          role="alert"
          data-testid="scoring-tab-error"
          className="text-sm text-destructive"
        >
          {policiesQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, policiesQuery.error)
            : tErrors("unexpected")}
        </p>
      </DetailPanel>
    );
  }

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <div className="space-y-6" data-testid="db-diag-scoring-tab">
        {/* Scope Selector */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-foreground">
            {t("scopeLabel")}
          </p>
          <div
            role="group"
            aria-label={t("scopeLabel")}
            className="flex flex-wrap gap-2"
          >
            {DB_HEALTH_SCORING_SCOPE_KEYS.map((scope) => {
              const policy = policyByScope.get(scope);
              const custom = Boolean(policy && (policy.customized ?? true));
              const selected = selectedScope === scope;
              return (
                <button
                  key={scope}
                  type="button"
                  data-testid={`scoring-scope-${scope}`}
                  aria-pressed={selected}
                  onClick={() => setSelectedScope(scope)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-accent",
                  )}
                >
                  <span>{t(`scopes.${scope}`)}</span>
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.2 text-[10px]",
                      selected
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : custom
                          ? "bg-primary/10 text-primary"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {custom ? t("customizedBadge") : t("inheritedBadge")}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Policy Editor Form */}
        <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal
                className="size-4 text-primary"
                aria-hidden
              />
              <span className="text-sm font-semibold text-foreground">
                {t(`scopes.${selectedScope}`)}
              </span>
              <Badge variant={isCustomized ? "secondary" : "outline"}>
                {isCustomized ? t("customizedBadge") : t("inheritedBadge")}
              </Badge>
              {activePolicy ? (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {t("versionBadge", { version: activePolicy.version })}
                </Badge>
              ) : null}
            </div>
          </div>

          {/* 5 Dimension Weights */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-foreground">
                {t("weightsTitle")}
              </h4>
              <Badge
                variant="outline"
                data-testid="scoring-weights-sum"
                data-valid={weightSum === 100 ? "true" : "false"}
                className={cn(
                  "font-mono text-xs tabular-nums",
                  weightSum === 100
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-destructive/45 bg-destructive/10 text-destructive",
                )}
              >
                {weightSum === 100 ? (
                  <CheckCircle2 className="mr-1 size-3" aria-hidden />
                ) : (
                  <AlertTriangle className="mr-1 size-3" aria-hidden />
                )}
                {t("weightsTotal", { sum: weightSum })}
              </Badge>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {WEIGHT_FIELDS.map((field) => (
                <label key={field} className="space-y-1 text-xs">
                  <span className="block font-medium text-muted-foreground">
                    {t(`weights.${field}`)}
                  </span>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    data-testid={`scoring-weight-${field}`}
                    value={Number.isNaN(weights[field]) ? "" : weights[field]}
                    onChange={(e) => {
                      const next =
                        e.target.value === "" ? NaN : Number(e.target.value);
                      setWeights((prev) => ({ ...prev, [field]: next }));
                    }}
                    className="h-9 font-mono text-sm tabular-nums"
                  />
                </label>
              ))}
            </div>
          </section>

          {/* Thresholds */}
          <section className="space-y-3">
            <h4 className="text-xs font-semibold text-foreground">
              {t("thresholdsTitle")}
            </h4>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {THRESHOLD_FIELDS.map((field) => (
                <label key={field} className="space-y-1 text-xs">
                  <span className="block font-medium text-muted-foreground">
                    {t(`thresholds.${field}`)}
                  </span>
                  <Input
                    type="number"
                    min={1}
                    step="any"
                    data-testid={`scoring-threshold-${field}`}
                    value={
                      Number.isNaN(thresholds[field]) ? "" : thresholds[field]
                    }
                    onChange={(e) => {
                      const next =
                        e.target.value === "" ? NaN : Number(e.target.value);
                      setThresholds((prev) => ({ ...prev, [field]: next }));
                    }}
                    className="h-9 font-mono text-sm tabular-nums"
                  />
                </label>
              ))}
            </div>
          </section>

          {/* Live Validation Message */}
          {!validation.ok ? (
            <div
              role="alert"
              data-testid="scoring-validation-error"
              data-reason={validation.reason}
              className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {validation.reason === "weights_sum"
                  ? t("weightsInvalidSum", { sum: validation.sum })
                  : validation.reason === "weights_value"
                    ? t("weightsInvalidValue")
                    : validation.reason === "threshold_order"
                      ? t("thresholdOrderInvalid")
                      : t("thresholdInvalid")}
              </span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="submit"
              size="sm"
              data-testid="scoring-save-btn"
              disabled={!validation.ok || saving || resetting}
            >
              <Save className="mr-1.5 size-3.5" aria-hidden />
              {saving ? t("saving") : t("save")}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="scoring-reset-btn"
              disabled={!isCustomized || saving || resetting}
              onClick={() => void handleReset()}
            >
              <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
              {resetting ? t("resetting") : t("reset")}
            </Button>
          </div>
        </form>
      </div>
    </DetailPanel>
  );
}

export default DBDiagScoringTab;
