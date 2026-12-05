import { useRef, useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { TopologyNodePopup } from "@/components/blocks/topology/topology-node-popup";
import { buildTopologyContext } from "@/lib/agent-context";
import en from "@/messages/en.json";

const node = {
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
  replicationDepth: 1,
  label: "Order MySQL Primary Prod",
  layerBand: "Replication",
} satisfies React.ComponentProps<typeof TopologyNodePopup>["data"];

function Surface() {
  const [open, setOpen] = useState(true);
  const returnFocusRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button" ref={returnFocusRef}>Graph node</button>
      <button type="button" id="byoa-drawer-close">Close BYOA</button>
      <TopologyNodePopup
        open={open}
        data={node}
        position={{ x: 10, y: 10 }}
        returnFocusRef={returnFocusRef}
        onClose={() => setOpen(false)}
        onNavigate={() => {}}
        getRoleLabel={() => null}
        getTypeLabel={(resourceType) => resourceType}
        buildAgentContext={() => buildTopologyContext({ rootResourceId: 1, focusedNodeId: node.id, depth: 1 })}
      />
      <button type="button" onClick={() => setOpen(true)}>Reopen popup</button>
    </>
  );
}

describe("TopologyNodePopup", () => {
  it("returns focus to the graph node when reopened during a pending BYOA handoff exit", async () => {
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <Surface />
      </NextIntlClientProvider>,
    );
    const popup = await screen.findByTestId("topology-node-popup");
    const exit = Promise.withResolvers<void>();
    popup.getAnimations = () => [{ finished: exit.promise } as unknown as Animation];

    await user.click(screen.getByTestId("topology-node-byoa-trigger"));
    await waitFor(() => expect(screen.getByTestId("topology-node-popup")).toHaveAttribute("inert"));

    await user.click(screen.getByRole("button", { name: "Reopen popup" }));
    const reopened = await screen.findByTestId("topology-node-popup");
    expect(reopened).not.toHaveAttribute("inert");
    reopened.getAnimations = () => [];

    await user.click(screen.getByTestId("topology-node-popup-close"));
    await waitFor(() => expect(screen.queryByTestId("topology-node-popup")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Graph node" })).toHaveFocus();
    expect(document.getElementById("byoa-drawer-close")).not.toHaveFocus();
    exit.resolve();
  });
});
