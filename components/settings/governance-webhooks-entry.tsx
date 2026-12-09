"use client";

import Link from "@/lib/link";
import { useTranslations } from "use-intl";
import { ExternalLink, Shield, Webhook } from "lucide-react";

import { useAdminRole } from "@/lib/auth-role";

/**
 * Settings page entry card for Governance Webhooks administration.
 * Administrators see a direct link to `/settings/webhooks`.
 * Non-admin operators see read-only guidance with no mutation controls.
 */
export function GovernanceWebhooksEntry() {
  const t = useTranslations("pages.settings.webhooks");
  const isAdmin = useAdminRole();

  return (
    <div className="rounded-lg border border-border bg-background px-4 py-4">
      <div className="flex items-center gap-2">
        <Webhook className="size-4 text-muted-foreground" aria-hidden />
        <p className="font-medium text-foreground">{t("title")}</p>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      <div className="mt-4">
        {isAdmin === null ? (
          <span className="text-sm text-muted-foreground" aria-hidden>
            &nbsp;
          </span>
        ) : isAdmin ? (
          <Link
            href="/settings/webhooks"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
          >
            {t("adminAction")}
            <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        ) : (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Shield className="size-3.5 shrink-0" aria-hidden />
            {t("nonAdminCopy")}
          </p>
        )}
      </div>
    </div>
  );
}
