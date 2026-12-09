import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import InvestigationsPage from "@/app/(console)/investigations/page";
import { renderWithPageProviders } from "@/tests/test-page-wrapper";
import type { SavedInvestigationRun } from "@/types/investigation";

const { listInvestigationsMock } = vi.hoisted(() => ({
  listInvestigationsMock: vi.fn(),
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
  });

  it("defaults to scope=all and renders scope filters, visibility badges, and author labels", async () => {
    listInvestigationsMock.mockResolvedValue(sampleRuns);

    renderWithPageProviders(<InvestigationsPage />, {
      route: "/investigations",
      locale: "en",
    });

    await waitFor(() =>
      expect(listInvestigationsMock).toHaveBeenCalledWith("all"),
    );
    expect(await screen.findByRole("link", { name: "All" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Personal" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(screen.getByRole("link", { name: "Shared" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(screen.getByRole("link", { name: "Personal" })).toHaveAttribute(
      "href",
      "/investigations?scope=personal",
    );
    expect(screen.getByRole("link", { name: "Shared" })).toHaveAttribute(
      "href",
      "/investigations?scope=shared",
    );

    expect(
      screen.getByText("Personal", { selector: "[data-slot='badge']" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Shared", { selector: "[data-slot='badge']" }),
    ).toBeInTheDocument();
    expect(screen.getByText("By alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("By bob@example.com")).toBeInTheDocument();
  });

  it("passes validated scope=shared and marks Shared as the active filter", async () => {
    listInvestigationsMock.mockResolvedValue([sampleRuns[1]]);

    renderWithPageProviders(<InvestigationsPage />, {
      route: "/investigations?scope=shared",
      locale: "en",
    });

    await waitFor(() =>
      expect(listInvestigationsMock).toHaveBeenCalledWith("shared"),
    );
    expect(await screen.findByRole("link", { name: "Shared" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "All" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("falls back to scope=all when searchParams contains an invalid scope", async () => {
    listInvestigationsMock.mockResolvedValue([]);

    renderWithPageProviders(<InvestigationsPage />, {
      route: "/investigations?scope=bogus",
      locale: "en",
    });

    await waitFor(() =>
      expect(listInvestigationsMock).toHaveBeenCalledWith("all"),
    );
    expect(await screen.findByRole("link", { name: "All" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
