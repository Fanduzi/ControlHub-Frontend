import { apiClient } from "@/services/api-client";
import type {
  GovernanceWebhook,
  GovernanceWebhookCreateInput,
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
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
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
  if (input.isActive !== undefined) {
    body.isActive = input.isActive;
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
