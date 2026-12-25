"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  Lock,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
} from "lucide-react";
import { useParams, useSearchParams } from "react-router";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  getDBClusterMaintenanceLock,
  getDatabaseDiagnosticsOverview,
  getDatabaseHealthProfile,
  getDatabaseWorkload,
} from "@/services/db-diagnostics";
import { getResourceById } from "@/services/resources";
import { listEnvironments } from "@/services/settings";
import {
  DB_WORKLOAD_METRICS,
  DB_WORKLOAD_OPS,
  DB_WORKLOAD_PRESET_WINDOWS,
  type DBDiagCapabilities,
  type DBDiagCapabilityStatus,
  type DBDiagEngine,
  type DBDiagExternalStatus,
  type DBDiagSessionItem,
  type DBRemediationAction,
  type DBWorkloadMetric,
  type DBWorkloadOp,
  type DBWorkloadWindow,
} from "@/types/db-diagnostics";
import {
  DBDiagCapabilityBadge,
  DBDiagFlavorBadge,
  DBDiagStatusBadge,
} from "./db-diag-badges";
import {
  formatScoreDelta,
  healthGradeToneClass,
} from "./db-health-utils";
import {
  DBDiagInsightsTabs,
  type DBDiagInsightsTabId,
} from "./db-diag-insights-tabs";
import type { DBMaintenancePrefillState } from "./db-diag-maintenance-tab";
import { DBDiagLocksPanel } from "./db-diag-locks-panel";
import { DBDiagRemediationModal } from "./db-diag-remediation-modal";
import { DBDiagReplicationPanel } from "./db-diag-replication-panel";
import type { DBWorkloadFilterState } from "./db-diag-workload-tab";
import { validateCustomWorkloadRange } from "./db-workload-utils";

const DBDiagWorkloadTab = lazy(() =>
  import("./db-diag-workload-tab").then((mod) => ({
    default: mod.DBDiagWorkloadTab,
  })),
);

const DBDiagHealthTab = lazy(() =>
  import("./db-diag-health-tab").then((mod) => ({
    default: mod.DBDiagHealthTab,
  })),
);

function canShowPersistedWorkloadOnOverviewError(err: unknown): boolean {
  if (!(err instanceof ApiError)) {
    return true;
  }
  if (
    err.status === 401 ||
    err.status === 403 ||
    err.status === 404 ||
    err.status === 400 ||
    err.status === 422
  ) {
    return false;
  }
  if (
    err.code === "db_diag_target_not_found" ||
    err.code === "resource_not_found" ||
    err.code === "db_diag_target_unsupported" ||
    err.code === "db_diag_credential_overprivileged" ||
    err.code === "resource_archived" ||
    err.code === "mfa_enrollment_required" ||
    err.code === "forbidden"
  ) {
    return false;
  }
  return (
    err.code === "db_diag_unreachable" ||
    err.code === "query_rate_limited" ||
    err.status >= 500 ||
    err.status === 429 ||
    err.status === 408
  );
}

const VALID_DIAG_TABS: readonly DBDiagInsightsTabId[] = [
  "health",
  "workload",
  "deadlocks",
  "slowDigests",
  "maintenance",
  "history",
  "remediations",
];

