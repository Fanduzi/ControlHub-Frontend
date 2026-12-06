import type { ResultDisclosureMode } from "@/types/query-disclosure";
import { NextIntlClientProvider } from "next-intl";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QueryResultColumn } from "@/types/query-execution";
import { ApiError } from "@/services/api-client";
import { QueryExecuteError } from "@/services/query-executions";
import { DEFAULT_QUERY_MAX_ROWS } from "@/lib/query-editor-preferences";
import * as querySqlFormat from "@/lib/query-sql-format";

vi.mock("next/navigation", () => ({
  usePathname: () => "/query",
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual("@/services/query-executions");
  return {
    ...actual,
    executeQueryTarget: vi.fn(),
    explainQueryTarget: vi.fn(),
    getQueryExecutionStatement: vi.fn(),
    listQueryExecutions: vi.fn(),
    navigateRelatedRecords: vi.fn(),
  };
});

describe("QueryEditorShell workspace persistence and history restore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryWorkspace.mockResolvedValue({
      worksheets: [],
      version: 0,
      updatedAt: "2026-08-30T00:00:00Z",
    });
    mockPutQueryWorkspace.mockImplementation(async (version, worksheets) => ({
      worksheets,
      version: version + 1,
      updatedAt: "2026-08-30T00:00:00Z",
    }));
    mockGetQueryTargets.mockResolvedValue({
      items: [],
      pageInfo: pageInfoFor([]),
    });
  });

  it("hydrates persisted drafts through a fresh worksheet with no result state", async () => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{
        id: "saved-orders",
        name: "Orders draft",
        targetResourceId: 30,
        statement: "select * from orders",
        activeDatabase: "orders",
      }],
    });

    renderReady();

    expect(await screen.findByRole("tab", { name: "Orders draft" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select * from orders");
    expect(screen.getByText(/0 rows.*not executed/i)).toBeInTheDocument();
    expect(screen.queryByTestId("explain-panel")).toBeNull();
  });

  it("continues autosaving when the server round-trips a lone surrogate as U+FFFD", async () => {
    const workspace = {
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{ id: "saved-orders", name: "Orders draft", targetResourceId: 30, statement: "SELECT 1", activeDatabase: null }],
    };
    mockGetQueryWorkspace.mockResolvedValueOnce(workspace);
    mockPutQueryWorkspace.mockImplementation(async (version, worksheets) => ({
      ...workspace,
      version: version + 1,
      worksheets: worksheets.map((worksheet) => ({
        ...worksheet,
        statement: worksheet.statement.replaceAll("\ud800", "\uFFFD"),
      })),
    }));
    renderReady();
    await screen.findByRole("tab", { name: "Orders draft" });
    const statement = screen.getByRole("textbox", { name: /statement/i });
    const draft = "SELECT '\ud800'";
    fireEvent.change(statement, { target: { value: draft } });

    await waitFor(() => expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1));
    await act(async () => { await mockPutQueryWorkspace.mock.results[0]!.value; });
    expect(mockPutQueryWorkspace.mock.calls[0]?.[1][0]?.statement).toBe(draft);
    expect(screen.queryByRole("button", { name: "Reload workspace" })).not.toBeInTheDocument();

    fireEvent.change(statement, { target: { value: `${draft}, 2` } });
    await waitFor(() => expect(mockPutQueryWorkspace.mock.lastCall?.[0]).toBe(4));
    expect(mockPutQueryWorkspace.mock.lastCall?.[1][0]?.statement).toBe(`${draft}, 2`);
  });

  it("preserves a draft typed before initial workspace hydration and requires explicit reload", async () => {
    const deferred = Promise.withResolvers<Awaited<ReturnType<typeof getQueryWorkspace>>>();
    mockGetQueryWorkspace.mockReturnValueOnce(deferred.promise);
    const user = userEvent.setup();
    renderReady();

    const statement = await screen.findByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select * from typed_before_load");
    await act(async () => {
      deferred.resolve({
        version: 3,
        updatedAt: "2026-08-30T00:00:00Z",
        worksheets: [{
          id: "server-draft",
          name: "Server draft",
          targetResourceId: 30,
          statement: "select * from server_draft",
          activeDatabase: "orders",
        }],
      });
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(/workspace changed elsewhere/i);
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select * from typed_before_load");
    expect(screen.queryByRole("tab", { name: "Server draft" })).toBeNull();
  });

  it("requires a new MongoDB paging opt-in after retargeting the same draft", async () => {
    const original = buildReadyTarget({
      displayName: "Mongo Events A",
      connectionContext: { engine: "mongodb" },
      capability: { queryKind: "mongo", editorMode: "mongo", languageLabel: "Mongo query" },
      availableActions: { run: true, mongoPaging: true },
    });
    const replacement = { ...original, resourceId: 31, displayName: "Mongo Events B" };
    const store = new SchemaCatalog();
    const layout = (target: QueryTarget) => (
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0} onActiveTargetChange={() => {}} schemaStore={store} />
      </NextIntlClientProvider>
    );
    const user = userEvent.setup();
    const { rerender } = render(layout(original));
    const paging = { name: "Read MongoDB results in snapshot pages" };
    await user.click(await screen.findByRole("checkbox", paging));
    expect(screen.getByRole("checkbox", paging)).toBeChecked();
    rerender(layout(replacement));
    await user.click(await screen.findByRole("button", { name: /change target to Mongo Events B/i }));
    await user.click(screen.getByRole("button", { name: /^change target$/i }));
    expect(await screen.findByRole("checkbox", paging)).not.toBeChecked();
  });

  it("locks a persisted worksheet whose target is unavailable until it is explicitly retargeted", async () => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{
        id: "saved-production",
        name: "Production draft",
        targetResourceId: 99,
        statement: "select * from production_orders",
        activeDatabase: "orders",
      }],
    });
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    const user = userEvent.setup();
    renderReady();

    expect(await screen.findByRole("alert")).toHaveTextContent(/saved target for this worksheet is unavailable/i);
    expect(screen.queryByRole("button", { name: /^run$/i })).toBeNull();
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
    expect(mockGetSchemaDatabases).not.toHaveBeenCalledWith(99, expect.anything());

    await user.click(screen.getByRole("button", { name: /change target to local mysql dev/i }));
    expect(screen.getByText(/unavailable target #99/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^change target$/i }));
    await user.click(await screen.findByRole("button", { name: /^run$/i }));

    expect(mockExecuteQueryTarget).toHaveBeenCalledWith(30, expect.objectContaining({
      statement: "select * from production_orders",
    }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("resolves and caches a hydrated worksheet target outside the initial page before Run", async () => {
    const initialTarget = buildReadyTarget();
    const pageTwoTarget = buildReadyTarget({
      resourceId: 81,
      displayName: "Page Two MySQL",
      resourceName: "page-two-mysql",
    });
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [
        {
          id: "initial-target",
          name: "Initial target",
          targetResourceId: 30,
          statement: "select 1",
          activeDatabase: null,
        },
        {
          id: "page-two-target",
          name: "Page two target",
          targetResourceId: 81,
          statement: "select * from page_two_orders",
          activeDatabase: null,
        },
      ],
    });
    mockGetQueryTargets.mockResolvedValueOnce({
      items: [pageTwoTarget],
      pageInfo: pageInfoFor([pageTwoTarget]),
    });
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse({ targetResourceId: 81 }));
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={7}
        />
      </NextIntlClientProvider>,
    );

    await user.click(await screen.findByRole("tab", { name: "Page two target" }));
    expect(mockGetQueryTargets).toHaveBeenCalledWith(
      { targetId: 81, environmentId: 7 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await user.click(await screen.findByRole("button", { name: /^run$/i }));

    expect(mockExecuteQueryTarget).toHaveBeenCalledWith(81, expect.objectContaining({
      statement: "select * from page_two_orders",
    }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    await user.click(screen.getByRole("tab", { name: "Initial target" }));
    await user.click(screen.getByRole("tab", { name: "Page two target" }));
    expect(mockGetQueryTargets).toHaveBeenCalledTimes(1);
  });

  it("does not cache a stale exact target response after another worksheet wins", async () => {
    const initialTarget = buildReadyTarget();
    const targetA = buildReadyTarget({ resourceId: 81, displayName: "Race A MySQL" });
    const targetB = buildReadyTarget({ resourceId: 82, displayName: "Race B MySQL" });
    const first = Promise.withResolvers<Awaited<ReturnType<typeof getQueryTargets>>>();
    const second = Promise.withResolvers<Awaited<ReturnType<typeof getQueryTargets>>>();
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [
        { id: "initial", name: "Initial", targetResourceId: 30, statement: "select 1", activeDatabase: null },
        { id: "race-a", name: "Race A", targetResourceId: 81, statement: "select 81", activeDatabase: null },
        { id: "race-b", name: "Race B", targetResourceId: 82, statement: "select 82", activeDatabase: null },
      ],
    });
    mockGetQueryTargets
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockResolvedValueOnce({ items: [targetA], pageInfo: pageInfoFor([targetA]) });
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={7}
        />
      </NextIntlClientProvider>,
    );

    await user.click(await screen.findByRole("tab", { name: "Race A" }));
    await user.click(screen.getByRole("tab", { name: "Race B" }));
    const firstSignal = mockGetQueryTargets.mock.calls[0]?.[1]?.signal;
    expect(firstSignal?.aborted).toBe(true);

    await act(async () => {
      second.resolve({ items: [targetB], pageInfo: pageInfoFor([targetB]) });
    });
    expect(await screen.findByText("Race B MySQL")).toBeInTheDocument();
    await act(async () => {
      first.resolve({ items: [targetA], pageInfo: pageInfoFor([targetA]) });
    });
    await user.click(screen.getByRole("tab", { name: "Race A" }));

    expect(mockGetQueryTargets).toHaveBeenCalledTimes(3);
  });

  it("aborts a pending exact target lookup when the workbench unmounts", async () => {
    const initialTarget = buildReadyTarget();
    const deferred = Promise.withResolvers<Awaited<ReturnType<typeof getQueryTargets>>>();
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [
        { id: "initial", name: "Initial", targetResourceId: 30, statement: "select 1", activeDatabase: null },
        { id: "pending", name: "Pending exact", targetResourceId: 81, statement: "select 81", activeDatabase: null },
      ],
    });
    mockGetQueryTargets.mockReturnValueOnce(deferred.promise);
    const user = userEvent.setup();
    const view = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={7}
        />
      </NextIntlClientProvider>,
    );

    await user.click(await screen.findByRole("tab", { name: "Pending exact" }));
    const signal = mockGetQueryTargets.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);

    view.unmount();

    expect(signal?.aborted).toBe(true);
  });

  it.each(["missing", "unauthorized"] as const)(
    "keeps a %s exact target lookup unavailable without an unscoped fallback",
    async (result) => {
      const initialTarget = buildReadyTarget();
      mockGetQueryWorkspace.mockResolvedValueOnce({
        version: 3,
        updatedAt: "2026-08-30T00:00:00Z",
        worksheets: [{
          id: "unavailable",
          name: "Unavailable exact",
          targetResourceId: 81,
          statement: "select 81",
          activeDatabase: null,
        }],
      });
      if (result === "missing") {
        mockGetQueryTargets.mockResolvedValueOnce({
          items: [],
          pageInfo: pageInfoFor([]),
        });
      } else {
        mockGetQueryTargets.mockRejectedValueOnce(new Error("forbidden"));
      }

      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <QueryWorkbench
            targets={[initialTarget]}
            pageInfo={pageInfoFor([initialTarget])}
            initialFilters={EMPTY_FILTERS}
            environmentId={7}
          />
        </NextIntlClientProvider>,
      );

      expect(await screen.findByRole("alert")).toHaveTextContent(
        /saved target for this worksheet is unavailable/i,
      );
      await waitFor(() => {
        expect(mockGetQueryTargets).toHaveBeenCalledWith(
          { targetId: 81, environmentId: 7 },
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });
      expect(mockGetQueryTargets).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", { name: /^run$/i })).toBeNull();
    },
  );

  it("does not reuse an exact target cache entry across environments", async () => {
    const initialTarget = buildReadyTarget();
    const exactTarget = buildReadyTarget({ resourceId: 81, displayName: "Scoped MySQL" });
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{
        id: "scoped",
        name: "Scoped exact",
        targetResourceId: 81,
        statement: "select 81",
        activeDatabase: null,
      }],
    });
    mockGetQueryTargets
      .mockResolvedValueOnce({ items: [exactTarget], pageInfo: pageInfoFor([exactTarget]) })
      .mockResolvedValueOnce({ items: [], pageInfo: pageInfoFor([]) });
    const view = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={7}
        />
      </NextIntlClientProvider>,
    );

    expect(await screen.findByRole("button", { name: /^run$/i })).toBeEnabled();
    view.rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={8}
        />
      </NextIntlClientProvider>,
    );

    await waitFor(() => {
      expect(mockGetQueryTargets).toHaveBeenLastCalledWith(
        { targetId: 81, environmentId: 8 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(screen.queryByRole("button", { name: /^run$/i })).toBeNull();
  });

  it("persists worksheet edits at 250ms without re-rendering the editor on Copilot SSE deltas", async () => {
    const workspace = {
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{ id: "saved-orders", name: "Orders draft", targetResourceId: 30, statement: "SELECT 1", activeDatabase: null }],
    };
    mockGetQueryWorkspace.mockResolvedValueOnce(workspace);
    const saved = Promise.withResolvers<Awaited<ReturnType<typeof putQueryWorkspace>>>();
    mockPutQueryWorkspace.mockReturnValueOnce(saved.promise);
    let sse!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start: (controller) => { sse = controller; } });
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({
        sessionToken: "token-test", expiresAt: "2026-12-05T20:00:00Z",
        capabilities: {
          protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION, bridgeVersion: "0.1.0", mcpConfigured: false,
          adapters: [{ id: "codex", displayName: "Codex", available: true }], workspaces: [],
        },
      });
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "session" });
      if (url.includes("/v1/sessions/session/events")) {
        return new Response(stream, { headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/v1/sessions/session/turns")) return Response.json({ turnId: "turn" }, { status: 202 });
      if (url.endsWith("/v1/auth/session")) return new Response(null, { status: 204 });
      throw new Error(`Unexpected fetch: ${url}`);
    }));
    const snapshot = vi.spyOn(WorksheetSession.prototype, "persistedSnapshot");
    const { result, unmount } = renderCopilotWithWorksheet();
    try {
      await screen.findByRole("tab", { name: "Orders draft" });
      await act(async () => {
        await result.current.pair("http://127.0.0.1:4318", "PAIR-QB");
        result.current.openWithContext({
          action: "query_assist", envelope: buildQueryErrorContext({ targetId: 30 }),
        });
        await result.current.sendTurn("Suggest a query");
      });
      vi.useFakeTimers();
      const statement = "SELECT id FROM orders";
      fireEvent.change(screen.getByRole("textbox", { name: /statement/i }), { target: { value: statement } });
      const renders = snapshot.mock.calls.length;
      const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      const emit = async (seq: number) => {
        const event = { seq, sessionId: "session", turnId: "turn", type: "message.delta", payload: { delta: `chunk ${seq} ` } };
        await act(async () => {
          sse.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
        });
        await advance(0);
        expect(result.current.messages.at(-1)?.content).toContain(`chunk ${seq} `);
      };

      await advance(175);
      await emit(1);
      await advance(74);
      expect(mockPutQueryWorkspace).not.toHaveBeenCalled();
      await advance(1);
      expect(mockPutQueryWorkspace).toHaveBeenCalledExactlyOnceWith(3, [
        expect.objectContaining({ statement }),
      ], expect.any(AbortSignal));
      expect(snapshot).toHaveBeenCalledTimes(renders);

      await advance(100);
      await emit(2);
      for (let seq = 3; seq <= 5; seq += 1) {
        await advance(175);
        await emit(seq);
      }
      expect(snapshot).toHaveBeenCalledTimes(renders);
      expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1);
      await act(async () => saved.resolve({ ...workspace, version: 4 }));
    } finally {
      unmount();
      snapshot.mockRestore();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("withholds Copilot SQL insertion until the saved worksheet workspace hydrates", async () => {
    const saved = Promise.withResolvers<Awaited<ReturnType<typeof getQueryWorkspace>>>();
    mockGetQueryWorkspace.mockReturnValueOnce(saved.promise);
    const { result } = renderCopilotWithWorksheet();
    const draft = { sql: "SELECT id FROM orders", targetId: 30, engine: "mysql" };

    expect(result.current.isOnQueryWorkbench).toBe(true);
    expect(result.current.canInsertSql).toBe(false);
    expect(result.current.insertSqlIntoWorksheet(draft)).toEqual({ ok: false, reason: "unavailable" });
    expect(mockPutQueryWorkspace).not.toHaveBeenCalled();

    await act(async () => saved.resolve({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{ id: "saved-orders", name: "Orders draft", targetResourceId: 30, statement: "SELECT 1", activeDatabase: null }],
    }));
    expect(result.current.canInsertSql).toBe(true);
    act(() => {
      expect(result.current.insertSqlIntoWorksheet(draft)).toEqual({ ok: true, worksheetId: expect.any(String), localOnly: true });
    });
    expect(screen.getByRole("tab", { name: "Orders draft" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(draft.sql);
  });

  it("keeps a newer Retry conflict when an older empty workspace response arrives last", async () => {
    const older = Promise.withResolvers<Awaited<ReturnType<typeof getQueryWorkspace>>>();
    const newer = Promise.withResolvers<Awaited<ReturnType<typeof getQueryWorkspace>>>();
    mockGetQueryWorkspace.mockRejectedValueOnce(new Error("workspace unavailable"))
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const { result } = renderCopilotWithWorksheet();
    const retry = await screen.findByRole("button", { name: "Retry" });
    const sql = "SELECT id FROM orders";
    act(() => {
      expect(result.current.insertSqlIntoWorksheet({ sql, targetId: 30, engine: "mysql" })).toMatchObject({ ok: true });
    });

    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(mockGetQueryWorkspace).toHaveBeenCalledTimes(3);
    vi.useFakeTimers();
    try {
      await act(async () => newer.resolve({
        version: 4,
        updatedAt: "2026-08-30T00:01:00Z",
        worksheets: [{ id: "remote-orders", name: "Remote draft", targetResourceId: 30, statement: "SELECT 2", activeDatabase: null }],
      }));
      expect(screen.getByRole("alert")).toHaveTextContent(/workspace changed elsewhere/i);
      await act(async () => older.resolve({ version: 3, updatedAt: "2026-08-30T00:00:00Z", worksheets: [] }));
      await act(async () => vi.advanceTimersByTimeAsync(250));

      expect(mockPutQueryWorkspace).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(/workspace changed elsewhere/i);
      expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(sql);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    "unsaved", "left before autosave", "saved", "retry then reload", "retry then remount",
    "save response lost with omitted schema", "late PUT after failed remount", "PUT response missing the draft",
    "Retry GET before late PUT", "Retry GET finds draft during conflict",
    "successful remount before late PUT", "stale remount GET after PUT", "explicit close during conflict",
    "reinsert during conflict before reload", "explicit close after remount before late PUT", "insert during reload",
  ])("reconciles the Inserted marker across workspace loads (%s)", async (kind) => {
    const retryBeforeCommit = kind === "Retry GET before late PUT";
    const retryConfirmsDraft = kind === "Retry GET finds draft during conflict";
    const successfulRemount = kind === "successful remount before late PUT";
    const staleRemount = kind === "stale remount GET after PUT";
    const reinsertBeforeReload = kind === "reinsert during conflict before reload";
    const closeBeforeLatePut = kind === "explicit close after remount before late PUT";
    const closeDuringConflict = kind === "explicit close during conflict" || reinsertBeforeReload || closeBeforeLatePut;
    const conflict = kind === "retry then reload" || kind === "retry then remount" || retryConfirmsDraft;
    const omittedSchema = kind === "save response lost with omitted schema";
    const latePut = kind === "late PUT after failed remount" || retryBeforeCommit || retryConfirmsDraft || successfulRemount || staleRemount || closeBeforeLatePut;
    const missingDraft = kind === "PUT response missing the draft";
    const expectsSave = kind === "saved" || conflict || omittedSchema || latePut || missingDraft || closeDuringConflict;
    const user = userEvent.setup();
    const workspace = {
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{ id: "saved-orders", name: "Orders draft", targetResourceId: 30, statement: "SELECT 1", activeDatabase: null }],
    };
    if (kind !== "unsaved") mockGetQueryWorkspace.mockResolvedValueOnce(workspace);
    mockGetQueryWorkspace.mockRejectedValue(new Error("workspace unavailable"));
    const saveResponse = Promise.withResolvers<void>();
    mockPutQueryWorkspace.mockImplementation(async (version, worksheets) => {
      const saved = { ...workspace, version: version + 1, worksheets };
      if (kind === "retry then reload" || latePut) await saveResponse.promise;
      if (missingDraft) return { ...saved, worksheets: workspace.worksheets };
      if (omittedSchema) {
        mockGetQueryWorkspace.mockResolvedValueOnce({
          ...saved,
          worksheets: worksheets.map(({ id, name, targetResourceId, statement, activeDatabase }) => ({
            id, name, targetResourceId, statement, activeDatabase,
          })),
        });
        throw new Error("workspace save response lost");
      }
      if (kind === "retry then remount") {
        mockGetQueryWorkspace.mockResolvedValueOnce(saved);
        throw new Error("workspace save response lost");
      }
      return saved;
    });
    const target = buildReadyTarget();
    const proposedSql = "SELECT id FROM events LIMIT 2;";
    const fallbackSql = "SELECT id FROM events LIMIT 3;";
    const proposals = (conflict ? [proposedSql, fallbackSql] : [proposedSql])
      .map((sql) => `\`\`\`sql\n${sql}\n\`\`\``).join("\n\n");
    const events = [
      { seq: 1, type: "message.delta", payload: { delta: proposals } },
      { seq: 2, type: "turn.completed", payload: { stopReason: "end_turn" } },
    ].map((event) => `data: ${JSON.stringify({ ...event, sessionId: "session", turnId: "turn" })}\n\n`).join("");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({
        sessionToken: "token-test", expiresAt: "2026-12-05T20:00:00Z",
        capabilities: {
          protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION, bridgeVersion: "0.1.0", mcpConfigured: false,
          adapters: [{ id: "codex", displayName: "Codex", available: true }], workspaces: [],
        },
      });
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "session" });
      if (url.includes("/v1/sessions/session/events")) {
        return new Response(events, { headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/v1/sessions/session/turns")) return Response.json({ turnId: "turn" }, { status: 202 });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected fetch: ${url}`);
    }));
    const shell = (key: string) => (
      <QueryEditorShell key={key} targets={[target]} activeTarget={target} targetSelectionVersion={0}
        onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
    );
    const surface = (mounted: boolean) => (
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ByoaCopilotProvider>
          {mounted ? shell("live") : null}
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>
    );
    try {
      const { rerender } = render(surface(true));
      if (kind === "unsaved") {
        expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your workspace.");
      } else {
        await screen.findByRole("tab", { name: "Orders draft" });
      }
      await user.click(await screen.findByTestId("query-workbench-byoa-trigger"));
      await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-QB");
      await user.click(screen.getByTestId("byoa-connect-button"));
      await user.click(await screen.findByTestId("byoa-quick-prompt-draftSql"));
      await user.click(screen.getByTestId("byoa-send-button"));
      const [insert, fallbackInsert] = await screen.findAllByTestId("byoa-insert-sql-button");
      expect(insert).toBeEnabled();
      if (kind === "insert during reload") {
        const remote = {
          ...workspace,
          version: workspace.version + 1,
          worksheets: [{ ...workspace.worksheets[0]!, statement: "SELECT 2" }],
        };
        mockPutQueryWorkspace.mockRejectedValueOnce(new QueryExecuteError(409, "query_workspace_conflict", "workspace changed"));
        mockGetQueryWorkspace.mockResolvedValueOnce(remote);
        const statement = screen.getByRole("textbox", { name: /statement/i });
        fireEvent.change(statement, { target: { value: "SELECT 3" } });
        const reload = await screen.findByRole("button", { name: "Reload workspace" });
        const older = Promise.withResolvers<typeof remote>();
        const latest = Promise.withResolvers<typeof remote>();
        mockGetQueryWorkspace.mockReturnValueOnce(older.promise).mockReturnValueOnce(latest.promise);
        await user.click(reload);
        await user.click(reload);
        await act(async () => older.resolve(remote));

        await user.click(insert!);
        expect(screen.getByTestId("byoa-sql-insert-error")).toHaveTextContent(enMessages.byoa.sql.reloading);
        expect(screen.queryByText(enMessages.byoa.sqlProposal.unavailable)).not.toBeInTheDocument();
        expect(insert).toBeEnabled();
        expect(statement).toHaveValue("SELECT 3");

        await act(async () => latest.resolve(remote));
        expect(statement).toHaveValue("SELECT 2");
        await user.click(insert!);
        expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
        expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(proposedSql);
        await waitFor(() => expect(mockPutQueryWorkspace.mock.lastCall?.[1]).toEqual(
          expect.arrayContaining([expect.objectContaining({ statement: proposedSql })]),
        ));
        return;
      }
      fireEvent.click(insert!);
      expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
      expect(insert).toBeDisabled();

      if (expectsSave) {
        await waitFor(() => expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1));
        const [version, worksheets] = mockPutQueryWorkspace.mock.calls[0]!;
        const saved = { ...workspace, version: version + 1, worksheets };
        const drafts = saved.worksheets.filter((worksheet) => worksheet.statement === proposedSql);
        expect(drafts).toHaveLength(1);
        const draftName = drafts[0]!.name;

        if (kind === "retry then remount" || omittedSchema) {
          // A dropped PUT response requires a GET to confirm the snapshot.
          await waitFor(() => expect(mockGetQueryWorkspace).toHaveBeenCalledTimes(2));
          expect(screen.queryByRole("button", { name: "Reload workspace" })).not.toBeInTheDocument();
        }
        if (omittedSchema) expect(drafts[0]!.activeSchema).toBeNull();
        if (closeDuringConflict) {
          if (closeBeforeLatePut) {
            rerender(surface(false));
            mockGetQueryWorkspace.mockResolvedValueOnce(saved);
            rerender(surface(true));
            await user.click(await screen.findByRole("tab", { name: draftName }));
          } else {
            await act(async () => { await mockPutQueryWorkspace.mock.results[0]!.value; });
          }
          const remote = {
            ...saved,
            version: saved.version + 1,
            worksheets: saved.worksheets.map((sheet) =>
              sheet.id === "saved-orders" ? { ...sheet, statement: "SELECT 2" } : sheet,
            ),
          };
          mockPutQueryWorkspace.mockRejectedValueOnce(new QueryExecuteError(409, "query_workspace_conflict", "workspace changed"));
          mockGetQueryWorkspace.mockResolvedValueOnce(remote);
          fireEvent.change(screen.getByRole("textbox", { name: /statement/i }), { target: { value: "SELECT 3" } });
          expect(await screen.findByRole("alert")).toHaveTextContent(/workspace changed elsewhere/i);
          expect(insert).toBeDisabled();

          await user.click(screen.getByTestId("byoa-drawer-close"));
          await user.click(screen.getByRole("button", { name: `Close ${draftName}` }));
          const confirm = await screen.findByRole("alertdialog", { name: "Close worksheet" });
          await user.click(within(confirm).getByRole("button", { name: "Close worksheet" }));
          expect(screen.queryByRole("tab", { name: draftName })).not.toBeInTheDocument();
          expect(screen.getByRole("button", { name: "Reload workspace" })).toBeInTheDocument();
          await user.click(screen.getByTestId("query-workbench-byoa-trigger"));
          const rearmed = await screen.findByTestId("byoa-insert-sql-button");
          expect(rearmed).toHaveTextContent(enMessages.byoa.sqlProposal.insertButton);
          expect(rearmed).toBeEnabled();

          if (closeBeforeLatePut) {
            await act(async () => saveResponse.resolve());
            expect(screen.queryByRole("tab", { name: draftName })).not.toBeInTheDocument();
            expect(rearmed).toHaveTextContent(enMessages.byoa.sqlProposal.insertButton);
            expect(rearmed).toBeEnabled();
          }

          let reinsertedTab: HTMLElement | undefined;
          if (reinsertBeforeReload) {
            await user.click(rearmed);
            expect(rearmed).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
            expect(rearmed).toBeDisabled();
            const tabs = within(screen.getByRole("tablist", { name: enMessages.queryWorkbench.editor.worksheetTab }));
            reinsertedTab = tabs.getByRole("tab", { selected: true });
            expect(reinsertedTab.id).not.toBe(`ws-tab-${drafts[0]!.id}`);
            expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(proposedSql);
          }

          await user.click(screen.getByTestId("byoa-drawer-close"));
          mockGetQueryWorkspace.mockResolvedValueOnce(remote);
          await user.click(screen.getByRole("button", { name: "Reload workspace" }));
          expect(await screen.findByRole("tab", { name: draftName })).toHaveAttribute("id", `ws-tab-${drafts[0]!.id}`);
          if (reinsertedTab) expect(reinsertedTab).not.toBeInTheDocument();
          await user.click(screen.getByTestId("query-workbench-byoa-trigger"));
          const restored = await screen.findByTestId("byoa-insert-sql-button");
          expect(restored).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
          expect(restored).toBeDisabled();
          expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(2);
          return;
        }

        if (staleRemount) {
          const staleGet = Promise.withResolvers<typeof saved>();
          rerender(surface(false));
          mockGetQueryWorkspace.mockReturnValueOnce(staleGet.promise);
          rerender(surface(true));
          expect(mockGetQueryWorkspace).toHaveBeenCalledTimes(2);
          await act(async () => saveResponse.resolve());
          expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);

          await act(async () => staleGet.resolve({ ...workspace, worksheets: [] }));
          expect(screen.queryByRole("tab", { name: draftName })).not.toBeInTheDocument();
          expect(insert).toBeEnabled();

          // A save against the stale version prompts the user to reload.
          mockPutQueryWorkspace.mockRejectedValueOnce(new QueryExecuteError(409, "query_workspace_conflict", "workspace changed"));
          mockGetQueryWorkspace.mockResolvedValueOnce(saved).mockResolvedValueOnce(saved);
          fireEvent.change(screen.getByRole("textbox", { name: /statement/i }), { target: { value: "SELECT 3" } });
          await user.click(await screen.findByRole("button", { name: "Reload workspace" }));
          expect(await screen.findAllByRole("tab", { name: draftName })).toHaveLength(1);
          expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
          expect(insert).toBeDisabled();
          expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(2);
          return;
        }

        rerender(surface(false));
        // A successful PUT can acknowledge the draft after the shell unmounts.
        if (!latePut) await act(async () => saveResponse.resolve());
        if (successfulRemount) mockGetQueryWorkspace.mockResolvedValueOnce(workspace);
        rerender(surface(true));
        if (successfulRemount) {
          await screen.findByRole("tab", { name: "Orders draft" });
          expect(screen.queryByRole("tab", { name: draftName })).not.toBeInTheDocument();
        } else {
          expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your workspace.");
        }
        if (latePut || missingDraft) {
          await waitFor(() => {
            expect(insert).toBeEnabled();
            expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.insertButton);
          });
          if (missingDraft) return;
          if (retryBeforeCommit) {
            mockGetQueryWorkspace.mockResolvedValueOnce(workspace);
            await user.click(screen.getByRole("button", { name: "Retry" }));
            await screen.findByRole("tab", { name: "Orders draft" });
            expect(screen.queryByRole("alert")).not.toBeInTheDocument();
            await waitFor(() => expect(insert).toBeEnabled());
          }
          if (!retryConfirmsDraft) await act(async () => saveResponse.resolve());
        }
        expect(screen.queryByRole("tab", { name: draftName })).not.toBeInTheDocument();
        if (retryBeforeCommit || successfulRemount) {
          expect(screen.queryByRole("alert")).not.toBeInTheDocument();
          expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.insertButton);
          expect(insert).toBeEnabled();

          // The conflict banner and the Inserted marker must agree before the user reloads.
          const reconcile = Promise.withResolvers<typeof saved>();
          mockPutQueryWorkspace.mockRejectedValueOnce(new QueryExecuteError(409, "query_workspace_conflict", "workspace changed"));
          mockGetQueryWorkspace.mockReturnValueOnce(reconcile.promise).mockResolvedValueOnce(saved);
          fireEvent.change(screen.getByRole("textbox", { name: /statement/i }), { target: { value: "SELECT 3" } });
          await waitFor(() => expect(mockGetQueryWorkspace.mock.results.some(({ value }) => value === reconcile.promise)).toBe(true));
          await act(async () => reconcile.resolve(saved));
          const reload = screen.getByRole("button", { name: "Reload workspace" });
          expect(screen.queryByRole("tab", { name: draftName })).not.toBeInTheDocument();
          expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.insertButton);
          expect(insert).toBeEnabled();
          await user.click(reload);
          expect(await screen.findAllByRole("tab", { name: draftName })).toHaveLength(1);
          expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
          expect(insert).toBeDisabled();
          expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(2);
          return;
        }
        if (!retryConfirmsDraft) {
          expect(screen.getByRole("alert")).toHaveTextContent("Could not load your workspace.");
          expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
          expect(insert).toBeDisabled();
        }

        mockGetQueryWorkspace.mockResolvedValueOnce(saved);
        if (conflict) {
          await user.click(fallbackInsert!);
          expect(fallbackInsert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
          expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(fallbackSql);
          await user.click(screen.getByRole("button", { name: "Retry" }));
          const reload = await screen.findByRole("button", { name: "Reload workspace" });
          expect(fallbackInsert).toBeDisabled();
          expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
          expect(insert).toBeDisabled();
          if (retryConfirmsDraft) await act(async () => saveResponse.resolve());

          if (kind === "retry then remount") {
            rerender(surface(false));
            rerender(surface(true));
            expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your workspace.");
          } else {
            expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
            expect(insert).toBeDisabled();
            mockGetQueryWorkspace.mockResolvedValueOnce(saved);
            await user.click(reload);
            expect(await screen.findByRole("tab", { name: draftName })).toBeInTheDocument();
          }

          expect(fallbackInsert).toBeEnabled();
          expect(fallbackInsert).toHaveTextContent(enMessages.byoa.sqlProposal.insertButton);
          expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
          expect(insert).toBeDisabled();
          expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1);
          return;
        }

        await user.click(screen.getByRole("button", { name: "Retry" }));
        const restoredTab = await screen.findByRole("tab", { name: draftName });
        await user.click(restoredTab);
        expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(proposedSql);
        expect(insert).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
        expect(insert).toBeDisabled();
        expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1);
        if (omittedSchema || latePut) return;

        const closeDrawer = async () => {
          await user.click(screen.getByTestId("byoa-drawer-close"));
          await waitFor(() => expect(screen.queryByTestId("byoa-copilot-drawer")).not.toBeInTheDocument());
        };
        await closeDrawer();
        await user.click(screen.getByTestId("query-workbench-byoa-trigger"));
        expect(await screen.findByTestId("byoa-insert-sql-button")).toBeDisabled();

        await closeDrawer();
        await user.click(screen.getByRole("button", { name: `Close ${draftName}` }));
        const confirm = await screen.findByRole("alertdialog", { name: "Close worksheet" });
        await user.click(within(confirm).getByRole("button", { name: "Close worksheet" }));
        expect(restoredTab).not.toBeInTheDocument();
        await user.click(screen.getByTestId("query-workbench-byoa-trigger"));
        expect(await screen.findByTestId("byoa-insert-sql-button")).toBeEnabled();
        return;
      }

      expect(mockPutQueryWorkspace).not.toHaveBeenCalled();
      rerender(surface(false));
      rerender(surface(true));
      expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your workspace.");

      const rearmed = await screen.findByTestId("byoa-insert-sql-button");
      await waitFor(() => expect(rearmed).toBeEnabled());
      expect(rearmed).toHaveTextContent(enMessages.byoa.sqlProposal.insertButton);
      await user.click(rearmed);
      expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(proposedSql);
      expect(rearmed).toHaveTextContent(enMessages.byoa.sqlProposal.inserted);
      expect(mockPutQueryWorkspace).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    { response: "matching", foreign: false },
    { response: "foreign", foreign: true },
  ])("reconciles a queued autosave after a $response PUT response", async ({ foreign }) => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{
        id: "saved-orders",
        name: "Orders draft",
        targetResourceId: 30,
        statement: "select 1",
        activeDatabase: null,
      }],
    });
    const firstSave = Promise.withResolvers<Awaited<ReturnType<typeof putQueryWorkspace>>>();
    mockPutQueryWorkspace.mockReturnValueOnce(firstSave.promise);
    const user = userEvent.setup();
    renderReady();

    await screen.findByRole("tab", { name: "Orders draft" });
    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select first_draft");
    await waitFor(() => expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1));

    await user.clear(statement);
    await user.type(statement, "select latest_draft");
    await new Promise((resolve) => window.setTimeout(resolve, 300));
    expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1);

    const submitted = mockPutQueryWorkspace.mock.calls[0]![1];
    await act(async () => {
      firstSave.resolve({
        version: foreign ? 5 : 4,
        updatedAt: "2026-08-30T00:01:00Z",
        worksheets: foreign
          ? submitted.map((worksheet) => ({ ...worksheet, statement: "select other_tab" }))
          : submitted,
      });
    });

    if (foreign) {
      expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("alert")).toHaveTextContent(/workspace changed elsewhere/i);
      expect(statement).toHaveValue("select latest_draft");
      return;
    }

    await waitFor(() => expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(2));
    expect(mockPutQueryWorkspace.mock.calls[0]?.[0]).toBe(3);
    expect(mockPutQueryWorkspace.mock.calls[1]?.[0]).toBe(4);
    expect(mockPutQueryWorkspace.mock.calls[1]?.[1]).toEqual([
      expect.objectContaining({ statement: "select latest_draft" }),
    ]);
  });

  it("does not send a queued workspace save after the shell unmounts", async () => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{
        id: "saved-orders",
        name: "Orders draft",
        targetResourceId: 30,
        statement: "select 1",
        activeDatabase: null,
      }],
    });
    const firstSave = Promise.withResolvers<Awaited<ReturnType<typeof putQueryWorkspace>>>();
    mockPutQueryWorkspace.mockReturnValueOnce(firstSave.promise);
    const user = userEvent.setup();
    const view = renderReady();

    await screen.findByRole("tab", { name: "Orders draft" });
    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select first_draft");
    await waitFor(() => expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1));

    await user.clear(statement);
    await user.type(statement, "select latest_draft");
    await new Promise((resolve) => window.setTimeout(resolve, 300));
    expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1);

    view.unmount();
    await act(async () => {
      firstSave.resolve({
        version: 4,
        updatedAt: "2026-08-30T00:01:00Z",
        worksheets: [],
      });
    });

    expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1);
  });

  it("does not reconcile a workspace save refused by a 401 logout race", async () => {
    // The sign-out race can surface an in-flight persist's 401 while the shell
    // is still mounted. A reconcile GET would be a second unauthenticated
    // request failing identically — the saved workspace survives until the
    // next login's fresh load.
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{
        id: "saved-orders",
        name: "Orders draft",
        targetResourceId: 30,
        statement: "select 1",
        activeDatabase: null,
      }],
    });
    const firstSave = Promise.withResolvers<Awaited<ReturnType<typeof putQueryWorkspace>>>();
    mockPutQueryWorkspace.mockReturnValueOnce(firstSave.promise);
    const user = userEvent.setup();
    renderReady();

    await screen.findByRole("tab", { name: "Orders draft" });
    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select first_draft");
    await waitFor(() => expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1));

    const hydrateCalls = mockGetQueryWorkspace.mock.calls.length;
    await act(async () => {
      firstSave.reject(new ApiError(401, "unauthorized"));
    });

    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(mockGetQueryWorkspace).toHaveBeenCalledTimes(hydrateCalls);
  });

  it("does not reconcile a workspace save whose request was aborted", async () => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{
        id: "saved-orders",
        name: "Orders draft",
        targetResourceId: 30,
        statement: "select 1",
        activeDatabase: null,
      }],
    });
    const firstSave = Promise.withResolvers<Awaited<ReturnType<typeof putQueryWorkspace>>>();
    mockPutQueryWorkspace.mockReturnValueOnce(firstSave.promise);
    const user = userEvent.setup();
    renderReady();

    await screen.findByRole("tab", { name: "Orders draft" });
    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select first_draft");
    await waitFor(() => expect(mockPutQueryWorkspace).toHaveBeenCalledTimes(1));

    const hydrateCalls = mockGetQueryWorkspace.mock.calls.length;
    await act(async () => {
      firstSave.reject(new DOMException("aborted", "AbortError"));
    });

    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(mockGetQueryWorkspace).toHaveBeenCalledTimes(hydrateCalls);
  });

  it("refuses to add a thirty-third worksheet", async () => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: Array.from({ length: 32 }, (_, index) => ({
        id: `worksheet-${index + 1}`,
        name: `Worksheet ${index + 1}`,
        targetResourceId: 30,
        statement: "select 1",
        activeDatabase: null,
      })),
    });
    const user = userEvent.setup();
    renderReady();

    await screen.findByRole("tab", { name: "Worksheet 32" });
    await user.click(screen.getByRole("button", { name: /add worksheet/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/at most 32 worksheets/i);
    expect(screen.queryByRole("tab", { name: "Worksheet 33" })).toBeNull();
  });

  it("refuses history restore when the workspace already has thirty-two worksheets", async () => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: Array.from({ length: 32 }, (_, index) => ({
        id: `worksheet-${index + 1}`,
        name: `Worksheet ${index + 1}`,
        targetResourceId: 30,
        statement: "select 1",
        activeDatabase: null,
      })),
    });
    mockListQueryExecutions.mockResolvedValueOnce({
      items: [{
        id: 1001,
        targetResourceId: 30,
        actor: { kind: "user", displayName: "Chen Hao" },
        engine: "mysql",
        kind: "execution",
        clientExecutionId: null,
        database: "",
        schema: "",
        statementDigest: "select * from orders",
        statementPreview: "select * from orders",
        canRestore: true,
        status: "success",
        rowCount: 1,
        durationMs: 12,
        errorCode: "",
        errorMessage: "",
        createdAt: "2026-08-30T00:00:00Z",
      }],
      nextCursor: null,
    });
    const user = userEvent.setup();
    renderReady();

    await screen.findByRole("tab", { name: "Worksheet 32" });
    await user.click(screen.getByRole("tab", { name: /query history/i }));
    await user.click(await screen.findByRole("button", { name: "select * from orders" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/at most 32 worksheets/i);
    expect(screen.queryByRole("button", { name: /open in new worksheet/i })).toBeNull();
    expect(mockGetQueryExecutionStatement).not.toHaveBeenCalled();
  });

  it("serves palette worksheet commands in the current context without executing SQL", async () => {
    renderReady();
    await screen.findByRole("textbox", { name: /statement/i });
    expect(document.querySelectorAll('[id^="ws-tab-"]')).toHaveLength(1);

    act(() => {
      window.dispatchEvent(new CustomEvent("query-worksheet-command", { detail: { command: "new" } }));
    });
    await waitFor(() => expect(document.querySelectorAll('[id^="ws-tab-"]')).toHaveLength(2));
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new CustomEvent("query-worksheet-command", { detail: { command: "history" } }));
    });
    expect(await screen.findByRole("tab", { name: /query history/i })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(screen.getByTestId("history-search")).toHaveFocus());
    // Opening history reads the list, never the statement body or the engine.
    expect(mockListQueryExecutions).toHaveBeenCalled();
    expect(mockGetQueryExecutionStatement).not.toHaveBeenCalled();
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("refuses a navigator target switch when the workspace already has thirty-two worksheets", async () => {
    const secondTarget = buildReadyTarget({
      resourceId: 31,
      displayName: "Remote MySQL",
      resourceName: "remote-mysql",
    });
    const targets = [buildReadyTarget(), secondTarget];
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: Array.from({ length: 32 }, (_, index) => ({
        id: `worksheet-${index + 1}`,
        name: `Worksheet ${index + 1}`,
        targetResourceId: 30,
        statement: "select 1",
        activeDatabase: null,
      })),
    });
    mockGetQueryTargets.mockResolvedValue({
      items: targets,
      pageInfo: pageInfoFor(targets),
    });
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={targets}
          pageInfo={pageInfoFor(targets)}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await screen.findByRole("tab", { name: "Worksheet 32" });
    await user.click(screen.getByRole("button", { name: /^open connections$/i }));
    await user.click(within(screen.getByRole("dialog", { name: /connections/i })).getByRole("button", { name: "Remote MySQL" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/at most 32 worksheets/i);
    expect(screen.queryByRole("tab", { name: "Worksheet 33" })).toBeNull();
  });

  it("refuses a preview event when the workspace already has thirty-two worksheets", async () => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: Array.from({ length: 32 }, (_, index) => ({
        id: `worksheet-${index + 1}`,
        name: `Worksheet ${index + 1}`,
        targetResourceId: 30,
        statement: "select 1",
        activeDatabase: null,
      })),
    });
    mockGetSchemaDatabases.mockResolvedValue({
      targetResourceId: 30,
      defaultDatabase: "orders",
      items: [{ name: "orders", isDefault: true }],
      pageInfo: pageInfoFor([]),
    });
    mockGetSchemaObjects.mockResolvedValue({
      targetResourceId: 30,
      database: "orders",
      items: [{ name: "order_items", kind: "table", database: "orders" }],
      pageInfo: pageInfoFor([]),
    });
    mockGetObjectDetails.mockResolvedValue({
      targetResourceId: 30,
      database: "orders",
      name: "order_items",
      kind: "table",
      columns: [],
      indexes: [],
      foreignKeys: [],
      truncated: { columns: false, indexes: false, foreignKeys: false },
    });
    const user = userEvent.setup();
    renderReady();

    await screen.findByRole("tab", { name: "Worksheet 32" });
    await user.click(screen.getByRole("button", { name: "Objects" }));
    await user.click(await screen.findByRole("button", { name: "orders" }));
    const orderItemsRow = await screen.findByRole("button", { name: "order_items" });
    await user.click(orderItemsRow);
    fireEvent.contextMenu(orderItemsRow);
    await user.click(await screen.findByRole("menuitem", { name: "Preview data" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/at most 32 worksheets/i);
    expect(screen.queryByRole("tab", { name: "Preview: order_items" })).toBeNull();
  });

  it("keeps local drafts on a workspace conflict until the operator explicitly reloads", async () => {
    mockGetQueryWorkspace
      .mockResolvedValueOnce({
        version: 3,
        updatedAt: "2026-08-30T00:00:00Z",
        worksheets: [{
          id: "saved-orders",
          name: "Orders draft",
          targetResourceId: 30,
          statement: "select * from orders",
          activeDatabase: "orders",
        }],
      })
      .mockResolvedValueOnce({
        version: 4,
        updatedAt: "2026-08-30T00:01:00Z",
        worksheets: [{
          id: "remote-orders",
          name: "Remote draft",
          targetResourceId: 30,
          statement: "select * from remote_orders",
          activeDatabase: "orders",
        }],
      })
      .mockResolvedValueOnce({
        version: 4,
        updatedAt: "2026-08-30T00:01:00Z",
        worksheets: [{
          id: "remote-orders",
          name: "Remote draft",
          targetResourceId: 30,
          statement: "select * from remote_orders",
          activeDatabase: "orders",
        }],
      });
    mockPutQueryWorkspace.mockRejectedValueOnce(
      new QueryExecuteError(409, "query_workspace_conflict", "workspace changed"),
    );
    const user = userEvent.setup();
    renderReady();

    await screen.findByRole("tab", { name: "Orders draft" });
    const statement = await screen.findByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select * from local_draft");

    expect(await screen.findByRole("alert")).toHaveTextContent(/workspace changed elsewhere/i);
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select * from local_draft");
    expect(mockGetQueryWorkspace).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole("button", { name: /reload workspace/i }));
    expect(await screen.findByRole("tab", { name: "Remote draft" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select * from remote_orders");
  });

  it("restores an owned successful execution into a new worksheet without replacing the current draft", async () => {
    mockListQueryExecutions.mockResolvedValueOnce({
      items: [{
        id: 1001,
        targetResourceId: 30,
        actor: { kind: "user", displayName: "Chen Hao" },
        engine: "mysql",
        kind: "execution",
        clientExecutionId: null,
        database: "",
        schema: "",
        statementDigest: "select * from orders",
        statementPreview: "select * from orders",
        canRestore: true,
        status: "success",
        rowCount: 1,
        durationMs: 12,
        errorCode: "",
        errorMessage: "",
        createdAt: "2026-08-30T00:00:00Z",
      }],
      nextCursor: null,
    });
    mockGetQueryExecutionStatement.mockResolvedValueOnce({ statement: "select * from restored_orders" });
    const user = userEvent.setup();
    renderReady();

    await user.click(screen.getByRole("tab", { name: /query history/i }));
    await user.click(await screen.findByRole("button", { name: "select * from orders" }));
    await user.click(await screen.findByRole("button", { name: /open in new worksheet/i }));

    expect(await screen.findByRole("tab", { name: /worksheet 2/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select * from restored_orders");
    await user.click(screen.getByRole("tab", { name: /worksheet 1/i }));
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select 1");
  });

  it("does not replace the current worksheet when statement recovery is refused", async () => {
    mockListQueryExecutions.mockResolvedValueOnce({
      items: [{
        id: 1001,
        targetResourceId: 30,
        actor: { kind: "user", displayName: "Chen Hao" },
        engine: "mysql",
        kind: "execution",
        clientExecutionId: null,
        database: "",
        schema: "",
        statementDigest: "select * from orders",
        statementPreview: "select * from orders",
        canRestore: true,
        status: "success",
        rowCount: 1,
        durationMs: 12,
        errorCode: "",
        errorMessage: "",
        createdAt: "2026-08-30T00:00:00Z",
      }],
      nextCursor: null,
    });
    mockGetQueryExecutionStatement.mockRejectedValueOnce(
      new QueryExecuteError(404, "query_execution_not_found", "statement not found"),
    );
    const user = userEvent.setup();
    renderReady();

    const statement = await screen.findByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select * from keep_me");
    await user.click(screen.getByRole("tab", { name: /query history/i }));
    await user.click(await screen.findByRole("button", { name: "select * from orders" }));
    await user.click(await screen.findByRole("button", { name: /open in new worksheet/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/statement is no longer available/i);
    await user.click(within(screen.getByRole("dialog", { name: /execution details/i })).getAllByRole("button", { name: /^close$/i })[0]!);
    await user.click(screen.getByRole("tab", { name: /^worksheet$/i }));
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select * from keep_me");
    expect(screen.queryByRole("tab", { name: /worksheet 2/i })).toBeNull();
  });

  it("offers recovery only for rows the server marks restorable", async () => {
    mockListQueryExecutions.mockResolvedValueOnce({
      items: [
        {
          id: 1001,
          targetResourceId: 30,
          actor: { kind: "user", displayName: "Other user" },
          engine: "mysql",
          kind: "execution",
          clientExecutionId: null,
          database: "",
          schema: "",
          statementDigest: "other-user digest",
          statementPreview: "select other user",
          canRestore: false,
          status: "success",
          rowCount: 1,
          durationMs: 12,
          errorCode: "",
          errorMessage: "",
          createdAt: "2026-08-30T00:00:00Z",
        },
        {
          id: 1002,
          targetResourceId: 30,
          actor: { kind: "machine", displayName: "CI bot" },
          engine: "mysql",
          kind: "execution",
          clientExecutionId: null,
          database: "",
          schema: "",
          statementDigest: "machine digest",
          statementPreview: "select machine",
          canRestore: false,
          status: "success",
          rowCount: 1,
          durationMs: 12,
          errorCode: "",
          errorMessage: "",
          createdAt: "2026-08-30T00:00:00Z",
        },
        {
          id: 1003,
          targetResourceId: 30,
          actor: { kind: "user", displayName: "Chen Hao" },
          engine: "mysql",
          kind: "execution",
          clientExecutionId: null,
          database: "",
          schema: "",
          statementDigest: "failed digest",
          statementPreview: "select failed",
          canRestore: false,
          status: "failed",
          rowCount: 0,
          durationMs: 12,
          errorCode: "query_backend_error",
          errorMessage: "failed",
          createdAt: "2026-08-30T00:00:00Z",
        },
        {
          id: 1004,
          targetResourceId: 30,
          actor: { displayName: "Legacy user" },
          engine: "mysql",
          kind: "execution",
          clientExecutionId: null,
          database: "",
          schema: "",
          statementDigest: "legacy digest",
          statementPreview: "select legacy",
          canRestore: false,
          status: "success",
          rowCount: 1,
          durationMs: 12,
          errorCode: "",
          errorMessage: "",
          createdAt: "2026-08-30T00:00:00Z",
        },
      ],
      nextCursor: null,
    });
    const user = userEvent.setup();
    renderReady();

    await user.click(screen.getByRole("tab", { name: /query history/i }));
    for (const statement of ["select other user", "select machine", "select failed", "select legacy"]) {
      await user.click(await screen.findByRole("button", { name: statement }));
      expect(screen.queryByRole("button", { name: /open in new worksheet/i })).toBeNull();
      await user.click(within(screen.getByRole("dialog", { name: /execution details/i })).getAllByRole("button", { name: /^close$/i })[0]!);
    }
    expect(mockGetQueryExecutionStatement).not.toHaveBeenCalled();
  });
});

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: vi.fn(),
}));

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({
    worksheets: [],
    version: 0,
    updatedAt: "2026-08-30T00:00:00Z",
  }),
  putQueryWorkspace: vi.fn().mockResolvedValue({
    worksheets: [],
    version: 1,
    updatedAt: "2026-08-30T00:00:00Z",
  }),
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: vi.fn().mockResolvedValue({ items: [], defaultDatabase: null }),
  getSchemaSchemas: vi.fn().mockResolvedValue({ items: [] }),
  getSchemaObjects: vi.fn().mockResolvedValue({ items: [] }),
  getObjectDetails: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/services/query-saved-statements", () => ({
  listSavedStatements: vi.fn(),
  createSavedStatement: vi.fn(),
  updateSavedStatement: vi.fn(),
  deleteSavedStatement: vi.fn(),
  executeSavedStatementTemplate: vi.fn(),
  SavedStatementError: class SavedStatementError extends Error {},
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

const draftEditorOverride = vi.hoisted(() => ({ current: null as { detached: boolean; stale: boolean } | null }));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    onRun,
    ariaLabel,
    disabled,
    themePreference,
    height,
    onEditorView,
  }: {
    value: string;
    onChange: (v: string) => void;
    onRun?: () => void;
    ariaLabel?: string;
    disabled?: boolean;
    themePreference?: string;
    height?: number;
    onEditorView?: (view: { dom: HTMLElement; state: { doc: { toString(): string } } }) => void;
  }) => (
    <textarea
      ref={(element) => {
        const override = draftEditorOverride.current;
        if (!element || !override) return;
        onEditorView?.({ dom: override.detached ? document.createElement("div") : element,
          state: { doc: { toString: () => override.stale ? "SELECT 99;" : value } } });
      }}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          onRun?.();
        }
      }}
      aria-label={ariaLabel}
      disabled={disabled}
      data-theme-preference={themePreference}
      data-editor-height={height}
      rows={4}
    />
  ),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({
    theme: "dark",
    resolvedTheme: "dark",
  }),
}));

