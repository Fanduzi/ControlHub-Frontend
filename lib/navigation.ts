import {
  Activity,
  ArrowRightLeft,
  BellRing,
  BookMarked,
  BookOpenCheck,
  CalendarClock,
  Clock,
  Database,
  Download,
  FileSearch,
  Gauge,
  GitPullRequestArrow,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Network,
  Radar,
  Rocket,
  ServerCog,
  Settings,
  ShieldCheck,
  Siren,
  SquareTerminal,
  type LucideIcon,
} from "lucide-react";

/**
 * Primary console workspaces separating Database Studio workflows from
 * SRE & Ops workflows inside the sidebar switcher.
 */
export type ConsoleWorkspaceId = "database" | "sre";

/**
 * Navigation group visibility scope: `"shared"` groups stay visible in both
 * workspaces; workspace-scoped groups render when their workspace is active.
 */
export type ConsoleNavigationScope = "shared" | ConsoleWorkspaceId;

/**
 * Typed domain groups for the console navigation shell (sidebar + command
 * palette). `pinned` and `governance` stay shared across both workspaces;
 * `workbench` and `dataGovernance` belong to `"database"`, while `inventory`,
 * `operations`, and collapsible `opsTools` belong to `"sre"`.
 */
export type ConsoleNavigationGroupId =
  | "pinned"
  | "workbench"
  | "dataGovernance"
  | "inventory"
  | "operations"
  | "opsTools"
  | "governance";

export type ConsoleSectionId =
  | "overview"
  | "query"
  | "databases"
  | "dataDictionary"
  | "schemaDiff"
  | "dataExports"
  | "queryApprovals"
  | "changes"
  | "incidents"
  | "investigations"
  | "oncall"
  | "resources"
  | "topology"
  | "schedules"
  | "expiryRadar"
  | "runbooks"
  | "status"
  | "sreDashboard"
  | "onboarding"
  | "audits"
  | "settings";

export type ConsoleQuickJumpSectionId =
  | "alertIntegrations"
  | "sqlAuditRules"
  | "machinePrincipals";

export type ConsoleSearchableSectionId =
  | ConsoleSectionId
  | ConsoleQuickJumpSectionId;

/**
 * Console navigation entry. `adminOnly` items are hidden for non-admin
 * operators — presentation mirrors the server-owned access matrix, which
 * remains the authorization authority.
 */
export type ConsoleNavigationItem = {
  id: ConsoleSectionId;
  group: ConsoleNavigationGroupId;
  href: string;
  icon: LucideIcon;
  supportsEnvironment: boolean;
  adminOnly?: true;
  keywords?: readonly string[];
};

export type ConsoleQuickJumpEntry = {
  id: ConsoleQuickJumpSectionId;
  href: string;
  icon: LucideIcon;
  adminOnly?: true;
  keywords?: readonly string[];
};

export type ConsoleSearchableNavigationItem = {
  id: ConsoleSearchableSectionId;
  href: string;
  icon: LucideIcon;
  adminOnly?: true;
  keywords?: readonly string[];
  kind: "primary" | "settingsShortcut";
};

export type ConsoleNavigationGroup = {
  id: ConsoleNavigationGroupId;
  workspace: ConsoleNavigationScope;
  labelKey: `navigation.groups.${ConsoleNavigationGroupId}`;
  collapsible: boolean;
  showLabel?: boolean;
  defaultCollapsed?: boolean;
  items: readonly ConsoleNavigationItem[];
};

