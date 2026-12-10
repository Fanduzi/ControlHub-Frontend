import { IntlProvider } from "use-intl";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: vi.fn(), theme: "light", resolvedTheme: "light" }),
}));

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/query",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => false,
}));

vi.mock("@/components/providers/environment-provider", () => ({
  useEnvironment: () => ({
    environments: [],
    currentEnvironmentId: null,
    setEnvironmentId: vi.fn(),
  }),
}));

vi.mock("@/components/providers/operator-session-provider", () => ({
  useOperatorSession: () => ({
    provided: true,
    identity: { email: "op@example.com", displayName: "Operator", role: "editor" },
  }),
}));

vi.mock("@/components/providers/accent-provider", () => ({
  useAccent: () => ({ accent: "blue", setAccent: vi.fn() }),
}));

vi.mock("@/components/providers/locale-provider", () => ({
  useAppLocale: () => ({ locale: "en", setLocale: vi.fn() }),
}));

vi.mock("@/services/query-workspace", () => ({
  getQueryWorkspace: vi.fn().mockResolvedValue({
    worksheets: [],
    version: 0,
    updatedAt: "2026-12-01T00:00:00Z",
  }),
  putQueryWorkspace: vi.fn().mockImplementation(async (version: number, worksheets: unknown[]) => ({
    worksheets,
    version: version + 1,
    updatedAt: "2026-12-01T00:00:00Z",
  })),
}));

vi.mock("@/services/query-schema", () => ({
  getSchemaDatabases: vi.fn().mockResolvedValue({ items: [], defaultDatabase: null }),
  getSchemaSchemas: vi.fn().mockResolvedValue({ items: [] }),
  getSchemaObjects: vi.fn().mockResolvedValue({ items: [] }),
  getObjectDetails: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/services/query-saved-statements", async () => {
  const actual = await vi.importActual("@/services/query-saved-statements");
  return {
    ...actual,
    listQuerySavedStatements: vi.fn().mockResolvedValue({ items: [] }),
  };
});

vi.mock("@/services/query-executions", async () => {
  const actual = await vi.importActual("@/services/query-executions");
  return {
    ...actual,
    executeQueryTarget: vi.fn(),
    explainQueryTarget: vi.fn(),
    listQueryExecutions: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    getQueryExecutionStatement: vi.fn(),
    navigateRelatedRecords: vi.fn(),
  };
});

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (v: string) => void;
    ariaLabel?: string;
  }) => (
    <textarea
      aria-label={ariaLabel}
      data-testid="mock-sql-editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { AppShell } from "@/components/app-shell/app-shell";
import { ConnectionTargetGroups } from "@/components/query/query-connection-navigator-list";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { ExplainPanel } from "@/components/query/query-explain-panel";
import { QueryHistoryPanel } from "@/components/query/query-history-panel";
import { QueryWorkbenchNavigator } from "@/components/query/query-workbench-navigator";
import { SchemaCatalog } from "@/lib/schema-catalog";
import enMessages from "@/messages/en.json";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { QueryExecutionRecord } from "@/types/query-execution";

function renderIntl(ui: React.ReactElement) {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      {ui}
    </IntlProvider>,
  );
}

