import { act, renderHook } from "@testing-library/react";
import { useEffect, useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ByoaCopilotProvider,
  useByoaCopilot,
  useByoaCopilotActions,
  useByoaCopilotStatus,
} from "@/components/byoa/byoa-copilot-provider";
import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  BRIDGE_PERSISTED_TOKEN_STORAGE_KEY,
  DEFAULT_BRIDGE_URL,
  savePersistedBridgeToken,
} from "@/lib/agent-bridge-client";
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

  it("isolates engine switching so local conversations never leak into custom requests and cancels route to originating engine", async () => {
    const customPayloads: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    const customAbortSignals: AbortSignal[] = [];
    const customPending = Promise.withResolvers<Response>();

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({ sessionToken: "tok_iso", expiresAt: "2099-01-01T00:00:00Z", capabilities: CAPS });
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return Response.json({ sessionId: "s-local-1", adapter: "codex", action: "query_assist", createdAt: "now" }, { status: 201 });
      }
      if (url.includes("/events")) {
        return sseResponse([
          { seq: 1, sessionId: "s-local-1", turnId: "t-local-1", type: "message.delta", payload: { delta: "Local secret reply" } },
          { seq: 2, sessionId: "s-local-1", turnId: "t-local-1", type: "turn.completed", payload: { stopReason: "end_turn" } },
        ]);
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t-local-1" }, { status: 202 });
      if (url.endsWith("/cancel")) return Response.json({ canceled: true });
      if (url.endsWith("/ai-assistant/proxy/chat") && init?.method === "POST") {
        customPayloads.push(JSON.parse(String(init.body)));
        if (init.signal) customAbortSignals.push(init.signal);
        if (customPayloads.length === 1) {
          return Response.json({ content: "Custom clean reply", model: "gpt-4o-mini" });
        }
        return new Promise<Response>((resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
          void customPending.promise.then(resolve, reject);
        });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(useByoaCopilot, { wrapper });
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-ISO");
      result.current.updateCustomConfig({
        preset: "openai",
        provider: "openai",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "sk-custom-key",
        model: "gpt-4o-mini",
        useServerProxy: true,
      });
      result.current.openWithContext({
        action: "query_assist",
        envelope: buildQueryErrorContext({ targetId: 10 }),
      });
      await result.current.sendTurn("Local sensitive prompt");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(result.current.messages).toHaveLength(2);

    // Switch local-agent -> custom-api: closes detached local session and resets transcript/context.
    act(() => {
      result.current.setEngineMode("custom-api");
    });
    expect(result.current.engineMode).toBe("custom-api");
    expect(result.current.messages).toHaveLength(0);
    expect(result.current.contextEnvelope).toBeNull();
    expect(
      fetchMock.mock.calls.some(
        ([u, i]) => String(u).endsWith("/v1/sessions/s-local-1") && i?.method === "DELETE",
      ),
    ).toBe(true);

    // First custom turn must NOT include any local prompt/reply.
    await act(async () => {
      await result.current.sendCustomTurn("Fresh custom question", {
        pathname: "/overview",
        pageName: "Overview",
        locale: "en",
      });
    });
    expect(customPayloads).toHaveLength(1);
    const serialized = JSON.stringify(customPayloads[0]?.messages);
    expect(serialized).not.toContain("Local sensitive prompt");
    expect(serialized).not.toContain("Local secret reply");
    expect(serialized).toContain("Fresh custom question");

    // Start a second streaming custom turn and cancel it -> aborts custom signal with 0 bridge cancel calls.
    const bridgeCancelsBefore = fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/cancel")).length;
    let pendingTurn!: Promise<void>;
    act(() => {
      pendingTurn = result.current.sendCustomTurn("Slow custom request", {
        pathname: "/overview",
        pageName: "Overview",
        locale: "en",
      });
    });
    await vi.waitFor(() => expect(customAbortSignals).toHaveLength(2));
    await act(async () => {
      await result.current.cancelTurn();
      await pendingTurn;
    });
    expect(customAbortSignals[1]?.aborted).toBe(true);
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/cancel"))).toHaveLength(bridgeCancelsBefore);
  });

  it("cancels an active local turn via POST /cancel when switching engines mid-stream", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({ sessionToken: "tok_mid", expiresAt: "2099-01-01T00:00:00Z", capabilities: CAPS });
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return Response.json({ sessionId: "s-mid", adapter: "codex", action: "query_assist", createdAt: "now" }, { status: 201 });
      }
      if (url.includes("/events")) {
        return new Response(new ReadableStream<Uint8Array>({ start() {} }), {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t-mid" }, { status: 202 });
      if (url.endsWith("/cancel")) return Response.json({ canceled: true });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(useByoaCopilot, { wrapper });
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-MID");
      result.current.openWithContext({
        action: "query_assist",
        envelope: buildQueryErrorContext({ targetId: 12 }),
      });
      await result.current.sendTurn("Long running local query");
    });
    expect(result.current.turnStatus).toBe("streaming");

    act(() => {
      result.current.setEngineMode("custom-api");
    });

    expect(
      fetchMock.mock.calls.some(([u]) => String(u).endsWith("/v1/sessions/s-mid/cancel")),
    ).toBe(true);
    expect(
      fetchMock.mock.calls.some(
        ([u, i]) => String(u).endsWith("/v1/sessions/s-mid") && i?.method === "DELETE",
      ),
    ).toBe(true);
    expect(result.current.turnStatus).toBe("idle");
    expect(result.current.messages).toHaveLength(0);
  });

  it("clears superseded persisted bridge token on ephemeral pairing and prevents delayed auto-reconnect after disconnect", async () => {
    savePersistedBridgeToken({
      bridgeUrl: DEFAULT_BRIDGE_URL,
      sessionToken: "tok_stale_persisted",
      expiresAt: "2099-01-01T00:00:00Z",
    });

    const delayedCaps = Promise.withResolvers<Response>();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/capabilities")) {
        return delayedCaps.promise;
      }
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_ephemeral_only",
          expiresAt: "2099-01-01T00:00:00Z",
          persistent: false,
          capabilities: { ...CAPS, persistentPairing: true },
        });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(useByoaCopilot, { wrapper });
    // Mount triggered autoConnectPersisted -> disconnect BEFORE delayed /v1/capabilities resolves.
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/v1/capabilities"))).toBe(true),
    );
    await act(async () => {
      await result.current.disconnect();
    });
    await act(async () => {
      delayedCaps.resolve(Response.json(CAPS));
      await Promise.resolve();
    });
    // Must stay disconnected — stale reconnect must never resurrect connection!
    expect(result.current.connectionStatus).toBe("disconnected");

    // Re-seed persisted token and pair with persistent: false (even with capabilities.persistentPairing: true).
    savePersistedBridgeToken({
      bridgeUrl: DEFAULT_BRIDGE_URL,
      sessionToken: "tok_old_to_clear",
      expiresAt: "2099-01-01T00:00:00Z",
    });
    await act(async () => {
      expect(await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-EPH")).toEqual({ ok: true });
    });
    expect(window.localStorage.getItem(BRIDGE_PERSISTED_TOKEN_STORAGE_KEY)).toBeNull();
  });

  it("recreates bridge session when effort/model changes, clears model on adapter switch, and closes session when selecting history thread", async () => {
    const createdBodies: Array<Record<string, unknown>> = [];
    let sessionSeq = 0;
    const richCaps = {
      ...CAPS,
      adapters: [
        { id: "codex", displayName: "Codex", available: true, supportsModelSelection: true, supportsEffort: true },
        { id: "pi", displayName: "Pi", available: true, supportsModelSelection: true, supportsEffort: true },
      ],
    };
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({ sessionToken: "tok_sess", expiresAt: "2099-01-01T00:00:00Z", capabilities: richCaps });
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        sessionSeq += 1;
        createdBodies.push(JSON.parse(String(init.body)));
        return Response.json({ sessionId: `s-${sessionSeq}`, adapter: "codex", action: "query_assist", createdAt: "now" }, { status: 201 });
      }
      if (url.includes("/events")) {
        const sid = url.includes("s-2") ? "s-2" : "s-1";
        return sseResponse([{ seq: 1, sessionId: sid, turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } }]);
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      if (url.endsWith("/ai-assistant/proxy/chat")) return Response.json({ content: "Custom reply", model: "gpt-4o-mini" });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(useByoaCopilot, { wrapper });
    await act(async () => {
      result.current.updateCustomConfig({
        preset: "openai",
        provider: "openai",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "sk-key",
        model: "gpt-4o-mini",
        useServerProxy: true,
      });
      result.current.setEngineMode("custom-api");
      await result.current.sendCustomTurn("Saved custom thread", {
        pathname: "/overview",
        pageName: "Overview",
        locale: "en",
      });
    });
    const savedThreadId = result.current.threads[0]?.id;
    expect(savedThreadId).toBeTruthy();

    await act(async () => {
      result.current.setEngineMode("local-agent");
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-1");
      result.current.setSelectedEffort("low");
      result.current.setSelectedModel("o3-mini");
      result.current.openWithContext({
        action: "query_assist",
        envelope: buildQueryErrorContext({ targetId: 1 }),
      });
      await result.current.sendTurn("First local turn");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(createdBodies[0]).toMatchObject({ effort: "low", model: "o3-mini" });

    // Change effort -> detaches & closes s-1; next turn creates s-2 with effort: "high"!
    act(() => {
      result.current.setSelectedEffort("high");
    });
    expect(
      fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/v1/sessions/s-1") && i?.method === "DELETE"),
    ).toBe(true);
    await act(async () => {
      await result.current.sendTurn("Second local turn");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(createdBodies[1]).toMatchObject({ effort: "high", model: "o3-mini" });

    // Selecting a saved custom thread closes live s-2 and restores engineMode: "custom-api"!
    act(() => {
      result.current.selectThread(savedThreadId!);
    });
    expect(
      fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/v1/sessions/s-2") && i?.method === "DELETE"),
    ).toBe(true);
    expect(result.current.engineMode).toBe("custom-api");

    // Switching adapter clears incompatible model choice.
    act(() => {
      result.current.setSelectedModel("o3-mini");
      result.current.setSelectedAdapter("pi");
    });
    expect(result.current.selectedModel).toBe("");
  });
});
