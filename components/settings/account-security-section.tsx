"use client";

import { type FormEvent, useState } from "react";
import { KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { AccountMfaSection } from "@/components/settings/account-mfa-section";
import {
  seedOperatorSession,
  useOperatorSession,
} from "@/components/providers/operator-session-provider";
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
import { changeOwnPassword, revokeOwnSessions } from "@/services/users";

const MIN_PASSWORD_BYTES = 8;
const MAX_PASSWORD_BYTES = 128;

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

async function clearSessionAndRedirect(reason: "password-changed" | "sessions-revoked") {
  seedOperatorSession(null);
  try {
    await fetch("/api/operator-session", {
      method: "DELETE",
      cache: "no-store",
    });
  } catch {
    // Best-effort BFF cookie cleanup: server-side authorization_version has
    // already rotated, so redirecting to /login always forces fresh auth.
  }
  window.location.replace(
    new URL(`/login?reason=${reason}`, window.location.origin).href,
  );
}

/**
 * Self-service account security section on `/settings` available to every
 * authenticated operator (admin and editor alike).
 */
export function AccountSecuritySection() {
  const t = useTranslations("pages.settings.accountSecurity");
  const tErrors = useTranslations("errors");
  const session = useOperatorSession();

  // Change password dialog state
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);

  // Revoke all sessions dialog state
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokePassword, setRevokePassword] = useState("");
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [revokeSubmitting, setRevokeSubmitting] = useState(false);

  function resetPasswordDialog() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError(null);
  }

  function resetRevokeDialog() {
    setRevokePassword("");
    setRevokeError(null);
  }

  function formatApiError(err: unknown): string {
    if (err instanceof ApiError) {
      if (err.code === "invalid_credentials") {
        return t("errors.incorrectCurrentPassword");
      }
      return controlledErrorCopy(tErrors, err);
    }
    return tErrors("unavailable");
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);

    if (currentPassword.trim().length === 0) {
      setPasswordError(t("validation.currentPasswordRequired"));
      return;
    }
    const newBytes = utf8ByteLength(newPassword);
    if (newBytes < MIN_PASSWORD_BYTES || newBytes > MAX_PASSWORD_BYTES) {
      setPasswordError(t("validation.passwordLength"));
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError(t("validation.passwordMustDiffer"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t("validation.passwordMismatch"));
      return;
    }

    setPasswordSubmitting(true);
    try {
      await changeOwnPassword({ currentPassword, newPassword });
      await clearSessionAndRedirect("password-changed");
    } catch (err) {
      setPasswordError(formatApiError(err));
      setPasswordSubmitting(false);
    }
  }

  async function handleRevokeAllSessions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRevokeError(null);

    if (revokePassword.trim().length === 0) {
      setRevokeError(t("validation.currentPasswordRequired"));
      return;
    }

    setRevokeSubmitting(true);
    try {
      await revokeOwnSessions({ currentPassword: revokePassword });
      await clearSessionAndRedirect("sessions-revoked");
    } catch (err) {
      setRevokeError(formatApiError(err));
      setRevokeSubmitting(false);
    }
  }

  return (
    <DetailPanel
      title={t("sectionTitle")}
      description={t("sectionDescription")}
    >
      {session.identity?.email ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 text-foreground" aria-hidden />
          <span>{t("signedInAs")}</span>
          <span className="font-mono font-medium text-foreground">
            {session.identity.email}
          </span>
          <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] uppercase text-foreground">
            {session.identity.role}
          </span>
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-background px-4 py-4">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-muted-foreground" aria-hidden />
            <p className="font-medium text-foreground">
              {t("changePassword.title")}
            </p>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("changePassword.description")}
          </p>
          <div className="mt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                resetPasswordDialog();
                setPasswordOpen(true);
              }}
            >
              {t("changePassword.action")}
            </Button>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background px-4 py-4">
          <div className="flex items-center gap-2">
            <LogOut className="size-4 text-muted-foreground" aria-hidden />
            <p className="font-medium text-foreground">
              {t("revokeSessions.title")}
            </p>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("revokeSessions.description")}
          </p>
          <div className="mt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                resetRevokeDialog();
                setRevokeOpen(true);
              }}
            >
              {t("revokeSessions.action")}
            </Button>
          </div>
        </div>
      </div>

      <AccountMfaSection />

      <Dialog
        open={passwordOpen}
        onOpenChange={(open) => {
          if (!passwordSubmitting) {
            setPasswordOpen(open);
            if (!open) resetPasswordDialog();
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("changePassword.dialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("changePassword.dialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={handleChangePassword} noValidate>
            <div className="space-y-1.5">
              <label
                htmlFor="security-current-password"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.currentPassword")}
              </label>
              <Input
                id="security-current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={passwordSubmitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="security-new-password"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.newPassword")}
              </label>
              <Input
                id="security-new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={passwordSubmitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="security-confirm-password"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.confirmPassword")}
              </label>
              <Input
                id="security-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={passwordSubmitting}
              />
            </div>

            {passwordError ? (
              <p role="alert" className="text-sm text-destructive">
                {passwordError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPasswordOpen(false)}
                disabled={passwordSubmitting}
              >
                {t("actions.cancel")}
              </Button>
              <Button type="submit" disabled={passwordSubmitting}>
                <StablePendingLabel
                  pending={passwordSubmitting}
                  idle={t("changePassword.submit")}
                  pendingLabel={t("changePassword.submitting")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revokeOpen}
        onOpenChange={(open) => {
          if (!revokeSubmitting) {
            setRevokeOpen(open);
            if (!open) resetRevokeDialog();
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("revokeSessions.dialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("revokeSessions.dialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={handleRevokeAllSessions}
            noValidate
          >
            <div className="space-y-1.5">
              <label
                htmlFor="security-revoke-password"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.currentPassword")}
              </label>
              <Input
                id="security-revoke-password"
                type="password"
                autoComplete="current-password"
                value={revokePassword}
                onChange={(e) => setRevokePassword(e.target.value)}
                disabled={revokeSubmitting}
              />
            </div>

            {revokeError ? (
              <p role="alert" className="text-sm text-destructive">
                {revokeError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRevokeOpen(false)}
                disabled={revokeSubmitting}
              >
                {t("actions.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={revokeSubmitting}
              >
                <StablePendingLabel
                  pending={revokeSubmitting}
                  idle={t("revokeSessions.submit")}
                  pendingLabel={t("revokeSessions.submitting")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </DetailPanel>
  );
}
