import { IntlProvider } from "use-intl";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const roleState = { isAdmin: false as boolean | null };

vi.mock("@/lib/auth-role", () => ({
  useAdminRole: () => roleState.isAdmin,
}));

vi.mock("@/services/query-access-requests", async () => {
  const actual = await vi.importActual("@/services/query-access-requests");
  return {
    ...actual,
    listQueryAccessRequests: vi.fn(),
    createQueryAccessRequest: vi.fn(),
    cancelQueryAccessRequest: vi.fn(),
    approveQueryAccessRequest: vi.fn(),
    rejectQueryAccessRequest: vi.fn(),
    revokeQueryAccessRequest: vi.fn(),
  };
});

vi.mock("@/services/query-targets", async () => {
  const actual = await vi.importActual("@/services/query-targets");
  return {
    ...actual,
    getQueryTargets: vi.fn(),
  };
});

import { QueryGovernancePanel } from "@/components/query/query-governance-panel";
import { QueryApprovalEntry } from "@/components/settings/query-approval-entry";
import { QueryApprovalsPage } from "@/components/settings/query-approvals-page";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import { ApiError } from "@/services/api-client";
import {
  approveQueryAccessRequest,
  cancelQueryAccessRequest,
  createQueryAccessRequest,
  listQueryAccessRequests,
  rejectQueryAccessRequest,
  revokeQueryAccessRequest,
} from "@/services/query-access-requests";
import { getQueryTargets } from "@/services/query-targets";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { QueryAccessRequest } from "@/types/query-access-request";

const mockList = vi.mocked(listQueryAccessRequests);
const mockCreate = vi.mocked(createQueryAccessRequest);
const mockCancel = vi.mocked(cancelQueryAccessRequest);
const mockApprove = vi.mocked(approveQueryAccessRequest);
const mockReject = vi.mocked(rejectQueryAccessRequest);
const mockRevoke = vi.mocked(revokeQueryAccessRequest);
const mockGetTargets = vi.mocked(getQueryTargets);

function makeRequest(
  overrides: Partial<QueryAccessRequest> = {},
): QueryAccessRequest {
  return {
    id: 101,
    kind: "target_access",
    targetResourceId: 22,
    targetDisplayName: "Local MySQL Query Dev",
    targetEngine: "mysql",
    databaseName: "orders",
    schemaName: "",
    objectName: "",
    columnName: "",
    requesterUserId: 3,
    requesterEmail: "editor@example.invalid",
    reason: "Check order backlog for incident #42",
    requestedDurationMinutes: 60,
    status: "pending",
    effectiveStatus: "pending",
    reviewerUserId: null,
    reviewerEmail: null,
    decisionNote: "",
    approvedDurationMinutes: null,
    approvedAt: null,
    expiresAt: null,
    revokedAt: null,
    createdAt: "2026-12-06T12:00:00Z",
    updatedAt: "2026-12-06T12:00:00Z",
    ...overrides,
  };
}

function renderWithIntl(ui: React.ReactElement, locale: "en" | "zh-CN" = "en") {
  const messages = locale === "zh-CN" ? zhMessages : enMessages;
  return render(
    <IntlProvider locale={locale} messages={messages}>
      {ui}
    </IntlProvider>,
  );
}

