import { resolveBffBackendBaseUrl } from "@/lib/operator-session/backend";
import { loadOperatorSessionConfig } from "@/lib/operator-session/config";
import { SESSION_COOKIE_NAME } from "@/lib/operator-session/constants";
import { unsealSession } from "@/lib/operator-session/seal";

const BLOCKED_PATH_PREFIXES = new Set(["auth", "docs", "openapi.yaml"]);

function buildDirectBackendUrl(path: string): URL | null {
  if (!path.startsWith("/") || path.startsWith("//")) {
    return null;
  }
  const base = new URL(resolveBffBackendBaseUrl());
  const target = new URL(path, base);
  if (target.origin !== base.origin) {
    return null;
  }
  const rawPath = path.split("?")[0]?.split("#")[0] ?? "";
  const segments = rawPath.split("/").filter(Boolean);
  if (segments.length === 0) {
    return null;
  }
  for (const segment of segments) {
    if (segment === "." || segment === ".." || /[\\\0]/.test(segment)) {
      return null;
    }
  }
  const head = target.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
  if (head.length === 0 || BLOCKED_PATH_PREFIXES.has(head)) {
    return null;
  }
  return target;
}

function syntheticJsonResponse(status: number, error: string, message: string): Response {
  return new Response(JSON.stringify({ error, message }), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}

/**
 * Direct server-side backend fetch for Next.js RSC/SSR renders.
 *
 * Unseals the HttpOnly Operator Session cookie in-process and calls the Go
 * backend directly with the server-held Bearer credential — eliminating the
 * localhost HTTP self-loopback through `/api/proxy` while enforcing the same
 * blocked-path and session-unsealing boundaries.
 *
 * Returns `null` when invoked outside a Next.js request scope (e.g. Vitest
 * unit tests) or when BFF session configuration is absent, allowing callers to
 * fall back to standard fetch handling.
 */
export async function tryDirectServerFetch(
  path: string,
  init: RequestInit | undefined,
  isMultipart: boolean,
): Promise<Response | null> {
  let cookieStore: Awaited<ReturnType<typeof import("next/headers")["cookies"]>>;
  try {
    const { cookies } = await import("next/headers");
    cookieStore = await cookies();
  } catch {
    return null;
  }

  const config = loadOperatorSessionConfig();
  if (!config.ok) {
    return null;
  }

  const target = buildDirectBackendUrl(path);
  if (!target) {
    return syntheticJsonResponse(404, "not_found", "not-found");
  }

  const sealed = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!sealed) {
    return syntheticJsonResponse(401, "unauthorized", "unauthorized");
  }

  const unsealed = unsealSession(sealed, config.value, Date.now());
  if (!unsealed.ok) {
    return syntheticJsonResponse(401, "unauthorized", "unauthorized");
  }

  const headers = new Headers(init?.headers);
  if (!isMultipart && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  headers.delete("cookie");
  headers.set("authorization", `Bearer ${unsealed.payload.token}`);

  return fetch(target, {
    ...init,
    headers,
    cache: "no-store",
    redirect: "manual",
  });
}