import { QueryWorkbench } from "@/components/query/query-workbench";
import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import * as byoaCopilot from "@/components/byoa/byoa-copilot-provider";
import { AGENT_BRIDGE_PROTOCOL_VERSION } from "@/lib/agent-bridge-client";
import { buildQueryErrorContext } from "@/lib/agent-context";
import { WorksheetSession } from "@/lib/worksheet-session";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { SchemaCatalog } from "@/lib/schema-catalog";
import { EMPTY_FILTERS } from "@/lib/query-target-display";
import { copyToClipboard } from "@/lib/clipboard";
import {
  executeQueryTarget,
  explainQueryTarget,
  getQueryExecutionStatement,
  listQueryExecutions,
  navigateRelatedRecords,
} from "@/services/query-executions";
import { getQueryWorkspace, putQueryWorkspace } from "@/services/query-workspace";
import { getQueryTargets } from "@/services/query-targets";
import { getSchemaDatabases, getSchemaObjects, getSchemaSchemas, getObjectDetails } from "@/services/query-schema";
import { listSavedStatements, executeSavedStatementTemplate } from "@/services/query-saved-statements";
import { buildQueryTarget, type DeepPartial } from "@/tests/fixtures/query-targets";
import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";
import type { QueryExecuteResponse, QueryExecutionCursorPage } from "@/types/query-execution";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";

