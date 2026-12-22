import { IntlProvider } from "use-intl";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Sidebar } from "@/components/app-shell/sidebar";
import { resetSidebarGroupsStateCacheForTests } from "@/components/app-shell/use-sidebar-groups-state";
import { resetWorkspaceStateCacheForTests } from "@/components/app-shell/use-workspace-state";
import messages from "@/messages/en.json";

let isAdmin = true;
vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => isAdmin,
}));

const searchParams = new URLSearchParams();

vi.mock("@/lib/router", () => ({
  useSearchParams: () => searchParams,
}));

let currentEnvironmentId = "";
let environments = [
  {
    id: "env-prod",
    name: "Production",
    slug: "prod",
    description: "",
    createdAt: "",
  },
  {
    id: "env-stage",
    name: "Staging",
    slug: "staging",
    description: "",
    createdAt: "",
  },
];

vi.mock("@/components/providers/environment-provider", () => ({
  useEnvironment: () => ({
    environments,
    currentEnvironmentId,
  }),
}));

describe("Sidebar", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetSidebarGroupsStateCacheForTests();
    resetWorkspaceStateCacheForTests();
    isAdmin = true;
    currentEnvironmentId = "";
    environments = [
      {
        id: "env-prod",
        name: "Production",
        slug: "prod",
        description: "",
        createdAt: "",
      },
      {
        id: "env-stage",
        name: "Staging",
        slug: "staging",
        description: "",
        createdAt: "",
      },
    ];
    searchParams.delete("environmentId");
    searchParams.delete("environment");
  });

  it("hides the admin-only audits navigation for non-admin operators", () => {
    isAdmin = false;

    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/resources" />
      </IntlProvider>,
    );

    expect(screen.queryByRole("link", { name: "Audits" })).toBeNull();
    expect(screen.getByRole("link", { name: "Resources" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Investigations" }),
    ).toHaveAttribute("href", "/investigations");
  });

  it("shows the audits and onboarding navigation for administrators and omits secondary settings shortcuts", () => {
    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/resources" />
      </IntlProvider>,
    );

    expect(screen.getByRole("link", { name: "Audits" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Onboarding & Setup" }),
    ).toHaveAttribute("href", "/settings/onboarding");
    expect(
      screen.queryByRole("link", { name: "Machine principals" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Alert Integrations" }),
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "SQL Audit Rules" })).toBeNull();
  });

  it("renders workspace-scoped navigation groups in order and allows in-place workspace switching", async () => {
    const user = userEvent.setup();

    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/overview" />
      </IntlProvider>,
    );

    // Defaults to Database workspace on shared /overview
    const dbTab = document.querySelector<HTMLButtonElement>(
      'button[data-workspace-tab="database"]',
    )!;
    const sreTab = document.querySelector<HTMLButtonElement>(
      'button[data-workspace-tab="sre"]',
    )!;
    expect(dbTab).toHaveAttribute("aria-pressed", "true");
    expect(sreTab).toHaveAttribute("aria-pressed", "false");

    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/overview",
    );
    expect(
      screen.getByRole("link", { name: "Query Workbench" }),
    ).toHaveAttribute("href", "/query");
    expect(screen.getByRole("link", { name: "Databases" })).toHaveAttribute(
      "href",
      "/databases",
    );
    expect(screen.getByRole("link", { name: "Data Exports" })).toHaveAttribute(
      "href",
      "/query/exports",
    );
    expect(screen.getByRole("link", { name: "Audits" })).toHaveAttribute(
      "href",
      "/audits",
    );
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(screen.queryByRole("link", { name: "Resources" })).toBeNull();

    // Switch to SRE & Ops workspace in place
    await user.click(sreTab);
    expect(sreTab).toHaveAttribute("aria-pressed", "true");
    expect(dbTab).toHaveAttribute("aria-pressed", "false");

    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/overview",
    );
    expect(screen.getByRole("link", { name: "Resources" })).toHaveAttribute(
      "href",
      "/resources",
    );
    expect(
      screen.getByRole("link", { name: "Investigations" }),
    ).toHaveAttribute("href", "/investigations");
    expect(screen.getByRole("link", { name: "Audits" })).toHaveAttribute(
      "href",
      "/audits",
    );
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(screen.queryByRole("link", { name: "Databases" })).toBeNull();
  });

  it("marks the active route for the current console section and syncs workspace on SRE routes", () => {
    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/resources" />
      </IntlProvider>,
    );

    expect(screen.getByRole("link", { name: "Resources" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("preserves environment scope only on pages that support environment-scoped URLs across both workspaces", async () => {
    const user = userEvent.setup();
    searchParams.set("environment", "prod");

    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/resources" />
      </IntlProvider>,
    );

    // SRE workspace active on /resources
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/overview?environment=prod",
    );
    expect(screen.getByRole("link", { name: "Resources" })).toHaveAttribute(
      "href",
      "/resources?environment=prod",
    );
    expect(screen.getByRole("link", { name: "Topology" })).toHaveAttribute(
      "href",
      "/topology?environment=prod",
    );
    expect(screen.getByRole("link", { name: "Audits" })).toHaveAttribute(
      "href",
      "/audits?environment=prod",
    );
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );

    // Switch in-place to Database workspace
    await user.click(
      document.querySelector<HTMLButtonElement>(
        'button[data-workspace-tab="database"]',
      )!,
    );
    expect(screen.getByRole("link", { name: "Databases" })).toHaveAttribute(
      "href",
      "/databases?environment=prod",
    );
    expect(
      screen.getByRole("link", { name: "Query Workbench" }),
    ).toHaveAttribute("href", "/query?environment=prod");
    expect(screen.getByRole("link", { name: "Data Exports" })).toHaveAttribute(
      "href",
      "/query/exports",
    );
  });

  it("falls back to provider environment context when the URL is not environment-scoped", async () => {
    const user = userEvent.setup();
    currentEnvironmentId = "env-prod";

    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/audits" />
      </IntlProvider>,
    );

    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/overview?environment=prod",
    );
    expect(screen.getByRole("link", { name: "Databases" })).toHaveAttribute(
      "href",
      "/databases?environment=prod",
    );
    expect(screen.getByRole("link", { name: "Audits" })).toHaveAttribute(
      "href",
      "/audits?environment=prod",
    );

    await user.click(
      document.querySelector<HTMLButtonElement>(
        'button[data-workspace-tab="sre"]',
      )!,
    );
    expect(screen.getByRole("link", { name: "Resources" })).toHaveAttribute(
      "href",
      "/resources?environment=prod",
    );
  });

  it("prefers readable environment slug links over raw ids for environment-scoped navigation", async () => {
    const user = userEvent.setup();
    searchParams.set("environment", "staging");
    searchParams.set("environmentId", "env-stage");

    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/resources" />
      </IntlProvider>,
    );

    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/overview?environment=staging",
    );
    expect(screen.getByRole("link", { name: "Resources" })).toHaveAttribute(
      "href",
      "/resources?environment=staging",
    );
    expect(screen.getByRole("link", { name: "Audits" })).toHaveAttribute(
      "href",
      "/audits?environment=staging",
    );

    await user.click(
      document.querySelector<HTMLButtonElement>(
        'button[data-workspace-tab="database"]',
      )!,
    );
    expect(screen.getByRole("link", { name: "Databases" })).toHaveAttribute(
      "href",
      "/databases?environment=staging",
    );
  });

  it("falls back to the known environment slug when the URL slug is invalid", () => {
    searchParams.set("environment", "unknown");
    currentEnvironmentId = "env-stage";

    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/resources" />
      </IntlProvider>,
    );

    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/overview?environment=staging",
    );
    expect(screen.getByRole("link", { name: "Resources" })).toHaveAttribute(
      "href",
      "/resources?environment=staging",
    );
  });

  it("keeps the collapse control sticky and self-describing when expanded", async () => {
    const user = userEvent.setup();
    const onToggleCollapse = vi.fn();

    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar
          pathname="/resources"
          collapsed={false}
          onToggleCollapse={onToggleCollapse}
        />
      </IntlProvider>,
    );

    const collapseControl = screen.getByRole("button", {
      name: "Collapse sidebar",
    });

    expect(collapseControl).toHaveTextContent("Collapse sidebar");
    expect(collapseControl.closest("div")).toHaveAttribute(
      "data-sidebar-collapse-control",
      "sticky",
    );

    await user.click(collapseControl);

    expect(onToggleCollapse).toHaveBeenCalledTimes(1);
  });

  it("renders the collapsed expand control and workspace switcher without nesting button elements", () => {
    const { container } = render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar
          pathname="/resources"
          collapsed
          onToggleCollapse={() => undefined}
        />
      </IntlProvider>,
    );

    expect(container.querySelector("button button")).toBeNull();
    expect(
      container.querySelector('button[data-workspace-tab="database"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('button[data-workspace-tab="sre"]'),
    ).not.toBeNull();
  });

  it("keeps the collapsed control icon-only with an accessible tooltip label", async () => {
    const user = userEvent.setup();

    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar
          pathname="/resources"
          collapsed
          onToggleCollapse={() => undefined}
        />
      </IntlProvider>,
    );

    const expandControl = screen.getByRole("button", {
      name: "Expand sidebar",
    });

    expect(expandControl).not.toHaveTextContent("Expand sidebar");
    expect(expandControl.closest("div")).toHaveAttribute(
      "data-sidebar-collapse-control",
      "sticky",
    );

    await user.hover(expandControl);

    expect(await screen.findByText("Expand sidebar")).toBeInTheDocument();
  });

  it("does not present CMDB as a competing inventory model", () => {
    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/resources" />
      </IntlProvider>,
    );

    const links = screen.getAllByRole("link");
    const linkTexts = links.map((link) => link.textContent);
    expect(linkTexts).not.toContain("CMDB");

    expect(screen.queryByRole("link", { name: /cmdb/i })).toBeNull();
  });

  it("presents Resources as the canonical inventory entry", () => {
    render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/resources" />
      </IntlProvider>,
    );

    const resourcesLink = screen.getByRole("link", { name: "Resources" });
    expect(resourcesLink).toHaveAttribute("href", "/resources");
  });

  it("renders localized domain group headings per workspace when expanded and hides them when collapsed", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/overview" collapsed={false} />
      </IntlProvider>,
    );

    // Database workspace headings
    expect(screen.getByText("Query & Schema")).toBeInTheDocument();
    expect(screen.getByText("Data Requests")).toBeInTheDocument();
    expect(screen.getByText("Governance & Setup")).toBeInTheDocument();
    expect(screen.queryByText("Home")).toBeNull();
    expect(screen.queryByText("Assets & Topology")).toBeNull();

    // Switch to SRE & Ops workspace
    await user.click(
      document.querySelector<HTMLButtonElement>(
        'button[data-workspace-tab="sre"]',
      )!,
    );
    expect(screen.getByText("Assets & Topology")).toBeInTheDocument();
    expect(screen.getByText("Changes & Response")).toBeInTheDocument();
    expect(screen.getByText("Automation & Dashboards")).toBeInTheDocument();
    expect(screen.getByText("Governance & Setup")).toBeInTheDocument();
    expect(screen.queryByText("Query & Schema")).toBeNull();

    // Collapse sidebar: group headings hide
    rerender(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/overview" collapsed />
      </IntlProvider>,
    );

    expect(screen.queryByText("Assets & Topology")).toBeNull();
    expect(screen.queryByText("Governance & Setup")).toBeNull();
  });

  it("highlights Onboarding & Setup on /settings/onboarding and Settings on secondary /settings/* routes", () => {
    const { rerender } = render(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/settings/onboarding" />
      </IntlProvider>,
    );

    expect(
      screen.getByRole("link", { name: "Onboarding & Setup" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Settings" })).not.toHaveAttribute(
      "aria-current",
      "page",
    );

    rerender(
      <IntlProvider locale="en" messages={messages}>
        <Sidebar pathname="/settings/machine-principals" />
      </IntlProvider>,
    );

    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("link", { name: "Onboarding & Setup" }),
    ).not.toHaveAttribute("aria-current", "page");
  });
});
