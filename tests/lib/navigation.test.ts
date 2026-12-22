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
  getVisibleQuickJumpEntries,
  isConsoleNavigationItemActive,
  type ConsoleNavigationGroup,
} from "@/lib/navigation";

describe("console navigation", () => {
  it("organizes primary sidebar into 6 typed domain groups in exact v1.20.0 order", () => {
    expect(consoleNavigationGroups.map((group) => group.id)).toEqual([
      "pinned",
      "workbench",
      "operations",
      "inventory",
      "opsTools",
      "governance",
    ]);

    expect(
      consoleNavigationGroups.map((group) => ({
        id: group.id,
        collapsible: group.collapsible,
        items: group.items.map((item) => item.id),
      })),
    ).toEqual([
      {
        id: "pinned",
        collapsible: false,
        items: ["overview", "query"],
      },
      {
        id: "workbench",
        collapsible: true,
        items: [
          "databases",
          "dataDictionary",
          "schemaDiff",
          "dataExports",
          "queryApprovals",
        ],
      },
      {
        id: "operations",
        collapsible: true,
        items: ["changes", "incidents", "investigations", "oncall"],
      },
      {
        id: "inventory",
        collapsible: true,
        items: ["resources", "topology"],
      },
      {
        id: "opsTools",
        collapsible: true,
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
        collapsible: true,
        items: ["onboarding", "audits", "settings"],
      },
    ]);

    expect(consoleNavigationGroups.flatMap((group) => group.items)).toEqual(
      consoleNavigation,
    );
  });

  it("moves secondary /settings/* items out of the primary sidebar while keeping them searchable in Cmd+K", () => {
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
    expect(nonAdminSearchableIds).not.toContain("queryApprovals");
    expect(nonAdminSearchableIds).toContain("sqlAuditRules");
    expect(nonAdminSearchableIds).toContain("machinePrincipals");
  });

  it("filters adminOnly items and omits empty groups when deriving visible navigation groups", () => {
    const nonAdminGroups = getVisibleNavigationGroups(false);
    const governance = nonAdminGroups.find((group) => group.id === "governance");
    expect(governance?.items.map((item) => item.id)).toEqual(["settings"]);

    const workbench = nonAdminGroups.find((group) => group.id === "workbench");
    expect(workbench?.items.map((item) => item.id)).toEqual([
      "databases",
      "dataDictionary",
      "schemaDiff",
      "dataExports",
    ]);

    const adminOnlyGroup: ConsoleNavigationGroup = {
      id: "governance",
      labelKey: "navigation.groups.governance",
      collapsible: true,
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

    expect(getConsoleNavigationGroupId("/schedules")).toBe("opsTools");
    expect(getConsoleNavigationGroupId("/investigations/34")).toBe(
      "operations",
    );
    expect(getConsoleNavigationGroupId("/query")).toBe("pinned");
  });
});
