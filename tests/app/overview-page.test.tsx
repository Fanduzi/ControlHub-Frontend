import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithPageProviders } from "@/tests/test-page-wrapper";

const { listOverviewResourceViewModelsMock } = vi.hoisted(() => ({
  listOverviewResourceViewModelsMock: vi.fn(),
}));

vi.mock("@/lib/view-models", () => ({
  listAllResourceViewModels: vi.fn().mockResolvedValue([]),
  listAttentionResourceViewModels: vi.fn().mockResolvedValue([]),
  listOverviewResourceViewModels: listOverviewResourceViewModelsMock,
}));
vi.mock("@/components/blocks/page-header", () => ({
  PageHeader: () => null,
}));
vi.mock("@/components/overview/overview-content", () => ({
  OverviewContent: () => null,
}));

import OverviewPage from "@/app/(console)/overview/page";

describe("/overview page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.cookie = "controlhub.environmentId=; path=/; max-age=0";
  });

  it("parses the environment cookie and scopes the combined loader", async () => {
    document.cookie = "controlhub.environmentId=42; path=/";
    listOverviewResourceViewModelsMock.mockResolvedValue({
      resources: [],
      attentionResources: [],
      metrics: { total: 0, critical: 0, warning: 0, pending: 0 },
      hasMissingHealthObservation: false,
    });

    renderWithPageProviders(<OverviewPage />, { route: "/overview" });

    await waitFor(() =>
      expect(listOverviewResourceViewModelsMock).toHaveBeenCalledWith({
        environmentId: 42,
      }),
    );
  });

  it("lets an explicit all-environments URL override a stale environment cookie", async () => {
    document.cookie = "controlhub.environmentId=42; path=/";
    listOverviewResourceViewModelsMock.mockResolvedValue({
      resources: [],
      attentionResources: [],
      metrics: { total: 0, critical: 0, warning: 0, pending: 0 },
      hasMissingHealthObservation: false,
    });

    renderWithPageProviders(<OverviewPage />, {
      route: "/overview?environment=all",
    });

    await waitFor(() =>
      expect(listOverviewResourceViewModelsMock).toHaveBeenCalledWith({}),
    );
  });
});
