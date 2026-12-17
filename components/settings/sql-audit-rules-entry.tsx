"use client";

import { ExternalLink, ListChecks } from "lucide-react";
import { useTranslations } from "use-intl";

import { useAdminRole } from "@/lib/auth-role";
import Link from "@/lib/link";

export function SqlAuditRulesEntry() {
  const t = useTranslations("pages.settings.sqlAuditRules");
  const isAdmin = useAdminRole();

  return (
    <div className="rounded-lg border border-border bg-background px-4 py-4">
      <div className="flex items-center gap-2">
        <ListChecks className="size-4 text-muted-foreground" aria-hidden />
        <p className="font-medium text-foreground">{t("title")}</p>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      <div className="mt-4">
        {isAdmin === null ? (
          <span className="text-sm text-muted-foreground" aria-hidden>
            &nbsp;
          </span>
        ) : (
          <Link
            href="/settings/sql-audit-rules"
            data-testid="settings-sql-audit-rules-link"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
          >
            {isAdmin ? t("adminAction") : t("nonAdminAction")}
            <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
    </div>
  );
}
