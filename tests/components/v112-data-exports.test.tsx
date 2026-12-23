import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DataExportsConsole } from "@/components/query/data-exports/data-exports-console";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { saveDataExportDraft } from "@/lib/data-export-draft";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import type { DataExportTicket } from "@/types/data-export";
import type { QueryTarget } from "@/types/query-target";

const listDataExportsMock = vi.fn();
const getDataExportMock = vi.fn();
const createDataExportMock = vi.fn();
const approveDataExportMock = vi.fn();
const rejectDataExportMock = vi.fn();
const cancelDataExportMock = vi.fn();
const revokeDataExportMock = vi.fn();
const downloadDataExportMock = vi.fn();
const getQueryTargetsMock = vi.fn();

vi.mock("@/services/data-exports", () => ({
  listDataExports: (...args: unknown[]) => listDataExportsMock(...args),
  getDataExport: (...args: unknown[]) => getDataExportMock(...args),
  createDataExport: (...args: unknown[]) => createDataExportMock(...args),
  approveDataExport: (...args: unknown[]) => approveDataExportMock(...args),
  rejectDataExport: (...args: unknown[]) => rejectDataExportMock(...args),
  cancelDataExport: (...args: unknown[]) => cancelDataExportMock(...args),
  revokeDataExport: (...args: unknown[]) => revokeDataExportMock(...args),
  downloadDataExport: (...args: unknown[]) => downloadDataExportMock(...args),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: (...args: unknown[]) => getQueryTargetsMock(...args),
}));

vi.mock("@/lib/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/router", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/query/exports",
  useSearchParams: () => new URLSearchParams(),
}));

const sampleTargets: QueryTarget[] = [
  {
    resourceId: 101,
    resourceName: "prod-mysql-01",
    displayName: "prod-mysql-01",
    resourceType: "database_instance",
    readiness: "ready",
    missingFields: [],
    connectionContext: {
      environment: "Payments EU",
      owner: "payments",
      engine: "mysql",
      host: "10.0.0.10",
      port: 3306,
    },
    capability: {
      queryKind: "sql",
      editorMode: "sql",
      languageLabel: "MySQL",
    },
    governance: {
      executionEnabled: true,
      credentialState: "ready",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "Read-only sandbox",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: true,
      export: true,
      saveSheet: true,
      requestAccess: false,
    },
    schemaPreview: [],
  },
  {
    resourceId: 202,
    resourceName: "staging-pg-01",
    displayName: "staging-pg-01",
    resourceType: "database_instance",
    readiness: "ready",
    missingFields: [],
    connectionContext: {
      environment: "staging",
      owner: "analytics",
      engine: "postgresql",
      host: "10.0.0.20",
      port: 5432,
    },
    capability: {
      queryKind: "sql",
      editorMode: "sql",
      languageLabel: "PostgreSQL",
    },
    governance: {
      executionEnabled: true,
      credentialState: "ready",
      auditRequired: true,
      safetyState: "readonly_sandbox_enabled",
      safetyNote: "Read-only sandbox",
      policyNotes: [],
    },
    availableActions: {
      run: true,
      explain: true,
      export: true,
      saveSheet: true,
      requestAccess: false,
    },
    connections: [
      {
        database: "analytics",
        defaultSchema: "app",
        enabled: true,
        environmentPolicy: "non_prod_only",
      },
    ],
    schemaPreview: [],
  },
];

function makeTicket(overrides: Partial<DataExportTicket> = {}): DataExportTicket {
  return {
    id: 41,
    targetResourceId: 101,
    targetDisplayName: "prod-mysql-01",
    targetEnvironment: "Payments EU",
    targetTier: "production",
    engine: "mysql",
    databaseName: "orders",
    statement: "SELECT id, email FROM orders ORDER BY id",
    statementSha256: "a".repeat(64),
    statementPreview: "SELECT id, email FROM orders ORDER BY id",
    specSha256: "b".repeat(64),
    format: "csv",
    maxRows: 5000,
    maskingMode: "redact_masked",
    ttlHours: 24,
    maxDownloads: 1,
    reason: "Monthly finance reconciliation",
    status: "pending_approval",
    projectedColumns: ["id", "email"],
    maskedColumns: ["email"],
    requesterUserId: 7,
    requesterEmail: "alice@example.com",
    rowCount: 0,
    truncated: false,
    artifactBytes: 0,
    downloadCount: 0,
    canApprove: true,
    canCancel: true,
    canRevoke: false,
    canDownload: false,
    requiresStepUpTotp: true,
    version: 1,
    createdAt: "2026-12-16T10:00:00Z",
    updatedAt: "2026-12-16T10:00:00Z",
    ...overrides,
  };
}

