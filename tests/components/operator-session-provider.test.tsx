import type { ReactNode } from "react";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/overview",
}));
vi.mock("@/components/providers/environment-provider", () => ({
  useEnvironment: () => ({
    environments: [],
    currentEnvironmentId: null,
    setEnvironmentId: vi.fn(),
    loading: false,
  }),
}));
vi.mock("@/components/settings/accent-switcher", () => ({ AccentSwitcher: () => null }));
vi.mock("@/components/settings/language-switcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("@/components/settings/theme-toggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/app-shell/command-palette", () => ({ CommandPalette: () => null }));
vi.mock("@/components/resources/create-resource-sheet", () => ({ CreateResourceSheet: () => null }));

import { Topbar } from "@/components/app-shell/topbar";
import {
  OperatorSessionProvider,
  useOperatorSession,
} from "@/components/providers/operator-session-provider";
import { useAdminRole } from "@/lib/auth-role";
import messages from "@/messages/en.json";

describe("OperatorSessionProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("seeds useAdminRole without calling /api/operator-session", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const adminWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={{ email: "ops@example.com", role: "admin" }}>
        {children}
      </OperatorSessionProvider>
    );
    const editorWrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={{ email: "dev@example.com", role: "editor" }}>
        {children}
      </OperatorSessionProvider>
    );

    const { result: adminResult } = renderHook(() => useAdminRole(), { wrapper: adminWrapper });
    const { result: editorResult } = renderHook(() => useAdminRole(), { wrapper: editorWrapper });

    expect(adminResult.current).toBe(true);
    expect(editorResult.current).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("seeds Topbar identity across route changes with zero client session fetches", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { rerender } = render(
      <IntlProvider locale="en" messages={messages}>
        <OperatorSessionProvider
          initialIdentity={{ email: "ops@example.com", displayName: "Ops Lead", role: "admin" }}
        >
          <Topbar pathname="/overview" />
        </OperatorSessionProvider>
      </IntlProvider>,
    );

    expect(screen.getByText("Ops Lead")).toBeInTheDocument();
    expect(screen.getByText("admin")).toBeInTheDocument();

    rerender(
      <IntlProvider locale="en" messages={messages}>
        <OperatorSessionProvider
          initialIdentity={{ email: "ops@example.com", displayName: "Ops Lead", role: "admin" }}
        >
          <Topbar pathname="/resources" />
        </OperatorSessionProvider>
      </IntlProvider>,
    );

    expect(screen.getByText("Ops Lead")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to /api/operator-session when rendered outside the provider", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ email: "ops@example.com", role: "admin" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useAdminRole());

    await waitFor(() => expect(result.current).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/operator-session", { cache: "no-store" });
  });

  it("ignores a delayed GET /me/profile response that started before a newer local identity write", async () => {
    const delayedProfile = Promise.withResolvers<Response>();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "/api/operator-session") {
        return Response.json({
          userId: 7,
          email: "ops@example.com",
          displayName: "Initial Name",
          avatarKey: "corgi",
          role: "admin",
        });
      }
      if (url.endsWith("/me/profile")) {
        return delayedProfile.promise;
      }
      if (url.endsWith("/security-policy/me")) {
        return Response.json({
          mfaRequiredForActor: false,
          mfaEnrolled: false,
          workspaceMfaPolicy: "optional",
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const wrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider>{children}</OperatorSessionProvider>
    );
    const { result } = renderHook(() => useOperatorSession(), { wrapper });

    await waitFor(() => expect(result.current.identity?.displayName).toBe("Initial Name"));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/me/profile"))).toBe(true),
    );

    // Local write occurs while initial GET /me/profile is still in flight.
    act(() => {
      result.current.updateLocalIdentity({ displayName: "Updated Name", avatarKey: "fox" });
    });
    expect(result.current.identity?.displayName).toBe("Updated Name");
    expect(result.current.identity?.avatarKey).toBe("fox");

    // Stale GET /me/profile resolves late with old values -> must NOT roll back!
    await act(async () => {
      delayedProfile.resolve(
        Response.json({
          userId: 7,
          email: "ops@example.com",
          displayName: "Stale Server Name",
          avatarKey: "corgi",
          role: "admin",
          mfaEnabled: false,
        }),
      );
      await Promise.resolve();
    });

    expect(result.current.identity?.displayName).toBe("Updated Name");
    expect(result.current.identity?.avatarKey).toBe("fox");
  });
});
