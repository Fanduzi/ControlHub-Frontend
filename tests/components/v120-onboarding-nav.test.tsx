import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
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
  listEnvironmentsMock,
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
  listEnvironmentsMock: vi.fn(),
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

vi.mock("@/services/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/settings")>();
  return {
    ...actual,
    listEnvironments: (...args: unknown[]) => listEnvironmentsMock(...args),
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
import {
  resetWorkspaceStateCacheForTests,
  SIDEBAR_WORKSPACE_STORAGE_KEY,
} from "@/components/app-shell/use-workspace-state";
import { OnboardingEntry } from "@/components/settings/onboarding/onboarding-entry";
import {
  buildCloudHostSnippet,
  buildDdlRunnerSnippet,
  buildK8sCollectorManifest,
  buildLocalAiSnippets,
  buildPrometheusScrapeYaml,
  cronEscapeCommand,
  k8sArgYamlDoubleQuote,
  MACHINE_TOKEN_PLACEHOLDER,
  normalizeOnboardingOrigin,
  psSingleQuote,
  shellSingleQuote,
  systemdDoubleQuote,
  yamlDoubleQuote,
} from "@/components/settings/onboarding/onboarding-snippets";
import { OnboardingWizardPage } from "@/components/settings/onboarding/onboarding-wizard-page";
import { OPEN_BYOA_SETTINGS_EVENT } from "@/lib/ai-assistant-prefs";
import { ApiError } from "@/services/api-client";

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
        other: 0,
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

async function selectDropdownOption(
  user: ReturnType<typeof userEvent.setup>,
  triggerTestId: string,
  optionTestId: string,
) {
  const trigger = screen.getByTestId(triggerTestId);
  await user.click(trigger);
  await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "true"));
  const option = await screen.findByTestId(optionTestId);
  await user.click(option);
}

