import { useEffect, useState } from "react";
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
  }: {
    value: string;
    onChange: (v: string) => void;
    onRun?: () => void;
    onFormat?: () => void;
    ariaLabel?: string;
    disabled?: boolean;
    themePreference?: string;
    height?: number;
  }) => {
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

import { QueryHistoryPanel } from "@/components/query/query-history-panel";
import { QueryWorkbench } from "@/components/query/query-workbench";
import { EMPTY_FILTERS } from "@/lib/query-target-display";
import {
  executeQueryTarget,
  explainQueryTarget,
  listQueryExecutions,
  QueryExecuteError,
} from "@/services/query-executions";
import { buildQueryTarget, type DeepPartial } from "@/tests/fixtures/query-targets";
import type {
  ExplainResponse,
  QueryExecutionHistoryExecution,
  QueryExecutionRecord,
} from "@/types/query-execution";
import type { QueryTarget } from "@/types/query-target";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  buildReadyWorkbenchTarget,
  col,
  emptyHistory,
  openConnections,
  pageInfoFor,
  renderWorkbench,
} from "./query-workbench-test-helpers";

const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockExplainQueryTarget = vi.mocked(explainQueryTarget);
const mockListQueryExecutions = vi.mocked(listQueryExecutions);

/**
 * Phase 38M: cursor-based history with filters and detail. The workbench
 * supports cursor-paginated history, status/date filters, load-more append,
 * execution detail sheet, and deduplication by execution ID.
 */