function assertValidTablistsAndButtons(root: HTMLElement) {
  const tablists = root.querySelectorAll<HTMLElement>('[role="tablist"]');
  expect(tablists.length).toBeGreaterThan(0);

  for (const tablist of tablists) {
    // Every direct child of a tablist must be a tab (no buttons/inputs nested inside).
    const directChildren = Array.from(tablist.children);
    expect(directChildren.length).toBeGreaterThan(0);
    for (const child of directChildren) {
      expect(child.getAttribute("role")).toBe("tab");
    }

    const tabs = Array.from(tablist.querySelectorAll<HTMLElement>('[role="tab"]'));
    const selectedTabs = tabs.filter((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selectedTabs).toHaveLength(1);

    for (const tab of tabs) {
      const controls = tab.getAttribute("aria-controls");
      if (tab.getAttribute("aria-selected") === "true") {
        if (controls !== null) {
          const panel = document.getElementById(controls);
          expect(panel).not.toBeNull();
          expect(panel?.getAttribute("role")).toBe("tabpanel");
          expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
        }
      } else {
        // Inactive tabs must not reference an unmounted panel or claim another tab's panel.
        expect(controls).toBeNull();
      }
    }
  }

  // Every interactive button must expose a non-empty accessible name.
  const buttons = root.querySelectorAll<HTMLButtonElement>("button");
  for (const button of buttons) {
    if (button.getAttribute("aria-hidden") === "true") continue;
    const accessibleName = (
      button.getAttribute("aria-label") ??
      button.textContent ??
      ""
    ).trim();
    expect(accessibleName.length).toBeGreaterThan(0);
  }
}

describe("UX-03 Query Workbench Accessibility Structure & Status Contrast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("maintains valid tablist -> tab -> tabpanel ARIA relationships across worksheet, history, and saved-statement sections", async () => {
    const user = userEvent.setup();
    const readyTarget = buildQueryTarget({
      resourceId: 101,
      displayName: "Primary MySQL",
      readiness: "ready",
      availableActions: { run: true, explain: true, export: true },
    });

    const { container } = renderIntl(
      <QueryEditorShell
        targets={[readyTarget]}
        activeTarget={readyTarget}
        targetSelectionVersion={0}
        onActiveTargetChange={() => undefined}
        schemaStore={new SchemaCatalog()}
      />,
    );

    await screen.findByRole("tab", { name: /Worksheet 1/ });
    assertValidTablistsAndButtons(container);

    // Add a second worksheet and mark it dirty: inactive tab drops aria-controls,
    // dirty marker carries a valid img role instead of prohibited generic aria-label.
    await user.click(screen.getByRole("button", { name: "Add worksheet" }));
    const editor = screen.getByTestId("mock-sql-editor");
    await user.type(editor, " -- dirty");
    assertValidTablistsAndButtons(container);
    const dirtyIndicator = screen.getByLabelText("Unsaved changes");
    expect(dirtyIndicator).toHaveAttribute("role", "img");

    // Switch through History and Saved statements section tabs.
    await user.click(screen.getByRole("tab", { name: /History/i }));
    await waitFor(() => {
      expect(document.getElementById("section-panel-history")).not.toBeNull();
    });
    assertValidTablistsAndButtons(container);

    await user.click(screen.getByRole("tab", { name: /^Saved/i }));
    await waitFor(() => {
      expect(document.getElementById("section-panel-savedStatements")).not.toBeNull();
    });
    assertValidTablistsAndButtons(container);
  });

  it("avoids orphan tabpanels and dangling aria-controls on locked targets", async () => {
    const user = userEvent.setup();
    const lockedTarget = buildQueryTarget({
      resourceId: 202,
      displayName: "Locked Production",
      readiness: "disabled",
      availableActions: { run: false, explain: false, export: false },
    });

    const { container } = renderIntl(
      <QueryEditorShell
        targets={[lockedTarget]}
        activeTarget={lockedTarget}
        targetSelectionVersion={0}
        onActiveTargetChange={() => undefined}
        schemaStore={new SchemaCatalog()}
      />,
    );

    await screen.findByRole("tab", { name: /Worksheet 1/ });
    // LockedResult must not render an orphan tabpanel without an owning tab.
    const tabpanels = container.querySelectorAll('[role="tabpanel"]');
    for (const panel of tabpanels) {
      const labelledBy = panel.getAttribute("aria-labelledby");
      expect(labelledBy).toBeTruthy();
      expect(document.getElementById(labelledBy!)).not.toBeNull();
    }
    assertValidTablistsAndButtons(container);

    // Switching to History when execution is locked must not point aria-controls at an unmounted panel.
    const historyTab = screen.getByRole("tab", { name: /History/i });
    await user.click(historyTab);
    expect(historyTab).not.toHaveAttribute("aria-controls");
    assertValidTablistsAndButtons(container);
  });

  it("renders high-contrast WCAG AA status badges with non-color icons across history, navigator, and explain panels", () => {
    const historyItems: QueryExecutionRecord[] = [
      {
        kind: "execution",
        id: 1,
        targetResourceId: 101,
        clientExecutionId: null,
        actor: { displayName: "Alice" },
        engine: "mysql",
        database: "app",
        schema: "",
        statementDigest: "d1",
        statementPreview: "SELECT 1",
        canRestore: true,
        status: "success",
        rowCount: 1,
        durationMs: 4,
        errorCode: "",
        errorMessage: "",
        createdAt: "2026-10-01T00:00:00Z",
      },
      {
        kind: "execution",
        id: 2,
        targetResourceId: 101,
        clientExecutionId: null,
        actor: { displayName: "Alice" },
        engine: "mysql",
        database: "app",
        schema: "",
        statementDigest: "d2",
        statementPreview: "SELECT 2",
        canRestore: false,
        status: "timeout",
        rowCount: 0,
        durationMs: 5000,
        errorCode: "query_timeout",
        errorMessage: "timed out",
        createdAt: "2026-10-01T00:01:00Z",
      },
      {
        kind: "execution",
        id: 3,
        targetResourceId: 101,
        clientExecutionId: null,
        actor: { displayName: "Alice" },
        engine: "mysql",
        database: "app",
        schema: "",
        statementDigest: "d3",
        statementPreview: "SELECT 3",
        canRestore: false,
        status: "failed",
        rowCount: 0,
        durationMs: 12,
        errorCode: "query_backend_error",
        errorMessage: "failed",
        createdAt: "2026-10-01T00:02:00Z",
      },
    ];

    const { container } = renderIntl(
      <div>
        <QueryHistoryPanel
          status="ready"
          items={historyItems}
          nextCursor={null}
          filter={{}}
          isLoadingMore={false}
          onApplyFilter={() => undefined}
          onClearFilter={() => undefined}
          onLoadMore={() => undefined}
          detailExecution={null}
          onOpenDetail={() => undefined}
          onCloseDetail={() => undefined}
        />
        <ConnectionTargetGroups
          activeTarget={null}
          groups={[
            {
              environment: "Production",
              clusters: [
                {
                  clusterName: null,
                  targets: [
                    buildQueryTarget({
                      resourceId: 501,
                      displayName: "Unready DB",
                      readiness: "missing_connection",
                    }),
                  ],
                },
              ],
            },
          ]}
          onSelect={() => undefined}
        />
        <ExplainPanel
          state={{
            status: "ready",
            requestGeneration: 1,
            statementIdentity: "SELECT * FROM orders",
            targetId: 101,
            errorCode: null,
            response: {
              targetResourceId: 101,
              engine: "mysql",
              formatVersion: 1,
              truncated: true,
              nodes: [{ id: "n1", operation: "table_access", access: "full_scan" }],
              risks: [
                { code: "full_table_scan", severity: "warning" },
                { code: "filesort", severity: "info" },
              ],
            },
          }}
          onClose={() => undefined}
          onRetry={() => undefined}
          targetId={101}
          isSqlInsertTarget
          database="app"
          schema={null}
        />
      </div>,
    );

    const statusBadges = container.querySelectorAll<HTMLElement>("[data-execution-status]");
    expect(statusBadges).toHaveLength(3);
    for (const badge of statusBadges) {
      // Every status indicator pairs a visual SVG icon with text (not color alone)
      // and uses >= 6:1 light-mode 800-shade classes rather than failing 600/700 shades.
      expect(badge.querySelector("svg[aria-hidden='true']")).not.toBeNull();
      expect(badge.className).not.toContain("text-amber-600");
      expect(badge.className).not.toContain("text-amber-700");
      expect(badge.className).not.toContain("text-emerald-700");
      expect(badge.className).not.toContain("text-rose-700");
    }

    // Unready connection status must not regress to low-contrast text-amber-600 (3.19:1).
    expect(container.innerHTML).not.toContain("text-amber-600");

    // Explain risk badges must pair severity icon + label.
    const explainRisks = within(screen.getByTestId("explain-risks")).getAllByRole("listitem");
    expect(explainRisks).toHaveLength(2);
    for (const riskItem of explainRisks) {
      expect(riskItem.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    }
  });
});

