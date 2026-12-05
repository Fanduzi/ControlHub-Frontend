"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import {
  containsSecretLikePattern,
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
  const raw = window.location?.origin;
  if (!raw || raw === "null" || containsSecretLikePattern(raw)) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    if (parsed.origin === "null") return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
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
  const copyOpRef = useRef(0);
  const mountedRef = useRef(true);

  function clearCopyTimer() {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    const opRef = copyOpRef;
    return () => {
      mountedRef.current = false;
      opRef.current += 1;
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

    const opId = ++copyOpRef.current;
    const ok = await copyToClipboard(pack);
    if (!mountedRef.current || copyOpRef.current !== opId) return;
    clearCopyTimer();
    setCopied(ok);
    setCopyError(!ok);
    if (ok) {
      copyTimerRef.current = setTimeout(() => {
        if (!mountedRef.current || copyOpRef.current !== opId) return;
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  }

  return (
    <span className={cn("inline-flex flex-col items-start", className)}>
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
      <span
        role="status"
        aria-live="polite"
        className={
          copyError
            ? "ch-arrival mt-1 text-xs leading-tight text-destructive"
            : "sr-only"
        }
      >
        {copyError ? copyFailedLabel : copied ? copiedLabel : ""}
      </span>
    </span>
  );
}
