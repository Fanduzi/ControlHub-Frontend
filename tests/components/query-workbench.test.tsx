import { NextIntlClientProvider } from "next-intl";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
const stableSearchParams = new URLSearchParams();
const stableRouter = { replace };
const auth = vi.hoisted(() => ({ isAdmin: false }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/query",
  useRouter: () => stableRouter,
  useSearchParams: () => stableSearchParams,
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => auth.isAdmin,
}));

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual("@/services/query-executions");
  return {
    ...actual,
    executeQueryTarget: vi.fn(),
    explainQueryTarget: vi.fn(),
    listQueryExecutions: vi.fn(),
    listOwnAIExecutions: vi.fn(),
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

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

let capturedRunScopeChange: ((scope: string) => void) | undefined;

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    onRun,
    onFormat,
    ariaLabel,
    disabled,
    themePreference,
    height,
    onRunScopeChange,
  }: {
    value: string;
    onChange: (v: string) => void;
    onRun?: () => void;
    onFormat?: () => void;
    ariaLabel?: string;
    disabled?: boolean;
    themePreference?: string;
    height?: number;
    onRunScopeChange?: (scope: string) => void;
  }) => {
    capturedRunScopeChange = onRunScopeChange;
    return (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            onRun?.();
          }
          if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
            e.preventDefault();
            onFormat?.();
          }
        }}
        aria-label={ariaLabel}
        disabled={disabled}
        data-theme-preference={themePreference}
        data-editor-height={height}
        rows={4}
      />
    );
  },
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({
    theme: "dark",
    resolvedTheme: "dark",
  }),
}));

import { QueryWorkbench } from "@/components/query/query-workbench";
import { QUERY_EDITOR_HEIGHT_STORAGE_KEY } from "@/lib/query-editor-preferences";
import { EMPTY_FILTERS } from "@/lib/query-target-display";
import {
  executeQueryTarget,
  listOwnAIExecutions,
  listQueryExecutions,
  QueryExecuteError,
} from "@/services/query-executions";
import { getQueryTargets } from "@/services/query-targets";
import { getQueryWorkspace, putQueryWorkspace } from "@/services/query-workspace";
import { getSchemaDatabases } from "@/services/query-schema";
import { buildQueryTarget, type DeepPartial } from "@/tests/fixtures/query-targets";
import type {
  QueryExecuteResponse,
  QueryExecutionCursorPage,
} from "@/types/query-execution";
import type { QueryTarget } from "@/types/query-target";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  buildReadyWorkbenchTarget,
  buildTargets,
  col,
  emptyHistory,
  openConnections,
  pageInfoFor,
  renderWorkbench,
} from "./query-workbench-test-helpers";

const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockListQueryExecutions = vi.mocked(listQueryExecutions);
const mockGetQueryTargets = vi.mocked(getQueryTargets);
const mockGetSchemaDatabases = vi.mocked(getSchemaDatabases);

