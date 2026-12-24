"use client";

import {
  Fragment,
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Filter,
  History,
  Info,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  getDatabaseWorkload,
} from "@/services/db-diagnostics";
import {
  DB_WORKLOAD_METRICS,
  DB_WORKLOAD_OPS,
  DB_WORKLOAD_PRESET_WINDOWS,
  type DBDiagEngine,
  type DBWorkloadAttributionResponse,
  type DBWorkloadAttributionSource,
  type DBWorkloadCapabilityStatus,
  type DBWorkloadMetric,
  type DBWorkloadOp,
  type DBWorkloadPresetWindow,
  type DBWorkloadTableRank,
  type DBWorkloadWindow,
} from "@/types/db-diagnostics";
import { formatMs, formatPct } from "./db-diag-badges";
import { DBDiagWorkloadChart } from "./db-diag-workload-chart";
import { buildTableLifecycleHref } from "./db-health-utils";
import {
  type CustomWorkloadRangeErrorReason,
  formatDateTimeSafe,
  normalizeCustomRangeInputToRFC3339,
  toDateTimeLocalInputValue,
  validateCustomWorkloadRange,
} from "./db-workload-utils";

export type DBWorkloadFilterState = {
  window: DBWorkloadWindow;
  from: string;
  to: string;
  op: DBWorkloadOp;
  metric: DBWorkloadMetric;
  table: string;
};

export type DBDiagWorkloadTabProps = {
  resourceId: number;
  engine?: DBDiagEngine | string | null;
  targetGeneration: number | null;
  persistedOnly?: boolean;
  initialWindow?: DBWorkloadWindow;
  initialFrom?: string;
  initialTo?: string;
  initialOp?: DBWorkloadOp;
  initialMetric?: DBWorkloadMetric;
  initialTable?: string;
  onFiltersChange?: (filters: DBWorkloadFilterState) => void;
};

