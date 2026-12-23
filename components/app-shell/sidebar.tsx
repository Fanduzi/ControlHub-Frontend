"use client";

import { useId } from "react";
import Link from "@/lib/link";
import { useSearchParams } from "@/lib/router";
import { useTranslations } from "use-intl";
import {
  ChevronDown,
  Database,
  PanelLeft,
  PanelLeftClose,
  ServerCog,
} from "lucide-react";

import { useSidebarGroupsState } from "@/components/app-shell/use-sidebar-groups-state";
import { useWorkspaceState } from "@/components/app-shell/use-workspace-state";
import { useEnvironment } from "@/components/providers/environment-provider";
import { useOptionalPendingApprovals } from "@/components/providers/pending-approvals-provider";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAdminRole } from "@/lib/auth-role";
import {
  getConsoleNavigationItem,
  getVisibleNavigationGroups,
  getVisibleNavigationGroupsForWorkspace,
  type ConsoleNavigationGroup,
  type ConsoleSectionId,
  type ConsoleWorkspaceId,
} from "@/lib/navigation";
import { cn } from "@/lib/utils";

type SidebarProps = {
  pathname: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
};

const WORKSPACE_TABS: readonly {
  id: ConsoleWorkspaceId;
  labelKey: `shell.workspaces.${ConsoleWorkspaceId}`;
  icon: typeof Database;
}[] = [
  {
    id: "database",
    labelKey: "shell.workspaces.database",
    icon: Database,
  },
  {
    id: "sre",
    labelKey: "shell.workspaces.sre",
    icon: ServerCog,
  },
] as const;

