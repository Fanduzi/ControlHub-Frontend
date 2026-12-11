"use client";

import { ArrowLeft } from "lucide-react";
import { useTranslations } from "use-intl";

import { PageHeader } from "@/components/blocks/page-header";
import { AccountSecuritySection } from "@/components/settings/account-security-section";
import { SecurityKmsPanel } from "@/components/settings/security-kms-panel";
import { SecurityPolicySection } from "@/components/settings/security-policy/security-policy-section";
import Link from "@/lib/link";

/**
 * Dedicated `/settings/security` route hosting self-service account security
 * (TOTP MFA enrollment, recovery codes, password, sessions) and the admin-only
 * workspace MFA security policy panel. Only hits allowMFAPending endpoints
 * when MFA enrollment is pending so non-compliant operators never dead-end.
 */
export default function SettingsSecurityPage() {
  const t = useTranslations("securityPolicyManagement");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("pageTitle")}
        description={t("pageDescription")}
        actions={
          <Link
            href="/settings"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            {t("backToSettings")}
          </Link>
        }
      />

      <AccountSecuritySection />
      <SecurityPolicySection />
      <SecurityKmsPanel />
    </div>
  );
}
