"use client";

import { ExternalLink, Rocket, Shield } from "lucide-react";
import { useTranslations } from "use-intl";

import { useAdminRole } from "@/lib/auth-role";
import Link from "@/lib/link";

export function OnboardingEntry() {
  const t = useTranslations("pages.settings.onboarding");
  const isAdmin = useAdminRole();

  return (
    <div
      data-testid="settings-onboarding-entry"
      className="rounded-xl border border-primary/30 bg-primary/5 px-5 py-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex items-center gap-2 font-medium text-foreground">
            <Rocket className="size-4 text-primary" aria-hidden="true" />
            {t("title")}
          </p>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <div className="shrink-0">
          {isAdmin === null ? (
            <span className="text-sm text-muted-foreground" aria-hidden="true">
              &nbsp;
            </span>
          ) : isAdmin ? (
            <Link
              href="/settings/onboarding"
              data-testid="settings-onboarding-link"
              className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90"
            >
              {t("adminAction")}
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Shield className="size-3.5 shrink-0" aria-hidden="true" />
              {t("nonAdminCopy")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
