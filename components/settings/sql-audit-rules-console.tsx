"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  Info,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { lintChangeSql } from "@/services/change-sql-prechecks";
import { listEnvironments } from "@/services/settings";
import {
  getSQLAuditRules,
  resetSQLAuditRules,
  updateSQLAuditRules,
} from "@/services/sql-audit-rules";
import {
  MAX_SQL_PRECHECK_BYTES,
  type SQLLintResponse,
  type SQLPrecheckEngine,
} from "@/types/change-sql-precheck";
import type { Environment } from "@/types/settings";
import {
  SQL_AUDIT_RULE_CATEGORIES,
  SQL_AUDIT_RULE_PRESETS,
  SQL_AUDIT_RULE_SEVERITIES,
  type SQLAuditRuleCategory,
  type SQLAuditRuleEffectiveItem,
  type SQLAuditRuleOverrideInput,
  type SQLAuditRulePolicyResponse,
  type SQLAuditRulePreset,
  type SQLAuditRuleSeverity,
  type SQLAuditRuleSource,
} from "@/types/sql-audit-rules";

type RuleDraft = {
  enabled: boolean;
  severity: SQLAuditRuleSeverity;
  thresholdText: string;
};

type CategoryFilter = "all" | SQLAuditRuleCategory;

const SEVERITY_RANK: Record<SQLAuditRuleSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

const SEVERITY_BADGE_STYLE: Record<SQLAuditRuleSeverity, string> = {
  low: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  medium: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  high: "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  critical:
    "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

const SOURCE_BADGE_STYLE: Record<SQLAuditRuleSource, string> = {
  builtin: "border-border bg-muted/60 text-muted-foreground",
  global_override:
    "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  environment_override:
    "border-primary/40 bg-primary/10 text-primary",
};

type SampleSqlKey = "missingPk" | "updateNoWhere" | "fkManyIndexes";

type LoadErrorDescriptor =
  | { kind: "api"; code?: string; status: number }
  | { kind: "unavailable" };

const SAMPLE_SQLS: Record<SQLPrecheckEngine, Record<SampleSqlKey, string>> = {
  mysql: {
    missingPk:
      "CREATE TABLE orders_audit (\n  order_id BIGINT NOT NULL,\n  payload VARCHAR(255)\n) ENGINE=InnoDB DEFAULT CHARSET=latin1;",
    updateNoWhere: "UPDATE orders SET status = 'archived';",
    fkManyIndexes:
      "CREATE TABLE line_items (\n  id BIGINT PRIMARY KEY,\n  order_id BIGINT NOT NULL,\n  sku VARCHAR(64),\n  status VARCHAR(32),\n  region VARCHAR(32),\n  created_at DATETIME,\n  updated_at DATETIME,\n  tenant_id BIGINT,\n  KEY idx_order (order_id),\n  KEY idx_sku (sku),\n  KEY idx_status (status),\n  KEY idx_region (region),\n  KEY idx_created (created_at),\n  KEY idx_tenant (tenant_id),\n  CONSTRAINT fk_order FOREIGN KEY (order_id) REFERENCES orders(id)\n);",
  },
  tidb: {
    missingPk:
      "CREATE TABLE orders_audit (\n  order_id BIGINT NOT NULL,\n  payload VARCHAR(255)\n) DEFAULT CHARSET=latin1;",
    updateNoWhere: "UPDATE orders SET status = 'archived';",
    fkManyIndexes:
      "CREATE TABLE line_items (\n  id BIGINT PRIMARY KEY,\n  order_id BIGINT NOT NULL,\n  sku VARCHAR(64),\n  status VARCHAR(32),\n  region VARCHAR(32),\n  created_at DATETIME,\n  updated_at DATETIME,\n  tenant_id BIGINT,\n  KEY idx_order (order_id),\n  KEY idx_sku (sku),\n  KEY idx_status (status),\n  KEY idx_region (region),\n  KEY idx_created (created_at),\n  KEY idx_tenant (tenant_id),\n  CONSTRAINT fk_order FOREIGN KEY (order_id) REFERENCES orders(id)\n);",
  },
  postgresql: {
    missingPk:
      "CREATE TABLE orders_audit (\n  order_id BIGINT NOT NULL,\n  payload VARCHAR(255)\n);",
    updateNoWhere: "UPDATE orders SET status = 'archived';",
    fkManyIndexes:
      "CREATE TABLE line_items (\n  id BIGINT PRIMARY KEY,\n  order_id BIGINT NOT NULL,\n  sku VARCHAR(64),\n  status VARCHAR(32),\n  region VARCHAR(32),\n  created_at TIMESTAMPTZ,\n  updated_at TIMESTAMPTZ,\n  tenant_id BIGINT,\n  CONSTRAINT uq_line_items_order UNIQUE (order_id),\n  CONSTRAINT uq_line_items_sku UNIQUE (sku),\n  CONSTRAINT uq_line_items_status UNIQUE (status),\n  CONSTRAINT uq_line_items_region UNIQUE (region),\n  CONSTRAINT uq_line_items_created UNIQUE (created_at),\n  CONSTRAINT uq_line_items_tenant UNIQUE (tenant_id),\n  CONSTRAINT fk_order FOREIGN KEY (order_id) REFERENCES orders(id)\n);",
  },
};

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function hasThreshold(rule: SQLAuditRuleEffectiveItem): boolean {
  return rule.minThresholdInt !== null && rule.maxThresholdInt !== null;
}

function parseThresholdInput(
  raw: string,
  min: number,
  max: number,
): { valid: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, value: null };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return { valid: false, value: null };
  }
  return { valid: true, value: num };
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException && err.name === "AbortError"
  ) || (
    err instanceof Error && err.name === "AbortError"
  );
}

