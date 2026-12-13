"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { reconcileChangeSQLExecution } from "@/services/sql-execution";
import type {
  ChangeSQLExecution,
  SQLExecReconcileOutcome,
} from "@/types/sql-execution";

export type SqlExecReconcileModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  changeId: number;
  execution: ChangeSQLExecution;
  stepUpRequired: boolean;
  onReconciled: (
    updated: ChangeSQLExecution,
    outcome: SQLExecReconcileOutcome,
  ) => void;
};

type SubmitErrorState = {
  message: string;
  code?: string;
};

const OUTCOMES: readonly SQLExecReconcileOutcome[] = [
  "succeeded",
  "failed",
  "rolled_back",
];

export function SqlExecReconcileModal({
  open,
  onOpenChange,
  changeId,
  execution,
  stepUpRequired,
  onReconciled,
}: SqlExecReconcileModalProps) {
  const t = useTranslations("sqlExecution.reconcile");
  const tConsole = useTranslations("sqlExecution.console");
  const tErrors = useTranslations("errors");

  const [finalOutcome, setFinalOutcome] =
    useState<SQLExecReconcileOutcome>("failed");
  const [note, setNote] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<SubmitErrorState | null>(null);
  const openTokenRef = useRef(0);

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    setFinalOutcome("failed");
    setNote("");
    setTotpCode("");
    setErrorState(null);
    return () => {
      openTokenRef.current += 1;
    };
  }, [open, changeId, execution.id]);

  const trimmedNote = note.trim();
  const orphan = execution.recoveryCoords?.orphanGuidance;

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

    if (trimmedNote.length < 10 || trimmedNote.length > 500) {
      setErrorState({ message: t("validation.noteLength") });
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
      const updated = await reconcileChangeSQLExecution(changeId, {
        finalOutcome,
        note: trimmedNote,
        ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
      });
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      onReconciled(updated, finalOutcome);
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
        data-testid="sql-exec-reconcile-modal"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="size-4 text-destructive" aria-hidden />
            {t("title")}
          </DialogTitle>
          <DialogDescription>
            {t("description", { key: execution.executionKey })}
          </DialogDescription>
        </DialogHeader>

        {orphan ? (
          <div
            data-testid="sql-exec-reconcile-orphan-guidance"
            className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200"
          >
            <p className="font-semibold">{tConsole("orphanTitle")}</p>
            <dl className="grid gap-1 font-mono text-[11px]">
              <div>
                <dt className="inline text-muted-foreground">
                  {tConsole("orphanGhostTable")}:{" "}
                </dt>
                <dd className="inline">{orphan.ghostTable}</dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">
                  {tConsole("orphanChangelogTable")}:{" "}
                </dt>
                <dd className="inline">{orphan.changelogTable}</dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">
                  {tConsole("orphanOldTable")}:{" "}
                </dt>
                <dd className="inline">{orphan.oldTable}</dd>
              </div>
            </dl>
            <p className="text-xs leading-relaxed">{orphan.inspectionHint}</p>
          </div>
        ) : null}

        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-1.5">
            <label
              htmlFor="sql-exec-reconcile-outcome"
              className="text-sm font-medium text-foreground"
            >
              {t("outcomeLabel")}
            </label>
            <select
              id="sql-exec-reconcile-outcome"
              data-testid="sql-exec-reconcile-outcome-select"
              value={finalOutcome}
              onChange={(e) =>
                setFinalOutcome(e.target.value as SQLExecReconcileOutcome)
              }
              disabled={submitting}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              {OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {t(`outcomes.${outcome}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="sql-exec-reconcile-note"
                className="text-sm font-medium text-foreground"
              >
                {t("noteLabel")}
              </label>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {t("noteCount", { count: trimmedNote.length })}
              </span>
            </div>
            <Textarea
              id="sql-exec-reconcile-note"
              data-testid="sql-exec-reconcile-note-input"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("notePlaceholder")}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="sql-exec-reconcile-totp"
              className="text-sm font-medium text-foreground"
            >
              {t("totpLabel")}
            </label>
            <Input
              id="sql-exec-reconcile-totp"
              data-testid="sql-exec-reconcile-totp-input"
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
              data-testid="sql-exec-reconcile-error"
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
              variant="destructive"
              data-testid="sql-exec-reconcile-submit"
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
