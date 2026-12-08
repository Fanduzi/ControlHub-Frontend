import { afterEach, describe, expect, it, vi } from "vitest";

const { cookiesMock } = vi.hoisted(() => ({
  cookiesMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

import { loadOperatorSessionConfig } from "@/lib/operator-session/config";
import { SESSION_COOKIE_NAME } from "@/lib/operator-session/constants";
import { sealSession } from "@/lib/operator-session/seal";
import { tryDirectServerFetch } from "@/lib/operator-session/server-fetch";

const ACTIVE_KEY_BASE64 = Buffer.from(
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  "hex",
).toString("base64");

function stubServerEnv() {
  vi.stubEnv("CONTROLHUB_BFF_SESSION_KEY", ACTIVE_KEY_BASE64);
  vi.stubEnv("CONTROLHUB_BFF_CONSOLE_ORIGIN", "http://localhost:3100");
  vi.stubEnv("CONTROLHUB_BFF_SECURE_COOKIES", "false");
  vi.stubEnv("CONTROLHUB_API_BASE_URL", "http://backend.internal:8080");
}

function makeSealedCookie(token = "direct-ssr-bearer") {
  const config = loadOperatorSessionConfig(process.env);
  if (!config.ok) throw new Error("config invalid");
  return sealSession({ token, role: "admin" }, config.value, Date.now());
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("tryDirectServerFetch (zero-loopback SSR)", () => {
  it("calls the backend directly with the unsealed Bearer token and no Cookie or proxy loopback", async () => {
    stubServerEnv();
    const sealed = makeSealedCookie("direct-ssr-bearer");
    cookiesMock.mockResolvedValue({
      get: (name: string) => (name === SESSION_COOKIE_NAME ? { value: sealed } : undefined),
    });

    const fetchMock = vi.fn<
      (url: string | URL, init?: RequestInit) => Promise<Response>
    >(async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await tryDirectServerFetch(
      "/overview/summary?environmentId=1",
      undefined,
      false,
    );

    expect(response?.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://backend.internal:8080/overview/summary?environmentId=1");
    expect(String(url)).not.toContain("/api/proxy");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer direct-ssr-bearer");
    expect(headers.get("cookie")).toBeNull();
  });

  it("returns 401 without calling backend when session cookie is missing or invalid", async () => {
    stubServerEnv();
    cookiesMock.mockResolvedValue({ get: () => undefined });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const missing = await tryDirectServerFetch("/resources", undefined, false);
    expect(missing?.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();

    cookiesMock.mockResolvedValue({ get: () => ({ value: "tampered.cookie" }) });
    const tampered = await tryDirectServerFetch("/resources", undefined, false);
    expect(tampered?.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses blocked BFF paths (/auth, /docs, traversal) with 404 without dialing backend", async () => {
    stubServerEnv();
    const sealed = makeSealedCookie();
    cookiesMock.mockResolvedValue({
      get: () => ({ value: sealed }),
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    for (const badPath of ["/auth/login", "/docs", "/openapi.yaml", "/../auth/login", "//evil.test/resources"]) {
      const res = await tryDirectServerFetch(badPath, undefined, false);
      expect(res?.status).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null outside Next.js request scope so unit tests fall back cleanly", async () => {
    stubServerEnv();
    cookiesMock.mockRejectedValue(new Error("outside request scope"));

    const res = await tryDirectServerFetch("/resources", undefined, false);
    expect(res).toBeNull();
  });
});