describe("UX-06 Mobile Connection Drawer Horizontal Containment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.scrollLeft = 0;
    document.body.scrollLeft = 0;
  });

  it("constrains AppShell mobile grid track to minmax(0,1fr) with overflow-x-clip", () => {
    const { container } = renderIntl(
      <AppShell>
        <div data-testid="shell-child">Workbench body</div>
      </AppShell>,
    );

    const gridRoot = container.firstElementChild as HTMLElement | null;
    expect(gridRoot).not.toBeNull();
    expect(gridRoot?.className).toContain("grid-cols-[minmax(0,1fr)]");
    expect(gridRoot?.className).toContain("overflow-x-clip");

    const header = container.querySelector("header");
    expect(header?.className).toContain("max-w-full");
    expect(header?.className).toContain("overflow-x-clip");

    const main = container.querySelector("main");
    expect(main?.className).toContain("min-w-0");
  });

  it("resets horizontal document scroll drift when opening and closing the mobile connections sheet twice", async () => {
    const user = userEvent.setup();
    const target = buildQueryTarget({
      resourceId: 101,
      displayName: "Primary MySQL",
      readiness: "ready",
    });

    renderIntl(
      <QueryWorkbenchNavigator
        targets={[target]}
        activeTargetId={target.resourceId}
        filters={{ q: "", engine: "all", queryKind: "all", readiness: "all" }}
        engines={["mysql"]}
        pageInfo={{
          page: 1,
          pageSize: 50,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        }}
        onSelect={() => undefined}
        onFilterChange={() => undefined}
      />,
    );

    const mobileTrigger = screen.getByRole("button", { name: "Open connections on mobile" });

    for (let cycle = 0; cycle < 2; cycle += 1) {
      await user.click(mobileTrigger);
      const sheet = await screen.findByRole("dialog", { name: "Connections" });
      expect(sheet.className).toContain("overflow-x-clip");
      expect(sheet.className).toContain("max-w-full");

      // Simulate focus-restoration horizontal scroll displacement while the drawer is open.
      document.documentElement.scrollLeft = 114;
      document.body.scrollLeft = 114;

      await user.keyboard("{Escape}");
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Connections" })).toBeNull();
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

      expect(document.documentElement.scrollLeft).toBe(0);
      expect(document.body.scrollLeft).toBe(0);
    }
  });
});
