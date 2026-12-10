"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Download } from "lucide-react";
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
import { copyToClipboard } from "@/lib/clipboard";
import {
  disableOwnMfaTotp,
  regenerateOwnMfaRecoveryCodes,
} from "@/services/users";
import type {
  UserMfaRecoveryCodesResponse,
  UserMfaTotpStatus,
} from "@/types/user-admin";

const SIX_DIGIT_CODE_RE = /^\d{6}$/;
export const RECOVERY_CODES_DOWNLOAD_FILENAME = "controlhub-recovery-codes.txt";

export function buildRecoveryCodesTxtContent(codes: readonly string[]): string {
  return [
    "ControlHub TOTP Recovery Codes",
    "Shown once only. Each code can be used once to sign in if you lose access to your authenticator app.",
    "",
    ...codes,
    "",
  ].join("\n");
}

function downloadRecoveryCodesFile(codes: readonly string[]): void {
  const content = buildRecoveryCodesTxtContent(codes);
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  try {
    anchor.href = url;
    anchor.download = RECOVERY_CODES_DOWNLOAD_FILENAME;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}

export type MfaRecoveryCodesRevealDialogProps = {
  open: boolean;
  codes: readonly string[];
  regenerated?: boolean;
  onClose: () => void;
};

/**
 * One-time reveal dialog for freshly issued TOTP recovery codes.
 * Plaintext codes live only in transient memory and are cleared once
 * the operator explicitly acknowledges saving them and closes the dialog.
 */
export function MfaRecoveryCodesRevealDialog({
  open,
  codes,
  regenerated = false,
  onClose,
}: MfaRecoveryCodesRevealDialogProps) {
  const t = useTranslations("pages.settings.accountSecurity");
  const [copied, setCopied] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  async function handleCopyAll() {
    if (codes.length === 0) return;
    const ok = await copyToClipboard(codes.join("\n"));
    if (!ok) return;
    setCopied(true);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  }

  function handleDownloadTxt() {
    if (codes.length === 0) return;
    downloadRecoveryCodesFile(codes);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && acknowledged) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        showCloseButton={false}
        data-testid="mfa-recovery-codes-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t("mfa.recoveryDialogTitle")}</DialogTitle>
          <DialogDescription>
            {regenerated
              ? t("mfa.recoveryDialogRegeneratedDescription")
              : t("mfa.recoveryDialogDescription")}
          </DialogDescription>
        </DialogHeader>

        <div
          role="note"
          data-testid="mfa-recovery-codes-warning"
          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t("mfa.recoveryDialogWarning")}</p>
        </div>

        <ul
          data-testid="mfa-recovery-codes-list"
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          {codes.map((code, index) => (
            <li
              key={`${index}-${code}`}
              data-testid={`mfa-recovery-code-${index}`}
              className="rounded-md border border-border bg-muted/30 px-3 py-2 text-center font-mono text-sm tracking-wider text-foreground select-all"
            >
              {code}
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="mfa-recovery-codes-copy"
            onClick={() => void handleCopyAll()}
          >
            {copied ? (
              <Check className="mr-1.5 size-3.5" aria-hidden />
            ) : (
              <Copy className="mr-1.5 size-3.5" aria-hidden />
            )}
            {copied ? t("mfa.copied") : t("mfa.recoveryCopyAll")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="mfa-recovery-codes-download"
            onClick={handleDownloadTxt}
          >
            <Download className="mr-1.5 size-3.5" aria-hidden />
            {t("mfa.recoveryDownloadTxt")}
          </Button>
        </div>

        <label
          htmlFor="mfa-recovery-codes-ack"
          className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border bg-muted/20 px-3 py-2.5 text-sm text-foreground select-none"
        >
          <input
            id="mfa-recovery-codes-ack"
            type="checkbox"
            data-testid="mfa-recovery-codes-ack"
            className="size-4 shrink-0 accent-primary"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>{t("mfa.recoveryAcknowledge")}</span>
        </label>

        <DialogFooter>
          <Button
            type="button"
            size="sm"
            data-testid="mfa-recovery-codes-done"
            disabled={!acknowledged}
            onClick={onClose}
          >
            {t("mfa.recoveryDone")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type MfaReauthTotpDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  submittingLabel: string;
  submitVariant?: "default" | "destructive";
  dialogTestId: string;
  passwordId: string;
  passwordTestId?: string;
  codeId: string;
  codeTestId: string;
  confirmTestId: string;
  formatApiError: (err: unknown) => string;
  onSubmitCredentials: (credentials: {
    currentPassword: string;
    code: string;
  }) => Promise<void>;
};

function MfaReauthTotpDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  submittingLabel,
  submitVariant = "default",
  dialogTestId,
  passwordId,
  passwordTestId,
  codeId,
  codeTestId,
  confirmTestId,
  formatApiError,
  onSubmitCredentials,
}: MfaReauthTotpDialogProps) {
  const t = useTranslations("pages.settings.accountSecurity");
  const [currentPassword, setCurrentPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function resetForm() {
    setCurrentPassword("");
    setCode("");
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (currentPassword.trim().length === 0) {
      setError(t("mfa.validation.currentPasswordRequired"));
      return;
    }
    const normalizedCode = code.replace(/\D/g, "").trim();
    if (!SIX_DIGIT_CODE_RE.test(normalizedCode)) {
      setError(t("mfa.validation.codeInvalid"));
      return;
    }

    setSubmitting(true);
    try {
      await onSubmitCredentials({ currentPassword, code: normalizedCode });
      resetForm();
      onOpenChange(false);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!submitting) {
          onOpenChange(nextOpen);
          if (!nextOpen) {
            resetForm();
          }
        }
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-md"
        data-testid={dialogTestId}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
        >
          <div className="space-y-1.5">
            <label
              htmlFor={passwordId}
              className="text-sm font-medium text-foreground"
            >
              {t("fields.currentPassword")}
            </label>
            <Input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              data-testid={passwordTestId}
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={codeId}
              className="text-sm font-medium text-foreground"
            >
              {t("mfa.codeLabel")}
            </label>
            <Input
              id={codeId}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder={t("mfa.codePlaceholder")}
              data-testid={codeTestId}
              className="font-mono tracking-[0.25em]"
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              disabled={submitting}
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("actions.cancel")}
            </Button>
            <Button
              type="submit"
              variant={submitVariant}
              data-testid={confirmTestId}
              disabled={submitting}
            >
              <StablePendingLabel
                pending={submitting}
                idle={submitLabel}
                pendingLabel={submittingLabel}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type MfaRegenerateRecoveryCodesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRegenerated: (response: UserMfaRecoveryCodesResponse) => void;
  formatApiError: (err: unknown) => string;
};

/**
 * Re-authentication dialog requiring currentPassword + live 6-digit TOTP code
 * before regenerating 8 fresh one-time recovery codes.
 */
export function MfaRegenerateRecoveryCodesDialog({
  open,
  onOpenChange,
  onRegenerated,
  formatApiError,
}: MfaRegenerateRecoveryCodesDialogProps) {
  const t = useTranslations("pages.settings.accountSecurity");
  return (
    <MfaReauthTotpDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("mfa.regenerateDialogTitle")}
      description={t("mfa.regenerateDialogDescription")}
      submitLabel={t("mfa.regenerateSubmit")}
      submittingLabel={t("mfa.regenerating")}
      dialogTestId="mfa-regenerate-dialog"
      passwordId="mfa-regenerate-password"
      passwordTestId="mfa-regenerate-password-input"
      codeId="mfa-regenerate-code"
      codeTestId="mfa-regenerate-code-input"
      confirmTestId="mfa-regenerate-confirm"
      formatApiError={formatApiError}
      onSubmitCredentials={async (credentials) => {
        const response = await regenerateOwnMfaRecoveryCodes(credentials);
        onRegenerated(response);
      }}
    />
  );
}

export type MfaDisableDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDisabled: (status: UserMfaTotpStatus) => void;
  formatApiError: (err: unknown) => string;
};

/**
 * Re-authentication dialog requiring currentPassword + live 6-digit TOTP code
 * before turning off TOTP MFA for the active operator.
 */
export function MfaDisableDialog({
  open,
  onOpenChange,
  onDisabled,
  formatApiError,
}: MfaDisableDialogProps) {
  const t = useTranslations("pages.settings.accountSecurity");
  return (
    <MfaReauthTotpDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("mfa.disableDialogTitle")}
      description={t("mfa.disableDialogDescription")}
      submitLabel={t("mfa.disableSubmit")}
      submittingLabel={t("mfa.disabling")}
      submitVariant="destructive"
      dialogTestId="mfa-disable-dialog"
      passwordId="mfa-disable-password"
      codeId="mfa-disable-code"
      codeTestId="mfa-disable-code-input"
      confirmTestId="mfa-disable-confirm"
      formatApiError={formatApiError}
      onSubmitCredentials={async (credentials) => {
        const nextStatus = await disableOwnMfaTotp(credentials);
        onDisabled(nextStatus);
      }}
    />
  );
}
