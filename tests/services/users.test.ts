import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", () => ({
  apiClient: vi.fn(),
}));

import { apiClient } from "@/services/api-client";
import {
  changeOwnPassword,
  createManagedUser,
  disableOwnMfaTotp,
  enrollOwnMfaTotp,
  getOwnMfaTotpStatus,
  listManagedUsers,
  regenerateOwnMfaRecoveryCodes,
  resetManagedUserMfa,
  revokeManagedUserSessions,
  revokeOwnSessions,
  updateManagedUser,
  verifyOwnMfaTotp,
} from "@/services/users";

const mockApiClient = vi.mocked(apiClient);

describe("users service", () => {
  beforeEach(() => vi.clearAllMocks());

  it("encodes optional search, role, and status filters when listing managed users", async () => {
    await listManagedUsers();
    await listManagedUsers({ q: "  alice ", role: "editor", status: "active" });
    await listManagedUsers({ status: "all" });

    expect(mockApiClient.mock.calls).toEqual([
      ["/admin/users"],
      ["/admin/users?q=alice&role=editor&status=active"],
      ["/admin/users"],
    ]);
  });

  it("trims email and displayName on create without mutating password", async () => {
    await createManagedUser({
      email: "  New.User@Example.com ",
      displayName: "  New User  ",
      role: "editor",
      password: " SecretPass123! ",
    });

    expect(mockApiClient).toHaveBeenCalledWith("/admin/users", {
      method: "POST",
      body: JSON.stringify({
        email: "New.User@Example.com",
        displayName: "New User",
        role: "editor",
        password: " SecretPass123! ",
      }),
    });
  });

  it("sends only provided fields on partial update and calls session-revocation endpoints", async () => {
    await updateManagedUser(12, { displayName: "  Renamed  ", isActive: false });
    await revokeManagedUserSessions(12);
    await changeOwnPassword({
      currentPassword: "old-password-1",
      newPassword: "new-password-2",
    });
    await revokeOwnSessions({ currentPassword: "new-password-2" });

    expect(mockApiClient.mock.calls).toEqual([
      [
        "/admin/users/12",
        {
          method: "PATCH",
          body: JSON.stringify({ displayName: "Renamed", isActive: false }),
        },
      ],
      ["/admin/users/12/revoke-sessions", { method: "POST" }],
      [
        "/me/password",
        {
          method: "POST",
          body: JSON.stringify({
            currentPassword: "old-password-1",
            newPassword: "new-password-2",
          }),
        },
      ],
      [
        "/me/sessions/revoke-all",
        {
          method: "POST",
          body: JSON.stringify({ currentPassword: "new-password-2" }),
        },
      ],
    ]);
  });

  it("supports the viewer role across list filter, creation, and role updates", async () => {
    await listManagedUsers({ role: "viewer" });
    await createManagedUser({
      email: "viewer@example.com",
      displayName: "Read Only Viewer",
      role: "viewer",
      password: "ViewerPassword1!",
    });
    await updateManagedUser(15, { role: "viewer" });

    expect(mockApiClient.mock.calls).toEqual([
      ["/admin/users?role=viewer"],
      [
        "/admin/users",
        {
          method: "POST",
          body: JSON.stringify({
            email: "viewer@example.com",
            displayName: "Read Only Viewer",
            role: "viewer",
            password: "ViewerPassword1!",
          }),
        },
      ],
      [
        "/admin/users/15",
        {
          method: "PATCH",
          body: JSON.stringify({ role: "viewer" }),
        },
      ],
    ]);
  });

  it("calls self-service TOTP MFA and admin reset-mfa endpoints with trimmed codes and strict payloads", async () => {
    const controller = new AbortController();
    await getOwnMfaTotpStatus({ signal: controller.signal });
    await enrollOwnMfaTotp();
    await verifyOwnMfaTotp({ code: " 123456 " });
    await disableOwnMfaTotp({
      currentPassword: "CurrentPass1!",
      code: " 654321 ",
    });
    await regenerateOwnMfaRecoveryCodes({
      currentPassword: "CurrentPass1!",
      code: " 246810 ",
    });
    await resetManagedUserMfa(22);

    expect(mockApiClient.mock.calls).toEqual([
      ["/me/mfa/totp", { signal: controller.signal }],
      ["/me/mfa/totp/enroll", { method: "POST", body: JSON.stringify({}) }],
      [
        "/me/mfa/totp/verify",
        { method: "POST", body: JSON.stringify({ code: "123456" }) },
      ],
      [
        "/me/mfa/totp/disable",
        {
          method: "POST",
          body: JSON.stringify({
            currentPassword: "CurrentPass1!",
            code: "654321",
          }),
        },
      ],
      [
        "/me/mfa/totp/recovery-codes/regenerate",
        {
          method: "POST",
          body: JSON.stringify({
            currentPassword: "CurrentPass1!",
            code: "246810",
          }),
        },
      ],
      [
        "/admin/users/22/reset-mfa",
        { method: "POST", body: JSON.stringify({}) },
      ],
    ]);
  });
});
