"use client";

import Link from "@/lib/link";
import { useSearchParams } from "@/lib/router";
import { useTranslations } from "use-intl";
import { PanelLeftClose, PanelLeft } from "lucide-react";

import { useEnvironment } from "@/components/providers/environment-provider";
import { useOptionalPendingApprovals } from "@/components/providers/pending-approvals-provider";
import { useAdminRole } from "@/lib/auth-role";
import {
  getConsoleSectionId,
  getVisibleNavigationGroups,
} from "@/lib/navigation";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";

type SidebarProps = {
  pathname: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
};

export function Sidebar({ pathname, collapsed = false, onToggleCollapse, onNavigate }: SidebarProps) {
  const t = useTranslations();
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
    environments.find((environment) => environment.id === currentEnvironmentId)?.slug;

  const visibleGroups = getVisibleNavigationGroups(isAdmin);
  const activeSectionId = getConsoleSectionId(pathname);

  return (
    <aside
      data-collapsed={collapsed ? "true" : "false"}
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

      <nav className={cn("flex-1 overflow-y-auto px-2.5 py-2.5", collapsed && "px-1")}>
        <div className={cn("flex flex-col", collapsed ? "gap-2" : "gap-2.5")}>
          {visibleGroups.map((group, groupIndex) => (
            <div key={group.id} data-nav-group={group.id}>
              {!collapsed ? (
                <p className="mb-1 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
                  {t(group.labelKey)}
                </p>
              ) : groupIndex > 0 ? (
                <div
                  aria-hidden="true"
                  className="mx-2 mb-2 border-t border-sidebar-border/70"
                />
              ) : null}
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const active = activeSectionId === item.id;
                  const Icon = item.icon;
                  const title =
                    item.id === "machinePrincipals" && isAdmin === false
                      ? t("navigation.machinePrincipals.personalTitle")
                      : t(`navigation.${item.id}.title`);
                  const description =
                    item.id === "machinePrincipals" && isAdmin === false
                      ? t("navigation.machinePrincipals.personalDescription")
                      : t(`navigation.${item.id}.description`);
                  const badgeCount =
                    item.id === "changes"
                      ? (pendingApprovals?.pendingChanges ?? 0)
                      : item.id === "dataExports"
                        ? (pendingApprovals?.pendingDataExports ?? 0) +
                          (!pendingApprovals?.isAdmin
                            ? (pendingApprovals?.readyDataExports ?? 0)
                            : 0)
                        : item.id === "queryApprovals"
                          ? (pendingApprovals?.pendingQueryAccess ?? 0)
                          : 0;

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
            </div>
          ))}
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
