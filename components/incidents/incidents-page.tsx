"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellOff,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Siren,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDebounceCallback } from "@/hooks/use-debounce";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import { useRouter, useSearchParams } from "@/lib/router";
import { ApiError } from "@/services/api-client";
import { listIncidents } from "@/services/incidents";
import { listResources } from "@/services/resources";
import { listEnvironments } from "@/services/settings";
import { listPublicTeams } from "@/services/teams";
import type {
  Incident,
  IncidentSeverity,
  IncidentStatus,
} from "@/types/incident";
import { AlertSilencesPanel } from "./alert-silences-panel";
import { CreateIncidentDialog } from "./create-incident-dialog";
import {
  getAvailableTransitions,
  IncidentSeverityBadge,
  IncidentStatusBadge,
  type IncidentTransitionAction,
} from "./incident-badges";
import { IncidentTransitionDialog } from "./incident-transition-dialog";

const STATUS_OPTIONS: readonly IncidentStatus[] = [
  "triggered",
  "acknowledged",
  "mitigated",
  "resolved",
];

const SEVERITY_OPTIONS: readonly IncidentSeverity[] = ["p1", "p2", "p3", "p4"];

export function IncidentsPage() {
  const t = useTranslations("incidents");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const session = useOperatorSession();

  const role = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = !session.provided
    ? true
    : role === "admin" || role === "editor";

  const [activeTab, setActiveTab] = useState<"incidents" | "silences">(
    searchParams.get("tab") === "silences" ? "silences" : "incidents",
  );
  const [statusFilter, setStatusFilter] = useState<"" | IncidentStatus>("");
  const [severityFilter, setSeverityFilter] = useState<"" | IncidentSeverity>("");
  const [teamFilter, setTeamFilter] = useState("");
  const [envFilter, setEnvFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const updateDebouncedSearch = useDebounceCallback((next: string) => {
    setDebouncedSearch(next);
  }, 250);
  const page = parsePositiveDecimalInteger(searchParams.get("page") ?? undefined) ?? 1;
  const pageSize =
    parsePositiveDecimalInteger(searchParams.get("pageSize") ?? undefined) ?? 20;

  function resetPage() {
    if (page !== 1) {
      const next = new URLSearchParams(searchParams.toString());
      next.set("page", "1");
      router.replace(`/incidents?${next.toString()}`);
    }
  }

  const [createOpen, setCreateOpen] = useState(false);
  const [transitionTarget, setTransitionTarget] = useState<{
    incident: Incident;
    action: IncidentTransitionAction;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const refsQuery = useQuery({
    queryKey: ["incidents-reference-data"],
    queryFn: async () => {
      const [environments, teamsRes, resourcesRes] = await Promise.all([
        listEnvironments().catch(() => []),
        listPublicTeams().catch(() => ({ items: [] })),
        listResources({ page: 1, pageSize: 100 }).catch(() => ({
          items: [],
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        })),
      ]);
      return {
        environments,
        teams: teamsRes.items,
        resources: resourcesRes.items,
      };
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
  const resources = useMemo(
    () => refsQuery.data?.resources ?? [],
    [refsQuery.data?.resources],
  );

  const urlEnvSlug = searchParams.get("environment");
  const resolvedUrlEnvId = useMemo(() => {
    if (!urlEnvSlug || urlEnvSlug === "all") return undefined;
    return environments.find((e) => e.slug === urlEnvSlug)?.id;
  }, [environments, urlEnvSlug]);

  const effectiveEnvId = envFilter
    ? Number(envFilter)
    : resolvedUrlEnvId;

  const incidentsQuery = useQuery({
    queryKey: [
      "incidents",
      statusFilter,
      severityFilter,
      teamFilter,
      effectiveEnvId ?? null,
      debouncedSearch,
      page,
      pageSize,
    ],
    queryFn: ({ signal }) =>
      listIncidents(
        {
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(severityFilter ? { severity: severityFilter } : {}),
          ...(teamFilter ? { teamId: Number(teamFilter) } : {}),
          ...(effectiveEnvId ? { environmentId: effectiveEnvId } : {}),
          ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
          page,
          pageSize,
        },
        { signal },
      ),
  });

  const kpiQuery = useQuery({
    queryKey: ["incidents-kpis", effectiveEnvId ?? null, teamFilter],
    queryFn: async ({ signal }) => {
      const base = {
        ...(teamFilter ? { teamId: Number(teamFilter) } : {}),
        ...(effectiveEnvId ? { environmentId: effectiveEnvId } : {}),
        page: 1,
        pageSize: 100,
      };
      const [triggered, acknowledged, mitigated] = await Promise.all([
        listIncidents({ ...base, status: "triggered" }, { signal }),
        listIncidents({ ...base, status: "acknowledged" }, { signal }),
        listIncidents({ ...base, status: "mitigated" }, { signal }),
      ]);
      const openItems = [
        ...triggered.items,
        ...acknowledged.items,
        ...mitigated.items,
      ];
      const criticalOpen = openItems.filter(
        (item) => item.severity === "p1" || item.severity === "p2",
      ).length;
      return {
        triggered: triggered.pageInfo.totalItems,
        acknowledged: acknowledged.pageInfo.totalItems,
        mitigated: mitigated.pageInfo.totalItems,
        criticalOpen,
      };
    },
  });

  const resourceNameMap = useMemo(
    () => new Map(resources.map((r) => [r.id, r.displayName || r.name])),
    [resources],
  );

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["incidents"] }),
      queryClient.invalidateQueries({ queryKey: ["incidents-kpis"] }),
    ]);
  }

  const items = incidentsQuery.data?.items ?? [];
  const pageInfo = incidentsQuery.data?.pageInfo;

  return (
    <div className="space-y-6" data-testid="incidents-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SlidingSegmentedControl
              activeKey={activeTab}
              role="tablist"
              aria-label={t("tabs.ariaLabel")}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "incidents"}
                data-segment-key="incidents"
                data-testid="incidents-tab-list"
                onClick={() => setActiveTab("incidents")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <Siren className="size-3.5" aria-hidden />
                {t("tabs.incidents")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "silences"}
                data-segment-key="silences"
                data-testid="incidents-tab-silences"
                onClick={() => setActiveTab("silences")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <BellOff className="size-3.5" aria-hidden />
                {t("tabs.silences")}
              </button>
            </SlidingSegmentedControl>

            {canMutate ? (
              <Button
                type="button"
                size="sm"
                data-testid="incident-create-button"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("createButton")}
              </Button>
            ) : null}
          </div>
        }
      />

      {feedback ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {activeTab === "silences" ? (
        <AlertSilencesPanel
          canMutate={canMutate}
          environments={environments}
          teams={teams}
          resources={resources}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div
              data-testid="incidents-kpi-triggered"
              className="rounded-lg border border-border bg-card px-4 py-3.5"
            >
              <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                {t("kpis.triggered")}
              </p>
              <p className="mt-1 text-2xl font-semibold text-destructive">
                {kpiQuery.data?.triggered ?? "—"}
              </p>
            </div>
            <div
              data-testid="incidents-kpi-acknowledged"
              className="rounded-lg border border-border bg-card px-4 py-3.5"
            >
              <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                {t("kpis.acknowledged")}
              </p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {kpiQuery.data?.acknowledged ?? "—"}
              </p>
            </div>
            <div
              data-testid="incidents-kpi-mitigated"
              className="rounded-lg border border-border bg-card px-4 py-3.5"
            >
              <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                {t("kpis.mitigated")}
              </p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {kpiQuery.data?.mitigated ?? "—"}
              </p>
            </div>
            <div
              data-testid="incidents-kpi-critical"
              className="rounded-lg border border-border bg-card px-4 py-3.5"
            >
              <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                {t("kpis.criticalOpen")}
              </p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {kpiQuery.data?.criticalOpen ?? "—"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={searchInput}
                onChange={(e) => {
                  const next = e.target.value;
                  setSearchInput(next);
                  updateDebouncedSearch(next);
                  resetPage();
                }}
                placeholder={t("filters.searchPlaceholder")}
                aria-label={t("filters.searchPlaceholder")}
                data-testid="incidents-search-input"
                className="h-8 pl-8 text-xs"
              />
            </div>

            <select
              aria-label={t("filters.statusLabel")}
              data-testid="incidents-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as "" | IncidentStatus);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allStatuses")}</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {t(`status.${st}`)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.severityLabel")}
              data-testid="incidents-severity-filter"
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value as "" | IncidentSeverity);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allSeverities")}</option>
              {SEVERITY_OPTIONS.map((sev) => (
                <option key={sev} value={sev}>
                  {sev.toUpperCase()}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.teamLabel")}
              data-testid="incidents-team-filter"
              value={teamFilter}
              onChange={(e) => {
                setTeamFilter(e.target.value);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allTeams")}</option>
              {teams.map((team) => (
                <option key={team.id} value={String(team.id)}>
                  {team.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.environmentLabel")}
              data-testid="incidents-env-filter"
              value={envFilter}
              onChange={(e) => {
                setEnvFilter(e.target.value);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allEnvironments")}</option>
              {environments.map((env) => (
                <option key={env.id} value={String(env.id)}>
                  {env.name}
                </option>
              ))}
            </select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => void refreshAll()}
              disabled={incidentsQuery.isFetching}
            >
              <RefreshCw
                className={`mr-1.5 size-3.5 ${incidentsQuery.isFetching ? "animate-spin" : ""}`}
                aria-hidden
              />
              {t("filters.refresh")}
            </Button>
          </div>

          {incidentsQuery.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : incidentsQuery.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {incidentsQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, incidentsQuery.error)
                : tErrors("unexpected")}
            </p>
          ) : items.length === 0 ? (
            <EmptyState
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <div className="space-y-4">
              <div className="overflow-x-auto rounded-lg border border-border bg-card">
                <Table data-testid="incidents-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("columns.key")}</TableHead>
                      <TableHead>{t("columns.priority")}</TableHead>
                      <TableHead>{t("columns.status")}</TableHead>
                      <TableHead>{t("columns.title")}</TableHead>
                      <TableHead>{t("columns.resource")}</TableHead>
                      <TableHead>{t("columns.team")}</TableHead>
                      <TableHead>{t("columns.alerts")}</TableHead>
                      <TableHead>{t("columns.updated")}</TableHead>
                      {canMutate ? (
                        <TableHead className="text-right">
                          {t("columns.actions")}
                        </TableHead>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((incident) => {
                      const actions = getAvailableTransitions(incident.status);
                      const resolvedResourceName = incident.resourceId
                        ? (incident.resourceDisplayName ||
                            incident.resourceName ||
                            resourceNameMap.get(incident.resourceId) ||
                            null)
                        : null;
                      return (
                        <TableRow
                          key={incident.id}
                          data-testid={`incident-row-${incident.id}`}
                        >
                          <TableCell className="font-mono text-xs font-medium">
                            <Link
                              href={`/incidents/${incident.id}`}
                              data-testid={`incident-link-${incident.id}`}
                              className="text-primary underline-offset-4 hover:underline"
                            >
                              {incident.incidentKey}
                            </Link>
                          </TableCell>
                          <TableCell>
                            <IncidentSeverityBadge severity={incident.severity} />
                          </TableCell>
                          <TableCell>
                            <IncidentStatusBadge status={incident.status} />
                          </TableCell>
                          <TableCell className="max-w-xs">
                            <Link
                              href={`/incidents/${incident.id}`}
                              className="block truncate font-medium text-foreground underline-offset-4 hover:underline"
                            >
                              {incident.title}
                            </Link>
                            {incident.environmentName ? (
                              <span className="text-xs text-muted-foreground">
                                {incident.environmentName}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-xs">
                            {incident.resourceId ? (
                              resolvedResourceName ? (
                                <Link
                                  href={`/resources/${incident.resourceId}`}
                                  className="text-foreground underline-offset-4 hover:underline"
                                >
                                  {resolvedResourceName}
                                </Link>
                              ) : (
                                <span
                                  data-testid={`incident-resource-stub-${incident.id}`}
                                  className="inline-flex items-center gap-1 text-muted-foreground"
                                >
                                  <Lock className="size-3" aria-hidden />
                                  {t("restrictedResource")}
                                </span>
                              )
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">
                            {incident.owningTeamName ? (
                              <Badge variant="outline">
                                {incident.owningTeamName}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {incident.alertCount}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {formatDateTime(incident.updatedAt, locale)}
                          </TableCell>
                          {canMutate ? (
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1.5">
                                {actions.slice(0, 2).map((action) => (
                                  <Button
                                    key={action}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-xs"
                                    data-testid={`incident-row-${action}-${incident.id}`}
                                    onClick={() =>
                                      setTransitionTarget({ incident, action })
                                    }
                                  >
                                    {t(`actions.${action}`)}
                                  </Button>
                                ))}
                              </div>
                            </TableCell>
                          ) : null}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {pageInfo && pageInfo.totalPages > 1 ? (
                <PaginationControls pageInfo={pageInfo} />
              ) : null}
            </div>
          )}
        </>
      )}

      <CreateIncidentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        environments={environments}
        teams={teams}
        resources={resources}
        onCreated={(created) => {
          setFeedback(t("feedback.created", { key: created.incidentKey }));
          void refreshAll();
          router.push(`/incidents/${created.id}`);
        }}
      />

      <IncidentTransitionDialog
        target={transitionTarget}
        onClose={() => setTransitionTarget(null)}
        onCompleted={(updated, action) => {
          setFeedback(
            t(`feedback.${action}`, { key: updated.incidentKey }),
          );
          void refreshAll();
        }}
      />
    </div>
  );
}
