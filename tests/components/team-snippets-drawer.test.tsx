import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  listTeamSqlSnippetsMock,
  getTeamSqlSnippetMock,
  createTeamSqlSnippetMock,
  updateTeamSqlSnippetMock,
  deleteTeamSqlSnippetMock,
  listPublicTeamsMock,
} = vi.hoisted(() => ({
  listTeamSqlSnippetsMock: vi.fn(),
  getTeamSqlSnippetMock: vi.fn(),
  createTeamSqlSnippetMock: vi.fn(),
  updateTeamSqlSnippetMock: vi.fn(),
  deleteTeamSqlSnippetMock: vi.fn(),
  listPublicTeamsMock: vi.fn(),
}));

vi.mock("@/services/team-sql-snippets", () => ({
  listTeamSqlSnippets: (...args: unknown[]) => listTeamSqlSnippetsMock(...args),
  getTeamSqlSnippet: (...args: unknown[]) => getTeamSqlSnippetMock(...args),
  createTeamSqlSnippet: (...args: unknown[]) => createTeamSqlSnippetMock(...args),
  updateTeamSqlSnippet: (...args: unknown[]) => updateTeamSqlSnippetMock(...args),
  deleteTeamSqlSnippet: (...args: unknown[]) => deleteTeamSqlSnippetMock(...args),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: (...args: unknown[]) => listPublicTeamsMock(...args),
}));

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { TeamSnippetsDrawer } from "@/components/query/team-snippets/team-snippets-drawer";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import type { OperatorSessionIdentity } from "@/types/operator-session";
import type { TeamSQLSnippet } from "@/types/team-sql-snippet";

const GLOBAL_SNIPPET: TeamSQLSnippet = {
  id: 1,
  name: "Global Active Sessions",
  description: "Check current MySQL sessions",
  engineType: "mysql",
  statement: "SELECT id, user FROM information_schema.processlist LIMIT 20;",
  tags: ["diagnostics"],
  isGlobal: true,
  owningTeamId: null,
  scopeEnvironmentId: null,
  scopeOwnerId: null,
  teamName: null,
  environmentName: null,
  version: 2,
  createdByUserId: 1,
  updatedByUserId: 1,
  createdAt: "2026-12-12T00:00:00Z",
  updatedAt: "2026-12-12T00:00:00Z",
};

const TEAM_SNIPPET: TeamSQLSnippet = {
  id: 2,
  name: "Payments Slow Orders",
  description: "Inspect stuck pending orders",
  engineType: "postgresql",
  statement: "SELECT id, status FROM orders WHERE status = 'pending' LIMIT 50;",
  tags: ["payments", "latency"],
  isGlobal: false,
  owningTeamId: 5,
  scopeEnvironmentId: 1,
  scopeOwnerId: null,
  teamName: "Payments",
  environmentName: "Production",
  version: 3,
  createdByUserId: 2,
  updatedByUserId: 2,
  createdAt: "2026-12-12T00:00:00Z",
  updatedAt: "2026-12-12T00:00:00Z",
};

function renderDrawer(
  identity: OperatorSessionIdentity,
  handlers: {
    onInsertAtCursor?: (s: TeamSQLSnippet) => boolean | void;
    onOpenInNewTab?: (s: TeamSQLSnippet) => boolean | void;
  } = {},
) {
  return render(
    <OperatorSessionProvider
      initialIdentity={identity}
      initialSecurityPolicy={null}
    >
      <IntlProvider locale="en" messages={enMessages}>
        <TeamSnippetsDrawer
          activeEngine="mysql"
          canInsertSql
          onInsertAtCursor={handlers.onInsertAtCursor ?? vi.fn()}
          onOpenInNewTab={handlers.onOpenInNewTab ?? vi.fn()}
        />
      </IntlProvider>
    </OperatorSessionProvider>,
  );
}

