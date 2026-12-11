import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/services/alert-integrations", () => ({
  listAlertIntegrations: vi.fn(),
  createAlertIntegration: vi.fn(),
  updateAlertIntegration: vi.fn(),
  deleteAlertIntegration: vi.fn(),
  rotateAlertIntegrationSecret: vi.fn(),
}));

vi.mock("@/services/settings", () => ({
  listEnvironments: vi.fn().mockResolvedValue([
    { id: 1, name: "Production", slug: "prod", description: "", createdAt: "" },
  ]),
  listOwners: vi.fn().mockResolvedValue([
    { id: 2, name: "Platform", email: "platform@example.com", createdAt: "" },
  ]),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn().mockResolvedValue({
    items: [
      { id: 10, slug: "sre", name: "SRE Core", description: "", ownerId: null, version: 1 },
    ],
  }),
}));

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { AlertIntegrationsPage } from "@/components/settings/alert-integrations/alert-integrations-page";
import enMessages from "@/messages/en.json";
import {
  createAlertIntegration,
  listAlertIntegrations,
  rotateAlertIntegrationSecret,
} from "@/services/alert-integrations";
import type { AlertIntegration } from "@/types/incident";

const mockList = vi.mocked(listAlertIntegrations);
const mockCreate = vi.mocked(createAlertIntegration);
const mockRotate = vi.mocked(rotateAlertIntegrationSecret);

const SAMPLE_INTEGRATION: AlertIntegration = {
  id: 7,
  integrationKey: "k_prod_am_1234567890",
  name: "Prod Alertmanager",
  provider: "alertmanager",
  hmacEnabled: true,
  externalSystem: "prometheus",
  allowedEnvironmentId: 1,
  allowedOwnerId: null,
  defaultEnvironmentId: 1,
  defaultTeamId: 10,
  maxPriority: "P1",
  isActive: true,
  intakePath: "/api/v1/alert-webhooks/k_prod_am_1234567890",
  createdByUserId: 1,
  updatedByUserId: null,
  lastIngestedAt: null,
  createdAt: "2026-12-11T00:00:00Z",
  updatedAt: "2026-12-11T00:00:00Z",
};

function renderPage(role: "admin" | "editor" = "admin") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <OperatorSessionProvider
          initialIdentity={{
            email: `${role}@example.com`,
            displayName: role,
            role,
          }}
        >
          <AlertIntegrationsPage />
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("AlertIntegrationsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [SAMPLE_INTEGRATION] });
  });

  it("blocks non-admin operators without issuing /admin/alert-integrations requests", () => {
    renderPage("editor");
    expect(screen.getByText("Administrator access required")).toBeInTheDocument();
    expect(mockList).not.toHaveBeenCalled();
  });

  it("creates an alert integration and reveals one-time chai_ secret + intake URL requiring acknowledgement", async () => {
    const user = userEvent.setup();
    mockCreate.mockResolvedValueOnce({
      integration: { ...SAMPLE_INTEGRATION, id: 8, name: "Grafana Core", provider: "grafana" },
      secret: "chai_one_time_secret_token_987654",
    });

    renderPage("admin");
    expect(await screen.findByText("Prod Alertmanager")).toBeInTheDocument();

    await user.click(screen.getByTestId("alert-integration-create-button"));
    const dialog = await screen.findByTestId("alert-integration-form-dialog");
    await user.type(
      within(dialog).getByTestId("alert-integration-name-input"),
      "Grafana Core",
    );
    await user.selectOptions(
      within(dialog).getByTestId("alert-integration-provider-select"),
      "grafana",
    );
    await user.click(within(dialog).getByTestId("alert-integration-submit"));

    const secretDialog = await screen.findByTestId(
      "alert-integration-secret-dialog",
    );
    expect(
      within(secretDialog).getByTestId("alert-integration-revealed-secret"),
    ).toHaveTextContent("chai_one_time_secret_token_987654");
    expect(
      within(secretDialog).getByTestId("alert-integration-intake-url"),
    ).toHaveTextContent("/api/v1/alert-webhooks/k_prod_am_1234567890");

    const doneButton = within(secretDialog).getByTestId(
      "alert-integration-secret-done",
    );
    expect(doneButton).toBeDisabled();
    await user.click(
      within(secretDialog).getByTestId("alert-integration-secret-ack"),
    );
    expect(doneButton).toBeEnabled();
    await user.click(doneButton);

    await waitFor(() => {
      expect(
        screen.queryByTestId("alert-integration-secret-dialog"),
      ).not.toBeInTheDocument();
    });
  });

  it("rotates an existing integration secret and displays the rotated secret modal", async () => {
    const user = userEvent.setup();
    mockRotate.mockResolvedValueOnce({
      integration: SAMPLE_INTEGRATION,
      secret: "chai_rotated_secret_abcdef",
    });

    renderPage("admin");
    expect(await screen.findByText("Prod Alertmanager")).toBeInTheDocument();

    await user.click(screen.getByTestId("alert-integration-rotate-7"));
    await user.click(
      await screen.findByTestId("alert-integration-rotate-confirm"),
    );

    const secretDialog = await screen.findByTestId(
      "alert-integration-secret-dialog",
    );
    expect(
      within(secretDialog).getByTestId("alert-integration-revealed-secret"),
    ).toHaveTextContent("chai_rotated_secret_abcdef");
  });
});
