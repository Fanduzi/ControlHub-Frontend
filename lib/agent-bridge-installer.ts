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

export type InstallerInputErrorCode =
  | "crypto_unavailable"
  | "invalid_origin"
  | "invalid_pair_code"
  | "invalid_install_path";

export class InstallerInputError extends Error {
  readonly code: InstallerInputErrorCode;
  constructor(code: InstallerInputErrorCode, message?: string) {
    super(message ?? code);
    this.name = "InstallerInputError";
    this.code = code;
  }
}

const CLIENT_PAIR_CODE_RE = /^CHB-[0-9A-F]{32}$/;
const CANONICAL_ORIGIN_RE = /^https?:\/\/[a-zA-Z0-9.:\[\]-]+$/;
const FIXED_SH_INSTALL_PATH = "/agent-bridge/install.sh" as const;
const FIXED_PS1_INSTALL_PATH = "/agent-bridge/install.ps1" as const;

export function validateCanonicalInstallerOrigin(rawOrigin: string): string {
  const trimmed = rawOrigin.trim();
  if (!trimmed || /[\u0000-\u001f\u007f\s'"`$\\;&|<>]/.test(trimmed)) {
    throw new InstallerInputError("invalid_origin");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InstallerInputError("invalid_origin");
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.origin === "null" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    !CANONICAL_ORIGIN_RE.test(parsed.origin)
  ) {
    throw new InstallerInputError("invalid_origin");
  }
  return parsed.origin;
}

/**
 * Generates a 128-bit random bootstrap pairing code purely in browser memory.
 * Fails closed when Web Crypto `getRandomValues` is unavailable.
 * This value is NEVER sent to the ControlHub backend.
 */
export function generateClientPairingCode(): string {
  if (
    typeof crypto === "undefined" ||
    typeof crypto.getRandomValues !== "function"
  ) {
    throw new InstallerInputError(
      "crypto_unavailable",
      "Web Crypto getRandomValues is required to generate a secure pairing code.",
    );
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `CHB-${hex}`;
}

function resolveValidatedInstallInputs(params: {
  os: InstallerOs;
  origin?: string;
  installInfo?: AgentBridgeInstallInfo;
  pairCode: string;
}): {
  origin: string;
  installUrl: string;
  pairCode: string;
} {
  if (!CLIENT_PAIR_CODE_RE.test(params.pairCode)) {
    throw new InstallerInputError("invalid_pair_code");
  }
  const rawOrigin =
    params.origin !== undefined
      ? params.origin
      : (resolveSafeBrowserOrigin() ?? "http://127.0.0.1:8080");
  const origin = validateCanonicalInstallerOrigin(rawOrigin);
  const info = params.installInfo ?? DEFAULT_AGENT_BRIDGE_INSTALL_INFO;
  const expectedPath =
    params.os === "windows" ? FIXED_PS1_INSTALL_PATH : FIXED_SH_INSTALL_PATH;
  const providedPath =
    params.os === "windows" ? info.installPs1Path : info.installScriptPath;
  if (providedPath !== expectedPath) {
    throw new InstallerInputError("invalid_install_path");
  }
  const encodedOrigin = encodeURIComponent(origin);
  return {
    origin,
    installUrl: `${origin}${expectedPath}?origin=${encodedOrigin}`,
    pairCode: params.pairCode,
  };
}

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;

/**
 * Builds a checked Unix one-line installer command that downloads to a
 * temporary file, verifies the download is non-empty, and removes the temp
 * file on exit before invoking `sh`. Prevents `curl | bash` from masking
 * download failures or executing truncated scripts.
 */
export function buildCheckedUnixInstallOneLiner(
  installUrl: string,
  pairCode?: string,
): string {
  const cleanedUrl = installUrl.replace(CONTROL_CHARS_RE, "");
  const quotedUrl = `'${cleanedUrl.replace(/'/g, "'\\''")}'`;
  const runCmd = pairCode
    ? `CONTROLHUB_PAIR_CODE='${pairCode}' sh "$tmp"`
    : `sh "$tmp"`;
  return `(tmp="$(mktemp)" && trap 'rm -f "$tmp"' EXIT && curl -fsSL ${quotedUrl} -o "$tmp" && [ -s "$tmp" ] && ${runCmd})`;
}

/**
 * Builds a checked PowerShell one-line installer command that verifies the
 * downloaded script is non-empty before invoking `iex`.
 */
export function buildCheckedWindowsInstallOneLiner(
  installUrl: string,
  pairCode?: string,
): string {
  const cleanedUrl = installUrl.replace(CONTROL_CHARS_RE, "");
  const quotedUrl = `'${cleanedUrl.replace(/'/g, "''")}'`;
  const prefix = pairCode ? `$env:CONTROLHUB_PAIR_CODE='${pairCode}'; ` : "";
  return `${prefix}$s = irm ${quotedUrl}; if ([string]::IsNullOrWhiteSpace($s)) { throw 'Download failed' }; iex $s`;
}

export function buildInstallOneLiner(params: {
  os: InstallerOs;
  origin?: string;
  installInfo?: AgentBridgeInstallInfo;
  pairCode: string;
}): string {
  const { installUrl, pairCode } = resolveValidatedInstallInputs(params);

  if (params.os === "windows") {
    return buildCheckedWindowsInstallOneLiner(installUrl, pairCode);
  }

  return buildCheckedUnixInstallOneLiner(installUrl, pairCode);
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
  const { installUrl, pairCode } = resolveValidatedInstallInputs(params);

  if (params.os === "windows") {
    return {
      filename: "install-controlhub-agent-bridge.ps1",
      mimeType: "text/plain;charset=utf-8",
      content: [
        "$ErrorActionPreference = 'Stop'",
        "Write-Host 'Installing ControlHub Agent Bridge...' -ForegroundColor Cyan",
        `$env:CONTROLHUB_PAIR_CODE='${pairCode}'`,
        `$script = Invoke-RestMethod -Uri '${installUrl}'`,
        "if ([string]::IsNullOrWhiteSpace($script)) { throw 'Failed to download ControlHub Agent Bridge installer.' }",
        "Invoke-Expression $script",
        "Write-Host 'Done! You can return to ControlHub in your browser.' -ForegroundColor Green",
        "",
      ].join("\r\n"),
    };
  }

  const unixInstallBlock = [
    'tmp="$(mktemp)"',
    'trap \'rm -f "$tmp"\' EXIT INT TERM',
    `curl -fsSL '${installUrl}' -o "$tmp"`,
    'if [ ! -s "$tmp" ]; then',
    '  echo "Failed to download ControlHub Agent Bridge installer." >&2',
    "  exit 1",
    "fi",
    `CONTROLHUB_PAIR_CODE='${pairCode}' sh "$tmp"`,
  ];

  if (params.os === "linux") {
    return {
      filename: "install-controlhub-agent-bridge.sh",
      mimeType: "text/x-shellscript;charset=utf-8",
      content: [
        "#!/bin/sh",
        "set -eu",
        'echo "Installing ControlHub Agent Bridge..."',
        ...unixInstallBlock,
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
      ...unixInstallBlock,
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
