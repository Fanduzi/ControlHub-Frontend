import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DataExportsConsole } from "@/components/query/data-exports/data-exports-console";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { saveDataExportDraft } from "@/lib/data-export-draft";
import enMessages from "@/messages/en.json";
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
      environment: "production",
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
    targetEnvironment: "production",
    targetTier: "tier1",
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

function renderConsole(role: "admin" | "operator" | "viewer" = "admin", userId = 1) {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <OperatorSessionProvider
        initialIdentity={{
          userId,
          email: `${role}@example.com`,
          displayName: role,
          role,
        }}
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

  it("renders tickets, approves with pinned specSha256 and Step-Up TOTP, and blocks empty TOTP", async () => {
    const ticket = makeTicket();
    listDataExportsMock.mockResolvedValue({
      items: [ticket],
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
    approveDataExportMock.mockResolvedValue({
      ...ticket,
      status: "approved",
      canApprove: false,
      reviewerUserId: 1,
      reviewerEmail: "admin@example.com",
    });

    renderConsole("admin", 1);

    await waitFor(() => {
      expect(screen.getByTestId("export-row-41")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("open-export-detail-41"));

    await waitFor(() => {
      expect(screen.getByTestId("approve-data-export")).toBeInTheDocument();
    });

    // Missing TOTP fails client validation before calling backend
    fireEvent.click(screen.getByTestId("approve-data-export"));
    await waitFor(() => {
      expect(screen.getByTestId("detail-export-error")).toHaveTextContent(
        enMessages.dataExports.detail.validationTotpRequired,
      );
    });
    expect(approveDataExportMock).not.toHaveBeenCalled();

    // Provide 6-digit Step-Up TOTP + note
    fireEvent.change(screen.getByLabelText(enMessages.dataExports.detail.noteLabel), {
      target: { value: "Approved for audit" },
    });
    fireEvent.change(screen.getByLabelText(enMessages.dataExports.detail.totpLabel), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByTestId("approve-data-export"));

    await waitFor(() => {
      expect(approveDataExportMock).toHaveBeenCalledWith(41, {
        expectedSpecSha256: ticket.specSha256,
        note: "Approved for audit",
        totpCode: "123456",
      });
    });
  });

  it("consumes a one-shot Query Workbench draft, validates reason length, and submits a new ticket", async () => {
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

    // Draft modal opens automatically and clears sessionStorage
    await waitFor(() => {
      expect(screen.getByLabelText(enMessages.dataExports.create.statementLabel)).toHaveValue(
        "SELECT id, email FROM orders",
      );
    });
    expect(window.sessionStorage.getItem("controlhub.dataExportDraft.v1")).toBeNull();

    // Short reason is rejected client-side
    fireEvent.change(screen.getByLabelText(enMessages.dataExports.create.reasonLabel), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByTestId("submit-data-export"));
    await waitFor(() => {
      expect(screen.getByTestId("create-export-error")).toHaveTextContent(
        enMessages.dataExports.create.validationShortReason,
      );
    });
    expect(createDataExportMock).not.toHaveBeenCalled();

    // Valid reason submits PostgreSQL ticket with schemaName
    fireEvent.change(screen.getByLabelText(enMessages.dataExports.create.reasonLabel), {
      target: { value: "Exporting Q4 analytics slice" },
    });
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

  it("enforces requester download, revoke, and hides create button for viewers", async () => {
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
      items: [readyTicket],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    getDataExportMock.mockResolvedValue(readyTicket);
    downloadDataExportMock.mockResolvedValue({
      blob: new Blob(["zip"]),
      filename: "controlhub-export-77.zip",
      artifactSha256: "c".repeat(64),
    });
    revokeDataExportMock.mockResolvedValue({
      ...readyTicket,
      status: "revoked",
      canDownload: false,
      canRevoke: false,
    });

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

    const { unmount } = renderConsole("operator", 7);

    await waitFor(() => {
      expect(screen.getByTestId("open-export-detail-77")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("open-export-detail-77"));

    await waitFor(() => {
      expect(screen.getByTestId("download-data-export")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("download-data-export"));
    await waitFor(() => {
      expect(downloadDataExportMock).toHaveBeenCalledWith(77);
    });

    fireEvent.click(screen.getByTestId("revoke-data-export"));
    await waitFor(() => {
      expect(revokeDataExportMock).toHaveBeenCalledWith(77);
    });

    unmount();

    // Viewer sees read-only notice and NO create button
    renderConsole("viewer", 99);
    await waitFor(() => {
      expect(
        screen.getByText(enMessages.dataExports.stats.viewerNotice),
      ).toBeInTheDocument();
    });
    expect(screen.queryByTestId("new-data-export-btn")).toBeNull();
  });

  it("ignores stale detail responses when switching between tickets", async () => {
    const t1 = makeTicket({ id: 10, reason: "First ticket reason" });
    const t2 = makeTicket({ id: 20, reason: "Second ticket reason" });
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

    let resolveFirst!: (val: DataExportTicket) => void;
    const firstPromise = new Promise<DataExportTicket>((resolve) => {
      resolveFirst = resolve;
    });
    getDataExportMock
      .mockReturnValueOnce(firstPromise)
      .mockResolvedValueOnce(t2);

    renderConsole("admin", 1);

    await waitFor(() => {
      expect(screen.getByTestId("open-export-detail-10")).toBeInTheDocument();
    });

    // Click ticket 10 (slow response), then immediately switch to ticket 20
    fireEvent.click(screen.getByTestId("open-export-detail-10"));
    fireEvent.click(screen.getByTestId("open-export-detail-20"));

    await waitFor(() => {
      expect(screen.getByText("Second ticket reason")).toBeInTheDocument();
    });

    // Resolve stale ticket 10 response — must NOT overwrite ticket 20!
    resolveFirst({ ...t1, reason: "STALE OVERWRITE" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("STALE OVERWRITE")).toBeNull();
    expect(screen.getByText("Second ticket reason")).toBeInTheDocument();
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
      new ApiError(
        409,
        "spec mismatch",
        undefined,
        "data_export_conflict",
      ),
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
});
