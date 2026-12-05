import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
    <NextIntlClientProvider locale={locale} messages={{}}>
      <MachinePersonalTokens />
    </NextIntlClientProvider>,
  );
}

describe("MachinePersonalTokens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mockList.mockResolvedValue({ items: [] });
  });

  it("issues a personal token through the /me service and reveals the secret once", async () => {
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

    await user.type(screen.getByLabelText("Token name"), "my laptop agent");
    fireEvent.change(screen.getByLabelText("Lifetime (days)"), { target: { value: "90" } });
    await user.click(screen.getByRole("button", { name: "Issue token" }));

    // Default "Query only" preset keeps the backward-compatible /me payload.
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
    expect(screen.getByRole("checkbox", { name: /governed-select/ })).toBeChecked();
    expect(mockCreate).toHaveBeenCalledWith({ name: "my laptop agent", lifetimeDays: 90 });
    const secret = await screen.findByText("chmp_abcdefghijklmnop.personal-secret");
    expect(secret).toBeInTheDocument();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("This plaintext secret is shown once");
    expect(alert.querySelectorAll("code")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Copy secret" }));
    expect(mockCopy).toHaveBeenCalledWith("chmp_abcdefghijklmnop.personal-secret");

    await user.click(screen.getByRole("button", { name: "Copy MCP config" }));
    const mcpSnippet = JSON.parse(mockCopy.mock.calls[1]?.[0] ?? "{}");
    expect(mcpSnippet).toEqual({
      mcpServers: {
        controlhub: {
          command: "controlhub-mcp",
          env: {
            CONTROLHUB_MCP_URL: window.location.origin,
            CONTROLHUB_PERSONAL_TOKEN: "chmp_abcdefghijklmnop.personal-secret",
          },
        },
      },
    });

    await user.click(screen.getByRole("button", { name: "Dismiss secret" }));
    expect(screen.queryByText("chmp_abcdefghijklmnop.personal-secret")).toBeNull();
  });

  it("supports the Full read-only Copilot preset, custom scope toggles, and empty scope validation", async () => {
    const user = userEvent.setup();
    mockCreate.mockResolvedValue({
      principal: { id: 12, name: "copilot-agent", createdByUserId: 41, ownerUserId: 41, createdAt: new Date().toISOString() },
      credential: {
        id: 25,
        machinePrincipalId: 12,
        scopes: ["governed-select", "inventory:read", "relations:read", "investigations:read", "investigations:draft"],
        expiresAt: activeExpiry,
        lastUsedAt: null,
        revokedAt: null,
        rotatedFromCredentialId: null,
        createdAt: new Date().toISOString(),
      },
      secret: "chmp_copilot.secret",
    });
    renderPersonal();
    await waitFor(() => expect(mockList).toHaveBeenCalled());

    await user.type(screen.getByLabelText("Token name"), "copilot-agent");
    await user.click(screen.getByRole("button", { name: "Full read-only Copilot" }));
    expect(screen.getByRole("checkbox", { name: /investigations:read/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /investigations:draft/ })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Issue token" }));
    expect(mockCreate).toHaveBeenCalledWith({
      name: "copilot-agent",
      lifetimeDays: 30,
      scopes: [
        "governed-select",
        "inventory:read",
        "relations:read",
        "investigations:read",
        "investigations:draft",
      ],
    });
    const issuedRow = await screen.findByText("copilot-agent");
    expect(issuedRow.closest("li")).toHaveTextContent("investigations:read");
    expect(issuedRow.closest("li")).toHaveTextContent("investigations:draft");

    // Unchecking all scopes blocks submission before calling the API.
    await user.click(screen.getByRole("button", { name: "Query only" }));
    await user.click(screen.getByRole("checkbox", { name: /governed-select/ }));
    await user.type(screen.getByLabelText("Token name"), "empty-scopes");
    await user.click(screen.getByRole("button", { name: "Issue token" }));
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Select at least one scope.")).toBeInTheDocument();
  });

  it("renders read-only scope badges on listed tokens and provides a collapsible MCP setup guide", async () => {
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

    await user.click(screen.getByTestId("mcp-setup-guide-copy"));
    const guideSnippet = JSON.parse(mockCopy.mock.calls[0]?.[0] ?? "{}");
    expect(guideSnippet.mcpServers.controlhub.command).toBe("controlhub-mcp");
    expect(guideSnippet.mcpServers.controlhub.env.CONTROLHUB_PERSONAL_TOKEN).toBe(
      "<YOUR_PERSONAL_TOKEN>",
    );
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
    // Deterministic controlled-input change; typing into a number input can
    // leave the controlled value untouched under userEvent.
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

  it("renders Chinese copy under zh-CN", async () => {
    renderPersonal("zh-CN");
    await waitFor(() => expect(screen.getByRole("heading", { name: "我的 AI 查询令牌" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "签发令牌" })).toBeInTheDocument();
  });
});
