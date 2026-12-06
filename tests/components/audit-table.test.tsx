import { NextIntlClientProvider } from "next-intl";
import { formatDateTime } from "@/lib/format";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuditTable } from "@/components/audits/audit-table";
import messages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import type { AuditEventViewModel } from "@/types/view-models";

let currentSearchParams = new URLSearchParams("page=4&pageSize=25");
const replace = vi.fn((url: string) => {
  currentSearchParams = new URL(url, "http://localhost").searchParams;
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/audits",
  useSearchParams: () => currentSearchParams,
}));

const defaultEvents: AuditEventViewModel[] = [
  {
    id: 1,
    actorUserId: 1,
    actorLabel: "Platform Ops",
    targetResourceId: 1,
    targetResourceName: "Orders API",
    environmentLabel: "Production",
    eventType: "resource.updated",
    result: "success",
    changes: [
      {
        field: "identity.displayName",
        operation: "update",
        before: "Orders service",
        after: "Orders API",
      },
    ],
    createdAt: "2026-04-14T10:00:00Z",
  },
];

function renderTable(
  locale = "en",
  localizedMessages: typeof messages = messages,
  events: AuditEventViewModel[] = defaultEvents,
) {

  const table = () => (
    <NextIntlClientProvider locale={locale} messages={localizedMessages}>
      <AuditTable
        events={events}
        pageInfo={{
          page: 4,
          pageSize: 25,
          totalItems: 100,
          totalPages: 4,
          hasNextPage: false,
          hasPreviousPage: true,
        }}
      />
    </NextIntlClientProvider>
  );
  const rendered = render(table());

  return {
    ...rendered,
    rerenderTable: () => rendered.rerender(table()),
  };
}

