"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Info,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import { getStatusOverview } from "@/services/status-page";
import type {
  StatusOverviewIncident,
  StatusPageOperationalStatus,
} from "@/types/status-page";
import { ManageComponentsSheet } from "./manage-components-sheet";
import {
  formatSloPercent,
  impactLevelBadgeClass,
  operationalStatusBadgeClass,
  operationalStatusBannerClass,
  operationalStatusDotClass,
  sloBarFillClass,
  statusPhaseBadgeClass,
} from "./status-helpers";

function OverallStatusIcon({
  status,
}: {
  status: StatusPageOperationalStatus;
}) {
  switch (status) {
    case "operational":
      return <CheckCircle2 className="size-6 shrink-0" aria-hidden />;
    case "maintenance":
      return <Wrench className="size-6 shrink-0" aria-hidden />;
    case "degraded":
    case "partial_outage":
      return <AlertTriangle className="size-6 shrink-0" aria-hidden />;
    case "major_outage":
      return <ShieldAlert className="size-6 shrink-0" aria-hidden />;
  }
}

function StakeholderIncidentCard({
  incident,
  componentNames,
  locale,
}: {
  incident: StatusOverviewIncident;
  componentNames: ReadonlyMap<number, string>;
  locale: "en" | "zh-CN";
}) {
  const t = useTranslations("statusPage");

  return (
    <article
      data-testid={`status-incident-card-${incident.incidentKey}`}
      className="space-y-3 rounded-lg border border-border bg-background p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-muted-foreground">
              {incident.incidentKey}
            </span>
            <Badge
              variant="outline"
              className={statusPhaseBadgeClass(incident.currentPhase)}
            >
              {t(`phases.${incident.currentPhase}`)}
            </Badge>
            <Badge
              variant="outline"
              className={impactLevelBadgeClass(incident.currentImpact)}
            >
              {t(`impacts.${incident.currentImpact}`)}
            </Badge>
          </div>
          <h3 className="text-base font-semibold text-foreground">
            {incident.headline}
          </h3>
        </div>
        <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
          {formatDateTime(incident.latestUpdateAt, locale)}
        </span>
      </div>

      {incident.affectedComponentIds.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            {t("incidents.affectedComponents")}:
          </span>
          {incident.affectedComponentIds.map((compId) => (
            <Badge key={compId} variant="secondary" className="text-xs">
              {componentNames.get(compId) ?? `#${compId}`}
            </Badge>
          ))}
        </div>
      ) : null}

      <ol className="space-y-2.5 border-l-2 border-border pl-4">
        {incident.updates.map((upd) => (
          <li
            key={upd.id}
            data-testid={`status-incident-update-${upd.id}`}
            className="space-y-1"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge
                variant="outline"
                className={statusPhaseBadgeClass(upd.statusPhase)}
              >
                {t(`phases.${upd.statusPhase}`)}
              </Badge>
              <span className="font-medium text-foreground">{upd.headline}</span>
              <span className="font-mono text-muted-foreground">
                {formatDateTime(upd.createdAt, locale)}
              </span>
            </div>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {upd.message}
            </p>
          </li>
        ))}
      </ol>
    </article>
  );
}