const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockExplainQueryTarget = vi.mocked(explainQueryTarget);
const mockGetQueryExecutionStatement = vi.mocked(getQueryExecutionStatement);
const mockGetQueryWorkspace = vi.mocked(getQueryWorkspace);
const mockPutQueryWorkspace = vi.mocked(putQueryWorkspace);
const mockListQueryExecutions = vi.mocked(listQueryExecutions);
const mockGetQueryTargets = vi.mocked(getQueryTargets);
const mockNavigateRelatedRecords = vi.mocked(navigateRelatedRecords);
const mockGetSchemaDatabases = vi.mocked(getSchemaDatabases);
const mockGetSchemaSchemas = vi.mocked(getSchemaSchemas);
const mockGetSchemaObjects = vi.mocked(getSchemaObjects);
const mockGetObjectDetails = vi.mocked(getObjectDetails);
const mockListSavedStatements = vi.mocked(listSavedStatements);
const mockExecuteSavedStatementTemplate = vi.mocked(executeSavedStatementTemplate);
const mockCopyToClipboard = vi.mocked(copyToClipboard);

function col(
  name: string,
  databaseType: string,
  nullable: boolean,
): QueryResultColumn {
  return { name, databaseType, nullable, displayMode: "raw_copy_allowed", copyAllowed: true };
}