function SeverityIcon({ severity }: { severity: SQLAuditRuleSeverity }) {
  if (severity === "critical") {
    return <AlertOctagon className="size-3 shrink-0" aria-hidden />;
  }
  if (severity === "high") {
    return <AlertTriangle className="size-3 shrink-0" aria-hidden />;
  }
  if (severity === "low") {
    return <CheckCircle2 className="size-3 shrink-0" aria-hidden />;
  }
  return <Info className="size-3 shrink-0" aria-hidden />;
}

export function SqlAuditRulesConsole() {
  const t = useTranslations("sqlAuditRules");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();
  const session = useOperatorSession();
  const role = session.loading ? null : (session.identity?.role ?? null);
  const canEditRules = isAdmin === true;
  const isViewer = role === "viewer";
  const canDryRun = !isViewer;

  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [envLoadError, setEnvLoadError] = useState(false);
  const [selectedEnvId, setSelectedEnvId] = useState<number>(0);

  const [policy, setPolicy] = useState<SQLAuditRulePolicyResponse | null>(null);
  const [loadingPolicy, setLoadingPolicy] = useState(true);
  const [loadError, setLoadError] = useState<LoadErrorDescriptor | null>(null);

  const [drafts, setDrafts] = useState<Record<string, RuleDraft>>({});
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [saving, setSaving] = useState(false);
  const [applyingPreset, setApplyingPreset] =
    useState<SQLAuditRulePreset | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Built-in Live SQL Dry-Run Tester state
  const [dryRunEngine, setDryRunEngine] = useState<SQLPrecheckEngine>("mysql");
  const [dryRunSql, setDryRunSql] = useState<string>(SAMPLE_SQLS.mysql.missingPk);
  const [dryRunning, setDryRunning] = useState(false);
  const [dryRunError, setDryRunError] = useState<string | null>(null);
  const [dryRunResult, setDryRunResult] = useState<{
    environmentId: number;
    environmentLabel: string;
    response: SQLLintResponse;
  } | null>(null);

  const loadGenRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const mutationGenRef = useRef(0);
  const writingRef = useRef(false);
  const lintGenRef = useRef(0);
  const lintAbortRef = useRef<AbortController | null>(null);
  const selectedEnvIdRef = useRef(selectedEnvId);

  useEffect(() => {
    selectedEnvIdRef.current = selectedEnvId;
  }, [selectedEnvId]);

  const invalidateDryRun = useCallback(() => {
    lintGenRef.current += 1;
    lintAbortRef.current?.abort();
    lintAbortRef.current = null;
    setDryRunning(false);
    setDryRunError(null);
    setDryRunResult(null);
  }, []);

  const cancelInFlightPolicyLoad = useCallback(() => {
    loadGenRef.current += 1;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    setLoadingPolicy(false);
  }, []);

  // Fetch environments once on mount
  useEffect(() => {
    let active = true;
    void listEnvironments()
      .then((items) => {
        if (!active) return;
        setEnvironments(Array.isArray(items) ? items : []);
        setEnvLoadError(false);
      })
      .catch(() => {
        if (!active) return;
        setEnvironments([]);
        setEnvLoadError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadPolicy = useCallback(async (envId: number) => {
    if (writingRef.current) return;
    const gen = ++loadGenRef.current;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;

    setLoadingPolicy(true);
    setLoadError(null);
    try {
      const res = await getSQLAuditRules(envId, {
        signal: controller.signal,
      });
      if (gen !== loadGenRef.current || controller.signal.aborted) {
        return;
      }
      setPolicy(res);
      setDrafts({});
    } catch (err: unknown) {
      if (
        gen !== loadGenRef.current ||
        controller.signal.aborted ||
        isAbortError(err)
      ) {
        return;
      }
      setLoadError(
        err instanceof ApiError
          ? { kind: "api", code: err.code, status: err.status }
          : { kind: "unavailable" },
      );
    } finally {
      if (gen === loadGenRef.current) {
        loadAbortRef.current = null;
        setLoadingPolicy(false);
      }
    }
  }, []);

  // Load rules whenever selected environment changes; abort in-flight loads & dry-runs
  useEffect(() => {
    setActionError(null);
    setFeedback(null);
    setDrafts({});
    invalidateDryRun();

    void loadPolicy(selectedEnvId);
  }, [invalidateDryRun, loadPolicy, selectedEnvId]);

  // Abort all in-flight work on unmount
  useEffect(() => {
    return () => {
      loadGenRef.current += 1;
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      mutationGenRef.current += 1;
      writingRef.current = false;
      lintGenRef.current += 1;
      lintAbortRef.current?.abort();
      lintAbortRef.current = null;
    };
  }, []);

  const loadErrorMessage = useMemo(() => {
    if (!loadError) return null;
    if (loadError.kind === "api") {
      return controlledErrorCopy(tErrors, loadError);
    }
    return tErrors("unavailable");
  }, [loadError, tErrors]);

  const busy = saving || applyingPreset !== null;
  const hasLoadedActivePolicy =
    policy !== null &&
    !loadingPolicy &&
    loadError === null &&
    policy.environmentId === selectedEnvId;

  const selectedEnvLabel = useMemo(() => {
    if (selectedEnvId === 0) {
      return t("globalDefault");
    }
    const matched = environments.find((env) => env.id === selectedEnvId);
    if (matched) return matched.name;
    if (policy && policy.environmentId === selectedEnvId && policy.environmentName) {
      return policy.environmentName;
    }
    return `#${selectedEnvId}`;
  }, [environments, policy, selectedEnvId, t]);

  const rules = useMemo(
    () => (hasLoadedActivePolicy ? (policy?.rules ?? []) : []),
    [hasLoadedActivePolicy, policy?.rules],
  );

  const getEffectiveDraft = useCallback(
    (rule: SQLAuditRuleEffectiveItem): RuleDraft => {
      const existing = drafts[rule.ruleCode];
      if (existing) return existing;
      return {
        enabled: rule.enabled,
        severity: rule.severity,
        thresholdText:
          rule.thresholdInt !== null ? String(rule.thresholdInt) : "",
      };
    },
    [drafts],
  );

  const { dirtyEntries, dirtyRuleCodes, invalidThresholdCodes } = useMemo(() => {
    const entries: SQLAuditRuleOverrideInput[] = [];
    const dirtyCodes = new Set<string>();
    const invalidCodes = new Set<string>();

    for (const rule of rules) {
      const draft = drafts[rule.ruleCode];
      if (!draft) continue;

      let thresholdChanged = false;
      let parsedThreshold: number | null = rule.thresholdInt;
      if (hasThreshold(rule)) {
        const parsed = parseThresholdInput(
          draft.thresholdText,
          rule.minThresholdInt!,
          rule.maxThresholdInt!,
        );
        if (!parsed.valid) {
          invalidCodes.add(rule.ruleCode);
          dirtyCodes.add(rule.ruleCode);
          continue;
        }
        parsedThreshold = parsed.value;
        thresholdChanged = parsedThreshold !== rule.thresholdInt;
      }

      const changed =
        draft.enabled !== rule.enabled ||
        draft.severity !== rule.severity ||
        thresholdChanged;
      if (!changed) continue;

      dirtyCodes.add(rule.ruleCode);
      entries.push({
        ruleCode: rule.ruleCode,
        enabled: draft.enabled,
        severity: draft.severity,
        ...(hasThreshold(rule) && parsedThreshold !== null
          ? { thresholdInt: parsedThreshold }
          : {}),
      });
    }

    return {
      dirtyEntries: entries,
      dirtyRuleCodes: dirtyCodes,
      invalidThresholdCodes: invalidCodes,
    };
  }, [drafts, rules]);

  const dirtyCount = dirtyRuleCodes.size;
  const hasInvalidThresholds = invalidThresholdCodes.size > 0;

  const summary = useMemo(() => {
    let enabled = 0;
    let overrides = 0;
    let locked = 0;
    for (const rule of rules) {
      const draft = getEffectiveDraft(rule);
      if (draft.enabled) enabled += 1;
      if (rule.source !== "builtin") overrides += 1;
      if (rule.locked) locked += 1;
    }
    return { enabled, overrides, locked, total: rules.length };
  }, [getEffectiveDraft, rules]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: rules.length };
    for (const cat of SQL_AUDIT_RULE_CATEGORIES) {
      counts[cat] = 0;
    }
    for (const rule of rules) {
      counts[rule.category] = (counts[rule.category] ?? 0) + 1;
    }
    return counts;
  }, [rules]);

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rules.filter((rule) => {
      if (categoryFilter !== "all" && rule.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const titleKey = `rules.${rule.ruleCode}.title`;
      const descKey = `rules.${rule.ruleCode}.description`;
      const title = t.has(titleKey) ? t(titleKey) : rule.ruleCode;
      const desc = t.has(descKey) ? t(descKey) : "";
      return (
        rule.ruleCode.toLowerCase().includes(q) ||
        title.toLowerCase().includes(q) ||
        desc.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, rules, searchQuery, t]);

  function updateRuleDraft(
    rule: SQLAuditRuleEffectiveItem,
    patch: Partial<RuleDraft>,
  ) {
    if (!canEditRules) return;
    setActionError(null);
    setFeedback(null);
    setDrafts((prev) => {
      const base = prev[rule.ruleCode] ?? {
        enabled: rule.enabled,
        severity: rule.severity,
        thresholdText:
          rule.thresholdInt !== null ? String(rule.thresholdInt) : "",
      };
      const next: RuleDraft = { ...base, ...patch };
      if (rule.locked) {
        next.enabled = true;
        if (SEVERITY_RANK[next.severity] < SEVERITY_RANK[rule.defaultSeverity]) {
          next.severity = rule.defaultSeverity;
        }
      }
      const baseThresholdText =
        rule.thresholdInt !== null ? String(rule.thresholdInt) : "";
      const isBackToBaseline =
        next.enabled === rule.enabled &&
        next.severity === rule.severity &&
        next.thresholdText === baseThresholdText;

      if (isBackToBaseline) {
        const clone = { ...prev };
        delete clone[rule.ruleCode];
        return clone;
      }
      return { ...prev, [rule.ruleCode]: next };
    });
  }

  function handleSelectEnv(envId: number) {
    if (busy || writingRef.current || envId === selectedEnvId) return;
    setSelectedEnvId(envId);
  }

  function handleSelectDryRunEngine(nextEngine: SQLPrecheckEngine) {
    if (nextEngine === dryRunEngine) return;
    invalidateDryRun();
    const prevSamples = SAMPLE_SQLS[dryRunEngine];
    const nextSamples = SAMPLE_SQLS[nextEngine];
    const matchedSample = (
      ["missingPk", "updateNoWhere", "fkManyIndexes"] as const
    ).find((key) => dryRunSql === prevSamples[key]);
    setDryRunEngine(nextEngine);
    if (matchedSample) {
      setDryRunSql(nextSamples[matchedSample]);
    }
  }

  function handleApplySampleSql(sampleKey: SampleSqlKey) {
    invalidateDryRun();
    setDryRunSql(SAMPLE_SQLS[dryRunEngine][sampleKey]);
  }

  async function handleSaveRules() {
    if (
      !canEditRules ||
      busy ||
      writingRef.current ||
      !hasLoadedActivePolicy ||
      dirtyEntries.length === 0 ||
      hasInvalidThresholds
    ) {
      return;
    }
    const envId = selectedEnvId;
    const envLabel = selectedEnvLabel;
    writingRef.current = true;
    cancelInFlightPolicyLoad();
    invalidateDryRun();
    const gen = ++mutationGenRef.current;

    setSaving(true);
    setActionError(null);
    setFeedback(null);
    try {
      const updated = await updateSQLAuditRules({
        environmentId: envId,
        rules: dirtyEntries,
      });
      if (gen !== mutationGenRef.current || selectedEnvIdRef.current !== envId) {
        return;
      }
      setLoadError(null);
      setPolicy(updated);
      setDrafts({});
      setFeedback(t("saveBar.savedFeedback", { env: envLabel }));
    } catch (err: unknown) {
      if (gen !== mutationGenRef.current || selectedEnvIdRef.current !== envId) {
        return;
      }
      setActionError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (gen === mutationGenRef.current) {
        writingRef.current = false;
        setSaving(false);
      }
    }
  }

  async function handleApplyPreset(preset: SQLAuditRulePreset) {
    if (
      !canEditRules ||
      busy ||
      writingRef.current ||
      !hasLoadedActivePolicy
    ) {
      return;
    }
    const envId = selectedEnvId;
    const envLabel = selectedEnvLabel;
    writingRef.current = true;
    cancelInFlightPolicyLoad();
    invalidateDryRun();
    const gen = ++mutationGenRef.current;

    setApplyingPreset(preset);
    setActionError(null);
    setFeedback(null);
    try {
      const updated = await resetSQLAuditRules({
        environmentId: envId,
        preset,
      });
      if (gen !== mutationGenRef.current || selectedEnvIdRef.current !== envId) {
        return;
      }
      setLoadError(null);
      setPolicy(updated);
      setDrafts({});
      setFeedback(
        t("presets.appliedFeedback", {
          env: envLabel,
          preset: t(`presets.${preset}`),
        }),
      );
    } catch (err: unknown) {
      if (gen !== mutationGenRef.current || selectedEnvIdRef.current !== envId) {
        return;
      }
      setActionError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (gen === mutationGenRef.current) {
        writingRef.current = false;
        setApplyingPreset(null);
      }
    }
  }

  const dryRunBytes = useMemo(() => utf8ByteLength(dryRunSql), [dryRunSql]);
  const dryRunTooLarge = dryRunBytes > MAX_SQL_PRECHECK_BYTES;

  async function handleRunDryRun() {
    if (!canDryRun || dryRunning || busy || writingRef.current) return;
    invalidateDryRun();

    const trimmed = dryRunSql.trim();
    if (!trimmed) {
      setDryRunError(t("tester.emptySqlError"));
      return;
    }
    if (dryRunTooLarge) {
      setDryRunError(t("tester.byteLimitExceeded"));
      return;
    }

    const envId = selectedEnvId;
    const envLabel = selectedEnvLabel;
    const gen = ++lintGenRef.current;
    const controller = new AbortController();
    lintAbortRef.current = controller;

    setDryRunning(true);
    setDryRunError(null);
    setDryRunResult(null);
    try {
      const response = await lintChangeSql(
        {
          engine: dryRunEngine,
          sql: dryRunSql,
          environmentId: envId,
        },
        { signal: controller.signal },
      );
      if (
        gen !== lintGenRef.current ||
        controller.signal.aborted ||
        selectedEnvIdRef.current !== envId
      ) {
        return;
      }
      setDryRunResult({
        environmentId: envId,
        environmentLabel: envLabel,
        response,
      });
    } catch (err: unknown) {
      if (
        gen !== lintGenRef.current ||
        controller.signal.aborted ||
        isAbortError(err) ||
        selectedEnvIdRef.current !== envId
      ) {
        return;
      }
      setDryRunError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (gen === lintGenRef.current) {
        lintAbortRef.current = null;
        setDryRunning(false);
      }
    }
  }

  return (
    <div className="space-y-6 pb-8" data-testid="sql-audit-rules-console">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            {t("backToSettings")}
          </Link>
        }
      />

      {/* Environment Selector Tabs */}
      <div className="space-y-2">
        <div
          role="tablist"
          aria-label={t("environmentScopeLabel")}
          className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card p-1.5"
          data-testid="sql-audit-env-tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedEnvId === 0}
            disabled={busy}
            data-testid="sql-audit-env-tab-0"
            onClick={() => handleSelectEnv(0)}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed",
              selectedEnvId === 0
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50",
            )}
          >
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
            <span>{t("globalDefault")}</span>
          </button>

          {environments.map((env) => {
            const active = selectedEnvId === env.id;
            return (
              <button
                key={env.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={busy}
                data-testid={`sql-audit-env-tab-${env.id}`}
                onClick={() => handleSelectEnv(env.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed",
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50",
                )}
              >
                <span>{env.name}</span>
                {env.tier ? (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[10px] uppercase",
                      active
                        ? "bg-primary-foreground/15 text-primary-foreground"
                        : env.tier === "production"
                          ? "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {env.tier}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {envLoadError ? (
          <p className="text-xs text-muted-foreground">
            {t("environmentsLoadError")}
          </p>
        ) : null}
      </div>

      {/* Role-aware Presets Bar (Admin) or Read-Only Notice (Non-Admin) */}
      {isAdmin === false ? (
        <div
          role="status"
          data-testid="sql-audit-readonly-notice"
          className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
        >
          <Shield className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>{t("readOnlyNotice")}</span>
        </div>
      ) : canEditRules ? (
        <div
          data-testid="sql-audit-presets-bar"
          className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Sparkles className="size-4 text-primary" aria-hidden />
              <span>{t("presets.title")}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("presets.description", { env: selectedEnvLabel })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {SQL_AUDIT_RULE_PRESETS.map((preset) => {
              const isReset = preset === "default";
              const isApplyingThis = applyingPreset === preset;
              return (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant={
                    preset === "prod_strict"
                      ? "default"
                      : isReset
                        ? "ghost"
                        : "outline"
                  }
                  disabled={busy || !hasLoadedActivePolicy}
                  data-testid={`sql-audit-preset-${preset}`}
                  onClick={() => void handleApplyPreset(preset)}
                  className={cn(
                    isReset && "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {isApplyingThis ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
                  ) : isReset ? (
                    <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
                  ) : null}
                  {t(`presets.${preset}`)}
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Feedback & Action Errors */}
      {feedback ? (
        <div
          role="status"
          data-testid="sql-audit-feedback"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          <span>{feedback}</span>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          data-testid="sql-audit-action-error"
          className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-800 dark:text-rose-200"
        >
          <ShieldAlert className="size-4 shrink-0" aria-hidden />
          <span>{actionError}</span>
        </div>
      ) : null}

      {/* Summary Stats */}
      {hasLoadedActivePolicy ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">
              {t("summary.enabled")}
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
              {summary.enabled}
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                / {summary.total}
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">
              {t("summary.overrides")}
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
              {summary.overrides}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">
              {t("summary.locked")}
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
              {summary.locked}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">
              {t("summary.total")}
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
              {summary.total}
            </p>
          </div>
        </div>
      ) : null}

      {/* Category Filter Pills & Search */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            className="flex flex-wrap items-center gap-1.5"
            data-testid="sql-audit-category-pills"
          >
            {(["all", ...SQL_AUDIT_RULE_CATEGORIES] as const).map((cat) => {
              const active = categoryFilter === cat;
              const count = categoryCounts[cat] ?? 0;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  data-testid={`sql-audit-category-${cat}`}
                  onClick={() => setCategoryFilter(cat)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>{t(`categories.${cat}`)}</span>
                  <span
                    className={cn(
                      "font-mono text-[10px] tabular-nums",
                      active
                        ? "text-primary-foreground/85"
                        : "text-muted-foreground/80",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("filters.searchPlaceholder")}
              data-testid="sql-audit-search"
              className="h-8 pl-8 pr-8 text-sm"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label={t("filters.clearFilters")}
                onClick={() => setSearchQuery("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>

        {/* Rule List Content */}
        {loadingPolicy ? (
          <div
            data-testid="sql-audit-loading"
            className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"
          >
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>{t("loading")}</span>
          </div>
        ) : loadErrorMessage ? (
          <div
            role="alert"
            data-testid="sql-audit-load-error"
            className="flex flex-col items-center justify-center gap-3 rounded-lg border border-rose-500/35 bg-rose-500/5 px-4 py-8 text-center"
          >
            <p className="text-sm text-rose-700 dark:text-rose-300">
              {loadErrorMessage}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || loadingPolicy}
              data-testid="sql-audit-retry-btn"
              onClick={() => {
                if (busy || writingRef.current) return;
                void loadPolicy(selectedEnvId);
              }}
            >
              {t("retry")}
            </Button>
          </div>
        ) : filteredRules.length === 0 ? (
          <div className="py-6">
            <EmptyState
              title={t("filters.noMatchTitle")}
              description={t("filters.noMatchDescription")}
            />
            <div className="mt-3 flex justify-center">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setCategoryFilter("all");
                  setSearchQuery("");
                }}
              >
                {t("filters.clearFilters")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {t("filters.showingCount", {
                  shown: filteredRules.length,
                  total: rules.length,
                })}
              </span>
              {categoryFilter !== "all" || searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter("all");
                    setSearchQuery("");
                  }}
                  className="text-primary hover:underline"
                >
                  {t("filters.clearFilters")}
                </button>
              ) : null}
            </div>

            <div
              className="divide-y divide-border rounded-lg border border-border bg-background"
              data-testid="sql-audit-rule-list"
            >
              {filteredRules.map((rule) => {
                const draft = getEffectiveDraft(rule);
                const isDirty = dirtyRuleCodes.has(rule.ruleCode);
                const isThresholdInvalid = invalidThresholdCodes.has(
                  rule.ruleCode,
                );
                const titleKey = `rules.${rule.ruleCode}.title`;
                const descKey = `rules.${rule.ruleCode}.description`;
                const title = t.has(titleKey) ? t(titleKey) : rule.ruleCode;
                const description = t.has(descKey) ? t(descKey) : "";
                const severityLockedAtTop =
                  rule.locked &&
                  SEVERITY_RANK[rule.defaultSeverity] >= SEVERITY_RANK.critical;
                const severityDisabled =
                  !canEditRules || busy || severityLockedAtTop;
                const toggleDisabled = !canEditRules || busy || rule.locked;
                const thresholdDisabled =
                  !canEditRules || busy || rule.locked;

                return (
                  <div
                    key={rule.ruleCode}
                    data-testid={`sql-audit-rule-${rule.ruleCode}`}
                    className={cn(
                      "flex flex-col gap-3 px-4 py-3.5 transition-colors md:flex-row md:items-start md:justify-between",
                      !draft.enabled && "bg-muted/20 opacity-85",
                      isDirty && "bg-primary/[0.03]",
                    )}
                  >
                    {/* Left: Title, description & metadata pills */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-foreground">
                          {title}
                        </span>
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                          {rule.ruleCode}
                        </code>
                        <Badge
                          variant="outline"
                          className="text-[10px] font-medium"
                        >
                          {t(`categories.${rule.category}`)}
                        </Badge>
                        <Badge
                          variant="outline"
                          data-testid={`sql-audit-source-${rule.ruleCode}`}
                          className={cn(
                            "text-[10px] font-medium",
                            SOURCE_BADGE_STYLE[rule.source],
                          )}
                        >
                          {t(`sources.${rule.source}`)}
                        </Badge>
                        {rule.locked ? (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <span
                                  tabIndex={0}
                                  title={t("ruleRow.lockedTooltip")}
                                  data-testid={`sql-audit-locked-${rule.ruleCode}`}
                                  className="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                                >
                                  <Lock className="size-2.5" aria-hidden />
                                  {t("ruleRow.lockedBadge")}
                                </span>
                              }
                            />
                            <TooltipContent>
                              {t("ruleRow.lockedTooltip")}
                            </TooltipContent>
                          </Tooltip>
                        ) : null}
                        {isDirty ? (
                          <Badge
                            variant="outline"
                            className="border-primary/40 bg-primary/10 text-[10px] text-primary"
                          >
                            {t("ruleRow.modifiedBadge")}
                          </Badge>
                        ) : null}
                      </div>

                      {description ? (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {description}
                        </p>
                      ) : null}

                      {hasThreshold(rule) ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <label
                            htmlFor={`threshold-${rule.ruleCode}`}
                            className="text-xs font-medium text-foreground"
                          >
                            {t("ruleRow.thresholdLabel")}
                          </label>
                          <Input
                            id={`threshold-${rule.ruleCode}`}
                            type="number"
                            inputMode="numeric"
                            min={rule.minThresholdInt ?? undefined}
                            max={rule.maxThresholdInt ?? undefined}
                            step={1}
                            value={draft.thresholdText}
                            disabled={thresholdDisabled}
                            aria-label={t("ruleRow.thresholdAria", {
                              code: rule.ruleCode,
                            })}
                            aria-invalid={isThresholdInvalid || undefined}
                            data-testid={`sql-audit-threshold-${rule.ruleCode}`}
                            onChange={(e) =>
                              updateRuleDraft(rule, {
                                thresholdText: e.target.value,
                              })
                            }
                            className="h-7 w-32 font-mono text-xs tabular-nums"
                          />
                          <span className="text-[11px] text-muted-foreground">
                            {t("ruleRow.thresholdRange", {
                              min: rule.minThresholdInt!,
                              max: rule.maxThresholdInt!,
                            })}
                          </span>
                          {isThresholdInvalid ? (
                            <span
                              role="alert"
                              className="text-[11px] font-medium text-rose-600 dark:text-rose-400"
                            >
                              {t("ruleRow.thresholdInvalid", {
                                min: rule.minThresholdInt!,
                                max: rule.maxThresholdInt!,
                              })}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {/* Right: Severity selector & enable toggle */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2.5 md:pt-0.5">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "gap-1 font-mono text-[11px]",
                            SEVERITY_BADGE_STYLE[draft.severity],
                          )}
                        >
                          <SeverityIcon severity={draft.severity} />
                          {t(`severities.${draft.severity}`)}
                        </Badge>
                        <select
                          value={draft.severity}
                          disabled={severityDisabled}
                          title={
                            rule.locked ? t("ruleRow.lockedTooltip") : undefined
                          }
                          aria-label={t("ruleRow.severityAria", {
                            code: rule.ruleCode,
                          })}
                          data-testid={`sql-audit-severity-${rule.ruleCode}`}
                          onChange={(e) =>
                            updateRuleDraft(rule, {
                              severity: e.target.value as SQLAuditRuleSeverity,
                            })
                          }
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground focus:border-ring focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {SQL_AUDIT_RULE_SEVERITIES.map((sev) => {
                            const downgradeBlocked =
                              rule.locked &&
                              SEVERITY_RANK[sev] <
                                SEVERITY_RANK[rule.defaultSeverity];
                            return (
                              <option
                                key={sev}
                                value={sev}
                                disabled={downgradeBlocked}
                              >
                                {t(`severities.${sev}`)}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={draft.enabled}
                        aria-label={t("ruleRow.enableAria", {
                          code: rule.ruleCode,
                        })}
                        title={
                          rule.locked ? t("ruleRow.lockedTooltip") : undefined
                        }
                        disabled={toggleDisabled}
                        data-testid={`sql-audit-toggle-${rule.ruleCode}`}
                        onClick={() =>
                          updateRuleDraft(rule, { enabled: !draft.enabled })
                        }
                        className={cn(
                          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                          draft.enabled
                            ? "border-primary bg-primary"
                            : "border-input bg-muted",
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block size-4 rounded-full bg-background shadow-xs transition-transform",
                            draft.enabled ? "translate-x-5.5" : "translate-x-0.5",
                          )}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Dirty-State Sticky Save Bar (Admin Only) */}
      {canEditRules && dirtyCount > 0 ? (
        <div
          data-testid="sql-audit-save-bar"
          className="sticky bottom-4 z-20 flex flex-col gap-3 rounded-xl border border-primary/35 bg-card/95 px-4 py-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-0.5">
            <p
              data-testid="sql-audit-dirty-count"
              className="text-sm font-semibold text-foreground"
            >
              {t("saveBar.unsavedCount", { count: dirtyCount })}
            </p>
            {hasInvalidThresholds ? (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {t("saveBar.invalidThresholds")}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              data-testid="sql-audit-discard-btn"
              onClick={() => {
                setDrafts({});
                setActionError(null);
              }}
            >
              {t("saveBar.discard")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || hasInvalidThresholds || dirtyEntries.length === 0}
              data-testid="sql-audit-save-btn"
              onClick={() => void handleSaveRules()}
            >
              {saving ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
              ) : (
                <Save className="mr-1.5 size-3.5" aria-hidden />
              )}
              {saving ? t("saveBar.saving") : t("saveBar.save")}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Built-in Live SQL Dry-Run Tester */}
      <section
        data-testid="sql-audit-dry-run-tester"
        className="space-y-4 rounded-xl border border-border bg-card p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FlaskConical className="size-4 text-primary" aria-hidden />
              <h2 className="text-base font-semibold text-foreground">
                {t("tester.title")}
              </h2>
              <Badge variant="outline" className="font-mono text-[11px]">
                {selectedEnvLabel}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("tester.description", { env: selectedEnvLabel })}
            </p>
          </div>

          {/* Engine Selector */}
          <div
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background p-1"
            role="group"
            aria-label={t("tester.engineLabel")}
          >
            <button
              type="button"
              aria-pressed={dryRunEngine === "mysql"}
              data-testid="sql-audit-engine-mysql"
              onClick={() => handleSelectDryRunEngine("mysql")}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                dryRunEngine === "mysql"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("tester.engineMysql")}
            </button>
            <button
              type="button"
              aria-pressed={dryRunEngine === "postgresql"}
              data-testid="sql-audit-engine-postgresql"
              onClick={() => handleSelectDryRunEngine("postgresql")}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                dryRunEngine === "postgresql"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("tester.enginePostgresql")}
            </button>
          </div>
        </div>

        {/* Unsaved edits warning */}
        {canEditRules && dirtyCount > 0 ? (
          <div
            role="status"
            data-testid="sql-audit-dry-run-unsaved-warning"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
              <span>
                {t("tester.unsavedWarning", {
                  count: dirtyCount,
                  env: selectedEnvLabel,
                })}
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || hasInvalidThresholds || dirtyEntries.length === 0}
              onClick={() => void handleSaveRules()}
              className="h-7 text-xs"
            >
              {t("tester.saveFirstAction")}
            </Button>
          </div>
        ) : null}

        {/* Viewer notice */}
        {isViewer ? (
          <div
            role="status"
            data-testid="sql-audit-dry-run-viewer-notice"
            className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3.5 py-2 text-xs text-muted-foreground"
          >
            <Shield className="size-3.5 shrink-0" aria-hidden />
            <span>{t("tester.viewerNotice")}</span>
          </div>
        ) : null}

        {/* Quick Sample Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {t("tester.samplesLabel")}:
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="sql-audit-sample-missing-pk"
            onClick={() => handleApplySampleSql("missingPk")}
            className="h-7 text-xs"
          >
            {t("tester.sampleMissingPk")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="sql-audit-sample-update-no-where"
            onClick={() => handleApplySampleSql("updateNoWhere")}
            className="h-7 text-xs"
          >
            {t("tester.sampleUpdateNoWhere")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="sql-audit-sample-fk-indexes"
            onClick={() => handleApplySampleSql("fkManyIndexes")}
            className="h-7 text-xs"
          >
            {t("tester.sampleFkManyIndexes")}
          </Button>
        </div>

        {/* SQL Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="sql-audit-dry-run-textarea"
              className="text-xs font-medium text-foreground"
            >
              {t("tester.sqlLabel")}
            </label>
            <span
              className={cn(
                "font-mono text-[11px] tabular-nums",
                dryRunTooLarge
                  ? "font-medium text-rose-600 dark:text-rose-400"
                  : "text-muted-foreground",
              )}
            >
              {t("tester.byteCounter", {
                bytes: dryRunBytes,
                max: MAX_SQL_PRECHECK_BYTES,
              })}
            </span>
          </div>
          <Textarea
            id="sql-audit-dry-run-textarea"
            rows={5}
            value={dryRunSql}
            onChange={(e) => {
              invalidateDryRun();
              setDryRunSql(e.target.value);
            }}
            placeholder={t("tester.sqlPlaceholder")}
            data-testid="sql-audit-dry-run-input"
            className="font-mono text-xs leading-relaxed"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            disabled={!canDryRun || dryRunning || busy || dryRunTooLarge}
            data-testid="sql-audit-dry-run-btn"
            onClick={() => void handleRunDryRun()}
          >
            {dryRunning ? (
              <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
            ) : (
              <Play className="mr-1.5 size-3.5" aria-hidden />
            )}
            {dryRunning ? t("tester.running") : t("tester.runButton")}
          </Button>
        </div>

        {dryRunError ? (
          <div
            role="alert"
            data-testid="sql-audit-dry-run-error"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            {dryRunError}
          </div>
        ) : null}

        {/* Live Dry-Run Results */}
        {dryRunResult ? (
          <div
            data-testid="sql-audit-dry-run-result"
            className="space-y-2.5 rounded-lg border border-border bg-background p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  data-testid="sql-audit-dry-run-risk"
                  className={cn(
                    "gap-1 font-mono text-[11px]",
                    SEVERITY_BADGE_STYLE[dryRunResult.response.riskLevel],
                  )}
                >
                  <SeverityIcon severity={dryRunResult.response.riskLevel} />
                  {t(`severities.${dryRunResult.response.riskLevel}`)}
                </Badge>
                <span className="text-xs font-medium text-foreground">
                  {t("tester.resultSummary", {
                    env: dryRunResult.environmentLabel,
                    statements: dryRunResult.response.statementCount,
                    findings: dryRunResult.response.findings.length,
                  })}
                </span>
              </div>
              {dryRunResult.response.findingsTruncated ? (
                <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  {t("tester.findingsTruncated")}
                </span>
              ) : null}
            </div>

            {dryRunResult.response.findings.length === 0 ? (
              <p
                data-testid="sql-audit-dry-run-pass"
                className="flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300"
              >
                <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
                {t("tester.noFindings")}
              </p>
            ) : (
              <ul className="space-y-2">
                {dryRunResult.response.findings.map((finding, idx) => {
                  const titleKey = `rules.${finding.ruleCode}.title`;
                  const ruleTitle = t.has(titleKey)
                    ? t(titleKey)
                    : finding.ruleCode;
                  return (
                    <li
                      key={`${finding.ruleCode}-${finding.statementIndex}-${idx}`}
                      data-testid="sql-audit-dry-run-finding"
                      className="rounded-md border border-border bg-card p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "gap-1 font-mono text-[10px]",
                            SEVERITY_BADGE_STYLE[finding.severity],
                          )}
                        >
                          <SeverityIcon severity={finding.severity} />
                          {t(`severities.${finding.severity}`)}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className="font-mono text-[10px]"
                        >
                          {finding.statementIndex > 0
                            ? t("tester.statementIndex", {
                                index: finding.statementIndex,
                              })
                            : t("tester.scriptLevel")}
                        </Badge>
                        <code className="font-mono text-[11px] font-semibold text-foreground">
                          {finding.ruleCode}
                        </code>
                        <span className="text-muted-foreground">
                          · {ruleTitle}
                        </span>
                      </div>
                      <p className="mt-1.5 text-foreground">
                        {finding.message}
                      </p>
                      {finding.suggestion ? (
                        <p className="mt-1 text-muted-foreground">
                          <span className="font-medium">
                            {t("tester.suggestionPrefix")}
                          </span>
                          {finding.suggestion}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
