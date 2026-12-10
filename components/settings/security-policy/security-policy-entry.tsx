"use client";

import { ExternalLink, ShieldCheck } from "lucide-react";
import { useTranslations } from "use-intl";

import Link from "@/lib/link";

/**
 * Settings hub entry card linking operators and administrators to
 * `/settings/security` for personal TOTP MFA & workspace MFA security policy.
 */
export function SecurityPolicyEntry() {
  const t = useTranslations("pages.settings.securityPolicy");

  return (
    <div className="rounded-lg border border-border bg-background px-4 py-4">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
        <p className="font-medium text-foreground">{t("title")}</p>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      <div className="mt-4">
        <Link
          href="/settings/security"
          data-testid="settings-security-policy-entry"
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
        >
          {t("action")}
          <ExternalLink className="size-3.5" aria-hidden />
        </Link>
      </div>
    </div>
  );
}
