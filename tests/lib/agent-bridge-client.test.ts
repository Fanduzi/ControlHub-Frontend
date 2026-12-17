import { describe, expect, it, vi } from "vitest";

import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  BRIDGE_ACTION_ALLOWED_MCP_TOOLS,
  BRIDGE_PERSISTED_TOKEN_STORAGE_KEY,
  BridgeClientError,
  cancelBridgeTurn,
  checkBridgeHealth,
  clearBridgeMcp,
  clearPersistedBridgeToken,
  closeBridgeSession,
  configureBridgeMcp,
  createBridgeSession,
  disconnectBridge,
  filterBridgeMcpTools,
  getBridgeCapabilities,
  isBridgeAuthError,
  loadPersistedBridgeToken,
  normalizeBridgeErrorCode,
  normalizeLoopbackBridgeUrl,
  pairBridge,
  rescanBridgeCapabilities,
  resolveBridgeApproval,
  resolveRealtimeMcpTargetOrigin,
  savePersistedBridgeToken,
  startBridgeTurn,
  streamBridgeEvents,
  type BridgeCapabilities,
  type BridgeEvent,
} from "@/lib/agent-bridge-client";
import { buildQueryErrorContext } from "@/lib/agent-context";

const VALID_CAPS: BridgeCapabilities = {
  protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
  bridgeVersion: "0.1.0",
  mcpConfigured: true,
  adapters: [{ id: "codex", displayName: "Codex", available: true }],
  workspaces: [{ id: "ws-1", label: "orders-repo" }],
};