describe("QueryApprovalsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roleState.isAdmin = false;
    mockGetTargets.mockResolvedValue({
      items: [
        buildQueryTarget({
          resourceId: 22,
          displayName: "Local MySQL Query Dev",
          connectionContext: {
            environment: "Development",
            owner: "Platform",
            engine: "mysql",
            host: "127.0.0.1",
            port: 3306,
          },
        }),
      ],
      pageInfo: {
        page: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  });

  it("lets a non-admin submit a new request and cancel their own pending request without exposing admin queue controls", async () => {
    const user = userEvent.setup();
    const created = makeRequest({
      id: 201,
      kind: "export_exception",
      databaseName: "billing",
      requestedDurationMinutes: 240,
      reason: "Need quarterly CSV export",
    });

    mockList
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ items: [created] })
      .mockResolvedValueOnce({
        items: [
          { ...created, status: "canceled", effectiveStatus: "canceled" },
        ],
      });
    mockCreate.mockResolvedValueOnce(created);
    mockCancel.mockResolvedValueOnce({
      ...created,
      status: "canceled",
      effectiveStatus: "canceled",
    });

    renderWithIntl(<QueryApprovalsPage />);

    expect(await screen.findByText("No requests submitted yet")).toBeVisible();
    expect(mockList).toHaveBeenCalledWith(
      { scope: "mine" },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(
      screen.queryByTestId("query-approval-tab-queue"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("query-approval-new-request"));
    const dialog = await screen.findByTestId("query-access-request-dialog");

    await waitFor(() => {
      expect(within(dialog).getByTestId("query-access-target")).toHaveValue(
        "22",
      );
    });
    await user.selectOptions(
      within(dialog).getByTestId("query-access-kind"),
      "export_exception",
    );
    await user.selectOptions(
      within(dialog).getByTestId("query-access-duration"),
      "240",
    );
    await user.type(
      within(dialog).getByTestId("query-access-database"),
      "billing",
    );
    await user.type(
      within(dialog).getByTestId("query-access-reason"),
      "Need quarterly CSV export",
    );
    await user.click(within(dialog).getByTestId("query-access-submit"));

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith({
        targetResourceId: 22,
        kind: "export_exception",
        databaseName: "billing",
        reason: "Need quarterly CSV export",
        requestedDurationMinutes: 240,
      });
    });

    const row = await screen.findByTestId("query-approval-row-201");
    expect(within(row).getByText("Need quarterly CSV export")).toBeVisible();
    expect(within(row).getByText("billing")).toBeVisible();

    await user.click(within(row).getByTestId("query-approval-cancel-201"));
    await waitFor(() => {
      expect(mockCancel).toHaveBeenCalledWith(201);
    });
    expect(await screen.findByText("Pending request canceled.")).toBeVisible();
    expect(
      within(screen.getByTestId("query-approval-row-201")).queryByTestId(
        "query-approval-cancel-201",
      ),
    ).not.toBeInTheDocument();
  });

  it("lets an admin approve, reject, and revoke requests and displays localized self_approval_forbidden copy", async () => {
    const user = userEvent.setup();
    roleState.isAdmin = true;

    const pendingOther = makeRequest({ id: 301, requestedDurationMinutes: 60 });
    const pendingOwn = makeRequest({
      id: 302,
      requesterUserId: 1,
      requesterEmail: "admin@example.invalid",
      reason: "Own request triggering self-approval guard",
    });
    const activeGrant = makeRequest({
      id: 301,
      status: "approved",
      effectiveStatus: "active",
      reviewerUserId: 1,
      reviewerEmail: "admin@example.invalid",
      approvedDurationMinutes: 240,
      approvedAt: "2026-12-06T12:05:00Z",
      expiresAt: "2026-12-06T16:05:00Z",
      decisionNote: "Approved for 4h window",
    });

    mockList
      .mockResolvedValueOnce({ items: [pendingOther, pendingOwn] })
      .mockResolvedValueOnce({ items: [pendingOwn] })
      .mockResolvedValueOnce({ items: [activeGrant] })
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ items: [pendingOwn] })
      .mockResolvedValueOnce({ items: [] });

    mockApprove
      .mockResolvedValueOnce(activeGrant)
      .mockRejectedValueOnce(
        new ApiError(
          403,
          "raw internal self-approval detail",
          undefined,
          "self_approval_forbidden",
        ),
      );
    mockRevoke.mockResolvedValueOnce({
      ...activeGrant,
      status: "revoked",
      effectiveStatus: "revoked",
      revokedAt: "2026-12-06T12:15:00Z",
      decisionNote: "Work finished early",
    });
    mockReject.mockResolvedValueOnce({
      ...pendingOwn,
      status: "rejected",
      effectiveStatus: "rejected",
      decisionNote: "Insufficient justification",
    });

    renderWithIntl(<QueryApprovalsPage />);

    const row301 = await screen.findByTestId("query-approval-row-301");
    expect(mockList).toHaveBeenCalledWith(
      { scope: "all", status: "pending" },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    // Approve request 301 with overridden 240m duration and note
    await user.click(within(row301).getByTestId("query-approval-approve-301"));
    expect(screen.getByTestId("query-approval-duration")).toHaveValue("60");
    await user.selectOptions(
      screen.getByTestId("query-approval-duration"),
      "240",
    );
    await user.type(
      screen.getByTestId("query-approval-decision-note"),
      "Approved for 4h window",
    );
    await user.click(screen.getByTestId("query-approval-confirm"));

    await waitFor(() => {
      expect(mockApprove).toHaveBeenCalledWith(301, {
        approvedDurationMinutes: 240,
        decisionNote: "Approved for 4h window",
      });
    });
    expect(await screen.findByText("Access request approved.")).toBeVisible();

    // Switch to Active grants and revoke 301
    await user.click(screen.getByTestId("query-approval-filter-active"));
    const activeRow = await screen.findByTestId("query-approval-row-301");
    expect(mockList).toHaveBeenLastCalledWith(
      { scope: "all", status: "active" },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    await user.click(
      within(activeRow).getByTestId("query-approval-revoke-301"),
    );
    await user.type(
      screen.getByTestId("query-approval-decision-note"),
      "Work finished early",
    );
    await user.click(screen.getByTestId("query-approval-confirm"));

    await waitFor(() => {
      expect(mockRevoke).toHaveBeenCalledWith(301, {
        decisionNote: "Work finished early",
      });
    });
    expect(await screen.findByText("Active grant revoked.")).toBeVisible();

    // Switch back to Pending, test self_approval_forbidden on row 302, then test Reject
    await user.click(screen.getByTestId("query-approval-filter-pending"));
    const ownRow = await screen.findByTestId("query-approval-row-302");
    await user.click(within(ownRow).getByTestId("query-approval-approve-302"));
    await user.click(screen.getByTestId("query-approval-confirm"));

    expect(
      await screen.findByText(enMessages.errors.codes.self_approval_forbidden),
    ).toBeVisible();
    expect(screen.queryByText(/raw internal/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(within(ownRow).getByTestId("query-approval-reject-302"));
    expect(screen.getByTestId("query-approval-confirm")).toBeDisabled();
    await user.type(
      screen.getByTestId("query-approval-decision-note"),
      "Insufficient justification",
    );
    expect(screen.getByTestId("query-approval-confirm")).toBeEnabled();
    await user.click(screen.getByTestId("query-approval-confirm"));

    await waitFor(() => {
      expect(mockReject).toHaveBeenCalledWith(302, {
        decisionNote: "Insufficient justification",
      });
    });
    expect(await screen.findByText("Access request rejected.")).toBeVisible();
  });

  it("renders zh-CN labels cleanly and maintains EN/zh-CN key parity", async () => {
    roleState.isAdmin = true;
    mockList.mockResolvedValueOnce({ items: [makeRequest({ id: 401 })] });

    renderWithIntl(<QueryApprovalsPage />, "zh-CN");

    expect(await screen.findByRole("heading", { name: "查询访问审批" })).toBeVisible();
    expect(screen.getByTestId("query-approval-tab-queue")).toHaveTextContent(
      "审批队列",
    );
    expect(screen.getByTestId("query-approval-tab-mine")).toHaveTextContent(
      "我的申请",
    );
    expect(
      Object.keys(enMessages.queryApprovals).sort(),
    ).toEqual(Object.keys(zhMessages.queryApprovals).sort());
  });
});

