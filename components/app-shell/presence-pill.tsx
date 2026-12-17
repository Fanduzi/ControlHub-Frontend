"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { OperatorAvatar } from "@/components/app-shell/operator-avatar";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  detectPresenceOsLabel,
  getOrCreatePresenceClientId,
  sendPresenceHeartbeat,
} from "@/services/presence";
import type { OperatorSessionIdentity } from "@/types/operator-session";

const HEARTBEAT_INTERVAL_MS = 45_000;
const VISIBILITY_THROTTLE_MS = 5_000;

const PresencePopoverPanelLazy = lazy(() =>
  import("@/components/app-shell/presence-popover-panel").then((mod) => ({
    default: mod.PresencePopoverPanel,
  })),
);

export interface PresencePillProps {
  operator: OperatorSessionIdentity | null;
  autoHeartbeat: boolean;
}

export function PresencePill({ operator, autoHeartbeat }: PresencePillProps) {
  const t = useTranslations("presence");
  const [open, setOpen] = useState(false);
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const lastBeatAtRef = useRef<number>(0);
  const heartbeatAbortRef = useRef<AbortController | null>(null);
  const countSeqRef = useRef<number>(0);

  const handlePanelOnlineCountChange = useCallback((count: number) => {
    if (typeof count === "number" && count >= 0) {
      countSeqRef.current += 1;
      setOnlineCount(count);
    }
  }, []);

  const sendBeat = useCallback((force = false) => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState !== "visible"
    ) {
      return;
    }
    const now = Date.now();
    if (!force && now - lastBeatAtRef.current < VISIBILITY_THROTTLE_MS) {
      return;
    }
    lastBeatAtRef.current = now;
    heartbeatAbortRef.current?.abort();
    const controller = new AbortController();
    heartbeatAbortRef.current = controller;
    const seq = ++countSeqRef.current;
    const clientId = getOrCreatePresenceClientId();
    const osLabel = detectPresenceOsLabel();
    void sendPresenceHeartbeat(
      { clientId, osLabel },
      { signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted || seq !== countSeqRef.current) return;
        if (typeof res.onlineCount === "number" && res.onlineCount >= 0) {
          setOnlineCount(res.onlineCount);
        }
      })
      .catch(() => {
        // Non-fatal: presence heartbeat retries on next interval or visibility change.
      })
      .finally(() => {
        if (heartbeatAbortRef.current === controller) {
          heartbeatAbortRef.current = null;
        }
      });
  }, []);

  useEffect(() => {
    if (!autoHeartbeat) return;
    sendBeat(true);

    const timer = window.setInterval(() => {
      sendBeat(true);
    }, HEARTBEAT_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        sendBeat(false);
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      countSeqRef.current += 1;
      heartbeatAbortRef.current?.abort();
      heartbeatAbortRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [autoHeartbeat, sendBeat]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="topbar-presence-pill"
            aria-label={t("pillAriaLabel", { count: onlineCount })}
            className="h-8 shrink-0 gap-1.5 rounded-full border-border bg-background px-2.5 text-xs font-medium"
          />
        }
      >
        <span
          aria-hidden="true"
          className="size-2 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.75)]"
        />
        {operator ? (
          <OperatorAvatar
            avatarKey={operator.avatarKey}
            displayName={operator.displayName}
            email={operator.email}
            size="xs"
            className="border-emerald-500/40"
          />
        ) : null}
        <span className="tabular-nums">
          {t("pillLabel", { count: onlineCount })}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={8}
        className="w-80 p-3"
      >
        {open ? (
          <Suspense
            fallback={
              <p className="py-4 text-center text-xs text-muted-foreground">
                {t("loading")}
              </p>
            }
          >
            <PresencePopoverPanelLazy onOnlineCountChange={handlePanelOnlineCountChange} />
          </Suspense>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
