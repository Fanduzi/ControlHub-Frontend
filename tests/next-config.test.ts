import { describe, expect, it } from "vitest";

import nextConfig from "@/next.config";

describe("next.config baseline security headers", () => {
  it("applies defensive response headers across all routes", async () => {
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();
    const catchAll = rules.find((rule) => rule.source === "/:path*");
    expect(catchAll).toBeDefined();

    const headerMap = new Map(
      (catchAll?.headers ?? []).map((entry) => [entry.key, entry.value]),
    );
    expect(headerMap.get("X-Frame-Options")).toBe("DENY");
    expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headerMap.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headerMap.get("Permissions-Policy")).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(headerMap.get("Content-Security-Policy")).toBe(
      "frame-ancestors 'none'",
    );
  });
});
