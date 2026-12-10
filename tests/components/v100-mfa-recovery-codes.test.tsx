import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const routerPush = vi.fn();

vi.mock("@/lib/router", async () => {
  const actual = await vi.importActual("@/lib/router");
  return {
    ...actual,
    useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  };
});

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/services/users", async () => {
  const actual = await vi.importActual("@/services/users");
  return {
    ...actual,
    getOwnMfaTotpStatus: vi.fn(),
    enrollOwnMfaTotp: vi.fn(),
    verifyOwnMfaTotp: vi.fn(),
    disableOwnMfaTotp: vi.fn(),
    regenerateOwnMfaRecoveryCodes: vi.fn(),
  };
});

import LoginPage from "@/app/login/page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { AccountMfaSection } from "@/components/settings/account-mfa-section";
import {
  buildRecoveryCodesTxtContent,
  RECOVERY_CODES_DOWNLOAD_FILENAME,
} from "@/components/settings/mfa-recovery-codes-dialog";
import { copyToClipboard } from "@/lib/clipboard";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  enrollOwnMfaTotp,
  getOwnMfaTotpStatus,
  regenerateOwnMfaRecoveryCodes,
  verifyOwnMfaTotp,
} from "@/services/users";

const mockCopyToClipboard = vi.mocked(copyToClipboard);
const mockGetMfaStatus = vi.mocked(getOwnMfaTotpStatus);
const mockEnrollMfa = vi.mocked(enrollOwnMfaTotp);
const mockVerifyMfa = vi.mocked(verifyOwnMfaTotp);
const mockRegenerateRecoveryCodes = vi.mocked(regenerateOwnMfaRecoveryCodes);

const SAMPLE_CODES = [
  "AAAAA-11111",
  "BBBBB-22222",
  "CCCCC-33333",
  "DDDDD-44444",
  "EEEEE-55555",
  "FFFFF-66666",
  "GGGGG-77777",
  "HHHHH-88888",
];

const FRESH_CODES = [
  "JKLMN-99991",
  "PQRST-99992",
  "UVWXY-99993",
  "ZABCD-99994",
  "EFGHJ-99995",
  "KLMNP-99996",
  "QRSTU-99997",
  "VWXYZ-99998",
];

