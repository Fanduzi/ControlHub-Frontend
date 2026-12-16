"use client";

import { lazy, Suspense, useState } from "react";
import { Database, Shield, Sparkles } from "lucide-react";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import { useAdminRole } from "@/lib/auth-role";

const DBOnboardingHubDrawerLazy = lazy(() =>
  import("@/components/settings/db-onboarding-hub").then((mod) => ({
    default: mod.DBOnboardingHubDrawer,
  })),
);

export function DBOnboardingHubEntry() {
  const t = useTranslations("dbOnboardingHub");
  const isAdmin = useAdminRole();
  const [open, setOpen] = useState(false);

  return (
    <div
      data-testid="db-onboarding-hub-entry"
      className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-4 lg:col-span-2"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex items-center gap-2 font-medium text-foreground">
            <Sparkles className="size-4 text-primary" aria-hidden />
            {t("entryTitle")}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("entryDescription")}
          </p>
        </div>
        <div className="shrink-0">
          {isAdmin === null ? (
            <span className="text-sm text-muted-foreground" aria-hidden>
              &nbsp;
            </span>
          ) : isAdmin ? (
            <Button
              type="button"
              size="sm"
              data-testid="db-onboarding-hub-open"
              onClick={() => setOpen(true)}
              className="gap-1.5"
            >
              <Database className="size-3.5" aria-hidden />
              {t("openButton")}
            </Button>
          ) : (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Shield className="size-3.5 shrink-0" aria-hidden />
              {t("restricted")}
            </p>
          )}
        </div>
      </div>

      {open ? (
        <Suspense fallback={null}>
          <DBOnboardingHubDrawerLazy open={open} onOpenChange={setOpen} />
        </Suspense>
      ) : null}
    </div>
  );
}

export function DBOnboardingHubTrigger({
  resourceId,
  className,
}: {
  resourceId?: number;
  className?: string;
}) {
  const t = useTranslations("dbOnboardingHub");
  const isAdmin = useAdminRole();
  const [open, setOpen] = useState(false);

  if (isAdmin !== true) {
    return null;
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="db-onboarding-hub-trigger"
        onClick={() => setOpen(true)}
        className={className}
      >
        <Database className="mr-1.5 size-3.5" aria-hidden />
        {t("openButton")}
      </Button>
      {open ? (
        <Suspense fallback={null}>
          <DBOnboardingHubDrawerLazy
            open={open}
            onOpenChange={setOpen}
            initialResourceId={resourceId}
          />
        </Suspense>
      ) : null}
    </>
  );
}
