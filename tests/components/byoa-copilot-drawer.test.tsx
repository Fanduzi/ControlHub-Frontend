import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import { formatToolDisplayName } from "@/components/byoa/byoa-transcript";
import {
  ByoaCopilotProvider,
  useByoaCopilotActions,
  type OpenWithContextInput,
  type QueryInsertHandler,
} from "@/components/byoa/byoa-copilot-provider";
import { AGENT_BRIDGE_PROTOCOL_VERSION, DEFAULT_BRIDGE_URL } from "@/lib/agent-bridge-client";
import { buildQueryErrorContext, buildServiceInvestigationContext } from "@/lib/agent-context";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

const MOCK_CAPS = {
  protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
  bridgeVersion: "0.1.0",
  mcpConfigured: true,
  adapters: [
    { id: "codex", displayName: "Codex app-server", available: true },
    { id: "acp", displayName: "ACP stdio", available: false },
  ],
  workspaces: [{ id: "ws-1", label: "orders-repo" }],
};

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" && !Array.isArray(v)
      ? collectLeafKeys(v as Record<string, unknown>, path)
      : [path];
  }).sort();
}

function Harness({
  initialContext,
  openInitially = true,
  onInsert,
}: {
  initialContext?: OpenWithContextInput;
  openInitially?: boolean;
  onInsert?: QueryInsertHandler;
}) {
  const { openWithContext, setOpen, registerQueryInsertHandler } = useByoaCopilotActions();
  useEffect(() => {
    if (initialContext) openWithContext(initialContext);
    else if (openInitially) setOpen(true);
  }, [initialContext, openInitially, openWithContext, setOpen]);
  useEffect(() => {
    if (!onInsert) return;
    return registerQueryInsertHandler(onInsert, { sqlSupported: true });
  }, [onInsert, registerQueryInsertHandler]);
  return (
    <>
      <button type="button" id="topbar-byoa-toggle">BYOA</button>
      <ByoaCopilotDrawer />
    </>
  );
}

function renderDrawer(props: Parameters<typeof Harness>[0] = {}) {
  return render(
    <IntlProvider locale="en" messages={en}>
      <ByoaCopilotProvider>
        <Harness {...props} />
      </ByoaCopilotProvider>
    </IntlProvider>,
  );
}

