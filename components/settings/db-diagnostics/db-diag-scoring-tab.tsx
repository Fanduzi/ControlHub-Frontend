"use client";

import { type FormEvent, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  RefreshCw,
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
  type DBHealthScoringPoliciesResponse,
  type DBHealthScoringPolicy,
  type DBHealthScoringScopeKey,
  type DBHealthScoringThresholds,
  type DBHealthScoringWeights,
} from "@/types/db-diagnostics";

export type DBDiagScoringTabProps = {
  onFeedback: (message: string) => void;
  onError: (message: string) => void;
};

type ScopeBaselineSource =
  | "customized"
  | "inherited_default"
  | "engine_fallback_default"
  | "engine_fallback_builtin"
  | "builtin";

type ScopeBaseline = {
  weights: DBHealthScoringWeights;
  thresholds: DBHealthScoringThresholds;
  version: number | null;
  source: ScopeBaselineSource;
  inheritedDefaultVersion: number | null;
};

type ScopeDraftState = {
  weights: DBHealthScoringWeights;
  thresholds: DBHealthScoringThresholds;
  dirty: boolean;
  revision: number;
  baseVersion: number | null;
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

const MAX_LARGE_TABLE_GIB = 1_000_000;
const MAX_UNUSED_INDEX_MIN_MIB = 1_048_576;
const MAX_CAPACITY_TARGET_GIB = 10_000_000;
const MAX_RUNWAY_DAYS = 3650;

const THRESHOLD_INPUT_SPECS: Record<
  keyof DBHealthScoringThresholds,
  { min: number; max: number; step: number | "any" }
> = {
  largeTableGib: { min: 0, max: MAX_LARGE_TABLE_GIB, step: "any" },
  bloatPctWarn: { min: 0, max: 100, step: "any" },
  bloatPctCrit: { min: 0, max: 100, step: "any" },
  autoIncPctWarn: { min: 0, max: 100, step: "any" },
  autoIncPctCrit: { min: 0, max: 100, step: "any" },
  unusedIndexMinMib: { min: 0, max: MAX_UNUSED_INDEX_MIN_MIB, step: "any" },
  capacityTargetGib: { min: 0, max: MAX_CAPACITY_TARGET_GIB, step: "any" },
  runwayDaysWarn: { min: 1, max: MAX_RUNWAY_DAYS, step: 1 },
  runwayDaysCrit: { min: 1, max: MAX_RUNWAY_DAYS, step: 1 },
};

function isFinitePositive(val: number): boolean {
  return typeof val === "number" && Number.isFinite(val) && val > 0;
}

function isFiniteNonNeg(val: number): boolean {
  return typeof val === "number" && Number.isFinite(val) && val >= 0;
}

function validatePolicyDraft(
  weights: DBHealthScoringWeights,
  thresholds: DBHealthScoringThresholds,
):
  | { ok: true }
  | {
      ok: false;
      reason:
        | "weights_value"
        | "weights_sum"
        | "threshold_invalid"
        | "threshold_order";
      sum: number;
    } {
  for (const key of WEIGHT_FIELDS) {
    const val = weights[key];
    if (!Number.isInteger(val) || val < 0 || val > 100) {
      return {
        ok: false,
        reason: "weights_value",
        sum: sumScoringWeights(weights),
      };
    }
  }
  const sum = sumScoringWeights(weights);
  if (sum !== 100) {
    return { ok: false, reason: "weights_sum", sum };
  }

  // Mirror internal/model/db_health_profile.go DBHealthScoringThresholds.Validate()
  if (
    !isFinitePositive(thresholds.largeTableGib) ||
    thresholds.largeTableGib > MAX_LARGE_TABLE_GIB
  ) {
    return { ok: false, reason: "threshold_invalid", sum };
  }
  if (
    !isFinitePositive(thresholds.bloatPctWarn) ||
    thresholds.bloatPctWarn >= 100 ||
    !isFinitePositive(thresholds.bloatPctCrit) ||
    thresholds.bloatPctCrit > 100
  ) {
    return { ok: false, reason: "threshold_invalid", sum };
  }
  if (
    !isFinitePositive(thresholds.autoIncPctWarn) ||
    thresholds.autoIncPctWarn >= 100 ||
    !isFinitePositive(thresholds.autoIncPctCrit) ||
    thresholds.autoIncPctCrit > 100
  ) {
    return { ok: false, reason: "threshold_invalid", sum };
  }
  if (
    !isFiniteNonNeg(thresholds.unusedIndexMinMib) ||
    thresholds.unusedIndexMinMib > MAX_UNUSED_INDEX_MIN_MIB
  ) {
    return { ok: false, reason: "threshold_invalid", sum };
  }
  if (
    !isFinitePositive(thresholds.capacityTargetGib) ||
    thresholds.capacityTargetGib > MAX_CAPACITY_TARGET_GIB
  ) {
    return { ok: false, reason: "threshold_invalid", sum };
  }
  if (
    !Number.isInteger(thresholds.runwayDaysCrit) ||
    thresholds.runwayDaysCrit < 1 ||
    thresholds.runwayDaysCrit > MAX_RUNWAY_DAYS ||
    !Number.isInteger(thresholds.runwayDaysWarn) ||
    thresholds.runwayDaysWarn < 1 ||
    thresholds.runwayDaysWarn > MAX_RUNWAY_DAYS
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

function resolveScopeBaseline(
  scope: DBHealthScoringScopeKey,
  policyByScope: ReadonlyMap<DBHealthScoringScopeKey, DBHealthScoringPolicy>,
  builtInTemplate: {
    weights: DBHealthScoringWeights;
    thresholds: DBHealthScoringThresholds;
  },
): ScopeBaseline {
  const exact = policyByScope.get(scope);
  if (exact) {
    return {
      weights: exact.weights,
      thresholds: exact.thresholds,
      version: exact.version,
      source: "customized",
      inheritedDefaultVersion: null,
    };
  }

  const defaultPolicy = policyByScope.get("default");
  if (scope.startsWith("tier:")) {
    if (defaultPolicy) {
      return {
        weights: defaultPolicy.weights,
        thresholds: defaultPolicy.thresholds,
        version: null,
        source: "inherited_default",
        inheritedDefaultVersion: defaultPolicy.version,
      };
    }
    return {
      weights: builtInTemplate.weights,
      thresholds: builtInTemplate.thresholds,
      version: null,
      source: "builtin",
      inheritedDefaultVersion: null,
    };
  }

  if (scope.startsWith("engine:")) {
    if (defaultPolicy) {
      return {
        weights: defaultPolicy.weights,
        thresholds: defaultPolicy.thresholds,
        version: null,
        source: "engine_fallback_default",
        inheritedDefaultVersion: defaultPolicy.version,
      };
    }
    return {
      weights: builtInTemplate.weights,
      thresholds: builtInTemplate.thresholds,
      version: null,
      source: "engine_fallback_builtin",
      inheritedDefaultVersion: null,
    };
  }

  return {
    weights: builtInTemplate.weights,
    thresholds: builtInTemplate.thresholds,
    version: null,
    source: "builtin",
    inheritedDefaultVersion: null,
  };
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
  const [draftsByScope, setDraftsByScope] = useState<
    Partial<Record<DBHealthScoringScopeKey, ScopeDraftState>>
  >({});
  const draftsByScopeRef =
    useRef<Partial<Record<DBHealthScoringScopeKey, ScopeDraftState>>>({});
  const [pendingByScope, setPendingByScope] = useState<
    Partial<Record<DBHealthScoringScopeKey, "saving" | "resetting">>
  >({});
  const [conflictByScope, setConflictByScope] = useState<
    Partial<Record<DBHealthScoringScopeKey, string>>
  >({});
  const [reloadingScope, setReloadingScope] =
    useState<DBHealthScoringScopeKey | null>(null);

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

  const builtInTemplate = useMemo(
    () => ({
      weights:
        policiesQuery.data?.builtInDefault?.weights ??
        DEFAULT_DB_HEALTH_SCORING_WEIGHTS,
      thresholds:
        policiesQuery.data?.builtInDefault?.thresholds ??
        DEFAULT_DB_HEALTH_SCORING_THRESHOLDS,
    }),
    [policiesQuery.data],
  );

  const activePolicy = policyByScope.get(selectedScope);
  const isCustomized = activePolicy !== undefined;
  const activeBaseline = useMemo(
    () => resolveScopeBaseline(selectedScope, policyByScope, builtInTemplate),
    [selectedScope, policyByScope, builtInTemplate],
  );

  const currentDraft = draftsByScope[selectedScope];
  const isDirty = Boolean(currentDraft?.dirty);
  const weights = currentDraft?.dirty
    ? currentDraft.weights
    : activeBaseline.weights;
  const thresholds = currentDraft?.dirty
    ? currentDraft.thresholds
    : activeBaseline.thresholds;

  const pendingAction = pendingByScope[selectedScope];
  const saving = pendingAction === "saving";
  const resetting = pendingAction === "resetting";
  const scopeConflict = conflictByScope[selectedScope] ?? null;

  const weightSum = sumScoringWeights(weights);
  const validation = useMemo(
    () => validatePolicyDraft(weights, thresholds),
    [weights, thresholds],
  );

  function updateScopeDraft(
    scope: DBHealthScoringScopeKey,
    updater: (cur: {
      weights: DBHealthScoringWeights;
      thresholds: DBHealthScoringThresholds;
    }) => {
      weights: DBHealthScoringWeights;
      thresholds: DBHealthScoringThresholds;
    },
  ) {
    const baseline = resolveScopeBaseline(
      scope,
      policyByScope,
      builtInTemplate,
    );
    setDraftsByScope((prev) => {
      const existing = prev[scope];
      const start = existing?.dirty
        ? { weights: existing.weights, thresholds: existing.thresholds }
        : {
            weights: { ...baseline.weights },
            thresholds: { ...baseline.thresholds },
          };
      const nextValues = updater(start);
      const nextEntry: ScopeDraftState = {
        weights: nextValues.weights,
        thresholds: nextValues.thresholds,
        dirty: true,
        revision: (existing?.revision ?? 0) + 1,
        baseVersion: existing?.dirty ? existing.baseVersion : baseline.version,
      };
      const nextMap = { ...prev, [scope]: nextEntry };
      draftsByScopeRef.current = nextMap;
      return nextMap;
    });
  }

  function clearScopeDraftIfRevisionMatches(
    scope: DBHealthScoringScopeKey,
    expectedRevision: number,
    nextBaseVersion?: number | null,
    submittedBaseVersion?: number | null,
  ) {
    setDraftsByScope((prev) => {
      const current = prev[scope];
      if (!current) return prev;
      if (current.revision === expectedRevision) {
        const nextMap = { ...prev };
        delete nextMap[scope];
        draftsByScopeRef.current = nextMap;
        return nextMap;
      }
      if (
        nextBaseVersion !== undefined &&
        current.baseVersion === (submittedBaseVersion ?? null)
      ) {
        const nextMap = {
          ...prev,
          [scope]: { ...current, baseVersion: nextBaseVersion },
        };
        draftsByScopeRef.current = nextMap;
        return nextMap;
      }
      return prev;
    });
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const originScope = selectedScope;
    if (!validation.ok || pendingByScope[originScope]) return;

    const originDraft = draftsByScopeRef.current[originScope];
    const originRevision = originDraft?.revision ?? 0;
    const originPolicy = policyByScope.get(originScope);
    const expectedVersion = originDraft?.dirty
      ? (originDraft.baseVersion ?? undefined)
      : originPolicy?.version;
    const submitWeights: DBHealthScoringWeights = { ...weights };
    const submitThresholds: DBHealthScoringThresholds = { ...thresholds };

    setPendingByScope((prev) => ({ ...prev, [originScope]: "saving" }));
    try {
      const saved = await upsertDBHealthScoringPolicy(originScope, {
        weights: submitWeights,
        thresholds: submitThresholds,
        ...(expectedVersion !== undefined ? { expectedVersion } : {}),
      });

      queryClient.setQueryData<DBHealthScoringPoliciesResponse>(
        dbDiagnosticsQueryKeys.adminScoringPolicies(),
        (prev) => {
          if (!prev) return prev;
          const exists = prev.items.some(
            (item) => item.scopeKey === saved.scopeKey,
          );
          const nextItems = exists
            ? prev.items.map((item) =>
                item.scopeKey === saved.scopeKey ? saved : item,
              )
            : [...prev.items, saved];
          return { ...prev, items: nextItems };
        },
      );

      clearScopeDraftIfRevisionMatches(
        originScope,
        originRevision,
        saved.version,
        expectedVersion ?? null,
      );
      setConflictByScope((prev) => {
        if (!(originScope in prev)) return prev;
        const next = { ...prev };
        delete next[originScope];
        return next;
      });
      void queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.adminScoringPolicies(),
      });
      onFeedback(t("savedFeedback", { scope: t(`scopes.${originScope}`) }));
    } catch (err) {
      const message =
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected");
      if (err instanceof ApiError && err.status === 409) {
        setConflictByScope((prev) => ({ ...prev, [originScope]: message }));
      }
      onError(message);
    } finally {
      setPendingByScope((prev) => {
        const next = { ...prev };
        delete next[originScope];
        return next;
      });
    }
  }

  async function handleReset() {
    const originScope = selectedScope;
    if (!policyByScope.has(originScope) || pendingByScope[originScope]) return;

    const originRevision = draftsByScopeRef.current[originScope]?.revision ?? 0;

    setPendingByScope((prev) => ({ ...prev, [originScope]: "resetting" }));
    try {
      await deleteDBHealthScoringPolicy(originScope);

      queryClient.setQueryData<DBHealthScoringPoliciesResponse>(
        dbDiagnosticsQueryKeys.adminScoringPolicies(),
        (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            items: prev.items.filter((item) => item.scopeKey !== originScope),
          };
        },
      );

      clearScopeDraftIfRevisionMatches(originScope, originRevision, null, null);
      setConflictByScope((prev) => {
        if (!(originScope in prev)) return prev;
        const next = { ...prev };
        delete next[originScope];
        return next;
      });
      void queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.adminScoringPolicies(),
      });
      onFeedback(t("resetFeedback", { scope: t(`scopes.${originScope}`) }));
    } catch (err) {
      const message =
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected");
      if (err instanceof ApiError && err.status === 409) {
        setConflictByScope((prev) => ({ ...prev, [originScope]: message }));
      }
      onError(message);
    } finally {
      setPendingByScope((prev) => {
        const next = { ...prev };
        delete next[originScope];
        return next;
      });
    }
  }

  async function handleReloadScope() {
    const originScope = selectedScope;
    setReloadingScope(originScope);
    try {
      await queryClient.refetchQueries({
        queryKey: dbDiagnosticsQueryKeys.adminScoringPolicies(),
        exact: true,
      });
      setDraftsByScope((prev) => {
        const next = { ...prev };
        delete next[originScope];
        draftsByScopeRef.current = next;
        return next;
      });
      setConflictByScope((prev) => {
        const next = { ...prev };
        delete next[originScope];
        return next;
      });
    } finally {
      setReloadingScope((prev) => (prev === originScope ? null : prev));
    }
  }

  function badgeLabelForBaseline(baseline: ScopeBaseline): string {
    switch (baseline.source) {
      case "customized":
        return t("customizedBadge");
      case "inherited_default":
        return t("inheritsDefaultBadge");
      case "engine_fallback_default":
      case "engine_fallback_builtin":
        return t("inheritsTierOrDefaultBadge");
      case "builtin":
      default:
        return t("builtInBadge");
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
              const baseline = resolveScopeBaseline(
                scope,
                policyByScope,
                builtInTemplate,
              );
              const custom = baseline.source === "customized";
              const dirty = Boolean(draftsByScope[scope]?.dirty);
              const selected = selectedScope === scope;
              return (
                <button
                  key={scope}
                  type="button"
                  data-testid={`scoring-scope-${scope}`}
                  data-source={baseline.source}
                  data-dirty={dirty ? "true" : "false"}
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
                    {badgeLabelForBaseline(baseline)}
                  </span>
                  {dirty ? (
                    <span
                      data-testid={`scoring-scope-dirty-${scope}`}
                      className={cn(
                        "rounded px-1 text-[10px] font-semibold",
                        selected
                          ? "bg-primary-foreground/30 text-primary-foreground"
                          : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                      )}
                    >
                      *
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Policy Editor Form */}
        <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
          <div className="space-y-2 border-b border-border pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <SlidersHorizontal
                  className="size-4 text-primary"
                  aria-hidden
                />
                <span className="text-sm font-semibold text-foreground">
                  {t(`scopes.${selectedScope}`)}
                </span>
                <Badge
                  data-testid="scoring-active-source-badge"
                  data-source={activeBaseline.source}
                  variant={isCustomized ? "secondary" : "outline"}
                >
                  {badgeLabelForBaseline(activeBaseline)}
                </Badge>
                {activePolicy ? (
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {t("versionBadge", { version: activePolicy.version })}
                  </Badge>
                ) : null}
                {isDirty ? (
                  <Badge
                    variant="outline"
                    data-testid="scoring-unsaved-badge"
                    className="border-amber-500/45 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-300"
                  >
                    {t("unsavedBadge")}
                  </Badge>
                ) : null}
              </div>
            </div>

            {!isCustomized ? (
              <p
                data-testid="scoring-inheritance-note"
                data-source={activeBaseline.source}
                className="flex items-start gap-1.5 text-xs text-muted-foreground"
              >
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  {activeBaseline.source === "inherited_default" &&
                  activeBaseline.inheritedDefaultVersion !== null
                    ? t("inheritanceSource.inheritedDefault", {
                        version: activeBaseline.inheritedDefaultVersion,
                        scope: t(`scopes.${selectedScope}`),
                      })
                    : activeBaseline.source === "engine_fallback_default" &&
                        activeBaseline.inheritedDefaultVersion !== null
                      ? t("inheritanceSource.engineFallbackDefault", {
                          version: activeBaseline.inheritedDefaultVersion,
                        })
                      : activeBaseline.source === "engine_fallback_builtin"
                        ? t("inheritanceSource.engineFallbackBuiltin")
                        : t("inheritanceSource.builtin")}
                </span>
              </p>
            ) : null}
          </div>

          {scopeConflict ? (
            <div
              role="alert"
              data-testid="scoring-conflict-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/45 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{scopeConflict}</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="scoring-conflict-reload-btn"
                disabled={reloadingScope === selectedScope}
                onClick={() => void handleReloadScope()}
                className="h-7 border-destructive/40 bg-background text-xs text-foreground hover:bg-accent"
              >
                <RefreshCw
                  className={cn(
                    "mr-1.5 size-3",
                    reloadingScope === selectedScope && "animate-spin",
                  )}
                  aria-hidden
                />
                {reloadingScope === selectedScope
                  ? t("reloading")
                  : t("conflictReload")}
              </Button>
            </div>
          ) : null}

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
                      updateScopeDraft(selectedScope, (cur) => ({
                        weights: { ...cur.weights, [field]: next },
                        thresholds: cur.thresholds,
                      }));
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
              {THRESHOLD_FIELDS.map((field) => {
                const spec = THRESHOLD_INPUT_SPECS[field];
                return (
                  <label key={field} className="space-y-1 text-xs">
                    <span className="block font-medium text-muted-foreground">
                      {t(`thresholds.${field}`)}
                    </span>
                    <Input
                      type="number"
                      min={spec.min}
                      max={spec.max}
                      step={spec.step}
                      data-testid={`scoring-threshold-${field}`}
                      value={
                        Number.isNaN(thresholds[field]) ? "" : thresholds[field]
                      }
                      onChange={(e) => {
                        const next =
                          e.target.value === "" ? NaN : Number(e.target.value);
                        updateScopeDraft(selectedScope, (cur) => ({
                          weights: cur.weights,
                          thresholds: { ...cur.thresholds, [field]: next },
                        }));
                      }}
                      className="h-9 font-mono text-sm tabular-nums"
                    />
                  </label>
                );
              })}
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
