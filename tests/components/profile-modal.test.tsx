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

function LiveProfileModalHarness({
  onOpenChange,
  onSignOut,
}: {
  onOpenChange: (open: boolean) => void;
  onSignOut: () => Promise<void>;
}) {
  const { identity } = useOperatorSession();
  return (
    <ProfileModal
      open
      onOpenChange={onOpenChange}
      operator={identity}
      isAdmin
      onSignOut={onSignOut}
      signingOut={false}
      signOutFailed={false}
    />
  );
}

describe("ProfileModal", () => {
  const replaceMock = vi.fn();

  afterEach(() => {
    vi.unstubAllGlobals();
    routerPush.mockClear();
    replaceMock.mockClear();
  });

  it("renders all 40 animal avatars, preserves unsaved displayName across avatar clicks, validates password rules, and redirects to login after password change", async () => {
    const user = userEvent.setup();
    const onSignOut = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();
    let getProfileCalls = 0;
    const patchBodies: Array<{ displayName?: string; avatarKey?: string }> = [];

    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        origin: "http://localhost:3000",
        href: "http://localhost:3000/overview",
        replace: replaceMock,
      },
    });

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/me/profile") && (!init?.method || init.method === "GET")) {
        getProfileCalls += 1;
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
        patchBodies.push(body);
        return Response.json({
          userId: 1,
          email: "admin@controlhub.local",
          displayName: body.displayName ?? "范博施",
          avatarKey: body.avatarKey ?? "shiba",
          role: "admin",
          mfaEnabled: true,
        });
      }
      if (url.endsWith("/me/password") && init?.method === "POST") {
        return Response.json({ status: "password_changed", sessionsRevoked: true });
      }
      if (url === "/api/operator-session" && init?.method === "DELETE") {
        return Response.json({ ok: true });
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
          <LiveProfileModalHarness
            onOpenChange={onOpenChange}
            onSignOut={onSignOut}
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
    await waitFor(() => expect(getProfileCalls).toBe(1));

    // Type an unsaved displayName edit, THEN click Shiba avatar:
    // - must send ONLY { avatarKey: "shiba" }
    // - must NOT trigger a second GET /me/profile
    // - must preserve the unsaved displayName edit in the input!
    const nameInput = screen.getByTestId("profile-display-name-input");
    await user.clear(nameInput);
    await user.type(nameInput, "博施·DBA");
    await user.click(screen.getByTestId("profile-avatar-option-shiba"));
    await waitFor(() =>
      expect(screen.getByTestId("identity-probe")).toHaveTextContent("范博施|shiba"),
    );
    expect(patchBodies[0]).toEqual({ avatarKey: "shiba" });
    expect(getProfileCalls).toBe(1);
    expect(nameInput).toHaveValue("博施·DBA");

    // Saving displayName sends ONLY { displayName } and updates session identity.
    await user.click(screen.getByTestId("profile-save-name-button"));
    await waitFor(() =>
      expect(screen.getByTestId("identity-probe")).toHaveTextContent("博施·DBA|shiba"),
    );
    expect(patchBodies[1]).toEqual({ displayName: "博施·DBA" });
    expect(getProfileCalls).toBe(1);

    // Account Management tab links to /settings/users (admin).
    await user.click(screen.getByTestId("profile-tab-account"));
    await user.click(screen.getByTestId("profile-link-users"));
    expect(routerPush).toHaveBeenCalledWith("/settings/users");
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // Header sign out button invokes callback.
    await user.click(screen.getByTestId("profile-modal-signout-button"));
    expect(onSignOut).toHaveBeenCalledOnce();

    // Change Password tab enforces unchanged-password and 128-byte UTF-8 limits, then revokes session & redirects!
    await user.click(screen.getByTestId("profile-tab-password"));
    await user.type(screen.getByTestId("profile-current-password"), "same-secret-1");
    await user.type(screen.getByTestId("profile-new-password"), "same-secret-1");
    await user.type(screen.getByTestId("profile-confirm-password"), "same-secret-1");
    await user.click(screen.getByTestId("profile-password-submit"));
    expect(await screen.findByTestId("profile-password-error")).toHaveTextContent(
      zhCN.profile.passwordMustDiffer,
    );

    const overMaxBytes = "密".repeat(43); // 129 UTF-8 bytes
    await user.clear(screen.getByTestId("profile-new-password"));
    await user.clear(screen.getByTestId("profile-confirm-password"));
    await user.type(screen.getByTestId("profile-new-password"), overMaxBytes);
    await user.type(screen.getByTestId("profile-confirm-password"), overMaxBytes);
    await user.click(screen.getByTestId("profile-password-submit"));
    expect(await screen.findByTestId("profile-password-error")).toHaveTextContent(
      zhCN.profile.passwordLengthBytes,
    );

    await user.clear(screen.getByTestId("profile-current-password"));
    await user.clear(screen.getByTestId("profile-new-password"));
    await user.clear(screen.getByTestId("profile-confirm-password"));
    await user.type(screen.getByTestId("profile-current-password"), "old-secret-123");
    await user.type(screen.getByTestId("profile-new-password"), "new-secret-456");
    await user.type(screen.getByTestId("profile-confirm-password"), "new-secret-456");
    await user.click(screen.getByTestId("profile-password-submit"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/operator-session", {
        method: "DELETE",
        cache: "no-store",
      });
      expect(replaceMock).toHaveBeenCalledWith(
        "http://localhost:3000/login?reason=password-changed",
      );
    });
  });
});
