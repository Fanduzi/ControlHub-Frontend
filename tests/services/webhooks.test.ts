import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", () => ({
  apiClient: vi.fn(),
}));

import { apiClient } from "@/services/api-client";
import {
  createGovernanceWebhook,
  deleteGovernanceWebhook,
  listGovernanceWebhooks,
  listWebhookDeliveries,
  replayWebhookDelivery,
  rewrapGovernanceWebhooks,
  testGovernanceWebhook,
  updateGovernanceWebhook,
} from "@/services/webhooks";

const mockApiClient = vi.mocked(apiClient);

describe("webhooks service", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists governance webhooks via GET /admin/webhooks", async () => {
    await listGovernanceWebhooks();
    expect(mockApiClient).toHaveBeenCalledWith("/admin/webhooks");
  });

  it("sends payloadFormat on create and update", async () => {
    await createGovernanceWebhook({
      name: "  Slack Alerts ",
      url: " https://hooks.example.com/slack ",
      signingSecret: " whsec_0123456789abcdef ",
      eventTypes: ["credential.rotated"],
      payloadFormat: "slack",
      isActive: true,
    });

    await updateGovernanceWebhook(7, {
      payloadFormat: "feishu",
      isActive: false,
    });

    expect(mockApiClient.mock.calls).toEqual([
      [
        "/admin/webhooks",
        {
          method: "POST",
          body: JSON.stringify({
            name: "Slack Alerts",
            url: "https://hooks.example.com/slack",
            signingSecret: "whsec_0123456789abcdef",
            eventTypes: ["credential.rotated"],
            payloadFormat: "slack",
            isActive: true,
          }),
        },
      ],
      [
        "/admin/webhooks/7",
        {
          method: "PATCH",
          body: JSON.stringify({
            payloadFormat: "feishu",
            isActive: false,
          }),
        },
      ],
    ]);
  });

  it("deletes, tests, lists deliveries with limit, and replays a delivery with empty JSON body", async () => {
    await deleteGovernanceWebhook(7);
    await testGovernanceWebhook(7);
    await listWebhookDeliveries(7);
    await listWebhookDeliveries(7, 20);
    await replayWebhookDelivery(7, 99);

    expect(mockApiClient.mock.calls).toEqual([
      ["/admin/webhooks/7", { method: "DELETE" }],
      ["/admin/webhooks/7/test", { method: "POST" }],
      ["/admin/webhooks/7/deliveries?limit=50"],
      ["/admin/webhooks/7/deliveries?limit=20"],
      [
        "/admin/webhooks/7/deliveries/99/replay",
        {
          method: "POST",
          body: JSON.stringify({}),
        },
      ],
    ]);
  });

  it("rewraps governance webhook vault secrets via POST /admin/webhooks/rewrap with empty JSON body", async () => {
    const summary = {
      primaryKeyId: "vault-v3",
      totalCount: 4,
      rewrappedCount: 2,
      skippedCount: 2,
    };
    mockApiClient.mockResolvedValueOnce(summary);

    await expect(rewrapGovernanceWebhooks()).resolves.toEqual(summary);
    expect(mockApiClient).toHaveBeenCalledWith("/admin/webhooks/rewrap", {
      method: "POST",
      body: JSON.stringify({}),
    });
  });
});
