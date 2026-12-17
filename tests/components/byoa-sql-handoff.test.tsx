import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { StrictMode, useRef, type ReactNode } from "react";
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

const { mockGetResourceById } = vi.hoisted(() => ({
  mockGetResourceById: vi.fn(),
}));

vi.mock("@/services/resources", () => ({
  getResourceById: mockGetResourceById,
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
  CHANGE_DESCRIPTION_MAX_CHARS,
  boundChangeDescriptionDraft,
  savePendingChangeSql,
  savePendingQuerySql,
  scopedPendingChangeSqlKey,
  scopedPendingQuerySqlKey,
} from "@/lib/byoa-sql-handoff";
import { createChange } from "@/services/changes";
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
    mockGetResourceById.mockReset();
    mockGetResourceById.mockResolvedValue(null);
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
                  <Route path="/changes/:id" element={<div data-testid="change-detail-route" />} />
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

  it("preserves change prefill across React StrictMode double-effect replay on /changes?newChange=1", async () => {
    savePendingChangeSql("ALTER TABLE orders ADD INDEX idx_strict_mode (created_at);", SCOPE_A);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <StrictMode>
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
        </QueryClientProvider>
      </StrictMode>,
    );

    expect(await screen.findByTestId("change-form-dialog")).toBeVisible();
    expect(screen.getByTestId("change-type-select")).toHaveValue("database_ddl");
    expect(screen.getByTestId("change-execution-kind-select")).toHaveValue("managed_sql");
    expect(screen.getByTestId("change-description-input")).toHaveValue(
      "ALTER TABLE orders ADD INDEX idx_strict_mode (created_at);",
    );
    expect(screen.getByTestId("change-ai-sql-draft-notice")).toBeVisible();
  });

  it("retains pending query SQL on target mismatch, workspace budget capacity failure, or 32-tab limit and surfaces localized notices", () => {
    const target42 = createMockSqlTarget(42);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <OperatorSessionProvider initialIdentity={OPERATOR_A}>
        <ByoaCopilotProvider>{children}</ByoaCopilotProvider>
      </OperatorSessionProvider>
    );

    // 1. Bound pending SQL for target 30 (postgresql) must NOT insert onto target 42 (mysql),
    //    must retain sessionStorage entry, and must surface targetMismatch notice!
    expect(
      savePendingQuerySql("SELECT id FROM public.orders LIMIT 10;", SCOPE_A, {
        targetId: 30,
        engine: "postgresql",
        database: "sales",
        schema: "reporting",
      }),
    ).toBe(true);
    const mismatchSession = createMockWorksheetSession(42);
    const mismatchMarkChanged = vi.fn();
    const mismatchSetLimit = vi.fn();
    const mismatchSetTab = vi.fn();
    const mismatchHook = renderHook(
      () => {
        const targetsByIdRef = useRef(new Map([[42, target42]]));
        const persistAliveRef = useRef(true);
        const workspaceHydratedRef = useRef(true);
        const editorViewRef = useRef(null);
        return useSqlFileAndCopilot({
          session: mismatchSession.session,
          targetsByIdRef,
          persistAliveRef,
          workspaceHydrated: true,
          workspaceHydratedRef,
          markLocalWorkspaceChanged: mismatchMarkChanged,
          setWorksheetLimitReached: mismatchSetLimit,
          setActiveTab: mismatchSetTab,
          activeWorksheetId: "ws-1",
          worksheetTarget: target42,
          worksheetEngine: "mysql",
          canExecute: true,
          canOpenSqlFile: true,
          showSqlDraftDownload: true,
          isSqlInsertTarget: true,
          editorViewRef,
        });
      },
      { wrapper },
    );
    expect(mismatchSession.restoreDraft).not.toHaveBeenCalled();
    expect(mismatchHook.result.current.sqlFileNotice?.kind).toBe("targetMismatch");
    expect(window.sessionStorage.getItem(scopedPendingQuerySqlKey(SCOPE_A))).toContain("public.orders");
    mismatchHook.unmount();

    // 2. Budget capacity failure (restoreDraft returns false) retains pending SQL and sets capacity notice!
    window.sessionStorage.clear();
    expect(savePendingQuerySql("SELECT * FROM large_table;", SCOPE_A)).toBe(true);
    const capacitySession = createMockWorksheetSession(42);
    capacitySession.restoreDraft.mockReturnValue(false);
    const capacityMarkChanged = vi.fn();
    const capacitySetLimit = vi.fn();
    const capacitySetTab = vi.fn();
    const capacityHook = renderHook(
      () => {
        const targetsByIdRef = useRef(new Map([[42, target42]]));
        const persistAliveRef = useRef(true);
        const workspaceHydratedRef = useRef(true);
        const editorViewRef = useRef(null);
        return useSqlFileAndCopilot({
          session: capacitySession.session,
          targetsByIdRef,
          persistAliveRef,
          workspaceHydrated: true,
          workspaceHydratedRef,
          markLocalWorkspaceChanged: capacityMarkChanged,
          setWorksheetLimitReached: capacitySetLimit,
          setActiveTab: capacitySetTab,
          activeWorksheetId: "ws-1",
          worksheetTarget: target42,
          worksheetEngine: "mysql",
          canExecute: true,
          canOpenSqlFile: true,
          showSqlDraftDownload: true,
          isSqlInsertTarget: true,
          editorViewRef,
        });
      },
      { wrapper },
    );
    expect(capacitySession.restoreDraft).toHaveBeenCalledTimes(1);
    expect(capacityHook.result.current.sqlFileNotice?.kind).toBe("capacity");
    expect(window.sessionStorage.getItem(scopedPendingQuerySqlKey(SCOPE_A))).toContain("large_table");
    capacityHook.unmount();

    // 3. 32-worksheet limit retains pending SQL and flags setWorksheetLimitReached(true)!
    window.sessionStorage.clear();
    expect(savePendingQuerySql("SELECT 1;", SCOPE_A)).toBe(true);
    const limitSession = createMockWorksheetSession(42);
    (limitSession.session as unknown as { list: Array<{ id: string; targetResourceId: number }> }).list =
      Array.from({ length: 32 }, (_, idx) => ({ id: `ws-${idx + 1}`, targetResourceId: 42 }));
    const setWorksheetLimitReached = vi.fn();
    const limitMarkChanged = vi.fn();
    const limitSetTab = vi.fn();
    const limitHook = renderHook(
      () => {
        const targetsByIdRef = useRef(new Map([[42, target42]]));
        const persistAliveRef = useRef(true);
        const workspaceHydratedRef = useRef(true);
        const editorViewRef = useRef(null);
        return useSqlFileAndCopilot({
          session: limitSession.session,
          targetsByIdRef,
          persistAliveRef,
          workspaceHydrated: true,
          workspaceHydratedRef,
          markLocalWorkspaceChanged: limitMarkChanged,
          setWorksheetLimitReached,
          setActiveTab: limitSetTab,
          activeWorksheetId: "ws-1",
          worksheetTarget: target42,
          worksheetEngine: "mysql",
          canExecute: true,
          canOpenSqlFile: true,
          showSqlDraftDownload: true,
          isSqlInsertTarget: true,
          editorViewRef,
        });
      },
      { wrapper },
    );
    expect(setWorksheetLimitReached).toHaveBeenCalledWith(true);
    expect(limitSession.restoreDraft).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(scopedPendingQuerySqlKey(SCOPE_A))).toContain("SELECT 1;");
    limitHook.unmount();
  });

  it("prefills executionKind=manual for VACUUM and managed_sql for DROP INDEX CONCURRENTLY, resolves missing resourceId via getResourceById, and warns when unresolved", async () => {
    // 1. VACUUM with executionKind="manual" and resourceId=42 absent from initial 100 resources:
    //    shows #42 while loading, then resolves via getResourceById(42)!
    let resolveResource!: (value: unknown) => void;
    mockGetResourceById.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveResource = resolve;
        }),
    );

    savePendingChangeSql('VACUUM (ANALYZE) "public"."orders";', SCOPE_A, {
      targetId: 42,
      title: "PostgreSQL 表维护：VACUUM ANALYZE public.orders",
      executionKind: "manual",
    });

    const queryClient1 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { unmount } = render(
      <QueryClientProvider client={queryClient1}>
        <IntlProvider locale="zh-CN" messages={zhCN}>
          <OperatorSessionProvider initialIdentity={OPERATOR_A}>
            <MemoryRouter initialEntries={["/changes?newChange=1"]}>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/changes" element={<ChangesPage />} />
                  <Route path="/changes/:id" element={<div data-testid="change-detail-route" />} />
                </Routes>
              </AppNavigationProvider>
            </MemoryRouter>
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("change-form-dialog")).toBeVisible();
    expect(screen.getByTestId("change-type-select")).toHaveValue("database_ddl");
    expect(screen.getByTestId("change-execution-kind-select")).toHaveValue("manual");
    expect(screen.getByTestId("change-resource-resolving")).toHaveTextContent("#42");
    expect(mockGetResourceById).toHaveBeenCalledWith(42);

    act(() => {
      resolveResource({
        resource: {
          id: 42,
          name: "v1160-orders-pg-staging",
          displayName: "Orders PG Staging",
          resourceType: "database_instance",
          resourceSubtype: "postgresql",
          environmentId: 1,
          ownerId: 1,
          lifecycleStatus: "running",
          healthStatus: "healthy",
          labels: {},
          createdAt: "",
          updatedAt: "",
          archivedAt: null,
          archivedBy: null,
          archiveReason: null,
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("change-resource-select")).toHaveTextContent(
        "Orders PG Staging",
      );
      expect(screen.queryByTestId("change-resource-unresolved-warning")).toBeNull();
    });
    unmount();

    // 2. DROP INDEX CONCURRENTLY with executionKind="managed_sql" and unresolvable resourceId=999:
    //    keeps managed_sql and shows explicit unresolved resource label & alert!
    mockGetResourceById.mockResolvedValueOnce(null);
    savePendingChangeSql(
      'DROP INDEX CONCURRENTLY IF EXISTS "public"."idx_orders_legacy";',
      SCOPE_A,
      {
        targetId: 999,
        title: "Drop unused index",
        executionKind: "managed_sql",
      },
    );

    const queryClient2 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient2}>
        <IntlProvider locale="zh-CN" messages={zhCN}>
          <OperatorSessionProvider initialIdentity={OPERATOR_A}>
            <MemoryRouter initialEntries={["/changes?newChange=1"]}>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/changes" element={<ChangesPage />} />
                  <Route path="/changes/:id" element={<div data-testid="change-detail-route" />} />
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
    expect(await screen.findByTestId("change-resource-unresolved-label")).toHaveTextContent(
      "#999",
    );
    expect(
      screen.getByTestId("change-resource-unresolved-warning"),
    ).toBeVisible();
  });

  it("enforces pure 8,000 Unicode code-point bounding with CRLF normalization and keeps 7,999/8,000-rune non-BMP drafts verbatim through submission", async () => {
    const renderChangesNewDraft = () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      return render(
        <QueryClientProvider client={queryClient}>
          <IntlProvider locale="zh-CN" messages={zhCN}>
            <OperatorSessionProvider initialIdentity={OPERATOR_A}>
              <MemoryRouter initialEntries={["/changes?newChange=1"]}>
                <AppNavigationProvider>
                  <Routes>
                    <Route path="/changes" element={<ChangesPage />} />
                    <Route path="/changes/:id" element={<div data-testid="change-detail-route" />} />
                  </Routes>
                </AppNavigationProvider>
              </MemoryRouter>
            </OperatorSessionProvider>
          </IntlProvider>
        </QueryClientProvider>,
      );
    };

    const mockCreatedChange = (id: number, description: string, changeType = "database_dml") => ({
      id,
      changeKey: `CHG-${id}`,
      title: "AI SQL 变更草稿",
      description,
      changeType,
      executionKind: "managed_sql",
      riskLevel: "medium",
      status: "draft",
      createdAt: "2026-12-17T00:00:00Z",
      updatedAt: "2026-12-17T00:00:00Z",
    });

    // 1. Unit checks: CRLF normalization and exact 7,999 / 8,000 / 8,001 rune counts with non-BMP emojis.
    const crlfSql = "UPDATE notes\r\nSET body = 'hello'\rWHERE id = 1;\r\n";
    expect(boundChangeDescriptionDraft(crlfSql)).toEqual({
      text: "UPDATE notes\nSET body = 'hello'\nWHERE id = 1;",
      truncated: false,
      originalLength: 45,
    });

    // 7,999 runes (8,001 UTF-16 code units, 2 rockets) -> verbatim, NOT truncated.
    const sql7999 = `UPDATE notes SET body = '${"a".repeat(7957)}🚀🚀' WHERE id = 1;`;
    expect(Array.from(sql7999).length).toBe(7999);
    expect(sql7999.length).toBe(8001);
    expect(boundChangeDescriptionDraft(sql7999)).toEqual({
      text: sql7999,
      truncated: false,
      originalLength: 7999,
    });

    // 8,000 runes (8,001 UTF-16 code units, 1 rocket) -> exact limit, verbatim, NOT truncated.
    const sql8000 = `UPDATE notes SET body = '${"a".repeat(7959)}🚀' WHERE id = 1;`;
    expect(Array.from(sql8000).length).toBe(8000);
    expect(sql8000.length).toBe(8001);
    expect(boundChangeDescriptionDraft(sql8000)).toEqual({
      text: sql8000,
      truncated: false,
      originalLength: 8000,
    });

    // 8,001 runes with non-BMP rockets straddling the 7,956-rune cut -> exact 8,000-rune bounded output.
    const sql8001 = `UPDATE notes SET body = '${"a".repeat(7930)}🚀🚀${"b".repeat(29)}' WHERE id = 1;`;
    expect(Array.from(sql8001).length).toBe(8001);
    expect(sql8001.length).toBe(8003);
    const bounded8001 = boundChangeDescriptionDraft(sql8001);
    expect(bounded8001.truncated).toBe(true);
    expect(bounded8001.originalLength).toBe(8001);
    expect(Array.from(bounded8001.text).length).toBe(CHANGE_DESCRIPTION_MAX_CHARS);
    expect(bounded8001.text.length).toBe(CHANGE_DESCRIPTION_MAX_CHARS + 1);
    expect(bounded8001.text).toContain("🚀\n-- ... [truncated to 8,000-character limit]");
    expect(bounded8001.text).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
    );

    // 2. Full handoff & submission for 7,999-rune, 8,000-rune mixed non-BMP SQL, and CRLF SQL:
    //    zero truncation/warning, exact verbatim (LF-normalized) payload.
    const validHandoffCases = [
      { input: sql7999, expected: sql7999 },
      { input: sql8000, expected: sql8000 },
      { input: crlfSql, expected: "UPDATE notes\nSET body = 'hello'\nWHERE id = 1;" },
    ];
    for (const [idx, testCase] of validHandoffCases.entries()) {
      vi.mocked(createChange).mockResolvedValueOnce(
        mockCreatedChange(770 + idx, testCase.expected) as never,
      );
      expect(savePendingChangeSql(testCase.input, SCOPE_A)).toBe(true);
      const view = renderChangesNewDraft();

      expect(await screen.findByTestId("change-form-dialog")).toBeVisible();
      expect(screen.getByTestId("change-ai-sql-draft-notice")).toBeVisible();
      expect(screen.queryByTestId("change-ai-sql-truncated-notice")).toBeNull();

      const descInput = screen.getByTestId("change-description-input") as HTMLTextAreaElement;
      expect(descInput).not.toHaveAttribute("maxLength");
      expect(descInput.value).toBe(testCase.expected);

      await act(async () => {
        screen.getByTestId("change-form-submit").click();
      });
      await waitFor(() => expect(createChange).toHaveBeenCalledTimes(idx + 1));
      expect(vi.mocked(createChange).mock.calls[idx]?.[0]?.description).toBe(
        testCase.expected,
      );
      view.unmount();
    }

    // 3. Full handoff & submission for 8,001-rune draft: exact 8,000-rune bounded result + warning,
    //    and submit-time code-point guard still blocks manual > 8,000-rune edits.
    vi.mocked(createChange).mockResolvedValueOnce(
      mockCreatedChange(777, bounded8001.text) as never,
    );
    expect(savePendingChangeSql(sql8001, SCOPE_A)).toBe(true);
    const oversizedView = renderChangesNewDraft();

    expect(await screen.findByTestId("change-form-dialog")).toBeVisible();
    expect(screen.getByTestId("change-ai-sql-draft-notice")).toBeVisible();
    expect(screen.getByTestId("change-ai-sql-truncated-notice")).toBeVisible();

    const descInput = screen.getByTestId("change-description-input") as HTMLTextAreaElement;
    expect(descInput.value).toBe(bounded8001.text);
    expect(Array.from(descInput.value).length).toBe(CHANGE_DESCRIPTION_MAX_CHARS);

    // Manually entering 8,001 runes into the textarea is caught by the submit-time rune guard.
    fireEvent.change(descInput, { target: { value: sql8001 } });
    await act(async () => {
      screen.getByTestId("change-form-submit").click();
    });
    expect(screen.getByTestId("change-form-error")).toBeVisible();
    expect(createChange).toHaveBeenCalledTimes(validHandoffCases.length);

    // Restoring the bounded 8,000-rune draft (8,001 UTF-16 code units) submits cleanly!
    fireEvent.change(descInput, { target: { value: bounded8001.text } });
    await act(async () => {
      screen.getByTestId("change-form-submit").click();
    });
    await waitFor(() =>
      expect(createChange).toHaveBeenCalledTimes(validHandoffCases.length + 1),
    );
    const submittedBounded = vi.mocked(createChange).mock.calls[validHandoffCases.length]?.[0];
    expect(submittedBounded?.description).toBe(bounded8001.text);
    expect(Array.from(submittedBounded?.description ?? "").length).toBe(
      CHANGE_DESCRIPTION_MAX_CHARS,
    );
    oversizedView.unmount();
  });

  it("classifies DDL from full SQL before truncating an oversized leading comment into the description", async () => {
    const commentedDdl = `/*${"x".repeat(8010)}*/ ALTER TABLE orders ADD col INT;`;
    expect(new TextEncoder().encode(commentedDdl).byteLength).toBeLessThanOrEqual(16 * 1024);

    // Full SQL stays intact in scoped storage (byte-bounded to 16 KiB, not pre-truncated at 8,000 runes).
    expect(savePendingChangeSql(commentedDdl, SCOPE_A)).toBe(true);
    const storedRaw = window.sessionStorage.getItem(scopedPendingChangeSqlKey(SCOPE_A));
    expect(storedRaw).toContain("ALTER TABLE orders ADD col INT;");

    const expectedDesc = boundChangeDescriptionDraft(commentedDdl);
    expect(expectedDesc.truncated).toBe(true);
    expect(Array.from(expectedDesc.text).length).toBe(CHANGE_DESCRIPTION_MAX_CHARS);

    vi.mocked(createChange).mockResolvedValueOnce({
      id: 778,
      changeKey: "CHG-778",
      title: "AI SQL 变更草稿",
      description: expectedDesc.text,
      changeType: "database_ddl",
      executionKind: "managed_sql",
      riskLevel: "medium",
      status: "draft",
      createdAt: "2026-12-17T00:00:00Z",
      updatedAt: "2026-12-17T00:00:00Z",
    } as never);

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
                  <Route path="/changes/:id" element={<div data-testid="change-detail-route" />} />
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
    expect(screen.getByTestId("change-ai-sql-draft-notice")).toBeVisible();
    expect(screen.getByTestId("change-ai-sql-truncated-notice")).toBeVisible();

    const descInput = screen.getByTestId("change-description-input") as HTMLTextAreaElement;
    expect(descInput.value).toBe(expectedDesc.text);

    await act(async () => {
      screen.getByTestId("change-form-submit").click();
    });
    await waitFor(() => expect(createChange).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createChange).mock.calls[0]?.[0]).toMatchObject({
      changeType: "database_ddl",
      executionKind: "managed_sql",
      description: expectedDesc.text,
    });
  });
});
