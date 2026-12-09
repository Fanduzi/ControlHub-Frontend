"use client";

import Link from "@/lib/link";
import { useTranslations } from "use-intl";
import { ExternalLink } from "lucide-react";

import { useAdminRole } from "@/lib/auth-role";

/**
 * Settings page entry card for Query Access Approvals.
 *
 * Every authenticated operator can navigate to `/settings/query-approvals`:
 * administrators open the approval queue alongside their own requests, while
 * non-admin operators open their personal request tracker. Hydration-safe:
 * renders the same placeholder during SSR and first client render.
 */
export function QueryApprovalEntry() {
  const t = useTranslations("pages.settings.queryApprovals");
  const isAdmin = useAdminRole();

  return (
    <div className="rounded-lg border border-border bg-background px-4 py-4">
      <p className="font-medium text-foreground">{t("title")}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      <div className="mt-4">
        {isAdmin === null ? (
          <span className="text-sm text-muted-foreground" aria-hidden>
            &nbsp;
          </span>
        ) : (
          <Link
            href="/settings/query-approvals"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
          >
            {isAdmin ? t("adminAction") : t("operatorAction")}
            <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
    </div>
  );
}
