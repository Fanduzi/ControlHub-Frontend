import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual("@/services/api-client");
  return { ...actual, apiClient: vi.fn() };
});

import { apiClient, ApiError } from "@/services/api-client";
import {
  killActiveQuery,
  listActiveQueries,
  MAX_KILL_REASON_LENGTH,
} from "@/services/active-queries";

const mockApiClient = vi.mocked(apiClient);

describe("active queries service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GETs /query-executions/active without init when no signal is given", async () => {
    mockApiClient.mockResolvedValueOnce({ items: [] });

    await expect(listActiveQueries()).resolves.toEqual({ items: [] });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/query-executions/active",
      undefined,
    );
  });

  it("forwards AbortSignal on listActiveQueries", async () => {
    mockApiClient.mockResolvedValueOnce({ items: [] });
    const controller = new AbortController();

    await listActiveQueries({ signal: controller.signal });

    expect(mockApiClient).toHaveBeenCalledWith("/query-executions/active", {
      signal: controller.signal,
    });
  });

  it("POSTs kill with URL-encoded activeId and omits empty or whitespace reason", async () => {
    const response = {
      activeId: "act/1:2",
      status: "cancel_requested" as const,
      killedByUserId: 7,
      killedAt: "2026-12-06T12:00:00Z",
    };
    mockApiClient.mockResolvedValueOnce(response);
    mockApiClient.mockResolvedValueOnce(response);

    await expect(killActiveQuery("act/1:2")).resolves.toEqual(response);
    await killActiveQuery("act/1:2", "   \t\n  ");

    for (const [path, init] of mockApiClient.mock.calls) {
      expect(path).toBe("/query-executions/active/act%2F1%3A2/kill");
      expect((init as RequestInit).method).toBe("POST");
      expect(JSON.parse((init as RequestInit).body as string)).toEqual({});
    }
  });

  it("trims reason, caps at 200 code points, and forwards AbortSignal on kill", async () => {
    mockApiClient.mockResolvedValueOnce({
      activeId: "act-42",
      status: "cancel_requested",
      killedByUserId: 1,
      killedAt: "2026-12-06T12:00:00Z",
    });
    const controller = new AbortController();
    const oversized = `  ${"🚀".repeat(MAX_KILL_REASON_LENGTH + 15)}  `;

    await killActiveQuery("act-42", oversized, { signal: controller.signal });

    const [path, init] = mockApiClient.mock.calls[0]!;
    expect(path).toBe("/query-executions/active/act-42/kill");
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).signal).toBe(controller.signal);
    const body = JSON.parse((init as RequestInit).body as string) as {
      reason?: string;
    };
    expect(Array.from(body.reason ?? "")).toHaveLength(MAX_KILL_REASON_LENGTH);
    expect(body.reason).toBe("🚀".repeat(MAX_KILL_REASON_LENGTH));
  });

  it("propagates ApiError unchanged so callers distinguish 404 and controlled errors", async () => {
    const notFound = new ApiError(404, "not found", undefined, "not_found");
    mockApiClient.mockRejectedValueOnce(notFound);

    await expect(killActiveQuery("act-gone", "cleanup")).rejects.toBe(notFound);
  });
});