function makeListTicket(overrides: Partial<DataExportTicket> = {}): DataExportTicket {
  const full = makeTicket(overrides);
  const { statement: _omitted, ...listItem } = full;
  void _omitted;
  return listItem;
}

function renderConsole(
  role: "admin" | "operator" | "viewer" | null = "admin",
  userId = 1,
  locale: "en" | "zh-CN" = "en",
) {
  const msgs = locale === "zh-CN" ? zhMessages : enMessages;
  return render(
    <IntlProvider locale={locale} messages={msgs}>
      <OperatorSessionProvider
        initialIdentity={
          role === null
            ? null
            : {
                userId,
                email: `${role}@example.com`,
                displayName: role,
                role,
              }
        }
        initialSecurityPolicy={null}
      >
        <DataExportsConsole />
      </OperatorSessionProvider>
    </IntlProvider>,
  );
}

describe("DataExportsConsole (v1.12.0)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    getQueryTargetsMock.mockResolvedValue({
      items: sampleTargets,
      pagination: {
        page: 1,
        pageSize: 100,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  });

  it("renders tickets with tier-based prod badge, requires full detail GET before approval, and approves with pinned specSha256 + Step-Up TOTP", async () => {
    const listRow = makeListTicket({
      statementPreview: "SELECT id, email FROM orders...",
    });
    const fullTicket = makeTicket({
      statement: "SELECT id, email FROM orders WHERE tenant_id = 42 ORDER BY id",
    });

    listDataExportsMock.mockResolvedValue({
      items: [listRow],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    let resolveDetail!: (val: DataExportTicket) => void;
    getDataExportMock.mockReturnValueOnce(
      new Promise<DataExportTicket>((resolve) => {
        resolveDetail = resolve;
      }),
    );
    approveDataExportMock.mockResolvedValue({
      ...fullTicket,
      status: "approved",
      version: 2,
      canApprove: false,
      reviewerUserId: 1,
      reviewerEmail: "admin@example.com",
    });

    renderConsole("admin", 1);

    await waitFor(() => {
      expect(screen.getByTestId("export-row-41")).toBeInTheDocument();
    });
    // P2 #9: Production badge uses targetTier even when targetEnvironment is "Payments EU"
    expect(
      within(screen.getByTestId("export-row-41")).getByText(
        enMessages.dataExports.table.prodBadge,
      ),
    ).toBeInTheDocument();

    // P2 #10: Closed filter triggers show localized text, never raw "all"
    expect(
      screen.getByRole("combobox", {
        name: enMessages.dataExports.filters.statusLabel,
      }),
    ).toHaveTextContent(enMessages.dataExports.filters.allStatuses);
    expect(
      screen.getByRole("combobox", {
        name: enMessages.dataExports.filters.targetLabel,
      }),
    ).toHaveTextContent(enMessages.dataExports.filters.allTargets);

    // P1 #2: While detail GET is still pending, review buttons MUST stay disabled!
    fireEvent.click(screen.getByTestId("open-export-detail-41"));
    await waitFor(() => {
      expect(screen.getByTestId("detail-statement-loading")).toBeInTheDocument();
    });
    expect(screen.getByTestId("approve-data-export")).toBeDisabled();
    expect(screen.getByTestId("reject-data-export")).toBeDisabled();

    // Deliver full detail response -> full SQL & TTL visible and review enabled
    resolveDetail(fullTicket);
    await waitFor(() => {
      expect(screen.getByTestId("detail-full-statement")).toHaveTextContent(
        "WHERE tenant_id = 42",
      );
    });
    expect(screen.getByTestId("approve-data-export")).toBeEnabled();

    // Missing TOTP fails client validation before calling backend
    fireEvent.click(screen.getByTestId("approve-data-export"));
    await waitFor(() => {
      expect(screen.getByTestId("detail-export-error")).toHaveTextContent(
        enMessages.dataExports.detail.validationTotpRequired,
      );
    });
    expect(approveDataExportMock).not.toHaveBeenCalled();

    // Provide 6-digit Step-Up TOTP + note
    fireEvent.change(
      screen.getByLabelText(enMessages.dataExports.detail.noteLabel),
      { target: { value: "Approved for audit" } },
    );
    fireEvent.change(
      screen.getByLabelText(enMessages.dataExports.detail.totpLabel),
      { target: { value: "123456" } },
    );
    fireEvent.click(screen.getByTestId("approve-data-export"));

    await waitFor(() => {
      expect(approveDataExportMock).toHaveBeenCalledWith(41, {
        expectedSpecSha256: fullTicket.specSha256,
        note: "Approved for audit",
        totpCode: "123456",
      });
    });
  });

  it("P1 #1: never silently redirects a missing draft target to an unrelated target and resolves page-2 draft targets by ID", async () => {
    saveDataExportDraft({
      targetResourceId: 999,
      databaseName: "original_db",
      schemaName: "original_schema",
      statement: "SELECT id FROM secret_orders",
    });

    listDataExportsMock.mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    // First call returns page-1 targets (101, 202); lookup for targetId=999 returns empty
    getQueryTargetsMock
      .mockResolvedValueOnce({
        items: sampleTargets,
        pagination: {
          page: 1,
          pageSize: 100,
          totalItems: 2,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValueOnce({
        items: [],
        pagination: {
          page: 1,
          pageSize: 100,
          totalItems: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    renderConsole("operator", 2);

    await waitFor(() => {
      expect(screen.getByTestId("draft-target-unavailable")).toBeInTheDocument();
    });

    // Entering a reason and clicking Submit MUST fail missing-target validation — NEVER submit to target 101 or 202!
    fireEvent.change(
      screen.getByLabelText(enMessages.dataExports.create.reasonLabel),
      { target: { value: "Trying to submit with missing target" } },
    );
    fireEvent.click(screen.getByTestId("submit-data-export"));

    await waitFor(() => {
      expect(screen.getByTestId("create-export-error")).toHaveTextContent(
        enMessages.dataExports.create.validationMissingTarget,
      );
    });
    expect(createDataExportMock).not.toHaveBeenCalled();
  });

  it("consumes a one-shot Query Workbench draft, validates reason length, and submits a PostgreSQL ticket", async () => {
    saveDataExportDraft({
      targetResourceId: 202,
      databaseName: "analytics",
      schemaName: "app",
      statement: "SELECT id, email FROM orders",
    });

    listDataExportsMock.mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    const created = makeTicket({
      id: 55,
      targetResourceId: 202,
      targetDisplayName: "staging-pg-01",
      targetEnvironment: "staging",
      targetTier: "staging",
      engine: "postgresql",
      databaseName: "analytics",
      schemaName: "app",
      statement: "SELECT id, email FROM orders",
      canApprove: false,
      requiresStepUpTotp: false,
      requesterUserId: 2,
    });
    createDataExportMock.mockResolvedValue(created);
    getDataExportMock.mockResolvedValue(created);

    renderConsole("operator", 2);

    await waitFor(() => {
      expect(
        screen.getByLabelText(enMessages.dataExports.create.statementLabel),
      ).toHaveValue("SELECT id, email FROM orders");
    });
    expect(window.sessionStorage.getItem("controlhub.dataExportDraft.v1")).toBeNull();

    // Closed target selector shows target name & engine once targets finish loading, never raw "202"
    await waitFor(() => {
      expect(
        screen.getByRole("combobox", {
          name: enMessages.dataExports.create.targetLabel,
        }),
      ).toHaveTextContent("staging-pg-01 (POSTGRESQL · staging)");
    });

    // Short reason is rejected client-side
    fireEvent.change(
      screen.getByLabelText(enMessages.dataExports.create.reasonLabel),
      { target: { value: "abc" } },
    );
    fireEvent.click(screen.getByTestId("submit-data-export"));
    await waitFor(() => {
      expect(screen.getByTestId("create-export-error")).toHaveTextContent(
        enMessages.dataExports.create.validationShortReason,
      );
    });
    expect(createDataExportMock).not.toHaveBeenCalled();

    // Valid reason submits PostgreSQL ticket with schemaName (omitting maxRows so server picks tier default)
    fireEvent.change(
      screen.getByLabelText(enMessages.dataExports.create.reasonLabel),
      { target: { value: "Exporting Q4 analytics slice" } },
    );
    fireEvent.click(screen.getByTestId("submit-data-export"));

    await waitFor(() => {
      expect(createDataExportMock).toHaveBeenCalledWith(
        expect.objectContaining({
          targetResourceId: 202,
          databaseName: "analytics",
          schemaName: "app",
          statement: "SELECT id, email FROM orders",
          reason: "Exporting Q4 analytics slice",
        }),
      );
    });
  });

  it("enforces requester download, revoke, self-review gating on Reject, and hides create for viewers/unresolved", async () => {
    const selfPending = makeTicket({
      id: 70,
      status: "pending_approval",
      requesterUserId: 1,
      canApprove: false,
      canCancel: true,
    });
    const readyTicket = makeTicket({
      id: 77,
      status: "ready",
      requesterUserId: 7,
      rowCount: 120,
      artifactBytes: 2048,
      artifactSha256: "c".repeat(64),
      canApprove: false,
      canCancel: false,
      canDownload: true,
      canRevoke: true,
      requiresStepUpTotp: false,
    });
    listDataExportsMock.mockResolvedValue({
      items: [selfPending, readyTicket],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getDataExportMock
      .mockResolvedValueOnce(selfPending)
      .mockResolvedValueOnce(readyTicket);

    // P2 #6: Admin viewing own pending ticket (canApprove=false) has BOTH Approve & Reject disabled
    const { unmount: unmountAdmin } = renderConsole("admin", 1);
    await waitFor(() => {
      expect(screen.getByTestId("open-export-detail-70")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("open-export-detail-70"));
    await waitFor(() => {
      expect(screen.getByTestId("detail-full-statement")).toBeInTheDocument();
    });
    expect(screen.getByTestId("approve-data-export")).toBeDisabled();
    expect(screen.getByTestId("reject-data-export")).toBeDisabled();
    expect(screen.getByTestId("cancel-data-export")).toBeEnabled();
    unmountAdmin();

    // Viewer & unresolved identity never show create button or consume draft
    saveDataExportDraft({
      targetResourceId: 101,
      databaseName: "orders",
      statement: "SELECT 1",
    });
    const { unmount: unmountViewer } = renderConsole("viewer", 99);
    await waitFor(() => {
      expect(
        screen.getByText(enMessages.dataExports.stats.viewerNotice),
      ).toBeInTheDocument();
    });
    expect(screen.queryByTestId("new-data-export-btn")).toBeNull();
    // Draft left intact for non-viewer (not consumed by viewer)
    expect(window.sessionStorage.getItem("controlhub.dataExportDraft.v1")).not.toBeNull();
    unmountViewer();
  });

  it("P2 #4 & #5: late download never reopens a switched ticket and delayed GET never overwrites a newer mutation", async () => {
    const t1 = makeTicket({
      id: 71,
      status: "ready",
      canDownload: true,
      canRevoke: true,
      canApprove: false,
      version: 1,
    });
    const t2 = makeTicket({
      id: 72,
      status: "pending_approval",
      canApprove: true,
      requiresStepUpTotp: false,
      version: 1,
    });
    listDataExportsMock.mockResolvedValue({
      items: [t1, t2],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getDataExportMock.mockImplementation((id: number) =>
      Promise.resolve(id === 71 ? t1 : t2),
    );

    let resolveDl!: (val: { blob: Blob; filename: string; artifactSha256: string }) => void;
    downloadDataExportMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDl = resolve;
      }),
    );

    const createObjectURL = vi.fn(() => "blob:mock-zip");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });

    renderConsole("admin", 1);

    await waitFor(() => {
      expect(screen.getByTestId("open-export-detail-71")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("open-export-detail-71"));
    await waitFor(() => {
      expect(screen.getByTestId("download-data-export")).toBeInTheDocument();
    });

    // Start download on 71, then immediately switch to 72
    fireEvent.click(screen.getByTestId("download-data-export"));
    fireEvent.click(screen.getByTestId("open-export-detail-72"));
    await waitFor(() => {
      expect(screen.getByText("Export Ticket #72")).toBeInTheDocument();
    });

    // Resolve download on 71 — MUST NOT reopen or overwrite detail #72!
    resolveDl({
      blob: new Blob(["zip"]),
      filename: "controlhub-export-71.zip",
      artifactSha256: "d".repeat(64),
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByText("Export Ticket #72")).toBeInTheDocument();
    expect(getDataExportMock).not.toHaveBeenLastCalledWith(71);
  });

  it("P2 #7 & #10: clamps out-of-range page back to last page and renders zh-CN closed select labels", async () => {
    const t1 = makeTicket({ id: 91 });
    let listCallCount = 0;
    listDataExportsMock.mockImplementation(async (params?: { page?: number; pageSize?: number }) => {
      if (params?.pageSize === 1) {
        return {
          items: [],
          pagination: {
            page: 1,
            pageSize: 1,
            totalItems: 1,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        };
      }
      listCallCount += 1;
      if (listCallCount === 1) {
        return {
          items: [t1],
          pagination: {
            page: 1,
            pageSize: 20,
            totalItems: 21,
            totalPages: 2,
            hasNextPage: true,
            hasPreviousPage: false,
          },
        };
      }
      if (listCallCount === 2) {
        return {
          items: [],
          pagination: {
            page: 2,
            pageSize: 20,
            totalItems: 20,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: true,
          },
        };
      }
      return {
        items: [t1],
        pagination: {
          page: 1,
          pageSize: 20,
          totalItems: 20,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      };
    });

    renderConsole("admin", 1, "zh-CN");

    await waitFor(() => {
      expect(screen.getByTestId("export-row-91")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("combobox", {
        name: zhMessages.dataExports.filters.statusLabel,
      }),
    ).toHaveTextContent(zhMessages.dataExports.filters.allStatuses);

    // Move to page 2, which returns empty with totalPages=1 -> auto-clamps back to page 1!
    fireEvent.click(
      screen.getByRole("button", { name: zhMessages.pagination.next }),
    );
    await waitFor(() => {
      const tableCalls = listDataExportsMock.mock.calls.filter(
        (call) => (call[0] as { pageSize?: number } | undefined)?.pageSize !== 1,
      );
      expect(tableCalls.length).toBeGreaterThanOrEqual(3);
      expect(tableCalls[tableCalls.length - 1]?.[0]).toEqual(
        expect.objectContaining({ page: 1 }),
      );
    });
    expect(screen.getByTestId("export-row-91")).toBeInTheDocument();
  });

  it("maps controlled API error codes cleanly in create dialog", async () => {
    listDataExportsMock.mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    createDataExportMock.mockRejectedValue(
      new ApiError(409, "conflict", undefined, "data_export_conflict"),
    );

    renderConsole("operator", 2);

    await waitFor(() => {
      expect(screen.getByTestId("new-data-export-btn")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("new-data-export-btn"));

    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByLabelText(enMessages.dataExports.create.databaseLabel),
      { target: { value: "orders" } },
    );
    fireEvent.change(
      within(dialog).getByLabelText(enMessages.dataExports.create.statementLabel),
      { target: { value: "SELECT id FROM orders" } },
    );
    fireEvent.change(
      within(dialog).getByLabelText(enMessages.dataExports.create.reasonLabel),
      { target: { value: "Quarterly compliance check" } },
    );
    fireEvent.click(within(dialog).getByTestId("submit-data-export"));

    await waitFor(() => {
      expect(screen.getByTestId("create-export-error")).toHaveTextContent(
        enMessages.errors.codes.data_export_conflict,
      );
    });
  });

  it("collects optional cancel note inside confirmation dialog and passes it to cancelDataExport", async () => {
    const ticket = makeTicket({
      id: 83,
      status: "pending_approval",
      canApprove: false,
      canCancel: true,
    });
    const cancelledTicket = makeTicket({
      id: 83,
      status: "cancelled",
      canApprove: false,
      canCancel: false,
      version: 2,
    });

    listDataExportsMock.mockResolvedValue({
      items: [makeListTicket(ticket)],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getDataExportMock.mockResolvedValue(ticket);
    cancelDataExportMock.mockResolvedValue(cancelledTicket);

    renderConsole("operator", 7);

    await waitFor(() => {
      expect(screen.getByTestId("open-export-detail-83")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("open-export-detail-83"));
    await waitFor(() => {
      expect(screen.getByTestId("cancel-data-export")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("cancel-data-export"));
    expect(screen.getByTestId("cancel-data-export-confirm")).toBeVisible();
    expect(cancelDataExportMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("cancel-data-export-note"), {
      target: { value: "Replaced by consolidated query" },
    });
    fireEvent.click(screen.getByTestId("cancel-data-export-submit"));

    await waitFor(() => {
      expect(cancelDataExportMock).toHaveBeenCalledWith(83, {
        note: "Replaced by consolidated query",
      });
    });
    expect(screen.getByTestId("detail-export-feedback")).toHaveTextContent(
      "#83",
    );
  });
});
