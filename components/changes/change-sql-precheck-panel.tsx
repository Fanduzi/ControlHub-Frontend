"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { changePreflightQueryKeys } from "@/services/change-preflight";
import {
  attachChangeSqlPrecheck,
  lintChangeSql,
  listChangeSqlPrechecks,
} from "@/services/change-sql-prechecks";
import { getQueryTargets } from "@/services/query-targets";
import type { ChangeRequest } from "@/types/change";
import {
  MAX_SQL_PRECHECK_BYTES,
  type ChangeSQLPrecheck,
  type SQLPrecheckEngine,
  type SQLLintResponse,
} from "@/types/change-sql-precheck";
import type { QueryTarget } from "@/types/query-target";
import {
  SqlPrecheckFindingsList,
  SqlPrecheckHistoryList,
  SqlPrecheckImpactSection,
  SqlPrecheckLiveStatusBadge,
  SqlPrecheckRiskBadge,
} from "./change-sql-precheck-views";

export type ChangeSqlPrecheckPanelProps = {
  change: ChangeRequest;
  canMutate: boolean;
  onPrecheckAttached?: (precheck: ChangeSQLPrecheck) => void;
};

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function isPrecheckSupportedEngine(engine: string): boolean {
  const normalized = engine.trim().toLowerCase();
  return (
    normalized === "mysql" ||
    normalized === "tidb" ||
    normalized === "postgresql" ||
    normalized === "postgres"
  );
}

/**
 * Interactive SQL Change Lint & Read-Only Impact Precheck panel.
 * Mount keyed on `change.id` so switching records always resets local state
 * cleanly; in-flight lint/attach calls also carry an AbortController and
 * monotonic request generation token so stale responses never commit.
 */
function mapTargetEngineToPrecheckEngine(
  raw: string | null | undefined,
): SQLPrecheckEngine | null {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "tidb") return "tidb";
  if (normalized === "postgresql" || normalized === "postgres") {
    return "postgresql";
  }
  if (
    normalized === "mysql" ||
    normalized === "mariadb" ||
    normalized === "percona"
  ) {
    return "mysql";
  }
  return null;
}

