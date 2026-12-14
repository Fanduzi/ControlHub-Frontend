import { apiClient } from "@/services/api-client";
import type {
  DisclosureExplainResponse,
  MCPCapabilitiesResponse,
} from "@/types/v110-mcp";

export function getMCPCapabilities(): Promise<MCPCapabilitiesResponse> {
  return apiClient<MCPCapabilitiesResponse>("/mcp/capabilities");
}

export function explainDisclosureColumns(params: {
  targetResourceId: number;
  databaseName: string;
  tableName: string;
  schemaName?: string;
}): Promise<DisclosureExplainResponse> {
  const qs = new URLSearchParams({
    targetResourceId: String(params.targetResourceId),
    databaseName: params.databaseName,
    tableName: params.tableName,
  });
  if (params.schemaName) qs.set("schemaName", params.schemaName);
  return apiClient<DisclosureExplainResponse>(
    `/query/disclosure-explain?${qs.toString()}`,
  );
}
