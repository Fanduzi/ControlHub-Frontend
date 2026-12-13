"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { admitChangeSQLExecution } from "@/services/sql-execution";
import type {
  ChangeSQLExecution,
  ChangeSQLExecutionPlan,
} from "@/types/sql-execution";
import { SqlExecModeBadge } from "./sql-exec-badges";

export type SqlExecAdmitModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  changeId: number;
  environmentTier: string | null | undefined;
  plan: ChangeSQLExecutionPlan | null;
  expectedApprovedPlanId?: number | null;
  isAdmin: boolean;
  onAdmitted: (execution: ChangeSQLExecution) => void;
};

type SubmitErrorState = {
  message: string;
  code?: string;
};

export function SqlExecAdmitModal({
  open,
  onOpenChange,
  changeId,
  environmentTier,
  plan,
  expectedApprovedPlanId,
  isAdmin,
  onAdmitted,
}: SqlExecAdmitModalProps) {
  const t = useTranslations("sqlExecution.admit");
  const tErrors = useTranslations("errors");

  const effectiveTier = plan?.targetEnvironmentTier || environmentTier || "";
  const stepUpRequired = !effectiveTier || effectiveTier === "production";

  const [totpCode, setTotpCode] = useState("");
  const [freezeOverride, setFreezeOverride] = useState(false);
  const [freezeOverrideReason, setFreezeOverrideReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<SubmitErrorState | null>(null);
  const openTokenRef = useRef(0);

  const planKey = plan ? `${changeId}:${plan.id}:${plan.planSha256}` : "";

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    setTotpCode("");
    setFreezeOverride(false);
    setFreezeOverrideReason("");
    setErrorState(null);
    return () => {
      openTokenRef.current += 1;
    };
  }, [open, planKey]);

  if (!plan || (expectedApprovedPlanId && plan.id !== expectedApprovedPlanId)) {
    return null;
  }

  function handleDialogOpenChange(
    nextOpen: boolean,
    eventDetails?: { cancel?: () => void },
  ) {
    if (!nextOpen && submitting) {
      eventDetails?.cancel?.();
      return;
    }
    if (!nextOpen) {
      setTotpCode("");
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !plan ||
      (expectedApprovedPlanId && plan.id !== expectedApprovedPlanId) ||
      submitting
    ) {
      return;
    }
    setErrorState(null);

    const trimmedTotp = totpCode.trim();
    if (stepUpRequired && trimmedTotp.length === 0) {
      setErrorState({ message: t("validation.totpRequired") });
      return;
    }
    if (trimmedTotp.length > 0 && !/^\d{6}$/.test(trimmedTotp)) {
      setErrorState({ message: t("validation.totpFormat") });
      return;
    }

    const trimmedFreezeReason = freezeOverrideReason.trim();
    if (
      freezeOverride &&
      (trimmedFreezeReason.length < 10 || trimmedFreezeReason.length > 500)
    ) {
      setErrorState({ message: t("validation.freezeReasonLength") });
      return;
    }

    const attemptToken = openTokenRef.current;
    setSubmitting(true);
    try {
      const created = await admitChangeSQLExecution(changeId, {
        expectedPlanSha256: plan.planSha256,
        ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
        ...(freezeOverride && isAdmin
          ? {
              freezeOverride: true,
              freezeOverrideReason: trimmedFreezeReason,
            }
          : {}),
      });
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      onAdmitted(created);
      onOpenChange(false);
    } catch (err) {
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      if (err instanceof ApiError) {
        setErrorState({
          message: controlledErrorCopy(tErrors, err),
          code: err.code,
        });
      } else {
        setErrorState({ message: tErrors("unexpected") });
      }
    } finally {
      if (openTokenRef.current === attemptToken) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        data-testid="sql-exec-admit-modal"
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-muted-foreground">
              {t("modeLabel")}:
            </span>
            <SqlExecModeBadge mode={plan.executionMode} />
            <span className="font-medium text-muted-foreground">
              {t("tierLabel")}:
            </span>
            <Badge
              variant={stepUpRequired ? "destructive" : "secondary"}
              className="text-[10px]"
            >
              {effectiveTier || "production"}
            </Badge>
          </div>
          <div>
            <span className="font-medium text-muted-foreground">
              {t("planPinLabel")}:{" "}
            </span>
            <code
              data-testid="sql-exec-admit-plan-sha"
              className="break-all font-mono text-[11px] text-foreground"
            >
              {plan.planSha256}
            </code>
          </div>
        </div>

        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <label
                htmlFor="sql-exec-admit-totp"
                className="text-sm font-medium text-foreground"
              >
                {t("totpLabel")}
              </label>
              <Badge
                variant={stepUpRequired ? "destructive" : "outline"}
                className="text-[10px]"
              >
                {stepUpRequired
                  ? t("totpRequiredBadge")
                  : t("totpOptionalBadge")}
              </Badge>
            </div>
            <Input
              id="sql-exec-admit-totp"
              data-testid="sql-exec-admit-totp-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totpCode}
              onChange={(e) =>
                setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder={t("totpPlaceholder")}
              className="font-mono tracking-widest"
              disabled={submitting}
            />
            <p className="text-[11px] text-muted-foreground">{t("totpHint")}</p>
          </div>

          {isAdmin ? (
            <div className="space-y-2 rounded-md border border-border/80 bg-muted/20 p-2.5">
              <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  data-testid="sql-exec-admit-freeze-toggle"
                  checked={freezeOverride}
                  onChange={(e) => setFreezeOverride(e.target.checked)}
                  disabled={submitting}
                />
                <span>{t("freezeOverrideLabel")}</span>
              </label>
              {freezeOverride ? (
                <Textarea
                  data-testid="sql-exec-admit-freeze-reason"
                  rows={2}
                  maxLength={500}
                  value={freezeOverrideReason}
                  onChange={(e) => setFreezeOverrideReason(e.target.value)}
                  placeholder={t("freezeOverridePlaceholder")}
                  disabled={submitting}
                />
              ) : null}
            </div>
          ) : null}

          {errorState ? (
            <div
              role="alert"
              data-testid="sql-exec-admit-error"
              data-error-code={errorState.code ?? ""}
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorState.message}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDialogOpenChange(false)}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              data-testid="sql-exec-admit-submit"
              disabled={submitting}
            >
              <StablePendingLabel
                pending={submitting}
                idle={t("submit")}
                pendingLabel={t("submitting")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