function emptyHistory(): QueryExecutionCursorPage {
  return {
    items: [],
    nextCursor: null,
  };
}

function pageInfoFor(targets: QueryTarget[]): PageInfo {
  return {
    page: 1,
    pageSize: 50,
    totalItems: targets.length,
    totalPages: Math.max(1, Math.ceil(targets.length / 50)),
    hasNextPage: false,
    hasPreviousPage: false,
  };
}

function buildReadyTarget(overrides: DeepPartial<QueryTarget> = {}): QueryTarget {
  return buildQueryTarget({
    resourceId: 30,
    displayName: "Local MySQL Dev",
    resourceName: "local-mysql-dev",
    connectionContext: {
      engine: "mysql",
      host: "127.0.0.1",
      port: 3306,
      environment: "Development",
      owner: "Platform",
      clusterName: "",
    },
    capability: { queryKind: "sql", editorMode: "sql", languageLabel: "SQL" },
    readiness: "ready",
    governance: {
      executionEnabled: true,
      credentialState: "configured_readonly_credential",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "Read-only sandbox is enabled.",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: false,
      export: false,
      saveSheet: false,
      requestAccess: false,
    },
    missingFields: [],
    ...overrides,
  });
}

function renderCopilotWithWorksheet() {
  const target = buildReadyTarget();
  const store = new SchemaCatalog();
  return renderHook(byoaCopilot.useByoaCopilot, {
    wrapper: ({ children }) => (
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ByoaCopilotProvider>
          <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
            onActiveTargetChange={() => {}} schemaStore={store} />
          {children}
        </ByoaCopilotProvider>
      </NextIntlClientProvider>
    ),
  });
}

function renderReady(
  target: QueryTarget = buildReadyTarget(),
  messages: Record<string, unknown> = enMessages,
  locale = "en",
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <QueryWorkbench
        targets={[target]}
        pageInfo={pageInfoFor([target])}
        initialFilters={EMPTY_FILTERS}
      />
    </NextIntlClientProvider>,
  );
}

function buildExecuteResponse(
  overrides: Partial<QueryExecuteResponse> = {},
): QueryExecuteResponse {
  const response: QueryExecuteResponse = {
    executionId: 1001,
    status: "success",
    targetResourceId: 30,
    engine: "mysql",
    columns: [
      col("id", "BIGINT", false),
      col("name", "VARCHAR", true),
    ],
    rows: [
      [1, "orders-api"],
      [2, null],
    ],
    rowCount: 2,
    truncated: false,
    durationMs: 18,
    limitApplied: 100,
    executedAt: "2026-06-22T08:30:00Z",
    ...overrides,
  };
  // Derived default: an aligned all-false matrix unless the test overrides
  // cellTruncated explicitly (including `undefined` for missing-matrix cases).
  if (!("cellTruncated" in overrides)) {
    response.cellTruncated = (Array.isArray(response.rows) ? response.rows : []).map(
      (row) => (Array.isArray(row) ? row : []).map(() => false),
    );
  }
  return response;
}

describe("ExecuteResult mixed-version response boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("normalizes legacy rows:null with rowCount:0 to empty grid", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: null as unknown as QueryExecuteResponse["rows"],
        rowCount: 0,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/0 rows/).length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders empty grid columns when rows:null is normalized", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: null as unknown as QueryExecuteResponse["rows"],
        rowCount: 0,
        columns: [
          col("id", "BIGINT", false),
          col("email", "VARCHAR", true),
        ],
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/0 rows/).length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows controlled error for malformed rows (non-array)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: "not-an-array" as unknown as QueryExecuteResponse["rows"],
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/rows is not an array/)).toBeInTheDocument();
  });

  it("shows controlled error for invalid columns (non-array)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        columns: null as unknown as QueryExecuteResponse["columns"],
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/columns is not an array/)).toBeInTheDocument();
  });

  it("shows controlled error for row count mismatch", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: [[1, "a"]],
        rowCount: 5,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/row count mismatch/)).toBeInTheDocument();
  });

  it("shows controlled error for rows:null with non-zero rowCount", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: null as unknown as QueryExecuteResponse["rows"],
        rowCount: 3,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/rows is null with non-zero rowCount/)).toBeInTheDocument();
  });

  it("shows controlled error for column missing name", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        columns: [col("", "INT", false)],
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText(/column missing name/)).toBeInTheDocument();
  });

  it("renders valid response unchanged (no false positives)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        rows: [[42, "test-value"]],
        rowCount: 1,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(screen.getByText("test-value")).toBeInTheDocument();
    });
    expect(screen.getByText(/1 rows/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Phase 38P: Oracle regression — related-record panel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("shows controlled error for malformed zero-row related-record response", async () => {
    // Verify: rowCount=0 with malformed columns must show error, not empty state
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({ rows: [], rowCount: 0, columns: "invalid" as unknown as QueryResultColumn[] }),
    );
    renderReady();
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
  });

  it("shows controlled error for malformed navigateRelatedRecords response via FK path", async () => {
    // Verify: navigateRelatedRecords returning malformed columns shows error
    // in RelatedRecordsPanel (line 1812), not empty text.
    const user = userEvent.setup();

    mockGetSchemaDatabases.mockResolvedValue({
      targetResourceId: 30,
      defaultDatabase: "testdb",
      items: [{ name: "testdb", isDefault: true }],
      pageInfo: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    mockGetSchemaObjects.mockResolvedValue({
      targetResourceId: 30,
      database: "testdb",
      items: [{ name: "orders", kind: "table" as const, database: "testdb" }],
      pageInfo: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    mockGetObjectDetails.mockResolvedValue({
      targetResourceId: 30,
      database: "testdb",
      name: "orders",
      kind: "table" as const,
      columns: [
        { name: "id", databaseType: "BIGINT", ordinalPosition: 1, nullable: false, primaryKey: true, autoIncrement: true },
        { name: "user_id", databaseType: "BIGINT", ordinalPosition: 2, nullable: true, primaryKey: false, autoIncrement: false },
      ],
      indexes: [],
      foreignKeys: [{
        name: "fk_user_id",
        columns: ["user_id"],
        referencedDatabase: "testdb",
        referencedObject: "users",
        referencedColumns: ["id"],
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      }],
      truncated: { columns: false, indexes: false, foreignKeys: false },
    });

    mockExecuteQueryTarget.mockResolvedValue(
      buildExecuteResponse({
        columns: [
          col("id", "BIGINT", false),
          col("user_id", "BIGINT", true),
        ],
        rows: [[1, 42]],
        rowCount: 1,
      }),
    );

    mockNavigateRelatedRecords.mockResolvedValue({
      executionId: 2001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: "invalid" as unknown as QueryResultColumn[],
      rows: [],
      rowCount: 0,
      truncated: false,
      durationMs: 5,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [],
      sourceDatabase: "testdb",
      sourceObject: "orders",
      foreignKey: "fk_user_id",
      referencedDatabase: "testdb",
      referencedObject: "users",
      referencedColumns: ["id"],
    });

    // Given: Objects pane with FK-capable table and preview provenance
    renderReady();
    await user.click(screen.getByRole("button", { name: "Objects" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "testdb" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "testdb" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "orders" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "orders" }));
    const ordersRow = screen.getByRole("button", { name: "orders" });
    fireEvent.contextMenu(ordersRow);
    await user.click(await screen.findByRole("menuitem", { name: "Preview data" }));

    // When: run preview, select FK cell, invoke related-record navigation
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });
    const columnsMenu = screen.getByRole("button", { name: "Visible columns" });
    await user.click(columnsMenu);
    await user.click(await screen.findByRole("checkbox", { name: "user_id" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("cell", { name: "1" }));
    expect(screen.queryByTestId("related-records")).not.toBeInTheDocument();
    expect(mockNavigateRelatedRecords).not.toHaveBeenCalled();

    await user.click(columnsMenu);
    await user.click(await screen.findByRole("button", { name: "Show all columns" }));
    await user.click(screen.getByRole("cell", { name: "42" }));
    await waitFor(() => {
      expect(screen.getByTestId("related-records")).toBeInTheDocument();
    });
    await user.click(screen.getByTestId("related-records"));
    await waitFor(() => {
      expect(screen.getByText(/fk_user_id/)).toBeInTheDocument();
    });
    await user.click(screen.getByText(/fk_user_id/));

    // Then: error text appears, NOT empty text
    await waitFor(() => {
      expect(screen.getByText("Could not load related records.")).toBeInTheDocument();
    });
    expect(screen.queryByText("No related records found.")).toBeNull();
  });
});

/**
 * Phase 38Q: Result grid disclosure behavior. The server decides whether a
 * column is raw_copy_allowed, masked_no_copy, or blocked. The frontend renders
 * the server's decision without client-side masking logic.
 */
describe("QueryWorkbench result grid disclosure (Phase 38Q)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
    vi.mocked(copyToClipboard).mockResolvedValue(true);
  });

  function colWithDisclosure(
    name: string,
    databaseType: string,
    nullable: boolean,
    displayMode: "raw_copy_allowed" | "masked_no_copy" | "blocked",
    copyAllowed: boolean,
  ): QueryResultColumn {
    return { name, databaseType, nullable, displayMode, copyAllowed };
  }

  it("raw_copy_allowed cell can be copied (existing behavior preserved)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "raw_copy_allowed", true),
      ],
      rows: [["alice@example.com"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const cell = screen.getByRole("cell", { name: "alice@example.com" });
    await user.click(cell);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("alice@example.com");
  });

  it("masked_no_copy cell shows [MASKED] value and copy button is disabled", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("email", "VARCHAR", true, "masked_no_copy", false),
      ],
      rows: [
        [1, "[MASKED]"],
      ],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false,false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const maskedCell = screen.getByRole("cell", { name: "[MASKED]" });
    await user.click(maskedCell);

    expect(screen.getByTestId("copy-selection")).toBeDisabled();
  });

  it("masked value is NOT in aria-label, clipboard call, or toast", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("secret", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [["[MASKED]"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const cell = screen.getByRole("cell", { name: "[MASKED]" });
    await user.click(cell);

    const copyButton = screen.getByTestId("copy-selection");
    expect(copyButton).toHaveAttribute("aria-label", expect.stringContaining("not permitted"));
    expect(copyButton).toBeDisabled();

    expect(mockCopyToClipboard).not.toHaveBeenCalled();
  });

  it("column-name copy still works regardless of disclosure mode", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "masked_no_copy", false),
      ],
      rows: [["[MASKED]"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const header = screen.getByRole("columnheader", { name: "email" });
    await user.click(header);
    await user.click(screen.getByTestId("copy-selection"));

    expect(mockCopyToClipboard).toHaveBeenCalledWith("email");
  });

  it("keyboard navigation still works for masked cells", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("secret", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [
        [1, "[MASKED]"],
        [2, "[MASKED]"],
      ],
      rowCount: 2,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false,false],[false,false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const firstCell = screen.getByRole("cell", { name: "1" });
    await user.click(firstCell);

    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toHaveTextContent("[MASKED]");

    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toHaveTextContent("[MASKED]");

    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toHaveTextContent("2");

    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toHaveTextContent("1");
  });

  it("focus restoration works after selecting a masked cell", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("secret", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [
        [1, "[MASKED]"],
      ],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false,false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const maskedCell = screen.getByRole("cell", { name: "[MASKED]" });
    await user.click(maskedCell);
    expect(maskedCell).toHaveAttribute("data-selected");

    const idCell = screen.getByRole("cell", { name: "1" });
    await user.click(idCell);
    expect(idCell).toHaveAttribute("data-selected");
    expect(screen.getByTestId("copy-selection")).toBeEnabled();
  });

  it("shows controlled error for unknown disclosure mode", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "unknown_mode" as "raw_copy_allowed", true),
      ],
      rows: [["alice@example.com"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/unknown disclosure mode/i)).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("redacts blocked values before the successful result reaches the grid", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "blocked", false),
      ],
      rows: [["alice@example.com"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // WHY: the response renders as a display-only placeholder, but the raw
    // blocked value must not become a screen-readable or copyable value (and
    // under the R1 whole-page contract this page is never CSV-exportable).
    expect(screen.getByRole("cell", { name: "[blocked]" })).toBeInTheDocument();
    expect(screen.queryByText("alice@example.com")).toBeNull();
    await user.click(screen.getByRole("cell", { name: "[blocked]" }));
    expect(screen.getByTestId("copy-selection")).toBeDisabled();
  });

  it("shows controlled error for raw_copy_allowed with copyAllowed=false", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "raw_copy_allowed", false),
      ],
      rows: [["alice@example.com"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/copyAllowed/i)).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("shows controlled error for masked_no_copy with copyAllowed=true", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("email", "VARCHAR", true, "masked_no_copy", true),
      ],
      rows: [["[MASKED]"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/copyAllowed/i)).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("shows controlled error for masked_no_copy with non-masked value", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("secret", "VARCHAR", false, "masked_no_copy", false),
      ],
      rows: [["RAW_SECRET_VALUE"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/non-masked value/i)).toBeInTheDocument();
    expect(screen.queryByText(/RAW_SECRET_VALUE/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("shows controlled error for row width mismatch", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        colWithDisclosure("id", "BIGINT", false, "raw_copy_allowed", true),
        colWithDisclosure("email", "VARCHAR", true, "raw_copy_allowed", true),
      ],
      rows: [[1]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(screen.getByText(/row width/i)).toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("rejects empty displayMode (metadata query bypass removed)", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [
        { name: "col1", databaseType: "VARCHAR", nullable: false, displayMode: "" as unknown as ResultDisclosureMode, copyAllowed: false },
      ],
      rows: [["value"]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-23T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    // Empty displayMode is now rejected as unknown.
    expect(screen.getByText(/unknown disclosure mode/i)).toBeInTheDocument();
    expect(screen.queryByText(/value/)).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

});

describe("QueryWorkbench disclosure error rendering (Phase 38Q repair)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("disclosure_blocked error shows localized title but not raw server message", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(403, "query_result_disclosure_blocked", "SIMULATED_RAW_SERVER_MESSAGE_SHOULD_NOT_APPEAR"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/Query blocked by result disclosure policy/i);
    expect(screen.queryByText(/SIMULATED_RAW_SERVER_MESSAGE_SHOULD_NOT_APPEAR/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/query_result_disclosure_blocked/i)).not.toBeInTheDocument();
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("query_not_allowed on the same HTTP 403 shows a distinct localized refusal without Retry", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(403, "query_not_allowed", "target is not enabled for execution"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/Execution not allowed for this target/i);
    expect(screen.queryByText(/target is not enabled for execution/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/query_not_allowed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Query blocked by result disclosure policy/i)).not.toBeInTheDocument();
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("coded execute errors show localized copy and never the raw backend message", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(502, "query_backend_error", "target database query failed"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/Target database error/i);
    expect(screen.queryByText(/target database query failed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/query_backend_error/i)).not.toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("unknown Controlled Error Code shows generic copy without the raw code or message", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(500, "brand_new_backend_code", "RAW_BACKEND_MESSAGE_MUST_NOT_APPEAR"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/The query could not be completed/i);
    expect(screen.queryByText(/brand_new_backend_code/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/RAW_BACKEND_MESSAGE_MUST_NOT_APPEAR/i)).not.toBeInTheDocument();
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("Retry on a retryable execute error re-issues the execute request", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget
      .mockRejectedValueOnce(new QueryExecuteError(408, "query_timeout", "RAW_TIMEOUT_DETAIL"))
      .mockResolvedValueOnce(buildExecuteResponse());
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/timed out/i);
    expect(screen.queryByText(/RAW_TIMEOUT_DETAIL/i)).not.toBeInTheDocument();

    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

// ─── Phase 38S: Governed result paging UX contract ────────────────────────

describe("Phase 38S: paging controls in result panel", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockExecuteQueryTarget.mockReset();
    mockListQueryExecutions.mockReset();
    mockGetQueryTargets.mockReset();
    mockListSavedStatements.mockReset();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
    mockListSavedStatements.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
  });

  it("renders page-size selector with values [5, 10, 25, 50, 100]", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
       rowCount: 2,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const pageSizeTrigger = screen.getByRole("combobox", { name: /page size/i });
    expect(pageSizeTrigger).toBeInTheDocument();

    await user.click(pageSizeTrigger);
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "5" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "10" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "25" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "50" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "100" })).toBeInTheDocument();
    });
  });

  it("renders Next page button enabled when hasMore=true", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
       rowCount: 2,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const nextButton = screen.getByRole("button", { name: /next page/i });
    expect(nextButton).toBeEnabled();
  });

  it("renders Next page button disabled when hasMore=false", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      rowCount: 2,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const nextButton = screen.getByRole("button", { name: /next page/i });
    expect(nextButton).toBeDisabled();
  });

  it("renders Previous page button disabled on page 1", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
       rowCount: 2,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const prevButton = screen.getByRole("button", { name: /previous page/i });
    expect(prevButton).toBeDisabled();
  });

  it("clicking Next sends the next page with the same statement and max rows", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
       rowCount: 2,
         pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      } as QueryExecuteResponse)
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
       rowCount: 2,
         pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
      } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /next page/i }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[1]!;
    expect(request).toMatchObject({
      statement: "select 1",
      maxRows: 100,
      pagination: { page: 2, pageSize: 10 },
    });
  });

  it("page-size change resets to page 1 and re-executes", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
       rowCount: 2,
         pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      } as QueryExecuteResponse)
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
       rowCount: 2,
         pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const pageSizeTrigger = screen.getByRole("combobox", { name: /page size/i });
    await user.click(pageSizeTrigger);
    await user.click(await screen.findByRole("option", { name: "25" }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[1]!;
    expect(request).toMatchObject({
      maxRows: 100,
      pagination: { page: 1, pageSize: 25 },
    });
    expect(request).not.toHaveProperty("cursor");
  });

  it("paging controls are NOT rendered for metadata responses", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [{ name: "table_name", databaseType: "VARCHAR", nullable: false, displayMode: "raw_copy_allowed", copyAllowed: true }],
      rows: [["orders"]],
      rowCount: 1,
      truncated: false,
      durationMs: 5,
      limitApplied: 100,
      executedAt: "2026-07-29T10:00:00Z",
      cellTruncated: [[false]],
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /next page/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /previous page/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /page size/i })).not.toBeInTheDocument();
  });

  it("loading a saved statement invalidates a pending Run response", async () => {
    const user = userEvent.setup();
    let resolveFirst!: (value: unknown) => void;
    const firstPromise = new Promise((resolve) => { resolveFirst = resolve; });

    mockExecuteQueryTarget.mockReturnValueOnce(firstPromise as ReturnType<typeof executeQueryTarget>);
    mockListSavedStatements.mockResolvedValueOnce({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Fresh statement",
        statement: "select fresh_data",
        database: "",
        schema: "",
        scope: "personal",
        parameters: [],
        createdAt: "2026-07-29T00:00:00Z",
        updatedAt: "2026-07-29T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load fresh statement/i }));

    resolveFirst({
      ...buildExecuteResponse(),
      rows: [[42, "stale-data"]],
      rowCount: 1,
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));
    await waitFor(() => {
      expect(screen.queryByText("stale-data")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select fresh_data");
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
  });

  it("clears parameter values when returning to a worksheet", async () => {
    const user = userEvent.setup();
    mockListSavedStatements.mockResolvedValueOnce({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Parameterized statement",
        statement: "select :status",
        database: "",
        schema: "",
        scope: "personal",
        parameters: [{ name: "status", type: "string" }],
        createdAt: "2026-07-29T00:00:00Z",
        updatedAt: "2026-07-29T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    renderReady();

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load parameterized statement/i }));
    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));

    const parameterInput = screen.getByLabelText("status value");
    await user.type(parameterInput, "secret-value");
    await user.click(screen.getByRole("button", { name: "Add worksheet" }));
    await user.click(screen.getByRole("tab", { name: /Worksheet 1/ }));

    expect(screen.getByLabelText("status value")).toHaveValue("");
  });

  it("localizes loaded parameter value labels", async () => {
    const user = userEvent.setup();
    mockListSavedStatements.mockResolvedValueOnce({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Parameterized statement",
        statement: "select :status",
        database: "",
        schema: "",
        scope: "personal",
        parameters: [{ name: "status", type: "string" }],
        createdAt: "2026-07-29T00:00:00Z",
        updatedAt: "2026-07-29T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    renderReady(buildReadyTarget(), zhMessages, "zh-CN");

    await user.click(screen.getByRole("tab", { name: /已保存脚本/i }));
    await user.click(await screen.findByRole("button", { name: /加载 Parameterized statement/i }));
    await user.click(screen.getByRole("tab", { name: /^工作表$/i }));

    expect(screen.getByLabelText("status 参数值")).toBeInTheDocument();
  });

  it("does NOT mutate SQL or slice rows client-side for paging", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      rowCount: 2,
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[0]!;
    const body = request as { statement: string };
    expect(body.statement).not.toMatch(/\bLIMIT\b/i);
    expect(body.statement).not.toMatch(/\bOFFSET\b/i);
  });
});

describe("Phase 38S: paging reset triggers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("changing statement resets paging to page 1", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const statementInput = screen.getByRole("textbox", { name: "Statement" });
    await user.clear(statementInput);
    await user.type(statementInput, "select * from different_table");
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[1]!;
    expect(request.pagination).toEqual({ page: 1, pageSize: 10 });
    expect(request).not.toHaveProperty("cursor");
  });

  it("changing maxRows resets paging to page 1", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
       pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "50");
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[1]!;
    expect(request.pagination).toEqual({ page: 1, pageSize: 10 });
    expect(request).not.toHaveProperty("cursor");
  });
});