export function Sidebar({
  pathname,
  collapsed = false,
  onToggleCollapse,
  onNavigate,
}: SidebarProps) {
  const t = useTranslations();
  const sidebarId = useId();
  const searchParams = useSearchParams();
  const isAdmin = useAdminRole();
  const pendingApprovals = useOptionalPendingApprovals();
  const { environments, currentEnvironmentId } = useEnvironment();
  const urlEnvironmentSlug = searchParams.get("environment");
  const validatedEnvironmentSlug = environments.find(
    (environment) => environment.slug === urlEnvironmentSlug,
  )?.slug;
  const environmentSlug =
    validatedEnvironmentSlug ??
    environments.find((environment) => environment.id === currentEnvironmentId)
      ?.slug;

  const { workspace: activeWorkspace, setWorkspace } =
    useWorkspaceState(pathname);

  const allVisibleGroups = getVisibleNavigationGroups(isAdmin);
  const visibleGroups = getVisibleNavigationGroupsForWorkspace(
    isAdmin,
    activeWorkspace,
  );
  const pinnedGroups = visibleGroups.filter((group) => group.id === "pinned");
  const workspaceGroups = visibleGroups.filter(
    (group) => group.workspace === activeWorkspace,
  );
  const bottomSharedGroups = visibleGroups.filter(
    (group) => group.workspace === "shared" && group.id !== "pinned",
  );

  const activeItem = getConsoleNavigationItem(pathname);
  const activeSectionId = activeItem?.id;
  const activeGroupId = activeItem?.group;
  const { isGroupExpanded, toggleGroup } = useSidebarGroupsState(
    isAdmin,
    activeGroupId,
  );

  function getItemBadgeCount(sectionId: ConsoleSectionId): number {
    if (sectionId === "changes") {
      return pendingApprovals?.pendingChanges ?? 0;
    }
    if (sectionId === "dataExports") {
      return (
        (pendingApprovals?.pendingDataExports ?? 0) +
        (!pendingApprovals?.isAdmin
          ? (pendingApprovals?.readyDataExports ?? 0)
          : 0)
      );
    }
    if (sectionId === "queryApprovals") {
      return pendingApprovals?.pendingQueryAccess ?? 0;
    }
    return 0;
  }

  function getWorkspaceBadgeCount(workspaceId: ConsoleWorkspaceId): number {
    return allVisibleGroups
      .filter((group) => group.workspace === workspaceId)
      .reduce(
        (sum, group) =>
          sum +
          group.items.reduce(
            (itemSum, item) => itemSum + getItemBadgeCount(item.id),
            0,
          ),
        0,
      );
  }

  const workspaceBadgeCounts: Record<ConsoleWorkspaceId, number> = {
    database: getWorkspaceBadgeCount("database"),
    sre: getWorkspaceBadgeCount("sre"),
  };

  function renderNavigationGroup(
    group: ConsoleNavigationGroup,
    options?: { showCollapsedDivider?: boolean; showTopDivider?: boolean },
  ) {
    const isForcedExpanded = group.collapsible && activeGroupId === group.id;
    const isExpanded = collapsed || isGroupExpanded(group);
    const panelId = `${sidebarId}-sidebar-nav-group-${group.id}`;
    const groupBadgeCount = group.items.reduce(
      (sum, item) => sum + getItemBadgeCount(item.id),
      0,
    );
    const showLabel = group.showLabel !== false;

    return (
      <div
        key={group.id}
        data-nav-group={group.id}
        data-nav-group-expanded={isExpanded ? "true" : "false"}
        className={cn(
          !collapsed &&
            options?.showTopDivider &&
            "mt-1 border-t border-sidebar-border/70 pt-2.5",
        )}
      >
        {!collapsed ? (
          showLabel ? (
            group.collapsible ? (
              <button
                type="button"
                disabled={isForcedExpanded}
                aria-expanded={isExpanded}
                aria-controls={panelId}
                data-nav-group-toggle={group.id}
                onClick={() => toggleGroup(group)}
                className={cn(
                  "mb-1 flex w-full items-center gap-1.5 rounded-md px-2.5 py-1 text-left font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  isForcedExpanded
                    ? "cursor-default"
                    : "hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                )}
              >
                <span className="min-w-0 flex-1 truncate">
                  {t(group.labelKey)}
                </span>
                {!isExpanded && groupBadgeCount > 0 ? (
                  <span
                    data-testid={`sidebar-group-badge-${group.id}`}
                    className="inline-flex min-w-4 shrink-0 items-center justify-center rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums leading-none text-amber-700 dark:text-amber-300"
                  >
                    {groupBadgeCount > 99 ? "99+" : groupBadgeCount}
                  </span>
                ) : null}
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-3 shrink-0 text-muted-foreground/75 transition-transform duration-[var(--motion-micro)] motion-reduce:transition-none",
                    !isExpanded && "-rotate-90",
                    isForcedExpanded && "opacity-40",
                  )}
                />
              </button>
            ) : (
              <p className="mb-1 truncate px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
                {t(group.labelKey)}
              </p>
            )
          ) : null
        ) : options?.showCollapsedDivider ? (
          <div
            aria-hidden="true"
            className="mx-2 mb-2 border-t border-sidebar-border/70"
          />
        ) : null}

        <div id={panelId} hidden={!isExpanded}>
          {isExpanded ? (
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = activeSectionId === item.id;
                const Icon = item.icon;
                const title =
                  item.id === "queryApprovals" && isAdmin !== true
                    ? t("navigation.queryApprovals.nonAdminTitle")
                    : t(`navigation.${item.id}.title`);
                const description = t(`navigation.${item.id}.description`);
                const badgeCount = getItemBadgeCount(item.id);

                const href = item.supportsEnvironment
                  ? (() => {
                      if (environmentSlug) {
                        const params = new URLSearchParams({
                          environment: environmentSlug,
                        });

                        return `${item.href}?${params.toString()}`;
                      }

                      return item.href;
                    })()
                  : item.href;

                const linkContent = (
                  <Link
                    href={href}
                    aria-label={title}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? undefined : description}
                    onClick={onNavigate}
                    className={cn(
                      "ch-interactive relative flex rounded-md border",
                      collapsed
                        ? "items-center justify-center p-2"
                        : "items-center gap-2.5 px-2.5 py-1.5",
                      active
                        ? "border-sidebar-primary/20 bg-sidebar-primary/10 text-sidebar-foreground"
                        : "border-transparent text-muted-foreground hover:border-sidebar-border hover:bg-sidebar-accent hover:text-sidebar-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0 text-primary" />
                    {!collapsed && (
                      <span className="min-w-0 flex-1 truncate text-sm font-medium leading-5">
                        {title}
                      </span>
                    )}
                    {badgeCount > 0 ? (
                      collapsed ? (
                        <span
                          data-testid={`sidebar-badge-${item.id}`}
                          className="absolute top-1 right-1 size-1.5 rounded-full bg-amber-500"
                          aria-hidden="true"
                        />
                      ) : (
                        <span
                          data-testid={`sidebar-badge-${item.id}`}
                          className="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-amber-700 dark:text-amber-300"
                        >
                          {badgeCount > 99 ? "99+" : badgeCount}
                        </span>
                      )
                    ) : null}
                  </Link>
                );

                return (
                  <li key={item.href}>
                    <Tooltip disabled={!collapsed}>
                      <TooltipTrigger render={linkContent} />
                      <TooltipContent side="right" className="font-medium">
                        {title}
                        <span className="ml-2 text-xs font-normal text-background/80">
                          {description}
                        </span>
                      </TooltipContent>
                    </Tooltip>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <aside
      data-collapsed={collapsed ? "true" : "false"}
      data-workspace={activeWorkspace}
      className="flex h-full w-full min-w-0 flex-col overflow-x-clip border-r border-border bg-sidebar"
    >
      <div
        className={cn(
          "border-b border-sidebar-border px-3 py-3",
          collapsed && "px-2 text-center",
        )}
      >
        <p className="whitespace-nowrap font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
          {collapsed ? "CH" : t("common.brand")}
        </p>
        {!collapsed && (
          <div className="overflow-hidden">
            <h2
              title={t("shell.description")}
              className="mt-1 truncate text-sm font-semibold text-sidebar-foreground"
            >
              {t("shell.title")}
            </h2>
          </div>
        )}
      </div>

      <nav
        className={cn(
          "flex-1 overflow-y-auto px-2.5 py-2.5",
          collapsed && "px-1",
        )}
      >
        <div className={cn("flex flex-col", collapsed ? "gap-2" : "gap-2.5")}>
          {pinnedGroups.map((group) =>
            renderNavigationGroup(group, { showCollapsedDivider: false }),
          )}

          {collapsed ? (
            <div className="flex flex-col gap-2">
              <div
                aria-hidden="true"
                className="mx-2 border-t border-sidebar-border/70"
              />
              <div
                role="group"
                aria-label={t("shell.workspaceSwitcher")}
                data-testid="sidebar-workspace-switcher"
                className="flex flex-col gap-1 rounded-lg border border-sidebar-border/80 bg-sidebar-accent/55 p-0.5"
              >
                {WORKSPACE_TABS.map((tab) => {
                  const isActive = activeWorkspace === tab.id;
                  const TabIcon = tab.icon;
                  const label = t(tab.labelKey);
                  const badgeCount = workspaceBadgeCounts[tab.id];
                  const showBadge = !isActive && badgeCount > 0;

                  return (
                    <Tooltip key={tab.id}>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            data-workspace-tab={tab.id}
                            aria-pressed={isActive}
                            aria-label={label}
                            onClick={() => setWorkspace(tab.id)}
                            className={cn(
                              "ch-interactive relative flex w-full items-center justify-center rounded-md border p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                              isActive
                                ? "border-sidebar-primary/25 bg-sidebar text-sidebar-foreground shadow-xs"
                                : "border-transparent text-muted-foreground hover:border-sidebar-border hover:bg-sidebar/70 hover:text-sidebar-foreground",
                            )}
                          />
                        }
                      >
                        <TabIcon
                          aria-hidden="true"
                          className={cn(
                            "size-4 shrink-0",
                            isActive ? "text-primary" : "text-muted-foreground",
                          )}
                        />
                        {showBadge ? (
                          <span
                            data-testid={`workspace-badge-${tab.id}`}
                            className="absolute top-1 right-1 size-1.5 rounded-full bg-amber-500"
                            aria-hidden="true"
                          />
                        ) : null}
                      </TooltipTrigger>
                      <TooltipContent side="right" className="font-medium">
                        {label}
                        {showBadge ? (
                          <span className="ml-1.5 font-mono text-[11px] tabular-nums text-amber-300">
                            ({badgeCount > 99 ? "99+" : badgeCount})
                          </span>
                        ) : null}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          ) : (
            <div
              role="group"
              aria-label={t("shell.workspaceSwitcher")}
              data-testid="sidebar-workspace-switcher"
              className="flex items-stretch gap-0.5 rounded-lg border border-sidebar-border/80 bg-sidebar-accent/55 p-0.5"
            >
              {WORKSPACE_TABS.map((tab) => {
                const isActive = activeWorkspace === tab.id;
                const TabIcon = tab.icon;
                const label = t(tab.labelKey);
                const badgeCount = workspaceBadgeCounts[tab.id];
                const showBadge = !isActive && badgeCount > 0;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-workspace-tab={tab.id}
                    aria-pressed={isActive}
                    title={label}
                    onClick={() => setWorkspace(tab.id)}
                    className={cn(
                      "ch-interactive flex min-w-0 flex-auto items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                      isActive
                        ? "bg-sidebar text-sidebar-foreground shadow-xs ring-1 ring-sidebar-border/80"
                        : "text-muted-foreground hover:bg-sidebar/60 hover:text-sidebar-foreground",
                    )}
                  >
                    {!showBadge ? (
                      <TabIcon
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 shrink-0",
                          isActive ? "text-primary" : "text-muted-foreground",
                        )}
                      />
                    ) : null}
                    <span className="truncate">{label}</span>
                    {showBadge ? (
                      <span
                        data-testid={`workspace-badge-${tab.id}`}
                        className="inline-flex min-w-4 shrink-0 items-center justify-center rounded-full bg-amber-500/15 px-1 py-0.5 font-mono text-[10px] font-semibold tabular-nums leading-none text-amber-700 dark:text-amber-300"
                      >
                        {badgeCount > 99 ? "99+" : badgeCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          {workspaceGroups.map((group) =>
            renderNavigationGroup(group, { showCollapsedDivider: true }),
          )}

          {bottomSharedGroups.map((group, index) =>
            renderNavigationGroup(group, {
              showCollapsedDivider: true,
              showTopDivider: index === 0,
            }),
          )}
        </div>
      </nav>

      <div
        data-sidebar-collapse-control="sticky"
        className={cn(
          "sticky bottom-0 mt-auto border-t border-sidebar-border bg-[var(--sidebar)] px-3 py-2",
          collapsed && "px-2",
        )}
      >
        {onToggleCollapse && (
          <Tooltip disabled={!collapsed}>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onToggleCollapse}
                  aria-label={
                    collapsed
                      ? t("shell.expandSidebar")
                      : t("shell.collapseSidebar")
                  }
                  className={cn(
                    "w-full",
                    collapsed ? "justify-center" : "justify-start",
                  )}
                />
              }
            >
              {collapsed ? (
                <PanelLeft className="size-4 shrink-0" />
              ) : (
                <PanelLeftClose className="size-4 shrink-0" />
              )}
              {!collapsed && (
                <span className="ml-2 truncate text-xs text-muted-foreground">
                  {t("shell.collapseSidebar")}
                </span>
              )}
            </TooltipTrigger>
            <TooltipContent side="right" className="font-medium">
              {t("shell.expandSidebar")}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </aside>
  );
}
