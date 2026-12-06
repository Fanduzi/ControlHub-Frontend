import { NextIntlClientProvider } from "next-intl";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/active-queries", async () => {
  const actual = await vi.importActual("@/services/active-queries");
  return {
    ...actual,
    listActiveQueries: vi.fn(),
    killActiveQuery: vi.fn(),
  };
});

import {
  ActiveQueriesSheet,
  formatElapsedDuration,
} from "@/components/query/active-queries-sheet";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  killActiveQuery,
  listActiveQueries,
} from "@/services/active-queries";
import { ApiError } from "@/services/api-client";
import type { ActiveQueryItem } from "@/types/active-query";

const mockListActiveQueries = vi.mocked(listActiveQueries);
const mockKillActiveQuery = vi.mocked(killActiveQuery);

function makeItem(overrides: Partial<ActiveQueryItem> = {}): ActiveQueryItem {
  return {
    activeId: "act-1",
    targetResourceId: 22,
    targetDisplayName: "Local MySQL Query Dev",
    engine: "mysql",
    database: "query_e2e",
    schema: null,
    actorType: "operator",
    actorUserId: 3,
    actorEmail: "editor@example.invalid",
    actorMachinePrincipalId: null,
    actorMachinePrincipalName: null,
    ownerUserId: 3,
    startedAt: "2026-12-06T12:00:00Z",
    elapsedMs: 1_400,
    cancelRequested: false,
    canKill: true,
    ...overrides,
  };
}

function renderSheet(locale: "en" | "zh-CN" = "en") {
  const messages = locale === "zh-CN" ? zhMessages : enMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <ActiveQueriesSheet />
    </NextIntlClientProvider>,
  );
}

describe("formatElapsedDuration", () => {
  it("formats sub-second, short, minute, hour, and invalid durations concisely", () => {
    expect(formatElapsedDuration(-50)).toBe("0ms");
    expect(formatElapsedDuration(Number.NaN)).toBe("0ms");
    expect(formatElapsedDuration(450)).toBe("450ms");
    expect(formatElapsedDuration(1_400)).toBe("1.4s");
    expect(formatElapsedDuration(12_300)).toBe("12s");
    expect(formatElapsedDuration(65_000)).toBe("1m 05s");
    expect(formatElapsedDuration(3_720_000)).toBe("1h 02m");
  });
});

