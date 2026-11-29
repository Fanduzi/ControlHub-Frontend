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

    // The API selects the scope and computes expiry against its own clock.
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(mockCreate).toHaveBeenCalledWith({ name: "my laptop agent", lifetimeDays: 90 });
    const secret = await screen.findByText("chmp_abcdefghijklmnop.personal-secret");
    expect(secret).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("This plaintext secret is shown once");

    await user.click(screen.getByRole("button", { name: "Copy secret" }));
    expect(mockCopy).toHaveBeenCalledWith("chmp_abcdefghijklmnop.personal-secret");
    await user.click(screen.getByRole("button", { name: "Dismiss secret" }));
    expect(screen.queryByText("chmp_abcdefghijklmnop.personal-secret")).toBeNull();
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
