import { IntlProvider } from "use-intl";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/users", async () => {
  const actual = await vi.importActual("@/services/users");
  return {
    ...actual,
    changeOwnPassword: vi.fn(),
    revokeOwnSessions: vi.fn(),
    getOwnMfaTotpStatus: vi.fn(),
  };
});

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { AccountSecuritySection } from "@/components/settings/account-security-section";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  changeOwnPassword,
  getOwnMfaTotpStatus,
  revokeOwnSessions,
} from "@/services/users";

const mockChangePassword = vi.mocked(changeOwnPassword);
const mockRevokeOwnSessions = vi.mocked(revokeOwnSessions);
const mockGetOwnMfaTotpStatus = vi.mocked(getOwnMfaTotpStatus);

function renderSection() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <OperatorSessionProvider
        initialIdentity={{
          email: "editor@example.com",
          displayName: "Editor User",
          role: "editor",
        }}
      >
        <AccountSecuritySection />
      </OperatorSessionProvider>
    </IntlProvider>,
  );
}

describe("AccountSecuritySection", () => {
  const replaceMock = vi.fn();
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOwnMfaTotpStatus.mockResolvedValue({
      enabled: false,
      enrolledAt: null,
      verifiedAt: null,
    });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        origin: "http://localhost:3000",
        href: "http://localhost:3000/settings",
        replace: replaceMock,
      },
    });
  });

  it("shows inline error on wrong current password without signing out", async () => {
    const user = userEvent.setup();
    mockChangePassword.mockRejectedValueOnce(
      new ApiError(403, "invalid credentials", undefined, "invalid_credentials"),
    );

    renderSection();
    expect(screen.getByText("editor@example.com")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Change password" }));
    await user.type(screen.getByLabelText("Current password"), "wrongpass1");
    await user.type(screen.getByLabelText("New password"), "newpassword123");
    await user.type(
      screen.getByLabelText("Confirm new password"),
      "newpassword123",
    );
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(
      await screen.findByText("Current password is incorrect."),
    ).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("updates password, clears BFF session, and redirects to login with password-changed reason", async () => {
    const user = userEvent.setup();
    mockChangePassword.mockResolvedValueOnce({
      status: "password_changed",
      sessionsRevoked: true,
    });

    renderSection();
    await user.click(screen.getByRole("button", { name: "Change password" }));
    await user.type(screen.getByLabelText("Current password"), "oldpassword1");
    await user.type(screen.getByLabelText("New password"), "newpassword123");
    await user.type(
      screen.getByLabelText("Confirm new password"),
      "newpassword123",
    );
    await user.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() => {
      expect(mockChangePassword).toHaveBeenCalledWith({
        currentPassword: "oldpassword1",
        newPassword: "newpassword123",
      });
      expect(fetchMock).toHaveBeenCalledWith("/api/operator-session", {
        method: "DELETE",
        cache: "no-store",
      });
      expect(replaceMock).toHaveBeenCalledWith(
        "http://localhost:3000/login?reason=password-changed",
      );
    });
  });

  it("revokes all own sessions and redirects with sessions-revoked reason", async () => {
    const user = userEvent.setup();
    mockRevokeOwnSessions.mockResolvedValueOnce({
      status: "revoked",
      sessionsRevoked: true,
    });

    renderSection();
    await user.click(
      screen.getByRole("button", { name: "Sign out all sessions" }),
    );
    await user.type(screen.getByLabelText("Current password"), "oldpassword1");
    const submitButtons = screen.getAllByRole("button", {
      name: "Sign out all sessions",
    });
    await user.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(mockRevokeOwnSessions).toHaveBeenCalledWith({
        currentPassword: "oldpassword1",
      });
      expect(replaceMock).toHaveBeenCalledWith(
        "http://localhost:3000/login?reason=sessions-revoked",
      );
    });
  });
});
