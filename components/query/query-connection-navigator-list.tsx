"use client";

import { useTranslations } from "use-intl";
import { Check, TriangleAlert } from "lucide-react";

import type { QueryTarget } from "@/types/query-target";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  deriveGovernanceReadinessFromTarget,
  formatHostPortLabel,
  readinessLabelKey,
  type TargetGroup,
} from "@/lib/query-target-display";
import { cn } from "@/lib/utils";

type ConnectionTargetGroupsProps = {
  activeTarget: QueryTarget | null;
  groups: TargetGroup[];
  onSelect: (resourceId: number) => void;
  suppressEmptyState?: boolean;
  /** True when the workbench is scoped to one environment (not "all"). */
  environmentScoped?: boolean;
  onShowAllEnvironments?: () => void;
};

export function ConnectionTargetGroups({
  activeTarget,
  groups,
  onSelect,
  suppressEmptyState = false,
  environmentScoped = false,
  onShowAllEnvironments,
}: ConnectionTargetGroupsProps) {
  const t = useTranslations("queryWorkbench");

  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <div key={group.environment} role="group" aria-label={group.environment}>
          <h3 className="px-1 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {group.environment}
          </h3>
          {group.clusters.map((cluster) => (
            <div key={cluster.clusterName ?? "__none__"}>
              {cluster.clusterName && (
                <h4 className="px-1 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {cluster.clusterName}
                </h4>
              )}
              <ul className="flex flex-col gap-0.5">
                {cluster.targets.map((target) => (
                  <ConnectionTargetItem
                    key={target.resourceId}
                    activeTarget={activeTarget}
                    target={target}
                    onSelect={onSelect}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
      {groups.length === 0 && !suppressEmptyState && (
        <div className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
          <p>{t("connectionNavigator.noMatches")}</p>
          {environmentScoped && onShowAllEnvironments ? (
            <div className="mt-2 space-y-1.5">
              <p className="text-xs">{t("connectionNavigator.environmentEmpty")}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onShowAllEnvironments}
              >
                {t("connectionNavigator.showAllEnvironments")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ConnectionTargetItem({
  activeTarget,
  target,
  onSelect,
}: {
  activeTarget: QueryTarget | null;
  target: QueryTarget;
  onSelect: (resourceId: number) => void;
}) {
  const t = useTranslations("queryWorkbench");
  const isActive = activeTarget?.resourceId === target.resourceId;
  const effectiveReadiness = deriveGovernanceReadinessFromTarget(target).readiness;
  const isReady = effectiveReadiness === "ready";

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(target.resourceId)}
        aria-current={isActive ? "true" : undefined}
        aria-label={target.displayName}
        className={cn(
          "flex w-full flex-col items-start gap-0.5 rounded-md border border-transparent px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground",
          isActive && "border-primary bg-primary/10",
          isReady && "border-l-2 border-l-green-500 pl-[calc(0.5rem-2px)]",
        )}
      >
        <div className="flex w-full items-center gap-2">
          <span className="flex-1 truncate font-medium text-foreground">
            {target.displayName}
          </span>
          {isActive && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
          {isReady && (
            <Badge
              variant="secondary"
              className="h-4 border-green-600/35 px-1 py-0 text-[10px] text-green-800 dark:text-green-300"
            >
              {t("connectionNavigator.ready")}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>{target.connectionContext.engine}</span>
          <span className="text-border">·</span>
          <span>{target.connectionContext.environment}</span>
          <HostPortSnippet target={target} />
          {!isReady && (
            <>
              <span className="text-border">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300">
                <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                {t(readinessLabelKey(effectiveReadiness))}
              </span>
            </>
          )}
        </div>
      </button>
    </li>
  );
}

function HostPortSnippet({ target }: { target: QueryTarget }) {
  const t = useTranslations("queryWorkbench");
  const label = formatHostPortLabel(
    target.connectionContext.host,
    target.connectionContext.port,
    t("connection.incomplete"),
  );

  if (label === t("connection.incomplete")) return null;

  return (
    <>
      <span className="text-border">·</span>
      <span className="font-mono">{label}</span>
    </>
  );
}
