"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { approveChangeSQLExecutionCutover } from "@/services/sql-execution";
import type { ChangeSQLExecution } from "@/types/sql-execution";

export type SqlExecCutoverModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  changeId: number;
  execution: ChangeSQLExecution;
  stepUpRequired: boolean;
  onAuthorized: (updated: ChangeSQLExecution) => void;
};

type SubmitErrorState = {
  message: string;
  code?: string;
};

export function SqlExecCutoverModal({
  open,
  onOpenChange,
  changeId,
  execution,
  stepUpRequired,
  onAuthorized,
}: SqlExecCutoverModalProps) {
  const t = useTranslations("sqlExecution.cutover");
  const tErrors = useTranslations("errors");

  const [confirmed, setConfirmed] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<SubmitErrorState | null>(null);
  const openTokenRef = useRef(0);

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    setConfirmed(false);
    setTotpCode("");
    setErrorState(null);
    return () => {
      openTokenRef.current += 1;
    };
  }, [open, changeId, execution.id]);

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
    if (submitting) return;
    setErrorState(null);

    if (!confirmed) {
      setErrorState({ message: t("validation.confirmRequired") });
      return;
    }
    const trimmedTotp = totpCode.trim();
    if (stepUpRequired && trimmedTotp.length === 0) {
      setErrorState({ message: t("validation.totpRequired") });
      return;
    }
    if (trimmedTotp.length > 0 && !/^\d{6}$/.test(trimmedTotp)) {
      setErrorState({ message: t("validation.totpFormat") });
      return;
    }

    const attemptToken = openTokenRef.current;
    setSubmitting(true);
    try {
      const updated = await approveChangeSQLExecutionCutover(changeId, {
        ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
      });
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      onAuthorized(updated);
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
        data-testid="sql-exec-cutover-modal"
        className="sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowLeftRight className="size-4 text-orange-600" aria-hidden />
            {t("title")}
          </DialogTitle>
          <DialogDescription>
            {t("description", { key: execution.executionKey })}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <label className="flex items-start gap-2 rounded-md border border-orange-500/40 bg-orange-500/10 p-3 text-xs font-medium text-orange-900 dark:text-orange-200">
            <input
              type="checkbox"
              data-testid="sql-exec-cutover-confirm-checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              disabled={submitting}
              className="mt-0.5"
            />
            <span>{t("confirmCheckbox")}</span>
          </label>

          <div className="space-y-1.5">
            <label
              htmlFor="sql-exec-cutover-totp"
              className="text-sm font-medium text-foreground"
            >
              {t("totpLabel")}
            </label>
            <Input
              id="sql-exec-cutover-totp"
              data-testid="sql-exec-cutover-totp-input"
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
          </div>

          {errorState ? (
            <div
              role="alert"
              data-testid="sql-exec-cutover-error"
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
              data-testid="sql-exec-cutover-submit"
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
