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

vi.mock("@/services/webhooks", async () => {
  const actual = await vi.importActual("@/services/webhooks");
  return {
    ...actual,
    listGovernanceWebhooks: vi.fn(),
    createGovernanceWebhook: vi.fn(),
    updateGovernanceWebhook: vi.fn(),
    deleteGovernanceWebhook: vi.fn(),
    testGovernanceWebhook: vi.fn(),
    listWebhookDeliveries: vi.fn(),
    replayWebhookDelivery: vi.fn(),
  };
});

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { GovernanceWebhooksPage } from "@/components/settings/webhooks-page";
import enMessages from "@/messages/en.json";
import zhMessages from "@/messages/zh-CN.json";
import {
  createGovernanceWebhook,
  listGovernanceWebhooks,
  listWebhookDeliveries,
  replayWebhookDelivery,
  updateGovernanceWebhook,
} from "@/services/webhooks";
import type { GovernanceWebhook, GovernanceWebhookDelivery } from "@/types/webhook";

const mockListWebhooks = vi.mocked(listGovernanceWebhooks);
const mockCreateWebhook = vi.mocked(createGovernanceWebhook);
const mockUpdateWebhook = vi.mocked(updateGovernanceWebhook);
const mockListDeliveries = vi.mocked(listWebhookDeliveries);
const mockReplayDelivery = vi.mocked(replayWebhookDelivery);

function renderWebhooks(locale: "en" | "zh-CN" = "en") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider
        locale={locale}
        messages={locale === "en" ? enMessages : zhMessages}
      >
        <OperatorSessionProvider
          initialIdentity={{
            email: "admin@example.com",
            displayName: "Admin",
            role: "admin",
          }}
        >
          <GovernanceWebhooksPage />
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

const SLACK_HOOK: GovernanceWebhook = {
  id: 3,
  name: "Slack SecOps",
  url: "https://hooks.example.com/slack/secops",
  hasSigningSecret: true,
  eventTypes: ["credential.rotated", "query_execution.killed"],
  payloadFormat: "slack",
  isActive: true,
  createdByUserId: 1,
  createdAt: "2026-12-10T00:00:00Z",
  updatedAt: "2026-12-10T00:00:00Z",
  lastDeliveryAt: "2026-12-10T01:00:00Z",
  lastDeliveryStatus: "failed",
  lastDeliveryCode: 502,
};

const ORIGINAL_DELIVERY: GovernanceWebhookDelivery = {
  id: 41,
  webhookId: 3,
  deliveryUuid: "whd_orig_41",
  eventType: "credential.rotated",
  payloadFormat: "slack",
  status: "failed",
  httpStatus: 502,
  attempts: 3,
  errorSummary: "http_502",
  payloadJson: '{"text":"ControlHub credential.rotated"}',
  replayedFromId: null,
  createdAt: "2026-12-10T01:00:00Z",
  completedAt: "2026-12-10T01:00:05Z",
};

const REPLAYED_DELIVERY: GovernanceWebhookDelivery = {
  id: 42,
  webhookId: 3,
  deliveryUuid: "whd_replay_42",
  eventType: "credential.rotated",
  payloadFormat: "slack",
  status: "succeeded",
  httpStatus: 200,
  attempts: 1,
  errorSummary: "",
  payloadJson: '{"text":"ControlHub credential.rotated"}',
  replayedFromId: 41,
  createdAt: "2026-12-10T01:05:00Z",
  completedAt: "2026-12-10T01:05:01Z",
};

