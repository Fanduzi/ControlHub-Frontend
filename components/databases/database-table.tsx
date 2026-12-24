"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useDebounceCallback } from "@/hooks/use-debounce";
import { ResourceLink } from "@/components/blocks/resource-link";
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import { useLocale, useTranslations } from "use-intl";

import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  useReactTable,
} from "@tanstack/react-table";

import { DataTableShell } from "@/components/blocks/data-table-shell";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import { EmptyState } from "@/components/blocks/empty-state";
import { MultiSelectFilter, readMultiSelectValues, buildMultiSelectParams } from "@/components/blocks/multi-select-filter";
import { StatusBadge } from "@/components/blocks/status-badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DbTypeIcon } from "@/components/blocks/db-type-icon";
import { cn } from "@/lib/utils";
import { formatDateTime, formatLabel, formatRelativeDateTime, formatRole } from "@/lib/format";
import { buildDatabaseOperationalSignal, countDatabaseSignals, databaseRowMatchesSignal, sortDatabaseRowsBySignal } from "@/lib/database-operational-signal";
import type { DatabaseSignalFilter, DatabaseSignalSort } from "@/lib/database-operational-signal";
import type { PageInfo } from "@/types/resource";
import type { ResourceListViewModel } from "@/types/view-models";

import { ResourceDetailSheetLoader } from "@/components/resources/resource-detail-sheet-loader";
import {
  formatScoreDelta,
  healthGradeToneClass,
  healthItemMatchesGradeBucket,
  isDBHealthGradeBucket,
  type DBHealthGradeBucket,
} from "@/components/db-diagnostics/db-health-utils";
import Link from "@/lib/link";
import {
  isSupportedDBDiagEngine,
  type DBFleetHealthSummaryItem,
} from "@/types/db-diagnostics";
import { Activity, ArrowDownRight, ArrowUpRight, ChevronRight } from "lucide-react";

type DatabaseTableProps = {
  resources: ResourceListViewModel[];
  pageInfo?: PageInfo;
  healthSummaryByResourceId?:
    | ReadonlyMap<number, DBFleetHealthSummaryItem>
    | Record<number, DBFleetHealthSummaryItem>;
  healthGradeFilter?: DBHealthGradeBucket;
};

type TreeRow = ResourceListViewModel & {
  subRows?: TreeRow[];
  isOrphan?: boolean;
};

const columnHelper = createColumnHelper<TreeRow>();

const ENGINE_OPTIONS = [
  "mysql",
  "postgresql",
  "redis",
  "mongodb",
  "tidb",
  "clickhouse",
  "proxysql",
  "chproxy",
] as const;

function buildTree(resources: ResourceListViewModel[]): TreeRow[] {
  const clusterMap = new Map<number, TreeRow>();
  const orphans: TreeRow[] = [];
  const memberMap = new Map<number, ResourceListViewModel[]>();

  for (const r of resources) {
    if (r.resourceType === "database_cluster") {
      clusterMap.set(r.id, { ...r, subRows: [] });
    }
  }

  for (const r of resources) {
    if (r.resourceType === "database_proxy") {
      orphans.push({ ...r, clusterId: undefined });
      continue;
    }
    if (r.resourceType !== "database_instance") {
      continue;
    }
    const parentId = r.clusterId;
    if (parentId && clusterMap.has(parentId)) {
      const list = memberMap.get(parentId) ?? [];
      list.push(r);
      memberMap.set(parentId, list);
    } else if (parentId && !clusterMap.has(parentId)) {
      orphans.push({ ...r, isOrphan: true });
    } else {
      orphans.push({ ...r, clusterId: undefined });
    }
  }

  for (const [clusterId, members] of memberMap) {
    const cluster = clusterMap.get(clusterId);
    if (cluster) {
      cluster.subRows = members.sort((a, b) =>
        a.displayName.localeCompare(b.displayName),
      );
    }
  }

  const sortedClusters = [...clusterMap.values()].sort((a, b) =>
    a.displayName.localeCompare(b.displayName),
  );
  const sortedOrphans = orphans.sort((a, b) =>
    a.displayName.localeCompare(b.displayName),
  );

  return [...sortedClusters, ...sortedOrphans];
}