export const consoleNavigationGroups: readonly ConsoleNavigationGroup[] = [
  {
    id: "pinned",
    workspace: "shared",
    labelKey: "navigation.groups.pinned",
    collapsible: false,
    showLabel: false,
    items: [
      {
        id: "overview",
        group: "pinned",
        href: "/overview",
        icon: LayoutDashboard,
        supportsEnvironment: true,
        keywords: ["overview", "home", "dashboard", "概览", "首页"],
      },
    ],
  },
  {
    id: "workbench",
    workspace: "database",
    labelKey: "navigation.groups.workbench",
    collapsible: false,
    showLabel: true,
    items: [
      {
        id: "query",
        group: "workbench",
        href: "/query",
        icon: SquareTerminal,
        supportsEnvironment: true,
        keywords: ["query", "sql", "workbench", "查询", "工作台"],
      },
      {
        id: "databases",
        group: "workbench",
        href: "/databases",
        icon: Database,
        supportsEnvironment: true,
        keywords: ["databases", "mysql", "postgres", "tidb", "redis", "数据库"],
      },
      {
        id: "dataDictionary",
        group: "workbench",
        href: "/databases/dictionary",
        icon: BookMarked,
        supportsEnvironment: false,
        keywords: ["dictionary", "schema", "er", "pii", "数据字典"],
      },
      {
        id: "schemaDiff",
        group: "workbench",
        href: "/databases/schema-diff",
        icon: ArrowRightLeft,
        supportsEnvironment: false,
        keywords: ["schema", "diff", "ddl", "结构比对"],
      },
    ],
  },
  {
    id: "dataGovernance",
    workspace: "database",
    labelKey: "navigation.groups.dataGovernance",
    collapsible: false,
    showLabel: true,
    items: [
      {
        id: "dataExports",
        group: "dataGovernance",
        href: "/query/exports",
        icon: Download,
        supportsEnvironment: false,
        keywords: ["export", "csv", "ndjson", "数据导出"],
      },
      {
        id: "queryApprovals",
        group: "dataGovernance",
        href: "/settings/query-approvals",
        icon: ShieldCheck,
        supportsEnvironment: false,
        adminOnly: true,
        keywords: ["approval", "jit", "grant", "查询审批"],
      },
    ],
  },
  {
    id: "inventory",
    workspace: "sre",
    labelKey: "navigation.groups.inventory",
    collapsible: false,
    showLabel: true,
    items: [
      {
        id: "resources",
        group: "inventory",
        href: "/resources",
        icon: ServerCog,
        supportsEnvironment: true,
        keywords: ["resources", "inventory", "cmdb", "hosts", "资源"],
      },
      {
        id: "topology",
        group: "inventory",
        href: "/topology",
        icon: Network,
        supportsEnvironment: true,
        keywords: ["topology", "graph", "blast", "拓扑"],
      },
    ],
  },
  {
    id: "operations",
    workspace: "sre",
    labelKey: "navigation.groups.operations",
    collapsible: false,
    showLabel: true,
    items: [
      {
        id: "changes",
        group: "operations",
        href: "/changes",
        icon: GitPullRequestArrow,
        supportsEnvironment: true,
        keywords: ["changes", "ddl", "dml", "rollout", "变更"],
      },
      {
        id: "incidents",
        group: "operations",
        href: "/incidents",
        icon: Siren,
        supportsEnvironment: true,
        keywords: ["incidents", "alert", "postmortem", "事故"],
      },
      {
        id: "investigations",
        group: "operations",
        href: "/investigations",
        icon: FileSearch,
        supportsEnvironment: false,
        keywords: ["investigations", "deployment", "排查"],
      },
      {
        id: "oncall",
        group: "operations",
        href: "/oncall",
        icon: CalendarClock,
        supportsEnvironment: false,
        keywords: ["oncall", "rotation", "escalation", "值班", "排班"],
      },
    ],
  },
  {
    id: "opsTools",
    workspace: "sre",
    labelKey: "navigation.groups.opsTools",
    collapsible: true,
    showLabel: true,
    defaultCollapsed: true,
    items: [
      {
        id: "schedules",
        group: "opsTools",
        href: "/schedules",
        icon: Clock,
        supportsEnvironment: false,
        keywords: ["schedules", "cron", "probe", "定时任务"],
      },
      {
        id: "expiryRadar",
        group: "opsTools",
        href: "/expiry-radar",
        icon: Radar,
        supportsEnvironment: false,
        keywords: ["expiry", "tls", "certificate", "radar", "到期雷达"],
      },
      {
        id: "runbooks",
        group: "opsTools",
        href: "/runbooks",
        icon: BookOpenCheck,
        supportsEnvironment: true,
        keywords: ["runbooks", "sop", "automation", "受控编排"],
      },
      {
        id: "status",
        group: "opsTools",
        href: "/status",
        icon: HeartPulse,
        supportsEnvironment: false,
        keywords: ["status", "slo", "service", "服务状态"],
      },
      {
        id: "sreDashboard",
        group: "opsTools",
        href: "/sre-dashboard",
        icon: Gauge,
        supportsEnvironment: false,
        keywords: ["sre", "mtta", "mttr", "运营大盘"],
      },
    ],
  },
  {
    id: "governance",
    workspace: "shared",
    labelKey: "navigation.groups.governance",
    collapsible: false,
    showLabel: true,
    items: [
      {
        id: "onboarding",
        group: "governance",
        href: "/settings/onboarding",
        icon: Rocket,
        supportsEnvironment: false,
        adminOnly: true,
        keywords: [
          "onboarding",
          "setup",
          "wizard",
          "k8s",
          "cloud",
          "prometheus",
          "sso",
          "企业接入",
          "接入向导",
        ],
      },
      {
        id: "audits",
        group: "governance",
        href: "/audits",
        icon: Activity,
        supportsEnvironment: true,
        adminOnly: true,
        keywords: ["audits", "logs", "trail", "审计"],
      },
      {
        id: "settings",
        group: "governance",
        href: "/settings",
        icon: Settings,
        supportsEnvironment: false,
        keywords: ["settings", "preferences", "config", "设置"],
      },
    ],
  },
] as const;

