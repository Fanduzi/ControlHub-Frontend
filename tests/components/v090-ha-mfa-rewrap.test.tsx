import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routerPush = vi.fn();
const roleState = { isAdmin: true as boolean | null };

vi.mock("@/lib/router", async () => {
  const actual = await vi.importActual("@/lib/router");
  return {
    ...actual,
    useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  };
});

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/services/query-credentials", async () => {
  const actual = await vi.importActual("@/services/query-credentials");
  return {
    ...actual,
    listManagedCredentialSecrets: vi.fn(),
    rewrapManagedCredentialSecrets: vi.fn(),
  };
});

vi.mock("@/services/users", async () => {
  const actual = await vi.importActual("@/services/users");
  return {
    ...actual,
    getOwnMfaTotpStatus: vi.fn(),
    enrollOwnMfaTotp: vi.fn(),
    verifyOwnMfaTotp: vi.fn(),
    disableOwnMfaTotp: vi.fn(),
    listManagedUsers: vi.fn(),
    resetManagedUserMfa: vi.fn(),
  };
});

vi.mock("@/services/diagnostics", async () => {
  const actual = await vi.importActual("@/services/diagnostics");
  return {
    ...actual,
    fetchSystemDiagnostics: vi.fn(),
  };
});

import LoginPage from "@/app/login/page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { AccountMfaSection } from "@/components/settings/account-mfa-section";
import { ManagedVaultSecretsSection } from "@/components/settings/query-credentials/managed-vault-secrets";
import { SystemDiagnosticsSection } from "@/components/settings/system-diagnostics-section";
import { UserManagementPage } from "@/components/settings/user-management-page";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import { fetchSystemDiagnostics } from "@/services/diagnostics";
import {
  listManagedCredentialSecrets,
  rewrapManagedCredentialSecrets,
} from "@/services/query-credentials";
import {
  disableOwnMfaTotp,
  enrollOwnMfaTotp,
  getOwnMfaTotpStatus,
  listManagedUsers,
  resetManagedUserMfa,
  verifyOwnMfaTotp,
} from "@/services/users";
import type { ManagedUser } from "@/types/user-admin";

const mockListSecrets = vi.mocked(listManagedCredentialSecrets);
const mockRewrapSecrets = vi.mocked(rewrapManagedCredentialSecrets);
const mockGetMfaStatus = vi.mocked(getOwnMfaTotpStatus);
const mockEnrollMfa = vi.mocked(enrollOwnMfaTotp);
const mockVerifyMfa = vi.mocked(verifyOwnMfaTotp);
const mockDisableMfa = vi.mocked(disableOwnMfaTotp);
const mockListUsers = vi.mocked(listManagedUsers);
const mockResetUserMfa = vi.mocked(resetManagedUserMfa);
const mockFetchDiagnostics = vi.mocked(fetchSystemDiagnostics);

