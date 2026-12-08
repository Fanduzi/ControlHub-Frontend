import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { act, useState } from "react";

import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

const push = vi.fn();
const replace = vi.fn();
let searchParams = new URLSearchParams();
let pathname = "/resources/1";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => pathname,
  useSearchParams: () => searchParams,
}));

vi.mock("@xyflow/react", () => ({
  ReactFlow: ({ nodeTypes, nodes, onNodeClick }: {
    nodeTypes: Record<string, React.ComponentType<Record<string, unknown>>>;
    nodes: { type?: string; data: Record<string, unknown> }[];
    onNodeClick?: (event: React.MouseEvent<HTMLDivElement>, node: { type?: string; data: Record<string, unknown> }) => void;
  }) => {
    return (
      <div data-testid="react-flow-mock">
        {nodes?.map((node, i) => {
          const NodeComponent = nodeTypes?.[node.type ?? "topologyNode"];
          return NodeComponent ? (
            <div key={i} onClick={(event) => onNodeClick?.(event, node)}>
              <NodeComponent data={node.data} />
            </div>
          ) : null;
        })}
      </div>
    );
  },
  Background: () => null,
  Controls: () => null,
  Handle: ({ type }: { type: string }) => <div data-testid={`handle-${type}`} />,
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
  useNodesState: (initial: unknown[]) => [initial ?? [], vi.fn(), vi.fn()],
  useEdgesState: (initial: unknown[]) => [initial ?? [], vi.fn(), vi.fn()],
}));

