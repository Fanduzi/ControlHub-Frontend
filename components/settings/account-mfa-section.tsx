"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  MfaDisableDialog,
  MfaRecoveryCodesRevealDialog,
  MfaRegenerateRecoveryCodesDialog,
} from "@/components/settings/mfa-recovery-codes-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  enrollOwnMfaTotp,
  getOwnMfaTotpStatus,
  verifyOwnMfaTotp,
} from "@/services/users";
import type {
  UserMfaRecoveryCodesResponse,
  UserMfaTotpEnrollResponse,
  UserMfaTotpStatus,
} from "@/types/user-admin";

const SIX_DIGIT_CODE_RE = /^\d{6}$/;
const RECOVERY_CODES_TOTAL = 8;

/**
 * Self-service RFC 6238 TOTP MFA management card embedded inside
 * AccountSecuritySection on `/settings`.
 */
export function AccountMfaSection() {
  const t = useTranslations("pages.settings.accountSecurity");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const { securityPolicy, refreshSecurityPolicy } = useOperatorSession();

  const [status, setStatus] = useState<UserMfaTotpStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Enrollment flow
  const [enrolling, setEnrolling] = useState(false);
  const [enrollment, setEnrollment] = useState<UserMfaTotpEnrollResponse | null>(
    null,
  );
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [copiedField, setCopiedField] = useState<"secret" | "uri" | null>(null);

  // Disable & recovery-code dialogs
  const [disableOpen, setDisableOpen] = useState(false);
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [revealCodes, setRevealCodes] = useState<readonly string[] | null>(
    null,
  );
  const [revealSource, setRevealSource] = useState<"enroll" | "regenerate">(
    "enroll",
  );
  const [revealKey, setRevealKey] = useState(0);

  const copiedTimerRef = useRef<number | null>(null);

  const formatApiError = useCallback(
    (err: unknown): string => {
      if (err instanceof ApiError) {
        if (err.code === "invalid_credentials") {
          return t("errors.incorrectCurrentPassword");
        }
        return controlledErrorCopy(tErrors, err);
      }
      return tErrors("unavailable");
    },
    [t, tErrors],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    getOwnMfaTotpStatus({ signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setStatus(res);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : t("mfa.loadError"),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, [t, tErrors]);

  async function handleCopy(field: "secret" | "uri", value: string) {
    const ok = await copyToClipboard(value);
    if (!ok) return;
    setCopiedField(field);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedField(null);
    }, 2000);
  }

  async function handleStartEnroll() {
    setEnrolling(true);
    setEnrollError(null);
    setFeedback(null);
    try {
      const payload = await enrollOwnMfaTotp();
      setEnrollment(payload);
      setVerifyCode("");
    } catch (err) {
      setEnrollError(formatApiError(err));
    } finally {
      setEnrolling(false);
    }
  }

  async function handleVerifyEnroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEnrollError(null);

    const normalizedCode = verifyCode.replace(/\D/g, "").trim();
    if (!SIX_DIGIT_CODE_RE.test(normalizedCode)) {
      setEnrollError(t("mfa.validation.codeInvalid"));
      return;
    }

    setVerifying(true);
    try {
      const nextStatus = await verifyOwnMfaTotp({ code: normalizedCode });
      setStatus({
        enabled: nextStatus.enabled,
        enrolledAt: nextStatus.enrolledAt,
        verifiedAt: nextStatus.verifiedAt,
        recoveryCodesRemaining: nextStatus.recoveryCodesRemaining,
      });
      setEnrollment(null);
      setVerifyCode("");
      setFeedback(t("mfa.feedback.enabled"));
      void refreshSecurityPolicy();
      if (
        Array.isArray(nextStatus.recoveryCodes) &&
        nextStatus.recoveryCodes.length > 0
      ) {
        setRevealSource("enroll");
        setRevealCodes(nextStatus.recoveryCodes);
        setRevealKey((prev) => prev + 1);
      }
    } catch (err) {
      setEnrollError(formatApiError(err));
    } finally {
      setVerifying(false);
    }
  }

  function handleRecoveryCodesRegenerated(
    response: UserMfaRecoveryCodesResponse,
  ) {
    setStatus((prev) =>
      prev
        ? { ...prev, recoveryCodesRemaining: response.recoveryCodesRemaining }
        : prev,
    );
    setFeedback(t("mfa.feedback.recoveryCodesRegenerated"));
    if (
      Array.isArray(response.recoveryCodes) &&
      response.recoveryCodes.length > 0
    ) {
      setRevealSource("regenerate");
      setRevealCodes(response.recoveryCodes);
      setRevealKey((prev) => prev + 1);
    }
  }

  function handleMfaDisabled(nextStatus: UserMfaTotpStatus) {
    setStatus(nextStatus);
    setFeedback(t("mfa.feedback.disabled"));
    void refreshSecurityPolicy();
  }

  const recoveryCodesRemaining =
    !loading &&
    status?.enabled &&
    typeof status.recoveryCodesRemaining === "number"
      ? status.recoveryCodesRemaining
      : null;

  return (
    <div
      id="account-mfa-section"
      data-testid="account-mfa-section"
      className="mt-3 rounded-lg border border-border bg-background px-4 py-4 space-y-3"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Smartphone className="size-4 text-muted-foreground" aria-hidden />
            <p className="font-medium text-foreground">{t("mfa.title")}</p>
            {!loading && status ? (
              <Badge
                variant={status.enabled ? "secondary" : "outline"}
                data-testid="mfa-status-badge"
              >
                {status.enabled
                  ? t("mfa.statusEnabled")
                  : t("mfa.statusDisabled")}
              </Badge>
            ) : null}
            {recoveryCodesRemaining !== null ? (
              <Badge
                variant={recoveryCodesRemaining <= 2 ? "outline" : "secondary"}
                data-testid="mfa-recovery-codes-remaining-badge"
                data-tone={recoveryCodesRemaining <= 2 ? "warning" : "normal"}
                className={
                  recoveryCodesRemaining <= 2
                    ? "border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    : undefined
                }
              >
                {t("mfa.recoveryCodesRemaining", {
                  remaining: recoveryCodesRemaining,
                  total: RECOVERY_CODES_TOTAL,
                })}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {t("mfa.description")}
          </p>
          {status?.enabled && status.verifiedAt ? (
            <p className="text-xs text-muted-foreground">
              {t("mfa.verifiedAt", {
                timestamp: formatDateTime(status.verifiedAt, locale),
              })}
            </p>
          ) : null}
          {status?.enabled && securityPolicy?.mfaRequiredForActor ? (
            <p
              data-testid="mfa-policy-required-note"
              className="text-xs text-amber-700 dark:text-amber-300"
            >
              {t("mfa.policyLockNote")}
            </p>
          ) : null}
        </div>

        {!loading && status && !enrollment ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {status.enabled ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="mfa-regenerate-recovery-button"
                  onClick={() => {
                    setFeedback(null);
                    setRegenerateOpen(true);
                  }}
                >
                  <KeyRound className="mr-1.5 size-3.5" aria-hidden />
                  {t("mfa.regenerateRecoveryAction")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="mfa-disable-button"
                  onClick={() => {
                    setFeedback(null);
                    setDisableOpen(true);
                  }}
                >
                  {t("mfa.disableAction")}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="mfa-enroll-button"
                disabled={enrolling}
                onClick={() => void handleStartEnroll()}
              >
                <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
                <StablePendingLabel
                  pending={enrolling}
                  idle={t("mfa.enableAction")}
                  pendingLabel={t("mfa.enabling")}
                />
              </Button>
            )}
          </div>
        ) : null}
      </div>

      {loading ? <Skeleton className="h-9 w-48" /> : null}

      {loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      ) : null}

      {feedback ? (
        <p
          role="status"
          className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300"
        >
          {feedback}
        </p>
      ) : null}

      {enrollError && !enrollment ? (
        <p role="alert" className="text-sm text-destructive">
          {enrollError}
        </p>
      ) : null}

      {enrollment ? (
        <div
          data-testid="mfa-enroll-panel"
          className="rounded-lg border border-border bg-muted/20 p-4 space-y-4"
        >
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">
              {t("mfa.setupTitle")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("mfa.setupDescription")}
            </p>
            <p className="font-mono text-xs text-muted-foreground">
              {t("mfa.accountMeta", {
                issuer: enrollment.issuer,
                account: enrollment.account,
              })}
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("mfa.secretLabel")}
              </p>
              <div className="flex items-center gap-2">
                <code
                  data-testid="mfa-enroll-secret"
                  className="flex-1 break-all rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground select-all"
                >
                  {enrollment.secret}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopy("secret", enrollment.secret)}
                >
                  {copiedField === "secret" ? (
                    <Check className="mr-1 size-3.5" aria-hidden />
                  ) : (
                    <Copy className="mr-1 size-3.5" aria-hidden />
                  )}
                  {copiedField === "secret"
                    ? t("mfa.copied")
                    : t("mfa.copySecret")}
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("mfa.otpauthLabel")}
              </p>
              <div className="flex items-center gap-2">
                <code
                  data-testid="mfa-enroll-otpauth"
                  className="flex-1 truncate rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                  title={enrollment.otpauthUrl}
                >
                  {enrollment.otpauthUrl}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopy("uri", enrollment.otpauthUrl)}
                >
                  {copiedField === "uri" ? (
                    <Check className="mr-1 size-3.5" aria-hidden />
                  ) : (
                    <Copy className="mr-1 size-3.5" aria-hidden />
                  )}
                  {copiedField === "uri" ? t("mfa.copied") : t("mfa.copyUri")}
                </Button>
              </div>
            </div>
          </div>

          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => void handleVerifyEnroll(e)}
            noValidate
          >
            <div className="w-full sm:max-w-xs space-y-1.5">
              <label
                htmlFor="mfa-verify-code"
                className="text-sm font-medium text-foreground"
              >
                {t("mfa.codeLabel")}
              </label>
              <Input
                id="mfa-verify-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder={t("mfa.codePlaceholder")}
                data-testid="mfa-verify-code-input"
                className="font-mono tracking-[0.25em]"
                value={verifyCode}
                onChange={(e) =>
                  setVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                disabled={verifying}
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                size="sm"
                data-testid="mfa-verify-submit"
                disabled={verifying}
              >
                <StablePendingLabel
                  pending={verifying}
                  idle={t("mfa.verifySubmit")}
                  pendingLabel={t("mfa.verifying")}
                />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={verifying}
                onClick={() => {
                  setEnrollment(null);
                  setVerifyCode("");
                  setEnrollError(null);
                }}
              >
                {t("mfa.cancelSetup")}
              </Button>
            </div>
          </form>

          {enrollError ? (
            <p role="alert" className="text-sm text-destructive">
              {enrollError}
            </p>
          ) : null}
        </div>
      ) : null}

      <MfaDisableDialog
        open={disableOpen}
        onOpenChange={setDisableOpen}
        onDisabled={handleMfaDisabled}
        formatApiError={formatApiError}
      />

      <MfaRegenerateRecoveryCodesDialog
        open={regenerateOpen}
        onOpenChange={setRegenerateOpen}
        onRegenerated={handleRecoveryCodesRegenerated}
        formatApiError={formatApiError}
      />

      <MfaRecoveryCodesRevealDialog
        key={revealKey}
        open={revealCodes !== null}
        codes={revealCodes ?? []}
        regenerated={revealSource === "regenerate"}
        onClose={() => setRevealCodes(null)}
      />
    </div>
  );
}
