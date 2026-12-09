import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/resources",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/services/machine-principals", () => ({
  listOwnMachinePrincipals: vi.fn().mockResolvedValue({ items: [] }),
  createOwnMachinePrincipal: vi.fn(),
  revokeOwnMachineCredential: vi.fn(),
}));

vi.mock("@/services/named-inventory-views", () => ({
  listNamedInventoryViews: vi.fn().mockResolvedValue({
    items: [
      {
        id: 1,
        name: "Prod DBs",
        scope: "shared",
        state: {
          filters: { q: "mysql" },
          sort: { field: "name", direction: "asc" },
          columns: ["displayName"],
        },
        createdAt: "2026-12-10T00:00:00Z",
        updatedAt: "2026-12-10T00:00:00Z",
      },
    ],
    canManageShared: false,
  }),
  createNamedInventoryView: vi.fn(),
  updateNamedInventoryView: vi.fn(),
  deleteNamedInventoryView: vi.fn(),
}));

vi.mock("@/services/query-saved-statements", () => ({
  listSavedStatements: vi.fn().mockResolvedValue({
    items: [
      {
        id: 10,
        targetResourceId: 22,
        name: "Shared health check",
        statement: "SELECT 1",
        scope: "shared_template",
        database: "",
        schema: "",
        parameters: [],
        createdAt: "2026-12-10T00:00:00Z",
        updatedAt: "2026-12-10T00:00:00Z",
      },
    ],
    pageInfo: {
      page: 1,
      pageSize: 20,
      totalItems: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
    canManageSharedTemplates: false,
  }),
  createSavedStatement: vi.fn(),
  updateSavedStatement: vi.fn(),
  deleteSavedStatement: vi.fn(),
  SavedStatementError: class SavedStatementError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
}));

vi.mock("@/services/investigations", () => ({
  saveInvestigation: vi.fn(),
  rerunInvestigation: vi.fn(),
}));

vi.mock("@/components/query/sql-code-editor", () => ({
  SqlCodeEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (v: string) => void;
    ariaLabel: string;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { RerunInvestigationButton } from "@/components/investigations/rerun-investigation-button";
import { SaveInvestigationForm } from "@/components/investigations/save-investigation-form";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { QuerySavedStatements } from "@/components/query/query-saved-statements";
import {
  getEngineQuickSnippets,
  ReadyWorksheet,
} from "@/components/query/query-worksheet-panels";
import { NamedInventoryViewControls } from "@/components/resources/named-inventory-view-controls";
import { MachinePersonalTokens } from "@/components/settings/machine-personal-tokens";
import { MachinePrincipalEntry } from "@/components/settings/machine-principal-entry";
import { SchemaCatalog } from "@/lib/schema-catalog";
import enMessages from "@/messages/en.json";

function wrapWithRole(ui: React.ReactNode, role: "admin" | "editor" | "viewer") {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <OperatorSessionProvider
        initialIdentity={{
          email: `${role}@example.com`,
          displayName: `${role} user`,
          role,
        }}
      >
        {ui}
      </OperatorSessionProvider>
    </IntlProvider>,
  );
}

describe("v0.8.0 viewer RBAC read-only UI guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides personal token creation on MachinePersonalTokens and MachinePrincipalEntry for viewer", async () => {
    const { unmount } = wrapWithRole(<MachinePrincipalEntry />, "viewer");
    expect(
      screen.getByTestId("machine-principal-entry-viewer-readonly"),
    ).toHaveTextContent(/cannot create personal AI API tokens/i);
    expect(
      screen.queryByRole("link", { name: "Manage my AI query tokens" }),
    ).toBeNull();
    unmount();

    wrapWithRole(<MachinePersonalTokens />, "viewer");
    expect(
      await screen.findByTestId("personal-tokens-viewer-readonly"),
    ).toHaveTextContent(/cannot create personal AI API tokens/i);
    expect(screen.queryByRole("button", { name: "Issue token" })).toBeNull();
  });

  it("keeps saved-view Apply working while hiding create/rename/delete for viewer", async () => {
    const user = userEvent.setup();
    const onApplyColumns = vi.fn();

    wrapWithRole(
      <NamedInventoryViewControls
        columns={["displayName"]}
        onApplyColumns={onApplyColumns}
      />,
      "viewer",
    );

    expect(
      await screen.findByRole("option", { name: /Prod DBs/ }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("saved-views-viewer-readonly")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save view" })).toBeNull();
    expect(screen.queryByLabelText("View name")).toBeNull();

    await user.selectOptions(screen.getByLabelText("Saved views"), "1");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApplyColumns).toHaveBeenCalledWith(["displayName"]);
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("hides investigation save form and rerun button for viewer", () => {
    const { unmount } = wrapWithRole(
      <SaveInvestigationForm
        resourceId={101}
        reviewed={{
          service: { serviceId: 101, name: "orders-api" },
          environmentId: 2,
          windowStart: "2026-12-10T00:00:00Z",
          windowEnd: "2026-12-10T01:00:00Z",
          deployments: [],
          dependencies: [],
          topologyTruncated: false,
          deploymentTruncated: false,
        }}
        deployment="deploy-1"
        captureToken="tok-1"
      />,
      "viewer",
    );
    expect(
      screen.getByTestId("save-investigation-viewer-readonly"),
    ).toHaveTextContent(/cannot save investigations/i);
    expect(screen.queryByRole("button", { name: "Save investigation" })).toBeNull();
    unmount();

    wrapWithRole(<RerunInvestigationButton runId={12} />, "viewer");
    expect(
      screen.getByTestId("rerun-investigation-viewer-readonly"),
    ).toHaveTextContent(/cannot re-run investigations/i);
    expect(
      screen.queryByRole("button", { name: "Re-run with current evidence" }),
    ).toBeNull();
  });

  it("hides saved statement creation for viewer while keeping list and load working", async () => {
    const user = userEvent.setup();
    const onStatementLoad = vi.fn();

    wrapWithRole(
      <QuerySavedStatements
        targetResourceId={22}
        currentStatement="SELECT 1"
        onStatementLoad={onStatementLoad}
      />,
      "viewer",
    );

    await waitFor(() => {
      expect(screen.getByText("Shared health check")).toBeInTheDocument();
    });
    expect(screen.getByTestId("saved-statements-viewer-readonly")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save current statement/i })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Load Shared health check" }));
    expect(onStatementLoad).toHaveBeenCalledWith(
      expect.objectContaining({ id: 10, name: "Shared health check" }),
    );
  });
});

describe("v0.8.0 multi-engine query quick snippets", () => {
  function renderEditorPanel(
    engine: string,
    onStatementChange = vi.fn(),
    templateMode = false,
  ) {
    return render(
      <IntlProvider locale="en" messages={enMessages}>
        <ReadyWorksheet
          worksheetId="ws-1"
          statement=""
          onStatementChange={onStatementChange}
          parameters={[]}
          parameterValues={{}}
          onParameterValueChange={vi.fn()}
          templateMode={templateMode}
          templateFieldErrors={{}}
          maxRows={100}
          onMaxRowsChange={vi.fn()}
          onMaxRowsDraftValidityChange={vi.fn()}
          runEnabled={true}
          isExecuting={false}
          onRun={vi.fn()}
          onRunBatch={vi.fn().mockResolvedValue(true)}
          batch={null}
          onCancel={vi.fn()}
          onRefreshCancellation={vi.fn()}
          cancellation={{ phase: "idle" }}
          explainEnabled={false}
          explainState={{
            status: "idle",
            requestGeneration: 0,
            statementIdentity: null,
            targetId: null,
            response: null,
            errorCode: null,
          }}
          onExplain={vi.fn()}
          onCloseExplain={vi.fn()}
          formatError={null}
          engine={engine}
          themePreference="system"
          editorHeight={240}
          onEditorResizePointerDown={vi.fn()}
          onEditorResizeHandleRef={vi.fn()}
          onEditorResizeCommit={vi.fn()}
          result={null}
          error={null}
          errorScope={null}
          isSqlInsertTarget={engine === "clickhouse"}
          schemaStore={new SchemaCatalog()}
          targetId={1}
          activeDatabase={null}
          completionDatabase={null}
          activeSchema={null}
          metadataError={false}
          onRetryMetadata={vi.fn()}
          previewProvenance={null}
          relatedRecords={{ status: "idle", generation: 0 }}
          onRelatedRecordsNavigate={vi.fn()}
          onCloseRelatedRecords={vi.fn()}
          currentPage={1}
          resultPagination={null}
          pageSize={25}
          onNextPage={vi.fn()}
          onPreviousPage={vi.fn()}
          onPageSizeChange={vi.fn()}
          exportEnabled={false}
        />
      </IntlProvider>,
    );
  }

  it("returns snippets only for redis, clickhouse, and mongodb", () => {
    expect(getEngineQuickSnippets("redis").map((s) => s.statement)).toEqual([
      "LRANGE <key> 0 19",
      "HGETALL <key>",
      "SMEMBERS <key>",
      "ZRANGE <key> 0 19 WITHSCORES",
      "SLOWLOG GET 10",
    ]);
    expect(getEngineQuickSnippets("clickhouse")).toHaveLength(2);
    expect(getEngineQuickSnippets("mongodb")).toHaveLength(1);
    expect(getEngineQuickSnippets("mysql")).toEqual([]);
    expect(getEngineQuickSnippets("postgresql")).toEqual([]);
  });

  it("inserts Redis, ClickHouse, and MongoDB templates on snippet click and omits snippets on MySQL/templateMode", async () => {
    const user = userEvent.setup();

    const onRedisChange = vi.fn();
    const { unmount: unmountRedis } = renderEditorPanel("redis", onRedisChange);
    await user.click(screen.getByRole("button", { name: "Insert LRANGE template" }));
    expect(onRedisChange).toHaveBeenCalledWith("LRANGE <key> 0 19");
    await user.click(screen.getByRole("button", { name: "Insert SLOWLOG GET template" }));
    expect(onRedisChange).toHaveBeenCalledWith("SLOWLOG GET 10");
    unmountRedis();

    const onChChange = vi.fn();
    const { unmount: unmountCh } = renderEditorPanel("clickhouse", onChChange);
    await user.click(
      screen.getByRole("button", { name: /Insert Aggregate .* template/ }),
    );
    expect(onChChange).toHaveBeenCalledWith(
      expect.stringContaining("uniqExact(<id_col>)"),
    );
    unmountCh();

    const onMongoChange = vi.fn();
    const { unmount: unmountMongo } = renderEditorPanel("mongodb", onMongoChange);
    await user.click(
      screen.getByRole("button", { name: "Insert Bounded aggregate template" }),
    );
    expect(onMongoChange).toHaveBeenCalledWith(
      expect.stringContaining('"$limit": 10'),
    );
    unmountMongo();

    const { unmount: unmountMysql } = renderEditorPanel("mysql");
    expect(screen.queryByTestId("engine-quick-snippets")).toBeNull();
    unmountMysql();

    renderEditorPanel("clickhouse", vi.fn(), true);
    expect(screen.queryByTestId("engine-quick-snippets")).toBeNull();
  });
});
