"use client";

import { useEffect, useRef, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "@/lib/router";
import { useTranslations } from "use-intl";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { LanguageSwitcher } from "@/components/settings/language-switcher";
import {
  parseOperatorIdentity,
  seedOperatorSession,
} from "@/components/providers/operator-session-provider";

type LoginValues = {
  email: string;
  password: string;
};

function postLoginPath(): string {
  const fallback = "/overview";
  const from = new URLSearchParams(window.location.search).get("from");
  try {
    const target = new URL(from ?? fallback, window.location.origin);
    return from?.startsWith("/") && target.origin === window.location.origin
      ? `${target.pathname}${target.search}${target.hash}`
      : fallback;
  } catch {
    return fallback;
  }
}

export default function LoginPage() {
  const t = useTranslations("login");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState(false);
  const [mfaMethod, setMfaMethod] = useState<"totp" | "recovery">("totp");
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const totpInputRef = useRef<HTMLInputElement | null>(null);
  const recoveryInputRef = useRef<HTMLInputElement | null>(null);
  const [oidcProvider, setOidcProvider] = useState<{
    enabled: boolean;
    displayName: string;
  } | null>(null);

  useEffect(() => {
    if (!mfaChallenge) return;
    const focusTimer = window.setTimeout(() => {
      if (mfaMethod === "recovery") {
        recoveryInputRef.current?.focus();
      } else {
        totpInputRef.current?.focus();
      }
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [mfaChallenge, mfaMethod]);

  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(() => {
      const reason = new URLSearchParams(window.location.search).get("reason");
      if (reason === "session-expired") {
        setError(t("errors.sessionExpired"));
      } else if (reason === "oidc-failed") {
        setError(t("errors.oidcFailed"));
      } else if (reason === "oidc-account-unavailable") {
        setError(t("errors.oidcAccountUnavailable"));
      } else if (reason === "password-changed") {
        setNotice(t("notices.passwordChanged"));
      } else if (reason === "sessions-revoked") {
        setNotice(t("notices.sessionsRevoked"));
      }
    }, 0);

    fetch("/api/operator-session/auth-methods", { cache: "no-store" })
      .then((res) =>
        res && res.ok && typeof res.json === "function" ? res.json() : null,
      )
      .then((body: unknown) => {
        if (!active || !body || typeof body !== "object") return;
        const oidc = (body as { oidc?: { enabled?: unknown; displayName?: unknown } }).oidc;
        if (oidc?.enabled === true) {
          setOidcProvider({
            enabled: true,
            displayName:
              typeof oidc.displayName === "string" && oidc.displayName.trim().length > 0
                ? oidc.displayName.trim()
                : "SSO",
          });
        }
      })
      .catch(() => {
        // Optional discovery: fail quietly so local login stays available.
      });

    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [t]);

  const loginSchema = z.object({
    email: z
      .string()
      .min(1, t("form.emailRequired"))
      .email(t("form.emailInvalid")),
    password: z.string().min(1, t("form.passwordRequired")),
  });

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  function resetMfaStep() {
    setMfaChallenge(false);
    setMfaMethod("totp");
    setTotpCode("");
    setRecoveryCode("");
    setError(null);
    setNotice(null);
  }

  function handleToggleMfaMethod() {
    const nextMethod = mfaMethod === "totp" ? "recovery" : "totp";
    setMfaMethod(nextMethod);
    setTotpCode("");
    setRecoveryCode("");
    setError(null);
    setNotice(
      nextMethod === "recovery" ? t("mfa.recoveryPrompt") : t("mfa.prompt"),
    );
  }

  async function onSubmit(values: LoginValues) {
    setError(null);
    setNotice(null);

    const normalizedTotp = totpCode.replace(/\D/g, "").trim();
    const trimmedRecovery = recoveryCode.trim();
    if (mfaChallenge) {
      if (mfaMethod === "recovery") {
        if (trimmedRecovery.replace(/[\s-]+/g, "").length === 0) {
          setError(t("mfa.recoveryRequired"));
          recoveryInputRef.current?.focus();
          return;
        }
      } else if (!/^\d{6}$/.test(normalizedTotp)) {
        setError(t("mfa.codeInvalid"));
        totpInputRef.current?.focus();
        return;
      }
    }

    try {
      // Same-origin BFF login: the server seals the Backend Bearer Credential
      // into an HttpOnly Operator Session cookie. The response body carries
      // presentation identity and role — never a bearer token.
      const payload: {
        email: string;
        password: string;
        totpCode?: string;
        recoveryCode?: string;
      } = {
        email: values.email,
        password: values.password,
      };
      if (mfaChallenge) {
        if (mfaMethod === "recovery") {
          payload.recoveryCode = trimmedRecovery;
        } else {
          payload.totpCode = normalizedTotp;
        }
      }

      const response = await fetch("/api/operator-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });

      if (!response.ok) {
        let errorCode: string | undefined;
        if (typeof response.json === "function") {
          try {
            const parsed = (await response.json()) as { error?: unknown };
            if (typeof parsed?.error === "string") {
              errorCode = parsed.error;
            }
          } catch {
            // Non-JSON error body
          }
        }

        if (response.status === 401) {
          if (errorCode === "mfa_required") {
            setMfaChallenge(true);
            setMfaMethod("totp");
            setTotpCode("");
            setRecoveryCode("");
            setNotice(t("mfa.prompt"));
            return;
          }
          if (errorCode === "invalid_mfa_code") {
            setMfaChallenge(true);
            if (mfaMethod === "recovery") {
              setRecoveryCode("");
              setError(t("mfa.invalidRecoveryCode"));
              window.setTimeout(() => recoveryInputRef.current?.focus(), 0);
            } else {
              setTotpCode("");
              setError(t("mfa.invalidCode"));
              window.setTimeout(() => totpInputRef.current?.focus(), 0);
            }
            return;
          }
          setMfaChallenge(false);
          setMfaMethod("totp");
          setTotpCode("");
          setRecoveryCode("");
          setError(t("errors.invalidCredentials"));
          return;
        }
        if (response.status === 429) {
          setError(t("errors.tooManyAttempts"));
          return;
        }
        setError(t("errors.backend"));
        return;
      }

      try {
        const body = (await response.json()) as unknown;
        seedOperatorSession(parseOperatorIdentity(body));
      } catch {
        seedOperatorSession(null);
      }

      router.push(postLoginPath());
    } catch (submitError) {
      if (submitError instanceof TypeError) {
        setError(t("errors.backend"));
      } else {
        setError(
          submitError instanceof Error
            ? submitError.message
            : t("errors.unknown"),
        );
      }
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-muted/30 px-4 py-10">
      <div
        className="absolute top-4 right-4 z-10"
        data-testid="login-language-switcher"
      >
        <LanguageSwitcher />
      </div>
      <div className="grid w-full max-w-5xl gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-lg border border-border bg-card px-6 py-8">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
            {t("eyebrow")}
          </p>
          <h1 className="mt-4 max-w-xl text-4xl font-semibold tracking-tight text-foreground">
            {t("title")}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground">
            {t("description")}
          </p>

          <div className="mt-8 grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-border bg-background px-4 py-4">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                {t("cards.shell.label")}
              </p>
              <p className="mt-2 text-sm font-medium text-foreground">
                {t("cards.shell.description")}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background px-4 py-4">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                {t("cards.resourceModel.label")}
              </p>
              <p className="mt-2 text-sm font-medium text-foreground">
                {t("cards.resourceModel.description")}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background px-4 py-4">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                {t("cards.auditBaseline.label")}
              </p>
              <p className="mt-2 text-sm font-medium text-foreground">
                {t("cards.auditBaseline.description")}
              </p>
            </div>
          </div>
        </section>

        <Card className="border-border shadow-none">
          <CardHeader>
            <CardTitle>{t("form.title")}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {t("form.description")}
            </p>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-4"
              noValidate
              onSubmit={form.handleSubmit(onSubmit)}
            >
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-foreground"
                  htmlFor="email"
                >
                  {t("form.email")}
                </label>
                <Input
                  id="email"
                  type="email"
                  readOnly={mfaChallenge}
                  className={mfaChallenge ? "bg-muted/40" : undefined}
                  aria-invalid={Boolean(form.formState.errors.email) || undefined}
                  {...form.register("email")}
                />
                {form.formState.errors.email ? (
                  <p role="alert" className="ch-arrival text-sm text-destructive">
                    {form.formState.errors.email.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-foreground"
                  htmlFor="password"
                >
                  {t("form.password")}
                </label>
                <Input
                  id="password"
                  type="password"
                  readOnly={mfaChallenge}
                  className={mfaChallenge ? "bg-muted/40" : undefined}
                  aria-invalid={Boolean(form.formState.errors.password) || undefined}
                  {...form.register("password")}
                />
                {form.formState.errors.password ? (
                  <p role="alert" className="ch-arrival text-sm text-destructive">
                    {form.formState.errors.password.message}
                  </p>
                ) : null}
              </div>

              {mfaChallenge ? (
                <div className="ch-arrival space-y-2" data-testid="login-mfa-challenge">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      className="text-sm font-medium text-foreground"
                      htmlFor={mfaMethod === "recovery" ? "recovery-code" : "totp-code"}
                    >
                      {mfaMethod === "recovery"
                        ? t("mfa.recoveryLabel")
                        : t("mfa.label")}
                    </label>
                    <button
                      type="button"
                      data-testid="login-mfa-method-toggle"
                      disabled={form.formState.isSubmitting}
                      onClick={handleToggleMfaMethod}
                      className="rounded-xs text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      {mfaMethod === "recovery"
                        ? t("mfa.useAuthenticatorCode")
                        : t("mfa.useRecoveryCode")}
                    </button>
                  </div>
                  {mfaMethod === "recovery" ? (
                    <Input
                      ref={recoveryInputRef}
                      id="recovery-code"
                      name="recoveryCode"
                      type="text"
                      autoComplete="one-time-code"
                      autoCapitalize="characters"
                      spellCheck={false}
                      placeholder={t("mfa.recoveryPlaceholder")}
                      data-testid="login-recovery-input"
                      className="font-mono uppercase tracking-[0.15em]"
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      disabled={form.formState.isSubmitting}
                    />
                  ) : (
                    <Input
                      ref={totpInputRef}
                      id="totp-code"
                      name="totpCode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      pattern="[0-9]{6}"
                      placeholder={t("mfa.placeholder")}
                      data-testid="login-totp-input"
                      className="font-mono tracking-[0.25em]"
                      value={totpCode}
                      onChange={(e) =>
                        setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      disabled={form.formState.isSubmitting}
                    />
                  )}
                </div>
              ) : null}

              {notice ? (
                <p
                  role="status"
                  className="ch-arrival rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-foreground"
                >
                  {notice}
                </p>
              ) : null}

              {error ? (
                <p role="alert" className="ch-arrival text-sm text-destructive">
                  {error}
                </p>
              ) : null}

              <Button
                className="w-full"
                type="submit"
                disabled={form.formState.isSubmitting}
                aria-busy={form.formState.isSubmitting}
              >
                <StablePendingLabel
                  pending={form.formState.isSubmitting}
                  idle={mfaChallenge ? t("mfa.verifySubmit") : t("form.submit")}
                  pendingLabel={
                    mfaChallenge ? t("mfa.verifying") : t("form.submitting")
                  }
                />
              </Button>

              {mfaChallenge ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  data-testid="login-mfa-back"
                  disabled={form.formState.isSubmitting}
                  onClick={resetMfaStep}
                >
                  {t("mfa.back")}
                </Button>
              ) : null}
            </form>

            {oidcProvider?.enabled ? (
              <div className="mt-5 space-y-3">
                <div className="relative flex items-center justify-center">
                  <div className="h-px w-full bg-border" />
                  <span className="bg-card px-2 text-xs uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                    {t("sso.divider")}
                  </span>
                  <div className="h-px w-full bg-border" />
                </div>
                <a
                  href={`/api/operator-session/oidc/start?from=${encodeURIComponent(postLoginPath())}`}
                  className="inline-flex h-9 w-full items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  {t("sso.continueWith", { provider: oidcProvider.displayName })}
                </a>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