describe("QueryGovernancePanel grant badges & quick request", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roleState.isAdmin = false;
  });

  it("renders active access and export grant badges and submits a fixed-target access request", async () => {
    const user = userEvent.setup();
    const target = buildQueryTarget({
      resourceId: 22,
      displayName: "Local MySQL Query Dev",
      governance: {
        executionEnabled: true,
        credentialState: "configured_readonly_credential",
        auditRequired: true,
        safetyState: "readonly_sandbox_enabled",
        safetyNote: "Read-only sandbox is enabled.",
        policyNotes: [],
        activeAccessGrant: {
          requestId: 11,
          kind: "target_access",
          databaseName: "",
          approvedAt: "2026-12-06T12:00:00Z",
          expiresAt: "2026-12-06T13:00:00Z",
        },
        activeExportGrant: {
          requestId: 12,
          kind: "export_exception",
          databaseName: "orders",
          approvedAt: "2026-12-06T12:00:00Z",
          expiresAt: "2026-12-06T16:00:00Z",
        },
      },
    });
    mockCreate.mockResolvedValueOnce(makeRequest({ id: 505 }));

    renderWithIntl(<QueryGovernancePanel target={target} />);

    expect(
      screen.getByTestId("governance-active-access-grant"),
    ).toBeVisible();
    expect(
      screen.getByTestId("governance-active-export-grant"),
    ).toHaveTextContent(/orders/);

    // Details dialog links to /settings/query-approvals
    await user.click(
      screen.getByRole("button", { name: /governance.*details/i }),
    );
    const detailsLink = screen.getByRole("link", {
      name: /open access approvals/i,
    });
    expect(detailsLink).toHaveAttribute("href", "/settings/query-approvals");
    await user.keyboard("{Escape}");

    // Quick request trigger opens dialog locked to the active target
    await user.click(screen.getByTestId("governance-request-access-trigger"));
    const dialog = await screen.findByTestId("query-access-request-dialog");
    expect(within(dialog).getByTestId("query-access-target")).toHaveTextContent(
      "Local MySQL Query Dev",
    );
    await user.type(
      within(dialog).getByTestId("query-access-reason"),
      "Investigate prod issue",
    );
    await user.click(within(dialog).getByTestId("query-access-submit"));

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith({
        targetResourceId: 22,
        kind: "target_access",
        databaseName: undefined,
        reason: "Investigate prod issue",
        requestedDurationMinutes: 60,
      });
    });

    expect(await screen.findByText("Request submitted.")).toBeVisible();
  });

  it("omits active grant badges when no grants are present", () => {
    const target = buildQueryTarget({ resourceId: 22 });
    renderWithIntl(<QueryGovernancePanel target={target} />);

    expect(
      screen.queryByTestId("governance-active-access-grant"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("governance-active-export-grant"),
    ).not.toBeInTheDocument();
  });
});

describe("QueryApprovalEntry", () => {
  it("renders a /settings/query-approvals link for both operators and admins", () => {
    roleState.isAdmin = false;
    const { rerender } = renderWithIntl(<QueryApprovalEntry />);
    expect(
      screen.getByRole("link", { name: /open my requests/i }),
    ).toHaveAttribute("href", "/settings/query-approvals");

    roleState.isAdmin = true;
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryApprovalEntry />
      </IntlProvider>,
    );
    expect(
      screen.getByRole("link", { name: /open approval queue/i }),
    ).toHaveAttribute("href", "/settings/query-approvals");
  });
});
