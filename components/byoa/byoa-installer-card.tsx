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
  const [installerError, setInstallerError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [downloadedFilename, setDownloadedFilename] = useState<string | null>(
    null,
  );

  // One-time bootstrap pairing code stays strictly in browser memory.
  const pairCodeRef = useRef<string | null>(null);
  const installInfoRef = useRef<AgentBridgeInstallInfo | null>(null);
  const watchGenRef = useRef(0);
  const watchAbortRef = useRef<AbortController | null>(null);
  const watchTimeoutRef = useRef<number | null>(null);
  const prepareGenRef = useRef(0);
  const prepareAbortRef = useRef<AbortController | null>(null);
  const ownPairingActiveRef = useRef(false);

  const stopWatching = useCallback(() => {
    watchGenRef.current += 1;
    if (watchTimeoutRef.current !== null) {
      window.clearTimeout(watchTimeoutRef.current);
      watchTimeoutRef.current = null;
    }
    watchAbortRef.current?.abort();
    watchAbortRef.current = null;
    setWatching(false);
  }, []);

  useEffect(() => {
    if (connectionStatus === "connected") {
      stopWatching();
    } else if (connectionStatus === "pairing" && !ownPairingActiveRef.current) {
      // Manual pair started elsewhere: cancel any auto-watch attempt cleanly.
      stopWatching();
    }
  }, [connectionStatus, stopWatching]);

  useEffect(() => () => {
    prepareGenRef.current += 1;
    prepareAbortRef.current?.abort();
    prepareAbortRef.current = null;
    stopWatching();
  }, [stopWatching]);

  const resolveInstallInfo = useCallback(async (signal?: AbortSignal): Promise<AgentBridgeInstallInfo> => {
    if (installInfoRef.current) return installInfoRef.current;
    try {
      const info = await getAgentBridgeInstallInfo({ signal });
      if (!signal?.aborted) {
        installInfoRef.current = info;
      }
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
      setInstallerError(null);
      setWatching(true);
      const gen = ++watchGenRef.current;
      const controller = new AbortController();
      watchAbortRef.current = controller;
      const startedAt = Date.now();
      const targetUrl = pairedBridgeUrl || DEFAULT_BRIDGE_URL;

      const isCurrent = () =>
        watchGenRef.current === gen && !controller.signal.aborted;

      const runLoop = async () => {
        while (isCurrent()) {
          if (Date.now() - startedAt >= AUTO_WATCH_TIMEOUT_MS) {
            if (isCurrent()) {
              stopWatching();
              setWatchTimedOut(true);
            }
            return;
          }
          try {
            const health = await checkBridgeHealth(targetUrl, {
              signal: controller.signal,
            });
            if (!isCurrent()) return;
            if (health?.ok && health.pairingAvailable !== false) {
              ownPairingActiveRef.current = true;
              try {
                const result = await pair(targetUrl, code);
                if (!isCurrent()) return;
                if (result.ok) {
                  pairCodeRef.current = null;
                  stopWatching();
                  onPaired?.();
                  return;
                }
              } finally {
                ownPairingActiveRef.current = false;
              }
            }
          } catch {
            if (!isCurrent()) return;
          }
          if (!isCurrent()) return;
          await new Promise<void>((resolve) => {
            const onAbort = () => {
              if (watchTimeoutRef.current !== null) {
                window.clearTimeout(watchTimeoutRef.current);
                watchTimeoutRef.current = null;
              }
              resolve();
            };
            controller.signal.addEventListener("abort", onAbort, { once: true });
            watchTimeoutRef.current = window.setTimeout(() => {
              watchTimeoutRef.current = null;
              controller.signal.removeEventListener("abort", onAbort);
              resolve();
            }, AUTO_WATCH_INTERVAL_MS);
          });
        }
      };

      void runLoop();
    },
    [onPaired, pair, pairedBridgeUrl, stopWatching],
  );

  async function handleOneClickDownload() {
    stopWatching();
    prepareAbortRef.current?.abort();
    const prepController = new AbortController();
    prepareAbortRef.current = prepController;
    const prepGen = ++prepareGenRef.current;
    setInstallerError(null);
    setPreparing(true);
    try {
      const info = await resolveInstallInfo(prepController.signal);
      if (prepareGenRef.current !== prepGen || prepController.signal.aborted) {
        return;
      }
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
    } catch {
      if (prepareGenRef.current === prepGen && !prepController.signal.aborted) {
        setInstallerError(t("errorGeneric"));
      }
    } finally {
      if (prepareGenRef.current === prepGen) {
        setPreparing(false);
        if (prepareAbortRef.current === prepController) {
          prepareAbortRef.current = null;
        }
      }
    }
  }

  async function handleCopyOneLiner() {
    stopWatching();
    prepareAbortRef.current?.abort();
    const prepController = new AbortController();
    prepareAbortRef.current = prepController;
    const prepGen = ++prepareGenRef.current;
    setInstallerError(null);
    setPreparing(true);
    try {
      const info = await resolveInstallInfo(prepController.signal);
      if (prepareGenRef.current !== prepGen || prepController.signal.aborted) {
        return;
      }
      const code = ensurePairCode();
      const command = buildInstallOneLiner({
        os,
        installInfo: info,
        pairCode: code,
      });
      const copiedOk = await copyToClipboard(command);
      if (prepareGenRef.current !== prepGen || prepController.signal.aborted) {
        return;
      }
      if (copiedOk) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
      startAutoWatch(code);
    } catch {
      if (prepareGenRef.current === prepGen && !prepController.signal.aborted) {
        setInstallerError(t("errorGeneric"));
      }
    } finally {
      if (prepareGenRef.current === prepGen) {
        setPreparing(false);
        if (prepareAbortRef.current === prepController) {
          prepareAbortRef.current = null;
        }
      }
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

      {installerError ? (
        <p
          role="alert"
          data-testid="byoa-installer-error"
          className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] px-2.5 py-1.5 text-[11px] text-destructive"
        >
          {installerError}
        </p>
      ) : null}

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
