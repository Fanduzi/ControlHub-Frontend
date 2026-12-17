import { resolveSafeBrowserOrigin } from "@/lib/agent-bridge-client";
import {
  DEFAULT_AGENT_BRIDGE_INSTALL_INFO,
  type AgentBridgeInstallInfo,
} from "@/services/agent-bridge";

export type InstallerOs = "macos" | "linux" | "windows";

export function detectInstallerOs(): InstallerOs {
  if (typeof navigator === "undefined") return "macos";
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const raw =
    `${nav.userAgentData?.platform ?? ""} ${nav.platform ?? ""} ${nav.userAgent ?? ""}`.toLowerCase();
  if (/win/.test(raw)) return "windows";
  if (/linux|x11|cros/.test(raw) && !/android/.test(raw)) return "linux";
  return "macos";
}

/**
 * Generates a 128-bit random bootstrap pairing code purely in browser memory.
 * This value is NEVER sent to the ControlHub backend.
 */
export function generateClientPairingCode(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `CHB-${hex}`;
}

export function buildInstallOneLiner(params: {
  os: InstallerOs;
  origin?: string;
  installInfo?: AgentBridgeInstallInfo;
  pairCode: string;
}): string {
  const info = params.installInfo ?? DEFAULT_AGENT_BRIDGE_INSTALL_INFO;
  const origin = (
    params.origin ??
    resolveSafeBrowserOrigin() ??
    "http://127.0.0.1:8080"
  ).replace(/\/+$/, "");
  const encodedOrigin = encodeURIComponent(origin);

  if (params.os === "windows") {
    const ps1Path = info.installPs1Path || "/agent-bridge/install.ps1";
    return `$env:CONTROLHUB_PAIR_CODE="${params.pairCode}"; irm "${origin}${ps1Path}?origin=${encodedOrigin}" | iex`;
  }

  const shPath = info.installScriptPath || "/agent-bridge/install.sh";
  return `curl -fsSL "${origin}${shPath}?origin=${encodedOrigin}" | CONTROLHUB_PAIR_CODE="${params.pairCode}" sh`;
}

export interface InstallerDownloadPayload {
  filename: string;
  mimeType: string;
  content: string;
}

export function buildInstallerDownloadPayload(params: {
  os: InstallerOs;
  origin?: string;
  installInfo?: AgentBridgeInstallInfo;
  pairCode: string;
}): InstallerDownloadPayload {
  const oneLiner = buildInstallOneLiner(params);

  if (params.os === "windows") {
    return {
      filename: "install-controlhub-agent-bridge.ps1",
      mimeType: "text/plain;charset=utf-8",
      content: [
        "$ErrorActionPreference = 'Stop'",
        "Write-Host 'Installing ControlHub Agent Bridge...' -ForegroundColor Cyan",
        oneLiner,
        "Write-Host 'Done! You can return to ControlHub in your browser.' -ForegroundColor Green",
        "",
      ].join("\r\n"),
    };
  }

  if (params.os === "linux") {
    return {
      filename: "install-controlhub-agent-bridge.sh",
      mimeType: "text/x-shellscript;charset=utf-8",
      content: [
        "#!/bin/sh",
        "set -eu",
        'echo "Installing ControlHub Agent Bridge..."',
        oneLiner,
        'echo "Done! Return to your browser — ControlHub will pair automatically."',
        "",
      ].join("\n"),
    };
  }

  return {
    filename: "Install-ControlHub-Agent-Bridge.command",
    mimeType: "text/x-shellscript;charset=utf-8",
    content: [
      "#!/bin/sh",
      "set -eu",
      'echo "Installing ControlHub Agent Bridge for macOS..."',
      oneLiner,
      'echo ""',
      'echo "Agent Bridge is ready! Return to your browser — ControlHub will pair automatically."',
      "",
    ].join("\n"),
  };
}

export function triggerInstallerDownload(
  payload: InstallerDownloadPayload,
): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([payload.content], { type: payload.mimeType });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = payload.filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}
