"use client";

import { type FormEvent, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Info, Shield, ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  getAdminSecurityPolicy,
  updateAdminSecurityPolicy,
} from "@/services/security-policy";
import type { SecurityPolicy } from "@/types/security-policy";

type PolicyDraft = {
  requireMfaForAdmins: boolean;
  requireMfaForProductionAccess: boolean;
  requireMfaForAllUsers: boolean;
};

/**
 * Admin-only workspace MFA security policy governance card.
 * Non-admin operators see clean read-only guidance and never issue
 * `/admin/security-policy` requests.
 */
export function SecurityPolicySection() {
  const t = useTranslations("securityPolicyManagement");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();
  const { mfaEnrollmentRequired, refreshSecurityPolicy } = useOperatorSession();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState<PolicyDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [actorMfaBlocked, setActorMfaBlocked] = useState(false);

  const policyQuery = useQuery({
    queryKey: ["admin-security-policy"],
    queryFn: ({ signal }) => getAdminSecurityPolicy({ signal }),
    enabled: isAdmin === true && !mfaEnrollmentRequired,
    retry: false,
  });

  const serverPolicy: SecurityPolicy | undefined = policyQuery.data;
  const values: PolicyDraft = draft ?? {
    requireMfaForAdmins: serverPolicy?.requireMfaForAdmins ?? false,
    requireMfaForProductionAccess:
      serverPolicy?.requireMfaForProductionAccess ?? false,
    requireMfaForAllUsers: serverPolicy?.requireMfaForAllUsers ?? false,
  };

  const isDirty =
    serverPolicy !== undefined &&
    (values.requireMfaForAdmins !== serverPolicy.requireMfaForAdmins ||
      values.requireMfaForProductionAccess !==
        serverPolicy.requireMfaForProductionAccess ||
      values.requireMfaForAllUsers !== serverPolicy.requireMfaForAllUsers);

  function updateField<K extends keyof PolicyDraft>(
    key: K,
    checked: boolean,
  ) {
    setFeedback(null);
    setSaveError(null);
    setActorMfaBlocked(false);
    setDraft((prev) => ({
      requireMfaForAdmins:
        prev?.requireMfaForAdmins ?? serverPolicy?.requireMfaForAdmins ?? false,
      requireMfaForProductionAccess:
        prev?.requireMfaForProductionAccess ??
        serverPolicy?.requireMfaForProductionAccess ??
        false,
      requireMfaForAllUsers:
        prev?.requireMfaForAllUsers ??
        serverPolicy?.requireMfaForAllUsers ??
        false,
      [key]: checked,
    }));
  }

  function jumpToOwnMfaEnrollment() {
    const enrollBtn = document.querySelector<HTMLElement>(
      '[data-testid="mfa-enroll-button"]',
    );
    const mfaSection = document.getElementById("account-mfa-section");
    const target = enrollBtn ?? mfaSection;
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      enrollBtn?.focus();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    setSaveError(null);
    setActorMfaBlocked(false);
    try {
      const updated = await updateAdminSecurityPolicy(values);
      queryClient.setQueryData(["admin-security-policy"], updated);
      setDraft(null);
      setFeedback(t("feedback.saved"));
      await refreshSecurityPolicy();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "actor_mfa_enrollment_required") {
          setActorMfaBlocked(true);
        }
        setSaveError(controlledErrorCopy(tErrors, err));
      } else {
        setSaveError(tErrors("unavailable"));
      }
    } finally {
      setSaving(false);
    }
  }

  if (isAdmin === null) {
    return (
      <DetailPanel title={t("title")} description={t("description")}>
        <Skeleton className="h-24 w-full" />
      </DetailPanel>
    );
  }

  if (!isAdmin) {
    return (
      <DetailPanel title={t("title")} description={t("description")}>
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground"
        >
          <Shield className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t("restricted")}</p>
        </div>
      </DetailPanel>
    );
  }

  if (mfaEnrollmentRequired) {
    return (
      <DetailPanel title={t("title")} description={t("description")}>
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t("enrollFirstToManage")}</p>
        </div>
      </DetailPanel>
    );
  }

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      {policyQuery.isPending ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : policyQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {policyQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, policyQuery.error)
            : tErrors("unavailable")}
        </p>
      ) : (
        <form
          data-testid="admin-security-policy-form"
          className="space-y-4"
          onSubmit={(e) => void handleSubmit(e)}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/25 px-3.5 py-2.5 text-xs text-muted-foreground">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 size-3.5 shrink-0 text-foreground" aria-hidden />
              <span>{t("localPasswordScopeNote")}</span>
            </div>
            <Badge variant="outline" data-testid="security-policy-local-scope-badge">
              {serverPolicy?.appliesToLocalPasswordLogins !== false
                ? t("localLoginsEnforcedBadge")
                : t("localLoginsInactiveBadge")}
            </Badge>
          </div>

          <div className="space-y-2.5">
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-background px-4 py-3">
              <input
                type="checkbox"
                data-testid="policy-require-mfa-admins"
                className="mt-1 size-4 shrink-0 accent-primary"
                checked={values.requireMfaForAdmins}
                disabled={saving}
                onChange={(e) =>
                  updateField("requireMfaForAdmins", e.target.checked)
                }
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium text-foreground">
                  {t("flags.requireMfaForAdmins.title")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("flags.requireMfaForAdmins.description")}
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-background px-4 py-3">
              <input
                type="checkbox"
                data-testid="policy-require-mfa-production"
                className="mt-1 size-4 shrink-0 accent-primary"
                checked={values.requireMfaForProductionAccess}
                disabled={saving}
                onChange={(e) =>
                  updateField("requireMfaForProductionAccess", e.target.checked)
                }
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium text-foreground">
                  {t("flags.requireMfaForProductionAccess.title")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("flags.requireMfaForProductionAccess.description")}
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-background px-4 py-3">
              <input
                type="checkbox"
                data-testid="policy-require-mfa-all"
                className="mt-1 size-4 shrink-0 accent-primary"
                checked={values.requireMfaForAllUsers}
                disabled={saving}
                onChange={(e) =>
                  updateField("requireMfaForAllUsers", e.target.checked)
                }
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium text-foreground">
                  {t("flags.requireMfaForAllUsers.title")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("flags.requireMfaForAllUsers.description")}
                </span>
              </span>
            </label>
          </div>

          {feedback ? (
            <p
              role="status"
              data-testid="security-policy-feedback"
              className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300"
            >
              {feedback}
            </p>
          ) : null}

          {saveError ? (
            <div
              role="alert"
              data-testid={
                actorMfaBlocked
                  ? "security-policy-actor-mfa-required"
                  : "security-policy-error"
              }
              className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
            >
              <p>{saveError}</p>
              {actorMfaBlocked ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    data-testid="security-policy-enroll-now-cta"
                    onClick={jumpToOwnMfaEnrollment}
                  >
                    <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.enrollTotpFirst")}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-muted-foreground">
              {serverPolicy?.updatedAt
                ? t("lastUpdated", {
                    timestamp: formatDateTime(serverPolicy.updatedAt, locale),
                  })
                : t("neverUpdated")}
            </p>
            <div className="flex items-center gap-2">
              {isDirty ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => {
                    setDraft(null);
                    setSaveError(null);
                    setActorMfaBlocked(false);
                  }}
                >
                  {t("actions.reset")}
                </Button>
              ) : null}
              <Button
                type="submit"
                size="sm"
                data-testid="security-policy-save-button"
                disabled={saving || !isDirty}
              >
                <StablePendingLabel
                  pending={saving}
                  idle={t("actions.save")}
                  pendingLabel={t("actions.saving")}
                />
              </Button>
            </div>
          </div>
        </form>
      )}
    </DetailPanel>
  );
}
