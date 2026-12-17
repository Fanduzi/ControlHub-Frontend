import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const routerPush = vi.fn();
let mockPathname = "/query";
vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import {
  ByoaCopilotProvider,
  useByoaCopilotActions,
  type QueryInsertHandler,
} from "@/components/byoa/byoa-copilot-provider";
import { ByoaFloatingTrigger } from "@/components/byoa/byoa-floating-trigger";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { WalkthroughProvider } from "@/components/walkthrough/walkthrough-provider";
import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  BRIDGE_PERSISTED_TOKEN_STORAGE_KEY,
} from "@/lib/agent-bridge-client";
import {
  AI_CUSTOM_KEY_STORAGE_KEY,
  AI_THREADS_STORAGE_KEY,
  deriveOperatorStorageScope,
  scopedAiPrefsStorageKey,
  scopedAiThreadsStorageKey,
  scopedCustomApiConfigStorageKey,
} from "@/lib/ai-assistant-prefs";
import { parseAssistantActionChips } from "@/lib/ai-custom-client";
import {
  scopedPendingChangeSqlKey,
  scopedPendingQuerySqlKey,
} from "@/lib/byoa-sql-handoff";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";
import type { OperatorSessionIdentity } from "@/types/operator-session";

const DEFAULT_TEST_OPERATOR: OperatorSessionIdentity = {
  userId: 101,
  email: "operator-a@controlhub.local",
  displayName: "Operator A",
  role: "admin",
};
const DEFAULT_TEST_SCOPE = deriveOperatorStorageScope(DEFAULT_TEST_OPERATOR)!;

function OpenDrawerHarness({
  openInitially = true,
  onInsert,
}: {
  openInitially?: boolean;
  onInsert?: QueryInsertHandler;
}) {
  const { setOpen, registerQueryInsertHandler } = useByoaCopilotActions();
  useEffect(() => {
    if (openInitially) setOpen(true);
  }, [openInitially, setOpen]);
  useEffect(() => {
    if (!onInsert) return;
    return registerQueryInsertHandler(onInsert, { sqlSupported: true });
  }, [onInsert, registerQueryInsertHandler]);
  return (
    <>
      <ByoaFloatingTrigger />
      <ByoaCopilotDrawer />
    </>
  );
}