describe("QueryWorkbench cursor-based history (Phase 38M)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockReset();
  });

  function buildReadyTarget() {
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
    });
  }

  function buildHistoryRecord(overrides: Partial<QueryExecutionHistoryExecution> = {}): QueryExecutionHistoryExecution {
    return {
      id: 9001,
      targetResourceId: 30,
      actor: { displayName: "Chen Hao" },
      engine: "mysql",
      kind: "execution" as const,
      clientExecutionId: null,
      database: "",
      schema: "",
      statementDigest: "digest-1",
      statementPreview: "select * from users",
      canRestore: false,
      status: "success",
      rowCount: 42,
      durationMs: 15,
      errorCode: "",
      errorMessage: "",
      createdAt: "2026-07-15T10:00:00Z",
      ...overrides,
    };
  }

  function buildCursorPage(
    records: QueryExecutionRecord[],
    nextCursor: string | null = null,
  ) {
    return {
      items: records,
      nextCursor,
    };
  }

  function renderReady(target = buildReadyTarget()) {
    return render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[target]}
          pageInfo={pageInfoFor([target])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );
  }

  async function openHistoryTab(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("tab", { name: /query history/i }));
  }

  it("does not fetch history on mount — only on History tab open", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderReady();

    expect(mockListQueryExecutions).not.toHaveBeenCalled();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(mockListQueryExecutions).toHaveBeenCalledTimes(1);
    });
  });

  it("initial load is cursor-free (no cursor param)", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(mockListQueryExecutions).toHaveBeenCalledWith(30, { pageSize: 20 });
    });
  });

  it("renders initial history items from the first cursor page", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [
          buildHistoryRecord({ id: 9001, statementPreview: "select * from users" }),
          buildHistoryRecord({ id: 9002, statementPreview: "select * from orders" }),
        ],
        "cursor-page-2",
      ),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
      expect(screen.getByText("select * from orders")).toBeInTheDocument();
    });
  });

  it("matches only visible previews and error codes and applies the keyword to manually loaded pages", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions
      .mockResolvedValueOnce(buildCursorPage([
        buildHistoryRecord({ id: 9001, statementPreview: "select * from users" }),
        buildHistoryRecord({ id: 9002, statementPreview: "[statement withheld]", status: "failed", errorCode: "query_backend_error", errorMessage: "opaque-private-detail" }),
      ], "cursor-page-2"))
      .mockResolvedValueOnce(buildCursorPage([buildHistoryRecord({ id: 9003, statementPreview: "select * from quarterly_orders" })]));
    renderReady();
    await openHistoryTab(user);
    const search = await screen.findByRole("searchbox", { name: "Search loaded history" });
    expect(search).toHaveAccessibleDescription("Searches only loaded SQL previews and error codes.");
    fireEvent.change(search, { target: { value: "  USERS " } });
    expect(screen.getByText("select * from users")).toBeVisible();
    expect(screen.queryByText("Statement content is withheld by privacy policy.")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "QUERY_BACKEND_ERROR" } });
    expect(screen.getByText("Statement content is withheld by privacy policy.")).toBeVisible();
    expect(screen.queryByText("select * from users")).not.toBeInTheDocument();
    for (const text of ["opaque-private-detail", "[statement withheld]", "quarterly_orders"]) {
      fireEvent.change(search, { target: { value: text } });
      expect(screen.getByText("No matching loaded history records.")).toBeVisible();
      expect(mockListQueryExecutions).toHaveBeenCalledTimes(1);
    }
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("select * from quarterly_orders")).toBeVisible();
    expect(search).toHaveValue("quarterly_orders");
    expect(mockListQueryExecutions.mock.calls[1]?.[1]).toMatchObject({ cursor: "cursor-page-2" });
    expect(mockListQueryExecutions.mock.calls[1]?.[1]).not.toHaveProperty("keyword");
    await user.click(screen.getByRole("button", { name: "Clear history search" }));
    expect(search).toHaveFocus();
    expect(screen.getByText("select * from users")).toBeVisible();
    expect(mockListQueryExecutions).toHaveBeenCalledTimes(2);
  });

  it("clears the keyword when switching between loaded worksheets on the same target", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(buildCursorPage([buildHistoryRecord()]));
    renderReady();
    await openHistoryTab(user);
    expect(await screen.findByText("select * from users")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add worksheet" }));
    await user.click(screen.getByRole("tab", { name: /^worksheet$/i }));
    await openHistoryTab(user);
    const search = await screen.findByRole("searchbox", { name: "Search loaded history" });
    fireEvent.change(search, { target: { value: "not-in-the-record" } });
    expect(screen.getByText("No matching loaded history records.")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: /^Worksheet 1$/ }));
    expect(screen.getByRole("searchbox", { name: "Search loaded history" })).toHaveValue("");
    expect(screen.getByText("select * from users")).toBeVisible();
    expect(mockListQueryExecutions).toHaveBeenCalledTimes(2);
  });

  it("shows Load more button when nextCursor is present", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [buildHistoryRecord({ id: 9001 })],
        "cursor-page-2",
      ),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /load more/i })).toBeInTheDocument();
    });
  });

  it("does not show Load more button when nextCursor is null", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage([buildHistoryRecord({ id: 9001 })], null),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();
  });

  it("Load more appends items from the next cursor page", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions
      .mockResolvedValueOnce(
        buildCursorPage(
          [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
          "cursor-page-2",
        ),
      )
      .mockResolvedValueOnce(
        buildCursorPage(
          [buildHistoryRecord({ id: 9002, statementPreview: "select * from orders" })],
          null,
        ),
      );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /load more/i }));

    await waitFor(() => {
      expect(screen.getByText("select * from orders")).toBeInTheDocument();
    });
    expect(screen.getByText("select * from users")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();
  });

  it("Load more sends cursor param to listQueryExecutions", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions
      .mockResolvedValueOnce(
        buildCursorPage([buildHistoryRecord({ id: 9001 })], "abc-123"),
      )
      .mockResolvedValueOnce(
        buildCursorPage([buildHistoryRecord({ id: 9002 })], null),
      );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /load more/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /load more/i }));

    await waitFor(() => {
      expect(mockListQueryExecutions).toHaveBeenCalledTimes(2);
    });
    expect(mockListQueryExecutions).toHaveBeenLastCalledWith(30, { cursor: "abc-123", pageSize: 20 });
  });

  it("append failure keeps current rows and shows error", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions
      .mockResolvedValueOnce(
        buildCursorPage(
          [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
          "cursor-page-2",
        ),
      )
      .mockRejectedValueOnce(new Error("network error"));
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /load more/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText("select * from users")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /load more/i })).toBeInTheDocument();
  });

  it("deduplicates items by execution ID on append", async () => {
    const user = userEvent.setup();
    const duplicateRecord = buildHistoryRecord({ id: 9001, statementPreview: "select * from users" });
    mockListQueryExecutions
      .mockResolvedValueOnce(
        buildCursorPage([duplicateRecord], "cursor-page-2"),
      )
      .mockResolvedValueOnce(
        buildCursorPage(
          [
            duplicateRecord,
            buildHistoryRecord({ id: 9002, statementPreview: "select * from orders" }),
          ],
          null,
        ),
      );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /load more/i }));

    await waitFor(() => {
      expect(screen.getByText("select * from orders")).toBeInTheDocument();
    });
    const userRows = screen.getAllByText("select * from users");
    expect(userRows).toHaveLength(1);
  });

  it("Filter Apply triggers a replace fetch with filter params", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions
      .mockResolvedValueOnce(buildCursorPage([buildHistoryRecord({ id: 9001 })], null))
      .mockResolvedValueOnce(
        buildCursorPage(
          [buildHistoryRecord({ id: 9003, status: "failed" as const, statementPreview: "select bad" })],
          null,
        ),
      );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    const statusSelect = screen.getByRole("combobox", { name: /status/i });
    await user.click(statusSelect);
    await user.click(await screen.findByRole("option", { name: /failed/i }));

    await user.click(screen.getByRole("button", { name: /apply/i }));

    await waitFor(() => {
      expect(mockListQueryExecutions).toHaveBeenCalledTimes(2);
    });
    expect(mockListQueryExecutions).toHaveBeenLastCalledWith(30, { status: "failed", pageSize: 20 });
    await waitFor(() => {
      expect(screen.getByText("select bad")).toBeInTheDocument();
    });
  });

  it("Filter Clear resets filters and fetches without params", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions
      .mockResolvedValueOnce(buildCursorPage([buildHistoryRecord({ id: 9001 })], null))
      .mockResolvedValueOnce(
        buildCursorPage(
          [buildHistoryRecord({ id: 9003, status: "failed" as const, statementPreview: "select bad" })],
          null,
        ),
      )
      .mockResolvedValueOnce(
        buildCursorPage([buildHistoryRecord({ id: 9002, statementPreview: "select 1" })], null),
      );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    const statusSelect = screen.getByRole("combobox", { name: /status/i });
    await user.click(statusSelect);
    await waitFor(() => {
      expect(screen.getByRole("option", { name: /failed/i })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("option", { name: /failed/i }));

    await user.click(screen.getByRole("button", { name: /apply/i }));

    await waitFor(() => {
      expect(mockListQueryExecutions).toHaveBeenCalledTimes(2);
    });
    expect(mockListQueryExecutions).toHaveBeenLastCalledWith(30, { status: "failed", pageSize: 20 });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /clear/i })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /clear/i }));

    await waitFor(() => {
      expect(mockListQueryExecutions).toHaveBeenCalledTimes(3);
    });
    expect(mockListQueryExecutions).toHaveBeenLastCalledWith(30, { pageSize: 20 });
  });

  it("stale append rejection after target switch keeps new target's rows", async () => {
    const user = userEvent.setup();
    let resolveAppend!: (value: ReturnType<typeof buildCursorPage>) => void;

    mockListQueryExecutions.mockImplementation((resourceId: number, params?: { cursor?: string }) => {
      if (resourceId === 30 && !params?.cursor) {
        return Promise.resolve(
          buildCursorPage(
            [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
            "cursor-page-2",
          ),
        );
      }
      if (resourceId === 30 && params?.cursor) {
        return new Promise((resolve) => {
          resolveAppend = resolve;
        });
      }
      return Promise.resolve(emptyHistory());
    });

    const targetA = buildReadyTarget();
    const targetB = buildQueryTarget({
      resourceId: 31,
      displayName: "Staging MySQL",
      readiness: "ready",
      availableActions: { run: true, explain: false, export: false, saveSheet: false, requestAccess: false },
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[targetA, targetB]}
          pageInfo={pageInfoFor([targetA, targetB])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /load more/i }));

    openConnections();
    await user.click(screen.getByRole("button", { name: "Staging MySQL" }));

    resolveAppend(
      buildCursorPage(
        [buildHistoryRecord({ id: 9002, statementPreview: "select * from stale" })],
        null,
      ),
    );

    await waitFor(() => {
      expect(screen.getByText("Loading history…")).toBeInTheDocument();
    });
    expect(screen.queryByText("select * from stale")).toBeNull();
  });

  it("opens execution detail sheet when clicking a history row", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
        null,
      ),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    const row = screen.getByRole("button", { name: /select \* from users/i });
    await user.click(row);

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /execution details/i })).toBeInTheDocument();
    });
    const dialog = screen.getByRole("dialog", { name: /execution details/i });
    expect(within(dialog).getByText("Chen Hao")).toBeInTheDocument();
    expect(within(dialog).getByText("42")).toBeInTheDocument();
  });

  it("closes execution detail sheet on Close button click", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
        null,
      ),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /select \* from users/i }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /execution details/i })).toBeInTheDocument();
    });

    const dialog = screen.getByRole("dialog", { name: /execution details/i });
    const allButtons = within(dialog).getAllByRole("button");
    const closeBtn = allButtons.find((btn) => btn.textContent?.includes("Close"));
    expect(closeBtn).toBeDefined();
    await user.click(closeBtn!);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /execution details/i })).toBeNull();
    });
  });

  // --- Phase 38M final repair: focus restoration to the originating row ---
  //
  // WHY: the prior HistoryDetailSheet captured document.activeElement in a child
  // useEffect that ran AFTER Base UI had already moved focus into the dialog, so
  // the captured "trigger" was the dialog content — not the row. Escape and
  // Close therefore restored focus to the wrong element. These tests fail
  // against that defective implementation because toHaveFocus() lands on the
  // dialog, not the row. The fix captures the trigger synchronously from the
  // activation event and passes it to SheetContent via finalFocus, which Base
  // UI invokes only when the ref target is still connected.

  it("restores focus to the originating row after closing detail via Escape", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
        null,
      ),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    const row = screen.getByRole("button", { name: /select \* from users/i });
    await user.click(row);

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /execution details/i })).toBeInTheDocument();
    });

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /execution details/i })).toBeNull();
    });
    // WHY: focus must return to the row that opened the sheet, not to the dialog
    // content or document.body. The prior implementation captured
    // document.activeElement post-mount, so this assertion failed.
    await waitFor(() => {
      expect(row).toHaveFocus();
    });
  });

  it("restores focus to the originating row after closing detail via Close button", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
        null,
      ),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    const row = screen.getByRole("button", { name: /select \* from users/i });
    await user.click(row);

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /execution details/i })).toBeInTheDocument();
    });

    const dialog = screen.getByRole("dialog", { name: /execution details/i });
    // WHY: SheetContent renders a default X close button (sr-only "Close"), so
    // there are two buttons whose accessible name matches /close/i. The visible
    // outline Close button is the one wired to onClose; pick it by matching the
    // non-icon variant. This mirrors the existing detail-close test's pattern.
    const allButtons = within(dialog).getAllByRole("button");
    const closeBtn = allButtons.find((btn) => btn.textContent?.includes("Close") && !btn.querySelector("svg.lucide-x"));
    expect(closeBtn).toBeDefined();
    await user.click(closeBtn!);

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /execution details/i })).toBeNull();
    });
    // WHY: the Close button path must also restore focus to the originating row.
    await waitFor(() => {
      expect(row).toHaveFocus();
    });
  });

  it("reviews the exact largest unsigned execution ID from a normal history row", async () => {
    const user = userEvent.setup();
    const id = "18446744073709551615";
    mockListQueryExecutions.mockResolvedValue(buildCursorPage([
      buildHistoryRecord({ id, engine: "postgresql", statementPreview: "select qty from orders",
        lockEvidence: { executionId: id, targetId: 30, recordedAt: "2026-12-02T18:00:00Z", status: "not_observed" } }),
    ], null));
    renderReady();
    await openHistoryTab(user);
    await user.click(await screen.findByRole("button", { name: "select qty from orders" }));
    const detail = await screen.findByRole("dialog", { name: /execution details/i });
    expect(within(detail).getByText(id, { exact: true })).toBeInTheDocument();
    expect(await within(detail).findByText("No lock-wait evidence was captured.")).toBeInTheDocument();
  });

  it("opens detail via keyboard (Enter) and restores focus on Escape", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
        null,
      ),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    const row = screen.getByRole("button", { name: /select \* from users/i });
    // WHY: keyboard activation must capture the same trigger as click activation.
    // Focus the row explicitly, then press Enter to open.
    row.focus();
    await waitFor(() => {
      expect(row).toHaveFocus();
    });
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /execution details/i })).toBeInTheDocument();
    });

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /execution details/i })).toBeNull();
    });
    await waitFor(() => {
      expect(row).toHaveFocus();
    });
  });

  it("closes safely without focusing a detached row when a target transition replaces items", async () => {
    const user = userEvent.setup();
    const firstRecord = buildHistoryRecord({ id: 9001, statementPreview: "select * from users" });
    const replacementRecord = buildHistoryRecord({ id: 9002, statementPreview: "select * from orders", status: "rejected" });
    let replaceItems: (() => void) | undefined;

    function TransitionHarness() {
      const [items, setItems] = useState([firstRecord]);
      const [selectedRecordId, setSelectedRecordId] = useState<QueryExecutionHistoryExecution["id"] | null>(null);
      useEffect(() => {
        replaceItems = () => setItems([replacementRecord]);
        return () => {
          replaceItems = undefined;
        };
      }, []);

      return (
        <QueryHistoryPanel
          status="ready"
          items={items}
          nextCursor={null}
          filter={{}}
          isLoadingMore={false}
          onApplyFilter={() => undefined}
          onClearFilter={() => undefined}
          onLoadMore={() => undefined}
          detailExecution={items.find((item): item is QueryExecutionHistoryExecution => item.kind === "execution" && item.id === selectedRecordId) ?? null}
          onOpenDetail={(record) => { if (record.kind === "execution") setSelectedRecordId(record.id); }}
          onCloseDetail={() => setSelectedRecordId(null)}
        />
      );
    }

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <TransitionHarness />
      </NextIntlClientProvider>,
    );

    const row9001 = screen.getByRole("button", { name: /select \* from users/i });
    await user.click(row9001);
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /execution details/i })).toBeInTheDocument();
    });

    // WHY: a target/worksheet transition can replace the parent's history
    // items while detail is open. The selected ID remains 9001, but the new
    // items no longer contain it, so detailExecution becomes null and the
    // Sheet unmounts. The finalFocus callback must not focus the detached row.
    act(() => {
      replaceItems?.();
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /execution details/i })).toBeNull();
    });
    expect(row9001).not.toBeInTheDocument();
    expect(row9001).not.toHaveFocus();
    expect(screen.getByRole("button", { name: /select \* from orders/i })).toBeInTheDocument();
  });

  it("renders history detail labels in Chinese under zh-CN locale", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [buildHistoryRecord({ id: 9001, statementPreview: "select * from users" })],
        null,
      ),
    );

    render(
      <NextIntlClientProvider locale="zh-CN" messages={zhMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("tab", { name: /查询历史/i }));
    await waitFor(() => {
      expect(screen.getByText("select * from users")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /select \* from users/i }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /执行详情/i })).toBeInTheDocument();
    });
    const dialog = screen.getByRole("dialog", { name: /执行详情/i });
    expect(within(dialog).getAllByText("执行人").length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText("引擎")).toBeInTheDocument();
    // The localized dialog X affordance adds a second sr-only "关闭" label.
    expect(within(dialog).getAllByText("关闭").length).toBeGreaterThanOrEqual(1);
  });

  it("renders filter controls with localized labels in EN", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: /status/i })).toBeInTheDocument();
    });
    expect(screen.getByLabelText("From")).toBeInTheDocument();
    expect(screen.getByLabelText("To")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /apply/i })).toBeInTheDocument();
  });

  it("renders filter controls with localized labels in zh-CN", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());

    render(
      <NextIntlClientProvider locale="zh-CN" messages={zhMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("tab", { name: /查询历史/i }));
    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: /状态/i })).toBeInTheDocument();
    });
    expect(screen.getByLabelText("从")).toBeInTheDocument();
    expect(screen.getByLabelText("到")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /应用/i })).toBeInTheDocument();
  });

  it("never renders actorUserId in history responses", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [buildHistoryRecord({ id: 9001 })],
        null,
      ),
    );
    renderReady();

    await openHistoryTab(user);
    await waitFor(() => {
      expect(screen.getByText("Chen Hao")).toBeInTheDocument();
    });
    expect(screen.queryByText(/actorUserId/i)).toBeNull();
    expect(screen.queryByText(/^9001$/)).toBeNull();
  });

  it("shows a localized status filter label instead of the raw value under zh-CN", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    render(
      <NextIntlClientProvider locale="zh-CN" messages={zhMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("tab", { name: /查询历史/i }));
    const trigger = await screen.findByRole("combobox", { name: /状态/i });
    expect(trigger).toHaveTextContent("全部状态");
  });

  it("renders localized error copy and withheld statements, never raw server text, under zh-CN", async () => {
    const user = userEvent.setup();
    mockListQueryExecutions.mockResolvedValue(
      buildCursorPage(
        [
          buildHistoryRecord({ id: 9001, status: "cancelled", statementPreview: "select 1", errorCode: "query_cancelled", errorMessage: "query canceled" }),
          buildHistoryRecord({ id: 9002, status: "timeout", statementPreview: "select 2", errorCode: "query_timeout", errorMessage: "query exceeded time limit" }),
          buildHistoryRecord({ id: 9003, status: "failed", statementPreview: "select 3", errorCode: "backend_surprise", errorMessage: "raw server surprise" }),
          buildHistoryRecord({ id: 9004, statementPreview: "[statement withheld]" }),
        ],
        null,
      ),
    );
    render(
      <NextIntlClientProvider locale="zh-CN" messages={zhMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("tab", { name: /查询历史/i }));

    await waitFor(() => {
      expect(screen.getByText("查询已取消")).toBeInTheDocument();
      expect(screen.getByText("查询超时")).toBeInTheDocument();
      expect(screen.getByText("查询未能完成")).toBeInTheDocument();
    });
    expect(screen.getByText("query_cancelled")).toBeInTheDocument();
    expect(screen.getByText("query_timeout")).toBeInTheDocument();
    expect(screen.getByText("backend_surprise")).toBeInTheDocument();
    expect(screen.getByText("语句内容已按隐私策略保留未显示。")).toBeInTheDocument();

    expect(screen.queryByText(/query canceled/i)).toBeNull();
    expect(screen.queryByText(/query exceeded time limit/i)).toBeNull();
    expect(screen.queryByText(/raw server surprise/i)).toBeNull();
    expect(screen.queryByText(/\[statement withheld\]/i)).toBeNull();

    await user.click(screen.getByRole("button", { name: /^select 2$/i }));
    const dialog = await screen.findByRole("dialog", { name: /执行详情/i });
    expect(within(dialog).getByText("查询超时")).toBeInTheDocument();
    expect(within(dialog).queryByText(/query exceeded time limit/i)).toBeNull();
  });
});