function wrapWithProviders(
  ui: React.ReactNode,
  role: "admin" | "editor" | "viewer" = "admin",
) {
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
                email: `${role}@example.com`,
                displayName: "Operator",
                role,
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

describe("v0.9.0 Vault Rewrap, TOTP MFA, Admin MFA Reset, and Workbook Engine Diagnostics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    roleState.isAdmin = true;
    window.history.replaceState({}, "", "/login");
  });

  it("shows mixed key badge and rewraps all managed vault secrets with summary banner", async () => {
    const user = userEvent.setup();
    const onSecretsChanged = vi.fn();

    mockListSecrets
      .mockResolvedValueOnce({
        items: [
          {
            credentialRef: "ORDER_MYSQL_RO",
            keyId: "k1",
            updatedByUserId: 1,
            rotatedAt: "2026-12-09T10:00:00Z",
            createdAt: "2026-12-09T10:00:00Z",
            updatedAt: "2026-12-09T10:00:00Z",
            hasEnvFallback: false,
          },
          {
            credentialRef: "BILLING_PG_RO",
            keyId: "k2",
            updatedByUserId: 1,
            rotatedAt: "2026-12-10T10:00:00Z",
            createdAt: "2026-12-10T10:00:00Z",
            updatedAt: "2026-12-10T10:00:00Z",
            hasEnvFallback: true,
          },
        ],
      })
      .mockResolvedValueOnce({
        items: [
          {
            credentialRef: "ORDER_MYSQL_RO",
            keyId: "k2",
            updatedByUserId: 1,
            rotatedAt: "2026-12-10T11:00:00Z",
            createdAt: "2026-12-09T10:00:00Z",
            updatedAt: "2026-12-10T11:00:00Z",
            hasEnvFallback: false,
          },
          {
            credentialRef: "BILLING_PG_RO",
            keyId: "k2",
            updatedByUserId: 1,
            rotatedAt: "2026-12-10T10:00:00Z",
            createdAt: "2026-12-10T10:00:00Z",
            updatedAt: "2026-12-10T10:00:00Z",
            hasEnvFallback: true,
          },
        ],
      });

    mockRewrapSecrets.mockResolvedValueOnce({
      primaryKeyId: "k2",
      totalCount: 2,
      rewrappedCount: 1,
      skippedCount: 1,
    });

    wrapWithProviders(
      <ManagedVaultSecretsSection onSecretsChanged={onSecretsChanged} />,
    );

    expect(
      await screen.findByTestId("vault-mixed-keys-badge"),
    ).toHaveTextContent("2 vault key versions in use");

    await user.click(screen.getByTestId("vault-rewrap-button"));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByTestId("vault-rewrap-confirm"));

    await waitFor(() => {
      expect(mockRewrapSecrets).toHaveBeenCalledTimes(1);
      expect(mockListSecrets).toHaveBeenCalledTimes(2);
      expect(onSecretsChanged).toHaveBeenCalledTimes(1);
    });

    expect(
      await screen.findByText(
        "Rewrapped 1 of 2 vault secrets under primary key k2 (1 skipped).",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("vault-mixed-keys-badge")).toBeNull();
  });

  it("handles AccountMfaSection enroll -> invalid code -> verify -> disable error -> disable success", async () => {
    const user = userEvent.setup();

    mockGetMfaStatus.mockResolvedValueOnce({
      enabled: false,
      enrolledAt: null,
      verifiedAt: null,
    });
    mockEnrollMfa.mockResolvedValueOnce({
      secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
      otpauthUrl:
        "otpauth://totp/ControlHub:admin%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=ControlHub",
      issuer: "ControlHub",
      account: "admin@example.com",
      enrolledAt: "2026-12-10T01:00:00Z",
    });
    mockVerifyMfa
      .mockRejectedValueOnce(
        new ApiError(400, "invalid code", undefined, "invalid_mfa_code"),
      )
      .mockResolvedValueOnce({
        enabled: true,
        enrolledAt: "2026-12-10T01:00:00Z",
        verifiedAt: "2026-12-10T01:01:00Z",
      });
    mockDisableMfa
      .mockRejectedValueOnce(
        new ApiError(403, "wrong password", undefined, "invalid_credentials"),
      )
      .mockResolvedValueOnce({
        enabled: false,
        enrolledAt: null,
        verifiedAt: null,
      });

    wrapWithProviders(<AccountMfaSection />);

    expect(await screen.findByTestId("mfa-status-badge")).toHaveTextContent(
      "Not enabled",
    );

    await user.click(screen.getByTestId("mfa-enroll-button"));
    expect(await screen.findByTestId("mfa-enroll-secret")).toHaveTextContent(
      "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
    );
    expect(screen.getByTestId("mfa-enroll-otpauth")).toHaveTextContent(
      "otpauth://totp/ControlHub",
    );

    // Wrong code displays controlled error and keeps panel open.
    await user.type(screen.getByTestId("mfa-verify-code-input"), "111111");
    await user.click(screen.getByTestId("mfa-verify-submit"));
    expect(
      await screen.findByText(/invalid or has already been used/i),
    ).toBeInTheDocument();

    // Valid code enables MFA and clears enrollment panel.
    await user.clear(screen.getByTestId("mfa-verify-code-input"));
    await user.type(screen.getByTestId("mfa-verify-code-input"), "123456");
    await user.click(screen.getByTestId("mfa-verify-submit"));

    expect(await screen.findByTestId("mfa-status-badge")).toHaveTextContent(
      "Enabled",
    );
    expect(screen.queryByTestId("mfa-enroll-panel")).toBeNull();
    expect(
      screen.getByText("Two-factor authentication is now enabled for your account."),
    ).toBeInTheDocument();

    // Disable flow: wrong password preserves session & displays localized error.
    await user.click(screen.getByTestId("mfa-disable-button"));
    const disableDialog = await screen.findByRole("dialog");
    await user.type(
      within(disableDialog).getByLabelText("Current password"),
      "WrongPass!",
    );
    await user.type(
      within(disableDialog).getByTestId("mfa-disable-code-input"),
      "654321",
    );
    await user.click(within(disableDialog).getByTestId("mfa-disable-confirm"));
    expect(
      await screen.findByText("Current password is incorrect."),
    ).toBeInTheDocument();

    // Valid password + code disables MFA cleanly.
    await user.clear(within(disableDialog).getByLabelText("Current password"));
    await user.type(
      within(disableDialog).getByLabelText("Current password"),
      "CorrectPass1!",
    );
    await user.click(within(disableDialog).getByTestId("mfa-disable-confirm"));

    await waitFor(() => {
      expect(mockDisableMfa).toHaveBeenLastCalledWith({
        currentPassword: "CorrectPass1!",
        code: "654321",
      });
    });
    expect(await screen.findByTestId("mfa-status-badge")).toHaveTextContent(
      "Not enabled",
    );
    expect(
      screen.getByText("Two-factor authentication has been disabled for your account."),
    ).toBeInTheDocument();
  });

  it("reveals LoginPage TOTP input on mfa_required, retries on invalid_mfa_code, and submits totpCode", async () => {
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
      };
      if (!parsed.totpCode) {
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: "mfa_required", message: "mfa-required" }),
        };
      }
      if (parsed.totpCode === "000000") {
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
          displayName: "MFA Admin",
          role: "admin",
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <LoginPage />
      </IntlProvider>,
    );

    // Clean initial form: no TOTP input visible.
    expect(screen.queryByTestId("login-totp-input")).toBeNull();

    await user.type(screen.getByLabelText("Email"), "mfa@example.com");
    await user.type(screen.getByLabelText("Password"), "StrongPass1!");
    await user.click(screen.getByRole("button", { name: "Enter console" }));

    // mfa_required reveals 6-digit input while preserving email & password.
    const totpInput = await screen.findByTestId("login-totp-input");
    expect(totpInput).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("mfa@example.com");
    expect(
      screen.getByText("Enter the 6-digit code from your authenticator app."),
    ).toBeInTheDocument();

    // Wrong code keeps MFA challenge visible and surfaces invalid_mfa_code.
    await user.type(totpInput, "000000");
    await user.click(screen.getByRole("button", { name: "Verify and sign in" }));
    expect(
      await screen.findByText(/Invalid or already-used verification code/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId("login-totp-input")).toHaveValue("");

    // Valid code logs in and pushes to /overview.
    await user.type(screen.getByTestId("login-totp-input"), "246810");
    await user.click(screen.getByRole("button", { name: "Verify and sign in" }));

    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/overview"));
    const loginCalls = fetchMock.mock.calls.filter(
      ([url]) => url === "/api/operator-session",
    );
    expect(loginCalls).toHaveLength(3);
    expect(JSON.parse(String(loginCalls[2]![1]?.body))).toEqual({
      email: "mfa@example.com",
      password: "StrongPass1!",
      totpCode: "246810",
    });
  });

  it("displays MFA badge on UserManagementPage and lets admin reset MFA for non-self users", async () => {
    const user = userEvent.setup();
    const selfAdmin: ManagedUser = {
      id: 1,
      email: "admin@example.com",
      displayName: "Primary Admin",
      role: "admin",
      isActive: true,
      mfaEnabled: true,
      createdAt: "2026-12-01T10:00:00Z",
    };
    const mfaEditor: ManagedUser = {
      id: 7,
      email: "mfa-editor@example.com",
      displayName: "MFA Editor",
      role: "editor",
      isActive: true,
      mfaEnabled: true,
      createdAt: "2026-12-02T10:00:00Z",
    };
    const plainViewer: ManagedUser = {
      id: 9,
      email: "plain-viewer@example.com",
      displayName: "Plain Viewer",
      role: "viewer",
      isActive: true,
      mfaEnabled: false,
      createdAt: "2026-12-03T10:00:00Z",
    };

    mockListUsers
      .mockResolvedValueOnce({ items: [selfAdmin, mfaEditor, plainViewer] })
      .mockResolvedValueOnce({
        items: [selfAdmin, { ...mfaEditor, mfaEnabled: false }, plainViewer],
      });
    mockResetUserMfa.mockResolvedValueOnce({
      status: "mfa_reset",
      sessionsRevoked: true,
    });

    wrapWithProviders(<UserManagementPage />);

    // Self row has MFA badge but NO Reset MFA button (self safeguard).
    const selfRow = await screen.findByTestId("managed-user-row-1");
    expect(
      within(selfRow).getByTestId("managed-user-mfa-badge-1"),
    ).toHaveTextContent("MFA");
    expect(within(selfRow).queryByTestId("reset-mfa-button-1")).toBeNull();

    // Non-MFA user has neither badge nor button.
    const viewerRow = screen.getByTestId("managed-user-row-9");
    expect(
      within(viewerRow).queryByTestId("managed-user-mfa-badge-9"),
    ).toBeNull();
    expect(within(viewerRow).queryByTestId("reset-mfa-button-9")).toBeNull();

    // Non-self MFA user has MFA badge and Reset MFA action.
    const editorRow = screen.getByTestId("managed-user-row-7");
    expect(
      within(editorRow).getByTestId("managed-user-mfa-badge-7"),
    ).toHaveTextContent("MFA");
    await user.click(within(editorRow).getByTestId("reset-mfa-button-7"));

    const confirmDialog = await screen.findByRole("alertdialog");
    expect(
      within(confirmDialog).getByText(/Disable two-factor authentication for mfa-editor@example\.com/i),
    ).toBeInTheDocument();
    await user.click(
      within(confirmDialog).getByTestId("confirm-reset-mfa-button"),
    );

    await waitFor(() => {
      expect(mockResetUserMfa).toHaveBeenCalledWith(7);
      expect(mockListUsers).toHaveBeenCalledTimes(2);
    });
    expect(
      await screen.findByText(
        "Reset two-factor authentication and revoked active sessions for mfa-editor@example.com.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId("managed-user-mfa-badge-7")).toBeNull();
    });
  });

  it("renders workbook engine governance modes, target summaries, and invalid-file warnings for admins only", async () => {
    roleState.isAdmin = false;
    const { unmount } = wrapWithProviders(<SystemDiagnosticsSection />, "editor");
    expect(mockFetchDiagnostics).not.toHaveBeenCalled();
    expect(screen.queryByTestId("workbook-engines-diagnostics")).toBeNull();
    unmount();

    roleState.isAdmin = true;
    mockFetchDiagnostics.mockResolvedValueOnce({
      readiness: {
        status: "ready",
        schemaVersion: 49,
        expectedSchemaVersion: 49,
      },
      authAuditMetrics: {
        authAuditPersistenceFailures: 0,
        authAuditSuppressedRejections: 0,
      },
      queryEvidenceMetrics: { queryEvidencePersistenceFailures: 0 },
      legacyHashCount: { count: 0 },
      workbookEngines: {
        engines: [
          {
            engine: "redis",
            mode: "multi",
            invalidFileCount: 0,
            configuredTargets: [
              {
                targetId: 101,
                environment: "Staging",
                credentialRef: "REDIS_STAGING_RO",
                capabilities: ["get", "hget", "slowlog"],
              },
            ],
          },
          {
            engine: "mongodb",
            mode: "single",
            invalidFileCount: 2,
            configuredTargets: [
              {
                targetId: 202,
                environment: "Production",
                credentialRef: "MONGO_PROD_RO",
                capabilities: ["find", "aggregate"],
              },
            ],
          },
          {
            engine: "clickhouse",
            mode: "disabled",
            invalidFileCount: 0,
            configuredTargets: [],
          },
        ],
      },
      fetchedAt: "2026-12-10T02:00:00Z",
    });

    wrapWithProviders(<SystemDiagnosticsSection />, "admin");

    const panel = await screen.findByTestId("workbook-engines-diagnostics");
    expect(within(panel).getByTestId("workbook-engine-mode-redis")).toHaveTextContent(
      "Multi-target",
    );
    expect(within(panel).getByTestId("workbook-engine-mode-mongodb")).toHaveTextContent(
      "Single target",
    );
    expect(within(panel).getByTestId("workbook-engine-invalid-mongodb")).toHaveTextContent(
      "2 invalid config entries",
    );
    expect(within(panel).getByTestId("workbook-engine-mode-clickhouse")).toHaveTextContent(
      "Disabled",
    );
    expect(
      within(panel).getByTestId("workbook-engine-target-redis-101"),
    ).toHaveTextContent("REDIS_STAGING_RO");
    expect(
      within(panel).getByTestId("workbook-engine-target-redis-101"),
    ).toHaveTextContent("slowlog");
    expect(
      within(panel).getByTestId("workbook-engine-card-clickhouse"),
    ).toHaveTextContent("No active targets configured.");
  });
});