function wrapWithProviders(ui: React.ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <MemoryRouter>
          <AppNavigationProvider>
            <OperatorSessionProvider
              initialIdentity={{
                email: "operator@example.com",
                displayName: "Operator",
                role: "editor",
              }}
            >
              {ui}
            </OperatorSessionProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.0.0 TOTP Recovery Codes UX", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    mockCopyToClipboard.mockResolvedValue(true);
    window.history.replaceState({}, "", "/login");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reveals 8 recovery codes once on TOTP verify with copy, .txt download, and acknowledgement gate", async () => {
    const user = userEvent.setup();

    mockGetMfaStatus.mockResolvedValueOnce({
      enabled: false,
      enrolledAt: null,
      verifiedAt: null,
      recoveryCodesRemaining: 0,
    });
    mockEnrollMfa.mockResolvedValueOnce({
      secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
      otpauthUrl:
        "otpauth://totp/ControlHub:operator%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=ControlHub",
      issuer: "ControlHub",
      account: "operator@example.com",
      enrolledAt: "2026-12-10T01:00:00Z",
    });
    mockVerifyMfa.mockResolvedValueOnce({
      enabled: true,
      enrolledAt: "2026-12-10T01:00:00Z",
      verifiedAt: "2026-12-10T01:01:00Z",
      recoveryCodesRemaining: 8,
      recoveryCodes: SAMPLE_CODES,
    });

    let capturedBlob: Blob | null = null;
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((obj: Blob | MediaSource) => {
        capturedBlob = obj as Blob;
        return "blob:recovery-codes-test";
      });
    const revokeObjectUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    wrapWithProviders(<AccountMfaSection />);

    expect(await screen.findByTestId("mfa-status-badge")).toHaveTextContent(
      "Not enabled",
    );
    expect(screen.queryByTestId("mfa-recovery-codes-remaining-badge")).toBeNull();

    await user.click(screen.getByTestId("mfa-enroll-button"));
    await user.type(await screen.findByTestId("mfa-verify-code-input"), "123456");
    await user.click(screen.getByTestId("mfa-verify-submit"));

    const revealDialog = await screen.findByTestId("mfa-recovery-codes-dialog");
    expect(revealDialog).toBeInTheDocument();
    expect(
      within(revealDialog).getByTestId("mfa-recovery-codes-warning"),
    ).toHaveTextContent(
      "Shown once only. Store these codes in a password manager or offline safe.",
    );

    const codeItems = within(revealDialog)
      .getByTestId("mfa-recovery-codes-list")
      .querySelectorAll("li");
    expect(codeItems).toHaveLength(8);
    expect(Array.from(codeItems).map((item) => item.textContent)).toEqual(
      SAMPLE_CODES,
    );

    // Copy all copies newline-separated codes and confirms visually.
    await user.click(within(revealDialog).getByTestId("mfa-recovery-codes-copy"));
    expect(mockCopyToClipboard).toHaveBeenCalledWith(SAMPLE_CODES.join("\n"));
    expect(
      await within(revealDialog).findByRole("button", { name: "Copied" }),
    ).toBeInTheDocument();

    // Download .txt generates a client-side Blob download without network requests.
    await user.click(
      within(revealDialog).getByTestId("mfa-recovery-codes-download"),
    );
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:recovery-codes-test");
    expect(capturedBlob).toBeInstanceOf(Blob);
    expect(RECOVERY_CODES_DOWNLOAD_FILENAME).toBe(
      "controlhub-recovery-codes.txt",
    );
    expect(buildRecoveryCodesTxtContent(SAMPLE_CODES)).toContain("AAAAA-11111");
    expect(buildRecoveryCodesTxtContent(SAMPLE_CODES)).toContain("HHHHH-88888");

    // Done button stays gated until acknowledgement checkbox is checked.
    const doneButton = within(revealDialog).getByTestId(
      "mfa-recovery-codes-done",
    );
    expect(doneButton).toBeDisabled();
    await user.click(within(revealDialog).getByTestId("mfa-recovery-codes-ack"));
    expect(doneButton).toBeEnabled();
    await user.click(doneButton);

    await waitFor(() => {
      expect(screen.queryByTestId("mfa-recovery-codes-dialog")).toBeNull();
    });

    const badge = screen.getByTestId("mfa-recovery-codes-remaining-badge");
    expect(badge).toHaveTextContent("Recovery codes: 8 / 8 remaining");
    expect(badge).toHaveAttribute("data-tone", "normal");
  });

  it("shows warning tone when <= 2 recovery codes remain and handles regenerate errors + success", async () => {
    const user = userEvent.setup();

    mockGetMfaStatus.mockResolvedValueOnce({
      enabled: true,
      enrolledAt: "2026-12-10T01:00:00Z",
      verifiedAt: "2026-12-10T01:01:00Z",
      recoveryCodesRemaining: 2,
    });
    mockRegenerateRecoveryCodes
      .mockRejectedValueOnce(
        new ApiError(403, "wrong password", undefined, "invalid_credentials"),
      )
      .mockRejectedValueOnce(
        new ApiError(400, "replayed totp", undefined, "invalid_mfa_code"),
      )
      .mockResolvedValueOnce({
        recoveryCodes: FRESH_CODES,
        recoveryCodesRemaining: 8,
      });

    wrapWithProviders(<AccountMfaSection />);

    const badge = await screen.findByTestId("mfa-recovery-codes-remaining-badge");
    expect(badge).toHaveTextContent("Recovery codes: 2 / 8 remaining");
    expect(badge).toHaveAttribute("data-tone", "warning");

    await user.click(screen.getByTestId("mfa-regenerate-recovery-button"));
    const regenDialog = await screen.findByTestId("mfa-regenerate-dialog");

    // Client-side validation for missing password.
    await user.click(within(regenDialog).getByTestId("mfa-regenerate-confirm"));
    expect(
      within(regenDialog).getByText("Enter your current password."),
    ).toBeInTheDocument();

    // 403 invalid_credentials shows localized password error inline without closing.
    await user.type(
      within(regenDialog).getByTestId("mfa-regenerate-password-input"),
      "WrongPass!",
    );
    await user.type(
      within(regenDialog).getByTestId("mfa-regenerate-code-input"),
      "123456",
    );
    await user.click(within(regenDialog).getByTestId("mfa-regenerate-confirm"));
    expect(
      await within(regenDialog).findByText("Current password is incorrect."),
    ).toBeInTheDocument();

    // 400 invalid_mfa_code shows localized MFA error inline without closing.
    await user.clear(
      within(regenDialog).getByTestId("mfa-regenerate-password-input"),
    );
    await user.type(
      within(regenDialog).getByTestId("mfa-regenerate-password-input"),
      "CorrectPass1!",
    );
    await user.click(within(regenDialog).getByTestId("mfa-regenerate-confirm"));
    expect(
      await within(regenDialog).findByText(/invalid or has already been used/i),
    ).toBeInTheDocument();

    // Valid password + fresh TOTP code regenerates codes, resets badge, and opens reveal dialog.
    await user.clear(within(regenDialog).getByTestId("mfa-regenerate-code-input"));
    await user.type(
      within(regenDialog).getByTestId("mfa-regenerate-code-input"),
      "654321",
    );
    await user.click(within(regenDialog).getByTestId("mfa-regenerate-confirm"));

    await waitFor(() => {
      expect(mockRegenerateRecoveryCodes).toHaveBeenLastCalledWith({
        currentPassword: "CorrectPass1!",
        code: "654321",
      });
    });

    const revealDialog = await screen.findByTestId("mfa-recovery-codes-dialog");
    expect(within(revealDialog).getByText("JKLMN-99991")).toBeInTheDocument();
    expect(within(revealDialog).getByText("VWXYZ-99998")).toBeInTheDocument();

    await user.click(within(revealDialog).getByTestId("mfa-recovery-codes-ack"));
    await user.click(within(revealDialog).getByTestId("mfa-recovery-codes-done"));

    await waitFor(() => {
      expect(screen.queryByTestId("mfa-recovery-codes-dialog")).toBeNull();
    });
    expect(
      screen.getByTestId("mfa-recovery-codes-remaining-badge"),
    ).toHaveTextContent("Recovery codes: 8 / 8 remaining");
    expect(
      screen.getByTestId("mfa-recovery-codes-remaining-badge"),
    ).toHaveAttribute("data-tone", "normal");
  });

  it("toggles LoginPage MFA challenge to recoveryCode (without totpCode), retries invalid_mfa_code, and signs in", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/auth-methods")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ local: true, oidc: { enabled: false } }),
        };
      }
      const parsed = JSON.parse(String(init?.body ?? "{}")) as {
        email?: string;
        password?: string;
        totpCode?: string;
        recoveryCode?: string;
      };
      if (!parsed.totpCode && !parsed.recoveryCode) {
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: "mfa_required", message: "mfa-required" }),
        };
      }
      if (parsed.recoveryCode === "USED1-CODE1") {
        return {
          ok: false,
          status: 401,
          json: async () => ({
            error: "invalid_mfa_code",
            message: "invalid-mfa-code",
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          email: parsed.email,
          displayName: "Recovered Operator",
          role: "editor",
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <LoginPage />
      </IntlProvider>,
    );

    await user.type(screen.getByLabelText("Email"), "mfa@example.com");
    await user.type(screen.getByLabelText("Password"), "StrongPass1!");
    await user.click(screen.getByRole("button", { name: "Enter console" }));

    // Default MFA mode is 6-digit authenticator code with recovery toggle visible.
    expect(await screen.findByTestId("login-totp-input")).toBeInTheDocument();
    const toggle = screen.getByTestId("login-mfa-method-toggle");
    expect(toggle).toHaveTextContent("Use a recovery code");

    // Switch to recovery code mode.
    await user.click(toggle);
    const recoveryInput = await screen.findByTestId("login-recovery-input");
    expect(recoveryInput).toBeInTheDocument();
    expect(screen.queryByTestId("login-totp-input")).toBeNull();
    expect(toggle).toHaveTextContent("Use authenticator app code");

    // Empty submission shows validation error without firing a request.
    await user.click(screen.getByRole("button", { name: "Verify and sign in" }));
    expect(
      screen.getByText("Enter a one-time recovery code."),
    ).toBeInTheDocument();

    // Invalid / already-used recovery code keeps recovery mode and clears input.
    await user.type(recoveryInput, "USED1-CODE1");
    await user.click(screen.getByRole("button", { name: "Verify and sign in" }));
    expect(
      await screen.findByText(/Invalid or already-used recovery code/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId("login-recovery-input")).toHaveValue("");

    // Valid recovery code submits recoveryCode ONLY (no totpCode) and navigates to /overview.
    await user.type(screen.getByTestId("login-recovery-input"), "AAAAA-11111");
    await user.click(screen.getByRole("button", { name: "Verify and sign in" }));

    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/overview"));
    const loginCalls = fetchMock.mock.calls.filter(
      ([url]) => url === "/api/operator-session",
    );
    expect(loginCalls).toHaveLength(3);
    const finalPayload = JSON.parse(String(loginCalls[2]![1]?.body)) as Record<
      string,
      unknown
    >;
    expect(finalPayload).toEqual({
      email: "mfa@example.com",
      password: "StrongPass1!",
      recoveryCode: "AAAAA-11111",
    });
    expect("totpCode" in finalPayload).toBe(false);
  });

  it("resets recovery mode back to authenticator default when switching back or changing account", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("/auth-methods")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ local: true, oidc: { enabled: false } }),
          };
        }
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: "mfa_required", message: "mfa-required" }),
        };
      }),
    );

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <LoginPage />
      </IntlProvider>,
    );

    await user.type(screen.getByLabelText("Email"), "mfa@example.com");
    await user.type(screen.getByLabelText("Password"), "StrongPass1!");
    await user.click(screen.getByRole("button", { name: "Enter console" }));

    await screen.findByTestId("login-totp-input");
    await user.click(screen.getByTestId("login-mfa-method-toggle"));
    expect(await screen.findByTestId("login-recovery-input")).toBeInTheDocument();

    // Toggle back to authenticator app code.
    await user.click(screen.getByTestId("login-mfa-method-toggle"));
    expect(await screen.findByTestId("login-totp-input")).toBeInTheDocument();

    // Switch to recovery mode then click "Use a different account" resets cleanly.
    await user.click(screen.getByTestId("login-mfa-method-toggle"));
    expect(await screen.findByTestId("login-recovery-input")).toBeInTheDocument();
    await user.click(screen.getByTestId("login-mfa-back"));
    expect(screen.queryByTestId("login-mfa-challenge")).toBeNull();
  });
});
