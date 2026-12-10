import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const roleState = { isAdmin: true as boolean | null };

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@xyflow/react", () => ({
  Handle: () => null,
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
}));

vi.mock("@/services/workbook-engines", async () => {
  const actual = await vi.importActual("@/services/workbook-engines");
  return {
    ...actual,
    listWorkbookEngineConfigs: vi.fn(),
    upsertWorkbookEngineConfig: vi.fn(),
    deleteWorkbookEngineConfig: vi.fn(),
  };
});

vi.mock("@/services/resources", async () => {
  const actual = await vi.importActual("@/services/resources");
  return {
    ...actual,
    listResources: vi.fn(),
  };
});

vi.mock("@/services/query-credentials", async () => {
  const actual = await vi.importActual("@/services/query-credentials");
  return {
    ...actual,
    listManagedCredentialSecrets: vi.fn(),
  };
});

vi.mock("@/services/teams", async () => {
  const actual = await vi.importActual("@/services/teams");
  return {
    ...actual,
    listAdminTeams: vi.fn(),
    createAdminTeam: vi.fn(),
    updateAdminTeam: vi.fn(),
    archiveAdminTeam: vi.fn(),
    listAdminTeamMembers: vi.fn(),
    upsertAdminTeamMember: vi.fn(),
    removeAdminTeamMember: vi.fn(),
    replaceAdminTeamScopes: vi.fn(),
  };
});

vi.mock("@/services/settings", async () => {
  const actual = await vi.importActual("@/services/settings");
  return {
    ...actual,
    listEnvironments: vi.fn(),
    listOwners: vi.fn(),
  };
});

vi.mock("@/services/users", async () => {
  const actual = await vi.importActual("@/services/users");
  return {
    ...actual,
    listManagedUsers: vi.fn(),
    createManagedUser: vi.fn(),
    updateManagedUser: vi.fn(),
    getOwnMfaTotpStatus: vi.fn(),
    disableOwnMfaTotp: vi.fn(),
  };
});

vi.mock("@/services/security-policy", async () => {
  const actual = await vi.importActual("@/services/security-policy");
  return {
    ...actual,
    getMySecurityPolicy: vi.fn(),
    getAdminSecurityPolicy: vi.fn(),
    updateAdminSecurityPolicy: vi.fn(),
  };
});

vi.mock("@/services/webhooks", async () => {
  const actual = await vi.importActual("@/services/webhooks");
  return {
    ...actual,
    listGovernanceWebhooks: vi.fn(),
    createGovernanceWebhook: vi.fn(),
    updateGovernanceWebhook: vi.fn(),
    listWebhookDeliveries: vi.fn(),
    replayWebhookDelivery: vi.fn(),
  };
});

import { AppShell } from "@/components/app-shell/app-shell";
import { TopologyNodePopup } from "@/components/blocks/topology/topology-node-popup";
import { TopologyNodeComponent } from "@/components/blocks/topology/topology-nodes";
import { AccentProvider } from "@/components/providers/accent-provider";
import { EnvironmentProvider } from "@/components/providers/environment-provider";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AccountMfaSection } from "@/components/settings/account-mfa-section";
import { SecurityPolicySection } from "@/components/settings/security-policy/security-policy-section";
import { TeamsPage } from "@/components/settings/teams/teams-page";
import { UserManagementPage } from "@/components/settings/user-management-page";
import { GovernanceWebhooksPage } from "@/components/settings/webhooks-page";
import { WorkbookEnginesPage } from "@/components/settings/workbook-engines/workbook-engines-page";
import { AppNavigationProvider } from "@/lib/router";
import { mapTopologyToFlow } from "@/lib/topology-mapper";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError, MFA_ENROLLMENT_REQUIRED_EVENT } from "@/services/api-client";
import { listManagedCredentialSecrets } from "@/services/query-credentials";
import { listResources } from "@/services/resources";
import {
  getAdminSecurityPolicy,
  updateAdminSecurityPolicy,
} from "@/services/security-policy";
import { listEnvironments, listOwners } from "@/services/settings";
import {
  createAdminTeam,
  listAdminTeamMembers,
  listAdminTeams,
  replaceAdminTeamScopes,
  upsertAdminTeamMember,
} from "@/services/teams";
import {
  createManagedUser,
  disableOwnMfaTotp,
  getOwnMfaTotpStatus,
  listManagedUsers,
  updateManagedUser,
} from "@/services/users";
import {
  createGovernanceWebhook,
  listGovernanceWebhooks,
  listWebhookDeliveries,
  replayWebhookDelivery,
  updateGovernanceWebhook,
} from "@/services/webhooks";
import {
  deleteWorkbookEngineConfig,
  listWorkbookEngineConfigs,
  upsertWorkbookEngineConfig,
} from "@/services/workbook-engines";
import type { SecurityPolicyMeResponse } from "@/types/security-policy";
import type { TopologyNode } from "@/types/resource";