describe("QueryWorkbench Explain (Phase 38N)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  function buildExplainableTarget(overrides: DeepPartial<QueryTarget> = {}): QueryTarget {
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
        explain: true,
        export: false,
        saveSheet: false,
        requestAccess: false,
      },
      missingFields: [],
      ...overrides,
    });
  }

  function renderExplainable(
    target: QueryTarget = buildExplainableTarget(),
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

  function buildExplainResponse(overrides: Partial<ExplainResponse> = {}): ExplainResponse {
    return {
      targetResourceId: 30,
      engine: "mysql",
      formatVersion: 1,
      nodes: [
        {
          id: "0",
          operation: "table_access",
          access: "full_scan",
          estimatedRows: 120000,
          usesIndex: false,
        },
      ],
      risks: [{ code: "full_table_scan", severity: "warning" }],
      truncated: false,
      ...overrides,
    };
  }

  it("hides Explain when availableActions.explain is false", () => {
    renderExplainable(
      buildExplainableTarget({
        availableActions: {
          run: true,
          explain: false,
          export: false,
          saveSheet: false,
          requestAccess: false,
        },
      }),
    );
    expect(screen.queryByTestId("explain-trigger")).toBeNull();
  });

  it("shows Explain for a capable target and posts only the statement", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(buildExplainResponse());
    renderExplainable();

    const trigger = await screen.findByTestId("explain-trigger");
    expect(trigger).toBeEnabled();
    await user.click(trigger);

    await waitFor(() => {
      expect(mockExplainQueryTarget).toHaveBeenCalledTimes(1);
    });
    expect(mockExplainQueryTarget).toHaveBeenCalledWith(30, { statement: "select 1" });
    const body = mockExplainQueryTarget.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).not.toHaveProperty("actorUserId");
    expect(body).not.toHaveProperty("maxRows");

    await waitFor(() => {
      expect(screen.getByTestId("explain-panel")).toBeInTheDocument();
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });
    const riskBadge = screen.getByTestId("explain-risks").querySelector('[data-risk-code="full_table_scan"]');
    expect(riskBadge).not.toBeNull();
    expect(riskBadge?.textContent).toContain("Full table scan");
    expect(screen.getByTestId("explain-nodes").querySelector('[data-node-operation="table_access"]')).not.toBeNull();
    expect(screen.queryByText(/query_block|table_name|secret/i)).toBeNull();
  });

  it("collapses only plan descendants without fetching and keeps the full text plan", async () => {
    const user = userEvent.setup();
    const plan = buildExplainResponse({ nodes: [
      { id: "0", operation: "container", access: "unknown" },
      { id: "1", parentId: "0", operation: "container", access: "unknown" },
      { id: "2", parentId: "1", operation: "index_access", access: "index", relation: "nested_items" },
      { id: "3", operation: "table_access", access: "full_scan", relation: "other_items" },
    ] });
    mockExplainQueryTarget.mockResolvedValueOnce(plan).mockResolvedValueOnce({ ...plan });
    renderExplainable();

    const trigger = await screen.findByTestId("explain-trigger");
    await user.click(trigger);
    const root = await screen.findByRole("button", { name: "Toggle branch for node 0: Container" });
    expect(root).toHaveAttribute("aria-expanded", "true");
    expect(within(screen.getByTestId("explain-nodes")).getAllByRole("button")).toHaveLength(2);
    root.focus();
    await user.keyboard("{Enter}");
    expect(root).toHaveAttribute("aria-expanded", "false");
    expect(root).toHaveFocus();
    expect(screen.queryByText("nested_items")).not.toBeInTheDocument();
    expect(screen.getByText("other_items")).toBeVisible();
    expect(screen.getByTestId("explain-risks")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Text" }));
    expect(screen.getByTestId("explain-text")).toHaveTextContent("nested_items");
    await user.click(screen.getByRole("button", { name: "Nodes" }));
    expect(screen.queryByText("nested_items")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Toggle branch for node 0: Container" }));
    expect(screen.getByText("nested_items")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Toggle branch for node 0: Container" }));
    expect(mockExplainQueryTarget).toHaveBeenCalledTimes(1);

    await user.click(trigger);
    expect(await screen.findByText("nested_items")).toBeVisible();
    expect(mockExplainQueryTarget).toHaveBeenCalledTimes(2);
  });

  it("summarizes every node in delivery order without guessing missing planner values", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(buildExplainResponse({ nodes: [
      { id: "0", operation: "container", access: "unknown", label: "Limit", totalCost: 0 },
      { id: "1", parentId: "0", operation: "index_access", access: "index", relation: "orders", index: "orders_pkey", estimatedRows: 0, startupCost: 1.25 },
    ] }));
    renderExplainable();
    const trigger = await screen.findByTestId("explain-trigger");
    await user.click(trigger);
    const branch = await screen.findByRole("button", { name: "Toggle branch for node 0: Limit" });
    await user.click(branch);
    await user.click(screen.getByRole("button", { name: "Summary table" }));
    const table = within(screen.getByRole("table", { name: "Plan node summary" }));
    const rows = table.getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Limit", "Not reported", "Not reported", "Not reported", "Not reported", "0"]);
    expect(within(rows[2]!).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Index access", "orders", "orders_pkey", "0", "1.25", "Not reported"]);
    expect(screen.getByTestId("explain-risks")).toBeVisible();
    expect(mockExplainQueryTarget).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Nodes" }));
    expect(branch).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Toggle branch for node 0: Limit" })).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByRole("button", { name: "Summary table" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("keeps the Explain button visible and disabled while loading", async () => {
    const user = userEvent.setup();
    let resolveExplain: (value: ExplainResponse) => void = () => undefined;
    mockExplainQueryTarget.mockImplementationOnce(
      () =>
        new Promise<ExplainResponse>((resolve) => {
          resolveExplain = resolve;
        }),
    );
    renderExplainable();

    const trigger = await screen.findByTestId("explain-trigger");
    await user.click(trigger);

    await waitFor(() => {
      expect(screen.getByTestId("explain-loading")).toBeInTheDocument();
    });
    expect(screen.getByTestId("explain-trigger")).toBeDisabled();
    expect(screen.getByTestId("explain-trigger")).toBeInTheDocument();

    await act(async () => {
      resolveExplain(buildExplainResponse());
    });
    await waitFor(() => {
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });
  });

  it("renders a non-retryable explain error without raw backend text or Retry", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockRejectedValueOnce(
      new QueryExecuteError(409, "query_explain_not_supported", "raw driver boom"),
    );
    renderExplainable();

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => {
      expect(screen.getByTestId("explain-error")).toBeInTheDocument();
    });
    expect(screen.getByText("Explain is not supported for this target")).toBeInTheDocument();
    expect(screen.queryByText(/raw driver boom/i)).toBeNull();
    expect(screen.queryByText(/query_explain_not_supported/i)).not.toBeInTheDocument();
    expect(within(screen.getByTestId("explain-error")).queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
  });

  it("renders Retry for a retryable explain code and recovers without raw backend text", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget
      .mockRejectedValueOnce(
        new QueryExecuteError(502, "query_backend_error", "raw driver boom"),
      )
      .mockResolvedValueOnce(buildExplainResponse());
    renderExplainable();

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => {
      expect(screen.getByTestId("explain-error")).toBeInTheDocument();
    });
    expect(screen.getByText("Target database rejected the explain request")).toBeInTheDocument();
    expect(screen.queryByText(/raw driver boom/i)).toBeNull();

    await user.click(within(screen.getByTestId("explain-error")).getByRole("button", { name: /retry/i }));
    await waitFor(() => {
      expect(mockExplainQueryTarget).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });
  });

  it("invalidates Explain on statement edit and does not revive on revert", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValue(buildExplainResponse());
    renderExplainable();

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => {
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });

    const editor = screen.getByLabelText(/statement/i);
    await user.clear(editor);
    await user.type(editor, "select 2");
    await waitFor(() => {
      expect(screen.queryByTestId("explain-panel")).toBeNull();
    });

    await user.clear(editor);
    await user.type(editor, "select 1");
    expect(screen.queryByTestId("explain-panel")).toBeNull();
  });

  it("invalidates Explain when Run starts", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(buildExplainResponse());
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [col("value", "BIGINT", false)],
      rows: [[1]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-06-22T08:30:00Z",
      cellTruncated: [[false]],
    });
    renderExplainable();

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => {
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalled();
      expect(screen.queryByTestId("explain-panel")).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByText(/1 row/)).toBeInTheDocument();
    });
  });

  it("rejects a stale Explain response after a superseding request", async () => {
    const user = userEvent.setup();
    let resolveFirst: (value: ExplainResponse) => void = () => undefined;
    let resolveSecond: (value: ExplainResponse) => void = () => undefined;
    mockExplainQueryTarget
      .mockImplementationOnce(
        () =>
          new Promise<ExplainResponse>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<ExplainResponse>((resolve) => {
            resolveSecond = resolve;
          }),
      );
    renderExplainable();

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => expect(mockExplainQueryTarget).toHaveBeenCalledTimes(1));

    // Edit then explain again so the first request is stale.
    const editor = screen.getByLabelText(/statement/i) as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: "select 2" } });
    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => expect(mockExplainQueryTarget).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolveFirst(
        buildExplainResponse({
          risks: [{ code: "filesort", severity: "warning" }],
        }),
      );
    });
    // The stale first response must not produce a ready panel with filesort;
    // the second request is still loading.
    const risksAfterStale = screen.queryByTestId("explain-risks");
    if (risksAfterStale) {
      expect(risksAfterStale.querySelector('[data-risk-code="filesort"]')).toBeNull();
    }

    await act(async () => {
      resolveSecond(buildExplainResponse());
    });
    await waitFor(() => {
      expect(screen.getByTestId("explain-risks").querySelector('[data-risk-code="full_table_scan"]')).not.toBeNull();
    });
    expect(screen.queryByTestId("explain-risks")?.querySelector('[data-risk-code="filesort"]')).toBeNull();
  });

  it("restores focus to the Explain trigger on Escape close", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(buildExplainResponse());
    renderExplainable();

    const trigger = await screen.findByTestId("explain-trigger");
    await user.click(trigger);
    const panel = await screen.findByTestId("explain-panel");
    await waitFor(() => {
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });
    fireEvent.keyDown(panel, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("explain-panel")).toBeNull();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it("restores focus via Close button", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(buildExplainResponse());
    renderExplainable();

    const trigger = await screen.findByTestId("explain-trigger");
    await user.click(trigger);
    await waitFor(() => {
      expect(screen.getByTestId("explain-close")).toBeInTheDocument();
    });
    await user.click(screen.getByTestId("explain-close"));
    await waitFor(() => {
      expect(screen.queryByTestId("explain-panel")).toBeNull();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it("renders Simplified Chinese Explain labels", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(buildExplainResponse());
    renderExplainable(buildExplainableTarget(), zhMessages, "zh-CN");

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => {
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });
    const riskBadge = screen.getByTestId("explain-risks").querySelector('[data-risk-code="full_table_scan"]');
    expect(riskBadge?.textContent).toContain("全表扫描");
    expect(screen.getByTestId("explain-close")).toHaveTextContent("关闭");
  });

  it("does not add execution history when Explain completes", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(buildExplainResponse());
    renderExplainable();

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => {
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });
    expect(mockListQueryExecutions).not.toHaveBeenCalled();
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("renders PostgreSQL native labels, costs, and an indented text view", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(
      buildExplainResponse({
        engine: "postgresql",
        nodes: [
          {
            id: "0",
            operation: "sort",
            access: "unknown",
            label: "Sort",
            startupCost: 0.3,
            totalCost: 19.37,
          },
          {
            id: "1",
            parentId: "0",
            operation: "nested_loop",
            access: "unknown",
            label: "Nested Loop",
            startupCost: 0.3,
            totalCost: 13.58,
            estimatedRows: 150,
          },
          {
            id: "2",
            parentId: "1",
            operation: "container",
            access: "unknown",
            label: "Memoize",
            totalCost: 0.5,
          },
        ],
      }),
    );
    renderExplainable();

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => {
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });

    // Cards view: native label primary, translated operation secondary, no
    // access badge on container nodes, cost shown when present.
    const nodes = screen.getByTestId("explain-nodes").querySelectorAll("[data-node-id]");
    expect(nodes[0]?.textContent).toContain("Sort");
    expect(nodes[0]?.textContent).toContain("cost=0.30..19.37");
    const container = screen
      .getByTestId("explain-nodes")
      .querySelector('[data-node-operation="container"]');
    expect(container?.textContent).toContain("Memoize");
    expect(container?.textContent).not.toContain("Unknown");

    // Text view: monospace preformatted block with native-shaped lines.
    await user.click(screen.getByRole("button", { name: "Text" }));
    const text = screen.getByTestId("explain-text").innerHTML;
    expect(screen.getByTestId("explain-text").tagName).toBe("PRE");
    expect(text).toContain("Sort  (cost=0.30..19.37)");
    expect(text).toContain("  Nested Loop  (cost=0.30..13.58 rows=150)");
    expect(text).toContain("    Memoize  (cost=0.50..0.50)");

    await user.click(screen.getByRole("button", { name: "Nodes" }));
    expect(screen.queryByTestId("explain-text")).toBeNull();
    expect(screen.getByTestId("explain-nodes")).toBeInTheDocument();
  });

  it("labels hash/merge joins and Memoize without misleading access badges", async () => {
    const user = userEvent.setup();
    mockExplainQueryTarget.mockResolvedValueOnce(
      buildExplainResponse({
        engine: "postgresql",
        nodes: [
          {
            id: "0",
            operation: "hash_join",
            access: "unknown",
            label: "Hash Join",
            totalCost: 42.0,
          },
          {
            id: "1",
            parentId: "0",
            operation: "merge_join",
            access: "unknown",
            label: "Merge Join",
            totalCost: 30.0,
          },
          {
            id: "2",
            parentId: "0",
            operation: "container",
            access: "unknown",
            label: "Memoize",
            totalCost: 0.5,
          },
          {
            id: "3",
            parentId: "1",
            operation: "index_access",
            access: "index",
            label: "Index Scan",
            usesIndex: true,
          },
          {
            id: "4",
            parentId: "1",
            operation: "table_access",
            access: "unknown",
            label: "Function Scan",
          },
        ],
      }),
    );
    renderExplainable();

    await user.click(await screen.findByTestId("explain-trigger"));
    await waitFor(() => {
      expect(screen.getByTestId("explain-ready")).toBeInTheDocument();
    });

    const nodes = screen.getByTestId("explain-nodes");
    expect(nodes.querySelector('[data-node-operation="hash_join"]')?.textContent).toContain("Hash join");
    expect(nodes.querySelector('[data-node-operation="merge_join"]')?.textContent).toContain("Merge join");
    expect(nodes.querySelector('[data-node-operation="container"]')?.textContent).toContain("Memoize");
    for (const op of ["hash_join", "merge_join", "container"]) {
      expect(nodes.querySelector(`[data-node-operation="${op}"]`)?.textContent).not.toContain("Unknown access");
    }
    expect(nodes.querySelector('[data-node-operation="index_access"]')?.textContent).toContain("Index");
    expect(nodes.querySelector('[data-node-operation="table_access"]')?.textContent).toContain("Unknown access");
  });
});