function parseDiagnosticsSearchParams(params: URLSearchParams): {
  tab: DBDiagInsightsTabId;
  explicitTab: DBDiagInsightsTabId | null;
  workload: DBWorkloadFilterState;
  maintenancePrefill: DBMaintenancePrefillState;
} {
  const rawTab = (params.get("tab") ?? "").trim();
  const normalizedTab = rawTab === "pgMaintenance" ? "maintenance" : rawTab;
  const explicitTab: DBDiagInsightsTabId | null = VALID_DIAG_TABS.includes(
    normalizedTab as DBDiagInsightsTabId,
  )
    ? (normalizedTab as DBDiagInsightsTabId)
    : null;
  const tab: DBDiagInsightsTabId = explicitTab ?? "deadlocks";

  const rawAction = (params.get("action") ?? "").trim();
  const maintenanceAction: "archive" | "ghost_cleanup" | null =
    rawAction === "archive" || rawAction === "ghost_cleanup"
      ? rawAction
      : null;
  const maintenanceDatabase = (params.get("database") ?? "")
    .trim()
    .slice(0, 128);
  const maintenanceSchema = (params.get("schema") ?? "").trim().slice(0, 128);
  const maintenanceTable = (params.get("table") ?? "").trim().slice(0, 128);

  const rawFrom = (params.get("from") ?? "").trim();
  const rawTo = (params.get("to") ?? "").trim();
  const rawWindow = (params.get("window") ?? "").trim();

  let windowVal: DBWorkloadWindow = "1h";
  let from = "";
  let to = "";
  if (rawWindow === "custom" || rawFrom || rawTo) {
    windowVal = "custom";
    from = rawFrom;
    to = rawTo;
  } else if (
    DB_WORKLOAD_PRESET_WINDOWS.includes(
      rawWindow as (typeof DB_WORKLOAD_PRESET_WINDOWS)[number],
    )
  ) {
    windowVal = rawWindow as DBWorkloadWindow;
  }

  const rawOp = (params.get("op") ?? "").trim();
  const op: DBWorkloadOp = DB_WORKLOAD_OPS.includes(rawOp as DBWorkloadOp)
    ? (rawOp as DBWorkloadOp)
    : "all";

  const rawMetric = (params.get("metric") ?? "").trim();
  const metric: DBWorkloadMetric = DB_WORKLOAD_METRICS.includes(
    rawMetric as DBWorkloadMetric,
  )
    ? (rawMetric as DBWorkloadMetric)
    : "rows_affected";

  const table = (params.get("table") ?? "").trim().slice(0, 256);

  return {
    tab,
    explicitTab,
    workload: {
      window: windowVal,
      from,
      to,
      op,
      metric,
      table,
    },
    maintenancePrefill: {
      action: maintenanceAction,
      database: maintenanceDatabase,
      schema: maintenanceSchema,
      table: maintenanceTable,
    },
  };
}

type CapabilityEntry = {
  key: keyof Omit<DBDiagCapabilities, "globalKill">;
  status: DBDiagCapabilityStatus | DBDiagExternalStatus;
};

function buildCapabilityEntries(
  capabilities: DBDiagCapabilities,
  engine: DBDiagEngine,
): CapabilityEntry[] {
  const entries: CapabilityEntry[] = [
    { key: "sessions", status: capabilities.sessions },
    { key: "locks", status: capabilities.locks },
    { key: "replication", status: capabilities.replication },
    { key: "deadlocks", status: capabilities.deadlocks },
    { key: "slowDigests", status: capabilities.slowDigests },
  ];
  if (engine === "mysql") {
    entries.push({ key: "galera", status: capabilities.galera });
  }
  if (capabilities.slots !== undefined) {
    entries.push({ key: "slots", status: capabilities.slots });
  }
  if (capabilities.bloat !== undefined) {
    entries.push({ key: "bloat", status: capabilities.bloat });
  }
  if (capabilities.ddlJobs !== undefined) {
    entries.push({ key: "ddlJobs", status: capabilities.ddlJobs });
  }
  if (capabilities.ticdc !== undefined) {
    entries.push({ key: "ticdc", status: capabilities.ticdc });
  }
  if (capabilities.binlogBackup !== undefined) {
    entries.push({ key: "binlogBackup", status: capabilities.binlogBackup });
  }
  return entries;
}