describe("GovernanceWebhooksPage v0.8.0 features", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListWebhooks.mockResolvedValue({
      items: [SLACK_HOOK],
      supportedEvents: [
        "query_execution.killed",
        "user.created",
        "credential.rotated",
      ],
      supportedPayloadFormats: ["controlhub", "slack", "feishu", "dingtalk"],
    });
  });

  it("displays payload format badge, creates a Feishu webhook subscribed to credential.rotated, and updates format", async () => {
    const user = userEvent.setup();
    mockCreateWebhook.mockResolvedValueOnce({
      ...SLACK_HOOK,
      id: 9,
      name: "Feishu Ops",
      payloadFormat: "feishu",
      eventTypes: ["query_execution.killed", "credential.rotated"],
    });
    mockUpdateWebhook.mockResolvedValueOnce({
      ...SLACK_HOOK,
      payloadFormat: "dingtalk",
    });

    renderWebhooks("en");

    expect(await screen.findByText("Slack SecOps")).toBeInTheDocument();
    expect(screen.getByTestId("webhook-format-badge-3")).toHaveTextContent("Slack");

    // Create Feishu webhook with credential.rotated
    await user.click(screen.getByRole("button", { name: "Add webhook" }));
    const createDialog = await screen.findByRole("dialog");
    await user.type(within(createDialog).getByLabelText("Name"), "Feishu Ops");
    await user.type(
      within(createDialog).getByLabelText("Destination URL"),
      "https://hooks.example.com/feishu",
    );
    await user.type(
      within(createDialog).getByLabelText("Signing secret (HMAC-SHA256)"),
      "whsec_feishu_0123456789",
    );
    await user.selectOptions(
      within(createDialog).getByLabelText("Payload format"),
      "feishu",
    );
    const credRotatedLabel = within(createDialog).getByText("Credential rotated");
    await user.click(credRotatedLabel);
    await user.click(within(createDialog).getByRole("button", { name: "Save webhook" }));

    await waitFor(() => {
      expect(mockCreateWebhook).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Feishu Ops",
          payloadFormat: "feishu",
          eventTypes: expect.arrayContaining(["credential.rotated"]),
        }),
      );
    });

    // Edit existing webhook to DingTalk
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const editDialog = await screen.findByRole("dialog");
    expect(within(editDialog).getByLabelText("Payload format")).toHaveValue("slack");
    await user.selectOptions(
      within(editDialog).getByLabelText("Payload format"),
      "dingtalk",
    );
    await user.click(within(editDialog).getByRole("button", { name: "Save webhook" }));

    await waitFor(() => {
      expect(mockUpdateWebhook).toHaveBeenCalledWith(
        3,
        expect.objectContaining({ payloadFormat: "dingtalk" }),
      );
    });
  });

  it("expands delivery history, displays sanitized payload JSON, and replays a delivery with replayedFromId", async () => {
    const user = userEvent.setup();
    mockListDeliveries
      .mockResolvedValueOnce({ items: [ORIGINAL_DELIVERY] })
      .mockResolvedValueOnce({ items: [REPLAYED_DELIVERY, ORIGINAL_DELIVERY] });
    mockReplayDelivery.mockResolvedValueOnce(REPLAYED_DELIVERY);

    renderWebhooks("en");

    expect(await screen.findByText("Slack SecOps")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Deliveries" }));

    const panel = await screen.findByTestId("webhook-deliveries-panel-3");
    const origRow = await within(panel).findByTestId("webhook-delivery-row-41");
    expect(within(origRow).getByText("Credential rotated")).toBeInTheDocument();
    expect(within(origRow).getByText("HTTP 502")).toBeInTheDocument();
    expect(within(origRow).getByText("3 attempts")).toBeInTheDocument();
    expect(within(origRow).getByText("http_502")).toBeInTheDocument();

    // Expand sanitized JSON payload preview
    await user.click(within(origRow).getByText("Payload JSON"));
    expect(within(origRow).getByText(/"ControlHub credential\.rotated"/)).toBeInTheDocument();

    // Replay delivery
    await user.click(within(origRow).getByRole("button", { name: "Replay" }));

    await waitFor(() => {
      expect(mockReplayDelivery).toHaveBeenCalledWith(3, 41);
    });
    expect(
      await screen.findByText('Replayed delivery #41 for "Slack SecOps" (HTTP 200).'),
    ).toBeInTheDocument();
    expect(
      await within(panel).findByTestId("delivery-replayed-from-41"),
    ).toHaveTextContent("Replayed from #41");
  });

  it("localizes credential.rotated and channel payload formats in zh-CN", async () => {
    const user = userEvent.setup();
    renderWebhooks("zh-CN");

    expect(await screen.findByText("Slack SecOps")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "新增 Webhook" }));
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByText("凭据密钥轮换")).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: "飞书（Feishu）" })).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: "钉钉（DingTalk）" })).toBeInTheDocument();
  });
});
