import { IntlProvider } from "use-intl";
import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "@/components/app-shell/command-palette";
import messages from "@/messages/en.json";

let isAdmin = true;
let pathname = "/overview";
const { listResourcesMock, listEnvironmentsMock, routerPushMock } = vi.hoisted(() => ({
  listResourcesMock: vi.fn(),
  listEnvironmentsMock: vi.fn(),
  routerPushMock: vi.fn(),
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => isAdmin,
}));

vi.mock("@/services/resources", () => ({
  listResources: listResourcesMock,
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: listEnvironmentsMock,
}));

vi.mock("@/components/providers/environment-provider", () => ({
  useEnvironment: () => ({
    environments: [
      { id: 7, name: "Production", slug: "production", description: "", createdAt: "2026-01-01T00:00:00Z" },
    ],
  }),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: vi.fn(), theme: "light" }),
}));

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: routerPushMock }),
  usePathname: () => pathname,
}));

function renderPalette() {
  render(
    <IntlProvider locale="en" messages={messages}>
      <CommandPalette open onOpenChange={() => undefined} />
    </IntlProvider>,
  );
}

describe("CommandPalette", () => {
  beforeEach(() => {
    isAdmin = true;
    pathname = "/overview";
    listResourcesMock.mockReset();
    listEnvironmentsMock.mockReset();
    listEnvironmentsMock.mockResolvedValue([
      { id: 7, name: "Production", slug: "production", description: "", createdAt: "2026-01-01T00:00:00Z" },
    ]);
    routerPushMock.mockReset();
  });

  it("blocks the command shortcut while the BYOA modal owns focus", () => {
    const onOpenChange = vi.fn();
    const surface = (modalOpen: boolean) => (
      <IntlProvider locale="en" messages={messages}>
        {modalOpen && <button autoFocus data-byoa-modal-open="true">Close BYOA</button>}
        <CommandPalette open={false} onOpenChange={onOpenChange} />
      </IntlProvider>
    );
    const { rerender } = render(surface(true));
    const close = screen.getByRole("button", { name: "Close BYOA" });
    expect(fireEvent.keyDown(close, { key: "k", metaKey: true })).toBe(false);
    expect(close).toHaveFocus();
    expect(onOpenChange).not.toHaveBeenCalled();
    rerender(surface(false));
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it("closes an open command palette with the shortcut while a BYOA modal owns focus", () => {
    const onOpenChange = vi.fn();
    render(
      <IntlProvider locale="en" messages={messages}>
        <button autoFocus data-byoa-modal-open="true">Close BYOA</button>
        <CommandPalette open onOpenChange={onOpenChange} />
      </IntlProvider>,
    );

    fireEvent.keyDown(screen.getByRole("combobox"), { key: "k", metaKey: true });

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows the create-resource command and domain navigation groups for administrators", () => {
    renderPalette();

    expect(screen.getByText("New resource")).toBeInTheDocument();
    expect(screen.getByText("Operations")).toBeInTheDocument();
    expect(screen.getByText("Inventory & Topology")).toBeInTheDocument();
    expect(screen.getByText("Data Workbench")).toBeInTheDocument();
    expect(screen.getByText("Governance & Settings")).toBeInTheDocument();
    expect(screen.getByText("Overview")).toBeInTheDocument();
  });

  it("opens saved investigations for non-admin operators", async () => {
    isAdmin = false;
    const user = userEvent.setup();

    renderPalette();
    await user.click(screen.getByRole("option", { name: "Investigations" }));

    await waitFor(() => expect(routerPushMock).toHaveBeenCalledWith("/investigations"));
  });

  it("hides the create-resource command for non-admin operators (server stays authoritative)", () => {
    isAdmin = false;

    renderPalette();

    expect(screen.queryByText("New resource")).toBeNull();
    // Read navigation stays available to every operator.
    expect(screen.getByText("Overview")).toBeInTheDocument();
  });

  it("shows and keyboard-navigates a server match whose display name excludes the query", async () => {
    listResourcesMock.mockResolvedValue({
      items: [{
        id: 79,
        displayName: "Orders database",
        resourceType: "database_instance",
        environmentId: 7,
        healthStatus: "warning",
      }],
      pageInfo: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
    });
    const user = userEvent.setup();

    renderPalette();
    await user.type(screen.getByPlaceholderText("Search resources, owners, hostname, IP, IDs"), "10.0.0.7");

    await waitFor(() => {
      // WHY: the palette is a cross-inventory finder, so every CI type is
      // searched server-side without a type filter and has a bounded payload.
      expect(listResourcesMock).toHaveBeenCalledWith({ q: "10.0.0.7", pageSize: 10 });
    });
    expect(listEnvironmentsMock).not.toHaveBeenCalled();
    expect(await screen.findByRole("option", { name: /Orders database/i })).toBeVisible();
    expect(screen.queryByText("No results found.")).toBeNull();
    expect(await screen.findByText("DB Instance")).toBeInTheDocument();
    expect(screen.getByText("Production")).toBeInTheDocument();
    expect(screen.getByText("Warning")).toBeInTheDocument();
    expect(screen.queryByText("Overview")).toBeNull();
    await user.keyboard("{Enter}");

    expect(routerPushMock).toHaveBeenCalledWith("/resources/79");
  });

  it("keeps empty-query commands out of search results and recovers from stale or failed searches", async () => {
    let resolveFirst: (value: { items: []; pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number } }) => void;
    listResourcesMock
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockRejectedValueOnce(new Error("network"));
    const user = userEvent.setup();

    renderPalette();
    expect(screen.getByText("Overview")).toBeInTheDocument();
    expect(screen.getByText("Light")).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText("Search resources, owners, hostname, IP, IDs"), "old");
    await waitFor(() => expect(listResourcesMock).toHaveBeenCalledTimes(1));
    await user.clear(screen.getByPlaceholderText("Search resources, owners, hostname, IP, IDs"));
    await user.type(screen.getByPlaceholderText("Search resources, owners, hostname, IP, IDs"), "new");
    await waitFor(() => expect(listResourcesMock).toHaveBeenCalledTimes(2));
    resolveFirst!({ items: [], pageInfo: { page: 1, pageSize: 10, totalItems: 0, totalPages: 0 } });

    await waitFor(() => {
      // WHY: a late response or failed request must not restore obsolete results
      // or empty-query commands while the operator is searching.
      expect(screen.queryByText("Overview")).toBeNull();
    });
  });

  it("hides worksheet commands outside /query", () => {
    renderPalette();

    // WHY: these commands act on the current worksheet, so they must not appear
    // where no workbench context exists.
    expect(screen.queryByText("New worksheet for this target")).toBeNull();
    expect(screen.queryByText("Open this worksheet's query history")).toBeNull();
  });

  it("dispatches a worksheet command on /query without running SQL", async () => {
    pathname = "/query";
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ command: string }>).detail.command);
    };
    window.addEventListener("query-worksheet-command", listener);
    const user = userEvent.setup();

    renderPalette();
    expect(screen.getByText("New worksheet for this target")).toBeInTheDocument();
    await user.click(screen.getByText("Open this worksheet's query history"));

    // Dispatch waits for the close to commit so the panel's focus wins.
    await waitFor(() => expect(received).toEqual(["history"]));
    expect(routerPushMock).not.toHaveBeenCalled();
    window.removeEventListener("query-worksheet-command", listener);
  });
});
