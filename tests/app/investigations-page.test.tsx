import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import InvestigationsPage from "@/app/(console)/investigations/page";
import en from "@/messages/en.json";
import type { SavedInvestigationRun } from "@/types/investigation";

const { getLocaleMock, getTranslationsMock, listInvestigationsMock } = vi.hoisted(() => ({
  getLocaleMock: vi.fn(),
  getTranslationsMock: vi.fn(),
  listInvestigationsMock: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getLocale: getLocaleMock,
  getTranslations: getTranslationsMock,
}));

vi.mock("@/services/investigations", () => ({
  listInvestigations: listInvestigationsMock,
}));

const sampleRuns: SavedInvestigationRun[] = [
  {
    id: 1,
    serviceId: 101,
    environmentId: 2,
    visibility: "personal",
    ownedByCaller: true,
    authorLabel: "alice@example.com",
    conclusion: "Personal capture",
    capturedAt: "2026-12-03T22:05:00Z",
    evidence: {
      service: { serviceId: 101, name: "orders-api" },
      environmentId: 2,
      windowStart: "2026-12-03T21:00:00Z",
      windowEnd: "2026-12-03T22:00:00Z",
      deployments: [],
      selected: {
        eventId: "orders-1",
        serviceId: 101,
        environmentId: 2,
        deployedAt: "2026-12-03T21:58:00Z",
        sourceUrl: "https://example.com/commit/1",
      },
      dependencies: [],
      topologyTruncated: false,
      deploymentTruncated: false,
    },
  },
  {
    id: 2,
    serviceId: 102,
    environmentId: 2,
    visibility: "shared",
    ownedByCaller: false,
    authorLabel: "bob@example.com",
    conclusion: "Shared team capture",
    capturedAt: "2026-12-03T22:10:00Z",
    evidence: {
      service: { serviceId: 102, name: "payments-api" },
      environmentId: 2,
      windowStart: "2026-12-03T21:00:00Z",
      windowEnd: "2026-12-03T22:00:00Z",
      deployments: [],
      selected: null,
      dependencies: [],
      topologyTruncated: false,
      deploymentTruncated: false,
    },
  },
];

describe("/investigations page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getLocaleMock.mockResolvedValue("en");
    getTranslationsMock.mockImplementation(async (namespace?: string) => {
      const messages = (namespace ?? "").split(".").filter(Boolean)
        .reduce<Record<string, unknown>>((node, key) => (node[key] ?? {}) as Record<string, unknown>, en as unknown as Record<string, unknown>);
      return createTranslator({ locale: "en", messages: messages as never });
    });
  });

  it("defaults to scope=all and renders scope filters, visibility badges, and author labels", async () => {
    listInvestigationsMock.mockResolvedValue(sampleRuns);

    render(await InvestigationsPage());

    expect(listInvestigationsMock).toHaveBeenCalledWith("all");
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Personal" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Shared" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Personal" })).toHaveAttribute("href", "/investigations?scope=personal");
    expect(screen.getByRole("link", { name: "Shared" })).toHaveAttribute("href", "/investigations?scope=shared");

    expect(screen.getByText("Personal", { selector: "[data-slot='badge']" })).toBeInTheDocument();
    expect(screen.getByText("Shared", { selector: "[data-slot='badge']" })).toBeInTheDocument();
    expect(screen.getByText("By alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("By bob@example.com")).toBeInTheDocument();
  });

  it("passes validated scope=shared and marks Shared as the active filter", async () => {
    listInvestigationsMock.mockResolvedValue([sampleRuns[1]]);

    render(await InvestigationsPage({ searchParams: Promise.resolve({ scope: "shared" }) }));

    expect(listInvestigationsMock).toHaveBeenCalledWith("shared");
    expect(screen.getByRole("link", { name: "Shared" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "All" })).not.toHaveAttribute("aria-current");
  });

  it("falls back to scope=all when searchParams contains an invalid scope", async () => {
    listInvestigationsMock.mockResolvedValue([]);

    render(await InvestigationsPage({ searchParams: Promise.resolve({ scope: "bogus" }) }));

    expect(listInvestigationsMock).toHaveBeenCalledWith("all");
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute("aria-current", "page");
  });
});
