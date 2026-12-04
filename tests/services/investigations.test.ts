import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/services/api-client";
import {
  getInvestigation,
  listInvestigations,
  rerunInvestigation,
  saveInvestigation,
} from "@/services/investigations";

const { apiClientMock } = vi.hoisted(() => ({ apiClientMock: vi.fn() }));

vi.mock("@/services/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/api-client")>()),
  apiClient: apiClientMock,
}));

describe("investigations service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("lists all investigations without a scope query by default or for scope=all", async () => {
    apiClientMock.mockResolvedValue({ items: [] });

    await listInvestigations();
    await listInvestigations("all");

    expect(apiClientMock).toHaveBeenNthCalledWith(1, "/investigations");
    expect(apiClientMock).toHaveBeenNthCalledWith(2, "/investigations");
  });

  it("passes scope=personal and scope=shared when filtering investigations", async () => {
    apiClientMock.mockResolvedValue({ items: [] });

    await listInvestigations("personal");
    await listInvestigations("shared");

    expect(apiClientMock).toHaveBeenNthCalledWith(1, "/investigations?scope=personal");
    expect(apiClientMock).toHaveBeenNthCalledWith(2, "/investigations?scope=shared");
  });

  it("fetches a single investigation and returns null on 404", async () => {
    const run = { id: 42 };
    apiClientMock.mockResolvedValueOnce(run);
    await expect(getInvestigation(42)).resolves.toEqual(run);
    expect(apiClientMock).toHaveBeenCalledWith("/investigations/42");

    apiClientMock.mockRejectedValueOnce(new ApiError(404, "not found"));
    await expect(getInvestigation(999)).resolves.toBeNull();

    apiClientMock.mockRejectedValueOnce(new ApiError(500, "boom"));
    await expect(getInvestigation(500)).rejects.toMatchObject({ status: 500 });
  });

  it("reruns an investigation with empty, string, or structured request body", async () => {
    apiClientMock.mockResolvedValue({ id: 77 });

    await rerunInvestigation(12);
    await rerunInvestigation(12, "updated note");
    await rerunInvestigation(12, { conclusion: "shared follow-up", visibility: "shared" });

    expect(apiClientMock).toHaveBeenNthCalledWith(1, "/investigations/12/rerun", {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(apiClientMock).toHaveBeenNthCalledWith(2, "/investigations/12/rerun", {
      method: "POST",
      body: JSON.stringify({ conclusion: "updated note" }),
    });
    expect(apiClientMock).toHaveBeenNthCalledWith(3, "/investigations/12/rerun", {
      method: "POST",
      body: JSON.stringify({ conclusion: "shared follow-up", visibility: "shared" }),
    });
  });

  it("saves an investigation with visibility", async () => {
    apiClientMock.mockResolvedValue({ id: 10 });

    await saveInvestigation(101, {
      deployment: "orders-1",
      conclusion: "confirmed",
      visibility: "shared",
      evidence: {},
      captureToken: "tok",
    });

    expect(apiClientMock).toHaveBeenCalledWith("/resources/101/investigations", {
      method: "POST",
      body: JSON.stringify({
        deployment: "orders-1",
        conclusion: "confirmed",
        visibility: "shared",
        evidence: {},
        captureToken: "tok",
      }),
    });
  });
});
