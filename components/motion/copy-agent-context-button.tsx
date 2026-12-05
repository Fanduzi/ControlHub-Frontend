"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import {
  formatAgentContextPack,
  type AgentContextEnvelopeV1,
} from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

type BaseCopyAgentContextButtonProps = {
  compact?: boolean;
  disabled?: boolean;
  locale?: string;
  label?: string;
  className?: string;
  buttonClassName?: string;
  "data-testid"?: string;
};

export type CopyAgentContextButtonProps = BaseCopyAgentContextButtonProps &
  (
    | { envelope: AgentContextEnvelopeV1; buildEnvelope?: never }
    | { buildEnvelope: () => AgentContextEnvelopeV1; envelope?: never }
  );

function resolveBrowserOrigin(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const origin = window.location?.origin;
  if (!origin || origin === "null") return undefined;
  return origin;
}

export function CopyAgentContextButton({
  envelope,
  buildEnvelope,
  compact = false,
  disabled = false,
  locale,
  label,
  className,
  buttonClassName,
  "data-testid": dataTestId = "copy-agent-context-button",
}: CopyAgentContextButtonProps) {
  const t = useTranslations("common.agentContext");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  function clearCopyTimer() {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearCopyTimer();
    };
  }, []);

  const resolvedLocale =
    locale ??
    (typeof t.has === "function" && t.has("packLocale") ? t("packLocale") : undefined) ??
    (typeof document !== "undefined" && document.documentElement.lang
      ? document.documentElement.lang
      : undefined) ??
    "en";

  const idleLabel = label ?? t("copy");
  const copiedLabel = t("copied");
  const copyFailedLabel = t("copyFailed");

  async function handleCopy() {
    if (disabled) return;
    const raw = typeof buildEnvelope === "function" ? buildEnvelope() : envelope;
    if (!raw) return;
    const browserOrigin = resolveBrowserOrigin();
    const resolvedEnvelope: AgentContextEnvelopeV1 =
      raw.origin || !browserOrigin ? raw : { ...raw, origin: browserOrigin };
    const pack = formatAgentContextPack(resolvedEnvelope, resolvedLocale);

    const ok = await copyToClipboard(pack);
    if (!mountedRef.current) return;
    clearCopyTimer();
    setCopied(ok);
    setCopyError(!ok);
    if (ok) {
      copyTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  }

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => void handleCopy()}
        data-testid={dataTestId}
        className={cn(
          "gap-1.5",
          compact && "h-7 px-2 text-xs",
          buttonClassName,
        )}
      >
        <CopyMorphIcon copied={copied} />
        <StablePendingLabel
          pending={copied}
          idle={idleLabel}
          pendingLabel={copiedLabel}
          showSpinner={false}
        />
      </Button>
      {copyError ? (
        <span
          role="status"
          className="ch-arrival text-xs text-destructive"
        >
          {copyFailedLabel}
        </span>
      ) : null}
    </span>
  );
}
