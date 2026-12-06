import { NextIntlClientProvider } from "next-intl";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Topbar } from "@/components/app-shell/topbar";
import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import { ByoaCopilotProvider, useByoaCopilot } from "@/components/byoa/byoa-copilot-provider";
import { AGENT_BRIDGE_PROTOCOL_VERSION, DEFAULT_BRIDGE_URL } from "@/lib/agent-bridge-client";
import messages from "@/messages/en.json";

const replace = vi.fn();
const setEnvironmentId = vi.fn();
const searchParams = new URLSearchParams("page=3&q=orders");
let currentEnvironmentId: number | null = null;
let environments = [
  {
    id: 10000000,
    name: "Production",
    slug: "prod",
    description: "",
    createdAt: "",
  },
  {
    id: 10000001,
    name: "Staging",
    slug: "stage",
    description: "",
    createdAt: "",
  },
];

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => searchParams,
  usePathname: () => "/overview",
}));

vi.mock("@/components/providers/environment-provider", () => ({
  useEnvironment: () => ({
    environments,
    currentEnvironmentId,
    setEnvironmentId,
    loading: false,
  }),
}));

vi.mock("@/components/settings/language-switcher", () => ({
  LanguageSwitcher: () => <div>language-switcher</div>,
}));

vi.mock("@/components/settings/theme-toggle", () => ({
  ThemeToggle: () => <div>theme-toggle</div>,
}));

vi.mock("@/components/settings/accent-switcher", () => ({
  AccentSwitcher: () => <div>accent-switcher</div>,
}));