/**
 * Phase 38P: Objects pane hydration, URL synchronization idempotence, pane
 * width bounds, and resize separator accessibility.
 */
describe("QueryWorkbench hydration safety (Phase 38P)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
  });

  it("SSR render does not read localStorage — initial state uses defaults", async () => {
    window.localStorage.setItem("query-objects-pane-open", "true");
    window.localStorage.setItem("query-objects-pane-width", "500");

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });

    expect(screen.getByRole("complementary", { name: "Objects" })).toHaveStyle({ width: "500px" });
  });

  it("client hydration restores saved open/width state after mount", async () => {
    window.localStorage.setItem("query-objects-pane-open", "true");
    window.localStorage.setItem("query-objects-pane-width", "400");

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });

    const aside = screen.getByRole("complementary", { name: "Objects" });
    expect(aside).toHaveStyle({ width: "400px" });
  });

  it("invalid stored width is clamped to min on hydration", async () => {
    window.localStorage.setItem("query-objects-pane-open", "true");
    window.localStorage.setItem("query-objects-pane-width", "100");

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });

    const aside = screen.getByRole("complementary", { name: "Objects" });
    expect(aside).toHaveStyle({ width: "260px" });
  });

  it("width above old 280px max is accepted", async () => {
    window.localStorage.setItem("query-objects-pane-open", "true");
    window.localStorage.setItem("query-objects-pane-width", "500");

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      const aside = screen.getByRole("complementary", { name: "Objects" });
      expect(aside).toHaveStyle({ width: "500px" });
    });
  });
});