describe("TeamSnippetsDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listTeamSqlSnippetsMock.mockResolvedValue({
      items: [GLOBAL_SNIPPET, TEAM_SNIPPET],
      pageInfo: {
        page: 1,
        pageSize: 20,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    listPublicTeamsMock.mockResolvedValue({
      items: [{ id: 5, slug: "payments", name: "Payments" }],
    });
  });

  it("loads lazily on open, inserts/opens in new tab without executing, and shows Global toggle strictly for global admins", async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    const onOpenTab = vi.fn();
    createTeamSqlSnippetMock.mockResolvedValue({
      ...GLOBAL_SNIPPET,
      id: 10,
      name: "New Global",
    });

    renderDrawer(
      { role: "admin", accessMode: "global", userId: 1 },
      { onInsertAtCursor: onInsert, onOpenInNewTab: onOpenTab },
    );

    // Zero network requests before opening
    expect(listTeamSqlSnippetsMock).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("team-snippets-trigger"));
    expect(await screen.findByTestId("team-snippet-card-1")).toBeInTheDocument();

    // Insert & Open in New Tab invoke non-executing callbacks only
    await user.click(screen.getByTestId("team-snippet-insert-1"));
    expect(onInsert).toHaveBeenCalledWith(GLOBAL_SNIPPET);

    await user.click(screen.getByTestId("team-snippet-open-tab-2"));
    expect(onOpenTab).toHaveBeenCalledWith(TEAM_SNIPPET);

    // Drawer auto-closes after Open in New Tab; reopen to create a global snippet
    await waitFor(() => {
      expect(screen.queryByTestId("team-snippet-new-button")).toBeNull();
    });
    await user.click(screen.getByTestId("team-snippets-trigger"));
    expect(await screen.findByTestId("team-snippet-new-button")).toBeInTheDocument();

    // Global admin sees New Snippet & Global toggle
    await user.click(screen.getByTestId("team-snippet-new-button"));
    expect(screen.getByTestId("team-snippet-global-toggle")).toBeInTheDocument();

    await user.type(screen.getByTestId("team-snippet-name-input"), "New Global");
    await user.click(screen.getByTestId("team-snippet-global-toggle"));
    await user.type(
      screen.getByTestId("team-snippet-statement-input"),
      "SELECT 1;",
    );
    await user.click(screen.getByTestId("team-snippet-submit-button"));

    await waitFor(() => {
      expect(createTeamSqlSnippetMock).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "New Global",
          isGlobal: true,
        }),
        expect.any(Object),
      );
    });
  });

  it("hides Global toggle and global edit/delete controls for scoped admins (fail-closed) and keeps viewers read-only", async () => {
    const user = userEvent.setup();

    // 1. Scoped admin MUST NOT see isGlobal toggle or Edit/Delete on global snippets
    const { unmount } = renderDrawer({
      role: "admin",
      accessMode: "scoped",
      userId: 2,
    });
    await user.click(screen.getByTestId("team-snippets-trigger"));
    expect(await screen.findByTestId("team-snippet-card-1")).toBeInTheDocument();

    expect(screen.queryByTestId("team-snippet-edit-1")).toBeNull();
    expect(screen.queryByTestId("team-snippet-delete-1")).toBeNull();
    expect(screen.getByTestId("team-snippet-edit-2")).toBeInTheDocument();

    await user.click(screen.getByTestId("team-snippet-new-button"));
    expect(screen.queryByTestId("team-snippet-global-toggle")).toBeNull();
    expect(screen.getByTestId("team-snippet-team-select")).toBeInTheDocument();
    unmount();

    // 2. Viewer is strictly read-only (zero create/edit/delete controls)
    renderDrawer({ role: "viewer", accessMode: "global", userId: 3 });
    await user.click(screen.getByTestId("team-snippets-trigger"));
    expect(await screen.findByTestId("team-snippet-card-2")).toBeInTheDocument();

    expect(screen.getByTestId("team-snippets-viewer-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("team-snippet-new-button")).toBeNull();
    expect(screen.queryByTestId("team-snippet-edit-2")).toBeNull();
    expect(screen.queryByTestId("team-snippet-delete-2")).toBeNull();
    expect(screen.getByTestId("team-snippet-insert-2")).toBeEnabled();
  });

  it("recovers gracefully from optimistic expectedVersion 409 team_snippet_conflict via Reload Latest", async () => {
    const user = userEvent.setup();
    updateTeamSqlSnippetMock
      .mockRejectedValueOnce(
        new ApiError(409, "conflict", undefined, "team_snippet_conflict"),
      )
      .mockResolvedValueOnce({
        ...TEAM_SNIPPET,
        version: 5,
        name: "Payments Slow Orders v2",
      });
    getTeamSqlSnippetMock.mockResolvedValueOnce({
      ...TEAM_SNIPPET,
      version: 4,
      description: "Updated concurrently by Alice",
    });

    renderDrawer({ role: "editor", accessMode: "scoped", userId: 4 });
    await user.click(screen.getByTestId("team-snippets-trigger"));
    await screen.findByTestId("team-snippet-edit-2");

    await user.click(screen.getByTestId("team-snippet-edit-2"));
    await user.click(screen.getByTestId("team-snippet-submit-button"));

    expect(
      await screen.findByTestId("team-snippet-conflict-banner"),
    ).toBeInTheDocument();
    expect(updateTeamSqlSnippetMock).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ expectedVersion: 3 }),
      expect.any(Object),
    );

    await user.click(screen.getByTestId("team-snippet-reload-latest"));
    await waitFor(() => {
      expect(screen.getByTestId("team-snippet-description-input")).toHaveValue(
        "Updated concurrently by Alice",
      );
    });

    await user.click(screen.getByTestId("team-snippet-submit-button"));
    await waitFor(() => {
      expect(updateTeamSqlSnippetMock).toHaveBeenLastCalledWith(
        2,
        expect.objectContaining({ expectedVersion: 4 }),
        expect.any(Object),
      );
    });
  });

  it("blocks invalid tag filters client-side, clears items on fetch error, and surfaces blocked insert/open-tab failures without false success", async () => {
    const user = userEvent.setup();
    const blockedInsert = vi.fn(() => false);
    const blockedOpenTab = vi.fn(() => false);

    renderDrawer(
      { role: "editor", accessMode: "scoped", userId: 4 },
      { onInsertAtCursor: blockedInsert, onOpenInNewTab: blockedOpenTab },
    );

    await user.click(screen.getByTestId("team-snippets-trigger"));
    expect(await screen.findByTestId("team-snippet-card-2")).toBeInTheDocument();

    // Blocked insert/open-tab shows error banner and NO false success feedback
    await user.click(screen.getByTestId("team-snippet-insert-2"));
    expect(screen.getByTestId("team-snippets-error")).toBeInTheDocument();
    expect(screen.queryByTestId("team-snippets-feedback")).toBeNull();

    await user.click(screen.getByTestId("team-snippet-open-tab-2"));
    expect(screen.getByTestId("team-snippets-error")).toBeInTheDocument();
    expect(screen.queryByTestId("team-snippets-feedback")).toBeNull();

    // Invalid tag filter displays validation message and does NOT invoke list API
    const callsBeforeInvalidTag = listTeamSqlSnippetsMock.mock.calls.length;
    await user.type(screen.getByTestId("team-snippets-tag-filter"), "!bad tag");
    expect(screen.getByTestId("team-snippets-tag-invalid")).toBeInTheDocument();
    expect(listTeamSqlSnippetsMock).toHaveBeenCalledTimes(callsBeforeInvalidTag);

    // Fetch error clears stale list items
    listTeamSqlSnippetsMock.mockRejectedValueOnce(
      new ApiError(500, "boom", undefined, "internal_error"),
    );
    await user.clear(screen.getByTestId("team-snippets-tag-filter"));
    expect(await screen.findByTestId("team-snippets-error")).toBeInTheDocument();
    expect(screen.queryByTestId("team-snippet-card-2")).toBeNull();
  });

  it("does not trigger an unaborted reload when delete settles after drawer unmount", async () => {
    const user = userEvent.setup();
    let resolveDelete!: () => void;
    deleteTeamSqlSnippetMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );

    const { unmount } = renderDrawer({
      role: "admin",
      accessMode: "global",
      userId: 1,
    });

    await user.click(screen.getByTestId("team-snippets-trigger"));
    expect(await screen.findByTestId("team-snippet-card-1")).toBeInTheDocument();

    const listCallsBeforeDelete = listTeamSqlSnippetsMock.mock.calls.length;
    await user.click(screen.getByTestId("team-snippet-delete-1"));
    await user.click(screen.getByTestId("team-snippet-delete-confirm"));

    unmount();
    resolveDelete();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(listTeamSqlSnippetsMock).toHaveBeenCalledTimes(listCallsBeforeDelete);
  });
});
