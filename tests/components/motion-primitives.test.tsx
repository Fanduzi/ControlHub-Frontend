import fs from "node:fs";
import path from "node:path";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { CopyMorphIcon, IconMorph } from "@/components/motion/icon-morph";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { StatusBanner } from "@/components/motion/status-banner";
import { useLatchedValue } from "@/hooks/use-latched-value";

function LatchedHarness({
  value,
  open,
}: {
  value: string | null;
  open: boolean;
}) {
  const [latched, clear] = useLatchedValue(value, open);
  return (
    <div>
      <span data-testid="latched">{latched ?? "empty"}</span>
      <button type="button" onClick={clear}>
        clear
      </button>
    </div>
  );
}

describe("Motion system primitives and CSS contracts", () => {
  it("StablePendingLabel preserves accessible name without layout-shifting swap", () => {
    const { rerender } = render(
      <button type="button">
        <StablePendingLabel
          pending={false}
          idle="Save investigation"
          pendingLabel="Saving…"
        />
      </button>,
    );

    expect(
      screen.getByRole("button", { name: "Save investigation" }),
    ).toBeInTheDocument();

    rerender(
      <button type="button" disabled>
        <StablePendingLabel
          pending={true}
          idle="Save investigation"
          pendingLabel="Saving…"
        />
      </button>,
    );

    expect(screen.getByRole("button", { name: "Saving…" })).toBeInTheDocument();
  });

  it("IconMorph and CopyMorphIcon reflect active transition state cleanly", () => {
    const { container, rerender } = render(
      <CopyMorphIcon copied={false} />,
    );
    const morph = container.querySelector('[data-slot="icon-morph"]');
    expect(morph).toHaveAttribute("data-active", "false");

    rerender(<CopyMorphIcon copied={true} />);
    expect(morph).toHaveAttribute("data-active", "true");

    const custom = render(
      <IconMorph active idleIcon={<span>a</span>} activeIcon={<span>b</span>} />,
    );
    expect(
      custom.container.querySelector('[data-slot="icon-morph"]'),
    ).toHaveAttribute("data-active", "true");
  });

  it("CollapsibleMotion marks closed content aria-hidden and inert", () => {
    const { container, rerender } = render(
      <CollapsibleMotion open={false}>
        <button type="button">Hidden action</button>
      </CollapsibleMotion>,
    );

    const wrapper = container.querySelector('[data-slot="collapsible-motion"]');
    expect(wrapper).toHaveAttribute("data-open", "false");
    expect(wrapper).toHaveAttribute("aria-hidden", "true");
    expect(wrapper).toHaveAttribute("inert");

    rerender(
      <CollapsibleMotion open={true}>
        <button type="button">Visible action</button>
      </CollapsibleMotion>,
    );
    expect(wrapper).toHaveAttribute("data-open", "true");
    expect(wrapper).not.toHaveAttribute("aria-hidden");
    expect(wrapper).not.toHaveAttribute("inert");
  });

  it("StatusBanner sets semantic live region roles per variant", () => {
    const { rerender } = render(
      <StatusBanner variant="success">Saved successfully</StatusBanner>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Saved successfully");

    rerender(<StatusBanner variant="error">Request failed</StatusBanner>);
    expect(screen.getByRole("alert")).toHaveTextContent("Request failed");
  });

  it("SlidingSegmentedControl renders group role and segment children cleanly", () => {
    render(
      <SlidingSegmentedControl activeKey="a" role="group" aria-label="Modes">
        <button type="button" data-segment-key="a" aria-pressed="true">
          Mode A
        </button>
        <button type="button" data-segment-key="b" aria-pressed="false">
          Mode B
        </button>
      </SlidingSegmentedControl>,
    );

    expect(screen.getByRole("group", { name: "Modes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mode A" })).toBeInTheDocument();
  });

  it("useLatchedValue retains last non-null value during exit until cleared", () => {
    const { rerender } = render(<LatchedHarness value="policy-1" open={true} />);
    expect(screen.getByTestId("latched")).toHaveTextContent("policy-1");

    // Closing overlay clears parent prop, latched value stays alive for exit animation
    rerender(<LatchedHarness value={null} open={false} />);
    expect(screen.getByTestId("latched")).toHaveTextContent("policy-1");

    act(() => {
      screen.getByRole("button", { name: "clear" }).click();
    });
    expect(screen.getByTestId("latched")).toHaveTextContent("empty");
  });

  it("enforces zero transition-all in components/ui and reduced-motion rules in globals.css", () => {
    const root = process.cwd();
    const uiDir = path.join(root, "components", "ui");
    const uiFiles = fs
      .readdirSync(uiDir)
      .filter((file) => file.endsWith(".tsx"));

    for (const file of uiFiles) {
      const content = fs.readFileSync(path.join(uiDir, file), "utf8");
      expect(
        content,
        `components/ui/${file} must not use layout-thrashing transition-all`,
      ).not.toMatch(/\btransition-all\b/);
    }

    const globalsCss = fs.readFileSync(
      path.join(root, "app", "globals.css"),
      "utf8",
    );
    expect(globalsCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(globalsCss).toContain("transition-property: opacity, translate;");
    expect(globalsCss).toContain("--ease-out-fluid:");
    expect(globalsCss).toContain("--motion-exit-standard:");
  });
});