function opBadgeToneClass(op: DBWorkloadOp): string {
  switch (op) {
    case "delete":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "update":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "insert":
    case "write":
      return "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300";
    case "select":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "all":
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function capabilityBannerToneClass(status: DBWorkloadCapabilityStatus): string {
  switch (status) {
    case "permission_denied":
    case "drift":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "partial":
    case "unavailable":
      return "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200";
    case "unconfigured":
    case "unsupported":
    default:
      return "border-border bg-muted/40 text-muted-foreground";
  }
}

function sourceBadgeToneClass(source: DBWorkloadAttributionSource): string {
  switch (source) {
    case "hybrid":
      return "border-primary/35 bg-primary/10 text-primary";
    case "digest_ast":
      return "border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300";
    case "table_io":
    default:
      return "border-border bg-muted/50 text-muted-foreground";
  }
}

export function DBDiagWorkloadTab({
  resourceId,
  engine = null,
  targetGeneration,
  persistedOnly = false,
  initialWindow = "1h",
  initialFrom = "",
  initialTo = "",
  initialOp = "all",
  initialMetric = "rows_affected",
  initialTable = "",
  onFiltersChange,
}: DBDiagWorkloadTabProps) {
  const t = useTranslations("dbDiagnostics.workload");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const resolvedInitialWindow: DBWorkloadWindow =
    initialWindow === "custom" || Boolean(initialFrom) || Boolean(initialTo)
      ? "custom"
      : initialWindow;

  const [windowVal, setWindowVal] = useState<DBWorkloadWindow>(
    resolvedInitialWindow,
  );
  const [lastPresetWindow, setLastPresetWindow] =
    useState<DBWorkloadPresetWindow>(
      resolvedInitialWindow === "custom" ? "1h" : resolvedInitialWindow,
    );
  const [customFrom, setCustomFrom] = useState(
    resolvedInitialWindow === "custom" ? initialFrom : "",
  );
  const [customTo, setCustomTo] = useState(
    resolvedInitialWindow === "custom" ? initialTo : "",
  );
  const [customFromDraft, setCustomFromDraft] = useState(() =>
    resolvedInitialWindow === "custom"
      ? toDateTimeLocalInputValue(initialFrom)
      : "",
  );
  const [customToDraft, setCustomToDraft] = useState(() =>
    resolvedInitialWindow === "custom"
      ? toDateTimeLocalInputValue(initialTo)
      : "",
  );
  const [customFromOriginIso, setCustomFromOriginIso] = useState(
    resolvedInitialWindow === "custom" ? initialFrom : "",
  );
  const [customToOriginIso, setCustomToOriginIso] = useState(
    resolvedInitialWindow === "custom" ? initialTo : "",
  );
  const [customRangeOpen, setCustomRangeOpen] = useState(
    resolvedInitialWindow === "custom",
  );
  const [customInputError, setCustomInputError] =
    useState<CustomWorkloadRangeErrorReason | null>(null);
  const [op, setOp] = useState<DBWorkloadOp>(initialOp);
  const [metric, setMetric] = useState<DBWorkloadMetric>(initialMetric);
  const [tableInput, setTableInput] = useState(initialTable);
  const [submittedTable, setSubmittedTable] = useState(initialTable);
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>(
    {},
  );
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeResourceIdRef = useRef(resourceId);
  const activeTargetGenerationRef = useRef<number | null>(targetGeneration);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);
  const publishSeqRef = useRef(0);
  const manualPublishEpochByKeyRef = useRef<Map<string, number>>(new Map());
  const prevResourceIdRef = useRef(resourceId);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      refreshAbortRef.current?.abort();
      refreshSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    activeResourceIdRef.current = resourceId;
    activeTargetGenerationRef.current = targetGeneration;
  }, [resourceId, targetGeneration]);

  // Reset local state cleanly when switching database target without stale carryover.
  useEffect(() => {
    if (prevResourceIdRef.current !== resourceId) {
      prevResourceIdRef.current = resourceId;
      refreshAbortRef.current?.abort();
      refreshSeqRef.current += 1;
      setRefreshing(false);
      setRefreshError(null);
      setExpandedTables({});
      const nextWin: DBWorkloadWindow =
        initialWindow === "custom" || Boolean(initialFrom) || Boolean(initialTo)
          ? "custom"
          : initialWindow;
      const nextFrom = nextWin === "custom" ? initialFrom : "";
      const nextTo = nextWin === "custom" ? initialTo : "";
      setWindowVal(nextWin);
      setLastPresetWindow(nextWin === "custom" ? "1h" : nextWin);
      setCustomFrom(nextFrom);
      setCustomTo(nextTo);
      setCustomFromDraft(
        nextWin === "custom" ? toDateTimeLocalInputValue(nextFrom) : "",
      );
      setCustomToDraft(
        nextWin === "custom" ? toDateTimeLocalInputValue(nextTo) : "",
      );
      setCustomFromOriginIso(nextFrom);
      setCustomToOriginIso(nextTo);
      setCustomRangeOpen(nextWin === "custom");
      setCustomInputError(null);
      setOp(initialOp);
      setMetric(initialMetric);
      setTableInput(initialTable);
      setSubmittedTable(initialTable);
    }
  }, [
    resourceId,
    initialWindow,
    initialFrom,
    initialTo,
    initialOp,
    initialMetric,
    initialTable,
  ]);

  // Sync external deep-link / back-forward / replication-culprit filter updates cleanly without loops.
  useEffect(() => {
    const nextWin: DBWorkloadWindow =
      initialWindow === "custom" || Boolean(initialFrom) || Boolean(initialTo)
        ? "custom"
        : initialWindow;
    const nextFrom = nextWin === "custom" ? initialFrom : "";
    const nextTo = nextWin === "custom" ? initialTo : "";
    if (nextWin !== windowVal) {
      setWindowVal(nextWin);
      if (nextWin !== "custom") {
        setLastPresetWindow(nextWin);
        setCustomRangeOpen(false);
        setCustomInputError(null);
      } else {
        setCustomRangeOpen(true);
      }
    }
    if (nextFrom !== customFrom) {
      setCustomFrom(nextFrom);
      setCustomFromDraft(toDateTimeLocalInputValue(nextFrom));
      setCustomFromOriginIso(nextFrom);
    }
    if (nextTo !== customTo) {
      setCustomTo(nextTo);
      setCustomToDraft(toDateTimeLocalInputValue(nextTo));
      setCustomToOriginIso(nextTo);
    }
    if (initialOp !== op) setOp(initialOp);
    if (initialMetric !== metric) setMetric(initialMetric);
    if (initialTable !== submittedTable) {
      setSubmittedTable(initialTable);
      setTableInput(initialTable);
    }
  }, [initialWindow, initialFrom, initialTo, initialOp, initialMetric, initialTable]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeCustomValidation = useMemo(
    () =>
      windowVal === "custom"
        ? validateCustomWorkloadRange(customFrom, customTo)
        : null,
    [windowVal, customFrom, customTo],
  );

  const hasValidCustomRange =
    windowVal === "custom" && activeCustomValidation?.ok === true;
  const hasInvalidCustomRange =
    windowVal === "custom" && activeCustomValidation?.ok === false;
  const customRangeErrorReason: CustomWorkloadRangeErrorReason | null =
    customInputError ??
    (activeCustomValidation && !activeCustomValidation.ok
      ? activeCustomValidation.reason
      : null);

  const queryParams = useMemo(
    () => ({
      window: windowVal,
      from: hasValidCustomRange ? activeCustomValidation.fromIso : undefined,
      to: hasValidCustomRange ? activeCustomValidation.toIso : undefined,
      op,
      metric,
      table: submittedTable || undefined,
      limit: 10,
    }),
    [
      windowVal,
      hasValidCustomRange,
      activeCustomValidation,
      op,
      metric,
      submittedTable,
    ],
  );

  const queryKey = useMemo(
    () =>
      dbDiagnosticsQueryKeys.workload(resourceId, {
        targetGeneration,
        window: queryParams.window,
        from: queryParams.from,
        to: queryParams.to,
        op: queryParams.op,
        metric: queryParams.metric,
        table: queryParams.table,
        limit: queryParams.limit,
      }),
    [resourceId, targetGeneration, queryParams],
  );

  // Cancel any in-flight manual refresh if query parameters or target generation change.
  useEffect(() => {
    if (refreshAbortRef.current) {
      refreshAbortRef.current.abort();
      refreshAbortRef.current = null;
      refreshSeqRef.current += 1;
      setRefreshing(false);
    }
  }, [queryKey]);

  const workloadQuery = useQuery({
    queryKey,
    enabled: !hasInvalidCustomRange,
    // When targetGeneration is null (unverified outage fallback), never reuse
    // an "unknown" cache entry across outages or rebinds; always fetch fresh
    // persisted rows directly from the backend.
    ...(targetGeneration === null
      ? {
          staleTime: 0,
          gcTime: 0,
          refetchOnMount: "always" as const,
        }
      : {}),
    queryFn: async ({ signal }) => {
      const keyHash = JSON.stringify(queryKey);
      const startEpoch = manualPublishEpochByKeyRef.current.get(keyHash) ?? 0;
      const result = await getDatabaseWorkload(resourceId, queryParams, {
        signal,
      });
      const latestEpoch = manualPublishEpochByKeyRef.current.get(keyHash) ?? 0;
      if (latestEpoch > startEpoch) {
        const cached =
          queryClient.getQueryData<DBWorkloadAttributionResponse>(queryKey);
        if (cached) {
          return cached;
        }
      }
      return result;
    },
    retry: false,
  });

  // Strict stale-target & target-generation guard so switching target or rebinding
  // generation never displays prior target/generation rows.
  const data =
    workloadQuery.data &&
    workloadQuery.data.resourceId === resourceId &&
    (targetGeneration === null ||
      workloadQuery.data.targetGeneration === targetGeneration ||
      workloadQuery.data.targetGeneration === 0)
      ? workloadQuery.data
      : null;

  function emitFilters(next: DBWorkloadFilterState) {
    onFiltersChange?.(next);
  }

  function handleSelectPresetWindow(preset: DBWorkloadPresetWindow) {
    setWindowVal(preset);
    setLastPresetWindow(preset);
    setCustomFrom("");
    setCustomTo("");
    setCustomFromDraft("");
    setCustomToDraft("");
    setCustomFromOriginIso("");
    setCustomToOriginIso("");
    setCustomRangeOpen(false);
    setCustomInputError(null);
    setRefreshError(null);
    emitFilters({
      window: preset,
      from: "",
      to: "",
      op,
      metric,
      table: submittedTable,
    });
  }

  function applyCustomRange(fromIso: string, toIso: string) {
    const validation = validateCustomWorkloadRange(fromIso, toIso);
    if (!validation.ok) {
      setCustomInputError(validation.reason);
      return;
    }
    setWindowVal("custom");
    setCustomFrom(validation.fromIso);
    setCustomTo(validation.toIso);
    setCustomFromDraft(toDateTimeLocalInputValue(validation.fromIso));
    setCustomToDraft(toDateTimeLocalInputValue(validation.toIso));
    setCustomFromOriginIso(validation.fromIso);
    setCustomToOriginIso(validation.toIso);
    setCustomRangeOpen(true);
    setCustomInputError(null);
    setRefreshError(null);
    emitFilters({
      window: "custom",
      from: validation.fromIso,
      to: validation.toIso,
      op,
      metric,
      table: submittedTable,
    });
  }

  function handleBrushRange(fromIso: string, toIso: string) {
    applyCustomRange(fromIso, toIso);
  }

  function handleToggleCustomRangePanel() {
    const nextOpen = !customRangeOpen;
    setCustomRangeOpen(nextOpen);
    if (nextOpen && !customFromDraft && !customToDraft && data) {
      setCustomFromDraft(toDateTimeLocalInputValue(data.from));
      setCustomToDraft(toDateTimeLocalInputValue(data.to));
      setCustomFromOriginIso(data.from);
      setCustomToOriginIso(data.to);
    }
    if (!nextOpen) {
      setCustomInputError(null);
    }
  }

  function handleCustomRangeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedFrom = normalizeCustomRangeInputToRFC3339(
      customFromDraft,
      customFromOriginIso,
    );
    const normalizedTo = normalizeCustomRangeInputToRFC3339(
      customToDraft,
      customToOriginIso,
    );
    applyCustomRange(normalizedFrom, normalizedTo);
  }

  function handleResetZoom() {
    handleSelectPresetWindow(lastPresetWindow);
  }

  function handleOpChange(nextOp: DBWorkloadOp) {
    setOp(nextOp);
    setRefreshError(null);
    emitFilters({
      window: windowVal,
      from: windowVal === "custom" ? customFrom : "",
      to: windowVal === "custom" ? customTo : "",
      op: nextOp,
      metric,
      table: submittedTable,
    });
  }

  function handleMetricChange(nextMetric: DBWorkloadMetric) {
    setMetric(nextMetric);
    setRefreshError(null);
    emitFilters({
      window: windowVal,
      from: windowVal === "custom" ? customFrom : "",
      to: windowVal === "custom" ? customTo : "",
      op,
      metric: nextMetric,
      table: submittedTable,
    });
  }

  function commitTableFilter(nextTable: string) {
    const trimmed = nextTable.trim();
    setTableInput(trimmed);
    setSubmittedTable(trimmed);
    setRefreshError(null);
    emitFilters({
      window: windowVal,
      from: windowVal === "custom" ? customFrom : "",
      to: windowVal === "custom" ? customTo : "",
      op,
      metric,
      table: trimmed,
    });
  }

  function handleTableSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    commitTableFilter(tableInput);
  }

  async function handleRefreshSample() {
    if (persistedOnly || hasInvalidCustomRange) return;
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    refreshSeqRef.current += 1;
    const seq = refreshSeqRef.current;
    const reqResourceId = resourceId;
    const reqTargetGeneration = targetGeneration;
    const reqQueryKey = queryKey;
    const reqKeyHash = JSON.stringify(reqQueryKey);

    setRefreshing(true);
    setRefreshError(null);
    try {
      const fresh = await getDatabaseWorkload(
        reqResourceId,
        { ...queryParams, refresh: true },
        { signal: controller.signal },
      );
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        refreshSeqRef.current !== seq ||
        activeResourceIdRef.current !== reqResourceId ||
        activeTargetGenerationRef.current !== reqTargetGeneration
      ) {
        return;
      }
      const matchesGeneration =
        reqTargetGeneration === null ||
        fresh.targetGeneration === reqTargetGeneration ||
        fresh.targetGeneration === 0;
      if (fresh.resourceId === reqResourceId && matchesGeneration) {
        const workloadPrefixKey = dbDiagnosticsQueryKeys.workloadPrefix(
          reqResourceId,
          reqTargetGeneration,
        );
        // Cancel any older in-flight persisted GET for this exact key AND any
        // active sibling queries (e.g. an initial in-flight 1h culprit read
        // with no prior data) BEFORE publishing & invalidating so stale reads
        // can never overwrite refresh=true or be reused instead of refetching.
        await queryClient.cancelQueries({
          queryKey: reqQueryKey,
          exact: true,
        });
        await queryClient.cancelQueries({
          queryKey: workloadPrefixKey,
          exact: false,
          predicate: (query) =>
            JSON.stringify(query.queryKey) !== reqKeyHash && query.isActive(),
        });
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          refreshSeqRef.current !== seq ||
          activeResourceIdRef.current !== reqResourceId ||
          activeTargetGenerationRef.current !== reqTargetGeneration
        ) {
          return;
        }
        publishSeqRef.current += 1;
        manualPublishEpochByKeyRef.current.set(reqKeyHash, publishSeqRef.current);
        queryClient.setQueryData(reqQueryKey, fresh);
        // Mark inactive sibling windows stale without fetching unused tabs, and
        // refetch active sibling views (e.g. 1h replication culprits).
        void queryClient.invalidateQueries({
          queryKey: workloadPrefixKey,
          exact: false,
          refetchType: "none",
          predicate: (query) =>
            JSON.stringify(query.queryKey) !== reqKeyHash && !query.isActive(),
        });
        void queryClient.invalidateQueries({
          queryKey: workloadPrefixKey,
          exact: false,
          refetchType: "active",
          predicate: (query) =>
            JSON.stringify(query.queryKey) !== reqKeyHash && query.isActive(),
        });
      }
    } catch (err) {
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        refreshSeqRef.current !== seq ||
        activeResourceIdRef.current !== reqResourceId ||
        activeTargetGenerationRef.current !== reqTargetGeneration
      ) {
        return;
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setRefreshError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (mountedRef.current && refreshSeqRef.current === seq) {
        refreshAbortRef.current = null;
        setRefreshing(false);
      }
    }
  }

  function toggleExpanded(tableKey: string) {
    setExpandedTables((prev) => ({
      ...prev,
      [tableKey]: !prev[tableKey],
    }));
  }

  const tables: readonly DBWorkloadTableRank[] = data?.tables ?? [];
  const isBusy = refreshing || workloadQuery.isFetching;
  const effectiveEngine = engine ?? data?.engine ?? "";

  return (
    <div
      role="tabpanel"
      data-testid="db-diag-tabpanel-workload"
      data-engine={effectiveEngine}
      data-target-generation={targetGeneration ?? ""}
      className="space-y-4"
    >
      {/* Safe note + sample metadata */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{t("safeNote")}</span>
        {data ? (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <Badge variant="outline" data-testid="workload-sample-count">
              {t("meta.sampleCount", { count: data.sampleCount })}
            </Badge>
            {data.latestCapturedAt ? (
              <span>
                {t("meta.latestCaptured", {
                  time: formatDateTimeSafe(data.latestCapturedAt, locale),
                })}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {persistedOnly ? (
        <div
          role="status"
          data-testid="workload-persisted-only-notice"
          className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{t("banners.persistedOnlyTitle")}</p>
            <p className="mt-0.5">{t("banners.persistedOnlyDescription")}</p>
          </div>
        </div>
      ) : null}

      {/* Filter Bar */}
      <div
        data-testid="workload-filter-bar"
        className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/20 p-2.5"
      >
        {/* Window pills */}
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label={t("filters.windowLabel")}
        >
          {DB_WORKLOAD_PRESET_WINDOWS.map((win) => {
            const active = windowVal === win;
            return (
              <button
                key={win}
                type="button"
                data-testid={`workload-window-${win}`}
                aria-pressed={active}
                onClick={() => handleSelectPresetWindow(win)}
                className={cn(
                  "h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {t(`filters.windows.${win}`)}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="workload-window-custom"
            aria-pressed={windowVal === "custom"}
            aria-expanded={customRangeOpen || hasInvalidCustomRange}
            onClick={handleToggleCustomRangePanel}
            className={cn(
              "h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors",
              windowVal === "custom"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {t("filters.windows.custom")}
          </button>
          {hasValidCustomRange ? (
            <div className="inline-flex items-center gap-1">
              <Badge
                variant="secondary"
                data-testid="workload-custom-zoom-badge"
                className="h-8 font-mono text-[11px]"
              >
                {t("filters.customZoomBadge", {
                  from: formatDateTimeSafe(
                    activeCustomValidation.fromIso,
                    locale,
                  ),
                  to: formatDateTimeSafe(activeCustomValidation.toIso, locale),
                })}
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                data-testid="workload-filter-reset-zoom"
                onClick={handleResetZoom}
              >
                <RotateCcw className="mr-1 size-3" aria-hidden />
                {t("filters.resetZoom")}
              </Button>
            </div>
          ) : null}
        </div>

        {/* Operation Select */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            {t("filters.opLabel")}
          </span>
          <Select
            value={op}
            onValueChange={(val) => handleOpChange(val as DBWorkloadOp)}
          >
            <SelectTrigger
              className="h-8 w-[124px] text-xs"
              data-testid="workload-op-select"
              aria-label={t("filters.opLabel")}
            >
              <SelectValue>{t(`filters.ops.${op}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DB_WORKLOAD_OPS.map((item) => (
                <SelectItem key={item} value={item}>
                  {t(`filters.ops.${item}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Metric Select */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            {t("filters.metricLabel")}
          </span>
          <Select
            value={metric}
            onValueChange={(val) => handleMetricChange(val as DBWorkloadMetric)}
          >
            <SelectTrigger
              className="h-8 w-[156px] text-xs"
              data-testid="workload-metric-select"
              aria-label={t("filters.metricLabel")}
            >
              <SelectValue>{t(`filters.metrics.${metric}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DB_WORKLOAD_METRICS.map((item) => (
                <SelectItem key={item} value={item}>
                  {t(`filters.metrics.${item}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Table Filter Input */}
        <form
          onSubmit={handleTableSubmit}
          className="flex min-w-[200px] flex-1 items-center gap-1.5"
        >
          <div className="relative max-w-xs flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={tableInput}
              onChange={(e) => setTableInput(e.target.value)}
              placeholder={t("filters.tablePlaceholder")}
              className="h-8 pr-7 pl-8 font-mono text-xs"
              data-testid="workload-table-input"
              aria-label={t("filters.tablePlaceholder")}
            />
            {tableInput || submittedTable ? (
              <button
                type="button"
                data-testid="workload-table-clear"
                aria-label={t("filters.clearTable")}
                onClick={() => commitTableFilter("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            className="h-8 text-xs"
            data-testid="workload-table-apply"
          >
            {t("filters.applyTable")}
          </Button>
        </form>

        {/* Live Sample Refresh Trigger (disabled/hidden in persisted-only outage mode) */}
        {!persistedOnly ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            data-testid="workload-refresh-btn"
            disabled={refreshing || hasInvalidCustomRange}
            onClick={() => void handleRefreshSample()}
          >
            <RefreshCw
              className={cn("mr-1.5 size-3.5", isBusy && "animate-spin")}
              aria-hidden
            />
            {refreshing ? t("filters.refreshing") : t("filters.refresh")}
          </Button>
        ) : null}
      </div>

      {/* Keyboard-Accessible Custom Time-Range Controls */}
      {customRangeOpen || hasInvalidCustomRange ? (
        <form
          onSubmit={handleCustomRangeSubmit}
          data-testid="workload-custom-range-form"
          className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-muted/15 p-2.5 text-xs"
        >
          <div className="flex flex-col gap-1">
            <label
              htmlFor="workload-custom-from"
              className="text-[11px] font-medium text-muted-foreground"
            >
              {t("filters.customFromLabel")}
            </label>
            <Input
              id="workload-custom-from"
              type="datetime-local"
              step={1}
              value={customFromDraft}
              onChange={(e) => {
                setCustomFromDraft(e.target.value);
                setCustomFromOriginIso("");
                setCustomInputError(null);
              }}
              data-testid="workload-custom-from-input"
              className="h-8 w-[200px] font-mono text-xs"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="workload-custom-to"
              className="text-[11px] font-medium text-muted-foreground"
            >
              {t("filters.customToLabel")}
            </label>
            <Input
              id="workload-custom-to"
              type="datetime-local"
              step={1}
              value={customToDraft}
              onChange={(e) => {
                setCustomToDraft(e.target.value);
                setCustomToOriginIso("");
                setCustomInputError(null);
              }}
              data-testid="workload-custom-to-input"
              className="h-8 w-[200px] font-mono text-xs"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            className="h-8 text-xs"
            data-testid="workload-custom-range-apply"
          >
            {t("filters.applyCustomRange")}
          </Button>
          {windowVal === "custom" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              data-testid="workload-custom-range-reset"
              onClick={handleResetZoom}
            >
              <RotateCcw className="mr-1 size-3" aria-hidden />
              {t("filters.resetZoom")}
            </Button>
          ) : null}
        </form>
      ) : null}

      {/* Controlled Validation Notice for Malformed Custom Time Ranges */}
      {customRangeErrorReason ? (
        <div
          role="alert"
          data-testid="workload-custom-range-error"
          data-error-reason={customRangeErrorReason}
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{t(`filters.customRangeErrors.${customRangeErrorReason}`)}</span>
        </div>
      ) : null}

      {/* Query or Manual Refresh Error */}
      {workloadQuery.isError || refreshError ? (
        <div
          role="alert"
          data-testid="workload-error-alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {refreshError ??
              (workloadQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, workloadQuery.error)
                : tErrors("unexpected"))}
          </span>
        </div>
      ) : null}

      {!hasInvalidCustomRange && workloadQuery.isPending && !data ? (
        <div className="space-y-3" data-testid="workload-loading">
          <Skeleton className="h-[280px] w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      ) : data ? (
        <>
          {/* Honest Capability Degradation Banner */}
          {data.capabilityStatus !== "available" ? (
            <div
              role="status"
              data-testid="workload-capability-banner"
              data-capability-status={data.capabilityStatus}
              className={cn(
                "flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs",
                capabilityBannerToneClass(data.capabilityStatus),
              )}
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {t("banners.capabilityTitle", {
                    status: t(
                      `banners.capabilityStatuses.${data.capabilityStatus}`,
                    ),
                  })}
                </p>
                <p>
                  {data.capabilityReason ||
                    t(
                      `banners.capabilityDescriptions.${data.capabilityStatus}`,
                    )}
                </p>
              </div>
            </div>
          ) : null}

          {/* Counter Reset Honesty Banner */}
          {data.counterResetDetected ? (
            <div
              role="status"
              data-testid="workload-counter-reset-banner"
              className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div>
                <p className="font-semibold">{t("banners.counterResetTitle")}</p>
                <p className="mt-0.5">{t("banners.counterResetDescription")}</p>
              </div>
            </div>
          ) : null}

          {/* Whole-Instance Scoped Redaction Banner */}
          {data.wholeInstanceRedacted ? (
            <div
              role="status"
              data-testid="workload-redacted-banner"
              className="flex items-start gap-2.5 rounded-lg border border-primary/35 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground"
            >
              <Shield
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden
              />
              <div>
                <p className="font-semibold">{t("banners.redactedTitle")}</p>
                <p className="mt-0.5 text-muted-foreground">
                  {t("banners.redactedDescription")}
                </p>
              </div>
            </div>
          ) : null}

          {/* Contextual Binlog Integration Banner (strictly hidden when unconfigured) */}
          {data.binlogIntegration?.configured ? (
            <div
              role="status"
              data-testid="workload-binlog-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-foreground"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Info className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="font-semibold">{t("banners.binlogTitle")}</span>
                {data.binlogIntegration.provider ? (
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {t("banners.binlogProvider", {
                      provider: data.binlogIntegration.provider,
                    })}
                  </Badge>
                ) : null}
                {data.binlogIntegration.focusTable ? (
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {t("banners.binlogFocusTable", {
                      table: data.binlogIntegration.focusTable,
                    })}
                  </Badge>
                ) : null}
              </div>
              {data.binlogIntegration.recommendedFrom &&
              data.binlogIntegration.recommendedTo ? (
                <span className="font-mono text-[11px] text-muted-foreground">
                  {t("banners.binlogWindow", {
                    from: formatDateTimeSafe(
                      data.binlogIntegration.recommendedFrom,
                      locale,
                    ),
                    to: formatDateTimeSafe(
                      data.binlogIntegration.recommendedTo,
                      locale,
                    ),
                  })}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Interactive Pure-SVG Multi-Table Chart */}
          <DBDiagWorkloadChart
            series={data.series}
            replicationLagSeries={data.replicationLagSeries}
            timelineMarkers={data.timelineMarkers}
            metric={metric}
            from={data.from}
            to={data.to}
            isCustomZoom={hasValidCustomRange}
            onBrushRange={handleBrushRange}
            onResetZoom={handleResetZoom}
          />

          {/* Ranked Table Attribution List with Expandable Top Digests */}
          <section className="space-y-2.5" data-testid="workload-tables-section">
            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Database className="size-4 text-primary" aria-hidden />
              {t("table.title")}
            </h4>

            {tables.length === 0 ? (
              <p
                data-testid="workload-tables-empty"
                className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground"
              >
                {t("table.empty")}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table data-testid="workload-ranked-table">
                  <TableHeader>
                    <TableRow className="bg-muted/20">
                      <TableHead className="w-8" />
                      <TableHead>{t("table.columns.table")}</TableHead>
                      <TableHead>{t("table.columns.dominantOp")}</TableHead>
                      <TableHead>{t("table.columns.surgeRatio")}</TableHead>
                      <TableHead className="text-right">
                        {t("table.columns.rowsAffected")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("table.columns.qps")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("table.columns.latency")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("table.columns.rowsExamined")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("table.columns.writeShare")}
                      </TableHead>
                      <TableHead>{t("table.columns.source")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tables.map((row) => {
                      const isExpanded = Boolean(expandedTables[row.tableKey]);
                      const isSurgeHigh =
                        row.surgeRatio !== null && row.surgeRatio >= 2;
                      return (
                        <Fragment key={row.tableKey}>
                          <TableRow
                            data-testid={`workload-table-row-${row.tableKey}`}
                          >
                            <TableCell className="w-8 pr-0">
                              <button
                                type="button"
                                data-testid={`workload-expand-${row.tableKey}`}
                                aria-expanded={isExpanded}
                                aria-label={t("table.expandDigests", {
                                  table: row.tableKey,
                                })}
                                onClick={() => toggleExpanded(row.tableKey)}
                                className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="size-3.5" aria-hidden />
                                ) : (
                                  <ChevronRight className="size-3.5" aria-hidden />
                                )}
                              </button>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-xs font-medium text-foreground">
                                  {row.tableKey}
                                </span>
                                <button
                                  type="button"
                                  data-testid={`workload-focus-table-${row.tableKey}`}
                                  title={t("table.focusTable")}
                                  aria-label={t("table.focusTable")}
                                  onClick={() => commitTableFilter(row.tableKey)}
                                  className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  <Filter className="size-3" aria-hidden />
                                </button>
                                <Link
                                  href={buildTableLifecycleHref({
                                    targetId: resourceId,
                                    database: row.databaseName,
                                    table: row.tableName,
                                  })}
                                  data-testid={`workload-lifecycle-${row.tableKey}`}
                                  title={t("table.lifecycleTitle", {
                                    table: row.tableKey,
                                  })}
                                  className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                >
                                  <History className="size-2.5" aria-hidden />
                                  {t("table.lifecycleLink")}
                                </Link>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "font-mono text-[10px] uppercase",
                                  opBadgeToneClass(row.dominantOp),
                                )}
                              >
                                {t(`filters.ops.${row.dominantOp}`)}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {row.surgeRatio !== null ? (
                                <Badge
                                  variant="outline"
                                  data-testid={`workload-surge-${row.tableKey}`}
                                  data-surge-high={isSurgeHigh ? "true" : "false"}
                                  className={cn(
                                    "font-mono text-[11px] tabular-nums",
                                    isSurgeHigh
                                      ? "border-destructive/50 bg-destructive/15 font-semibold text-destructive"
                                      : "border-border bg-muted/50 text-muted-foreground",
                                  )}
                                >
                                  {t("table.surgeBadge", {
                                    ratio: row.surgeRatio.toFixed(1),
                                  })}
                                </Badge>
                              ) : (
                                <span className="font-mono text-xs text-muted-foreground">
                                  —
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {row.rowsAffected.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {row.qps.toFixed(1)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {formatMs(row.totalLatencyMs)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {row.rowsExamined.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs tabular-nums">
                              {formatPct(row.writeSharePct)}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                data-testid={`workload-source-${row.tableKey}`}
                                className={cn(
                                  "text-[10px]",
                                  sourceBadgeToneClass(row.attributionSource),
                                )}
                              >
                                {t(`table.sources.${row.attributionSource}`)}
                              </Badge>
                            </TableCell>
                          </TableRow>

                          {isExpanded ? (
                            <TableRow
                              data-testid={`workload-table-digests-${row.tableKey}`}
                              className="bg-muted/15 hover:bg-muted/15"
                            >
                              <TableCell colSpan={10} className="p-3.5">
                                <div className="space-y-2.5">
                                  <p className="text-xs font-semibold text-foreground">
                                    {t("table.digests.title")}
                                  </p>
                                  {data.wholeInstanceRedacted ? (
                                    <p
                                      data-testid={`workload-digests-redacted-${row.tableKey}`}
                                      className="flex items-center gap-1.5 text-xs text-muted-foreground"
                                    >
                                      <Shield className="size-3.5 shrink-0" aria-hidden />
                                      {t("table.digests.redacted")}
                                    </p>
                                  ) : row.topDigests.length === 0 ? (
                                    <p className="text-xs text-muted-foreground">
                                      {t("table.digests.empty")}
                                    </p>
                                  ) : (
                                    <div className="space-y-2">
                                      {row.topDigests.map((digest) => (
                                        <div
                                          key={digest.digest}
                                          data-testid={`workload-digest-${digest.digest}`}
                                          className="space-y-1.5 rounded-md border border-border bg-background p-2.5 text-xs"
                                        >
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <Badge
                                                variant="outline"
                                                className={cn(
                                                  "font-mono text-[10px] uppercase",
                                                  opBadgeToneClass(digest.opType),
                                                )}
                                              >
                                                {t(`filters.ops.${digest.opType}`)}
                                              </Badge>
                                              <Badge
                                                variant={
                                                  digest.writeTargetConfirmed
                                                    ? "secondary"
                                                    : "outline"
                                                }
                                                data-testid={`workload-write-target-${digest.digest}`}
                                                data-confirmed={
                                                  digest.writeTargetConfirmed
                                                    ? "true"
                                                    : "false"
                                                }
                                                className={cn(
                                                  "gap-1 text-[10px]",
                                                  digest.writeTargetConfirmed &&
                                                    "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                                                )}
                                              >
                                                {digest.writeTargetConfirmed ? (
                                                  <CheckCircle2
                                                    className="size-3"
                                                    aria-hidden
                                                  />
                                                ) : null}
                                                {digest.writeTargetConfirmed
                                                  ? t("table.digests.writeTargetConfirmed")
                                                  : t("table.digests.writeTargetInferred")}
                                              </Badge>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                                              <span>
                                                {t("table.digests.stmtCount", {
                                                  count: digest.stmtCount.toLocaleString(),
                                                })}
                                              </span>
                                              <span>
                                                {t("table.digests.rowsAffected", {
                                                  rows: digest.rowsAffected.toLocaleString(),
                                                })}
                                              </span>
                                              <span>
                                                {t("table.digests.latency", {
                                                  ms: formatMs(digest.totalLatencyMs),
                                                })}
                                              </span>
                                              <span>
                                                {t("table.digests.rowsExamined", {
                                                  rows: digest.rowsExamined.toLocaleString(),
                                                })}
                                              </span>
                                            </div>
                                          </div>

                                          <code className="block break-all rounded bg-muted/50 px-2 py-1.5 font-mono text-[11px] text-foreground">
                                            {digest.digestText}
                                          </code>

                                          {digest.readOnlyJoinedTables.length > 0 ? (
                                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                                              <span>
                                                {t("table.digests.readOnlyJoinedLabel")}
                                              </span>
                                              {digest.readOnlyJoinedTables.map(
                                                (joined) => (
                                                  <Badge
                                                    key={joined}
                                                    variant="outline"
                                                    data-testid="workload-readonly-joined-chip"
                                                    className="border-dashed font-mono text-[10px] text-muted-foreground"
                                                  >
                                                    {joined}
                                                  </Badge>
                                                ),
                                              )}
                                            </div>
                                          ) : null}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
