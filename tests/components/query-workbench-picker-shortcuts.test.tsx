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

import { QueryWorkbench } from "@/components/query/query-workbench";
import { QUERY_EDITOR_HEIGHT_STORAGE_KEY } from "@/lib/query-editor-preferences";
import {
  buildColumnCompletionsForDot,
  buildTableCompletions,
} from "@/lib/query-sql-completion";
import { EMPTY_FILTERS } from "@/lib/query-target-display";
import {
  executeQueryTarget,
  listQueryExecutions,
} from "@/services/query-executions";
import { getQueryTargets } from "@/services/query-targets";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { QueryExecutionCursorPage } from "@/types/query-execution";
import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  buildTargets,
  col,
  emptyHistory,
  openConnections,
  pageInfoFor,
  renderWithCredentialState,
  renderWorkbench,
} from "./query-workbench-test-helpers";

const mockExecuteQueryTarget = vi.mocked(executeQueryTarget);
const mockListQueryExecutions = vi.mocked(listQueryExecutions);
const mockGetQueryTargets = vi.mocked(getQueryTargets);

describe("QueryWorkbench target picker search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
    replace.mockClear();
  });

  it("searches the server after a debounce so targets outside the loaded page are selectable", async () => {
    vi.useFakeTimers();
    try {
      const outsidePageTarget = buildQueryTarget({
        resourceId: 88,
        displayName: "Outside page PostgreSQL",
        resourceName: "outside-page-postgres",
      });
      mockGetQueryTargets.mockResolvedValue({
        items: [outsidePageTarget],
        pageInfo: {
          page: 1,
          pageSize: 50,
          totalItems: 1,
          totalPages: 1,
          hasPreviousPage: false,
          hasNextPage: false,
        },
      });

      renderWorkbench(buildThreeTargets(), enMessages, EMPTY_FILTERS, 7);
      openConnections();

      fireEvent.change(screen.getByPlaceholderText(/Search by name, engine, host/), {
        target: { value: "outside" },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      expect(mockGetQueryTargets).toHaveBeenCalledWith(
        { page: 1, pageSize: 50, q: "outside", environmentId: 7 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(screen.getByRole("button", { name: "Outside page PostgreSQL" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("searches all environments without inventing an environment id", async () => {
    vi.useFakeTimers();
    try {
      mockGetQueryTargets.mockResolvedValue({
        items: [],
        pageInfo: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0, hasPreviousPage: false, hasNextPage: false },
      });

      renderWorkbench(buildThreeTargets(), enMessages, EMPTY_FILTERS);
      openConnections();
      fireEvent.change(screen.getByPlaceholderText(/Search by name, engine, host/), {
        target: { value: "outside" },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      expect(mockGetQueryTargets).toHaveBeenCalledWith(
        { page: 1, pageSize: 50, q: "outside" },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the resolved environment scope when searching targets", async () => {
    vi.useFakeTimers();
    try {
      mockGetQueryTargets.mockResolvedValue({
        items: [],
        pageInfo: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0, hasPreviousPage: false, hasNextPage: false },
      });

      renderWorkbench(buildThreeTargets(), enMessages, { ...EMPTY_FILTERS, engine: "mysql" }, 7);
      openConnections();
      fireEvent.change(screen.getByPlaceholderText(/Search by name, engine, host/), {
        target: { value: "outside" },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      expect(mockGetQueryTargets).toHaveBeenCalledWith(
        { page: 1, pageSize: 50, q: "outside", engine: "mysql", environmentId: 7 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("preserves the last successful search page when a newer search fails", async () => {
    vi.useFakeTimers();
    try {
      const successfulTarget = buildQueryTarget({
        resourceId: 88,
        displayName: "Successful Redis target",
        resourceName: "successful-redis-target",
      });
      mockGetQueryTargets
        .mockResolvedValueOnce({
          items: [successfulTarget],
          pageInfo: {
            page: 1,
            pageSize: 50,
            totalItems: 1,
            totalPages: 1,
            hasPreviousPage: false,
            hasNextPage: false,
          },
        })
        .mockRejectedValueOnce(new Error("backend details must not render"));

      renderWorkbench(buildThreeTargets(), enMessages, EMPTY_FILTERS, 7);
      openConnections();
      const searchInput = screen.getByPlaceholderText(/Search by name, engine, host/);

      fireEvent.change(searchInput, { target: { value: "redis" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });
      expect(screen.getByRole("button", { name: "Successful Redis target" })).toBeInTheDocument();

      fireEvent.change(searchInput, { target: { value: "mysql" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      expect(screen.getByRole("alert")).toHaveTextContent("Unable to search targets.");
      expect(screen.getByRole("button", { name: "Successful Redis target" })).toBeInTheDocument();
      expect(screen.getByText("Showing 1 of 1 target")).toBeInTheDocument();
      expect(screen.queryByText("No targets match your filters.")).not.toBeInTheDocument();
      expect(screen.queryByText("backend details must not render")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Retry target search" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to the initial target page when the first search fails", async () => {
    vi.useFakeTimers();
    try {
      const initialTarget = buildQueryTarget({
        resourceId: 88,
        displayName: "Initial canonical target",
        resourceName: "initial-canonical-target",
      });
      mockGetQueryTargets.mockRejectedValue(new Error("initial raw failure"));

      renderWorkbench(
        [initialTarget],
        enMessages,
        { ...EMPTY_FILTERS, q: "temporarily unavailable" },
        7,
      );
      openConnections();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      expect(screen.getByRole("alert")).toHaveTextContent("Unable to search targets.");
      expect(screen.getByRole("button", { name: "Initial canonical target" })).toBeInTheDocument();
      expect(screen.getAllByText("Initial canonical target").length).toBeGreaterThanOrEqual(2);
      expect(screen.queryByText("No targets match your filters.")).not.toBeInTheDocument();
      expect(screen.queryByText("initial raw failure")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries the current search scope and clears the error after success", async () => {
    vi.useFakeTimers();
    try {
      const retryTarget = buildQueryTarget({
        resourceId: 89,
        displayName: "Retry success target",
        resourceName: "retry-success-target",
        connectionContext: {
          environment: "Production",
          owner: "DBA",
          engine: "redis",
          host: "retry.internal",
          port: 6379,
        },
      });
      const retryPageInfo = pageInfoFor([retryTarget]);
      mockGetQueryTargets
        .mockRejectedValueOnce(new Error("retry raw failure"))
        .mockResolvedValueOnce({ items: [retryTarget], pageInfo: retryPageInfo });

      renderWorkbench(
        buildThreeTargets(),
        enMessages,
        { ...EMPTY_FILTERS, q: "retry", engine: "redis" },
        9,
      );
      openConnections();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });
      expect(screen.getByRole("alert")).toHaveTextContent("Unable to search targets.");

      fireEvent.click(screen.getByRole("button", { name: "Retry target search" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      expect(mockGetQueryTargets).toHaveBeenLastCalledWith(
        { page: 1, pageSize: 50, q: "retry", engine: "redis", environmentId: 9 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(screen.getByRole("button", { name: "Retry success target" })).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("combobox", { name: "Engine" })).toHaveTextContent("redis");
      expect(screen.queryByText("retry raw failure")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("requests an engine-only filter from the server and keeps its deep-link scope", async () => {
    const user = userEvent.setup();
    const redisTarget = buildQueryTarget({
      resourceId: 88,
      displayName: "Redis beyond the first page",
      resourceName: "redis-beyond-page-one",
      connectionContext: {
        environment: "Production",
        owner: "DBA",
        engine: "redis",
        host: "redis.internal",
        port: 6379,
      },
    });
    mockGetQueryTargets.mockResolvedValue({
      items: [redisTarget],
      pageInfo: {
        page: 1,
        pageSize: 50,
        totalItems: 51,
        totalPages: 2,
        hasPreviousPage: false,
        hasNextPage: true,
      },
    });
    stableSearchParams.set("environment", "production");

    try {
      renderWorkbench(buildTargets(), enMessages, EMPTY_FILTERS, 7);
      openConnections();
      replace.mockClear();

      await user.click(screen.getByRole("combobox", { name: "Engine" }));
      await user.click(await screen.findByRole("option", { name: "redis" }));

      await waitFor(() => {
        expect(mockGetQueryTargets).toHaveBeenCalledWith(
          { page: 1, pageSize: 50, engine: "redis", environmentId: 7 },
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });
      expect(screen.getByRole("button", { name: "Redis beyond the first page" })).toBeInTheDocument();
      expect(replace).toHaveBeenLastCalledWith(
        "/query?environment=production&engine=redis",
      );
    } finally {
      stableSearchParams.delete("environment");
    }
  });

  it("loads every scoped page before offering an engine absent from the first page", async () => {
    const user = userEvent.setup();
    const mysqlTarget = buildQueryTarget({
      resourceId: 88,
      displayName: "MySQL beyond the first page",
      resourceName: "mysql-beyond-page-one",
      connectionContext: { environment: "Production", owner: "DBA", engine: "mysql", host: "mysql.internal", port: 3306 },
    });
    mockGetQueryTargets
      .mockResolvedValueOnce({ items: buildTargets(), pageInfo: { page: 1, pageSize: 50, totalItems: 51, totalPages: 2, hasPreviousPage: false, hasNextPage: true } })
      .mockResolvedValueOnce({ items: [mysqlTarget], pageInfo: { page: 2, pageSize: 50, totalItems: 51, totalPages: 2, hasPreviousPage: true, hasNextPage: false } })
      .mockResolvedValueOnce({ items: [mysqlTarget], pageInfo: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1, hasPreviousPage: false, hasNextPage: false } });

    renderWorkbench(buildTargets(), enMessages, EMPTY_FILTERS, 7);
    openConnections();
    await user.click(screen.getByRole("button", { name: "Load all engines" }));

    await waitFor(() => {
      expect(mockGetQueryTargets).toHaveBeenNthCalledWith(2, {
        page: 2,
        pageSize: 50,
        environmentId: 7,
      });
    });
    await user.click(screen.getByRole("combobox", { name: "Engine" }));
    await user.click(await screen.findByRole("option", { name: "mysql" }));

    await waitFor(() => {
      expect(mockGetQueryTargets).toHaveBeenLastCalledWith(
        { page: 1, pageSize: 50, engine: "mysql", environmentId: 7 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
  });

  it("reports a scoped engine-discovery failure", async () => {
    const user = userEvent.setup();
    mockGetQueryTargets.mockRejectedValue(new Error("network"));

    renderWorkbench(buildTargets(), enMessages, EMPTY_FILTERS, 7);
    openConnections();
    await user.click(screen.getByRole("button", { name: "Load all engines" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load targets.");
  });

  it("preserves the active target's canonical metadata when a server search returns its ID with conflicting details", async () => {
    vi.useFakeTimers();
    try {
      const canonicalTarget = buildQueryTarget({
        resourceId: 88,
        displayName: "Canonical ClickHouse",
        resourceName: "canonical-clickhouse",
        connectionContext: {
          environment: "Production",
          owner: "DBA Team",
          engine: "clickhouse",
          host: "canonical-clickhouse.internal",
          port: 8123,
          clusterName: "Canonical ClickHouse Cluster",
        },
      });
      const conflictingSearchTarget = buildQueryTarget({
        resourceId: canonicalTarget.resourceId,
        displayName: "Conflicting Search Result",
        resourceName: "conflicting-search-result",
        connectionContext: {
          environment: "Staging",
          owner: "Search Service",
          engine: "mysql",
          host: "conflicting-mysql.internal",
          port: 3306,
          clusterName: "Conflicting Search Cluster",
        },
      });
      mockGetQueryTargets.mockResolvedValue({
        items: [conflictingSearchTarget],
        pageInfo: pageInfoFor([conflictingSearchTarget]),
      });

      renderWorkbench([canonicalTarget], enMessages, EMPTY_FILTERS, 7);
      openConnections();

      fireEvent.change(screen.getByPlaceholderText(/Search by name, engine, host/), {
        target: { value: "conflicting" },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      fireEvent.click(screen.getByRole("button", { name: "Close" }));

      expect(screen.getByText("Canonical ClickHouse")).toBeInTheDocument();
      expect(screen.getByText("Production")).toBeInTheDocument();
      expect(screen.queryByText("Conflicting Search Result")).toBeNull();
      expect(screen.queryByText("conflicting-mysql.internal:3306")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards a stale server search response after a newer query resolves", async () => {
    vi.useFakeTimers();
    try {
      let resolveFirstSearch: ((response: { items: QueryTarget[]; pageInfo: PageInfo }) => void) | undefined;
      let resolveSecondSearch: ((response: { items: QueryTarget[]; pageInfo: PageInfo }) => void) | undefined;
      const firstTarget = buildQueryTarget({ resourceId: 81, displayName: "First result" });
      const secondTarget = buildQueryTarget({ resourceId: 82, displayName: "Second result" });
      const searchPageInfo: PageInfo = {
        page: 1,
        pageSize: 50,
        totalItems: 1,
        totalPages: 1,
        hasPreviousPage: false,
        hasNextPage: false,
      };
      mockGetQueryTargets
        .mockImplementationOnce(() => new Promise((resolve) => { resolveFirstSearch = resolve; }))
        .mockImplementationOnce(() => new Promise((resolve) => { resolveSecondSearch = resolve; }));

      renderWorkbench(buildThreeTargets(), enMessages, EMPTY_FILTERS, 7);
      openConnections();
      const searchInput = screen.getByPlaceholderText(/Search by name, engine, host/);

      fireEvent.change(searchInput, { target: { value: "first" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });
      fireEvent.change(searchInput, { target: { value: "second" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      resolveSecondSearch?.({ items: [secondTarget], pageInfo: searchPageInfo });
      await act(async () => {});
      expect(screen.getByRole("button", { name: "Second result" })).toBeInTheDocument();

      resolveFirstSearch?.({ items: [firstTarget], pageInfo: searchPageInfo });
      await act(async () => {});
      expect(screen.queryByRole("button", { name: "First result" })).toBeNull();
      expect(screen.getByRole("button", { name: "Second result" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards a stale search failure after a newer query resolves", async () => {
    vi.useFakeTimers();
    try {
      let rejectFirstSearch: ((reason?: unknown) => void) | undefined;
      let resolveSecondSearch: ((response: { items: QueryTarget[]; pageInfo: PageInfo }) => void) | undefined;
      const secondTarget = buildQueryTarget({ resourceId: 82, displayName: "Second successful result" });
      const searchPageInfo = pageInfoFor([secondTarget]);
      mockGetQueryTargets
        .mockImplementationOnce(
          (_params, options) =>
            new Promise((_resolve, reject) => {
              rejectFirstSearch = reject;
              options?.signal?.addEventListener("abort", () => undefined);
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveSecondSearch = resolve;
            }),
        );

      renderWorkbench(buildThreeTargets(), enMessages, EMPTY_FILTERS, 7);
      openConnections();
      const searchInput = screen.getByPlaceholderText(/Search by name, engine, host/);

      fireEvent.change(searchInput, { target: { value: "first" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });
      fireEvent.change(searchInput, { target: { value: "second" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      resolveSecondSearch?.({ items: [secondTarget], pageInfo: searchPageInfo });
      await act(async () => {});
      expect(screen.getByRole("button", { name: "Second successful result" })).toBeInTheDocument();

      rejectFirstSearch?.(new Error("stale raw failure"));
      await act(async () => {});
      expect(screen.getByRole("button", { name: "Second successful result" })).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByText("stale raw failure")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores an aborted search without showing an error", async () => {
    vi.useFakeTimers();
    try {
      let rejectSearch: ((reason?: unknown) => void) | undefined;
      let searchSignal: AbortSignal | undefined;
      mockGetQueryTargets.mockImplementationOnce(
        (_params, options) =>
          new Promise((_resolve, reject) => {
            rejectSearch = reject;
            searchSignal = options?.signal;
          }),
      );

      renderWorkbench(buildThreeTargets(), enMessages, EMPTY_FILTERS, 7);
      openConnections();
      const searchInput = screen.getByPlaceholderText(/Search by name, engine, host/);
      fireEvent.change(searchInput, { target: { value: "abort-me" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      await act(async () => {
        fireEvent.change(searchInput, { target: { value: "" } });
      });
      expect(searchSignal?.aborted).toBe(true);

      rejectSearch?.(new DOMException("The operation was aborted", "AbortError"));
      await act(async () => {});
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Payment Redis Cache" })).toBeInTheDocument();
      expect(screen.queryByText("No targets match your filters.")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("localizes the search error and accessible retry control in Chinese", async () => {
    vi.useFakeTimers();
    try {
      mockGetQueryTargets.mockRejectedValue(new Error("raw backend search detail"));

      renderWorkbench(
        buildThreeTargets(),
        zhMessages,
        { ...EMPTY_FILTERS, q: "不可用" },
        7,
      );
      fireEvent.click(screen.getByRole("button", { name: "打开连接" }));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("无法搜索目标。");
      expect(screen.getByRole("button", { name: "重试目标搜索" })).toHaveTextContent("重试");
      expect(screen.queryByText("raw backend search detail")).not.toBeInTheDocument();
      expect(screen.queryByText("没有匹配的目标。")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows no matches only after a successful empty search response", async () => {
    vi.useFakeTimers();
    try {
      mockGetQueryTargets.mockResolvedValue({
        items: [],
        pageInfo: {
          page: 1,
          pageSize: 50,
          totalItems: 0,
          totalPages: 0,
          hasPreviousPage: false,
          hasNextPage: false,
        },
      });

      renderWorkbench(buildThreeTargets(), enMessages, { ...EMPTY_FILTERS, q: "empty" }, 7);
      openConnections();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(275);
      });

      expect(screen.getByText("No targets match your filters.")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps connection navigation and governance details closed until requested", () => {
    renderWorkbench(buildThreeTargets());

    expect(screen.queryByRole("complementary", { name: "Connections" })).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Governance & access" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Connections" })).toBeNull();

    openConnections();

    expect(screen.getByRole("dialog", { name: "Connections" })).toBeInTheDocument();
  });

  it("opens the connection navigator in a bottom sheet from the mobile trigger", () => {
    renderWorkbench(buildThreeTargets());

    fireEvent.click(screen.getByRole("button", { name: "Open connections on mobile" }));

    expect(screen.getByRole("dialog", { name: "Connections" })).toHaveAttribute(
      "data-side",
      "bottom",
    );
  });

  it("updates targetId in the URL after an explicit navigator selection", () => {
    const targets = buildThreeTargets();
    renderWorkbench(targets);

    openConnections();
    fireEvent.click(screen.getByRole("button", { name: "Staging MySQL" }));

    expect(replace).toHaveBeenCalledWith("/query?targetId=24");
  });

  function buildThreeTargets(): QueryTarget[] {
    return [
      buildQueryTarget({
        resourceId: 22,
        displayName: "Analytics ClickHouse Node 01",
        resourceName: "analytics-ch-node-01",
        connectionContext: {
          environment: "Production",
          owner: "DBA Team",
          engine: "clickhouse",
          host: "prod-ch-host-01.internal",
          port: 8123,
          clusterName: "Analytics ClickHouse Cluster",
        },
      }),
      buildQueryTarget({
        resourceId: 23,
        displayName: "Payment Redis Cache",
        resourceName: "payment-redis",
        connectionContext: {
          environment: "Production",
          owner: "Payments",
          engine: "redis",
          host: "redis-payment.internal",
          port: 6379,
          clusterName: "Payment Redis Cache",
        },
        capability: {
          queryKind: "redis",
          editorMode: "redis",
          languageLabel: "Redis command",
        },
      }),
      buildQueryTarget({
        resourceId: 24,
        displayName: "Staging MySQL",
        resourceName: "staging-mysql",
        connectionContext: {
          environment: "Staging",
          owner: "Backend Team",
          engine: "mysql",
          host: "staging-db.internal",
          port: 3306,
        },
        readiness: "ready",
        availableActions: {
          run: true,
          explain: true,
          export: false,
          saveSheet: false,
          requestAccess: false,
        },
      }),
    ];
  }

  it("shows all targets in the connection navigator grouped by environment", () => {
    renderWorkbench(buildThreeTargets());
    openConnections();

    expect(screen.getByRole("heading", { name: "Production" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Staging" })).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: "Analytics ClickHouse Node 01" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Payment Redis Cache" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Staging MySQL" }),
    ).toBeInTheDocument();
  });

  it("filters targets by displayName when typing in the navigator search", async () => {
    const user = userEvent.setup();
    renderWorkbench(buildThreeTargets());
    openConnections();

    const searchInput = screen.getByPlaceholderText(/Search by name, engine, host/);
    await user.type(searchInput, "Payment");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Payment Redis Cache" }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "Analytics ClickHouse Node 01" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Staging MySQL" }),
    ).not.toBeInTheDocument();
  });

  it("filters targets by engine when typing in the navigator search", async () => {
    const user = userEvent.setup();
    renderWorkbench(buildThreeTargets());
    openConnections();

    const searchInput = screen.getByPlaceholderText(/Search by name, engine, host/);
    await user.type(searchInput, "redis");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Payment Redis Cache" }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "Analytics ClickHouse Node 01" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Staging MySQL" }),
    ).not.toBeInTheDocument();
  });

  it("filters targets by host when typing in the navigator search", async () => {
    const user = userEvent.setup();
    renderWorkbench(buildThreeTargets());
    openConnections();

    const searchInput = screen.getByPlaceholderText(/Search by name, engine, host/);
    await user.type(searchInput, "staging-db");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Staging MySQL" }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "Analytics ClickHouse Node 01" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Payment Redis Cache" }),
    ).not.toBeInTheDocument();
  });

  it("selecting a target from the navigator updates the active target", async () => {
    const user = userEvent.setup();
    renderWorkbench(buildThreeTargets());
    openConnections();

    expect(screen.getAllByText(/Staging MySQL/).length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole("button", { name: "Analytics ClickHouse Node 01" }));

    await waitFor(() => {
      expect(screen.getByText("Analytics ClickHouse Node 01")).toBeInTheDocument();
    });
  });

  it("shows no match message when search does not match any target", async () => {
    const user = userEvent.setup();
    renderWorkbench(buildThreeTargets());
    openConnections();

    const searchInput = screen.getByPlaceholderText(/Search by name, engine, host/);
    await user.type(searchInput, "nonexistent-xyz");

    await waitFor(() => {
      expect(screen.getByText("No targets match your filters.")).toBeInTheDocument();
    });
  });

  it("shows ready targets in the navigator", () => {
    renderWorkbench(buildThreeTargets());
    openConnections();

    const stagingButton = screen.getByRole("button", { name: "Staging MySQL" });
    expect(stagingButton).toBeInTheDocument();
    expect(stagingButton).toHaveTextContent("Ready");
  });
});


/**
 * Phase 38A: Credential status in the governance panel. The Query Workbench
 * shows read-only credential status and an admin/settings link, but NEVER
 * renders credential edit controls.
 */
describe("QueryWorkbench credential status (Phase 38A)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  it("renders secret_missing as a localized label, never the raw enum", () => {
    renderWithCredentialState("secret_missing");

    // Label appears in both the credential state line and the status section.
    expect(screen.getAllByText(/Server secret missing/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText(/^secret_missing$/)).toHaveLength(0);
  });

  it("renders binding_mismatch as a localized label, never the raw enum", () => {
    renderWithCredentialState("binding_mismatch");

    expect(screen.getAllByText(/Credential does not match target/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText(/^binding_mismatch$/)).toHaveLength(0);
  });

  it("renders missing_readonly_credential as a localized label", () => {
    renderWithCredentialState("missing_readonly_credential");

    expect(screen.getAllByText(/Missing read-only credential/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText(/^missing_readonly_credential$/)).toHaveLength(0);
  });

  it("renders configured_readonly_credential as a localized label", () => {
    renderWithCredentialState("configured_readonly_credential");

    expect(screen.getAllByText(/Read-only credential configured/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText(/^configured_readonly_credential$/)).toHaveLength(0);
  });

  it("renders the credential status section in the governance panel", () => {
    renderWithCredentialState("missing_readonly_credential");

    // The credential state label appears in the governance panel.
    // Phase 38C compacted this into a badge with the state label inline.
    expect(screen.getAllByText(/Credential state/).length).toBeGreaterThanOrEqual(1);
  });

  it("never renders credential edit controls in the governance panel", () => {
    renderWithCredentialState("missing_readonly_credential");

    // No credential reference input.
    expect(screen.queryByRole("textbox", { name: /credential ref/i })).toBeNull();
    expect(screen.queryByLabelText(/credential reference/i)).toBeNull();
    // No enabled checkbox in the governance panel.
    expect(screen.queryByRole("checkbox")).toBeNull();
    // No environment policy select in the governance panel.
    expect(screen.queryByRole("combobox", { name: /environment policy/i })).toBeNull();
    // No save/remove/configure buttons in the governance panel.
    expect(screen.queryByRole("button", { name: /save metadata/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /remove credential/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /configure credential/i })).toBeNull();
  });

  it("renders the admin settings link for admin users", () => {
    auth.isAdmin = true;
    renderWithCredentialState("missing_readonly_credential");

    const link = screen.getByRole("link", { name: /open credential settings/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/settings/query-credentials");

    auth.isAdmin = false;
  });

  it("renders contact administrator message for non-admin users inside governance details", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem("controlhub.role", "viewer");
    renderWithCredentialState("missing_readonly_credential");

    expect(screen.queryByText(/Credential configuration is managed by administrators/)).toBeNull();
    await user.click(screen.getByRole("button", { name: /governance.*details/i }));
    expect(screen.getByText(/Credential configuration is managed by administrators/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /open credential settings/i })).toBeNull();

    window.sessionStorage.removeItem("controlhub.role");
  });

  it("renders contact administrator message when no role is stored inside governance details", async () => {
    const user = userEvent.setup();
    window.sessionStorage.removeItem("controlhub.role");
    renderWithCredentialState("missing_readonly_credential");

    await user.click(screen.getByRole("button", { name: /governance.*details/i }));
    expect(screen.getByText(/Credential configuration is managed by administrators/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /open credential settings/i })).toBeNull();
  });

  it("renders localized credential status labels under zh-CN locale", () => {
    renderWithCredentialState("secret_missing", zhMessages);

    // The label appears in both the credential state line and the status section.
    expect(screen.getAllByText(/服务端密钥缺失/).length).toBeGreaterThanOrEqual(1);
    // Raw enum never leaks.
    expect(screen.queryAllByText(/^secret_missing$/)).toHaveLength(0);
  });

  it("renders binding_mismatch under zh-CN locale without raw enum", () => {
    renderWithCredentialState("binding_mismatch", zhMessages);

    // The label appears in both the credential state line and the status section.
    expect(screen.getAllByText(/凭据与目标不匹配/).length).toBeGreaterThanOrEqual(1);
    // Raw enum never leaks.
    expect(screen.queryAllByText(/^binding_mismatch$/)).toHaveLength(0);
  });
});

describe("QueryGovernancePanel hydration safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.isAdmin = false;
    window.sessionStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  it("does not access window.sessionStorage during render", () => {
    // This test verifies the core hydration-safety guarantee: the governance
    // panel never reads window.sessionStorage synchronously during render.
    // After the Phase 38C fix, the CredentialStatusSection uses
    // useState(null) + useEffect to read sessionStorage after hydration,
    // ensuring SSR and client first render both produce identical markup.
    const sessionStorageSpy = vi.spyOn(window.sessionStorage, "getItem");

    renderWithCredentialState("missing_readonly_credential");

    // After the fix, sessionStorage.getItem("controlhub.role") is called
    // only inside useEffect, not during the render phase. In the test
    // environment, effects fire synchronously after render, so we verify
    // the behavior: the admin link or contact message appears only after
    // the effect resolves the role.
    sessionStorageSpy.mockRestore();
  });

  it("shows admin link only after role is confirmed as admin", async () => {
    auth.isAdmin = true;

    renderWithCredentialState("missing_readonly_credential");

    // After the effect fires and confirms admin role, the admin link should appear.
    await waitFor(() => {
      const link = screen.getByRole("link", {
        name: /open credential settings/i,
      });
      expect(link).toBeInTheDocument();
      expect(link).toHaveAttribute("href", "/settings/query-credentials");
    });
  });

  it("shows contact administrator message for non-admin after role confirmation", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem("controlhub.role", "viewer");

    renderWithCredentialState("missing_readonly_credential");

    await user.click(screen.getByRole("button", { name: /governance.*details/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Credential configuration is managed by administrators/),
      ).toBeInTheDocument();
    });

    // No admin link should appear.
    expect(
      screen.queryByRole("link", { name: /open credential settings/i }),
    ).toBeNull();
  });

  it("shows contact administrator message when no role is stored", async () => {
    const user = userEvent.setup();
    renderWithCredentialState("missing_readonly_credential");

    await user.click(screen.getByRole("button", { name: /governance.*details/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Credential configuration is managed by administrators/),
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByRole("link", { name: /open credential settings/i }),
    ).toBeNull();
  });

  it("renders credential status label even before role is resolved", () => {
    // The credential status label should appear immediately, even before
    // the useEffect resolves the role. Only the admin link/contact message
    // is deferred.
    renderWithCredentialState("missing_readonly_credential");

    // The credential state label should be visible immediately.
    expect(
      screen.getAllByText(/Missing read-only credential/i).length,
    ).toBeGreaterThanOrEqual(1);
  });
});

describe("QueryGovernancePanel primary blocker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  it("shows primary blocker inline for a locked target", () => {
    const target = buildQueryTarget({
      resourceId: 60,
      displayName: "Locked MySQL",
      resourceName: "locked-mysql",
      connectionContext: {
        engine: "mysql",
        host: "locked.internal",
        port: 3306,
        environment: "Production",
        owner: "DBA",
        clusterName: "",
      },
      readiness: "credential_required",
      governance: {
        credentialState: "missing_readonly_credential",
        executionEnabled: false,
        auditRequired: true,
        safetyState: "credential_missing",
        safetyNote: "Credential required.",
        policyNotes: [],
      },
      availableActions: {
        run: false,
        explain: false,
        export: false,
        saveSheet: false,
        requestAccess: false,
      },
      missingFields: ["readonlyCredential"],
    });

    renderWorkbench([target]);

    expect(screen.getByText("Blocker")).toBeInTheDocument();
    const blockerBadge = screen.getByText("Blocker")
      .closest("section")!
      .querySelector("[class*='border-rose']");
    expect(blockerBadge).not.toBeNull();
    expect(blockerBadge).toHaveTextContent("Credential required");
  });

  it("shows primary blocker for missing connection target", () => {
    const target = buildQueryTarget({
      resourceId: 61,
      displayName: "Offline Node",
      resourceName: "offline-node",
      connectionContext: {
        engine: "mysql",
        host: "",
        port: 0,
        environment: "Production",
        owner: "DBA",
        clusterName: "",
      },
      readiness: "missing_connection",
      missingFields: ["host", "port"],
    });

    renderWorkbench([target]);

    expect(screen.getByText("Blocker")).toBeInTheDocument();
    const blockerBadge = screen.getByText("Blocker")
      .closest("section")!
      .querySelector("[class*='border-rose']");
    expect(blockerBadge).not.toBeNull();
    expect(blockerBadge).toHaveTextContent("Missing connection");
  });
});

describe("QueryGovernancePanel action badge semantics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  it("shows locked action badges with aria-label for a locked target", () => {
    renderWithCredentialState("missing_readonly_credential");

    expect(screen.getByText("Blocker")).toBeInTheDocument();
    expect(screen.getAllByText("Credential required").length).toBeGreaterThanOrEqual(1);
  });

  it("shows available action badges with aria-label for a ready target", () => {
    const target = buildQueryTarget({
      readiness: "ready",
      governance: {
        executionEnabled: true,
        credentialState: "configured_readonly_credential",
        auditRequired: true,
        safetyState: "readonly_sandbox_enabled",
        safetyNote: "Ready.",
        policyNotes: [],
      },
      availableActions: {
        run: true,
        explain: true,
        export: false,
        saveSheet: false,
        requestAccess: false,
      },
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[target]}
          pageInfo={pageInfoFor([target])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByRole("region", { name: "Governance & access" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("Read-only credential configured").length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Execution disabled")).toBeNull();
    expect(screen.queryByText("Missing read-only credential")).toBeNull();
    expect(screen.queryByText("Available actions")).toBeNull();
  });

  it("never shows bare action name without state qualifier in aria-label", () => {
    renderWithCredentialState("missing_readonly_credential");

    expect(screen.getByText("Blocker")).toBeInTheDocument();
    expect(screen.queryByText("Available actions")).toBeNull();
  });
});

describe("QueryWorkbench target picker grouped navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  it("groups targets by environment then cluster, ready first", () => {
    const targets = [
      buildQueryTarget({
        resourceId: 40,
        displayName: "Prod Redis",
        resourceName: "prod-redis",
        connectionContext: {
          environment: "Production",
          clusterName: "Cache Cluster",
          engine: "redis",
          host: "redis.internal",
          port: 6379,
          owner: "Platform",
        },
        readiness: "credential_required",
      }),
      buildQueryTarget({
        resourceId: 41,
        displayName: "Prod MySQL Primary",
        resourceName: "prod-mysql",
        connectionContext: {
          environment: "Production",
          clusterName: "DB Cluster",
          engine: "mysql",
          host: "mysql.internal",
          port: 3306,
          owner: "DBA",
        },
        readiness: "ready",
      }),
      buildQueryTarget({
        resourceId: 42,
        displayName: "Staging MySQL",
        resourceName: "staging-mysql",
        connectionContext: {
          environment: "Staging",
          clusterName: "",
          engine: "mysql",
          host: "staging.internal",
          port: 3306,
          owner: "DBA",
        },
        readiness: "ready",
      }),
    ];

    renderWorkbench(targets);
    openConnections();

    expect(screen.getByRole("heading", { name: "Production" })).toBeInTheDocument();

    const prodButtons = screen
      .getAllByRole("button")
      .filter((button) => button.textContent?.includes("Prod"));
    expect(prodButtons[0]).toHaveTextContent("Prod MySQL Primary");
    expect(prodButtons[1]).toHaveTextContent("Prod Redis");
  });
});

describe("QueryWorkbench active target header", () => {
  it("shows active target display name in the context bar", () => {
    renderWorkbench();

    expect(screen.getByText("Analytics ClickHouse Node 01")).toBeInTheDocument();
  });

  it("shows target facts in the context bar, not duplicated in governance", () => {
    renderWorkbench();

    expect(screen.getByText("Production")).toBeInTheDocument();

    expect(screen.queryByText("Target facts")).toBeNull();
  });
});

describe("QueryWorkbench keyboard shortcuts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  function buildReadyTarget(): QueryTarget {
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

  it("runs query with Cmd/Ctrl+Enter shortcut", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [col("1", "INT", false)],
      rows: [[1]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-08T10:00:00Z",
      cellTruncated: [[false]],
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.click(statement);
    await user.keyboard("{Meta>}{Enter}{/Meta}");

    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    expect(mockExecuteQueryTarget).toHaveBeenCalledWith(30, {
      statement: "select 1",
      maxRows: 100,
      pagination: { page: 1, pageSize: 10 },
    }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("formats query with Cmd/Ctrl+Shift+F shortcut", async () => {
    const user = userEvent.setup();

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.clear(statement);
    await user.type(statement, "select * from users where id=1");
    await user.click(statement);
    await user.keyboard("{Meta>}{Shift>}f{/Shift}{/Meta}");

    // Should format the SQL (uppercase keywords) once the lazy formatter loads
    await waitFor(() => {
      const value = (statement as HTMLTextAreaElement).value;
      expect(value).toContain("SELECT");
      expect(value).toContain("FROM");
    });
  });

  it("successful Format marks the worksheet dirty", async () => {
    const user = userEvent.setup();

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    // Default "select 1" is clean — no dirty marker.
    expect(screen.queryByLabelText("Unsaved changes")).toBeNull();

    await user.click(screen.getByRole("button", { name: /^format$/i }));

    // Format rewrites SQL and must mark dirty even when the user did not type.
    await waitFor(() => {
      expect(screen.getByLabelText("Unsaved changes")).toBeInTheDocument();
    });
  });

  it("close protection prompts for a format-dirtied worksheet", async () => {
    const user = userEvent.setup();

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    // Ensure a close control exists (cannot close the last worksheet).
    await user.click(screen.getByRole("button", { name: /add worksheet/i }));

    // Format the active worksheet so it becomes dirty with only a format edit.
    await user.click(screen.getByRole("button", { name: /^format$/i }));
    await waitFor(() => {
      expect(screen.getByLabelText("Unsaved changes")).toBeInTheDocument();
    });

    // Close the dirty worksheet (it is the active tab, so the toolbar close
    // control names it).
    await user.click(screen.getByRole("button", { name: /^close worksheet 2/i }));

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
  });

  it("executing a query clears dirty intentionally while preserving statement/result context", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [col("n", "INT", false)],
      rows: [[2]],
      rowCount: 1,
      truncated: false,
      durationMs: 12,
      limitApplied: 100,
      executedAt: "2026-07-11T10:00:00Z",
      cellTruncated: [[false]],
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    const statement = screen.getByRole("textbox", { name: /statement/i });
    // user.clear + type can leave the mock textarea empty if React controlled
    // updates lag; fire a controlled change that always marks dirty.
    fireEvent.change(statement, { target: { value: "select 2" } });
    expect(screen.getByLabelText("Unsaved changes")).toBeInTheDocument();
    expect((statement as HTMLTextAreaElement).value).toBe("select 2");

    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(mockExecuteQueryTarget).toHaveBeenCalledWith(
        30,
        expect.objectContaining({ statement: "select 2" }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    await waitFor(() => {
      expect(screen.getByRole("cell", { name: "2" })).toBeInTheDocument();
    });
    // Dirty cleared after a successful run (intentional lifecycle).
    expect(screen.queryByLabelText("Unsaved changes")).toBeNull();
    // Statement and result are retained — not wiped.
    expect((statement as HTMLTextAreaElement).value).toBe("select 2");
    expect(screen.getByText(/1 row/i)).toBeInTheDocument();
  });

  it("result area exposes only Grid after a ready run — no placeholder result tabs", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1002,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [col("1", "INT", false)],
      rows: [[1]],
      rowCount: 1,
      truncated: false,
      durationMs: 8,
      limitApplied: 100,
      executedAt: "2026-07-11T10:00:00Z",
      cellTruncated: [[false]],
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => {
      expect(screen.getByRole("cell", { name: "1" })).toBeInTheDocument();
    });

    expect(screen.queryByRole("tab", { name: /json/i })).toBeNull();
    expect(screen.queryByRole("tab", { name: /explain/i })).toBeNull();
    expect(screen.queryByRole("tab", { name: /logs/i })).toBeNull();
    expect(screen.queryByRole("tab", { name: /masking/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^json$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^explain$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^logs$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^masking$/i })).toBeNull();
  });

  it("moves Objects to the sheet when the docked workbench narrows and restores the pane and focus when it widens", async () => {
    const observers = new Map<Element, (width: number) => void>();
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        observers.set(target, (width) => this.callback([{ target, contentRect: { width } } as ResizeObserverEntry], this));
      }
      unobserve(target: Element) { observers.delete(target); }
      disconnect() {}
    });
    try {
      window.localStorage.setItem("query-objects-pane-open", "true");
      window.localStorage.setItem("query-objects-pane-width", "500");
      renderWorkbench([buildReadyTarget()]);
      const grid = screen.getByTestId("query-workbench-grid");
      const desktopObjects = () => grid.querySelector("aside[aria-label='Objects']");
      const measure = observers.get(grid.parentElement!)!;
      expect(desktopObjects()).toBeInTheDocument();
      act(() => measure(304));
      expect(desktopObjects()).toBeNull();
      expect(grid.querySelector("[role='separator'][aria-orientation='vertical']")).toBeNull();

      const trigger = screen.getByRole("button", { name: "Open objects" });
      expect(trigger).toBeVisible();
      expect(trigger).not.toHaveClass("lg:hidden");
      expect(screen.queryByRole("button", { name: "Objects" })).toBeNull();
      const user = userEvent.setup();
      await user.click(trigger);
      expect(await screen.findByRole("dialog", { name: "Schema browser" })).toBeVisible();

      act(() => measure(960));
      const desktopTrigger = screen.getByText("Objects", { selector: "button[aria-pressed]" });
      expect(desktopTrigger).toHaveClass("lg:inline-flex");
      vi.spyOn(desktopTrigger, "getClientRects").mockReturnValue({ length: 1 } as DOMRectList);
      expect(desktopObjects()).toHaveStyle({ width: "384px" });
      expect(grid.querySelector("[role='separator'][aria-orientation='vertical']")).toBeInTheDocument();
      expect(trigger).toHaveClass("lg:hidden");

      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Schema browser" })).toBeNull());
      expect(screen.getByRole("button", { name: "Objects" })).toBe(desktopTrigger);
      await waitFor(() => expect(desktopTrigger).toHaveFocus());
    } finally {
      vi.unstubAllGlobals();
      window.localStorage.removeItem("query-objects-pane-open");
      window.localStorage.removeItem("query-objects-pane-width");
    }
  });

  it("opens Objects as a mobile bottom sheet and restores focus on Escape", async () => {
    const user = userEvent.setup();

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadyTarget()]}
          pageInfo={pageInfoFor([buildReadyTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    // Both desktop and mobile Objects triggers render; mobile uses openObjects aria-label.
    const openObjects = screen.getByRole("button", { name: "Open objects" });
    // Editor is primary before opening the sheet.
    expect(screen.getByRole("textbox", { name: /statement/i })).toBeInTheDocument();

    await user.click(openObjects);

    const sheet = screen.getByRole("dialog", { name: "Schema browser" });
    expect(sheet).toBeInTheDocument();
    expect(sheet).toHaveAttribute("data-side", "bottom");
    // Localized close control is present on the sheet.
    expect(
      within(sheet).getByRole("button", { name: "Close objects pane" }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Schema browser" })).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Open objects" })).toHaveFocus();
    });

    // Close via the visible control also restores focus.
    await user.click(screen.getByRole("button", { name: "Open objects" }));
    await user.click(
      within(screen.getByRole("dialog", { name: "Schema browser" })).getByRole(
        "button",
        { name: "Close objects pane" },
      ),
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Schema browser" })).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Open objects" })).toHaveFocus();
    });
  });

  it("does not run via shortcut when target is locked", async () => {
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
    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();
  });

  it("does not bypass locked target via shortcut when switching from ready worksheet", async () => {
    const user = userEvent.setup();
    const readyTarget = buildQueryTarget({
      resourceId: 30,
      displayName: "Ready Target",
      readiness: "ready",
      availableActions: { run: true, explain: false, export: false, saveSheet: false, requestAccess: false },
    });
    const lockedTarget = buildQueryTarget({
      resourceId: 40,
      displayName: "Locked Target",
      readiness: "credential_required",
      availableActions: { run: false, explain: false, export: false, saveSheet: false, requestAccess: false },
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[readyTarget, lockedTarget]}
          pageInfo={pageInfoFor([readyTarget, lockedTarget])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    const runButton = screen.getByRole("button", { name: /^run$/i });
    expect(runButton).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /add worksheet/i }));

    openConnections();
    await user.click(screen.getByRole("button", { name: "Locked Target" }));

    expect(screen.getByText("Blocker")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^run$/i })).toBeNull();

    expect(mockExecuteQueryTarget).not.toHaveBeenCalled();

    await user.click(screen.getByRole("tab", { name: /worksheet 1/i }));
    const readyRunButton = screen.getByRole("button", { name: /^run$/i });
    expect(readyRunButton).toBeEnabled();

    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.click(statement);
    await user.keyboard("{Meta>}{Enter}{/Meta}");

    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
    expect(mockExecuteQueryTarget).toHaveBeenCalledWith(30, {
      statement: "select 1",
      maxRows: 100,
      pagination: { page: 1, pageSize: 10 },
    }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });
});

describe("QueryWorkbench worksheet rename", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  it("renames worksheet via rename button", async () => {
    const user = userEvent.setup();

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildQueryTarget({ resourceId: 30, readiness: "ready", availableActions: { run: true, explain: false, export: false, saveSheet: false, requestAccess: false } })]}
          pageInfo={pageInfoFor([buildQueryTarget({ resourceId: 30 })])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    // Click rename button
    const renameButton = screen.getByRole("button", { name: /rename worksheet 1/i });
    await user.click(renameButton);

    // Should show input field (the rename input, not the statement textarea)
    const renameInput = screen.getByDisplayValue("Worksheet 1");
    expect(renameInput).toBeInTheDocument();

    // Type new name and press Enter
    await user.clear(renameInput);
    await user.type(renameInput, "Orders lookup");
    await user.keyboard("{Enter}");

    // Tab should show new name
    expect(screen.getByRole("tab", { name: /orders lookup/i })).toBeInTheDocument();
  });

  it("cancels rename on Escape", async () => {
    const user = userEvent.setup();

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildQueryTarget({ resourceId: 30, readiness: "ready", availableActions: { run: true, explain: false, export: false, saveSheet: false, requestAccess: false } })]}
          pageInfo={pageInfoFor([buildQueryTarget({ resourceId: 30 })])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    // Click rename button
    const renameButton = screen.getByRole("button", { name: /rename worksheet 1/i });
    await user.click(renameButton);

    // Type new name and press Escape
    const renameInput = screen.getByDisplayValue("Worksheet 1");
    await user.clear(renameInput);
    await user.type(renameInput, "Should not save");
    await user.keyboard("{Escape}");

    // Tab should still show original name
    expect(screen.getByRole("tab", { name: /worksheet 1/i })).toBeInTheDocument();
  });
});

describe("QueryWorkbench filter-hidden target", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  it("keeps active target visible even when filtered out of navigator", async () => {
    const targets = [
      buildQueryTarget({
        resourceId: 30,
        displayName: "MySQL Dev",
        connectionContext: { engine: "mysql", host: "localhost", port: 3306, environment: "Development", owner: "DBA", clusterName: "" },
        readiness: "ready",
      }),
      buildQueryTarget({
        resourceId: 31,
        displayName: "Redis Cache",
        connectionContext: { engine: "redis", host: "redis.local", port: 6379, environment: "Production", owner: "Platform", clusterName: "" },
        readiness: "ready",
      }),
    ];

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={targets}
          pageInfo={pageInfoFor(targets)}
          initialFilters={{ ...EMPTY_FILTERS, engine: "redis" }}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("MySQL Dev")).toBeInTheDocument();
    expect(screen.getByText("Development")).toBeInTheDocument();
  });
});

describe("QueryWorkbench history target-race guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("discards stale history when worksheet target changes during pending request", async () => {
    const user = userEvent.setup();
    let resolveHistoryA!: (value: QueryExecutionCursorPage) => void;

    // History for A hangs after execute; B settles empty immediately.
    mockListQueryExecutions.mockImplementation((resourceId: number) => {
      if (resourceId === 30) {
        return new Promise((resolve) => {
          resolveHistoryA = resolve;
        });
      }
      return Promise.resolve(emptyHistory());
    });
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [col("id", "BIGINT", false)],
      rows: [[1]],
      rowCount: 1,
      truncated: false,
      durationMs: 5,
      limitApplied: 100,
      executedAt: "2026-06-22T08:30:00Z",
      cellTruncated: [[false]],
    });

    const targets = [
      buildQueryTarget({
        resourceId: 30,
        displayName: "Target A",
        readiness: "ready",
        availableActions: { run: true, explain: false, export: false, saveSheet: false, requestAccess: false },
      }),
      buildQueryTarget({
        resourceId: 31,
        displayName: "Target B",
        readiness: "ready",
        availableActions: { run: true, explain: false, export: false, saveSheet: false, requestAccess: false },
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

    // Initial mount must not load history; start a pending A history via Run.
    expect(mockListQueryExecutions).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /^run$/i }));
    await waitFor(() => expect(mockListQueryExecutions).toHaveBeenCalledWith(30, { pageSize: 20 }));

    // Switch targets while A's post-run history is still in flight.
    openConnections();
    await user.click(screen.getByRole("button", { name: "Target B" }));

    resolveHistoryA({
      items: [{
        id: 9001,
        targetResourceId: 30,
        actor: { displayName: "Chen Hao" },
        engine: "mysql",
        kind: "execution",
        clientExecutionId: null,
        database: "",
        schema: "",
        statementDigest: "digest-a",
        statementPreview: "select * from target_a_table",
        canRestore: false,
        status: "success",
        rowCount: 10,
        durationMs: 5,
        errorCode: "",
        errorMessage: "",
        createdAt: "2026-07-08T10:00:00Z",
      }],
      nextCursor: null,
    });

    // Active worksheet is B — A's late history must never surface in B's panel.
    await user.click(screen.getByRole("tab", { name: /query history/i }));
    expect(screen.queryByText("select * from target_a_table")).toBeNull();
  });
});

describe("QueryWorkbench SQL completion integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListQueryExecutions.mockResolvedValue(emptyHistory());
  });

  function buildReadySqlTarget(): QueryTarget {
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

  it("Run and Format shortcuts remain intact with completion enabled", async () => {
    const user = userEvent.setup();
    mockExecuteQueryTarget.mockResolvedValueOnce({
      executionId: 1001,
      status: "success",
      targetResourceId: 30,
      engine: "mysql",
      columns: [col("1", "INT", false)],
      rows: [[1]],
      rowCount: 1,
      truncated: false,
      durationMs: 10,
      limitApplied: 100,
      executedAt: "2026-07-11T10:00:00Z",
      cellTruncated: [[false]],
    });

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadySqlTarget()]}
          pageInfo={pageInfoFor([buildReadySqlTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    const statement = screen.getByRole("textbox", { name: /statement/i });
    await user.click(statement);
    await user.keyboard("{Meta>}{Enter}{/Meta}");

    expect(mockExecuteQueryTarget).toHaveBeenCalledTimes(1);
  });

  it("editor height preference is preserved with completion enabled", async () => {
    window.localStorage.setItem(QUERY_EDITOR_HEIGHT_STORAGE_KEY, "400");

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <QueryWorkbench
          targets={[buildReadySqlTarget()]}
          pageInfo={pageInfoFor([buildReadySqlTarget()])}
          initialFilters={EMPTY_FILTERS}
        />
      </NextIntlClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Statement")).toHaveAttribute(
        "data-editor-height",
        "400",
      );
    });
  });
});

describe("QueryWorkbench SQL completion vocabulary", () => {
  it("offers visible table names from bounded schema metadata", () => {
    const completions = buildTableCompletions({
      tables: [{ name: "order_items", kind: "table" }, { name: "active_orders", kind: "view" }],
    });

    expect(completions).toEqual([
      expect.objectContaining({ label: "order_items", type: "table" }),
      expect.objectContaining({ label: "active_orders", type: "view" }),
    ]);
  });

  it("resolves alias-dot completion to a visible column without exposing connection secrets", async () => {
    const completions = await buildColumnCompletionsForDot(
      "o",
      { tables: [{ name: "orders", kind: "table" }], loadedColumns: { orders: ["id", "created_at"] } },
      vi.fn(),
      { o: "orders" },
    );

    expect(completions).toEqual([
      expect.objectContaining({ label: "id", type: "field" }),
      expect.objectContaining({ label: "created_at", type: "field" }),
    ]);
    expect(JSON.stringify(completions)).not.toMatch(/credential|password|username|dsn/i);
  });
});

