/// <reference types="vitest/jsdom" />

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect, useState } from "react";

import { AppShell } from "@/components/app-shell/app-shell";
import { CommandPalette } from "@/components/app-shell/command-palette";
import { ByoaApprovalCard } from "@/components/byoa/byoa-approval-card";
import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import {
  CANCEL_TERMINAL_TIMEOUT_MS,
  ByoaCopilotProvider,
  useByoaCopilot,
  type ByoaCopilotContextValue,
  type QueryInsertHandler,
} from "@/components/byoa/byoa-copilot-provider";import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { AccentProvider } from "@/components/providers/accent-provider";
import { EnvironmentProvider } from "@/components/providers/environment-provider";
import { AGENT_BRIDGE_PROTOCOL_VERSION, type BridgeEvent } from "@/lib/agent-bridge-client";
import { buildQueryErrorContext, buildSavedInvestigationContext, type AgentContextEnvelopeV1 } from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

const { usePathnameMock } = vi.hoisted(() => ({ usePathnameMock: vi.fn(() => "/overview") }));
vi.mock("next/navigation", () => {
  const searchParams = new URLSearchParams();
  return { usePathname: usePathnameMock, useRouter: () => ({ push: vi.fn() }), useSearchParams: () => searchParams };
});

const MOCK_CAPABILITIES = {
  protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
  bridgeVersion: "0.1.0",
  mcpConfigured: true,
  adapters: [
    { id: "codex", displayName: "Codex app-server", available: true },
    {
      id: "acp",
      displayName: "ACP agent",
      available: false,
      unavailableReason: "not configured",
    },
  ],
  workspaces: [{ id: "ws-1", label: "order-service" }],
};

function pairingResponse(sessionToken: string, capabilities = MOCK_CAPABILITIES) {
  return Response.json({
    sessionToken,
    expiresAt: "2026-12-05T20:00:00Z",
    capabilities,
  });
}

function createControlledSseStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  return {
    stream,
    emit(event: BridgeEvent) {
      const frame = `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
      controller.enqueue(encoder.encode(frame));
    },
    close() {
      controller.close();
    },
  };
}

function Harness({
  insertHandler,
  openInitially = false,
  withBinding = true,
  recommendedMcpTools,
  onResolveApproval,
  showSignOutControls = false,
}: {
  insertHandler?: QueryInsertHandler;
  openInitially?: boolean;
  withBinding?: boolean;
  recommendedMcpTools?: AgentContextEnvelopeV1["recommendedMcpTools"];
  onResolveApproval?: (resolve: ByoaCopilotContextValue["resolveApproval"]) => void;
  showSignOutControls?: boolean;
}) {
  const { setOpen, registerQueryInsertHandler, resolveApproval, beginSignOut, endSignOut } = useByoaCopilot();

  useEffect(() => {
    onResolveApproval?.(resolveApproval);
  }, [onResolveApproval, resolveApproval]);

  useEffect(() => {
    if (openInitially) {
      setOpen(true);
    }
  }, [openInitially, setOpen]);

  useEffect(() => {
    if (!insertHandler) return;
    return registerQueryInsertHandler(insertHandler);
  }, [insertHandler, registerQueryInsertHandler]);

  const queryEnvelope = buildQueryErrorContext({
    targetId: 30,
    engine: "postgresql",
    database: "orders",
    schema: "public",
    errorCode: "query_timeout",
  });

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)} data-testid="open-drawer-btn">
        Open BYOA
      </button>
      <ByoaTriggerButton
        action="query_assist"
          localQueryBinding={withBinding ? { targetId: 30, engine: "postgresql", database: "orders", schema: "public" } : undefined}
        envelope={recommendedMcpTools ? { ...queryEnvelope, recommendedMcpTools } : queryEnvelope}
        data-testid="harness-query-trigger"
      />
      {showSignOutControls && (
        <>
          <button type="button" onClick={beginSignOut}>Begin sign-out</button>
          <button type="button" onClick={endSignOut}>End sign-out</button>
        </>
      )}
      <ByoaCopilotDrawer />
    </div>
  );
}

function renderHarness(options?: {
  insertHandler?: QueryInsertHandler;
  openInitially?: boolean;
  locale?: "en" | "zh-CN";
  withBinding?: boolean;
  recommendedMcpTools?: AgentContextEnvelopeV1["recommendedMcpTools"];
  onResolveApproval?: (resolve: ByoaCopilotContextValue["resolveApproval"]) => void;
  showSignOutControls?: boolean;
}) {
  const locale = options?.locale ?? "en";
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : zhCN}>
      <ByoaCopilotProvider>
        <Harness
          insertHandler={options?.insertHandler}
          openInitially={options?.openInitially}
          withBinding={options?.withBinding}
          recommendedMcpTools={options?.recommendedMcpTools}
          onResolveApproval={options?.onResolveApproval}
          showSignOutControls={options?.showSignOutControls}
        />
      </ByoaCopilotProvider>
    </NextIntlClientProvider>,
  );
}

function collectLeafKeys(node: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      keys.push(...collectLeafKeys(value as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

describe("ByoaCopilotDrawer", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const scrollDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    scrollIntoView.mockClear();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    if (scrollDescriptor) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollDescriptor);
    else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    vi.unstubAllGlobals();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  async function startTurn(options?: Parameters<typeof renderHarness>[0]) {
    const user = userEvent.setup();
    const sse = createControlledSseStream();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"))
      .mockResolvedValueOnce(Response.json({ sessionId: "session" }))
      .mockResolvedValueOnce(new Response(sse.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockResolvedValueOnce(Response.json({ turnId: "turn" }, { status: 202 }))
      .mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        throw new Error(`Unexpected bridge route ${url}`);
      });
    renderHarness(options);
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Suggest a query");
    await user.click(screen.getByTestId("byoa-send-button"));
    await waitFor(() => expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(
      (options?.locale === "zh-CN" ? zhCN : en).byoa.status.streaming,
    ));
    return {
      user,
      close: sse.close,
      emit: (seq: number, type: BridgeEvent["type"], payload: BridgeEvent["payload"]) =>
        sse.emit({ seq, sessionId: "session", turnId: "turn", type, payload, timestamp: "" }),
    };
  }

  it.each([
    { recommended: ["explain_query", "run_readonly_query", "get_resource_profile"], expected: ["explain_query"] },
    { recommended: ["run_readonly_query", "get_resource_profile"], expected: ["list_targets", "describe_table", "explain_query", "get_pg_lock_evidence"] },
  ])("only recommends bridge-allowed tools for query assist with $recommended", async ({ recommended, expected }) => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"));
    renderHarness({ recommendedMcpTools: recommended });
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));

    const label = await screen.findByText(en.byoa.context.mcpToolsLabel);
    const card = within(screen.getByTestId("byoa-attached-context-card"));
    expect(label).toBeVisible();
    expect(card.getAllByRole("code").map((tool) => tool.textContent)).toEqual(expected);
  });

  it.each([true, false])("disables unbound SQL insertion and explains the current destination (workbench=%s)", async (isOnWorkbench) => {
    const insertHandler = isOnWorkbench ? vi.fn<QueryInsertHandler>().mockReturnValue({ ok: true }) : undefined;
    const { emit } = await startTurn({ withBinding: false, insertHandler });
    await act(async () => {
      emit(1, "message.delta", { delta: "```sql\nSELECT 1;\n```" });
      emit(2, "turn.completed", { stopReason: "end_turn" });
    });
    const proposal = within(screen.getByTestId("byoa-sql-proposal-card"));
    expect(proposal.getByTestId("byoa-insert-sql-button")).toBeDisabled();
    if (isOnWorkbench) {
      expect(proposal.getByText("Switch to a matching SQL worksheet to insert directly.")).toBeVisible();
      expect(proposal.queryByText(en.byoa.sqlProposal.openWorkbenchHint)).not.toBeInTheDocument();
    } else {
      expect(proposal.getByText(en.byoa.sqlProposal.openWorkbenchHint)).toBeVisible();
    }
  });

  it("keeps a proposal inserted after the drawer unmounts and reopens", async () => {
    const insertHandler = vi.fn<QueryInsertHandler>().mockReturnValue({ ok: true });
    const { emit, user } = await startTurn({ insertHandler });
    await act(async () => {
      emit(1, "message.delta", { delta: "```sql\nSELECT 1;\n```" });
      emit(2, "turn.completed", { stopReason: "end_turn" });
    });

    await user.click(screen.getByTestId("byoa-insert-sql-button"));
    expect(insertHandler).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId("byoa-drawer-close"));
    await waitFor(() => expect(screen.queryByTestId("byoa-copilot-drawer")).not.toBeInTheDocument());
    await user.click(screen.getByTestId("open-drawer-btn"));

    const insertButton = screen.getByTestId("byoa-insert-sql-button");
    expect(insertButton).toHaveTextContent(en.byoa.sqlProposal.inserted);
    expect(insertButton).toBeDisabled();
    await user.click(insertButton);
    expect(insertHandler).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["en", "Workspace is reloading. Try inserting again in a moment."],
    ["zh-CN", "工作区正在重新加载，请稍后重试插入。"],
  ] as const)("explains a workspace reload instead of an invalid target (%s)", async (locale, copy) => {
    const insertHandler = vi.fn<QueryInsertHandler>().mockReturnValue({ ok: false, reason: "reloading" });
    const { emit, user } = await startTurn({ insertHandler, locale });
    await act(async () => {
      emit(1, "message.delta", { delta: "```sql\nSELECT 1;\n```" });
      emit(2, "turn.completed", { stopReason: "end_turn" });
    });

    await user.click(screen.getByTestId("byoa-insert-sql-button"));

    const alert = screen.getByTestId("byoa-sql-insert-error");
    expect(alert).toHaveTextContent(copy);
    expect(alert).not.toHaveTextContent((locale === "en" ? en : zhCN).byoa.sqlProposal.unavailable);
  });

  it("treats the /query route as the workbench even without an editor insert handler", async () => {
    usePathnameMock.mockReturnValue("/query");
    try {
      const { emit } = await startTurn();
      await act(async () => {
        emit(1, "message.delta", { delta: "```sql\nSELECT 1;\n```" });
        emit(2, "turn.completed", { stopReason: "end_turn" });
      });
      const proposal = within(screen.getByTestId("byoa-sql-proposal-card"));
      expect(proposal.getByTestId("byoa-insert-sql-button")).toBeDisabled();
      expect(proposal.getByText(en.byoa.sqlProposal.sqlWorksheetRequired)).toBeVisible();
      expect(proposal.queryByText(en.byoa.sqlProposal.openWorkbenchHint)).not.toBeInTheDocument();
    } finally {
      usePathnameMock.mockReturnValue("/overview");
    }
  });

  it.each([
    ["en", "save_investigation_draft requires explicit investigations:draft token scope"],
    ["zh-CN", "调用 save_investigation_draft 需显式勾选 investigations:draft 令牌权限"],
  ] as const)("qualifies the investigation draft tool's scope in %s", async (locale, scopeNote) => {
    const user = userEvent.setup();
    const envelope = buildSavedInvestigationContext({
      runId: 7,
      serviceId: 30,
      environmentId: 1,
      windowStart: "2026-12-05T10:00:00Z",
      windowEnd: "2026-12-05T12:00:00Z",
      topologyTruncated: false,
      deploymentTruncated: false,
    });
    expect(envelope.recommendedMcpTools).not.toContain("save_investigation_draft");
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"))
      .mockResolvedValue(new Response(null, { status: 204 }));
    render(
      <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : zhCN}>
        <ByoaCopilotProvider>
          <ByoaTriggerButton action="investigation_draft" envelope={envelope} data-testid="draft-trigger" />
          <ByoaTriggerButton action="query_assist" envelope={buildQueryErrorContext({ targetId: 30 })} data-testid="query-trigger" />
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>,
    );
    await user.click(screen.getByTestId("draft-trigger"));
    expect(screen.getByText(scopeNote)).toBeInTheDocument();
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await screen.findByTestId("byoa-prompt-input");
    expect(screen.getByText(scopeNote)).toBeInTheDocument();
    await user.click(screen.getByTestId("query-trigger"));
    expect(screen.queryByText(scopeNote)).not.toBeInTheDocument();
  });

  it.each(["retry", "clear locally"])("lets the operator %s after bridge revocation fails", async (action) => {
    const { user } = await startTurn();
    const response = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(response.promise);
    const drawer = screen.getByTestId("byoa-copilot-drawer");
    const disconnect = screen.getByTestId("byoa-disconnect-button");
    await user.click(disconnect);
    expect(disconnect).toBeDisabled();
    expect(drawer).toHaveAttribute("data-connection-status", "connected");
    await act(async () => { response.reject(new TypeError("Network unavailable")); });

    const banner = screen.getByTestId("byoa-disconnect-error");
    expect(banner).toHaveClass("shrink-0");
    expect(banner).toHaveAttribute("role", "alert");
    expect(banner).toHaveTextContent(en.byoa.errors.disconnectFailed);
    expect(banner).toHaveTextContent(en.byoa.errors.disconnectFailedDetail);
    await user.click(within(banner).getByTestId(action === "retry"
      ? "byoa-retry-disconnect" : "byoa-force-local-disconnect"));
    expect(drawer).toHaveAttribute("data-connection-status", "disconnected");
    expect(screen.queryByTestId("byoa-disconnect-error")).toBeNull();
    const revocations = fetchMock.mock.calls.filter(([url, init]) =>
      String(url).endsWith("/v1/auth/session") && init.method === "DELETE");
    expect(revocations).toHaveLength(action === "retry" ? 2 : 1);
  });

  it("reserves the desktop drawer width below the sticky Topbar only while Copilot is open", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(Response.json({}));
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <AccentProvider>
          <EnvironmentProvider>
            <AppShell><button type="button">Page action</button></AppShell>
          </EnvironmentProvider>
        </AccentProvider>
      </NextIntlClientProvider>,
    );
    const region = screen.getByTestId("app-shell-main-region");
    const toggle = screen.getByTestId("topbar-byoa-toggle");
    expect(region).toHaveAttribute("data-byoa-docked", "false");
    expect(region).toContainElement(screen.getByRole("main"));
    expect(toggle.closest("header")).toHaveClass("sticky", "top-0", "z-30");
    expect(region).not.toHaveClass("lg:pr-[380px]");
    expect(region).not.toHaveClass("xl:pr-[440px]");

    await user.click(toggle);
    expect(region).toHaveAttribute("data-byoa-docked", "true");
    expect(region).toHaveClass("lg:pr-[380px]", "xl:pr-[440px]");
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveClass("lg:top-16", "lg:w-[380px]", "xl:w-[440px]");

    await user.click(screen.getByTestId("byoa-drawer-close"));
    expect(region).toHaveAttribute("data-byoa-docked", "false");
    expect(region).not.toHaveClass("lg:pr-[380px]");
    expect(region).not.toHaveClass("xl:pr-[440px]");
  });

  it.each([
    ["reset", 503], ["context", 503], ["adapter", 503], ["workspace", 503], ["stop", 503], ["reset", 401],
  ] as const)("handles a late session close after %s returning HTTP %s", async (action, status) => {
    const user = userEvent.setup();
    const creation = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test", {
      ...MOCK_CAPABILITIES,
      adapters: MOCK_CAPABILITIES.adapters.map((adapter) => ({ ...adapter, available: true })),
      workspaces: [...MOCK_CAPABILITIES.workspaces, { id: "ws-2", label: "Other workspace" }],
    })).mockReturnValueOnce(creation.promise)
      .mockResolvedValueOnce(new Response(null, { status }))
      .mockResolvedValue(new Response(null, { status: 204 }));

    function SwitchContext() {
      const { setSelectedAdapter, setSelectedWorkspaceId } = useByoaCopilot();
      return (
        <>
          <ByoaTriggerButton action="query_assist" envelope={buildQueryErrorContext({ targetId: 31 })} data-testid="other-context" />
          <button type="button" onClick={() => setSelectedAdapter("acp")}>Switch adapter</button>
          <button type="button" onClick={() => setSelectedWorkspaceId("ws-2")}>Switch workspace</button>
        </>
      );
    }
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaCopilotProvider>
          <Harness />
          <SwitchContext />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>,
    );
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Suggest a query");
    await user.click(screen.getByTestId("byoa-send-button"));
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions$/), expect.objectContaining({ method: "POST" }));

    if (action === "reset") await user.click(screen.getByTestId("byoa-reset-session"));
    if (action === "context") await user.click(screen.getByTestId("other-context"));
    if (action === "adapter") await user.click(screen.getByRole("button", { name: "Switch adapter" }));
    if (action === "workspace") await user.click(screen.getByRole("button", { name: "Switch workspace" }));
    if (action === "stop") await user.click(screen.getByTestId("byoa-stop-button"));
    await act(async () => creation.resolve(Response.json({ sessionId: "late-session" })));
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions\/late-session$/), expect.objectContaining({ method: "DELETE" }));

    if (status === 401) {
      expect(screen.getByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.session_expired);
      expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "disconnected");
    } else {
      expect(within(screen.getByTestId("byoa-teardown-error")).getByRole("button", { name: "Retry close" })).toBeEnabled();
    }
  });

  it.each(["reset", "context"])("expires the connection when a pending session create returns 401 after %s", async (action) => {
    const user = userEvent.setup();
    const creation = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"))
      .mockReturnValueOnce(creation.promise)
      .mockResolvedValue(new Response(null, { status: 204 }));
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaCopilotProvider>
          <Harness />
          <ByoaTriggerButton action="query_assist" envelope={buildQueryErrorContext({ targetId: 31 })} data-testid="other-context" />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>,
    );
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Suggest a query");
    await user.click(screen.getByTestId("byoa-send-button"));
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions$/), expect.objectContaining({ method: "POST" }));

    if (action === "reset") await user.click(screen.getByTestId("byoa-reset-session"));
    else await user.click(screen.getByTestId("other-context"));
    await act(async () => creation.resolve(new Response(null, { status: 401 })));

    expect(await screen.findByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.session_expired);
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "disconnected");
  });

  it("ignores a stale 401 from a previous connection generation after re-pairing", async () => {
    const user = userEvent.setup();
    const staleCreation = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-old"))
      .mockReturnValueOnce(staleCreation.promise)
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(pairingResponse("token-new"));
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-OLD");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Suggest a query");
    await user.click(screen.getByTestId("byoa-send-button"));
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions$/), expect.objectContaining({ method: "POST" }));
    await user.click(screen.getByTestId("byoa-disconnect-button"));
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "disconnected");

    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-NEW");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await screen.findByTestId("byoa-prompt-input");
    await act(async () => staleCreation.resolve(new Response(null, { status: 401 })));

    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "connected");
    expect(screen.queryByTestId("byoa-pairing-error")).toBeNull();
  });

  it.each(["reset", "re-pairing"])("handles a late Stop 401 after %s by connection generation", async (action) => {
    const { user } = await startTurn();
    const cancellation = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(cancellation.promise);
    await user.click(screen.getByTestId("byoa-stop-button"));
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions\/session\/cancel$/), expect.objectContaining({ method: "POST" }));

    if (action === "reset") {
      await user.click(screen.getByTestId("byoa-reset-session"));
      expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions\/session$/), expect.objectContaining({ method: "DELETE" }));
    } else {
      await user.click(screen.getByTestId("byoa-disconnect-button"));
      fetchMock.mockResolvedValueOnce(pairingResponse("token-new"));
      await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-NEW");
      await user.click(screen.getByTestId("byoa-connect-button"));
      await screen.findByTestId("byoa-prompt-input");
    }
    const drawer = screen.getByTestId("byoa-copilot-drawer");
    expect(drawer).toHaveAttribute("data-connection-status", "connected");
    const callsBeforeUnauthorized = fetchMock.mock.calls.length;
    await act(async () => cancellation.resolve(new Response(null, { status: 401 })));

    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeUnauthorized);
    if (action === "reset") {
      expect(drawer).toHaveAttribute("data-connection-status", "disconnected");
      expect(screen.getByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.session_expired);
    } else {
      expect(drawer).toHaveAttribute("data-connection-status", "connected");
      expect(screen.queryByTestId("byoa-pairing-error")).not.toBeInTheDocument();
    }
  });

  it("expires the connection when the SSE fetch returns 401 after Reset aborts it", async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"))
      .mockResolvedValueOnce(Response.json({ sessionId: "session" }))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Suggest a query");
    await user.click(screen.getByTestId("byoa-send-button"));
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions\/session\/events\?/), expect.objectContaining({ method: "GET" }));
    const signal = fetchMock.mock.lastCall?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    const drawer = screen.getByTestId("byoa-copilot-drawer");

    await user.click(screen.getByTestId("byoa-reset-session"));
    expect(signal?.aborted).toBe(true);
    expect(drawer).toHaveAttribute("data-connection-status", "connected");
    await act(async () => pending.resolve(new Response(null, { status: 401 })));
    expect(drawer).toHaveAttribute("data-connection-status", "disconnected");
    expect(screen.getByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.session_expired);
  });

  it("surfaces a close stalled before response headers in the connected body", async () => {
    await startTurn();
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementationOnce((_url: string, { signal }: RequestInit) => new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      }));
      fireEvent.click(screen.getByTestId("byoa-reset-session"));
      expect(screen.queryByTestId("byoa-teardown-error")).toBeNull();
      await act(async () => vi.advanceTimersByTimeAsync(10_000));

      const banner = screen.getByTestId("byoa-teardown-error");
      const body = banner.parentElement!;
      const transcript = screen.getByTestId("byoa-transcript").parentElement!;
      expect(within(banner).getByRole("button", { name: "Retry close" })).toBeEnabled();
      expect(body).toHaveClass("min-h-0", "flex-1", "overflow-y-auto", "overscroll-contain");
      expect(transcript).toHaveClass("min-h-[140px]", "flex-1", "overflow-y-auto", "overscroll-contain");
      expect(body).toContainElement(transcript);
      expect(screen.getByTestId("byoa-attached-context-card")).toHaveClass("shrink-0");
      expect(banner).toHaveClass("shrink-0");
      const composer = screen.getByTestId("byoa-send-button").closest("form");
      expect(body).toContainElement(composer);
      expect(composer).toHaveClass("shrink-0");
      expect(screen.getByTestId("byoa-drawer-close").closest("header")).toHaveClass("shrink-0");
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns keyboard focus to the composer when Reset removes itself", async () => {
    const { user } = await startTurn();
    const reset = screen.getByTestId("byoa-reset-session");
    reset.focus();
    expect(reset).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(reset).not.toBeInTheDocument();
    const drawer = screen.getByTestId("byoa-copilot-drawer");
    await waitFor(() => expect(within(drawer).getByTestId("byoa-prompt-input")).toHaveFocus());
  });

  it("continues retrying queued closes after a stalled error body and clears a stalled 404", async () => {
    const { user } = await startTurn();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await user.click(screen.getByTestId("byoa-reset-session"));
    const creation = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(creation.promise).mockResolvedValueOnce(new Response(null, { status: 503 }));
    await user.type(screen.getByTestId("byoa-prompt-input"), "Suggest another query");
    await user.click(screen.getByTestId("byoa-send-button"));
    await user.click(screen.getByTestId("byoa-reset-session"));
    await act(async () => creation.resolve(Response.json({ sessionId: "second-session" })));
    expect(screen.getByTestId("byoa-teardown-error")).toHaveTextContent(/2 previous local agent sessions/i);

    vi.useFakeTimers();
    try {
      const stalledResponse = (status: number) => new Response(new ReadableStream({}), { status });
      fetchMock.mockResolvedValueOnce(stalledResponse(503)).mockResolvedValueOnce(new Response(null, { status: 204 }));
      const retry = screen.getByTestId("byoa-retry-teardown");
      fireEvent.click(retry);
      expect(retry).toBeDisabled();
      expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions\/session$/), expect.objectContaining({ method: "DELETE" }));
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
      expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions\/second-session$/), expect.objectContaining({ method: "DELETE" }));
      expect(screen.getByTestId("byoa-teardown-error")).toHaveTextContent(/1 previous local agent session/i);
      expect(retry).toBeEnabled();

      fetchMock.mockResolvedValueOnce(stalledResponse(404));
      fireEvent.click(retry);
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.queryByTestId("byoa-teardown-error")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([204, 404])("retries a failed session teardown and clears the warning on HTTP %s", async (status) => {
    const { user } = await startTurn();
    fetchMock.mockResolvedValueOnce(Response.json({ code: "unavailable" }, { status: 503 }));
    await user.click(screen.getByTestId("byoa-reset-session"));

    const banner = await screen.findByTestId("byoa-teardown-error");
    expect(banner).toHaveAttribute("role", "alert");
    expect(banner).toHaveTextContent(/1 previous local agent session/i);
    const retry = within(banner).getByRole("button", { name: "Retry close" });
    expect(retry).toHaveAttribute("data-testid", "byoa-retry-teardown");
    const response = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(response.promise);
    await user.click(retry);
    expect(retry).toBeDisabled();
    await act(async () => response.resolve(new Response(null, { status })));

    expect(screen.queryByTestId("byoa-teardown-error")).toBeNull();
    const closes = fetchMock.mock.calls.filter(([url, init]) =>
      String(url).endsWith("/v1/sessions/session") && init.method === "DELETE");
    expect(closes).toHaveLength(2);
  });

  it.each(["reset", "retry"])("disconnects when session teardown returns 401 on %s", async (action) => {
    const { user } = await startTurn();
    const unauthorized = new Response(null, { status: 401 });
    if (action === "retry") {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(unauthorized);
    } else {
      fetchMock.mockResolvedValueOnce(unauthorized);
    }
    await user.click(screen.getByTestId("byoa-reset-session"));
    if (action === "retry") await user.click(await screen.findByTestId("byoa-retry-teardown"));

    expect(await screen.findByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.session_expired);
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "disconnected");
    expect(screen.queryByTestId("byoa-teardown-error")).toBeNull();
  });

  it("clears the failed session teardown on full disconnect and re-pair", async () => {
    const { user } = await startTurn();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await user.click(screen.getByTestId("byoa-reset-session"));
    await screen.findByTestId("byoa-teardown-error");
    const staleRetry = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(staleRetry.promise);
    await user.click(screen.getByTestId("byoa-retry-teardown"));
    const retrySignal = fetchMock.mock.lastCall?.[1].signal as AbortSignal;
    expect(retrySignal.aborted).toBe(false);
    await user.click(screen.getByTestId("byoa-disconnect-button"));
    expect(retrySignal.aborted).toBe(true);
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "disconnected");
    expect(screen.queryByTestId("byoa-teardown-error")).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/v1\/auth\/session$/), expect.objectContaining({ method: "DELETE" }));

    fetchMock.mockResolvedValueOnce(pairingResponse("token-new"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-NEW");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await screen.findByTestId("byoa-prompt-input");
    await act(async () => staleRetry.resolve(new Response(null, { status: 401 })));
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "connected");
    expect(screen.queryByTestId("byoa-teardown-error")).toBeNull();
  });

  it("follows text appended to the last message until the operator scrolls away", async () => {
    const { emit } = await startTurn();
    const transcript = screen.getByTestId("byoa-transcript");
    const scrollContainer = transcript.parentElement!;
    Object.defineProperties(scrollContainer, {
      scrollHeight: { value: 500 },
      clientHeight: { value: 200 },
      scrollTop: { value: 0, writable: true },
    });
    await act(async () => { emit(1, "message.delta", { delta: "First chunk" }); });
    expect(scrollContainer.scrollTop).toBe(500);

    scrollContainer.scrollTop = 200;
    fireEvent.scroll(scrollContainer);
    await act(async () => { emit(2, "message.delta", { delta: " and more" }); });
    expect(transcript).toHaveTextContent("First chunk and more");
    expect(scrollContainer.scrollTop).toBe(200);

    scrollContainer.scrollTop = 260;
    fireEvent.scroll(scrollContainer);
    await act(async () => { emit(3, "message.delta", { delta: " again" }); });
    expect(scrollContainer.scrollTop).toBe(500);
  });

  it("scrolls only the transcript while streaming, never the outer drawer body", async () => {
    const { emit } = await startTurn();
    const transcript = screen.getByTestId("byoa-transcript");
    const scrollContainer = transcript.parentElement!;
    const drawerBody = scrollContainer.parentElement!;
    Object.defineProperty(scrollContainer, "scrollHeight", { value: 500 });
    drawerBody.scrollTop = 240;
    scrollIntoView.mockClear();

    await act(async () => { emit(1, "message.delta", { delta: "Streamed chunk" }); });

    expect(transcript).toHaveTextContent("Streamed chunk");
    expect(scrollContainer.scrollTop).toBe(scrollContainer.scrollHeight);
    expect(drawerBody.scrollTop).toBe(240);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("labels ACP buttons by their permission scope even when runtime names are misleading", async () => {
    const { emit } = await startTurn();
    await act(async () => {
      emit(1, "approval.requested", {
        approvalId: "scope",
        options: [
          { optionId: "opt-1", kind: "allow_always", name: "Allow once" },
          { optionId: "opt-2", kind: "reject_once", name: "Reject always" },
          { optionId: "opt-3", kind: "reject_once", name: "Allow once" },
          { optionId: "opt-4", kind: "unknown", name: "Approve" },
        ],
      });
    });
    const card = within(screen.getByTestId("byoa-approval-card-scope"));
    expect(card.getByTestId("byoa-approval-option-scope-opt-1")).toHaveAccessibleName("Allow always");
    expect(card.queryByRole("button", { name: "Allow once" })).toBeNull();
    expect(card.getByTestId("byoa-approval-option-scope-opt-2")).toHaveAccessibleName("Reject once (1): Reject always");
    expect(card.getByTestId("byoa-approval-option-scope-opt-3")).toHaveAccessibleName("Reject once (2): Allow once");
    expect(card.getByRole("button", { name: en.byoa.approval.unsupportedOption })).toBeDisabled();
  });

  it("disables an approval option whose kind is not a string", () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaApprovalCard
          approval={{
            approvalId: "malformed",
            sessionId: "session",
            kind: "permission",
            title: "Approval required",
            options: [{ optionId: "opt-1", kind: ["allow_always"] as unknown as string, name: "Allow always" }],
          }}
          onResolve={vi.fn()}
        />
      </NextIntlClientProvider>,
    );
    const button = screen.getByRole("button", { name: en.byoa.approval.unsupportedOption });
    expect(button).toBeDisabled();
  });

  it.each([
    { names: ["  Scope A  ", "Scope B"], labels: ["Allow once (1): Scope A", "Allow once (2): Scope B"] },
    { names: ["Scope", "Scope\u200B"], labels: ["Allow once (1): Scope", "Allow once (2): Scope"] },
    { names: ["Café", "Cafe\u0301"], labels: ["Allow once (1): Café", "Allow once (2): Café"] },
    { names: ["e\u034F\u0301", "Plain"], labels: ["Allow once (1): é", "Allow once (2): Plain"] },
    { names: ["e\u{E0100}\u0301", "Plain"], labels: ["Allow once (1): é", "Allow once (2): Plain"] },
    { names: ["read\tonly\nscope", "read\u0085only"], labels: ["Allow once (1): read only scope", "Allow once (2): read only"] },
    { names: ["x".repeat(60), "Plain"], labels: [`Allow once (1): ${"x".repeat(48)}`, "Allow once (2): Plain"] },
    { names: ["Same name", " Same name "], labels: ["Allow once (1): Same name", "Allow once (2): Same name"] },
    { names: ["   ", "\n"], labels: ["Allow once (1)", "Allow once (2)"] },
  ])("uses canonical approval labels and distinguishes duplicate kinds with names $names", ({ names, labels }) => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaApprovalCard
          approval={{
            approvalId: "hinted",
            sessionId: "session",
            kind: "permission",
            title: "Approval required",
            options: [
              ...names.map((name, index) => ({ optionId: `opt-${index}`, kind: "allow_once", name })),
              { optionId: "always", kind: "allow_always", name: "Allow once" },
            ],
          }}
          onResolve={vi.fn()}
        />
      </NextIntlClientProvider>,
    );
    const card = within(screen.getByTestId("byoa-approval-card-hinted"));
    const firstOption = card.getByTestId("byoa-approval-option-hinted-opt-0");
    const secondOption = card.getByTestId("byoa-approval-option-hinted-opt-1");
    expect(firstOption).toHaveAccessibleName(labels[0]);
    expect(secondOption).toHaveAccessibleName(labels[1]);
    expect(firstOption).toHaveClass("whitespace-normal", "[overflow-wrap:anywhere]");
    expect(secondOption).toHaveClass("whitespace-normal", "[overflow-wrap:anywhere]");
    expect(firstOption.querySelector("span")).toHaveClass("min-w-0", "[overflow-wrap:anywhere]");
    expect(card.getByTestId("byoa-approval-option-hinted-always")).toHaveAccessibleName("Allow always");
  });

  it("scrolls to a replacement approval when both events arrive in one batch", async () => {
    const { emit } = await startTurn();
    await act(async () => { emit(1, "approval.requested", { approvalId: "approval-1" }); });
    expect(screen.getByTestId("byoa-approval-card-approval-1")).toBeVisible();
    const scrollContainer = screen.getByTestId("byoa-transcript").parentElement!;
    Object.defineProperty(scrollContainer, "scrollHeight", { value: 800 });

    await act(async () => {
      emit(2, "approval.resolved", { approvalId: "approval-1", decision: "approve" });
      emit(3, "approval.requested", { approvalId: "approval-2", detail: "Review\n".repeat(100) });
    });
    const approvals = screen.getByTestId("byoa-approval-section");
    expect(within(approvals).getByTestId("byoa-approval-card-approval-2")).toBeVisible();
    expect(within(approvals).queryByTestId("byoa-approval-card-approval-1")).not.toBeInTheDocument();
    expect(scrollContainer.scrollTop).toBe(800);
  });

  it("keeps following the live tail after an approval scroll and resolution", async () => {
    const { emit } = await startTurn();
    const transcript = screen.getByTestId("byoa-transcript");
    const scrollContainer = transcript.parentElement!;
    let scrollHeight = 2400;
    let scrollTop = 0;
    Object.defineProperties(scrollContainer, {
      scrollHeight: { get: () => scrollHeight },
      clientHeight: { value: 400 },
      scrollTop: {
        get: () => scrollTop,
        set: (value: number) => { scrollTop = Math.min(value, scrollHeight - 400); },
      },
    });
    await act(async () => {
      emit(1, "message.delta", { delta: "Long transcript\n".repeat(100) });
      emit(2, "tool.started", { toolCallId: "tool-1", name: "describe_table" });
    });
    scrollHeight = 2800;
    await act(async () => {
      emit(3, "approval.requested", { approvalId: "long-approval", kind: "command", detail: "Review\n".repeat(100) });
    });
    expect(transcript.nextElementSibling).toBe(screen.getByTestId("byoa-approval-section"));
    expect(scrollContainer.scrollTop).toBe(2400);
    // Content can grow before the browser dispatches the programmatic scroll event.
    scrollHeight = 3000;
    fireEvent.scroll(scrollContainer);

    await act(async () => { emit(4, "approval.resolved", { approvalId: "long-approval", decision: "approve" }); });
    expect(screen.queryByTestId("byoa-approval-section")).not.toBeInTheDocument();
    await act(async () => {
      emit(5, "tool.progress", { toolCallId: "tool-1", message: "Loading columns" });
      emit(6, "message.delta", { delta: "After approval" });
    });
    expect(transcript).toHaveTextContent("Loading columns");
    expect(transcript).toHaveTextContent("After approval");
    expect(scrollContainer.scrollTop).toBe(2600);
  });

  it("keeps Send and approvals disabled while Disconnect revokes, and Stop available", async () => {
    const revoke = Promise.withResolvers<Response>();
    const secondRevoke = Promise.withResolvers<Response>();
    let resolveApproval!: ByoaCopilotContextValue["resolveApproval"];
    const { user, emit } = await startTurn({ onResolveApproval: (resolve) => { resolveApproval = resolve; } });
    await act(async () => { emit(1, "approval.requested", { approvalId: "disconnect", kind: "command" }); });
    const approvalButtons = within(screen.getByTestId("byoa-approval-card-disconnect")).getAllByRole("button");
    const disconnect = screen.getByTestId("byoa-disconnect-button");
    fetchMock.mockReturnValueOnce(revoke.promise);
    await user.click(disconnect);

    await act(async () => { await resolveApproval("disconnect", "approve"); });
    for (const button of approvalButtons) {
      expect(button).toBeDisabled();
      await user.click(button);
    }
    expect(screen.getByTestId("byoa-stop-button")).toBeEnabled();
    expect(fetchMock.mock.calls.filter(([url, init]) =>
      init?.method === "POST" && String(url).includes("/approvals/"),
    )).toHaveLength(0);

    await act(async () => { revoke.resolve(new Response(null, { status: 503 })); });
    await waitFor(() => expect(approvalButtons[0]).toBeEnabled());
    await act(async () => { emit(2, "turn.completed", { stopReason: "end_turn" }); });

    const prompt = screen.getByTestId("byoa-prompt-input");
    const send = screen.getByTestId("byoa-send-button");
    await user.type(prompt, "Try another query");
    fetchMock.mockReturnValueOnce(secondRevoke.promise);
    await user.click(disconnect);
    expect(send).toBeDisabled();
    fireEvent.submit(prompt.closest("form")!);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/turns"))).toHaveLength(1);

    await act(async () => { secondRevoke.resolve(new Response(null, { status: 503 })); });
    await waitFor(() => expect(send).toBeEnabled());
  });

  it("reenables the composer after a submitted turn and sign-out both fail", async () => {
    const post = Promise.withResolvers<Response>();
    const revoke = Promise.withResolvers<Response>();
    const sse = createControlledSseStream();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"))
      .mockResolvedValueOnce(Response.json({ sessionId: "session" }))
      .mockResolvedValueOnce(new Response(sse.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockReturnValueOnce(post.promise)
      .mockReturnValueOnce(revoke.promise)
      .mockResolvedValue(new Response(null, { status: 204 }));
    renderHarness({ showSignOutControls: true });
    const user = userEvent.setup();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const prompt = await screen.findByTestId("byoa-prompt-input");
    await user.type(prompt, "Suggest a query");
    await user.click(screen.getByTestId("byoa-send-button"));
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/turns$/), expect.anything()));
    expect(prompt).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Begin sign-out" }));
    await user.click(screen.getByTestId("byoa-disconnect-button"));
    await act(async () => { post.resolve(new Response(null, { status: 503 })); });
    expect(await screen.findByTestId("byoa-turn-error")).toBeVisible();
    await act(async () => { revoke.resolve(new Response(null, { status: 503 })); });
    await user.click(screen.getByRole("button", { name: "End sign-out" }));

    expect(prompt).toBeEnabled();
    await user.type(prompt, "Try again");
    expect(screen.getByTestId("byoa-send-button")).toBeEnabled();
  });

  it("disables approval decisions and Send during sign-out while leaving Stop available", async () => {
    const { user, emit } = await startTurn({ showSignOutControls: true });
    await act(async () => { emit(1, "approval.requested", { approvalId: "sign-out", kind: "command" }); });
    const approvalButtons = within(screen.getByTestId("byoa-approval-card-sign-out")).getAllByRole("button");
    const begin = screen.getByRole("button", { name: "Begin sign-out" });
    const end = screen.getByRole("button", { name: "End sign-out" });
    const stop = screen.getByTestId("byoa-stop-button");

    await user.click(begin);
    for (const button of approvalButtons) {
      expect(button).toBeDisabled();
      await user.click(button);
    }
    expect(fetchMock.mock.calls.filter(([url, init]) =>
      init?.method === "POST" && String(url).includes("/approvals/"),
    )).toHaveLength(0);
    await user.click(end);
    for (const button of approvalButtons) expect(button).toBeEnabled();

    await user.click(begin);
    expect(stop).toBeEnabled();
    fetchMock.mockResolvedValueOnce(Response.json({ canceled: true }));
    await user.click(stop);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/cancel$/), expect.objectContaining({ method: "POST" }));
    await act(async () => { emit(2, "turn.completed", { stopReason: "cancelled" }); });

    const prompt = screen.getByTestId("byoa-prompt-input");
    const send = screen.getByTestId("byoa-send-button");
    await user.type(prompt, "Try another query");
    expect(send).toBeDisabled();
    fetchMock.mockClear();
    await user.click(send);
    fireEvent.keyDown(prompt, { key: "Enter" });
    fireEvent.submit(prompt.closest("form")!);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prompt).toHaveValue("Try another query");

    await user.click(end);
    expect(send).toBeEnabled();
    const stream = createControlledSseStream();
    fetchMock.mockResolvedValueOnce(new Response(stream.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockResolvedValueOnce(Response.json({ turnId: "next-turn" }, { status: 202 }));
    await user.click(send);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/turns$/), expect.objectContaining({ method: "POST" }));
  });

  it("blocks approval decisions while a Stop request is pending", async () => {
    let resolveApproval!: ByoaCopilotContextValue["resolveApproval"];
    const { user, emit } = await startTurn({ onResolveApproval: (resolve) => { resolveApproval = resolve; } });
    const cancel = Promise.withResolvers<Response>();
    await act(async () => { emit(1, "approval.requested", { approvalId: "approval-stop", kind: "command" }); });
    expect(screen.getByTestId("byoa-approval-card-approval-stop")).toBeVisible();
    const approve = screen.getByTestId("byoa-approval-approve-approval-stop");
    const decline = screen.getByTestId("byoa-approval-decline-approval-stop");
    expect(approve).toBeEnabled();
    expect(decline).toBeEnabled();

    fetchMock.mockReturnValueOnce(cancel.promise);
    await user.click(screen.getByTestId("byoa-stop-button"));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/cancel$/), expect.objectContaining({ method: "POST" }));
    expect(screen.getByTestId("byoa-stop-button")).toBeDisabled();
    expect.soft(approve).toBeDisabled();
    expect.soft(decline).toBeDisabled();
    await act(async () => { await resolveApproval("approval-stop", "approve"); });
    await act(async () => { cancel.resolve(Response.json({ canceled: true })); });
    expect(screen.getByTestId("byoa-stop-button")).toBeDisabled();
    await act(async () => { await resolveApproval("approval-stop", "decline"); });
    await act(async () => { emit(2, "turn.completed", { stopReason: "cancelled" }); });
    expect(fetchMock.mock.calls.filter(([url, init]) =>
      init?.method === "POST" && String(url).includes("/approvals/"),
    )).toHaveLength(0);
  });

  it("cancels a stalled pairing attempt without aborting its in-flight request", async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    renderHarness({ openInitially: true });
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-CANCEL");
    await user.click(screen.getByTestId("byoa-connect-button"));
    expect(screen.getByTestId("byoa-connect-button")).toBeDisabled();
    await user.click(screen.getByTestId("byoa-cancel-pairing"));
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "disconnected");
    expect(screen.getByTestId("byoa-connect-button")).toBeEnabled();
    expect(screen.queryByTestId("byoa-cancel-pairing")).not.toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[1]?.signal.aborted).toBe(false);
    expect(screen.queryByTestId("byoa-pairing-error")).not.toBeInTheDocument();

    // The bridge may have spent the code before the cancel, so its late token must be revoked.
    await act(async () => pending.resolve(pairingResponse("tok_late")));
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:4318/v1/auth/session",
      expect.objectContaining({ method: "DELETE", headers: expect.objectContaining({ Authorization: "Bearer tok_late" }) }),
    );
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "disconnected");
  });

  it("follows an existing tool call's progress and summary updates", async () => {
    const { emit } = await startTurn();
    await act(async () => {
      emit(1, "tool.started", { toolCallId: "tool-1", name: "describe_table" });
      emit(2, "tool.progress", { toolCallId: "tool-1", message: "Scanning columns" });
    });
    const transcript = screen.getByTestId("byoa-transcript");
    const scrollContainer = transcript.parentElement!;
    Object.defineProperty(scrollContainer, "scrollHeight", { value: 400, configurable: true });
    await act(async () => {
      emit(3, "tool.progress", { toolCallId: "tool-1", message: "Loading columns" });
    });
    expect(transcript).toHaveTextContent("Loading columns");
    expect(scrollContainer.scrollTop).toBe(400);

    await act(async () => {
      emit(4, "tool.completed", { toolCallId: "tool-1", summary: "Columns loaded" });
    });
    Object.defineProperty(scrollContainer, "scrollHeight", { value: 500 });
    await act(async () => {
      emit(5, "tool.completed", { toolCallId: "tool-1", summary: "Columns loaded and verified" });
    });
    expect(transcript).toHaveTextContent("Columns loaded and verified");
    expect(scrollContainer.scrollTop).toBe(500);
  });

  it("keeps the viewport in place when an approval arrives during manual scrollback", async () => {
    const { emit } = await startTurn();
    const scrollContainer = screen.getByTestId("byoa-transcript").parentElement!;
    Object.defineProperties(scrollContainer, {
      scrollHeight: { value: 1500 },
      clientHeight: { value: 200 },
    });
    fireEvent.scroll(scrollContainer);
    await act(async () => {
      emit(1, "approval.requested", { approvalId: "approval-scrolled", kind: "command" });
      emit(2, "message.delta", { delta: "New text while reading earlier messages" });
    });
    expect(screen.getByTestId("byoa-approval-card-approval-scrolled")).toBeInTheDocument();
    expect(screen.getByTestId("byoa-transcript")).toHaveTextContent("New text while reading earlier messages");
    expect(scrollContainer.scrollTop).toBe(0);
  });

  it("sends Stop before turn response headers and recovers the composer at the cancel deadline", async () => {
    const user = userEvent.setup();
    const sse = createControlledSseStream();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-submit"))
      .mockResolvedValueOnce(Response.json({ sessionId: "session" }))
      .mockResolvedValueOnce(new Response(sse.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockImplementationOnce((_url: string, { signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }))
      .mockResolvedValueOnce(Response.json({ canceled: false }, { status: 202 }))
      .mockResolvedValue(new Response(null, { status: 204 }));
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const input = await screen.findByTestId("byoa-prompt-input");
    await user.type(input, "Suggest a query");

    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(screen.getByTestId("byoa-send-button")); });
      expect(fetchMock).toHaveBeenLastCalledWith(
        "http://127.0.0.1:4318/v1/sessions/session/turns", expect.objectContaining({ method: "POST" }),
      );
      await act(async () => { fireEvent.click(screen.getByTestId("byoa-stop-button")); });
      expect(fetchMock).toHaveBeenLastCalledWith(
        "http://127.0.0.1:4318/v1/sessions/session/cancel", expect.objectContaining({ method: "POST" }),
      );
      expect(screen.getByTestId("byoa-stop-button")).toHaveTextContent(en.byoa.composer.stopping);
      expect(input).toBeDisabled();

      await act(async () => { await vi.advanceTimersByTimeAsync(CANCEL_TERMINAL_TIMEOUT_MS); });
      expect(fetchMock).toHaveBeenLastCalledWith(
        "http://127.0.0.1:4318/v1/sessions/session", expect.objectContaining({ method: "DELETE" }),
      );
      expect(sse.stream.locked).toBe(false);
      expect(screen.queryByTestId("byoa-stop-button")).not.toBeInTheDocument();
      expect(input).toBeEnabled();
      fireEvent.change(input, { target: { value: "Next prompt" } });
      expect(screen.getByTestId("byoa-send-button")).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["POST first", "completion first"] as const)(
    "keeps the composer locked until a pending start POST settles (%s)",
    async (order) => {
      const user = userEvent.setup();
      const sse = createControlledSseStream();
      const post = Promise.withResolvers<Response>();
      fetchMock.mockResolvedValueOnce(pairingResponse("token-submit"))
        .mockResolvedValueOnce(Response.json({ sessionId: "session" }))
        .mockResolvedValueOnce(new Response(sse.stream, { headers: { "content-type": "text/event-stream" } }))
        .mockReturnValueOnce(post.promise)
        .mockImplementation(async (url: string, init?: RequestInit) => {
          if (init?.method === "DELETE") return new Response(null, { status: 204 });
          throw new Error(`Unexpected bridge route ${url}`);
        });
      renderHarness();
      await user.click(screen.getByTestId("harness-query-trigger"));
      await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
      await user.click(screen.getByTestId("byoa-connect-button"));
      await user.type(await screen.findByTestId("byoa-prompt-input"), "Suggest a query");
      await user.click(screen.getByTestId("byoa-send-button"));

      const input = screen.getByTestId("byoa-prompt-input");
      const complete = async () => {
        await act(async () => {
          for (const [seq, type, payload] of [
            [1, "turn.started", {}],
            [2, "turn.completed", { stopReason: "end_turn" }],
          ] as const) {
            sse.emit({ seq, sessionId: "session", turnId: "turn", type, payload, timestamp: "" });
          }
        });
      };

      if (order === "completion first") {
        await complete();
        expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.completed);
        expect(screen.getByTestId("byoa-send-button")).toBeDisabled();
        expect(screen.getByTestId("byoa-quick-prompt-explain")).toBeDisabled();
      } else {
        expect(screen.getByTestId("byoa-stop-button")).toBeEnabled();
      }
      expect(input).toBeDisabled();

      await act(async () => { post.resolve(Response.json({ turnId: "turn" }, { status: 202 })); });
      if (order === "POST first") {
        expect(input).toBeDisabled();
        await complete();
      }
      await waitFor(() => expect(input).toBeEnabled());
      await user.type(input, "Next prompt");
      expect(screen.getByTestId("byoa-send-button")).toBeEnabled();
    },
  );

  it.each(["en", "zh-CN"] as const)("announces replay and recovery separately from approvals in %s", async (locale) => {
    const copy = (locale === "en" ? en : zhCN).byoa;
    const { user, emit, close } = await startTurn({ locale });
    const options = [{ optionId: "opt-1", name: "Allow", kind: "allow_once" }];
    await act(async () => {
      emit(1, "approval.requested", { approvalId: "approval-1", options });
      emit(2, "approval.requested", { approvalId: "approval-2", options });
    });
    expect(screen.getByTestId("byoa-approval-option-approval-1-opt-1")).toBeEnabled();
    expect(screen.getByTestId("byoa-approval-option-approval-2-opt-1")).toBeEnabled();
    expect(screen.getByTestId("byoa-approval-live")).toHaveTextContent(copy.status.approvalRequired);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 410 }));
    await act(async () => { close(); });
    expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(copy.status.reconnecting);
    expect(screen.getByTestId("byoa-approval-live")).toHaveTextContent(copy.status.approvalRequired);
    await waitFor(() => expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(copy.errors.replay_gap));
    expect(screen.getByTestId("byoa-approval-live")).toBeEmptyDOMElement();
    expect(screen.getByTestId("byoa-turn-error")).toHaveTextContent(copy.errors.replay_gap);
    await user.type(screen.getByTestId("byoa-prompt-input"), "Try again");
    expect(screen.getByTestId("byoa-send-button")).toBeEnabled();
  });

  it("stops a running tool spinner when a replay gap fails the turn", async () => {
    const { emit, close } = await startTurn();
    await act(async () => {
      emit(1, "tool.started", { toolCallId: "tool-1", name: "describe_table" });
    });
    const pill = screen.getByTestId("byoa-tool-pill-tool-1");
    expect(pill).toHaveAttribute("data-tool-status", "running");
    expect(pill.querySelector(".animate-spin")).not.toBeNull();

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 410 }));
    await act(async () => { close(); });
    await waitFor(() => expect(screen.getByTestId("byoa-turn-error"))
      .toHaveTextContent(en.byoa.errors.replay_gap));
    expect(pill).toHaveAttribute("data-tool-status", "failed");
    expect(pill.querySelector(".animate-spin")).toBeNull();
  });

  it.each([
    { timing: "before", accepted: false, expectedDraft: "Unsent follow-up" },
    { timing: "after", accepted: true, expectedDraft: "" },
  ])("handles session closure $timing follow-up acceptance", async ({ accepted, expectedDraft }) => {
    const { user, emit } = await startTurn();
    await act(async () => { emit(1, "turn.completed", { stopReason: "end_turn" }); });

    const replay = createControlledSseStream();
    const start = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(new Response(replay.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockReturnValueOnce(start.promise);
    const input = screen.getByTestId("byoa-prompt-input");
    await user.type(input, "Unsent follow-up");
    await user.click(screen.getByTestId("byoa-send-button"));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/v1\/sessions\/session\/events\?afterSeq=1$/), expect.objectContaining({ method: "GET" }));
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/sessions\/session\/turns$/), expect.objectContaining({ method: "POST" }));
    expect(input).toHaveValue("");

    if (accepted) {
      await act(async () => {
        replay.emit({ seq: 2, sessionId: "session", turnId: "follow-up", type: "message.delta", payload: { delta: "Working on it" }, timestamp: "" });
      });
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.streaming);
    }
    await act(async () => {
      replay.emit({ seq: 3, sessionId: "session", type: "session.closed", payload: {}, timestamp: "" });
    });
    expect(screen.getByTestId("byoa-turn-error")).toHaveTextContent(en.byoa.errors.stream_disconnected);
    expect(input).toHaveValue(expectedDraft);
    if (!accepted) expect(screen.getByTestId("byoa-send-button")).toBeEnabled();
    await act(async () => start.resolve(new Response(null, { status: 404 })));
  });

  it("refuses an oversized prompt before sending and keeps it in the composer", async () => {
    const { user, emit } = await startTurn();
    await act(async () => { emit(1, "turn.completed", { stopReason: "end_turn" }); });
    const input = screen.getByTestId("byoa-prompt-input");
    await waitFor(() => expect(input).toBeEnabled());
    const transcript = screen.getByTestId("byoa-transcript");
    const messageCount = transcript.childElementCount;
    const calls = fetchMock.mock.calls.length;
    const oversized = "é".repeat(33_000);
    fireEvent.change(input, { target: { value: oversized } });
    await user.click(screen.getByTestId("byoa-send-button"));

    expect(screen.getByTestId("byoa-turn-error")).toHaveTextContent(en.byoa.errors.payload_too_large);
    expect(input).toHaveValue(oversized);
    expect(transcript.childElementCount).toBe(messageCount);
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  });

  it("keeps the bridge session and restores the prompt when the server rejects a turn as too large", async () => {
    const user = userEvent.setup();
    let turnPosts = 0;
    let sessionCreates = 0;
    let deletes = 0;
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return pairingResponse("token-test");
      if (url.endsWith("/v1/sessions")) {
        sessionCreates += 1;
        return Response.json({ sessionId: "session" });
      }
      if (url.includes("/v1/sessions/session/events")) {
        return new Response(createControlledSseStream().stream, { headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/v1/sessions/session/turns")) {
        turnPosts += 1;
        return turnPosts === 1
          ? Response.json({ code: "payload_too_large" }, { status: 413 })
          : Response.json({ turnId: `turn-${turnPosts}` }, { status: 202 });
      }
      if (init?.method === "DELETE") {
        deletes += 1;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected bridge route ${url}`);
    });
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const input = await screen.findByTestId("byoa-prompt-input");
    const prompt = "Shorten this prompt";
    await user.type(input, prompt);
    await user.click(screen.getByTestId("byoa-send-button"));

    await waitFor(() => expect(screen.getByTestId("byoa-turn-error"))
      .toHaveTextContent(en.byoa.errors.payload_too_large));
    expect(input).toHaveValue(prompt);
    expect(screen.getByTestId("byoa-transcript")).toBeEmptyDOMElement();
    expect(deletes).toBe(0);

    fireEvent.change(input, { target: { value: "Shorter" } });
    await user.click(screen.getByTestId("byoa-send-button"));
    await waitFor(() => expect(turnPosts).toBe(2));
    expect(sessionCreates).toBe(1);
    expect(deletes).toBe(0);
  });

  it("keeps the unsent prompt when an already-submitted turn is rejected with 401", async () => {
    const user = userEvent.setup();
    let turnPosts = 0;
    const sse = createControlledSseStream();
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return pairingResponse("token-test");
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "session" });
      if (url.includes("/v1/sessions/session/events")) {
        return new Response(sse.stream, { headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/v1/sessions/session/turns")) {
        turnPosts += 1;
        return new Response(JSON.stringify({ code: "unauthorized" }), { status: 401 });
      }
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected bridge route ${url}`);
    });
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const prompt = "Explain the failing order query";
    await user.type(await screen.findByTestId("byoa-prompt-input"), prompt);
    await user.click(screen.getByTestId("byoa-send-button"));

    await waitFor(() => expect(screen.getByTestId("byoa-copilot-drawer"))
      .toHaveAttribute("data-connection-status", "disconnected"));
    expect(turnPosts).toBe(1);
    expect(screen.getByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.session_expired);

    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-AGAIN");
    await user.click(screen.getByTestId("byoa-connect-button"));
    expect(await screen.findByTestId("byoa-prompt-input")).toHaveValue(prompt);
    expect(screen.getByTestId("byoa-send-button")).toBeEnabled();
  });

  it.each(["pending", "accepted headers", "accepted body"] as const)("recovers from a reconnect 401 with a turn POST at %s", async (phase) => {
    const user = userEvent.setup();
    const sse = createControlledSseStream();
    const post = Promise.withResolvers<Response>();
    const postStarted = Promise.withResolvers<AbortSignal>();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-first"))
      .mockResolvedValueOnce(Response.json({ sessionId: "session" }))
      .mockResolvedValueOnce(new Response(sse.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockImplementationOnce((_url: string, init: RequestInit) => {
        const signal = init.signal!;
        signal.addEventListener("abort", () => post.reject(signal.reason), { once: true });
        postStarted.resolve(signal);
        return post.promise;
      })
      .mockResolvedValueOnce(Response.json({ code: "unauthorized" }, { status: 401 }))
      .mockResolvedValueOnce(pairingResponse("token-again"));
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const prompt = "Explain the failing order query";
    await user.type(await screen.findByTestId("byoa-prompt-input"), prompt);
    await user.click(screen.getByTestId("byoa-send-button"));
    const signal = await postStarted.promise;
    if (phase === "accepted headers") {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
        },
      });
      const response = new Response(body, { status: 202 });
      await act(async () => post.resolve(response));
      expect(response.bodyUsed).toBe(true);
    }
    if (phase === "accepted body") {
      await act(async () => post.resolve(Response.json({ turnId: "turn" }, { status: 202 })));
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.streaming);
    }
    expect(screen.getByTestId("byoa-prompt-input")).toHaveValue("");

    await act(async () => sse.close());
    expect(await screen.findByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.session_expired);
    expect(signal.aborted).toBe(phase !== "accepted body");

    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-AGAIN");
    await user.click(screen.getByTestId("byoa-connect-button"));
    expect(await screen.findByTestId("byoa-prompt-input")).toHaveValue(phase === "pending" ? prompt : "");
  });

  it.each(["en", "zh-CN"] as const)("gives localized recovery guidance when the agent exits in %s", async (locale) => {
    const { emit } = await startTurn({ locale });
    await act(async () => { emit(1, "turn.failed", { code: "process_exited" }); });
    const error = (locale === "en" ? en : zhCN).byoa.errors.process_exited;
    expect(screen.getByTestId("byoa-turn-error")).toHaveTextContent(error);
    expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(error);
  });

  it("labels an empty workspace according to the selected adapter", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(Response.json({
      sessionToken: "token-test",
      expiresAt: "2026-12-05T20:00:00Z",
      capabilities: {
        ...MOCK_CAPABILITIES,
        adapters: MOCK_CAPABILITIES.adapters.map(({ id, displayName }) => ({ id, displayName, available: true })),
        workspaces: [],
      },
    }));
    renderHarness({ openInitially: true });
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));

    const adapter = await screen.findByTestId("byoa-adapter-select");
    const workspace = within(screen.getByTestId("byoa-workspace-select"));
    expect(adapter).toHaveValue("codex");
    expect(workspace.getByRole("option")).toHaveTextContent(en.byoa.controls.workspaceSandboxOnly);
    await user.selectOptions(adapter, "acp");
    expect(workspace.getByRole("option")).toHaveTextContent("Empty scratch workspace (runtime-managed isolation)");
    await user.selectOptions(adapter, "codex");
    expect(workspace.getByRole("option")).toHaveTextContent(en.byoa.controls.workspaceSandboxOnly);
  });

  it("rejects non-loopback URLs fail-closed and surfaces 401/429 errors without persisting tokens to web storage", async () => {
    const user = userEvent.setup();
    renderHarness({ openInitially: true });

    const urlInput = screen.getByTestId("byoa-bridge-url-input");
    const codeInput = screen.getByTestId("byoa-pairing-code-input");
    const connectButton = screen.getByTestId("byoa-connect-button");

    // Non-loopback URL fails closed without making any network call
    await user.clear(urlInput);
    await user.type(urlInput, "https://attacker.example.com:4318");
    await user.type(codeInput, "PAIR-1234");
    expect(screen.getByTestId("byoa-bridge-url-error")).toBeInTheDocument();
    expect(connectButton).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();

    // Restore loopback URL and test 401 unauthorized
    await user.clear(urlInput);
    await user.type(urlInput, "http://127.0.0.1:4318");
    expect(connectButton).toBeEnabled();

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "unauthorized", message: "bad code" }), {
        status: 401,
      }),
    );
    await user.click(connectButton);
    expect(await screen.findByTestId("byoa-pairing-error")).toHaveTextContent(
      en.byoa.errors.unauthorized,
    );

    // Test 429 rate_limited
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "rate_limited", message: "locked" }), {
        status: 429,
      }),
    );
    await user.click(connectButton);
    expect(await screen.findByTestId("byoa-pairing-error")).toHaveTextContent(
      en.byoa.errors.rate_limited,
    );

    // Pair cleanly — URL edits are locked while the request is pending.
    const pendingPair = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pendingPair.promise);
    await user.click(connectButton);
    expect(urlInput).toBeDisabled();
    await act(async () => pendingPair.resolve(pairingResponse("mem_only_token_secret_42")));

    await waitFor(() => {
      expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute(
        "data-connection-status",
        "connected",
      );
    });
    expect(screen.getByTestId("byoa-mcp-badge")).toHaveTextContent(en.byoa.controls.mcpReady);
    expect(screen.getByTestId("byoa-adapter-select")).toHaveValue("codex");
    expect(screen.getByTestId("byoa-workspace-select")).toHaveValue("ws-1");
    // Unattached view refuses open-ended chat until a control-plane surface is attached
    expect(screen.getByTestId("byoa-unattached-guidance")).toBeInTheDocument();
    expect(screen.queryByTestId("byoa-prompt-input")).not.toBeInTheDocument();

    // Verify ZERO tokens written to localStorage or sessionStorage
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("streams deltas, reasoning, tool pills, and offers draft-only Insert into worksheet without auto-executing SQL", async () => {
    const user = userEvent.setup();
    const insertHandler = vi.fn<QueryInsertHandler>().mockReturnValue({ ok: true });
    const sse = createControlledSseStream();

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return new Response(
          JSON.stringify({
            sessionToken: "tok_stream_1",
            expiresAt: "2026-12-05T20:00:00Z",
            capabilities: MOCK_CAPABILITIES,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            sessionId: "sess_q1",
            adapter: "codex",
            action: "query_assist",
            workspaceId: "ws-1",
            createdAt: "2026-12-05T12:00:00Z",
          }),
          { status: 201 },
        );
      }
      if (url.includes("/v1/sessions/sess_q1/events")) {
        return new Response(sse.stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (url.endsWith("/v1/sessions/sess_q1/turns")) {
        return new Response(JSON.stringify({ turnId: "turn_q1" }), { status: 202 });
      }
      if (url.endsWith("/v1/auth/session") && init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderHarness({ insertHandler });

    // Attach Query context via contextual trigger
    await user.click(screen.getByTestId("harness-query-trigger"));
    expect(screen.getByTestId("byoa-attached-context-card")).toHaveTextContent("/query");

    // Pair
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-OK");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await screen.findByTestId("byoa-prompt-input");

    // Enter commits an IME candidate first. Only ordinary Enter sends the turn.
    await user.click(screen.getByTestId("byoa-quick-prompt-diagnose"));
    const composer = screen.getByTestId("byoa-prompt-input");
    fireEvent.keyDown(composer, { key: "Enter", isComposing: true });
    fireEvent.keyDown(composer, { key: "Enter", keyCode: 229 });
    composer.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    fireEvent.keyDown(composer, { key: "Enter" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(composer).toHaveValue(en.byoa.quickPrompts.query_assist.diagnose);
    fireEvent.keyDown(composer, { key: "Enter" });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/sess_q1/turns",
        expect.objectContaining({ method: "POST" }),
      );
    });

    // Emit streaming events including reasoning, tool call, safe SQL proposal + unsafe DROP proposal
    act(() => {
      sse.emit({
        seq: 1,
        timestamp: "2026-12-05T12:00:00Z",
        sessionId: "sess_q1",
        turnId: "turn_q1",
        type: "turn.started",
        payload: { turnId: "turn_q1" },
      });
      sse.emit({
        seq: 2,
        timestamp: "2026-12-05T12:00:01Z",
        sessionId: "sess_q1",
        turnId: "turn_q1",
        type: "reasoning.delta",
        payload: { delta: "Inspecting orders schema via MCP." },
      });
      sse.emit({
        seq: 3,
        timestamp: "2026-12-05T12:00:01Z",
        sessionId: "sess_q1",
        turnId: "turn_q1",
        type: "tool.started",
        payload: { toolCallId: "tc_1", name: "describe_table", title: "describe_table" },
      });
    });

    const toolPill = await screen.findByTestId("byoa-tool-pill-tc_1");
    expect(toolPill).toHaveAttribute("data-tool-status", "running");

    act(() => {
      sse.emit({
        seq: 4,
        timestamp: "2026-12-05T12:00:02Z",
        sessionId: "sess_q1",
        turnId: "turn_q1",
        type: "tool.completed",
        payload: { toolCallId: "tc_1", name: "describe_table", status: "completed", summary: "ok" },
      });
      sse.emit({
        seq: 5,
        timestamp: "2026-12-05T12:00:03Z",
        sessionId: "sess_q1",
        turnId: "turn_q1",
        type: "message.delta",
        payload: {
          delta:
            "Try this indexed lookup:\n```sql\nSELECT id, status FROM orders WHERE status = 'pending' LIMIT 20;\n```\nNever run:\n```sql\nDROP TABLE orders;\n```",
        },
      });
      sse.emit({
        seq: 6,
        timestamp: "2026-12-05T12:00:04Z",
        sessionId: "sess_q1",
        turnId: "turn_q1",
        type: "turn.completed",
        payload: { turnId: "turn_q1", stopReason: "end_turn" },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("byoa-tool-pill-tc_1")).toHaveAttribute(
        "data-tool-status",
        "completed",
      );
    });

    // Only the safe read-only SELECT proposal is offered; DROP TABLE is rejected
    const proposalCards = screen.getAllByTestId("byoa-sql-proposal-card");
    expect(proposalCards).toHaveLength(1);
    expect(proposalCards[0]).toHaveTextContent(en.byoa.sqlProposal.insertHelper);
    expect(proposalCards[0]).not.toHaveTextContent("DROP TABLE");

    // Clicking Insert into worksheet calls draft handler ONLY — zero query execution fetches
    const insertBtn = screen.getByTestId("byoa-insert-sql-button");
    await user.click(insertBtn);
    expect(insertHandler).toHaveBeenCalledTimes(1);
    expect(insertHandler).toHaveBeenCalledWith({
      sql: "SELECT id, status FROM orders WHERE status = 'pending' LIMIT 20;",
      targetId: 30,
      engine: "postgresql",
      database: "orders",
      schema: "public",
    });
    expect(insertBtn).toHaveTextContent(en.byoa.sqlProposal.inserted);
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("/execute")),
    ).toBe(false);

    // Disconnect revokes bridge session
    await user.click(screen.getByTestId("byoa-disconnect-button"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/auth/session",
        expect.objectContaining({
          method: "DELETE",
          headers: expect.objectContaining({ Authorization: "Bearer tok_stream_1" }),
        }),
      );
    });
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute(
      "data-connection-status",
      "disconnected",
    );
  });

  it("handles human-in-the-loop approvals (Approve/Decline/Cancel) without auto-approving and supports Stop cancel", async () => {
    const user = userEvent.setup();
    const sse = createControlledSseStream();
    const cancel = Promise.withResolvers<Response>();

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return new Response(
          JSON.stringify({
            sessionToken: "tok_appr_1",
            expiresAt: "2026-12-05T20:00:00Z",
            capabilities: MOCK_CAPABILITIES,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            sessionId: "sess_a1",
            adapter: "codex",
            action: "query_assist",
            workspaceId: "ws-1",
            createdAt: "2026-12-05T12:00:00Z",
          }),
          { status: 201 },
        );
      }
      if (url.includes("/v1/sessions/sess_a1/events")) {
        return new Response(sse.stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (url.endsWith("/v1/sessions/sess_a1/turns")) {
        return new Response(JSON.stringify({ turnId: "turn_a1" }), { status: 202 });
      }
      if (url.includes("/approvals/")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({ approvalId: "appr_1", decision: body.decision }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/sessions/sess_a1/cancel")) return cancel.promise;
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-APPR");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const promptInput = await screen.findByTestId("byoa-prompt-input");

    await user.type(promptInput, "Check repository indexes");
    await user.click(screen.getByTestId("byoa-send-button"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/sess_a1/turns",
        expect.anything(),
      );
    });

    const cwd = `/workspace/${"nested-directory/".repeat(8)}prod`;
    act(() => {
      sse.emit({
        seq: 1,
        timestamp: "2026-12-05T12:00:00Z",
        sessionId: "sess_a1",
        turnId: "turn_a1",
        type: "turn.started",
        payload: { turnId: "turn_a1" },
      });
      sse.emit({
        seq: 2,
        timestamp: "2026-12-05T12:00:01Z",
        sessionId: "sess_a1",
        turnId: "turn_a1",
        type: "approval.requested",
        payload: {
          approvalId: "appr_cmd_1",
          kind: "command",
          title: "Run git status",
          command: "git status -s",
          cwd,
        },
      });
    });

    // Approval card renders and NEVER auto-approves
    const card = await screen.findByTestId("byoa-approval-card-appr_cmd_1");
    expect(card).toHaveTextContent("git status -s");
    const workingDirectory = within(card).getByTestId("byoa-approval-cwd");
    expect(workingDirectory).toHaveTextContent(cwd);
    expect(workingDirectory).toHaveClass("whitespace-pre-wrap", "break-all", "leading-relaxed");
    expect(workingDirectory).not.toHaveClass("truncate");
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("/approvals/")),
    ).toBe(false);

    // Operator explicitly approves
    await user.click(screen.getByTestId("byoa-approval-approve-appr_cmd_1"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/sess_a1/approvals/appr_cmd_1",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ decision: "approve" }),
        }),
      );
    });
    expect(screen.queryByTestId("byoa-approval-card-appr_cmd_1")).not.toBeInTheDocument();

    // Second approval with ACP options -> operator explicitly declines
    act(() => {
      sse.emit({
        seq: 3,
        timestamp: "2026-12-05T12:00:02Z",
        sessionId: "sess_a1",
        turnId: "turn_a1",
        type: "approval.requested",
        payload: {
          approvalId: "appr_acp_2",
          kind: "permission",
          title: "Modify migration file",
          options: [
            { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
            { optionId: "reject_once", name: "Reject", kind: "reject_once" },
            { optionId: "unrecognized", name: "Allow?", kind: "allow_sometimes" },
            { optionId: "missing", name: "Unnamed permission type" },
          ],
        },
      });
    });
    await screen.findByTestId("byoa-approval-card-appr_acp_2");
    expect(screen.getByTestId("byoa-approval-option-appr_acp_2-unrecognized")).toBeDisabled();
    expect(screen.getByTestId("byoa-approval-option-appr_acp_2-missing")).toBeDisabled();
    expect(screen.getByTestId("byoa-approval-live")).toHaveTextContent(en.byoa.status.approvalRequired);
    await user.click(screen.getByTestId("byoa-approval-option-appr_acp_2-reject_once"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/sess_a1/approvals/appr_acp_2",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ decision: "decline", optionId: "reject_once" }),
        }),
      );
    });

    // Interrupt active turn via Stop button
    await user.click(screen.getByTestId("byoa-stop-button"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/sess_a1/cancel",
        expect.objectContaining({ method: "POST" }),
      );
    });

    act(() => {
      sse.emit({
        seq: 4,
        timestamp: "2026-12-05T12:00:03Z",
        sessionId: "sess_a1",
        turnId: "turn_a1",
        type: "turn.completed",
        payload: { turnId: "turn_a1", stopReason: "end_turn" },
      });
      sse.close();
    });

    const send = await screen.findByTestId("byoa-send-button");
    expect(send).toBeDisabled();
    expect(screen.getByTestId("byoa-prompt-input")).toBeDisabled();
    expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.completed);
    await act(async () => { cancel.resolve(Response.json({ canceled: false })); });
    await user.type(screen.getByTestId("byoa-prompt-input"), "Next prompt");
    expect(send).toBeEnabled();
  });

  it.each(["en", "zh-CN"] as const)("localizes the fallback approval title in %s", async (locale) => {
    const copy = (locale === "en" ? en : zhCN).byoa;
    const { emit } = await startTurn({ locale });
    await act(async () => {
      emit(1, "approval.requested", { approvalId: "approval-no-title" });
      emit(2, "approval.requested", { approvalId: "approval-empty-title", title: "   " });
    });
    for (const approvalId of ["approval-no-title", "approval-empty-title"]) {
      const card = within(screen.getByTestId(`byoa-approval-card-${approvalId}`));
      expect(card.getByText(copy.status.approvalRequired)).toBeVisible();
    }
  });

  it("reconnects with afterSeq and replays a turn stalled after turn.started", async () => {
    const user = userEvent.setup();
    const stalled = createControlledSseStream();
    const replay = createControlledSseStream();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"))
      .mockResolvedValueOnce(Response.json({ sessionId: "session" }))
      .mockResolvedValueOnce(new Response(stalled.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockResolvedValueOnce(Response.json({ turnId: "turn" }, { status: 202 }))
      .mockResolvedValueOnce(new Response(replay.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        throw new Error(`Unexpected bridge route ${url}`);
      });
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Suggest a query");

    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(screen.getByTestId("byoa-send-button")); });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => {
        stalled.emit({ seq: 1, sessionId: "session", turnId: "turn", type: "turn.started", payload: {}, timestamp: "" });
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(45_000); });
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.reconnecting);
      await act(async () => { await vi.advanceTimersByTimeAsync(250); });
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/v1\/sessions\/session\/events\?afterSeq=1$/),
        expect.objectContaining({ method: "GET" }),
      );
      await act(async () => {
        replay.emit({ seq: 2, sessionId: "session", turnId: "turn", type: "message.delta", payload: { delta: "recovered output" }, timestamp: "" });
        replay.emit({ seq: 3, sessionId: "session", turnId: "turn", type: "turn.completed", payload: { stopReason: "end_turn" }, timestamp: "" });
        replay.close();
      });
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.completed);
      expect(screen.getByText(/recovered output/)).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([200, 404])("closes on Escape and forwards Cancel turn after an approval response of %i", async (approvalStatus) => {
    const user = userEvent.setup();
    const sse = createControlledSseStream();

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return new Response(
          JSON.stringify({
            sessionToken: "tok_esc_1",
            expiresAt: "2026-12-05T20:00:00Z",
            capabilities: MOCK_CAPABILITIES,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            sessionId: "sess_esc",
            adapter: "codex",
            action: "query_assist",
            workspaceId: "ws-1",
            createdAt: "2026-12-05T12:00:00Z",
          }),
          { status: 201 },
        );
      }
      if (url.includes("/v1/sessions/sess_esc/events")) {
        return new Response(sse.stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (url.endsWith("/v1/sessions/sess_esc/turns")) {
        return new Response(JSON.stringify({ turnId: "turn_esc" }), { status: 202 });
      }
      if (url.endsWith("/v1/sessions/sess_esc/cancel")) {
        return Response.json({ canceled: true });
      }
      if (url.includes("/approvals/appr_cancel_1")) {
        return new Response(
          JSON.stringify({ approvalId: "appr_cancel_1", decision: "cancel" }),
          { status: approvalStatus },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-ESC");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Investigate locks");
    await user.click(screen.getByTestId("byoa-send-button"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/sess_esc/turns",
        expect.anything(),
      );
    });

    act(() => {
      sse.emit({
        seq: 1,
        timestamp: "2026-12-05T12:00:00Z",
        sessionId: "sess_esc",
        turnId: "turn_esc",
        type: "approval.requested",
        payload: {
          approvalId: "appr_cancel_1",
          kind: "file_change",
          title: "Edit schema.sql",
          detail: "Would modify local migration file",
        },
      });
    });

    await screen.findByTestId("byoa-approval-card-appr_cancel_1");
    await user.click(screen.getByTestId("byoa-approval-cancel-appr_cancel_1"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/sess_esc/approvals/appr_cancel_1",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ decision: "cancel" }),
        }),
      );
    });

    expect(screen.queryByTestId("byoa-approval-card-appr_cancel_1")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:4318/v1/sessions/sess_esc/cancel", expect.objectContaining({ method: "POST" }),
    );

    // A nested control can consume Escape before the drawer handles it.
    const prompt = screen.getByTestId("byoa-prompt-input");
    prompt.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    fireEvent.keyDown(prompt, { key: "Escape" });
    expect(screen.getByTestId("byoa-copilot-drawer")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-state", "closed");
  });

  it.each(["desktop", "mobile"])("waits for the visible exit transitions before unmounting on %s", async (viewport) => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: viewport === "mobile" && query === "(width < 64rem)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    const user = userEvent.setup();
    renderHarness({ openInitially: true });
    const drawer = await screen.findByTestId("byoa-copilot-drawer");
    await waitFor(() => expect(drawer).toHaveAttribute("data-visible", "true"));
    expect(drawer).toHaveAttribute("data-state", "open");
    await user.click(screen.getByTestId("byoa-drawer-close"));
    expect(drawer).toHaveAttribute("data-state", "closed");
    expect(drawer).toHaveAttribute("data-visible", "false");
    expect(drawer).toHaveAttribute("aria-hidden", "true");
    expect(drawer).toHaveClass("pointer-events-none");
    expect(drawer).toHaveAttribute("inert");
    const backdrop = screen.getByTestId("byoa-mobile-backdrop");
    expect(backdrop).toHaveAttribute("data-state", "closed");
    expect(backdrop).toHaveAttribute("data-visible", "false");
    expect(backdrop).toHaveClass("pointer-events-none");

    function endOpacityTransition(element: HTMLElement) {
      const event = new Event("transitionend", { bubbles: true });
      Object.defineProperty(event, "propertyName", { value: "opacity" });
      fireEvent(element, event);
    }
    endOpacityTransition(drawer);
    if (viewport === "mobile") {
      expect(drawer).toBeInTheDocument();
      expect(backdrop).toBeInTheDocument();
      endOpacityTransition(backdrop);
    }
    expect(drawer).not.toBeInTheDocument();
    expect(backdrop).not.toBeInTheDocument();
  });

  it("mounts off-screen and flips data-visible on the next frame", () => {
    vi.useFakeTimers();
    try {
      renderHarness();
      fireEvent.click(screen.getByTestId("open-drawer-btn"));
      const drawer = screen.getByTestId("byoa-copilot-drawer");
      expect(drawer).toHaveAttribute("data-visible", "false");
      expect(screen.getByTestId("byoa-mobile-backdrop")).toHaveAttribute("data-visible", "false");
      act(() => { vi.advanceTimersToNextFrame(); });
      expect(drawer).toHaveAttribute("data-visible", "true");
      expect(screen.getByTestId("byoa-mobile-backdrop")).toHaveAttribute("data-visible", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("unmounts the exit after the fallback timer when no transitionend arrives", () => {
    vi.useFakeTimers();
    try {
      renderHarness({ openInitially: true });
      act(() => { vi.advanceTimersByTime(16); });
      expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-visible", "true");
      fireEvent.click(screen.getByTestId("byoa-drawer-close"));
      expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-visible", "false");
      act(() => { vi.advanceTimersByTime(259); });
      expect(screen.getByTestId("byoa-copilot-drawer")).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(1); });
      expect(screen.queryByTestId("byoa-copilot-drawer")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reverses a mid-exit close in place when the drawer re-opens", () => {
    vi.useFakeTimers();
    try {
      renderHarness({ openInitially: true });
      act(() => { vi.advanceTimersByTime(16); });
      const drawer = screen.getByTestId("byoa-copilot-drawer");
      const backdrop = screen.getByTestId("byoa-mobile-backdrop");
      fireEvent.click(screen.getByTestId("byoa-drawer-close"));
      expect(drawer).toHaveAttribute("data-visible", "false");
      expect(backdrop).toHaveAttribute("data-visible", "false");
      fireEvent.click(screen.getByTestId("open-drawer-btn"));
      expect(screen.getByTestId("byoa-copilot-drawer")).toBe(drawer);
      expect(screen.getByTestId("byoa-mobile-backdrop")).toBe(backdrop);
      expect(drawer).toHaveAttribute("data-state", "open");
      expect(drawer).toHaveAttribute("data-visible", "true");
      expect(backdrop).toHaveAttribute("data-visible", "true");
      act(() => { vi.advanceTimersByTime(500); });
      expect(drawer).toHaveAttribute("data-state", "open");
      expect(drawer).toHaveAttribute("data-visible", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("unmounts immediately on dismissal when reduced motion is requested", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    renderHarness({ openInitially: true });
    const drawer = screen.getByTestId("byoa-copilot-drawer");
    expect(drawer).toHaveAttribute("data-state", "open");
    expect(drawer).toHaveAttribute("data-visible", "true");
    fireEvent.click(screen.getByTestId("byoa-drawer-close"));
    expect(screen.queryByTestId("byoa-copilot-drawer")).not.toBeInTheDocument();
  });

  it.each([
    { available: true, expected: "byoa-prompt-input" },
    { available: false, expected: "byoa-drawer-close" },
  ])("moves focus out of the unmounted pairing form after pairing (adapter available: $available)", async ({ available, expected }) => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    const codeInput = screen.getByTestId("byoa-pairing-code-input");
    await user.type(codeInput, "PAIR-FOCUS");
    expect(codeInput).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "pairing");
    const capabilities = {
      ...MOCK_CAPABILITIES,
      adapters: available ? MOCK_CAPABILITIES.adapters : MOCK_CAPABILITIES.adapters.filter((adapter) => !adapter.available),
    };
    await act(async () => { pending.resolve(pairingResponse("token-focus", capabilities)); });

    expect(screen.getByTestId(expected)).toHaveFocus();
    if (!available) expect(screen.getByTestId("byoa-prompt-input")).toBeDisabled();
  });

  it("keeps desktop worksheet focus when pairing resolves while the user is typing elsewhere", async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    const worksheet = document.createElement("input");
    document.body.append(worksheet);
    try {
      renderHarness();
      await user.click(screen.getByTestId("harness-query-trigger"));
      expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-state", "open");
      const codeInput = screen.getByTestId("byoa-pairing-code-input");
      await user.type(codeInput, "PAIR-WORKSHEET");
      await user.keyboard("{Enter}");
      expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-connection-status", "pairing");
      await user.click(worksheet);
      expect(worksheet).toHaveFocus();
      await act(async () => { pending.resolve(pairingResponse("token-worksheet")); });

      expect(worksheet).toHaveFocus();
      expect(screen.getByTestId("byoa-prompt-input")).not.toHaveFocus();
    } finally {
      worksheet.remove();
    }
  });

  it("contains focus on mobile and restores it to the topbar when the opener disappears", async () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: query === "(width < 64rem)", addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })));
    const clientRects = vi.spyOn(HTMLElement.prototype, "getClientRects")
      .mockReturnValue({ length: 1 } as DOMRectList);
    function Surface({ showTrigger }: { showTrigger: boolean }) {
      const { setOpen } = useByoaCopilot();
      return (
        <>
          <button id="topbar-byoa-toggle">Topbar</button>
          {showTrigger && <button onClick={() => setOpen(true)}>Open agent</button>}
          <ByoaCopilotDrawer />
        </>
      );
    }
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </NextIntlClientProvider>
    );
    const user = userEvent.setup();
    try {
      const { rerender } = render(<Surface showTrigger />, { wrapper });
      await user.click(screen.getByRole("button", { name: "Open agent" }));
      const drawer = screen.getByRole("dialog", { name: en.byoa.drawerAriaLabel });
      expect(drawer).toHaveAttribute("aria-modal", "true");
      expect(drawer).toHaveAttribute("data-byoa-modal-open", "true");
      const close = screen.getByTestId("byoa-drawer-close");
      expect(close).toHaveFocus();
      await user.tab({ shift: true });
      expect(screen.getByTestId("byoa-setup-toggle")).toHaveFocus();
      await user.tab();
      expect(close).toHaveFocus();
      rerender(<Surface showTrigger={false} />);
      await user.keyboard("{Escape}");
      expect(drawer).toHaveAttribute("data-state", "closed");
      expect(drawer).not.toHaveAttribute("data-byoa-modal-open");
      expect(drawer).not.toHaveAttribute("role");
      expect(screen.getByRole("button", { name: "Topbar" })).toHaveFocus();
    } finally {
      clientRects.mockRestore();
    }
  });

  it("leaves Escape-time focus on an unrelated desktop control and still restores the opener from inside", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    function Surface() {
      const { setOpen } = useByoaCopilot();
      return (
        <>
          <button onClick={() => setOpen(true)}>Open agent</button>
          <button data-testid="external-worksheet-control">Worksheet control</button>
          <ByoaCopilotDrawer />
        </>
      );
    }
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </NextIntlClientProvider>
    );
    const user = userEvent.setup();
    render(<Surface />, { wrapper });
    const opener = screen.getByRole("button", { name: "Open agent" });
    const external = screen.getByTestId("external-worksheet-control");

    await user.click(opener);
    const drawer = screen.getByTestId("byoa-copilot-drawer");
    expect(screen.getByTestId("byoa-drawer-close")).toHaveFocus();
    // The open effect refocuses the drawer on the next frame; focus the external control after it.
    await act(async () => { await new Promise(requestAnimationFrame); });
    act(() => external.focus());
    expect(external).toHaveFocus();
    fireEvent.keyDown(external, { key: "Escape" });
    await waitFor(() => expect(drawer).toHaveAttribute("data-state", "closed"));
    expect(external).toHaveFocus();

    await user.click(opener);
    const close = screen.getByTestId("byoa-drawer-close");
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Escape" });
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("leaves focus and keyboard handling with a competing alert dialog on resize and reclaims focus as it exits", async () => {
    const viewport = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", vi.fn((query: string) =>
      query === "(width < 64rem)" ? viewport : { matches: false },
    ));
    const clientRects = vi.spyOn(HTMLElement.prototype, "getClientRects")
      .mockReturnValue({ length: 1 } as DOMRectList);
    const user = userEvent.setup();
    try {
      renderHarness();
      const opener = screen.getByTestId("open-drawer-btn");
      await user.click(opener);
      const drawer = screen.getByTestId("byoa-copilot-drawer");
      expect(drawer).not.toHaveAttribute("aria-modal");
      await act(async () => { await new Promise(requestAnimationFrame); });

      const { unmount: dismissDialog } = render(
        <div role="alertdialog" aria-modal="true" aria-label="Delete worksheet" className="z-50">
          <button>Keep worksheet</button>
          <button>Delete worksheet</button>
        </div>,
      );
      const keep = screen.getByRole("button", { name: "Keep worksheet" });
      act(() => keep.focus());
      expect(keep).toHaveFocus();

      act(() => {
        viewport.matches = true;
        viewport.dispatchEvent(new Event("change"));
      });

      expect(drawer).not.toHaveAttribute("aria-modal");
      expect(keep).toHaveFocus();
      expect(fireEvent.keyDown(keep, { key: "Tab" })).toBe(true);
      const remove = screen.getByRole("button", { name: "Delete worksheet" });
      act(() => remove.focus());
      expect(remove).toHaveFocus();
      expect(fireEvent.keyDown(remove, { key: "Escape" })).toBe(true);
      expect(drawer).toHaveAttribute("data-state", "open");

      const alert = screen.getByRole("alertdialog", { name: "Delete worksheet" });
      alert.setAttribute("data-ending-style", "");
      await waitFor(() => expect(screen.getByTestId("byoa-drawer-close")).toHaveFocus());
      expect(drawer).toHaveAttribute("aria-modal", "true");
      dismissDialog();
      await user.click(screen.getByTestId("byoa-drawer-close"));
      expect(opener).toHaveFocus();
    } finally {
      clientRects.mockRestore();
    }
  });

  it("layers mobile BYOA below the command palette and reclaims focus after the shortcut closes it", async () => {
    const viewport = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", vi.fn((query: string) =>
      query === "(width < 64rem)" ? viewport : { matches: false },
    ));
    const clientRects = vi.spyOn(HTMLElement.prototype, "getClientRects")
      .mockReturnValue({ length: 1 } as DOMRectList);
    fetchMock.mockImplementation(async () => Response.json({ role: "viewer", items: [] }));
    function Surface() {
      const [paletteOpen, setPaletteOpen] = useState(false);
      return (
        <NextIntlClientProvider locale="en" messages={en}>
          <EnvironmentProvider>
            <ByoaCopilotProvider>
              <Harness />
              <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
            </ByoaCopilotProvider>
          </EnvironmentProvider>
        </NextIntlClientProvider>
      );
    }
    const user = userEvent.setup();
    try {
      render(<Surface />);
      await user.click(screen.getByTestId("open-drawer-btn"));
      const drawer = screen.getByTestId("byoa-copilot-drawer");
      expect(drawer).not.toHaveAttribute("aria-modal");
      fireEvent.keyDown(screen.getByTestId("byoa-drawer-close"), { key: "k", metaKey: true });
      const palette = await screen.findByRole("dialog", { name: en.shell.openCommandPalette });
      const search = within(palette).getByRole("combobox");
      expect(search).toHaveFocus();

      act(() => {
        viewport.matches = true;
        viewport.dispatchEvent(new Event("change"));
      });

      expect(palette).toHaveClass("z-50");
      expect.soft(drawer).toHaveClass("z-[45]", "lg:z-40");
      expect.soft(screen.getByTestId("byoa-mobile-backdrop")).toHaveClass("z-[44]");
      expect.soft(drawer).not.toHaveAttribute("aria-modal");
      expect.soft(drawer).not.toHaveAttribute("data-byoa-modal-open");
      expect(search).toHaveFocus();
      fireEvent.keyDown(search, { key: "k", ctrlKey: true });

      await waitFor(() => {
        expect(palette).not.toBeInTheDocument();
        expect(drawer).toHaveAttribute("aria-modal", "true");
        expect(drawer).toHaveAttribute("data-byoa-modal-open", "true");
        expect(screen.getByTestId("byoa-drawer-close")).toHaveFocus();
      });
    } finally {
      clientRects.mockRestore();
    }
  });

  it.each([
    { disabled: false, destination: "the worksheet control" },
    { disabled: true, destination: "the topbar toggle when the worksheet control is disabled" },
  ])("moves focus into the drawer on resize and restores it to $destination", async ({ disabled }) => {
    const viewport = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", vi.fn((query: string) =>
      query === "(width < 64rem)" ? viewport : { matches: false },
    ));
    const user = userEvent.setup();
    render(<button id="topbar-byoa-toggle">Topbar BYOA</button>);
    renderHarness();
    await user.click(screen.getByTestId("open-drawer-btn"));
    const drawer = screen.getByTestId("byoa-copilot-drawer");
    expect(drawer).not.toHaveAttribute("aria-modal");
    await act(async () => { await new Promise(requestAnimationFrame); });
    const worksheetControl = screen.getByTestId("harness-query-trigger");
    act(() => worksheetControl.focus());
    expect(worksheetControl).toHaveFocus();

    act(() => {
      viewport.matches = true;
      viewport.dispatchEvent(new Event("change"));
    });

    expect(drawer).toHaveAttribute("aria-modal", "true");
    expect(drawer).toContainElement(document.activeElement as HTMLElement);
    expect(worksheetControl).not.toHaveFocus();
    if (disabled) worksheetControl.setAttribute("disabled", "");
    await user.click(screen.getByTestId("byoa-drawer-close"));
    expect(disabled ? screen.getByRole("button", { name: "Topbar BYOA" }) : worksheetControl).toHaveFocus();
  });

  it.each([false, true])("locks background scroll on html and body only for an open mobile modal (mobile=%s)", async (mobile) => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: mobile, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const user = userEvent.setup();
    const { unmount } = renderHarness({ openInitially: true });
    const drawer = await screen.findByTestId("byoa-copilot-drawer");
    const root = document.documentElement;
    expect(root.classList.contains("ch-byoa-scroll-lock")).toBe(mobile);
    expect(root.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
    if (mobile) {
      expect(drawer).toHaveAttribute("data-byoa-modal-open", "true");
      expect(screen.getByTestId("byoa-mobile-backdrop")).toHaveClass("overscroll-contain", "touch-none");
    }
    await user.click(screen.getByTestId("byoa-drawer-close"));
    expect(root).not.toHaveClass("ch-byoa-scroll-lock");

    await user.click(screen.getByTestId("open-drawer-btn"));
    expect(root.classList.contains("ch-byoa-scroll-lock")).toBe(mobile);
    unmount();
    expect(root).not.toHaveClass("ch-byoa-scroll-lock");
  });

  it("keeps its mobile scroll lock when an outgoing sheet clears inline overflow", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const user = userEvent.setup();
    const root = document.documentElement;
    root.style.overflow = "hidden";
    try {
      renderHarness({ openInitially: true });
      await screen.findByTestId("byoa-copilot-drawer");
      expect(root.style.overflow).toBe("hidden");
      expect(root).toHaveClass("ch-byoa-scroll-lock");
      root.style.overflow = "";
      expect(root).toHaveClass("ch-byoa-scroll-lock");
      await user.click(screen.getByTestId("byoa-drawer-close"));
      expect(root).not.toHaveClass("ch-byoa-scroll-lock");
      expect(root.style.overflow).toBe("");
    } finally {
      root.style.overflow = "";
    }
  });

  it.each([
    ["en", "target: 30"],
    ["zh-CN", "目标: 30"],
  ] as const)("localizes context chip labels in %s", async (locale, targetChip) => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"));
    render(
      <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : zhCN}>
        <ByoaCopilotProvider>
          <ByoaTriggerButton
            action="query_assist"
            envelope={buildQueryErrorContext({
              targetId: 30,
              engine: "postgresql",
              database: "orders",
              schema: "public",
              errorCode: "query_timeout",
            })}
            data-testid="chip-trigger"
          />
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>,
    );
    await user.click(screen.getByTestId("chip-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const chips = within(await screen.findByTestId("byoa-attached-context-card"));
    expect(chips.getByText(targetChip)).toBeVisible();
    if (locale === "zh-CN") expect(chips.queryByText(/^target: 30$/)).not.toBeInTheDocument();
  });

  it("copies the bridge setup command with a shell-quoted IPv6 console origin", async () => {
    const previousUrl = window.location.href;
    jsdom.reconfigure({ url: "http://[::1]:3000" });
    try {
      renderHarness({ openInitially: true });
      fireEvent.click(screen.getByTestId("byoa-setup-toggle"));
      fireEvent.click(screen.getByRole("button", { name: en.byoa.pairing.setupCopy }));
      await waitFor(() => expect(copyToClipboard).toHaveBeenLastCalledWith(
        expect.stringContaining("--allow-origin 'http://[::1]:3000' --workspace"),
      ));
      expect(await screen.findByRole("button", { name: en.byoa.pairing.setupCopied })).toBeInTheDocument();
    } finally {
      jsdom.reconfigure({ url: previousUrl });
    }
  });

  it("shell-quotes an apostrophe in the configured MCP URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_CONTROLHUB_MCP_URL", "https://mcp'edge.example.test");
    try {
      renderHarness({ openInitially: true });
      fireEvent.click(screen.getByTestId("byoa-setup-toggle"));
      fireEvent.click(screen.getByRole("button", { name: en.byoa.pairing.setupCopy }));
      await waitFor(() => expect(copyToClipboard).toHaveBeenLastCalledWith(expect.stringContaining(
        "export CONTROLHUB_MCP_URL='https://mcp'\\''edge.example.test'",
      )));
      expect(vi.mocked(copyToClipboard).mock.lastCall?.[0]).not.toContain("'https://mcp'edge");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps the prompt cleared when an SSE turn.started confirms a turn before the POST headers", async () => {
    const user = userEvent.setup();
    const sse = createControlledSseStream();
    const post = Promise.withResolvers<Response>();
    let eventRequests = 0;
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return pairingResponse("token-first");
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "session" });
      if (url.includes("/v1/sessions/session/events")) {
        eventRequests += 1;
        return eventRequests === 1
          ? new Response(sse.stream, { headers: { "content-type": "text/event-stream" } })
          : Response.json({ code: "unauthorized" }, { status: 401 });
      }
      if (url.endsWith("/v1/sessions/session/turns")) return post.promise;
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected bridge route ${url}`);
    });
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Explain the failing order query");
    await user.click(screen.getByTestId("byoa-send-button"));
    await waitFor(() => expect(screen.getByTestId("byoa-prompt-input")).toHaveValue(""));

    await act(async () => {
      sse.emit({ seq: 1, sessionId: "session", turnId: "turn", type: "turn.started", payload: {}, timestamp: "" });
    });
    await act(async () => sse.close());
    expect(await screen.findByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.session_expired);

    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-AGAIN");
    await user.click(screen.getByTestId("byoa-connect-button"));
    expect(await screen.findByTestId("byoa-prompt-input")).toHaveValue("");
  });

  it("rejects a turn POST that answers HTTP 200 and restores the unsent prompt", async () => {
    const user = userEvent.setup();
    const sse = createControlledSseStream();
    let turnPosts = 0;
    let deletes = 0;
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return pairingResponse("token-test");
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "session" });
      if (url.includes("/v1/sessions/session/events")) {
        return new Response(sse.stream, { headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/v1/sessions/session/turns")) {
        turnPosts += 1;
        return Response.json({ turnId: "turn" });
      }
      if (init?.method === "DELETE") {
        deletes += 1;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected bridge route ${url}`);
    });
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const prompt = "Explain the failing order query";
    await user.type(await screen.findByTestId("byoa-prompt-input"), prompt);
    await user.click(screen.getByTestId("byoa-send-button"));

    expect(await screen.findByTestId("byoa-turn-error")).toHaveTextContent(en.byoa.errors.invalid_response);
    expect(screen.getByTestId("byoa-prompt-input")).toHaveValue(prompt);
    expect(screen.getByTestId("byoa-transcript")).toBeEmptyDOMElement();
    expect(turnPosts).toBe(1);
    expect(deletes).toBe(1);
  });

  it.each([
    { stopBeforeStarted: false, type: "turn.started", payload: {} },
    { stopBeforeStarted: true, type: "turn.started", payload: {} },
    { stopBeforeStarted: true, type: "message.delta", payload: { delta: "Answer" } },
    { stopBeforeStarted: true, type: "assistant.delta", payload: { delta: "Answer" } },
    { stopBeforeStarted: true, type: "reasoning.delta", payload: { delta: "Thinking" } },
    { stopBeforeStarted: true, type: "tool.started", payload: { toolCallId: "tool", name: "inspect" } },
    { stopBeforeStarted: true, type: "tool.progress", payload: { toolCallId: "tool", message: "Inspecting" } },
    { stopBeforeStarted: true, type: "tool.completed", payload: { toolCallId: "tool", status: "completed" } },
    { stopBeforeStarted: true, type: "approval.requested", payload: { approvalId: "approval", title: "Inspect" } },
  ] as const)("recovers a failed 202 body from first event $type (stopBeforeStarted: $stopBeforeStarted)", async ({ stopBeforeStarted, type, payload }) => {
    const user = userEvent.setup();
    const sse = createControlledSseStream();
    const turnId = `turn-${stopBeforeStarted ? "stopped" : "streamed"}`;
    let failBody!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        failBody = () => controller.error(new Error("body read failed"));
      },
    });
    let deletes = 0;
    let cancels = 0;
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return pairingResponse("token-test");
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "session" });
      if (url.includes("/v1/sessions/session/events")) {
        return new Response(sse.stream, { headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/v1/sessions/session/turns")) return new Response(body, { status: 202 });
      if (url.endsWith("/v1/sessions/session/cancel")) {
        cancels += 1;
        return Response.json({ canceled: true });
      }
      if (init?.method === "DELETE") {
        deletes += 1;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected bridge route ${url}`);
    });
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Explain the failing order query");
    await user.click(screen.getByTestId("byoa-send-button"));

    // The accepted 202 body fails before SSE can name the turn.
    await act(async () => { failBody(); });
    await waitFor(() => expect(screen.getByTestId("byoa-status-live"))
      .toHaveTextContent(en.byoa.status.starting));
    if (stopBeforeStarted) {
      await user.click(screen.getByTestId("byoa-stop-button"));
      expect(cancels).toBe(1);
    }

    await act(async () => {
      sse.emit({ seq: 1, sessionId: "session", turnId, type, payload, timestamp: "" });
    });
    const cancelRequests = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/cancel")).length;
    if (stopBeforeStarted) {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/session/cancel",
        expect.objectContaining({ method: "POST" }),
      );
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.canceling);
      await act(async () => {
        sse.emit({ seq: 2, sessionId: "session", turnId: "other-turn", type: "turn.completed", payload: {}, timestamp: "" });
      });
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.canceling);
      await act(async () => {
        sse.emit({ seq: 3, sessionId: "session", turnId, type: "turn.completed", payload: { stopReason: "cancelled" }, timestamp: "" });
      });
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.canceled);
      expect(screen.queryByTestId("byoa-stop-button")).not.toBeInTheDocument();
      expect(cancelRequests()).toBe(1);
      expect(deletes).toBe(0);
      return;
    }
    await waitFor(() => expect(screen.getByTestId("byoa-status-live"))
      .toHaveTextContent(en.byoa.status.streaming));
    expect(cancelRequests()).toBe(0);
    expect(deletes).toBe(0);

    await act(async () => {
      sse.emit({ seq: 2, sessionId: "session", turnId, type: "message.delta", payload: { delta: "Live answer" }, timestamp: "" });
      sse.emit({ seq: 3, sessionId: "session", turnId, type: "turn.completed", payload: { stopReason: "end_turn" }, timestamp: "" });
    });
    expect(screen.getByTestId("byoa-transcript")).toHaveTextContent("Live answer");
    expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.completed);
    expect(deletes).toBe(0);
  });

  it("sends a session cancel from Stop when an accepted 202 body fails and SSE stays silent", async () => {
    const user = userEvent.setup();
    const sse = createControlledSseStream();
    const cancel = Promise.withResolvers<Response>();
    let failBody!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        failBody = () => controller.error(new Error("body read failed"));
      },
    });
    fetchMock.mockResolvedValueOnce(pairingResponse("token-test"))
      .mockResolvedValueOnce(Response.json({ sessionId: "session" }))
      .mockResolvedValueOnce(new Response(sse.stream, { headers: { "content-type": "text/event-stream" } }))
      .mockResolvedValueOnce(new Response(body, { status: 202 }))
      .mockReturnValueOnce(cancel.promise)
      .mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        throw new Error(`Unexpected bridge route ${url}`);
      });
    renderHarness();
    await user.click(screen.getByTestId("harness-query-trigger"));
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-TEST");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Explain the failing order query");
    await user.click(screen.getByTestId("byoa-send-button"));

    await act(async () => { failBody(); });
    expect(sse.stream.locked).toBe(true);
    expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.starting);

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByTestId("byoa-stop-button"));
      expect(fetchMock).toHaveBeenLastCalledWith(
        "http://127.0.0.1:4318/v1/sessions/session/cancel",
        expect.objectContaining({ method: "POST" }),
      );
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.canceling);

      const cancelReplyDelay = 5_000;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(cancelReplyDelay);
        cancel.resolve(Response.json({ canceled: true }));
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(CANCEL_TERMINAL_TIMEOUT_MS - cancelReplyDelay); });
      expect(screen.getByTestId("byoa-status-live")).toHaveTextContent(en.byoa.status.canceled);
      expect(screen.queryByTestId("byoa-stop-button")).not.toBeInTheDocument();
      expect(screen.getByTestId("byoa-prompt-input")).toBeEnabled();
      expect(fetchMock).toHaveBeenLastCalledWith(
        "http://127.0.0.1:4318/v1/sessions/session",
        expect.objectContaining({ method: "DELETE" }),
      );
    } finally {
      vi.useRealTimers();
    }
    await user.type(screen.getByTestId("byoa-prompt-input"), "Next prompt");
    expect(screen.getByTestId("byoa-send-button")).toBeEnabled();
  });

  it("keeps the drawer open when Escape dismisses an IME composition", async () => {
    renderHarness({ openInitially: true });
    const drawer = await screen.findByTestId("byoa-copilot-drawer");
    expect(drawer).toHaveAttribute("data-state", "open");
    fireEvent.keyDown(window, { key: "Escape", isComposing: true, keyCode: 27 });
    expect(drawer).toHaveAttribute("data-state", "open");
  });

  it("keeps the drawer open when Escape carries the IME keyCode", async () => {
    renderHarness({ openInitially: true });
    const drawer = await screen.findByTestId("byoa-copilot-drawer");
    expect(drawer).toHaveAttribute("data-state", "open");
    fireEvent.keyDown(window, { key: "Escape", isComposing: false, keyCode: 229 });
    expect(drawer).toHaveAttribute("data-state", "open");
  });

  it("closes the drawer on a plain Escape", async () => {
    renderHarness({ openInitially: true });
    const drawer = await screen.findByTestId("byoa-copilot-drawer");
    expect(drawer).toHaveAttribute("data-state", "open");
    fireEvent.keyDown(window, { key: "Escape", isComposing: false, keyCode: 27 });
    expect(drawer).toHaveAttribute("data-state", "closed");
  });

  it("maintains complete EN and zh-CN i18n parity for byoa messages", () => {
    const enKeys = collectLeafKeys(en.byoa as unknown as Record<string, unknown>);
    const zhKeys = collectLeafKeys(zhCN.byoa as unknown as Record<string, unknown>);
    expect(zhKeys).toEqual(enKeys);
    expect(zhCN.byoa.quickPrompts.query_assist.explain).toBe("分析并优化查询计划");
    expect(zhCN.byoa.quickPrompts.query_assist.explain).not.toMatch(/执行|运行/);
    expect(en.byoa.sqlProposal.badge).toBe("SQL draft");
    expect(zhCN.byoa.sqlProposal.badge).toBe("SQL 草稿");
    for (const messages of [en, zhCN]) {
      expect(messages.byoa.errors.network_error).toContain("--allow-origin");
      expect(Object.keys(messages.byoa.errors)).toEqual(expect.arrayContaining([
        "forbidden", "session_limit_reached", "adapter_unavailable", "internal_error", "payload_too_large",
        "rate_limited", "unauthorized", "turn_in_progress", "protocol_mismatch",
      ]));
    }
    expect(enKeys.length).toBeGreaterThan(40);
  });
});
