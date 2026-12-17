import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const routerPush = vi.fn();
let currentPathname = "/overview";

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  usePathname: () => currentPathname,
  useSearchParams: () => new URLSearchParams(),
}));

import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import {
  ByoaCopilotProvider,
  useByoaCopilotActions,
} from "@/components/byoa/byoa-copilot-provider";
import {
  WalkthroughProvider,
  useWalkthrough,
} from "@/components/walkthrough/walkthrough-provider";
import { WALKTHROUGH_GUIDES } from "@/components/walkthrough/walkthrough-registry";
import { OPEN_BYOA_SETTINGS_EVENT } from "@/lib/ai-assistant-prefs";
import zhCN from "@/messages/zh-CN.json";

function WalkthroughHarness() {
  const { startWalkthrough } = useWalkthrough();
  return (
    <div>
      <button
        type="button"
        data-testid="start-query-guide"
        onClick={() => startWalkthrough("query-workbench-flow")}
      >
        Start Query Guide
      </button>
      <button
        type="button"
        data-testid="start-bridge-guide"
        onClick={() => startWalkthrough("setup-local-agent-bridge")}
      >
        Start Bridge Guide
      </button>
      <div
        data-testid="query-workbench-grid"
        ref={(el) => {
          if (el) {
            el.getBoundingClientRect = () =>
              ({
                top: 80,
                left: 40,
                right: 440,
                bottom: 240,
                width: 400,
                height: 160,
                x: 40,
                y: 80,
                toJSON: () => ({}),
              }) as DOMRect;
          }
        }}
      >
        Query Grid
      </div>
      <div
        id="worksheet-content"
        ref={(el) => {
          if (el) {
            el.getBoundingClientRect = () =>
              ({
                top: 260,
                left: 40,
                right: 440,
                bottom: 380,
                width: 400,
                height: 120,
                x: 40,
                y: 260,
                toJSON: () => ({}),
              }) as DOMRect;
          }
        }}
      >
        Worksheet
      </div>
    </div>
  );
}

