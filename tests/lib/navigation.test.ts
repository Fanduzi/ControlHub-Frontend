import { describe, expect, it } from "vitest";

import {
  consoleNavigation,
  consoleNavigationGroups,
  getConsoleNavigationItem,
  getConsoleSectionId,
  getVisibleNavigationGroups,
  isConsoleNavigationItemActive,
  type ConsoleNavigationGroup,
} from "@/lib/navigation";

describe("console navigation", () => {
  it("offers data exports and saved investigations to every operator between query and audits", () => {
    const ids = consoleNavigation.map((item) => item.id);
    const dataExports = consoleNavigation.find((item) => item.id === "dataExports");
    const investigations = consoleNavigation.find((item) => item.id === "investigations");

    expect(ids.indexOf("dataExports")).toBe(ids.indexOf("query") + 1);
    expect(ids.indexOf("investigations")).toBe(ids.indexOf("dataExports") + 1);
    expect(ids.indexOf("investigations")).toBe(ids.indexOf("audits") - 1);
    expect(dataExports).toMatchObject({ href: "/query/exports", supportsEnvironment: false });
    expect(dataExports?.adminOnly).toBeUndefined();
    expect(investigations).toMatchObject({ href: "/investigations", supportsEnvironment: false });
    expect(investigations?.adminOnly).toBeUndefined();
    expect(getConsoleSectionId("/query/exports")).toBe("dataExports");
    expect(getConsoleSectionId("/query")).toBe("query");
  });

  it("organizes entries into typed domain groups that flatten to consoleNavigation in order", () => {
    expect(consoleNavigationGroups.map((group) => group.id)).toEqual([
      "operations",
      "inventory",
      "workbench",
      "governance",
    ]);
    expect(consoleNavigationGroups.flatMap((group) => group.items)).toEqual(
      consoleNavigation,
    );
  });

  it("filters adminOnly items and omits empty groups when deriving visible navigation groups", () => {
    const nonAdminGroups = getVisibleNavigationGroups(false);
    const governance = nonAdminGroups.find((group) => group.id === "governance");
    expect(governance?.items.map((item) => item.id)).toEqual([
      "machinePrincipals",
      "settings",
    ]);

    const adminOnlyGroup: ConsoleNavigationGroup = {
      id: "governance",
      labelKey: "navigation.groups.governance",
      items: [consoleNavigation.find((item) => item.id === "audits")!],
    };
    expect(getVisibleNavigationGroups(false, [adminOnlyGroup])).toEqual([]);
    expect(getVisibleNavigationGroups(true, [adminOnlyGroup])).toHaveLength(1);
  });

  it("keeps nested investigation routes on the investigations section", () => {
    expect(getConsoleSectionId("/investigations")).toBe("investigations");
    expect(getConsoleSectionId("/investigations/34")).toBe("investigations");
  });

  it("prefers the most specific nested route match so sibling settings entries do not double-highlight", () => {
    expect(getConsoleSectionId("/settings/machine-principals")).toBe("machinePrincipals");
    expect(getConsoleSectionId("/settings/security")).toBe("settings");
    expect(getConsoleNavigationItem("/query-other")).toBeUndefined();

    const machinePrincipals = consoleNavigation.find((item) => item.id === "machinePrincipals")!;
    const settings = consoleNavigation.find((item) => item.id === "settings")!;
    expect(isConsoleNavigationItemActive(machinePrincipals, "/settings/machine-principals")).toBe(true);
    expect(isConsoleNavigationItemActive(settings, "/settings/machine-principals")).toBe(false);
    expect(isConsoleNavigationItemActive(settings, "/settings/security")).toBe(true);
  });

  it("registers v1.2.0, v1.3.0, and v1.6.0 company-ops routes (status, incidents, oncall, changes, runbooks, schedules, expiryRadar, sreDashboard, admin-only alertIntegrations)", () => {
    const operations = consoleNavigationGroups.find((g) => g.id === "operations")!;
    expect(operations.items.map((item) => item.id)).toEqual([
      "overview",
      "status",
      "incidents",
      "oncall",
      "changes",
      "runbooks",
      "schedules",
      "expiryRadar",
      "sreDashboard",
    ]);

    expect(getConsoleSectionId("/status")).toBe("status");
    expect(getConsoleSectionId("/incidents")).toBe("incidents");
    expect(getConsoleSectionId("/incidents/42")).toBe("incidents");
    expect(getConsoleSectionId("/oncall")).toBe("oncall");
    expect(getConsoleSectionId("/changes")).toBe("changes");
    expect(getConsoleSectionId("/runbooks")).toBe("runbooks");
    expect(getConsoleSectionId("/schedules")).toBe("schedules");
    expect(getConsoleSectionId("/expiry-radar")).toBe("expiryRadar");
    expect(getConsoleSectionId("/sre-dashboard")).toBe("sreDashboard");
    expect(getConsoleSectionId("/settings/alert-integrations")).toBe("alertIntegrations");

    const adminGov = getVisibleNavigationGroups(true).find((g) => g.id === "governance")!;
    expect(adminGov.items.map((i) => i.id)).toContain("alertIntegrations");
    const nonAdminGov = getVisibleNavigationGroups(false).find((g) => g.id === "governance")!;
    expect(nonAdminGov.items.map((i) => i.id)).not.toContain("alertIntegrations");
  });
});
