"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, RefreshCw } from "lucide-react";
import { useTranslations } from "use-intl";

import { PageHeader } from "@/components/blocks/page-header";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import {
  formatSreDurationSeconds,
  formatSrePercent,
} from "@/components/ops/sre-formatters";
import { SreMetricCard } from "@/components/ops/sre-metric-card";
import {
  SreTrendChart,
  type SreTrendSeries,
} from "@/components/ops/sre-trend-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { listEnvironments } from "@/services/settings";
import { getSREMetrics, getSRETrends } from "@/services/sre";
import { listPublicTeams } from "@/services/teams";
import type { SRETier, SREWindow } from "@/types/sre";
import { DiscoveryRunsPanel } from "./discovery-runs-panel";
import { ServiceSlosPanel } from "./service-slos-panel";

const WINDOWS: readonly SREWindow[] = ["7d", "30d", "90d"];
const TIERS: readonly SRETier[] = [
  "production",
  "staging",
  "development",
  "test",
];

function formatNullableDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return "—";
  }
  return formatSreDurationSeconds(seconds);
}

function formatNullableRatio(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) {
    return "—";
  }
  return formatSrePercent(ratio, { isRatio: true });
}

export function SreDashboardPage() {
  const t = useTranslations("sreDashboard");
  const tTiers = useTranslations("pages.settings.environments.tiers");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();

  const [windowSpan, setWindowSpan] = useState<SREWindow>("30d");
  const [teamFilter, setTeamFilter] = useState("");
  const [envFilter, setEnvFilter] = useState("");
  const [tierFilter, setTierFilter] = useState<"" | SRETier>("");

  const refsQuery = useQuery({
    queryKey: ["sre-dashboard-refs"],
    queryFn: async () => {
      const [environments, teamsRes] = await Promise.all([
        listEnvironments().catch(() => []),
        listPublicTeams().catch(() => ({ items: [] })),
      ]);
      return { environments, teams: teamsRes.items };
    },
  });

  const environments = useMemo(
    () => refsQuery.data?.environments ?? [],
    [refsQuery.data?.environments],
  );
  const teams = useMemo(
    () => refsQuery.data?.teams ?? [],
    [refsQuery.data?.teams],
  );

  const queryParams = useMemo(
    () => ({
      window: windowSpan,
      ...(teamFilter ? { teamId: Number(teamFilter) } : {}),
      ...(envFilter ? { environmentId: Number(envFilter) } : {}),
      ...(tierFilter ? { tier: tierFilter } : {}),
    }),
    [envFilter, teamFilter, tierFilter, windowSpan],
  );

  const metricsQuery = useQuery({
    queryKey: ["sre-metrics", queryParams],
    queryFn: ({ signal }) => getSREMetrics(queryParams, { signal }),
  });

  const trendsQuery = useQuery({
    queryKey: ["sre-trends", queryParams],
    queryFn: ({ signal }) => getSRETrends(queryParams, { signal }),
  });

  const metrics = metricsQuery.data;
  const points = useMemo(
    () => trendsQuery.data?.points ?? [],
    [trendsQuery.data?.points],
  );

  const incidentVolumeSeries = useMemo<SreTrendSeries[]>(
    () => [
      {
        id: "opened",
        name: t("charts.series.incidentsOpened"),
        color: "var(--status-danger)",
        points: points.map((pt) => ({
          label: pt.date.slice(5),
          timestamp: pt.date,
          value: pt.incidentsOpened,
        })),
      },
      {
        id: "resolved",
        name: t("charts.series.incidentsResolved"),
        color: "var(--status-success)",
        points: points.map((pt) => ({
          label: pt.date.slice(5),
          timestamp: pt.date,
          value: pt.incidentsResolved,
        })),
      },
    ],
    [points, t],
  );

  const dailyMttrSeries = useMemo<SreTrendSeries[]>(
    () => [
      {
        id: "mttr",
        name: t("charts.series.dailyMttr"),
        color: "var(--chart-2)",
        points: points.map((pt) => ({
          label: pt.date.slice(5),
          timestamp: pt.date,
          value: pt.mttrMedianSeconds,
        })),
      },
    ],
    [points, t],
  );

  const deliveryVelocitySeries = useMemo<SreTrendSeries[]>(
    () => [
      {
        id: "changesCompleted",
        name: t("charts.series.changesCompleted"),
        color: "var(--chart-1)",
        points: points.map((pt) => ({
          label: pt.date.slice(5),
          timestamp: pt.date,
          value: pt.changesCompleted,
        })),
      },
      {
        id: "changesFailed",
        name: t("charts.series.changesFailed"),
        color: "var(--status-danger)",
        points: points.map((pt) => ({
          label: pt.date.slice(5),
          timestamp: pt.date,
          value: pt.changesFailed,
        })),
      },
      {
        id: "deployments",
        name: t("charts.series.deployments"),
        color: "var(--chart-3)",
        points: points.map((pt) => ({
          label: pt.date.slice(5),
          timestamp: pt.date,
          value: pt.deploymentsCount,
        })),
      },
      {
        id: "runbookExecutions",
        name: t("charts.series.runbookExecutions"),
        color: "var(--chart-4)",
        points: points.map((pt) => ({
          label: pt.date.slice(5),
          timestamp: pt.date,
          value: pt.runbookExecutions,
        })),
      },
    ],
    [points, t],
  );

  async function handleRefresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["sre-metrics"] }),
      queryClient.invalidateQueries({ queryKey: ["sre-trends"] }),
      queryClient.invalidateQueries({ queryKey: ["sre-slos"] }),
      queryClient.invalidateQueries({ queryKey: ["sre-discovery-runs"] }),
    ]);
  }

  return (
    <div className="space-y-6" data-testid="sre-dashboard-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {metrics?.scopeRestricted ? (
              <Badge
                variant="secondary"
                data-testid="sre-scoped-view-badge"
                className="inline-flex items-center gap-1 border border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-300"
              >
                <Lock className="size-3" aria-hidden />
                {t("scopedViewBadge")}
              </Badge>
            ) : null}

            <SlidingSegmentedControl
              activeKey={windowSpan}
              role="group"
              aria-label={t("filters.windowLabel")}
            >
              {WINDOWS.map((win) => (
                <button
                  key={win}
                  type="button"
                  aria-pressed={windowSpan === win}
                  data-segment-key={win}
                  data-testid={`sre-window-${win}`}
                  onClick={() => setWindowSpan(win)}
                  className="relative z-10 rounded-md px-3 py-1 font-mono text-xs font-medium text-foreground"
                >
                  {t(`windows.${win}`)}
                </button>
              ))}
            </SlidingSegmentedControl>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              data-testid="sre-refresh-button"
              onClick={() => void handleRefresh()}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              {t("refresh")}
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
        <select
          aria-label={t("filters.team")}
          data-testid="sre-team-filter"
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">{t("filters.allTeams")}</option>
          {teams.map((tm) => (
            <option key={tm.id} value={String(tm.id)}>
              {tm.name}
            </option>
          ))}
        </select>

        <select
          aria-label={t("filters.environment")}
          data-testid="sre-env-filter"
          value={envFilter}
          onChange={(e) => setEnvFilter(e.target.value)}
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">{t("filters.allEnvironments")}</option>
          {environments.map((env) => (
            <option key={env.id} value={String(env.id)}>
              {env.name}
            </option>
          ))}
        </select>

        <select
          aria-label={t("filters.tier")}
          data-testid="sre-tier-filter"
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value as "" | SRETier)}
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">{t("filters.allTiers")}</option>
          {TIERS.map((tier) => (
            <option key={tier} value={tier}>
              {tTiers.has(tier) ? tTiers(tier) : tier}
            </option>
          ))}
        </select>
      </div>

      {metricsQuery.isError ? (
        <p role="alert" className="rounded-md border border-destructive/35 bg-destructive/10 p-4 text-sm text-destructive">
          {metricsQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, metricsQuery.error)
            : tErrors("unexpected")}
        </p>
      ) : metricsQuery.isPending || !metrics ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Skeleton key={idx} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div
          data-testid="sre-kpi-grid"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <SreMetricCard
            testId="sre-kpi-mtta"
            label={t("kpis.mtta")}
            value={formatNullableDuration(metrics.incidents.mttaMedianSeconds)}
            caption={t("kpis.p95Caption", {
              p95: formatNullableDuration(metrics.incidents.mttaP95Seconds),
            })}
            tone={
              metrics.incidents.mttaMedianSeconds === null
                ? "neutral"
                : metrics.incidents.mttaMedianSeconds <= 900
                  ? "healthy"
                  : "warning"
            }
          />

          <SreMetricCard
            testId="sre-kpi-mttr"
            label={t("kpis.mttr")}
            value={formatNullableDuration(metrics.incidents.mttrMedianSeconds)}
            caption={t("kpis.p95Caption", {
              p95: formatNullableDuration(metrics.incidents.mttrP95Seconds),
            })}
            tone={
              metrics.incidents.mttrMedianSeconds === null
                ? "neutral"
                : metrics.incidents.mttrMedianSeconds <= 3600
                  ? "healthy"
                  : "warning"
            }
          />

          <SreMetricCard
            testId="sre-kpi-cfr"
            label={t("kpis.changeFailureRate")}
            value={formatNullableRatio(metrics.changes.changeFailureRate)}
            caption={t("kpis.changesCaption", {
              completed: metrics.changes.completed,
              failed: metrics.changes.failedOrRolledBack,
              total: metrics.changes.total,
            })}
            tone={
              metrics.changes.changeFailureRate === null
                ? "neutral"
                : metrics.changes.changeFailureRate <= 0.1
                  ? "healthy"
                  : metrics.changes.changeFailureRate <= 0.25
                    ? "warning"
                    : "critical"
            }
          />

          <SreMetricCard
            testId="sre-kpi-runbook-success"
            label={t("kpis.runbookSuccessRate")}
            value={formatNullableRatio(metrics.runbooks.successRate)}
            caption={t("kpis.runbooksCaption", {
              succeeded: metrics.runbooks.succeeded,
              failed: metrics.runbooks.failed,
              total: metrics.runbooks.executionsTotal,
            })}
            tone={
              metrics.runbooks.successRate === null
                ? "neutral"
                : metrics.runbooks.successRate >= 0.9
                  ? "healthy"
                  : "warning"
            }
          />

          <SreMetricCard
            testId="sre-kpi-ci-completeness"
            label={t("kpis.ciCompleteness")}
            value={formatNullableRatio(metrics.fleet.ciCompletenessRate)}
            caption={t("kpis.fleetAssetsCaption", {
              active: metrics.fleet.activeResourcesTotal,
              probes: metrics.fleet.probeConfiguredCount,
            })}
            tone={
              metrics.fleet.ciCompletenessRate === null
                ? "neutral"
                : metrics.fleet.ciCompletenessRate >= 0.85
                  ? "healthy"
                  : "warning"
            }
          />

          <SreMetricCard
            testId="sre-kpi-fleet-health"
            label={t("kpis.fleetHealth")}
            value={metrics.fleet.healthBreakdown.healthy}
            valueFormat="count"
            caption={t("kpis.fleetHealthCaption", {
              warning: metrics.fleet.healthBreakdown.warning,
              critical: metrics.fleet.healthBreakdown.critical,
              unknown: metrics.fleet.healthBreakdown.unknown,
            })}
            tone={
              metrics.fleet.healthBreakdown.critical > 0
                ? "critical"
                : metrics.fleet.healthBreakdown.warning > 0
                  ? "warning"
                  : "healthy"
            }
          />

          <SreMetricCard
            testId="sre-kpi-open-incidents"
            label={t("kpis.openIncidents")}
            value={metrics.incidents.open}
            valueFormat="count"
            caption={t("kpis.incidentsCaption", {
              p1: metrics.incidents.bySeverity.p1,
              p2: metrics.incidents.bySeverity.p2,
              postmortem: formatNullableRatio(
                metrics.incidents.p1p2PostmortemCompletionRate,
              ),
            })}
            tone={
              metrics.incidents.bySeverity.p1 > 0
                ? "critical"
                : metrics.incidents.open > 0
                  ? "warning"
                  : "healthy"
            }
          />

          <SreMetricCard
            testId="sre-kpi-governance-windows"
            label={t("kpis.activeWindows")}
            value={metrics.changes.activeChangeFreezes}
            valueFormat="count"
            caption={t("kpis.windowsCaption", {
              freezes: metrics.changes.activeChangeFreezes,
              maintenance: metrics.changes.activeMaintenanceWindows,
            })}
            tone={
              metrics.changes.activeChangeFreezes > 0 ? "warning" : "neutral"
            }
          />
        </div>
      )}

      {trendsQuery.isPending ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <SreTrendChart
            testId="sre-trend-incidents"
            title={t("charts.incidentsTitle")}
            description={t("charts.incidentsDescription")}
            ariaLabel={t("charts.incidentsTitle")}
            series={incidentVolumeSeries}
            variant="line"
            valueFormat="count"
          />
          <SreTrendChart
            testId="sre-trend-mttr"
            title={t("charts.mttrTitle")}
            description={t("charts.mttrDescription")}
            ariaLabel={t("charts.mttrTitle")}
            series={dailyMttrSeries}
            variant="area"
            valueFormat="duration_seconds"
          />
          <SreTrendChart
            testId="sre-trend-delivery"
            title={t("charts.deliveryTitle")}
            description={t("charts.deliveryDescription")}
            ariaLabel={t("charts.deliveryTitle")}
            series={deliveryVelocitySeries}
            variant="stacked-bar"
            valueFormat="count"
            className="xl:col-span-2"
          />
        </div>
      )}

      <ServiceSlosPanel
        environmentId={envFilter ? Number(envFilter) : undefined}
        environments={environments}
      />

      <DiscoveryRunsPanel
        environmentId={envFilter ? Number(envFilter) : undefined}
      />
    </div>
  );
}