describe("WalkthroughOverlay", () => {
  afterEach(() => {
    routerPush.mockClear();
    currentPathname = "/overview";
  });

  it("registers all 8 required ControlHub workflows and navigates across routes with spotlight badge, next/prev, and Escape close", async () => {
    expect(WALKTHROUGH_GUIDES.map((g) => g.id)).toEqual([
      "query-workbench-flow",
      "submit-dml-ddl-ticket",
      "schema-diff-to-alter",
      "db-diagnostics-triage",
      "data-export-ticket",
      "disclosure-policy-setup",
      "onboard-database",
      "setup-local-agent-bridge",
    ]);

    const user = userEvent.setup();
    render(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <WalkthroughProvider>
          <WalkthroughHarness />
        </WalkthroughProvider>
      </IntlProvider>,
    );

    await user.click(screen.getByTestId("start-query-guide"));

    // Cross-route navigation triggered because currentPathname is /overview while step 1 is /query.
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/query"));

    // Spotlight ring & numbered badge "1" appear around query-workbench-grid.
    expect(await screen.findByTestId("walkthrough-overlay")).toBeVisible();
    expect(await screen.findByTestId("walkthrough-step-badge")).toHaveTextContent("1");
    expect(screen.getByTestId("walkthrough-prev")).toBeDisabled();

    // Advance to step 2 -> badge updates to "2".
    await user.click(screen.getByTestId("walkthrough-next"));
    await waitFor(() =>
      expect(screen.getByTestId("walkthrough-step-badge")).toHaveTextContent("2"),
    );

    // Go back to step 1 -> badge returns to "1".
    await user.click(screen.getByTestId("walkthrough-prev"));
    await waitFor(() =>
      expect(screen.getByTestId("walkthrough-step-badge")).toHaveTextContent("1"),
    );

    // Escape closes walkthrough cleanly.
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByTestId("walkthrough-overlay")).toBeNull(),
    );
  });

  it("dispatches open-byoa-settings event on openByoaSettings walkthrough step", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    window.addEventListener(OPEN_BYOA_SETTINGS_EVENT, onOpenSettings);

    render(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <WalkthroughProvider>
          <WalkthroughHarness />
        </WalkthroughProvider>
      </IntlProvider>,
    );

    await user.click(screen.getByTestId("start-bridge-guide"));
    await screen.findByTestId("walkthrough-overlay");
    await user.click(screen.getByTestId("walkthrough-next"));
    await user.click(screen.getByTestId("walkthrough-next"));

    await waitFor(() => expect(onOpenSettings).toHaveBeenCalled());
    window.removeEventListener(OPEN_BYOA_SETTINGS_EVENT, onOpenSettings);
  });

  it("upgrades from fallback to delayed primary button when lazy route target mounts, and rejects generic main-only fallback", async () => {
    const user = userEvent.setup();
    const rectFor = (top: number, left: number, width: number, height: number): DOMRect =>
      ({
        top,
        left,
        right: left + width,
        bottom: top + height,
        width,
        height,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    function DelayedChangesHarness() {
      const { startWalkthrough } = useWalkthrough();
      const [showPage, setShowPage] = useState(false);
      const [showPrimary, setShowPrimary] = useState(false);
      return (
        <div>
          <button
            type="button"
            data-testid="start-changes"
            onClick={() => startWalkthrough("submit-dml-ddl-ticket")}
          >
            Start
          </button>
          <button
            type="button"
            data-testid="mount-page"
            onClick={() => setShowPage(true)}
          >
            Mount Page
          </button>
          <button
            type="button"
            data-testid="mount-primary"
            onClick={() => setShowPrimary(true)}
          >
            Mount Primary
          </button>
          <main
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => rectFor(60, 20, 716, 840);
            }}
          >
            {showPage ? (
              <div
                data-testid="changes-page"
                ref={(el) => {
                  if (el) el.getBoundingClientRect = () => rectFor(80, 30, 680, 600);
                }}
              >
                {showPrimary ? (
                  <button
                    type="button"
                    data-testid="change-create-button"
                    ref={(el) => {
                      if (el) el.getBoundingClientRect = () => rectFor(100, 500, 110, 28);
                    }}
                  >
                    Create Change
                  </button>
                ) : null}
              </div>
            ) : null}
          </main>
        </div>
      );
    }

    render(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <WalkthroughProvider>
          <DelayedChangesHarness />
        </WalkthroughProvider>
      </IntlProvider>,
    );

    await user.click(screen.getByTestId("start-changes"));
    await screen.findByTestId("walkthrough-overlay");

    // Generic <main> must NOT be latched onto as a spotlight ring!
    expect(screen.queryByTestId("walkthrough-spotlight-ring")).toBeNull();

    // Mounting specific fallback changes-page highlights it temporarily...
    await user.click(screen.getByTestId("mount-page"));
    const ring = await screen.findByTestId("walkthrough-spotlight-ring");
    expect(ring.style.width).toBe("696px");

    // ...and mounting delayed primary change-create-button IMMEDIATELY upgrades the ring to 110+16 = 126px!
    await user.click(screen.getByTestId("mount-primary"));
    await waitFor(() =>
      expect(screen.getByTestId("walkthrough-spotlight-ring").style.width).toBe("126px"),
    );
  });

  it("shows centered missing-target hint after timeout when only generic <main> exists", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const rectFor = (top: number, left: number, width: number, height: number): DOMRect =>
        ({
          top,
          left,
          right: left + width,
          bottom: top + height,
          width,
          height,
          x: left,
          y: top,
          toJSON: () => ({}),
        }) as DOMRect;

      function MainOnlyHarness() {
        const { startWalkthrough } = useWalkthrough();
        return (
          <div>
            <button
              type="button"
              data-testid="start-changes-main-only"
              onClick={() => startWalkthrough("submit-dml-ddl-ticket")}
            >
              Start
            </button>
            <main
              ref={(el) => {
                if (el) el.getBoundingClientRect = () => rectFor(60, 20, 716, 840);
              }}
            >
              Loading...
            </main>
          </div>
        );
      }

      render(
        <IntlProvider locale="zh-CN" messages={zhCN}>
          <WalkthroughProvider>
            <MainOnlyHarness />
          </WalkthroughProvider>
        </IntlProvider>,
      );

      fireEvent.click(screen.getByTestId("start-changes-main-only"));
      await screen.findByTestId("walkthrough-overlay");

      await act(async () => {
        vi.advanceTimersByTime(3200);
      });

      expect(await screen.findByTestId("walkthrough-fallback-hint")).toBeVisible();
      expect(screen.queryByTestId("walkthrough-spotlight-ring")).toBeNull();
      expect(screen.getByTestId("walkthrough-card")).toHaveAttribute("data-centered", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("scopes setup-local-agent-bridge install step to the active Settings dialog rather than background drawer installer", async () => {
    const user = userEvent.setup();
    const rectFor = (top: number, left: number, width: number, height: number): DOMRect =>
      ({
        top,
        left,
        right: left + width,
        bottom: top + height,
        width,
        height,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    function DialogScopeHarness() {
      const { startWalkthrough } = useWalkthrough();
      return (
        <div>
          <button
            type="button"
            data-testid="start-bridge"
            onClick={() => startWalkthrough("setup-local-agent-bridge")}
          >
            Start
          </button>
          {/* Background drawer installer button at x=900 */}
          <aside data-testid="byoa-copilot-drawer">
            <button
              type="button"
              data-testid="byoa-installer-download-button"
              ref={(el) => {
                if (el) el.getBoundingClientRect = () => rectFor(400, 900, 200, 32);
              }}
            >
              Drawer Download
            </button>
          </aside>
          {/* Active Settings modal installer button at x=220 */}
          <div role="dialog" data-testid="byoa-settings-modal">
            <button
              type="button"
              data-testid="byoa-installer-download-button"
              ref={(el) => {
                if (el) el.getBoundingClientRect = () => rectFor(180, 220, 240, 36);
              }}
            >
              Modal Download
            </button>
          </div>
        </div>
      );
    }

    render(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <WalkthroughProvider>
          <DialogScopeHarness />
        </WalkthroughProvider>
      </IntlProvider>,
    );

    await user.click(screen.getByTestId("start-bridge"));
    await screen.findByTestId("walkthrough-overlay");
    await user.click(screen.getByTestId("walkthrough-next"));
    await user.click(screen.getByTestId("walkthrough-next"));

    // Ring must highlight modal button (left: 220 - 8 = 212px), NOT background drawer button (left: 892px)!
    await waitFor(() =>
      expect(screen.getByTestId("walkthrough-spotlight-ring").style.left).toBe("212px"),
    );
  });

  it("navigates to step route only once on entry, moves focus to guide, and single Escape closes only walkthrough without closing open drawer", async () => {
    const user = userEvent.setup();
    currentPathname = "/overview";

    function DrawerAndWalkthroughHarness() {
      const { setOpen } = useByoaCopilotActions();
      const { startWalkthrough } = useWalkthrough();
      useEffect(() => {
        setOpen(true);
      }, [setOpen]);
      return (
        <div>
          <button
            type="button"
            data-testid="launch-diag"
            onClick={() => startWalkthrough("db-diagnostics-triage")}
          >
            Launch Diagnostics Guide
          </button>
          <ByoaCopilotDrawer />
        </div>
      );
    }

    const view = render(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <WalkthroughProvider>
          <ByoaCopilotProvider>
            <DrawerAndWalkthroughHarness />
          </ByoaCopilotProvider>
        </WalkthroughProvider>
      </IntlProvider>,
    );

    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-state", "open");
    await user.click(screen.getByTestId("launch-diag"));
    await screen.findByTestId("walkthrough-overlay");

    // Step 1 navigated to /databases once.
    await waitFor(() => expect(routerPush).toHaveBeenCalledTimes(1));
    expect(routerPush).toHaveBeenCalledWith("/databases");

    // Focus moved into the walkthrough card.
    expect(screen.getByTestId("walkthrough-overlay").contains(document.activeElement)).toBe(true);

    // User follows a highlighted link to /databases/1/diagnostics -> walkthrough must NOT yank back!
    currentPathname = "/databases/1/diagnostics";
    view.rerender(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <WalkthroughProvider>
          <ByoaCopilotProvider>
            <DrawerAndWalkthroughHarness />
          </ByoaCopilotProvider>
        </WalkthroughProvider>
      </IntlProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(routerPush).toHaveBeenCalledTimes(1);

    // Single Escape closes ONLY the walkthrough, leaving BYOA drawer open!
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("walkthrough-overlay")).toBeNull());
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-state", "open");
  });
});
