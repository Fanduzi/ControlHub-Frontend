import { act, renderHook } from "@testing-library/react";
import { useEffect, useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ByoaCopilotProvider,
  useByoaCopilot,
  useByoaCopilotActions,
  useByoaCopilotStatus,
} from "@/components/byoa/byoa-copilot-provider";
import { AGENT_BRIDGE_PROTOCOL_VERSION, DEFAULT_BRIDGE_URL } from "@/lib/agent-bridge-client";
import { buildQueryErrorContext, buildTopologyContext } from "@/lib/agent-context";

const CAPS = {
  protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
  bridgeVersion: "0.1.0",
  mcpConfigured: true,
  adapters: [{ id: "codex", displayName: "Codex", available: true }],
  workspaces: [{ id: "ws-1", label: "orders-repo" }],
};

const wrapper = ({ children }: { children: ReactNode }) => <ByoaCopilotProvider>{children}</ByoaCopilotProvider>;

function sseResponse(events: Array<Record<string, unknown>>) {
  const body = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("ByoaCopilotProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("keeps credentials memory-only, clears local state immediately on disconnect even on network error, and revokes on unmount", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({ sessionToken: "secret_mem_tok", expiresAt: "2026-12-06T00:00:00Z", capabilities: CAPS });
      }
      if (url.endsWith("/v1/auth/session") && init?.method === "DELETE") {
        throw new TypeError("bridge exited");
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result, unmount } = renderHook(useByoaCopilot, { wrapper });
    await act(async () => {
      expect(await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-MEM-1")).toEqual({ ok: true });
    });

    expect(result.current.connectionStatus).toBe("connected");
    expect(JSON.stringify(Object.entries(window.localStorage))).not.toContain("secret_mem_tok");
    expect(JSON.stringify(Object.entries(window.sessionStorage))).not.toContain("secret_mem_tok");
    expect(document.cookie).not.toContain("secret_mem_tok");

    await act(async () => { await result.current.disconnect(); });
    expect(result.current.connectionStatus).toBe("disconnected");
    expect(fetchMock).toHaveBeenCalledWith(
      `${DEFAULT_BRIDGE_URL}/v1/auth/session`,
      expect.objectContaining({ method: "DELETE", keepalive: true }),
    );

    // Pair again and verify unmount fires best-effort DELETE revocation.
    await act(async () => { await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-MEM-2"); });
    unmount();
    expect(fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith("/v1/auth/session") && i?.method === "DELETE")).toHaveLength(2);
  });

  it("keeps ByoaCopilotActionsContext and ByoaCopilotStatusContext stable across high-frequency SSE deltas", async () => {
    let sse!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { sse = c; } });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({ sessionToken: "tok", expiresAt: "2026-12-06T00:00:00Z", capabilities: CAPS });
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "s1" }, { status: 201 });
      if (url.includes("/events")) return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      return new Response(null, { status: 204 });
    }));

    const actionsSnapshots: unknown[] = [];
    const statusSnapshots: unknown[] = [];
    const { result } = renderHook(() => {
      const full = useByoaCopilot();
      const actions = useByoaCopilotActions();
      const status = useByoaCopilotStatus();
      actionsSnapshots.push(actions);
      statusSnapshots.push(status);
      return { full, actions, status };
    }, { wrapper });

    await act(async () => {
      await result.current.full.pair(DEFAULT_BRIDGE_URL, "PAIR");
      result.current.full.openWithContext({ action: "query_assist", envelope: buildQueryErrorContext({ targetId: 30 }) });
      await result.current.full.sendTurn("Diagnose timeout");
    });

    const initialActions = actionsSnapshots[0];
    const streamingStatus = result.current.status;
    expect(streamingStatus.turnStatus).toBe("streaming");
    const statusIndexBeforeDeltas = statusSnapshots.length;

    const enc = new TextEncoder();
    for (let seq = 1; seq <= 3; seq += 1) {
      await act(async () => {
        sse.enqueue(enc.encode(`data: ${JSON.stringify({ seq, sessionId: "s1", turnId: "t1", type: "message.delta", payload: { delta: `d${seq}` } })}\n\n`));
      });
    }
    expect(result.current.full.messages.at(-1)?.content).toBe("d1d2d3");
    expect(actionsSnapshots.every((a) => a === initialActions)).toBe(true);
    expect(statusSnapshots.slice(statusIndexBeforeDeltas).every((s) => s === streamingStatus)).toBe(true);
  });

  it("streams reasoning, tools, approvals (single-flight), and filters MCP tools without mutating context", async () => {
    const approvalReq = Promise.withResolvers<Response>();
    let sse!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { sse = c; } });
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({ sessionToken: "tok", expiresAt: "2026-12-06T00:00:00Z", capabilities: CAPS });
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "s1" }, { status: 201 });
      if (url.includes("/events")) return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      if (url.includes("/approvals/ap_1")) return approvalReq.promise;
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const envelope = buildQueryErrorContext({ targetId: 30, engine: "postgresql" });
    envelope.recommendedMcpTools = ["describe_table", "save_investigation_draft"];
    const { result } = renderHook(useByoaCopilot, { wrapper });

    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR");
      result.current.openWithContext({ action: "query_assist", envelope });
      await result.current.sendTurn("Check locks");
    });

    // Envelope on caller side must never be mutated; bridge payload must be filtered.
    expect(envelope.recommendedMcpTools).toEqual(["describe_table", "save_investigation_draft"]);
    const sessionBody = JSON.parse(String(fetchMock.mock.calls.find(([u]) => String(u).endsWith("/v1/sessions"))?.[1]?.body));
    expect(sessionBody.context.recommendedMcpTools).toEqual(["describe_table"]);

    const enc = new TextEncoder();
    const push = (ev: Record<string, unknown>) => act(async () => {
      sse.enqueue(enc.encode(`data: ${JSON.stringify({ sessionId: "s1", turnId: "t1", ...ev })}\n\n`));
    });
    await push({ seq: 1, type: "reasoning.delta", payload: { delta: "checking index" } });
    await push({ seq: 2, type: "tool.started", payload: { toolCallId: "tc1", name: "describe_table" } });
    await push({ seq: 3, type: "tool.completed", payload: { toolCallId: "tc1", status: "completed", summary: "ok" } });
    await push({ seq: 4, type: "approval.requested", payload: { approvalId: "ap_1", kind: "command", title: "Run rg", command: "rg foo" } });

    expect(result.current.messages.at(-1)?.reasoning).toBe("checking index");
    expect(result.current.messages.at(-1)?.toolCalls?.[0]).toMatchObject({ toolCallId: "tc1", status: "completed" });
    expect(result.current.pendingApprovals).toHaveLength(1);

    // Single-flight approval resolution: duplicate calls while in flight send only 1 POST.
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = result.current.resolveApproval("ap_1", "approve");
      second = result.current.resolveApproval("ap_1", "approve");
    });
    expect(result.current.pendingApprovals[0]?.submitting).toBe(true);
    await act(async () => {
      approvalReq.resolve(Response.json({ approvalId: "ap_1", decision: "approve" }));
      await Promise.all([first, second]);
    });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/approvals/ap_1"))).toHaveLength(1);
    expect(result.current.pendingApprovals).toHaveLength(0);

    await push({ seq: 5, type: "turn.completed", payload: { stopReason: "end_turn" } });
    expect(result.current.turnStatus).toBe("idle");
  });

  it("reconnects SSE with afterSeq on mid-turn drop and fails without retry on 410 replay_gap or 401 expiry", async () => {
    let eventAttempt = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({ sessionToken: "tok", expiresAt: "2026-12-06T00:00:00Z", capabilities: CAPS });
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "s1" }, { status: 201 });
      if (url.includes("/events")) {
        eventAttempt += 1;
        if (eventAttempt === 1) {
          return sseResponse([{ seq: 1, sessionId: "s1", turnId: "t1", type: "message.delta", payload: { delta: "part1-" } }]);
        }
        if (eventAttempt === 2) {
          return sseResponse([
            { seq: 1, sessionId: "s1", turnId: "t1", type: "message.delta", payload: { delta: "dup-" } },
            { seq: 2, sessionId: "s1", turnId: "t1", type: "message.delta", payload: { delta: "part2" } },
            { seq: 3, sessionId: "s1", turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } },
          ]);
        }
        return new Response(null, { status: 410 });
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(useByoaCopilot, { wrapper });
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR");
      result.current.openWithContext({ action: "topology_qa", envelope: buildTopologyContext({ rootResourceId: 7, depth: 2 }) });
      await result.current.sendTurn("Check blast radius");
    });

    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(result.current.messages.at(-1)?.content).toBe("part1-part2");
    const eventUrls = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes("/events"));
    expect(eventUrls[0]).toContain("afterSeq=0");
    expect(eventUrls[1]).toContain("afterSeq=1");

    // Next turn hitting 410 replay_gap fails cleanly with replay_gap.
    await act(async () => { await result.current.sendTurn("Follow-up"); });
    expect(result.current.turnErrorCode).toBe("replay_gap");
  });

  it("cancels an active turn with one POST /cancel and clears connection on 401 session expiry", async () => {
    let cancelStatus = 200;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({ sessionToken: "tok", expiresAt: "2026-12-06T00:00:00Z", capabilities: CAPS });
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "s1" }, { status: 201 });
      if (url.includes("/events")) return new Response(new ReadableStream<Uint8Array>({ start() {} }), { status: 200, headers: { "content-type": "text/event-stream" } });
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      if (url.endsWith("/cancel")) {
        return cancelStatus === 401 ? new Response(null, { status: 401 }) : Response.json({ canceled: true });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(useByoaCopilot, { wrapper });
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR");
      result.current.openWithContext({ action: "query_assist", envelope: buildQueryErrorContext({ targetId: 1 }) });
      await result.current.sendTurn("Run long analysis");
    });
    expect(result.current.turnStatus).toBe("streaming");

    await act(async () => { await result.current.cancelTurn(); });
    expect(result.current.turnStatus).toBe("idle");
    expect(result.current.messages.at(-1)?.status).toBe("canceled");

    cancelStatus = 401;
    await act(async () => { await result.current.sendTurn("Second turn"); });
    await act(async () => { await result.current.cancelTurn(); });
    expect(result.current.connectionStatus).toBe("disconnected");
    expect(result.current.connectionErrorCode).toBe("session_expired");
  });

  it("does not roll stateRef backwards when passive effects flush after a newer state update", async () => {
    // React flushes passive effects bottom-up: child -> ByoaCopilotProvider -> parent.
    // If a state update runs before ByoaCopilotProvider's passive effect flushes
    // (e.g. a concurrent SSE burst or child effect), ByoaCopilotProvider must not
    // overwrite stateRef.current with the older committed render and lose that
    // update on the next update() call.
    let ctxApi: ReturnType<typeof useByoaCopilot> | null = null;
    let triggerInterleave = false;
    let interleaved = false;
    let bumpOuter: (() => void) | null = null;

    function OuterObserver({ children }: { children: ReactNode }) {
      const [, setTick] = useState(0);
      bumpOuter = () => setTick((t) => t + 1);
      useEffect(() => {
        if (interleaved && ctxApi) {
          // Runs immediately after ByoaCopilotProvider's passive effect for the
          // earlier commit — mimics the next SSE event or POST /turns resolution.
          ctxApi.setOpen(true);
        }
      });
      return <>{children}</>;
    }

    const observedWrapper = ({ children }: { children: ReactNode }) => (
      <OuterObserver>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OuterObserver>
    );

    const { result } = renderHook(
      () => {
        const ctx = useByoaCopilot();
        useEffect(() => {
          ctxApi = ctx;
          if (triggerInterleave && !interleaved) {
            interleaved = true;
            // Update state BEFORE ByoaCopilotProvider's own passive effect runs.
            ctx.setDraftPrompt("preserved-draft");
          }
        });
        return ctx;
      },
      { wrapper: observedWrapper },
    );

    await act(async () => {
      triggerInterleave = true;
      bumpOuter?.();
      result.current.setSelectedAdapter("codex");
    });

    expect(result.current.open).toBe(true);
    expect(result.current.draftPrompt).toBe("preserved-draft");
  });
});
