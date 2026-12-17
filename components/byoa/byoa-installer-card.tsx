"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Loader2,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { useByoaCopilot } from "@/components/byoa/byoa-copilot-provider";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_BRIDGE_URL,
  checkBridgeHealth,
} from "@/lib/agent-bridge-client";
import {
  buildInstallOneLiner,
  buildInstallerDownloadPayload,
  detectInstallerOs,
  generateClientPairingCode,
  triggerInstallerDownload,
  type InstallerOs,
} from "@/lib/agent-bridge-installer";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import {
  DEFAULT_AGENT_BRIDGE_INSTALL_INFO,
  getAgentBridgeInstallInfo,
  type AgentBridgeInstallInfo,
} from "@/services/agent-bridge";

const AUTO_WATCH_INTERVAL_MS = 1500;
const AUTO_WATCH_TIMEOUT_MS = 180_000;

export interface ByoaInstallerCardProps {
  compact?: boolean;
  onPaired?: () => void;
}

export function ByoaInstallerCard({
  compact = false,
  onPaired,
}: ByoaInstallerCardProps) {
  const t = useTranslations("aiAssistant.installer");
  const { pairedBridgeUrl, connectionStatus, pair } = useByoaCopilot();
  const [os, setOs] = useState<InstallerOs>(() => detectInstallerOs());
  const [watching, setWatching] = useState(false);
  const [watchTimedOut, setWatchTimedOut] = useState(false);
  const [copied, setCopied] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [downloadedFilename, setDownloadedFilename] = useState<string | null>(
    null,
  );

  // One-time bootstrap pairing code stays strictly in browser memory.
  const pairCodeRef = useRef<string | null>(null);
  const installInfoRef = useRef<AgentBridgeInstallInfo | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const watchStartedAtRef = useRef<number>(0);
  const pairingInFlightRef = useRef(false);

  const stopWatching = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    pairingInFlightRef.current = false;
    setWatching(false);
  }, []);

  useEffect(() => {
    if (connectionStatus === "connected") {
      stopWatching();
    }
  }, [connectionStatus, stopWatching]);

  useEffect(() => () => stopWatching(), [stopWatching]);

  const resolveInstallInfo = useCallback(async (): Promise<AgentBridgeInstallInfo> => {
    if (installInfoRef.current) return installInfoRef.current;
    try {
      const info = await getAgentBridgeInstallInfo();
      installInfoRef.current = info;
      return info;
    } catch {
      return DEFAULT_AGENT_BRIDGE_INSTALL_INFO;
    }
  }, []);

  const ensurePairCode = useCallback((): string => {
    if (!pairCodeRef.current) {
      pairCodeRef.current = generateClientPairingCode();
    }
    return pairCodeRef.current;
  }, []);

  const startAutoWatch = useCallback(
    (code: string) => {
      stopWatching();
      setWatchTimedOut(false);
      setWatching(true);
      watchStartedAtRef.current = Date.now();
      const targetUrl = pairedBridgeUrl || DEFAULT_BRIDGE_URL;

      const tick = async () => {
        if (pairingInFlightRef.current) return;
        if (Date.now() - watchStartedAtRef.current >= AUTO_WATCH_TIMEOUT_MS) {
          stopWatching();
          setWatchTimedOut(true);
          return;
        }
        try {
          const health = await checkBridgeHealth(targetUrl);
          if (!health?.ok) return;
          pairingInFlightRef.current = true;
          const result = await pair(targetUrl, code);
          pairingInFlightRef.current = false;
          if (result.ok) {
            pairCodeRef.current = null;
            stopWatching();
            onPaired?.();
          }
        } catch {
          pairingInFlightRef.current = false;
        }
      };

      void tick();
      pollTimerRef.current = window.setInterval(() => {
        void tick();
      }, AUTO_WATCH_INTERVAL_MS);
    },
    [onPaired, pair, pairedBridgeUrl, stopWatching],
  );

  async function handleOneClickDownload() {
    if (preparing) return;
    setPreparing(true);
    try {
      const info = await resolveInstallInfo();
      const freshCode = generateClientPairingCode();
      pairCodeRef.current = freshCode;
      const payload = buildInstallerDownloadPayload({
        os,
        installInfo: info,
        pairCode: freshCode,
      });
      triggerInstallerDownload(payload);
      setDownloadedFilename(payload.filename);
      startAutoWatch(freshCode);
    } finally {
      setPreparing(false);
    }
  }

  async function handleCopyOneLiner() {
    if (preparing) return;
    setPreparing(true);
    try {
      const info = await resolveInstallInfo();
      const code = ensurePairCode();
      const command = buildInstallOneLiner({
        os,
        installInfo: info,
        pairCode: code,
      });
      if (await copyToClipboard(command)) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
      startAutoWatch(code);
    } finally {
      setPreparing(false);
    }
  }

  const osOptions: Array<{ id: InstallerOs; label: string }> = [
    { id: "macos", label: "macOS" },
    { id: "linux", label: "Linux" },
    { id: "windows", label: "Windows" },
  ];

  return (
    <div
      data-testid="byoa-installer-card"
      className={cn(
        "space-y-3 rounded-xl border border-primary/25 bg-primary/5",
        compact ? "p-3" : "p-3.5",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
            <span>{t("title")}</span>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t("subtitle")}
          </p>
        </div>

        <div
          className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
          role="group"
          aria-label={t("osSelectorAria")}
        >
          {osOptions.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`byoa-installer-os-${item.id}`}
              aria-pressed={os === item.id}
              onClick={() => setOs(item.id)}
              className={cn(
                "rounded px-2 py-0.5 text-[10px] font-medium transition-colors",
                os === item.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Button
          type="button"
          size="sm"
          disabled={preparing}
          data-testid="byoa-installer-download-button"
          onClick={() => void handleOneClickDownload()}
          className="w-full gap-1.5 text-xs"
        >
          {preparing ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="size-3.5" aria-hidden="true" />
          )}
          {t("downloadPrimaryButton")}
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={preparing}
          data-testid="byoa-installer-copy-button"
          onClick={() => void handleCopyOneLiner()}
          className="w-full gap-1.5 text-xs"
        >
          {copied ? (
            <Check
              className="size-3.5 text-[var(--status-success)]"
              aria-hidden="true"
            />
          ) : (
            <Terminal className="size-3.5" aria-hidden="true" />
          )}
          {copied ? t("copiedCommand") : t("copyCommandButton")}
        </Button>
      </div>

      {downloadedFilename ? (
        <p
          data-testid="byoa-installer-download-hint"
          className="text-[11px] leading-relaxed text-muted-foreground"
        >
          {os === "macos"
            ? t("macosRunHint", { filename: downloadedFilename })
            : t("genericRunHint", { filename: downloadedFilename })}
        </p>
      ) : null}

      {watching ? (
        <div
          role="status"
          data-testid="byoa-installer-watching"
          className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-background/90 px-2.5 py-2 text-[11px] text-foreground"
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <Loader2
              className="size-3.5 shrink-0 animate-spin text-primary"
              aria-hidden="true"
            />
            <span className="truncate">{t("watchingStatus")}</span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("cancelWatch")}
            data-testid="byoa-installer-cancel-watch"
            onClick={stopWatching}
            className="size-5 shrink-0"
          >
            <X className="size-3" />
          </Button>
        </div>
      ) : null}

      {watchTimedOut ? (
        <p
          role="status"
          data-testid="byoa-installer-timeout"
          className="text-[11px] text-amber-700 dark:text-amber-300"
        >
          {t("watchTimeoutHint")}
        </p>
      ) : null}

      <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
        <Copy className="size-3 shrink-0 opacity-70" aria-hidden="true" />
        <span>{t("zeroCopyNote")}</span>
      </p>
    </div>
  );
}
