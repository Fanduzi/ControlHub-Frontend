"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Shield } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  listDatabaseRemediations,
} from "@/services/db-diagnostics";
import {
  isPostgresDiagEngine,
  type DBClusterMaintenanceLockResponse,
  type DBDiagOverviewResponse,
  type DBDiagSessionItem,
} from "@/types/db-diagnostics";
import { DBClusterMaintenanceLockBanner } from "./db-cluster-lock-banner";
import {
  DBDiagCapabilityBadge,
  remediationStatusToneClass,
} from "./db-diag-badges";
import { DBDiagHistoryTab } from "./db-diag-history-tab";
import type { DBMaintenancePrefillState } from "./db-diag-maintenance-tab";
import { DBDiagSlowQueriesTab } from "./db-diag-slow-queries-tab";
import type { DBWorkloadFilterState } from "./db-diag-workload-tab";

const DBDiagHealthTab = lazy(() =>
  import("./db-diag-health-tab").then((mod) => ({
    default: mod.DBDiagHealthTab,
  })),
);

const DBDiagPGAdvisorTab = lazy(() =>
  import("./db-diag-pg-advisor-tab").then((mod) => ({
    default: mod.DBDiagPGAdvisorTab,
  })),
);

const DBDiagMaintenanceTab = lazy(() =>
  import("./db-diag-maintenance-tab").then((mod) => ({
    default: mod.DBDiagMaintenanceTab,
  })),
);

const DBArchivePlannerSection = lazy(() =>
  import("./db-diag-maintenance-tab").then((mod) => ({
    default: mod.DBArchivePlannerSection,
  })),
);

const DBDiagWorkloadTab = lazy(() =>
  import("./db-diag-workload-tab").then((mod) => ({
    default: mod.DBDiagWorkloadTab,
  })),
);

export type DBDiagInsightsTabId =
  | "health"
  | "workload"
  | "deadlocks"
  | "slowDigests"
  | "maintenance"
  | "history"
  | "remediations";

export type DBDiagInsightsTabsProps = {
  resourceId: number;
  overview: DBDiagOverviewResponse;
  activeTab?: DBDiagInsightsTabId | "pgMaintenance";
  onTabChange?: (tab: DBDiagInsightsTabId) => void;
  workloadFilters?: Partial<DBWorkloadFilterState>;
  onWorkloadFiltersChange?: (filters: DBWorkloadFilterState) => void;
  maintenancePrefill?: DBMaintenancePrefillState;
  maintenanceLock?: DBClusterMaintenanceLockResponse | null;
  canDraftIndex?: boolean;
  canHardTerminate?: boolean;
  isAdmin?: boolean;
  environmentTier?: string | null;
  onRemediate?: (session: DBDiagSessionItem, mode: "soft" | "hard") => void;
  onTargetGenerationChanged?: (nextGeneration: number) => void;
};

