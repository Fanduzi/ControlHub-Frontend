import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useRef, type ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/changes", () => ({
  listChanges: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: {
      page: 1,
      pageSize: 20,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
  listGovernanceWindows: vi.fn().mockResolvedValue({ items: [] }),
  createChange: vi.fn(),
  patchChange: vi.fn(),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    {
      id: 1,
      name: "Production",
      slug: "prod",
      tier: "production",
      description: "",
      createdAt: "",
    },
  ]),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn().mockResolvedValue({ items: [] }),
}));

vi.mock("@/services/resources", () => ({
  listResources: vi.fn().mockResolvedValue({
    items: [],
    pageInfo: {
      page: 1,
      pageSize: 100,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }),
}));

import {
  ByoaCopilotProvider,
  useByoaCopilot,
} from "@/components/byoa/byoa-copilot-provider";
import { ChangesPage } from "@/components/changes/changes-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { useSqlFileAndCopilot } from "@/components/query/editor-shell/use-sql-file-and-copilot";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  savePendingChangeSql,
  savePendingQuerySql,
  scopedPendingChangeSqlKey,
  scopedPendingQuerySqlKey,
} from "@/lib/byoa-sql-handoff";
import { AppNavigationProvider } from "@/lib/router";
import type { WorksheetSession } from "@/lib/worksheet-session";
import zhCN from "@/messages/zh-CN.json";
import type { OperatorSessionIdentity } from "@/types/operator-session";
import type { QueryTarget } from "@/types/query-target";

const OPERATOR_A: OperatorSessionIdentity = {
  userId: 101,
  email: "alice@controlhub.local",
  displayName: "Alice",
  role: "editor",
};
const OPERATOR_B: OperatorSessionIdentity = {
  userId: 202,
  email: "bob@controlhub.local",
  displayName: "Bob",
  role: "editor",
};
const SCOPE_A = deriveOperatorStorageScope(OPERATOR_A)!;
const SCOPE_B = deriveOperatorStorageScope(OPERATOR_B)!;

function createMockSqlTarget(id = 42): QueryTarget {
  return {
    resource: {
      id,
      name: "orders-mysql",
      displayName: "Orders MySQL",
      resourceType: "database_instance",
      resourceSubtype: "mysql",
      environmentId: 1,
      environmentName: "Production",
      environmentTier: "production",
      ownerId: null,
      ownerName: null,
      status: "healthy",
      tags: [],
      createdAt: "",
      updatedAt: "",
    },
    connectionContext: {
      engine: "mysql",
      host: "db.internal",
      port: 3306,
      database: "orders",
    },
    capability: {
      queryKind: "sql",
      editorMode: "sql",
      explain: true,
      schemaBrowse: true,
      maxRows: 500,
      defaultLimit: 100,
    },
    availableActions: {
      execute: true,
      explain: true,
      export: true,
      mongoPaging: false,
    },
    connections: [],
  } as unknown as QueryTarget;
}

function createMockWorksheetSession(targetId = 42) {
  const restoreDraft = vi.fn().mockReturnValue(true);
  const session = {
    active: {
      id: "ws-1",
      targetResourceId: targetId,
      statement: "",
      activeDatabase: "orders",
      activeSchema: null,
    },
    list: [{ id: "ws-1", targetResourceId: targetId }],
    subscribe: vi.fn(() => () => {}),
    restoreDraft,
  } as unknown as WorksheetSession;
  return { session, restoreDraft };
}

