import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const routerPush = vi.fn();
vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  usePathname: () => "/query",
  useSearchParams: () => new URLSearchParams(),
}));

import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import {
  ByoaCopilotProvider,
  useByoaCopilotActions,
} from "@/components/byoa/byoa-copilot-provider";
import { ByoaFloatingTrigger } from "@/components/byoa/byoa-floating-trigger";
import { WalkthroughProvider } from "@/components/walkthrough/walkthrough-provider";
import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  BRIDGE_PERSISTED_TOKEN_STORAGE_KEY,
} from "@/lib/agent-bridge-client";
import {
  AI_CUSTOM_KEY_STORAGE_KEY,
  AI_PREFS_STORAGE_KEY,
} from "@/lib/ai-assistant-prefs";
import { parseAssistantActionChips } from "@/lib/ai-custom-client";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

function OpenDrawerHarness({ openInitially = true }: { openInitially?: boolean }) {
  const { setOpen } = useByoaCopilotActions();
  useEffect(() => {
    if (openInitially) setOpen(true);
  }, [openInitially, setOpen]);
  return (
    <>
      <ByoaFloatingTrigger />
      <ByoaCopilotDrawer />
    </>
  );
}

function renderAiApp(locale: "zh-CN" | "en" = "zh-CN", openInitially = true) {
  return render(
    <IntlProvider locale={locale} messages={locale === "zh-CN" ? zhCN : en}>
      <WalkthroughProvider>
        <ByoaCopilotProvider>
          <OpenDrawerHarness openInitially={openInitially} />
        </ByoaCopilotProvider>
      </WalkthroughProvider>
    </IntlProvider>,
  );
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj)
    .flatMap(([k, v]) => {
      const p = prefix ? `${prefix}.${k}` : k;
      return v && typeof v === "object" && !Array.isArray(v)
        ? collectLeafKeys(v as Record<string, unknown>, p)
        : [p];
    })
    .sort();
}

