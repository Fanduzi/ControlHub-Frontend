"use client";

import { Loader2, ShieldAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import type { ByoaPendingApproval } from "@/components/byoa/byoa-copilot-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { BridgeApprovalDecision } from "@/lib/agent-bridge-client";

interface ByoaApprovalCardProps {
  approval: ByoaPendingApproval;
  disabled?: boolean;
  onResolve: (
    approvalId: string,
    decision: BridgeApprovalDecision,
    optionId?: string,
  ) => void;
}

const OPTION_DECISIONS = {
  allow_once: "approve",
  allow_always: "approve",
  reject_once: "decline",
  reject_always: "decline",
} as const;

type ApprovalOptionKind = keyof typeof OPTION_DECISIONS;

function isApprovalOptionKind(kind: string | undefined): kind is ApprovalOptionKind {
  return typeof kind === "string" && Object.hasOwn(OPTION_DECISIONS, kind);
}

function sanitizeOptionHint(name: string): string {
  const cleaned = name
    .replace(/[\t\n\r\f\v\u0085]+/g, " ")
    .replace(/[\p{Cc}\p{Cf}\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u3164\uFFA0\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu, "")
    .normalize("NFC")
    .replace(/\s+/gu, " ")
    .trim();
  return [...cleaned].slice(0, 48).join("").trimEnd();
}

export function ByoaApprovalCard({ approval, disabled = false, onResolve }: ByoaApprovalCardProps) {
  const t = useTranslations("byoa");
  const kindKey =
    approval.kind === "command" ||
    approval.kind === "file_change" ||
    approval.kind === "permission"
      ? approval.kind
      : "permission";
  const options = approval.options;
  const submitting = Boolean(approval.submitting);
  const actionsDisabled = submitting || disabled;
  const kindTotals: Partial<Record<ApprovalOptionKind, number>> = {};
  const kindOccurrences: Partial<Record<ApprovalOptionKind, number>> = {};
  for (const { kind } of options ?? []) {
    if (isApprovalOptionKind(kind)) kindTotals[kind] = (kindTotals[kind] ?? 0) + 1;
  }

  return (
    <section
      role="alert"
      data-testid={`byoa-approval-card-${approval.approvalId}`}
      className="ch-arrival space-y-2.5 rounded-lg border-2 border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] p-3 text-foreground shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
          <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {t("approval.badge")}
        </span>
        <Badge
          variant="outline"
          className="border-[var(--status-warning-border)] bg-background/80 text-[11px] font-medium"
        >
          {t(`approval.kinds.${kindKey}`)}
        </Badge>
      </div>

      <p className="text-sm font-medium leading-snug text-foreground">{approval.title || t("status.approvalRequired")}</p>

      {approval.command ? (
        <div className="space-y-1">
          <p className="text-[11px] font-medium text-muted-foreground">
            {t("approval.commandLabel")}
          </p>
          <pre className="overflow-x-auto rounded-md border border-border bg-background/90 px-2.5 py-1.5 font-mono text-xs text-foreground">
            <code>{approval.command}</code>
          </pre>
        </div>
      ) : null}

      {approval.cwd ? (
        <p data-testid="byoa-approval-cwd" className="whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-muted-foreground">
          <span className="font-sans font-medium text-foreground">
            {t("approval.cwdLabel")}:{" "}
          </span>
          {approval.cwd}
        </p>
      ) : null}

      {approval.detail ? (
        <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
          {approval.detail}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {options !== undefined ? (
          options.map(({ optionId, kind, name }) => {
            const valid = isApprovalOptionKind(kind);
            const decision = valid ? OPTION_DECISIONS[kind] : null;
            let label = valid ? t(`approval.optionKinds.${kind}`) : t("approval.unsupportedOption");
            if (valid && (kindTotals[kind] ?? 0) > 1) {
              const occurrence = (kindOccurrences[kind] ?? 0) + 1;
              kindOccurrences[kind] = occurrence;
              const hint = sanitizeOptionHint(name);
              label += ` (${occurrence})`;
              if (hint) label += `: ${hint}`;
            }
            return (
              <Button
                key={optionId}
                type="button"
                size="sm"
                variant={decision === "approve" ? "default" : "outline"}
                className="h-auto min-h-8 max-w-full shrink whitespace-normal [overflow-wrap:anywhere] py-1.5 text-left"
                disabled={actionsDisabled || decision === null}
                data-testid={`byoa-approval-option-${approval.approvalId}-${optionId}`}
                onClick={() => {
                  if (decision) onResolve(approval.approvalId, decision, optionId);
                }}
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
              </Button>
            );
          })
        ) : (
          <>
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={actionsDisabled}
              data-testid={`byoa-approval-approve-${approval.approvalId}`}
              onClick={() => onResolve(approval.approvalId, "approve")}
            >
              {submitting ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              {t("approval.approve")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={actionsDisabled}
              data-testid={`byoa-approval-decline-${approval.approvalId}`}
              onClick={() => onResolve(approval.approvalId, "decline")}
            >
              {t("approval.decline")}
            </Button>
          </>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={actionsDisabled}
          data-testid={`byoa-approval-cancel-${approval.approvalId}`}
          onClick={() => onResolve(approval.approvalId, "cancel")}
        >
          {t("approval.cancelTurn")}
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground">
        {submitting ? t("approval.submitting") : t("approval.helper")}
      </p>
    </section>
  );
}
