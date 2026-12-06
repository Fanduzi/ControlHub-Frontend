import { act, fireEvent, renderHook, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ByoaApprovalCard } from "@/components/byoa/byoa-approval-card";

import { CANCEL_TERMINAL_TIMEOUT_MS, ByoaCopilotProvider, useByoaCopilot, useByoaCopilotActions } from "@/components/byoa/byoa-copilot-provider";
import { AGENT_BRIDGE_PROTOCOL_VERSION, DEFAULT_BRIDGE_URL, type BridgeEvent } from "@/lib/agent-bridge-client";
import { buildQueryErrorContext, buildTopologyContext } from "@/lib/agent-context";
import en from "@/messages/en.json";

const replacementUrl = "http://localhost:4319";
const sessionId = "sess_current";
const worksheetContext = {
  action: "query_assist" as const,
  envelope: buildQueryErrorContext({ targetId: 30, engine: "postgresql", database: "orders", schema: "public" }),
};

function pairingResponse(sessionToken: string) {
  return Response.json({
    sessionToken,
    expiresAt: "2026-12-05T20:00:00Z",
    capabilities: {
      protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
      bridgeVersion: "0.1.0",
      mcpConfigured: false,
      adapters: [{ id: "codex", displayName: "Codex", available: true }],
      workspaces: [],
    },
  });
}

function eventStream() {
  let streamController!: ReadableStreamDefaultController<Uint8Array>;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({ start: (controller) => { streamController = controller; } });
  return {
    response: new Response(body, { headers: { "content-type": "text/event-stream" } }),
    emit(seq: number, type: BridgeEvent["type"], payload: BridgeEvent["payload"] = {}) {
      const event = { seq, sessionId, turnId: "turn_1", type, payload };
      streamController.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    },
    close: () => streamController.close(),
  };
}