export function ChangeSqlPrecheckPanel({
  change,
  canMutate,
  onPrecheckAttached,
}: ChangeSqlPrecheckPanelProps) {
  const t = useTranslations("changes.detail.sqlPrecheck");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [engine, setEngine] = useState<SQLPrecheckEngine>(
    change.latestSqlPrecheck?.engine ?? "mysql",
  );
  const [sqlText, setSqlText] = useState(
    change.latestSqlPrecheck?.sqlText ?? "",
  );
  const [targetResourceId, setTargetResourceId] = useState<string>(
    change.resourceId ? String(change.resourceId) : "",
  );
  const [database, setDatabase] = useState(
    change.latestSqlPrecheck?.databaseName ?? "",
  );
  const [schema, setSchema] = useState(
    change.latestSqlPrecheck?.schemaName ?? "",
  );
  const [pendingEditorOpen, setPendingEditorOpen] = useState(false);

  const [previewResult, setPreviewResult] = useState<SQLLintResponse | null>(
    null,
  );
  const [selectedHistoryId, setSelectedHistoryId] = useState<number | null>(
    null,
  );
  const [historyPage, setHistoryPage] = useState(1);
  const [latestSnapshot, setLatestSnapshot] =
    useState<ChangeSQLPrecheck | null>(null);
  const [busyMode, setBusyMode] = useState<"lint" | "attach" | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelFeedback, setPanelFeedback] = useState<string | null>(null);

  const lintGenRef = useRef(0);
  const lintAbortRef = useRef<AbortController | null>(null);
  const attachGenRef = useRef(0);
  const attachAbortRef = useRef<AbortController | null>(null);
  const hydratedPendingRef = useRef<number | null>(null);
  const hydratedDraftRef = useRef<number | null>(null);
  const userTouchedEditorRef = useRef(false);
  const userTouchedEngineRef = useRef(false);
  const userTouchedTargetRef = useRef(false);
  const userTouchedDatabaseRef = useRef(false);
  const userTouchedSchemaRef = useRef(false);
  const engineRef = useRef<SQLPrecheckEngine>(engine);
  engineRef.current = engine;

  useEffect(() => {
    return () => {
      lintGenRef.current += 1;
      lintAbortRef.current?.abort();
      lintAbortRef.current = null;
      attachGenRef.current += 1;
      attachAbortRef.current?.abort();
      attachAbortRef.current = null;
    };
  }, [change.id]);

  const historyQuery = useQuery({
    queryKey: ["change-sql-prechecks", change.id, historyPage],
    queryFn: ({ signal }) =>
      listChangeSqlPrechecks(
        change.id,
        { page: historyPage, pageSize: 20 },
        { signal },
      ),
    retry: false,
  });

  const targetsQuery = useQuery({
    queryKey: ["sql-precheck-targets"],
    enabled:
      Boolean(change.resourceId) ||
      (canMutate &&
        (change.status === "draft" || change.status === "pending_approval")),
    queryFn: async ({ signal }) => {
      try {
        const res = await getQueryTargets({ page: 1, pageSize: 100 }, { signal });
        return Array.isArray(res?.items) ? res.items : [];
      } catch {
        return [] as QueryTarget[];
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  const historyItems = useMemo(
    () => historyQuery.data?.items ?? [],
    [historyQuery.data?.items],
  );
  const pageOneLatest = historyPage === 1 ? (historyItems[0] ?? null) : null;

  // Preserve the newest attached precheck independently of history pagination so
  // navigating to page 2+ never loses the authoritative latest SQL evidence.
  useEffect(() => {
    if (historyPage === 1 && pageOneLatest) {
      setLatestSnapshot(pageOneLatest);
    } else if (historyPage === 1 && historyQuery.isSuccess && !pageOneLatest) {
      setLatestSnapshot(null);
    }
  }, [historyPage, pageOneLatest, historyQuery.isSuccess]);

  const latestSummary = change.latestSqlPrecheck;
  const latestSummaryId =
    latestSummary && latestSummary.id > 0 ? latestSummary.id : null;
  const prevSummaryIdRef = useRef<number | null>(latestSummaryId);

  // If the change's authoritative latest precheck ID advances (e.g. after a
  // 409 critical-ack refresh while inspecting page 2+), reset pagination back
  // to page 1 and drop any stale snapshot so page 1 immediately hydrates it.
  useEffect(() => {
    if (prevSummaryIdRef.current !== latestSummaryId) {
      prevSummaryIdRef.current = latestSummaryId;
      setLatestSnapshot((prev) =>
        prev && latestSummaryId !== null && prev.id === latestSummaryId
          ? prev
          : null,
      );
      setHistoryPage((prev) => (prev === 1 ? prev : 1));
      void queryClient.invalidateQueries({
        queryKey: ["change-sql-prechecks", change.id],
      });
    }
  }, [latestSummaryId, queryClient, change.id]);

  const latestAttached = pageOneLatest ?? latestSnapshot;

  const isDraft = change.status === "draft";
  const isPendingApproval = change.status === "pending_approval";
  const hasAuthoritativeSummary =
    latestSummary !== null &&
    latestSummary !== undefined &&
    latestSummary.id > 0 &&
    typeof latestSummary.sqlSha256 === "string" &&
    latestSummary.sqlSha256.length > 0;
  const pendingMatchesLatestSummary =
    hasAuthoritativeSummary &&
    latestAttached !== null &&
    latestAttached.id === latestSummary.id &&
    latestAttached.sqlSha256 === latestSummary.sqlSha256;
  const pendingReady =
    isPendingApproval &&
    !historyQuery.isPending &&
    !historyQuery.isError &&
    pendingMatchesLatestSummary;
  const canAttach = canMutate && (isDraft || pendingReady);
  const isSqlLockedToLatest = isPendingApproval;

  // When inspecting a pending_approval change that already has an attached
  // precheck, pre-fill the editor with the exact latest attached SQL & engine
  // so operators can re-run live impact verification against the locked
  // sqlSha256 without hitting 409 change_invalid_transition.
  useEffect(() => {
    if (
      isPendingApproval &&
      latestAttached &&
      pendingMatchesLatestSummary &&
      hydratedPendingRef.current !== latestAttached.id
    ) {
      hydratedPendingRef.current = latestAttached.id;
      setEngine(latestAttached.engine);
      setSqlText(latestAttached.sqlText);
      if (!userTouchedDatabaseRef.current && latestAttached.databaseName) {
        setDatabase(latestAttached.databaseName);
      }
      if (!userTouchedSchemaRef.current && latestAttached.schemaName) {
        setSchema(latestAttached.schemaName);
      }
      if (
        !userTouchedTargetRef.current &&
        !change.resourceId &&
        latestAttached.targetResourceId
      ) {
        setTargetResourceId(String(latestAttached.targetResourceId));
      }
    }
  }, [
    isPendingApproval,
    latestAttached,
    pendingMatchesLatestSummary,
    change.resourceId,
  ]);

  // On draft changes, pre-populate each untouched editor field independently
  // from latestAttached so late history responses never overwrite user edits.
  useEffect(() => {
    if (
      !isDraft ||
      !latestAttached ||
      hydratedDraftRef.current === latestAttached.id
    ) {
      return;
    }
    hydratedDraftRef.current = latestAttached.id;
    const effectiveEngine = userTouchedEngineRef.current
      ? engineRef.current
      : latestAttached.engine;
    if (!userTouchedEngineRef.current) {
      setEngine(latestAttached.engine);
    }
    if (!userTouchedEditorRef.current) {
      setSqlText(latestAttached.sqlText);
    }
    if (!userTouchedDatabaseRef.current && latestAttached.databaseName) {
      setDatabase(latestAttached.databaseName);
    }
    if (
      !userTouchedSchemaRef.current &&
      effectiveEngine === "postgresql" &&
      latestAttached.schemaName
    ) {
      setSchema(latestAttached.schemaName);
    }
    if (
      !userTouchedTargetRef.current &&
      !change.resourceId &&
      latestAttached.targetResourceId
    ) {
      setTargetResourceId(String(latestAttached.targetResourceId));
    }
  }, [isDraft, latestAttached, change.resourceId]);

  const compatibleTargets = useMemo(() => {
    const raw = targetsQuery.data ?? [];
    return raw.filter((target) => {
      if (!isPrecheckSupportedEngine(target.connectionContext.engine)) {
        return false;
      }
      if (change.resourceId && target.resourceId !== change.resourceId) {
        return false;
      }
      return true;
    });
  }, [targetsQuery.data, change.resourceId]);

  const effectiveTargetId = change.resourceId
    ? targetResourceId === ""
      ? ""
      : String(change.resourceId)
    : targetResourceId;

  // Auto-select engine (including "tidb") from the bound target resource when
  // drafting without an attached precheck and the user hasn't picked an engine.
  useEffect(() => {
    if (
      !isDraft ||
      userTouchedEngineRef.current ||
      latestAttached ||
      change.latestSqlPrecheck?.engine
    ) {
      return;
    }
    const targetIdNum = effectiveTargetId
      ? Number.parseInt(effectiveTargetId, 10)
      : change.resourceId;
    if (!targetIdNum) return;
    const matchedTarget = compatibleTargets.find(
      (item) => item.resourceId === targetIdNum,
    );
    const derived = mapTargetEngineToPrecheckEngine(
      matchedTarget?.connectionContext.engine,
    );
    if (derived && derived !== engine) {
      setEngine(derived);
    }
  }, [
    isDraft,
    latestAttached,
    change.latestSqlPrecheck?.engine,
    effectiveTargetId,
    change.resourceId,
    compatibleTargets,
    engine,
  ]);

  const byteCount = useMemo(() => utf8ByteLength(sqlText), [sqlText]);
  const sqlEmpty = sqlText.trim().length === 0;
  const bytesExceeded = byteCount > MAX_SQL_PRECHECK_BYTES;

  const selectedPrecheck = useMemo(() => {
    if (previewResult) return null;
    if (selectedHistoryId !== null) {
      return historyItems.find((item) => item.id === selectedHistoryId) ?? latestAttached;
    }
    return latestAttached;
  }, [previewResult, selectedHistoryId, historyItems, latestAttached]);

  function invalidatePendingLint() {
    lintGenRef.current += 1;
    lintAbortRef.current?.abort();
    lintAbortRef.current = null;
    setPreviewResult(null);
    setBusyMode((current) => (current === "lint" ? null : current));
  }

  function beginLintRequest(): { gen: number; signal: AbortSignal } {
    lintAbortRef.current?.abort();
    const controller = new AbortController();
    lintAbortRef.current = controller;
    lintGenRef.current += 1;
    return { gen: lintGenRef.current, signal: controller.signal };
  }

  function beginAttachRequest(): { gen: number; signal: AbortSignal } {
    invalidatePendingLint();
    attachAbortRef.current?.abort();
    const controller = new AbortController();
    attachAbortRef.current = controller;
    attachGenRef.current += 1;
    return { gen: attachGenRef.current, signal: controller.signal };
  }

  async function handleLintPreview() {
    if (!canMutate || sqlEmpty || bytesExceeded) return;
    setPanelError(null);
    setPanelFeedback(null);
    setBusyMode("lint");
    const { gen, signal } = beginLintRequest();
    try {
      const scopeEnvId =
        typeof change.scopeEnvironmentId === "number" &&
        Number.isSafeInteger(change.scopeEnvironmentId) &&
        change.scopeEnvironmentId > 0
          ? change.scopeEnvironmentId
          : undefined;
      const result = await lintChangeSql(
        {
          engine,
          sql: sqlText,
          ...(scopeEnvId !== undefined ? { environmentId: scopeEnvId } : {}),
        },
        { signal },
      );
      if (gen !== lintGenRef.current || signal.aborted) return;
      setPreviewResult(result);
      setSelectedHistoryId(null);
    } catch (err) {
      if (gen !== lintGenRef.current || signal.aborted) return;
      setPanelError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (gen === lintGenRef.current) {
        setBusyMode((current) => (current === "lint" ? null : current));
      }
    }
  }

  async function handleAttachPrecheck() {
    if (!canAttach || bytesExceeded) return;
    const submitEngine =
      isPendingApproval && latestAttached ? latestAttached.engine : engine;
    const submitSql =
      isPendingApproval && latestAttached ? latestAttached.sqlText : sqlText;
    if (submitSql.trim().length === 0) return;

    setPanelError(null);
    setPanelFeedback(null);
    const { gen, signal } = beginAttachRequest();
    setBusyMode("attach");
    const parsedTarget = effectiveTargetId
      ? Number.parseInt(effectiveTargetId, 10)
      : undefined;
    const hasValidTarget =
      typeof parsedTarget === "number" &&
      Number.isInteger(parsedTarget) &&
      parsedTarget > 0;
    try {
      const created = await attachChangeSqlPrecheck(
        change.id,
        {
          engine: submitEngine,
          sql: submitSql,
          ...(hasValidTarget
            ? {
                targetResourceId: parsedTarget,
                ...(database.trim() ? { database: database.trim() } : {}),
                ...(submitEngine === "postgresql" && schema.trim()
                  ? { schema: schema.trim() }
                  : {}),
              }
            : {}),
        },
        { signal },
      );
      if (gen !== attachGenRef.current || signal.aborted) return;
      setPreviewResult(null);
      setLatestSnapshot(created);
      setHistoryPage(1);
      setSelectedHistoryId(created.id);
      setPanelFeedback(
        t("attachedFeedback", {
          id: created.id,
          risk: t(`riskLevels.${created.riskLevel}`),
        }),
      );
      await queryClient.invalidateQueries({
        queryKey: ["change-sql-prechecks", change.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["change-detail", change.id],
      });
      await queryClient.invalidateQueries({
        queryKey: changePreflightQueryKeys.forChange(change.id),
      });
      onPrecheckAttached?.(created);
    } catch (err) {
      if (gen !== attachGenRef.current || signal.aborted) return;
      setPanelError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (gen === attachGenRef.current) {
        setBusyMode((current) => (current === "attach" ? null : current));
      }
    }
  }

  const lockedSha =
    latestAttached?.sqlSha256 ?? change.latestSqlPrecheck?.sqlSha256 ?? "";

  const resolvedChangeResourceName = useMemo(() => {
    if (!change.resourceId) return null;
    return (
      change.resourceDisplayName ||
      change.resourceName ||
      compatibleTargets.find((item) => item.resourceId === change.resourceId)
        ?.displayName ||
      t("resourceFallback", { id: change.resourceId })
    );
  }, [
    change.resourceId,
    change.resourceDisplayName,
    change.resourceName,
    compatibleTargets,
    t,
  ]);

  const resolvePrecheckTargetName = (targetResId: number | null) => {
    if (!targetResId) return null;
    if (change.resourceId && targetResId === change.resourceId) {
      return resolvedChangeResourceName;
    }
    return (
      targetsQuery.data?.find((item) => item.resourceId === targetResId)
        ?.displayName ?? t("resourceFallback", { id: targetResId })
    );
  };

  const showEditorForm = isDraft || (isPendingApproval && pendingEditorOpen);

  return (
    <section
      data-testid="change-sql-precheck-panel"
      className="space-y-4 rounded-lg border border-border bg-card p-3.5"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <FileCode2 className="size-4 text-primary" aria-hidden />
            <h4 className="text-sm font-semibold text-foreground">{t("title")}</h4>
          </div>
          {canMutate && isPendingApproval ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="sql-precheck-rerun-toggle"
              aria-expanded={pendingEditorOpen}
              onClick={() => setPendingEditorOpen((prev) => !prev)}
            >
              {pendingEditorOpen ? (
                <ChevronDown className="mr-1 size-3" aria-hidden />
              ) : (
                <ChevronRight className="mr-1 size-3" aria-hidden />
              )}
              {t("rerunLivePrecheckToggle")}
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">{t("description")}</p>
      </div>

      {!canMutate ? (
        <p
          data-testid="sql-precheck-viewer-notice"
          className="rounded-md border border-border bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground"
        >
          {t("viewerReadOnlyHint")}
        </p>
      ) : (
        <div className="space-y-3">
          {isPendingApproval ? (
            <div
              data-testid="sql-precheck-pending-notice"
              className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-800 dark:text-amber-200"
            >
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                {historyQuery.isPending
                  ? t("historyLoading")
                  : historyQuery.isError
                    ? t("historyError")
                    : pendingReady
                      ? t("pendingApprovalHint", { sha: lockedSha.slice(0, 12) })
                      : t("pendingApprovalNoBaseHint")}
              </span>
            </div>
          ) : !isDraft ? (
            <p className="rounded-md border border-border bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground">
              {t("statusLockedHint")}
            </p>
          ) : null}

          {showEditorForm ? (
            <>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-foreground">
                    {t("engineLabel")}
                  </span>
                  <select
                    data-testid="sql-precheck-engine-select"
                    aria-label={t("engineLabel")}
                    value={engine}
                    disabled={busyMode !== null || isSqlLockedToLatest}
                    onChange={(e) => {
                      const nextEngine = e.target.value as SQLPrecheckEngine;
                      userTouchedEngineRef.current = true;
                      invalidatePendingLint();
                      setEngine(nextEngine);
                      setPanelError(null);
                      if (nextEngine !== "postgresql") {
                        userTouchedSchemaRef.current = true;
                        setSchema("");
                      }
                    }}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    <option value="mysql">{t("engineMysql")}</option>
                    <option value="tidb">{t("engineTidb")}</option>
                    <option value="postgresql">{t("enginePostgresql")}</option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-foreground">
                    {t("targetLabel")}
                  </span>
                  <select
                    data-testid="sql-precheck-target-select"
                    aria-label={t("targetLabel")}
                    value={effectiveTargetId}
                    disabled={busyMode !== null || !canAttach}
                    onChange={(e) => {
                      userTouchedTargetRef.current = true;
                      userTouchedDatabaseRef.current = true;
                      userTouchedSchemaRef.current = true;
                      setTargetResourceId(e.target.value);
                      setDatabase("");
                      setSchema("");
                    }}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    <option value="">{t("targetNone")}</option>
                    {change.resourceId ? (
                      <option value={String(change.resourceId)}>
                        {resolvedChangeResourceName}
                      </option>
                    ) : (
                      compatibleTargets.map((target) => (
                        <option
                          key={target.resourceId}
                          value={String(target.resourceId)}
                        >
                          {target.displayName} ({target.connectionContext.engine}{" "}
                          · {target.connectionContext.environment})
                        </option>
                      ))
                    )}
                  </select>
                  {change.resourceId ? (
                    <span className="block text-[11px] text-muted-foreground">
                      {t("targetLockedHint", {
                        id: resolvedChangeResourceName ?? `#${change.resourceId}`,
                      })}
                    </span>
                  ) : null}
                </label>
              </div>

              {effectiveTargetId ? (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="space-y-1 text-xs">
                    <span className="font-medium text-foreground">
                      {t("databaseLabel")}
                    </span>
                    <Input
                      data-testid="sql-precheck-database-input"
                      value={database}
                      disabled={busyMode !== null || !canAttach}
                      onChange={(e) => {
                        userTouchedDatabaseRef.current = true;
                        setDatabase(e.target.value);
                      }}
                      placeholder={t("databasePlaceholder")}
                      className="h-8 text-xs"
                    />
                  </label>
                  {engine === "postgresql" ? (
                    <label className="space-y-1 text-xs">
                      <span className="font-medium text-foreground">
                        {t("schemaLabel")}
                      </span>
                      <Input
                        data-testid="sql-precheck-schema-input"
                        value={schema}
                        disabled={busyMode !== null || !canAttach}
                        onChange={(e) => {
                          userTouchedSchemaRef.current = true;
                          setSchema(e.target.value);
                        }}
                        placeholder={t("schemaPlaceholder")}
                        className="h-8 text-xs"
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor={`sql-precheck-editor-${change.id}`}
                    className="font-medium text-foreground"
                  >
                    {t("sqlLabel")}
                  </label>
                  <span
                    data-testid="sql-precheck-byte-counter"
                    className={
                      bytesExceeded
                        ? "font-medium tabular-nums text-destructive"
                        : "tabular-nums text-muted-foreground"
                    }
                  >
                    {t("byteCounter", {
                      bytes: byteCount.toLocaleString(),
                      max: MAX_SQL_PRECHECK_BYTES.toLocaleString(),
                    })}
                  </span>
                </div>
                <Textarea
                  id={`sql-precheck-editor-${change.id}`}
                  data-testid="sql-precheck-sql-input"
                  value={sqlText}
                  readOnly={isSqlLockedToLatest}
                  disabled={busyMode !== null}
                  onChange={(e) => {
                    userTouchedEditorRef.current = true;
                    invalidatePendingLint();
                    setSqlText(e.target.value);
                    setPanelError(null);
                  }}
                  placeholder={t("sqlPlaceholder")}
                  rows={5}
                  className="font-mono text-xs"
                />
                {bytesExceeded ? (
                  <p
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {t("byteLimitExceeded")}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="sql-precheck-lint-button"
                  disabled={busyMode !== null || sqlEmpty || bytesExceeded}
                  onClick={() => void handleLintPreview()}
                >
                  <Sparkles className="mr-1.5 size-3.5" aria-hidden />
                  <StablePendingLabel
                    pending={busyMode === "lint"}
                    idle={t("lintPreview")}
                    pendingLabel={t("linting")}
                  />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  data-testid="sql-precheck-attach-button"
                  disabled={
                    busyMode !== null || !canAttach || sqlEmpty || bytesExceeded
                  }
                  onClick={() => void handleAttachPrecheck()}
                >
                  <StablePendingLabel
                    pending={busyMode === "attach"}
                    idle={
                      isPendingApproval
                        ? t("rerunLivePrecheck")
                        : t("attachPrecheck")
                    }
                    pendingLabel={t("attaching")}
                  />
                </Button>
              </div>
            </>
          ) : null}
        </div>
      )}

      {panelError ? (
        <div
          role="alert"
          data-testid="sql-precheck-error"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs font-medium text-destructive"
        >
          {panelError}
        </div>
      ) : null}

      {panelFeedback ? (
        <div
          role="status"
          data-testid="sql-precheck-feedback"
          className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300"
        >
          {panelFeedback}
        </div>
      ) : null}

      {previewResult ? (
        <div
          data-testid="sql-precheck-preview-result"
          className="space-y-3 rounded-md border border-border bg-muted/20 p-3"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className="text-[11px]">
              {t("previewBadge")}
            </Badge>
            <SqlPrecheckRiskBadge riskLevel={previewResult.riskLevel} />
            <Badge variant="outline" className="font-mono text-[10px]">
              {previewResult.engine}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {t("statementCount", { count: previewResult.statementCount })}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              SHA-256: {previewResult.sqlSha256.slice(0, 12)}
            </span>
          </div>
          <SqlPrecheckFindingsList
            findings={previewResult.findings}
            truncated={previewResult.findingsTruncated}
          />
        </div>
      ) : selectedPrecheck ? (
        <div
          data-testid="sql-precheck-active-record"
          className="space-y-3 rounded-md border border-border bg-muted/20 p-3"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className="font-mono text-[11px]">
              {t("attachedBadge", { id: selectedPrecheck.id })}
            </Badge>
            <SqlPrecheckRiskBadge riskLevel={selectedPrecheck.riskLevel} />
            <SqlPrecheckLiveStatusBadge
              status={selectedPrecheck.liveCheckStatus}
            />
            <Badge variant="outline" className="font-mono text-[10px]">
              {selectedPrecheck.engine}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {t("statementCount", { count: selectedPrecheck.statementCount })}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              SHA-256: {selectedPrecheck.sqlSha256.slice(0, 12)}
            </span>
          </div>
          {(selectedPrecheck.targetResourceId ||
            selectedPrecheck.databaseName ||
            selectedPrecheck.impact?.databaseName) ? (
            <div
              data-testid="sql-precheck-active-target"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground"
            >
              {selectedPrecheck.targetResourceId ? (
                <span>
                  <span className="font-medium text-foreground">
                    {t("evidenceTargetLabel")}:{" "}
                  </span>
                  {resolvePrecheckTargetName(selectedPrecheck.targetResourceId)}
                </span>
              ) : null}
              {selectedPrecheck.databaseName ||
              selectedPrecheck.impact?.databaseName ? (
                <span className="font-mono">
                  <span className="font-sans font-medium text-foreground">
                    {t("evidenceDatabaseLabel")}:{" "}
                  </span>
                  {selectedPrecheck.databaseName ||
                    selectedPrecheck.impact?.databaseName}
                  {selectedPrecheck.schemaName ||
                  selectedPrecheck.impact?.schemaName
                    ? `.${selectedPrecheck.schemaName || selectedPrecheck.impact?.schemaName}`
                    : ""}
                </span>
              ) : null}
            </div>
          ) : null}
          {selectedPrecheck.sqlText ? (
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-muted-foreground">
                {t("attachedSqlLabel")}
              </p>
              <pre
                data-testid="sql-precheck-active-sql"
                className="max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-border/80 bg-background p-2.5 font-mono text-xs text-foreground"
              >
                {selectedPrecheck.sqlText}
              </pre>
            </div>
          ) : null}
          <SqlPrecheckFindingsList
            findings={selectedPrecheck.findings}
            truncated={selectedPrecheck.findingsTruncated}
          />
          {selectedPrecheck.impact ? (
            <SqlPrecheckImpactSection impact={selectedPrecheck.impact} />
          ) : null}
        </div>
      ) : null}

      <SqlPrecheckHistoryList
        items={historyItems}
        selectedId={selectedPrecheck?.id ?? null}
        approvedPrecheckId={change.approvedSqlPrecheckId}
        locale={locale}
        canLoadIntoEditor={canMutate && isDraft}
        isLoading={historyQuery.isPending}
        isError={historyQuery.isError}
        pageInfo={historyQuery.data?.pageInfo ?? null}
        onPageChange={(nextPage) => setHistoryPage(nextPage)}
        onSelect={(item) => {
          invalidatePendingLint();
          setSelectedHistoryId(item.id);
        }}
        onLoadSql={(item) => {
          invalidatePendingLint();
          setEngine(item.engine);
          setSqlText(item.sqlText);
          setPanelError(null);
          setSelectedHistoryId(item.id);
        }}
      />
    </section>
  );
}