describe("QueryWorkbench", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
  });

  it("renders the SQL editor with dark theme preference", () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    expect(screen.getByLabelText("Statement")).toHaveAttribute(
      "data-theme-preference",
      "dark",
    );
  });

  it("keeps connections available when an expired URL target is unavailable so the user can recover", async () => {
    const user = userEvent.setup();
    const target = buildReadyWorkbenchTarget();
    renderWorkbench([target], enMessages, EMPTY_FILTERS, undefined, null);

    expect(screen.getByText("This query target is unavailable.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open connections" })).toBeInTheDocument();
    expect(screen.queryByText("No query targets match")).toBeNull();
    expect(screen.queryByLabelText("Statement")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Open connections" }));
    await user.click(screen.getByRole("button", { name: target.displayName }));

    await waitFor(() => {
      expect(screen.getByLabelText("Statement")).toBeInTheDocument();
    });
    expect(replace).toHaveBeenLastCalledWith("/query?targetId=30");
  });

  it("keeps the global empty state only for zero targets, because there is no connection to recover with", () => {
    renderWorkbench([], enMessages, EMPTY_FILTERS, undefined, null);

    expect(screen.getByText("No query targets match")).toBeInTheDocument();
    expect(screen.queryByText("This query target is unavailable.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Open connections" })).toBeNull();
    expect(screen.queryByLabelText("Statement")).toBeNull();
  });

  it("localizes unavailable-target guidance in Chinese", () => {
    renderWorkbench([buildReadyWorkbenchTarget()], zhMessages, EMPTY_FILTERS, undefined, null);

    expect(screen.getByText("此查询目标不可用。")).toBeInTheDocument();
    expect(screen.getByText("请选择可用连接以继续。")).toBeInTheDocument();
  });

  it("keeps editor controls readable in dark mode", () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();
    expect(screen.getByLabelText("Statement")).toHaveAttribute(
      "data-theme-preference",
      "dark",
    );
  });

  it("loads stored editor height after hydration", async () => {
    window.localStorage.setItem(QUERY_EDITOR_HEIGHT_STORAGE_KEY, "360");

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByLabelText("Statement")).toHaveAttribute(
        "data-editor-height",
        "360",
      );
    });
  });

  it("ignores invalid stored editor height", async () => {
    window.localStorage.setItem(QUERY_EDITOR_HEIGHT_STORAGE_KEY, "50");

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByLabelText("Statement")).toHaveAttribute(
        "data-editor-height",
        "260",
      );
    });
  });

  it("clamps and persists editor height after resize", async () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    const handle = screen.getByRole("separator", { name: "Resize SQL editor" });
    fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(window, { clientY: 900, pointerId: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });

    await waitFor(() => {
      expect(screen.getByLabelText("Statement")).toHaveAttribute(
        "data-editor-height",
        "640",
      );
    });
    expect(window.localStorage.getItem(QUERY_EDITOR_HEIGHT_STORAGE_KEY)).toBe("640");
  });

  it("uses inline governance instead of a safety education banner for a ready target", () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    expect(screen.getByRole("region", { name: "Governance & access" })).toBeInTheDocument();
    expect(screen.queryByText("Governed query execution")).toBeNull();
  });

  it("renders the active target's facts in the context bar and governance panel", () => {
    renderWorkbench();

    expect(screen.getByText("Analytics ClickHouse Node 01")).toBeInTheDocument();
    expect(screen.getByText("Production")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Governance & access" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Missing read-only credential")).toBeInTheDocument();
    expect(screen.queryAllByText(/^readonlyCredential$/)).toHaveLength(0);
  });

  it("locked target shows one primary blocker, not a row of disabled action buttons", () => {
    renderWorkbench();

    expect(screen.getByText("Blocker")).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: "Run locked" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Explain locked" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save sheet" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Export unavailable" })).toBeNull();
  });

  it("renders an honest locked schema placeholder for a SQL target without schema metadata", async () => {
    mockGetSchemaDatabases.mockClear();
    renderWorkbench();

    // The schema placeholder is now inside the objects pane, which must be opened first.
    fireEvent.click(screen.getByRole("button", { name: "Objects" }));

    // Locked targets must not issue schema requests — show the locked copy instead.
    await waitFor(() => {
      expect(
        screen.getByText(/This target does not support browsing the schema/i),
      ).toBeInTheDocument();
    });
    expect(mockGetSchemaDatabases).not.toHaveBeenCalled();
  });

  it("renders the locked result area with a not-executed state", () => {
    renderWorkbench();

    expect(screen.getByText("Result grid")).toBeInTheDocument();
    expect(screen.getByText("0 rows · not executed")).toBeInTheDocument();
    expect(screen.getByText("Result area is locked")).toBeInTheDocument();
  });

  it("result area exposes only Grid — no JSON/EXPLAIN/Logs/Masking tabs in locked state", () => {
    renderWorkbench();

    expect(screen.getByText("Result grid")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /json/i })).toBeNull();
    expect(screen.queryByRole("tab", { name: /explain/i })).toBeNull();
    expect(screen.queryByRole("tab", { name: /logs/i })).toBeNull();
    expect(screen.queryByRole("tab", { name: /masking/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^json$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^explain$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^logs$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^masking$/i })).toBeNull();
  });

  it("localizes Objects open/close/resize labels in Chinese", async () => {
    const user = userEvent.setup();
    renderWorkbench(buildTargets(), zhMessages);

    // Desktop Objects toggle uses the Chinese objects label.
    expect(screen.getByRole("button", { name: "对象" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "对象" }));
    expect(
      screen.getByRole("complementary", { name: "对象" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "关闭对象面板" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("separator", { name: "调整对象面板大小" }),
    ).toBeInTheDocument();
  });

  it("renders approved Redis hash fields nested under their key in the Objects pane", async () => {
    const redisTarget = buildQueryTarget({
      resourceId: 41,
      displayName: "Approved Redis Worksheet",
      resourceName: "approved-redis-worksheet",
      connectionContext: {
        engine: "redis",
        host: "redis.internal",
        port: 6379,
        clusterName: "Approved Redis Worksheet",
      },
      capability: {
        queryKind: "redis",
        editorMode: "redis",
        languageLabel: "Redis command",
      },
      readiness: "ready",
      availableActions: { run: true },
      schemaPreview: [
        {
          kind: "redis_key",
          name: "demo:order:101",
          children: [
            { kind: "redis_hash_field", name: "region" },
            { kind: "redis_hash_field", name: "status" },
          ],
        },
        { kind: "redis_key", name: "demo:order:note:101" },
      ],
    });
    renderWorkbench([redisTarget]);

    fireEvent.click(screen.getByRole("button", { name: "Objects" }));

    const keys = await screen.findByRole("list", { name: "Approved Redis keys" });
    expect(within(keys).getByText("demo:order:note:101")).toBeInTheDocument();
    const nested = within(keys).getAllByRole("list");
    expect(nested).toHaveLength(1);
    expect(within(nested[0]).getByText("status")).toBeInTheDocument();
    expect(within(nested[0]).getByText("region")).toBeInTheDocument();
    // Only the hash key carries a field list; plain keys stay flat.
    expect(within(nested[0]).queryByText("demo:order:101")).not.toBeInTheDocument();
  });

  it("renders approved MongoDB fields nested under their collection in the Objects pane", async () => {
    const mongoTarget = buildQueryTarget({
      resourceId: 42,
      displayName: "Approved MongoDB Worksheet",
      resourceName: "approved-mongo-worksheet",
      connectionContext: {
        engine: "mongodb",
        host: "mongo.internal",
        port: 27017,
        clusterName: "Approved MongoDB Worksheet",
      },
      capability: {
        queryKind: "mongo",
        editorMode: "mongo",
        languageLabel: "MongoDB find",
      },
      readiness: "ready",
      availableActions: { run: true },
      schemaPreview: [
        {
          kind: "mongo_collection",
          name: "orders",
          children: [
            { kind: "mongo_field", name: "orderNo" },
            { kind: "mongo_field", name: "status" },
          ],
        },
        { kind: "mongo_collection", name: "sessions" },
      ],
    });
    renderWorkbench([mongoTarget]);

    fireEvent.click(screen.getByRole("button", { name: "Objects" }));

    const collections = await screen.findByRole("list", { name: "Approved MongoDB collections" });
    expect(within(collections).getByText("orders")).toBeInTheDocument();
    expect(within(collections).getByText("sessions")).toBeInTheDocument();
    const nested = within(collections).getAllByRole("list");
    expect(nested).toHaveLength(1);
    expect(within(nested[0]).getByText("orderNo")).toBeInTheDocument();
    expect(within(nested[0]).getByText("status")).toBeInTheDocument();
  });

  it("renders query history when that tab is opened", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await user.click(screen.getByRole("tab", { name: /history/i }));
    await waitFor(() => {
      expect(screen.getByText(/No executions yet/i)).toBeInTheDocument();
    });
  });

  it("narrows the target list with search in the connection navigator", async () => {
    const user = userEvent.setup();
    const targets = buildTargets();
    const matches = targets.filter((target) => target.capability.queryKind === "redis");
    mockGetQueryTargets.mockResolvedValue({ items: matches, pageInfo: pageInfoFor(matches) });
    renderWorkbench(targets);
    openConnections();

    expect(
      screen.getByRole("button", { name: "Analytics ClickHouse Node 01" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Payment Redis Cache" }),
    ).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText("Search by name, engine, host…");
    await user.type(searchInput, "redis");

    await waitFor(() => {
      expect(mockGetQueryTargets).toHaveBeenCalledWith(
        expect.objectContaining({ q: "redis" }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(
        screen.getByRole("button", { name: "Payment Redis Cache" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Analytics ClickHouse Node 01" }),
      ).not.toBeInTheDocument();
    });
  });

  it("does not render the removed safety education banner under the zh-CN locale", () => {
    renderWorkbench(buildTargets(), zhMessages);

    expect(screen.queryByText("受治理的查询执行")).toBeNull();
  });

  it("shows the active target name in the navigator and header, never a bare resourceId", () => {
    renderWorkbench();
    openConnections();

    expect(screen.getAllByText(/Analytics ClickHouse Node 01/).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryAllByText(/^22$/)).toHaveLength(0);
  });

  it("renders localized labels in filter triggers, never raw enum values", () => {
    renderWorkbench(
      buildTargets(),
      enMessages,
      { ...EMPTY_FILTERS, queryKind: "sql", readiness: "credential_required" },
    );
    openConnections();

    const queryKindTrigger = screen.getByRole("combobox", { name: "Editor mode" });
    expect(queryKindTrigger).toHaveTextContent("SQL");
    expect(queryKindTrigger).not.toHaveTextContent("sql");

    const readinessTrigger = screen.getByRole("combobox", { name: "Readiness" });
    expect(readinessTrigger).toHaveTextContent("Credential required");
    expect(readinessTrigger).not.toHaveTextContent("credential_required");
  });

  it("renders the readiness trigger label for missing_connection without leaking the raw enum", () => {
    const targets = [
      ...buildTargets(),
      buildQueryTarget({
        resourceId: 99,
        displayName: "Offline Node",
        connectionContext: {
          engine: "mysql",
          host: "",
          port: 0,
          environment: "Production",
          owner: "DBA Team",
          clusterName: "",
        },
        readiness: "missing_connection",
        missingFields: ["host", "port"],
      }),
    ];
    renderWorkbench(
      targets,
      enMessages,
      { ...EMPTY_FILTERS, readiness: "missing_connection" },
    );
    openConnections();

    const readinessTrigger = screen.getByRole("combobox", { name: "Readiness" });
    expect(readinessTrigger).toHaveTextContent("Missing connection");
    expect(readinessTrigger).not.toHaveTextContent("missing_connection");
  });

  it("renders an incomplete-connection label and never :0 for a missing_connection target", () => {
    const target = buildQueryTarget({
      resourceId: 50,
      displayName: "Unconfigured MySQL Node",
      connectionContext: {
        engine: "mysql",
        host: "",
        port: 0,
        environment: "Production",
        owner: "DBA Team",
        clusterName: "",
      },
      readiness: "missing_connection",
      missingFields: ["host", "port"],
    });

    renderWorkbench([target]);

    expect(screen.getByText("Unconfigured MySQL Node")).toBeInTheDocument();
    expect(screen.getByText("Production")).toBeInTheDocument();
    expect(screen.getAllByText("Missing connection").length).toBeGreaterThanOrEqual(1);

    expect(screen.queryAllByText(/:0/)).toHaveLength(0);

    expect(screen.getAllByText(/Missing read-only credential/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText(/^missing_readonly_credential$/)).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Governance & access Details" }));
    expect(screen.getAllByText("Host").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Port").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText(/^host$/)).toHaveLength(0);
    expect(screen.queryAllByText(/^port$/)).toHaveLength(0);
  });
});

/**
 * Phase 37F execution wiring. The workbench may only run when the backend says
 * availableActions.run === true; the request body never carries actorUserId; SQL
 * NULL renders as an explicit marker; controlled backend errors render as
 * distinct states without raw stack traces; history refreshes after the
 * request settles.
 */
describe("QueryWorkbench execution (ready target)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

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

  function renderReady(
    target: QueryTarget = buildReadyTarget(),
    messages: Record<string, unknown> = enMessages,
  ) {
    return render(
      <NextIntlClientProvider locale="en" messages={messages}>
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

  it("keeps Run disabled for a locked target even though the workbench renders", () => {
    const lockedTarget = buildQueryTarget({
      resourceId: 40,
      readiness: "credential_required",
      availableActions: { run: false, explain: false, export: false, saveSheet: false, requestAccess: false },
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[lockedTarget]}
          pageInfo={pageInfoFor([lockedTarget])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("Blocker")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^run$/i })).toBeNull();
    expect(mockListQueryExecutions).not.toHaveBeenCalled();
  });

  it("enables Run for a backend-ready target", () => {
    renderReady();

    expect(screen.getByRole("button", { name: /^run$/i })).toBeEnabled();
  });

  it("describes the resolved run scope on the Run button without changing its name", async () => {
    renderReady();
    const run = screen.getByRole("button", { name: /^run$/i });
    // Accessible name stays "Run" — the scope rides on the tooltip only.
    expect(run).toHaveAttribute("title", "Run");
    expect(run).toHaveAttribute("aria-description", "Run");
    expect(capturedRunScopeChange).toBeTypeOf("function");

    await act(async () => capturedRunScopeChange!("statement"));
    expect(run).toHaveAttribute("title", "Run current statement");

    await act(async () => capturedRunScopeChange!("selection"));
    expect(run).toHaveAttribute("title", "Run selection");

    await act(async () => capturedRunScopeChange!("document"));
    expect(run).toHaveAttribute("title", "Run");
  });

  it("shows only implemented primary actions in the worksheet toolbar", () => {
    renderReady();

    expect(screen.getByRole("button", { name: /^run$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^format$/i })).toBeInTheDocument();
  });

  it("does not show export save sheet or access as primary buttons", () => {
    renderReady();

    expect(screen.queryByRole("button", { name: /explain/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /save sheet/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /export/i })).toBeNull();
  });

  it("clicking Run calls executeQueryTarget once with statement and maxRows", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    expect(mockExecuteQueryTarget).toHaveBeenCalledWith(30, {
      statement: "select 1",
      maxRows: 100,
      pagination: { page: 1, pageSize: 10 },
    }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    // The actor must never appear in the request arguments.
    const callArgs = mockExecuteQueryTarget.mock.calls[0]![1] as Record<string, unknown>;
    expect(callArgs).not.toHaveProperty("actorUserId");
  });


  function buildMongoTarget(): QueryTarget {
    return buildQueryTarget({
      resourceId: 43,
      displayName: "Mongo Worksheet",
      resourceName: "mongo-worksheet",
      connectionContext: {
        engine: "mongodb",
        host: "mongo.internal",
        port: 27017,
        clusterName: "Mongo Worksheet",
      },
      capability: {
        queryKind: "mongo",
        editorMode: "mongo",
        languageLabel: "MongoDB find",
      },
      readiness: "ready",
      availableActions: { run: true, explain: false, export: false, saveSheet: false },
      schemaPreview: [],
    });
  }

  it("runs a Mongo worksheet with an empty statement, sends maxRows and no pagination, and hides the SQL format control", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        columns: [col("orderNo", "bson", true), col("status", "bson", true)],
        rows: [[100, "open"]],
        rowCount: 1,
        limitApplied: 50,
      }),
    );
    renderReady(buildMongoTarget());

    // Mongo keeps the plain-text editor with an empty default and no SQL
    // formatting, but retains the max-rows control Redis hides.
    const statementBox = screen.getByRole("textbox", { name: /statement/i });
    expect(statementBox).toHaveValue("");
    expect(screen.queryByRole("button", { name: /^format$/i })).toBeNull();
    expect(screen.getByLabelText("Max rows")).toBeInTheDocument();

    statementBox.focus();
    await user.paste('db.orders.find({"status": "open"})');
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    const callArgs = mockExecuteQueryTarget.mock.calls[0]![1] as Record<string, unknown>;
    expect(callArgs).toMatchObject({ statement: 'db.orders.find({"status": "open"})', maxRows: 100 });
    expect(callArgs).not.toHaveProperty("pagination");
  });

  it("renders the existing cell truncation badge on a truncated Mongo cell", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        columns: [col("orderNo", "bson", true), col("note", "bson", true)],
        rows: [[2000000, null]],
        rowCount: 1,
        cellTruncated: [[false, true]],
      }),
    );
    renderReady(buildMongoTarget());

    const pasteBox = screen.getByRole("textbox", { name: /statement/i });
    pasteBox.focus();
    await user.paste('db.orders.find({"orderNo": 2000000})');
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    expect(await screen.findByTestId("cell-truncated-badge")).toBeInTheDocument();
    expect(screen.getByText("NULL")).toBeInTheDocument();
  });

  it("shows the index-required copy and clears the grid on 400 query_index_required", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        columns: [col("status", "bson", true)],
        rows: [["open"]],
        rowCount: 1,
      }),
    );
    renderReady(buildMongoTarget());

    const runBox = screen.getByRole("textbox", { name: /statement/i });
    runBox.focus();
    await user.paste('db.orders.find({"status": "open"})');
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    expect(screen.getByText("open")).toBeInTheDocument();

    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(400, "query_index_required", "filter must hit an index"),
    );
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    expect(
      await screen.findByText(/This query must use an index\. Filter or sort on an indexed field\./i),
    ).toBeInTheDocument();
    // The refused run leaves no stale rows behind.
    expect(screen.queryByText("open")).not.toBeInTheDocument();
    expect(screen.queryByText(/filter must hit an index/)).not.toBeInTheDocument();
  });

  it("disables Run while a request is pending and does not double-submit", async () => {
    const user = userEvent.setup();
    let resolveExecute!: (value: QueryExecuteResponse) => void;
    mockExecuteQueryTarget.mockImplementationOnce(
      () => new Promise<QueryExecuteResponse>((resolve) => {
        resolveExecute = resolve;
      }),
    );
    renderReady();

    const runButton = screen.getByRole("button", { name: /^run$/i });
    await user.click(runButton);

    // While the request is in flight, Run is disabled — the disabled control is
    // the primary guard against a second submission.
    expect(runButton).toBeDisabled();
    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);

    resolveExecute(buildExecuteResponse());
    await waitFor(() => expect(runButton).toBeEnabled());
    // Settling the request did not trigger a second execution.
    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
  });

  it("renders columns, rows, rowCount, duration, limit, and truncation on success", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    // Column headers from the backend response.
    expect(screen.getByRole("columnheader", { name: "id" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "name" })).toBeInTheDocument();
    // A real row value, never a bare resourceId.
    expect(screen.getByText("orders-api")).toBeInTheDocument();
    // Row count, duration, applied limit all surface.
    expect(screen.getByText(/2 rows/)).toBeInTheDocument();
    expect(screen.getByText(/18 ms/)).toBeInTheDocument();
    expect(screen.getByText(/Limit 100/)).toBeInTheDocument();
    // Not truncated, so the truncation flag must be absent.
    expect(screen.queryByText(/truncated/i)).toBeNull();
  });

  it("renders a SQL NULL cell as an explicit marker, never 0 or undefined", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(
      buildExecuteResponse({
        columns: [col("v", "INT", true)],
        rows: [[null], [7]],
        rowCount: 2,
      }),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    // Exactly one NULL marker (one null cell), rendered as localized text.
    expect(screen.getAllByText("NULL")).toHaveLength(1);
    // The null cell must never coerce to a numeric 0 or the string "undefined".
    expect(screen.queryByText("undefined")).toBeNull();
  });

  it("renders a governance/policy error on 403 query_not_allowed", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(403, "query_not_allowed", "target is not enabled"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    expect(screen.getByText(/Execution not allowed/)).toBeInTheDocument();
    expect(screen.queryByText(/target is not enabled/)).not.toBeInTheDocument();
    expect(screen.queryByText(/query_not_allowed/)).not.toBeInTheDocument();
  });

  it("renders a SQL guard error on 400 validation_failed", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(400, "validation_failed", "only a single SELECT statement is allowed"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    expect(screen.getByText(/blocked by the SQL guard/i)).toBeInTheDocument();
    expect(screen.queryByText(/only a single SELECT statement is allowed/)).not.toBeInTheDocument();
  });

  it("renders a timeout state on 408 query_timeout", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(408, "query_timeout", "execution exceeded the timeout"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    expect(screen.getByText(/timed out/i)).toBeInTheDocument();
  });

  it("renders a backend failure state on 502 query_backend_error", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(502, "query_backend_error", "target database rejected the connection"),
    );
    renderReady();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    expect(screen.getByText(/target database error/i)).toBeInTheDocument();
  });

  it("refreshes history after the execution settles", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce(buildExecuteResponse());
    renderReady();

    // Initial mount must not fire target-switch history work.
    expect(mockListQueryExecutions).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    // After the execution settles, history is refreshed once.
    await waitFor(() => expect(mockListQueryExecutions).toHaveBeenCalledTimes(1));
    expect(mockListQueryExecutions).toHaveBeenLastCalledWith(30, { pageSize: 20 });
  });
});

