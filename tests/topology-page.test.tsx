import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import TopologyPage from "@/app/(console)/topology/page";
import { renderWithPageProviders } from "@/tests/test-page-wrapper";

const { resolveEnvironmentSlugToIdMock, topologyWorkspaceMock } = vi.hoisted(
  () => ({
    resolveEnvironmentSlugToIdMock: vi.fn(),
    topologyWorkspaceMock: vi.fn(),
  }),
);

vi.mock("@/lib/environment-params", () => ({
  resolveEnvironmentSlugToId: resolveEnvironmentSlugToIdMock,
}));

vi.mock("@/components/blocks/environment-topology-content", () => ({
  EnvironmentTopologyContent: (props: unknown) => {
    topologyWorkspaceMock(props);
    return <div data-testid="topology-workspace" />;
  },
}));

vi.mock("@/components/blocks/page-header", () => ({
  PageHeader: () => <div data-testid="page-header" />,
}));

describe("TopologyPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves an explicit environment slug to its backend ID", async () => {
    resolveEnvironmentSlugToIdMock.mockResolvedValue({
      environmentSlug: "prod",
      environmentId: 7,
    });

    renderWithPageProviders(<TopologyPage />, {
      route: "/topology?environment=prod&rootId=42",
    });

    await waitFor(() =>
      expect(topologyWorkspaceMock).toHaveBeenCalledWith({
        environmentId: 7,
      }),
    );
    expect(resolveEnvironmentSlugToIdMock).toHaveBeenCalledWith({
      environmentSlug: "prod",
    });
  });

  it("keeps the provider environment fallback when the environment parameter is absent", async () => {
    renderWithPageProviders(<TopologyPage />, {
      route: "/topology?rootId=42",
    });

    await waitFor(() =>
      expect(topologyWorkspaceMock).toHaveBeenCalledWith({
        environmentId: undefined,
      }),
    );
    expect(resolveEnvironmentSlugToIdMock).not.toHaveBeenCalled();
  });

  it("fails closed for an unknown environment and malformed root without falling back to provider scope", async () => {
    resolveEnvironmentSlugToIdMock.mockResolvedValue(null);

    renderWithPageProviders(<TopologyPage />, {
      route: "/topology?environment=missing&rootId=0",
    });

    await waitFor(() =>
      expect(topologyWorkspaceMock).toHaveBeenCalledWith({
        environmentId: null,
      }),
    );
  });
});