const mockListWbConfigs = vi.mocked(listWorkbookEngineConfigs);
const mockUpsertWbConfig = vi.mocked(upsertWorkbookEngineConfig);
const mockDeleteWbConfig = vi.mocked(deleteWorkbookEngineConfig);
const mockListResources = vi.mocked(listResources);
const mockListVaultSecrets = vi.mocked(listManagedCredentialSecrets);
const mockListAdminTeams = vi.mocked(listAdminTeams);
const mockCreateTeam = vi.mocked(createAdminTeam);
const mockListTeamMembers = vi.mocked(listAdminTeamMembers);
const mockUpsertTeamMember = vi.mocked(upsertAdminTeamMember);
const mockReplaceTeamScopes = vi.mocked(replaceAdminTeamScopes);
const mockListEnvs = vi.mocked(listEnvironments);
const mockListOwners = vi.mocked(listOwners);
const mockListUsers = vi.mocked(listManagedUsers);
const mockCreateUser = vi.mocked(createManagedUser);
const mockUpdateUser = vi.mocked(updateManagedUser);
const mockGetMfaStatus = vi.mocked(getOwnMfaTotpStatus);
const mockDisableMfa = vi.mocked(disableOwnMfaTotp);
const mockGetAdminPolicy = vi.mocked(getAdminSecurityPolicy);
const mockUpdateAdminPolicy = vi.mocked(updateAdminSecurityPolicy);
const mockListWebhooks = vi.mocked(listGovernanceWebhooks);
const mockCreateWebhook = vi.mocked(createGovernanceWebhook);
const mockUpdateWebhook = vi.mocked(updateGovernanceWebhook);
const mockListDeliveries = vi.mocked(listWebhookDeliveries);
const mockReplayDelivery = vi.mocked(replayWebhookDelivery);