describe("Phase 38S repair: maxRows default and persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("runs with default maxRows 100 so the default page size can page forward", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(100);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[0]!;
    expect(request).toMatchObject({
      maxRows: 100,
      pagination: { page: 1, pageSize: 10 },
    });
  });

  it("persists a changed maxRows to localStorage", async () => {
    const user = userEvent.setup();
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "250");

    expect(window.localStorage.getItem("controlhub.query.max-rows")).toBe("250");
  });

  it("restores the persisted maxRows on mount and sends it with Run", async () => {
    window.localStorage.setItem("controlhub.query.max-rows", "250");
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await waitFor(() => {
      expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(250);
    });

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });

    const [, request] = mockExecuteQueryTarget.mock.calls[0]!;
    expect(request).toMatchObject({ maxRows: 250 });
  });
});

describe("Phase 38S repair: worksheet-scoped pageSize and in-flight invalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("worksheet A keeps pageSize 10 after worksheet B switches to 50", async () => {
    // Regression: pageSize must be per-worksheet state, not shell-global.
    // A executed at pageSize 10; B changes to 50; back on A, Next page must
    // send page 2 with pageSize 10 — B's choice must not leak into A.
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);

    renderReady();

    // Worksheet A: run at default pageSize 10.
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    // Worksheet B: run, then change page size to 50.
    await user.click(screen.getByRole("button", { name: /add worksheet/i }));
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 50, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    await user.click(screen.getByRole("combobox", { name: /page size/i }));
    await user.click(await screen.findByRole("option", { name: "50" }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(3);
    });
    const [, bRequest] = mockExecuteQueryTarget.mock.calls[2]!;
    expect(bRequest.pagination).toEqual({ page: 1, pageSize: 50 });

    // Back to worksheet A: Next page must still use A's pageSize 10.
    await user.click(screen.getByRole("tab", { name: "Worksheet 1" }));
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
    } as QueryExecuteResponse);
    await user.click(screen.getByRole("button", { name: /next page/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(4);
    });

    const [, aNextRequest] = mockExecuteQueryTarget.mock.calls[3]!;
    expect(aNextRequest.pagination).toEqual({ page: 2, pageSize: 10 });
  });

  it("changing maxRows invalidates a pending Run response", async () => {
    // Contract: editing maxRows mid-flight swaps the worksheet requestId so
    // the stale response is dropped instead of rendering under new settings.
    const user = userEvent.setup();
    let resolveFirst!: (value: unknown) => void;
    const firstPromise = new Promise((resolve) => { resolveFirst = resolve; });
    mockExecuteQueryTarget.mockReturnValueOnce(firstPromise as ReturnType<typeof executeQueryTarget>);

    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "50");

    resolveFirst({
      ...buildExecuteResponse(),
      rows: [[42, "stale-data"]],
      rowCount: 1,
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
    });
    expect(screen.queryByText("stale-data")).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });
});

describe("Phase 38U: explicit max-rows validation blocks execution for invalid drafts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
  });

  it("clearing the input shows an error, disables Run, and fires zero execute calls", async () => {
    const user = userEvent.setup();
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);

    expect(maxRowsInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("entering 501 shows an error, disables Run, and fires zero execute calls", async () => {
    const user = userEvent.setup();
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: "501" } });

    await waitFor(() => {
      expect(maxRowsInput).toHaveAttribute("aria-invalid", "true");
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("invalid maxRows blocks every result paging execution path", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: true },
    } as QueryExecuteResponse);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: "501" } });

    expect(maxRowsInput).toHaveValue(501);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /previous page/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /next page/i })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: /page size/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /previous page/i }));
    await user.click(screen.getByRole("button", { name: /next page/i }));
    await user.click(screen.getByRole("combobox", { name: /page size/i }));
    await user.keyboard("{Control>}{Enter}{/Control}");

    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("controlhub.query.max-rows")).toBeNull();
    expect(screen.getByText(/Page 2/)).toBeInTheDocument();
  });

  it("same-value correction from 501 to 100 resets paging and rejects stale responses", async () => {
    const user = userEvent.setup();
    let resolveNext!: (value: QueryExecuteResponse) => void;
    const pendingNext = new Promise<QueryExecuteResponse>((resolve) => {
      resolveNext = resolve;
    });
    mockExecuteQueryTarget
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
        pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      } as QueryExecuteResponse)
      .mockReturnValueOnce(pendingNext);
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("grid")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /next page/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(2);
    });

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: "501" } });
    fireEvent.change(maxRowsInput, { target: { value: "100" } });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(maxRowsInput).toHaveValue(100);
    expect(window.localStorage.getItem("controlhub.query.max-rows")).toBe("100");
    expect(screen.queryByTestId("result-paging")).not.toBeInTheDocument();

    resolveNext({
      ...buildExecuteResponse({ rows: [[2, "stale-page-2"]], rowCount: 1 }),
      pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
    } as QueryExecuteResponse);
    await waitFor(() => {
      expect(screen.queryByText("stale-page-2")).not.toBeInTheDocument();
    });

    mockExecuteQueryTarget.mockResolvedValueOnce({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    } as QueryExecuteResponse);
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(3);
    });
    const [, request] = mockExecuteQueryTarget.mock.calls[2]!;
    expect(request).toMatchObject({
      maxRows: 100,
      pagination: { page: 1, pageSize: 10 },
    });
  });

  it.each(["0", "-1", "2.5", "abc"])("invalid draft %s shows an error and disables Run", (raw) => {
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: raw } });

    expect(maxRowsInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    if (raw === "2.5") {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /^Enter a whole number from 1 to 500$/,
      );
    }
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
  });

  it("valid boundary values 1 and 500 are executable", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });

    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "1");
    expect(maxRowsInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();

    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "500");
    expect(maxRowsInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
  });

  it("correcting from invalid to valid persists, clears error, and resets to page 1", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue({
      ...buildExecuteResponse(),
      pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: false },
    } as QueryExecuteResponse);
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "501");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();

    await user.clear(maxRowsInput);
    await user.type(maxRowsInput, "250");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(maxRowsInput).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
    const [, request] = mockExecuteQueryTarget.mock.calls[0]!;
    expect(request.maxRows).toBe(250);
    expect(request.pagination).toEqual({ page: 1, pageSize: 10 });
  });

  it("keyboard Run shortcut is blocked while the draft is invalid", async () => {
    const user = userEvent.setup();
    renderReady();

    const editor = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(screen.getByRole("spinbutton", { name: /max rows/i }));
    await user.type(editor, "SELECT 1");

    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("resynchronizes an invalid draft when switching worksheets", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValue(buildExecuteResponse());
    renderReady();

    const maxRowsInput = screen.getByRole("spinbutton", { name: /max rows/i });
    fireEvent.change(maxRowsInput, { target: { value: "501" } });
    expect(maxRowsInput).toHaveValue(501);
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));
    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(100);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Worksheet 1" }));
    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(100);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
  });

  it("initial and newly-created worksheets share the single exported default", async () => {
    const user = userEvent.setup();
    renderReady();

    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(
      DEFAULT_QUERY_MAX_ROWS,
    );

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));

    expect(screen.getByRole("spinbutton", { name: /max rows/i })).toHaveValue(
      DEFAULT_QUERY_MAX_ROWS,
    );
  });
});

// ─── Phase P1: Loaded template parameter form ─────────────────────────────

describe("Phase P1: loaded template parameter form rendering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
    mockListSavedStatements.mockResolvedValue({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Param template",
        statement: "SELECT * FROM orders WHERE status = :status AND id > :min_id",
        database: "",
        schema: "",
        scope: "personal" as const,
        parameters: [
          { name: "status", type: "string" as const },
          { name: "min_id", type: "integer" as const },
        ],
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
  });

  it("renders typed parameter form after loading a statement with declarations", async () => {
    const user = userEvent.setup();
    renderReady();

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load param template/i }));

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));

    expect(screen.getByText("Parameters")).toBeInTheDocument();
    const statusInput = screen.getByLabelText("status value");
    expect(statusInput).toBeInTheDocument();
    expect(statusInput.tagName).toBe("INPUT");

    const minIdInput = screen.getByLabelText("min_id value");
    expect(minIdInput).toBeInTheDocument();
    expect(minIdInput).toHaveAttribute("type", "number");
  });

  it("does not render parameter form when loaded statement has no declarations", async () => {
    mockListSavedStatements.mockResolvedValueOnce({
      items: [{
        id: 99,
        targetResourceId: 30,
        name: "Static query",
        statement: "SELECT 1",
        database: "",
        schema: "",
        scope: "personal" as const,
        parameters: [],
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    const user = userEvent.setup();
    renderReady();

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load static query/i }));

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));

    expect(screen.queryByText("Parameters")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("SELECT 1");
  });

  it("loading a statement with parameters clears stale result and error", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({ rows: [[42, "stale-data"]], rowCount: 1 }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByText("stale-data")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load param template/i }));

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));
    expect(screen.queryByText("stale-data")).not.toBeInTheDocument();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
    // Template mode with empty values: Run stays disabled until values are entered.
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
  });

  it("loading a saved statement does not fire execute, explain, or schema requests", async () => {
    const user = userEvent.setup();
    renderReady();

    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load param template/i }));

    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));

    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(
      "SELECT * FROM orders WHERE status = :status AND id > :min_id",
    );
  });
});

