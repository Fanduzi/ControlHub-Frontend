"use client";

import type { ReactNode, RefObject } from "react";
import { useTranslations } from "use-intl";
import { Check, Database, ListTree, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QueryWorkbenchNavigator } from "@/components/query/query-workbench-navigator";
import {
  deriveGovernanceReadinessFromTarget,
  readinessLabelKey,
  type WorkbenchFilters,
} from "@/lib/query-target-display";
import { cn } from "@/lib/utils";
import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";

export type QueryContextBarProps = {
  target: QueryTarget | null;
  activeDatabase: string | null;
  navigatorTargets: QueryTarget[];
  activeTargetId: number | null;
  filters: WorkbenchFilters;
  engines: string[];
  pageInfo: PageInfo;
  onSelect: (resourceId: number) => void;
  onFilterChange: (patch: Partial<WorkbenchFilters>) => void;
  onLoadMore: () => void;
  loadingMore: boolean;
  onLoadAllEngines: () => void;
  loadingEngines: boolean;
  targetLoadError: string | null;
  searchError: boolean;
  onRetrySearch: () => void;
  objectsOpen: boolean;
  compactObjectsLayout: boolean;
  onObjectsToggle: () => void;
  onMobileObjectsOpenChange: (open: boolean) => void;
  desktopObjectsTriggerRef: RefObject<HTMLButtonElement | null>;
  mobileObjectsTriggerRef: RefObject<HTMLButtonElement | null>;
  environmentScoped: boolean;
  onShowAllEnvironments: () => void;
  activeQueries?: ReactNode;
  catalogSearch?: ReactNode;
  navigatorOpenRequest: number;
};

export function QueryContextBar({
  target,
  activeDatabase,
  navigatorTargets,
  activeTargetId,
  filters,
  engines,
  pageInfo,
  onSelect,
  onFilterChange,
  onLoadMore,
  loadingMore,
  onLoadAllEngines,
  loadingEngines,
  targetLoadError,
  searchError,
  onRetrySearch,
  objectsOpen,
  compactObjectsLayout,
  onObjectsToggle,
  onMobileObjectsOpenChange,
  desktopObjectsTriggerRef,
  mobileObjectsTriggerRef,
  environmentScoped,
  onShowAllEnvironments,
  navigatorOpenRequest,
  activeQueries,
  catalogSearch,
}: QueryContextBarProps) {
  const t = useTranslations("queryWorkbench");
  const navigator = (
    <QueryWorkbenchNavigator
      targets={navigatorTargets}
      activeTargetId={activeTargetId}
      filters={filters}
      engines={engines}
      pageInfo={pageInfo}
      onSelect={onSelect}
      onFilterChange={onFilterChange}
      onLoadMore={onLoadMore}
      loadingMore={loadingMore}
      onLoadAllEngines={onLoadAllEngines}
      loadingEngines={loadingEngines}
      targetLoadError={targetLoadError}
      searchError={searchError}
      onRetrySearch={onRetrySearch}
      environmentScoped={environmentScoped}
      onShowAllEnvironments={onShowAllEnvironments}
      openRequest={navigatorOpenRequest}
    />
  );

  if (!target) {
    return (
      <div className="flex min-h-12 min-w-0 max-w-full shrink-0 flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-3 py-1">
        <span className="min-w-0 flex-1" />
        {activeQueries}
        {catalogSearch}
        {navigator}
      </div>
    );
  }

  const isProduction = target.connectionContext.environment === "production";
  const derivedReadiness = deriveGovernanceReadinessFromTarget(target, activeDatabase);
  const isReady = derivedReadiness.readiness === "ready";
  const truncatedName =
    target.displayName.length > 32 ? `${target.displayName.slice(0, 30)}…` : target.displayName;

  return (
    <div className="flex min-h-12 min-w-0 max-w-full shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-muted/30 px-3 py-1">
      <div className="flex min-w-0 flex-1 basis-44 flex-wrap items-center gap-2 sm:basis-56">
        <span
          className="max-w-[200px] truncate text-sm font-medium text-foreground"
          title={target.displayName}
        >
          {truncatedName}
        </span>

        {activeDatabase && (
          <Badge variant="secondary" className="gap-1 text-xs">
            <Database className="size-3" aria-hidden />
            <span className="max-w-[120px] truncate">{activeDatabase}</span>
          </Badge>
        )}

        <Badge
          variant="secondary"
          className={cn(
            "text-xs",
            isProduction && "border-amber-600/35 text-amber-800 dark:text-amber-300",
          )}
        >
          {target.connectionContext.environment}
        </Badge>

        <Badge
          variant="secondary"
          className={cn(
            "text-xs",
            isReady
              ? "border-green-600/35 text-green-800 dark:text-green-300"
              : "border-amber-600/35 text-amber-800 dark:text-amber-300",
          )}
        >
          {isReady ? (
            <Check className="size-3" aria-hidden />
          ) : (
            <TriangleAlert className="size-3" aria-hidden />
          )}
          {t(readinessLabelKey(derivedReadiness.readiness))}
        </Badge>
      </div>

      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        {!compactObjectsLayout && (
          <Button
            ref={desktopObjectsTriggerRef}
            type="button"
            variant={objectsOpen ? "secondary" : "ghost"}
            size="sm"
            className="hidden h-7 gap-1.5 text-xs lg:inline-flex"
            onClick={onObjectsToggle}
            aria-pressed={objectsOpen}
          >
            <ListTree className="size-3.5" aria-hidden />
            {t("schema.objectsLabel")}
          </Button>
        )}

        <Button
          ref={mobileObjectsTriggerRef}
          type="button"
          variant="ghost"
          size="sm"
          className={cn("h-7 gap-1.5 text-xs", !compactObjectsLayout && "lg:hidden")}
          onClick={() => onMobileObjectsOpenChange(true)}
          aria-label={t("schema.openObjects")}
        >
          <ListTree className="size-3.5" aria-hidden />
          {t("schema.objectsLabel")}
        </Button>

        {activeQueries}
        {catalogSearch}
        {navigator}
      </div>
    </div>
  );
}