function renderAiApp(
  locale: "zh-CN" | "en" = "zh-CN",
  openInitially = true,
  identity: OperatorSessionIdentity | null = DEFAULT_TEST_OPERATOR,
  onInsert?: QueryInsertHandler,
) {
  return render(
    <IntlProvider locale={locale} messages={locale === "zh-CN" ? zhCN : en}>
      <OperatorSessionProvider initialIdentity={identity}>
        <WalkthroughProvider>
          <ByoaCopilotProvider>
            <OpenDrawerHarness openInitially={openInitially} onInsert={onInsert} />
          </ByoaCopilotProvider>
        </WalkthroughProvider>
      </OperatorSessionProvider>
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
    window.sessionStorage.clear();
    routerPush.mockClear();
    mockPathname = "/query";
  });

  it("toggles docked ↔ floating mode, switches mascot styles in settings, and persists preferences", async () => {
    const user = userEvent.setup();
    renderAiApp("zh-CN", true);

    const drawer = screen.getByTestId("byoa-copilot-drawer");
    expect(drawer).toHaveAttribute("data-layout-mode", "docked");

    // Toggle to floating mode.
    await user.click(screen.getByTestId("byoa-layout-toggle"));
    expect(drawer).toHaveAttribute("data-layout-mode", "floating");
    expect(
      JSON.parse(
        window.localStorage.getItem(scopedAiPrefsStorageKey(DEFAULT_TEST_SCOPE)) || "{}",
      ).layoutMode,
    ).toBe("floating");

    // Open Settings Modal and pick Shiba mascot.
    await user.click(screen.getByTestId("byoa-settings-trigger"));
    expect(await screen.findByTestId("byoa-settings-modal")).toBeVisible();
    await user.click(screen.getByTestId("byoa-mascot-style-shiba"));
    expect(
      JSON.parse(
        window.localStorage.getItem(scopedAiPrefsStorageKey(DEFAULT_TEST_SCOPE)) || "{}",
      ).mascotStyle,
    ).toBe("shiba");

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
    expect(
      window.localStorage.getItem(scopedCustomApiConfigStorageKey(DEFAULT_TEST_SCOPE)),
    ).toContain("sk-local-test-key");
    // Unscoped global key is NEVER written.
    expect(window.localStorage.getItem(AI_CUSTOM_KEY_STORAGE_KEY)).toBeNull();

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

    for (const ns of ["profile", "presence", "walkthrough", "aiAssistant", "shell", "byoa", "changes"] as const) {
      expect(
        collectLeafKeys(en[ns] as unknown as Record<string, unknown>),
        `Parity mismatch in namespace: ${ns}`,
      ).toEqual(collectLeafKeys(zhCN[ns] as unknown as Record<string, unknown>));
    }
  });

  it("clears custom API key and invalidates test state on preset or baseUrl origin change, and requires key for server proxy", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/ai-assistant/proxy/chat") && init?.method === "POST") {
        return Response.json({ content: "OK", model: "gpt-4o-mini" });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAiApp("en", true);

    await user.click(screen.getByTestId("byoa-settings-trigger"));
    await user.click(await screen.findByTestId("byoa-settings-tab-custom"));

    const keyInput = screen.getByTestId("ai-custom-api-key");
    await user.type(keyInput, "sk-openai-secret");
    await user.click(screen.getByTestId("ai-custom-proxy-toggle"));
    await user.click(screen.getByTestId("ai-custom-test-button"));
    expect(await screen.findByTestId("ai-custom-test-result")).toHaveTextContent("gpt-4o-mini");

    // Switching OpenAI -> Ollama must clear API key, invalidate test result, and disable server proxy.
    await user.click(screen.getByTestId("ai-custom-preset-ollama"));
    expect(keyInput).toHaveValue("");
    expect(screen.queryByTestId("ai-custom-test-result")).toBeNull();
    expect(screen.getByTestId("ai-custom-proxy-toggle")).not.toBeChecked();
    // Direct Ollama without key is allowed.
    expect(screen.getByTestId("ai-custom-save-button")).toBeEnabled();

    // Toggling Server Proxy ON with empty key disables Test & Save and displays validation hint.
    await user.click(screen.getByTestId("ai-custom-proxy-toggle"));
    expect(screen.getByTestId("ai-custom-proxy-key-hint")).toBeVisible();
    expect(screen.getByTestId("ai-custom-test-button")).toBeDisabled();
    expect(screen.getByTestId("ai-custom-save-button")).toBeDisabled();

    // Switch back to OpenAI, enter a key, then edit baseUrl to a different origin -> key must clear!
    await user.click(screen.getByTestId("ai-custom-preset-openai"));
    await user.type(keyInput, "sk-second-secret");
    expect(keyInput).toHaveValue("sk-second-secret");
    const baseUrlInput = screen.getByTestId("ai-custom-base-url");
    await user.clear(baseUrlInput);
    await user.type(baseUrlInput, "https://other-provider.example/v1");
    expect(keyInput).toHaveValue("");
    expect(screen.getByTestId("ai-custom-save-button")).toBeDisabled();
  });

  it("scopes custom API key and history threads strictly to operator identity and clears state on operator switch", async () => {
    const user = userEvent.setup();
    // Seed unscoped legacy keys — neither operator must ever inherit them!
    window.localStorage.setItem(
      AI_CUSTOM_KEY_STORAGE_KEY,
      JSON.stringify({
        preset: "openai",
        provider: "openai",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "sk-legacy-unscoped-leak",
        model: "gpt-4o-mini",
        useServerProxy: true,
      }),
    );
    window.localStorage.setItem(
      AI_THREADS_STORAGE_KEY,
      JSON.stringify([
        {
          id: "legacy-thread",
          title: "Unscoped leaked thread",
          updatedAt: "2026-01-01T00:00:00Z",
          engineMode: "custom-api",
          pagePath: "/overview",
          messages: [{ id: "m1", role: "user", content: "leaked" }],
        },
      ]),
    );

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/ai-assistant/proxy/chat") && init?.method === "POST") {
        return Response.json({ content: "Reply for operator A", model: "gpt-4o-mini" });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const operatorA: OperatorSessionIdentity = {
      userId: 101,
      email: "alice@controlhub.local",
      displayName: "Alice",
      role: "admin",
    };
    const operatorB: OperatorSessionIdentity = {
      userId: 202,
      email: "bob@controlhub.local",
      displayName: "Bob",
      role: "editor",
    };

    const view = renderAiApp("en", true, operatorA);

    // Operator A does NOT see legacy unscoped thread.
    expect(screen.queryByTestId("byoa-history-count")).toBeNull();

    // Operator A saves custom key and completes a conversation thread.
    await user.click(screen.getByTestId("byoa-settings-trigger"));
    await user.click(await screen.findByTestId("byoa-settings-tab-custom"));
    expect(screen.getByTestId("ai-custom-api-key")).toHaveValue("");
    await user.type(screen.getByTestId("ai-custom-api-key"), "sk-alice-private-key");
    await user.click(screen.getByTestId("ai-custom-proxy-toggle"));
    await user.click(screen.getByTestId("ai-custom-save-button"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("byoa-settings-modal")).toBeNull());

    await user.type(screen.getByTestId("byoa-prompt-input"), "Alice private prompt");
    await user.click(screen.getByTestId("byoa-send-button"));
    await waitFor(() => expect(screen.getByTestId("byoa-history-count")).toHaveTextContent("1"));
    expect(
      window.localStorage.getItem(scopedAiThreadsStorageKey(deriveOperatorStorageScope(operatorA)!)),
    ).toContain("Alice private prompt");

    // Switch operator to Operator B in the same browser!
    view.rerender(
      <IntlProvider locale="en" messages={en}>
        <OperatorSessionProvider initialIdentity={operatorB}>
          <WalkthroughProvider>
            <ByoaCopilotProvider>
              <OpenDrawerHarness openInitially />
            </ByoaCopilotProvider>
          </WalkthroughProvider>
        </OperatorSessionProvider>
      </IntlProvider>,
    );

    // Operator B sees empty history and empty transcript.
    await waitFor(() => expect(screen.queryByTestId("byoa-history-count")).toBeNull());
    expect(screen.queryByText("Alice private prompt")).toBeNull();

    // Open settings as Operator B -> API key input is empty!
    await user.click(screen.getByTestId("byoa-settings-trigger"));
    await user.click(await screen.findByTestId("byoa-settings-tab-custom"));
    expect(screen.getByTestId("ai-custom-api-key")).toHaveValue("");
  });

  it("cancels delayed installer health check cleanly so Cancel never invokes pair() and respects pairingAvailable: false", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:cancel-test"),
        revokeObjectURL: vi.fn(),
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const delayedHealth = Promise.withResolvers<Response>();
    let healthCalls = 0;
    let pairCalls = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/agent-bridge/install-info")) {
        return Response.json({
          version: "v1.13.0",
          defaultListenAddr: "127.0.0.1:4318",
          githubReleaseBaseUrl: "https://github.com/Fanduzi/ControlHub/releases/download",
          hostedPlatforms: [],
          installScriptPath: "/agent-bridge/install.sh",
          installPs1Path: "/agent-bridge/install.ps1",
        });
      }
      if (url.endsWith("/v1/health")) {
        healthCalls += 1;
        if (healthCalls === 1) {
          return delayedHealth.promise;
        }
        return Response.json({
          ok: true,
          protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
          bridgeVersion: "1.13.0",
          pairingAvailable: false,
        });
      }
      if (url.endsWith("/v1/pair")) {
        pairCalls += 1;
        return Response.json({ sessionToken: "should-never-happen" });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAiApp("en", true);

    await user.click(screen.getByTestId("byoa-installer-download-button"));
    const cancelBtn = await screen.findByTestId("byoa-installer-cancel-watch");
    await waitFor(() => expect(healthCalls).toBe(1));

    // Click Cancel while health check is still pending, then resolve health with ok: true!
    await user.click(cancelBtn);
    delayedHealth.resolve(
      Response.json({
        ok: true,
        protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
        bridgeVersion: "1.13.0",
        pairingAvailable: true,
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(pairCalls).toBe(0);

    // Second attempt receives pairingAvailable: false -> must NOT invoke /v1/pair!
    await user.click(screen.getByTestId("byoa-installer-download-button"));
    await waitFor(() => expect(healthCalls).toBe(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(pairCalls).toBe(0);
  });

  it("renders optional Model ID input when adapter supportsModelSelection omits availableModels, and clamps dragged floating trigger", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_model_input",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: {
            protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
            bridgeVersion: "1.13.0",
            mcpConfigured: true,
            adapters: [
              {
                id: "codex",
                displayName: "Codex",
                available: true,
                supportsModelSelection: true,
                supportsEffort: true,
              },
            ],
            workspaces: [{ id: "ws-1", label: "repo" }],
          },
        });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    // Pre-seed offscreen floating position on a narrow 390x844 viewport.
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
    window.localStorage.setItem(
      scopedAiPrefsStorageKey(DEFAULT_TEST_SCOPE),
      JSON.stringify({
        engineMode: "local-agent",
        layoutMode: "docked",
        mascotStyle: "bot-default",
        floatingPosition: { x: 1096, y: 656 },
        codexEphemeral: true,
        selectedModel: "",
        selectedEffort: "",
      }),
    );

    renderAiApp("en", false);

    // Floating trigger clamps x = 1096 into <= 390 - 72 = 318!
    const trigger = screen.getByTestId("byoa-floating-trigger");
    expect(Number.parseInt(trigger.style.left, 10)).toBeLessThanOrEqual(318);

    // Dragging trigger followed by synthetic click must NOT open drawer.
    fireEvent.pointerDown(trigger, { button: 0, pointerId: 1, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(trigger, { pointerId: 1, clientX: 160, clientY: 160 });
    fireEvent.pointerUp(trigger, { pointerId: 1, clientX: 160, clientY: 160 });
    fireEvent.click(trigger);
    expect(screen.queryByTestId("byoa-copilot-drawer")).toBeNull();

    // Plain click opens drawer.
    await user.click(trigger);
    await user.type(await screen.findByTestId("byoa-pairing-code-input"), "PAIR-MODEL");
    await user.click(screen.getByTestId("byoa-connect-button"));
    expect(await screen.findByTestId("byoa-model-input")).toBeVisible();

    // Restore viewport width.
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 768 });
  });

  it("closes mobile assistant sheet when launching a page walkthrough from the quick-guide menu or an assistant action chip", async () => {
    const user = userEvent.setup();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    );

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/ai-assistant/proxy/chat") && init?.method === "POST") {
        return Response.json({
          content: "Try this guide:\n[[WALKTHROUGH:query-workbench-flow|Open Guide]]",
          model: "gpt-4o-mini",
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    window.localStorage.setItem(
      scopedCustomApiConfigStorageKey(DEFAULT_TEST_SCOPE),
      JSON.stringify({
        preset: "openai",
        provider: "openai",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "sk-mobile-chip",
        model: "gpt-4o-mini",
        useServerProxy: true,
      }),
    );
    window.localStorage.setItem(
      scopedAiPrefsStorageKey(DEFAULT_TEST_SCOPE),
      JSON.stringify({
        engineMode: "custom-api",
        layoutMode: "docked",
        mascotStyle: "bot-default",
        floatingPosition: null,
        codexEphemeral: true,
        selectedModel: "",
        selectedEffort: "",
      }),
    );

    renderAiApp("en", true);

    // 1. Quick-guide menu closes mobile sheet and opens walkthrough overlay.
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-state", "open");
    await user.click(screen.getByTestId("byoa-walkthrough-menu-trigger"));
    await user.click(await screen.findByTestId("byoa-launch-walkthrough-submit-dml-ddl-ticket"));
    await waitFor(() =>
      expect(screen.queryByTestId("byoa-copilot-drawer")).toBeNull(),
    );
    expect(await screen.findByTestId("walkthrough-overlay")).toBeVisible();

    // Close walkthrough, reopen drawer via floating trigger, send message, click action chip!
    await user.click(screen.getByTestId("walkthrough-close"));
    await waitFor(() => expect(screen.queryByTestId("walkthrough-overlay")).toBeNull());
    await user.click(await screen.findByTestId("byoa-floating-trigger"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Guide me");
    await user.click(screen.getByTestId("byoa-send-button"));

    const wtChip = await screen.findByTestId(
      "byoa-action-chip-walkthrough-query-workbench-flow",
    );
    await user.click(wtChip);
    await waitFor(() =>
      expect(screen.queryByTestId("byoa-copilot-drawer")).toBeNull(),
    );
    expect(await screen.findByTestId("walkthrough-overlay")).toBeVisible();

    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  });

  it("supports unrestricted Local Agent chat on /overview, persists local history, parses Action Chips & SQL drafts, and hands off SQL across pages", async () => {
    const user = userEvent.setup();
    mockPathname = "/overview";

    const sessionBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_v21",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: {
            protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
            bridgeVersion: "v1.13.1",
            mcpConfigured: true,
            mcpToolCount: 36,
            mcpBinaryAvailable: true,
            adapters: [{ id: "pi", displayName: "Pi Coding Agent", available: true }],
            workspaces: [],
          },
        });
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        sessionBodies.push(JSON.parse(String(init.body)));
        return Response.json(
          { sessionId: "s-v21", adapter: "pi", action: "console_assistant", createdAt: "now" },
          { status: 201 },
        );
      }
      if (url.includes("/events")) {
        const reply = [
          "建议先查看 orders 慢查询，再加索引：",
          "[[SQL_DRAFT:SELECT id, status FROM orders WHERE status = 'pending' LIMIT 20;]]",
          "```sql",
          "ALTER TABLE orders ADD INDEX idx_status (status);",
          "```",
          "[[WALKTHROUGH:query-workbench-flow|实景演练 SQL 工作台]]",
          "[[NAVIGATE:/databases|前往数据库清单]]",
        ].join("\n");
        const sse = [
          `data: ${JSON.stringify({ seq: 1, sessionId: "s-v21", turnId: "t1", type: "turn.delta", payload: { delta: reply } })}\n\n`,
          `data: ${JSON.stringify({ seq: 2, sessionId: "s-v21", turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } })}\n\n`,
        ].join("");
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAiApp("zh-CN", true);

    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-V21");
    await user.click(screen.getByTestId("byoa-connect-button"));

    expect(await screen.findByTestId("byoa-mcp-badge")).toHaveTextContent(
      "● 实时连库已就绪（36 个受控工具）",
    );
    expect(screen.getByTestId("byoa-current-page-pill")).toHaveTextContent("当前页：总览");

    // Composer is immediately visible on /overview without clicking any entity trigger!
    const input = screen.getByTestId("byoa-prompt-input");
    await user.type(input, "帮我看看 orders 表的慢查询并给优化建议");
    await user.click(screen.getByTestId("byoa-send-button"));

    // Action chips AND SQL draft loop buttons appear on Local Agent reply!
    expect(await screen.findByTestId("byoa-action-chip-walkthrough-query-workbench-flow")).toBeVisible();
    expect(screen.getByTestId("byoa-action-chip-navigate")).toHaveTextContent("前往数据库清单");
    expect(screen.getByTestId("byoa-sql-draft-card")).toHaveTextContent("SELECT id, status FROM orders");
    const workbenchBtn = screen.getByTestId("byoa-insert-sql-workbench");
    const changeBtn = screen.getByTestId("byoa-draft-change-sql");
    expect(workbenchBtn).toHaveTextContent("填入查询工作台");
    expect(changeBtn).toHaveTextContent("一键转为变更单");

    // Local conversation persisted in history count & operator-scoped localStorage!
    expect(screen.getByTestId("byoa-history-count")).toHaveTextContent("1");
    expect(
      window.localStorage.getItem(scopedAiThreadsStorageKey(DEFAULT_TEST_SCOPE)),
    ).toContain('"engineMode":"local-agent"');
    expect(sessionBodies[0]).toMatchObject({
      action: "console_assistant",
      context: expect.objectContaining({ kind: "page_assistant", path: "/overview" }),
    });

    // Cross-page handoff: 填入查询工作台 writes operator-scoped sessionStorage and pushes /query.
    await user.click(workbenchBtn);
    expect(
      JSON.parse(window.sessionStorage.getItem(scopedPendingQuerySqlKey(DEFAULT_TEST_SCOPE)) || "{}"),
    ).toMatchObject({
      sql: "SELECT id, status FROM orders WHERE status = 'pending' LIMIT 20;",
    });
    expect(routerPush).toHaveBeenCalledWith("/query");

    // Cross-page handoff: 一键转为变更单 writes operator-scoped sessionStorage and pushes /changes?newChange=1.
    await user.click(changeBtn);
    expect(
      JSON.parse(window.sessionStorage.getItem(scopedPendingChangeSqlKey(DEFAULT_TEST_SCOPE)) || "{}"),
    ).toMatchObject({
      sql: "ALTER TABLE orders ADD INDEX idx_status (status);",
    });
    expect(routerPush).toHaveBeenCalledWith("/changes?newChange=1");
  });

  it("enables and disables realtime MCP from drawer & settings modal, shows viewer/missing-binary inline hints, and inserts SQL directly on /query", async () => {
    const user = userEvent.setup();
    mockPathname = "/query";
    const onInsert = vi.fn<QueryInsertHandler>().mockReturnValue({ ok: true });

    const unconfiguredCaps = {
      protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
      bridgeVersion: "v1.13.1",
      mcpConfigured: false,
      mcpToolCount: 0,
      mcpBinaryAvailable: true,
      mcpUnavailableReason: "missing_token",
      adapters: [{ id: "codex", displayName: "Codex", available: true }],
      workspaces: [],
    };
    const configuredCaps = {
      ...unconfiguredCaps,
      mcpConfigured: true,
      mcpToolCount: 36,
      mcpUnavailableReason: "",
    };

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_mcp_ui",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: unconfiguredCaps,
        });
      }
      if (url.endsWith("/me/machine-principals") && init?.method === "POST") {
        return Response.json(
          {
            principal: { id: 10, name: "AI Assistant MCP", createdByUserId: 101, ownerUserId: 101, createdAt: "now" },
            credential: { id: 20, machinePrincipalId: 10, scopes: ["governed-select"], expiresAt: "2099-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: "now" },
            secret: "chmp_ui_live_secret",
          },
          { status: 201 },
        );
      }
      if (url.endsWith("/v1/mcp/configure") && init?.method === "POST") {
        return Response.json(configuredCaps);
      }
      if (url.endsWith("/v1/mcp/configure") && init?.method === "DELETE") {
        return Response.json(unconfiguredCaps);
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return Response.json({ sessionId: "s-q", adapter: "codex", action: "console_assistant", createdAt: "now" }, { status: 201 });
      }
      if (url.includes("/events")) {
        const sse = [
          `data: ${JSON.stringify({ seq: 1, sessionId: "s-q", turnId: "t-q", type: "message.delta", payload: { delta: "```sql\nSELECT count(*) FROM orders;\n```" } })}\n\n`,
          `data: ${JSON.stringify({ seq: 2, sessionId: "s-q", turnId: "t-q", type: "turn.completed", payload: { stopReason: "end_turn" } })}\n\n`,
        ].join("");
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t-q" }, { status: 202 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const view = renderAiApp("zh-CN", true, DEFAULT_TEST_OPERATOR, onInsert);

    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-MCP-UI");
    await user.click(screen.getByTestId("byoa-connect-button"));

    // Natural-language SQL starter chips on /query!
    expect(await screen.findByTestId("byoa-page-starter-generateReadOnlySql")).toHaveTextContent(
      "用自然语言生成只读 SQL",
    );
    expect(screen.getByTestId("byoa-page-starter-inspectSchemaRecommendQuery")).toHaveTextContent(
      "查看库表结构并推荐查询",
    );
    expect(screen.getByTestId("byoa-page-starter-explainOptimizeCurrentSql")).toHaveTextContent(
      "解释并优化当前 SQL",
    );

    // One-click enable MCP in drawer status strip -> flips to 36 tools!
    expect(screen.getByTestId("byoa-mcp-badge")).toHaveTextContent("MCP 未配置");
    await user.click(screen.getByTestId("byoa-mcp-enable-button"));
    await waitFor(() =>
      expect(screen.getByTestId("byoa-mcp-badge")).toHaveTextContent(
        "● 实时连库已就绪（36 个受控工具）",
      ),
    );

    // Settings Modal also reflects live 36-tool MCP state and supports disconnect!
    await user.click(screen.getByTestId("byoa-settings-trigger"));
    expect(await screen.findByTestId("byoa-settings-mcp-badge")).toHaveTextContent(
      "● 实时连库已就绪（36 个受控工具）",
    );
    await user.click(screen.getByTestId("byoa-settings-mcp-disable"));
    await waitFor(() =>
      expect(screen.getByTestId("byoa-settings-mcp-badge")).toHaveTextContent("MCP 未配置"),
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("byoa-settings-modal")).toBeNull());

    // On /query, clicking 填入查询工作台 calls insertQuerySql directly (no navigation)!
    await user.type(screen.getByTestId("byoa-prompt-input"), "统计订单总数");
    await user.click(screen.getByTestId("byoa-send-button"));
    const insertBtn = await screen.findByTestId("byoa-insert-sql-workbench");
    await user.click(insertBtn);
    expect(onInsert).toHaveBeenCalledWith({ sql: "SELECT count(*) FROM orders;" });
    expect(insertBtn).toHaveTextContent("已填入查询工作台");
    expect(routerPush).not.toHaveBeenCalled();

    // Viewer role sees inline hint and disabled MCP enable button.
    view.unmount();
    const viewer: OperatorSessionIdentity = {
      userId: 303,
      email: "viewer@controlhub.local",
      displayName: "Viewer",
      role: "viewer",
    };
    renderAiApp("zh-CN", true, viewer);
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-V");
    await user.click(screen.getByTestId("byoa-connect-button"));
    expect(await screen.findByTestId("byoa-mcp-enable-button")).toBeDisabled();
    expect(screen.getByTestId("byoa-mcp-hint")).toHaveTextContent("Viewer");
  });

  it("disables composer while MCP setup is busy and aborts SQL handoff navigation with a localized error when sessionStorage write fails", async () => {
    const user = userEvent.setup();
    mockPathname = "/overview";
    const pendingConfigure = Promise.withResolvers<Response>();

    const unconfiguredCaps = {
      protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
      bridgeVersion: "v1.13.1",
      mcpConfigured: false,
      mcpToolCount: 0,
      mcpBinaryAvailable: true,
      adapters: [{ id: "codex", displayName: "Codex", available: true }],
      workspaces: [],
    };
    const configuredCaps = {
      ...unconfiguredCaps,
      mcpConfigured: true,
      mcpToolCount: 36,
    };

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_ui_busy",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: unconfiguredCaps,
        });
      }
      if (url.endsWith("/me/machine-principals") && method === "POST") {
        return Response.json(
          {
            principal: { id: 11, name: "AI Assistant MCP", createdByUserId: 101, ownerUserId: 101, createdAt: "now" },
            credential: { id: 21, machinePrincipalId: 11, scopes: ["governed-select"], expiresAt: "2099-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: "now" },
            secret: "chmp_ui_busy_secret",
          },
          { status: 201 },
        );
      }
      if (url.endsWith("/v1/mcp/configure") && method === "POST") {
        return pendingConfigure.promise;
      }
      if (url.endsWith("/v1/sessions") && method === "POST") {
        return Response.json({ sessionId: "s-err", adapter: "codex", action: "console_assistant", createdAt: "now" }, { status: 201 });
      }
      if (url.includes("/events")) {
        const reply = "```sql\nSELECT 1;\n```\n```sql\nALTER TABLE orders ADD INDEX idx_a (a);\n```";
        const sse = [
          `data: ${JSON.stringify({ seq: 1, sessionId: "s-err", turnId: "t1", type: "message.delta", payload: { delta: reply } })}\n\n`,
          `data: ${JSON.stringify({ seq: 2, sessionId: "s-err", turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } })}\n\n`,
        ].join("");
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAiApp("zh-CN", true);
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-BUSY");
    await user.click(screen.getByTestId("byoa-connect-button"));

    // Type a draft before clicking Enable MCP so Send would otherwise be enabled.
    const promptInput = await screen.findByTestId("byoa-prompt-input");
    await user.type(promptInput, "Draft before enable");
    expect(screen.getByTestId("byoa-send-button")).toBeEnabled();

    // Clicking Enable MCP disables BOTH composer input and Send button while mcpBusy is true!
    await user.click(screen.getByTestId("byoa-mcp-enable-button"));
    await waitFor(() => expect(promptInput).toBeDisabled());
    expect(screen.getByTestId("byoa-send-button")).toBeDisabled();

    pendingConfigure.resolve(Response.json(configuredCaps));
    await waitFor(() => expect(promptInput).toBeEnabled());

    // Send prompt and verify storage failure blocks navigation & renders localized error.
    await user.click(screen.getByTestId("byoa-send-button"));
    const workbenchBtn = await screen.findByTestId("byoa-insert-sql-workbench");
    const changeBtn = screen.getByTestId("byoa-draft-change-sql");

    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    try {
      await user.click(workbenchBtn);
      expect(routerPush).not.toHaveBeenCalled();
      expect(screen.getByTestId("byoa-sql-workbench-error")).toHaveTextContent(
        zhCN.aiAssistant.sqlHandoff.saveFailed,
      );

      await user.click(changeBtn);
      expect(routerPush).not.toHaveBeenCalled();
      expect(screen.getByTestId("byoa-sql-workbench-error")).toHaveTextContent(
        zhCN.aiAssistant.sqlHandoff.saveFailed,
      );
    } finally {
      setItemSpy.mockRestore();
    }
  });
});
