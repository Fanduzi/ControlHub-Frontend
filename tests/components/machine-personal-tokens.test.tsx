import { IntlProvider } from "use-intl";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/machine-principals", () => ({
  listOwnMachinePrincipals: vi.fn(),
  createOwnMachinePrincipal: vi.fn(),
  revokeOwnMachineCredential: vi.fn(),
  listMachinePrincipals: vi.fn(),
  createMachinePrincipal: vi.fn(),
  rotateMachineCredential: vi.fn(),
  revokeMachineCredential: vi.fn(),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/services/v110-mcp", () => ({
  getMCPCapabilities: vi.fn().mockResolvedValue({
    principalId: 0,
    personalOwnerId: 41,
    grantedScopes: [],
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
        reason: "Human-only in Web Console",
      },
    ],
    disclaimer: "MCP tokens never approve or execute changes.",
  }),
}));

import { DEFAULT_MCP_URL_PLACEHOLDER } from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import {
  createOwnMachinePrincipal,
  listOwnMachinePrincipals,
  revokeOwnMachineCredential,
} from "@/services/machine-principals";
import { MachinePersonalTokens } from "@/components/settings/machine-personal-tokens";

const mockList = vi.mocked(listOwnMachinePrincipals);
const mockCreate = vi.mocked(createOwnMachinePrincipal);
const mockRevoke = vi.mocked(revokeOwnMachineCredential);
const mockCopy = vi.mocked(copyToClipboard);

const activeExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const pastExpiry = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

function personalItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    name: "my laptop agent",
    createdByUserId: 41,
    ownerUserId: 41,
    createdAt: new Date().toISOString(),
    credentials: [
      { id: 21, createdAt: new Date().toISOString(), expiresAt: activeExpiry, lastUsedAt: null, revokedAt: null },
    ],
    ...overrides,
  };
}

function renderPersonal(locale = "en") {
  return render(
    <IntlProvider locale={locale} messages={{}}>
      <MachinePersonalTokens />
    </IntlProvider>,
  );
}

