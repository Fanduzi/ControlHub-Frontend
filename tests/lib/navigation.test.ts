import { describe, expect, it } from "vitest";

import { consoleNavigation, getConsoleSectionId } from "@/lib/navigation";

describe("console navigation", () => {
  it("offers saved investigations to every operator between query and audits", () => {
    const ids = consoleNavigation.map((item) => item.id);
    const investigations = consoleNavigation.find((item) => item.id === "investigations");

    expect(ids.indexOf("investigations")).toBe(ids.indexOf("query") + 1);
    expect(ids.indexOf("investigations")).toBe(ids.indexOf("audits") - 1);
    expect(investigations).toMatchObject({ href: "/investigations", supportsEnvironment: false });
    expect(investigations?.adminOnly).toBeUndefined();
  });

  it("keeps nested investigation routes on the investigations section", () => {
    expect(getConsoleSectionId("/investigations")).toBe("investigations");
    expect(getConsoleSectionId("/investigations/34")).toBe("investigations");
  });
});