function wrap(
  ui: React.ReactNode,
  options: {
    locale?: "en" | "zh-CN";
    role?: "admin" | "editor" | "viewer";
    initialRoute?: string;
    initialSecurityPolicy?: SecurityPolicyMeResponse | null;
  } = {},
) {
  const {
    locale = "en",
    role = "admin",
    initialRoute = "/settings",
    initialSecurityPolicy = null,
  } = options;
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider
        locale={locale}
        messages={locale === "en" ? enMessages : zhMessages}
      >
        <MemoryRouter initialEntries={[initialRoute]}>
          <AppNavigationProvider>
            <OperatorSessionProvider
              initialIdentity={{
                email: `${role}@example.com`,
                displayName: "Operator",
                role,
              }}
              initialSecurityPolicy={initialSecurityPolicy}
            >
              {ui}
            </OperatorSessionProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.1.0 Wave 4 Enterprise Ops Governance UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roleState.isAdmin = true;
    mockListEnvs.mockResolvedValue([
      {
        id: 1,
        name: "Production",
        slug: "prod",
        tier: "production",
        description: "Prod",
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        id: 2,
        name: "Staging",
        slug: "staging",
        tier: "staging",
        description: "Staging",
        createdAt: "2026-12-01T00:00:00Z",
      },
    ]);
    mockListOwners.mockResolvedValue([
      {
        id: 10,
        name: "Payments Platform",
        email: "payments@example.com",
        createdAt: "2026-12-01T00:00:00Z",
      },
    ]);
  });

  it("manages DB-backed workbook engine targets with secretSource badges, secret-key rejection, toggle, and delete", async () => {
    const user = userEvent.setup();
    const existing = {
      resourceId: 501,
      resourceName: "ch-analytics-01",
      environmentSlug: "staging",
      engine: "clickhouse" as const,
      credentialRef: "CH_ANALYTICS_RO",
      environmentPolicy: "non_prod_only" as const,
      enabled: true,
      version: 3,
      secretSource: "managed" as const,
      config: { address: "127.0.0.1:8123", database: "analytics", user: "ro" },
      updatedByUserId: 1,
      createdAt: "2026-12-10T00:00:00Z",
      updatedAt: "2026-12-10T01:00:00Z",
    };

    mockListWbConfigs.mockResolvedValue({ items: [existing] });
    mockListResources.mockResolvedValue({
      items: [
        {
          id: 502,
          resourceType: "database_instance",
          resourceSubtype: "redis",
          name: "redis-cache-01",
          displayName: "Redis Cache 01",
          environmentId: 2,
          ownerId: 10,
          lifecycleStatus: "running",
          healthStatus: "healthy",
          labels: {},
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
          archivedAt: null,
          archivedBy: null,
          archiveReason: null,
        },
      ],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    mockListVaultSecrets.mockResolvedValue({
      items: [
        {
          credentialRef: "REDIS_CACHE_RO",
          keyId: "k1",
          updatedByUserId: 1,
          rotatedAt: "2026-12-10T00:00:00Z",
          createdAt: "2026-12-10T00:00:00Z",
          updatedAt: "2026-12-10T00:00:00Z",
          hasEnvFallback: false,
        },
      ],
    });
    mockUpsertWbConfig.mockResolvedValueOnce({
      ...existing,
      enabled: false,
      version: 4,
    });
    mockDeleteWbConfig.mockResolvedValueOnce(undefined);

    wrap(<WorkbookEnginesPage />);

    const row = await screen.findByTestId("workbook-engine-config-row-501");
    expect(within(row).getByText("ch-analytics-01")).toBeInTheDocument();
    expect(within(row).getByTestId("workbook-engine-secret-source-501")).toHaveTextContent(
      "Managed Vault",
    );
    expect(within(row).getByText("v3")).toBeInTheDocument();

    // Toggle disabled override
    await user.click(within(row).getByTestId("workbook-engine-toggle-501"));
    await waitFor(() => {
      expect(mockUpsertWbConfig).toHaveBeenCalledWith(
        501,
        expect.objectContaining({ enabled: false }),
      );
    });

    // Open create dialog and verify client-side secret-key guard
    await user.click(screen.getByTestId("workbook-engine-add-button"));
    const dialog = await screen.findByTestId("workbook-engine-form-dialog");
    await user.selectOptions(
      within(dialog).getByTestId("workbook-engine-resource-select"),
      "502",
    );
    await user.type(
      within(dialog).getByTestId("workbook-engine-credential-ref-input"),
      "REDIS_CACHE_RO",
    );
    const textarea = within(dialog).getByTestId("workbook-engine-config-textarea");
    fireEvent.change(textarea, { target: { value: '{"password":"leak"}' } });
    await user.click(within(dialog).getByTestId("workbook-engine-save-submit"));
    expect(
      await within(dialog).findByText(/must not contain embedded secrets/i),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    // Delete entry
    await user.click(within(row).getByTestId("workbook-engine-delete-501"));
    const alertDialog = await screen.findByRole("alertdialog");
    await user.click(within(alertDialog).getByTestId("workbook-engine-delete-confirm"));
    await waitFor(() => {
      expect(mockDeleteWbConfig).toHaveBeenCalledWith(501);
    });
  });

  it("manages Teams CRUD, manual vs OIDC members, AND/OR scopes, and User accessMode safeguards", async () => {
    const user = userEvent.setup();
    const team = {
      id: 11,
      slug: "payments-sre",
      name: "Payments SRE",
      description: "Billing ops",
      ownerId: 10,
      memberCount: 2,
      scopes: [{ id: 1, environmentId: 1, ownerId: 10 }],
      archivedAt: null,
      version: 2,
      createdAt: "2026-12-10T00:00:00Z",
      updatedAt: "2026-12-10T00:00:00Z",
    };

    mockListAdminTeams.mockResolvedValue({ items: [team] });
    mockCreateTeam.mockResolvedValueOnce({
      ...team,
      id: 12,
      slug: "data-ops",
      name: "Data Ops",
    });
    mockListUsers.mockResolvedValue({
      items: [
        {
          id: 1,
          email: "admin@example.com",
          displayName: "Admin",
          role: "admin",
          accessMode: "global",
          isActive: true,
          createdAt: "2026-12-01T00:00:00Z",
        },
        {
          id: 7,
          email: "scoped@example.com",
          displayName: "Scoped Editor",
          role: "editor",
          accessMode: "scoped",
          isActive: true,
          createdAt: "2026-12-02T00:00:00Z",
        },
        {
          id: 9,
          email: "alice@example.com",
          displayName: "Alice",
          role: "editor",
          accessMode: "scoped",
          isActive: true,
          createdAt: "2026-12-03T00:00:00Z",
        },
      ],
    });
    mockListTeamMembers.mockResolvedValue({
      items: [
        {
          teamId: 11,
          userId: 7,
          email: "scoped@example.com",
          displayName: "Scoped Editor",
          userRole: "editor",
          role: "lead",
          source: "oidc",
          createdAt: "2026-12-10T00:00:00Z",
        },
      ],
    });
    mockUpsertTeamMember.mockResolvedValueOnce({
      teamId: 11,
      userId: 9,
      email: "alice@example.com",
      displayName: "Alice",
      userRole: "editor",
      role: "member",
      source: "manual",
      createdAt: "2026-12-10T00:00:00Z",
    });
    mockReplaceTeamScopes.mockResolvedValueOnce({
      teamId: 11,
      scopes: [{ id: 2, environmentId: 2, ownerId: 10 }],
    });

    const { unmount } = wrap(<TeamsPage />);

    const teamRow = await screen.findByTestId("admin-team-row-payments-sre");
    expect(within(teamRow).getByText("Payments SRE")).toBeInTheDocument();
    expect(
      within(teamRow).getByTestId("team-scope-chip-payments-sre-0"),
    ).toHaveTextContent("Env: Production & Owner: Payments Platform");

    // Inspect members: OIDC badge visible, add manual member
    await user.click(within(teamRow).getByTestId("team-members-btn-payments-sre"));
    const membersDialog = await screen.findByTestId("team-members-dialog");
    expect(
      await within(membersDialog).findByTestId("team-member-source-7"),
    ).toHaveTextContent("OIDC");
    await user.selectOptions(
      within(membersDialog).getByTestId("team-member-user-select"),
      "9",
    );
    await user.click(within(membersDialog).getByTestId("team-member-add-submit"));
    await waitFor(() => {
      expect(mockUpsertTeamMember).toHaveBeenCalledWith(11, 9, { role: "member" });
    });
    await user.keyboard("{Escape}");

    // Replace scopes with AND/OR explanation visible
    await user.click(within(teamRow).getByTestId("team-scopes-btn-payments-sre"));
    const scopesDialog = await screen.findByTestId("team-scopes-dialog");
    expect(
      within(scopesDialog).getByText(/Environment AND Owner both apply/i),
    ).toBeInTheDocument();
    await user.selectOptions(within(scopesDialog).getByTestId("team-scope-env-0"), "2");
    await user.click(within(scopesDialog).getByTestId("team-scopes-save"));
    await waitFor(() => {
      expect(mockReplaceTeamScopes).toHaveBeenCalledWith(11, {
        scopes: [{ environmentId: 2, ownerId: 10 }],
      });
    });

    unmount();

    // UserManagementPage displays accessMode & locks admin to global
    mockCreateUser.mockResolvedValueOnce({
      id: 22,
      email: "new-scoped@example.com",
      displayName: "New Scoped",
      role: "editor",
      accessMode: "scoped",
      isActive: true,
      createdAt: "2026-12-10T00:00:00Z",
    });
    mockUpdateUser.mockResolvedValueOnce({
      id: 7,
      email: "scoped@example.com",
      displayName: "Scoped Editor",
      role: "editor",
      accessMode: "global",
      isActive: true,
      createdAt: "2026-12-02T00:00:00Z",
    });

    wrap(<UserManagementPage />);
    expect(
      await screen.findByTestId("managed-user-access-mode-7"),
    ).toHaveTextContent("Scoped (teams)");

    await user.click(screen.getByRole("button", { name: "Add member" }));
    const createDialog = await screen.findByRole("dialog");
    // Switching role to admin disables accessMode and locks it to global
    await user.selectOptions(within(createDialog).getByLabelText("Role"), "admin");
    expect(
      within(createDialog).getByTestId("create-user-access-mode"),
    ).toBeDisabled();
    expect(
      within(createDialog).getByTestId("create-user-access-mode"),
    ).toHaveValue("global");

    // Switching back to editor allows scoped and shows fail-closed warning
    await user.selectOptions(within(createDialog).getByLabelText("Role"), "editor");
    await user.selectOptions(
      within(createDialog).getByTestId("create-user-access-mode"),
      "scoped",
    );
    expect(
      within(createDialog).getByTestId("create-user-scoped-hint"),
    ).toHaveTextContent(/Fail-closed/i);
  });

  it("handles Admin Security Policy 409 actor_mfa_enrollment_required, Guided Enrollment Gate, and 409 mfa_required_by_policy", async () => {
    const user = userEvent.setup();

    mockGetAdminPolicy.mockResolvedValue({
      requireMfaForAdmins: false,
      requireMfaForProductionAccess: false,
      requireMfaForAllUsers: false,
      appliesToLocalPasswordLogins: true,
      updatedAt: null,
    });
    mockUpdateAdminPolicy.mockRejectedValueOnce(
      new ApiError(
        409,
        "admin must enroll first",
        undefined,
        "actor_mfa_enrollment_required",
      ),
    );

    const { unmount: unmountPolicy } = wrap(<SecurityPolicySection />);
    const checkbox = await screen.findByTestId("policy-require-mfa-admins");
    expect(
      screen.getByTestId("security-policy-local-scope-badge"),
    ).toHaveTextContent("Applies to local password logins");

    await user.click(checkbox);
    await user.click(screen.getByTestId("security-policy-save-button"));
    const blockAlert = await screen.findByTestId(
      "security-policy-actor-mfa-required",
    );
    expect(blockAlert).toHaveTextContent(/Enroll your own TOTP authenticator first/i);
    expect(
      within(blockAlert).getByTestId("security-policy-enroll-now-cta"),
    ).toBeInTheDocument();
    unmountPolicy();

    // Guided Enrollment Gate in AppShell when mfaRequiredForActor && !mfaEnrolled
    const { unmount: unmountShell } = wrap(
      <AccentProvider>
        <EnvironmentProvider>
          <TooltipProvider>
            <AppShell>
              <div>Workspace Content</div>
            </AppShell>
          </TooltipProvider>
        </EnvironmentProvider>
      </AccentProvider>,
      {
        initialRoute: "/overview",
        initialSecurityPolicy: {
          requireMfaForAdmins: true,
          requireMfaForProductionAccess: false,
          requireMfaForAllUsers: false,
          appliesToLocalPasswordLogins: true,
          mfaEnrolled: false,
          mfaRequiredForActor: true,
          productionAccessRequiresMfa: false,
        },
      },
    );
    const gateBanner = await screen.findByTestId("mfa-enrollment-gate-banner");
    expect(gateBanner).toHaveTextContent(
      "Two-factor authentication enrollment required",
    );
    expect(within(gateBanner).getByTestId("mfa-enrollment-gate-cta")).toHaveAttribute(
      "href",
      "/settings/security",
    );
    unmountShell();

    // 409 mfa_required_by_policy on TOTP disable surfaces clear recovery-code copy
    mockGetMfaStatus.mockResolvedValueOnce({
      enabled: true,
      enrolledAt: "2026-12-10T00:00:00Z",
      verifiedAt: "2026-12-10T00:01:00Z",
      recoveryCodesRemaining: 8,
    });
    mockDisableMfa.mockRejectedValueOnce(
      new ApiError(
        409,
        "policy requires MFA",
        undefined,
        "mfa_required_by_policy",
      ),
    );

    wrap(<AccountMfaSection />, {
      initialSecurityPolicy: {
        requireMfaForAdmins: true,
        requireMfaForProductionAccess: false,
        requireMfaForAllUsers: false,
        appliesToLocalPasswordLogins: true,
        mfaEnrolled: true,
        mfaRequiredForActor: true,
        productionAccessRequiresMfa: false,
      },
    });
    expect(await screen.findByTestId("mfa-policy-required-note")).toBeInTheDocument();
    await user.click(screen.getByTestId("mfa-disable-button"));
    const disableDialog = await screen.findByTestId("mfa-disable-dialog");
    await user.type(
      within(disableDialog).getByLabelText("Current password"),
      "StrongPass1!",
    );
    await user.type(
      within(disableDialog).getByTestId("mfa-disable-code-input"),
      "123456",
    );
    await user.click(within(disableDialog).getByTestId("mfa-disable-confirm"));
    expect(
      await within(disableDialog).findByText(/recovery codes/i),
    ).toBeInTheDocument();
  });

  it("supports WeCom webhooks, 3 new governance events, URL preservation on edit, and 409 webhook_format_changed replay handling", async () => {
    const user = userEvent.setup();
    const wecomHook = {
      id: 19,
      name: "WeCom Ops Bot",
      url: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=****abcd",
      hasSigningSecret: true,
      eventTypes: ["security_policy.updated", "team.membership_changed"],
      payloadFormat: "wecom" as const,
      isActive: true,
      createdByUserId: 1,
      createdAt: "2026-12-10T00:00:00Z",
      updatedAt: "2026-12-10T00:00:00Z",
      lastDeliveryAt: null,
      lastDeliveryStatus: null,
      lastDeliveryCode: null,
    };

    mockListWebhooks.mockResolvedValue({
      items: [wecomHook],
      supportedEvents: [
        "security_policy.updated",
        "team.membership_changed",
        "workbook_engine.updated",
      ],
      supportedPayloadFormats: ["controlhub", "slack", "feishu", "dingtalk", "wecom"],
    });
    mockCreateWebhook.mockResolvedValueOnce({ ...wecomHook, id: 20 });
    mockUpdateWebhook.mockResolvedValueOnce({ ...wecomHook, name: "WeCom Renamed" });
    mockListDeliveries.mockResolvedValueOnce({
      items: [
        {
          id: 99,
          webhookId: 19,
          deliveryUuid: "dlv_99",
          eventType: "security_policy.updated",
          payloadFormat: "slack",
          status: "failed",
          httpStatus: 500,
          attempts: 3,
          errorSummary: "http_500",
          payloadJson: "{}",
          replayedFromId: null,
          createdAt: "2026-12-10T00:00:00Z",
          completedAt: "2026-12-10T00:00:01Z",
        },
      ],
    });
    mockReplayDelivery.mockRejectedValueOnce(
      new ApiError(
        409,
        "format changed",
        undefined,
        "webhook_format_changed",
      ),
    );

    wrap(<GovernanceWebhooksPage />);
    expect(await screen.findByTestId("webhook-format-badge-19")).toHaveTextContent(
      "WeCom",
    );

    // Create WeCom webhook shows WeCom URL & secret hints + 3 new events
    await user.click(screen.getByRole("button", { name: "Add webhook" }));
    const createDialog = await screen.findByRole("dialog");
    await user.selectOptions(
      within(createDialog).getByLabelText("Payload format"),
      "wecom",
    );
    expect(
      within(createDialog).getByTestId("webhook-wecom-url-hint"),
    ).toBeInTheDocument();
    expect(
      within(createDialog).getByTestId("webhook-wecom-secret-hint"),
    ).toBeInTheDocument();
    expect(
      within(createDialog).getByText("Security policy updated"),
    ).toBeInTheDocument();
    expect(
      within(createDialog).getByText("Team membership changed"),
    ).toBeInTheDocument();
    expect(
      within(createDialog).getByText("Workbook engine config updated"),
    ).toBeInTheDocument();
    await user.click(within(createDialog).getByRole("button", { name: "Cancel" }));

    // Editing name without changing redacted URL omits `url` from PATCH payload
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const editDialog = await screen.findByRole("dialog");
    const nameInput = within(editDialog).getByLabelText("Name");
    await user.clear(nameInput);
    await user.type(nameInput, "WeCom Renamed");
    await user.click(within(editDialog).getByRole("button", { name: "Save webhook" }));
    await waitFor(() => {
      expect(mockUpdateWebhook).toHaveBeenCalledWith(
        19,
        expect.not.objectContaining({ url: expect.anything() }),
      );
    });

    // Replay returns 409 webhook_format_changed -> localized operator error
    await user.click(screen.getByRole("button", { name: "Deliveries" }));
    const panel = await screen.findByTestId("webhook-deliveries-panel-19");
    expect(
      await within(panel).findByTestId("delivery-format-changed-99"),
    ).toHaveTextContent("Format changed");
    await user.click(within(panel).getByRole("button", { name: "Replay" }));
    expect(
      await screen.findByText(/payload format has changed/i),
    ).toBeInTheDocument();
  });

  it("renders redacted topology stubs cleanly in en and zh-CN without crashing or blank text", () => {
    const stub = {
      id: 777,
      resourceType: "database_instance",
      restricted: true,
    } as TopologyNode;

    const mapped = mapTopologyToFlow({
      rootResourceId: 1,
      depth: 1,
      direction: "both",
      isDatabaseTopology: false,
      nodes: [stub],
      edges: [],
      groups: [],
    });
    expect(mapped.nodes).toHaveLength(1);

    const nodeData = mapped.nodes[0]!.data as Parameters<
      typeof TopologyNodeComponent
    >[0]["data"];

    const { unmount } = wrap(<TopologyNodeComponent data={nodeData} />, {
      locale: "en",
    });
    const nodeEl = screen.getByTestId("topology-node-777");
    expect(nodeEl).toHaveAttribute("data-restricted", "true");
    expect(nodeEl).toHaveTextContent("Restricted resource");
    expect(nodeEl).toHaveTextContent("Scoped");
    unmount();

    wrap(
      <>
        <TopologyNodeComponent data={nodeData} />
        <TopologyNodePopup
          open
          data={nodeData}
          position={{ x: 100, y: 100 }}
          onClose={() => {}}
          onNavigate={() => {}}
          getRoleLabel={() => null}
          getTypeLabel={() => "数据库实例"}
        />
      </>,
      { locale: "zh-CN" },
    );
    expect(screen.getByTestId("topology-node-777")).toHaveTextContent("受限资源");
    const popup = screen.getByTestId("topology-node-popup-restricted");
    expect(popup).toHaveTextContent("不在您所属团队的 RBAC 访问范围内");
    expect(screen.queryByRole("button", { name: /查看详情/i })).toBeNull();
  });

  it("raises the Guided Enrollment Gate immediately on a mid-session 403 mfa_enrollment_required event and blocks non-admins on admin pages", async () => {
    const { unmount } = wrap(
      <AccentProvider>
        <EnvironmentProvider>
          <TooltipProvider>
            <AppShell>
              <div>Workspace Content</div>
            </AppShell>
          </TooltipProvider>
        </EnvironmentProvider>
      </AccentProvider>,
      {
        initialRoute: "/overview",
        initialSecurityPolicy: {
          requireMfaForAdmins: false,
          requireMfaForProductionAccess: false,
          requireMfaForAllUsers: false,
          appliesToLocalPasswordLogins: true,
          mfaEnrolled: false,
          mfaRequiredForActor: false,
          productionAccessRequiresMfa: false,
        },
      },
    );
    expect(screen.queryByTestId("mfa-enrollment-gate-banner")).toBeNull();

    act(() => {
      window.dispatchEvent(new CustomEvent(MFA_ENROLLMENT_REQUIRED_EVENT));
    });
    expect(
      await screen.findByTestId("mfa-enrollment-gate-banner"),
    ).toBeInTheDocument();
    unmount();

    roleState.isAdmin = false;
    wrap(
      <>
        <WorkbookEnginesPage />
        <TeamsPage />
        <SecurityPolicySection />
      </>,
      { role: "editor" },
    );
    expect(mockListWbConfigs).not.toHaveBeenCalled();
    expect(mockListAdminTeams).not.toHaveBeenCalled();
    expect(mockGetAdminPolicy).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Only administrators can modify workspace-wide MFA security policy/i),
    ).toBeInTheDocument();
  });
});
