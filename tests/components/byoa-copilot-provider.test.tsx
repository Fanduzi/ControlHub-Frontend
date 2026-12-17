import { act, renderHook } from "@testing-library/react";
import { useEffect, useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ByoaCopilotProvider,
  useByoaCopilot,
  useByoaCopilotActions,
  useByoaCopilotStatus,
} from "@/components/byoa/byoa-copilot-provider";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  BRIDGE_PERSISTED_TOKEN_STORAGE_KEY,
  DEFAULT_BRIDGE_URL,
  savePersistedBridgeToken,
} from "@/lib/agent-bridge-client";
import { buildQueryErrorContext, buildTopologyContext } from "@/lib/agent-context";
import {
  deriveOperatorStorageScope,
  scopedAiThreadsStorageKey,
} from "@/lib/ai-assistant-prefs";
import type { OperatorSessionIdentity } from "@/types/operator-session";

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

  it("supports unrestricted page-aware console_assistant local chat and persists local threads to operator-scoped storage", async () => {
    const operator: OperatorSessionIdentity = {
      userId: 77,
      email: "local-op@controlhub.local",
      displayName: "Local Operator",
      role: "editor",
    };
    const scope = deriveOperatorStorageScope(operator)!;
    const createdSessions: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_unrestricted",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: CAPS,
        });
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        createdSessions.push(JSON.parse(String(init.body)));
        return Response.json(
          { sessionId: "s-page-1", adapter: "codex", action: "console_assistant", createdAt: "now" },
          { status: 201 },
        );
      }
      if (url.includes("/events")) {
        return sseResponse([
          { seq: 1, sessionId: "s-page-1", turnId: "t-page-1", type: "message.delta", payload: { delta: "Found 2 databases." } },
          { seq: 2, sessionId: "s-page-1", turnId: "t-page-1", type: "turn.completed", payload: { stopReason: "end_turn" } },
        ]);
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t-page-1" }, { status: 202 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const operatorWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={operator}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );
    const { result } = renderHook(useByoaCopilot, { wrapper: operatorWrapper });

    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-UNRESTRICTED");
      await result.current.sendTurn("List my databases", {
        pathname: "/overview",
        pageTitle: "Overview",
        environmentId: 2,
        environmentName: "Production",
      });
    });

    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(createdSessions).toHaveLength(1);
    expect(createdSessions[0]).toMatchObject({
      action: "console_assistant",
      context: {
        kind: "page_assistant",
        path: "/overview",
        environment: { id: 2 },
        subject: { pageTitle: "Overview", environmentName: "Production" },
      },
    });
    expect(result.current.threads).toHaveLength(1);
    expect(result.current.threads[0]).toMatchObject({
      engineMode: "local-agent",
      pagePath: "/overview",
      title: "List my databases",
    });
    const stored = JSON.parse(
      window.localStorage.getItem(scopedAiThreadsStorageKey(scope)) || "[]",
    ) as Array<{ engineMode: string; messages: Array<{ content: string }> }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.engineMode).toBe("local-agent");
    expect(stored[0]?.messages.at(-1)?.content).toBe("Found 2 databases.");
  });

  it("enables and disables realtime MCP in one click without persisting chmp_ tokens, closes pre-MCP sessions, and enforces viewer/binary guards", async () => {
    const editor: OperatorSessionIdentity = {
      userId: 88,
      email: "editor@controlhub.local",
      displayName: "Editor",
      role: "editor",
    };
    const unconfiguredCaps = {
      ...CAPS,
      bridgeVersion: "v1.13.1",
      mcpConfigured: false,
      mcpToolCount: 0,
      mcpBinaryAvailable: true,
      mcpUnavailableReason: "missing_token",
    };
    const configuredCaps = {
      ...CAPS,
      bridgeVersion: "v1.13.1",
      mcpConfigured: true,
      mcpToolCount: 36,
      mcpBinaryAvailable: true,
      mcpUnavailableReason: "",
    };

    const mcpConfigureBodies: Array<Record<string, unknown>> = [];
    const principalCreateBodies: Array<Record<string, unknown>> = [];
    let revokedCredentialIds: string[] = [];

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_mcp",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: unconfiguredCaps,
        });
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return Response.json(
          { sessionId: "s-pre-mcp", adapter: "codex", action: "console_assistant", createdAt: "now" },
          { status: 201 },
        );
      }
      if (url.includes("/events")) {
        return sseResponse([
          { seq: 1, sessionId: "s-pre-mcp", turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } },
        ]);
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      if (url.endsWith("/me/machine-principals") && init?.method === "POST") {
        principalCreateBodies.push(JSON.parse(String(init.body)));
        return Response.json(
          {
            principal: { id: 501, name: "AI Assistant MCP", createdByUserId: 88, ownerUserId: 88, createdAt: "now" },
            credential: { id: 901, machinePrincipalId: 501, scopes: ["governed-select"], expiresAt: "2099-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: "now" },
            secret: "chmp_realtime_secret_never_persist",
          },
          { status: 201 },
        );
      }
      if (url.includes("/me/machine-credentials/") && url.endsWith("/revoke")) {
        revokedCredentialIds.push(url);
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/v1/mcp/configure") && init?.method === "POST") {
        mcpConfigureBodies.push(JSON.parse(String(init.body)));
        return Response.json(configuredCaps);
      }
      if (url.endsWith("/v1/mcp/configure") && init?.method === "DELETE") {
        return Response.json(unconfiguredCaps);
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const editorWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={editor}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );
    const { result } = renderHook(useByoaCopilot, { wrapper: editorWrapper });

    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-MCP");
      await result.current.sendTurn("Before MCP");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(result.current.capabilities?.mcpConfigured).toBe(false);

    // Enable realtime MCP -> mints personal token -> calls POST /v1/mcp/configure -> closes pre-MCP session.
    await act(async () => {
      expect(await result.current.enableRealtimeMcp()).toEqual({ ok: true });
    });
    expect(principalCreateBodies).toHaveLength(1);
    expect(principalCreateBodies[0]).toMatchObject({
      name: "AI Assistant MCP",
      lifetimeDays: 30,
    });
    expect(mcpConfigureBodies).toHaveLength(1);
    expect(mcpConfigureBodies[0]).toMatchObject({
      personalToken: "chmp_realtime_secret_never_persist",
      allowInsecureLoopback: true,
    });
    expect(result.current.capabilities?.mcpConfigured).toBe(true);
    expect(result.current.capabilities?.mcpToolCount).toBe(36);
    expect(
      fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/v1/sessions/s-pre-mcp") && i?.method === "DELETE"),
    ).toBe(true);
    // Secret NEVER touches localStorage or sessionStorage!
    expect(JSON.stringify(Object.entries(window.localStorage))).not.toContain("chmp_realtime_secret_never_persist");
    expect(JSON.stringify(Object.entries(window.sessionStorage))).not.toContain("chmp_realtime_secret_never_persist");
    expect(revokedCredentialIds).toHaveLength(0);

    // Disable realtime MCP -> DELETE /v1/mcp/configure -> flips back to unconfigured.
    await act(async () => {
      expect(await result.current.disableRealtimeMcp()).toEqual({ ok: true });
    });
    expect(result.current.capabilities?.mcpConfigured).toBe(false);

    // Viewer role is blocked before calling /me/machine-principals.
    const viewer: OperatorSessionIdentity = {
      userId: 99,
      email: "viewer@controlhub.local",
      displayName: "Viewer",
      role: "viewer",
    };
    const viewerWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={viewer}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );
    const viewerHook = renderHook(useByoaCopilot, { wrapper: viewerWrapper });
    await act(async () => {
      await viewerHook.result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-VIEWER");
      expect(await viewerHook.result.current.enableRealtimeMcp()).toEqual({
        ok: false,
        errorCode: "viewer_forbidden",
      });
    });
    expect(principalCreateBodies).toHaveLength(1);

    // Missing controlhub-mcp binary blocks before minting a personal token.
    const missingBinCaps = {
      ...unconfiguredCaps,
      mcpBinaryAvailable: false,
      mcpUnavailableReason: "mcp_binary_not_found",
    };
    const missingBinFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_nobin",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: missingBinCaps,
        });
      }
      if (url.endsWith("/me/machine-principals") && init?.method === "POST") {
        throw new Error("must not mint token when mcpBinaryAvailable is false");
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", missingBinFetch);
    const noBinHook = renderHook(useByoaCopilot, { wrapper: editorWrapper });
    await act(async () => {
      await noBinHook.result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-NOBIN");
      expect(await noBinHook.result.current.enableRealtimeMcp()).toEqual({
        ok: false,
        errorCode: "mcp_binary_not_found",
      });
    });

    // Bridge configure failure after minting revokes the minted credential cleanly.
    revokedCredentialIds = [];
    const rollbackFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_rb",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: unconfiguredCaps,
        });
      }
      if (url.endsWith("/me/machine-principals") && init?.method === "POST") {
        return Response.json(
          {
            principal: { id: 601, name: "AI Assistant MCP", createdByUserId: 88, ownerUserId: 88, createdAt: "now" },
            credential: { id: 999, machinePrincipalId: 601, scopes: ["governed-select"], expiresAt: "2099-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: "now" },
            secret: "chmp_rollback_secret",
          },
          { status: 201 },
        );
      }
      if (url.endsWith("/v1/mcp/configure") && init?.method === "POST") {
        return Response.json({ code: "bad_request" }, { status: 400 });
      }
      if (url.includes("/me/machine-credentials/999/revoke")) {
        revokedCredentialIds.push(url);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", rollbackFetch);
    const rbHook = renderHook(useByoaCopilot, { wrapper: editorWrapper });
    await act(async () => {
      await rbHook.result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-RB");
      expect(await rbHook.result.current.enableRealtimeMcp()).toEqual({
        ok: false,
        errorCode: "bad_request",
      });
    });
    await vi.waitFor(() => expect(revokedCredentialIds).toHaveLength(1));
  });

  it("revokes abandoned minted MCP credential immediately on disconnect during pending configure and clears owned MCP before disconnect on operator switch", async () => {
    const operatorA: OperatorSessionIdentity = {
      userId: 101,
      email: "alice@controlhub.local",
      displayName: "Alice",
      role: "editor",
    };
    const operatorB: OperatorSessionIdentity = {
      userId: 202,
      email: "bob@controlhub.local",
      displayName: "Bob",
      role: "editor",
    };
    const unconfiguredCaps = {
      ...CAPS,
      bridgeVersion: "v1.13.1",
      mcpConfigured: false,
      mcpToolCount: 0,
      mcpBinaryAvailable: true,
      mcpUnavailableReason: "missing_token",
    };
    const configuredCaps = {
      ...CAPS,
      bridgeVersion: "v1.13.1",
      mcpConfigured: true,
      mcpToolCount: 36,
      mcpBinaryAvailable: true,
      mcpUnavailableReason: "",
    };

    // 1. Disconnect while POST /v1/mcp/configure is still pending:
    //    revokes credential 911 immediately and never fires a blind delayed DELETE /v1/mcp/configure.
    const pendingConfigure = Promise.withResolvers<Response>();
    const eventsLog: string[] = [];
    const pendingFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_pending_cfg",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: unconfiguredCaps,
        });
      }
      if (url.endsWith("/me/machine-principals") && method === "POST") {
        return Response.json(
          {
            principal: { id: 701, name: "AI Assistant MCP", createdByUserId: 101, ownerUserId: 101, createdAt: "now" },
            credential: { id: 911, machinePrincipalId: 701, scopes: ["governed-select"], expiresAt: "2099-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: "now" },
            secret: "chmp_pending_cfg_secret",
          },
          { status: 201 },
        );
      }
      if (url.endsWith("/v1/mcp/configure") && method === "POST") {
        eventsLog.push("POST /v1/mcp/configure");
        return pendingConfigure.promise;
      }
      if (url.endsWith("/v1/mcp/configure") && method === "DELETE") {
        eventsLog.push("DELETE /v1/mcp/configure");
        return Response.json(unconfiguredCaps);
      }
      if (url.includes("/me/machine-credentials/911/revoke")) {
        eventsLog.push("REVOKE 911");
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/v1/auth/session") && method === "DELETE") {
        eventsLog.push("DELETE /v1/auth/session");
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", pendingFetch);

    const pendingWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={operatorA}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );
    const pendingHook = renderHook(useByoaCopilot, { wrapper: pendingWrapper });

    await act(async () => {
      await pendingHook.result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-PENDING");
    });
    let enablePromise!: Promise<{ ok: boolean; errorCode?: string }>;
    act(() => {
      enablePromise = pendingHook.result.current.enableRealtimeMcp();
    });
    await vi.waitFor(() => expect(eventsLog).toContain("POST /v1/mcp/configure"));

    // Disconnect BEFORE POST /v1/mcp/configure resolves.
    await act(async () => {
      await pendingHook.result.current.disconnect();
    });
    expect(eventsLog.filter((e) => e === "REVOKE 911")).toHaveLength(1);
    expect(eventsLog).toContain("DELETE /v1/auth/session");
    expect(eventsLog).not.toContain("DELETE /v1/mcp/configure");

    // Late configure resolution must be ignored without wiping any newer config or double-revoking.
    await act(async () => {
      pendingConfigure.resolve(Response.json(configuredCaps));
      expect(await enablePromise).toEqual({ ok: false });
    });
    expect(pendingHook.result.current.connectionStatus).toBe("disconnected");
    expect(pendingHook.result.current.capabilities).toBeNull();
    expect(eventsLog.filter((e) => e === "REVOKE 911")).toHaveLength(1);
    expect(eventsLog).not.toContain("DELETE /v1/mcp/configure");
    pendingHook.unmount();

    // 2. Operator switch while connected with MCP configured by Operator A:
    //    attempts best-effort DELETE /v1/mcp/configure BEFORE DELETE /v1/auth/session.
    const switchEvents: string[] = [];
    const switchFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_op_a",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: unconfiguredCaps,
        });
      }
      if (url.endsWith("/me/machine-principals") && method === "POST") {
        return Response.json(
          {
            principal: { id: 702, name: "AI Assistant MCP", createdByUserId: 101, ownerUserId: 101, createdAt: "now" },
            credential: { id: 912, machinePrincipalId: 702, scopes: ["governed-select"], expiresAt: "2099-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: "now" },
            secret: "chmp_op_a_secret",
          },
          { status: 201 },
        );
      }
      if (url.endsWith("/v1/mcp/configure") && method === "POST") {
        return Response.json(configuredCaps);
      }
      if (url.endsWith("/v1/mcp/configure") && method === "DELETE") {
        switchEvents.push(`DELETE /v1/mcp/configure:${String((init?.headers as Record<string, string>)?.Authorization ?? "")}`);
        return Response.json(unconfiguredCaps);
      }
      if (url.endsWith("/v1/auth/session") && method === "DELETE") {
        switchEvents.push(`DELETE /v1/auth/session:${String((init?.headers as Record<string, string>)?.Authorization ?? "")}`);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", switchFetch);

    let currentIdentity: OperatorSessionIdentity = operatorA;
    const switchWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={currentIdentity}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );
    const switchHook = renderHook(useByoaCopilot, { wrapper: switchWrapper });

    await act(async () => {
      await switchHook.result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-OPA");
      expect(await switchHook.result.current.enableRealtimeMcp()).toEqual({ ok: true });
    });
    expect(switchHook.result.current.capabilities?.mcpConfigured).toBe(true);

    // Switch identity Operator A -> Operator B.
    currentIdentity = operatorB;
    switchHook.rerender();

    await vi.waitFor(() => expect(switchEvents).toHaveLength(2));
    expect(switchEvents).toEqual([
      "DELETE /v1/mcp/configure:Bearer tok_op_a",
      "DELETE /v1/auth/session:Bearer tok_op_a",
    ]);
    expect(switchHook.result.current.connectionStatus).toBe("disconnected");
  });

  it("serializes MCP toggles against local turns in both orders and rejects stale createBridgeSession completions after MCP changes", async () => {
    const editor: OperatorSessionIdentity = {
      userId: 88,
      email: "editor@controlhub.local",
      displayName: "Editor",
      role: "editor",
    };
    const unconfiguredCaps = {
      ...CAPS,
      bridgeVersion: "v1.13.1",
      mcpConfigured: false,
      mcpToolCount: 0,
      mcpBinaryAvailable: true,
    };
    const configuredCaps = {
      ...CAPS,
      bridgeVersion: "v1.13.1",
      mcpConfigured: true,
      mcpToolCount: 36,
      mcpBinaryAvailable: true,
    };

    let deferredConfigure = Promise.withResolvers<Response>();
    const deferredDisable = Promise.withResolvers<Response>();
    let deferredSessionCreate: ReturnType<typeof Promise.withResolvers<Response>> | null = null;
    let sessionCounter = 0;
    const closedSessions: string[] = [];

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_race",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: unconfiguredCaps,
        });
      }
      if (url.endsWith("/me/machine-principals") && method === "POST") {
        return Response.json(
          {
            principal: { id: 801, name: "AI Assistant MCP", createdByUserId: 88, ownerUserId: 88, createdAt: "now" },
            credential: { id: 921, machinePrincipalId: 801, scopes: ["governed-select"], expiresAt: "2099-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: "now" },
            secret: "chmp_race_secret",
          },
          { status: 201 },
        );
      }
      if (url.endsWith("/v1/mcp/configure") && method === "POST") {
        return deferredConfigure.promise;
      }
      if (url.endsWith("/v1/mcp/configure") && method === "DELETE") {
        return deferredDisable.promise;
      }
      if (url.endsWith("/v1/sessions") && method === "POST") {
        if (deferredSessionCreate) {
          const pending = deferredSessionCreate;
          deferredSessionCreate = null;
          return pending.promise;
        }
        sessionCounter += 1;
        return Response.json(
          { sessionId: `s-fresh-${sessionCounter}`, adapter: "codex", action: "console_assistant", createdAt: "now" },
          { status: 201 },
        );
      }
      if (url.includes("/v1/sessions/") && method === "DELETE") {
        closedSessions.push(url.split("/").pop() ?? "");
        return new Response(null, { status: 204 });
      }
      if (url.includes("/events")) {
        const sid = url.split("/v1/sessions/")[1]?.split("/")[0] ?? "";
        return sseResponse([
          { seq: 1, sessionId: sid, turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } },
        ]);
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const editorWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={editor}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );
    const { result } = renderHook(useByoaCopilot, { wrapper: editorWrapper });
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-RACE");
    });

    // Order 1A: sendTurn is blocked while enableRealtimeMcp is in flight (mcpBusy === true).
    let enablePromise!: Promise<{ ok: boolean; errorCode?: string }>;
    act(() => {
      enablePromise = result.current.enableRealtimeMcp();
    });
    await vi.waitFor(() => expect(result.current.mcpBusy).toBe(true));
    await act(async () => {
      await result.current.sendTurn("Blocked during enable");
    });
    expect(result.current.turnStatus).toBe("idle");
    expect(fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith("/v1/sessions") && i?.method === "POST")).toHaveLength(0);

    await act(async () => {
      deferredConfigure.resolve(Response.json(configuredCaps));
      expect(await enablePromise).toEqual({ ok: true });
    });

    // Order 1B: sendTurn is blocked while disableRealtimeMcp is in flight (mcpBusy === true).
    let disablePromise!: Promise<{ ok: boolean; errorCode?: string }>;
    act(() => {
      disablePromise = result.current.disableRealtimeMcp();
    });
    await vi.waitFor(() => expect(result.current.mcpBusy).toBe(true));
    await act(async () => {
      await result.current.sendTurn("Blocked during disable");
    });
    expect(result.current.turnStatus).toBe("idle");
    expect(fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith("/v1/sessions") && i?.method === "POST")).toHaveLength(0);

    await act(async () => {
      deferredDisable.resolve(Response.json(unconfiguredCaps));
      expect(await disablePromise).toEqual({ ok: true });
    });

    // Order 2: turn starts first -> enable & disable reject with turn_in_progress, and a late
    // createBridgeSession completion after cancel + MCP enable is rejected and closed.
    const staleCreate = Promise.withResolvers<Response>();
    deferredSessionCreate = staleCreate;
    let firstTurn!: Promise<void>;
    act(() => {
      firstTurn = result.current.sendTurn("In-flight session creation");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("starting"));

    await act(async () => {
      expect(await result.current.enableRealtimeMcp()).toEqual({ ok: false, errorCode: "turn_in_progress" });
      expect(await result.current.disableRealtimeMcp()).toEqual({ ok: false, errorCode: "turn_in_progress" });
    });

    // Cancel starting turn, then enable MCP (advancing mcpGenRef) BEFORE staleCreate resolves.
    deferredConfigure = Promise.withResolvers<Response>();
    await act(async () => {
      await result.current.cancelTurn();
    });
    expect(result.current.turnStatus).toBe("idle");
    await act(async () => {
      const p = result.current.enableRealtimeMcp();
      deferredConfigure.resolve(Response.json(configuredCaps));
      expect(await p).toEqual({ ok: true });
    });

    // Late resolution of pre-MCP createBridgeSession must be closed and NEVER adopted.
    await act(async () => {
      staleCreate.resolve(
        Response.json(
          { sessionId: "s-stale-pre-mcp", adapter: "codex", action: "console_assistant", createdAt: "now" },
          { status: 201 },
        ),
      );
      await firstTurn;
    });
    expect(closedSessions).toContain("s-stale-pre-mcp");
    expect(result.current.turnStatus).toBe("idle");

    // Next turn creates a brand-new post-MCP session (does NOT reuse s-stale-pre-mcp).
    await act(async () => {
      await result.current.sendTurn("Post-MCP prompt");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes("/v1/sessions/s-fresh-1/turns")),
    ).toBe(true);
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes("/v1/sessions/s-stale-pre-mcp/turns")),
    ).toBe(false);
  });

  it("preserves prior saved threads across reconnect and closes the live bridge session when deleting the active thread", async () => {
    const operator: OperatorSessionIdentity = {
      userId: 79,
      email: "threads-op@controlhub.local",
      displayName: "Threads Operator",
      role: "editor",
    };
    let sessionSeq = 0;
    const closedSessions: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_threads",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: CAPS,
        });
      }
      if (url.endsWith("/v1/sessions") && method === "POST") {
        sessionSeq += 1;
        return Response.json(
          { sessionId: `s-thr-${sessionSeq}`, adapter: "codex", action: "console_assistant", createdAt: "now" },
          { status: 201 },
        );
      }
      if (url.includes("/v1/sessions/") && method === "DELETE") {
        closedSessions.push(url.split("/").pop() ?? "");
        return new Response(null, { status: 204 });
      }
      if (url.includes("/events")) {
        const sid = url.split("/v1/sessions/")[1]?.split("/")[0] ?? "";
        return sseResponse([
          { seq: 1, sessionId: sid, turnId: `t-${sid}`, type: "message.delta", payload: { delta: `Reply for ${sid}` } },
          { seq: 2, sessionId: sid, turnId: `t-${sid}`, type: "turn.completed", payload: { stopReason: "end_turn" } },
        ]);
      }
      if (url.endsWith("/turns")) {
        const sid = url.split("/v1/sessions/")[1]?.split("/")[0] ?? "";
        return Response.json({ turnId: `t-${sid}` }, { status: 202 });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const operatorWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={operator}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );
    const { result } = renderHook(useByoaCopilot, { wrapper: operatorWrapper });

    // 1. Complete chat A, disconnect, pair again, complete chat B -> BOTH threads preserved!
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-A");
      await result.current.sendTurn("Conversation A");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    const threadAId = result.current.activeThreadId;
    expect(threadAId).toBeTruthy();
    expect(result.current.threads).toHaveLength(1);

    await act(async () => {
      await result.current.disconnect();
    });
    expect(result.current.activeThreadId).toBeNull();

    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-B");
      await result.current.sendTurn("Conversation B");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    const threadBId = result.current.activeThreadId;
    expect(threadBId).toBeTruthy();
    expect(threadBId).not.toBe(threadAId);
    expect(result.current.threads).toHaveLength(2);
    expect(result.current.threads.map((t) => t.title)).toEqual(["Conversation B", "Conversation A"]);

    // 2. Delete currently active local thread B -> closes live session s-thr-2; next prompt creates s-thr-3!
    act(() => {
      result.current.deleteThread(threadBId!);
    });
    expect(result.current.activeThreadId).toBeNull();
    expect(result.current.messages).toHaveLength(0);
    expect(closedSessions).toContain("s-thr-2");

    await act(async () => {
      await result.current.sendTurn("Conversation C after delete");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes("/v1/sessions/s-thr-3/turns")),
    ).toBe(true);
    expect(result.current.threads.map((t) => t.title)).toEqual([
      "Conversation C after delete",
      "Conversation A",
    ]);
  });

  it("refreshes capabilities and closes old session when disableRealtimeMcp returns 500 after clearing in-memory MCP state", async () => {
    const configuredCaps = {
      ...CAPS,
      bridgeVersion: "v1.13.1",
      mcpConfigured: true,
      mcpToolCount: 36,
      mcpBinaryAvailable: true,
    };
    const clearedCaps = {
      ...CAPS,
      bridgeVersion: "v1.13.1",
      mcpConfigured: false,
      mcpToolCount: 0,
      mcpBinaryAvailable: true,
      mcpUnavailableReason: "missing_token",
    };

    const closedSessions: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_disable_500",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: configuredCaps,
        });
      }
      if (url.endsWith("/v1/sessions") && method === "POST") {
        return Response.json(
          { sessionId: "s-mcp-500", adapter: "codex", action: "console_assistant", createdAt: "now" },
          { status: 201 },
        );
      }
      if (url.includes("/v1/sessions/") && method === "DELETE") {
        closedSessions.push(url.split("/").pop() ?? "");
        return new Response(null, { status: 204 });
      }
      if (url.includes("/events")) {
        return sseResponse([
          { seq: 1, sessionId: "s-mcp-500", turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } },
        ]);
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      if (url.endsWith("/v1/mcp/configure") && method === "DELETE") {
        return Response.json({ code: "internal_error" }, { status: 500 });
      }
      if (url.endsWith("/v1/capabilities") && method === "GET") {
        return Response.json(clearedCaps);
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(useByoaCopilot, { wrapper });
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-500");
      await result.current.sendTurn("Warm up session");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(result.current.capabilities?.mcpConfigured).toBe(true);

    await act(async () => {
      expect(await result.current.disableRealtimeMcp()).toEqual({
        ok: false,
        errorCode: "internal_error",
      });
    });

    // Live capabilities were refreshed (badge no longer shows misleading ready state),
    // old session was retired, and the internal_error retry message is retained!
    expect(result.current.capabilities?.mcpConfigured).toBe(false);
    expect(result.current.mcpErrorCode).toBe("internal_error");
    expect(closedSessions).toContain("s-mcp-500");
  });

  it("preserves queryBinding on saved query_assist messages across history reload and routes bound insertQuerySql with binding metadata", async () => {
    const operator: OperatorSessionIdentity = {
      userId: 83,
      email: "binding-op@controlhub.local",
      displayName: "Binding Operator",
      role: "editor",
    };
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return Response.json({
          sessionToken: "tok_bind",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: CAPS,
        });
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return Response.json(
          { sessionId: "s-bind-1", adapter: "codex", action: "query_assist", createdAt: "now" },
          { status: 201 },
        );
      }
      if (url.includes("/events")) {
        return sseResponse([
          { seq: 1, sessionId: "s-bind-1", turnId: "t1", type: "message.delta", payload: { delta: "```sql\nSELECT 1;\n```" } },
          { seq: 2, sessionId: "s-bind-1", turnId: "t1", type: "turn.completed", payload: { stopReason: "end_turn" } },
        ]);
      }
      if (url.endsWith("/turns")) return Response.json({ turnId: "t1" }, { status: 202 });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const operatorWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={operator}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );
    const { result, unmount } = renderHook(useByoaCopilot, { wrapper: operatorWrapper });

    const binding = { targetId: 30, engine: "postgresql", database: "sales", schema: "reporting" };
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-BIND");
      result.current.openWithContext({
        action: "query_assist",
        envelope: buildQueryErrorContext({ targetId: 30, engine: "postgresql" }),
        localQueryBinding: binding,
      });
      await result.current.sendTurn("Draft PG query");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    const savedId = result.current.activeThreadId!;
    expect(result.current.messages.at(-1)?.queryBinding).toEqual(binding);
    unmount();

    // Fresh mount loads saved thread from localStorage and retains queryBinding on selectThread.
    const reloaded = renderHook(useByoaCopilot, { wrapper: operatorWrapper });
    act(() => {
      reloaded.result.current.selectThread(savedId);
    });
    const restoredBinding = reloaded.result.current.messages.at(-1)?.queryBinding;
    expect(restoredBinding).toEqual(binding);

    const handler = vi.fn().mockReturnValue({ ok: false, reason: "target_mismatch" as const });
    act(() => {
      reloaded.result.current.registerQueryInsertHandler(handler, { sqlSupported: true });
    });
    expect(reloaded.result.current.insertQuerySql("SELECT 1;", restoredBinding)).toEqual({
      ok: false,
      reason: "target_mismatch",
    });
    expect(handler).toHaveBeenCalledWith({ ...binding, sql: "SELECT 1;" });
  });

  it("detaches and recreates session when effort/model/ephemeral changes after a failed turn or mid-stream so next turn always respects selected effort", async () => {
    const createdBodies: Array<Record<string, unknown>> = [];
    const deletedSessions: string[] = [];
    let sessionSeq = 0;
    let turn2Sse!: ReadableStreamDefaultController<Uint8Array>;

    const richCaps = {
      ...CAPS,
      adapters: [
        {
          id: "codex",
          displayName: "Codex",
          available: true,
          supportsModelSelection: true,
          supportsEffort: true,
          supportsEphemeralToggle: true,
          defaultModel: "gpt-5.4",
          availableModels: ["gpt-5.4", "o3-mini"],
        },
      ],
    };

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/pair")) {
        return Response.json({ sessionToken: "tok_eff", expiresAt: "2099-01-01T00:00:00Z", capabilities: richCaps });
      }
      if (url.endsWith("/v1/sessions") && method === "POST") {
        sessionSeq += 1;
        createdBodies.push(JSON.parse(String(init?.body)));
        return Response.json(
          { sessionId: `s-eff-${sessionSeq}`, adapter: "codex", action: "console_assistant", createdAt: "now" },
          { status: 201 },
        );
      }
      if (url.includes("/v1/sessions/") && method === "DELETE") {
        deletedSessions.push(url.split("/").pop() ?? "");
        return new Response(null, { status: 204 });
      }
      if (url.includes("/events")) {
        if (url.includes("s-eff-1")) {
          // Turn 1 fails with turn.failed -> leaves turnStatus === "error" with s-eff-1 attached!
          return sseResponse([
            { seq: 1, sessionId: "s-eff-1", turnId: "t1", type: "turn.failed", payload: { code: "turn_failed" } },
          ]);
        }
        if (url.includes("s-eff-2")) {
          // Turn 2 stays streaming so we can change codexEphemeral mid-stream.
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                turn2Sse = controller;
              },
            }),
            { status: 200, headers: { "content-type": "text/event-stream" } },
          );
        }
        return sseResponse([
          { seq: 1, sessionId: "s-eff-3", turnId: "t3", type: "message.delta", payload: { delta: "Fast reply" } },
          { seq: 2, sessionId: "s-eff-3", turnId: "t3", type: "turn.completed", payload: { stopReason: "end_turn" } },
        ]);
      }
      if (url.endsWith("/turns")) {
        const tid = url.includes("s-eff-1") ? "t1" : url.includes("s-eff-2") ? "t2" : "t3";
        return Response.json({ turnId: tid }, { status: 202 });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(useByoaCopilot, { wrapper });
    await act(async () => {
      await result.current.pair(DEFAULT_BRIDGE_URL, "PAIR-EFF");
      await result.current.sendTurn("First attempt on default effort");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("error"));
    expect(createdBodies[0]?.effort).toBeUndefined();
    expect(createdBodies[0]?.ephemeral).toBe(true);
    expect(typeof result.current.messages.at(-1)?.startedAt).toBe("number");

    // Switching effort to "low" while turnStatus === "error" MUST detach & delete s-eff-1 immediately!
    act(() => {
      result.current.setSelectedEffort("low");
    });
    expect(deletedSessions).toContain("s-eff-1");

    // Next turn MUST create a fresh s-eff-2 with effort: "low"!
    await act(async () => {
      await result.current.sendTurn("Second attempt on low effort");
    });
    expect(result.current.turnStatus).toBe("streaming");
    expect(createdBodies[1]).toMatchObject({ effort: "low", ephemeral: true, model: "gpt-5.4" });

    // Changing ephemeral mid-stream does NOT interrupt the active turn, but forces session recreation on the next turn.
    act(() => {
      result.current.setCodexEphemeral(false);
    });
    expect(result.current.turnStatus).toBe("streaming");
    expect(deletedSessions).not.toContain("s-eff-2");

    await act(async () => {
      turn2Sse.enqueue(
        new TextEncoder().encode(
          `data: ${JSON.stringify({ seq: 1, sessionId: "s-eff-2", turnId: "t2", type: "turn.completed", payload: { stopReason: "end_turn" } })}\n\n`,
        ),
      );
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));

    await act(async () => {
      await result.current.sendTurn("Third turn after mid-stream ephemeral toggle");
    });
    await vi.waitFor(() => expect(result.current.turnStatus).toBe("idle"));
    expect(deletedSessions).toContain("s-eff-2");
    expect(createdBodies[2]).toMatchObject({ effort: "low", ephemeral: false, model: "gpt-5.4" });
  });
});
