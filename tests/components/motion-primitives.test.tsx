import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import en from "@/messages/en.json";
import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { CopyMorphIcon, IconMorph } from "@/components/motion/icon-morph";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { StatusBanner } from "@/components/motion/status-banner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { SchemaCatalog } from "@/lib/schema-catalog";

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

  it("SlidingSegmentedControl remeasures indicator when a sibling resizes without container resize", () => {
    const observed = new Map<Element, ResizeObserverOptions | undefined>();
    let resizeCallback: ResizeObserverCallback | null = null;
    const OriginalRO = globalThis.ResizeObserver;

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe(target: Element, options?: ResizeObserverOptions) {
        observed.set(target, options);
      }
      unobserve(target: Element) {
        observed.delete(target);
      }
      disconnect() {
        observed.clear();
      }
    }

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    try {
      const { container } = render(
        <SlidingSegmentedControl activeKey="b" role="group" aria-label="Modes">
          <button type="button" data-segment-key="a" aria-pressed="false">
            Mode A
          </button>
          <button type="button" data-segment-key="b" aria-pressed="true">
            Mode B
          </button>
        </SlidingSegmentedControl>,
      );

      const group = container.querySelector<HTMLElement>('[data-slot="sliding-segmented-control"]')!;
      const segA = container.querySelector<HTMLElement>('[data-segment-key="a"]')!;
      const segB = container.querySelector<HTMLElement>('[data-segment-key="b"]')!;
      let leftB = 42;
      Object.defineProperty(segB, "offsetLeft", { get: () => leftB, configurable: true });
      Object.defineProperty(segB, "offsetTop", { get: () => 2, configurable: true });
      Object.defineProperty(segB, "offsetWidth", { get: () => 60, configurable: true });
      Object.defineProperty(segB, "offsetHeight", { get: () => 28, configurable: true });

      // Container and both segment elements are observed with border-box, while the indicator itself is excluded
      expect(observed.get(group)).toEqual({ box: "border-box" });
      expect(observed.get(segA)).toEqual({ box: "border-box" });
      expect(observed.get(segB)).toEqual({ box: "border-box" });

      act(() => {
        resizeCallback?.([], {} as ResizeObserver);
      });
      const indicator = container.querySelector<HTMLElement>('[data-slot="sliding-segmented-indicator"]')!;
      expect(indicator).toBeInTheDocument();
      expect(observed.has(indicator)).toBe(false);
      expect(indicator.style.translate).toBe("42px 2px");

      // Sibling A grows inside a fixed-width wrapper, shifting B from 42px -> 82px
      leftB = 82;
      act(() => {
        resizeCallback?.([], {} as ResizeObserver);
      });
      expect(indicator.style.translate).toBe("82px 2px");
    } finally {
      globalThis.ResizeObserver = OriginalRO;
    }
  });

  it("AlertDialog stays inert while exit animation is held open and cannot invoke Confirm", async () => {
    const onConfirm = vi.fn();
    const { rerender } = render(
      <AlertDialog open={true} onOpenChange={() => {}}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete item</AlertDialogTitle>
            <AlertDialogDescription>Confirm deletion</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const popup = document.querySelector<HTMLElement>('[data-slot="alert-dialog-content"]')!;
    expect(popup).toBeInTheDocument();
    expect(popup).not.toHaveAttribute("inert");

    // Hold Base UI's exit animation open so the popup remains mounted during exit
    let resolveExit!: () => void;
    const exitFinished = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });
    const getAnimationsSpy = vi.fn(() => [{ finished: exitFinished } as unknown as Animation]);
    popup.getAnimations = getAnimationsSpy;

    rerender(
      <AlertDialog open={false} onOpenChange={() => {}}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete item</AlertDialogTitle>
            <AlertDialogDescription>Confirm deletion</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    // Flush animation frames so Base UI actually polls getAnimations() before asserting
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });

    expect(getAnimationsSpy).toHaveBeenCalled();
    const exitingPopup = document.querySelector<HTMLElement>('[data-slot="alert-dialog-content"]');
    expect(exitingPopup).toBeInTheDocument();
    expect(exitingPopup).toHaveAttribute("inert");
    expect(onConfirm).not.toHaveBeenCalled();

    // Releasing the exit animation unmounts the popup cleanly
    resolveExit();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    expect(document.querySelector('[data-slot="alert-dialog-content"]')).not.toBeInTheDocument();
  });

  it("uncontrolled Dialog stays interactive when onOpenChange cancels dismissal", () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <Dialog
          defaultOpen={true}
          onOpenChange={(nextOpen, details) => {
            if (!nextOpen) details.cancel();
          }}
        >
          <DialogContent>
            <DialogTitle>Protected dialog</DialogTitle>
            <DialogDescription>Cannot dismiss with Escape</DialogDescription>
          </DialogContent>
        </Dialog>
      </NextIntlClientProvider>,
    );

    const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!;
    expect(popup).toBeInTheDocument();
    expect(popup).not.toHaveAttribute("inert");

    fireEvent.keyDown(popup, { key: "Escape" });

    expect(document.querySelector('[data-slot="dialog-content"]')).toBeInTheDocument();
    expect(document.querySelector('[data-slot="dialog-content"]')).not.toHaveAttribute("inert");
  });

  it("SchemaCatalog.ensureSchemas releases loading state when aborted so retries succeed", async () => {
    let calls = 0;
    const catalog = new SchemaCatalog({
      getDatabases: vi.fn(),
      getObjects: vi.fn(),
      getObjectDetails: vi.fn(),
      getSchemas: vi.fn(async (_targetId, options) => {
        calls += 1;
        if (calls === 1) {
          return new Promise<never>((_, reject) => {
            options.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          });
        }
        return {
          items: [{ name: "public" }],
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 1,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        };
      }),
    });

    const controller1 = new AbortController();
    const first = catalog.ensureSchemas(1, "app", { signal: controller1.signal });
    expect(catalog.getSchemas(1, "app").status).toBe("loading");

    controller1.abort();
    await first;
    expect(catalog.getSchemas(1, "app").status).toBe("idle");

    await catalog.ensureSchemas(1, "app");
    expect(catalog.getSchemas(1, "app").status).toBe("ready");
    expect(catalog.getSchemas(1, "app").items).toEqual(["public"]);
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
    expect(globalsCss).toContain("transition-property: opacity !important;");
    expect(globalsCss).toContain('[data-slot="sliding-segmented-indicator"]');
    expect(globalsCss).toContain("--ease-out-fluid:");
    expect(globalsCss).toContain("--motion-exit-standard:");
  });
});