describe("AI Assistant 2.0 (v1.13.0)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    routerPush.mockClear();
  });

  it("toggles docked ↔ floating mode, switches mascot styles in settings, and persists preferences", async () => {
    const user = userEvent.setup();
    renderAiApp("zh-CN", true);

    const drawer = screen.getByTestId("byoa-copilot-drawer");
    expect(drawer).toHaveAttribute("data-layout-mode", "docked");

    // Toggle to floating mode.
    await user.click(screen.getByTestId("byoa-layout-toggle"));
    expect(drawer).toHaveAttribute("data-layout-mode", "floating");
    expect(JSON.parse(window.localStorage.getItem(AI_PREFS_STORAGE_KEY) || "{}").layoutMode).toBe("floating");

    // Open Settings Modal and pick Shiba mascot.
    await user.click(screen.getByTestId("byoa-settings-trigger"));
    expect(await screen.findByTestId("byoa-settings-modal")).toBeVisible();
    await user.click(screen.getByTestId("byoa-mascot-style-shiba"));
    expect(JSON.parse(window.localStorage.getItem(AI_PREFS_STORAGE_KEY) || "{}").mascotStyle).toBe("shiba");

    // Close modal & drawer -> floating Shiba mascot appears!
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("byoa-settings-modal")).toBeNull());
    await user.click(screen.getByTestId("byoa-drawer-close"));
    const floatingTrigger = await screen.findByTestId("byoa-floating-trigger");
    expect(floatingTrigger).toHaveAttribute("data-mascot-style", "shiba");
  });

  it("downloads local installer blob with client-side CHB code and auto-pairs via live health polling", async () => {
    const user = userEvent.setup();
    let capturedBlobText = "";
    const createObjectURL = vi.fn((blob: Blob) => {
      void blob.text().then((txt) => {
        capturedBlobText = txt;
      });
      return "blob:installer-test";
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));

    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    let pairedCodeSent = "";
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/agent-bridge/install-info")) {
        return Response.json({
          version: "v1.13.0",
          defaultListenAddr: "127.0.0.1:4318",
          githubReleaseBaseUrl: "https://github.com/Fanduzi/ControlHub/releases/download",
          hostedPlatforms: ["darwin/arm64"],
          installScriptPath: "/agent-bridge/install.sh",
          installPs1Path: "/agent-bridge/install.ps1",
        });
      }
      if (url.endsWith("/v1/health")) {
        return Response.json({
          ok: true,
          protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
          bridgeVersion: "1.13.0",
          pairingAvailable: true,
          persistentPairing: true,
        });
      }
      if (url.endsWith("/v1/pair")) {
        const body = JSON.parse(String(init?.body)) as { pairingCode: string };
        pairedCodeSent = body.pairingCode;
        return Response.json({
          sessionToken: "tok_auto_paired",
          expiresAt: "2099-01-01T00:00:00Z",
          persistent: true,
          capabilities: {
            protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
            bridgeVersion: "1.13.0",
            mcpConfigured: true,
            persistentPairing: true,
            adapters: [
              { id: "codex", displayName: "Codex", available: true, cliVersion: "0.24.0" },
              { id: "pi", displayName: "Pi Coding Agent", available: true, cliVersion: "1.2.0" },
            ],
            workspaces: [{ id: "ws-1", label: "repo" }],
          },
        });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAiApp("zh-CN", true);

    await user.click(screen.getByTestId("byoa-installer-download-button"));

    await waitFor(() =>
      expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute(
        "data-connection-status",
        "connected",
      ),
    );
    expect(anchorClickSpy).toHaveBeenCalled();
    expect(pairedCodeSent).toMatch(/^CHB-[0-9A-F]{32}$/);
    expect(capturedBlobText).toContain(pairedCodeSent);
    // Persistent pairing token stored in localStorage.
    expect(window.localStorage.getItem(BRIDGE_PERSISTED_TOKEN_STORAGE_KEY)).toContain(
      "tok_auto_paired",
    );
    // Pairing code was NEVER sent to ControlHub backend (/api/proxy/...).
    const backendCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes("/api/proxy/"),
    );
    expect(JSON.stringify(backendCalls)).not.toContain(pairedCodeSent);
  });

  it("supports Custom API Key mode (test connection, chat with page context, history threads, and Action Chips launching walkthrough/navigation)", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/ai-assistant/proxy/chat") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as {
          messages: Array<{ role: string; content: string }>;
        };
        const isTest = body.messages.some((m) => m.content === "Reply with OK.");
        if (isTest) {
          return Response.json({ content: "OK", model: "gpt-4o-mini" });
        }
        return Response.json({
          content:
            "你可以按以下流程使用 SQL 工作台：\n[[WALKTHROUGH:query-workbench-flow|手把手带我操作]]\n[[NAVIGATE:/changes|打开变更工单]]",
          model: "gpt-4o-mini",
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAiApp("zh-CN", true);

    // Open Settings -> Custom API Key tab -> fill key + enable CORS proxy -> test -> save.
    await user.click(screen.getByTestId("byoa-settings-trigger"));
    await user.click(await screen.findByTestId("byoa-settings-tab-custom"));
    await user.type(screen.getByTestId("ai-custom-api-key"), "sk-local-test-key");
    await user.click(screen.getByTestId("ai-custom-proxy-toggle"));
    await user.click(screen.getByTestId("ai-custom-test-button"));
    expect(await screen.findByTestId("ai-custom-test-result")).toHaveTextContent(
      "gpt-4o-mini",
    );
    await user.click(screen.getByTestId("ai-custom-save-button"));
    expect(window.localStorage.getItem(AI_CUSTOM_KEY_STORAGE_KEY)).toContain(
      "sk-local-test-key",
    );

    // Close settings modal -> drawer is in Custom API mode with green current-page pill.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("byoa-settings-modal")).toBeNull());
    expect(screen.getByTestId("byoa-current-page-pill")).toHaveTextContent("当前页：SQL 工作台");

    // Send prompt and verify Action Chips appear & work.
    await user.type(screen.getByTestId("byoa-prompt-input"), "怎么用 SQL 工作台？");
    await user.click(screen.getByTestId("byoa-send-button"));

    const wtChip = await screen.findByTestId(
      "byoa-action-chip-walkthrough-query-workbench-flow",
    );
    expect(wtChip).toHaveTextContent("手把手带我操作 (4步)");
    const navChip = screen.getByTestId("byoa-action-chip-navigate");
    expect(navChip).toHaveTextContent("打开变更工单");

    // Conversation persisted in local history badge.
    expect(screen.getByTestId("byoa-history-count")).toHaveTextContent("1");

    // Clicking navigate chip navigates.
    await user.click(navChip);
    expect(routerPush).toHaveBeenCalledWith("/changes");

    // Clicking walkthrough chip launches interactive spotlight overlay!
    await user.click(wtChip);
    expect(await screen.findByTestId("walkthrough-overlay")).toBeVisible();
  });

  it("sanitizes unsafe action chip paths and maintains 100% EN / zh-CN parity across all v1.13.0 namespaces", () => {
    const parsed = parseAssistantActionChips(
      "Hello [[WALKTHROUGH:unknown-id|Bad]] [[NAVIGATE:javascript:alert(1)|XSS]] [[NAVIGATE://evil.com|Evil]] [[NAVIGATE:/query|Safe]] [[WALKTHROUGH:onboard-database|Onboard]]",
    );
    expect(parsed.cleanText).toBe("Hello");
    expect(parsed.chips).toEqual([
      { type: "navigate", path: "/query", label: "Safe" },
      { type: "walkthrough", guideId: "onboard-database", label: "Onboard" },
    ]);

    for (const ns of ["profile", "presence", "walkthrough", "aiAssistant", "shell", "byoa"] as const) {
      expect(
        collectLeafKeys(en[ns] as unknown as Record<string, unknown>),
        `Parity mismatch in namespace: ${ns}`,
      ).toEqual(collectLeafKeys(zhCN[ns] as unknown as Record<string, unknown>));
    }
  });
});