describe("Phase 38W-3: template execution through the governed route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockExecuteSavedStatementTemplate.mockReset();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget()],
      pageInfo: pageInfoFor([buildReadyTarget()]),
    });
    mockListSavedStatements.mockResolvedValue({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Param template",
        statement: "SELECT * FROM orders WHERE status = :status AND id > :min_id",
        database: "",
        schema: "",
        scope: "personal" as const,
        parameters: [
          { name: "status", type: "string" as const },
          { name: "min_id", type: "integer" as const },
        ],
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
  });

  async function loadTemplate(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("tab", { name: /saved sheets/i }));
    await user.click(await screen.findByRole("button", { name: /load param template/i }));
    await user.click(screen.getByRole("tab", { name: /^Worksheet$/ }));
  }

  async function fillTemplateValues(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText("status value"), "paid");
    await user.type(screen.getByLabelText("min_id value"), "5");
  }

  it("runs a loaded template through the saved-statement execute route with typed values", async () => {
    mockExecuteSavedStatementTemplate.mockResolvedValueOnce(buildExecuteResponse());
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    await fillTemplateValues(user);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(1);
    });
    expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledWith(
      30,
      42,
      expect.objectContaining({
        values: { status: "paid", min_id: 5 },
        pagination: { page: 1, pageSize: 10 },
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("copies a redacted query_error pack on failed parameterized template execution without leaking parameter values", async () => {
    mockExecuteSavedStatementTemplate.mockRejectedValueOnce(
      new QueryExecuteError(504, "query_timeout", "RAW_TEMPLATE_BACKEND_SECRET"),
    );
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await user.type(screen.getByLabelText("status value"), "chmp_secret_param_ssn_999");
    await user.type(screen.getByLabelText("min_id value"), "5");

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    const copyBtn = await screen.findByTestId("query-error-copy-agent-context");
    mockCopyToClipboard.mockClear();
    await user.click(copyBtn);

    const copied = mockCopyToClipboard.mock.calls[0]?.[0] ?? "";
    expect(copied).not.toContain("chmp_secret_param_ssn_999");
    expect(copied).not.toContain("RAW_TEMPLATE_BACKEND_SECRET");
    expect(copied).not.toContain("Local MySQL Dev");
    expect(copied).not.toContain('"targetName"');
    const envelope = JSON.parse(copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(envelope.kind).toBe("query_error");
    expect(envelope.path).toBe("/query");
    expect(envelope.subject).toMatchObject({
      targetId: 30,
      engine: "mysql",
      errorCode: "query_timeout",
      templateMode: true,
    });
  });

  it("stays disabled until every required value is entered", async () => {
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);

    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
    await user.type(screen.getByLabelText("status value"), "paid");
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
    await user.type(screen.getByLabelText("min_id value"), "5");
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
  });

  it.each(["missing", "detached", "stale"] as const)("refuses a draft download when the editor is %s", async (state) => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL });
    draftEditorOverride.current = state === "missing" ? null : { detached: state === "detached", stale: state === "stale" };
    try {
      renderReady();
      await user.click(screen.getByRole("button", { name: "Download SQL draft" }));
      expect(screen.getByText("The SQL draft could not be downloaded. Check the active worksheet and try again.")).toBeVisible();
      expect(createObjectURL).not.toHaveBeenCalled();
      expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
    } finally {
      draftEditorOverride.current = null;
      vi.unstubAllGlobals();
    }
  });

  it("hides Explain and SQL download in template mode so placeholder SQL stays in the editor", async () => {
    const user = userEvent.setup();
    renderReady(buildReadyTarget({
      availableActions: { run: true, explain: true, export: false, saveSheet: false, requestAccess: false },
    }));
    await loadTemplate(user);

    expect(screen.queryByRole("button", { name: /explain/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download SQL draft" })).not.toBeInTheDocument();

    // Exiting template mode (by editing SQL) restores the ordinary controls.
    const editor = screen.getByRole("textbox", { name: /statement/i });
    await user.type(editor, " WHERE 1 = 1");
    expect(screen.getByRole("button", { name: /explain/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Download SQL draft" })).toBeEnabled();
  });

  it("editing the SQL exits template mode and restores the ordinary run route", async () => {
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();

    const editor = screen.getByRole("textbox", { name: /statement/i });
    await user.type(editor, " WHERE 1 = 1");
    expect(screen.queryByText("Template mode")).not.toBeInTheDocument();

    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
    expect(mockExecuteSavedStatementTemplate).not.toHaveBeenCalled();
  });

  it("pages a template through the saved-statement execute route", async () => {
    mockExecuteSavedStatementTemplate
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
        pagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
      })
      .mockResolvedValueOnce({
        ...buildExecuteResponse(),
        pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
      });
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /next page/i })).toBeEnabled();
    });

    await user.click(screen.getByRole("button", { name: /next page/i }));
    await waitFor(() => {
      expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(2);
    });
    expect(mockExecuteSavedStatementTemplate).toHaveBeenLastCalledWith(
      30,
      42,
      expect.objectContaining({
        values: { status: "paid", min_id: 5 },
        pagination: { page: 2, pageSize: 10 },
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("shows localized accessible field errors and retains entered values", async () => {
    mockExecuteSavedStatementTemplate.mockRejectedValueOnce(
      new QueryExecuteError(400, "validation_failed", "template parameter validation failed", {
        status: "invalid",
      }),
    );
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    const statusInput = screen.getByLabelText("status value");
    await waitFor(() => {
      expect(screen.getByText("Value does not match the expected type")).toBeInTheDocument();
    });
    expect(statusInput).toHaveAttribute("aria-invalid", "true");
    expect(statusInput).toHaveAttribute("aria-describedby");
    // Entered values are retained after the controlled execution error.
    expect(statusInput).toHaveValue("paid");
    expect(screen.getByLabelText("min_id value")).toHaveValue(5);

    // Editing the value clears the field error and the generic error panel.
    await user.clear(statusInput);
    await user.type(statusInput, "pending");
    expect(screen.queryByText("Value does not match the expected type")).not.toBeInTheDocument();
    expect(statusInput).not.toHaveAttribute("aria-invalid");
  });

  it("drops stale template responses after a value change", async () => {
    let resolveFirst!: (value: QueryExecuteResponse) => void;
    mockExecuteSavedStatementTemplate.mockReturnValueOnce(
      new Promise<QueryExecuteResponse>((resolve) => { resolveFirst = resolve; }),
    );
    mockExecuteSavedStatementTemplate.mockResolvedValueOnce(
      buildExecuteResponse({ rows: [[7, "latest"]], rowCount: 1 }),
    );
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(1);
    });

    // Changing a value invalidates the in-flight template run.
    await user.clear(screen.getByLabelText("min_id value"));
    await user.type(screen.getByLabelText("min_id value"), "9");
    resolveFirst(buildExecuteResponse({ rows: [[1, "stale"]], rowCount: 1 }));

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByText("latest")).toBeInTheDocument();
    });
    expect(screen.queryByText("stale")).not.toBeInTheDocument();
  });

  it("editing SQL exits template mode, clears values, invalidates stale response, and restores ordinary Run", async () => {
    // WHY: template mode must not linger after a real SQL edit; values and
    // in-flight template results are worksheet-memory only and must die with
    // the session so ordinary POST /execute cannot run placeholder SQL.
    let resolveFirst!: (value: QueryExecuteResponse) => void;
    mockExecuteSavedStatementTemplate.mockReturnValueOnce(
      new Promise<QueryExecuteResponse>((resolve) => { resolveFirst = resolve; }),
    );
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(
      screen.getByText(/Run executes the saved template\. Editing the SQL exits template mode\./i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /close template session/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(1);
    });

    // Editor is disabled while executing; drive the same onChange path the
    // SQL editor uses so requestId rotation still drops the in-flight result.
    const editor = screen.getByRole("textbox", { name: /statement/i });
    fireEvent.change(editor, {
      target: { value: `${(editor as HTMLTextAreaElement).value} WHERE 1 = 1` },
    });

    expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("min_id value")).not.toBeInTheDocument();

    resolveFirst(buildExecuteResponse({ rows: [[1, "stale-after-sql-edit"]], rowCount: 1 }));
    await waitFor(() => {
      expect(screen.queryByText("stale-after-sql-edit")).not.toBeInTheDocument();
    });

    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
    expect(mockExecuteSavedStatementTemplate).toHaveBeenCalledTimes(1);
  });

  it("clears template values on worksheet switch; returning keeps the session with empty values", async () => {
    // WHY: departing worksheet values must die on switch so a shared device
    // cannot recover prior template input by flipping tabs. The loaded
    // template session may remain, but entered values must stay empty.
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByLabelText("status value")).toHaveValue("paid");
    expect(screen.getByLabelText("min_id value")).toHaveValue(5);

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));
    expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Worksheet 1/ }));
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(screen.getByLabelText("status value")).toHaveValue("");
    expect(screen.getByLabelText("min_id value")).toHaveValue(null);
  });

  it("closing a non-last worksheet destroys its template session", async () => {
    // WHY: "template close" means closing the worksheet — the close path must
    // destroy session state so the loaded template cannot reappear.
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Worksheet 2/ })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("tab", { name: /Worksheet 1/ }));
    await user.click(screen.getByRole("button", { name: /Close Worksheet 1/i }));
    const confirm = await screen.findByRole("alertdialog");
    await user.click(within(confirm).getByRole("button", { name: /^Close worksheet$/i }));

    await waitFor(() => {
      expect(screen.queryByRole("tab", { name: /Worksheet 1/ })).not.toBeInTheDocument();
    });
    expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("min_id value")).not.toBeInTheDocument();
  });

  it("renders template-mode field errors in zh-CN", async () => {
    // The backend re-reads the latest template; a declaration added after the
    // form rendered surfaces a per-field "missing" error.
    mockExecuteSavedStatementTemplate.mockRejectedValueOnce(
      new QueryExecuteError(400, "validation_failed", "template parameter validation failed", {
        status: "missing",
      }),
    );
    const user = userEvent.setup();
    renderReady(buildReadyTarget(), zhMessages, "zh-CN");
    await user.click(screen.getByRole("tab", { name: /已保存脚本/i }));
    await user.click(await screen.findByRole("button", { name: /加载 param template/i }));
    await user.click(screen.getByRole("tab", { name: /^工作表$/i }));
    await user.type(screen.getByLabelText("status 参数值"), "paid");
    await user.type(screen.getByLabelText("min_id 参数值"), "5");
    await user.click(screen.getByRole("button", { name: /^执行$/i }));

    await waitFor(() => {
      expect(screen.getByText("此字段为必填项")).toBeInTheDocument();
    });
  });

  it("formatting that changes SQL exits template mode and clears values", async () => {
    // WHY: a successful format rewrite is a real SQL edit and must exit
    // template mode the same way a manual edit does.
    const formatSpy = vi.spyOn(querySqlFormat, "formatQueryStatement").mockReturnValue({
      ok: true,
      formatted: "SELECT 1 AS formatted",
    });
    const user = userEvent.setup();
    renderReady();
    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(screen.getByLabelText("status value")).toHaveValue("paid");

    await user.click(screen.getByRole("button", { name: /format/i }));

    await waitFor(() => {
      expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    });
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("SELECT 1 AS formatted");
    formatSpy.mockRestore();
  });

  it("target switch creates a clean non-template worksheet and cannot restore old values", async () => {
    // WHY: target switch must activate a fresh worksheet; prior template values
    // live only in the departing worksheet memory and must not resurface.
    const secondTarget = buildReadyTarget({
      resourceId: 31,
      displayName: "Remote MySQL",
      connectionContext: {
        engine: "mysql",
        host: "10.0.0.1",
        port: 3306,
        environment: "Production",
        owner: "Platform",
        clusterName: "",
      },
    });
    mockGetQueryTargets.mockResolvedValue({
      items: [buildReadyTarget(), secondTarget],
      pageInfo: pageInfoFor([buildReadyTarget(), secondTarget]),
    });
    mockListSavedStatements.mockResolvedValue({
      items: [],
      pageInfo: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget(), secondTarget]}
          pageInfo={pageInfoFor([buildReadyTarget(), secondTarget])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    // Restore the template list for the original target load path.
    mockListSavedStatements.mockResolvedValue({
      items: [{
        id: 42,
        targetResourceId: 30,
        name: "Param template",
        statement: "SELECT * FROM orders WHERE status = :status AND id > :min_id",
        database: "",
        schema: "",
        scope: "personal" as const,
        parameters: [
          { name: "status", type: "string" as const },
          { name: "min_id", type: "integer" as const },
        ],
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
      }],
      pageInfo: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      canManageSharedTemplates: false,
    });

    await loadTemplate(user);
    await fillTemplateValues(user);
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(screen.getByLabelText("status value")).toHaveValue("paid");

    await user.click(screen.getByRole("button", { name: /^open connections$/i }));
    const dialog = screen.getByRole("dialog", { name: /connections/i });
    await user.click(within(dialog).getByRole("button", { name: "Remote MySQL" }));

    await waitFor(() => {
      expect(screen.queryByText("Template mode")).not.toBeInTheDocument();
    });
    expect(screen.queryByLabelText("status value")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("min_id value")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();

    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    });
    expect(mockExecuteSavedStatementTemplate).not.toHaveBeenCalled();

    // Target switch creates Worksheet 2; return to the departing Worksheet 1
    // sheet tab (not the section "Worksheet" content tab).
    await user.click(screen.getByRole("tab", { name: /Worksheet 1/ }));
    expect(screen.getByText("Template mode")).toBeInTheDocument();
    expect(screen.getByLabelText("status value")).toHaveValue("");
    expect(screen.getByLabelText("min_id value")).toHaveValue(null);
  });

  describe("Phase 38X-4: Schema Metadata Identity isolation", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      mockListQueryExecutions.mockResolvedValue(emptyHistory());
      mockGetQueryTargets.mockResolvedValue({
        items: [buildReadyTarget()],
        pageInfo: pageInfoFor([buildReadyTarget()]),
      });
    });

    const dbList = (defaultDatabase: string | null, names: string[]) => ({
      targetResourceId: 30,
      defaultDatabase,
      items: names.map((name) => ({ name, isDefault: name === defaultDatabase })),
      pageInfo: { page: 1, pageSize: 100, totalItems: names.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    const objects = (database: string) => ({
      targetResourceId: 30,
      database,
      items: [{ database, name: "orders", kind: "table" as const }],
      pageInfo: { page: 1, pageSize: 500, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });

    it("issues exactly one database-list request to supply default and completion", async () => {
      mockGetSchemaDatabases.mockResolvedValue(dbList("appdb", ["appdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      renderReady();
      // The applied default drives an object fetch for that database.
      await waitFor(() => {
        expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "appdb" }));
      });
      // Default selection and database completions come from a single request.
      expect(mockGetSchemaDatabases).toHaveBeenCalledTimes(1);
    });

    it("does not auto-select a database on null default and object completion waits", async () => {
      mockGetSchemaDatabases.mockResolvedValue(dbList(null, ["appdb", "otherdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      renderReady();
      await waitFor(() => {
        expect(mockGetSchemaDatabases).toHaveBeenCalledTimes(1);
      });
      // Without an explicit selection the object load waits for a database.
      expect(mockGetSchemaObjects).not.toHaveBeenCalled();
    });

    it("shows a non-blocking retryable warning and keeps Run available on metadata failure", async () => {
      const user = userEvent.setup();
      mockGetSchemaDatabases.mockRejectedValueOnce(new Error("boom"));
      renderReady();
      await waitFor(() => {
        expect(screen.getByTestId("metadata-warning")).toBeInTheDocument();
      });
      expect(screen.getByRole("alert")).toHaveTextContent("Schema metadata is unavailable");
      // Editor and Run stay usable with keyword-only completion.
      expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
      mockGetSchemaDatabases.mockResolvedValue(dbList("appdb", ["appdb"]));
      await user.click(screen.getByRole("button", { name: /retry metadata/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("metadata-warning")).not.toBeInTheDocument();
      });
    });

    it("Retry reloads databases and objects together for the current identity", async () => {
      const user = userEvent.setup();
      mockGetSchemaDatabases.mockResolvedValue(dbList("appdb", ["appdb"]));
      mockGetSchemaObjects.mockRejectedValueOnce(new Error("boom"));
      renderReady();
      await waitFor(() => {
        expect(screen.getByTestId("metadata-warning")).toBeInTheDocument();
      });
      const dbCalls = mockGetSchemaDatabases.mock.calls.length;
      const objectCalls = mockGetSchemaObjects.mock.calls.length;
      await user.click(screen.getByRole("button", { name: /retry metadata/i }));
      await waitFor(() => {
        expect(screen.queryByTestId("metadata-warning")).not.toBeInTheDocument();
      });
      expect(mockGetSchemaDatabases.mock.calls.length).toBeGreaterThan(dbCalls);
      expect(mockGetSchemaObjects.mock.calls.length).toBeGreaterThan(objectCalls);
    });

    it("rejects a stale database-list response after a target change", async () => {
      const secondTarget = buildReadyTarget({
        resourceId: 31,
        displayName: "Remote MySQL",
        connectionContext: { engine: "mysql", host: "10.0.0.1", port: 3306, environment: "Production", owner: "Platform", clusterName: "" },
      });
      mockGetQueryTargets.mockResolvedValue({
        items: [buildReadyTarget(), secondTarget],
        pageInfo: pageInfoFor([buildReadyTarget(), secondTarget]),
      });
      let resolveStale!: (value: unknown) => void;
      mockGetSchemaDatabases
        .mockReturnValueOnce(
          new Promise<unknown>((resolve) => { resolveStale = resolve; }) as ReturnType<typeof getSchemaDatabases>,
        )
        .mockResolvedValue(dbList(null, ["remotedb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      const user = userEvent.setup();
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <QueryWorkbench
            targets={[buildReadyTarget(), secondTarget]}
            pageInfo={pageInfoFor([buildReadyTarget(), secondTarget])}
            initialFilters={EMPTY_FILTERS}
          />
        </NextIntlClientProvider>,
      );
      // Switch target so the first target's in-flight db-list is stale.
      await user.click(screen.getByRole("button", { name: /^open connections$/i }));
      const dialog = screen.getByRole("dialog", { name: /connections/i });
      await user.click(within(dialog).getByRole("button", { name: "Remote MySQL" }));
      await waitFor(() => {
        expect(mockGetSchemaDatabases).toHaveBeenCalledTimes(2);
      });
      mockGetSchemaObjects.mockClear();
      resolveStale(dbList("staleDb", ["staleDb"]));
      // Flush the resolution deterministically (no wall-clock sleep) so the
      // stale callback runs and is rejected before we assert.
      await act(async () => {
        await Promise.resolve();
      });
      // The stale response must not trigger any object fetch for a prior identity.
      expect(mockGetSchemaObjects).not.toHaveBeenCalled();
    });

    it("shares metadata across same-identity worksheets without duplicate requests", async () => {
      const user = userEvent.setup();
      mockGetSchemaDatabases.mockResolvedValue(dbList("appdb", ["appdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      renderReady();
      await waitFor(() => {
        expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "appdb" }));
      });
      const dbCalls = mockGetSchemaDatabases.mock.calls.length;
      const objectCalls = mockGetSchemaObjects.mock.calls.length;
      await user.click(screen.getByRole("button", { name: /add worksheet/i }));
      await waitFor(() => {
        expect(screen.getByRole("tab", { name: /Worksheet 2/ })).toHaveAttribute("aria-selected", "true");
      });
      // The sibling worksheet reuses the loaded metadata: no duplicate request.
      expect(mockGetSchemaDatabases.mock.calls.length).toBe(dbCalls);
      expect(mockGetSchemaObjects.mock.calls.length).toBe(objectCalls);
    });

    it("truncates a long MySQL database label onto one line with the full name in the tooltip", async () => {
      const database = "order_archive_2026_" + "x".repeat(40);
      mockGetSchemaDatabases.mockResolvedValue(dbList(database, [database]));
      mockGetSchemaObjects.mockResolvedValue(objects(database));
      renderReady();
      const label = await within(await screen.findByTestId("mysql-context-bar")).findByTitle(
        enMessages.queryWorkbench.schema.mysqlDatabase.replace("{database}", database),
      );
      expect(label).toHaveClass("min-w-0", "max-w-full", "truncate");
      expect(label).not.toHaveClass("break-all");
    });

    it("database switch reuses the database list and reloads objects for the new database", async () => {
      const user = userEvent.setup();
      mockGetSchemaDatabases.mockResolvedValue(dbList(null, ["appdb", "otherdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("appdb"));
      renderReady();
      await waitFor(() => {
        expect(mockGetSchemaDatabases).toHaveBeenCalledTimes(1);
      });
      // Select a different database via the quick navigator (its own fetch is
      // separate and lazy).
      fireEvent.keyDown(window, { key: "p", metaKey: true });
      const dialog = await screen.findByRole("dialog", { name: /quick navigator/i });
      await user.click(await within(dialog).findByRole("button", { name: "otherdb" }));
      // Isolate: after the switch the shell reuses the loaded database list and
      // reloads only this identity's objects.
      mockGetSchemaDatabases.mockClear();
      await waitFor(() => {
        expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "otherdb" }));
      });
      expect(mockGetSchemaDatabases).not.toHaveBeenCalled();
    });

    it("reuses a target-scoped database list when a database is selected mid-flight", async () => {
      const user = userEvent.setup();
      // The shell's database-list request stays pending (deferred) while the
      // user selects a database. The database list is target-scoped, so the
      // claim must survive the database-only re-run without being re-issued.
      let resolveDbList!: (value: unknown) => void;
      mockGetSchemaDatabases
        .mockReturnValueOnce(
          new Promise<unknown>((resolve) => { resolveDbList = resolve; }) as ReturnType<typeof getSchemaDatabases>,
        )
        .mockResolvedValue(dbList(null, ["otherdb", "appdb"]));
      mockGetSchemaObjects.mockResolvedValue(objects("otherdb"));
      renderReady();

      // The shell (pageSize=100) issued its one database-list request.
      const shellDbListCalls = () =>
        mockGetSchemaDatabases.mock.calls.filter(([, params]) => params?.pageSize === 100).length;
      expect(shellDbListCalls()).toBe(1);

      // Select a database through the quick navigator while that request is
      // still in flight (the navigator's own fetch uses pageSize=50).
      fireEvent.keyDown(window, { key: "p", metaKey: true });
      const dialog = await screen.findByRole("dialog", { name: /quick navigator/i });
      await user.click(await within(dialog).findByRole("button", { name: "otherdb" }));
      await waitFor(() => {
        expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "otherdb" }));
      });
      // The identity switch loaded the selected database's objects without a
      // second database-list request for the same target.
      expect(shellDbListCalls()).toBe(1);

      // The in-flight database-list response still lands for the target (it is
      // target-scoped) instead of being dropped by the database-only re-run,
      // and it must not trigger a duplicate request once settled.
      resolveDbList(dbList(null, ["otherdb", "appdb"]));
      await act(async () => {
        await Promise.resolve();
      });
      expect(shellDbListCalls()).toBe(1);
    });
  });
});

describe("QueryEditorShell PostgreSQL composite context", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryWorkspace.mockResolvedValue({
      worksheets: [],
      version: 0,
      updatedAt: "2026-08-30T00:00:00Z",
    });
    mockPutQueryWorkspace.mockResolvedValue({
      worksheets: [],
      version: 1,
      updatedAt: "2026-08-30T00:00:00Z",
    });
    mockGetQueryTargets.mockResolvedValue({ items: [], pageInfo: pageInfoFor([]) });
    mockGetSchemaSchemas.mockResolvedValue({
      targetResourceId: 40,
      database: "orders",
      items: [{ name: "sales" }, { name: "ops" }],
      pageInfo: pageInfoFor([]),
    });
  });

  function buildPgTarget(overrides: DeepPartial<QueryTarget> = {}): QueryTarget {
    return {
      ...buildReadyTarget({
        resourceId: 40,
        displayName: "PG Orders",
        resourceName: "pg-orders",
        connectionContext: {
          engine: "postgresql",
          host: "127.0.0.1",
          port: 5432,
          environment: "Development",
          owner: "Platform",
          clusterName: "",
        },
        ...overrides,
      }),
      connections: [
        { database: "orders", defaultSchema: "sales", enabled: true, environmentPolicy: "all_environments" },
        { database: "billing", defaultSchema: "public", enabled: true, environmentPolicy: "all_environments" },
        { database: "archive", defaultSchema: "public", enabled: false, environmentPolicy: "all_environments" },
      ],
    };
  }

  function pgExecuteResponse(): QueryExecuteResponse {
    return buildExecuteResponse({
      targetResourceId: 40,
      engine: "postgresql",
      context: { database: "orders", schema: "sales" },
    });
  }

  it("gates Run until a connection is selected, then posts database/schema/key", async () => {
    mockExecuteQueryTarget.mockResolvedValueOnce(pgExecuteResponse());
    const user = userEvent.setup();
    renderReady(buildPgTarget());

    const connectionSelect = await screen.findByTestId("pg-connection-select");
    expect(screen.getByTestId("pg-context-bar")).toHaveClass("min-w-0", "max-w-full");
    expect(connectionSelect).toHaveClass("min-w-0", "max-w-full", "truncate");
    expect(connectionSelect.closest("label")).toHaveClass("min-w-0", "max-w-full");
    const runButton = screen.getByRole("button", { name: /^run$/i });
    expect(runButton).toBeDisabled();

    await user.selectOptions(connectionSelect, "orders");
    await waitFor(() => expect(mockGetSchemaSchemas).toHaveBeenCalledWith(40, expect.objectContaining({ database: "orders" })));

    const schemaSelect = await screen.findByTestId("pg-schema-select");
    expect(schemaSelect).toHaveClass("min-w-0", "max-w-full", "truncate");
    expect(schemaSelect.closest("label")).toHaveClass("min-w-0", "max-w-full");
    await user.selectOptions(schemaSelect, "sales");
    await waitFor(() => expect(runButton).toBeEnabled());

    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select 1");
    await user.click(runButton);

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledWith(40, expect.objectContaining({
        statement: "select 1",
        database: "orders",
        schema: "sales",
        clientExecutionId: expect.any(String),
      }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    });
  });

  it("does not carry a history keyword to a different PostgreSQL connection", async () => {
    const user = userEvent.setup();
    renderReady(buildPgTarget());
    await user.selectOptions(await screen.findByTestId("pg-connection-select"), "orders");
    await user.click(screen.getByRole("tab", { name: "Query history" }));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Search loaded history" }), { target: { value: "orders" } });
    expect(screen.getByText("No matching loaded history records.")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Worksheet" }));
    await user.selectOptions(await screen.findByTestId("pg-connection-select"), "billing");
    await user.click(screen.getByRole("tab", { name: "Query history" }));
    expect(await screen.findByRole("searchbox", { name: "Search loaded history" })).toHaveValue("");
    expect(mockListQueryExecutions.mock.calls.map(([, filters]) => filters?.database)).toEqual(["orders", "billing"]);
  });

  it("marks disabled connections unselectable in the picker", async () => {
    renderReady(buildPgTarget());
    const connectionSelect = await screen.findByTestId("pg-connection-select");
    const archiveOption = within(connectionSelect).getByRole("option", { name: /archive/ });
    expect(archiveOption).toBeDisabled();
  });

  it("uses the connection default schema as the effective context when none is pinned", async () => {
    mockExecuteQueryTarget.mockResolvedValueOnce(pgExecuteResponse());
    const user = userEvent.setup();
    renderReady(buildPgTarget());

    await user.selectOptions(await screen.findByTestId("pg-connection-select"), "orders");
    await waitFor(() => expect(mockGetSchemaSchemas).toHaveBeenCalled());

    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select 1");
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledWith(40, expect.objectContaining({
        database: "orders",
      }), expect.anything());
    });
    const request = mockExecuteQueryTarget.mock.calls[0]![1] as Record<string, unknown>;
    expect(request).not.toHaveProperty("schema");
    expect(request).toHaveProperty("database", "orders");
  });

  it("drops a restored connection that no longer exists in the live enumeration", async () => {
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 3,
      updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [{
        id: "pg-draft",
        name: "PG draft",
        targetResourceId: 40,
        statement: "select * from gone_table",
        activeDatabase: "deleted_db",
        activeSchema: "sales",
      }],
    });
    renderReady(buildPgTarget());

    expect(await screen.findByRole("tab", { name: "PG draft" })).toBeInTheDocument();
    await waitFor(() => {
      const connectionSelect = screen.getByTestId("pg-connection-select") as HTMLSelectElement;
      expect(connectionSelect.value).toBe("");
    });
    expect(screen.getByRole("button", { name: /^run$/i })).toBeDisabled();
  });
});

