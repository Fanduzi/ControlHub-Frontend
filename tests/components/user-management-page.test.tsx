import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlProvider } from "use-intl";
import { MemoryRouter } from "react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const roleState = { isAdmin: true as boolean | null };

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@/services/users", async () => {
  const actual = await vi.importActual("@/services/users");
  return {
    ...actual,
    listManagedUsers: vi.fn(),
    createManagedUser: vi.fn(),
    updateManagedUser: vi.fn(),
    revokeManagedUserSessions: vi.fn(),
  };
});

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { TeamMembersEntry } from "@/components/settings/team-members-entry";
import { UserManagementPage } from "@/components/settings/user-management-page";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  createManagedUser,
  listManagedUsers,
  revokeManagedUserSessions,
  updateManagedUser,
} from "@/services/users";
import type { ManagedUser } from "@/types/user-admin";

const mockListUsers = vi.mocked(listManagedUsers);
const mockCreateUser = vi.mocked(createManagedUser);
const mockUpdateUser = vi.mocked(updateManagedUser);
const mockRevokeSessions = vi.mocked(revokeManagedUserSessions);

const ADMIN_USER: ManagedUser = {
  id: 1,
  email: "admin@example.com",
  displayName: "Primary Admin",
  role: "admin",
  isActive: true,
  createdAt: "2026-12-01T10:00:00Z",
};

const EDITOR_USER: ManagedUser = {
  id: 7,
  email: "editor@example.com",
  displayName: "Platform Editor",
  role: "editor",
  isActive: true,
  createdAt: "2026-12-02T10:00:00Z",
};