export function DBDiagInsightsTabs({
  resourceId,
  overview,
  activeTab: controlledTab,
  onTabChange,
  workloadFilters,
  onWorkloadFiltersChange,
  maintenancePrefill,
  maintenanceLock = null,
  canDraftIndex = false,
  canHardTerminate = false,
  isAdmin = false,
  environmentTier = null,
  onRemediate,
  onTargetGenerationChanged,
}: DBDiagInsightsTabsProps) {
  const t = useTranslations("dbDiagnostics.insights");
  const tRem = useTranslations("dbDiagnostics.remediation");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [uncontrolledTab, setUncontrolledTab] =
    useState<DBDiagInsightsTabId>("deadlocks");
  const [remediationsPage, setRemediationsPage] = useState(1);
  const pageSize = 20;

  const normalizedControlledTab: DBDiagInsightsTabId | undefined =
    controlledTab === "pgMaintenance" ? "maintenance" : controlledTab;
  const effectiveActiveTab: DBDiagInsightsTabId =
    normalizedControlledTab ?? uncontrolledTab;
  const isPostgres = isPostgresDiagEngine(overview.engine);

  function selectTab(nextTab: DBDiagInsightsTabId) {
    if (controlledTab === undefined) {
      setUncontrolledTab(nextTab);
    }
    onTabChange?.(nextTab);
  }

  useEffect(() => {
    setRemediationsPage(1);
  }, [resourceId]);

  const remediationsQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.remediations(
      resourceId,
      remediationsPage,
      pageSize,
    ),
    enabled: effectiveActiveTab === "remediations",
    queryFn: ({ signal }) =>
      listDatabaseRemediations(
        resourceId,
        { page: remediationsPage, pageSize },
        { signal },
      ),
    retry: false,
  });

  const tabs: readonly DBDiagInsightsTabId[] = [
    "health",
    "workload",
    "deadlocks",
    "slowDigests",
    "maintenance",
    "history",
    "remediations",
  ];
  const { deadlocks } = overview;

  return (
    <DetailPanel title={t(`tabs.${effectiveActiveTab}`)}>
      <div className="space-y-4" data-testid="db-diag-insights-panel">
        <div
          role="tablist"
          aria-label="Diagnostics details"
          className="flex flex-wrap gap-1.5 border-b border-border pb-3"
        >
          {tabs.map((tabId) => {
            const selected = effectiveActiveTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`db-diag-tab-${tabId}`}
                onClick={() => selectTab(tabId)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  selected
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                {t(`tabs.${tabId}`)}
              </button>
            );
          })}
        </div>

        {effectiveActiveTab === "health" ? (
          <Suspense
            fallback={
              <div className="space-y-3" data-testid="health-tab-suspense">
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-56 w-full" />
              </div>
            }
          >
            <DBDiagHealthTab
              key={`${resourceId}:${overview.targetGeneration}`}
              resourceId={resourceId}
              engine={overview.engine}
              targetGeneration={overview.targetGeneration}
              canCreateChange={canDraftIndex}
              onTargetGenerationChanged={onTargetGenerationChanged}
            />
          </Suspense>
        ) : null}

        {effectiveActiveTab === "workload" ? (
          <Suspense
            fallback={
              <div className="space-y-3" data-testid="workload-tab-suspense">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-64 w-full" />
              </div>
            }
          >
            <DBDiagWorkloadTab
              key={`${resourceId}:${overview.targetGeneration}`}
              resourceId={resourceId}
              engine={overview.engine}
              targetGeneration={overview.targetGeneration}
              initialWindow={workloadFilters?.window}
              initialFrom={workloadFilters?.from}
              initialTo={workloadFilters?.to}
              initialOp={workloadFilters?.op}
              initialMetric={workloadFilters?.metric}
              initialTable={workloadFilters?.table}
              onFiltersChange={onWorkloadFiltersChange}
            />
          </Suspense>
        ) : null}

        {effectiveActiveTab === "deadlocks" ? (
          <div
            role="tabpanel"
            data-testid="db-diag-tabpanel-deadlocks"
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center gap-3">
              <DBDiagCapabilityBadge status={deadlocks.status} />
              {deadlocks.observationMode ? (
                <Badge variant="outline">
                  {t("deadlocks.observationMode")}:{" "}
                  {t(`deadlocks.modes.${deadlocks.observationMode}`)}
                </Badge>
              ) : null}
              <Badge variant="outline">
                {t("deadlocks.metricEnabled")}:{" "}
                {deadlocks.metricEnabled
                  ? t("deadlocks.metricOn")
                  : t("deadlocks.metricOff")}
              </Badge>
              {deadlocks.statsResetAt ? (
                <span className="text-xs text-muted-foreground">
                  {t("deadlocks.statsResetAt")}:{" "}
                  {formatDateTime(deadlocks.statsResetAt, locale)}
                </span>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-background p-3">
                <p className="text-xs text-muted-foreground">
                  {t("deadlocks.totalCount")}
                </p>
                <p
                  data-testid="db-diag-deadlocks-total"
                  className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground"
                >
                  {deadlocks.totalCount ?? "—"}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background p-3">
                <p className="text-xs text-muted-foreground">
                  {t("deadlocks.delta")}
                </p>
                <p
                  data-testid="db-diag-deadlocks-delta"
                  className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground"
                >
                  {deadlocks.delta ?? "—"}
                </p>
              </div>
            </div>

            {deadlocks.observedEvents ? (
              <div className="space-y-2">
                <h4 className="text-sm font-medium text-foreground">
                  {t("deadlocks.eventsTitle", {
                    count: deadlocks.observedEvents.length,
                  })}
                </h4>
                {deadlocks.observedEvents.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("deadlocks.noEvents")}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table data-testid="db-diag-deadlock-events-table">
                      <TableHeader>
                        <TableRow className="bg-muted/20">
                          <TableHead>{t("deadlocks.columns.deadlockId")}</TableHead>
                          <TableHead>{t("deadlocks.columns.instance")}</TableHead>
                          <TableHead>{t("deadlocks.columns.occurTime")}</TableHead>
                          <TableHead>{t("deadlocks.columns.tryLockTrx")}</TableHead>
                          <TableHead>{t("deadlocks.columns.holdingTrx")}</TableHead>
                          <TableHead>{t("deadlocks.columns.sqlDigest")}</TableHead>
                          <TableHead>{t("deadlocks.columns.edges")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {deadlocks.observedEvents.map((ev, idx) => (
                          <TableRow key={`${ev.deadlockId}-${idx}`}>
                            <TableCell className="font-mono text-xs">
                              {ev.deadlockId}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {ev.instance || "—"}
                            </TableCell>
                            <TableCell className="text-xs">
                              {ev.occurTime
                                ? formatDateTime(ev.occurTime, locale)
                                : "—"}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {ev.tryLockTrxId || "—"}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {ev.trxHoldingLock || "—"}
                            </TableCell>
                            <TableCell className="max-w-[200px] truncate font-mono text-xs">
                              {ev.currentSqlDigest || "—"}
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              {ev.edgeCount}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        {effectiveActiveTab === "slowDigests" ? (
          <DBDiagSlowQueriesTab
            key={`${resourceId}:${overview.targetGeneration}`}
            resourceId={resourceId}
            overview={overview}
            canDraftIndex={canDraftIndex}
          />
        ) : null}

        {effectiveActiveTab === "maintenance" ? (
          isPostgres ? (
            <div className="space-y-5" data-testid="db-diag-maintenance-pg-wrap">
              <DBClusterMaintenanceLockBanner
                resourceId={resourceId}
                initialData={maintenanceLock}
              />
              <Suspense
                fallback={
                  <div className="space-y-3" data-testid="pg-advisor-suspense">
                    <Skeleton className="h-20 w-full" />
                    <Skeleton className="h-44 w-full" />
                  </div>
                }
              >
                <DBDiagPGAdvisorTab
                  key={`${resourceId}:${overview.targetGeneration}`}
                  resourceId={resourceId}
                  targetGeneration={overview.targetGeneration}
                  canCreateChange={canDraftIndex}
                  canHardTerminate={canHardTerminate}
                  environmentTier={environmentTier}
                  overviewRedactedByScope={overview.detailRedactedByScope}
                  overviewSessions={overview.locks.sessions}
                  remediationAvailable={overview.remediationAvailable}
                  onRemediate={onRemediate}
                />
              </Suspense>
              <Suspense
                fallback={<Skeleton className="h-16 w-full rounded-xl" />}
              >
                <DBArchivePlannerSection
                  key={`${resourceId}:pg-archive`}
                  resourceId={resourceId}
                  engine="postgresql"
                  canCreateChange={canDraftIndex}
                  isAdmin={isAdmin}
                  prefill={maintenancePrefill}
                  collapsible
                  defaultOpen={maintenancePrefill?.action === "archive"}
                />
              </Suspense>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="space-y-3" data-testid="maintenance-tab-suspense">
                  <Skeleton className="h-16 w-full rounded-xl" />
                  <Skeleton className="h-48 w-full rounded-xl" />
                  <Skeleton className="h-44 w-full rounded-xl" />
                </div>
              }
            >
              <DBDiagMaintenanceTab
                key={`${resourceId}:${overview.targetGeneration}`}
                resourceId={resourceId}
                engine={overview.engine}
                canCreateChange={canDraftIndex}
                isAdmin={isAdmin}
                prefill={maintenancePrefill}
                initialMaintenanceLock={maintenanceLock}
              />
            </Suspense>
          )
        ) : null}

        {effectiveActiveTab === "history" ? (
          <div role="tabpanel" data-testid="db-diag-tabpanel-history">
            <DBDiagHistoryTab resourceId={resourceId} engine={overview.engine} />
          </div>
        ) : null}

        {effectiveActiveTab === "remediations" ? (
          <div
            role="tabpanel"
            data-testid="db-diag-tabpanel-remediations"
            className="space-y-4"
          >
            {remediationsQuery.isPending ? (
              <div className="space-y-2">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : remediationsQuery.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {remediationsQuery.error instanceof ApiError
                  ? controlledErrorCopy(tErrors, remediationsQuery.error)
                  : tErrors("unexpected")}
              </p>
            ) : (
              <>
                {remediationsQuery.data.detailRedactedByScope ? (
                  <div
                    data-testid="db-diag-remediations-redacted-notice"
                    className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
                  >
                    <Shield className="size-4 shrink-0" aria-hidden />
                    <span>{t("remediations.redactedNotice")}</span>
                  </div>
                ) : null}

                {remediationsQuery.data.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {t("remediations.empty")}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table data-testid="db-diag-remediations-table">
                      <TableHeader>
                        <TableRow className="bg-muted/20">
                          <TableHead>{t("remediations.columns.createdAt")}</TableHead>
                          <TableHead>{t("remediations.columns.actionKey")}</TableHead>
                          <TableHead>{t("remediations.columns.actionKind")}</TableHead>
                          <TableHead>{t("remediations.columns.targetSession")}</TableHead>
                          <TableHead>{t("remediations.columns.status")}</TableHead>
                          <TableHead>{t("remediations.columns.reason")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {remediationsQuery.data.items.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell className="text-xs whitespace-nowrap">
                              {formatDateTime(item.createdAt, locale)}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {item.actionKey}
                            </TableCell>
                            <TableCell className="text-xs">
                              {tRem(`actionKinds.${item.actionKind}`)}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {item.targetSessionRef || "—"}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={remediationStatusToneClass(item.status)}
                              >
                                {tRem(`statuses.${item.status}`)}
                              </Badge>
                            </TableCell>
                            <TableCell className="max-w-xs truncate text-xs text-muted-foreground">
                              {item.reason || item.outcomeSummary || "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {remediationsQuery.data.pageInfo.totalPages > 1 ? (
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {t("remediations.pageSummary", {
                        page: remediationsQuery.data.pageInfo.page,
                        totalPages: remediationsQuery.data.pageInfo.totalPages,
                        total: remediationsQuery.data.pageInfo.totalItems,
                      })}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!remediationsQuery.data.pageInfo.hasPreviousPage}
                        onClick={() =>
                          setRemediationsPage((p) => Math.max(1, p - 1))
                        }
                      >
                        {t("remediations.prev")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!remediationsQuery.data.pageInfo.hasNextPage}
                        onClick={() => setRemediationsPage((p) => p + 1)}
                      >
                        {t("remediations.next")}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>
    </DetailPanel>
  );
}
