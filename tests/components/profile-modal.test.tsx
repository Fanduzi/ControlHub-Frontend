import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

const routerPush = vi.fn();
vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  usePathname: () => "/overview",
  useSearchParams: () => new URLSearchParams(),
}));

import { ProfileModal } from "@/components/app-shell/profile-modal";
import {
  OperatorSessionProvider,
  useOperatorSession,
} from "@/components/providers/operator-session-provider";
import { AVATAR_CATALOG } from "@/lib/avatar-catalog";
import zhCN from "@/messages/zh-CN.json";

function IdentityProbe() {
  const { identity } = useOperatorSession();
  return (
    <div data-testid="identity-probe">
      {identity?.displayName}|{identity?.avatarKey ?? ""}
    </div>
  );
}

describe("ProfileModal", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    routerPush.mockClear();
  });

  it("renders all 40 animal avatars, saves avatar & displayName via /api/proxy/me/profile, updates session state, and changes password", async () => {
    const user = userEvent.setup();
    const onSignOut = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/me/profile") && (!init?.method || init.method === "GET")) {
        return Response.json({
          userId: 1,
          email: "admin@controlhub.local",
          displayName: "范博施",
          avatarKey: "corgi",
          role: "admin",
          mfaEnabled: true,
        });
      }
      if (url.endsWith("/me/profile") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as {
          displayName?: string;
          avatarKey?: string;
        };
        return Response.json({
          userId: 1,
          email: "admin@controlhub.local",
          displayName: body.displayName ?? "范博施",
          avatarKey: body.avatarKey ?? "corgi",
          role: "admin",
          mfaEnabled: true,
        });
      }
      if (url.endsWith("/me/password") && init?.method === "POST") {
        return Response.json({ status: "password_changed", sessionsRevoked: true });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <IntlProvider locale="zh-CN" messages={zhCN}>
        <OperatorSessionProvider
          initialIdentity={{
            userId: 1,
            email: "admin@controlhub.local",
            displayName: "范博施",
            avatarKey: "corgi",
            role: "admin",
          }}
        >
          <IdentityProbe />
          <ProfileModal
            open
            onOpenChange={onOpenChange}
            operator={{
              userId: 1,
              email: "admin@controlhub.local",
              displayName: "范博施",
              avatarKey: "corgi",
              role: "admin",
            }}
            isAdmin
            onSignOut={onSignOut}
            signingOut={false}
            signOutFailed={false}
          />
        </OperatorSessionProvider>
      </IntlProvider>,
    );

    // Renders all 40 animal avatars & VisualSkills attribution link.
    const grid = await screen.findByTestId("profile-avatar-grid");
    expect(grid.querySelectorAll("button")).toHaveLength(AVATAR_CATALOG.length);
    expect(screen.getByTestId("profile-visualskills-credit")).toHaveAttribute(
      "href",
      "https://visualskills.dev/ip-as-logo",
    );
    expect(screen.getByTestId("profile-visualskills-credit")).toHaveTextContent(
      "visualskills.dev",
    );

    // Clicking Shiba avatar persists immediately and updates OperatorSessionProvider.
    await user.click(screen.getByTestId("profile-avatar-option-shiba"));
    await waitFor(() =>
      expect(screen.getByTestId("identity-probe")).toHaveTextContent("范博施|shiba"),
    );

    // Updating display name patches /api/proxy/me/profile.
    const nameInput = screen.getByTestId("profile-display-name-input");
    await user.clear(nameInput);
    await user.type(nameInput, "博施·DBA");
    await user.click(screen.getByTestId("profile-save-name-button"));
    await waitFor(() =>
      expect(screen.getByTestId("identity-probe")).toHaveTextContent("博施·DBA|shiba"),
    );

    // Change Password tab calls POST /api/proxy/me/password.
    await user.click(screen.getByTestId("profile-tab-password"));
    await user.type(screen.getByTestId("profile-current-password"), "old-secret-123");
    await user.type(screen.getByTestId("profile-new-password"), "new-secret-456");
    await user.type(screen.getByTestId("profile-confirm-password"), "new-secret-456");
    await user.click(screen.getByTestId("profile-password-submit"));
    expect(await screen.findByTestId("profile-password-feedback")).toHaveTextContent(
      zhCN.profile.passwordChanged,
    );

    // Account Management tab links to /settings/security and /settings/users (admin).
    await user.click(screen.getByTestId("profile-tab-account"));
    await user.click(screen.getByTestId("profile-link-users"));
    expect(routerPush).toHaveBeenCalledWith("/settings/users");
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // Header sign out button invokes callback.
    await user.click(screen.getByTestId("profile-modal-signout-button"));
    expect(onSignOut).toHaveBeenCalledOnce();
  });
});