/**
 * Phase 38I: initial mount must keep a single worksheet. targetSelectionVersion
 * starts at 0 and must not be treated as a user-initiated target switch.
 */
describe("QueryWorkbench initial worksheet mount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  function worksheetTabs() {
    // Worksheet name tabs live in the tablist that also has the "+ Add worksheet" control.
    return screen.getAllByRole("tab").filter((tab) =>
      /worksheet\s+\d+/i.test(tab.textContent ?? ""),
    );
  }

  it("REGRESSION: initial load has exactly one worksheet (Worksheet 1)", () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    const tabs = worksheetTabs();
    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toHaveAccessibleName(/worksheet 1/i);
    expect(screen.queryByRole("tab", { name: /worksheet 2/i })).toBeNull();
  });

  it("REGRESSION: initial mount does not trigger target-switch history fetch", async () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    // Allow effects to flush; mount must not append a worksheet or fetch history.
    await act(async () => {
      await Promise.resolve();
    });

    expect(worksheetTabs()).toHaveLength(1);
    expect(mockListQueryExecutions).not.toHaveBeenCalled();
  });

  it("REGRESSION: navigator target switch creates exactly one new worksheet and activates it", async () => {
    const user = userEvent.setup();
    const targets = [
      buildReadyWorkbenchTarget(),
      buildQueryTarget({
        resourceId: 31,
        displayName: "Staging MySQL",
        resourceName: "staging-mysql",
        readiness: "ready",
        availableActions: {
          run: true,
          explain: false,
          export: false,
          saveSheet: false,
          requestAccess: false,
        },
        governance: {
          executionEnabled: true,
          credentialState: "configured_readonly_credential",
          auditRequired: true,
          safetyState: "readonly_sandbox_enabled",
          safetyNote: "Read-only sandbox is enabled.",
          policyNotes: [],
        },
      }),
    ];

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={targets}
          pageInfo={pageInfoFor(targets)}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    expect(worksheetTabs()).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /worksheet 1/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    openConnections();
    await user.click(screen.getByRole("button", { name: "Staging MySQL" }));

    await waitFor(() => {
      expect(worksheetTabs()).toHaveLength(2);
    });
    expect(screen.getByRole("tab", { name: /worksheet 1/i })).toBeInTheDocument();
    const worksheet2 = screen.getByRole("tab", { name: /worksheet 2/i });
    expect(worksheet2).toHaveAttribute("aria-selected", "true");
    // History must not fetch on target-switch worksheet creation — only on first
    // History tab open (or after a run). Prior worksheet remains intact.
    expect(mockListQueryExecutions).not.toHaveBeenCalled();
    await user.click(screen.getByRole("tab", { name: /query history/i }));
    await waitFor(() => {
      expect(mockListQueryExecutions).toHaveBeenCalledWith(31, { pageSize: 20 });
    });
    expect(mockListQueryExecutions).toHaveBeenCalledTimes(1);
  });
});

