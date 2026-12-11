import {
  Activity,
  Database,
  FileSearch,
  LayoutDashboard,
  Network,
  Settings,
  ServerCog,
  SquareTerminal,
  KeyRound,
  type LucideIcon,
} from "lucide-react";

/**
 * Typed domain groups for the console navigation shell (sidebar + command
 * palette). Future company-ops surfaces (e.g. `/incidents`, `/oncall`,
 * `/settings/alert-integrations`) register directly into `consoleNavigationGroups`
 * without touching shell plumbing.
 */
export type ConsoleNavigationGroupId =
  | "operations"
  | "inventory"
  | "workbench"
  | "governance";

export type ConsoleSectionId =
  | "overview"
  | "resources"
  | "databases"
  | "topology"
  | "query"
  | "investigations"
  | "audits"
  | "machinePrincipals"
  | "settings";

/**
 * Console navigation entry. `adminOnly` items (audits) are hidden for
 * non-admin operators — presentation mirrors the server-owned access
 * matrix, which remains the authorization authority.
 */
export type ConsoleNavigationItem = {
  id: ConsoleSectionId;
  group: ConsoleNavigationGroupId;
  href: string;
  icon: LucideIcon;
  supportsEnvironment: boolean;
  adminOnly?: true;
};

export type ConsoleNavigationGroup = {
  id: ConsoleNavigationGroupId;
  labelKey: `navigation.groups.${ConsoleNavigationGroupId}`;
  items: readonly ConsoleNavigationItem[];
};

export const consoleNavigationGroups: readonly ConsoleNavigationGroup[] = [
  {
    id: "operations",
    labelKey: "navigation.groups.operations",
    items: [
      {
        id: "overview",
        group: "operations",
        href: "/overview",
        icon: LayoutDashboard,
        supportsEnvironment: true,
      },
    ],
  },
  {
    id: "inventory",
    labelKey: "navigation.groups.inventory",
    items: [
      {
        id: "resources",
        group: "inventory",
        href: "/resources",
        icon: ServerCog,
        supportsEnvironment: true,
      },
      {
        id: "databases",
        group: "inventory",
        href: "/databases",
        icon: Database,
        supportsEnvironment: true,
      },
      {
        id: "topology",
        group: "inventory",
        href: "/topology",
        icon: Network,
        supportsEnvironment: true,
      },
    ],
  },
  {
    id: "workbench",
    labelKey: "navigation.groups.workbench",
    items: [
      {
        id: "query",
        group: "workbench",
        href: "/query",
        icon: SquareTerminal,
        supportsEnvironment: true,
      },
      {
        id: "investigations",
        group: "workbench",
        href: "/investigations",
        icon: FileSearch,
        supportsEnvironment: false,
      },
    ],
  },
  {
    id: "governance",
    labelKey: "navigation.groups.governance",
    items: [
      {
        id: "audits",
        group: "governance",
        href: "/audits",
        icon: Activity,
        supportsEnvironment: true,
        adminOnly: true,
      },
      {
        id: "machinePrincipals",
        group: "governance",
        href: "/settings/machine-principals",
        icon: KeyRound,
        supportsEnvironment: false,
      },
      {
        id: "settings",
        group: "governance",
        href: "/settings",
        icon: Settings,
        supportsEnvironment: false,
      },
    ],
  },
] as const;

export const consoleNavigation: readonly ConsoleNavigationItem[] =
  consoleNavigationGroups.flatMap((group) => group.items);

export function getVisibleNavigationGroups(
  isAdmin: boolean | null,
  groups: readonly ConsoleNavigationGroup[] = consoleNavigationGroups,
): ConsoleNavigationGroup[] {
  const visible: ConsoleNavigationGroup[] = [];
  for (const group of groups) {
    const items = group.items.filter((item) => isAdmin === true || !item.adminOnly);
    if (items.length > 0) {
      visible.push({
        id: group.id,
        labelKey: group.labelKey,
        items,
      });
    }
  }
  return visible;
}

function matchesNavigationHref(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function getConsoleNavigationItem(
  pathname: string,
  items: readonly ConsoleNavigationItem[] = consoleNavigation,
): ConsoleNavigationItem | undefined {
  let matched: ConsoleNavigationItem | undefined;
  for (const entry of items) {
    if (!matchesNavigationHref(pathname, entry.href)) continue;
    if (!matched || entry.href.length > matched.href.length) {
      matched = entry;
    }
  }
  return matched;
}

export function getConsoleSectionId(pathname: string): ConsoleSectionId | undefined {
  return getConsoleNavigationItem(pathname)?.id;
}

export function isConsoleNavigationItemActive(
  item: ConsoleNavigationItem,
  pathname: string,
): boolean {
  return getConsoleSectionId(pathname) === item.id;
}