function renderPage(identityEmail = "admin@example.com", role = "admin") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <IntlProvider locale="en" messages={enMessages}>
        <MemoryRouter>
          <AppNavigationProvider>
            <OperatorSessionProvider
              initialIdentity={{
                email: identityEmail,
                displayName: "Primary Admin",
                role,
              }}
            >
              <UserManagementPage />
            </OperatorSessionProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("UserManagementPage and TeamMembersEntry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roleState.isAdmin = true;
    mockListUsers.mockResolvedValue({ items: [ADMIN_USER, EDITOR_USER] });
  });

  it("blocks non-admin operators without issuing /admin/users requests", () => {
    roleState.isAdmin = false;
    renderPage("editor@example.com", "editor");

    expect(
      screen.getByText("Only administrators can manage team member accounts."),
    ).toBeInTheDocument();
    expect(mockListUsers).not.toHaveBeenCalled();
  });

  it("renders TeamMembersEntry link for admins and read-only guidance for editors", () => {
    const client = new QueryClient();
    roleState.isAdmin = true;
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <TeamMembersEntry />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("link", { name: "Manage team members" })).toHaveAttribute(
      "href",
      "/settings/users",
    );

    roleState.isAdmin = false;
    rerender(
      <QueryClientProvider client={client}>
        <IntlProvider locale="en" messages={enMessages}>
          <MemoryRouter>
            <AppNavigationProvider>
              <TeamMembersEntry />
            </AppNavigationProvider>
          </MemoryRouter>
        </IntlProvider>
      </QueryClientProvider>,
    );
    expect(
      screen.getByText(
        "Managed by administrators. Contact your admin to add or update accounts.",
      ),
    ).toBeInTheDocument();
  });

  it("enforces self-action UI safeguards and lets admin create, update, and revoke other members", async () => {
    const user = userEvent.setup();
    mockCreateUser.mockResolvedValueOnce({
      id: 9,
      email: "new.op@example.com",
      displayName: "New Op",
      role: "editor",
      isActive: true,
      createdAt: "2026-12-09T12:00:00Z",
    });
    mockUpdateUser.mockResolvedValueOnce({
      ...EDITOR_USER,
      isActive: false,
    });
    mockRevokeSessions.mockResolvedValueOnce({
      status: "revoked",
      sessionsRevoked: true,
    });

    renderPage();

    const selfRow = await screen.findByTestId("managed-user-row-1");
    expect(within(selfRow).getByText("You")).toBeInTheDocument();
    expect(
      within(selfRow).getByRole("button", { name: "Reset password" }),
    ).toBeDisabled();
    expect(
      within(selfRow).getByRole("button", { name: "Revoke sessions" }),
    ).toBeDisabled();

    // Create member
    await user.click(screen.getByRole("button", { name: "Add member" }));
    await user.type(screen.getByLabelText("Email"), "new.op@example.com");
    await user.type(screen.getByLabelText("Display name"), "New Op");
    await user.type(
      screen.getByLabelText("Initial password"),
      "StrongInitialPass1!",
    );
    await user.type(
      screen.getByLabelText("Confirm password"),
      "StrongInitialPass1!",
    );
    await user.click(screen.getByRole("button", { name: "Create member" }));

    await waitFor(() => {
      expect(mockCreateUser).toHaveBeenCalledWith({
        email: "new.op@example.com",
        displayName: "New Op",
        role: "editor",
        password: "StrongInitialPass1!",
      });
    });
    expect(
      await screen.findByText("Created operator account new.op@example.com."),
    ).toBeInTheDocument();

    // Edit other member -> disable
    const editorRow = screen.getByTestId("managed-user-row-7");
    await user.click(within(editorRow).getByRole("button", { name: "Edit" }));
    await user.selectOptions(screen.getByLabelText("Status"), "disabled");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith(7, { isActive: false });
    });

    // Revoke sessions on other member
    await user.click(
      within(editorRow).getByRole("button", { name: "Revoke sessions" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Revoke sessions" }),
    );
    await waitFor(() => {
      expect(mockRevokeSessions).toHaveBeenCalledWith(7);
    });
  });

  it("surfaces controlled user_email_conflict error inside create dialog", async () => {
    const user = userEvent.setup();
    mockCreateUser.mockRejectedValueOnce(
      new ApiError(409, "duplicate email", undefined, "user_email_conflict"),
    );

    renderPage();
    await screen.findByTestId("managed-user-row-1");

    await user.click(screen.getByRole("button", { name: "Add member" }));
    await user.type(screen.getByLabelText("Email"), "admin@example.com");
    await user.type(screen.getByLabelText("Display name"), "Dup Admin");
    await user.type(screen.getByLabelText("Initial password"), "StrongPass1!");
    await user.type(screen.getByLabelText("Confirm password"), "StrongPass1!");
    await user.click(screen.getByRole("button", { name: "Create member" }));

    expect(
      await screen.findByText(
        "An operator account with this email address already exists.",
      ),
    ).toBeInTheDocument();
  });

  it("supports creating, filtering, displaying, and updating the viewer role", async () => {
    const user = userEvent.setup();
    const viewerUser: ManagedUser = {
      id: 14,
      email: "viewer@example.com",
      displayName: "Read-Only Auditor",
      role: "viewer",
      isActive: true,
      createdAt: "2026-12-10T10:00:00Z",
    };
    mockListUsers.mockResolvedValue({
      items: [ADMIN_USER, EDITOR_USER, viewerUser],
    });
    mockCreateUser.mockResolvedValueOnce({
      id: 15,
      email: "new.viewer@example.com",
      displayName: "New Viewer",
      role: "viewer",
      isActive: true,
      createdAt: "2026-12-10T12:00:00Z",
    });
    mockUpdateUser.mockResolvedValueOnce({
      ...EDITOR_USER,
      role: "viewer",
    });

    renderPage();

    const viewerRow = await screen.findByTestId("managed-user-row-14");
    expect(within(viewerRow).getByText("Viewer")).toBeInTheDocument();

    // Filter by viewer role
    await user.selectOptions(screen.getByLabelText("Filter by role"), "viewer");
    await waitFor(() => {
      expect(mockListUsers).toHaveBeenCalledWith({ role: "viewer" });
    });

    // Create a viewer user
    await user.click(screen.getByRole("button", { name: "Add member" }));
    await user.type(screen.getByLabelText("Email"), "new.viewer@example.com");
    await user.type(screen.getByLabelText("Display name"), "New Viewer");
    await user.selectOptions(screen.getByLabelText("Role"), "viewer");
    await user.type(screen.getByLabelText("Initial password"), "ViewerPass1!");
    await user.type(screen.getByLabelText("Confirm password"), "ViewerPass1!");
    await user.click(screen.getByRole("button", { name: "Create member" }));

    await waitFor(() => {
      expect(mockCreateUser).toHaveBeenCalledWith({
        email: "new.viewer@example.com",
        displayName: "New Viewer",
        role: "viewer",
        password: "ViewerPass1!",
      });
    });

    // Demote editor to viewer in Edit dialog
    const editorRow = screen.getByTestId("managed-user-row-7");
    await user.click(within(editorRow).getByRole("button", { name: "Edit" }));
    await user.selectOptions(screen.getByLabelText("Role"), "viewer");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith(7, { role: "viewer" });
    });
  });
});
