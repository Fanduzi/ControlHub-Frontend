import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", () => ({
  apiClient: vi.fn(),
}));

import { apiClient } from "@/services/api-client";
import {
  createMachinePrincipal,
  listMachinePrincipals,
  revokeMachineCredential,
  rotateMachineCredential,
  listOwnMachinePrincipals, createOwnMachinePrincipal, revokeOwnMachineCredential,
} from "@/services/machine-principals";

const mockApiClient = vi.mocked(apiClient);

function bodyOfCall(): Record<string, unknown> {
  const init = mockApiClient.mock.calls[0]?.[1] as RequestInit | undefined;
  expect(init?.body).toEqual(expect.any(String));
  return JSON.parse(init!.body as string) as Record<string, unknown>;
}

describe("machine-principal service", () => {
  beforeEach(() => vi.clearAllMocks());

  it("routes personal operations only through /me with caller-independent request data", async () => {
    await listOwnMachinePrincipals();
    await createOwnMachinePrincipal({ name: "local client", lifetimeDays: 90 });
    await createOwnMachinePrincipal({
      name: "copilot client",
      lifetimeDays: 30,
      scopes: ["governed-select", "investigations:read", "investigations:draft"],
    });
    await revokeOwnMachineCredential(8);
    expect(mockApiClient.mock.calls).toEqual([
      ["/me/machine-principals"],
      ["/me/machine-principals", { method: "POST", body: JSON.stringify({ name: "local client", lifetimeDays: 90 }) }],
      [
        "/me/machine-principals",
        {
          method: "POST",
          body: JSON.stringify({
            name: "copilot client",
            lifetimeDays: 30,
            scopes: ["governed-select", "investigations:read", "investigations:draft"],
          }),
        },
      ],
      ["/me/machine-credentials/8/revoke", { method: "POST" }],
    ]);
  });

  it("lists principals through the admin endpoint", async () => {
    const safeList = { items: [{
      id: 7,
      name: "inventory-agent",
      createdByUserId: 1,
      createdAt: "2026-08-30T12:00:00.000Z",
      credentials: [{
        id: 8,
        createdAt: "2026-08-30T12:00:00.000Z",
        expiresAt: "2026-09-29T12:00:00.000Z",
        lastUsedAt: null,
        revokedAt: null,
      }],
    }] };
    mockApiClient.mockResolvedValueOnce(safeList);

    await expect(listMachinePrincipals()).resolves.toEqual(safeList);
    expect(mockApiClient).toHaveBeenCalledWith("/admin/machine-principals");
    expect(JSON.stringify(safeList)).not.toMatch(/secret|lookup|hash/i);
  });

  it("creates with only the backend-supported fields", async () => {
    mockApiClient.mockResolvedValueOnce({
      principal: { id: 7, name: "inventory-agent" },
      credential: { id: 8, scopes: ["inventory:read"] },
      secret: "one-time-secret",
    });

    await createMachinePrincipal({
      name: "inventory-agent",
      scopes: ["inventory:read"],
      expiresAt: "2026-09-29T12:00:00.000Z",
      actorUserId: 99,
    } as never);

    expect(mockApiClient).toHaveBeenCalledWith("/admin/machine-principals", {
      method: "POST",
      body: JSON.stringify({
        name: "inventory-agent",
        scopes: ["inventory:read"],
        expiresAt: "2026-09-29T12:00:00.000Z",
      }),
    });
    expect(bodyOfCall()).not.toHaveProperty("actorUserId");
  });

  it("rotates and revokes a credential by credential id", async () => {
    mockApiClient.mockResolvedValueOnce({ secret: "rotated-secret" });
    await rotateMachineCredential(8, {
      scopes: ["audit:read", "inventory:read"],
      expiresAt: "2026-09-29T12:00:00.000Z",
    });

    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/machine-credentials/8/rotate",
      {
        method: "POST",
        body: JSON.stringify({
          scopes: ["audit:read", "inventory:read"],
          expiresAt: "2026-09-29T12:00:00.000Z",
        }),
      },
    );

    mockApiClient.mockResolvedValueOnce(undefined);
    await revokeMachineCredential(8);
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/admin/machine-credentials/8/revoke",
      { method: "POST" },
    );
  });
});