/**
 * Secondary `/settings/*` shortcuts removed from the primary left sidebar to
 * keep vertical density scannable on laptop screens, while remaining 1-click
 * jumpable inside the Cmd+K Command Palette and `/settings`.
 */
export const consoleQuickJumpEntries: readonly ConsoleQuickJumpEntry[] = [
  {
    id: "alertIntegrations",
    href: "/settings/alert-integrations",
    icon: BellRing,
    adminOnly: true,
    keywords: [
      "alert integrations",
      "alertmanager",
      "webhook",
      "告警集成",
      "告警接入",
    ],
  },
  {
    id: "sqlAuditRules",
    href: "/settings/sql-audit-rules",
    icon: ListChecks,
    keywords: ["sql audit rules", "sql rules", "lint", "SQL 审核规则", "审核规则"],
  },
  {
    id: "machinePrincipals",
    href: "/settings/machine-principals",
    icon: KeyRound,
    keywords: [
      "machine principals",
      "ai query tokens",
      "mcp",
      "token",
      "机器主体",
      "AI 查询令牌",
    ],
  },
] as const;

export const consoleNavigation: readonly ConsoleNavigationItem[] =
  consoleNavigationGroups.flatMap((group) => group.items);

const workspaceBySectionId = new Map<
  ConsoleSectionId,
  ConsoleWorkspaceId | null
>(
  consoleNavigationGroups.flatMap((group) =>
    group.items.map((item) => [
      item.id,
      group.workspace === "shared" ? null : group.workspace,
    ]),
  ),
);

export function getVisibleNavigationGroups(
  isAdmin: boolean | null,
  groups: readonly ConsoleNavigationGroup[] = consoleNavigationGroups,
): ConsoleNavigationGroup[] {
  const visible: ConsoleNavigationGroup[] = [];
  for (const group of groups) {
    const items = group.items.filter(
      (item) => isAdmin === true || !item.adminOnly,
    );
    if (items.length > 0) {
      visible.push({
        ...group,
        items,
      });
    }
  }
  return visible;
}

export function getVisibleNavigationGroupsForWorkspace(
  isAdmin: boolean | null,
  workspace: ConsoleWorkspaceId,
  groups: readonly ConsoleNavigationGroup[] = consoleNavigationGroups,
): ConsoleNavigationGroup[] {
  return getVisibleNavigationGroups(isAdmin, groups).filter(
    (group) => group.workspace === "shared" || group.workspace === workspace,
  );
}

export function getVisibleQuickJumpEntries(
  isAdmin: boolean | null,
  entries: readonly ConsoleQuickJumpEntry[] = consoleQuickJumpEntries,
): ConsoleQuickJumpEntry[] {
  return entries.filter((entry) => isAdmin === true || !entry.adminOnly);
}

export function getSearchableNavigationItems(
  isAdmin: boolean | null,
): ConsoleSearchableNavigationItem[] {
  const primary: ConsoleSearchableNavigationItem[] = getVisibleNavigationGroups(
    isAdmin,
  ).flatMap((group) =>
    group.items.map((item) => ({
      id: item.id,
      href: item.href,
      icon: item.icon,
      adminOnly: item.adminOnly,
      keywords: item.keywords,
      kind: "primary" as const,
    })),
  );

  const shortcuts: ConsoleSearchableNavigationItem[] =
    getVisibleQuickJumpEntries(isAdmin).map((entry) => ({
      id: entry.id,
      href: entry.href,
      icon: entry.icon,
      adminOnly: entry.adminOnly,
      keywords: entry.keywords,
      kind: "settingsShortcut" as const,
    }));

  return [...primary, ...shortcuts];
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

export function getConsoleSectionId(
  pathname: string,
): ConsoleSectionId | undefined {
  return getConsoleNavigationItem(pathname)?.id;
}

export function getConsoleNavigationGroupId(
  pathname: string,
): ConsoleNavigationGroupId | undefined {
  return getConsoleNavigationItem(pathname)?.group;
}

export function getWorkspaceForSection(
  sectionId: ConsoleSectionId,
): ConsoleWorkspaceId | null {
  return workspaceBySectionId.get(sectionId) ?? null;
}

export function getWorkspaceForPathname(
  pathname: string,
): ConsoleWorkspaceId | null {
  const item = getConsoleNavigationItem(pathname);
  if (!item) return null;
  return getWorkspaceForSection(item.id);
}

export function isConsoleNavigationItemActive(
  item: ConsoleNavigationItem,
  pathname: string,
): boolean {
  return getConsoleSectionId(pathname) === item.id;
}