describe("AI SQL Draft Handoff Loop (v1.13.1)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    window.sessionStorage.clear();
    vi.clearAllMocks();
  });

  it("consumes operator-scoped pending query SQL once on /query mount, ignores foreign operator handoffs, and supports direct insertQuerySql", () => {
    const { session, restoreDraft } = createMockWorksheetSession(42);
    const markLocalWorkspaceChanged = vi.fn();
    const setActiveTab = vi.fn();
    const setWorksheetLimitReached = vi.fn();
    const target = createMockSqlTarget(42);

    // Seed handoffs for BOTH Operator A and Operator B.
    savePendingQuerySql("SELECT id FROM orders WHERE status = 'open' LIMIT 10;", SCOPE_A);
    savePendingQuerySql("SELECT secret FROM bob_table;", SCOPE_B);

    const wrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={OPERATOR_A}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );

    const { result, rerender } = renderHook(
      () => {
        const targetsByIdRef = useRef(new Map([[42, target]]));
        const persistAliveRef = useRef(true);
        const workspaceHydratedRef = useRef(true);
        const editorViewRef = useRef(null);
        useSqlFileAndCopilot({
          session,
          targetsByIdRef,
          persistAliveRef,
          workspaceHydrated: true,
          workspaceHydratedRef,
          markLocalWorkspaceChanged,
          setWorksheetLimitReached,
          setActiveTab,
          activeWorksheetId: "ws-1",
          worksheetTarget: target,
          worksheetEngine: "mysql",
          canExecute: true,
          canOpenSqlFile: true,
          showSqlDraftDownload: true,
          isSqlInsertTarget: true,
          editorViewRef,
        });
        return useByoaCopilot();
      },
      { wrapper },
    );

    // Consumed Operator A's SQL once and cleared Operator A's key while preserving Operator B's key untouched!
    expect(restoreDraft).toHaveBeenCalledTimes(1);
    expect(restoreDraft).toHaveBeenCalledWith(
      {
        targetId: 42,
        statement: "SELECT id FROM orders WHERE status = 'open' LIMIT 10;",
        activeDatabase: "orders",
        activeSchema: null,
      },
      { enforceWorkspaceBudget: true },
    );
    expect(markLocalWorkspaceChanged).toHaveBeenCalledTimes(1);
    expect(setActiveTab).toHaveBeenCalledWith("worksheet");
    expect(window.sessionStorage.getItem(scopedPendingQuerySqlKey(SCOPE_A))).toBeNull();
    expect(window.sessionStorage.getItem(scopedPendingQuerySqlKey(SCOPE_B))).toContain("bob_table");

    // Re-rendering does not duplicate insertion.
    rerender();
    expect(restoreDraft).toHaveBeenCalledTimes(1);

    // Direct insertQuerySql(sql) works without requiring a pinned queryBinding targetId!
    act(() => {
      expect(result.current.insertQuerySql("SELECT count(*) FROM orders;")).toEqual({ ok: true });
    });
    expect(restoreDraft).toHaveBeenCalledTimes(2);
    expect(restoreDraft).toHaveBeenLastCalledWith(
      {
        targetId: 42,
        statement: "SELECT count(*) FROM orders;",
        activeDatabase: "orders",
        activeSchema: null,
      },
      { enforceWorkspaceBudget: true },
    );
  });

  it("consumes operator-scoped pending change SQL on /changes?newChange=1, opens ChangeFormDialog pre-filled with managed_sql and DDL type, and clears storage", async () => {
    savePendingChangeSql("ALTER TABLE orders ADD INDEX idx_created_at (created_at);", SCOPE_A);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <IntlProvider locale="zh-CN" messages={zhCN}>
          <OperatorSessionProvider initialIdentity={OPERATOR_A}>
            <MemoryRouter initialEntries={["/changes?newChange=1"]}>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/changes" element={<ChangesPage />} />
                </Routes>
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("change-form-dialog")).toBeVisible();
    expect(screen.getByTestId("change-type-select")).toHaveValue("database_ddl");
    expect(screen.getByTestId("change-execution-kind-select")).toHaveValue("managed_sql");
    expect(screen.getByTestId("change-description-input")).toHaveValue(
      "ALTER TABLE orders ADD INDEX idx_created_at (created_at);",
    );
    expect(screen.getByTestId("change-ai-sql-draft-notice")).toBeVisible();
    await waitFor(() =>
      expect(window.sessionStorage.getItem(scopedPendingChangeSqlKey(SCOPE_A))).toBeNull(),
    );
  });
});
