import { apiClient } from "@/services/api-client";
import type {
  DisclosureDiscoveryApplyRequest,
  DisclosureDiscoveryApplyResponse,
  DisclosureDiscoveryRequest,
  DisclosureDiscoveryResponse,
  SchemaDiffCreateChangeRequest,
  SchemaDiffCreateChangeResponse,
  SchemaDiffRequest,
  SchemaDiffResponse,
} from "@/types/v110-schema-diff";

export function computeSchemaDiff(
  payload: SchemaDiffRequest,
): Promise<SchemaDiffResponse> {
  return apiClient<SchemaDiffResponse>("/query/schema-diff", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createChangeFromSchemaDiff(
  payload: SchemaDiffCreateChangeRequest,
): Promise<SchemaDiffCreateChangeResponse> {
  return apiClient<SchemaDiffCreateChangeResponse>(
    "/query/schema-diff/create-change",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function discoverSensitiveDisclosureColumns(
  payload: DisclosureDiscoveryRequest,
): Promise<DisclosureDiscoveryResponse> {
  return apiClient<DisclosureDiscoveryResponse>(
    "/admin/query-disclosure-policies/discover",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function applyDisclosureDiscoveryTightening(
  payload: DisclosureDiscoveryApplyRequest,
): Promise<DisclosureDiscoveryApplyResponse> {
  return apiClient<DisclosureDiscoveryApplyResponse>(
    "/admin/query-disclosure-policies/apply-suggestions",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}