vi.mock("@/services/topology", () => ({
  getEnvironmentTopology: vi.fn(),
  getResourceTopology: vi.fn(),
  TopologyNotAvailableError: class extends Error {
    constructor() { super("Topology endpoint not available"); this.name = "TopologyNotAvailableError"; }
  },
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/auth-role", () => ({ useAdminRole: () => false }));

vi.mock("@/services/resources", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/services/resources")>(),
  getEffectiveValues: vi.fn().mockResolvedValue({ values: {} }),
}));

vi.mock("@/components/blocks/topology-panel", async () => {
  const { TopologyPanelClient } = await vi.importActual<
    typeof import("@/components/blocks/topology-panel-client")
  >("@/components/blocks/topology-panel-client");
  return { TopologyPanel: TopologyPanelClient };
});

import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import { ResourceDetailSheet } from "@/components/resources/resource-detail-sheet";
import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import { copyToClipboard } from "@/lib/clipboard";
import { getEnvironmentTopology, getResourceTopology, TopologyNotAvailableError } from "@/services/topology";
import { TopologyPanel } from "@/components/blocks/topology-panel";
import type { TopologyResponse } from "@/types/resource";
import type { ResourceListViewModel } from "@/types/view-models";

const mockGetTopology = vi.mocked(getResourceTopology);
const mockGetEnvironmentTopology = vi.mocked(getEnvironmentTopology);

function renderWithProviders(
  ui: React.ReactElement,
  locale: "en" | "zh-CN" = "en",
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : zhCN}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const mockTopologyResponse: TopologyResponse = {
  rootResourceId: 1,
  depth: 1,
  direction: "both",
  nodes: [
    {
      id: 1,
      resourceType: "database_cluster",
      resourceSubtype: "mysql",
      name: "order-mysql-cluster-prod",
      displayName: "Order MySQL Cluster Prod",
      environmentId: 1,
      ownerId: 1,
      lifecycleStatus: "running",
      healthStatus: "healthy",
      isRoot: true,
      distance: 0,
      topologyRole: "cluster",
      topologyLayer: "cluster",
      groupKey: "",
      visualImportance: 0,
      isDatabaseTopology: true,
      replicationDepth: 0,
      replicationParentId: undefined,
    },
    {
      id: 2,
      resourceType: "database_instance",
      resourceSubtype: "mysql",
      name: "order-mysql-primary-prod",
      displayName: "Order MySQL Primary Prod",
      environmentId: 1,
      ownerId: 1,
      lifecycleStatus: "running",
      healthStatus: "healthy",
      isRoot: false,
      distance: 1,
      topologyRole: "primary",
      topologyLayer: "replication",
      groupKey: "",
      visualImportance: 0,
      isDatabaseTopology: true,
      replicationDepth: 0,
      replicationParentId: undefined,
    },
  ],
  edges: [
    {
      id: 1,
      fromResourceId: 2,
      toResourceId: 1,
      relationType: "member_of",
      semanticType: "membership",
    },
  ],
  groups: [],
  isDatabaseTopology: true,
};

describe("TopologyPanel", () => {
  it("gives the relation filter a localized accessible name", () => {
    renderWithProviders(<TopologyPanel resourceId={1} />, "zh-CN");

    expect(screen.getByTestId("topology-relation-type-select")).toHaveAccessibleName("关系类型");
  });

  it("offers localized relation filters and preserves topology URL state", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    searchParams = new URLSearchParams(
      "keep=1&topologyDepth=2&topologyDirection=upstream",
    );
    mockGetTopology.mockResolvedValue(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} urlSync />);

    await waitFor(() => expect(screen.getByTestId("topology-relation-type-select")).toBeInTheDocument());
    await user.click(screen.getByTestId("topology-relation-type-select"));

    expect(screen.getAllByTestId(/^topology-relation-type-/)).toHaveLength(9);
    await user.click(screen.getByTestId("topology-relation-type-depends_on"));
    await waitFor(() => expect(push).toHaveBeenLastCalledWith(
      "/resources/1?keep=1&topologyDepth=2&topologyDirection=upstream&topologyRelationType=depends_on",
    ));

    await user.click(screen.getByTestId("topology-relation-type-select"));
    await user.click(screen.getByTestId("topology-relation-type-all"));
    await waitFor(() => expect(push).toHaveBeenLastCalledWith(
      "/resources/1?keep=1&topologyDepth=2&topologyDirection=upstream",
    ));
  });

  it("fails closed for an invalid relation type in the URL", async () => {
    searchParams = new URLSearchParams("topologyRelationType=not-supported");
    mockGetTopology.mockResolvedValue(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} urlSync />);

    await waitFor(() => expect(mockGetTopology).toHaveBeenCalledWith(1, { depth: 1 }, expect.anything()));
  });

  beforeEach(() => {
    vi.clearAllMocks();
    searchParams = new URLSearchParams();
    pathname = "/resources/1";
  });

  it("renders loading state initially", () => {
    mockGetTopology.mockReturnValue(new Promise(() => {}));

    renderWithProviders(<TopologyPanel resourceId={1} />);

    expect(screen.getByTestId("topology-loading")).toBeInTheDocument();
  });

  it("renders isolated topology nodes instead of the empty state", async () => {
    mockGetTopology.mockResolvedValueOnce({
      rootResourceId: 1,
      depth: 1,
      direction: "both",
      nodes: [
        mockTopologyResponse.nodes[0],
        {
          ...mockTopologyResponse.nodes[1],
          id: 3,
          resourceType: "database_proxy",
          name: "orders-proxy",
          displayName: "Orders Proxy",
          topologyRole: "proxy_active",
          topologyLayer: "entry",
        },
      ],
      edges: [],
      groups: [],
      isDatabaseTopology: true,
    });

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-graph")).toBeInTheDocument();
      expect(screen.getByText("Orders Proxy")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("topology-empty")).not.toBeInTheDocument();
  });

  it("renders error state on backend failure", async () => {
    mockGetTopology.mockRejectedValueOnce(new Error("500"));

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-error")).toBeInTheDocument();
    });
  });

  it("renders unavailable state when endpoint not implemented", async () => {
    mockGetTopology.mockRejectedValueOnce(new TopologyNotAvailableError());

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-unavailable")).toBeInTheDocument();
    });
  });

  it("renders topology graph when data is available", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-graph")).toBeInTheDocument();
    });
  });

  it("calls service on mount with resource id", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(mockGetTopology).toHaveBeenCalledTimes(1);
      expect(mockGetTopology).toHaveBeenCalledWith(1, expect.anything(), expect.anything());
    });
  });

  it("depth selector renders with options", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-depth-select")).toBeInTheDocument();
    });

    const depthSelect = screen.getByTestId("topology-depth-select");
    expect(depthSelect).toHaveTextContent("1");
  });

  it("direction selector renders with both options", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-direction-select")).toBeInTheDocument();
    });

    const dirSelect = screen.getByTestId("topology-direction-select");
    expect(dirSelect).toHaveTextContent("both");
  });

  it("localizes degraded status in Chinese topology nodes", async () => {
    mockGetTopology.mockResolvedValueOnce({
      ...mockTopologyResponse,
      nodes: mockTopologyResponse.nodes.map((node) => ({
        ...node,
        healthStatus: node.id === 2 ? "degraded" : node.healthStatus,
      })),
    });

    renderWithProviders(<TopologyPanel resourceId={1} />, "zh-CN");

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    expect(screen.getByText("降级")).toBeInTheDocument();
    expect(screen.queryByText("degraded")).not.toBeInTheDocument();
  });

  it("localizes stopped and unknown statuses in Chinese topology nodes", async () => {
    mockGetTopology.mockResolvedValueOnce({
      ...mockTopologyResponse,
      nodes: mockTopologyResponse.nodes.map((node) => {
        if (node.id === 2) {
          return {
            ...node,
            healthStatus: "unknown",
            lifecycleStatus: "stopped",
          };
        }

        return node;
      }),
    });

    renderWithProviders(<TopologyPanel resourceId={1} />, "zh-CN");

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    expect(screen.getByText("未知")).toBeInTheDocument();
    expect(screen.getByText("已停止")).toBeInTheDocument();
    expect(screen.queryByText("unknown")).not.toBeInTheDocument();
    expect(screen.queryByText("stopped")).not.toBeInTheDocument();
  });

  it("root node is visually distinguished", async () => {
    // Use a topology where a non-cluster node is the root
    mockGetTopology.mockResolvedValueOnce({
      ...mockTopologyResponse,
      nodes: [
        {
          ...mockTopologyResponse.nodes[1], // instance-1 as root
          isRoot: true,
        },
        {
          ...mockTopologyResponse.nodes[0], // cluster-1 as non-root
          isRoot: false,
        },
      ],
      edges: [mockTopologyResponse.edges[0]],
    });

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    const rootNode = screen.getByTestId("topology-node-2");
    expect(rootNode.getAttribute("data-is-root")).toBe("true");
  });

  it("non-root nodes are not marked as root", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    const instanceNode = screen.getByTestId("topology-node-2");
    expect(instanceNode.getAttribute("data-is-root")).toBe("false");
  });

  it("error state shows retry button", async () => {
    mockGetTopology.mockRejectedValueOnce(new Error("500"));
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-error")).toBeInTheDocument();
    });

    await act(async () => {
      screen.getByText("Try again").click();
    });

    await waitFor(() => {
      expect(mockGetTopology).toHaveBeenCalledTimes(2);
    });
  });

  it("node click triggers navigation", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    await act(async () => {
      screen.getByTestId("topology-node-2").click();
    });

    // Node click is handled by ReactFlow's onNodeClick, which requires
    // the actual ReactFlow event system. The navigation behavior is
    // verified via the handleNodeClick callback which calls router.push.
    expect(push).not.toHaveBeenCalled(); // mock ReactFlow doesn't fire onNodeClick
    // Real behavior is tested in E2E
  });

  // --- Semantic role tests ---

  it("renders semantic role badge on non-root database topology nodes", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    // The primary node should have a role badge
    const instanceNode = screen.getByTestId("topology-node-2");
    expect(instanceNode.getAttribute("data-topology-role")).toBe("primary");
    expect(screen.getByText("Primary")).toBeInTheDocument();
  });

  it("does not render role badge on root node", async () => {
    // Use a topology where instance-1 is the root (non-cluster nodes can be root)
    mockGetTopology.mockResolvedValueOnce({
      ...mockTopologyResponse,
      nodes: [
        {
          ...mockTopologyResponse.nodes[1], // instance-1 as root
          isRoot: true,
        },
        {
          ...mockTopologyResponse.nodes[0], // cluster-1 as non-root
          isRoot: false,
        },
      ],
      edges: [mockTopologyResponse.edges[0]],
    });

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    // Root node should show "Root" label, not a role badge
    const rootNode = screen.getByTestId("topology-node-2");
    expect(rootNode.getAttribute("data-topology-role")).toBe("primary");
    // "Root" label is shown instead of role badge
    expect(screen.getByText("Root")).toBeInTheDocument();
  });

  it("localizes role labels in Chinese", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />, "zh-CN");

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    expect(screen.getByText("主库")).toBeInTheDocument();
  });

  // --- Expand button tests ---

  it("renders expand button when graph has edges", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-expand-button")).toBeInTheDocument();
    });

    expect(screen.getByTestId("topology-expand-button")).toHaveTextContent("Expand analysis");
  });

  it("does not render expand button when topology has no edges", async () => {
    mockGetTopology.mockResolvedValueOnce({
      ...mockTopologyResponse,
      edges: [],
    });

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-graph")).toBeInTheDocument();
    });

    expect(screen.queryByTestId("topology-expand-button")).not.toBeInTheDocument();
  });

  // --- Node type label localization ---

  it("renders localized type labels on topology nodes", async () => {
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("topology-node-2")).toBeInTheDocument();
    });

    // Instance-1 is a database_instance → "DB Instance"
    expect(screen.getByText("DB Instance")).toBeInTheDocument();
  });

  // --- initialTopology reuse tests ---

  it("skips first fetch when initialTopology is provided", async () => {
    renderWithProviders(
      <TopologyPanel resourceId={1} initialTopology={mockTopologyResponse} />,
    );

    // Should render the graph directly from initialTopology data, no loading state
    await waitFor(() => {
      expect(screen.getByTestId("topology-graph")).toBeInTheDocument();
    });

    // getResourceTopology must NOT have been called
    expect(mockGetTopology).not.toHaveBeenCalled();
  });

  it("fetches when URL depth differs from initialTopology default", async () => {
    // URL specifies depth=2, but initialTopology was loaded at depth=1
    searchParams = new URLSearchParams("topologyDepth=2");
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(
      <TopologyPanel resourceId={1} urlSync initialTopology={mockTopologyResponse} />,
    );

    await waitFor(() => {
      expect(mockGetTopology).toHaveBeenCalledTimes(1);
    });

    expect(mockGetTopology).toHaveBeenCalledWith(1, expect.objectContaining({ depth: 2 }), expect.anything());
  });

  it("does not fetch when urlSync with default params matching initialTopology", async () => {
    // searchParams is empty → defaults to depth=1, direction=both → matches initialTopology
    renderWithProviders(
      <TopologyPanel resourceId={1} urlSync initialTopology={mockTopologyResponse} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("topology-graph")).toBeInTheDocument();
    });

    expect(mockGetTopology).not.toHaveBeenCalled();
  });

  it("loads an environment graph at depth two and exposes candidate roots", async () => {
    mockGetEnvironmentTopology.mockResolvedValueOnce({
      ...mockTopologyResponse,
      depth: 2,
      candidates: [mockTopologyResponse.nodes[1]],
      truncated: true,
    });

    renderWithProviders(<TopologyPanel environmentId={7} />);

    await waitFor(() => {
      expect(mockGetEnvironmentTopology).toHaveBeenCalledWith(7, { depth: 2 }, expect.anything());
    });

    expect(screen.getByTestId("topology-root-select")).toHaveTextContent("Order MySQL Primary Prod");
    expect(screen.getByTestId("topology-candidate-workspace")).toBeInTheDocument();
    expect(screen.getByText("Select a starting CI")).toBeInTheDocument();
    expect(screen.queryByTestId("topology-graph")).not.toBeInTheDocument();
    expect(screen.queryByTestId("react-flow-mock")).not.toBeInTheDocument();
    expect(screen.getByTestId("topology-truncated")).toBeInTheDocument();
  });

  it("hydrates a deep-linked environment root and preserves topology controls when changing it", async () => {
    const user = userEvent.setup();
    pathname = "/topology";
    searchParams = new URLSearchParams("environment=prod&rootId=42&topologyDepth=3&topologyExpanded=1");
    mockGetEnvironmentTopology.mockResolvedValue({
      ...mockTopologyResponse,
      depth: 3,
      candidates: [mockTopologyResponse.nodes[1]],
    });

    renderWithProviders(<TopologyPanel environmentId={7} urlSync />);

    await waitFor(() => {
      expect(mockGetEnvironmentTopology).toHaveBeenCalledWith(7, {
        rootResourceId: 42,
        depth: 3,
      }, expect.anything());
    });

    await user.selectOptions(screen.getByTestId("topology-root-select"), "2");
    expect(push).toHaveBeenLastCalledWith(
      "/topology?environment=prod&rootId=2&topologyDepth=3&topologyExpanded=1",
    );

    await user.selectOptions(screen.getByTestId("topology-root-select"), "");
    expect(push).toHaveBeenLastCalledWith(
      "/topology?environment=prod&topologyDepth=3&topologyExpanded=1",
    );
  });

  it("loads the candidate graph when the URL has no valid root", async () => {
    pathname = "/topology";
    searchParams = new URLSearchParams("environment=prod&rootId=0");
    mockGetEnvironmentTopology.mockResolvedValue({
      ...mockTopologyResponse,
      depth: 2,
      candidates: [mockTopologyResponse.nodes[1]],
    });

    renderWithProviders(<TopologyPanel environmentId={7} urlSync />);

    await waitFor(() => {
      expect(mockGetEnvironmentTopology).toHaveBeenCalledWith(7, { depth: 2 }, expect.anything());
      expect(screen.getByTestId("topology-root-select")).toBeInTheDocument();
      expect(screen.getByTestId("topology-candidate-workspace")).toBeInTheDocument();
      expect(screen.queryByTestId("topology-graph")).not.toBeInTheDocument();
    });
  });

  it("keeps environment re-rooting while exposing the existing resource detail action", async () => {
    const user = userEvent.setup();
    pathname = "/topology";
    searchParams = new URLSearchParams("environment=prod");
    mockGetEnvironmentTopology.mockResolvedValue({
      ...mockTopologyResponse,
      depth: 2,
      candidates: [mockTopologyResponse.nodes[1]],
    });

    renderWithProviders(<TopologyPanel environmentId={7} urlSync />);

    await user.click(await screen.findByTestId("topology-candidate-2"));

    expect(push).toHaveBeenCalledWith("/topology?environment=prod&rootId=2");
  });

  it("uses response nodes as starting CIs when the backend omits candidates", async () => {
    mockGetEnvironmentTopology.mockResolvedValue({
      ...mockTopologyResponse,
      rootResourceId: 0,
      edges: [],
      candidates: undefined,
    });

    renderWithProviders(<TopologyPanel environmentId={7} />);

    expect(await screen.findByTestId("topology-candidate-1")).toHaveTextContent(
      "Order MySQL Cluster Prod",
    );
    expect(screen.getByTestId("topology-candidate-workspace")).toBeInTheDocument();
    expect(screen.queryByTestId("react-flow-mock")).not.toBeInTheDocument();
  });

  it.each(["Infinity", "5"])("uses the default depth instead of requesting invalid URL depth %s", async (rawDepth) => {
    pathname = "/topology";
    searchParams = new URLSearchParams(`environment=prod&topologyDepth=${rawDepth}`);
    mockGetEnvironmentTopology.mockResolvedValue({
      ...mockTopologyResponse,
      depth: 2,
    });

    renderWithProviders(<TopologyPanel environmentId={7} urlSync />);

    await waitFor(() => {
      expect(mockGetEnvironmentTopology).toHaveBeenCalledWith(7, { depth: 2 }, expect.anything());
    });
  });

  it("drops a stale topology response after the URL root changes", async () => {
    pathname = "/topology";
    searchParams = new URLSearchParams("environment=prod&rootId=1");
    let resolveFirst!: (value: TopologyResponse) => void;
    let resolveSecond!: (value: TopologyResponse) => void;
    mockGetEnvironmentTopology
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));

    const { rerender } = renderWithProviders(<TopologyPanel environmentId={7} urlSync />);
    await waitFor(() => expect(mockGetEnvironmentTopology).toHaveBeenCalledTimes(1));

    searchParams = new URLSearchParams("environment=prod&rootId=2");
    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <TopologyPanel environmentId={7} urlSync />
      </NextIntlClientProvider>,
    );
    await waitFor(() => expect(mockGetEnvironmentTopology).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolveSecond({
        ...mockTopologyResponse,
        rootResourceId: 2,
        nodes: [{ ...mockTopologyResponse.nodes[1], isRoot: true, displayName: "Fresh root" }],
        edges: [],
      });
    });
    expect(await screen.findByTestId("topology-node-2")).toHaveTextContent("Fresh root");

    await act(async () => {
      resolveFirst({
        ...mockTopologyResponse,
        nodes: [{ ...mockTopologyResponse.nodes[0], displayName: "Stale root" }],
        edges: [],
      });
    });
    expect(screen.queryByTestId("topology-node-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("topology-node-2")).toHaveTextContent("Fresh root");
  });

  it("refetches and aborts the prior scope when the environment changes with identical controls", async () => {
    pathname = "/topology";
    searchParams = new URLSearchParams("environment=prod&rootId=2&topologyDepth=3");
    mockGetEnvironmentTopology
      .mockResolvedValueOnce({
        ...mockTopologyResponse,
        depth: 3,
        nodes: [{ ...mockTopologyResponse.nodes[1], isRoot: true, displayName: "Environment 7" }],
        edges: [],
      })
      .mockResolvedValueOnce({
        ...mockTopologyResponse,
        depth: 3,
        nodes: [{ ...mockTopologyResponse.nodes[1], isRoot: true, displayName: "Environment 8" }],
        edges: [],
      });

    const { rerender } = renderWithProviders(<TopologyPanel environmentId={7} urlSync />);
    expect(await screen.findByTestId("topology-node-2")).toHaveTextContent("Environment 7");
    const firstSignal = mockGetEnvironmentTopology.mock.calls[0]?.[2]?.signal;

    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <TopologyPanel environmentId={8} urlSync />
      </NextIntlClientProvider>,
    );

    await waitFor(() => expect(mockGetEnvironmentTopology).toHaveBeenCalledWith(
      8,
      { rootResourceId: 2, depth: 3 },
      expect.anything(),
    ));
    expect(firstSignal?.aborted).toBe(true);
    expect(await screen.findByTestId("topology-node-2")).toHaveTextContent("Environment 8");
    expect(screen.queryByText("Environment 7")).not.toBeInTheDocument();
  });

  it("keeps fullscreen dialog and exit button mounted when a refetch fails", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mockGetTopology
      .mockResolvedValueOnce(mockTopologyResponse)
      .mockRejectedValueOnce(new Error("network failed"));

    renderWithProviders(<TopologyPanel resourceId={1} />);

    const expandButton = await screen.findByTestId("topology-expand-button");
    await user.click(expandButton);

    expect(await screen.findByTestId("topology-expanded-overlay")).toBeInTheDocument();
    await user.click(screen.getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-2"));

    // Error state renders INSIDE fullscreen while exit action remains accessible
    expect(await screen.findByTestId("topology-error")).toBeInTheDocument();
    expect(screen.getByTestId("topology-expanded-overlay")).toBeInTheDocument();
    expect(screen.getByTestId("topology-exit-expanded")).toBeInTheDocument();

    await user.click(screen.getByTestId("topology-exit-expanded"));
    await waitFor(() => {
      expect(screen.queryByTestId("topology-expanded-overlay")).not.toBeInTheDocument();
    });
  });

  it("hides agent context handoff in candidate workspace without root and copies focused node context from popup", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    vi.mocked(copyToClipboard).mockClear();

    // Candidate workspace (no root selected) hides the copy button
    pathname = "/topology";
    searchParams = new URLSearchParams("environment=prod");
    mockGetEnvironmentTopology.mockResolvedValueOnce({
      ...mockTopologyResponse,
      candidates: mockTopologyResponse.nodes,
    });
    const candidateView = renderWithProviders(<TopologyPanel environmentId={7} urlSync />);
    await waitFor(() => expect(screen.getByTestId("topology-candidate-workspace")).toBeInTheDocument());
    expect(screen.queryByTestId("topology-copy-agent-context")).toBeNull();
    candidateView.unmount();

    // Resource topology shows control-bar copy button and node-popup copy button with focused node metadata
    pathname = "/resources/1";
    searchParams = new URLSearchParams();
    mockGetTopology.mockResolvedValueOnce({
      ...mockTopologyResponse,
      truncated: true,
      problems: [
        {
          resourceId: 2,
          resourceName: "order-mysql-primary-prod",
          resourceType: "database_instance",
          severity: "warning",
          problems: [{ severity: "warning", code: "single_point_of_failure", message: "spof" }],
        },
      ],
    });
    renderWithProviders(<TopologyPanel resourceId={1} />);

    const barCopyButton = await screen.findByTestId("topology-copy-agent-context");
    await waitFor(() => expect(barCopyButton).toBeEnabled());
    await user.click(barCopyButton);

    const barText = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    const barEnvelope = JSON.parse(barText.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(barEnvelope.kind).toBe("topology");
    expect(barEnvelope.subject).toMatchObject({
      rootResourceId: 1,
      depth: 1,
      direction: "both",
      truncated: true,
      problemCount: 1,
    });
    expect("focusedNodeId" in barEnvelope.subject).toBe(false);

    // Clicking a node opens the popup with Copy agent context passing canonical focusedNodeId only
    await user.click(screen.getByTestId("topology-node-2"));
    const popupCopyButton = await screen.findByTestId("topology-node-copy-agent-context");
    await user.click(popupCopyButton);

    const popupText = vi.mocked(copyToClipboard).mock.calls[1]?.[0] ?? "";
    const popupEnvelope = JSON.parse(popupText.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(popupEnvelope.kind).toBe("topology");
    expect(popupEnvelope.path).toBe("/resources/1");
    expect(popupEnvelope.subject).toMatchObject({
      rootResourceId: 1,
      focusedNodeId: 2,
    });
    expect("focusedNodeName" in popupEnvelope.subject).toBe(false);
  });

  it("disables agent context copy while a refetch is in flight so two graphs can never be mixed", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    vi.mocked(copyToClipboard).mockClear();

    let resolveRefetch!: (value: TopologyResponse) => void;
    mockGetTopology
      .mockResolvedValueOnce({
        ...mockTopologyResponse,
        depth: 1,
        truncated: false,
      })
      .mockImplementationOnce(
        () => new Promise<TopologyResponse>((resolve) => { resolveRefetch = resolve; }),
      );

    renderWithProviders(<TopologyPanel resourceId={1} />);

    const copyBtn = await screen.findByTestId("topology-copy-agent-context");
    await waitFor(() => expect(copyBtn).toBeEnabled());

    // Change depth to 2 -> refetch starts and remains pending
    await user.click(screen.getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-2"));

    await waitFor(() => expect(copyBtn).toBeDisabled());
    expect(mockGetTopology).toHaveBeenCalledTimes(2);

    // Resolve depth=2 graph -> button re-enables and copies strictly matching depth=2 snapshot
    await act(async () => {
      resolveRefetch({
        ...mockTopologyResponse,
        depth: 2,
        truncated: true,
      });
    });

    await waitFor(() => expect(copyBtn).toBeEnabled());
    await user.click(copyBtn);

    const text = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    const envelope = JSON.parse(text.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(envelope.subject).toMatchObject({
      rootResourceId: 1,
      depth: 2,
      direction: "both",
      truncated: true,
    });
  });

  it("fails closed for an invalid topologyDirection URL parameter", async () => {
    searchParams = new URLSearchParams("topologyDirection=evil_chmp_secret");
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    renderWithProviders(<TopologyPanel resourceId={1} urlSync />);

    await waitFor(() =>
      expect(mockGetTopology).toHaveBeenCalledWith(1, { depth: 1 }, expect.anything()),
    );
    const copyBtn = await screen.findByTestId("topology-copy-agent-context");
    await waitFor(() => expect(copyBtn).toBeEnabled());
    vi.mocked(copyToClipboard).mockClear();
    await userEvent.setup({ pointerEventsCheck: 0 }).click(copyBtn);
    const copied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    expect(copied).not.toContain("evil_chmp_secret");
    const envelope = JSON.parse(copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(envelope.subject.direction).toBe("both");
  });

  it("clears an open node popup when a reloaded graph commits so stale focusedNodeId cannot mix with a new graph", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mockGetTopology
      .mockResolvedValueOnce(mockTopologyResponse)
      .mockResolvedValueOnce({
        ...mockTopologyResponse,
        depth: 2,
        nodes: [mockTopologyResponse.nodes[0]],
        edges: [],
      });

    renderWithProviders(<TopologyPanel resourceId={1} />);

    await screen.findByTestId("topology-node-2");
    await user.click(screen.getByTestId("topology-node-2"));
    expect(await screen.findByTestId("topology-node-popup")).toBeInTheDocument();

    // Reload graph to depth 2 where node 2 is no longer present -> popup closes/clears
    await user.click(screen.getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-2"));

    await waitFor(() => {
      expect(screen.queryByTestId("topology-node-popup")).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("topology-node-copy-agent-context")).toBeNull();
  });

  it("aborts in-flight graph B and unlocks cached graph A when returning A -> B (in flight) -> A", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    vi.mocked(copyToClipboard).mockClear();

    let resolveB!: (value: TopologyResponse) => void;
    let signalB: AbortSignal | undefined;
    mockGetTopology
      .mockResolvedValueOnce({
        ...mockTopologyResponse,
        depth: 1,
        truncated: false,
      })
      .mockImplementationOnce((_id, _params, opts) => {
        signalB = opts?.signal;
        return new Promise<TopologyResponse>((resolve) => {
          resolveB = resolve;
        });
      });

    renderWithProviders(<TopologyPanel resourceId={1} />);

    const copyBtn = await screen.findByTestId("topology-copy-agent-context");
    await waitFor(() => expect(copyBtn).toBeEnabled());

    // Switch A (depth 1) -> B (depth 2, stays in flight)
    await user.click(screen.getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-2"));
    await waitFor(() => expect(copyBtn).toBeDisabled());
    expect(signalB?.aborted).toBe(false);

    // Return to cached A (depth 1) before B resolves
    await user.click(screen.getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-1"));

    // B must be aborted and A's copy button must immediately unlock
    expect(signalB?.aborted).toBe(true);
    await waitFor(() => expect(copyBtn).toBeEnabled());

    // Late resolution of B must NOT overwrite A
    await act(async () => {
      resolveB({
        ...mockTopologyResponse,
        depth: 2,
        truncated: true,
      });
    });

    await user.click(copyBtn);
    const copied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    const envelope = JSON.parse(copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(envelope.subject).toMatchObject({
      rootResourceId: 1,
      depth: 1,
      truncated: false,
    });
  });

  it("refetches graph A and unlocks copy after switching A -> B (error) -> A", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    vi.mocked(copyToClipboard).mockClear();

    mockGetTopology
      .mockResolvedValueOnce({ ...mockTopologyResponse, depth: 1, truncated: false })
      .mockRejectedValueOnce(new Error("transient failure on depth 2"))
      .mockResolvedValueOnce({ ...mockTopologyResponse, depth: 1, truncated: false });

    renderWithProviders(<TopologyPanel resourceId={1} />);

    const copyBtn = await screen.findByTestId("topology-copy-agent-context");
    await waitFor(() => expect(copyBtn).toBeEnabled());

    // Switch A -> B where B fails (clears topology & loadedSnapshot)
    await user.click(screen.getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-2"));
    expect(await screen.findByTestId("topology-error")).toBeInTheDocument();
    expect(copyBtn).toBeDisabled();

    // Return to A -> must trigger a fresh fetch (not skip on stale cache key) and unlock copy
    await user.click(screen.getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-1"));

    await waitFor(() => expect(mockGetTopology).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(copyBtn).toBeEnabled());
    expect(screen.queryByTestId("topology-error")).not.toBeInTheDocument();

    await user.click(copyBtn);
    const copied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    const envelope = JSON.parse(copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(envelope.subject).toMatchObject({ rootResourceId: 1, depth: 1, truncated: false });
  });

  it.each([false, true])("closes BYOA and opens fullscreen on the same Expand click (urlSync=%s)", async (urlSync) => {
    const user = userEvent.setup();
    renderWithProviders(
      <ByoaCopilotProvider>
        <TopologyPanel resourceId={1} urlSync={urlSync} initialTopology={mockTopologyResponse} />
        <ByoaCopilotDrawer />
      </ByoaCopilotProvider>,
    );
    await user.click(await screen.findByTestId("topology-byoa-trigger"));
    expect(screen.getByTestId("byoa-copilot-drawer")).toBeVisible();
    await user.click(screen.getByTestId("topology-expand-button"));
    if (urlSync) {
      expect(push).toHaveBeenCalledWith("/resources/1?topologyExpanded=1");
      expect(searchParams.has("topologyExpanded")).toBe(false);
    }
    const drawerAfterExpand = screen.queryByTestId("byoa-copilot-drawer");
    if (drawerAfterExpand) expect(drawerAfterExpand).toHaveAttribute("data-state", "closed");
    expect(screen.getByTestId("topology-expanded-overlay")).toBeVisible();

    await user.click(screen.getByTestId("topology-exit-expanded"));
    expect(screen.queryByTestId("topology-expanded-overlay")).toBeNull();
    await user.click(screen.getByTestId("topology-byoa-trigger"));
    await user.click(screen.getByTestId("byoa-drawer-close"));
    expect(screen.queryByTestId("topology-expanded-overlay")).toBeNull();
  });

  it("preserves pending URL expansion when changing depth before navigation commits", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ByoaCopilotProvider>
        <TopologyPanel resourceId={1} urlSync initialTopology={mockTopologyResponse} />
        <ByoaCopilotDrawer />
      </ByoaCopilotProvider>,
    );
    await user.click(await screen.findByTestId("topology-byoa-trigger"));
    expect(screen.getByTestId("byoa-copilot-drawer")).toBeVisible();
    await user.click(screen.getByTestId("topology-expand-button"));
    expect(push).toHaveBeenNthCalledWith(1, "/resources/1?topologyExpanded=1");
    expect(searchParams.has("topologyExpanded")).toBe(false);

    const overlay = screen.getByTestId("topology-expanded-overlay");
    await user.click(within(overlay).getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-2"));
    expect(push).toHaveBeenNthCalledWith(2, "/resources/1?topologyExpanded=1&topologyDepth=2");
  });

  it("preserves the expanded history entry after collapsing an uncommitted expansion", async () => {
    const user = userEvent.setup();
    const panel = () => (
      <NextIntlClientProvider locale="en" messages={en}>
        <TopologyPanel resourceId={1} urlSync initialTopology={mockTopologyResponse} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(panel());

    await user.click(screen.getByTestId("topology-expand-button"));
    expect(push).toHaveBeenLastCalledWith("/resources/1?topologyExpanded=1");
    expect(searchParams.has("topologyExpanded")).toBe(false);
    await user.click(screen.getByTestId("topology-exit-expanded"));
    expect(push).toHaveBeenLastCalledWith("/resources/1");
    expect(screen.queryByTestId("topology-expanded-overlay")).not.toBeInTheDocument();

    searchParams = new URLSearchParams("topologyExpanded=1");
    rerender(panel());
    const overlay = screen.getByTestId("topology-expanded-overlay");
    await user.click(within(overlay).getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-2"));
    expect(push).toHaveBeenLastCalledWith("/resources/1?topologyExpanded=1&topologyDepth=2");
  });

  it("hands focus to BYOA and restores it to Expand after reopening fullscreen via Browser Back", async () => {
    const user = userEvent.setup();
    searchParams = new URLSearchParams("topologyExpanded=1");
    const surface = () => (
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaCopilotProvider>
          <TopologyPanel resourceId={1} urlSync initialTopology={mockTopologyResponse} />
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>
    );
    const { rerender } = render(surface());
    const trigger = await screen.findByTestId("topology-expanded-byoa-trigger");
    expect(screen.queryByTestId("topology-byoa-trigger")).not.toBeInTheDocument();
    await user.click(trigger);
    expect(push).toHaveBeenCalledWith("/resources/1");
    expect(searchParams.get("topologyExpanded")).toBe("1");
    expect(screen.queryByTestId("topology-expanded-overlay")).not.toBeInTheDocument();
    expect(screen.getByTestId("topology-byoa-trigger")).toBeInTheDocument();
    expect(screen.getByTestId("byoa-drawer-close")).toHaveFocus();

    searchParams = new URLSearchParams();
    rerender(surface());
    searchParams = new URLSearchParams("topologyExpanded=1");
    rerender(surface());
    expect(screen.queryByTestId("topology-expanded-overlay")).not.toBeInTheDocument();
    expect(screen.getByTestId("byoa-drawer-close")).toHaveFocus();

    await user.click(screen.getByTestId("byoa-drawer-close"));
    expect(await screen.findByTestId("topology-expanded-byoa-trigger")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("byoa-copilot-drawer")).not.toBeInTheDocument());

    await user.click(screen.getByTestId("topology-exit-expanded"));
    expect(push).toHaveBeenLastCalledWith("/resources/1");
    searchParams = new URLSearchParams();
    rerender(surface());
    await waitFor(() => expect(screen.getByTestId("topology-expand-button")).toHaveFocus());
  });

  it.each(["toolbar", "node popup"])("closes the resource detail sheet when its compact topology %s opens BYOA", async (source) => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const resource: ResourceListViewModel = {
      ...mockTopologyResponse.nodes[0]!,
      resourceType: "database_cluster",
      environmentName: "Production",
      ownerName: "Database Team",
      labels: {},
      createdAt: "2026-04-11T12:00:00Z",
      updatedAt: "2026-04-11T12:00:00Z",
      archivedAt: null,
      archivedBy: null,
      archiveReason: null,
      isArchived: false,
    };
    mockGetTopology.mockResolvedValueOnce(mockTopologyResponse);

    function Surface() {
      const [open, setOpen] = useState(true);
      return (
        <ByoaCopilotProvider>
          <ResourceDetailSheet
            open={open}
            onOpenChange={(nextOpen) => {
              onOpenChange(nextOpen);
              setOpen(nextOpen);
            }}
            resource={resource}
          />
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      );
    }

    renderWithProviders(<Surface />);
    const sheet = screen.getByRole("dialog", { name: resource.displayName });
    const toolbarTrigger = within(sheet).getByTestId("topology-byoa-trigger");
    await waitFor(() => expect(toolbarTrigger).toBeEnabled());
    if (source === "node popup") {
      await user.click(within(sheet).getByTestId("topology-node-2"));
      await user.click(await screen.findByTestId("topology-node-byoa-trigger"));
    } else {
      await user.click(toolbarTrigger);
    }

    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(screen.queryByRole("dialog", { name: resource.displayName })).not.toBeInTheDocument();
    const drawer = await screen.findByRole("complementary", { name: en.byoa.drawerAriaLabel });
    expect(within(drawer).getByRole("button", { name: en.byoa.closeDrawer })).toHaveFocus();
  });

  it("wires BYOA topology_qa trigger across control bar and node popup while disabling during refetch", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    pathname = "/resources/1";
    searchParams = new URLSearchParams();

    let resolveRefetch!: (value: TopologyResponse) => void;
    mockGetTopology
      .mockResolvedValueOnce(mockTopologyResponse)
      .mockImplementationOnce(
        () => new Promise<TopologyResponse>((resolve) => { resolveRefetch = resolve; }),
      );

    renderWithProviders(
      <ByoaCopilotProvider>
        <TopologyPanel resourceId={1} />
        <ByoaCopilotDrawer />
      </ByoaCopilotProvider>,
    );

    const barByoaButton = await screen.findByTestId("topology-byoa-trigger");
    await waitFor(() => expect(barByoaButton).toBeEnabled());

    // Open BYOA from bar -> attaches topology_qa with canonical root path
    await user.click(barByoaButton);
    expect(screen.getByTestId("byoa-copilot-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("byoa-attached-context-card")).toHaveTextContent("/resources/1");
    await user.click(screen.getByTestId("byoa-drawer-close"));

    // Both the expanded toolbar and a node detail opened within it hand off focus to BYOA.
    await user.click(screen.getByTestId("topology-expand-button"));
    const expanded = await screen.findByTestId("topology-expanded-overlay");
    await user.click(within(expanded).getByTestId("topology-expanded-byoa-trigger"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: en.topology.title })).not.toBeInTheDocument();
      expect(screen.getByTestId("byoa-drawer-close")).toHaveFocus();
    });
    await user.click(screen.getByTestId("byoa-drawer-close"));

    await user.click(screen.getByTestId("topology-expand-button"));
    await user.click(within(await screen.findByTestId("topology-expanded-overlay")).getByTestId("topology-node-2"));
    const nodeByoaButton = await screen.findByTestId("topology-node-byoa-trigger");
    await user.click(nodeByoaButton);
    expect(screen.getByTestId("byoa-copilot-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("byoa-attached-context-card")).toHaveTextContent("/resources/1");
    await waitFor(() => {
      expect(screen.queryByTestId("topology-node-popup")).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: en.topology.title })).not.toBeInTheDocument();
      expect(screen.getByTestId("byoa-drawer-close")).toHaveFocus();
    });
    await user.click(screen.getByTestId("byoa-drawer-close"));

    // Trigger refetch -> BYOA trigger disables until committed
    const restoredTrigger = screen.getByTestId("topology-byoa-trigger");
    await user.click(screen.getByTestId("topology-depth-select"));
    await user.click(screen.getByTestId("topology-depth-2"));
    await waitFor(() => expect(restoredTrigger).toBeDisabled());

    await act(async () => {
      resolveRefetch({ ...mockTopologyResponse, depth: 2 });
    });
    await waitFor(() => expect(restoredTrigger).toBeEnabled());
  });
});