export function StatusOverviewPage() {
  const t = useTranslations("statusPage");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();

  const [manageOpen, setManageOpen] = useState(false);

  const overviewQuery = useQuery({
    queryKey: ["status-overview"],
    queryFn: ({ signal }) => getStatusOverview({ signal }),
  });

  const data = overviewQuery.data;

  const componentNames = useMemo(() => {
    const map = new Map<number, string>();
    for (const group of data?.groups ?? []) {
      for (const comp of group.components) {
        map.set(comp.id, comp.displayName);
      }
    }
    return map;
  }, [data?.groups]);

  return (
    <div className="space-y-6" data-testid="status-overview-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="status-refresh-button"
              disabled={overviewQuery.isFetching}
              onClick={() => void overviewQuery.refetch()}
            >
              <RefreshCw
                className={`mr-1.5 size-3.5 ${overviewQuery.isFetching ? "animate-spin" : ""}`}
                aria-hidden
              />
              {t("actions.refresh")}
            </Button>
            {isAdmin === true ? (
              <Button
                type="button"
                size="sm"
                data-testid="status-manage-components-button"
                onClick={() => setManageOpen(true)}
              >
                <Settings2 className="mr-1.5 size-3.5" aria-hidden />
                {t("actions.manageComponents")}
              </Button>
            ) : null}
          </div>
        }
      />

      {overviewQuery.isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : overviewQuery.isError ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-6">
          <p role="alert" className="text-sm text-destructive">
            {overviewQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, overviewQuery.error)
              : tErrors("unexpected")}
          </p>
        </div>
      ) : data ? (
        (() => {
          const isUnconfigured =
            data.groups.length === 0 &&
            data.activeIncidents.length === 0 &&
            data.maintenanceWindows.length === 0;
          return (
        <>
          <section
            data-testid="status-overall-banner"
            data-status={isUnconfigured ? "unconfigured" : data.overallStatus}
            className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-5 ${
              isUnconfigured
                ? "border-border bg-muted/50 text-foreground"
                : operationalStatusBannerClass(data.overallStatus)
            }`}
          >
            <div className="flex items-center gap-3.5">
              {isUnconfigured ? (
                <Info
                  className="size-6 shrink-0 text-muted-foreground"
                  aria-hidden
                />
              ) : (
                <OverallStatusIcon status={data.overallStatus} />
              )}
              <div className="space-y-0.5">
                <h2 className="text-lg font-semibold tracking-tight">
                  {isUnconfigured
                    ? t("overall.unconfigured")
                    : t(`overall.${data.overallStatus}`)}
                </h2>
                <p className="text-xs opacity-85">
                  {t("generatedAt", {
                    time: formatDateTime(data.generatedAt, locale),
                  })}
                </p>
              </div>
            </div>
            <Badge
              variant="outline"
              className={
                isUnconfigured
                  ? "border-border bg-background text-muted-foreground"
                  : operationalStatusBadgeClass(data.overallStatus)
              }
            >
              {isUnconfigured
                ? t("statuses.unconfigured")
                : t(`statuses.${data.overallStatus}`)}
            </Badge>
          </section>

          {data.activeIncidents.length > 0 ? (
            <DetailPanel
              title={t("incidents.activeTitle")}
              description={t("incidents.activeDescription")}
            >
              <div
                className="space-y-3"
                data-testid="status-active-incidents-list"
              >
                {data.activeIncidents.map((inc) => (
                  <StakeholderIncidentCard
                    key={inc.incidentId}
                    incident={inc}
                    componentNames={componentNames}
                    locale={locale}
                  />
                ))}
              </div>
            </DetailPanel>
          ) : null}

          <section className="space-y-4" data-testid="status-component-groups">
            {data.groups.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-6">
                <EmptyState
                  title={t("components.emptyTitle")}
                  description={
                    isAdmin === true
                      ? t("components.emptyAdminDescription")
                      : t("components.emptyDescription")
                  }
                />
              </div>
            ) : (
              data.groups.map((group) => (
                <div
                  key={group.name}
                  data-testid={`status-group-${group.name}`}
                  className="overflow-hidden rounded-xl border border-border bg-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3">
                    <h3 className="text-sm font-semibold text-foreground">
                      {group.name}
                    </h3>
                    <Badge
                      variant="outline"
                      className={operationalStatusBadgeClass(group.status)}
                    >
                      <span
                        className={`mr-1.5 inline-block size-2 rounded-full ${operationalStatusDotClass(group.status)}`}
                        aria-hidden
                      />
                      {t(`statuses.${group.status}`)}
                    </Badge>
                  </div>

                  <ul className="divide-y divide-border">
                    {group.components.map((comp) => {
                      const slo = comp.slo30d;
                      const hasValidSlo =
                        slo !== null &&
                        slo.dataStatus === "ok" &&
                        slo.actualPercent !== null;
                      const barPct =
                        hasValidSlo && slo.actualPercent !== null
                          ? Math.max(0, Math.min(100, slo.actualPercent))
                          : 0;

                      return (
                        <li
                          key={comp.id}
                          data-testid={`status-component-row-${comp.id}`}
                          className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="font-medium text-foreground">
                              {comp.displayName}
                            </p>
                            {comp.description ? (
                              <p className="text-xs text-muted-foreground">
                                {comp.description}
                              </p>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-4 sm:justify-end">
                            {slo ? (
                              <div
                                data-testid={`status-component-slo-${comp.id}`}
                                className="min-w-44 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="text-muted-foreground">
                                    {t("slo.label30d")}
                                  </span>
                                  {hasValidSlo && slo.actualPercent !== null ? (
                                    <span className="font-mono font-semibold text-foreground tabular-nums">
                                      {formatSloPercent(slo.actualPercent)}
                                    </span>
                                  ) : (
                                    <span
                                      data-testid={`status-component-slo-insufficient-${comp.id}`}
                                      className="font-medium text-muted-foreground"
                                    >
                                      {t("slo.insufficientData")}
                                    </span>
                                  )}
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                  {hasValidSlo ? (
                                    <div
                                      className={`h-full rounded-full ${sloBarFillClass(slo.budgetStatus)}`}
                                      style={{ width: `${barPct}%` }}
                                    />
                                  ) : null}
                                </div>
                                <p className="text-[11px] text-muted-foreground">
                                  {t("slo.target", {
                                    target: formatSloPercent(slo.targetPercent),
                                  })}
                                </p>
                              </div>
                            ) : null}

                            <Badge
                              variant="outline"
                              data-testid={`status-component-badge-${comp.id}`}
                              className={operationalStatusBadgeClass(
                                comp.status,
                              )}
                            >
                              <span
                                className={`mr-1.5 inline-block size-2 rounded-full ${operationalStatusDotClass(comp.status)}`}
                                aria-hidden
                              />
                              {t(`statuses.${comp.status}`)}
                            </Badge>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <DetailPanel
              title={t("maintenance.title")}
              description={t("maintenance.description")}
            >
              {data.maintenanceWindows.length === 0 ? (
                <p
                  data-testid="status-maintenance-empty"
                  className="text-sm text-muted-foreground"
                >
                  {t("maintenance.empty")}
                </p>
              ) : (
                <ul
                  data-testid="status-maintenance-list"
                  className="space-y-3"
                >
                  {data.maintenanceWindows.map((win) => (
                    <li
                      key={win.id}
                      data-testid={`status-maintenance-row-${win.id}`}
                      className="space-y-2 rounded-lg border border-border bg-background p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-foreground">
                          {win.name}
                        </span>
                        <Badge
                          variant="outline"
                          className={
                            win.status === "in_progress"
                              ? "border-sky-500/45 bg-sky-500/12 text-sky-700 dark:text-sky-300"
                              : "border-border bg-muted/60 text-muted-foreground"
                          }
                        >
                          <CalendarClock
                            className="mr-1 size-3"
                            aria-hidden
                          />
                          {t(`maintenance.statuses.${win.status}`)}
                        </Badge>
                      </div>
                      <p className="font-mono text-xs text-muted-foreground">
                        {formatDateTime(win.startsAt, locale)} →{" "}
                        {formatDateTime(win.endsAt, locale)}
                      </p>
                      {win.affectedComponentIds.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {win.affectedComponentIds.map((compId) => (
                            <Badge
                              key={compId}
                              variant="secondary"
                              className="text-xs"
                            >
                              {componentNames.get(compId) ?? `#${compId}`}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </DetailPanel>

            <DetailPanel
              title={t("incidents.recentTitle")}
              description={t("incidents.recentDescription")}
            >
              {data.recentIncidents.length === 0 ? (
                <p
                  data-testid="status-recent-incidents-empty"
                  className="text-sm text-muted-foreground"
                >
                  {t("incidents.recentEmpty")}
                </p>
              ) : (
                <div
                  className="space-y-3"
                  data-testid="status-recent-incidents-list"
                >
                  {data.recentIncidents.map((inc) => (
                    <StakeholderIncidentCard
                      key={inc.incidentId}
                      incident={inc}
                      componentNames={componentNames}
                      locale={locale}
                    />
                  ))}
                </div>
              )}
            </DetailPanel>
          </div>
        </>
          );
        })()
      ) : null}

      {isAdmin === true ? (
        <ManageComponentsSheet open={manageOpen} onOpenChange={setManageOpen} />
      ) : null}
    </div>
  );
}
