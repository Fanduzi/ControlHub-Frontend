import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";

import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import {
  ByoaCopilotProvider,
  useByoaCopilot,
  type QueryInsertHandler,
} from "@/components/byoa/byoa-copilot-provider";
import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { AGENT_BRIDGE_PROTOCOL_VERSION, type BridgeEvent } from "@/lib/agent-bridge-client";
import { buildQueryErrorContext } from "@/lib/agent-context";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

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
}: {
  insertHandler?: QueryInsertHandler;
  openInitially?: boolean;
}) {
  const { setOpen, registerQueryInsertHandler } = useByoaCopilot();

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
        envelope={queryEnvelope}
        data-testid="harness-query-trigger"
      />
      <ByoaCopilotDrawer />
    </div>
  );
}

function renderHarness(options?: {
  insertHandler?: QueryInsertHandler;
  openInitially?: boolean;
  locale?: "en" | "zh-CN";
}) {
  const locale = options?.locale ?? "en";
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : zhCN}>
      <ByoaCopilotProvider>
        <Harness
          insertHandler={options?.insertHandler}
          openInitially={options?.openInitially}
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

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    window.sessionStorage.clear();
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

    // Pair cleanly — token MUST stay in React memory only
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          sessionToken: "mem_only_token_secret_42",
          expiresAt: "2026-12-05T20:00:00Z",
          capabilities: MOCK_CAPABILITIES,
        }),
        { status: 200 },
      ),
    );
    await user.click(connectButton);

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

    // Click quick prompt chip and submit
    await user.click(screen.getByTestId("byoa-quick-prompt-diagnose"));
    await user.click(screen.getByTestId("byoa-send-button"));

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
    expect(insertHandler).toHaveBeenCalledWith(
      "SELECT id, status FROM orders WHERE status = 'pending' LIMIT 20;",
    );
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
      if (url.endsWith("/v1/sessions/sess_a1/cancel")) {
        return new Response(JSON.stringify({ canceled: true }), { status: 202 });
      }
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
          cwd: "/workspace/order-service",
        },
      });
    });

    // Approval card renders and NEVER auto-approves
    const card = await screen.findByTestId("byoa-approval-card-appr_cmd_1");
    expect(card).toHaveTextContent("git status -s");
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
          ],
        },
      });
    });
    await screen.findByTestId("byoa-approval-card-appr_acp_2");
    await user.click(screen.getByTestId("byoa-approval-option-reject_once"));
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
        payload: { turnId: "turn_a1", stopReason: "cancelled" },
      });
      sse.close();
    });

    await waitFor(() => {
      expect(screen.getByTestId("byoa-send-button")).toBeInTheDocument();
    });
  });

  it("closes cleanly on Escape and forwards Cancel turn from an approval card", async () => {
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
      if (url.includes("/approvals/appr_cancel_1")) {
        return new Response(
          JSON.stringify({ approvalId: "appr_cancel_1", decision: "cancel" }),
          { status: 200 },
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

    // Escape closes the drawer cleanly
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("byoa-copilot-drawer")).not.toBeInTheDocument();
  });

  it("maintains complete EN and zh-CN i18n parity for byoa messages", () => {
    const enKeys = collectLeafKeys(en.byoa as unknown as Record<string, unknown>);
    const zhKeys = collectLeafKeys(zhCN.byoa as unknown as Record<string, unknown>);
    expect(zhKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(40);
  });
});