describe("ActiveQueriesSheet", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not fetch until opened, renders operator and MCP runs, and supports manual refresh", async () => {
    const user = userEvent.setup();
    const operatorRun = makeItem({
      activeId: "act-op",
      targetDisplayName: "Orders Primary",
      engine: "mysql",
      database: "orders",
      schema: null,
      elapsedMs: 1_400,
    });
    const mcpRun = makeItem({
      activeId: "act-mcp",
      targetResourceId: 23,
      targetDisplayName: "Analytics PG",
      engine: "postgresql",
      database: "labdb",
      schema: "e2e",
      actorType: "machine",
      actorUserId: null,
      actorEmail: null,
      actorMachinePrincipalId: 9,
      actorMachinePrincipalName: "copilot-ro",
      elapsedMs: 65_000,
      cancelRequested: true,
    });
    const nonKillable = makeItem({
      activeId: "act-other",
      targetDisplayName: "Read Only Redis",
      engine: "redis",
      database: null,
      schema: null,
      actorEmail: "other@example.invalid",
      elapsedMs: 12_000,
      canKill: false,
    });

    mockListActiveQueries
      .mockResolvedValueOnce({ items: [operatorRun, mcpRun, nonKillable] })
      .mockResolvedValueOnce({ items: [] });

    renderSheet();

    expect(mockListActiveQueries).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("active-queries-trigger"));

    const opRow = await screen.findByTestId("active-query-row-act-op");
    expect(within(opRow).getByText("Orders Primary")).toBeVisible();
    expect(within(opRow).getByText("mysql")).toBeVisible();
    expect(within(opRow).getByText("orders")).toBeVisible();
    expect(within(opRow).getByText("editor@example.invalid")).toBeVisible();
    expect(within(opRow).getByText("1.4s")).toBeVisible();
    expect(within(opRow).getByTestId("active-query-kill-act-op")).toBeEnabled();

    const mcpRow = screen.getByTestId("active-query-row-act-mcp");
    expect(within(mcpRow).getByText("Analytics PG")).toBeVisible();
    expect(within(mcpRow).getByText("postgresql")).toBeVisible();
    expect(within(mcpRow).getByText("labdb / e2e")).toBeVisible();
    expect(within(mcpRow).getByText("MCP: copilot-ro")).toBeVisible();
    expect(within(mcpRow).getByText("1m 05s")).toBeVisible();
    const cancelingBtn = within(mcpRow).getByTestId("active-query-kill-act-mcp");
    expect(cancelingBtn).toBeDisabled();
    expect(cancelingBtn).toHaveTextContent("Canceling…");

    const otherRow = screen.getByTestId("active-query-row-act-other");
    expect(within(otherRow).getByText("12s")).toBeVisible();
    expect(
      within(otherRow).queryByTestId("active-query-kill-act-other"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("active-queries-refresh"));
    expect(await screen.findByText("No active queries")).toBeVisible();
    expect(mockListActiveQueries).toHaveBeenCalledTimes(2);
  });

  it("polls every 3s while open and stops polling and aborts on close", async () => {
    vi.useFakeTimers();
    mockListActiveQueries.mockResolvedValue({ items: [makeItem()] });

    renderSheet();

    fireEvent.click(screen.getByTestId("active-queries-trigger"));
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockListActiveQueries).toHaveBeenCalledTimes(1);
    const firstSignal = mockListActiveQueries.mock.calls[0]?.[0]?.signal;
    expect(firstSignal).toBeDefined();

    await act(async () => {
      vi.advanceTimersByTime(3_000);
      await Promise.resolve();
    });
    expect(mockListActiveQueries).toHaveBeenCalledTimes(2);

    const pendingSignal = mockListActiveQueries.mock.calls[1]?.[0]?.signal;
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(pendingSignal?.aborted).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(9_000);
      await Promise.resolve();
    });
    expect(mockListActiveQueries).toHaveBeenCalledTimes(2);
  });

  it("confirms kill with optional reason, transitions row to canceling, and refreshes", async () => {
    const user = userEvent.setup();
    const running = makeItem({ activeId: "act-run" });

    mockListActiveQueries
      .mockResolvedValueOnce({ items: [running] })
      .mockResolvedValueOnce({
        items: [{ ...running, cancelRequested: true }],
      });
    mockKillActiveQuery.mockResolvedValueOnce({
      activeId: "act-run",
      status: "cancel_requested",
      killedByUserId: 1,
      killedAt: "2026-12-06T12:01:00Z",
    });

    renderSheet();
    await user.click(screen.getByTestId("active-queries-trigger"));
    const row = await screen.findByTestId("active-query-row-act-run");

    // Cancel closes inline confirmation without issuing a kill request.
    await user.click(within(row).getByTestId("active-query-kill-act-run"));
    const reasonInput = within(row).getByTestId("active-query-kill-reason");
    expect(reasonInput).toHaveAttribute("maxLength", "200");
    await user.click(within(row).getByRole("button", { name: "Cancel" }));
    expect(
      within(row).queryByTestId("active-query-kill-reason"),
    ).not.toBeInTheDocument();
    expect(mockKillActiveQuery).not.toHaveBeenCalled();

    // Confirming sends the reason and transitions to Canceling…
    await user.click(within(row).getByTestId("active-query-kill-act-run"));
    await user.type(
      within(row).getByTestId("active-query-kill-reason"),
      "runaway full table scan",
    );
    await user.click(within(row).getByTestId("active-query-kill-confirm"));

    await waitFor(() => {
      expect(mockKillActiveQuery).toHaveBeenCalledWith(
        "act-run",
        "runaway full table scan",
      );
    });
    const killBtn = await within(row).findByTestId("active-query-kill-act-run");
    expect(killBtn).toBeDisabled();
    expect(killBtn).toHaveTextContent("Canceling…");
    expect(mockListActiveQueries).toHaveBeenCalledTimes(2);
  });

  it("handles 404 already-finished gracefully and refreshes the list", async () => {
    const user = userEvent.setup();
    const finishing = makeItem({ activeId: "act-404" });

    mockListActiveQueries
      .mockResolvedValueOnce({ items: [finishing] })
      .mockResolvedValueOnce({ items: [] });
    mockKillActiveQuery.mockRejectedValueOnce(
      new ApiError(404, "internal mysql thread 99 gone", undefined, "not_found"),
    );

    renderSheet();
    await user.click(screen.getByTestId("active-queries-trigger"));
    const row = await screen.findByTestId("active-query-row-act-404");

    await user.click(within(row).getByTestId("active-query-kill-act-404"));
    await user.click(within(row).getByTestId("active-query-kill-confirm"));

    expect(await screen.findByText("Query already finished.")).toBeVisible();
    expect(screen.queryByText(/thread 99/i)).not.toBeInTheDocument();
    expect(await screen.findByText("No active queries")).toBeVisible();
    expect(mockListActiveQueries).toHaveBeenCalledTimes(2);
  });

  it("shows controlled load and kill errors without leaking raw backend text and recovers via Retry", async () => {
    const user = userEvent.setup();
    mockListActiveQueries
      .mockRejectedValueOnce(new Error("raw postgres socket leak"))
      .mockResolvedValueOnce({ items: [makeItem({ activeId: "act-err" })] });
    mockKillActiveQuery.mockRejectedValueOnce(
      new ApiError(403, "raw secret RBAC dump", undefined, "forbidden"),
    );

    renderSheet();
    await user.click(screen.getByTestId("active-queries-trigger"));

    expect(
      await screen.findByText("Could not load active queries."),
    ).toBeVisible();
    expect(screen.queryByText(/socket leak/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    const row = await screen.findByTestId("active-query-row-act-err");

    await user.click(within(row).getByTestId("active-query-kill-act-err"));
    await user.click(within(row).getByTestId("active-query-kill-confirm"));

    expect(
      await within(row).findByText(enMessages.errors.codes.forbidden),
    ).toBeVisible();
    expect(screen.queryByText(/RBAC dump/i)).not.toBeInTheDocument();
  });

  it("renders zh-CN messages cleanly and preserves EN/zh-CN key parity", async () => {
    const user = userEvent.setup();
    mockListActiveQueries.mockResolvedValueOnce({
      items: [
        makeItem({
          activeId: "act-zh",
          actorType: "machine",
          actorEmail: null,
          actorMachinePrincipalName: "agent-zh",
        }),
      ],
    });

    renderSheet("zh-CN");
    await user.click(screen.getByTestId("active-queries-trigger"));

    expect(
      await screen.findByRole("heading", { name: "活跃查询" }),
    ).toBeVisible();
    const row = await screen.findByTestId("active-query-row-act-zh");
    expect(within(row).getByText("MCP: agent-zh")).toBeVisible();
    await user.click(within(row).getByTestId("active-query-kill-act-zh"));
    expect(within(row).getByTestId("active-query-kill-confirm")).toHaveTextContent(
      "确认终止",
    );

    expect(
      Object.keys(enMessages.queryWorkbench.activeQueries).sort(),
    ).toEqual(Object.keys(zhMessages.queryWorkbench.activeQueries).sort());
    expect(enMessages.activityTimeline.eventTypes.query_execution_killed).toBeTruthy();
    expect(zhMessages.activityTimeline.eventTypes.query_execution_killed).toBeTruthy();
  });
});
