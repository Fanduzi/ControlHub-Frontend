import { describe, expect, it } from "vitest";

import {
  consoleNavigation,
  consoleNavigationGroups,
  consoleQuickJumpEntries,
  getConsoleNavigationGroupId,
  getConsoleNavigationItem,
  getConsoleSectionId,
  getSearchableNavigationItems,
  getVisibleNavigationGroups,
  getVisibleNavigationGroupsForWorkspace,
  getVisibleQuickJumpEntries,
  getWorkspaceForPathname,
  getWorkspaceForSection,
  isConsoleNavigationItemActive,
  type ConsoleNavigationGroup,
} from "@/lib/navigation";

describe("console navigation", () => {
  it("organizes primary sidebar into 7 dual-workspace domain groups in exact v1.20.1 order with zero duplicates", () => {
    expect(consoleNavigationGroups.map((group) => group.id)).toEqual([
      "pinned",
      "workbench",
      "dataGovernance",
      "inventory",
      "operations",
      "opsTools",
      "governance",
    ]);

    expect(
      consoleNavigationGroups.map((group) => ({
        id: group.id,
        workspace: group.workspace,
        collapsible: group.collapsible,
        showLabel: group.showLabel,
        defaultCollapsed: group.defaultCollapsed,
        items: group.items.map((item) => item.id),
      })),
    ).toEqual([
      {
        id: "pinned",
        workspace: "shared",
        collapsible: false,
        showLabel: false,
        defaultCollapsed: undefined,
        items: ["overview"],
      },
      {
        id: "workbench",
        workspace: "database",
        collapsible: false,
        showLabel: true,
        defaultCollapsed: undefined,
        items: ["query", "databases", "dataDictionary", "schemaDiff"],
      },
      {
        id: "dataGovernance",
        workspace: "database",
        collapsible: false,
        showLabel: true,
        defaultCollapsed: undefined,
        items: ["dataExports", "queryApprovals"],
      },
      {
        id: "inventory",
        workspace: "sre",
        collapsible: false,
        showLabel: true,
        defaultCollapsed: undefined,
        items: ["resources", "topology"],
      },
      {
        id: "operations",
        workspace: "sre",
        collapsible: false,
        showLabel: true,
        defaultCollapsed: undefined,
        items: ["changes", "incidents", "investigations", "oncall"],
      },
      {
        id: "opsTools",
        workspace: "sre",
        collapsible: true,
        showLabel: true,
        defaultCollapsed: true,
        items: [
          "schedules",
          "expiryRadar",
          "runbooks",
          "status",
          "sreDashboard",
        ],
      },
      {
        id: "governance",
        workspace: "shared",
        collapsible: false,
        showLabel: true,
        defaultCollapsed: undefined,
        items: ["onboarding", "audits", "settings"],
      },
    ]);

    expect(consoleNavigationGroups.flatMap((group) => group.items)).toEqual(
      consoleNavigation,
    );

    const uniqueIds = new Set(consoleNavigation.map((item) => item.id));
    const uniqueHrefs = new Set(consoleNavigation.map((item) => item.href));
    expect(uniqueIds.size).toBe(consoleNavigation.length);
    expect(uniqueHrefs.size).toBe(consoleNavigation.length);
  });

  it("maps sections and pathnames cleanly to database, sre, or shared (null) workspaces", () => {
    // Shared routes return null so user workspace preference persists
    expect(getWorkspaceForSection("overview")).toBeNull();
    expect(getWorkspaceForSection("onboarding")).toBeNull();
    expect(getWorkspaceForSection("audits")).toBeNull();
    expect(getWorkspaceForSection("settings")).toBeNull();

    expect(getWorkspaceForPathname("/overview")).toBeNull();
    expect(getWorkspaceForPathname("/settings")).toBeNull();
    expect(getWorkspaceForPathname("/settings/onboarding")).toBeNull();
    expect(getWorkspaceForPathname("/settings/security")).toBeNull();
    expect(getWorkspaceForPathname("/settings/alert-integrations")).toBeNull();
    expect(getWorkspaceForPathname("/settings/sql-audit-rules")).toBeNull();
    expect(getWorkspaceForPathname("/settings/machine-principals")).toBeNull();
    expect(getWorkspaceForPathname("/audits")).toBeNull();
    expect(getWorkspaceForPathname("/unknown-route")).toBeNull();

    // Database workspace routes
    expect(getWorkspaceForSection("query")).toBe("database");
    expect(getWorkspaceForSection("databases")).toBe("database");
    expect(getWorkspaceForSection("dataDictionary")).toBe("database");
    expect(getWorkspaceForSection("schemaDiff")).toBe("database");
    expect(getWorkspaceForSection("dataExports")).toBe("database");
    expect(getWorkspaceForSection("queryApprovals")).toBe("database");

    expect(getWorkspaceForPathname("/query")).toBe("database");
    expect(getWorkspaceForPathname("/databases")).toBe("database");
    expect(getWorkspaceForPathname("/databases/dictionary")).toBe("database");
    expect(getWorkspaceForPathname("/databases/schema-diff")).toBe("database");
    expect(getWorkspaceForPathname("/query/exports")).toBe("database");
    expect(getWorkspaceForPathname("/settings/query-approvals")).toBe(
      "database",
    );

    // SRE & Ops workspace routes
    expect(getWorkspaceForSection("resources")).toBe("sre");
    expect(getWorkspaceForSection("topology")).toBe("sre");
    expect(getWorkspaceForSection("changes")).toBe("sre");
    expect(getWorkspaceForSection("incidents")).toBe("sre");
    expect(getWorkspaceForSection("investigations")).toBe("sre");
    expect(getWorkspaceForSection("oncall")).toBe("sre");
    expect(getWorkspaceForSection("schedules")).toBe("sre");
    expect(getWorkspaceForSection("expiryRadar")).toBe("sre");
    expect(getWorkspaceForSection("runbooks")).toBe("sre");
    expect(getWorkspaceForSection("status")).toBe("sre");
    expect(getWorkspaceForSection("sreDashboard")).toBe("sre");

    expect(getWorkspaceForPathname("/resources")).toBe("sre");
    expect(getWorkspaceForPathname("/resources/42")).toBe("sre");
    expect(getWorkspaceForPathname("/topology")).toBe("sre");
    expect(getWorkspaceForPathname("/changes/12")).toBe("sre");
    expect(getWorkspaceForPathname("/incidents/42")).toBe("sre");
    expect(getWorkspaceForPathname("/investigations/34")).toBe("sre");
    expect(getWorkspaceForPathname("/oncall")).toBe("sre");
    expect(getWorkspaceForPathname("/schedules")).toBe("sre");
    expect(getWorkspaceForPathname("/expiry-radar")).toBe("sre");
    expect(getWorkspaceForPathname("/runbooks")).toBe("sre");
    expect(getWorkspaceForPathname("/status")).toBe("sre");
    expect(getWorkspaceForPathname("/sre-dashboard")).toBe("sre");
  });

  it("derives workspace-scoped navigation groups with shared pinned top and governance bottom", () => {
    const adminDbGroups = getVisibleNavigationGroupsForWorkspace(
      true,
      "database",
    );
    expect(adminDbGroups.map((g) => g.id)).toEqual([
      "pinned",
      "workbench",
      "dataGovernance",
      "governance",
    ]);
    expect(adminDbGroups.flatMap((g) => g.items.map((i) => i.id))).toEqual([
      "overview",
      "query",
      "databases",
      "dataDictionary",
      "schemaDiff",
      "dataExports",
      "queryApprovals",
      "onboarding",
      "audits",
      "settings",
    ]);

    const nonAdminDbGroups = getVisibleNavigationGroupsForWorkspace(
      false,
      "database",
    );
    expect(nonAdminDbGroups.flatMap((g) => g.items.map((i) => i.id))).toEqual([
      "overview",
      "query",
      "databases",
      "dataDictionary",
      "schemaDiff",
      "dataExports",
      "queryApprovals",
      "settings",
    ]);

    const adminSreGroups = getVisibleNavigationGroupsForWorkspace(true, "sre");
    expect(adminSreGroups.map((g) => g.id)).toEqual([
      "pinned",
      "inventory",
      "operations",
      "opsTools",
      "governance",
    ]);
    expect(adminSreGroups.flatMap((g) => g.items.map((i) => i.id))).toEqual([
      "overview",
      "resources",
      "topology",
      "changes",
      "incidents",
      "investigations",
      "oncall",
      "schedules",
      "expiryRadar",
      "runbooks",
      "status",
      "sreDashboard",
      "onboarding",
      "audits",
      "settings",
    ]);

    const nonAdminSreGroups = getVisibleNavigationGroupsForWorkspace(
      false,
      "sre",
    );
    expect(nonAdminSreGroups.map((g) => g.id)).toEqual([
      "pinned",
      "inventory",
      "operations",
      "opsTools",
      "governance",
    ]);
    expect(
      nonAdminSreGroups.find((g) => g.id === "governance")?.items.map((i) => i.id),
    ).toEqual(["settings"]);
  });

  it("moves secondary /settings/* items out of the primary sidebar while keeping all workspaces searchable in Cmd+K", () => {
    const primaryIds = consoleNavigation.map((item) => item.id);
    expect(primaryIds).not.toContain("alertIntegrations");
    expect(primaryIds).not.toContain("sqlAuditRules");
    expect(primaryIds).not.toContain("machinePrincipals");

    expect(consoleQuickJumpEntries.map((entry) => entry.id)).toEqual([
      "alertIntegrations",
      "sqlAuditRules",
      "machinePrincipals",
    ]);

    expect(getVisibleQuickJumpEntries(true).map((e) => e.id)).toEqual([
      "alertIntegrations",
      "sqlAuditRules",
      "machinePrincipals",
    ]);
    expect(getVisibleQuickJumpEntries(false).map((e) => e.id)).toEqual([
      "sqlAuditRules",
      "machinePrincipals",
    ]);

    const adminSearchableIds = getSearchableNavigationItems(true).map(
      (item) => item.id,
    );
    // Spans both Database and SRE workspaces + shared + settings shortcuts
    expect(adminSearchableIds).toContain("query");
    expect(adminSearchableIds).toContain("dataExports");
    expect(adminSearchableIds).toContain("resources");
    expect(adminSearchableIds).toContain("incidents");
    expect(adminSearchableIds).toContain("schedules");
    expect(adminSearchableIds).toContain("onboarding");
    expect(adminSearchableIds).toContain("alertIntegrations");
    expect(adminSearchableIds).toContain("sqlAuditRules");
    expect(adminSearchableIds).toContain("machinePrincipals");

    const nonAdminSearchableIds = getSearchableNavigationItems(false).map(
      (item) => item.id,
    );
    expect(nonAdminSearchableIds).not.toContain("onboarding");
    expect(nonAdminSearchableIds).not.toContain("alertIntegrations");
    expect(nonAdminSearchableIds).not.toContain("audits");
    expect(nonAdminSearchableIds).toContain("queryApprovals");
    expect(nonAdminSearchableIds).toContain("query");
    expect(nonAdminSearchableIds).toContain("resources");
    expect(nonAdminSearchableIds).toContain("sqlAuditRules");
    expect(nonAdminSearchableIds).toContain("machinePrincipals");
  });

  it("filters adminOnly items and omits empty groups when deriving visible navigation groups", () => {
    const nonAdminGroups = getVisibleNavigationGroups(false);
    const governance = nonAdminGroups.find((group) => group.id === "governance");
    expect(governance?.items.map((item) => item.id)).toEqual(["settings"]);

    const dataGovernance = nonAdminGroups.find(
      (group) => group.id === "dataGovernance",
    );
    expect(dataGovernance?.items.map((item) => item.id)).toEqual([
      "dataExports",
      "queryApprovals",
    ]);

    const adminOnlyGroup: ConsoleNavigationGroup = {
      id: "governance",
      workspace: "shared",
      labelKey: "navigation.groups.governance",
      collapsible: false,
      showLabel: true,
      items: [consoleNavigation.find((item) => item.id === "audits")!],
    };
    expect(getVisibleNavigationGroups(false, [adminOnlyGroup])).toEqual([]);
    expect(getVisibleNavigationGroups(true, [adminOnlyGroup])).toHaveLength(1);
  });

  it("resolves nested routes to the most specific sidebar section without double-highlighting", () => {
    expect(getConsoleSectionId("/settings/onboarding")).toBe("onboarding");
    expect(getConsoleSectionId("/settings/query-approvals")).toBe(
      "queryApprovals",
    );
    expect(getConsoleSectionId("/settings/alert-integrations")).toBe(
      "settings",
    );
    expect(getConsoleSectionId("/settings/sql-audit-rules")).toBe("settings");
    expect(getConsoleSectionId("/settings/machine-principals")).toBe(
      "settings",
    );
    expect(getConsoleSectionId("/settings/security")).toBe("settings");
    expect(getConsoleSectionId("/investigations")).toBe("investigations");
    expect(getConsoleSectionId("/investigations/34")).toBe("investigations");
    expect(getConsoleSectionId("/incidents/42")).toBe("incidents");
    expect(getConsoleSectionId("/databases/dictionary")).toBe("dataDictionary");
    expect(getConsoleSectionId("/databases/schema-diff")).toBe("schemaDiff");
    expect(getConsoleSectionId("/query/exports")).toBe("dataExports");
    expect(getConsoleNavigationItem("/query-other")).toBeUndefined();

    const onboarding = consoleNavigation.find(
      (item) => item.id === "onboarding",
    )!;
    const queryApprovals = consoleNavigation.find(
      (item) => item.id === "queryApprovals",
    )!;
    const settings = consoleNavigation.find((item) => item.id === "settings")!;

    expect(isConsoleNavigationItemActive(onboarding, "/settings/onboarding")).toBe(
      true,
    );
    expect(isConsoleNavigationItemActive(settings, "/settings/onboarding")).toBe(
      false,
    );
    expect(
      isConsoleNavigationItemActive(queryApprovals, "/settings/query-approvals"),
    ).toBe(true);
    expect(
      isConsoleNavigationItemActive(settings, "/settings/query-approvals"),
    ).toBe(false);
    expect(
      isConsoleNavigationItemActive(settings, "/settings/alert-integrations"),
    ).toBe(true);
    expect(
      isConsoleNavigationItemActive(settings, "/settings/sql-audit-rules"),
    ).toBe(true);
    expect(
      isConsoleNavigationItemActive(settings, "/settings/machine-principals"),
    ).toBe(true);
    expect(isConsoleNavigationItemActive(settings, "/settings/security")).toBe(
      true,
    );

    expect(getConsoleNavigationGroupId("/overview")).toBe("pinned");
    expect(getConsoleNavigationGroupId("/query")).toBe("workbench");
    expect(getConsoleNavigationGroupId("/query/exports")).toBe(
      "dataGovernance",
    );
    expect(getConsoleNavigationGroupId("/settings/query-approvals")).toBe(
      "dataGovernance",
    );
    expect(getConsoleNavigationGroupId("/schedules")).toBe("opsTools");
    expect(getConsoleNavigationGroupId("/investigations/34")).toBe(
      "operations",
    );
  });
});
