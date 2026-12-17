import { IntlProvider } from "use-intl";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/router", () => ({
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

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: vi.fn(),
}));

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({
    worksheets: [],
    version: 0,
    updatedAt: "2026-08-30T00:00:00Z",
  }),
  putQueryWorkspace: vi.fn().mockImplementation(async (expectedVersion: number, worksheets: unknown[]) => ({
    worksheets,
    version: expectedVersion + 1,
    updatedAt: "2026-08-30T00:00:00Z",
  })),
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

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    onRun,
    ariaLabel,
    disabled,
    themePreference,
    height,
  }: {
    value: string;
    onChange: (v: string) => void;
    onRun?: () => void;
    ariaLabel?: string;
    disabled?: boolean;
    themePreference?: string;
    height?: number;
  }) => (
    <textarea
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

import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import * as byoaCopilot from "@/components/byoa/byoa-copilot-provider";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { QueryWorkbench } from "@/components/query/query-workbench";
import { AGENT_BRIDGE_PROTOCOL_VERSION } from "@/lib/agent-bridge-client";
import { buildQueryErrorContext } from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import { EMPTY_FILTERS } from "@/lib/query-target-display";
import { SchemaCatalog } from "@/lib/schema-catalog";
import { WorksheetSession } from "@/lib/worksheet-session";
import { ApiError } from "@/services/api-client";
import {
  executeQueryTarget,
  explainQueryTarget,
  getQueryExecutionStatement,
  listQueryExecutions,
  QueryExecuteError,
} from "@/services/query-executions";
import {
  getObjectDetails,
  getSchemaDatabases,
  getSchemaObjects,
  getSchemaSchemas,
} from "@/services/query-schema";
import { getQueryTargets } from "@/services/query-targets";
import { getQueryWorkspace, putQueryWorkspace } from "@/services/query-workspace";
import type { DeepPartial } from "@/tests/fixtures/query-targets";
import type { QueryExecuteResponse } from "@/types/query-execution";
import type { QueryTarget } from "@/types/query-target";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  buildExecuteResponse,
  buildReadyTarget,
  emptyHistory,
  pageInfoFor,
  renderCopilotWithWorksheet,
  renderReady,
} from "./query-editor-shell-test-helpers";