describe("AuditTable", () => {
  afterEach(() => vi.useRealTimers());

  beforeEach(() => {
    replace.mockClear();
    currentSearchParams = new URLSearchParams("page=4&pageSize=25");
    window.history.replaceState({}, "", "/audits?page=4&pageSize=25");
  });

  it("shows known audit filter options even when the current page omits them", async () => {
    const user = userEvent.setup();

    renderTable();

    await user.click(screen.getByRole("button", { name: "Event type" }));

    expect(await screen.findByRole("menuitemcheckbox", { name: "Resource updated" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Resource created" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Relation created" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Inventory profile updated" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Inventory relationship deleted" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Query executed" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Query execution killed" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Query access request submitted" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Query access request approved" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Query access request rejected" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Query access request revoked" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Query access request canceled" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Related record navigation" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Login" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Machine principal created" })).toBeVisible();
  });

  it("keeps auth and query filter options when the current page is empty", async () => {
    const user = userEvent.setup();

    renderTable("en", messages, []);

    await user.click(screen.getByRole("button", { name: "Event type" }));
    expect(await screen.findByRole("menuitemcheckbox", { name: "Login" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Bearer authentication" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "Query explain" })).toBeVisible();
    expect(screen.queryByRole("menuitemcheckbox", { name: "Auth.Login" })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Result" }));
    expect(await screen.findByRole("menuitemcheckbox", { name: "succeeded" })).toBeVisible();
    expect(screen.getByRole("menuitemcheckbox", { name: "denied" })).toBeVisible();
  });

  it("localizes auth login rows and filter options in zh-CN instead of Title Case English", async () => {
    const user = userEvent.setup();

    renderTable("zh-CN", zhMessages, [
      {
        id: 2,
        actorUserId: 1,
        actorLabel: "Platform Ops",
        targetResourceId: 1,
        targetResourceName: "Orders API",
        environmentLabel: "Production",
        eventType: "auth.login",
        result: "succeeded",
        createdAt: "2026-04-14T10:00:00Z",
      },
    ]);

    expect(screen.getByText("登录")).toBeInTheDocument();
    expect(screen.queryByText("Auth.Login")).not.toBeInTheDocument();
    expect(screen.queryByText("Succeeded")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "事件类型" }));
    expect(await screen.findByRole("menuitemcheckbox", { name: "登录" })).toBeVisible();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "结果" }));
    expect(await screen.findByRole("menuitemcheckbox", { name: "已成功" })).toBeVisible();
  });

  it("updates eventType in the URL and resets to the first page", async () => {
    const user = userEvent.setup();

    renderTable();

    await user.click(screen.getByRole("button", { name: "Event type" }));
    await user.click(
      await screen.findByRole("menuitemcheckbox", { name: "Resource updated" }),
    );

    expect(replace).toHaveBeenLastCalledWith(
      "/audits?page=1&pageSize=25&eventType=resource.updated",
    );
  });

  it("updates result in the URL and resets to the first page", async () => {
    const user = userEvent.setup();

    renderTable();

    await user.click(screen.getByRole("button", { name: "Result" }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "success" }));

    expect(replace).toHaveBeenLastCalledWith(
      "/audits?page=1&pageSize=25&result=success",
    );
  });

  it("keeps a pending local draft through stale URL state and navigates only the final value", () => {
    vi.useFakeTimers();
    currentSearchParams = new URLSearchParams(
      "page=4&pageSize=25&eventType=resource.updated&result=success&q=Admin",
    );

    const { rerenderTable } = renderTable();

    const searchInput = screen.getByRole("textbox");
    expect(searchInput).toHaveValue("Admin");

    fireEvent.change(searchInput, { target: { value: "O" } });
    currentSearchParams = new URLSearchParams(
      "page=1&pageSize=25&eventType=resource.updated&result=success&q=O",
    );
    fireEvent.change(searchInput, { target: { value: "Orders" } });

    // WHY: an old navigation response must not overwrite the newer local draft.
    expect(searchInput).toHaveValue("Orders");
    expect(replace).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(300));

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(
      "/audits?page=1&pageSize=25&eventType=resource.updated&result=success&q=Orders",
    );

    currentSearchParams = new URLSearchParams("page=1&pageSize=25&q=Older");
    rerenderTable();
    expect(searchInput).toHaveValue("Orders");

    currentSearchParams = new URLSearchParams("page=1&pageSize=25&q=Orders");
    rerenderTable();
    currentSearchParams = new URLSearchParams("page=1&pageSize=25&q=External");
    rerenderTable();
    expect(searchInput).toHaveValue("External");
  });

  it("accepts popstate during a pending edit without allowing the old timer to navigate", () => {
    vi.useFakeTimers();
    currentSearchParams = new URLSearchParams("page=1&pageSize=25&q=Admin");
    window.history.replaceState({}, "", "/audits?page=1&pageSize=25&q=Admin");
    const { rerenderTable } = renderTable();
    const searchInput = screen.getByRole("textbox");

    fireEvent.change(searchInput, { target: { value: "Orders" } });
    currentSearchParams = new URLSearchParams("page=1&pageSize=25&q=External");
    window.history.pushState({}, "", "/audits?page=1&pageSize=25&q=External");
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    rerenderTable();

    expect(searchInput).toHaveValue("External");
    act(() => vi.advanceTimersByTime(300));
    expect(replace).not.toHaveBeenCalled();
    expect(searchInput).toHaveValue("External");
  });

  it("reconciles browser navigation changes from the URL into the search input", () => {
    currentSearchParams = new URLSearchParams("page=1&pageSize=25&q=Admin");
    const { rerenderTable } = renderTable();

    expect(screen.getByRole("textbox")).toHaveValue("Admin");

    currentSearchParams = new URLSearchParams("page=1&pageSize=25&q=Orders");
    rerenderTable();

    expect(screen.getByRole("textbox")).toHaveValue("Orders");
  });

  it("renders created timestamps using the active locale", () => {
    const expected = formatDateTime("2026-04-14T10:00:00Z", "en");

    renderTable();

    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it("renders recent timestamps with the active locale", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-14T10:01:00Z"));

    renderTable("zh-CN", zhMessages);

    expect(screen.getByText("1分钟前")).toBeInTheDocument();
  });

  it("shows server-owned field changes with before and after values", () => {
    renderTable();

    expect(screen.getByText("identity.displayName")).toBeInTheDocument();
    expect(screen.getByText("Updated")).toBeInTheDocument();
    expect(screen.getByText("Orders service")).toBeInTheDocument();
    expect(screen.getByText("Orders API", { selector: "code" })).toBeInTheDocument();
  });

  it("localizes the closed change operation vocabulary", () => {
    renderTable("zh-CN", zhMessages);

    expect(screen.getByText("更新")).toBeInTheDocument();
  });
});