describe("BYOA request lifecycle", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const requestsTo = (path: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(path));

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected bridge route ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function connect(wrapper: ComponentType<{ children: ReactNode }> = ByoaCopilotProvider) {
    const hook = renderHook(useByoaCopilot, { wrapper });
    fetchMock.mockResolvedValueOnce(pairingResponse("token-original"));
    await act(async () => { await hook.result.current.pair(DEFAULT_BRIDGE_URL, "code"); });
    act(() => hook.result.current.openWithContext(worksheetContext));
    return hook;
  }

  function queueTurn(stream: ReturnType<typeof eventStream>) {
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId }))
      .mockResolvedValueOnce(stream.response)
      .mockResolvedValueOnce(Response.json({ turnId: "turn_1" }, { status: 202 }));
  }

  it("freezes default and provider actions", () => {
    const defaults = renderHook(useByoaCopilotActions);
    const provider = renderHook(useByoaCopilotActions, { wrapper: ByoaCopilotProvider });
    expect(Object.isFrozen(defaults.result.current)).toBe(true);
    expect(Object.isFrozen(provider.result.current)).toBe(true);
  });

  it("keeps authenticated requests and unmount revocation on the paired listener after editing the URL", async () => {
    const hook = await connect();
    act(() => hook.result.current.setEditableBridgeUrl(replacementUrl));
    queueTurn(eventStream());
    await act(async () => { await hook.result.current.sendTurn("Draft a query"); });
    hook.unmount();

    const authenticated = fetchMock.mock.calls.slice(1);
    expect(authenticated).toHaveLength(4);
    for (const [url, init] of authenticated) {
      expect(new URL(String(url)).origin).toBe(DEFAULT_BRIDGE_URL);
      expect(init.headers.Authorization).toBe("Bearer token-original");
    }
    expect(requestsTo("/v1/auth/session")[0]?.[1]).toMatchObject({ method: "DELETE", keepalive: true });
  });

  it("scopes session and turn tool recommendations without changing the Copy-for-Agent envelope", async () => {
    const hook = await connect();
    queueTurn(eventStream());
    await act(async () => { await hook.result.current.sendTurn("Draft a query"); });

    for (const path of ["/v1/sessions", "/turns"]) {
      expect(requestsTo(path)).toHaveLength(1);
      expect(JSON.parse(requestsTo(path)[0][1].body).context.recommendedMcpTools).toEqual([
        "describe_table", "explain_query",
      ]);
    }
    expect(worksheetContext.envelope.recommendedMcpTools).toContain("run_readonly_query");
  });

  it.each([401, "network error"])("keeps the unsent draft after session startup fails with %s", async (failure) => {
    const hook = await connect();
    const draftPrompt = "  Draft a query\nfor orders  ";
    act(() => hook.result.current.setDraftPrompt(draftPrompt));
    if (failure === 401) {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    } else {
      fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    }

    await act(async () => { await hook.result.current.sendTurn(); });

    expect(requestsTo("/v1/sessions")).toHaveLength(1);
    expect(requestsTo("/turns")).toHaveLength(0);
    expect(hook.result.current).toMatchObject({
      draftPrompt,
      connectionStatus: failure === 401 ? "disconnected" : "connected",
      connectionErrorCode: failure === 401 ? "session_expired" : null,
      turnStatus: failure === 401 ? "idle" : "error",
      turnErrorCode: failure === 401 ? null : "network_error",
    });
  });

  it("does not start a turn or consume its draft during sign-out", async () => {
    const hook = await connect();
    const draftPrompt = "Draft a query";
    act(() => hook.result.current.setDraftPrompt(draftPrompt));
    await act(async () => {
      hook.result.current.beginSignOut();
      await hook.result.current.sendTurn();
    });

    expect(requestsTo("/v1/sessions")).toHaveLength(0);
    expect(requestsTo("/turns")).toHaveLength(0);
    expect(hook.result.current).toMatchObject({ isSigningOut: true, draftPrompt, messages: [], turnStatus: "idle" });

    act(() => hook.result.current.endSignOut());
    expect(hook.result.current.isSigningOut).toBe(false);
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn(); });
    expect(requestsTo("/v1/sessions")).toHaveLength(1);
    expect(requestsTo("/turns")).toHaveLength(1);
    expect(hook.result.current.draftPrompt).toBe("");
  });

  it.each([
    ["session creation", false],
    ["event stream open", false],
    ["session creation", true],
  ] as const)("cancels pending %s on sign-out (revocation settles first: %s)", async (phase, revocationSettlesFirst) => {
    const hook = await connect();
    const draftPrompt = "  Draft a query for orders  ";
    const startupResponse = Promise.withResolvers<Response>();
    const revokeResponse = Promise.withResolvers<Response>();
    const stream = eventStream();
    if (phase === "event stream open") fetchMock.mockResolvedValueOnce(Response.json({ sessionId }));
    fetchMock.mockReturnValueOnce(startupResponse.promise).mockReturnValueOnce(revokeResponse.promise);
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/events?afterSeq=0")) return stream.response;
      if (url.endsWith("/turns")) return Response.json({ turnId: "turn_1" }, { status: 202 });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected bridge route ${url}`);
    });
    act(() => hook.result.current.setDraftPrompt(draftPrompt));
    let startup!: Promise<void>;
    await act(async () => { startup = hook.result.current.sendTurn(); });
    expect(fetchMock.mock.lastCall?.[0]).toMatch(phase === "session creation" ? /\/sessions$/ : /\/events\?afterSeq=0$/);

    let disconnect!: Promise<void>;
    act(() => {
      hook.result.current.beginSignOut();
      disconnect = hook.result.current.disconnect();
    });
    const failSignOut = async () => {
      revokeResponse.resolve(new Response(null, { status: 503 }));
      await disconnect;
      hook.result.current.endSignOut();
    };
    if (revocationSettlesFirst) await act(failSignOut);
    await act(async () => {
      startupResponse.resolve(phase === "session creation" ? Response.json({ sessionId }) : stream.response);
      await startup;
    });

    expect(requestsTo("/turns")).toHaveLength(0);
    expect(requestsTo("/events?afterSeq=0")).toHaveLength(phase === "session creation" ? 0 : 1);
    if (phase === "session creation") {
      expect(requestsTo(`/v1/sessions/${sessionId}`)[0]?.[1]).toMatchObject({ method: "DELETE" });
    }
    expect(hook.result.current).toMatchObject({ isDisconnecting: !revocationSettlesFirst, turnStatus: "idle" });
    expect(hook.result.current.messages.at(-1)).toMatchObject({ role: "assistant", status: "canceled" });

    if (!revocationSettlesFirst) await act(failSignOut);
    expect(hook.result.current).toMatchObject({ connectionStatus: "connected", isSigningOut: false, draftPrompt });
  });

  it("settles a submitted turn whose 503 lands while a sign-out revocation is pending", async () => {
    const hook = await connect();
    const stream = eventStream();
    const post = Promise.withResolvers<Response>();
    const revoke = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId }))
      .mockResolvedValueOnce(stream.response)
      .mockReturnValueOnce(post.promise)
      .mockReturnValueOnce(revoke.promise);
    let startup!: Promise<void>;
    await act(async () => { startup = hook.result.current.sendTurn("Draft a query"); });
    expect(requestsTo("/turns")).toHaveLength(1);

    let disconnect!: Promise<void>;
    act(() => {
      hook.result.current.beginSignOut();
      disconnect = hook.result.current.disconnect();
    });
    expect(hook.result.current).toMatchObject({ isSigningOut: true, isDisconnecting: true });

    await act(async () => {
      post.resolve(new Response(null, { status: 503 }));
      await startup;
    });
    // The submitted turn settled instead of stranding the composer on "starting".
    expect(hook.result.current).toMatchObject({ turnStatus: "error", isSubmittingTurn: false });
    expect(hook.result.current.turnErrorCode).not.toBeNull();
    expect(hook.result.current.messages.at(-1)).toMatchObject({ role: "assistant", status: "failed" });

    await act(async () => {
      revoke.resolve(new Response(null, { status: 503 }));
      await disconnect;
      hook.result.current.endSignOut();
    });
    expect(hook.result.current).toMatchObject({
      isSigningOut: false, isDisconnecting: false, connectionStatus: "connected", turnStatus: "error",
    });
    expect(hook.result.current.disconnectErrorCode).not.toBeNull();
  });

  it("still runs the queued Stop retry when acceptance lands during sign-out", async () => {
    const hook = await connect();
    const stream = eventStream();
    const post = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId }))
      .mockResolvedValueOnce(stream.response)
      .mockReturnValueOnce(post.promise)
      .mockResolvedValueOnce(Response.json({ canceled: true }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({ canceled: true }, { status: 202 }));
    let startup!: Promise<void>;
    await act(async () => { startup = hook.result.current.sendTurn("Stop this prompt"); });
    await act(async () => { await hook.result.current.cancelTurn(); });
    expect(requestsTo("/cancel")).toHaveLength(1);

    act(() => { hook.result.current.beginSignOut(); });
    await act(async () => {
      post.resolve(Response.json({ turnId: "turn_1" }, { status: 202 }));
      await startup;
    });
    expect(hook.result.current.isSigningOut).toBe(true);
    expect(requestsTo("/cancel")).toHaveLength(2);
    expect(hook.result.current.turnStatus).toBe("canceling");
  });

  it("reclaims a late session and blocks new turns while Disconnect is revoking", async () => {
    const hook = await connect();
    const draftPrompt = "  Draft a query for orders  ";
    const creation = Promise.withResolvers<Response>();
    const revoke = Promise.withResolvers<Response>();
    const stream = eventStream();
    fetchMock.mockReturnValueOnce(creation.promise)
      .mockReturnValueOnce(revoke.promise)
      .mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        if (url.endsWith("/events?afterSeq=0")) return stream.response;
        if (url.endsWith("/turns")) return Response.json({ turnId: "turn_1" }, { status: 202 });
        throw new Error(`Unexpected bridge route ${url}`);
      });
    act(() => hook.result.current.setDraftPrompt(draftPrompt));
    let startup!: Promise<void>;
    await act(async () => { startup = hook.result.current.sendTurn(); });
    expect(fetchMock.mock.lastCall?.[0]).toMatch(/\/sessions$/);

    let disconnect!: Promise<void>;
    act(() => {
      disconnect = hook.result.current.disconnect();
      void hook.result.current.sendTurn("Second prompt");
    });
    expect(hook.result.current.isDisconnecting).toBe(true);
    expect(requestsTo("/v1/sessions")).toHaveLength(1);

    await act(async () => {
      creation.resolve(Response.json({ sessionId: "late-session" }));
      await startup;
    });
    expect(requestsTo("/events?afterSeq=0")).toHaveLength(0);
    expect(requestsTo("/turns")).toHaveLength(0);
    expect(requestsTo("/v1/sessions/late-session")[0]?.[1]).toMatchObject({ method: "DELETE" });
    expect(hook.result.current).toMatchObject({ turnStatus: "idle", draftPrompt });

    await act(async () => {
      revoke.resolve(new Response(null, { status: 503 }));
      await disconnect;
    });
    expect(hook.result.current).toMatchObject({
      connectionStatus: "connected", isDisconnecting: false, draftPrompt,
    });
    expect(hook.result.current.disconnectErrorCode).not.toBeNull();
  });

  it("blocks approval decisions during sign-out while still allowing Stop", async () => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Draft a query"); });
    await act(async () => { stream.emit(1, "approval.requested", { approvalId: "approval-sign-out" }); });
    const { pendingApprovals } = hook.result.current;
    expect(pendingApprovals).toHaveLength(1);

    await act(async () => {
      hook.result.current.beginSignOut();
      await hook.result.current.resolveApproval("approval-sign-out", "approve");
      await hook.result.current.resolveApproval("approval-sign-out", "decline");
    });
    expect(requestsTo("/approvals/approval-sign-out")).toHaveLength(0);
    expect(hook.result.current.pendingApprovals).toBe(pendingApprovals);

    act(() => hook.result.current.endSignOut());
    fetchMock.mockResolvedValueOnce(Response.json({ approvalId: "approval-sign-out", decision: "approve" }));
    await act(async () => { await hook.result.current.resolveApproval("approval-sign-out", "approve"); });
    expect(requestsTo("/approvals/approval-sign-out")[0]?.[1]).toMatchObject({ method: "POST" });
    expect(hook.result.current.pendingApprovals).toHaveLength(0);

    act(() => hook.result.current.beginSignOut());
    fetchMock.mockResolvedValueOnce(Response.json({ canceled: true }));
    await act(async () => { await hook.result.current.cancelTurn(); });
    expect(requestsTo("/cancel")[0]?.[1]).toMatchObject({ method: "POST" });
    await act(async () => { stream.emit(2, "turn.completed", { stopReason: "cancelled" }); });
    expect(hook.result.current.turnStatus).toBe("idle");
  });

  it("keeps the connection during revocation and allows retry after failure", async () => {
    const hook = await connect();
    const response = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(response.promise);
    let disconnect!: Promise<void>;
    act(() => {
      disconnect = hook.result.current.disconnect();
      void hook.result.current.disconnect();
    });
    expect(requestsTo("/v1/auth/session")).toHaveLength(1);
    expect(hook.result.current).toMatchObject({ connectionStatus: "connected", isDisconnecting: true });

    await act(async () => {
      response.resolve(Response.json({ code: "internal_error" }, { status: 500 }));
      await disconnect;
    });
    expect(hook.result.current).toMatchObject({
      connectionStatus: "connected", isDisconnecting: false, disconnectErrorCode: "internal_error",
    });
    await act(async () => { await hook.result.current.disconnect(); });
    expect(requestsTo("/v1/auth/session")).toHaveLength(2);
    expect(hook.result.current).toMatchObject({
      connectionStatus: "disconnected", isDisconnecting: false, disconnectErrorCode: null,
    });
  });

  it("clears the connection when the bridge returns 401 on revocation", async () => {
    const hook = await connect();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await act(async () => { await hook.result.current.disconnect(); });
    expect(hook.result.current).toMatchObject({ connectionStatus: "disconnected", disconnectErrorCode: null });
  });

  it("keeps the connection and bearer token when revocation returns 500 with an unauthorized code", async () => {
    const hook = await connect();
    fetchMock.mockResolvedValueOnce(Response.json({ error: { code: "unauthorized" } }, { status: 500 }));
    await act(async () => { await hook.result.current.disconnect(); });
    expect(hook.result.current).toMatchObject({
      connectionStatus: "connected", isDisconnecting: false, disconnectErrorCode: "unauthorized",
    });

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await act(async () => { await hook.result.current.disconnect(); });
    const revocations = requestsTo("/v1/auth/session");
    expect(revocations).toHaveLength(2);
    expect(revocations[1]?.[1].headers.Authorization).toBe("Bearer token-original");
    expect(hook.result.current).toMatchObject({ connectionStatus: "disconnected", disconnectErrorCode: null });
  });

  it.each(["reset", "action", "adapter", "workspace", "disconnect", "unmount"] as const)(
    "reclaims session creation superseded by %s and never posts the old prompt",
    async (change) => {
      const hook = await connect();
      const created = Promise.withResolvers<Response>();
      fetchMock.mockReturnValueOnce(created.promise);
      let send!: Promise<void>;
      act(() => {
        send = hook.result.current.sendTurn("Old prompt");
        void hook.result.current.sendTurn("Duplicate click");
      });
      expect(requestsTo("/v1/sessions")).toHaveLength(1);
      expect(requestsTo("/v1/sessions")[0]?.[1].signal).toBeInstanceOf(AbortSignal);

      await act(async () => {
        switch (change) {
          case "reset": await hook.result.current.resetSession(); break;
          case "action": hook.result.current.openWithContext({ ...worksheetContext, action: "investigation_draft" }); break;
          case "adapter": hook.result.current.setSelectedAdapter("acp"); break;
          case "workspace": hook.result.current.setSelectedWorkspaceId("another-workspace"); break;
          case "disconnect": await hook.result.current.disconnect(); break;
          case "unmount": hook.unmount(); break;
        }
        created.resolve(Response.json({ sessionId: "sess_old" }));
        await send;
      });
      expect(fetchMock).toHaveBeenCalledWith(`${DEFAULT_BRIDGE_URL}/v1/sessions/sess_old`, expect.objectContaining({
        method: "DELETE", headers: expect.objectContaining({ Authorization: "Bearer token-original" }),
      }));
      expect(requestsTo("/turns")).toHaveLength(0);
    },
  );

  it("keeps the session for reordered topology context and clears it on a new resource", async () => {
    const hook = await connect();
    const action = "topology_qa";
    const envelope = buildTopologyContext({ rootResourceId: 30, depth: 1 });
    act(() => hook.result.current.openWithContext({ action, envelope }));
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Explain resource A"); });
    await act(async () => {
      stream.emit(1, "message.delta", { delta: "Resource A reply" });
      stream.emit(2, "approval.requested", { approvalId: "approval-a", kind: "permission" });
    });
    expect(hook.result.current.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ content: "Resource A reply" }),
    ]));
    expect(hook.result.current.pendingApprovals).toHaveLength(1);
    const sessionPath = `/v1/sessions/${sessionId}`;

    const subject = Object.fromEntries(Object.entries(envelope.subject).reverse());
    act(() => hook.result.current.openWithContext({ action, envelope: { ...envelope, subject } }));
    expect(requestsTo(sessionPath)).toHaveLength(0);
    expect(hook.result.current.pendingApprovals).toHaveLength(1);

    await act(async () => {
      stream.emit(3, "message.delta", { delta: "Late resource A reply" });
      stream.emit(4, "approval.requested", { approvalId: "late-approval-a", kind: "permission" });
      hook.result.current.openWithContext({ action, envelope: buildTopologyContext({ rootResourceId: 31, depth: 1 }) });
    });
    expect(requestsTo(sessionPath)).toEqual([[`${DEFAULT_BRIDGE_URL}${sessionPath}`, expect.objectContaining({ method: "DELETE" })]]);
    expect(hook.result.current.contextEnvelope?.subject.rootResourceId).toBe(31);
    expect(hook.result.current.messages).toEqual([]);
    expect(hook.result.current.pendingApprovals).toEqual([]);
    expect(hook.result.current.turnStatus).toBe("idle");
  });

  it("revokes a late pairing token without installing it over a replacement pair", async () => {
    const hook = renderHook(useByoaCopilot, { wrapper: ByoaCopilotProvider });
    const pending = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(pairingResponse("token-replacement"));
    await act(async () => {
      const oldPair = hook.result.current.pair(DEFAULT_BRIDGE_URL, "old-code");
      await hook.result.current.pair(replacementUrl, "new-code");
      pending.resolve(pairingResponse("token-stale"));
      expect(await oldPair).toEqual({ ok: false });
    });
    expect(requestsTo("/v1/pair")[0]?.[1].signal.aborted).toBe(false);
    expect(hook.result.current.pairedBridgeUrl).toBe(replacementUrl);
    expect(hook.result.current.connectionStatus).toBe("connected");
    expect(fetchMock).toHaveBeenCalledWith(`${DEFAULT_BRIDGE_URL}/v1/auth/session`, expect.objectContaining({
      method: "DELETE", headers: expect.objectContaining({ Authorization: "Bearer token-stale" }),
    }));
  });

  it.each(["cancel", "unmount"] as const)("revokes a late pairing token after %s", async (action) => {
    const hook = renderHook(useByoaCopilot, { wrapper: ByoaCopilotProvider });
    const pending = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    let pairing!: ReturnType<typeof hook.result.current.pair>;
    act(() => { pairing = hook.result.current.pair(DEFAULT_BRIDGE_URL, "code"); });
    expect(hook.result.current.connectionStatus).toBe("pairing");

    if (action === "unmount") {
      hook.unmount();
    } else {
      act(() => hook.result.current.cancelPairing());
      expect(hook.result.current.connectionStatus).toBe("disconnected");
      expect(hook.result.current.connectionErrorCode).toBeNull();
    }
    expect(requestsTo("/v1/pair")[0]?.[1].signal.aborted).toBe(false);
    expect(requestsTo("/v1/auth/session")).toHaveLength(0);

    await act(async () => {
      pending.resolve(pairingResponse("tok_late"));
      expect(await pairing).toEqual({ ok: false });
    });
    expect(requestsTo("/v1/auth/session")).toEqual([[`${DEFAULT_BRIDGE_URL}/v1/auth/session`, expect.objectContaining({
      method: "DELETE", headers: expect.objectContaining({ Authorization: "Bearer tok_late" }),
    })]]);
    if (action === "cancel") expect(hook.result.current.connectionStatus).toBe("disconnected");
  });

  it("ignores a failed stale pairing attempt after a replacement connects", async () => {
    const hook = renderHook(useByoaCopilot, { wrapper: ByoaCopilotProvider });
    const pending = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(pairingResponse("token-replacement"));
    await act(async () => {
      const oldPair = hook.result.current.pair(DEFAULT_BRIDGE_URL, "old-code");
      await hook.result.current.pair(replacementUrl, "new-code");
      pending.reject(new TypeError("Failed to fetch"));
      expect(await oldPair).toEqual({ ok: false });
    });
    expect(hook.result.current.connectionStatus).toBe("connected");
    expect(hook.result.current.connectionErrorCode).toBeNull();
  });

  it.each([200, 401])("ignores status %i from an aborted stream after re-pairing", async (status) => {
    const hook = await connect();
    const pendingStream = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId })).mockReturnValueOnce(pendingStream.promise);
    let startup!: Promise<void>;
    await act(async () => { startup = hook.result.current.sendTurn("Old prompt"); });
    expect(requestsTo(`/sessions/${sessionId}/events?afterSeq=0`)).toHaveLength(1);
    await act(async () => { await hook.result.current.disconnect(); });
    fetchMock.mockResolvedValueOnce(pairingResponse("token-replacement"));
    await act(async () => {
      await hook.result.current.pair(replacementUrl, "new-code");
      pendingStream.resolve(status === 401 ? Response.json({ code: "unauthorized" }, { status }) : eventStream().response);
      await startup;
    });
    expect(hook.result.current.connectionStatus).toBe("connected");
    expect(hook.result.current.pairedBridgeUrl).toBe(replacementUrl);
    expect(hook.result.current.turnStatus).toBe("idle");
    expect(requestsTo("/turns")).toHaveLength(0);
  });

  it("resumes a turn after EOF from the last sequence and clears it on completion", async () => {
    const hook = await connect();
    const first = eventStream();
    const resumed = eventStream();
    queueTurn(first);
    fetchMock.mockResolvedValueOnce(resumed.response);
    await act(async () => { await hook.result.current.sendTurn("Draft a query"); });
    vi.useFakeTimers();
    await act(async () => { first.emit(2, "message.delta", { delta: "First " }); first.close(); });
    expect(hook.result.current.streamReconnecting).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    expect(requestsTo(`/sessions/${sessionId}/events?afterSeq=2`)).toHaveLength(1);
    await act(async () => {
      resumed.emit(2, "message.delta", { delta: "duplicate" });
      resumed.emit(3, "message.delta", { delta: "second" });
      resumed.emit(4, "turn.completed");
      resumed.close();
    });
    expect(hook.result.current.messages.at(-1)).toMatchObject({ status: "completed", content: "First second" });
    expect(hook.result.current.turnStatus).toBe("idle");
    expect(hook.result.current.streamReconnecting).toBe(false);
    expect(requestsTo("/turns")).toHaveLength(1);
  });

  it("fails an interrupted turn after three unsuccessful replays", async () => {
    const hook = await connect();
    const first = eventStream();
    queueTurn(first);
    await act(async () => { await hook.result.current.sendTurn("Draft a query"); });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const replay = eventStream();
      replay.close();
      fetchMock.mockResolvedValueOnce(replay.response);
    }
    vi.useFakeTimers();
    await act(async () => { first.close(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(requestsTo(`/sessions/${sessionId}/events?afterSeq=0`)).toHaveLength(4);
    expect(hook.result.current.turnStatus).toBe("error");
    expect(hook.result.current.messages.at(-1)).toMatchObject({ status: "failed", errorCode: "stream_disconnected" });
    expect(hook.result.current.streamReconnecting).toBe(false);
  });

  it.each([
    { type: "turn.completed", payload: { stopReason: "end_turn" }, status: "completed" },
    { type: "turn.completed", payload: { stopReason: "interrupted" }, status: "canceled" },
    { type: "turn.failed", payload: { code: "process_exited" }, status: "failed" },
  ] as const)("keeps Send locked until cancel settles after a $status event", async ({ type, payload, status }) => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("First prompt"); });

    const cancelResponse = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(cancelResponse.promise);
    let cancel!: Promise<void>;
    act(() => { cancel = hook.result.current.cancelTurn(); });
    await act(async () => { stream.emit(1, type, payload); });
    expect(hook.result.current.messages.at(-1)).toMatchObject({ status });
    expect(hook.result.current.isCanceling).toBe(true);
    await act(async () => { await hook.result.current.sendTurn("Too early"); });
    expect(requestsTo("/turns")).toHaveLength(1);

    await act(async () => {
      cancelResponse.resolve(Response.json({ canceled: false }));
      await cancel;
    });
    expect(hook.result.current.isCanceling).toBe(false);
    expect(hook.result.current.messages.at(-1)).toMatchObject({ status });
    fetchMock.mockResolvedValueOnce(eventStream().response).mockResolvedValueOnce(Response.json({ turnId: "turn_2" }, { status: 202 }));
    await act(async () => { await hook.result.current.sendTurn("Next prompt"); });
    expect(requestsTo("/v1/sessions")).toHaveLength(1);
    expect(requestsTo("/turns")).toHaveLength(2);
  });

  it.each(["headers", "503 body"])("aborts three replay connections stalled at the %s and fails the turn", async (phase) => {
    const hook = await connect();
    const first = eventStream();
    queueTurn(first);
    await act(async () => { await hook.result.current.sendTurn("Draft a query"); });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      fetchMock.mockImplementationOnce((_url: string, { signal }: { signal: AbortSignal }) => {
        if (phase === "503 body") {
          // Fetch exposes the 503 headers immediately and errors its body on abort.
          return Promise.resolve(new Response(new ReadableStream<Uint8Array>({
            start(controller) {
              signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
            },
          }), { status: 503 }));
        }
        return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
      });
    }
    vi.useFakeTimers();
    await act(async () => { first.close(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(17_499); });
    expect(hook.result.current.streamReconnecting).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    const replays = requestsTo("/events?afterSeq=0").slice(1);
    expect(replays).toHaveLength(3);
    expect(replays.every(([, init]) => init.signal.aborted)).toBe(true);
    expect(hook.result.current.turnStatus).toBe("error");
    expect(hook.result.current.turnErrorCode).toBe("stream_disconnected");
    expect(hook.result.current.streamReconnecting).toBe(false);
  });

  it("stops replay when the bridge no longer retains the requested events", async () => {
    const hook = await connect();
    const first = eventStream();
    queueTurn(first);
    await act(async () => { await hook.result.current.sendTurn("Draft a query"); });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 410 }));
    vi.useFakeTimers();
    await act(async () => { first.close(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    expect(hook.result.current.turnStatus).toBe("error");
    expect(hook.result.current.turnErrorCode).toBe("replay_gap");
    expect(hook.result.current.streamReconnecting).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(requestsTo("/events?afterSeq=0")).toHaveLength(2);
  });

  it.each(["create", "open"])("stops before submission during session %s and reclaims the session", async (phase) => {
    const hook = await connect();
    const pending = Promise.withResolvers<Response>();
    const createBody = Promise.withResolvers<void>();
    if (phase === "open") fetchMock.mockResolvedValueOnce(Response.json({ sessionId }));
    fetchMock.mockReturnValueOnce(pending.promise);
    let startup!: Promise<void>;
    await act(async () => {
      startup = hook.result.current.sendTurn("Stop this prompt");
      if (phase === "create") {
        const signal = requestsTo("/v1/sessions")[0]?.[1].signal as AbortSignal;
        pending.resolve(new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
            return createBody.promise.then(() => {
              if (signal.aborted) return;
              controller.enqueue(new TextEncoder().encode(JSON.stringify({ sessionId })));
              controller.close();
            });
          },
        }), { status: 201 }));
      }
    });
    const signal = fetchMock.mock.calls.at(-1)?.[1]?.signal as AbortSignal;
    await act(async () => { await hook.result.current.cancelTurn(); });
    // Stop must not abort a create that may still return a session to reclaim.
    expect(signal.aborted).toBe(phase === "open");
    expect(hook.result.current.turnStatus).toBe("idle");
    expect(hook.result.current.isSubmittingTurn).toBe(false);
    expect(hook.result.current.messages.at(-1)).toMatchObject({ status: "canceled" });
    await act(async () => {
      if (phase === "create") createBody.resolve();
      else pending.resolve(eventStream().response);
      await startup;
    });
    expect(requestsTo("/turns")).toHaveLength(0);
    expect(requestsTo("/cancel")).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledWith(`${DEFAULT_BRIDGE_URL}/v1/sessions/${sessionId}`, expect.objectContaining({ method: "DELETE" }));
  });

  it("starts a replacement prompt before the stopped session creation settles", async () => {
    const hook = await connect();
    const oldResponse = Promise.withResolvers<Response>();
    const nextResponse = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(oldResponse.promise).mockReturnValueOnce(nextResponse.promise);
    let oldSend!: Promise<void>;
    let nextSend!: Promise<void>;
    act(() => { oldSend = hook.result.current.sendTurn("Stop this prompt"); });
    await act(async () => { await hook.result.current.cancelTurn(); });
    act(() => { nextSend = hook.result.current.sendTurn("Next prompt"); });
    expect(requestsTo("/v1/sessions")).toHaveLength(2);

    await act(async () => {
      oldResponse.resolve(Response.json({ sessionId: "sess_old" }, { status: 201 }));
      await oldSend;
    });
    expect(requestsTo("/v1/sessions/sess_old")[0]?.[1]).toMatchObject({ method: "DELETE" });
    expect(hook.result.current.turnStatus).toBe("starting");
    expect(requestsTo("/turns")).toHaveLength(0);

    fetchMock.mockResolvedValueOnce(eventStream().response).mockResolvedValueOnce(Response.json({ turnId: "turn_1" }, { status: 202 }));
    await act(async () => {
      nextResponse.resolve(Response.json({ sessionId }, { status: 201 }));
      await nextSend;
    });
    expect(requestsTo("/turns")[0]?.[1]).toMatchObject({ body: expect.stringContaining("Next prompt") });
  });

  it.each([false, true])("bounds acknowledged cancellation while SSE stays open (terminal event: %s)", async (terminalEvent) => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("First prompt"); });
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(Response.json({ canceled: true }));
    await act(async () => { await hook.result.current.cancelTurn(); });
    expect(hook.result.current).toMatchObject({ turnStatus: "canceling", isCanceling: true });
    expect(stream.response.body?.locked).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(CANCEL_TERMINAL_TIMEOUT_MS - 1); });
    expect(requestsTo(`/sessions/${sessionId}`)).toHaveLength(0);
    if (terminalEvent) {
      await act(async () => { stream.emit(1, "turn.completed", { stopReason: "cancelled" }); });
      expect(hook.result.current.turnStatus).toBe("idle");
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(hook.result.current).toMatchObject({
      turnStatus: "idle", isCanceling: false, turnErrorCode: terminalEvent ? null : "turn_canceled",
    });
    if (terminalEvent) {
      expect(requestsTo(`/sessions/${sessionId}`)).toHaveLength(0);
    } else {
      expect(requestsTo(`/sessions/${sessionId}`)[0]?.[1]).toMatchObject({ method: "DELETE" });
      queueTurn(eventStream());
      await act(async () => { await hook.result.current.sendTurn("Next prompt"); });
      expect(requestsTo("/turns")).toHaveLength(2);
    }
  });

  it.each(["timeout", "network error"])("retires the session after an uncertain cancel from a %s", async (failure) => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("First prompt"); });
    const response = Promise.withResolvers<Response>();
    fetchMock.mockImplementationOnce((_url: string, { signal }: { signal: AbortSignal }) => {
      signal.addEventListener("abort", () => response.reject(signal.reason), { once: true });
      return response.promise;
    });
    vi.useFakeTimers();
    let cancel!: Promise<void>;
    act(() => { cancel = hook.result.current.cancelTurn(); });
    expect(hook.result.current.isCanceling).toBe(true);
    if (failure === "network error") {
      await act(async () => { stream.emit(1, "turn.completed", { stopReason: "end_turn" }); });
      expect(hook.result.current.isCanceling).toBe(true);
    }
    await act(async () => {
      if (failure === "timeout") await vi.advanceTimersByTimeAsync(8_000);
      else response.reject(new TypeError("Network unavailable"));
      await cancel;
    });
    expect(hook.result.current.isCanceling).toBe(false);
    expect(hook.result.current.turnStatus).toBe("error");
    expect(hook.result.current.messages.at(-1)?.status).toBe(failure === "timeout" ? "failed" : "completed");
    expect(stream.response.body?.locked).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(`${DEFAULT_BRIDGE_URL}/v1/sessions/${sessionId}`, expect.objectContaining({ method: "DELETE" }));
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId: "sess_next" }))
      .mockResolvedValueOnce(eventStream().response)
      .mockResolvedValueOnce(Response.json({ turnId: "turn_2" }, { status: 202 }));
    await act(async () => { await hook.result.current.sendTurn("Next prompt"); });
    expect(requestsTo("/v1/sessions")).toHaveLength(2);
    expect(requestsTo(`/v1/sessions/${sessionId}/turns`)).toHaveLength(1);
    expect(requestsTo("/v1/sessions/sess_next/turns")).toHaveLength(1);
  });

  it.each([202, 204, 409])("follows up a pre-acceptance cancel response of %s once the turn starts", async (status) => {
    const hook = await connect();
    const stream = eventStream();
    const post = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId }))
      .mockResolvedValueOnce(stream.response)
      .mockReturnValueOnce(post.promise)
      .mockResolvedValueOnce(status === 202 ? Response.json({ canceled: false }, { status }) : new Response(null, { status }))
      .mockResolvedValueOnce(Response.json({ canceled: true }, { status: 202 }));
    let startup!: Promise<void>;
    await act(async () => { startup = hook.result.current.sendTurn("Stop this prompt"); });
    await act(async () => { await hook.result.current.cancelTurn(); });
    expect(requestsTo("/cancel")).toHaveLength(1);
    expect(hook.result.current.turnStatus).toBe("canceling");

    await act(async () => { stream.emit(1, "turn.started"); });
    expect(requestsTo("/cancel")).toHaveLength(2);
    await act(async () => {
      post.resolve(Response.json({ turnId: "turn_1" }, { status: 202 }));
      await startup;
      stream.emit(2, "turn.completed", { stopReason: "cancelled" });
    });
    expect(requestsTo("/cancel")).toHaveLength(2);
    expect(hook.result.current).toMatchObject({ turnStatus: "idle", isCanceling: false });
    expect(hook.result.current.messages.at(-1)).toMatchObject({ status: "canceled" });
  });

  it.each(["retry succeeds", "retry fails"])(
    "follows up a post-acceptance cancel after the pre-acceptance request fails (%s)",
    async (outcome) => {
      const hook = await connect();
      const stream = eventStream();
      const post = Promise.withResolvers<Response>();
      const firstCancel = Promise.withResolvers<Response>();
      const secondCancel = Promise.withResolvers<Response>();
      fetchMock.mockResolvedValueOnce(Response.json({ sessionId }))
        .mockResolvedValueOnce(stream.response)
        .mockReturnValueOnce(post.promise)
        .mockReturnValueOnce(firstCancel.promise)
        .mockReturnValueOnce(secondCancel.promise);
      let startup!: Promise<void>;
      await act(async () => { startup = hook.result.current.sendTurn("Stop this prompt"); });
      await act(async () => { void hook.result.current.cancelTurn(); });
      expect(requestsTo("/cancel")).toHaveLength(1);
      await act(async () => { stream.emit(1, "turn.started"); });

      await act(async () => { firstCancel.reject(new TypeError("Network unavailable")); });

      expect(requestsTo("/cancel")).toHaveLength(2);
      expect(requestsTo(`/sessions/${sessionId}`)).toHaveLength(0);
      expect(hook.result.current.turnStatus).toBe("canceling");

      await act(async () => {
        post.resolve(Response.json({ turnId: "turn_1" }, { status: 202 }));
        await startup;
      });
      if (outcome === "retry succeeds") {
        await act(async () => { secondCancel.resolve(Response.json({ canceled: true }, { status: 202 })); });
        await act(async () => { stream.emit(2, "turn.completed", { stopReason: "cancelled" }); });
        expect(hook.result.current).toMatchObject({ turnStatus: "idle", isCanceling: false });
        expect(hook.result.current.messages.at(-1)).toMatchObject({ status: "canceled" });
        expect(requestsTo(`/sessions/${sessionId}`)).toHaveLength(0);
      } else {
        await act(async () => { secondCancel.reject(new TypeError("Network unavailable")); });
        expect(hook.result.current.turnStatus).toBe("error");
        expect(fetchMock).toHaveBeenCalledWith(`${DEFAULT_BRIDGE_URL}/v1/sessions/${sessionId}`,
          expect.objectContaining({ method: "DELETE" }));
      }
    },
  );

  it.each(["started before Stop", "started after Stop", "POST headers", "terminal before cancel settles"])(
    "serializes cancellation during submission with %s",
    async (source) => {
      const hook = await connect();
      const stream = eventStream();
      const post = Promise.withResolvers<Response>();
      const cancelResponse = Promise.withResolvers<Response>();
      fetchMock.mockResolvedValueOnce(Response.json({ sessionId }))
        .mockResolvedValueOnce(stream.response)
        .mockReturnValueOnce(post.promise)
        .mockReturnValueOnce(cancelResponse.promise)
        .mockResolvedValueOnce(Response.json({ canceled: true }, { status: 202 }));
      let startup!: Promise<void>;
      await act(async () => { startup = hook.result.current.sendTurn("Stop this prompt"); });
      expect(requestsTo("/turns")).toHaveLength(1);
      if (source === "started before Stop") await act(async () => { stream.emit(1, "turn.started"); });
      act(() => { void hook.result.current.cancelTurn(); });
      expect(hook.result.current.isCanceling).toBe(true);
      expect(hook.result.current.messages.at(-1)?.status).toBe("streaming");
      expect(requestsTo("/turns")[0]?.[1].signal.aborted).toBe(false);
      expect(requestsTo("/cancel")).toHaveLength(1);
      if (source === "started after Stop") {
        await act(async () => { stream.emit(1, "turn.started"); });
        expect(requestsTo("/cancel")).toHaveLength(1);
      }
      const body = new TransformStream<Uint8Array>();
      await act(async () => { post.resolve(new Response(body.readable, { status: 202 })); });
      expect(requestsTo("/cancel")).toHaveLength(1);
      await act(async () => {
        const writer = body.writable.getWriter();
        await writer.write(new TextEncoder().encode('{"turnId":"turn_1"}'));
        await writer.close();
        await startup;
      });
      expect(requestsTo("/cancel")).toHaveLength(1);
      expect(hook.result.current.isCanceling).toBe(true);
      expect(hook.result.current.messages.at(-1)?.status).toBe("streaming");
      const complete = () => stream.emit(2, "turn.completed", { stopReason: "end_turn" });
      const terminalFirst = source === "terminal before cancel settles";
      if (terminalFirst) await act(async () => { complete(); });
      await act(async () => { cancelResponse.resolve(Response.json({ canceled: false })); });
      expect(requestsTo("/cancel")).toHaveLength(source === "started before Stop" || terminalFirst ? 1 : 2);
      if (!terminalFirst) {
        expect(hook.result.current.isCanceling).toBe(true);
        expect(hook.result.current.messages.at(-1)?.status).toBe("streaming");
        await act(async () => { complete(); });
      }
      expect(hook.result.current.messages.at(-1)).toMatchObject({ status: "completed" });
      expect(hook.result.current.isCanceling).toBe(false);
      expect(hook.result.current.turnStatus).toBe("idle");
      expect(requestsTo(`/sessions/${sessionId}`)).toHaveLength(0);
    },
  );

  it("reports a network error from a pending turn POST after Stop and releases Send", async () => {
    const hook = await connect();
    const post = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId }))
      .mockResolvedValueOnce(eventStream().response)
      .mockReturnValueOnce(post.promise)
      .mockResolvedValueOnce(Response.json({ canceled: false }, { status: 202 }));
    let startup!: Promise<void>;
    await act(async () => { startup = hook.result.current.sendTurn("Stop this prompt"); });
    await act(async () => { await hook.result.current.cancelTurn(); });
    expect(hook.result.current.isCanceling).toBe(true);
    expect(requestsTo("/cancel")).toHaveLength(1);
    await act(async () => {
      post.reject(new TypeError("Network unavailable"));
      await startup;
    });
    expect(hook.result.current.messages.at(-1)).toMatchObject({ status: "failed", errorCode: "network_error" });
    expect(hook.result.current.isCanceling).toBe(false);
    expect(hook.result.current.turnStatus).toBe("error");
    queueTurn(eventStream());
    await act(async () => { await hook.result.current.sendTurn("Next prompt"); });
    expect(requestsTo("/turns")).toHaveLength(2);
  });

  it("preserves only string kinds on approval options from the bridge", async () => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Check the worksheet"); });
    await act(async () => {
      stream.emit(1, "approval.requested", {
        approvalId: "approval_1",
        options: [
          { optionId: "malformed", name: "Allow always", kind: ["allow_always"] },
          { optionId: "valid", name: "Allow once", kind: "allow_once" },
        ],
      });
    });
    const options = hook.result.current.pendingApprovals[0]?.options;
    expect(options).toHaveLength(2);
    expect(options?.[0]?.optionId).toBe("malformed");
    expect(options?.[0]?.kind).toBeUndefined();
    expect(options?.[1]?.kind).toBe("allow_once");
  });

  it.each(["HTTP retry", "SSE resolution"])("clears a timed-out approval error on %s while streaming", async (resolution) => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Check the worksheet"); });
    await act(async () => { stream.emit(1, "approval.requested", { approvalId: "approval_1" }); });
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce(async (_url: string, init?: RequestInit) => {
      const signal = init?.signal;
      return new Response(new ReadableStream({
        start(controller) {
          signal?.addEventListener("abort", () => controller.error(signal.reason), { once: true });
        },
      }));
    });

    let approval!: Promise<void>;
    act(() => { approval = hook.result.current.resolveApproval("approval_1", "approve"); });
    expect(hook.result.current.pendingApprovals[0]?.submitting).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(hook.result.current.pendingApprovals[0]).toMatchObject({ approvalId: "approval_1", submitting: false });
    expect(hook.result.current.turnErrorCode).toBe("network_error");
    await approval;

    if (resolution === "HTTP retry") {
      fetchMock.mockResolvedValueOnce(Response.json({ approvalId: "approval_1", decision: "decline" }));
      await act(async () => { await hook.result.current.resolveApproval("approval_1", "decline"); });
      expect(requestsTo("/approvals/approval_1")).toHaveLength(2);
    } else {
      await act(async () => { stream.emit(2, "approval.resolved", { approvalId: "approval_1", decision: "approve" }); });
    }
    expect(hook.result.current).toMatchObject({ pendingApprovals: [], turnStatus: "streaming", turnErrorCode: null });
  });

  it.each(["HTTP", "SSE"])("keeps a failed approval's error when another approval resolves over %s", async (resolution) => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Check the worksheet"); });
    await act(async () => {
      stream.emit(1, "approval.requested", { approvalId: "approval_a" });
      stream.emit(2, "approval.requested", { approvalId: "approval_b" });
    });

    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => { await hook.result.current.resolveApproval("approval_a", "approve"); });
    expect(hook.result.current.turnErrorCode).toBe("network_error");

    if (resolution === "HTTP") {
      fetchMock.mockResolvedValueOnce(Response.json({ approvalId: "approval_b", decision: "approve" }));
      await act(async () => { await hook.result.current.resolveApproval("approval_b", "approve"); });
    } else {
      await act(async () => { stream.emit(3, "approval.resolved", { approvalId: "approval_b", decision: "approve" }); });
    }
    expect(hook.result.current.pendingApprovals.map(({ approvalId }) => approvalId)).toEqual(["approval_a"]);
    expect(hook.result.current.turnErrorCode).toBe("network_error");

    fetchMock.mockResolvedValueOnce(Response.json({ approvalId: "approval_a", decision: "approve" }));
    await act(async () => { await hook.result.current.resolveApproval("approval_a", "approve"); });
    expect(requestsTo("/approvals/approval_a")).toHaveLength(2);
    expect(hook.result.current).toMatchObject({ pendingApprovals: [], turnErrorCode: null });
  });

  it.each([401, 500])("checks HTTP %s for auth expiry even after SSE resolves the approval", async (status) => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Check the worksheet"); });
    await act(async () => { stream.emit(1, "approval.requested", { approvalId: "approval_1" }); });
    vi.useFakeTimers();
    const response = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(response.promise);

    let approval!: Promise<void>;
    act(() => { approval = hook.result.current.resolveApproval("approval_1", "approve"); });
    await act(async () => { stream.emit(2, "approval.resolved", { approvalId: "approval_1", decision: "approve" }); });
    expect(hook.result.current.pendingApprovals).toEqual([]);
    expect(hook.result.current.connectionStatus).toBe("connected");

    const signal: AbortSignal = requestsTo("/approvals/approval_1")[0]?.[1].signal;
    const cancelled = vi.fn();
    await act(async () => {
      response.resolve(status === 401
        ? new Response(new ReadableStream({
            start(controller) {
              signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
            },
            cancel: cancelled,
          }), { status })
        : Response.json({ error: { code: "unauthorized" } }, { status }));
      await vi.advanceTimersByTimeAsync(15_000);
      await approval;
    });
    // A 401 is classified from the status alone, so its body is cancelled instead of holding the deadline.
    expect(signal.aborted).toBe(false);
    expect(cancelled).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(hook.result.current).toMatchObject({
      connectionStatus: status === 401 ? "disconnected" : "connected",
      connectionErrorCode: status === 401 ? "session_expired" : null,
      turnStatus: status === 401 ? "idle" : "streaming",
      turnErrorCode: null,
    });
  });

  it("cancels the turn when the approval response body stalls after approval.resolved", async () => {
    function ApprovalControls() {
      const { pendingApprovals, resolveApproval } = useByoaCopilot();
      const approval = pendingApprovals[0];
      return approval ? <ByoaApprovalCard approval={approval} onResolve={resolveApproval} /> : null;
    }
    const hook = await connect(({ children }) => (
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaCopilotProvider>
          {children}
          <ApprovalControls />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>
    ));
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Check the worksheet"); });
    await act(async () => { stream.emit(1, "approval.requested", { approvalId: "approval_1" }); });
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce(async (_url: string, { signal }: { signal: AbortSignal }) => {
      stream.emit(2, "approval.resolved", { approvalId: "approval_1", decision: "cancel" });
      return new Response(new ReadableStream({
        start(controller) {
          signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
        },
      }));
    }).mockResolvedValueOnce(Response.json({ canceled: true }));

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: en.byoa.approval.cancelTurn })); });
    const cancelPath = `/v1/sessions/${sessionId}/cancel`;
    expect(requestsTo(cancelPath)).toEqual([[`${DEFAULT_BRIDGE_URL}${cancelPath}`, expect.objectContaining({ method: "POST" })]]);
    expect(screen.queryByTestId("byoa-approval-card-approval_1")).not.toBeInTheDocument();
    const approvalSignal = requestsTo(`/sessions/${sessionId}/approvals/approval_1`)[0]?.[1].signal;
    expect(approvalSignal.aborted).toBe(false);

    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(approvalSignal.aborted).toBe(true);
    expect(requestsTo(cancelPath)).toHaveLength(1);
  });

  it("ignores a stalled approval HTTP failure after the canceled turn has settled", async () => {
    function ApprovalControls() {
      const { pendingApprovals, resolveApproval } = useByoaCopilot();
      const approval = pendingApprovals[0];
      return approval ? <ByoaApprovalCard approval={approval} onResolve={resolveApproval} /> : null;
    }
    const hook = await connect(({ children }) => (
      <NextIntlClientProvider locale="en" messages={en}>
        <ByoaCopilotProvider>
          {children}
          <ApprovalControls />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>
    ));
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Check the worksheet"); });
    await act(async () => { stream.emit(1, "approval.requested", { approvalId: "approval_1" }); });
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce(async (_url: string, { signal }: { signal: AbortSignal }) =>
      new Response(new ReadableStream({
        start(controller) {
          signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
        },
      }))).mockResolvedValueOnce(Response.json({ canceled: true }));

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: en.byoa.approval.cancelTurn })); });
    const approvalSignal = requestsTo(`/sessions/${sessionId}/approvals/approval_1`)[0]?.[1].signal;
    expect(approvalSignal.aborted).toBe(false);

    await act(async () => {
      stream.emit(2, "approval.resolved", { approvalId: "approval_1", decision: "cancel" });
      stream.emit(3, "turn.completed", { stopReason: "cancelled" });
    });
    expect(screen.queryByTestId("byoa-approval-card-approval_1")).not.toBeInTheDocument();
    expect(hook.result.current.turnStatus).toBe("idle");

    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(approvalSignal.aborted).toBe(true);
    expect(requestsTo(`/sessions/${sessionId}/cancel`)).toHaveLength(1);
    expect(hook.result.current.turnErrorCode).toBeNull();
  });

  it("keeps approval submission single-flight before React renders the disabled controls", async () => {
    const hook = await connect();
    const stream = eventStream();
    queueTurn(stream);
    await act(async () => { await hook.result.current.sendTurn("Check the worksheet"); });
    await act(async () => { stream.emit(1, "approval.requested", { approvalId: "approval_1" }); });
    const response = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(response.promise);
    let approval!: Promise<void>;
    act(() => {
      approval = hook.result.current.resolveApproval("approval_1", "approve");
      void hook.result.current.resolveApproval("approval_1", "decline");
    });
    expect(requestsTo("/approvals/approval_1")).toHaveLength(1);
    await act(async () => {
      response.resolve(Response.json({ approvalId: "approval_1", decision: "approve" }));
      await approval;
    });
    expect(hook.result.current.pendingApprovals).toEqual([]);
  });
});
