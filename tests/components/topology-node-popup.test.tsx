import { useRef, useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import { act, render, screen, waitFor } from "@testing-library/react";import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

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
      <textarea id="byoa-prompt-input" aria-label="BYOA prompt" />
      <button type="button" id="byoa-drawer-close">Close BYOA</button>
      <svg><g tabIndex={0} aria-label="topology edge" /></svg>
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

  it.each(["prompt input", "closing popup", "document body"])(
    "restores focus appropriately when %s has focus during the handoff",
    async (where) => {
      const clientRects = vi.spyOn(HTMLElement.prototype, "getClientRects")
        .mockReturnValue({ length: 1 } as DOMRectList);
      const user = userEvent.setup();
      try {
        render(
          <NextIntlClientProvider locale="en" messages={en}>
            <Surface />
          </NextIntlClientProvider>,
        );
        const popup = await screen.findByTestId("topology-node-popup");
        const prompt = screen.getByLabelText("BYOA prompt");
        const drawerClose = document.getElementById("byoa-drawer-close");
        const exit = Promise.withResolvers<void>();
        popup.getAnimations = () => [{ finished: exit.promise } as unknown as Animation];

        await user.click(screen.getByTestId("topology-node-byoa-trigger"));
        await waitFor(() => expect(popup).toHaveAttribute("inert"));
        const target = where === "prompt input" ? prompt : where === "closing popup" ? popup : document.body;
        act(() => {
          if (target === document.body && document.activeElement instanceof HTMLElement) document.activeElement.blur();
          else target.focus();
        });
        expect(target).toHaveFocus();

        exit.resolve();
        await waitFor(() => expect(popup).not.toBeInTheDocument());
        expect(where === "prompt input" ? prompt : drawerClose).toHaveFocus();
      } finally {
        clientRects.mockRestore();
      }
    },
  );

  it("keeps focus on a focusable SVG edge during the handoff exit", async () => {
    const clientRects = vi.spyOn(HTMLElement.prototype, "getClientRects")
      .mockReturnValue({ length: 1 } as DOMRectList);
    const user = userEvent.setup();
    try {
      render(
        <NextIntlClientProvider locale="en" messages={en}>
          <Surface />
        </NextIntlClientProvider>,
      );
      const popup = await screen.findByTestId("topology-node-popup");
      const exit = Promise.withResolvers<void>();
      popup.getAnimations = () => [{ finished: exit.promise } as unknown as Animation];

      await user.click(screen.getByTestId("topology-node-byoa-trigger"));
      await waitFor(() => expect(popup).toHaveAttribute("inert"));
      const edge = screen.getByLabelText("topology edge");
      act(() => edge.focus());
      expect(edge).toHaveFocus();

      exit.resolve();
      await waitFor(() => expect(popup).not.toBeInTheDocument());
      expect(edge).toHaveFocus();
      expect(document.getElementById("byoa-drawer-close")).not.toHaveFocus();
    } finally {
      clientRects.mockRestore();
    }
  });
});
