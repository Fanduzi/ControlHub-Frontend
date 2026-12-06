import { describe, expect, it, vi } from "vitest";

import {
  AGENT_BRIDGE_PROTOCOL_VERSION,
  BridgeClientError,
  DEFAULT_BRIDGE_URL,
  DISCONNECT_TIMEOUT_MS,
  cancelBridgeTurn,
  checkBridgeHealth,
  closeBridgeSession,
  createBridgeSession,
  disconnectBridge,
  getBridgeCapabilities,
  isBridgeAuthError,
  normalizeLoopbackBridgeUrl,
  pairBridge,
  resolveBridgeApproval,
  startBridgeTurn,
  streamBridgeEvents,
  type BridgeEvent,
} from "@/lib/agent-bridge-client";
import { buildQueryErrorContext } from "@/lib/agent-context";

function createChunkedStream(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe("lib/agent-bridge-client", () => {
  describe("normalizeLoopbackBridgeUrl", () => {
    it("accepts http and https loopback origins for 127.0.0.1, localhost, and [::1] and normalizes to bare origin", () => {
      expect(normalizeLoopbackBridgeUrl(DEFAULT_BRIDGE_URL)).toBe("http://127.0.0.1:4318");
      expect(normalizeLoopbackBridgeUrl("  http://127.0.0.1:4318/v1/health?x=1#frag  ")).toBe(
        "http://127.0.0.1:4318",
      );
      expect(normalizeLoopbackBridgeUrl("HTTPS://LOCALHOST:8443/path")).toBe(
        "https://localhost:8443",
      );
      expect(normalizeLoopbackBridgeUrl("http://[::1]:4318/")).toBe("http://[::1]:4318");
      expect(normalizeLoopbackBridgeUrl("https://[::1]/extra")).toBe("https://[::1]");
      expect(normalizeLoopbackBridgeUrl("http://127.0.0.1")).toBe("http://127.0.0.1");
    });

    it("fails closed on remote hosts, embedded credentials, non-http schemes, and non-literal loopback aliases", () => {
      const rejected = [
        "",
        "   ",
        "http://example.com:4318",
        "https://evil.localhost.example.com:4318",
        "http://localhost.evil.com:4318",
        "http://127.0.0.2:4318",
        "http://127.1:4318",
        "http://0x7f000001:4318",
        "http://0.0.0.0:4318",
        "http://192.168.1.20:4318",
        "http://user:pass@127.0.0.1:4318",
        "http://127.0.0.1@evil.com:4318",
        "ws://127.0.0.1:4318",
        "file:///etc/passwd",
        "javascript:alert(1)",
        "http://127.0.0.1:0",
        "http://127.0.0.1:70000",
        "http://127.0.0.1:4318\\@evil.com",
        "http://127.0.0.1:4318\nX-Injected: 1",
      ];
      for (const candidate of rejected) {
        expect(normalizeLoopbackBridgeUrl(candidate), `should reject ${candidate}`).toBeNull();
      }
    });
  });

  describe("REST endpoints & fail-closed security", () => {
    it("refuses to issue fetch calls for non-loopback bridge URLs", async () => {
      const fetchMock = vi.fn();
      await expect(
        pairBridge("https://attacker.example.com", "secret-code-1234", { fetchImpl: fetchMock }),
      ).rejects.toMatchObject({
        name: "BridgeClientError",
        code: "invalid_loopback_url",
        status: 0,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("checks health, pairs with trimmed code, and strips secrets from errors", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              ok: true,
              protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
              bridgeVersion: "0.1.0",
              pairingAvailable: true,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              sessionToken: "ephemeral-token-xyz",
              expiresAt: "2026-12-05T20:00:00Z",
              capabilities: {
                protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
                bridgeVersion: "0.1.0",
                mcpConfigured: true,
                adapters: [{ id: "codex", displayName: "Codex app-server", available: true }],
                workspaces: [{ id: "ws-1", label: "order-service" }],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code: "unauthorized",
              message:
                "Rejected pairingCode=PAIR-SECRET-9999 with Bearer sess_leak_token and chmp_personal_secret",
            }),
            { status: 401, headers: { "content-type": "application/json" } },
          ),
        );

      const health = await checkBridgeHealth("http://127.0.0.1:4318/ignored", {
        fetchImpl: fetchMock,
      });
      expect(health.ok).toBe(true);
      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        "http://127.0.0.1:4318/v1/health",
        expect.objectContaining({
          method: "GET",
          credentials: "omit",
          cache: "no-store",
        }),
      );

      const paired = await pairBridge("http://127.0.0.1:4318", "  PAIR-CODE-1234  ", {
        fetchImpl: fetchMock,
      });
      expect(paired.sessionToken).toBe("ephemeral-token-xyz");
      expect(fetchMock).toHaveBeenNthCalledWith(
        2,
        "http://127.0.0.1:4318/v1/pair",
        expect.objectContaining({
          method: "POST",
          redirect: "error",
          body: JSON.stringify({ pairingCode: "PAIR-CODE-1234" }),
          credentials: "omit",
        }),
      );

      let caught: unknown;
      try {
        await pairBridge("http://127.0.0.1:4318", "PAIR-SECRET-9999", { fetchImpl: fetchMock });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(BridgeClientError);
      const err = caught as BridgeClientError;
      expect(err.status).toBe(401);
      expect(err.code).toBe("unauthorized");
      expect(isBridgeAuthError(err)).toBe(true);
      expect(err.message).not.toContain("PAIR-SECRET-9999");
      expect(err.message).not.toContain("sess_leak_token");
      expect(err.message).not.toContain("chmp_personal_secret");
    });

    it.each([
      { protocolVersion: "controlhub.agent-bridge/v2" },
      { adapters: null },
      { adapters: [{ id: "codex", displayName: "Codex", available: "yes" }] },
      { workspaces: {} },
      { workspaces: [{ id: "ws-1" }] },
    ])("rejects incompatible pairing and capabilities responses with %j", async (override) => {
      const capabilities = {
        protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
        bridgeVersion: "0.1.0",
        mcpConfigured: false,
        adapters: [],
        workspaces: [],
        ...override,
      };
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        return String(url).endsWith("/v1/pair")
          ? Response.json({ sessionToken: "ephemeral", expiresAt: "2026-12-05T20:00:00Z", capabilities })
          : Response.json(capabilities);
      });
      await expect(pairBridge(DEFAULT_BRIDGE_URL, "code", { fetchImpl: fetchMock }))
        .rejects.toMatchObject({ code: "protocol_mismatch" });
      await expect(getBridgeCapabilities(DEFAULT_BRIDGE_URL, "ephemeral", { fetchImpl: fetchMock }))
        .rejects.toMatchObject({ code: "protocol_mismatch" });
    });

    it.each([204, 500])("awaits revocation of an incompatible pairing before rejecting (DELETE %i)", async (status) => {
      const revocation = Promise.withResolvers<Response>();
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
        if (init?.method === "DELETE") return revocation.promise;
        return Response.json({
          sessionToken: "minted-token", expiresAt: "2026-12-05T20:00:00Z",
          capabilities: { protocolVersion: "controlhub.agent-bridge/v2" },
        });
      });
      const rejected = vi.fn();
      const pairing = pairBridge(DEFAULT_BRIDGE_URL, "code", { fetchImpl: fetchMock }).catch(rejected);
      try {
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
          `${DEFAULT_BRIDGE_URL}/v1/auth/session`,
          expect.objectContaining({
            method: "DELETE",
            headers: expect.objectContaining({ Authorization: "Bearer minted-token" }),
          }),
        ));
        expect(rejected).not.toHaveBeenCalled();
      } finally {
        revocation.resolve(new Response(null, { status }));
      }
      await pairing;
      expect(rejected).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        code: "protocol_mismatch", status: 200,
      }));
    });

    it("gives a late 200 pair response a fresh deadline to read its body", async () => {
      vi.useFakeTimers();
      try {
        const headers = Promise.withResolvers<Response>();
        const body = Promise.withResolvers<void>();
        const fetchImpl = vi.fn<typeof fetch>().mockReturnValue(headers.promise);
        const paired = expect(pairBridge(DEFAULT_BRIDGE_URL, "code", { fetchImpl }))
          .resolves.toMatchObject({ sessionToken: "sess_late" });
        const signal = fetchImpl.mock.calls[0]![1]!.signal!;
        const response = new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
            return body.promise.then(() => {
              if (signal.aborted) return;
              controller.enqueue(new TextEncoder().encode(JSON.stringify({
                sessionToken: "sess_late", expiresAt: "2026-12-05T20:00:00Z",
                capabilities: {
                  protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION, bridgeVersion: "0.1.0",
                  mcpConfigured: false, adapters: [], workspaces: [],
                },
              })));
              controller.close();
            });
          },
        }), { status: 200 });

        await vi.advanceTimersByTimeAsync(14_500);
        expect(signal.aborted).toBe(false);
        headers.resolve(response);
        await vi.advanceTimersByTimeAsync(2_000);
        expect(signal.aborted).toBe(false);
        body.resolve();
        await paired;
      } finally {
        vi.useRealTimers();
      }
    });

    it("rejects pairing without a token and discards untrusted HTTP codes and messages", async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(Response.json({
          sessionToken: "  ", expiresAt: "2026-12-05T20:00:00Z",
          capabilities: {
            protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION, bridgeVersion: "0.1.0",
            mcpConfigured: false, adapters: [], workspaces: [],
          },
        }))
        .mockResolvedValueOnce(Response.json({ code: "opaque-token-example", message: "untrusted details" }, { status: 500 }));
      await expect(pairBridge(DEFAULT_BRIDGE_URL, "code", { fetchImpl: fetchMock }))
        .rejects.toMatchObject({ code: "protocol_mismatch" });
      await expect(getBridgeCapabilities(DEFAULT_BRIDGE_URL, "opaque-token-example", { fetchImpl: fetchMock }))
        .rejects.toMatchObject({ code: "unknown_error", message: "unknown_error", status: 500 });
    });

    it("gives a late 201 session response a fresh deadline to read its body", async () => {
      vi.useFakeTimers();
      try {
        const headers = Promise.withResolvers<Response>();
        const body = Promise.withResolvers<void>();
        const fetchImpl = vi.fn<typeof fetch>().mockReturnValue(headers.promise);
        const session = createBridgeSession(DEFAULT_BRIDGE_URL, "token", {
          adapter: "codex", action: "query_assist", context: buildQueryErrorContext({ targetId: 30 }),
        }, { fetchImpl });
        const resolved = expect(session).resolves.toMatchObject({ sessionId: "sess_slow" });
        const signal = fetchImpl.mock.calls[0]![1]!.signal!;
        const response = new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
            return body.promise.then(() => {
              if (signal.aborted) return;
              controller.enqueue(new TextEncoder().encode('{"sessionId":"sess_slow"}'));
              controller.close();
            });
          },
        }), { status: 201 });

        await vi.advanceTimersByTimeAsync(44_000);
        expect(signal.aborted).toBe(false);
        headers.resolve(response);
        await vi.advanceTimersByTimeAsync(2_000);
        expect(signal.aborted).toBe(false);
        body.resolve();
        await resolved;
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([16_000, 29_000])("accepts turn start headers after %i ms", async (headerDelay) => {
      vi.useFakeTimers();
      try {
        const headers = Promise.withResolvers<Response>();
        const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
          const signal = init!.signal!;
          signal.addEventListener("abort", () => headers.reject(signal.reason), { once: true });
          return headers.promise;
        });
        const onAccepted = vi.fn();
        const result = startBridgeTurn(DEFAULT_BRIDGE_URL, "token", "sess_1", {
          prompt: "Draft a query", context: buildQueryErrorContext({ targetId: 30 }),
        }, { fetchImpl, onAccepted }).catch((error: unknown) => error);

        await vi.advanceTimersByTimeAsync(headerDelay);
        expect(onAccepted).not.toHaveBeenCalled();
        headers.resolve(Response.json({ turnId: "turn_slow" }, { status: 202 }));
        expect(await result).toEqual({ turnId: "turn_slow" });
        expect(onAccepted).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("aborts a stalled turn start body 10 seconds after acceptance", async () => {
      vi.useFakeTimers();
      try {
        const onAccepted = vi.fn();
        const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
          const signal = init!.signal!;
          return new Response(new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("{"));
              signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
            },
          }), { status: 202 });
        });
        const result = startBridgeTurn(DEFAULT_BRIDGE_URL, "token", "sess_1", {
          prompt: "Draft a query", context: buildQueryErrorContext({ targetId: 30 }),
        }, { fetchImpl, onAccepted }).catch((error: unknown) => error);
        const signal = fetchImpl.mock.calls[0]![1]!.signal!;

        await vi.advanceTimersByTimeAsync(9_999);
        expect(onAccepted).toHaveBeenCalledOnce();
        expect(signal.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(signal.aborted).toBe(true);
        expect(await result).toMatchObject({ code: "network_error", status: 0 });
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      {
        endpoint: "pairing", timeoutMs: 15_000, bodyTimeoutMs: 10_000, status: 200,
        request: (fetchImpl: typeof fetch) => pairBridge(DEFAULT_BRIDGE_URL, "code", { fetchImpl }),
      },
      {
        endpoint: "capabilities", timeoutMs: 10_000, status: 200,
        request: (fetchImpl: typeof fetch) => getBridgeCapabilities(DEFAULT_BRIDGE_URL, "token", { fetchImpl }),
      },
      ...[201, 503].map((status) => ({
        endpoint: `session create ${status}`, timeoutMs: 10_000, status,
        request: (fetchImpl: typeof fetch) => createBridgeSession(DEFAULT_BRIDGE_URL, "token", {
          adapter: "codex", action: "query_assist", context: buildQueryErrorContext({ targetId: 30 }),
        }, { fetchImpl }),
      })),
      {
        endpoint: "approval resolve", timeoutMs: 15_000, status: 200,
        request: (fetchImpl: typeof fetch) => resolveBridgeApproval(DEFAULT_BRIDGE_URL, "token", "sess_1", "appr_1", {
          decision: "approve",
        }, { fetchImpl }),
      },
      {
        endpoint: "turn start", timeoutMs: 35_000, bodyTimeoutMs: 10_000, status: 202,
        request: (fetchImpl: typeof fetch) => startBridgeTurn(DEFAULT_BRIDGE_URL, "token", "sess_1", {
          prompt: "Draft a query", context: buildQueryErrorContext({ targetId: 30 }),
        }, { fetchImpl }),
      },
      {
        endpoint: "turn cancel", timeoutMs: 8_000, status: 200,
        request: (fetchImpl: typeof fetch) => cancelBridgeTurn(DEFAULT_BRIDGE_URL, "token", "sess_1", { fetchImpl }),
      },
      {
        endpoint: "disconnect", timeoutMs: DISCONNECT_TIMEOUT_MS, status: 502,
        request: (fetchImpl: typeof fetch) => disconnectBridge(DEFAULT_BRIDGE_URL, "token", { fetchImpl }),
      },
    ])("aborts a stalled $endpoint response body at the request deadline", async (
      { request, timeoutMs, status, bodyTimeoutMs = timeoutMs }: {
        request: (fetchImpl: typeof fetch) => Promise<unknown>;
        timeoutMs: number;
        status: number;
        bodyTimeoutMs?: number;
      },
    ) => {
      vi.useFakeTimers();
      try {
        let response!: Response;
        const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
          const signal = init!.signal!;
          response = new Response(new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("{"));
              signal?.addEventListener("abort", () => controller.error(signal.reason), { once: true });
            },
          }), { status });
          return response;
        });
        const result = request(fetchImpl).catch((error: unknown) => error);
        const signal = fetchImpl.mock.calls[0]![1]!.signal!;

        await vi.advanceTimersByTimeAsync(bodyTimeoutMs - 1);
        expect(response.bodyUsed).toBe(true);
        expect(signal?.aborted ?? false).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(signal?.aborted).toBe(true);
        expect(await result).toMatchObject({ code: "network_error", status: 0 });
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      {
        endpoint: "pairing", timeoutMs: 15_000,
        request: (fetchImpl: typeof fetch) => pairBridge(DEFAULT_BRIDGE_URL, "code", { fetchImpl }),
      },
      {
        endpoint: "disconnect", timeoutMs: DISCONNECT_TIMEOUT_MS,
        request: (fetchImpl: typeof fetch) => disconnectBridge(DEFAULT_BRIDGE_URL, "token", { fetchImpl }),
      },
      {
        endpoint: "session close", timeoutMs: 10_000,
        request: (fetchImpl: typeof fetch) => closeBridgeSession(DEFAULT_BRIDGE_URL, "token", "sess_1", { fetchImpl }),
      },
    ])("bounds a stalled $endpoint request before headers arrive", async ({ request, timeoutMs }) => {
      vi.useFakeTimers();
      try {
        const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_url, init) =>
          new Promise((_resolve, reject) => {
            const signal = init?.signal;
            signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
          }),
        );
        const rejected = expect(request(fetchImpl)).rejects.toMatchObject({ code: "network_error" });
        await vi.advanceTimersByTimeAsync(timeoutMs);
        expect(fetchImpl.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
        await rejected;
      } finally {
        vi.useRealTimers();
      }
    });

    it("preserves an unauthorized turn response received after the request is aborted", async () => {
      const pending = Promise.withResolvers<Response>();
      const abort = new AbortController();
      const fetchImpl = vi.fn<typeof fetch>().mockReturnValue(pending.promise);
      const onAccepted = vi.fn();
      const result = startBridgeTurn(DEFAULT_BRIDGE_URL, "token", "session", {
        prompt: "Draft a query", context: buildQueryErrorContext({ targetId: 30 }),
      }, { fetchImpl, signal: abort.signal, onAccepted }).catch((error: unknown) => error);

      abort.abort();
      expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
      pending.resolve(new Response(null, { status: 401 }));

      const error = await result;
      expect(error).toBeInstanceOf(BridgeClientError);
      expect(error).toMatchObject({ code: "unauthorized", status: 401 });
      expect(isBridgeAuthError(error)).toBe(true);
      expect(onAccepted).not.toHaveBeenCalled();
    });

    it.each([
      ["a JSON body claiming internal_error", '{"code":"internal_error"}'],
      ["a stalled body", undefined],
    ])("rejects HTTP 401 and cancels %s immediately", async (_label, body) => {
      vi.useFakeTimers();
      try {
        const cancel = vi.fn(() => new Promise<void>(() => {}));
        const response = new Response(new ReadableStream({
          start(controller) {
            if (body !== undefined) {
              controller.enqueue(new TextEncoder().encode(body));
              controller.close();
            }
          },
          cancel,
        }), { status: 401, headers: { "content-type": "application/json" } });
        const text = vi.spyOn(response, "text");
        const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response);
        const settled = vi.fn();
        void closeBridgeSession(DEFAULT_BRIDGE_URL, "token", "sess_1", { fetchImpl }).catch(settled);

        await vi.advanceTimersByTimeAsync(0);

        expect(settled).toHaveBeenCalledWith(new BridgeClientError("unauthorized", 401));
        const error = settled.mock.calls[0]?.[0];
        expect(error).toBeInstanceOf(BridgeClientError);
        expect(error).toMatchObject({ code: "unauthorized", status: 401 });
        expect(text).not.toHaveBeenCalled();
        expect(cancel).toHaveBeenCalledOnce();
        expect(response.body?.locked).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([[503, "internal_error"], [404, "not_found"]] as const)(
      "preserves HTTP %s when the session close error body stalls past the deadline",
      async (status, code) => {
        vi.useFakeTimers();
        try {
          const cancel = vi.fn();
          const response = new Response(new ReadableStream({ cancel }), { status });
          const text = vi.spyOn(response, "text").mockReturnValue(new Promise(() => {}));
          const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response);
          const settled = vi.fn();
          const result = closeBridgeSession(DEFAULT_BRIDGE_URL, "token", "sess_1", { fetchImpl })
            .catch((error: unknown) => error);
          void result.then(settled);

          await vi.advanceTimersByTimeAsync(9_999);
          expect(text).toHaveBeenCalledOnce();
          expect(settled).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(1);

          expect(settled).toHaveBeenCalledWith(expect.objectContaining({ code, status }));
          expect(isBridgeAuthError(await result)).toBe(false);
          expect(cancel).toHaveBeenCalledOnce();
          expect(vi.getTimerCount()).toBe(0);
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it("does not classify a 500 approval response as auth expiry based on its body", async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({ error: { code: "unauthorized" } }, { status: 500 }),
      );
      const error = await resolveBridgeApproval(DEFAULT_BRIDGE_URL, "token", "sess_1", "appr_1", {
        decision: "approve",
      }, { fetchImpl }).catch((error: unknown) => error);
      expect(error).toMatchObject({ code: "unauthorized", status: 500 });
      expect(isBridgeAuthError(error)).toBe(false);
    });

    it("sends Bearer auth and canonical payloads for capabilities, sessions, turns, cancel, approvals, close, and disconnect", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
              bridgeVersion: "0.1.0",
              mcpConfigured: true,
              adapters: [],
              workspaces: [],
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              sessionId: "sess_1",
              adapter: "codex",
              action: "query_assist",
              workspaceId: "ws-1",
              createdAt: "2026-12-05T12:00:00Z",
            }),
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ turnId: "turn_1" }), { status: 202 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ canceled: true }), { status: 202 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ approvalId: "appr_1", decision: "approve", optionId: "allow_once" }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));

      const token = "tok_ephemeral_secret";
      const envelope = buildQueryErrorContext({
        targetId: 30,
        engine: "postgresql",
        database: "orders",
        schema: "public",
        errorCode: "query_timeout",
      });

      await getBridgeCapabilities(DEFAULT_BRIDGE_URL, token, { fetchImpl: fetchMock });
      const sess = await createBridgeSession(
        DEFAULT_BRIDGE_URL,
        token,
        {
          adapter: "codex",
          workspaceId: "ws-1",
          action: "query_assist",
          context: envelope,
        },
        { fetchImpl: fetchMock },
      );
      expect(sess.sessionId).toBe("sess_1");

      const turn = await startBridgeTurn(
        DEFAULT_BRIDGE_URL,
        token,
        "sess_1",
        { prompt: "Diagnose timeout", context: envelope },
        { fetchImpl: fetchMock },
      );
      expect(turn.turnId).toBe("turn_1");

      const cancel = await cancelBridgeTurn(DEFAULT_BRIDGE_URL, token, "sess_1", {
        fetchImpl: fetchMock,
      });
      expect(cancel.canceled).toBe(true);

      const approval = await resolveBridgeApproval(
        DEFAULT_BRIDGE_URL,
        token,
        "sess_1",
        "appr_1",
        { decision: "approve", optionId: "allow_once" },
        { fetchImpl: fetchMock },
      );
      expect(approval).toEqual({ approvalId: "appr_1", decision: "approve", optionId: "allow_once" });

      await closeBridgeSession(DEFAULT_BRIDGE_URL, token, "sess_1", { fetchImpl: fetchMock });
      await disconnectBridge(DEFAULT_BRIDGE_URL, token, { fetchImpl: fetchMock });

      expect(fetchMock).toHaveBeenCalledTimes(7);
      expect(fetchMock.mock.calls[4]?.[0]).toBe(
        "http://127.0.0.1:4318/v1/sessions/sess_1/approvals/appr_1",
      );
      expect(fetchMock.mock.calls[4]?.[1]).toMatchObject({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({ decision: "approve", optionId: "allow_once" }),
      });
      expect(fetchMock.mock.calls[6]?.[0]).toBe("http://127.0.0.1:4318/v1/auth/session");
      expect(fetchMock.mock.calls[6]?.[1]).toMatchObject({ method: "DELETE", keepalive: true });
    });
  });

  describe("streamBridgeEvents (Fetch SSE parser)", () => {
    it("parses chunk-split frames, multi-line data, CRLF boundaries, and ignores keepalive comments", async () => {
      const event1 = JSON.stringify({
        seq: 1,
        timestamp: "2026-12-05T12:00:00Z",
        sessionId: "sess_1",
        turnId: "turn_1",
        type: "message.delta",
        payload: { delta: "Hello " },
      });
      // Multi-line JSON split across multiple data: lines and across arbitrary chunks
      const event2Lines = [
        "{",
        '  "seq": 2,',
        '  "timestamp": "2026-12-05T12:00:01Z",',
        '  "sessionId": "sess_1",',
        '  "turnId": "turn_1",',
        '  "type": "turn.completed",',
        '  "payload": { "turnId": "turn_1", "stopReason": "end_turn" }',
        "}",
      ];
      const event2Frame =
        "id: 2\r\nevent: turn.completed\r\n" +
        event2Lines.map((line) => `data: ${line}`).join("\r\n") +
        "\r\n\r\n";

      const rawStream =
        ": keepalive\n\n" +
        `id: 1\nevent: message.delta\ndata: ${event1}\n\n` +
        ": another keepalive\r\n\r\n" +
        event2Frame;

      // Split into tiny 7-char chunks to stress chunk boundaries and split \r\n pairs
      const chunks: string[] = [];
      for (let i = 0; i < rawStream.length; i += 7) {
        chunks.push(rawStream.slice(i, i + 7));
      }

      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response(createChunkedStream(chunks), {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
      );

      const events: BridgeEvent[] = [];
      const onOpen = vi.fn();

      await streamBridgeEvents(DEFAULT_BRIDGE_URL, "tok_sse", "sess_1", {
        afterSeq: 0,
        fetchImpl: fetchMock,
        onOpen,
        onEvent: (ev) => events.push(ev),
      });

      expect(onOpen).toHaveBeenCalledOnce();
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4318/v1/sessions/sess_1/events?afterSeq=0",
        expect.objectContaining({
          redirect: "error",
          headers: expect.objectContaining({
            Authorization: "Bearer tok_sse",
            Accept: "text/event-stream",
          }),
        }),
      );
      expect(events).toHaveLength(2);
      expect(events[0]).toMatchObject({
        seq: 1,
        type: "message.delta",
        payload: { delta: "Hello " },
      });
      expect(events[1]).toMatchObject({
        seq: 2,
        type: "turn.completed",
        payload: { turnId: "turn_1", stopReason: "end_turn" },
      });
    });

    it("cleans up reader cleanly on AbortSignal without throwing unhandled errors", async () => {
      const encoder = new TextEncoder();
      const abortController = new AbortController();
      const cancelSpy = vi.fn();
      let streamController!: ReadableStreamDefaultController<Uint8Array>;

      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
          controller.enqueue(
            encoder.encode(
              'id: 1\nevent: turn.started\ndata: {"seq":1,"timestamp":"2026-12-05T12:00:00Z","sessionId":"sess_1","type":"turn.started","payload":{"turnId":"t1"}}\n\n' +
              'data: {"seq":2,"sessionId":"sess_1","type":"message.delta","payload":{"delta":"late"}}\n\n',
            ),
          );
        },
        cancel() {
          cancelSpy();
        },
      });

      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }),
      );

      const events: BridgeEvent[] = [];
      const streamPromise = streamBridgeEvents(DEFAULT_BRIDGE_URL, "tok_abort", "sess_1", {
        signal: abortController.signal,
        fetchImpl: fetchMock,
        onEvent: (ev) => {
          events.push(ev);
          abortController.abort();
        },
      });

      await expect(streamPromise).resolves.toBeUndefined();
      expect(events).toHaveLength(1);
      expect(cancelSpy).toHaveBeenCalled();
      expect(streamController).toBeDefined();
    });

    it("clears the connect timeout after validating the SSE response and keeps reading its body", async () => {
      vi.useFakeTimers();
      try {
        const controller = new AbortController();
        const onOpen = vi.fn();
        const onEvent = vi.fn();
        let body!: ReadableStreamDefaultController<Uint8Array>;
        const response = new Response(new ReadableStream<Uint8Array>({ start: (stream) => { body = stream; } }), {
          headers: { "content-type": "text/event-stream" },
        });
        const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response);
        const stream = streamBridgeEvents(DEFAULT_BRIDGE_URL, "token", "session", {
          connectTimeoutMs: 10, fetchImpl, signal: controller.signal, onOpen, onEvent,
        });
        await vi.advanceTimersByTimeAsync(100);
        expect(onOpen).toHaveBeenCalledOnce();
        expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
        body.enqueue(new TextEncoder().encode('data: {"seq":1,"sessionId":"session","type":"turn.failed","payload":{"code":"process_exited"}}\n\n'));
        body.close();
        await stream;
        expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ payload: { code: "process_exited" } }));
      } finally {
        vi.useRealTimers();
      }
    });

    it("times out a stalled SSE body, cancels the reader, and reports stream_disconnected", async () => {
      vi.useFakeTimers();
      try {
        const encoder = new TextEncoder();
        const cancel = vi.fn();
        let body!: ReadableStreamDefaultController<Uint8Array>;
        const response = new Response(new ReadableStream<Uint8Array>({
          start: (controller) => { body = controller; },
          cancel,
        }), { headers: { "content-type": "text/event-stream" } });
        const onEvent = vi.fn();
        const stream = streamBridgeEvents(DEFAULT_BRIDGE_URL, "token", "session", {
          readTimeoutMs: 30, fetchImpl: vi.fn().mockResolvedValue(response), onOpen: vi.fn(), onEvent,
        });
        const rejected = expect(stream).rejects.toMatchObject({ code: "stream_disconnected", status: 0 });
        await vi.advanceTimersByTimeAsync(20);
        body.enqueue(encoder.encode(": keepalive\n\n"));
        await vi.advanceTimersByTimeAsync(20);
        expect(cancel).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(20);
        await rejected;
        expect(cancel).toHaveBeenCalledOnce();
        expect(onEvent).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps an idle SSE stream open while keepalive comments arrive", async () => {
      vi.useFakeTimers();
      try {
        const encoder = new TextEncoder();
        let body!: ReadableStreamDefaultController<Uint8Array>;
        const response = new Response(new ReadableStream<Uint8Array>({
          start: (controller) => { body = controller; },
        }), { headers: { "content-type": "text/event-stream" } });
        const events: BridgeEvent[] = [];
        const stream = streamBridgeEvents(DEFAULT_BRIDGE_URL, "token", "session", {
          readTimeoutMs: 30, fetchImpl: vi.fn().mockResolvedValue(response), onOpen: vi.fn(),
          onEvent: (event) => events.push(event),
        });
        for (let keepalive = 0; keepalive < 3; keepalive += 1) {
          await vi.advanceTimersByTimeAsync(20);
          body.enqueue(encoder.encode(": keepalive\n\n"));
        }
        body.enqueue(encoder.encode('data: {"seq":1,"sessionId":"session","type":"turn.completed","payload":{"stopReason":"end_turn"}}\n\n'));
        body.close();
        await stream;
        expect(events).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("aborts a stalled error body within the connect timeout so replay can resume", async () => {
      vi.useFakeTimers();
      try {
        const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_url, init) => Promise.resolve(
          new Response(new ReadableStream<Uint8Array>({
            start(controller) {
              init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason), { once: true });
            },
          }), { status: 503 }),
        ));
        const stream = streamBridgeEvents(DEFAULT_BRIDGE_URL, "token", "session", {
          connectTimeoutMs: 10, fetchImpl, onOpen: vi.fn(), onEvent: vi.fn(),
        });
        const rejected = expect(stream).rejects.toMatchObject({ status: 503 });
        await vi.advanceTimersByTimeAsync(100);
        await rejected;
      } finally {
        vi.useRealTimers();
      }
    });

    it("requires an SSE media type before opening the stream", async () => {
      const onOpen = vi.fn();
      const onEvent = vi.fn();
      await expect(streamBridgeEvents(DEFAULT_BRIDGE_URL, "token", "session", {
        fetchImpl: vi.fn().mockResolvedValue(Response.json({ ok: true })), onOpen, onEvent,
      })).rejects.toMatchObject({ code: "protocol_mismatch" });
      expect(onOpen).not.toHaveBeenCalled();
      expect(onEvent).not.toHaveBeenCalled();
    });

    it("drops invalid or replayed envelopes and only emits controlled turn failure codes", async () => {
      const valid = { seq: 6, sessionId: "session", type: "message.delta", payload: { delta: "hello" } };
      const events = [
        { ...valid, seq: undefined },
        { ...valid, seq: 0 },
        { ...valid, seq: -1 },
        { ...valid, seq: Number.NaN },
        { ...valid, seq: 6.5 },
        { ...valid, sessionId: undefined },
        { ...valid, sessionId: " " },
        { ...valid, sessionId: "other-session" },
        { ...valid, type: undefined },
        { ...valid, type: "unrecognized" },
        { ...valid, seq: 5 },
        valid,
        valid,
        { ...valid, seq: 7, type: "turn.failed", payload: { code: "opaque-token-example", message: "untrusted details" } },
      ];
      const body = events.map((event) => `id: 6\nevent: message.delta\ndata: ${JSON.stringify(event)}\n\n`).join("");
      const onEvent = vi.fn();
      await streamBridgeEvents(DEFAULT_BRIDGE_URL, "token", "session", {
        fetchImpl: vi.fn().mockResolvedValue(new Response(body, { headers: { "content-type": "text/event-stream; charset=utf-8" } })),
        afterSeq: 5,
        onEvent,
      });
      expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
        { ...valid, timestamp: "" },
        { seq: 7, timestamp: "", sessionId: "session", type: "turn.failed", payload: { code: "unknown_error" } },
      ]);
    });

    it("never reports readiness when fetch returns after the stream was aborted", async () => {
      const pending = Promise.withResolvers<Response>();
      const abort = new AbortController();
      const onOpen = vi.fn();
      const fetchImpl = vi.fn<typeof fetch>().mockReturnValue(pending.promise);
      const stream = streamBridgeEvents(DEFAULT_BRIDGE_URL, "token", "session", {
        fetchImpl, signal: abort.signal, onOpen, onEvent: vi.fn(),
      });
      abort.abort();
      expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
      pending.resolve(new Response(createChunkedStream([]), { headers: { "content-type": "text/event-stream" } }));
      await stream;
      expect(onOpen).not.toHaveBeenCalled();
    });

    it("reports an unauthorized SSE response received after the stream is aborted", async () => {
      const pending = Promise.withResolvers<Response>();
      const abort = new AbortController();
      const cancel = vi.fn();
      const onOpen = vi.fn();
      const fetchImpl = vi.fn<typeof fetch>().mockReturnValue(pending.promise);
      const result = streamBridgeEvents(DEFAULT_BRIDGE_URL, "token", "session", {
        fetchImpl, signal: abort.signal, onOpen, onEvent: vi.fn(),
      }).catch((error: unknown) => error);

      abort.abort();
      expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
      pending.resolve(new Response(new ReadableStream({ cancel }), { status: 401 }));

      const error = await result;
      expect(error).toBeInstanceOf(BridgeClientError);
      expect(error).toMatchObject({ code: "unauthorized", status: 401 });
      expect(isBridgeAuthError(error)).toBe(true);
      expect(cancel).toHaveBeenCalledOnce();
      expect(onOpen).not.toHaveBeenCalled();
    });

    it("redacts bearer token if SSE endpoint returns non-2xx error echoing it", async () => {
      const secretToken = "tok_super_secret_987654";
      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "unauthorized",
            message: `Invalid token ${secretToken}`,
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
      );

      let caught: unknown;
      try {
        await streamBridgeEvents(DEFAULT_BRIDGE_URL, secretToken, "sess_1", {
          fetchImpl: fetchMock,
          onEvent: () => {},
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(BridgeClientError);
      expect((caught as BridgeClientError).status).toBe(401);
      expect((caught as BridgeClientError).message).not.toContain(secretToken);
    });
  });
});
