import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/audits",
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

vi.mock("@/services/diagnostics", async () => {
  const actual = await vi.importActual("@/services/diagnostics");
  return {
    ...actual,
    fetchSystemDiagnostics: vi.fn(),
    exportAuditEvents: vi.fn(),
  };
});

vi.mock("@/services/webhooks", async () => {
  const actual = await vi.importActual("@/services/webhooks");
  return {
    ...actual,
    listGovernanceWebhooks: vi.fn(),
    createGovernanceWebhook: vi.fn(),
    updateGovernanceWebhook: vi.fn(),
    deleteGovernanceWebhook: vi.fn(),
    testGovernanceWebhook: vi.fn(),
  };
});

import LoginPage from "@/app/login/page";
import { AuditTable } from "@/components/audits/audit-table";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { SystemDiagnosticsSection } from "@/components/settings/system-diagnostics-section";
import { GovernanceWebhooksPage } from "@/components/settings/webhooks-page";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  exportAuditEvents,
  fetchSystemDiagnostics,
} from "@/services/diagnostics";
import {
  createGovernanceWebhook,
  deleteGovernanceWebhook,
  listGovernanceWebhooks,
  testGovernanceWebhook,
} from "@/services/webhooks";

const mockFetchDiagnostics = vi.mocked(fetchSystemDiagnostics);
const mockExportAuditEvents = vi.mocked(exportAuditEvents);
const mockListWebhooks = vi.mocked(listGovernanceWebhooks);
const mockCreateWebhook = vi.mocked(createGovernanceWebhook);
const mockDeleteWebhook = vi.mocked(deleteGovernanceWebhook);
const mockTestWebhook = vi.mocked(testGovernanceWebhook);

function wrap(
  ui: React.ReactNode,
  role: "admin" | "editor" = "admin",
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <OperatorSessionProvider
          initialIdentity={{
            email: `${role}@example.com`,
            displayName: role === "admin" ? "Admin User" : "Editor User",
            role,
          }}
        >
          {ui}
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v0.7.0 Console features", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/login");
  });

  it("renders OIDC SSO button when auth-methods enables OIDC and shows unavailable error banner", async () => {
    window.history.replaceState(
      {},
      "",
      "/login?reason=oidc-account-unavailable&from=%2Faudits",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          local: true,
          oidc: { enabled: true, displayName: "Okta SSO" },
        }),
      }),
    );

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <LoginPage />
      </IntlProvider>,
    );

    const ssoLink = await screen.findByRole("link", {
      name: "Continue with Okta SSO",
    });
    expect(ssoLink).toHaveAttribute(
      "href",
      "/api/operator-session/oidc/start?from=%2Faudits",
    );
    expect(
      await screen.findByText(/SSO account is not active in ControlHub/i),
    ).toBeInTheDocument();
  });

  it("renders SystemDiagnosticsSection for admins only and skips calls for editors", async () => {
    mockFetchDiagnostics.mockResolvedValueOnce({
      readiness: {
        status: "ready",
        schemaVersion: 46,
        expectedSchemaVersion: 46,
      },
      authAuditMetrics: {
        authAuditPersistenceFailures: 0,
        authAuditSuppressedRejections: 3,
      },
      queryEvidenceMetrics: {
        queryEvidencePersistenceFailures: 0,
      },
      legacyHashCount: { count: 0 },
      fetchedAt: "2026-12-10T00:00:00Z",
    });

    const { unmount } = wrap(<SystemDiagnosticsSection />, "editor");
    expect(mockFetchDiagnostics).not.toHaveBeenCalled();
    expect(screen.queryByText("System diagnostics")).not.toBeInTheDocument();
    unmount();

    wrap(<SystemDiagnosticsSection />, "admin");
    expect(await screen.findByText("v46 / v46")).toBeInTheDocument();
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("exports audit events as CSV and displays truncation feedback", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock-audit"),
      revokeObjectURL: vi.fn(),
    });
    mockExportAuditEvents.mockResolvedValueOnce({
      blob: new Blob(["id\n1\n"], { type: "text/csv" }),
      filename: "controlhub-audit-events-20261210.csv",
      exportedCount: 5000,
      totalMatched: 6200,
      truncated: true,
    });

    wrap(
      <AuditTable
        events={[]}
        environmentId={2}
        pageInfo={{
          page: 1,
          pageSize: 20,
          totalItems: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        }}
      />,
      "admin",
    );

    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() =>
      expect(mockExportAuditEvents).toHaveBeenCalledWith(
        expect.objectContaining({ format: "csv", environmentId: 2 }),
      ),
    );
    expect(
      await screen.findByText(/Exported 5000 of 6200 matching audit events/i),
    ).toBeInTheDocument();
  });

  it("restricts GovernanceWebhooksPage for editors and supports create/test/SSRF error for admins", async () => {
    const user = userEvent.setup();

    const { unmount } = wrap(<GovernanceWebhooksPage />, "editor");
    expect(screen.getByText("Administrator access required")).toBeInTheDocument();
    expect(mockListWebhooks).not.toHaveBeenCalled();
    unmount();

    mockListWebhooks.mockResolvedValue({
      items: [
        {
          id: 1,
          name: "Ops Bridge",
          url: "https://hooks.example.com/controlhub",
          hasSigningSecret: true,
          eventTypes: ["query_execution.killed"],
          isActive: true,
          createdByUserId: 1,
          createdAt: "2026-12-10T00:00:00Z",
          updatedAt: "2026-12-10T00:00:00Z",
          lastDeliveryAt: null,
          lastDeliveryStatus: null,
          lastDeliveryCode: null,
        },
      ],
      supportedEvents: ["query_execution.killed", "user.created"],
    });
    mockTestWebhook.mockResolvedValueOnce({
      delivered: true,
      httpStatus: 202,
      latencyMs: 14,
      deliveryId: "whd_test",
    });
    mockCreateWebhook.mockRejectedValueOnce(
      new ApiError(400, "blocked", undefined, "webhook_url_forbidden"),
    );
    mockDeleteWebhook.mockResolvedValueOnce(undefined);

    wrap(<GovernanceWebhooksPage />, "admin");
    expect(await screen.findByText("Ops Bridge")).toBeInTheDocument();

    // Test ping feedback
    await user.click(screen.getByRole("button", { name: "Test ping" }));
    expect(
      await screen.findByText(/Test ping delivered to "Ops Bridge" \(HTTP 202, 14ms\)/i),
    ).toBeInTheDocument();

    // Create dialog surfaces localized SSRF controlled error
    await user.click(screen.getByRole("button", { name: "Add webhook" }));
    await user.type(screen.getByLabelText("Name"), "Local Hook");
    await user.type(
      screen.getByLabelText("Destination URL"),
      "https://127.0.0.1/hook",
    );
    await user.type(
      screen.getByLabelText("Signing secret (HMAC-SHA256)"),
      "whsec_0123456789abcdef",
    );
    await user.click(screen.getByRole("button", { name: "Save webhook" }));
    expect(
      await screen.findByText(/blocked by SSRF policy/i),
    ).toBeInTheDocument();
  });
});