/**
 * Phase 37F stale-state ownership. Execution results, errors, and history must
 * belong strictly to the currently selected target. When the user switches
 * targets while a prior target's execute or history request is still in flight,
 * that settling promise must never write back into the new target's UI.
 *
 * The execute/history guards below are protected by BOTH the editor remount
 * (key on resourceId) AND the in-shell stale-target guard — removing either one
 * alone keeps them green. The statement-reset case is protected only by the
 * remount, so it fails if the key is ever removed.
 */
describe("QueryWorkbench target switching (ready targets)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const TARGET_A_ID = 30;
  const TARGET_B_ID = 31;

  function readyTarget(overrides: DeepPartial<QueryTarget>): QueryTarget {
    return buildQueryTarget({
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
      capability: { queryKind: "sql", editorMode: "sql", languageLabel: "SQL" },
      ...overrides,
    });
  }

  function buildSwitchTargets(): QueryTarget[] {
    return [
      readyTarget({
        resourceId: TARGET_A_ID,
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
      }),
      readyTarget({
        resourceId: TARGET_B_ID,
        displayName: "Staging MySQL",
        resourceName: "staging-mysql",
        connectionContext: {
          engine: "mysql",
          host: "staging-mysql.internal",
          port: 3306,
          environment: "Staging",
          owner: "Platform",
          clusterName: "",
        },
      }),
    ];
  }

  function executeResponseForA(): QueryExecuteResponse {
    return {
      executionId: 1001,
      status: "success",
      targetResourceId: TARGET_A_ID,
      engine: "mysql",
      columns: [
        col("id", "BIGINT", false),
        col("service", "VARCHAR", true),
      ],
      rows: [[1, "orders-api"]],
      rowCount: 1,
      truncated: false,
      durationMs: 12,
      limitApplied: 100,
      executedAt: "2026-06-22T08:30:00Z",
      cellTruncated: [[false,false]],
    };
  }

  function historyForA(): QueryExecutionCursorPage {
    return {
      items: [
        {
          id: 9001,
          targetResourceId: TARGET_A_ID,
          actor: { displayName: "Chen Hao" },
          engine: "mysql",
          kind: "execution",
          clientExecutionId: null,
          database: "",
          schema: "",
          statementDigest: "digest-analytics",
          statementPreview: "select * from analytics_log",
          canRestore: false,
          status: "success",
          rowCount: 42,
          durationMs: 9,
          errorCode: "",
          errorMessage: "",
          createdAt: "2026-06-22T08:00:00Z",
        },
      ],
      nextCursor: null,
    };
  }

  function renderWithTargets(targets: QueryTarget[] = buildSwitchTargets()) {
    return render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={targets}
          pageInfo={pageInfoFor(targets)}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );
  }

  async function pickTarget(
    user: ReturnType<typeof userEvent.setup>,
    name: RegExp,
  ): Promise<void> {
    openConnections();
    await user.click(await screen.findByRole("button", { name }));
  }

  it("does not render target A's execute result under target B when A's request settles after the switch", async () => {
    const user = userEvent.setup();
    let resolveExecuteA!: (value: QueryExecuteResponse) => void;
    mockExecuteQueryTarget.mockImplementationOnce(
      () =>
        new Promise<QueryExecuteResponse>((resolve) => {
          resolveExecuteA = resolve;
        }),
    );
    mockListQueryExecutions.mockResolvedValue(emptyHistory());

    renderWithTargets();

    // A is active (first target). Start its execution; the request stays pending.
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    // Switch to target B before A's request settles.
    await pickTarget(user, /Staging MySQL/);

    // A's long-pending request now resolves. Its result must never render under B.
    resolveExecuteA(executeResponseForA());

    // B has not been executed → the not-executed marker, never A's rows.
    await waitFor(() => {
      expect(screen.getByText("0 rows · not executed")).toBeInTheDocument();
    });
    expect(screen.queryByText("orders-api")).toBeNull();
  });

  it("does not leak target A's history into target B while B's history is loading", async () => {
    const user = userEvent.setup();
    let resolveBHistory!: (value: QueryExecutionCursorPage) => void;
    mockListQueryExecutions.mockImplementation((resourceId: number) => {
      if (resourceId === TARGET_A_ID) return Promise.resolve(historyForA());
      return new Promise<QueryExecutionCursorPage>((resolve) => {
        resolveBHistory = resolve;
      });
    });

    renderWithTargets();

    // Switch to B (creates a worksheet + starts B's history load). Open history
    // while B is still pending — A's history must never appear.
    await pickTarget(user, /Staging MySQL/);
    await user.click(screen.getByRole("tab", { name: /query history/i }));

    // B is loading → loading marker, never A's statement preview.
    await waitFor(() => {
      expect(screen.getByText("Loading history…")).toBeInTheDocument();
    });
    expect(screen.queryByText("select * from analytics_log")).toBeNull();

    // When B's history settles empty, A's history still must not appear.
    resolveBHistory(emptyHistory());
    await waitFor(() => {
      expect(screen.getByText("No executions yet")).toBeInTheDocument();
    });
    expect(screen.queryByText("select * from analytics_log")).toBeNull();
  });

  it("does not leak target A's history into target B when B's history fails to load", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockImplementation((resourceId: number) => {
      if (resourceId === TARGET_A_ID) return Promise.resolve(historyForA());
      return Promise.reject(new Error("history unavailable"));
    });

    renderWithTargets();

    await pickTarget(user, /Staging MySQL/);
    await user.click(screen.getByRole("tab", { name: /query history/i }));

    // B's load failed → localized error + retry, never A's statement preview.
    await waitFor(() => {
      expect(screen.getByText("Could not load execution history")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText("select * from analytics_log")).toBeNull();
  });

  it("creates a new worksheet with default statement when switching targets", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());

    renderWithTargets();

    // A is active. Edit the statement away from the default seed.
    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select 2 from a");
    expect(statement).toHaveValue("select 2 from a");

    // Phase 38I: switching targets creates a new worksheet with the default statement,
    // preserving the original worksheet's SQL, result, and history.
    await pickTarget(user, /Staging MySQL/);

    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select 1");
  });

  function chooseFile(user: ReturnType<typeof userEvent.setup>) {
    return user.click(screen.getByRole("button", { name: "Open SQL file" }));
  }

  it("imports a SQL file as plain text without running or overwriting the source worksheet", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockClear();
    renderWithTargets();
    const draft = "-- <strong>literal</strong>\nselect 2";
    const file = new File([draft], "untrusted.sql", { type: "text/html" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(draft).buffer });
    await waitFor(() => expect(screen.getByRole("button", { name: "Open SQL file" })).toBeEnabled());
    await chooseFile(user);
    fireEvent.change(screen.getByTestId("worksheet-sql-file"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(draft));
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
    expect(screen.queryByText("untrusted.sql")).toBeNull();
    await user.click(screen.getByRole("tab", { name: /^Worksheet 1$/ }));
    expect(screen.queryByText("Opened in a new worksheet. Nothing was run.")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select 1");
  });

  it("imports an AI SQL handoff into a new worksheet on the recorded PostgreSQL connection", async () => {
    const user = userEvent.setup();
    const pg = buildSwitchTargets()[0]!;
    pg.connectionContext.engine = "postgresql";
    pg.connections = ["first", "orders"].map((database) => ({ database, defaultSchema: "public", enabled: true, environmentPolicy: "non_prod_only", runtime: "secret_resolved" }));
    vi.mocked(listOwnAIExecutions).mockResolvedValue({ items: [{
      executionId: "91", targetId: pg.resourceId, targetName: pg.displayName, engine: "postgresql",
      database: "orders", schema: "app", principal: "Alice MCP", status: "success", rowCount: 2, createdAt: "2026-11-30T12:00:00Z",
    }] });
    mockExecuteQueryTarget.mockClear();
    renderWithTargets([pg]);
    await user.click(await screen.findByRole("button", { name: "My AI queries" }));
    const dialog = within(await screen.findByRole("dialog", { name: "My AI queries" }));
    await user.click(await dialog.findByRole("button", { name: "91" }));
    await user.click(await dialog.findByRole("button", { name: "Import SQL handoff" }));
    const sql = "SELECT id FROM app.orders";
    const file = new File([sql], "query-91.sql");
    Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(sql).buffer });
    fireEvent.change(screen.getByTestId("worksheet-sql-file"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(sql));
    await waitFor(() => expect(vi.mocked(putQueryWorkspace).mock.calls.some(([, worksheets]) => worksheets.some((ws) =>
      ws.statement === sql && ws.targetResourceId === pg.resourceId && ws.activeDatabase === "orders" && ws.activeSchema === "app"))).toBe(true));
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("ignores a delayed SQL file import after switching targets", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockClear();
    renderWithTargets();
    const sql = "select 99";
    let deliver!: (data: ArrayBuffer) => void;
    const file = new File([sql], "delayed.sql");
    Object.defineProperty(file, "arrayBuffer", { value: () => new Promise<ArrayBuffer>((resolve) => { deliver = resolve; }) });
    await waitFor(() => expect(screen.getByRole("button", { name: "Open SQL file" })).toBeEnabled());
    await chooseFile(user);
    fireEvent.change(screen.getByTestId("worksheet-sql-file"), { target: { files: [file] } });
    await pickTarget(user, /Staging MySQL/);
    await user.click(screen.getByRole("tab", { name: /^Worksheet 1$/ }));
    await act(async () => deliver(new TextEncoder().encode(sql).buffer));
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue("select 1");
    expect(screen.getByText("The worksheet or workspace changed. Open the file again in the intended worksheet.")).toBeVisible();
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("does not open or save a SQL file that would exceed the workspace limit", async () => {
    const user = userEvent.setup();
    vi.mocked(putQueryWorkspace).mockClear();
    const large = "<>&".repeat(5461);
    vi.mocked(getQueryWorkspace).mockResolvedValueOnce({
      version: 1, updatedAt: "2026-08-30T00:00:00Z",
      worksheets: [1, 2].map((n) => ({ id: `existing-${n}`, name: `Existing ${n}`, targetResourceId: TARGET_A_ID, activeDatabase: null, statement: large })),
    });
    renderWithTargets();
    const file = new File([large], "capacity.sql");
    Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(large).buffer });
    await waitFor(() => expect(screen.getByRole("button", { name: "Open SQL file" })).toBeEnabled());
    await chooseFile(user);
    fireEvent.change(screen.getByTestId("worksheet-sql-file"), { target: { files: [file] } });
    await expect(screen.findByText("The workspace would exceed its save limits. Shorten or close an existing draft first.")).resolves.toBeVisible();
    expect(within(screen.getByRole("tablist", { name: "Worksheet" })).getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByRole("textbox", { name: /statement/i })).toHaveValue(large);
    expect(putQueryWorkspace).not.toHaveBeenCalled();
  });
});