describe("MachinePersonalTokens", () => {
  const originalMcpUrlEnv = process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL;
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mockList.mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    if (originalMcpUrlEnv === undefined) {
      delete process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL;
    } else {
      process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL = originalMcpUrlEnv;
    }
  });

  it("issues a personal token through the /me service and uses API placeholder (never BFF origin) in MCP snippets", async () => {
    const user = userEvent.setup();
    mockCreate.mockResolvedValue({
      principal: { id: 11, name: "my laptop agent", createdByUserId: 41, ownerUserId: 41, createdAt: new Date().toISOString() },
      credential: {
        id: 21, machinePrincipalId: 11, scopes: ["governed-select"], expiresAt: activeExpiry,
        lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: new Date().toISOString(),
      },
      secret: "chmp_abcdefghijklmnop.personal-secret",
    });
    renderPersonal();
    await waitFor(() => expect(screen.getByText("You have not issued an AI query token.")).toBeInTheDocument());

    // Fieldset exposes native accessible name via direct-child <legend>
    const scopesGroup = screen.getByRole("group", { name: "Allowed scopes" });
    expect(within(scopesGroup).getAllByRole("checkbox")).toHaveLength(9);
    expect(within(scopesGroup).getByRole("checkbox", { name: /governed-select/ })).toBeChecked();
    expect(within(scopesGroup).getByRole("checkbox", { name: /ops:read/ })).not.toBeChecked();
    expect(within(scopesGroup).getByRole("checkbox", { name: /postmortem:draft/ })).not.toBeChecked();
    expect(within(scopesGroup).getByRole("checkbox", { name: /sql_change:draft/ })).not.toBeChecked();
    expect(within(scopesGroup).getByRole("checkbox", { name: /query_access:request/ })).not.toBeChecked();

    // Active preset uses high-contrast monochrome inversion AND a non-color check icon cue
    const queryOnlyPreset = screen.getByRole("button", { name: "Query only" });
    const fullCopilotPreset = screen.getByRole("button", { name: "Full read-only Copilot" });
    expect(queryOnlyPreset).toHaveAttribute("aria-pressed", "true");
    expect(queryOnlyPreset.className).toContain("bg-foreground");
    expect(queryOnlyPreset.className).toContain("text-background");
    expect(queryOnlyPreset.querySelector("svg")).not.toBeNull();
    expect(fullCopilotPreset).toHaveAttribute("aria-pressed", "false");
    expect(fullCopilotPreset.querySelector("svg")).toBeNull();

    await user.type(screen.getByLabelText("Token name"), "my laptop agent");
    fireEvent.change(screen.getByLabelText("Lifetime (days)"), { target: { value: "90" } });
    await user.click(screen.getByRole("button", { name: "Issue token" }));

    // Default "Query only" preset keeps the backward-compatible /me payload.
    expect(mockCreate).toHaveBeenCalledWith({ name: "my laptop agent", lifetimeDays: 90 });
    const secret = await screen.findByText("chmp_abcdefghijklmnop.personal-secret");
    expect(secret).toBeInTheDocument();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("This plaintext secret is shown once");
    expect(alert).toHaveTextContent("never commit it to Git");
    expect(alert.querySelectorAll("code")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Copy secret" }));
    expect(mockCopy).toHaveBeenCalledWith("chmp_abcdefghijklmnop.personal-secret");

    await user.click(screen.getByRole("button", { name: "Copy shell env" }));
    const copiedEnv = mockCopy.mock.calls[1]?.[0] ?? "";
    expect(copiedEnv).toContain(`export CONTROLHUB_MCP_URL='${DEFAULT_MCP_URL_PLACEHOLDER}'`);
    expect(copiedEnv).toContain("export CONTROLHUB_PERSONAL_TOKEN='chmp_abcdefghijklmnop.personal-secret'");
    expect(copiedEnv).not.toContain(window.location.origin);

    await user.click(screen.getByRole("button", { name: "Copy MCP JSON" }));
    const mcpSnippet = JSON.parse(mockCopy.mock.calls[2]?.[0] ?? "{}");
    expect(mcpSnippet).toEqual({
      mcpServers: {
        controlhub: {
          command: "controlhub-mcp",
          env: {
            CONTROLHUB_MCP_URL: DEFAULT_MCP_URL_PLACEHOLDER,
            CONTROLHUB_PERSONAL_TOKEN: "chmp_abcdefghijklmnop.personal-secret",
          },
        },
      },
    });
    expect(mcpSnippet.mcpServers.controlhub.env.CONTROLHUB_MCP_URL).not.toBe(window.location.origin);

    await user.click(screen.getByRole("button", { name: "Dismiss secret" }));
    expect(screen.queryByText("chmp_abcdefghijklmnop.personal-secret")).toBeNull();
  });

  it("keeps Full read-only Copilot strictly read-only and requires explicit opt-in for investigations:draft", async () => {
    const user = userEvent.setup();
    mockCreate
      .mockResolvedValueOnce({
        principal: { id: 12, name: "copilot-ro", createdByUserId: 41, ownerUserId: 41, createdAt: new Date().toISOString() },
        credential: {
          id: 25,
          machinePrincipalId: 12,
          scopes: ["governed-select", "inventory:read", "relations:read", "investigations:read"],
          expiresAt: activeExpiry,
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: new Date().toISOString(),
        },
        secret: "chmp_copilot.ro",
      })
      .mockResolvedValueOnce({
        principal: { id: 13, name: "copilot-draft", createdByUserId: 41, ownerUserId: 41, createdAt: new Date().toISOString() },
        credential: {
          id: 26,
          machinePrincipalId: 13,
          scopes: ["governed-select", "inventory:read", "relations:read", "investigations:read", "investigations:draft"],
          expiresAt: activeExpiry,
          lastUsedAt: null,
          revokedAt: null,
          rotatedFromCredentialId: null,
          createdAt: new Date().toISOString(),
        },
        secret: "chmp_copilot.draft",
      });
    renderPersonal();
    await waitFor(() => expect(mockList).toHaveBeenCalled());

    await user.type(screen.getByLabelText("Token name"), "copilot-ro");
    await user.click(screen.getByRole("button", { name: "Full read-only Copilot" }));
    expect(screen.getByRole("checkbox", { name: /investigations:read/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /investigations:draft/ })).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Issue token" }));
    expect(mockCreate).toHaveBeenNthCalledWith(1, {
      name: "copilot-ro",
      lifetimeDays: 30,
      scopes: [
        "governed-select",
        "inventory:read",
        "relations:read",
        "investigations:read",
      ],
    });
    const issuedRow = await screen.findByText("copilot-ro");
    expect(issuedRow.closest("li")).toHaveTextContent("investigations:read");
    expect(issuedRow.closest("li")).not.toHaveTextContent("investigations:draft");

    // Explicit opt-in for investigations:draft
    await user.click(screen.getByRole("checkbox", { name: /investigations:draft/ }));
    expect(screen.getByRole("checkbox", { name: /investigations:draft/ })).toBeChecked();
    await user.type(screen.getByLabelText("Token name"), "copilot-draft");
    await user.click(screen.getByRole("button", { name: "Issue token" }));
    expect(mockCreate).toHaveBeenNthCalledWith(2, {
      name: "copilot-draft",
      lifetimeDays: 30,
      scopes: [
        "governed-select",
        "inventory:read",
        "relations:read",
        "investigations:read",
        "investigations:draft",
      ],
    });

    // Unchecking all scopes blocks submission before calling the API.
    await user.click(screen.getByRole("button", { name: "Query only" }));
    await user.click(screen.getByRole("checkbox", { name: /governed-select/ }));
    await user.type(screen.getByLabelText("Token name"), "empty-scopes");
    await user.click(screen.getByRole("button", { name: "Issue token" }));
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("Select at least one scope.")).toBeInTheDocument();
  });

  it("ignores stale clipboard promises resolved after dismissing or issuing a replacement token", async () => {
    const user = userEvent.setup();
    let resolveFirstCopy!: (value: boolean) => void;
    mockCopy.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => { resolveFirstCopy = resolve; }),
    );
    mockCreate
      .mockResolvedValueOnce({
        principal: { id: 11, name: "first-token", createdByUserId: 41, ownerUserId: 41, createdAt: new Date().toISOString() },
        credential: {
          id: 21, machinePrincipalId: 11, scopes: ["governed-select"], expiresAt: activeExpiry,
          lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: new Date().toISOString(),
        },
        secret: "chmp_first.secret",
      })
      .mockResolvedValueOnce({
        principal: { id: 12, name: "second-token", createdByUserId: 41, ownerUserId: 41, createdAt: new Date().toISOString() },
        credential: {
          id: 22, machinePrincipalId: 12, scopes: ["governed-select"], expiresAt: activeExpiry,
          lastUsedAt: null, revokedAt: null, rotatedFromCredentialId: null, createdAt: new Date().toISOString(),
        },
        secret: "chmp_second.secret",
      });

    renderPersonal();
    await waitFor(() => expect(mockList).toHaveBeenCalled());

    await user.type(screen.getByLabelText("Token name"), "first-token");
    await user.click(screen.getByRole("button", { name: "Issue token" }));
    await screen.findByText("chmp_first.secret");

    // Start slow copy on token 1, then immediately issue token 2 before promise settles
    await user.click(screen.getByRole("button", { name: "Copy secret" }));
    await user.type(screen.getByLabelText("Token name"), "second-token");
    await user.click(screen.getByRole("button", { name: "Issue token" }));
    await screen.findByText("chmp_second.secret");

    // Resolve stale promise from token 1 — must NOT mark token 2 as copied
    await act(async () => {
      resolveFirstCopy(true);
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Copy secret" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copied" })).toBeNull();
  });

  it("renders scope badges and collapsible Codex TOML + shell env + JSON setup guide with configured HTTPS MCP origin", async () => {
    process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL = "https://api.controlhub.internal";
    const user = userEvent.setup();
    mockList.mockResolvedValue({
      items: [
        personalItem({
          credentials: [
            {
              id: 21,
              createdAt: new Date().toISOString(),
              expiresAt: activeExpiry,
              lastUsedAt: null,
              revokedAt: null,
              scopes: ["governed-select", "inventory:read", "investigations:read"],
            },
          ],
        }),
      ],
    });
    renderPersonal();
    await waitFor(() => expect(screen.getByText("my laptop agent")).toBeInTheDocument());

    const tokenListItem = screen.getByText("my laptop agent").closest("li")!;
    expect(tokenListItem).toHaveTextContent("governed-select");
    expect(tokenListItem).toHaveTextContent("inventory:read");
    expect(tokenListItem).toHaveTextContent("investigations:read");

    const toggle = screen.getByTestId("mcp-setup-guide-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await user.click(screen.getByTestId("mcp-setup-guide-copy-codex"));
    expect(mockCopy.mock.calls[0]?.[0]).toContain("[mcp_servers.controlhub]");
    expect(mockCopy.mock.calls[0]?.[0]).toContain(
      'env_vars = ["CONTROLHUB_MCP_URL", "CONTROLHUB_PERSONAL_TOKEN"]',
    );

    await user.click(screen.getByTestId("mcp-setup-guide-copy-env"));
    expect(mockCopy.mock.calls[1]?.[0]).toContain(
      "export CONTROLHUB_MCP_URL='https://api.controlhub.internal'",
    );
    expect(mockCopy.mock.calls[1]?.[0]).toContain(
      "export CONTROLHUB_PERSONAL_TOKEN='<YOUR_PERSONAL_TOKEN>'",
    );

    await user.click(screen.getByTestId("mcp-setup-guide-copy-json"));
    const guideSnippet = JSON.parse(mockCopy.mock.calls[2]?.[0] ?? "{}");
    expect(guideSnippet.mcpServers.controlhub.command).toBe("controlhub-mcp");
    expect(guideSnippet.mcpServers.controlhub.env).toEqual({
      CONTROLHUB_MCP_URL: "https://api.controlhub.internal",
      CONTROLHUB_PERSONAL_TOKEN: "<YOUR_PERSONAL_TOKEN>",
    });
  });

  it("waits for the initial lifecycle list before accepting mutations", async () => {
    let finish!: (value: { items: [] }) => void;
    mockList.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    renderPersonal();
    expect(screen.getByRole("button", { name: "Issue token" })).toBeDisabled();
    finish({ items: [] });
    await waitFor(() => expect(screen.getByRole("button", { name: "Issue token" })).toBeEnabled());
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("refuses an out-of-range lifetime before calling the service", async () => {
    const user = userEvent.setup();
    renderPersonal();
    await waitFor(() => expect(mockList).toHaveBeenCalled());

    await user.type(screen.getByLabelText("Token name"), "too long");
    fireEvent.change(screen.getByLabelText("Lifetime (days)"), { target: { value: "91" } });
    await user.click(screen.getByRole("button", { name: "Issue token" }));

    expect(mockCreate).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a name and use 1–90 days.");
  });

  it("revokes only through the personal endpoint and marks the row revoked", async () => {
    const user = userEvent.setup();
    mockList.mockResolvedValue({ items: [personalItem()] });
    mockRevoke.mockResolvedValue(undefined);
    renderPersonal();
    await waitFor(() => expect(screen.getByText("my laptop agent")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Revoke" }));

    expect(mockRevoke).toHaveBeenCalledWith(21);
    expect(await screen.findByText("Revoked")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revoke" })).toBeDisabled();
  });

  it("shows that an unexpired token lost its owner authorization after an account change", async () => {
    mockList.mockResolvedValue({ items: [personalItem({ ownerInvalidated: true })] });
    renderPersonal();
    expect(await screen.findByText("Invalidated by account change")).toBeInTheDocument();
    expect(screen.queryByText("Active", { exact: true })).toBeNull();
  });

  it("cannot revoke an expired credential and surfaces load failures", async () => {
    const user = userEvent.setup();
    mockList.mockResolvedValueOnce({
      items: [personalItem({
        credentials: [
          { id: 22, createdAt: new Date().toISOString(), expiresAt: pastExpiry, lastUsedAt: null, revokedAt: null },
        ],
      })],
    });
    renderPersonal();
    await waitFor(() => expect(screen.getByText("#22")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Revoke" }));
    expect(mockRevoke).not.toHaveBeenCalled();

    mockList.mockRejectedValueOnce(new Error("offline"));
    renderPersonal();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your tokens could not be loaded.");
  });

  it("renders localized Chinese scope presets, checkboxes, and Codex TOML / JSON setup guide under zh-CN", async () => {
    const user = userEvent.setup();
    renderPersonal("zh-CN");
    await waitFor(() => expect(screen.getByRole("heading", { name: "我的 AI 查询令牌" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "签发令牌" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "授权范围" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "仅查询" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "完整只读 Copilot" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /investigations:draft/ })).toBeInTheDocument();

    const toggle = screen.getByTestId("mcp-setup-guide-toggle");
    expect(toggle).toHaveTextContent("连接 controlhub-mcp");
    await user.click(toggle);
    expect(screen.getByText("Codex（~/.codex/config.toml）")).toBeInTheDocument();
    expect(screen.getByText("Claude Code / Gemini CLI / Cursor（mcpServers JSON）")).toBeInTheDocument();
    expect(screen.getByText(/切勿填写控制台 BFF 地址/)).toBeInTheDocument();
  });
});
