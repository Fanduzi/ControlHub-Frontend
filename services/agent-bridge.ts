import { apiClient } from "@/services/api-client";

export interface AgentBridgeInstallInfo {
  version: string;
  defaultListenAddr: string;
  githubReleaseBaseUrl: string;
  hostedPlatforms: string[];
  installScriptPath: string;
  installPs1Path: string;
}

export const DEFAULT_AGENT_BRIDGE_INSTALL_INFO: AgentBridgeInstallInfo = {
  version: "v1.15.0",
  defaultListenAddr: "127.0.0.1:4318",
  githubReleaseBaseUrl:
    "https://github.com/Fanduzi/ControlHub/releases/download",
  hostedPlatforms: [],
  installScriptPath: "/agent-bridge/install.sh",
  installPs1Path: "/agent-bridge/install.ps1",
};

export function getAgentBridgeInstallInfo(options?: {
  signal?: AbortSignal;
}): Promise<AgentBridgeInstallInfo> {
  return apiClient<AgentBridgeInstallInfo>("/agent-bridge/install-info", {
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}