function stubBridgeFetch(sseEvents: Array<Record<string, unknown>> = [], overrides?: {
  pairStatus?: number;
  disconnectError?: boolean;
}) {
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/v1/pair")) {
      if (overrides?.pairStatus && overrides.pairStatus !== 200) {
        return Response.json({ code: overrides.pairStatus === 429 ? "rate_limited" : "unauthorized" }, { status: overrides.pairStatus });
      }
      return Response.json({ sessionToken: "tok_drawer", expiresAt: "2026-12-06T00:00:00Z", capabilities: MOCK_CAPS });
    }
    if (url.endsWith("/v1/sessions") && init?.method === "POST") {
      return Response.json({ sessionId: "s1", adapter: "codex", action: "query_assist", createdAt: "now" }, { status: 201 });
    }
    if (url.includes("/events")) {
      const body = sseEvents.map((e) => `data: ${JSON.stringify({ sessionId: "s1", turnId: "t1", ...e })}\n\n`).join("");
      return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
    if (url.includes("/approvals/")) return Response.json({ approvalId: "ap1", decision: "approve" });
    if (url.endsWith("/cancel")) return Response.json({ canceled: true });
    if (url.endsWith("/v1/auth/session") && init?.method === "DELETE") {
      if (overrides?.disconnectError) throw new TypeError("bridge stopped");
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("ByoaCopilotDrawer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("enforces fail-closed loopback validation, masks pairing code, clears code on pair, and disconnects even if bridge exited", async () => {
    const user = userEvent.setup();
    const fetchMock = stubBridgeFetch([], { pairStatus: 401 });
    renderDrawer();

    const urlInput = screen.getByTestId("byoa-bridge-url-input");
    const codeInput = screen.getByTestId("byoa-pairing-code-input");
    const connectBtn = screen.getByTestId("byoa-connect-button");
    expect(codeInput).toHaveAttribute("type", "password");

    await user.clear(urlInput);
    await user.type(urlInput, "https://evil.example");
    await user.type(codeInput, "PAIR-1234");
    expect(screen.getByTestId("byoa-bridge-url-error")).toBeVisible();
    expect(connectBtn).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();

    // Valid loopback + 401 shows controlled pairing error.
    await user.clear(urlInput);
    await user.type(urlInput, DEFAULT_BRIDGE_URL);
    expect(screen.queryByTestId("byoa-bridge-url-error")).toBeNull();
    await user.click(connectBtn);
    expect(await screen.findByTestId("byoa-pairing-error")).toHaveTextContent(en.byoa.errors.unauthorized);

    // Setup snippet toggle works.
    await user.click(screen.getByTestId("byoa-setup-toggle"));
    expect(screen.getByText(/controlhub-agent-bridge --allow-origin/)).toBeVisible();

    // Successful pair connects and clears code; Disconnect clears locally even if bridge throws network error.
    stubBridgeFetch([], { disconnectError: true });
    await user.click(connectBtn);
    const drawer = screen.getByTestId("byoa-copilot-drawer");
    await waitFor(() => expect(drawer).toHaveAttribute("data-connection-status", "connected"));
    expect(screen.getByTestId("byoa-mcp-badge")).toHaveTextContent(en.byoa.controls.mcpReady);

    await user.click(screen.getByTestId("byoa-disconnect-button"));
    await waitFor(() => expect(drawer).toHaveAttribute("data-connection-status", "disconnected"));
    expect(screen.getByTestId("byoa-pairing-code-input")).toHaveValue("");
  });

  it("shows page-aware local welcome and composer on any page without prior context click, and preserves grounded scope notice + redaction badge", async () => {
    const user = userEvent.setup();
    const fetchMock = stubBridgeFetch([
      { seq: 1, type: "message.delta", payload: { delta: "Ready on current page." } },
      { seq: 2, type: "turn.completed", payload: { stopReason: "end_turn" } },
    ]);
    const { unmount } = renderDrawer();

    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-OK");
    await user.click(screen.getByTestId("byoa-connect-button"));
    expect(await screen.findByTestId("byoa-local-welcome")).toBeVisible();
    const promptInput = screen.getByTestId("byoa-prompt-input");
    expect(promptInput).toBeVisible();
    await user.type(promptInput, "Inspect overview status");
    await user.click(screen.getByTestId("byoa-send-button"));
    await waitFor(() => expect(screen.getByText("Ready on current page.")).toBeVisible());
    const sessionCall = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith("/v1/sessions") && i?.method === "POST");
    expect(JSON.parse(String(sessionCall?.[1]?.body))).toMatchObject({
      action: "console_assistant",
      context: expect.objectContaining({ kind: "page_assistant" }),
    });
    unmount();

    const invEnvelope = buildServiceInvestigationContext({
      serviceId: 9, environmentId: 1, dependencyIds: [],
      windowStart: "2026-12-06T00:00:00Z", windowEnd: "2026-12-06T01:00:00Z",
      topologyTruncated: false, deploymentTruncated: false,
    });
    invEnvelope.subject.executionRedacted = true;
    stubBridgeFetch();
    renderDrawer({ initialContext: { action: "investigation_draft", envelope: invEnvelope } });
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-OK");
    await user.click(screen.getByTestId("byoa-connect-button"));

    const card = await screen.findByTestId("byoa-attached-context-card");
    expect(card).toHaveTextContent(en.byoa.context.draftScopeNote);
    expect(within(card).getByTestId("byoa-context-redacted-badge")).toBeVisible();
    expect(screen.getByTestId("byoa-prompt-input")).toBeVisible();
  });

  it("renders ACP approval options strictly from known kinds, disables unknown options, and shows cwd/command", async () => {
    const user = userEvent.setup();
    let sse!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { sse = c; } });
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({ sessionToken: "tok", expiresAt: "2026-12-06T00:00:00Z", capabilities: MOCK_CAPS });
      if (url.endsWith("/v1/sessions") && init?.method === "POST") return Response.json({ sessionId: "s1" }, { status: 201 });
      if (url.includes("/events")) return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      if (url.includes("/approvals/ap1")) return Response.json({ approvalId: "ap1", decision: "approve", optionId: "opt-1" });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDrawer({
      initialContext: {
        action: "query_assist",
        envelope: buildQueryErrorContext({ targetId: 30, engine: "postgresql" }),
        localQueryBinding: { targetId: 30, engine: "postgresql", database: "orders", schema: "public" },
      },
    });
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-OK");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.type(await screen.findByTestId("byoa-prompt-input"), "Check slow query");
    await user.click(screen.getByTestId("byoa-send-button"));

    await act(async () => {
      sse.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({
        seq: 1, sessionId: "s1", turnId: "t1", type: "approval.requested",
        payload: {
          approvalId: "ap1", kind: "command", title: "Run read-only search",
          command: "rg orders", cwd: "/repo/orders", detail: "Inspect query builder",
          options: [
            { optionId: "opt-1", name: "Allow once", kind: "allow_once" },
            { optionId: "opt-2", name: "Allow again", kind: "allow_once" },
            { optionId: "opt-bad", name: "Danger", kind: "auto_execute" },
          ],
        },
      })}\n\n`));
    });

    const card = await screen.findByTestId("byoa-approval-card-ap1");
    expect(within(card).getByTestId("byoa-approval-cwd")).toHaveTextContent("/repo/orders");
    expect(card).toHaveTextContent("rg orders");
    expect(screen.getByTestId("byoa-approval-live")).toHaveTextContent(en.byoa.status.approvalRequired);
    expect(screen.getByTestId("byoa-approval-option-ap1-opt-bad")).toBeDisabled();
    expect(screen.getByTestId("byoa-approval-option-ap1-opt-1")).toHaveTextContent("Allow once (1): Allow once");

    await user.click(screen.getByTestId("byoa-approval-option-ap1-opt-1"));
    await waitFor(() => expect(screen.queryByTestId("byoa-approval-section")).toBeNull());
    const body = JSON.parse(String(fetchMock.mock.calls.find(([u]) => String(u).includes("/approvals/ap1"))?.[1]?.body));
    expect(body).toEqual({ decision: "approve", optionId: "opt-1" });
  });

  it("renders draft-only SQL cards for read-only SQL only, inserts without executing, and disables button after insert", async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn<QueryInsertHandler>()
      .mockReturnValueOnce({ ok: false, reason: "limit" })
      .mockReturnValueOnce({ ok: true });
    stubBridgeFetch([
      {
        seq: 1, type: "message.delta",
        payload: { delta: "```sql\nDELETE FROM orders;\n```\n```sql\nSELECT id FROM orders LIMIT 5;\n```" },
      },
      { seq: 2, type: "turn.completed", payload: { stopReason: "end_turn" } },
    ]);

    renderDrawer({
      initialContext: {
        action: "query_assist",
        envelope: buildQueryErrorContext({ targetId: 30, engine: "mysql" }),
        localQueryBinding: { targetId: 30, engine: "mysql", database: "app" },
      },
      onInsert,
    });
    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-OK");
    await user.click(screen.getByTestId("byoa-connect-button"));
    await user.click(await screen.findByTestId("byoa-quick-prompt-draftSql"));
    await user.click(screen.getByTestId("byoa-send-button"));

    const cards = await screen.findAllByTestId("byoa-sql-proposal-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveTextContent("SELECT id FROM orders LIMIT 5;");
    expect(cards[0]).not.toHaveTextContent("DELETE");

    const insertBtn = within(cards[0]!).getByTestId("byoa-insert-sql-button");
    await user.click(insertBtn);
    expect(screen.getByTestId("byoa-sql-insert-error")).toHaveTextContent(en.byoa.sqlProposal.limitReached);
    expect(insertBtn).toBeEnabled();

    await user.click(insertBtn);
    expect(onInsert).toHaveBeenLastCalledWith({ targetId: 30, engine: "mysql", database: "app", sql: "SELECT id FROM orders LIMIT 5;" });
    expect(insertBtn).toBeDisabled();
    expect(insertBtn).toHaveTextContent(en.byoa.sqlProposal.inserted);
    expect(screen.queryByTestId("byoa-sql-insert-error")).toBeNull();
  });

  it("handles keyboard Escape/Enter with IME guards and renders mobile modal Sheet below lg", async () => {
    const user = userEvent.setup();
    const fetchMock = stubBridgeFetch([{ seq: 1, type: "turn.completed", payload: { stopReason: "end_turn" } }]);
    renderDrawer({ initialContext: { action: "query_assist", envelope: buildQueryErrorContext({ targetId: 30 }) } });

    await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-OK");
    await user.click(screen.getByTestId("byoa-connect-button"));
    const input = await screen.findByTestId("byoa-prompt-input");
    await user.type(input, "line 1");

    // IME Enter must not submit; Shift+Enter adds newline; plain Enter submits.
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/turns"))).toHaveLength(0);
    await user.keyboard("{Shift>}{Enter}{/Shift}line 2");
    expect(input).toHaveValue("line 1\nline 2");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/turns"))).toHaveLength(1));

    // IME Escape must not close drawer; plain Escape closes drawer.
    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-state", "open");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-state", "closed");

    // Mobile viewport renders modal Sheet with data-byoa-modal-open="true".
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    const mobile = renderDrawer();
    expect(within(mobile.baseElement).getByRole("dialog", { name: en.byoa.drawerAriaLabel }))
      .toHaveAttribute("data-byoa-modal-open", "true");
  });

  it("maintains exact EN and zh-CN leaf-key parity for all byoa messages", () => {
    expect(collectLeafKeys(en.byoa as unknown as Record<string, unknown>))
      .toEqual(collectLeafKeys(zhCN.byoa as unknown as Record<string, unknown>));
    expect(en.byoa.sqlProposal.badge).toBe("SQL draft");
    expect(zhCN.byoa.sqlProposal.badge).toBe("SQL 草稿");
    expect(en.byoa.errors.network_error).toContain("--allow-origin");
    expect(zhCN.byoa.errors.network_error).toContain("--allow-origin");
  });

  it("renders live streaming activity strip with MCP tool updates, collapsible reasoning preview, elapsed counter, and slow-effort hint", async () => {
    vi.useFakeTimers();
    try {
      let sse!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({ start(c) { sse = c; } });
      const richCaps = {
        ...MOCK_CAPS,
        adapters: [
          {
            id: "codex",
            displayName: "Codex app-server",
            available: true,
            supportsModelSelection: true,
            supportsEffort: true,
            defaultModel: "gpt-5.4",
            availableModels: ["gpt-5.4", "o3-mini"],
          },
        ],
      };
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(async (input, init) => {
          const url = String(input);
          if (url.endsWith("/v1/pair")) {
            return Response.json({ sessionToken: "tok_live", expiresAt: "2099-01-01T00:00:00Z", capabilities: richCaps });
          }
          if (url.endsWith("/v1/sessions") && init?.method === "POST") {
            return Response.json({ sessionId: "s-live", adapter: "codex", action: "console_assistant", createdAt: "now" }, { status: 201 });
          }
          if (url.includes("/events")) {
            return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
          }
          if (url.endsWith("/turns")) {
            return Response.json({ turnId: "t-live" }, { status: 202 });
          }
          return new Response(null, { status: 204 });
        }),
      );

      render(
        <IntlProvider locale="zh-CN" messages={zhCN}>
          <ByoaCopilotProvider>
            <Harness />
          </ByoaCopilotProvider>
        </IntlProvider>,
      );

      fireEvent.change(screen.getByTestId("byoa-pairing-code-input"), { target: { value: "PAIR-LIVE" } });
      await act(async () => {
        fireEvent.click(screen.getByTestId("byoa-connect-button"));
      });

      const promptInput = screen.getByTestId("byoa-prompt-input");
      fireEvent.change(promptInput, { target: { value: "列出所有数据库目标" } });
      await act(async () => {
        fireEvent.click(screen.getByTestId("byoa-send-button"));
      });

      // Active live activity strip appears immediately before first answer token.
      expect(screen.getByTestId("byoa-live-activity-strip")).toBeVisible();
      expect(screen.getByTestId("byoa-live-elapsed")).toHaveTextContent("已等待 0s");
      expect(screen.queryByTestId("byoa-slow-effort-hint")).toBeNull();

      // Advance 12s -> shows 已等待 12s, still under > 15s threshold so no slow hint yet.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(12_000);
      });
      expect(screen.getByTestId("byoa-live-elapsed")).toHaveTextContent("已等待 12s");
      expect(screen.queryByTestId("byoa-slow-effort-hint")).toBeNull();

      const enc = new TextEncoder();
      const push = (ev: Record<string, unknown>) =>
        act(async () => {
          sse.enqueue(enc.encode(`data: ${JSON.stringify({ sessionId: "s-live", turnId: "t-live", ...ev })}\n\n`));
        });

      // Reasoning delta before message.delta shows live collapsible preview with latest line.
      await push({
        seq: 1,
        type: "reasoning.delta",
        payload: { delta: "先确认受控工具权限\n准备调用 list_targets 查询目标列表" },
      });
      expect(screen.getByTestId("byoa-live-activity-headline")).toHaveTextContent("思考中…");
      expect(screen.getByTestId("byoa-live-reasoning-preview")).toHaveTextContent(
        "准备调用 list_targets 查询目标列表",
      );
      fireEvent.click(screen.getByTestId("byoa-reasoning-toggle"));
      expect(screen.getByTestId("byoa-reasoning-full")).toHaveTextContent("先确认受控工具权限");

      // MCP tool started -> strips random MCP server prefix and announces live tool call immediately.
      await push({
        seq: 2,
        type: "tool.started",
        payload: {
          toolCallId: "tc_mcp_1",
          name: "controlhub_9a2f1c.list_targets",
          title: "controlhub_9a2f1c.list_targets",
          kind: "mcp",
        },
      });
      expect(screen.getByTestId("byoa-live-activity-headline")).toHaveTextContent(
        "正在调用实时工具：list_targets…",
      );
      const toolPill = screen.getByTestId("byoa-tool-pill-tc_mcp_1");
      expect(toolPill).toHaveAttribute("data-tool-status", "running");
      expect(toolPill).toHaveTextContent("list_targets");

      // Tool progress updates live inside pill.
      await push({
        seq: 3,
        type: "tool.progress",
        payload: { toolCallId: "tc_mcp_1", message: "正在拉取 3 个目标" },
      });
      expect(screen.getByTestId("byoa-tool-pill-tc_mcp_1")).toHaveTextContent("正在拉取 3 个目标");

      // Tool completed flips pill to completed status with summary.
      await push({
        seq: 4,
        type: "tool.completed",
        payload: { toolCallId: "tc_mcp_1", status: "completed", summary: "3 个目标" },
      });
      expect(screen.getByTestId("byoa-tool-pill-tc_mcp_1")).toHaveAttribute("data-tool-status", "completed");
      expect(screen.getByTestId("byoa-tool-pill-tc_mcp_1")).toHaveTextContent("3 个目标");

      // Pi-shaped MCP tool name with dotted table argument in title strips only the MCP server prefix from tool.name.
      await push({
        seq: 5,
        type: "tool.started",
        payload: {
          toolCallId: "tc_pi_1",
          name: "mcp__controlhub_bridge_deadbeef__describe_table",
          title: "mcp__controlhub_bridge_deadbeef__describe_table: public.orders",
          kind: "mcp",
        },
      });
      expect(screen.getByTestId("byoa-live-activity-headline")).toHaveTextContent(
        "正在调用实时工具：describe_table…",
      );
      const piPill = screen.getByTestId("byoa-tool-pill-tc_pi_1");
      expect(piPill).toHaveTextContent("describe_table");
      expect(piPill.textContent).not.toContain("mcp__controlhub_bridge_deadbeef__");
      expect(piPill.textContent).not.toContain("orders");
      await push({
        seq: 6,
        type: "tool.completed",
        payload: { toolCallId: "tc_pi_1", status: "completed", summary: "12 列" },
      });

      // Advance past 15s (total 16s) on default effort -> shows subtle Low/Medium effort hint.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      expect(screen.getByTestId("byoa-live-elapsed")).toHaveTextContent("已等待 16s");
      expect(screen.getByTestId("byoa-slow-effort-hint")).toBeVisible();

      // Collapsing & expanding the live activity strip toggles aria-expanded cleanly.
      const toggleBtn = screen.getByTestId("byoa-live-activity-toggle");
      expect(toggleBtn).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

      // First visible answer token hides elapsed counter & slow-effort hint while rendering text.
      await push({ seq: 7, type: "message.delta", payload: { delta: "当前共检测到 3 个数据库目标。" } });
      expect(screen.queryByTestId("byoa-live-elapsed")).toBeNull();
      expect(screen.queryByTestId("byoa-slow-effort-hint")).toBeNull();
      expect(screen.getByText("当前共检测到 3 个数据库目标。")).toBeVisible();

      // Turn completion removes live strip while preserving completed tool pill & collapsible reasoning.
      await push({ seq: 8, type: "turn.completed", payload: { stopReason: "end_turn" } });
      expect(screen.queryByTestId("byoa-live-activity-strip")).toBeNull();
      expect(screen.getByTestId("byoa-tool-pill-tc_mcp_1")).toHaveAttribute("data-tool-status", "completed");
      expect(screen.getByTestId("byoa-tool-pill-tc_pi_1")).toHaveAttribute("data-tool-status", "completed");
      expect(screen.getByTestId("byoa-reasoning-toggle")).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("applies selected Low effort & model in drawer immediately on the next session and suppresses slow-effort hint on Low effort", async () => {
    vi.useFakeTimers();
    try {
      let sessionSeq = 0;
      const createdSessions: Array<Record<string, unknown>> = [];
      const deletedSessions: string[] = [];
      const richCaps = {
        ...MOCK_CAPS,
        adapters: [
          {
            id: "codex",
            displayName: "Codex app-server",
            available: true,
            supportsModelSelection: true,
            supportsEffort: true,
            defaultModel: "gpt-5.4",
            availableModels: ["gpt-5.4", "o3-mini"],
          },
        ],
      };

      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(async (input, init) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url.endsWith("/v1/pair")) {
            return Response.json({ sessionToken: "tok_drawer_eff", expiresAt: "2099-01-01T00:00:00Z", capabilities: richCaps });
          }
          if (url.endsWith("/v1/sessions") && method === "POST") {
            sessionSeq += 1;
            createdSessions.push(JSON.parse(String(init?.body)));
            return Response.json(
              { sessionId: `s-drw-${sessionSeq}`, adapter: "codex", action: "console_assistant", createdAt: "now" },
              { status: 201 },
            );
          }
          if (url.includes("/v1/sessions/") && method === "DELETE") {
            deletedSessions.push(url.split("/").pop() ?? "");
            return new Response(null, { status: 204 });
          }
          if (url.includes("/events")) {
            if (url.includes("s-drw-1")) {
              const body = [
                `data: ${JSON.stringify({ seq: 1, sessionId: "s-drw-1", turnId: "t1", type: "message.delta", payload: { delta: "First answer" } })}\n\n`,
                `data: ${JSON.stringify({ seq: 2, sessionId: "s-drw-1", turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } })}\n\n`,
              ].join("");
              return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
            }
            // Session 2 stays open waiting for first token to verify slow-effort hint stays hidden on Low effort.
            return new Response(
              new ReadableStream<Uint8Array>({ start() {} }),
              { status: 200, headers: { "content-type": "text/event-stream" } },
            );
          }
          if (url.endsWith("/turns")) {
            return Response.json({ turnId: sessionSeq === 1 ? "t1" : "t2" }, { status: 202 });
          }
          return new Response(null, { status: 204 });
        }),
      );

      renderDrawer();
      fireEvent.change(screen.getByTestId("byoa-pairing-code-input"), { target: { value: "PAIR-LOW" } });
      await act(async () => {
        fireEvent.click(screen.getByTestId("byoa-connect-button"));
      });

      // Turn 1 uses default effort and default model.
      fireEvent.change(screen.getByTestId("byoa-prompt-input"), { target: { value: "Turn 1" } });
      await act(async () => {
        fireEvent.click(screen.getByTestId("byoa-send-button"));
      });
      expect(screen.getByText("First answer")).toBeVisible();
      expect(createdSessions[0]?.effort).toBeUndefined();
      expect(createdSessions[0]?.model).toBe("gpt-5.4");

      // Switch effort to "low" and model to "o3-mini" while idle -> detaches s-drw-1 immediately!
      fireEvent.change(screen.getByTestId("byoa-effort-select"), { target: { value: "low" } });
      expect(deletedSessions).toContain("s-drw-1");
      fireEvent.change(screen.getByTestId("byoa-model-select"), { target: { value: "o3-mini" } });

      // Turn 2 creates s-drw-2 with effort: "low" and model: "o3-mini"!
      fireEvent.change(screen.getByTestId("byoa-prompt-input"), { target: { value: "Turn 2" } });
      await act(async () => {
        fireEvent.click(screen.getByTestId("byoa-send-button"));
      });
      expect(createdSessions[1]).toMatchObject({ effort: "low", model: "o3-mini" });

      // Waiting 20s on Low effort shows elapsed counter but NEVER shows the slow-effort hint.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
      expect(screen.getByTestId("byoa-live-elapsed")).toHaveTextContent("Waiting 20s");
      expect(screen.queryByTestId("byoa-slow-effort-hint")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("extracts Pi & Codex MCP tool labels from tool.name without splitting dotted arguments while preserving non-MCP titles", () => {
    expect(
      formatToolDisplayName({
        name: "mcp__controlhub_bridge_deadbeef__describe_table",
        title: "mcp__controlhub_bridge_deadbeef__describe_table: public.orders",
        kind: "mcp",
      }),
    ).toBe("describe_table");
    expect(
      formatToolDisplayName({
        name: "controlhub_bridge_deadbeef.list_targets",
        title: "controlhub_bridge_deadbeef.list_targets: public.orders",
        kind: "mcp",
      }),
    ).toBe("list_targets");
    expect(
      formatToolDisplayName({
        name: "controlhub_9a2f1c.list_targets",
        title: "controlhub_9a2f1c.list_targets",
        kind: "mcp",
      }),
    ).toBe("list_targets");
    expect(
      formatToolDisplayName({
        name: "mcp__github__get_issue",
        title: "mcp__github__get_issue: org/repo.git",
        kind: "mcp",
      }),
    ).toBe("get_issue");
    expect(
      formatToolDisplayName({
        name: "describe_table",
        title: "describe_table: public.orders",
        kind: "mcp",
      }),
    ).toBe("describe_table");
    expect(
      formatToolDisplayName({
        name: "read",
        title: "read: src/app.tsx",
        kind: "read",
      }),
    ).toBe("read: src/app.tsx");
    expect(
      formatToolDisplayName({
        name: "commandExecution",
        title: "rg orders sql/public.orders.sql",
        kind: "command",
      }),
    ).toBe("rg orders sql/public.orders.sql");
  });
});
