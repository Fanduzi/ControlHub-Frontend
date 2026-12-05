"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";

import { IconMorph } from "@/components/motion/icon-morph";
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
  /** Deterministic key identifying the current context; changing it resets feedback and drops in-flight copy promises. */
  contextKey?: string;
  className?: string;
  buttonClassName?: string;
  "data-testid"?: string;
};

export type CopyAgentContextButtonProps = BaseCopyAgentContextButtonProps &
  (
    | { envelope: AgentContextEnvelopeV1; buildEnvelope?: never }
    | { buildEnvelope: () => AgentContextEnvelopeV1; envelope?: never }
  );

type CopyFeedbackState = "idle" | "copied" | "error";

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
  contextKey,
  className,
  buttonClassName,
  "data-testid": dataTestId = "copy-agent-context-button",
}: CopyAgentContextButtonProps) {
  const t = useTranslations("common.agentContext");
  const effectiveContextKey = contextKey ?? (envelope ? JSON.stringify(envelope) : undefined);
  const [trackedKey, setTrackedKey] = useState(effectiveContextKey);
  const [contextRevision, setContextRevision] = useState(0);
  const [feedback, setFeedback] = useState<{
    kind: "copied" | "error";
    revision: number;
  } | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyOpRef = useRef(0);
  const mountedRef = useRef(true);

  if (trackedKey !== effectiveContextKey) {
    setTrackedKey(effectiveContextKey);
    setContextRevision((revision) => revision + 1);
    if (feedback !== null) {
      setFeedback(null);
    }
  }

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

  // Invalidate pending clipboard promises and timers whenever the context revision advances.
  useEffect(() => {
    copyOpRef.current += 1;
    clearCopyTimer();
  }, [contextRevision]);

  const feedbackState: CopyFeedbackState =
    feedback && feedback.revision === contextRevision ? feedback.kind : "idle";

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

    const clickRevision = contextRevision;
    const opId = ++copyOpRef.current;
    const ok = await copyToClipboard(pack);
    if (!mountedRef.current || copyOpRef.current !== opId) return;
    clearCopyTimer();
    setFeedback({ kind: ok ? "copied" : "error", revision: clickRevision });
    if (ok) {
      copyTimerRef.current = setTimeout(() => {
        if (!mountedRef.current || copyOpRef.current !== opId) return;
        setFeedback((current) => (current?.revision === clickRevision ? null : current));
        copyTimerRef.current = null;
      }, 2000);
    }
  }

  const isActive = feedbackState !== "idle";
  const isError = feedbackState === "error";

  return (
    <span className={cn("inline-flex items-center", className)}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => void handleCopy()}
        data-testid={dataTestId}
        data-copy-state={feedbackState}
        className={cn(
          "gap-1.5",
          compact && "h-7 px-2 text-xs",
          isError && "border-destructive/50 text-destructive hover:text-destructive",
          buttonClassName,
        )}
      >
        <IconMorph
          active={isActive}
          className="size-3.5"
          idleIcon={<Copy className="size-3.5" />}
          activeIcon={
            isError ? (
              <AlertCircle className="size-3.5 text-destructive" />
            ) : (
              <Check className="size-3.5 text-[var(--status-success)]" />
            )
          }
        />
        <span
          data-slot="stable-copy-label"
          data-state={feedbackState}
          className="inline-grid place-items-center [&>*]:col-start-1 [&>*]:row-start-1"
        >
          <span
            aria-hidden={feedbackState !== "idle" || undefined}
            className={cn(
              "inline-flex items-center justify-center transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
              feedbackState === "idle" ? "visible opacity-100" : "invisible opacity-0",
            )}
          >
            {idleLabel}
          </span>
          <span
            aria-hidden={feedbackState !== "copied" || undefined}
            className={cn(
              "inline-flex items-center justify-center transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
              feedbackState === "copied" ? "visible opacity-100" : "invisible opacity-0",
            )}
          >
            {copiedLabel}
          </span>
          <span
            aria-hidden={feedbackState !== "error" || undefined}
            className={cn(
              "inline-flex items-center justify-center transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
              feedbackState === "error" ? "visible opacity-100" : "invisible opacity-0",
            )}
          >
            {copyFailedLabel}
          </span>
        </span>
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {isError ? copyFailedLabel : feedbackState === "copied" ? copiedLabel : ""}
      </span>
    </span>
  );
}
