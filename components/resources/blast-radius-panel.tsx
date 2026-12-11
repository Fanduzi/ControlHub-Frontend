"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  GitBranch,
  Layers,
  Lock,
  RefreshCw,
  ShieldAlert,
  Users,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { localizeResourceType } from "@/lib/resource-summary";
import { ApiError } from "@/services/api-client";
import { getResourceBlastRadius } from "@/services/blast-radius";
import type {
  BlastRadiusEdge,
  BlastRadiusImpactKind,
  BlastRadiusNode,
} from "@/types/blast-radius";

const DEPTH_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

const IMPACT_FILTER_OPTIONS: readonly ("all" | Exclude<BlastRadiusImpactKind, "root">)[] = [
  "all",
  "hard",
  "failover",
  "degraded",
  "risk",
];

function impactKindBadgeClass(kind: BlastRadiusImpactKind): string {
  switch (kind) {
    case "hard":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "failover":
      return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
    case "degraded":
      return "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300";
    case "risk":
      return "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300";
    default:
      return "border-border bg-muted text-foreground";
  }
}

function tierBadgeVariant(
  tier: string | null | undefined,
): "destructive" | "secondary" | "outline" {
  if (tier === "production") return "destructive";
  if (tier === "staging") return "secondary";
  return "outline";
}

function formatDependencyAge(
  seconds: number,
  t: ReturnType<typeof useTranslations>,
): string {
  if (seconds < 60) {
    return t("blastRadius.age.seconds", { count: Math.max(0, Math.floor(seconds)) });
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return t("blastRadius.age.minutes", { count: minutes });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return t("blastRadius.age.hours", { count: hours });
  }
  const days = Math.floor(hours / 24);
  return t("blastRadius.age.days", { count: days });
}

function findNodeEdge(
  node: BlastRadiusNode,
  nodeHopMap: Map<number, number>,
  edges: BlastRadiusEdge[],
): BlastRadiusEdge | undefined {
  let fallback: BlastRadiusEdge | undefined;
  for (const edge of edges) {
    const otherId =
      edge.fromResourceId === node.id
        ? edge.toResourceId
        : edge.toResourceId === node.id
          ? edge.fromResourceId
          : null;
    if (otherId === null) continue;
    const otherHop = nodeHopMap.get(otherId);
    if (otherHop !== undefined && otherHop < node.hop) {
      return edge;
    }
    if (!fallback) fallback = edge;
  }
  return fallback;
}

export type BlastRadiusPanelProps = {
  resourceId: number;
  defaultDepth?: number;
  onNavigateResource?: () => void;
};