describe("Topbar", () => {
  beforeEach(() => {
    replace.mockClear();
    setEnvironmentId.mockClear();
    currentEnvironmentId = null;
    environments = [
      {
        id: 10000000,
        name: "Production",
        slug: "prod",
        description: "",
        createdAt: "",
      },
      {
        id: 10000001,
        name: "Staging",
        slug: "stage",
        description: "",
        createdAt: "",
      },
    ];
    searchParams.delete("environmentId");
    searchParams.delete("environment");
    searchParams.delete("engine");
    searchParams.delete("pageSize");
    searchParams.delete("targetResourceId");
    searchParams.delete("eventType");
    searchParams.delete("result");
    searchParams.delete("rootId");
    searchParams.delete("targetId");
    searchParams.delete("database");
    searchParams.delete("topologyDepth");
    searchParams.delete("topologyExpanded");
    searchParams.set("page", "3");
    searchParams.set("q", "orders");
  });

  it("updates environment in the current URL using a readable slug and resets to the first page", async () => {
    const user = userEvent.setup();

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/resources" />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Production" }));

    expect(setEnvironmentId).toHaveBeenCalledWith(10000000);
    expect(replace).toHaveBeenCalledWith(
      "/resources?page=1&q=orders&environment=prod",
    );
    expect(replace).toHaveBeenCalledOnce();
  });

  it("scopes Query with the normal selector while preserving its filters", async () => {
    const user = userEvent.setup();
    searchParams.set("engine", "mysql");
    searchParams.set("pageSize", "50");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/query" />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Production" }));

    expect(replace).toHaveBeenCalledWith(
      "/query?page=1&q=orders&engine=mysql&pageSize=50&environment=prod",
    );
  });

  it("drops the pinned target on environment switch at /query since targets are environment-scoped", async () => {
    const user = userEvent.setup();
    searchParams.set("targetId", "105");
    searchParams.set("database", "labdb");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/query" />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Production" }));

    expect(replace).toHaveBeenCalledWith(
      "/query?page=1&q=orders&environment=prod",
    );
  });

  it("scopes query disclosure policies with the normal selector", async () => {
    const user = userEvent.setup();

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/settings/query-disclosure-policies" />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Production" }));

    expect(replace).toHaveBeenCalledWith(
      "/settings/query-disclosure-policies?page=1&q=orders&environment=prod",
    );
  });

  it("clears the selected topology root while preserving topology controls on environment switch", async () => {
    const user = userEvent.setup();
    searchParams.set("rootId", "42");
    searchParams.set("topologyDepth", "3");
    searchParams.set("topologyExpanded", "1");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/topology" />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Production" }));

    expect(replace).toHaveBeenCalledWith(
      "/topology?q=orders&topologyDepth=3&topologyExpanded=1&environment=prod",
    );
  });

  it("prefers readable environment slug from the URL over provider state for the selected value", () => {
    currentEnvironmentId = 10000001;
    searchParams.set("environment", "prod");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/resources" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("combobox")).toHaveTextContent("Production");
  });

  it("does not fall back to provider environment when URL slug is unknown", () => {
    currentEnvironmentId = 10000001;
    searchParams.set("environment", "missing");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/resources" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("combobox")).toHaveTextContent("Unknown");
    expect(setEnvironmentId).not.toHaveBeenCalled();
  });

  it("treats the explicit all-environments URL as All and clears stale provider scope", async () => {
    currentEnvironmentId = 10000001;
    searchParams.set("environment", "all");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/overview" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("combobox")).toHaveTextContent("All");
    await waitFor(() => expect(setEnvironmentId).toHaveBeenCalledWith(null));
  });

  it("keeps All explicit in the URL so server pages cannot reuse stale scope", async () => {
    const user = userEvent.setup();
    currentEnvironmentId = 10000001;

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/overview" />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "All" }));

    expect(replace).toHaveBeenCalledWith(
      "/overview?page=1&q=orders&environment=all",
    );
  });

  it("ignores malformed numeric environmentId values from the URL", () => {
    currentEnvironmentId = 10000001;
    searchParams.set("environmentId", "10000000x");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/resources" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("combobox")).toHaveTextContent("Staging");
    expect(setEnvironmentId).not.toHaveBeenCalled();
  });

  it("ignores unsafe numeric environmentId values from the URL", () => {
    currentEnvironmentId = 10000001;
    searchParams.set("environmentId", "9007199254740992");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/resources" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("combobox")).toHaveTextContent("Staging");
    expect(setEnvironmentId).not.toHaveBeenCalled();
  });

  it("scopes audits with the visible selector and preserves audit filters", async () => {
    const user = userEvent.setup();
    searchParams.set("targetResourceId", "2");
    searchParams.set("eventType", "resource.updated");
    searchParams.set("result", "success");

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/audits" />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Production" }));

    expect(setEnvironmentId).toHaveBeenCalledWith(10000000);
    expect(replace).toHaveBeenCalledWith(
      "/audits?page=1&q=orders&targetResourceId=2&eventType=resource.updated&result=success&environment=prod",
    );
  });

  describe("sign-out", () => {
    const locationMock = {
      href: "http://localhost:3100/overview",
      origin: "http://localhost:3100",
      replace: vi.fn(),
    };
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      Object.defineProperty(window, "location", {
        configurable: true,
        value: locationMock,
      });
      window.sessionStorage.clear();
      document.cookie.split(";").forEach((cookie) => {
        const name = cookie.split("=")[0]?.trim();
        if (name) document.cookie = `${name}=; path=/; max-age=0`;
      });
      locationMock.href = "http://localhost:3100/overview";
      locationMock.replace.mockClear();
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    async function openMenuAndClickSignOut(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole("button", { name: /CH/ }));
      await user.click(await screen.findByRole("menuitem", { name: /sign out/i }));
    }

    it("leaves the console only after the BFF logout succeeded (session cleared server-side)", async () => {
      const user = userEvent.setup();
      fetchMock.mockResolvedValue({ ok: true, status: 200 });
      window.sessionStorage.setItem("controlhub.role", "admin");
      document.cookie = "controlhub.role=admin; path=/";

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <Topbar pathname="/overview" />
        </NextIntlClientProvider>,
      );

      await openMenuAndClickSignOut(user);

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith("/api/operator-session", {
          method: "DELETE",
          cache: "no-store",
        });
        expect(locationMock.replace).toHaveBeenCalledWith(
          "http://localhost:3100/login",
        );
      });
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it.each(["revoked", "unreachable"])("signs out after the local bridge is %s", async (outcome) => {
      const user = userEvent.setup();
      const revocation = Promise.withResolvers<Response>();
      const bridgeRevoke = `${DEFAULT_BRIDGE_URL}/v1/auth/session`;
      fetchMock.mockImplementation((url: string, init?: RequestInit) => {
        if (url === `${DEFAULT_BRIDGE_URL}/v1/pair`) {
          return Promise.resolve(Response.json({
            sessionToken: "paired-token",
            expiresAt: "2026-12-05T20:00:00Z",
            capabilities: {
              protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION, bridgeVersion: "0.1.0",
              mcpConfigured: false, adapters: [], workspaces: [],
            },
          }));
        }
        if (url === bridgeRevoke) return revocation.promise;
        return Promise.resolve(init?.method === "DELETE"
          ? new Response(null, { status: 204 }) : new Response(null, { status: 401 }));
      });
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <ByoaCopilotProvider>
            <Topbar pathname="/overview" />
            <ByoaCopilotDrawer />
          </ByoaCopilotProvider>
        </NextIntlClientProvider>,
      );
      const toggle = screen.getByTestId("topbar-byoa-toggle");
      expect(toggle).toHaveAccessibleName(/not paired/i);
      await user.click(toggle);
      await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-OK");
      await user.click(screen.getByTestId("byoa-connect-button"));
      await waitFor(() => expect(toggle).toHaveAccessibleName(/paired with local bridge/i));
      await user.click(screen.getByTestId("byoa-drawer-close"));
      await openMenuAndClickSignOut(user);

      expect(fetchMock).toHaveBeenCalledWith(bridgeRevoke, expect.objectContaining({
        method: "DELETE", keepalive: true, headers: expect.objectContaining({ Authorization: "Bearer paired-token" }),
      }));
      expect(fetchMock).not.toHaveBeenCalledWith("/api/operator-session", expect.objectContaining({ method: "DELETE" }));
      expect(locationMock.replace).not.toHaveBeenCalled();
      if (outcome === "revoked") revocation.resolve(new Response(null, { status: 204 }));
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith("/api/operator-session", expect.objectContaining({ method: "DELETE" }));
        expect(locationMock.replace).toHaveBeenCalledWith("http://localhost:3100/login");
      }, { timeout: 2500 });
    });

    it("blocks replacement pairing during bridge revocation and console logout, then restores it on failure", async () => {
      const revocation = Promise.withResolvers<Response>();
      const logout = Promise.withResolvers<Response>();
      const pairUrl = `${DEFAULT_BRIDGE_URL}/v1/pair`;
      fetchMock.mockImplementation((url: string, init?: RequestInit) => {
        if (url === pairUrl) return Promise.resolve(Response.json({
          sessionToken: "paired-token",
          expiresAt: "2026-12-05T20:00:00Z",
          capabilities: {
            protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION, bridgeVersion: "0.1.0",
            mcpConfigured: false, adapters: [], workspaces: [],
          },
        }));
        if (url.endsWith("/v1/auth/session")) return revocation.promise;
        if (init?.method === "DELETE") return logout.promise;
        return Promise.resolve(new Response(null, { status: 401 }));
      });
      const { result } = renderHook(useByoaCopilot, {
        wrapper: ({ children }) => (
          <NextIntlClientProvider locale="en" messages={messages}>
            <ByoaCopilotProvider>
              <Topbar pathname="/overview" />
              {children}
            </ByoaCopilotProvider>
          </NextIntlClientProvider>
        ),
      });
      await act(async () => { expect(await result.current.pair(DEFAULT_BRIDGE_URL, "FIRST")).toEqual({ ok: true }); });
      await openMenuAndClickSignOut(userEvent.setup());
      expect(fetchMock).toHaveBeenCalledWith(`${DEFAULT_BRIDGE_URL}/v1/auth/session`, expect.anything());
      await act(async () => { expect(await result.current.pair(DEFAULT_BRIDGE_URL, "SECOND")).toEqual({ ok: false }); });
      revocation.resolve(new Response(null, { status: 204 }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/operator-session", expect.objectContaining({ method: "DELETE" })));
      await act(async () => { expect(await result.current.pair(DEFAULT_BRIDGE_URL, "SECOND")).toEqual({ ok: false }); });
      expect(fetchMock.mock.calls.filter(([url]) => url === pairUrl)).toHaveLength(1);

      logout.resolve(new Response(null, { status: 503 }));
      expect(await screen.findByRole("alert")).toHaveTextContent(messages.shell.signOutFailed);
      await act(async () => { expect(await result.current.pair(DEFAULT_BRIDGE_URL, "SECOND")).toEqual({ ok: true }); });
      expect(fetchMock.mock.calls.filter(([url]) => url === pairUrl)).toHaveLength(2);
    });

    it("fails closed on network failure: stays in the console and never presents a logged-out state", async () => {
      const user = userEvent.setup();
      fetchMock.mockRejectedValue(new TypeError("fetch failed"));
      window.sessionStorage.setItem("controlhub.role", "admin");
      document.cookie = "controlhub.role=admin; path=/";

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <Topbar pathname="/overview" />
        </NextIntlClientProvider>,
      );

      await openMenuAndClickSignOut(user);

      await waitFor(() => {
        expect(screen.getByRole("alert")).toBeTruthy();
      });
      expect(locationMock.href).toBe("http://localhost:3100/overview");
      expect(window.sessionStorage.getItem("controlhub.role")).toBe("admin");
      expect(document.cookie).toContain("controlhub.role=admin");
    });

    it("fails closed when the backend rejects logout (non-2xx): stays in the console with the session intact", async () => {
      const user = userEvent.setup();
      fetchMock.mockResolvedValue({ ok: false, status: 503 });
      window.sessionStorage.setItem("controlhub.role", "admin");

      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <Topbar pathname="/overview" />
        </NextIntlClientProvider>,
      );

      await openMenuAndClickSignOut(user);

      await waitFor(() => {
        expect(screen.getByRole("alert")).toBeTruthy();
      });
      expect(locationMock.href).toBe("http://localhost:3100/overview");
      expect(window.sessionStorage.getItem("controlhub.role")).toBe("admin");
    });
  });

  it("does not emit raw ids in readable environment URLs when a backend slug exists", async () => {
    const user = userEvent.setup();
    environments = [
      {
        id: 10000000,
        name: "Production",
        slug: "prod",
        description: "Production environment",
        createdAt: "2026-04-12T12:57:30Z",
      },
      {
        id: 10000001,
        name: "Staging",
        slug: "staging",
        description: "Staging environment",
        createdAt: "2026-04-12T12:57:30Z",
      },
    ];
    currentEnvironmentId = 10000001;

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Topbar pathname="/resources" />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Production" }));

    expect(setEnvironmentId).toHaveBeenLastCalledWith(
      10000000,
    );
    expect(replace).toHaveBeenLastCalledWith(
      "/resources?page=1&q=orders&environment=prod",
    );
  });

  it("toggles the BYOA Copilot drawer from the topbar button", async () => {
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ByoaCopilotProvider>
          <Topbar pathname="/overview" />
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>,
    );

    const toggle = screen.getByTestId("topbar-byoa-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("byoa-copilot-drawer")).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("byoa-copilot-drawer")).toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("byoa-copilot-drawer")).toHaveAttribute("data-state", "closed");
  });
});
