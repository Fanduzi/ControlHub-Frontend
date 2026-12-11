import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/services/blast-radius", () => ({
  getResourceBlastRadius: vi.fn(),
  listResourceProbeConfigs: vi.fn(),
  upsertResourceProbeConfig: vi.fn(),
  deleteResourceProbeConfig: vi.fn(),
}));

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { BlastRadiusPanel } from "@/components/resources/blast-radius-panel";
import { ResourceProbeConfigCard } from "@/components/resources/resource-probe-config-card";
import enMessages from "@/messages/en.json";
import {
  deleteResourceProbeConfig,
  getResourceBlastRadius,
  listResourceProbeConfigs,
  upsertResourceProbeConfig,
} from "@/services/blast-radius";

const mockGetBlastRadius = vi.mocked(getResourceBlastRadius);
const mockListProbeConfigs = vi.mocked(listResourceProbeConfigs);
const mockUpsertProbe = vi.mocked(upsertResourceProbeConfig);
const mockDeleteProbe = vi.mocked(deleteResourceProbeConfig);

function wrap(ui: React.ReactNode, role: "admin" | "viewer" = "admin") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <OperatorSessionProvider
          initialIdentity={{ email: `${role}@example.com`, displayName: role, role }}
        >
          {ui}
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("BlastRadiusPanel & ResourceProbeConfigCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders blast radius KPIs, restrictedImpactedCount redaction banner, restricted node stub, and edge provenance", async () => {
    mockGetBlastRadius.mockResolvedValueOnce({
      rootResourceId: 10,
      depth: 4,
      highestTier: "production",
      impactedServices: [
        {
          id: 20,
          name: "checkout-api",
          displayName: "Checkout API",
          environmentId: 1,
          environmentTier: "production",
          hop: 1,
          impactKind: "hard",
        },
      ],
      impactedTeams: [{ id: 1, slug: "payments", name: "Payments" }],
      restrictedImpactedCount: 3,
      scopeTruncated: true,
      truncated: false,
      nodes: [
        { id: 10, resourceType: "database_cluster", hop: 0, impactKind: "root", displayName: "Primary DB" },
        {
          id: 20,
          resourceType: "service",
          hop: 1,
          impactKind: "hard",
          displayName: "Checkout API",
          environmentTier: "production",
        },
        {
          id: 99,
          resourceType: "service",
          hop: 2,
          impactKind: "risk",
          restricted: true,
        },
      ],
      edges: [
        {
          id: 1,
          fromResourceId: 20,
          toResourceId: 10,
          relationType: "depends_on",
          impactKind: "hard",
          provenance: "git_catalog_sync",
          recordedAt: "2026-12-10T00:00:00Z",
          dependencyAgeSeconds: 7200,
        },
      ],
    });

    wrap(<BlastRadiusPanel resourceId={10} />);

    expect(await screen.findByTestId("blast-radius-kpi-services")).toHaveTextContent("1");
    expect(screen.getByTestId("blast-radius-kpi-teams")).toHaveTextContent("1");
    expect(screen.getByTestId("blast-radius-kpi-tier")).toHaveTextContent("Production");
    expect(screen.getByTestId("blast-radius-restricted-banner")).toHaveTextContent(
      "At least 3 additional restricted resources outside your scope may be impacted.",
    );
    expect(screen.getByTestId("blast-radius-restricted-node-99")).toHaveTextContent(
      "Restricted resource",
    );
    expect(screen.getByTestId("blast-radius-node-20")).toHaveTextContent("Git catalog");
    expect(screen.getByTestId("blast-radius-node-20")).toHaveTextContent("2h old");
  });

  it("allows admins to configure and remove a resource probe config with validation", async () => {
    const user = userEvent.setup();
    mockListProbeConfigs
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({
        items: [
          {
            resourceId: 10,
            protocol: "https",
            port: 8443,
            path: "/healthz",
            expectedStatus: 200,
            tlsServerName: "api.internal",
            enabled: true,
            createdAt: "2026-12-11T00:00:00Z",
            updatedAt: "2026-12-11T00:00:00Z",
          },
        ],
      })
      .mockResolvedValueOnce({ items: [] });
    mockUpsertProbe.mockResolvedValueOnce({
      resourceId: 10,
      protocol: "https",
      port: 8443,
      path: "/healthz",
      expectedStatus: 200,
      tlsServerName: "api.internal",
      enabled: true,
      createdAt: "2026-12-11T00:00:00Z",
      updatedAt: "2026-12-11T00:00:00Z",
    });
    mockDeleteProbe.mockResolvedValueOnce();

    wrap(<ResourceProbeConfigCard resourceId={10} />, "admin");

    await user.click(await screen.findByTestId("probe-config-create-button"));
    const dialog = await screen.findByTestId("probe-config-dialog");
    await user.selectOptions(within(dialog).getByTestId("probe-protocol-select"), "https");
    await user.type(within(dialog).getByTestId("probe-port-input"), "8443");
    await user.type(within(dialog).getByTestId("probe-tls-sni-input"), "api.internal");
    await user.click(within(dialog).getByTestId("probe-config-submit"));

    await waitFor(() => {
      expect(mockUpsertProbe).toHaveBeenCalledWith(10, {
        protocol: "https",
        port: 8443,
        path: "/healthz",
        expectedStatus: 200,
        tlsServerName: "api.internal",
        enabled: true,
      });
    });

    expect(await screen.findByTestId("probe-config-protocol-badge")).toHaveTextContent(
      "https",
    );

    await user.click(screen.getByTestId("probe-config-delete-button"));
    await user.click(await screen.findByTestId("probe-config-delete-confirm"));

    await waitFor(() => {
      expect(mockDeleteProbe).toHaveBeenCalledWith(10);
    });
  });

  it("hides probe mutation controls for non-admin viewers", async () => {
    mockListProbeConfigs.mockResolvedValueOnce({ items: [] });
    wrap(<ResourceProbeConfigCard resourceId={10} />, "viewer");
    expect(
      await screen.findByText("Only administrators can modify health probe configuration."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("probe-config-create-button")).toBeNull();
  });
});