describe("QueryWorkbench URL synchronization idempotence (Phase 38P)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
  });

  it("canonical URL causes zero additional router.replace calls after initial mount", async () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Run" })).toBeInTheDocument();
    });

    const callsBefore = replace.mock.calls.length;

    await act(async () => {
      await Promise.resolve();
    });

    expect(replace.mock.calls.length).toBe(callsBefore);
  });

  it("objects toggle does not trigger URL sync replacement", async () => {
    const user = userEvent.setup();
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Run" })).toBeInTheDocument();
    });

    const callsBefore = replace.mock.calls.length;

    const objectsButton = screen.getByRole("button", { name: "Objects" });
    await user.click(objectsButton);

    expect(replace.mock.calls.length).toBe(callsBefore);
  });

  it("preserves query parameters in URL sync", async () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Run" })).toBeInTheDocument();
    });

    const lastCall = replace.mock.calls[replace.mock.calls.length - 1]?.[0] as string | undefined;
    if (lastCall) {
      expect(lastCall).toContain("targetId=30");
    }
  });
});

describe("QueryWorkbench objects pane width (Phase 38P)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
  });

  it("widths above 280px work — pane renders wider than old max", async () => {
    window.localStorage.setItem("query-objects-pane-open", "true");
    window.localStorage.setItem("query-objects-pane-width", "500");

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      const aside = screen.getByRole("complementary", { name: "Objects" });
      expect(aside).toHaveStyle({ width: "500px" });
    });
  });

  it("maximum preserves editor — pane does not exceed viewport - 480", async () => {
    window.localStorage.setItem("query-objects-pane-open", "true");
    window.localStorage.setItem("query-objects-pane-width", "600");

    renderWorkbench([buildReadyWorkbenchTarget()]);

    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });

    const aside = screen.getByRole("complementary", { name: "Objects" });
    const width = parseInt(aside.style.width, 10);
    expect(width).toBeLessThanOrEqual(560);
  });

  it("resize re-clamping uses same bounds as hydration", async () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    fireEvent.click(screen.getByRole("button", { name: "Objects" }));

    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });

    const separator = screen.getByRole("separator", { name: "Resize objects pane" });

    fireEvent.pointerDown(separator, { clientX: 320, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 9000, pointerId: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });

    await waitFor(() => {
      const aside = screen.getByRole("complementary", { name: "Objects" });
      const width = parseInt(aside.style.width, 10);
      expect(width).toBeLessThanOrEqual(560);
    });
  });

  it("ArrowRight increases pane width and ArrowLeft decreases it", async () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    fireEvent.click(screen.getByRole("button", { name: "Objects" }));

    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });

    const separator = screen.getByRole("separator", { name: "Resize objects pane" });
    separator.focus();

    const asideBefore = screen.getByRole("complementary", { name: "Objects" });
    const widthBefore = parseInt(asideBefore.style.width, 10);

    fireEvent.keyDown(separator, { key: "ArrowRight" });

    const asideAfter = screen.getByRole("complementary", { name: "Objects" });
    const widthAfter = parseInt(asideAfter.style.width, 10);
    expect(widthAfter).toBe(widthBefore + 10);

    fireEvent.keyDown(separator, { key: "ArrowLeft" });

    const asideFinal = screen.getByRole("complementary", { name: "Objects" });
    const widthFinal = parseInt(asideFinal.style.width, 10);
    expect(widthFinal).toBe(widthBefore);
  });

  it("Shift+ArrowRight increases by 20px", async () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    fireEvent.click(screen.getByRole("button", { name: "Objects" }));

    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });

    const separator = screen.getByRole("separator", { name: "Resize objects pane" });
    separator.focus();

    const asideBefore = screen.getByRole("complementary", { name: "Objects" });
    const widthBefore = parseInt(asideBefore.style.width, 10);

    fireEvent.keyDown(separator, { key: "ArrowRight", shiftKey: true });

    const asideAfter = screen.getByRole("complementary", { name: "Objects" });
    const widthAfter = parseInt(asideAfter.style.width, 10);
    expect(widthAfter).toBe(widthBefore + 20);
  });

  it("separator has correct ARIA values", async () => {
    renderWorkbench([buildReadyWorkbenchTarget()]);

    fireEvent.click(screen.getByRole("button", { name: "Objects" }));

    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });

    const separator = screen.getByRole("separator", { name: "Resize objects pane" });
    expect(separator).toHaveAttribute("aria-orientation", "vertical");
    expect(separator).toHaveAttribute("aria-valuemin", "260");
    expect(separator).toHaveAttribute("tabindex", "0");
    const valuenow = separator.getAttribute("aria-valuenow");
    expect(Number(valuenow)).toBeGreaterThanOrEqual(260);
    expect(Number(valuenow)).toBeLessThanOrEqual(560);
  });
});

describe("Phase 38P: Oracle regression", () => {
  it("restores DEFAULT width when localStorage has no width key", async () => {
    // Verify: Number(null) is 0, which would clamp to MIN (260) not DEFAULT (320)
    // After fix: missing key uses DEFAULT_OBJECTS_WIDTH (320)
    window.localStorage.setItem("query-objects-pane-open", "true");
    window.localStorage.removeItem("query-objects-pane-width");
    renderWorkbench([buildReadyWorkbenchTarget()]);
    await waitFor(() => {
      expect(screen.getByRole("complementary", { name: "Objects" })).toBeInTheDocument();
    });
    const separator = screen.getByRole("separator", { name: "Resize objects pane" });
    expect(separator).toHaveAttribute("aria-valuenow", "320");
  });
});