describe("lib/agent-bridge-client", () => {
  describe("normalizeLoopbackBridgeUrl (fail-closed loopback invariant)", () => {
    it.each([
      ["http://127.0.0.1:4318", "http://127.0.0.1:4318"],
      ["  https://localhost:4318/v1/extra?a=1#frag  ", "https://localhost:4318"],
      ["HTTP://LOCALHOST:80/foo", "http://localhost"],
      ["http://[::1]:4318/path", "http://[::1]:4318"],
      ["https://127.0.0.1", "https://127.0.0.1"],
    ])("normalizes valid loopback URL %s -> %s", (raw, expected) => {
      expect(normalizeLoopbackBridgeUrl(raw)).toBe(expected);
    });

    it.each([
      "",
      "   ",
      "https://evil.example",
      "http://192.168.1.10:4318",
      "http://127.1:4318",
      "http://0x7f000001:4318",
      "http://2130706433:4318",
      "http://[::ffff:127.0.0.1]:4318",
      "http://localhost.evil.com:4318",
      "http://127.0.0.1.evil.com:4318",
      "http://user:pass@127.0.0.1:4318",
      "http://127.0.0.1:0",
      "http://127.0.0.1:65536",
      "http://127.0.0.1\\evil.com",
      "http://127.0.0.1:4318\nX-Injected: 1",
      "javascript:alert(1)",
      "ws://127.0.0.1:4318",
    ])("rejects non-loopback or malformed URL: %s", (raw) => {
      expect(normalizeLoopbackBridgeUrl(raw)).toBeNull();
    });
  });

  describe("fetch security boundary & controlled errors", () => {
    it("blocks non-loopback requests before invoking fetch", async () => {
      const fetchImpl = vi.fn();
      await expect(pairBridge("https://evil.example", "PAIR-1", { fetchImpl }))
        .rejects.toMatchObject({ name: "BridgeClientError", code: "invalid_loopback_url", status: 0 });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("enforces credentials=omit, cache=no-store, redirect=error and normalizes unknown error bodies", async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "RAW_SECRET_SQL_ERROR_LEAK" }), { status: 500 }),
      );
      await expect(checkBridgeHealth("http://127.0.0.1:4318/ignored", { fetchImpl }))
        .rejects.toMatchObject({ code: "unknown_error", status: 500 });
      expect(fetchImpl).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/health",
        expect.objectContaining({ credentials: "omit", cache: "no-store", redirect: "error", mode: "cors" }),
      );
      expect(normalizeBridgeErrorCode("rate_limited")).toBe("rate_limited");
      expect(normalizeBridgeErrorCode("secret_stack_trace")).toBe("unknown_error");
    });

    it("maps 401 to unauthorized and identifies auth errors", async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("secret body", { status: 401 }));
      const err = await getBridgeCapabilities("http://127.0.0.1:4318", "tok", { fetchImpl }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BridgeClientError);
      expect(isBridgeAuthError(err)).toBe(true);
      expect((err as BridgeClientError).code).toBe("unauthorized");
    });
  });

  describe("bridge RPC endpoints", () => {
    it("pairs, validates capabilities, and revokes minted token on protocol mismatch", async () => {
      const okFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        Response.json({ sessionToken: "tok_1", expiresAt: "2026-12-06T00:00:00Z", capabilities: VALID_CAPS }),
      );
      const paired = await pairBridge("http://127.0.0.1:4318", "  PAIR-OK  ", { fetchImpl: okFetch });
      expect(paired.sessionToken).toBe("tok_1");
      expect(JSON.parse(String(okFetch.mock.calls[0]?.[1]?.body))).toEqual({ pairingCode: "PAIR-OK" });

      const badCapsFetch = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({
          sessionToken: "tok_bad", expiresAt: "2026-12-06T00:00:00Z",
          capabilities: { ...VALID_CAPS, protocolVersion: "wrong/v99" },
        }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      await expect(pairBridge("http://127.0.0.1:4318", "PAIR", { fetchImpl: badCapsFetch }))
        .rejects.toMatchObject({ code: "protocol_mismatch" });
      expect(badCapsFetch).toHaveBeenNthCalledWith(
        2, "http://127.0.0.1:4318/v1/auth/session",
        expect.objectContaining({ method: "DELETE", keepalive: true }),
      );
    });

    it("sends keepalive DELETE on disconnect and enforces 202 on startBridgeTurn", async () => {
      const fetchImpl = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(Response.json({ sessionId: "s1", adapter: "codex", action: "query_assist", createdAt: "now" }, { status: 201 }))
        .mockResolvedValueOnce(Response.json({ turnId: "t1" }, { status: 200 }))
        .mockResolvedValueOnce(Response.json({ turnId: "t1" }, { status: 202 }))
        .mockResolvedValueOnce(Response.json({ canceled: true }))
        .mockResolvedValueOnce(Response.json({ approvalId: "a1", decision: "approve" }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));

      await disconnectBridge("http://127.0.0.1:4318", "tok_1", { fetchImpl });
      expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({
        method: "DELETE", keepalive: true, headers: expect.objectContaining({ Authorization: "Bearer tok_1" }),
      });

      const ctx = buildQueryErrorContext({ targetId: 30, engine: "postgresql" });
      const sess = await createBridgeSession("http://127.0.0.1:4318", "tok_1", { adapter: "codex", action: "query_assist", context: ctx }, { fetchImpl });
      expect(sess.sessionId).toBe("s1");

      await expect(startBridgeTurn("http://127.0.0.1:4318", "tok_1", "s1", { prompt: "hi" }, { fetchImpl }))
        .rejects.toMatchObject({ code: "invalid_response", status: 200 });
      await expect(startBridgeTurn("http://127.0.0.1:4318", "tok_1", "s1", { prompt: "hi" }, { fetchImpl }))
        .resolves.toEqual({ turnId: "t1" });
      await expect(cancelBridgeTurn("http://127.0.0.1:4318", "tok_1", "s1", { fetchImpl })).resolves.toEqual({ canceled: true });
      await expect(resolveBridgeApproval("http://127.0.0.1:4318", "tok_1", "s1", "a1", { decision: "approve" }, { fetchImpl }))
        .resolves.toMatchObject({ approvalId: "a1", decision: "approve" });
      await expect(closeBridgeSession("http://127.0.0.1:4318", "tok_1", "s1", { fetchImpl })).resolves.toBeUndefined();
    });
  });

  describe("streamBridgeEvents (Fetch SSE)", () => {
    it("parses chunk-split CRLF/LF frames, ignores keepalive, enforces monotonic seq & sessionId, and sanitizes turn.failed", async () => {
      const encoder = new TextEncoder();
      const chunks = [
        ": keepalive\r\n\r\ndata: {\"seq\":1,\"sessionId\":\"s1\",\"type\":\"message.delta\",",
        "\"payload\":{\"delta\":\"hel\"}}\r\n\r",
        "\ndata: {\"seq\":1,\"sessionId\":\"s1\",\"type\":\"message.delta\",\"payload\":{\"delta\":\"dup\"}}\n\n",
        "data: {\"seq\":2,\"sessionId\":\"other\",\"type\":\"message.delta\",\"payload\":{\"delta\":\"wrong\"}}\n\n",
        "data: {\"seq\":2,\"sessionId\":\"s1\",\"type\":\"turn.failed\",\"payload\":{\"code\":\"raw_leak\"}}\n\n",
      ];
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          for (const ch of chunks) c.enqueue(encoder.encode(ch));
          c.close();
        },
      });
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(stream, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } }),
      );
      const events: BridgeEvent[] = [];
      const onOpen = vi.fn();

      await streamBridgeEvents("http://127.0.0.1:4318", "tok_1", "s1", {
        afterSeq: 0, fetchImpl, onOpen, onEvent: (ev) => events.push(ev),
      });

      expect(onOpen).toHaveBeenCalledOnce();
      expect(fetchImpl).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/s1/events?afterSeq=0",
        expect.objectContaining({ headers: { Authorization: "Bearer tok_1", Accept: "text/event-stream" }, credentials: "omit" }),
      );
      expect(events).toEqual([
        expect.objectContaining({ seq: 1, type: "message.delta", payload: { delta: "hel" } }),
        expect.objectContaining({ seq: 2, type: "turn.failed", payload: { code: "unknown_error" } }),
      ]);
    });

    it("surfaces 410 replay_gap, 401 unauthorized, and exits cleanly on AbortSignal", async () => {
      const fetch410 = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 410 }));
      await expect(streamBridgeEvents("http://127.0.0.1:4318", "tok", "s1", { fetchImpl: fetch410, onEvent: () => {} }))
        .rejects.toMatchObject({ code: "replay_gap", status: 410 });

      const fetch401 = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 401 }));
      await expect(streamBridgeEvents("http://127.0.0.1:4318", "tok", "s1", { fetchImpl: fetch401, onEvent: () => {} }))
        .rejects.toMatchObject({ code: "unauthorized", status: 401 });

      const abort = new AbortController();
      const pendingStream = new ReadableStream<Uint8Array>({ start() {} });
      const fetchLive = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(pendingStream, { status: 200, headers: { "content-type": "text/event-stream" } }),
      );
      const done = streamBridgeEvents("http://127.0.0.1:4318", "tok", "s1", {
        signal: abort.signal, fetchImpl: fetchLive, onOpen: () => abort.abort(), onEvent: () => {},
      });
      await expect(done).resolves.toBeUndefined();
    });

    it("clears connectTimeoutMs after headers arrive so live SSE streams stay open", async () => {
      const encoder = new TextEncoder();
      let observedSignal: AbortSignal | null | undefined;
      let enqueueEvent!: (chunk: string) => void;
      let closeStream!: () => void;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          enqueueEvent = (chunk) => controller.enqueue(encoder.encode(chunk));
          closeStream = () => controller.close();
        },
      });
      const fetchImpl = vi.fn<typeof fetch>().mockImplementationOnce((_url, init) => {
        observedSignal = init?.signal;
        return Promise.resolve(
          new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }),
        );
      });
      const events: BridgeEvent[] = [];
      const done = streamBridgeEvents("http://127.0.0.1:4318", "tok", "s1", {
        connectTimeoutMs: 25,
        fetchImpl,
        onEvent: (ev) => events.push(ev),
      });

      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(observedSignal?.aborted).toBe(false);
      enqueueEvent("data: {\"seq\":1,\"sessionId\":\"s1\",\"type\":\"message.delta\",\"payload\":{\"delta\":\"late\"}}\n\n");
      closeStream();
      await expect(done).resolves.toBeUndefined();
      expect(events).toEqual([
        expect.objectContaining({ seq: 1, type: "message.delta", payload: { delta: "late" } }),
      ]);
    });
  });

  it("filters MCP tools strictly against BRIDGE_ACTION_ALLOWED_MCP_TOOLS without mutating input", () => {
    const input = ["describe_table", "save_investigation_draft", "drop_database"];
    expect(filterBridgeMcpTools("query_assist", input)).toEqual(["describe_table"]);
    expect(filterBridgeMcpTools("investigation_draft", input)).toEqual(["describe_table", "save_investigation_draft"]);
    expect(BRIDGE_ACTION_ALLOWED_MCP_TOOLS.topology_qa).not.toContain("save_investigation_draft");
    expect(input).toEqual(["describe_table", "save_investigation_draft", "drop_database"]);
  });

  describe("v1.13.0 Bridge 2.0 additive upgrades", () => {
    it("supports rescanBridgeCapabilities, persistent pairing flag, token field fallback, and model/effort/ephemeral session params", async () => {
      const v2Caps: BridgeCapabilities = {
        ...VALID_CAPS,
        persistentPairing: true,
        adapters: [
          {
            id: "codex",
            displayName: "Codex",
            available: true,
            cliVersion: "0.24.0",
            supportsModelSelection: true,
            supportsEffort: true,
            supportsEphemeralToggle: true,
            defaultModel: "o3",
            availableModels: ["o3", "o4-mini"],
          },
          {
            id: "pi",
            displayName: "Pi Coding Agent",
            available: true,
            cliVersion: "1.2.3",
            supportsModelSelection: true,
            supportsEffort: true,
          },
        ],
      };

      const fetchImpl = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({
          token: "tok_persist_1",
          expiresAt: "2099-01-01T00:00:00Z",
          idleTimeoutSeconds: 2592000,
          persistent: true,
          capabilities: v2Caps,
        }))
        .mockResolvedValueOnce(Response.json(v2Caps))
        .mockResolvedValueOnce(Response.json({ sessionId: "s-v2", adapter: "codex", action: "query_assist", createdAt: "now" }, { status: 201 }));

      const paired = await pairBridge("http://127.0.0.1:4318", "CHB-BOOT", { fetchImpl });
      expect(paired.sessionToken).toBe("tok_persist_1");
      expect(paired.persistent).toBe(true);
      expect(paired.capabilities.adapters[1]?.id).toBe("pi");

      const rescanned = await rescanBridgeCapabilities("http://127.0.0.1:4318", "tok_persist_1", { fetchImpl });
      expect(rescanned.adapters[0]?.cliVersion).toBe("0.24.0");
      expect(fetchImpl).toHaveBeenNthCalledWith(
        2,
        "http://127.0.0.1:4318/v1/rescan",
        expect.objectContaining({ method: "POST" }),
      );

      const ctx = buildQueryErrorContext({ targetId: 10, engine: "mysql" });
      await createBridgeSession(
        "http://127.0.0.1:4318",
        "tok_persist_1",
        {
          adapter: "codex",
          action: "query_assist",
          context: ctx,
          model: "o3",
          effort: "high",
          ephemeral: false,
        },
        { fetchImpl },
      );
      const sentBody = JSON.parse(String(fetchImpl.mock.calls[2]?.[1]?.body));
      expect(sentBody).toMatchObject({
        adapter: "codex",
        model: "o3",
        effort: "high",
        ephemeral: false,
      });
    });

    it("persists and clears origin-bound loopback bridge tokens safely and rejects expired entries", () => {
      window.localStorage.clear();
      savePersistedBridgeToken({
        bridgeUrl: "http://127.0.0.1:4318/",
        sessionToken: "tok_saved",
        expiresAt: "2099-01-01T00:00:00Z",
      });
      expect(loadPersistedBridgeToken()).toEqual({
        bridgeUrl: "http://127.0.0.1:4318",
        sessionToken: "tok_saved",
        expiresAt: "2099-01-01T00:00:00Z",
      });

      // Expired entry is pruned automatically.
      window.localStorage.setItem(
        BRIDGE_PERSISTED_TOKEN_STORAGE_KEY,
        JSON.stringify({
          bridgeUrl: "http://127.0.0.1:4318",
          sessionToken: "tok_expired",
          expiresAt: "2000-01-01T00:00:00Z",
        }),
      );
      expect(loadPersistedBridgeToken()).toBeNull();
      clearPersistedBridgeToken();
    });

    it("derives persistent pairing strictly from top-level data.persistent === true regardless of capabilities.persistentPairing", async () => {
      const capsWithPersistent = { ...VALID_CAPS, persistentPairing: true };

      // 1. Explicit persistent: false -> must NOT be persistent even if capabilities.persistentPairing is true.
      const falseFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        Response.json({
          sessionToken: "tok_false",
          expiresAt: "2099-01-01T00:00:00Z",
          persistent: false,
          capabilities: capsWithPersistent,
        }),
      );
      const resFalse = await pairBridge("http://127.0.0.1:4318", "CHB-FALSE", { fetchImpl: falseFetch });
      expect(resFalse.persistent).toBe(false);

      // 2. Absent top-level persistent -> must NOT be persistent even if capabilities.persistentPairing is true.
      const absentFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        Response.json({
          sessionToken: "tok_absent",
          expiresAt: "2099-01-01T00:00:00Z",
          capabilities: capsWithPersistent,
        }),
      );
      const resAbsent = await pairBridge("http://127.0.0.1:4318", "CHB-ABSENT", { fetchImpl: absentFetch });
      expect(resAbsent.persistent).toBe(false);

      // 3. Explicit top-level persistent: true -> persistent even if capabilities.persistentPairing is false/absent.
      const trueFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        Response.json({
          sessionToken: "tok_true",
          expiresAt: "2099-01-01T00:00:00Z",
          persistent: true,
          capabilities: { ...VALID_CAPS, persistentPairing: false },
        }),
      );
      const resTrue = await pairBridge("http://127.0.0.1:4318", "CHB-TRUE", { fetchImpl: trueFetch });
      expect(resTrue.persistent).toBe(true);
    });

    it("parses Pi native turn.delta SSE events", async () => {
      const body = 'data: {"seq":1,"sessionId":"s-pi","turnId":"t1","type":"turn.delta","payload":{"delta":"from-pi"}}\n\n';
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }),
      );
      const events: BridgeEvent[] = [];
      await streamBridgeEvents("http://127.0.0.1:4318", "tok", "s-pi", {
        fetchImpl,
        onEvent: (ev) => events.push(ev),
      });
      expect(events).toEqual([
        expect.objectContaining({ seq: 1, type: "turn.delta", payload: { delta: "from-pi" } }),
      ]);
    });
  });

  describe("v1.13.1 AI Assistant 2.1 bridge MCP & console_assistant extensions", () => {
    it("allows all 36 governed MCP tools for console_assistant and filters unknown tools out", () => {
      expect(BRIDGE_ACTION_ALLOWED_MCP_TOOLS.console_assistant).toHaveLength(36);
      expect(
        filterBridgeMcpTools("console_assistant", [
          "get_mcp_capabilities",
          "run_readonly_query",
          "create_sql_change_draft",
          "diff_database_schema",
          "drop_all_tables",
        ]),
      ).toEqual([
        "get_mcp_capabilities",
        "run_readonly_query",
        "create_sql_change_draft",
        "diff_database_schema",
      ]);
    });

    it("configures and clears live bridge MCP via POST/DELETE /v1/mcp/configure", async () => {
      const configuredCaps: BridgeCapabilities = {
        ...VALID_CAPS,
        bridgeVersion: "v1.13.1",
        mcpConfigured: true,
        mcpToolCount: 36,
        mcpBinaryAvailable: true,
        mcpUnavailableReason: "",
      };
      const clearedCaps: BridgeCapabilities = {
        ...VALID_CAPS,
        bridgeVersion: "v1.13.1",
        mcpConfigured: false,
        mcpToolCount: 0,
        mcpBinaryAvailable: true,
        mcpUnavailableReason: "missing_token",
      };
      const fetchImpl = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(configuredCaps))
        .mockResolvedValueOnce(Response.json(clearedCaps));

      const enabled = await configureBridgeMcp(
        "http://127.0.0.1:4318",
        "tok_live",
        {
          mcpUrl: "http://127.0.0.1:18780",
          personalToken: "chmp_test_live.secret",
          allowInsecureLoopback: true,
        },
        { fetchImpl },
      );
      expect(enabled.mcpConfigured).toBe(true);
      expect(enabled.mcpToolCount).toBe(36);
      expect(enabled.mcpBinaryAvailable).toBe(true);
      expect(fetchImpl).toHaveBeenNthCalledWith(
        1,
        "http://127.0.0.1:4318/v1/mcp/configure",
        expect.objectContaining({
          method: "POST",
          credentials: "omit",
          headers: expect.objectContaining({
            Authorization: "Bearer tok_live",
            "Content-Type": "application/json",
          }),
        }),
      );
      expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
        mcpUrl: "http://127.0.0.1:18780",
        personalToken: "chmp_test_live.secret",
        allowInsecureLoopback: true,
      });

      const disabled = await clearBridgeMcp("http://127.0.0.1:4318", "tok_live", { fetchImpl });
      expect(disabled.mcpConfigured).toBe(false);
      expect(disabled.mcpUnavailableReason).toBe("missing_token");
      expect(fetchImpl).toHaveBeenNthCalledWith(
        2,
        "http://127.0.0.1:4318/v1/mcp/configure",
        expect.objectContaining({
          method: "DELETE",
          headers: expect.objectContaining({ Authorization: "Bearer tok_live" }),
        }),
      );
    });

    it("resolves realtime MCP target origins safely (HTTPS, numeric loopback HTTP, localhost->127.0.0.1, rejects remote HTTP)", () => {
      expect(resolveRealtimeMcpTargetOrigin("https://console.example.com")).toEqual({
        mcpUrl: "https://console.example.com",
        allowInsecureLoopback: false,
      });
      expect(resolveRealtimeMcpTargetOrigin("http://127.0.0.1:18780")).toEqual({
        mcpUrl: "http://127.0.0.1:18780",
        allowInsecureLoopback: true,
      });
      expect(resolveRealtimeMcpTargetOrigin("http://localhost:3100")).toEqual({
        mcpUrl: "http://127.0.0.1:3100",
        allowInsecureLoopback: true,
      });
      expect(resolveRealtimeMcpTargetOrigin("http://[::1]:18780")).toEqual({
        mcpUrl: "http://[::1]:18780",
        allowInsecureLoopback: true,
      });
      expect(resolveRealtimeMcpTargetOrigin("http://192.168.1.50:8080")).toBeNull();
      expect(resolveRealtimeMcpTargetOrigin("http://console.internal:8080")).toBeNull();
    });

    it("always derives no-arg realtime MCP target origin from window.location.origin and ignores conflicting VITE_CONTROLHUB_MCP_URL", () => {
      const originalLocation = window.location;
      vi.stubEnv("VITE_CONTROLHUB_MCP_URL", "https://other-deployment.example.com");
      const setWindowOrigin = (origin: string) => {
        Object.defineProperty(window, "location", {
          configurable: true,
          value: { ...originalLocation, origin },
        });
      };

      try {
        setWindowOrigin("http://localhost:3100");
        expect(resolveRealtimeMcpTargetOrigin()).toEqual({
          mcpUrl: "http://127.0.0.1:3100",
          allowInsecureLoopback: true,
        });

        setWindowOrigin("https://live-console.example.com");
        expect(resolveRealtimeMcpTargetOrigin()).toEqual({
          mcpUrl: "https://live-console.example.com",
          allowInsecureLoopback: false,
        });

        setWindowOrigin("http://192.168.1.50:8080");
        expect(resolveRealtimeMcpTargetOrigin()).toBeNull();
      } finally {
        Object.defineProperty(window, "location", {
          configurable: true,
          value: originalLocation,
        });
        vi.unstubAllEnvs();
      }
    });
  });
});