export function BlastRadiusPanel({
  resourceId,
  defaultDepth = 4,
  onNavigateResource,
}: BlastRadiusPanelProps) {
  const t = useTranslations();
  const tErrors = useTranslations("errors");
  const [depth, setDepth] = useState(defaultDepth);
  const [impactFilter, setImpactFilter] = useState<
    "all" | Exclude<BlastRadiusImpactKind, "root">
  >("all");
  const [hopFilter, setHopFilter] = useState<string>("all");

  const query = useQuery({
    queryKey: ["resource-blast-radius", resourceId, depth],
    queryFn: ({ signal }) => getResourceBlastRadius(resourceId, depth, { signal }),
    retry: false,
  });

  const data = query.data;

  const impactedNodes = useMemo(
    () => (data?.nodes ?? []).filter((node) => node.hop > 0),
    [data?.nodes],
  );

  const visibleImpactedCount = useMemo(
    () => impactedNodes.filter((node) => !node.restricted).length,
    [impactedNodes],
  );

  const availableHops = useMemo(() => {
    const hops = new Set<number>();
    for (const node of impactedNodes) hops.add(node.hop);
    return [...hops].sort((a, b) => a - b);
  }, [impactedNodes]);

  const nodeHopMap = useMemo(
    () => new Map((data?.nodes ?? []).map((n) => [n.id, n.hop])),
    [data?.nodes],
  );

  const filteredNodes = useMemo(() => {
    return impactedNodes
      .filter((node) => {
        if (impactFilter !== "all" && node.impactKind !== impactFilter) {
          return false;
        }
        if (hopFilter !== "all" && String(node.hop) !== hopFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.hop - b.hop || a.id - b.id);
  }, [impactedNodes, impactFilter, hopFilter]);

  function tierLabel(tier: string | null | undefined): string {
    if (!tier) return t("blastRadius.noneTier");
    const key = `pages.settings.environments.tiers.${tier}`;
    return t.has(key) ? t(key) : tier;
  }

  return (
    <div className="space-y-4" data-testid="blast-radius-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={`blast-radius-depth-${resourceId}`}
            className="text-xs font-medium text-muted-foreground"
          >
            {t("blastRadius.depthLabel")}
          </label>
          <select
            id={`blast-radius-depth-${resourceId}`}
            data-testid="blast-radius-depth-select"
            value={depth}
            onChange={(e) => {
              setDepth(Number(e.target.value));
              setHopFilter("all");
            }}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            {DEPTH_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {t("blastRadius.depthOption", { depth: opt })}
              </option>
            ))}
          </select>

          <select
            aria-label={t("blastRadius.impactFilterLabel")}
            data-testid="blast-radius-impact-filter"
            value={impactFilter}
            onChange={(e) =>
              setImpactFilter(
                e.target.value as "all" | Exclude<BlastRadiusImpactKind, "root">,
              )
            }
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            {IMPACT_FILTER_OPTIONS.map((kind) => (
              <option key={kind} value={kind}>
                {kind === "all"
                  ? t("blastRadius.allImpactKinds")
                  : t(`blastRadius.impactKinds.${kind}`)}
              </option>
            ))}
          </select>

          {availableHops.length > 1 ? (
            <select
              aria-label={t("blastRadius.hopFilterLabel")}
              data-testid="blast-radius-hop-filter"
              value={hopFilter}
              onChange={(e) => setHopFilter(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="all">{t("blastRadius.allHops")}</option>
              {availableHops.map((hop) => (
                <option key={hop} value={String(hop)}>
                  {t("blastRadius.hopLabel", { hop })}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          <RefreshCw
            className={`mr-1.5 size-3.5 ${query.isFetching ? "animate-spin" : ""}`}
            aria-hidden
          />
          {t("blastRadius.refresh")}
        </Button>
      </div>

      {query.isPending ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-4">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
          <Skeleton className="h-44 w-full" />
        </div>
      ) : query.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {query.error instanceof ApiError
            ? controlledErrorCopy(tErrors, query.error)
            : tErrors("unexpected")}
        </p>
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div
              data-testid="blast-radius-kpi-services"
              className="rounded-lg border border-border bg-background px-3.5 py-3"
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {t("blastRadius.metrics.impactedServices")}
              </p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {data.impactedServices.length}
              </p>
            </div>
            <div
              data-testid="blast-radius-kpi-teams"
              className="rounded-lg border border-border bg-background px-3.5 py-3"
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {t("blastRadius.metrics.impactedTeams")}
              </p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {data.impactedTeams.length}
              </p>
            </div>
            <div
              data-testid="blast-radius-kpi-tier"
              className="rounded-lg border border-border bg-background px-3.5 py-3"
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {t("blastRadius.metrics.highestTier")}
              </p>
              <div className="mt-2">
                <Badge variant={tierBadgeVariant(data.highestTier)}>
                  {tierLabel(data.highestTier)}
                </Badge>
              </div>
            </div>
            <div
              data-testid="blast-radius-kpi-nodes"
              className="rounded-lg border border-border bg-background px-3.5 py-3"
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {t("blastRadius.metrics.visibleNodes")}
              </p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {visibleImpactedCount}
              </p>
            </div>
          </div>

          {data.scopeTruncated || data.restrictedImpactedCount > 0 ? (
            <div
              role="status"
              data-testid="blast-radius-restricted-banner"
              className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-sm text-foreground"
            >
              <ShieldAlert
                className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden
              />
              <div>
                <p className="font-medium">
                  {t("blastRadius.restrictedBanner", {
                    count: data.restrictedImpactedCount,
                  })}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t("blastRadius.restrictedBannerHint")}
                </p>
              </div>
            </div>
          ) : null}

          {data.truncated ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3.5 py-2 text-xs text-muted-foreground"
            >
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
              <span>{t("blastRadius.graphTruncatedNotice")}</span>
            </div>
          ) : null}

          {data.impactedServices.length > 0 || data.impactedTeams.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-border bg-background px-3.5 py-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Layers className="size-3.5" aria-hidden />
                  {t("blastRadius.metrics.impactedServices")}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {data.impactedServices.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      {t("common.notSet")}
                    </span>
                  ) : (
                    data.impactedServices.map((svc) => (
                      <Link
                        key={svc.id}
                        href={`/resources/${svc.id}`}
                        onClick={onNavigateResource}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
                      >
                        <span>{svc.displayName || svc.name}</span>
                        <span
                          className={`rounded px-1 py-0.5 text-[10px] ${impactKindBadgeClass(svc.impactKind)}`}
                        >
                          {t(`blastRadius.impactKinds.${svc.impactKind}`)}
                        </span>
                      </Link>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-background px-3.5 py-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Users className="size-3.5" aria-hidden />
                  {t("blastRadius.metrics.impactedTeams")}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {data.impactedTeams.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      {t("common.notSet")}
                    </span>
                  ) : (
                    data.impactedTeams.map((team) => (
                      <Badge key={team.id} variant="secondary">
                        {team.name}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {filteredNodes.length === 0 ? (
            <EmptyState
              title={t("blastRadius.emptyTitle")}
              description={t("blastRadius.emptyDescription")}
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table data-testid="blast-radius-nodes-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("blastRadius.columns.hop")}</TableHead>
                    <TableHead>{t("blastRadius.columns.impact")}</TableHead>
                    <TableHead>{t("blastRadius.columns.resource")}</TableHead>
                    <TableHead>{t("blastRadius.columns.tier")}</TableHead>
                    <TableHead>{t("blastRadius.columns.provenance")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredNodes.map((node) => {
                    const edge = findNodeEdge(node, nodeHopMap, data.edges);
                    return (
                      <TableRow
                        key={node.id}
                        data-testid={`blast-radius-node-${node.id}`}
                      >
                        <TableCell className="font-mono text-xs">
                          {t("blastRadius.hopLabel", { hop: node.hop })}
                        </TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${impactKindBadgeClass(node.impactKind)}`}
                          >
                            {t(`blastRadius.impactKinds.${node.impactKind}`)}
                          </span>
                        </TableCell>
                        <TableCell>
                          {node.restricted ? (
                            <span
                              data-testid={`blast-radius-restricted-node-${node.id}`}
                              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                            >
                              <Lock className="size-3.5 shrink-0" aria-hidden />
                              <span>{t("topology.restrictedResource")}</span>
                              <span className="text-[11px]">
                                ({localizeResourceType(node.resourceType, t)})
                              </span>
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              <Link
                                href={`/resources/${node.id}`}
                                onClick={onNavigateResource}
                                className="font-medium text-foreground underline-offset-4 hover:underline"
                              >
                                {node.displayName || node.name || `#${node.id}`}
                              </Link>
                              <p className="text-xs text-muted-foreground">
                                {localizeResourceType(node.resourceType, t)}
                              </p>
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          {node.restricted ? (
                            <span className="text-xs text-muted-foreground">—</span>
                          ) : (
                            <Badge variant={tierBadgeVariant(node.environmentTier)}>
                              {tierLabel(node.environmentTier)}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {edge ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline" className="gap-1 text-[11px]">
                                <GitBranch className="size-3" aria-hidden />
                                {t(`blastRadius.provenance.${edge.provenance}`)}
                              </Badge>
                              <span>
                                {formatDependencyAge(edge.dependencyAgeSeconds, t)}
                              </span>
                            </div>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
