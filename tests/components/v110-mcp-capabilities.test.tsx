import { IntlProvider } from "use-intl";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/machine-principals", () => ({
  listOwnMachinePrincipals: vi.fn(),
  createOwnMachinePrincipal: vi.fn(),
  revokeOwnMachineCredential: vi.fn(),
}));

vi.mock("@/services/v110-mcp", () => ({
  getMCPCapabilities: vi.fn(),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

import { MachinePersonalTokens } from "@/components/settings/machine-personal-tokens";
import { ApprovalRequestRow } from "@/components/settings/query-approvals/approval-request-row";
import enMessages from "@/messages/en.json";
import { listOwnMachinePrincipals } from "@/services/machine-principals";
import { getMCPCapabilities } from "@/services/v110-mcp";
import type { QueryAccessRequest } from "@/types/query-access-request";

const mockListOwn = vi.mocked(listOwnMachinePrincipals);
const mockGetCaps = vi.mocked(getMCPCapabilities);

describe("v1.10.0 MCP Governance Capabilities & Agent-Origin Attribution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListOwn.mockResolvedValue({ items: [] });
    mockGetCaps.mockResolvedValue({
      principalId: 0,
      personalOwnerId: 41,
      grantedScopes: ["governed-select"],
      nonProdSqlOnly: true,
      allowedActions: [
        {
          action: "schema_diff",
          toolName: "diff_database_schema",
          requiredScope: "governed-select",
          enabled: true,
        },
        {
          action: "sql_draft",
          toolName: "create_sql_change_draft",
          requiredScope: "sql_change:draft",
          enabled: false,
        },
      ],
      hardDeniedActions: [
        {
          action: "approve_change",
          reason: "Permanently human-only via Web Console",
        },
        {
          action: "execute_sql_change",
          reason: "Permanently human-only with Step-Up TOTP on production",
        },
      ],
      disclaimer: "Personal tokens never approve, execute, or touch production writes.",
    });
  });

  it("renders allowed vs hard-denied MCP matrix and supports the SQL Change Copilot scope preset", async () => {
    const user = userEvent.setup();
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <MachinePersonalTokens />
      </IntlProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("mcp-capabilities-matrix")).toHaveTextContent(
        "diff_database_schema",
      ),
    );
    expect(screen.getByTestId("mcp-capabilities-matrix")).toHaveTextContent(
      "approve_change",
    );
    expect(screen.getByTestId("mcp-capabilities-matrix")).toHaveTextContent(
      "Non-production SQL only",
    );

    await user.click(
      screen.getByTestId("personal-preset-sql-change-copilot"),
    );

    const scopesGroup = screen.getByRole("group", { name: "Allowed scopes" });
    expect(
      within(scopesGroup).getByRole("checkbox", { name: /governed-select/ }),
    ).toBeChecked();
    expect(
      within(scopesGroup).getByRole("checkbox", { name: /inventory:read/ }),
    ).toBeChecked();
    expect(
      within(scopesGroup).getByRole("checkbox", { name: /sql_change:draft/ }),
    ).toBeChecked();
    expect(
      within(scopesGroup).getByRole("checkbox", {
        name: /query_access:request/,
      }),
    ).toBeChecked();
    expect(
      within(scopesGroup).getByRole("checkbox", { name: /postmortem:draft/ }),
    ).not.toBeChecked();
  });

  it("renders Agent-origin badge on QueryAccessRequest rows initiated by a personal MCP token", () => {
    const baseReq: QueryAccessRequest = {
      id: 77,
      kind: "target_access",
      targetResourceId: 5,
      targetDisplayName: "staging-mysql",
      targetEngine: "mysql",
      databaseName: "app_db",
      schemaName: "",
      objectName: "",
      columnName: "",
      requesterUserId: 41,
      requesterEmail: "alice@example.com",
      actorMachinePrincipalId: 901,
      reason: "Investigate schema migration plan",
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
      createdAt: "2026-12-14T08:00:00Z",
      updatedAt: "2026-12-14T08:00:00Z",
    };

    const { rerender } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <ul>
          <ApprovalRequestRow
            request={baseReq}
            isAdmin
            activeTab="queue"
            locale="en"
            cancelingId={null}
            onStartDecision={vi.fn()}
            onCancelRequest={vi.fn()}
          />
        </ul>
      </IntlProvider>,
    );

    expect(
      screen.getByTestId("query-approval-agent-origin-77"),
    ).toHaveTextContent("Agent-origin");

    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <ul>
          <ApprovalRequestRow
            request={{ ...baseReq, actorMachinePrincipalId: null }}
            isAdmin
            activeTab="queue"
            locale="en"
            cancelingId={null}
            onStartDecision={vi.fn()}
            onCancelRequest={vi.fn()}
          />
        </ul>
      </IntlProvider>,
    );

    expect(
      screen.queryByTestId("query-approval-agent-origin-77"),
    ).not.toBeInTheDocument();
  });
});