describe("worksheet tab structure (UX-03)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    mockGetQueryWorkspace.mockResolvedValue({
      worksheets: [],
      version: 0,
      updatedAt: "2026-08-30T00:00:00Z",
    });
    mockPutQueryWorkspace.mockResolvedValue({
      worksheets: [],
      version: 1,
      updatedAt: "2026-08-30T00:00:00Z",
    });
    mockGetQueryTargets.mockResolvedValue({
      items: [],
      pageInfo: pageInfoFor([]),
    });
  });

  it("keeps the tablist to tabs only, links tabs to a real panel, and keeps Add outside", async () => {
    renderReady();
    const tablist = await screen.findByRole("tablist", { name: "Worksheet" });

    for (const child of Array.from(tablist.children)) {
      expect(child.getAttribute("role")).toBe("tab");
    }
    expect(within(tablist).queryByRole("button", { name: /.*/ })).toBeNull();
    expect(within(tablist).queryByRole("textbox")).toBeNull();
    const tab = within(tablist).getByRole("tab", { name: /Worksheet 1/ });
    expect(tab).toHaveAttribute("aria-controls", "worksheet-content");

    const panel = document.getElementById("worksheet-content");
    expect(panel).not.toBeNull();
    expect(panel).toHaveAttribute("role", "tabpanel");
    expect(panel).toHaveAttribute("aria-labelledby", tab.id);

    expect(within(tablist).queryByRole("button", { name: "Add worksheet" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add worksheet" })).toBeInTheDocument();
  });

  it("keeps the selected tab and panel reference while renaming", async () => {
    const user = userEvent.setup();
    renderReady();
    const tab = await screen.findByRole("tab", { name: /Worksheet 1/ });

    await user.dblClick(tab);
    const input = await screen.findByRole("textbox", { name: /new name/i });
    expect(input).toBeInTheDocument();
    const tablist = screen.getByRole("tablist", { name: "Worksheet" });
    expect(tablist.contains(input)).toBe(false);
    for (const child of Array.from(tablist.children)) {
      expect(child.getAttribute("role")).toBe("tab");
    }
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(tab).toHaveAttribute("aria-controls", "worksheet-content");
    expect(document.getElementById("worksheet-content")).toHaveAttribute("aria-labelledby", tab.id);
  });

  it("activates worksheets with arrow and Home/End keys", async () => {
    renderReady();
    await screen.findByRole("tab", { name: /Worksheet 1/ });
    fireEvent.click(screen.getByRole("button", { name: "Add worksheet" }));
    const second = screen.getByRole("tab", { name: /Worksheet 2/ });
    expect(second).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(second, { key: "ArrowLeft" });
    const first = screen.getByRole("tab", { name: /Worksheet 1/ });
    expect(first).toHaveAttribute("aria-selected", "true");
    expect(first).toHaveFocus();

    fireEvent.keyDown(first, { key: "End" });
    expect(second).toHaveAttribute("aria-selected", "true");
    expect(second).toHaveFocus();

    fireEvent.keyDown(second, { key: "Delete" });
    await waitFor(() => {
      expect(screen.queryByRole("tab", { name: /Worksheet 2/ })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("tab", { name: /Worksheet 1/ })).toHaveFocus();
  });

  it("moves focus with arrow and Home/End keys across section tabs", async () => {
    renderReady();
    const worksheetTab = await screen.findByRole("tab", { name: /^Worksheet$/ });
    worksheetTab.focus();

    fireEvent.keyDown(worksheetTab, { key: "ArrowRight" });
    const historyTab = screen.getByRole("tab", { name: /history/i });
    expect(historyTab).toHaveAttribute("aria-selected", "true");
    expect(historyTab).toHaveFocus();

    fireEvent.keyDown(historyTab, { key: "Home" });
    expect(worksheetTab).toHaveAttribute("aria-selected", "true");
    expect(worksheetTab).toHaveFocus();
  });

  it("localizes worksheet actions and generated names under zh-CN", async () => {
    const user = userEvent.setup();
    renderReady(buildReadyTarget(), zhMessages, "zh-CN");

    expect(await screen.findByRole("tab", { name: /工作表 1/ })).toBeInTheDocument();
    const addButton = screen.getByRole("button", { name: "新增工作表" });
    await user.click(addButton);

    expect(screen.getByRole("tab", { name: /工作表 2/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "关闭 工作表 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重命名 工作表 2" })).toBeInTheDocument();
  });

  it("copies redacted agent context packs from ExecuteErrorPanel, ExplainPanel, and HistoryDetailSheet", async () => {
    const user = userEvent.setup();
    const target = {
      ...buildReadyTarget({
        resourceId: 30,
        displayName: "Orders PG Dev",
        connectionContext: { environment: "Development", engine: "postgresql" },
        availableActions: { run: true, explain: true },
      }),
      connections: [
        {
          database: "orders",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments" as const,
          runtime: "secret_resolved" as const,
        },
      ],
    };
    const store = new SchemaCatalog();
    mockGetSchemaSchemas.mockResolvedValueOnce({
      targetResourceId: 30,
      database: "orders",
      items: [{ name: "public" }],
      pageInfo: pageInfoFor([]),
    });
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(504, "query_timeout", "RAW_PG_SECRET_DSN_LEAK"),
    );
    mockExplainQueryTarget.mockResolvedValueOnce({
      targetResourceId: 30,
      engine: "postgresql",
      formatVersion: 1,
      nodes: [
        { id: "n1", operation: "table_access", access: "full_scan", relation: "orders" },
        { id: "n2", operation: "sort", access: "unknown" },
      ],
      risks: [{ code: "full_table_scan", severity: "warning" }],
      truncated: false,
    });
    mockListQueryExecutions.mockResolvedValueOnce({
      items: [
        {
          kind: "execution",
          id: 505,
          targetResourceId: 30,
          clientExecutionId: "cid-505",
          actor: { displayName: "Alice" },
          engine: "postgresql",
          database: "orders",
          schema: "public",
          statementDigest: "sha256:abc",
          statementPreview: "SELECT secret_token FROM audit_private",
          canRestore: true,
          status: "timeout",
          rowCount: 0,
          durationMs: 12000,
          errorCode: "query_timeout",
          errorMessage: "RAW_HISTORY_ERROR_SECRET",
          createdAt: "2026-12-03T12:00:00Z",
        },
      ],
      nextCursor: null,
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ByoaCopilotProvider>
          <QueryEditorShell
            targets={[target]}
            activeTarget={target}
            targetSelectionVersion={0}
            onActiveTargetChange={() => {}}
            schemaStore={store}
          />
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>,
    );

    const connectionSelect = await screen.findByTestId("pg-connection-select");
    await user.selectOptions(connectionSelect, "orders");
    const schemaSelect = await screen.findByTestId("pg-schema-select");
    await user.selectOptions(schemaSelect, "public");
    const runButton = screen.getByRole("button", { name: /^Run$/ });
    await waitFor(() => expect(runButton).toBeEnabled());

    // 1. ExecuteErrorPanel copy
    await user.click(runButton);
    const errorCopyBtn = await screen.findByTestId("query-error-copy-agent-context");
    await user.click(errorCopyBtn);
    const errorPack = mockCopyToClipboard.mock.calls[0]?.[0] ?? "";
    expect(errorPack).not.toContain("RAW_PG_SECRET_DSN_LEAK");
    expect(errorPack).not.toContain("Orders PG Dev");
    const errorEnvelope = JSON.parse(errorPack.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(errorEnvelope.kind).toBe("query_error");
    expect(errorEnvelope.path).toBe("/query");
    expect(errorEnvelope.subject).toMatchObject({
      targetId: 30,
      engine: "postgresql",
      database: "orders",
      schema: "public",
      errorCode: "query_timeout",
    });
    expect("targetName" in errorEnvelope.subject).toBe(false);

    // 2. ExplainPanel copy
    await user.click(screen.getByRole("button", { name: /^Explain$/ }));
    const explainCopyBtn = await screen.findByTestId("explain-copy-agent-context");
    await user.click(explainCopyBtn);
    const explainPack = mockCopyToClipboard.mock.calls[1]?.[0] ?? "";
    expect(explainPack).not.toContain("Orders PG Dev");
    const explainEnvelope = JSON.parse(explainPack.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(explainEnvelope.kind).toBe("query_explain");
    expect(explainEnvelope.path).toBe("/query");
    expect(explainEnvelope.subject).toMatchObject({
      targetId: 30,
      engine: "postgresql",
      database: "orders",
      schema: "public",
      risks: ["full_table_scan"],
      nodeCount: 2,
      truncated: false,
    });
    expect("targetName" in explainEnvelope.subject).toBe(false);

    // 3. HistoryDetailSheet copy
    await user.click(screen.getByRole("tab", { name: /history/i }));
    const historyRow = await screen.findByRole("button", { name: /SELECT secret_token/i });
    await user.click(historyRow);
    const historyCopyBtn = await screen.findByTestId("history-detail-copy-agent-context");
    await user.click(historyCopyBtn);
    const historyPack = mockCopyToClipboard.mock.calls[2]?.[0] ?? "";
    expect(historyPack).not.toContain("RAW_HISTORY_ERROR_SECRET");
    expect(historyPack).not.toContain("secret_token");
    const historyEnvelope = JSON.parse(historyPack.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(historyEnvelope.kind).toBe("query_execution");
    expect(historyEnvelope.recommendedMcpTools).toEqual([
      "get_pg_lock_evidence",
      "describe_table",
      "explain_query",
    ]);
    expect(historyEnvelope.subject).toMatchObject({
      targetId: 30,
      engine: "postgresql",
      database: "orders",
      schema: "public",
      executionId: 505,
      status: "timeout",
      errorCode: "query_timeout",
      rowCount: 0,
      durationMs: 12000,
    });

    await user.click(screen.getByTestId("history-detail-byoa-trigger"));
    const drawer = await screen.findByTestId("byoa-copilot-drawer");
    expect(within(drawer).getByTestId("byoa-attached-context-card")).toHaveTextContent("Execution record");
    await waitFor(() => {
      expect(screen.queryByTestId("history-detail-byoa-trigger")).not.toBeInTheDocument();
      expect(within(drawer).getByTestId("byoa-drawer-close")).toHaveFocus();
    });
  });

  it.each([
    { engine: "mysql", activeDatabase: "app_db", historyDatabase: "", inserts: true },
    { engine: "mysql", activeDatabase: null, historyDatabase: "", inserts: true },
    { engine: "mysql", activeDatabase: "app_db", historyDatabase: "other_db", inserts: false },
    { engine: "tidb", activeDatabase: "app_db", historyDatabase: "", inserts: true },
    { engine: "tidb", activeDatabase: null, historyDatabase: "", inserts: true },
    { engine: "tidb", activeDatabase: "app_db", historyDatabase: "other_db", inserts: false },
    { engine: "clickhouse", activeDatabase: null, historyDatabase: "analytics", inserts: true },
    { engine: "postgresql", activeDatabase: "sales archive", historyDatabase: "", inserts: true, source: "error" },
    { engine: "postgresql", activeDatabase: " app_db ", historyDatabase: " app_db ", historySchema: " public ", inserts: true },
    { engine: "postgresql", activeDatabase: " app_db ", historyDatabase: "app_db", historySchema: " public ", inserts: false },
    { engine: "postgresql", activeDatabase: " app_db ", historyDatabase: " app_db ", historySchema: "public", inserts: false },
    { engine: "redis", activeDatabase: null, historyDatabase: "", inserts: false, source: "workbench" },
    { engine: "mongodb", activeDatabase: null, historyDatabase: "", inserts: false, source: "workbench" },
    { engine: "redis", activeDatabase: null, historyDatabase: "", inserts: false, source: "history" },
    { engine: "mongodb", activeDatabase: null, historyDatabase: "", inserts: false, source: "history" },
    { engine: "mongo", activeDatabase: null, historyDatabase: "", inserts: false, source: "history" },
    { engine: "mysql", activeDatabase: null, historyDatabase: "", historyEngine: "oracle", inserts: false, source: "history" },
    { engine: "mysql", activeDatabase: null, historyDatabase: "", historyEngine: "unknown", inserts: false, source: "history" },
    { engine: "mysql", activeDatabase: null, historyDatabase: "", inserts: true, source: "workbench", switchTo: "redis" },
    { engine: "mysql", activeDatabase: null, historyDatabase: "", inserts: true, source: "workbench", switchTo: "mongo" },
  ] as const)("scopes $engine BYOA drafts for $source ($historyEngine, $historyDatabase, $historySchema), inserts=$inserts, switch=$switchTo", async (scenario) => {
    const { engine, activeDatabase, historyDatabase, inserts } = scenario;
    const source = "source" in scenario ? scenario.source : "history";
    const historyEngine = ("historyEngine" in scenario ? scenario.historyEngine : undefined) ?? engine;
    const user = userEvent.setup();
    const defaultSchema = source === "error" ? "sales reports" : " public ";
    const activeSchema = engine === "postgresql" && source !== "error" ? defaultSchema : null;
    const nativeMode = engine === "redis" ? "redis" : engine === "mongo" || engine === "mongodb" ? "mongo" : undefined;
    const target = buildReadyTarget({
      connectionContext: { engine },
      ...(nativeMode ? { capability: { queryKind: nativeMode, editorMode: nativeMode, languageLabel: engine } } : {}),
    });
    if (engine === "postgresql") {
      target.connections = [{
        database: activeDatabase,
        defaultSchema,
        enabled: true,
        environmentPolicy: "all_environments",
        runtime: "secret_resolved",
      }];
      mockGetSchemaSchemas.mockResolvedValue({
        targetResourceId: 30,
        database: activeDatabase,
        items: [{ name: defaultSchema }],
        pageInfo: pageInfoFor([]),
      });
    }
    const switchTo = "switchTo" in scenario ? scenario.switchTo : undefined;
    const nativeTarget = switchTo ? buildReadyTarget({
      resourceId: 31,
      connectionContext: { engine: switchTo === "mongo" ? "mongodb" : "redis" },
      capability: { queryKind: switchTo, editorMode: switchTo, languageLabel: switchTo },
    }) : null;
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 1,
      updatedAt: "2026-12-05T12:00:00Z",
      worksheets: [
        { id: "source", name: "Source worksheet", targetResourceId: 30, activeDatabase, activeSchema, statement: "SELECT 0" },
        ...(nativeTarget ? [{ id: "native", name: "Native worksheet", targetResourceId: 31, activeDatabase: null, statement: "" }] : []),
      ],
    });
    mockListQueryExecutions.mockResolvedValue({
      nextCursor: null,
      items: [{
        kind: "execution", id: 505, clientExecutionId: "cid-505", targetResourceId: 30, actor: { displayName: "Alice" },
        engine: historyEngine, database: historyDatabase, schema: scenario.historySchema ?? "",
        statementDigest: "sha256:abc", statementPreview: "SELECT 1",
        canRestore: true, status: "success", rowCount: 1, durationMs: 1, createdAt: "2026-12-05T12:00:00Z",
        errorCode: "", errorMessage: "",
      }],
    });
    const proposedSql = "SELECT id FROM events LIMIT 2;";
    const events = [
      { seq: 1, type: "message.delta", payload: { delta: `\`\`\`sql\n${proposedSql}\n\`\`\`` } },
      { seq: 2, type: "turn.completed", payload: { stopReason: "end_turn" } },
    ].map((event) => `data: ${JSON.stringify({ ...event, sessionId: "session", turnId: "turn" })}\n\n`).join("");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({
        sessionToken: "token-test", expiresAt: "2026-12-05T20:00:00Z",
        capabilities: {
          protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION, bridgeVersion: "0.1.0", mcpConfigured: false,
          adapters: [{ id: "codex", displayName: "Codex", available: true }], workspaces: [],
        },
      });
      if (url.endsWith("/v1/sessions")) return Response.json({ sessionId: "session" });
      if (url.includes("/v1/sessions/session/events")) {
        return new Response(events, { headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/v1/sessions/session/turns")) return Response.json({ turnId: "turn" }, { status: 202 });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected fetch: ${url}`);
    }));
    try {
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={nativeTarget ? [target, nativeTarget] : [target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
            <ByoaCopilotDrawer />
          </ByoaCopilotProvider>
        </NextIntlClientProvider>,
      );
      await screen.findByRole("tab", { name: "Source worksheet" });
      let trigger = "query-workbench-byoa-trigger";
      if (source === "history") {
        await user.click(screen.getByRole("tab", { name: /query history/i }));
        await user.click(await screen.findByRole("button", { name: /SELECT 1/i }));
        trigger = "history-detail-byoa-trigger";
      } else if (source === "error") {
        mockExecuteQueryTarget.mockRejectedValueOnce(new QueryExecuteError(408, "query_timeout", "Query timed out"));
        await user.click(screen.getByRole("button", { name: "Run" }));
        expect(mockExecuteQueryTarget.mock.lastCall?.[1]).toHaveProperty("database", "sales archive");
        expect(mockExecuteQueryTarget.mock.lastCall?.[1]).not.toHaveProperty("schema");
        await user.click(await screen.findByTestId("query-error-copy-agent-context"));
        const pack = mockCopyToClipboard.mock.lastCall![0];
        const envelope = JSON.parse(pack.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
        expect(envelope).toMatchObject({ kind: "query_error", subject: { database: "sales archive", schema: "sales reports" } });
        trigger = "query-error-byoa-trigger";
      }
      await user.click(await screen.findByTestId(trigger));
      await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-QB");
      await user.click(screen.getByTestId("byoa-connect-button"));
      await user.click(await screen.findByTestId("byoa-quick-prompt-draftSql"));
      if (source === "error") {
        const card = screen.getByTestId("byoa-attached-context-card");
        expect(card).toHaveTextContent(`${enMessages.byoa.context.chips.db}: sales archive`);
        expect(card).toHaveTextContent(`${enMessages.byoa.context.chips.schema}: sales reports`);
      }
      await user.click(screen.getByTestId("byoa-send-button"));
      const insert = await screen.findByTestId("byoa-insert-sql-button");
      if (nativeMode || historyEngine !== engine) {
        expect(insert).toBeDisabled();
        expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
        return;
      }
      if (nativeTarget) {
        expect(insert).toBeEnabled();
        const destination = screen.getByRole("tab", { name: "Native worksheet" });
        await user.click(destination);
        expect(destination).toHaveAttribute("aria-selected", "true");
        expect(insert).toBeDisabled();
        expect(screen.getByText("Switch to a matching SQL worksheet to insert directly.")).toBeVisible();
        expect(screen.queryByText(enMessages.byoa.sqlProposal.openWorkbenchHint)).not.toBeInTheDocument();
        await user.click(screen.getByRole("tab", { name: "Source worksheet" }));
        expect(insert).toBeEnabled();
      }
      await user.click(insert);

      if (inserts) {
        expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(proposedSql);
        await waitFor(() => expect(mockPutQueryWorkspace.mock.calls.at(-1)?.[1]).toEqual(
          expect.arrayContaining([expect.objectContaining({
            statement: proposedSql, activeDatabase, activeSchema: source === "error" ? defaultSchema : activeSchema,
          })]),
        ));
      } else {
        expect(screen.getByTestId("byoa-sql-insert-error")).toHaveTextContent(enMessages.byoa.sqlProposal.targetMismatch);
        expect(screen.getByRole("tab", { name: "Source worksheet" })).toHaveAttribute("aria-selected", "true");
      }
      expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(source === "error" ? 1 : 0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("preserves Unicode PostgreSQL database and schema names in Copy and Ask", async () => {
    const user = userEvent.setup();
    const target = {
      ...buildReadyTarget({
        displayName: "Orders PG Dev",
        connectionContext: { environment: "Development", engine: "postgresql" },
        availableActions: { run: true, explain: true },
      }),
      connections: [{
        database: "销售 档案",
        defaultSchema: "ventes été",
        enabled: true,
        environmentPolicy: "all_environments" as const,
        runtime: "secret_resolved" as const,
      }],
    };
    mockGetSchemaSchemas.mockResolvedValueOnce({
      targetResourceId: 30,
      database: "销售 档案",
      items: [{ name: "ventes été" }],
      pageInfo: pageInfoFor([]),
    });
    mockExecuteQueryTarget.mockRejectedValueOnce(new QueryExecuteError(504, "query_timeout", "boom"));
    const useActions = byoaCopilot.useByoaCopilotActions;
    const openWithContext = vi.fn<ReturnType<typeof useActions>["openWithContext"]>();
    const spy = vi.spyOn(byoaCopilot, "useByoaCopilotActions").mockImplementation(() => ({
      ...useActions(), openWithContext,
    }));

    try {
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
            <ByoaCopilotDrawer />
          </ByoaCopilotProvider>
        </NextIntlClientProvider>,
      );
      await user.selectOptions(await screen.findByTestId("pg-connection-select"), "销售 档案");
      await user.selectOptions(await screen.findByTestId("pg-schema-select"), "ventes été");
      const runButton = screen.getByRole("button", { name: /^Run$/ });
      await waitFor(() => expect(runButton).toBeEnabled());
      await user.click(runButton);
      await user.click(await screen.findByTestId("query-error-copy-agent-context"));
      const pack = mockCopyToClipboard.mock.lastCall![0];
      const envelope = JSON.parse(pack.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
      expect(envelope).toMatchObject({
        kind: "query_error",
        subject: { database: "销售 档案", schema: "ventes été" },
      });

      await user.click(await screen.findByTestId("query-error-byoa-trigger"));
      expect(openWithContext).toHaveBeenCalledWith(expect.objectContaining({
        envelope: expect.objectContaining({
          subject: expect.objectContaining({ database: "销售 档案", schema: "ventes été" }),
        }),
        localQueryBinding: { targetId: 30, engine: "postgresql", database: "销售 档案", schema: "ventes été" },
      }));
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps the failed MySQL run's database in Copilot and copied context after a catalog switch", async () => {
    const user = userEvent.setup();
    const target = buildReadyTarget();
    mockGetSchemaDatabases.mockResolvedValue({
      targetResourceId: target.resourceId,
      defaultDatabase: "alpha",
      items: [{ name: "alpha", isDefault: true }, { name: "beta", isDefault: false }],
      pageInfo: { ...pageInfoFor([]), totalItems: 2 },
    });
    mockGetSchemaObjects.mockImplementation(async (_, params) => ({
      targetResourceId: target.resourceId,
      database: params!.database,
      items: [],
      pageInfo: pageInfoFor([]),
    }));
    mockExecuteQueryTarget.mockRejectedValueOnce(new QueryExecuteError(408, "query_timeout", "Query timed out"));
    const useActions = byoaCopilot.useByoaCopilotActions;
    const openWithContext = vi.fn<ReturnType<typeof useActions>["openWithContext"]>();
    const spy = vi.spyOn(byoaCopilot, "useByoaCopilotActions").mockImplementation(() => ({
      ...useActions(), openWithContext,
    }));

    try {
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
          </ByoaCopilotProvider>
        </NextIntlClientProvider>,
      );
      await waitFor(() => expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "alpha" })));
      await user.type(screen.getByRole("textbox", { name: /statement/i }), "SELECT 1");
      await user.click(screen.getByRole("button", { name: /^Run$/ }));
      const trigger = await screen.findByTestId("query-error-byoa-trigger");

      fireEvent.keyDown(window, { key: "p", metaKey: true });
      const navigator = await screen.findByRole("dialog", { name: /quick navigator/i });
      await user.click(await within(navigator).findByRole("button", { name: "beta" }));
      await waitFor(() => expect(mockGetSchemaObjects).toHaveBeenCalledWith(30, expect.objectContaining({ database: "beta" })));

      const subject = { targetId: 30, engine: "mysql", database: "alpha", errorCode: "query_timeout" };
      await user.click(trigger);
      expect(openWithContext).toHaveBeenCalledWith(expect.objectContaining({
        envelope: expect.objectContaining({ kind: "query_error", subject: expect.objectContaining(subject) }),
        localQueryBinding: { targetId: 30, engine: "mysql", database: "alpha", schema: null },
      }));
      await user.click(screen.getByTestId("query-error-copy-agent-context"));
      const pack = mockCopyToClipboard.mock.lastCall![0];
      const envelope = JSON.parse(pack.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
      expect(envelope).toMatchObject({ kind: "query_error", subject });
    } finally {
      spy.mockRestore();
    }
  });

  it("withholds SQL insertion for an unsupported text-only target", async () => {
    const user = userEvent.setup();
    const target = buildReadyTarget({
      connectionContext: { engine: "oracle" },
      capability: { queryKind: "unsupported", editorMode: "text", languageLabel: "Oracle SQL" },
    });
    mockExecuteQueryTarget.mockRejectedValueOnce(new QueryExecuteError(403, "query_not_allowed", "Unsupported target"));
    const useActions = byoaCopilot.useByoaCopilotActions;
    const registerQueryInsertHandler = vi.fn<ReturnType<typeof useActions>["registerQueryInsertHandler"]>(() => () => {});
    const openWithContext = vi.fn<ReturnType<typeof useActions>["openWithContext"]>();
    const spy = vi.spyOn(byoaCopilot, "useByoaCopilotActions").mockImplementation(() => ({
      ...useActions(), registerQueryInsertHandler, openWithContext,
    }));

    try {
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
          </ByoaCopilotProvider>
        </NextIntlClientProvider>,
      );
      await user.click(await screen.findByTestId("query-workbench-byoa-trigger"));
      const [insert, options] = registerQueryInsertHandler.mock.lastCall!;
      expect(options).toEqual({ sqlSupported: false });
      expect(openWithContext.mock.lastCall?.[0]).toMatchObject({
        envelope: { subject: { targetId: 30 } },
        localQueryBinding: undefined,
      });
      expect(insert({ sql: "SELECT 1", targetId: 30, engine: "oracle" })).toEqual({ ok: false, reason: "unavailable" });

      await user.type(screen.getByRole("textbox", { name: /statement/i }), "SELECT 1");
      await user.click(screen.getByRole("button", { name: /^Run$/ }));
      await user.click(await screen.findByTestId("query-error-byoa-trigger"));
      expect(openWithContext.mock.lastCall?.[0]).toMatchObject({
        envelope: { kind: "query_error", subject: { targetId: 30, errorCode: "query_not_allowed" } },
        localQueryBinding: undefined,
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("withholds SQL insertion for a history row whose live target no longer supports SQL", async () => {
    const user = userEvent.setup();
    const target = buildReadyTarget({
      capability: { queryKind: "unsupported", editorMode: "text", languageLabel: "Oracle SQL" },
    });
    mockListQueryExecutions.mockResolvedValue({
      nextCursor: null,
      items: [{
        kind: "execution", id: 506, clientExecutionId: "cid-506", targetResourceId: 30, actor: { displayName: "Alice" },
        engine: "mysql", database: "", schema: "",
        statementDigest: "sha256:def", statementPreview: "SELECT 1",
        canRestore: true, status: "success", rowCount: 1, durationMs: 1, createdAt: "2026-12-05T12:00:00Z",
        errorCode: "", errorMessage: "",
      }],
    });
    const useActions = byoaCopilot.useByoaCopilotActions;
    const registerQueryInsertHandler = vi.fn<ReturnType<typeof useActions>["registerQueryInsertHandler"]>(() => () => {});
    const openWithContext = vi.fn<ReturnType<typeof useActions>["openWithContext"]>();
    const spy = vi.spyOn(byoaCopilot, "useByoaCopilotActions").mockImplementation(() => ({
      ...useActions(), registerQueryInsertHandler, openWithContext,
    }));

    try {
      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
          </ByoaCopilotProvider>
        </NextIntlClientProvider>,
      );
      await user.click(await screen.findByRole("tab", { name: /query history/i }));
      await user.click(await screen.findByRole("button", { name: /SELECT 1/i }));
      await user.click(await screen.findByTestId("history-detail-byoa-trigger"));
      expect(openWithContext.mock.lastCall?.[0]).toMatchObject({
        envelope: { subject: { targetId: 30, engine: "mysql" } },
        localQueryBinding: undefined,
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps an exact PostgreSQL draft destination while sanitizing bridge requests", async () => {
    const user = userEvent.setup();
    const database = "sales warehouse";
    const schema = 'sales "reporting"';
    const target = {
      ...buildReadyTarget({
        resourceId: 30,
        displayName: "Orders PG Dev",
        connectionContext: { environment: "Development", engine: "postgresql" },
        availableActions: { run: true, explain: true },
      }),
      connections: [
        {
          database,
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments" as const,
          runtime: "secret_resolved" as const,
        },
        {
          database: "orders",
          defaultSchema: "public",
          enabled: true,
          environmentPolicy: "all_environments" as const,
          runtime: "secret_resolved" as const,
        },
      ],
    };
    const otherTarget = buildReadyTarget({ resourceId: 31, displayName: "Other target" });
    const store = new SchemaCatalog();
    mockGetSchemaSchemas.mockResolvedValue({
      targetResourceId: 30,
      database,
      items: [{ name: "public" }, { name: schema }],
      pageInfo: pageInfoFor([]),
    });

    const encoder = new TextEncoder();
    let emitTurn!: () => void;
    const sseBody = new ReadableStream<Uint8Array>({
      start(controller) {
        emitTurn = () => {
          const events = [
          {
            seq: 1,
            timestamp: "2026-12-05T12:00:00Z",
            sessionId: "sess_qb",
            turnId: "turn_qb",
            type: "turn.started",
            payload: { turnId: "turn_qb" },
          },
          {
            seq: 2,
            timestamp: "2026-12-05T12:00:01Z",
            sessionId: "sess_qb",
            turnId: "turn_qb",
            type: "message.delta",
            payload: {
              delta:
                "Suggested read-only query:\n```sql\nSELECT id, status FROM public.orders WHERE status = 'open' LIMIT 10;\n```",
            },
          },
          {
            seq: 3,
            timestamp: "2026-12-05T12:00:02Z",
            sessionId: "sess_qb",
            turnId: "turn_qb",
            type: "turn.completed",
            payload: { turnId: "turn_qb", stopReason: "end_turn" },
          },
          ];
          for (const ev of events) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
          }
          controller.close();
        };
      },
    });

    const bridgeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) {
        return new Response(
          JSON.stringify({
            sessionToken: "tok_qb_mem_only",
            expiresAt: "2026-12-05T20:00:00Z",
            capabilities: {
              protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION,
              bridgeVersion: "0.1.0",
              mcpConfigured: true,
              adapters: [{ id: "codex", displayName: "Codex app-server", available: true }],
              workspaces: [{ id: "ws-1", label: "orders-repo" }],
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/sessions") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            sessionId: "sess_qb",
            adapter: "codex",
            action: "query_assist",
            workspaceId: "ws-1",
            createdAt: "2026-12-05T12:00:00Z",
          }),
          { status: 201 },
        );
      }
      if (url.includes("/v1/sessions/sess_qb/events")) {
        return new Response(sseBody, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (url.endsWith("/v1/sessions/sess_qb/turns")) {
        emitTurn();
        return new Response(JSON.stringify({ turnId: "turn_qb" }), { status: 202 });
      }
      throw new Error(`Unexpected bridge fetch: ${url}`);
    });
    vi.stubGlobal("fetch", bridgeFetch);

    const renderSurface = (selected: QueryTarget = target, version = 0, primary: QueryTarget = target) => (
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ByoaCopilotProvider>
          <QueryEditorShell
            targets={[primary, otherTarget]}
            activeTarget={selected}
            targetSelectionVersion={version}
            onActiveTargetChange={() => {}}
            schemaStore={store}
          />
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      </NextIntlClientProvider>
    );

    try {
      const { rerender } = render(renderSurface());
      await user.selectOptions(await screen.findByTestId("pg-connection-select"), database);
      await user.selectOptions(await screen.findByTestId("pg-schema-select"), schema);
      await user.click(screen.getByTestId("query-workbench-byoa-trigger"));
      expect(screen.getByTestId("byoa-attached-context-card")).toHaveTextContent("Worksheet");
      await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-QB");
      await user.click(screen.getByTestId("byoa-connect-button"));
      await user.click(await screen.findByTestId("byoa-quick-prompt-draftSql"));
      await user.click(screen.getByTestId("byoa-send-button"));

      for (const endpoint of ["/v1/sessions", "/turns"]) {
        const request = bridgeFetch.mock.calls.find(([url]) => String(url).endsWith(endpoint));
        const body = JSON.parse(String(request?.[1]?.body));
        expect(body.context).toMatchObject({
          schema: "controlhub.agent-context/v1", kind: "query_error", path: "/query",
          subject: { targetId: 30, engine: "postgresql", database },
        });
        for (const key of ["schema", "errorCode"]) {
          expect(body.context.subject).not.toHaveProperty(key);
        }
        expect(body).not.toHaveProperty("localQueryBinding");
      }

      const insert = await screen.findByTestId("byoa-insert-sql-button");
      rerender(renderSurface(otherTarget, 1));
      await waitFor(() => expect(screen.getByRole("tab", { name: /Worksheet 2/ })).toHaveAttribute("aria-selected", "true"));
      await user.click(insert);
      expect(screen.getByTestId("byoa-sql-insert-error")).toHaveTextContent(enMessages.byoa.sqlProposal.targetMismatch);
      expect(screen.queryByRole("tab", { name: /Worksheet 3/ })).not.toBeInTheDocument();

      const disabled = { ...target, connections: target.connections.map((connection) => ({ ...connection, enabled: false })) };
      rerender(renderSurface(disabled, 2, disabled));
      await waitFor(() => expect(screen.getByRole("tab", { name: /Worksheet 1/ })).toHaveAttribute("aria-selected", "true"));
      await user.click(insert);
      expect(screen.queryByRole("tab", { name: /Worksheet 3/ })).not.toBeInTheDocument();

      const unresolved = { ...target, connections: target.connections.map((connection) => ({
        ...connection, runtime: "secret_missing" as const,
      })) };
      rerender(renderSurface(unresolved, 2, unresolved));
      await user.click(insert);
      expect(screen.getByTestId("byoa-sql-insert-error")).toHaveTextContent(enMessages.byoa.sqlProposal.targetMismatch);
      expect(screen.queryByRole("tab", { name: /Worksheet 3/ })).not.toBeInTheDocument();

      rerender(renderSurface(target, 2));
      await user.selectOptions(await screen.findByTestId("pg-connection-select"), "orders");
      await user.click(insert);
      expect(screen.getByTestId("byoa-sql-insert-error")).toHaveTextContent(enMessages.byoa.sqlProposal.targetMismatch);
      expect(screen.queryByRole("tab", { name: /Worksheet 3/ })).not.toBeInTheDocument();
      await user.selectOptions(await screen.findByTestId("pg-connection-select"), database);
      await user.selectOptions(await screen.findByTestId("pg-schema-select"), "public");
      await user.click(insert);
      expect(screen.queryByRole("tab", { name: /Worksheet 3/ })).not.toBeInTheDocument();
      await user.selectOptions(screen.getByTestId("pg-schema-select"), schema);
      await user.click(insert);
      expect(await screen.findByRole("tab", { name: /Worksheet 3/ })).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(
        "SELECT id, status FROM public.orders WHERE status = 'open' LIMIT 10;",
      );
      expect(screen.getByTestId("pg-connection-select")).toHaveValue(database);
      expect(screen.getByTestId("pg-schema-select")).toHaveValue(schema);
      expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