function paginateTree(tree: TreeRow[], page: number, perPage: number) {
  const topLevels = tree.filter((row) => !row.clusterId);
  const totalPages = Math.max(1, Math.ceil(topLevels.length / perPage));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * perPage;
  const slice = topLevels.slice(offset, offset + perPage);

  const pageIds = new Set(slice.map((r) => r.id));
  const pagedTree: TreeRow[] = [];
  for (const node of tree) {
    if (pageIds.has(node.id)) {
      pagedTree.push(node);
    }
  }

  return { pagedTree, totalPages, safePage };
}

function updateMultiSelectParams(
  pathname: string,
  navigate: (url: string) => void,
  searchParams: URLSearchParams,
  key: string,
  values: string[],
) {
  const params = buildMultiSelectParams(searchParams, key, values);
  navigate(`${pathname}?${params.toString()}`);
}

export function DatabaseTable({
  resources,
  pageInfo,
  healthSummaryByResourceId,
  healthGradeFilter,
}: DatabaseTableProps) {
  const t = useTranslations();

  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [selectedResource, setSelectedResource] =
    useState<ResourceListViewModel | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean> | true>({});
  const [isPending, startTransition] = useTransition();

  const replaceUrl = useCallback(
    (url: string) => {
      startTransition(() => {
        router.replace(url);
      });
    },
    [router],
  );

  const urlSearchQuery = searchParams.get("q") ?? "";
  const [searchQuery, setSearchQuery] = useState(urlSearchQuery);

  const page = parseInt(searchParams.get("page") ?? "1", 10) || 1;
  const clustersPerPage = parseInt(searchParams.get("pageSize") ?? "10", 10) || 10;

  useEffect(() => {
    setExpanded({});
  }, [page]);
  useEffect(() => {
    setSearchQuery(urlSearchQuery);
  }, [urlSearchQuery]);
  const selectedEngines = readMultiSelectValues(searchParams, "resourceSubtype");
  const signalFilterParam = searchParams.get("databaseSignal");
  const signalFilter: DatabaseSignalFilter =
    signalFilterParam === "needs_attention" || signalFilterParam === "healthy" || signalFilterParam === "unknown"
      ? signalFilterParam : "all";
  const sortParam = searchParams.get("databaseSort");
  const signalSort: DatabaseSignalSort =
    sortParam === "name" || sortParam === "updated" ? sortParam : "abnormal_first";
  const urlHealthGradeParam = searchParams.get("healthGrade");
  const activeHealthGradeFilter: DBHealthGradeBucket =
    healthGradeFilter ??
    (isDBHealthGradeBucket(urlHealthGradeParam) ? urlHealthGradeParam : "all");
  const isHealthGradeFilterApplied =
    activeHealthGradeFilter !== "all" &&
    healthSummaryByResourceId !== undefined;
  const hasActiveFilters =
    urlSearchQuery.length > 0 ||
    selectedEngines.length > 0 ||
    signalFilter !== "all" ||
    isHealthGradeFilterApplied;

  const lookupHealthItem = useCallback(
    (resourceId: number): DBFleetHealthSummaryItem | undefined => {
      if (!healthSummaryByResourceId) return undefined;
      if (healthSummaryByResourceId instanceof Map) {
        return healthSummaryByResourceId.get(resourceId);
      }
      return (healthSummaryByResourceId as Record<number, DBFleetHealthSummaryItem>)[
        resourceId
      ];
    },
    [healthSummaryByResourceId],
  );

  const fullTree = useMemo(() => buildTree(resources), [resources]);

  const preSignalTree = useMemo(() => {
    let tree = fullTree;

    if (selectedEngines.length > 0) {
      tree = tree.filter((row) => {
        if (row.resourceType === "database_cluster") {
          const clusterMembers = row.subRows ?? [];
          return clusterMembers.some((child) => selectedEngines.includes(child.resourceSubtype));
        }
        return selectedEngines.includes(row.resourceSubtype);
      });
    }

    return tree;
  }, [fullTree, selectedEngines]);

  const signalCounts = useMemo(
    () => countDatabaseSignals(preSignalTree),
    [preSignalTree],
  );

  const filteredTree = useMemo(() => {
    let tree = preSignalTree;

    if (signalFilter !== "all") {
      tree = tree.filter((row) => {
        if (databaseRowMatchesSignal(row, signalFilter)) return true;
        if (row.subRows?.length) {
          return row.subRows.some((child) => databaseRowMatchesSignal(child, signalFilter));
        }
        return false;
      });
    }

    if (isHealthGradeFilterApplied) {
      tree = tree.reduce<TreeRow[]>((acc, row) => {
        if (row.resourceType === "database_cluster") {
          const matchingChildren = (row.subRows ?? []).filter((child) =>
            healthItemMatchesGradeBucket(
              lookupHealthItem(child.id),
              activeHealthGradeFilter,
            ),
          );
          if (matchingChildren.length > 0) {
            acc.push({ ...row, subRows: matchingChildren });
          }
          return acc;
        }
        if (row.resourceType !== "database_instance") {
          return acc;
        }
        if (
          healthItemMatchesGradeBucket(
            lookupHealthItem(row.id),
            activeHealthGradeFilter,
          )
        ) {
          acc.push(row);
        }
        return acc;
      }, []);
    }

    return sortDatabaseRowsBySignal(tree, signalSort);
  }, [
    preSignalTree,
    signalFilter,
    signalSort,
    isHealthGradeFilterApplied,
    activeHealthGradeFilter,
    lookupHealthItem,
  ]);

  const { pagedTree, totalPages, safePage } = useMemo(
    () => paginateTree(filteredTree, page, clustersPerPage),
    [filteredTree, page, clustersPerPage],
  );

  const totalTopLevels = filteredTree.filter((r) => !r.clusterId).length;
  const tableData: TreeRow[] = pageInfo ? filteredTree : pagedTree;

  const clusterPageInfo = useMemo((): PageInfo => ({
    page: safePage,
    pageSize: clustersPerPage,
    totalItems: totalTopLevels,
    totalPages,
    hasNextPage: safePage < totalPages,
    hasPreviousPage: safePage > 1,
  }), [clustersPerPage, safePage, totalTopLevels, totalPages]);

  const availableEngines = useMemo(
    () =>
      Array.from(
        new Set([
          ...ENGINE_OPTIONS,
          ...resources.map((r) => r.resourceSubtype).filter(Boolean),
        ]),
      ).sort(),
    [resources],
  );

  const engineOptions = useMemo(
    () => availableEngines.map((engine) => ({
      value: engine,
      label: formatLabel(engine),
    })),
    [availableEngines],
  );

  const handleRowClick = useCallback((resource: ResourceListViewModel) => {
    window.setTimeout(() => setSelectedResource(resource), 0);
  }, []);

  const columns = useMemo(() => [
    columnHelper.display({
      id: "expander",
      size: 32,
      minSize: 32,
      enableHiding: false,
      cell: ({ row }) => {
        if (!row.original.subRows?.length) return null;
        const isRowExpanded = row.getIsExpanded();
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              row.toggleExpanded();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.stopPropagation();
              }
            }}
            aria-label={isRowExpanded ? `Collapse ${row.original.displayName}` : `Expand ${row.original.displayName}`}
            aria-expanded={isRowExpanded}
            className="ch-interactive flex size-8 items-center justify-center rounded text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          >
            <ChevronRight
              className={cn(
                "size-4 transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
                isRowExpanded && "rotate-90",
              )}
            />
          </button>
        );
      },
    }),
    columnHelper.accessor("displayName", {
      header: t("common.fields.resource"),
      cell: ({ row }) => {
        const isCluster = row.original.resourceType === "database_cluster";
        const isChild = (row.depth ?? 0) > 0;
        const profile = row.original.profileSummary;
        return (
          <div className="flex items-center gap-2">
            {isCluster ? (
              <>
                <DbTypeIcon subtype={row.original.resourceSubtype} />
                <div>
                  <div className="flex items-center gap-2">
                    <ResourceLink
                      href={`/resources/${row.original.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-foreground"
                    >
                      {row.original.displayName}
                    </ResourceLink>
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary">
                      {t("common.fields.cluster")}
                    </span>
                    {profile?.nodeCount != null && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {profile.nodeCount} {t("common.fields.nodes").toLowerCase()}
                      </span>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <span
                className={cn(
                  "flex items-center gap-2",
                  isChild && "ml-1.5 border-l border-border/70 pl-3",
                )}
              >
                <DbTypeIcon subtype={row.original.resourceSubtype} />
                <div>
                  <ResourceLink
                    href={`/resources/${row.original.id}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {row.original.displayName}
                  </ResourceLink>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {profile?.role && (
                      <span>{formatRole(profile.role, t)}</span>
                    )}
                    {profile?.hostname && (
                      <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px]">
                        {profile.hostname}
                      </span>
                    )}
                    {profile?.port != null && (
                      <span className="rounded border border-border px-1.5 py-0.5 font-mono tabular-nums text-[11px]">
                        :{profile.port}
                      </span>
                    )}
                    {row.original.resourceType === "database_instance" &&
                      !row.original.isArchived &&
                      isSupportedDBDiagEngine(row.original.resourceSubtype) && (
                        <Link
                          href={`/databases/${row.original.id}/diagnostics`}
                          data-testid={`database-row-diagnostics-link-${row.original.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
                        >
                          <Activity className="size-3" aria-hidden />
                          {t("tables.databases.diagnostics")}
                        </Link>
                      )}
                  </div>
                </div>
              </span>
            )}
          </div>
        );
      },
    }),
    columnHelper.display({
      id: "operationalSignal",
      header: t("tables.databases.operationalSignal"),
      cell: ({ row }) => {
        const signal = buildDatabaseOperationalSignal(row.original);
        const toneClass = (() => {
          switch (signal.level) {
            case "healthy": return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
            case "needs_attention": return "bg-amber-500/10 text-amber-600 dark:text-amber-400";
            case "critical": return "bg-red-500/10 text-red-600 dark:text-red-400";
            default: return "bg-muted text-muted-foreground";
          }
        })();
        const levelLabel = (() => {
          switch (signal.level) {
            case "healthy": return t("tables.databases.signalHealthy");
            case "needs_attention": return t("tables.databases.signalNeedsAttention");
            case "critical": return t("tables.databases.signalCritical");
            default: return t("tables.databases.signalUnknown");
          }
        })();

        const reasonLabel = (() => {
          switch (signal.reason) {
            case "instance_resource_critical":
              return t("tables.databases.reasonInstanceCritical");
            case "instance_resource_warning":
              return t("tables.databases.reasonInstanceWarning");
            case "instance_lifecycle_stopped":
              return t("tables.databases.reasonInstanceLifecycleStopped");
            case "instance_lifecycle_degraded":
              return t("tables.databases.reasonInstanceLifecycleDegraded");
            case "instance_healthy":
              return t("tables.databases.reasonInstanceHealthy");
            case "instance_status_unknown":
              return t("tables.databases.reasonInstanceStatusUnknown");
            case "cluster_member_critical":
              return t("tables.databases.reasonClusterMemberCritical", { count: signal.memberCount ?? 0 });
            case "cluster_member_warning":
              return t("tables.databases.reasonClusterMemberWarning", { count: signal.memberCount ?? 0 });
            case "cluster_member_lifecycle":
              return t("tables.databases.reasonClusterMemberLifecycle", { count: signal.memberCount ?? 0 });
            case "cluster_healthy":
              return t("tables.databases.reasonClusterHealthy");
            case "cluster_summary_unavailable":
              return t("tables.databases.reasonClusterSummaryUnavailable");
            default:
              return null;
          }
        })();

        const reasonColorClass = (() => {
          if (signal.level === "critical" || signal.reason === "instance_resource_critical") {
            return "text-red-600 dark:text-red-400";
          }
          if (signal.level === "needs_attention") {
            return "text-amber-600 dark:text-amber-400";
          }
          if (signal.level === "unknown") {
            return "text-muted-foreground";
          }
          return "text-muted-foreground";
        })();

        return (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-1.5">
              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${toneClass}`}>
                {levelLabel}
              </span>
              {signal.memberSignal === "critical" && signal.memberCount != null && (
                <span className="inline-flex items-center rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-red-600 dark:text-red-400">
                  {t("tables.databases.criticalMembers", { count: signal.memberCount })}
                </span>
              )}
              {signal.memberSignal === "warning" && signal.memberCount != null && (
                <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  {t("tables.databases.warningMembers", { count: signal.memberCount })}
                </span>
              )}
              {signal.memberSignal === "lifecycle" && signal.memberCount != null && (
                <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  {t("tables.databases.memberLifecycleIssues", { count: signal.memberCount })}
                </span>
              )}
            </div>
            {signal.worstMemberName ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {t("tables.databases.triggeredByName", { name: signal.worstMemberName })}
              </p>
            ) : reasonLabel ? (
              <p className={`text-xs ${reasonColorClass}`}>
                {reasonLabel}
              </p>
            ) : null}
          </div>
        );
      },
    }),
    columnHelper.display({
      id: "healthScore",
      header: t("tables.databases.healthScore"),
      cell: ({ row }) => {
        if (
          row.original.resourceType !== "database_instance" ||
          row.original.isArchived
        ) {
          return (
            <span className="font-mono text-xs text-muted-foreground">—</span>
          );
        }
        const item = lookupHealthItem(row.original.id);
        const supported = isSupportedDBDiagEngine(row.original.resourceSubtype);
        const hasScore =
          item !== undefined &&
          item.overallScore !== null &&
          item.grade !== "unknown";

        if (!hasScore) {
          if (!supported && !item) {
            return (
              <span className="font-mono text-xs text-muted-foreground">—</span>
            );
          }
          return (
            <Link
              href={`/databases/${row.original.id}/diagnostics?tab=health`}
              data-testid={`database-row-health-${row.original.id}`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:bg-muted"
            >
              —
            </Link>
          );
        }

        const deltaText = formatScoreDelta(item.scoreDelta24h);
        const tooltipParts = [
          t("tables.databases.healthScoreTooltip", {
            score: item.overallScore as number,
            grade: item.grade,
            critical: item.criticalFindings,
            warning: item.warningFindings,
          }),
        ];
        if (deltaText) {
          tooltipParts.push(
            t("tables.databases.healthDeltaTooltip", { delta: deltaText }),
          );
        }
        if (item.daysUntilCapacityThreshold !== null) {
          tooltipParts.push(
            t("tables.databases.healthRunwayTooltip", {
              days: item.daysUntilCapacityThreshold,
            }),
          );
        }

        return (
          <Link
            href={`/databases/${row.original.id}/diagnostics?tab=health`}
            data-testid={`database-row-health-${row.original.id}`}
            data-grade={item.grade}
            title={tooltipParts.join(" · ")}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span
              className={cn(
                "inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums transition-opacity hover:opacity-85",
                healthGradeToneClass(item.grade),
              )}
            >
              {item.overallScore} · {item.grade}
            </span>
            {deltaText ? (
              <span
                className={cn(
                  "inline-flex items-center font-mono text-[11px] tabular-nums",
                  (item.scoreDelta24h ?? 0) > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : (item.scoreDelta24h ?? 0) < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-muted-foreground",
                )}
              >
                {(item.scoreDelta24h ?? 0) > 0 ? (
                  <ArrowUpRight className="size-3" aria-hidden />
                ) : (item.scoreDelta24h ?? 0) < 0 ? (
                  <ArrowDownRight className="size-3" aria-hidden />
                ) : null}
                {deltaText}
              </span>
            ) : null}
          </Link>
        );
      },
    }),
    columnHelper.accessor("environmentName", {
      header: t("common.fields.environment"),
      cell: (info) => (
        <span className="text-sm text-foreground">{info.getValue()}</span>
      ),
    }),
    columnHelper.accessor("ownerName", {
      header: t("common.fields.owner"),
      cell: (info) => (
        <span className="text-sm text-foreground">{info.getValue()}</span>
      ),
    }),
    columnHelper.accessor("resourceSubtype", {
      header: t("common.fields.engine"),
      cell: (info) => {
        const subtype = info.getValue();
        return (
          <div className="flex items-center gap-2">
            <DbTypeIcon subtype={subtype} />
            <span className="text-sm text-foreground">
              {formatLabel(subtype)}
            </span>
          </div>
        );
      },
    }),
    columnHelper.display({
      id: "status",
      header: t("tables.databases.resourceStatus"),
      cell: ({ row }) => (
        <div className="space-y-1">
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={row.original.healthStatus} tone="health" />
            <StatusBadge status={row.original.lifecycleStatus} tone="lifecycle" />
          </div>
          {row.original.resourceType === "database_cluster" &&
            row.original.healthStatus === "healthy" &&
            row.original.databaseOperationalSummary &&
            (row.original.databaseOperationalSummary.criticalMemberCount > 0 ||
              row.original.databaseOperationalSummary.warningMemberCount > 0) && (
            <p className="text-xs text-muted-foreground">
              {t("tables.databases.resourceStatusHint")}
            </p>
          )}
        </div>
      ),
    }),
    columnHelper.accessor("updatedAt", {
      header: t("common.fields.updated"),
      cell: (info) => (
        <span className="text-sm tabular-nums text-muted-foreground whitespace-nowrap" title={formatDateTime(info.getValue(), locale)}>
          {formatRelativeDateTime(info.getValue(), locale)}
        </span>
      ),
    }),
  ], [locale, t, lookupHealthItem]);

  const table = useReactTable({
    data: tableData,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getSubRows: (row) => row.subRows,
    getRowCanExpand: (row) => (row.original.subRows?.length ?? 0) > 0,
    getRowId: (row) => String(row.id),
    state: { expanded },
    onExpandedChange: setExpanded,
    autoResetAll: false,
  });

  const syncSearchToUrl = useDebounceCallback(
    (value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value.trim()) {
        params.set("q", value.trim());
      } else {
        params.delete("q");
      }
      params.delete("page");
      replaceUrl(`${pathname}?${params.toString()}`);
    },
    500,
  );

  const updateSignalParam = useCallback(
    (value: DatabaseSignalFilter) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value === "all") {
        params.delete("databaseSignal");
      } else {
        params.set("databaseSignal", value);
      }
      params.delete("page");
      replaceUrl(`${pathname}?${params.toString()}`);
    },
    [replaceUrl, pathname, searchParams],
  );

  const SORT_LABELS: Record<DatabaseSignalSort, string> = {
    abnormal_first: t("tables.databases.sortAbnormalFirst"),
    name: t("tables.databases.sortName"),
    updated: t("tables.databases.sortUpdated"),
  };

  const updateSortParam = useCallback(
    (value: DatabaseSignalSort) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value === "abnormal_first") {
        params.delete("databaseSort");
      } else {
        params.set("databaseSort", value);
      }
      params.delete("page");
      replaceUrl(`${pathname}?${params.toString()}`);
    },
    [replaceUrl, pathname, searchParams],
  );

  return (
    <>
      <DataTableShell
        title={t("tables.databases.title")}
        description={t("tables.databases.description")}
        controls={
          <>
            <Input
              value={searchQuery}
              onChange={(event) => {
                const nextValue = event.target.value;
                setSearchQuery(nextValue);
                syncSearchToUrl(nextValue);
              }}
              placeholder={t("tables.databases.searchPlaceholder")}
              className="h-9 w-full sm:w-[220px] border-border bg-background py-2"
            />
            <MultiSelectFilter
              label={t("common.fields.engine")}
              options={engineOptions}
              selectedValues={selectedEngines}
              onValuesChange={(values) =>
                updateMultiSelectParams(pathname, replaceUrl, searchParams, "resourceSubtype", values)
              }
              deferValuesChange
              className="w-[180px]"
            />
            <Select value={signalFilter} onValueChange={(v) => updateSignalParam(v as DatabaseSignalFilter)}>
              <SelectTrigger
                aria-label={t("tables.databases.signalFilter")}
                className="h-9 w-[160px] border-border bg-background tabular-nums"
                size="default"
              >
                <span>
                  {signalFilter === "all" ? t("tables.databases.signalFilterAll")
                    : signalFilter === "needs_attention" ? `${t("tables.databases.signalFilterNeedsAttention")} (${signalCounts.needs_attention})`
                    : signalFilter === "healthy" ? `${t("tables.databases.signalFilterHealthy")} (${signalCounts.healthy})`
                    : `${t("tables.databases.signalFilterUnknown")} (${signalCounts.unknown})`}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("tables.databases.signalFilterAll")}</SelectItem>
                <SelectItem value="needs_attention" className="tabular-nums">{t("tables.databases.signalFilterNeedsAttention")} ({signalCounts.needs_attention})</SelectItem>
                <SelectItem value="healthy" className="tabular-nums">{t("tables.databases.signalFilterHealthy")} ({signalCounts.healthy})</SelectItem>
                <SelectItem value="unknown" className="tabular-nums">{t("tables.databases.signalFilterUnknown")} ({signalCounts.unknown})</SelectItem>
              </SelectContent>
            </Select>
            {pageInfo && signalFilter !== "all" ? (
              <span className="text-xs text-muted-foreground">
                {t("tables.databases.signalFilterPageScope")}
              </span>
            ) : null}
            <Select value={signalSort} onValueChange={(v) => updateSortParam(v as DatabaseSignalSort)}>
              <SelectTrigger
                aria-label={t("tables.databases.sortLabel")}
                className="h-9 w-[140px] border-border bg-background"
                size="default"
              >
                <span>{SORT_LABELS[signalSort]}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="abnormal_first">{t("tables.databases.sortAbnormalFirst")}</SelectItem>
                <SelectItem value="name">{t("tables.databases.sortName")}</SelectItem>
                <SelectItem value="updated">{t("tables.databases.sortUpdated")}</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
        pagination={<PaginationControls pageInfo={pageInfo ?? clusterPageInfo} />}
      >
        {isPending && (
          <div aria-hidden="true" className="ch-progress-indeterminate h-0.5 w-full" />
        )}
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className="bg-muted/20 hover:bg-muted/20"
              >
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={
                      header.id === "expander"
                        ? "w-8 px-1"
                        : header.id === "displayName"
                          ? "pl-1"
                          : undefined
                    }
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody
            className={cn(
              isPending && "opacity-65 transition-opacity duration-[var(--motion-micro)]",
            )}
          >
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="py-6">
                  <EmptyState
                    title={hasActiveFilters ? t("tables.databases.emptyFilterTitle") : t("tables.databases.emptyTitle")}
                    description={hasActiveFilters ? t("tables.databases.emptyFilterDescription") : t("tables.databases.emptyDescription")}
                  />
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => {
                const isCluster = row.original.resourceType === "database_cluster";
                return (
                  <TableRow
                    key={row.id}
                    role="row"
                    tabIndex={0}
                    data-state={selectedResource?.id === row.original.id ? "selected" : undefined}
                    aria-label={`View details for ${row.original.displayName}`}
                    className={cn(
                      "cursor-pointer border-l-2 transition-colors duration-[var(--motion-tactile)]",
                      isCluster
                        ? "border-l-primary/40 bg-muted/25 hover:bg-muted/50"
                        : "border-l-transparent",
                    )}
                    onClick={() => handleRowClick(row.original)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.defaultPrevented) {
                        handleRowClick(row.original);
                      }
                    }}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <TableCell
                        key={cell.id}
                        className={
                          cell.column.id === "expander"
                            ? "w-8 px-1 py-1"
                            : cell.column.id === "displayName"
                              ? "py-1 pl-1"
                              : "py-1"
                        }
                      >
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </DataTableShell>

      <ResourceDetailSheetLoader
        open={Boolean(selectedResource)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedResource(null);
          }
        }}
        resource={selectedResource}
      />
    </>
  );
}