export function DatabaseDiagnosticsPage() {
  const t = useTranslations("dbDiagnostics");
  const tModes = useTranslations("sqlExecution.modes");
  const tNav = useTranslations("navigation");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const { id = "" } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const session = useOperatorSession();
  const insightsRef = useRef<HTMLDivElement | null>(null);
  const lastAutoScrolledKeyRef = useRef<string | null>(null);

  const isPositiveInt = /^[1-9]\d*$/.test(id);
  const resourceId = isPositiveInt ? Number(id) : NaN;
  const validId = isPositiveInt && Number.isSafeInteger(resourceId);

  const searchKey = searchParams.toString();
  const parsedUrlState = useMemo(
    () => parseDiagnosticsSearchParams(new URLSearchParams(searchKey)),
    [searchKey],
  );

  const handleTabChange = useCallback(
    (nextTab: DBDiagInsightsTabId) => {
      if (validId) {
        lastAutoScrolledKeyRef.current = `${resourceId}:${nextTab}`;
      }
      const next = new URLSearchParams(searchKey);
      if (nextTab === "deadlocks") {
        next.delete("tab");
      } else {
        next.set("tab", nextTab);
      }
      if (next.toString() !== searchKey) {
        setSearchParams(next, { replace: true });
      }
    },
    [validId, resourceId, searchKey, setSearchParams],
  );

  const handleWorkloadFiltersChange = useCallback(
    (nextFilters: DBWorkloadFilterState) => {
      if (validId) {
        lastAutoScrolledKeyRef.current = `${resourceId}:workload`;
      }
      const next = new URLSearchParams(searchKey);
      next.set("tab", "workload");
      if (
        nextFilters.window === "custom" &&
        validateCustomWorkloadRange(nextFilters.from, nextFilters.to).ok
      ) {
        next.set("window", "custom");
        next.set("from", nextFilters.from);
        next.set("to", nextFilters.to);
      } else if (nextFilters.window === "custom") {
        next.set("window", "custom");
        if (nextFilters.from) next.set("from", nextFilters.from);
        else next.delete("from");
        if (nextFilters.to) next.set("to", nextFilters.to);
        else next.delete("to");
      } else {
        next.delete("from");
        next.delete("to");
        if (nextFilters.window === "1h") {
          next.delete("window");
        } else {
          next.set("window", nextFilters.window);
        }
      }
      if (nextFilters.op === "all") {
        next.delete("op");
      } else {
        next.set("op", nextFilters.op);
      }
      if (nextFilters.metric === "rows_affected") {
        next.delete("metric");
      } else {
        next.set("metric", nextFilters.metric);
      }
      if (nextFilters.table.trim()) {
        next.set("table", nextFilters.table.trim());
      } else {
        next.delete("table");
      }
      if (next.toString() !== searchKey) {
        setSearchParams(next, { replace: true });
      }
    },
    [validId, resourceId, searchKey, setSearchParams],
  );

  const handleInspectCulpritTable = useCallback(
    (tableKey: string) => {
      if (validId) {
        lastAutoScrolledKeyRef.current = `${resourceId}:workload`;
      }
      const next = new URLSearchParams(searchKey);
      next.set("tab", "workload");
      next.set("table", tableKey);
      if (next.toString() !== searchKey) {
        setSearchParams(next, { replace: true });
      }
      insightsRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    },
    [validId, resourceId, searchKey, setSearchParams],
  );

  const actorUserId = session.identity?.userId ?? null;
  const role = session.loading ? null : (session.identity?.role ?? null);
  const isAdmin = role === "admin";
  const canSoftCancel = role === "admin" || role === "editor";
  const canHardTerminate = role === "admin";

  const [remediationState, setRemediationState] = useState<{
    actorUserId: number | null;
    resourceId: number;
    targetGeneration: number;
    session: DBDiagSessionItem;
    mode: "soft" | "hard";
    engine: DBDiagEngine;
    resourceName: string;
    completedAction: DBRemediationAction | null;
  } | null>(null);

  const overviewQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.overview(validId ? resourceId : 0),
    enabled: validId,
    queryFn: ({ signal }) =>
      getDatabaseDiagnosticsOverview(resourceId, { signal }),
    retry: false,
  });

  // Best-effort lookup for environment tier so Step-Up TOTP requirement badge is accurate.
  const tierQuery = useQuery({
    queryKey: ["db-diagnostics", "target-tier", validId ? resourceId : 0],
    enabled: validId,
    queryFn: async () => {
      try {
        const [detail, environments] = await Promise.all([
          getResourceById(resourceId),
          listEnvironments().catch(() => []),
        ]);
        if (!detail) return null;
        const env = environments.find(
          (e) => e.id === detail.resource.environmentId,
        );
        return env?.tier ?? null;
      } catch {
        return null;
      }
    },
    retry: false,
  });

  const overview = overviewQuery.data;
  const confirmedTargetGeneration =
    !overviewQuery.isError && overview ? overview.targetGeneration : null;

  // Target-scoped Cluster Maintenance Lock query (guarded against stale target switches).
  const maintenanceLockQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.maintenanceLock(validId ? resourceId : 0),
    enabled: validId && Boolean(overview) && !overviewQuery.isError,
    queryFn: async ({ signal }) =>
      (await getDBClusterMaintenanceLock(resourceId, { signal })) ?? null,
    retry: false,
  });

  const clusterMaintenanceLock =
    !overviewQuery.isError &&
    overview &&
    !maintenanceLockQuery.isError &&
    maintenanceLockQuery.data &&
    maintenanceLockQuery.data.resourceId === resourceId
      ? maintenanceLockQuery.data
      : null;

  useEffect(() => {
    if (!parsedUrlState.explicitTab) {
      lastAutoScrolledKeyRef.current = null;
      return;
    }
    if (!validId || !overview || overviewQuery.isError) {
      return;
    }
    const scrollKey = `${resourceId}:${parsedUrlState.explicitTab}`;
    if (lastAutoScrolledKeyRef.current === scrollKey) {
      return;
    }
    const el = insightsRef.current;
    if (!el) return;
    lastAutoScrolledKeyRef.current = scrollKey;
    el.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [
    validId,
    resourceId,
    parsedUrlState.explicitTab,
    overview,
    overviewQuery.isError,
  ]);

  const reboundNotifiedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    reboundNotifiedKeyRef.current = null;
  }, [resourceId, confirmedTargetGeneration]);

  const handleTargetGenerationChanged = useCallback(
    (nextGeneration: number) => {
      if (!validId || nextGeneration <= 0) return;
      if (
        confirmedTargetGeneration !== null &&
        nextGeneration === confirmedTargetGeneration
      ) {
        return;
      }
      const key = `${resourceId}:${confirmedTargetGeneration ?? "none"}:${nextGeneration}`;
      if (reboundNotifiedKeyRef.current === key) return;
      reboundNotifiedKeyRef.current = key;
      void queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.overview(resourceId),
        exact: true,
      });
      void queryClient.invalidateQueries({
        queryKey: ["db-diagnostics", "fleet-health-summary"],
        refetchType: "none",
      });
    },
    [validId, resourceId, confirmedTargetGeneration, queryClient],
  );

  // Once a confirmed target generation loads (including after a target rebind),
  // purge any unverified outage fallback ("unknown") workload cache so a future
  // outage can never display rows from a previous target binding.
  useEffect(() => {
    if (validId && confirmedTargetGeneration !== null) {
      queryClient.removeQueries({
        queryKey: dbDiagnosticsQueryKeys.workloadPrefix(resourceId, null),
      });
      queryClient.removeQueries({
        queryKey: dbDiagnosticsQueryKeys.healthProfilePrefix(resourceId, null),
      });
    }
  }, [
    validId,
    resourceId,
    confirmedTargetGeneration,
    overviewQuery.dataUpdatedAt,
    queryClient,
  ]);

  // Best-effort health profile badge lookup; shares exact generation-scoped query key
  // with DBDiagHealthTab so React Query deduplicates it cleanly.
  const headerHealthQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.healthProfile(
      validId ? resourceId : 0,
      confirmedTargetGeneration,
    ),
    enabled: validId && confirmedTargetGeneration !== null,
    queryFn: ({ signal }) =>
      getDatabaseHealthProfile(resourceId, undefined, { signal }),
    retry: false,
  });

  const headerHealthProfile =
    !overviewQuery.isError &&
    overview &&
    headerHealthQuery.data &&
    headerHealthQuery.data.resourceId === resourceId &&
    (headerHealthQuery.data.targetGeneration === overview.targetGeneration ||
      headerHealthQuery.data.targetGeneration === 0)
      ? headerHealthQuery.data
      : null;

  useEffect(() => {
    if (
      !overviewQuery.isError &&
      overview &&
      headerHealthQuery.data &&
      headerHealthQuery.data.resourceId === resourceId &&
      headerHealthQuery.data.targetGeneration > 0 &&
      headerHealthQuery.data.targetGeneration !== overview.targetGeneration
    ) {
      handleTargetGenerationChanged(headerHealthQuery.data.targetGeneration);
    }
  }, [
    overviewQuery.isError,
    overview,
    headerHealthQuery.data,
    resourceId,
    handleTargetGenerationChanged,
  ]);

  // Best-effort persisted workload snapshot for Replication Lag Write-Storm Culprits;
  // shares the exact generation-scoped default query key with DBDiagWorkloadTab so React Query deduplicates it.
  const workloadCulpritsQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.workload(validId ? resourceId : 0, {
      targetGeneration: confirmedTargetGeneration,
      window: "1h",
      op: "all",
      metric: "rows_affected",
      limit: 10,
    }),
    enabled: validId && confirmedTargetGeneration !== null,
    queryFn: ({ signal }) =>
      getDatabaseWorkload(
        resourceId,
        { window: "1h", op: "all", metric: "rows_affected", limit: 10 },
        { signal },
      ),
    retry: false,
  });

  const replicationWriteCulprits =
    !overviewQuery.isError &&
    overview &&
    workloadCulpritsQuery.data &&
    workloadCulpritsQuery.data.resourceId === resourceId &&
    (workloadCulpritsQuery.data.targetGeneration ===
      overview.targetGeneration ||
      workloadCulpritsQuery.data.targetGeneration === 0)
      ? workloadCulpritsQuery.data.replicationLagCulprits
      : [];
  const overviewError =
    overviewQuery.isError && overviewQuery.error instanceof ApiError
      ? overviewQuery.error
      : null;
  const allowPersistedWorkloadFallback =
    overviewQuery.isError &&
    canShowPersistedWorkloadOnOverviewError(overviewQuery.error);

  const isRemediationStateValid = (() => {
    if (!remediationState) return false;
    if (remediationState.completedAction !== null) {
      return (
        remediationState.resourceId === resourceId &&
        remediationState.actorUserId === actorUserId
      );
    }
    if (!overview || overviewQuery.isError) return false;
    if (remediationState.resourceId !== resourceId) return false;
    if (remediationState.actorUserId !== actorUserId) return false;
    if (remediationState.targetGeneration !== overview.targetGeneration) {
      return false;
    }
    if (remediationState.engine !== overview.engine) return false;
    if (overview.detailRedactedByScope || !overview.remediationAvailable) {
      return false;
    }
    if (remediationState.mode === "hard" && !canHardTerminate) return false;
    if (remediationState.mode === "soft" && !canSoftCancel) return false;
    return true;
  })();

  useEffect(() => {
    if (remediationState && !isRemediationStateValid) {
      setRemediationState(null);
    }
  }, [remediationState, isRemediationStateValid]);

  if (!validId) {
    return (
      <div className="space-y-6" data-testid="db-diagnostics-invalid">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("invalidTargetTitle")}
          description={t("invalidTargetDescription")}
          actions={
            <Link
              href="/databases"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToDatabases")}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div
      className="space-y-6"
      data-testid="db-diagnostics-page"
      data-resource-id={resourceId}
    >
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <Link
              href="/databases"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {tNav("databases.title")}
            </Link>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <Link
              href={`/resources/${resourceId}`}
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {overview?.resourceName ?? `#${resourceId}`}
            </Link>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <span className="text-sm font-medium text-foreground">
              {t("eyebrow")}
            </span>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHeader
        eyebrow={t("eyebrow")}
        title={overview?.resourceName ?? t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/resources/${resourceId}`}
              data-testid="db-diag-resource-link"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <ExternalLink className="size-3.5" aria-hidden />
              {t("viewResource")}
            </Link>
            {isAdmin ? (
              <Link
                href="/settings/db-diagnostics"
                data-testid="db-diag-settings-link"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
              >
                <Settings className="size-3.5" aria-hidden />
                {t("manageTargets")}
              </Link>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="db-diag-refresh-button"
              disabled={overviewQuery.isFetching}
              onClick={() => {
                setRemediationState(null);
                void overviewQuery.refetch();
                void maintenanceLockQuery.refetch();
              }}
            >
              <RefreshCw
                className={`mr-1.5 size-3.5 ${overviewQuery.isFetching ? "animate-spin" : ""}`}
                aria-hidden
              />
              {overviewQuery.isFetching ? t("refreshing") : t("refresh")}
            </Button>
          </div>
        }
      />

      {overviewQuery.isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : overviewQuery.isError ? (
        <div className="space-y-4">
          <DetailPanel
            title={
              overviewError?.code === "db_diag_target_not_found"
                ? t("unboundTitle")
                : t("title")
            }
            description={
              overviewError?.code === "db_diag_target_not_found"
                ? t("unboundDescription")
                : undefined
            }
          >
            <div
              role="alert"
              data-testid="db-diag-error-state"
              data-error-code={overviewError?.code ?? ""}
              className="space-y-3"
            >
              <p className="text-sm text-destructive">
                {overviewError
                  ? controlledErrorCopy(tErrors, overviewError)
                  : tErrors("unexpected")}
              </p>
              {overviewError?.code === "db_diag_target_drift" ? (
                <p className="text-xs text-muted-foreground">
                  {t("driftActionHint")}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {isAdmin &&
                (overviewError?.code === "db_diag_target_not_found" ||
                  overviewError?.code === "db_diag_target_drift") ? (
                  <Link
                    href="/settings/db-diagnostics"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent"
                  >
                    <Settings className="size-3.5" aria-hidden />
                    {t("openSettingsToRebind")}
                  </Link>
                ) : null}
                {allowPersistedWorkloadFallback &&
                parsedUrlState.tab !== "workload" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="db-diag-open-persisted-workload"
                    onClick={() => handleTabChange("workload")}
                  >
                    {t("viewPersistedWorkload")}
                  </Button>
                ) : null}
                {allowPersistedWorkloadFallback &&
                parsedUrlState.tab !== "health" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="db-diag-open-persisted-health"
                    onClick={() => handleTabChange("health")}
                  >
                    {t("viewPersistedHealth")}
                  </Button>
                ) : null}
              </div>
            </div>
          </DetailPanel>

          {allowPersistedWorkloadFallback &&
          parsedUrlState.tab === "health" ? (
            <div data-testid="db-diag-persisted-health-panel">
              <DetailPanel
                title={t("persistedHealthTitle")}
                description={t("persistedHealthDescription")}
              >
                <Suspense
                  fallback={
                    <div
                      className="space-y-3"
                      data-testid="health-tab-suspense"
                    >
                      <Skeleton className="h-32 w-full" />
                      <Skeleton className="h-56 w-full" />
                    </div>
                  }
                >
                  <DBDiagHealthTab
                    key={`${resourceId}:persisted`}
                    resourceId={resourceId}
                    engine={null}
                    targetGeneration={null}
                    persistedOnly
                  />
                </Suspense>
              </DetailPanel>
            </div>
          ) : null}

          {allowPersistedWorkloadFallback &&
          parsedUrlState.tab === "workload" ? (
            <div data-testid="db-diag-persisted-workload-panel">
              <DetailPanel
                title={t("persistedWorkloadTitle")}
                description={t("persistedWorkloadDescription")}
              >
                <Suspense
                  fallback={
                    <div
                      className="space-y-3"
                      data-testid="workload-tab-suspense"
                    >
                      <Skeleton className="h-12 w-full" />
                      <Skeleton className="h-64 w-full" />
                    </div>
                  }
                >
                  <DBDiagWorkloadTab
                    key={`${resourceId}:persisted`}
                    resourceId={resourceId}
                    engine={null}
                    targetGeneration={null}
                    persistedOnly
                    initialWindow={parsedUrlState.workload.window}
                    initialFrom={parsedUrlState.workload.from}
                    initialTo={parsedUrlState.workload.to}
                    initialOp={parsedUrlState.workload.op}
                    initialMetric={parsedUrlState.workload.metric}
                    initialTable={parsedUrlState.workload.table}
                    onFiltersChange={handleWorkloadFiltersChange}
                  />
                </Suspense>
              </DetailPanel>
            </div>
          ) : null}
        </div>
      ) : !overview ? (
        <EmptyState
          title={t("unboundTitle")}
          description={t("unboundDescription")}
        />
      ) : (
        <>
          <div
            data-testid="db-diag-posture-bar"
            className="space-y-3 rounded-xl border border-border bg-card p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <DBDiagStatusBadge
                  status={overview.status}
                  testId="db-diag-overall-status"
                />
                {headerHealthProfile ? (
                  <button
                    type="button"
                    data-testid="db-diag-header-health-badge"
                    data-grade={headerHealthProfile.grade}
                    onClick={() => {
                      handleTabChange("health");
                      insightsRef.current?.scrollIntoView?.({
                        behavior: "smooth",
                        block: "start",
                      });
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums transition-opacity hover:opacity-85 ${healthGradeToneClass(headerHealthProfile.grade)}`}
                  >
                    <span>
                      {headerHealthProfile.overallScore !== null &&
                      headerHealthProfile.grade !== "unknown"
                        ? t("headerHealthBadge", {
                            score: headerHealthProfile.overallScore,
                            grade: headerHealthProfile.grade,
                          })
                        : t("headerHealthUnscored")}
                    </span>
                    {formatScoreDelta(headerHealthProfile.scoreDelta24h) ? (
                      <span className="text-[11px] opacity-85">
                        ({formatScoreDelta(headerHealthProfile.scoreDelta24h)})
                      </span>
                    ) : null}
                  </button>
                ) : null}
                <DBDiagFlavorBadge
                  flavor={overview.serverFlavor}
                  version={overview.serverVersion}
                  engine={overview.engine}
                  testId="db-diag-flavor-badge"
                />
                {overview.engine === "mysql" && overview.replication.galera?.active ? (
                  <Badge
                    variant="secondary"
                    data-testid="db-diag-galera-badge"
                  >
                    {t("galeraBadge")}
                  </Badge>
                ) : null}
                {overview.capabilities.globalKill ? (
                  <Badge variant="outline">{t("globalKillBadge")}</Badge>
                ) : null}
                <Badge
                  variant={overview.remediationAvailable ? "secondary" : "outline"}
                  data-testid="db-diag-remediation-readiness"
                >
                  {overview.remediationAvailable
                    ? t("remediationReadyBadge")
                    : t("remediationUnavailableBadge")}
                </Badge>
                {maintenanceLockQuery.isError ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="db-diag-cluster-lock-badge"
                      data-lock-state="unavailable"
                      onClick={() => {
                        handleTabChange("maintenance");
                        insightsRef.current?.scrollIntoView?.({
                          behavior: "smooth",
                          block: "start",
                        });
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-amber-500/55 bg-amber-500/12 px-2 py-0.5 text-xs font-medium text-amber-900 transition-opacity hover:opacity-85 dark:text-amber-200"
                    >
                      <AlertTriangle className="size-3 shrink-0" aria-hidden />
                      <span>
                        {t("maintenance.clusterLock.badges.unavailable")}
                      </span>
                    </button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="db-diag-cluster-lock-badge-retry"
                      disabled={maintenanceLockQuery.isFetching}
                      onClick={() => void maintenanceLockQuery.refetch()}
                    >
                      <RefreshCw
                        className={`mr-1 size-3 ${maintenanceLockQuery.isFetching ? "animate-spin" : ""}`}
                        aria-hidden
                      />
                      {t("maintenance.clusterLock.retry")}
                    </Button>
                  </div>
                ) : clusterMaintenanceLock ? (() => {
                  const lock = clusterMaintenanceLock.locked
                    ? clusterMaintenanceLock.lock
                    : null;
                  const lockState: "unlocked" | "active" | "unknown_held" = !lock
                    ? "unlocked"
                    : lock.lockState === "unknown_held"
                      ? "unknown_held"
                      : "active";
                  const modeLabel =
                    lock?.executionMode
                      ? tModes.has(lock.executionMode)
                        ? tModes(lock.executionMode)
                        : lock.executionMode
                      : null;
                  const tone =
                    lockState === "unknown_held"
                      ? "border-rose-600/55 bg-rose-600/12 text-rose-800 dark:text-rose-200"
                      : lockState === "active"
                        ? "border-violet-500/45 bg-violet-500/12 text-violet-800 dark:text-violet-200"
                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
                  return (
                    <button
                      type="button"
                      data-testid="db-diag-cluster-lock-badge"
                      data-lock-state={lockState}
                      onClick={() => {
                        handleTabChange("maintenance");
                        insightsRef.current?.scrollIntoView?.({
                          behavior: "smooth",
                          block: "start",
                        });
                      }}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-opacity hover:opacity-85 ${tone}`}
                    >
                      {lockState === "unknown_held" ? (
                        <AlertOctagon className="size-3 shrink-0" aria-hidden />
                      ) : lockState === "active" ? (
                        <Lock className="size-3 shrink-0" aria-hidden />
                      ) : (
                        <ShieldCheck className="size-3 shrink-0" aria-hidden />
                      )}
                      <span>
                        {t(`maintenance.clusterLock.badges.${lockState}`)}
                      </span>
                      {lockState === "active" && lock ? (
                        lock.holderRestricted ? (
                          <span className="text-[11px] opacity-85">
                            · {t("maintenance.clusterLock.holderRestrictedShort")}
                          </span>
                        ) : (
                          <span className="font-mono text-[11px] opacity-90">
                            {lock.holderChangeKey ? `· ${lock.holderChangeKey}` : ""}
                            {modeLabel ? ` (${modeLabel})` : ""}
                          </span>
                        )
                      ) : null}
                    </button>
                  );
                })() : null}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline" className="font-mono">
                  {t("generationBadge", { generation: overview.targetGeneration })}
                </Badge>
                <span>
                  {t("capturedAt", {
                    time: formatDateTime(overview.capturedAt, locale),
                  })}
                </span>
              </div>
            </div>

            {overview.errorSummary ? (
              <div
                role="alert"
                data-testid="db-diag-overview-warning"
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{overview.errorSummary}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("capabilityPanels.title")}
              </p>
              <div
                data-testid="db-diag-capabilities-strip"
                className="flex flex-wrap gap-1.5"
              >
                {buildCapabilityEntries(overview.capabilities, overview.engine).map((entry) => (
                  <DBDiagCapabilityBadge
                    key={entry.key}
                    label={t(`capabilityPanels.${entry.key}`)}
                    status={entry.status}
                    testId={`db-diag-cap-${entry.key}`}
                  />
                ))}
              </div>
            </div>
          </div>

          {overview.detailRedactedByScope ? (
            <div
              role="status"
              data-testid="db-diag-redacted-banner"
              className="flex items-start gap-2.5 rounded-xl border border-primary/35 bg-primary/5 p-3.5 text-xs text-foreground"
            >
              <Shield className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <div>
                <p className="font-semibold">{t("redactedBannerTitle")}</p>
                <p className="mt-0.5 text-muted-foreground">
                  {t("redactedBannerDescription")}
                </p>
              </div>
            </div>
          ) : null}

          <DBDiagLocksPanel
            locks={overview.locks}
            detailRedactedByScope={overview.detailRedactedByScope}
            remediationAvailable={overview.remediationAvailable}
            remediationHandlesPartial={overview.remediationHandlesPartial}
            canSoftCancel={canSoftCancel}
            canHardTerminate={canHardTerminate}
            onRemediate={(targetSession, mode) =>
              setRemediationState({
                actorUserId,
                resourceId,
                targetGeneration: overview.targetGeneration,
                session: targetSession,
                mode,
                engine: overview.engine,
                resourceName: overview.resourceName,
                completedAction: null,
              })
            }
          />

          <DBDiagReplicationPanel
            overview={overview}
            writeCulprits={replicationWriteCulprits}
            onInspectTable={handleInspectCulpritTable}
          />

          <div ref={insightsRef}>
            <DBDiagInsightsTabs
              key={resourceId}
              resourceId={resourceId}
              overview={overview}
              activeTab={parsedUrlState.tab}
              onTabChange={handleTabChange}
              workloadFilters={parsedUrlState.workload}
              onWorkloadFiltersChange={handleWorkloadFiltersChange}
              maintenancePrefill={parsedUrlState.maintenancePrefill}
              maintenanceLock={clusterMaintenanceLock}
              canDraftIndex={canSoftCancel}
              canHardTerminate={canHardTerminate}
              isAdmin={isAdmin}
              environmentTier={tierQuery.data ?? null}
              onTargetGenerationChanged={handleTargetGenerationChanged}
              onRemediate={(targetSession, mode) =>
                setRemediationState({
                  actorUserId,
                  resourceId,
                  targetGeneration: overview.targetGeneration,
                  session: targetSession,
                  mode,
                  engine: overview.engine,
                  resourceName: overview.resourceName,
                  completedAction: null,
                })
              }
            />
          </div>
        </>
      )}

      {remediationState && isRemediationStateValid ? (
        <DBDiagRemediationModal
          open
          onOpenChange={(open) => {
            if (!open) setRemediationState(null);
          }}
          resourceId={resourceId}
          resourceName={remediationState.resourceName}
          engine={remediationState.engine}
          environmentTier={tierQuery.data ?? null}
          session={remediationState.session}
          initialMode={remediationState.mode}
          isAdmin={isAdmin}
          onCompleted={(action) => {
            setRemediationState((prev) =>
              prev ? { ...prev, completedAction: action } : null,
            );
            void queryClient.invalidateQueries({
              queryKey: dbDiagnosticsQueryKeys.targetAll(resourceId),
            });
          }}
        />
      ) : null}
    </div>
  );
}