const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockExplainQueryTarget = vi.mocked(explainQueryTarget);
const mockGetQueryExecutionStatement = vi.mocked(getQueryExecutionStatement);
const mockGetQueryWorkspace = vi.mocked(getQueryWorkspace);
const mockPutQueryWorkspace = vi.mocked(putQueryWorkspace);
const mockListQueryExecutions = vi.mocked(listQueryExecutions);
const mockGetQueryTargets = vi.mocked(getQueryTargets);
const mockGetSchemaDatabases = vi.mocked(getSchemaDatabases);
const mockGetSchemaSchemas = vi.mocked(getSchemaSchemas);
const mockGetSchemaObjects = vi.mocked(getSchemaObjects);
const mockGetObjectDetails = vi.mocked(getObjectDetails);
const mockCopyToClipboard = vi.mocked(copyToClipboard);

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
      <IntlProvider locale="en" messages={enMessages}>
        <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0} onActiveTargetChange={() => {}} schemaStore={store} />
      </IntlProvider>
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
      <IntlProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={7}
        />
      </IntlProvider>,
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
      <IntlProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={7}
        />
      </IntlProvider>,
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
      <IntlProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={7}
        />
      </IntlProvider>,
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
        <IntlProvider locale="en" messages={enMessages}>
          <QueryWorkbench
            targets={[initialTarget]}
            pageInfo={pageInfoFor([initialTarget])}
            initialFilters={EMPTY_FILTERS}
            environmentId={7}
          />
        </IntlProvider>,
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
      <IntlProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={7}
        />
      </IntlProvider>,
    );

    expect(await screen.findByRole("button", { name: /^run$/i })).toBeEnabled();
    view.rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[initialTarget]}
          pageInfo={pageInfoFor([initialTarget])}
          initialFilters={EMPTY_FILTERS}
          environmentId={8}
        />
      </IntlProvider>,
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
      expect(result.current.insertSqlIntoWorksheet(draft)).toEqual({ ok: true });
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
      <IntlProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={targets}
          pageInfo={pageInfoFor(targets)}
          initialFilters={EMPTY_FILTERS}
        />
      </IntlProvider>,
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
      <IntlProvider locale="en" messages={enMessages}>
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
      </IntlProvider>,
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
    { engine: "mysql", activeDatabase: "app_db", historyDatabase: "other_db", inserts: false },
    { engine: "clickhouse", activeDatabase: null, historyDatabase: "analytics", inserts: true },
    { engine: "postgresql", activeDatabase: "sales", historyDatabase: "sales", historySchema: "public", inserts: true },
    { engine: "redis", activeDatabase: null, historyDatabase: "", inserts: false, source: "workbench" },
  ] as const)("scopes $engine BYOA drafts for $source ($historyDatabase, $historySchema), inserts=$inserts", async (scenario) => {
    const { engine, activeDatabase, historyDatabase, inserts } = scenario;
    const source = "source" in scenario ? scenario.source : "history";
    const user = userEvent.setup();
    const defaultSchema = "public";
    const activeSchema = engine === "postgresql" ? defaultSchema : null;
    const nativeMode = engine === "redis" ? "redis" : undefined;
    const target = buildReadyTarget({
      connectionContext: { engine },
      ...(nativeMode ? { capability: { queryKind: nativeMode, editorMode: nativeMode, languageLabel: engine } } : {}),
    });
    if (engine === "postgresql") {
      target.connections = [{
        database: activeDatabase, defaultSchema, enabled: true,
        environmentPolicy: "all_environments", runtime: "secret_resolved",
      }];
      mockGetSchemaSchemas.mockResolvedValue({
        targetResourceId: 30, database: activeDatabase, items: [{ name: defaultSchema }], pageInfo: pageInfoFor([]),
      });
    }
    mockGetQueryWorkspace.mockResolvedValueOnce({
      version: 1, updatedAt: "2026-12-05T12:00:00Z",
      worksheets: [{ id: "source", name: "Source worksheet", targetResourceId: 30, activeDatabase, activeSchema, statement: "SELECT 0" }],
    });
    mockListQueryExecutions.mockResolvedValue({
      nextCursor: null,
      items: [{
        kind: "execution", id: 505, clientExecutionId: "cid-505", targetResourceId: 30, actor: { displayName: "Alice" },
        engine, database: historyDatabase, schema: ("historySchema" in scenario ? scenario.historySchema : "") ?? "",
        statementDigest: "sha256:abc", statementPreview: "SELECT 1", canRestore: true, status: "success",
        rowCount: 1, durationMs: 1, createdAt: "2026-12-05T12:00:00Z", errorCode: "", errorMessage: "",
      }],
    });
    const proposedSql = "SELECT id FROM events LIMIT 2;";
    const events = [
      { seq: 1, type: "message.delta", payload: { delta: `\`\`\`sql\n${proposedSql}\n\`\`\`` } },
      { seq: 2, type: "turn.completed", payload: { stopReason: "end_turn" } },
    ].map((ev) => `data: ${JSON.stringify({ ...ev, sessionId: "session", turnId: "turn" })}\n\n`).join("");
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
      if (url.includes("/v1/sessions/session/events")) return new Response(events, { headers: { "content-type": "text/event-stream" } });
      if (url.endsWith("/v1/sessions/session/turns")) return Response.json({ turnId: "turn" }, { status: 202 });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      throw new Error(`Unexpected fetch: ${url}`);
    }));
    try {
      render(
        <IntlProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
            <ByoaCopilotDrawer />
          </ByoaCopilotProvider>
        </IntlProvider>,
      );
      await screen.findByRole("tab", { name: "Source worksheet" });
      let trigger = "query-workbench-byoa-trigger";
      if (source === "history") {
        await user.click(screen.getByRole("tab", { name: /query history/i }));
        await user.click(await screen.findByRole("button", { name: /SELECT 1/i }));
        trigger = "history-detail-byoa-trigger";
      }
      await user.click(await screen.findByTestId(trigger));
      await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-QB");
      await user.click(screen.getByTestId("byoa-connect-button"));
      await user.click(await screen.findByTestId("byoa-quick-prompt-draftSql"));
      await user.click(screen.getByTestId("byoa-send-button"));
      const insert = await screen.findByTestId("byoa-insert-sql-button");
      if (nativeMode) {
        expect(insert).toBeDisabled();
        expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
        return;
      }
      await user.click(insert);
      if (inserts) {
        expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(proposedSql);
        expect(insert).toBeDisabled();
      } else {
        expect(screen.getByTestId("byoa-sql-insert-error")).toHaveTextContent(enMessages.byoa.sqlProposal.targetMismatch);
      }
      expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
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
        <IntlProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
            <ByoaCopilotDrawer />
          </ByoaCopilotProvider>
        </IntlProvider>,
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
        <IntlProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
          </ByoaCopilotProvider>
        </IntlProvider>,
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
        <IntlProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
          </ByoaCopilotProvider>
        </IntlProvider>,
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
        <IntlProvider locale="en" messages={enMessages}>
          <ByoaCopilotProvider>
            <QueryEditorShell targets={[target]} activeTarget={target} targetSelectionVersion={0}
              onActiveTargetChange={() => {}} schemaStore={new SchemaCatalog()} />
          </ByoaCopilotProvider>
        </IntlProvider>,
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

  it("keeps PostgreSQL draft destination matching target, database, and schema without executing", async () => {
    const user = userEvent.setup();
    const database = "sales warehouse";
    const schema = "reporting";
    const target = {
      ...buildReadyTarget({
        resourceId: 30,
        displayName: "Orders PG Dev",
        connectionContext: { environment: "Development", engine: "postgresql" },
        availableActions: { run: true, explain: true },
      }),
      connections: [
        { database, defaultSchema: "public", enabled: true, environmentPolicy: "all_environments" as const, runtime: "secret_resolved" as const },
        { database: "orders", defaultSchema: "public", enabled: true, environmentPolicy: "all_environments" as const, runtime: "secret_resolved" as const },
      ],
    };
    const otherTarget = buildReadyTarget({ resourceId: 31, displayName: "Other target" });
    const store = new SchemaCatalog();
    mockGetSchemaSchemas.mockResolvedValue({
      targetResourceId: 30, database, items: [{ name: "public" }, { name: schema }], pageInfo: pageInfoFor([]),
    });

    const events = [
      { seq: 1, sessionId: "sess_qb", turnId: "turn_qb", type: "message.delta", payload: { delta: "```sql\nSELECT id FROM public.orders LIMIT 10;\n```" } },
      { seq: 2, sessionId: "sess_qb", turnId: "turn_qb", type: "turn.completed", payload: { stopReason: "end_turn" } },
    ].map((ev) => `data: ${JSON.stringify(ev)}\n\n`).join("");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/pair")) return Response.json({
        sessionToken: "tok_qb", expiresAt: "2026-12-05T20:00:00Z",
        capabilities: {
          protocolVersion: AGENT_BRIDGE_PROTOCOL_VERSION, bridgeVersion: "0.1.0", mcpConfigured: true,
          adapters: [{ id: "codex", displayName: "Codex", available: true }], workspaces: [],
        },
      });
      if (url.endsWith("/v1/sessions") && init?.method === "POST") return Response.json({ sessionId: "sess_qb" }, { status: 201 });
      if (url.includes("/v1/sessions/sess_qb/events")) return new Response(events, { headers: { "content-type": "text/event-stream" } });
      if (url.endsWith("/v1/sessions/sess_qb/turns")) return Response.json({ turnId: "turn_qb" }, { status: 202 });
      return new Response(null, { status: 204 });
    }));

    const renderSurface = (selected: QueryTarget = target, version = 0) => (
      <IntlProvider locale="en" messages={enMessages}>
        <ByoaCopilotProvider>
          <QueryEditorShell targets={[target, otherTarget]} activeTarget={selected} targetSelectionVersion={version}
            onActiveTargetChange={() => {}} schemaStore={store} />
          <ByoaCopilotDrawer />
        </ByoaCopilotProvider>
      </IntlProvider>
    );

    try {
      const { rerender } = render(renderSurface());
      await user.selectOptions(await screen.findByTestId("pg-connection-select"), database);
      await user.selectOptions(await screen.findByTestId("pg-schema-select"), schema);
      await user.click(screen.getByTestId("query-workbench-byoa-trigger"));
      await user.type(screen.getByTestId("byoa-pairing-code-input"), "PAIR-QB");
      await user.click(screen.getByTestId("byoa-connect-button"));
      await user.click(await screen.findByTestId("byoa-quick-prompt-draftSql"));
      await user.click(screen.getByTestId("byoa-send-button"));

      const insert = await screen.findByTestId("byoa-insert-sql-button");
      const insertWorkbench = await screen.findByTestId("byoa-insert-sql-workbench");
      rerender(renderSurface(otherTarget, 1));
      await waitFor(() => expect(screen.getByRole("tab", { name: /Worksheet 2/ })).toHaveAttribute("aria-selected", "true"));
      await user.click(insert);
      expect(screen.getByTestId("byoa-sql-insert-error")).toHaveTextContent(enMessages.byoa.sqlProposal.targetMismatch);
      await user.click(insertWorkbench);
      expect(screen.getByTestId("byoa-sql-workbench-error")).toHaveTextContent(enMessages.byoa.sqlProposal.targetMismatch);
      expect(screen.queryByRole("tab", { name: /Worksheet 3/ })).toBeNull();

      rerender(renderSurface(target, 2));
      await user.selectOptions(await screen.findByTestId("pg-connection-select"), database);
      await user.selectOptions(await screen.findByTestId("pg-schema-select"), schema);
      await user.click(insert);
      expect(await screen.findByRole("tab", { name: /Worksheet 3/ })).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("SELECT id FROM public.orders LIMIT 10;");
      expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