describe("v1.20.0 Release — Collapsible Sidebar Navigation & Company Onboarding Wizard", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetSidebarGroupsStateCacheForTests();
    resetWorkspaceStateCacheForTests();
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
    getOnboardingSummaryMock.mockReset();
    createMachinePrincipalMock.mockReset();
    listEnvironmentsMock.mockReset();
    copyToClipboardMock.mockResolvedValue(true);
    listEnvironmentsMock.mockResolvedValue([
      {
        id: 1,
        name: "Production",
        slug: "prod",
        tier: "production",
        description: "",
        createdAt: "2026-01-01T00:00:00Z",
      },
      {
        id: 2,
        name: "Staging",
        slug: "staging",
        tier: "staging",
        description: "",
        createdAt: "2026-01-01T00:00:00Z",
      },
    ]);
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
    resetWorkspaceStateCacheForTests();
  });

  it("pins package.json and agent-bridge FALLBACK_RELEASE_TAG to 1.20.1 / v1.20.1", () => {
    expect(packageJson.version).toBe("1.20.1");
    expect(FALLBACK_RELEASE_TAG).toBe("v1.20.1");
  });

  describe("1. Dual Workspace Switcher, Route Sync, Persistence, Badges & Collapsible opsTools", () => {
    it("defaults to Database workspace on /overview with Overview pinned above switcher, Query Workbench #1, and shared Governance at bottom", () => {
      renderWithProviders(
        <Sidebar pathname="/overview" onToggleCollapse={vi.fn()} />,
      );

      // Pinned group contains ONLY Overview and renders no heading label
      const pinnedGroup = document.querySelector('[data-nav-group="pinned"]')!;
      expect(within(pinnedGroup as HTMLElement).getAllByRole("link")).toHaveLength(1);
      expect(screen.getByRole("link", { name: "Overview" })).toBeVisible();
      expect(
        document.querySelector('[data-nav-group-toggle="pinned"]'),
      ).toBeNull();

      // Switcher sits below pinned Overview and defaults to Database
      const switcher = screen.getByTestId("sidebar-workspace-switcher");
      expect(switcher).toHaveAttribute("role", "group");
      const dbTab = document.querySelector<HTMLButtonElement>(
        'button[data-workspace-tab="database"]',
      )!;
      const sreTab = document.querySelector<HTMLButtonElement>(
        'button[data-workspace-tab="sre"]',
      )!;
      expect(dbTab).toHaveAttribute("aria-pressed", "true");
      expect(sreTab).toHaveAttribute("aria-pressed", "false");

      // Query Workbench is #1 inside Database workbench group
      const workbenchLinks = within(
        document.querySelector('[data-nav-group="workbench"]') as HTMLElement,
      ).getAllByRole("link");
      expect(workbenchLinks.map((el) => el.getAttribute("href"))).toEqual([
        "/query",
        "/databases",
        "/databases/dictionary",
        "/databases/schema-diff",
      ]);

      // Data Requests group is visible; SRE groups are hidden
      expect(screen.getByRole("link", { name: "Data Exports" })).toBeVisible();
      expect(
        screen.getByRole("link", { name: "Query Access Approvals" }),
      ).toBeVisible();
      expect(screen.queryByRole("link", { name: "Resources" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Changes" })).toBeNull();

      // Shared Governance group is visible at bottom
      expect(
        screen.getByRole("link", { name: "Onboarding & Setup" }),
      ).toBeVisible();
      expect(screen.getByRole("link", { name: "Audits" })).toBeVisible();
      expect(screen.getByRole("link", { name: "Settings" })).toBeVisible();
    });

    it("switches workspaces immediately in place on /query and /resources without navigation, persists across reloads, and keeps E2E collapse selector unambiguous", async () => {
      const user = userEvent.setup();
      const { unmount } = renderWithProviders(
        <Sidebar pathname="/query" onToggleCollapse={vi.fn()} />,
      );

      // E2E safety: switcher buttons and group toggles must NEVER contain 'collapse' or 'expand'
      const nonCollapseButtons = document.querySelectorAll<HTMLButtonElement>(
        "button[data-workspace-tab], button[data-nav-group-toggle]",
      );
      expect(nonCollapseButtons.length).toBeGreaterThanOrEqual(2);
      for (const btn of nonCollapseButtons) {
        expect(btn.textContent ?? "").not.toMatch(/collapse|expand/i);
        expect(btn.getAttribute("aria-label") ?? "").not.toMatch(
          /collapse|expand|展开|收起/i,
        );
      }

      // Click SRE & Ops pill while staying on /query -> switches in place immediately without navigating
      await user.click(
        document.querySelector<HTMLButtonElement>(
          'button[data-workspace-tab="sre"]',
        )!,
      );
      expect(routerPushMock).not.toHaveBeenCalled();
      expect(
        document.querySelector('button[data-workspace-tab="sre"]'),
      ).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("link", { name: "Resources" })).toBeVisible();
      expect(screen.getByRole("link", { name: "Changes" })).toBeVisible();
      expect(screen.getByRole("link", { name: "Settings" })).toBeVisible();
      expect(screen.queryByRole("link", { name: "Databases" })).toBeNull();
      expect(
        window.localStorage.getItem(SIDEBAR_WORKSPACE_STORAGE_KEY),
      ).toBe("sre");

      // Unmount and remount on shared /overview -> restores persisted "sre" workspace
      unmount();
      resetWorkspaceStateCacheForTests();
      renderWithProviders(
        <Sidebar pathname="/overview" onToggleCollapse={vi.fn()} />,
      );
      expect(
        document.querySelector('button[data-workspace-tab="sre"]'),
      ).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("link", { name: "Resources" })).toBeVisible();
    });

    it("syncs workspace immediately on route mount/change without flash and keeps chosen workspace on shared routes", async () => {
      const user = userEvent.setup();
      // Even with empty storage (default "database"), mounting on /resources immediately activates "sre"
      const { rerender } = renderWithProviders(
        <Sidebar pathname="/resources" onToggleCollapse={vi.fn()} />,
      );
      expect(
        document.querySelector('button[data-workspace-tab="sre"]'),
      ).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("link", { name: "Resources" })).toHaveAttribute(
        "aria-current",
        "page",
      );

      // Navigating to shared /settings keeps "sre"
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar pathname="/settings" onToggleCollapse={vi.fn()} />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(
        document.querySelector('button[data-workspace-tab="sre"]'),
      ).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("link", { name: "Resources" })).toBeVisible();

      // Navigating to /settings/query-approvals (Database-owned) auto-syncs to "database"
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar
              pathname="/settings/query-approvals"
              onToggleCollapse={vi.fn()}
            />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(
        document.querySelector('button[data-workspace-tab="database"]'),
      ).toHaveAttribute("aria-pressed", "true");
      expect(
        screen.getByRole("link", { name: "Query Access Approvals" }),
      ).toHaveAttribute("aria-current", "page");

      // Explicit click to "sre" while on /settings/query-approvals sticks in place
      await user.click(
        document.querySelector<HTMLButtonElement>(
          'button[data-workspace-tab="sre"]',
        )!,
      );
      expect(
        document.querySelector('button[data-workspace-tab="sre"]'),
      ).toHaveAttribute("aria-pressed", "true");

      // Visiting shared /overview keeps the chosen "sre" workspace
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar pathname="/overview" onToggleCollapse={vi.fn()} />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(
        document.querySelector('button[data-workspace-tab="sre"]'),
      ).toHaveAttribute("aria-pressed", "true");

      // Visiting /databases auto-syncs back to "database"
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar pathname="/databases" onToggleCollapse={vi.fn()} />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(
        document.querySelector('button[data-workspace-tab="database"]'),
      ).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("link", { name: "Databases" })).toHaveAttribute(
        "aria-current",
        "page",
      );
    });

    it("shows cross-workspace amber badge ONLY on the inactive workspace tab and respects role visibility", async () => {
      const user = userEvent.setup();
      pendingApprovalsState.value = {
        pendingChanges: 4,
        pendingDataExports: 2,
        readyDataExports: 1,
        pendingQueryAccess: 3,
        totalActionable: 9,
        isAdmin: true,
      };

      const { rerender } = renderWithProviders(
        <Sidebar pathname="/overview" />,
      );

      // Active = database: database badge hidden (items show individual badges); inactive sre badge shows 4
      expect(screen.queryByTestId("workspace-badge-database")).toBeNull();
      expect(screen.getByTestId("workspace-badge-sre")).toHaveTextContent("4");
      expect(screen.getByTestId("sidebar-badge-dataExports")).toHaveTextContent(
        "2",
      );
      expect(
        screen.getByTestId("sidebar-badge-queryApprovals"),
      ).toHaveTextContent("3");

      // Switch to SRE workspace: sre badge hides, inactive database badge shows 2 + 3 = 5
      await user.click(
        document.querySelector<HTMLButtonElement>(
          'button[data-workspace-tab="sre"]',
        )!,
      );
      expect(screen.queryByTestId("workspace-badge-sre")).toBeNull();
      expect(screen.getByTestId("workspace-badge-database")).toHaveTextContent(
        "5",
      );
      expect(screen.getByTestId("sidebar-badge-changes")).toHaveTextContent(
        "4",
      );

      // Non-admin in SRE workspace: admin-only queryApprovals count must NOT leak into database badge;
      // non-admin sees pendingDataExports (2) + readyDataExports (1) = 3
      roleState.isAdmin = false;
      pendingApprovalsState.value = {
        ...pendingApprovalsState.value,
        isAdmin: false,
      };
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar pathname="/overview" />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(screen.getByTestId("workspace-badge-database")).toHaveTextContent(
        "3",
      );

      // Collapsed icon-rail mode still renders the inactive amber dot badge & tooltips
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar pathname="/overview" collapsed />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(screen.getByTestId("workspace-badge-database")).toBeInTheDocument();
      expect(screen.queryByTestId("workspace-badge-sre")).toBeNull();
    });

    it("keeps opsTools collapsed by default in SRE workspace, persists toggles, and auto-expands on active /schedules route", async () => {
      const user = userEvent.setup();
      const { unmount } = renderWithProviders(
        <Sidebar pathname="/resources" onToggleCollapse={vi.fn()} />,
      );

      const opsToggle = document.querySelector<HTMLButtonElement>(
        '[data-nav-group-toggle="opsTools"]',
      )!;
      expect(opsToggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("link", { name: "Schedules" })).toBeNull();

      // Expand opsTools -> persists under controlhub.sidebar.groups.v1
      await user.click(opsToggle);
      expect(opsToggle).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("link", { name: "Schedules" })).toBeVisible();
      expect(
        JSON.parse(
          window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY) ?? "{}",
        ),
      ).toEqual({ opsTools: false });

      // Persist explicit collapsed override, then mount on /schedules -> auto-expands without wiping saved override
      unmount();
      window.localStorage.setItem(
        SIDEBAR_GROUPS_STORAGE_KEY,
        JSON.stringify({ opsTools: true }),
      );
      resetSidebarGroupsStateCacheForTests();
      resetWorkspaceStateCacheForTests();

      renderWithProviders(<Sidebar pathname="/schedules" />);
      expect(
        document.querySelector('button[data-workspace-tab="sre"]'),
      ).toHaveAttribute("aria-pressed", "true");
      const forcedOpsToggle = document.querySelector<HTMLButtonElement>(
        '[data-nav-group-toggle="opsTools"]',
      )!;
      expect(forcedOpsToggle).toHaveAttribute("aria-expanded", "true");
      expect(forcedOpsToggle).toBeDisabled();
      expect(screen.getByRole("link", { name: "Schedules" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(
        JSON.parse(
          window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY) ?? "{}",
        ),
      ).toEqual({ opsTools: true });
    });

    it("keeps active Ops Tools disclosure disabled without mutating saved expanded preference when leaving back to /resources", async () => {
      const user = userEvent.setup();
      window.localStorage.setItem(
        SIDEBAR_GROUPS_STORAGE_KEY,
        JSON.stringify({ opsTools: false }),
      );
      resetSidebarGroupsStateCacheForTests();
      resetWorkspaceStateCacheForTests();

      const { rerender } = renderWithProviders(
        <Sidebar pathname="/schedules" />,
      );

      const opsToggle = document.querySelector<HTMLButtonElement>(
        '[data-nav-group-toggle="opsTools"]',
      )!;
      expect(opsToggle).toBeDisabled();
      expect(opsToggle).toHaveAttribute("aria-expanded", "true");

      // Repeated clicks on the forced-open active disclosure must not clobber storage
      await user.click(opsToggle);
      await user.click(opsToggle);
      expect(
        JSON.parse(
          window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY) ?? "{}",
        ),
      ).toEqual({ opsTools: false });

      // Leaving /schedules back to /resources keeps opsTools expanded as saved
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <Sidebar pathname="/resources" />
          </IntlProvider>
        </QueryClientProvider>,
      );
      const resourcesOpsToggle = document.querySelector<HTMLButtonElement>(
        '[data-nav-group-toggle="opsTools"]',
      )!;
      expect(resourcesOpsToggle).not.toBeDisabled();
      expect(resourcesOpsToggle).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("link", { name: "Schedules" })).toBeVisible();
    });

    it("omits decorative tab icon on badged inactive workspace pill to preserve label space on narrow sidebars", () => {
      pendingApprovalsState.value = {
        ...pendingApprovalsState.value,
        pendingChanges: 120,
        pendingDataExports: 0,
        readyDataExports: 0,
        pendingQueryAccess: 0,
        isAdmin: true,
      };

      renderWithProviders(<Sidebar pathname="/overview" />);
      const dbTab = document.querySelector<HTMLButtonElement>(
        'button[data-workspace-tab="database"]',
      )!;
      const sreTab = document.querySelector<HTMLButtonElement>(
        'button[data-workspace-tab="sre"]',
      )!;

      expect(dbTab.querySelector("svg")).not.toBeNull();
      expect(sreTab.querySelector("svg")).toBeNull();
      expect(screen.getByTestId("workspace-badge-sre")).toHaveTextContent(
        "99+",
      );
    });

    it("falls back to in-memory overrides on QuotaExceededError and recovers on cross-tab storage events for both workspace and opsTools", async () => {
      const user = userEvent.setup();
      const setItemSpy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(() => {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        });

      try {
        renderWithProviders(<Sidebar pathname="/overview" />);

        // Switch workspace under QuotaExceededError -> works via in-memory fallback
        await user.click(
          document.querySelector<HTMLButtonElement>(
            'button[data-workspace-tab="sre"]',
          )!,
        );
        expect(
          document.querySelector('button[data-workspace-tab="sre"]'),
        ).toHaveAttribute("aria-pressed", "true");

        // Expand opsTools under QuotaExceededError -> works via in-memory fallback
        const opsToggle = document.querySelector<HTMLButtonElement>(
          '[data-nav-group-toggle="opsTools"]',
        )!;
        expect(opsToggle).toHaveAttribute("aria-expanded", "false");
        await user.click(opsToggle);
        expect(opsToggle).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByRole("link", { name: "Schedules" })).toBeVisible();

        // Cross-tab storage events supersede both in-memory fallbacks cleanly
        setItemSpy.mockRestore();
        window.localStorage.setItem(
          SIDEBAR_GROUPS_STORAGE_KEY,
          JSON.stringify({ opsTools: true }),
        );
        act(() => {
          window.dispatchEvent(
            new StorageEvent("storage", { key: SIDEBAR_GROUPS_STORAGE_KEY }),
          );
        });
        await waitFor(() =>
          expect(opsToggle).toHaveAttribute("aria-expanded", "false"),
        );

        window.localStorage.setItem(SIDEBAR_WORKSPACE_STORAGE_KEY, "database");
        act(() => {
          window.dispatchEvent(
            new StorageEvent("storage", { key: SIDEBAR_WORKSPACE_STORAGE_KEY }),
          );
        });
        await waitFor(() =>
          expect(
            document.querySelector('button[data-workspace-tab="database"]'),
          ).toHaveAttribute("aria-pressed", "true"),
        );
      } finally {
        setItemSpy.mockRestore();
      }
    });

    it("synchronizes desktop and mobile sidebars via shared store and assigns unique aria-controls panel IDs", async () => {
      const user = userEvent.setup();
      const { rerender } = renderWithProviders(
        <div>
          <div data-testid="desktop-slot">
            <Sidebar pathname="/resources" />
          </div>
          <div data-testid="mobile-slot">
            <Sidebar pathname="/resources" onNavigate={vi.fn()} />
          </div>
        </div>,
      );

      const desktopSlot = screen.getByTestId("desktop-slot");
      const mobileSlot = screen.getByTestId("mobile-slot");

      // Both sidebars start on SRE and have unique aria-controls IDs for opsTools
      const desktopToggle = desktopSlot.querySelector<HTMLButtonElement>(
        '[data-nav-group-toggle="opsTools"]',
      )!;
      const mobileToggle = mobileSlot.querySelector<HTMLButtonElement>(
        '[data-nav-group-toggle="opsTools"]',
      )!;
      expect(desktopToggle.getAttribute("aria-controls")).toBeTruthy();
      expect(mobileToggle.getAttribute("aria-controls")).toBeTruthy();
      expect(desktopToggle.getAttribute("aria-controls")).not.toBe(
        mobileToggle.getAttribute("aria-controls"),
      );
      expect(
        desktopSlot.contains(
          document.getElementById(desktopToggle.getAttribute("aria-controls")!),
        ),
      ).toBe(true);
      expect(
        mobileSlot.contains(
          document.getElementById(mobileToggle.getAttribute("aria-controls")!),
        ),
      ).toBe(true);

      // Clicking Database on desktop immediately syncs mobile sidebar too
      await user.click(
        desktopSlot.querySelector<HTMLButtonElement>(
          'button[data-workspace-tab="database"]',
        )!,
      );
      expect(
        desktopSlot.querySelector('button[data-workspace-tab="database"]'),
      ).toHaveAttribute("aria-pressed", "true");
      expect(
        mobileSlot.querySelector('button[data-workspace-tab="database"]'),
      ).toHaveAttribute("aria-pressed", "true");

      // Mounting a fresh mobile Sheet sidebar while still on /resources preserves the desktop's explicit switch to Database
      rerender(
        <QueryClientProvider client={makeQueryClient()}>
          <IntlProvider locale="en" messages={enMessages}>
            <div>
              <div data-testid="desktop-slot">
                <Sidebar pathname="/resources" />
              </div>
              <div data-testid="fresh-mobile-slot">
                <Sidebar key="fresh-sheet" pathname="/resources" onNavigate={vi.fn()} />
              </div>
            </div>
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(
        screen
          .getByTestId("fresh-mobile-slot")
          .querySelector('button[data-workspace-tab="database"]'),
      ).toHaveAttribute("aria-pressed", "true");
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
    it("blocks non-admin operators without firing GET /admin/onboarding/summary or GET /environments", () => {
      roleState.isAdmin = false;
      renderWithProviders(<OnboardingWizardPage />);

      expect(screen.getByTestId("onboarding-admin-guard")).toBeVisible();
      expect(getOnboardingSummaryMock).not.toHaveBeenCalled();
      expect(listEnvironmentsMock).not.toHaveBeenCalled();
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

    it("defaults to loaded numeric environment ID with single-scope ingest, clears minted tokens on tab/provider/origin/role changes, and ignores late mint responses after Clear", async () => {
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

      const queryClient = makeQueryClient();
      const { rerender } = render(
        <QueryClientProvider client={queryClient}>
          <IntlProvider locale="en" messages={enMessages}>
            <OnboardingWizardPage />
          </IntlProvider>
        </QueryClientProvider>,
      );
      await screen.findByTestId("onboarding-server-version");
      await screen.findByTestId("onboarding-k8s-env-select");

      // Default environment resolves to numeric Production ID #1 so single-scope ingest works
      expect(screen.getByTestId("onboarding-k8s-yaml").textContent).toContain(
        '"--environment"\n                - "1"',
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );

      // Mint scoped token for K8s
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

      // Switching tabs MUST clear the minted token so principals are never reused across collectors
      await user.click(screen.getByTestId("onboarding-tab-cloudHost"));
      expect(
        screen.queryByTestId("onboarding-minted-token-banner"),
      ).toBeNull();
      expect(screen.getByTestId("onboarding-cloud-cli")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );
      expect(screen.getByTestId("onboarding-cloud-cli")).not.toHaveTextContent(
        "chmp_ephemeral_secret_987654",
      );

      // Mint on Cloud AWS -> switch provider to Aliyun -> MUST clear minted token
      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 92,
          name: "aws-collector",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 192,
          machinePrincipalId: 92,
          scopes: ["inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_aws_secret_111",
      });
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      expect(
        await screen.findByTestId("onboarding-minted-token-secret"),
      ).toHaveTextContent("chmp_aws_secret_111");
      expect(screen.getByTestId("onboarding-cloud-cli")).toHaveTextContent(
        "chmp_aws_secret_111",
      );

      await selectDropdownOption(
        user,
        "onboarding-cloud-provider-select",
        "onboarding-cloud-provider-aliyun",
      );
      expect(
        screen.queryByTestId("onboarding-minted-token-banner"),
      ).toBeNull();
      expect(screen.getByTestId("onboarding-cloud-cli")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );
      expect(screen.getByTestId("onboarding-cloud-cli")).not.toHaveTextContent(
        "chmp_aws_secret_111",
      );

      // Role drop & restore without unmount MUST clear minted token
      await user.click(screen.getByTestId("onboarding-tab-k8s"));
      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 93,
          name: "role-check-k8s",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 193,
          machinePrincipalId: 93,
          scopes: ["inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_role_drop_secret_222",
      });
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      expect(
        await screen.findByTestId("onboarding-minted-token-secret"),
      ).toHaveTextContent("chmp_role_drop_secret_222");

      roleState.isAdmin = false;
      rerender(
        <QueryClientProvider client={queryClient}>
          <IntlProvider locale="en" messages={enMessages}>
            <OnboardingWizardPage />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(screen.getByTestId("onboarding-admin-guard")).toBeVisible();

      roleState.isAdmin = true;
      rerender(
        <QueryClientProvider client={queryClient}>
          <IntlProvider locale="en" messages={enMessages}>
            <OnboardingWizardPage />
          </IntlProvider>
        </QueryClientProvider>,
      );
      expect(
        screen.queryByTestId("onboarding-minted-token-banner"),
      ).toBeNull();
      expect(screen.getByTestId("onboarding-k8s-yaml")).not.toHaveTextContent(
        "chmp_role_drop_secret_222",
      );

      // Deferred second mint after Clear MUST NOT resurrect a secret banner
      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 94,
          name: "first-mint",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 194,
          machinePrincipalId: 94,
          scopes: ["inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_first_visible_333",
      });
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      expect(
        await screen.findByTestId("onboarding-minted-token-secret"),
      ).toHaveTextContent("chmp_first_visible_333");

      let resolveSecondMint!: (value: unknown) => void;
      createMachinePrincipalMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecondMint = resolve;
          }),
      );
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      await user.click(screen.getByTestId("onboarding-clear-token-btn"));
      expect(
        screen.queryByTestId("onboarding-minted-token-banner"),
      ).toBeNull();

      resolveSecondMint({
        principal: {
          id: 95,
          name: "late-mint",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 195,
          machinePrincipalId: 95,
          scopes: ["inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_late_stale_444",
      });

      await waitFor(() =>
        expect(
          screen.queryByTestId("onboarding-minted-token-banner"),
        ).toBeNull(),
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).not.toHaveTextContent(
        "chmp_late_stale_444",
      );
    });

    it("binds minted tokens strictly to the issuing origin and invalidates in-flight/active tokens when origin changes or becomes invalid", async () => {
      const user = userEvent.setup();
      getOnboardingSummaryMock.mockResolvedValue(buildSampleSummary());
      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 101,
          name: "origin-bound-k8s",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 201,
          machinePrincipalId: 101,
          scopes: ["inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_origin_bound_secret_555",
      });

      renderWithProviders(<OnboardingWizardPage />);
      await screen.findByTestId("onboarding-server-version");
      await screen.findByTestId("onboarding-k8s-env-select");

      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      expect(
        await screen.findByTestId("onboarding-minted-token-secret"),
      ).toHaveTextContent("chmp_origin_bound_secret_555");

      // Change Server Origin to a different server -> clears token, disables minting, retains placeholder
      const originInput = screen.getByTestId("onboarding-origin-input");
      await user.clear(originInput);
      await user.type(originInput, "https://second.test");

      expect(
        screen.queryByTestId("onboarding-minted-token-banner"),
      ).toBeNull();
      expect(
        screen.getByTestId("onboarding-origin-mismatch-note"),
      ).toBeVisible();
      expect(screen.getByTestId("onboarding-mint-token-btn")).toBeDisabled();
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        "https://second.test",
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).not.toHaveTextContent(
        "chmp_origin_bound_secret_555",
      );

      // Invalid origin -> still placeholder + mismatch note
      await user.clear(originInput);
      await user.type(originInput, "not-a-valid-origin");
      expect(
        screen.getByTestId("onboarding-origin-mismatch-note"),
      ).toBeVisible();
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );

      // Reset origin back to current server -> start deferred mint -> change origin before resolve -> ignored
      await user.click(screen.getByTestId("onboarding-reset-origin-btn"));
      expect(
        screen.queryByTestId("onboarding-origin-mismatch-note"),
      ).toBeNull();

      let resolveDeferredOriginMint!: (value: unknown) => void;
      createMachinePrincipalMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDeferredOriginMint = resolve;
          }),
      );
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      await user.clear(originInput);
      await user.type(originInput, "https://third.test");

      resolveDeferredOriginMint({
        principal: {
          id: 102,
          name: "deferred-origin",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 202,
          machinePrincipalId: 102,
          scopes: ["inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_deferred_origin_666",
      });

      await waitFor(() =>
        expect(
          screen.queryByTestId("onboarding-minted-token-banner"),
        ).toBeNull(),
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).not.toHaveTextContent(
        "chmp_deferred_origin_666",
      );
    });

    it("switches to inventory:read + inventory:ingest when custom slug or empty environment list is used, and displays Git catalog principal ID binding & HTTPS warnings", async () => {
      const user = userEvent.setup();
      getOnboardingSummaryMock.mockResolvedValue(
        buildSampleSummary({
          runtimeFlags: {
            pgHttpEntries: true,
            metricsEnabled: true,
            deploymentInvestigation: false,
            builtinScheduler: true,
            personalQueryTokens: true,
            catalogCollectorConfigured: true,
            oidcConfigured: true,
          },
        }),
      );

      renderWithProviders(<OnboardingWizardPage />);
      await screen.findByTestId("onboarding-server-version");
      await screen.findByTestId("onboarding-k8s-env-select");

      // Switch to Staging (#2) from dropdown -> emits numeric ID "2" with single-scope inventory:ingest
      await selectDropdownOption(
        user,
        "onboarding-k8s-env-select",
        "onboarding-k8s-env-option-2",
      );
      expect(screen.getByTestId("onboarding-k8s-yaml").textContent).toContain(
        '"--environment"\n                - "2"',
      );
      expect(
        screen.getByTestId("onboarding-k8s-env-scope-note"),
      ).toHaveAttribute("data-mode", "numeric");

      // Mint ingest-only token on numeric env #2, then switch to custom slug -> clears ingest-only token!
      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 109,
          name: "numeric-k8s",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 209,
          machinePrincipalId: 109,
          scopes: ["inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_numeric_only_709",
      });
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      expect(
        await screen.findByTestId("onboarding-minted-token-secret"),
      ).toHaveTextContent("chmp_numeric_only_709");

      // Switch to custom environment slug -> clears ingest-only token & requires inventory:read + inventory:ingest
      await selectDropdownOption(
        user,
        "onboarding-k8s-env-select",
        "onboarding-k8s-env-option-custom",
      );
      expect(
        screen.queryByTestId("onboarding-minted-token-banner"),
      ).toBeNull();
      expect(screen.getByTestId("onboarding-k8s-yaml")).toHaveTextContent(
        MACHINE_TOKEN_PLACEHOLDER,
      );
      expect(screen.getByTestId("onboarding-k8s-yaml")).not.toHaveTextContent(
        "chmp_numeric_only_709",
      );
      const customEnvInput = screen.getByTestId("onboarding-k8s-env");
      await user.clear(customEnvInput);
      await user.type(customEnvInput, "staging");

      expect(
        screen.getByTestId("onboarding-k8s-env-scope-note"),
      ).toHaveAttribute("data-mode", "slug");

      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 110,
          name: "slug-k8s",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 210,
          machinePrincipalId: 110,
          scopes: ["inventory:read", "inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_dual_scope_777",
      });
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      await waitFor(() =>
        expect(createMachinePrincipalMock).toHaveBeenCalledWith(
          expect.objectContaining({
            scopes: ["inventory:read", "inventory:ingest"],
          }),
        ),
      );

      // Switch to Cloud & Host -> Git Service Catalog -> mint shows CONTROLHUB_CATALOG_COLLECTOR_ID binding & HTTP warning
      await user.click(screen.getByTestId("onboarding-tab-cloudHost"));
      await selectDropdownOption(
        user,
        "onboarding-cloud-provider-select",
        "onboarding-cloud-provider-git",
      );

      // jsdom default origin is http://localhost:3000 -> Git HTTP warning is shown
      expect(
        screen.getByTestId("onboarding-git-http-warning"),
      ).toBeVisible();
      expect(screen.getByTestId("onboarding-cloud-cli")).toHaveTextContent(
        "--ref HEAD",
      );
      expect(screen.getByTestId("onboarding-cloud-cli")).not.toHaveTextContent(
        "--fetch-main",
      );

      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 42,
          name: "git-catalog-prod",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 242,
          machinePrincipalId: 42,
          scopes: ["inventory:catalog-sync"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_git_catalog_888",
      });
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      const bindingBox = await screen.findByTestId(
        "onboarding-catalog-principal-binding",
      );
      expect(bindingBox).toHaveTextContent(
        "CONTROLHUB_CATALOG_COLLECTOR_ID=42",
      );
      expect(bindingBox).toHaveTextContent(/rotate the existing/i);
    });

    it("requests inventory:read + inventory:ingest when no environments exist yet", async () => {
      const user = userEvent.setup();
      getOnboardingSummaryMock.mockResolvedValue(buildSampleSummary());
      listEnvironmentsMock.mockResolvedValue([]);

      renderWithProviders(<OnboardingWizardPage />);
      await screen.findByTestId("onboarding-server-version");

      expect(screen.getByTestId("onboarding-k8s-env")).toHaveValue("production");
      expect(
        screen.getByTestId("onboarding-k8s-env-scope-note"),
      ).toHaveAttribute("data-mode", "slug");

      createMachinePrincipalMock.mockResolvedValueOnce({
        principal: {
          id: 111,
          name: "empty-env-k8s",
          createdByUserId: 1,
          createdAt: "2026-12-22T03:00:00Z",
        },
        credential: {
          id: 211,
          machinePrincipalId: 111,
          scopes: ["inventory:read", "inventory:ingest"],
          expiresAt: "2027-01-21T03:00:00Z",
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: "2026-12-22T03:00:00Z",
        },
        secret: "chmp_empty_env_999",
      });
      await user.click(screen.getByTestId("onboarding-mint-token-btn"));
      await waitFor(() =>
        expect(createMachinePrincipalMock).toHaveBeenCalledWith(
          expect.objectContaining({
            scopes: ["inventory:read", "inventory:ingest"],
          }),
        ),
      );
    });

    it("renders explicit loading/unavailable states instead of false/0 when summary is pending or fails, and preserves real false/0 once loaded", async () => {
      const user = userEvent.setup();

      // Case 0: summary is still pending -> shows loading/— instead of Off/0
      getOnboardingSummaryMock.mockImplementationOnce(
        () => new Promise(() => {}),
      );
      const pendingRender = renderWithProviders(<OnboardingWizardPage />);
      expect(
        screen.getByTestId("onboarding-summary-skeleton"),
      ).toBeVisible();
      await user.click(screen.getByTestId("onboarding-tab-observability"));
      expect(
        screen.getByTestId("onboarding-obs-metrics-status"),
      ).toHaveAttribute("data-status", "loading");
      expect(
        screen.getByTestId("onboarding-obs-metrics-status"),
      ).toHaveTextContent(enMessages.onboardingWizard.status.loading);
      expect(
        screen.getByTestId("onboarding-obs-alerts-count"),
      ).toHaveTextContent("—");
      await user.click(screen.getByTestId("onboarding-tab-localAi"));
      expect(
        screen.getByTestId("onboarding-local-ai-personal-tokens-badge"),
      ).toHaveTextContent(
        enMessages.onboardingWizard.tabs.localAi.personalTokensLoading,
      );
      pendingRender.unmount();

      // Case 1: summary fails (HTTP 500)
      getOnboardingSummaryMock.mockRejectedValueOnce(
        new ApiError(500, "Internal server error", undefined, "internal_error"),
      );

      const { unmount } = renderWithProviders(<OnboardingWizardPage />);
      await screen.findByTestId("onboarding-summary-error");

      // Databases tab shows '—' unavailable badge, not 0
      await user.click(screen.getByTestId("onboarding-tab-databases"));
      expect(
        screen.getByTestId("onboarding-db-count-databases"),
      ).toHaveAttribute("data-status", "unavailable");
      expect(
        screen.getByTestId("onboarding-db-count-databases"),
      ).toHaveTextContent("—");

      // Observability tab shows unavailable, NOT Off or 0
      await user.click(screen.getByTestId("onboarding-tab-observability"));
      expect(
        screen.getByTestId("onboarding-obs-metrics-status"),
      ).toHaveAttribute("data-status", "unavailable");
      expect(
        screen.getByTestId("onboarding-obs-metrics-status"),
      ).not.toHaveTextContent(enMessages.onboardingWizard.status.disabled);
      expect(
        screen.getByTestId("onboarding-obs-alerts-count"),
      ).toHaveTextContent("—");
      expect(
        screen.getByTestId("onboarding-obs-alerts-count"),
      ).not.toHaveTextContent("0");
      expect(
        screen.getByTestId("onboarding-obs-investigation-status"),
      ).not.toHaveTextContent(enMessages.onboardingWizard.status.disabled);

      // SSO & IM tab shows Unavailable / '—', NOT Not configured or 0
      await user.click(screen.getByTestId("onboarding-tab-ssoIm"));
      expect(
        screen.getByTestId("onboarding-sso-badge-security"),
      ).toHaveTextContent(enMessages.onboardingWizard.status.unavailable);
      expect(
        screen.getByTestId("onboarding-sso-badge-imCallbacks"),
      ).toHaveTextContent("—");

      // Local AI tab shows Unavailable, NOT Personal AI Tokens: Off
      await user.click(screen.getByTestId("onboarding-tab-localAi"));
      expect(
        screen.getByTestId("onboarding-local-ai-personal-tokens-badge"),
      ).toHaveTextContent(
        enMessages.onboardingWizard.tabs.localAi.personalTokensUnavailable,
      );
      unmount();

      // Case 2: summary resolves with real false and 0 values -> renders real Off / Not configured / 0
      getOnboardingSummaryMock.mockResolvedValueOnce(
        buildSampleSummary({
          runtimeFlags: {
            pgHttpEntries: false,
            metricsEnabled: false,
            deploymentInvestigation: false,
            builtinScheduler: false,
            personalQueryTokens: false,
            catalogCollectorConfigured: false,
            oidcConfigured: false,
          },
          assets: {
            totalActiveResources: 0,
            byOrigin: { manual: 0, k8s: 0, cloud: 0, host: 0, git: 0, other: 0 },
            activeDatabaseInstances: 0,
            readySqlQueryTargets: 0,
            managedWorkbookEngines: 0,
            enabledDiagnosticTargets: 0,
          },
          integrations: {
            activeAlertIntegrations: 0,
            activeImCallbacks: 0,
            activeWebhooks: 0,
            activeDdlRunners: 0,
            activeMachinePrincipals: 0,
            activeSchedules: 0,
          },
        }),
      );
      renderWithProviders(<OnboardingWizardPage />);
      await screen.findByTestId("onboarding-server-version");

      await user.click(screen.getByTestId("onboarding-tab-observability"));
      expect(
        screen.getByTestId("onboarding-obs-metrics-status"),
      ).toHaveTextContent(enMessages.onboardingWizard.status.disabled);
      expect(
        screen.getByTestId("onboarding-obs-alerts-count"),
      ).toHaveTextContent("0");

      await user.click(screen.getByTestId("onboarding-tab-ssoIm"));
      expect(
        screen.getByTestId("onboarding-sso-badge-security"),
      ).toHaveTextContent(enMessages.onboardingWizard.status.notConfigured);
      expect(
        screen.getByTestId("onboarding-sso-badge-imCallbacks"),
      ).toHaveTextContent("0");

      await user.click(screen.getByTestId("onboarding-tab-localAi"));
      expect(
        screen.getByTestId("onboarding-local-ai-personal-tokens-badge"),
      ).toHaveTextContent(
        enMessages.onboardingWizard.tabs.localAi.personalTokensOff,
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
          within(dbPanel).getByTestId("onboarding-ddl-http-warning"),
        ).toBeVisible();
        expect(
          within(dbPanel).getByTestId("onboarding-ddl-runner-snippet"),
        ).toHaveTextContent("ghcr.io/fanduzi/controlhub-ddl-runner:v1.20.0");
        expect(
          within(dbPanel).getByTestId("onboarding-ddl-runner-snippet"),
        ).toHaveTextContent("CONTROLHUB_URL=");
        expect(
          within(dbPanel).getByTestId("onboarding-ddl-runner-snippet"),
        ).not.toHaveTextContent("CONTROLHUB_SERVER_URL=");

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

    it("generates least-privilege read-only Kubernetes YAML, escapes $(VAR) in Container.args, and safely quotes adversarial inputs", () => {
      const yaml = buildK8sCollectorManifest({
        origin: "https://ch.corp.internal",
        namespace: 'ops"\n  injected: yes',
        schedule: "*/5 * * * *\nmalicious: true",
        clusterName: "zone-$(HOSTNAME)",
        environment: "prod'$(whoami)",
        imageTag: "v1.20.0; rm -rf /",
        token: "chmp_tok\"en\nline2",
      });

      // Invalid image tag falls back safely to FALLBACK_RELEASE_TAG (v1.20.1)
      expect(yaml).toContain('"ghcr.io/fanduzi/controlhub:v1.20.1"');
      // Adversarial inputs stay safely quoted on single lines and escape $ as $$ in Container.args
      expect(yaml).toContain('namespace: "ops\\"  injected: yes"');
      expect(yaml).toContain('schedule: "*/5 * * * *malicious: true"');
      expect(yaml).toContain('"zone-$$(HOSTNAME)"');
      expect(yaml).toContain('"prod\'$$(whoami)"');
      expect(k8sArgYamlDoubleQuote("a$(B)$C")).toBe('"a$$(B)$$C"');
      expect(yaml).toContain('CONTROLHUB_COLLECTOR_TOKEN: "chmp_tok\\"enline2"');
      // Least-privilege ClusterRole: strictly get/list on nodes, services, deployments, statefulsets, ingresses
      expect(yaml).toContain('resources: ["nodes", "services"]');
      expect(yaml).toContain('resources: ["deployments", "statefulsets"]');
      expect(yaml).toContain('resources: ["ingresses"]');
      expect(yaml).toContain('verbs: ["get", "list"]');
      expect(yaml).not.toMatch(/resources:.*namespaces/i);
      expect(yaml).not.toMatch(/resources:.*daemonsets/i);
      expect(yaml).not.toMatch(/verbs:.*watch/i);
      expect(yaml).not.toMatch(/resources:.*secrets/i);
      expect(yaml).not.toMatch(/resources:.*configmaps/i);
      // Hardened pod securityContext
      expect(yaml).toContain("runAsNonRoot: true");
      expect(yaml).toContain("readOnlyRootFilesystem: true");
      expect(yaml).toContain("allowPrivilegeEscalation: false");
    });

    it("generates safely quoted CLI, cron, systemd, Aliyun, DDL Runner, Prometheus, and checked Local AI snippets", () => {
      const aws = buildCloudHostSnippet({
        provider: "aws",
        origin: "https://ch.corp.internal",
        region: "us-east-1'; touch /tmp/pwn",
        environment: "1",
        accountLabel: "/srv/100%team/$foo\"bar\\baz",
      });
      expect(aws.requiredScope).toBe("inventory:ingest");
      expect(aws.requiredScopes).toEqual(["inventory:ingest"]);
      expect(aws.cliCommand).toContain(
        "--region 'us-east-1'\\''; touch /tmp/pwn'",
      );
      expect(aws.scheduleSnippet).toContain(
        '--account-label "/srv/100%%team/$$foo\\"bar\\\\baz"',
      );
      expect(systemdDoubleQuote('/srv/100%team/$foo"bar\\baz')).toBe(
        '"/srv/100%%team/$$foo\\"bar\\\\baz"',
      );

      // Aliyun uses backend default ALIBABA_CLOUD_ACCESS_KEY_* env vars
      const aliyun = buildCloudHostSnippet({
        provider: "aliyun",
        origin: "https://ch.corp.internal",
        environment: "1",
      });
      expect(aliyun.cliCommand).toContain("ALIBABA_CLOUD_ACCESS_KEY_ID=");
      expect(aliyun.cliCommand).toContain("ALIBABA_CLOUD_ACCESS_KEY_SECRET=");
      expect(aliyun.cliCommand).not.toContain("ALICLOUD_ACCESS_KEY_");

      // Non-numeric slug requires both inventory:read and inventory:ingest
      const hostSlug = buildCloudHostSnippet({
        provider: "host",
        origin: "https://ch.corp.internal",
        environment: "/srv/100%team/$foo",
      });
      expect(hostSlug.requiredScopes).toEqual([
        "inventory:read",
        "inventory:ingest",
      ]);
      expect(hostSlug.scheduleSnippet).toContain("'/srv/100\\%team/$foo'");

      // Git catalog sync uses --ref HEAD and escapes % for /etc/cron.d
      const git = buildCloudHostSnippet({
        provider: "git",
        origin: "https://ch.corp.internal",
        repoPath: "/srv/100%team/$foo",
      });
      expect(git.requiredScope).toBe("inventory:catalog-sync");
      expect(git.requiredScopes).toEqual(["inventory:catalog-sync"]);
      expect(git.cliCommand).toContain("--repo '/srv/100%team/$foo'");
      expect(git.cliCommand).toContain("--ref HEAD");
      expect(git.cliCommand).not.toContain("--fetch-main");
      expect(git.scheduleSnippet).toContain("--repo '/srv/100\\%team/$foo'");
      expect(git.scheduleSnippet).toContain("--ref HEAD");
      expect(git.scheduleSnippet).not.toContain("--fetch-main");
      expect(cronEscapeCommand("echo '100%ok'")).toBe("echo '100\\%ok'");

      // DDL Runner uses CONTROLHUB_URL, writable /tmp tmpfs, and WORK_DIR
      const ddl = buildDdlRunnerSnippet({
        origin: "https://ch.corp.internal",
        imageTag: "v1.20.0",
        runnerName: "runner'01",
      });
      expect(ddl).toContain("--name 'runner'\\''01'");
      expect(ddl).toContain("--read-only");
      expect(ddl).toContain("--tmpfs /tmp:rw,noexec,nosuid,size=64m");
      expect(ddl).toContain(
        "-e 'CONTROLHUB_URL=https://ch.corp.internal'",
      );
      expect(ddl).not.toContain("CONTROLHUB_SERVER_URL");
      expect(ddl).toContain(
        "-e 'CONTROLHUB_DDL_RUNNER_WORK_DIR=/tmp/ddl-runner-work'",
      );
      expect(ddl).toContain("ghcr.io/fanduzi/controlhub-ddl-runner:v1.20.0");

      const prom = buildPrometheusScrapeYaml({
        origin: "https://ch.corp.internal:9443",
        scrapeInterval: '15s"\n  evil: true',
      });
      expect(prom).toContain('scrape_interval: "15s\\"  evil: true"');
      expect(prom).toContain('- "ch.corp.internal:9443"');

      // Local AI uses checked download (no bare curl | bash)
      const ai = buildLocalAiSnippets("https://ch.corp.internal");
      expect(ai.unixOneLiner).toBe(
        `(tmp="$(mktemp)" && trap 'rm -f "$tmp"' EXIT && curl -fsSL 'https://ch.corp.internal/agent-bridge/install.sh' -o "$tmp" && [ -s "$tmp" ] && sh "$tmp")`,
      );
      expect(ai.unixOneLiner).not.toContain("| bash");
      expect(ai.windowsOneLiner).toBe(
        `$s = irm 'https://ch.corp.internal/agent-bridge/install.ps1'; if ([string]::IsNullOrWhiteSpace($s)) { throw 'Download failed' }; iex $s`,
      );
    });
  });
});
