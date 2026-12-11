import { apiClient } from "@/services/api-client";
import type { QueryCredentialSecretRewrapResult } from "@/types/query-credential";
import type {
  GovernanceWebhook,
  GovernanceWebhookCreateInput,
  GovernanceWebhookDelivery,
  GovernanceWebhookDeliveryListResponse,
  GovernanceWebhookListResponse,
  GovernanceWebhookTestResult,
  GovernanceWebhookUpdateInput,
} from "@/types/webhook";

export function listGovernanceWebhooks(): Promise<GovernanceWebhookListResponse> {
  return apiClient<GovernanceWebhookListResponse>("/admin/webhooks");
}

export function createGovernanceWebhook(
  input: GovernanceWebhookCreateInput,
): Promise<GovernanceWebhook> {
  return apiClient<GovernanceWebhook>("/admin/webhooks", {
    method: "POST",
    body: JSON.stringify({
      name: input.name.trim(),
      url: input.url.trim(),
      signingSecret: input.signingSecret.trim(),
      eventTypes: input.eventTypes,
      ...(input.payloadFormat !== undefined
        ? { payloadFormat: input.payloadFormat }
        : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.teamId !== undefined ? { teamId: input.teamId } : {}),
    }),
  });
}

export function updateGovernanceWebhook(
  id: number,
  input: GovernanceWebhookUpdateInput,
): Promise<GovernanceWebhook> {
  const body: GovernanceWebhookUpdateInput = {};
  if (input.name !== undefined) {
    body.name = input.name.trim();
  }
  if (input.url !== undefined) {
    body.url = input.url.trim();
  }
  if (input.signingSecret !== undefined) {
    body.signingSecret = input.signingSecret.trim();
  }
  if (input.eventTypes !== undefined) {
    body.eventTypes = input.eventTypes;
  }
  if (input.payloadFormat !== undefined) {
    body.payloadFormat = input.payloadFormat;
  }
  if (input.isActive !== undefined) {
    body.isActive = input.isActive;
  }
  if (input.teamId !== undefined) {
    body.teamId = input.teamId;
  }
  return apiClient<GovernanceWebhook>(`/admin/webhooks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteGovernanceWebhook(id: number): Promise<void> {
  return apiClient<void>(`/admin/webhooks/${id}`, {
    method: "DELETE",
  });
}

export function testGovernanceWebhook(
  id: number,
): Promise<GovernanceWebhookTestResult> {
  return apiClient<GovernanceWebhookTestResult>(`/admin/webhooks/${id}/test`, {
    method: "POST",
  });
}

export function listWebhookDeliveries(
  id: number,
  limit = 50,
): Promise<GovernanceWebhookDeliveryListResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiClient<GovernanceWebhookDeliveryListResponse>(
    `/admin/webhooks/${id}/deliveries?${params.toString()}`,
  );
}

export function replayWebhookDelivery(
  id: number,
  deliveryId: number,
): Promise<GovernanceWebhookDelivery> {
  return apiClient<GovernanceWebhookDelivery>(
    `/admin/webhooks/${id}/deliveries/${deliveryId}/replay`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export function rewrapGovernanceWebhooks(): Promise<QueryCredentialSecretRewrapResult> {
  return apiClient<QueryCredentialSecretRewrapResult>(
    "/admin/webhooks/rewrap",
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}
