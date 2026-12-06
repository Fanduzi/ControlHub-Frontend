"use client";

import { Bot } from "lucide-react";
import { useTranslations } from "next-intl";

import { useByoaCopilotActions, type QueryLocalBinding } from "@/components/byoa/byoa-copilot-provider";
import { Button } from "@/components/ui/button";
import type { BridgeAction } from "@/lib/agent-bridge-client";
import type { AgentContextEnvelopeV1 } from "@/lib/agent-context";
import { cn } from "@/lib/utils";

type BaseByoaTriggerButtonProps = {
  action: BridgeAction;
  compact?: boolean;
  disabled?: boolean;
  initialPrompt?: string;
  localQueryBinding?: QueryLocalBinding;
  onBeforeOpen?: () => void;
  onTriggered?: () => void;
  className?: string;
  "data-testid"?: string;
};

export type ByoaTriggerButtonProps = BaseByoaTriggerButtonProps &
  (
    | { envelope: AgentContextEnvelopeV1; buildEnvelope?: never }
    | { buildEnvelope: () => AgentContextEnvelopeV1; envelope?: never }
  );

export function ByoaTriggerButton({
  action,
  envelope,
  buildEnvelope,
  compact = false,
  disabled = false,
  initialPrompt,
  localQueryBinding,
  onBeforeOpen,
  onTriggered,
  className,
  "data-testid": dataTestId = "byoa-trigger-button",
}: ByoaTriggerButtonProps) {
  const t = useTranslations("byoa");
  const { openWithContext } = useByoaCopilotActions();

  function handleClick() {
    if (disabled) return;
    const resolved = typeof buildEnvelope === "function" ? buildEnvelope() : envelope;
    if (!resolved) return;
    // Close the owning modal synchronously so BYOA never opens under its focus trap.
    onBeforeOpen?.();
    openWithContext({
      action,
      envelope: resolved,
      localQueryBinding,
      initialPrompt,
    });
    onTriggered?.();
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={handleClick}
      data-testid={dataTestId}
      className={cn("gap-1.5", compact && "h-7 px-2 text-xs", className)}
    >
      <Bot className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span>{t("triggerLabel")}</span>
    </Button>
  );
}
