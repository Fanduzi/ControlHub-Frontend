import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import packageJson from "@/package.json";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { FALLBACK_RELEASE_TAG } from "@/services/agent-bridge";
import type { OnboardingSummaryResponse } from "@/types/onboarding";

const {
  getOnboardingSummaryMock,
  createMachinePrincipalMock,
  copyToClipboardMock,
  listResourcesMock,
  searchDataDictionaryMock,
  getQueryTargetsMock,
  routerPushMock,
  roleState,
  pendingApprovalsState,
} = vi.hoisted(() => ({
  getOnboardingSummaryMock: vi.fn(),
  createMachinePrincipalMock: vi.fn(),
  copyToClipboardMock: vi.fn(),
  listResourcesMock: vi.fn(),
  searchDataDictionaryMock: vi.fn(),
  getQueryTargetsMock: vi.fn(),
  routerPushMock: vi.fn(),
  roleState: { isAdmin: true as boolean | null },
  pendingApprovalsState: {
    value: {
      pendingChanges: 0,
      pendingDataExports: 0,
      readyDataExports: 0,
      pendingQueryAccess: 0,
      totalActionable: 0,
      isAdmin: true,
    },
  },
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@/components/providers/pending-approvals-provider", () => ({
  useOptionalPendingApprovals: () => pendingApprovalsState.value,
}));

vi.mock("@/components/providers/environment-provider", () => ({
  useEnvironment: () => ({
    environments: [
      {
        id: 1,
        name: "Production",
        slug: "prod",
        description: "",
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    currentEnvironmentId: "",
  }),
}));

vi.mock("@/lib/router", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: routerPushMock }),
  usePathname: () => "/overview",
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: vi.fn(), theme: "light" }),
}));

vi.mock("@/services/onboarding", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/onboarding")>();
  return {
    ...actual,
    getOnboardingSummary: (...args: unknown[]) =>
      getOnboardingSummaryMock(...args),
  };
});

vi.mock("@/services/machine-principals", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/machine-principals")>();
  return {
    ...actual,
    createMachinePrincipal: (...args: unknown[]) =>
      createMachinePrincipalMock(...args),
  };
});

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: (...args: unknown[]) => copyToClipboardMock(...args),
}));

vi.mock("@/services/resources", () => ({
  listResources: (...args: unknown[]) => listResourcesMock(...args),
}));

