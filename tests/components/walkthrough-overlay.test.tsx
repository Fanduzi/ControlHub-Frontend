import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

const routerPush = vi.fn();
let currentPathname = "/overview";

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  usePathname: () => currentPathname,
  useSearchParams: () => new URLSearchParams(),
}));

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
});
