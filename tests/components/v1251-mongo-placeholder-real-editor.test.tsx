import { EditorView } from "@codemirror/view";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { mockExecuteQueryTarget, mockListQueryExecutions } = vi.hoisted(() => ({
  mockExecuteQueryTarget: vi.fn(),
  mockListQueryExecutions: vi.fn(),
}));

vi.mock("@/services/query-executions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/query-executions")>();
  return {
    ...actual,
    executeQueryTarget: (...args: unknown[]) => mockExecuteQueryTarget(...args),
    listQueryExecutions: (...args: unknown[]) => mockListQueryExecutions(...args),
  };
});

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({
    version: 1,
    activeWorksheetId: null,
    worksheets: [],
  }),
  putQueryWorkspace: vi.fn().mockResolvedValue({
    version: 2,
    activeWorksheetId: null,
    worksheets: [],
  }),
}));

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/query",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", theme: "light", setTheme: vi.fn() }),
}));

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import {
  QueryEditorShell,
  type WorkbenchDraftCommandEvent,
} from "@/components/query/query-editor-shell";
import { SchemaCatalog } from "@/lib/schema-catalog";
import en from "@/messages/en.json";
import type { QueryTarget } from "@/types/query-target";

function makeMongoTarget(resourceId = 42): QueryTarget {
  return {
    resourceId,
    resourceName: `orders-mongo-${resourceId}`,
    displayName: `Orders MongoDB ${resourceId}`,
    resourceType: "database_instance",
    connectionContext: {
      environment: "Staging",
      owner: "DBA",
      engine: "mongodb",
      host: "127.0.0.1",
      port: 27017,
      database: "orders",
    },
    capability: {
      queryKind: "mongo",
      editorMode: "mongo",
      languageLabel: "MongoDB find",
    },
    readiness: "ready",
    missingFields: [],
    governance: {
      executionEnabled: true,
      credentialState: "configured_readonly_credential",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "Read-only sandbox",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: false,
      export: false,
      saveSheet: false,
      requestAccess: false,
      clickHousePaging: false,
      mongoPaging: true,
    },
    schemaPreview: [],
  };
}

function makeRedisTarget(resourceId = 43): QueryTarget {
  return {
    resourceId,
    resourceName: `cache-redis-${resourceId}`,
    displayName: `Cache Redis ${resourceId}`,
    resourceType: "database_instance",
    connectionContext: {
      environment: "Staging",
      owner: "DBA",
      engine: "redis",
      host: "127.0.0.1",
      port: 6379,
      database: "0",
    },
    capability: {
      queryKind: "redis",
      editorMode: "redis",
      languageLabel: "Redis command",
    },
    readiness: "ready",
    missingFields: [],
    governance: {
      executionEnabled: true,
      credentialState: "configured_readonly_credential",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "Read-only sandbox",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: false,
      export: false,
      saveSheet: false,
      requestAccess: false,
      clickHousePaging: false,
      mongoPaging: false,
    },
    schemaPreview: [],
  };
}

function getLiveEditorView(container: HTMLElement): EditorView | null {
  const editorDom = container.querySelector<HTMLElement>(".cm-editor");
  return editorDom ? EditorView.findFromDOM(editorDom) : null;
}