vi.mock("@/services/data-dictionary", () => ({
  searchDataDictionary: (...args: unknown[]) =>
    searchDataDictionaryMock(...args),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

import { CommandPalette } from "@/components/app-shell/command-palette";
import { Sidebar } from "@/components/app-shell/sidebar";
import {
  resetSidebarGroupsStateCacheForTests,
  SIDEBAR_GROUPS_STORAGE_KEY,
} from "@/components/app-shell/use-sidebar-groups-state";
import { OnboardingEntry } from "@/components/settings/onboarding/onboarding-entry";
import {
  buildCloudHostSnippet,
  buildDdlRunnerSnippet,
  buildK8sCollectorManifest,
  buildLocalAiSnippets,
  buildPrometheusScrapeYaml,
  MACHINE_TOKEN_PLACEHOLDER,
  normalizeOnboardingOrigin,
  psSingleQuote,
  shellSingleQuote,
  yamlDoubleQuote,
} from "@/components/settings/onboarding/onboarding-snippets";
import { OnboardingWizardPage } from "@/components/settings/onboarding/onboarding-wizard-page";
import { OPEN_BYOA_SETTINGS_EVENT } from "@/lib/ai-assistant-prefs";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function buildSampleSummary(
  overrides: Partial<OnboardingSummaryResponse> = {},
): OnboardingSummaryResponse {
  return {
    serverVersion: "v1.20.0",
    environmentMode: "production",
    runtimeFlags: {
      pgHttpEntries: true,
      metricsEnabled: true,
      deploymentInvestigation: false,
      builtinScheduler: true,
      personalQueryTokens: true,
      catalogCollectorConfigured: false,
      oidcConfigured: true,
    },
    assets: {
      totalActiveResources: 48,
      byOrigin: {
        manual: 12,
        k8s: 20,
        cloud: 10,
        host: 4,
        git: 2,
      },
      activeDatabaseInstances: 9,
      readySqlQueryTargets: 7,
      managedWorkbookEngines: 3,
      enabledDiagnosticTargets: 5,
    },
    integrations: {
      activeAlertIntegrations: 2,
      activeImCallbacks: 1,
      activeWebhooks: 3,
      activeDdlRunners: 2,
      activeMachinePrincipals: 6,
      activeSchedules: 4,
    },
    ...overrides,
  };
}

function renderWithProviders(
  ui: React.ReactElement,
  locale: "en" | "zh-CN" = "en",
) {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <IntlProvider
        locale={locale}
        messages={locale === "zh-CN" ? zhMessages : enMessages}
      >
        {ui}
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.20.0 Release — Collapsible Sidebar Navigation & Company Onboarding Wizard", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetSidebarGroupsStateCacheForTests();
    roleState.isAdmin = true;
    pendingApprovalsState.value = {
      pendingChanges: 0,
      pendingDataExports: 0,
      readyDataExports: 0,
      pendingQueryAccess: 0,
      totalActionable: 0,
      isAdmin: true,
    };
    vi.clearAllMocks();
    copyToClipboardMock.mockResolvedValue(true);
    listResourcesMock.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 10, totalItems: 0, totalPages: 0 },
    });
    searchDataDictionaryMock.mockResolvedValue({
      items: [],
      skipped: [],
      targetsChecked: 0,
      targetLimit: 20,
      truncated: false,
    });
    getQueryTargetsMock.mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetSidebarGroupsStateCacheForTests();
  });

  it("pins package.json and agent-bridge FALLBACK_RELEASE_TAG to 1.20.0 / v1.20.0", () => {
    expect(packageJson.version).toBe("1.20.0");
    expect(FALLBACK_RELEASE_TAG).toBe("v1.20.0");
  });

  describe("1. Collapsible Sidebar Groups, Role Defaults, Persistence & Aggregated Badges", () => {
    it("applies role-aware default collapse states without flashing inventory closed while role loads", () => {
      // Admin: inventory expanded, opsTools collapsed
      const { rerender } = renderWithProviders(
        <Sidebar pathname="/overview" onToggleCollapse={vi.fn()} />,
      );

      expect(
        document.querySelector('[data-nav-group-toggle="pinned"]'),
      ).toBeNull();
      expect(screen.getByRole("link", { name: "Overview" })).toBeVisible();
      expect(
        screen.getByRole("link", { name: "Query Workbench" }),
      ).toBeVisible();

      expect(
        document.querySelector('[data-nav-group-toggle="inventory"]'),
      ).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("link", { name: "Resources" })).toBeVisible();

      expect(
        document.querySelector('[data-nav-group-toggle="opsTools"]'),
      ).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("link", { name: "Schedules" })).toBeNull();

      // Role still loading (isAdmin === null): inventory stays expanded to prevent admin E2E flash
      roleState.isAdmin = null;
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar pathname="/overview" onToggleCollapse={vi.fn()} />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(
        document.querySelector('[data-nav-group-toggle="inventory"]'),
      ).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("link", { name: "Resources" })).toBeVisible();

      // Non-admin (isAdmin === false): both inventory and opsTools default collapsed
      roleState.isAdmin = false;
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar pathname="/overview" onToggleCollapse={vi.fn()} />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(
        document.querySelector('[data-nav-group-toggle="inventory"]'),
      ).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("link", { name: "Resources" })).toBeNull();
      expect(
        document.querySelector('[data-nav-group-toggle="opsTools"]'),
      ).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("link", { name: "Schedules" })).toBeNull();
    });

    it("persists manual toggles under controlhub.sidebar.groups.v1 and keeps E2E collapse selector unambiguous", async () => {
      const user = userEvent.setup();
      const { unmount } = renderWithProviders(
        <Sidebar pathname="/overview" onToggleCollapse={vi.fn()} />,
      );

      // E2E safety: group toggles must NEVER contain 'collapse' or 'expand' text/aria-label
      const groupToggles = document.querySelectorAll<HTMLButtonElement>(
        "[data-nav-group-toggle]",
      );
      expect(groupToggles.length).toBe(5);
      for (const toggle of groupToggles) {
        expect(toggle.textContent ?? "").not.toMatch(/collapse|expand/i);
        expect(toggle.getAttribute("aria-label") ?? "").not.toMatch(
          /collapse|expand|展开|收起/i,
        );
      }

      // Expand opsTools and collapse workbench
      await user.click(
        document.querySelector<HTMLButtonElement>(
          '[data-nav-group-toggle="opsTools"]',
        )!,
      );
      expect(screen.getByRole("link", { name: "Schedules" })).toBeVisible();

      await user.click(
        document.querySelector<HTMLButtonElement>(
          '[data-nav-group-toggle="workbench"]',
        )!,
      );
      expect(screen.queryByRole("link", { name: "Databases" })).toBeNull();

      const stored = JSON.parse(
        window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY) ?? "{}",
      );
      expect(stored).toEqual({ opsTools: false, workbench: true });

      // Unmount and remount to prove persistence across reloads
      unmount();
      resetSidebarGroupsStateCacheForTests();
      renderWithProviders(
        <Sidebar pathname="/overview" onToggleCollapse={vi.fn()} />,
      );

      expect(screen.getByRole("link", { name: "Schedules" })).toBeVisible();
      expect(screen.queryByRole("link", { name: "Databases" })).toBeNull();
    });

    it("auto-expands the active group without wiping saved collapse preferences for other groups", () => {
      window.localStorage.setItem(
        SIDEBAR_GROUPS_STORAGE_KEY,
        JSON.stringify({ opsTools: true, inventory: true }),
      );
      resetSidebarGroupsStateCacheForTests();

      renderWithProviders(<Sidebar pathname="/schedules" />);

      // opsTools auto-expands because /schedules is active
      expect(
        document.querySelector('[data-nav-group-toggle="opsTools"]'),
      ).toHaveAttribute("aria-expanded", "true");
      const schedulesLink = screen.getByRole("link", { name: "Schedules" });
      expect(schedulesLink).toHaveAttribute("aria-current", "page");

      // Other group's saved collapsed preference stays intact
      expect(
        document.querySelector('[data-nav-group-toggle="inventory"]'),
      ).toHaveAttribute("aria-expanded", "false");
      expect(
        JSON.parse(
          window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY) ?? "{}",
        ),
      ).toEqual({ opsTools: true, inventory: true });
    });

    it("renders an aggregated amber pending badge on collapsed group headers so approvals are never hidden", async () => {
      const user = userEvent.setup();
      pendingApprovalsState.value = {
        pendingChanges: 4,
        pendingDataExports: 2,
        readyDataExports: 1,
        pendingQueryAccess: 3,
        totalActionable: 9,
        isAdmin: true,
      };

      renderWithProviders(<Sidebar pathname="/overview" />);

      // While expanded, group header does not show aggregated pill (items show individual badges)
      expect(
        screen.queryByTestId("sidebar-group-badge-workbench"),
      ).toBeNull();
      expect(screen.getByTestId("sidebar-badge-dataExports")).toHaveTextContent(
        "2",
      );
      expect(
        screen.getByTestId("sidebar-badge-queryApprovals"),
      ).toHaveTextContent("3");

      // Collapse workbench -> shows 2 + 3 = 5 aggregated badge on group header
      await user.click(
        document.querySelector<HTMLButtonElement>(
          '[data-nav-group-toggle="workbench"]',
        )!,
      );
      expect(
        screen.getByTestId("sidebar-group-badge-workbench"),
      ).toHaveTextContent("5");

      // Collapse operations -> shows 4 aggregated badge for changes
      await user.click(
        document.querySelector<HTMLButtonElement>(
          '[data-nav-group-toggle="operations"]',
        )!,
      );
      expect(
        screen.getByTestId("sidebar-group-badge-operations"),
      ).toHaveTextContent("4");
    });
  });

  describe("2. Cmd+K Secondary Settings Quick-Jump & Bilingual Search", () => {
    it("finds and navigates to Alert Integrations, SQL Audit Rules, Machine Principals, and Onboarding in Cmd+K", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <CommandPalette open onOpenChange={() => undefined} />,
        "zh-CN",
      );

      const input = screen.getByPlaceholderText(
        zhMessages.shell.searchPlaceholder,
      );

      // Search Chinese label for removed secondary setting
      await user.type(input, "告警集成");
      const alertOption = await screen.findByRole("option", {
        name: /告警集成/,
      });
      await user.click(alertOption);
      await waitFor(() =>
        expect(routerPushMock).toHaveBeenCalledWith(
          "/settings/alert-integrations",
        ),
      );

      // Search English alias for Onboarding while in zh-CN locale
      await user.clear(input);
      await user.type(input, "Onboarding");
      const onboardingOption = await screen.findByRole("option", {
        name: /企业接入向导/,
      });
      await user.click(onboardingOption);
      await waitFor(() =>
        expect(routerPushMock).toHaveBeenCalledWith("/settings/onboarding"),
      );
    });

    it("hides admin-only quick jumps from non-admin operators while exposing AI Query Tokens and SQL Audit Rules", async () => {
      roleState.isAdmin = false;
      const user = userEvent.setup();
      renderWithProviders(
        <CommandPalette open onOpenChange={() => undefined} />,
        "en",
      );

      const input = screen.getByPlaceholderText(
        enMessages.shell.searchPlaceholder,
      );

      await user.type(input, "Alert Integrations");
      expect(
        screen.queryByRole("option", { name: /Alert Integrations/i }),
      ).toBeNull();

      await user.clear(input);
      await user.type(input, "AI Query Tokens");
      const tokenOption = await screen.findByRole("option", {
        name: /AI Query Tokens/i,
      });
      await user.click(tokenOption);
      await waitFor(() =>
        expect(routerPushMock).toHaveBeenCalledWith(
          "/settings/machine-principals",
        ),
      );
    });
  });

  describe("3. Live Company Onboarding & Integration Wizard (/settings/onboarding)", () => {
    it("blocks non-admin operators without firing GET /admin/onboarding/summary", () => {
      roleState.isAdmin = false;
      renderWithProviders(<OnboardingWizardPage />);

      expect(screen.getByTestId("onboarding-admin-guard")).toBeVisible();
      expect(getOnboardingSummaryMock).not.toHaveBeenCalled();
    });

    it("renders OnboardingEntry card with admin CTA for admins and restricted copy for non-admins", () => {
      const { rerender } = renderWithProviders(<OnboardingEntry />);
      expect(screen.getByTestId("settings-onboarding-link")).toHaveAttribute(
        "href",
        "/settings/onboarding",
      );

      roleState.isAdmin = false;
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <OnboardingEntry />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(screen.queryByTestId("settings-onboarding-link")).toBeNull();
      expect(screen.getByTestId("settings-onboarding-entry")).toHaveTextContent(
        enMessages.pages.settings.onboarding.nonAdminCopy,
      );
    });

    it("renders live platform summary, runtime flags, metric cards, and refreshes on demand", async () => {
      const user = userEvent.setup();
      getOnboardingSummaryMock.mockResolvedValue(buildSampleSummary());

      renderWithProviders(<OnboardingWizardPage />);

      expect(
        await screen.findByTestId("onboarding-server-version"),
      ).toHaveTextContent("v1.20.0");
      expect(
        screen.getByTestId("onboarding-environment-mode"),
      ).toHaveTextContent("production");

      expect(screen.getByTestId("onboarding-flag-pgHttpEntries")).toHaveAttribute(
        "data-enabled",
        "true",
      );
      expect(
        screen.getByTestId("onboarding-flag-deploymentInvestigation"),
      ).toHaveAttribute("data-enabled", "false");
      expect(screen.getByTestId("onboarding-flag-oidcConfigured")).toHaveAttribute(
        "data-enabled",
        "true",
      );

      const assetsCard = screen.getByTestId("onboarding-assets-card");
      expect(assetsCard).toHaveTextContent("48");
      expect(assetsCard).toHaveTextContent("20");
      expect(assetsCard).toHaveTextContent("12");

      const dbsCard = screen.getByTestId("onboarding-databases-card");
      expect(dbsCard).toHaveTextContent("9");
      expect(dbsCard).toHaveTextContent("7");
      expect(dbsCard).toHaveTextContent("3");
      expect(dbsCard).toHaveTextContent("5");

      const integrationsCard = screen.getByTestId(
        "onboarding-integrations-card",
      );
      expect(integrationsCard).toHaveTextContent("6");
      expect(integrationsCard).toHaveTextContent("4");

      await user.click(screen.getByTestId("onboarding-refresh-btn"));
      await waitFor(() =>
        expect(getOnboardingSummaryMock).toHaveBeenCalledTimes(2),
      );
    });

    it("mints a one-time scoped machine principal strictly in memory, injects it into matching snippets, and clears it cleanly", async () => {
      const user = userEvent.setup();
      getOnboardingSummaryMock.mockResolvedValue(buildSampleSummary());
      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 91,
          name: "prod-k8s-collector",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 191,
          machinePrincipalId: 91,
          scopes: ["inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_ephemeral_secret_987654",
      });

      renderWithProviders(<OnboardingWizardPage />);
      await screen.findByTestId("onboarding-server-version");

      // Before minting: placeholder appears in K8s YAML
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );

      // Type principal name & mint scoped token
      await user.type(
        screen.getByTestId("onboarding-token-name-input"),
        "prod-k8s-collector",
      );
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));

      await waitFor(() =>
        expect(createMachinePrincipalMock).toHaveBeenCalledWith({
          name: "prod-k8s-collector",
          scopes: ["inventory:ingest"],
        }),
      );

      // Secret appears in memory banner and inside K8s YAML
      expect(
        await screen.findByTestId("onboarding-minted-token-secret"),
      ).toHaveTextContent("chmp_ephemeral_secret_987654");
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        "chmp_ephemeral_secret_987654",
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).not.toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );

      // Security invariant: secret MUST NEVER be persisted in browser storage
      expect(JSON.stringify(window.localStorage)).not.toContain(
        "chmp_ephemeral_secret_987654",
      );
      expect(JSON.stringify(window.sessionStorage)).not.toContain(
        "chmp_ephemeral_secret_987654",
      );

      // Switch to Cloud & Host tab -> AWS uses inventory:ingest so token is injected
      await user.click(screen.getByTestId("onboarding-tab-cloudHost"));
      expect(screen.getByTestId("onboarding-cloud-cli")).toHaveTextContent(
        "chmp_ephemeral_secret_987654",
      );

      // Switch provider to Git Service Catalog (requires inventory:catalog-sync) -> MUST NOT inject inventory:ingest token!
      await user.click(screen.getByTestId("onboarding-cloud-provider-select"));
      await user.click(screen.getByTestId("onboarding-cloud-provider-git"));
      expect(screen.getByTestId("onboarding-cloud-cli")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );
      expect(screen.getByTestId("onboarding-cloud-cli")).not.toHaveTextContent(
        "chmp_ephemeral_secret_987654",
      );

      // Clear token -> wipes banner and reverts K8s YAML back to placeholder
      await user.click(screen.getByTestId("onboarding-clear-token-btn"));
      expect(
        screen.queryByTestId("onboarding-minted-token-banner"),
      ).toBeNull();
      await user.click(screen.getByTestId("onboarding-tab-k8s"));
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).not.toHaveTextContent(
        "chmp_ephemeral_secret_987654",
      );
    });

    it("renders all 6 integration tabs, triggers DBOnboardingHubTrigger, and dispatches BYOA settings event", async () => {
      const user = userEvent.setup();
      getOnboardingSummaryMock.mockResolvedValue(buildSampleSummary());
      const byoaEvents: number[] = [];
      const onOpenByoa = () => byoaEvents.push(1);
      window.addEventListener(OPEN_BYOA_SETTINGS_EVENT, onOpenByoa);

      try {
        renderWithProviders(<OnboardingWizardPage />);
        await screen.findByTestId("onboarding-server-version");

        // Tab 3: Databases & DDL Runner
        await user.click(screen.getByTestId("onboarding-tab-databases"));
        const dbPanel = screen.getByTestId("onboarding-panel-databases");
        expect(
          within(dbPanel).getByTestId("db-onboarding-hub-trigger"),
        ).toBeVisible();
        expect(
          within(dbPanel).getByTestId("onboarding-db-link-piiDiscovery"),
        ).toHaveAttribute("href", "/databases/dictionary?tab=pii");
        expect(
          within(dbPanel).getByTestId("onboarding-ddl-runner-snippet"),
        ).toHaveTextContent("ghcr.io/fanduzi/controlhub-ddl-runner:v1.20.0");

        // Tab 4: Prometheus & Alerts
        await user.click(screen.getByTestId("onboarding-tab-observability"));
        expect(
          screen.getByTestId("onboarding-prometheus-yaml"),
        ).toHaveTextContent('metrics_path: "/metrics"');
        expect(
          screen.getByTestId("onboarding-alert-integrations-link"),
        ).toHaveAttribute("href", "/settings/alert-integrations");
        expect(
          screen.getByTestId("onboarding-investigation-env"),
        ).toHaveTextContent("CONTROLHUB_DEPLOYMENT_INVESTIGATION=on");

        // Tab 5: SSO & IM Approvals
        await user.click(screen.getByTestId("onboarding-tab-ssoIm"));
        expect(
          screen.getByTestId("onboarding-sso-link-security"),
        ).toHaveAttribute("href", "/settings/security");
        expect(
          screen.getByTestId("onboarding-sso-link-imCallbacks"),
        ).toHaveAttribute("href", "/settings/im-callbacks");
        expect(
          screen.getByTestId("onboarding-sso-link-webhooks"),
        ).toHaveAttribute("href", "/settings/webhooks");
        expect(
          screen.getByTestId("onboarding-sso-link-schedules"),
        ).toHaveAttribute("href", "/schedules");

        // Tab 6: Local AI (BYOA Bridge + MCP)
        await user.click(screen.getByTestId("onboarding-tab-localAi"));
        expect(
          screen.getByTestId("onboarding-local-ai-unix"),
        ).toHaveTextContent("/agent-bridge/install.sh");
        expect(
          screen.getByTestId("onboarding-local-ai-windows"),
        ).toHaveTextContent("/agent-bridge/install.ps1");

        await user.click(screen.getByTestId("onboarding-open-byoa-btn"));
        expect(byoaEvents).toHaveLength(1);
      } finally {
        window.removeEventListener(OPEN_BYOA_SETTINGS_EVENT, onOpenByoa);
      }
    });
  });

  describe("4. Deterministic Snippet Generation & YAML / Shell Injection Quoting", () => {
    it("escapes single quotes, double quotes, command substitutions, and strips newlines in shell/PowerShell/YAML", () => {
      expect(shellSingleQuote("prod'$(rm -rf /)\n;evil")).toBe(
        "'prod'\\''$(rm -rf /);evil'",
      );
      expect(psSingleQuote("https://a.example/x'y\n;calc")).toBe(
        "'https://a.example/x''y;calc'",
      );
      expect(yamlDoubleQuote('ns": bad\n  injected: true')).toBe(
        '"ns\\": bad  injected: true"',
      );
      expect(normalizeOnboardingOrigin("javascript:alert(1)")).toBe(
        "https://controlhub.example.com",
      );
      expect(normalizeOnboardingOrigin("https://user:pass@evil.local")).toBe(
        "https://controlhub.example.com",
      );
      expect(normalizeOnboardingOrigin("https://ops.corp.internal:8443/foo")).toBe(
        "https://ops.corp.internal:8443",
      );
    });

    it("generates hardened read-only Kubernetes YAML without secret/configmap access and safely quotes adversarial inputs", () => {
      const yaml = buildK8sCollectorManifest({
        origin: "https://ch.corp.internal",
        namespace: 'ops"\n  injected: yes',
        schedule: "*/5 * * * *\nmalicious: true",
        clusterName: "prod: #cluster [1]",
        environment: "prod'$(whoami)",
        imageTag: "v1.20.0; rm -rf /",
        token: "chmp_tok\"en\nline2",
      });

      // Invalid image tag falls back safely to v1.20.0
      expect(yaml).toContain('"ghcr.io/fanduzi/controlhub:v1.20.0"');
      // Adversarial inputs stay safely quoted on single lines
      expect(yaml).toContain('namespace: "ops\\"  injected: yes"');
      expect(yaml).toContain('schedule: "*/5 * * * *malicious: true"');
      expect(yaml).toContain('"prod: #cluster [1]"');
      expect(yaml).toContain('"prod\'$(whoami)"');
      expect(yaml).toContain('CONTROLHUB_COLLECTOR_TOKEN: "chmp_tok\\"enline2"');
      // Never grants ClusterRole access to secrets or configmaps
      expect(yaml).not.toMatch(/resources:.*secrets/i);
      expect(yaml).not.toMatch(/resources:.*configmaps/i);
      // Hardened pod securityContext
      expect(yaml).toContain("runAsNonRoot: true");
      expect(yaml).toContain("readOnlyRootFilesystem: true");
      expect(yaml).toContain("allowPrivilegeEscalation: false");
    });

    it("generates safely quoted CLI snippets for Cloud, Host, Git, DDL Runner, Prometheus, and Local AI", () => {
      const aws = buildCloudHostSnippet({
        provider: "aws",
        origin: "https://ch.corp.internal",
        region: "us-east-1'; touch /tmp/pwn",
        environment: "prod",
        accountLabel: "main'acct",
      });
      expect(aws.requiredScope).toBe("inventory:ingest");
      expect(aws.cliCommand).toContain(
        "--region 'us-east-1'\\''; touch /tmp/pwn'",
      );
      expect(aws.cliCommand).toContain("--account-label 'main'\\''acct'");

      const git = buildCloudHostSnippet({
        provider: "git",
        origin: "https://ch.corp.internal",
        repoPath: "/srv/my'repo",
      });
      expect(git.requiredScope).toBe("inventory:catalog-sync");
      expect(git.cliCommand).toContain("--repo '/srv/my'\\''repo'");

      const ddl = buildDdlRunnerSnippet({
        origin: "https://ch.corp.internal",
        imageTag: "v1.20.0",
        runnerName: "runner'01",
      });
      expect(ddl).toContain("--name 'runner'\\''01'");
      expect(ddl).toContain("ghcr.io/fanduzi/controlhub-ddl-runner:v1.20.0");

      const prom = buildPrometheusScrapeYaml({
        origin: "https://ch.corp.internal:9443",
        scrapeInterval: '15s"\n  evil: true',
      });
      expect(prom).toContain('scrape_interval: "15s\\"  evil: true"');
      expect(prom).toContain('- "ch.corp.internal:9443"');

      const ai = buildLocalAiSnippets("https://ch.corp.internal");
      expect(ai.unixOneLiner).toBe(
        "curl -fsSL 'https://ch.corp.internal/agent-bridge/install.sh' | bash",
      );
      expect(ai.windowsOneLiner).toBe(
        "irm 'https://ch.corp.internal/agent-bridge/install.ps1' | iex",
      );
    });
  });
});
