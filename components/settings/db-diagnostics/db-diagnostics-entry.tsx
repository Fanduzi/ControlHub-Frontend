"use client";

import { Activity, ExternalLink, Shield } from "lucide-react";
import { useTranslations } from "use-intl";

import { useAdminRole } from "@/lib/auth-role";
import Link from "@/lib/link";

/**
 * Settings hub entry card linking administrators to `/settings/db-diagnostics`.
 * Non-admin operators see read-only guidance and never trigger admin API calls.
 */
export function DBDiagnosticsEntry() {
  const t = useTranslations("pages.settings.dbDiagnostics");
  const isAdmin = useAdminRole();

  return (
    <div className="rounded-lg border border-border bg-background px-4 py-4">
      <div className="flex items-center gap-2">
        <Activity className="size-4 text-muted-foreground" aria-hidden />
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
            href="/settings/db-diagnostics"
            data-testid="settings-db-diagnostics-link"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
          >
            {t("adminAction")}
            <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        ) : (
          <p
            data-testid="settings-db-diagnostics-non-admin"
            className="flex items-center gap-1.5 text-sm text-muted-foreground"
          >
            <Shield className="size-3.5 shrink-0" aria-hidden />
            {t("nonAdminCopy")}
          </p>
        )}
      </div>
    </div>
  );
}
