"use client";

import { useTranslations } from "use-intl";

import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError as ApiErrorClass } from "@/services/api-client";
import { Button } from "@/components/ui/button";

type ApiErrorProps = {
  error: Error;
  reset?: () => void;
};

export function ApiError({ error, reset }: ApiErrorProps) {
  const t = useTranslations("errors");
  const tGate = useTranslations("mfaGate");
  const common = useTranslations("common");
  const isMfaEnrollmentRequired =
    error instanceof ApiErrorClass && error.code === "mfa_enrollment_required";
  const message =
    error instanceof ApiErrorClass
      ? controlledErrorCopy(t, error)
      : t("backend");

  return (
    <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-5">
      <p className="text-sm font-medium text-destructive">{t("title")}</p>
      <p className="mt-1 text-sm text-destructive/80">{message}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {isMfaEnrollmentRequired ? (
          <Link
            href="/settings/security"
            data-testid="api-error-enroll-mfa-cta"
            className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            {tGate("enrollCta")}
          </Link>
        ) : null}
        {reset ? (
          <Button variant="outline" size="sm" onClick={reset}>
            {common("actions.tryAgain")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