describe("QueryEditorShell MongoDB placeholder lifecycle with real CodeMirror", () => {
  const originalGetClientRects = Range.prototype.getClientRects;
  const originalGetBoundingClientRect = Range.prototype.getBoundingClientRect;

  beforeAll(() => {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () =>
        ({
          length: 0,
          item: () => null,
          [Symbol.iterator]: function* () {},
        }) as DOMRectList;
    }
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    }
  });

  afterAll(() => {
    Range.prototype.getClientRects = originalGetClientRects;
    Range.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  beforeEach(() => {
    mockExecuteQueryTarget.mockReset();
    mockListQueryExecutions.mockReset().mockResolvedValue({
      items: [],
      nextCursor: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function renderShell(
    targets: QueryTarget[],
    activeTarget: QueryTarget,
    pendingDraftCommandEvent: WorkbenchDraftCommandEvent | null = null,
  ) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const schemaStore = new SchemaCatalog();
    const wrap = (event: WorkbenchDraftCommandEvent | null) => (
      <QueryClientProvider client={qc}>
        <IntlProvider locale="en" messages={en}>
          <OperatorSessionProvider
            initialIdentity={{
              userId: 1,
              email: "dev@controlhub.local",
              displayName: "Dev",
              role: "editor",
            }}
          >
            <QueryEditorShell
              targets={targets}
              activeTarget={activeTarget}
              targetSelectionVersion={0}
              onActiveTargetChange={() => {}}
              schemaStore={schemaStore}
              pendingDraftCommandEvent={event}
            />
          </OperatorSessionProvider>
        </IntlProvider>
      </QueryClientProvider>
    );
    const utils = render(wrap(pendingDraftCommandEvent));
    return {
      ...utils,
      sendDraft: (
        event: WorkbenchDraftCommandEvent | null,
        nextActiveTarget: QueryTarget = activeTarget,
        nextTargets: QueryTarget[] = targets,
      ) =>
        utils.rerender(
          <QueryClientProvider client={qc}>
            <IntlProvider locale="en" messages={en}>
              <OperatorSessionProvider
                initialIdentity={{
                  userId: 1,
                  email: "dev@controlhub.local",
                  displayName: "Dev",
                  role: "editor",
                }}
              >
                <QueryEditorShell
                  targets={nextTargets}
                  activeTarget={nextActiveTarget}
                  targetSelectionVersion={0}
                  onActiveTargetChange={() => {}}
                  schemaStore={schemaStore}
                  pendingDraftCommandEvent={event}
                />
              </OperatorSessionProvider>
            </IntlProvider>
          </QueryClientProvider>,
        ),
    };
  }

  it("applies MongoDB '<value>' selection once @uiw/react-codemirror flushes deferred external text after its 200ms typing window, and Run submits the full query", async () => {
    const target = makeMongoTarget(42);
    const { container, sendDraft } = renderShell([target], target);

    // Wait for lazy real CodeMirror editor to mount
    await waitFor(() => expect(getLiveEditorView(container)).not.toBeNull());
    const view = getLiveEditorView(container)!;

    // Simulate typing a character in real CodeMirror -> activates 200ms typingLatch
    await act(async () => {
      view.dispatch({ changes: { from: 0, to: 0, insert: "x" } });
    });
    expect(view.state.doc.toString()).toBe("x");

    // Immediately apply MongoDB explorer draft during the 200ms typing window
    const draft = 'db.order_events.find({ "order_no": "<value>" })';
    sendDraft({ id: 1, targetId: 42, mode: "replace", text: draft });

    // Once the 200ms typing latch releases, CodeMirror syncs `draft` and
    // our document-sync listener focuses the editor and selects `<value>` (36..43)
    await waitFor(
      () => {
        expect(view.state.doc.toString()).toBe(draft);
        expect(view.state.selection.main.from).toBe(36);
        expect(view.state.selection.main.to).toBe(43);
        expect(view.hasFocus).toBe(true);
      },
      { timeout: 1500 },
    );

    // Immediately clicking Run while `<value>` is auto-selected must NOT send bare `<value>`
    mockExecuteQueryTarget.mockResolvedValue({
      executionId: 900,
      status: "success",
      targetResourceId: 42,
      engine: "mongodb",
      rowCount: 0,
      truncated: false,
      durationMs: 3,
      limitApplied: 100,
      executedAt: "2026-12-27T12:00:00Z",
      columns: [],
      rows: [],
    });
    await userEvent.setup().click(screen.getByRole("button", { name: /^Run$/i }));
    await waitFor(() => expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1));
    expect(mockExecuteQueryTarget.mock.calls[0]?.[1]).toMatchObject({
      statement: draft,
    });
  });

  it("expires pending placeholder selection on leaving Worksheet for History so returning never steals focus or selects stale range", async () => {
    const user = userEvent.setup();
    const target = makeMongoTarget(42);
    const { container, sendDraft } = renderShell([target], target);

    await waitFor(() => expect(getLiveEditorView(container)).not.toBeNull());
    const initialView = getLiveEditorView(container)!;

    // Type to engage @uiw/react-codemirror's 200ms typing window
    await act(async () => {
      initialView.dispatch({ changes: { from: 0, to: 0, insert: "x" } });
    });

    // Apply MongoDB draft while typing window defers the external sync
    const draft = 'db.order_events.find({ "order_no": "<value>" })';
    sendDraft({ id: 1, targetId: 42, mode: "replace", text: draft });

    // Leave for History tab immediately before the 200ms window fires
    await user.click(screen.getByRole("tab", { name: /history/i }));
    await waitFor(() => expect(getLiveEditorView(container)).toBeNull());

    // Wait past the 200ms typing window, then return to Worksheet tab
    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });
    await user.click(screen.getByRole("tab", { name: /^worksheet$/i }));

    await waitFor(() => expect(getLiveEditorView(container)).not.toBeNull());
    const returnedView = getLiveEditorView(container)!;
    expect(returnedView.state.doc.toString()).toBe(draft);
    // Caret stays at 0..0 — no stale 36..43 selection or focus steal on return!
    expect(returnedView.state.selection.main.from).toBe(0);
    expect(returnedView.state.selection.main.to).toBe(0);
    expect(returnedView.hasFocus).toBe(false);
  });

  it("cancels pending placeholder selection on manual edit during the 200ms window and never arms for Redis", async () => {
    const mongoTarget = makeMongoTarget(42);
    const { container, sendDraft, unmount } = renderShell([mongoTarget], mongoTarget);

    await waitFor(() => expect(getLiveEditorView(container)).not.toBeNull());
    const view = getLiveEditorView(container)!;

    await act(async () => {
      view.dispatch({ changes: { from: 0, to: 0, insert: "x" } });
    });

    const draft = 'db.order_events.find({ "order_no": "<value>" })';
    sendDraft({ id: 1, targetId: 42, mode: "replace", text: draft });

    // Manual edit before the 200ms latch fires cancels pending placeholder selection
    await act(async () => {
      view.dispatch({ changes: { from: 1, to: 1, insert: "y" } });
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.from).not.toBe(36);
    unmount();

    // Redis target with synthetic `<value>` text never arms MongoDB placeholder selection
    const redisTarget = makeRedisTarget(43);
    const redisRun = renderShell([redisTarget], redisTarget);
    await waitFor(() => expect(getLiveEditorView(redisRun.container)).not.toBeNull());
    const redisView = getLiveEditorView(redisRun.container)!;
    redisRun.sendDraft({
      id: 1,
      targetId: 43,
      mode: "replace",
      text: 'GET "<value>"',
    });
    await waitFor(() =>
      expect(redisView.state.doc.toString()).toBe('GET "<value>"'),
    );
    expect(redisView.state.selection.main.empty).toBe(true);
  });

  it("expires pending placeholder selection when same-ID retargeting changes target resource during the 200ms window", async () => {
    const user = userEvent.setup();
    const mongoTarget = makeMongoTarget(42);
    const redisTarget = makeRedisTarget(43);
    const { container, sendDraft } = renderShell(
      [mongoTarget, redisTarget],
      mongoTarget,
    );

    await waitFor(() => expect(getLiveEditorView(container)).not.toBeNull());
    const view = getLiveEditorView(container)!;

    // Engage 200ms typing latch
    await act(async () => {
      view.dispatch({ changes: { from: 0, to: 0, insert: "x" } });
    });

    // Apply MongoDB draft on target 42, then simulate target 42 disappearing so
    // the retarget action surfaces for Cache Redis 43 on the same worksheet ID
    const draft = 'db.order_events.find({ "order_no": "<value>" })';
    sendDraft({ id: 1, targetId: 42, mode: "replace", text: draft });
    sendDraft(null, redisTarget, [redisTarget]);

    // Confirm same-ID retargeting to Redis 43 (preserves draft text on the same worksheet ID)
    const retargetBtn = await screen.findByRole("button", {
      name: /Cache Redis 43/i,
    });
    await user.click(retargetBtn);
    const confirmBtn = await screen.findByRole("button", {
      name: /Change target/i,
    });
    await user.click(confirmBtn);

    // Even after the 200ms latch flushes `draft`, placeholder selection never fires
    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });
    await waitFor(() => expect(getLiveEditorView(container)).not.toBeNull());
    const currentView = getLiveEditorView(container)!;
    expect(currentView.state.doc.toString()).toBe(draft);
    expect(currentView.state.selection.main.empty).toBe(true);
    expect(currentView.state.selection.main.from).not.toBe(36);
  });
});
