"use client";

import { lazy, Suspense, useCallback, useState, type ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import Link from "@/lib/link";
import { usePathname } from "@/lib/router";

import { Sidebar } from "@/components/app-shell/sidebar";
import { Topbar } from "@/components/app-shell/topbar";
import { useSidebarState } from "@/components/app-shell/use-sidebar-state";
import { ByoaCopilotProvider, useByoaCopilotStatus } from "@/components/byoa/byoa-copilot-provider";
import { ByoaFloatingTrigger } from "@/components/byoa/byoa-floating-trigger";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { WalkthroughProvider } from "@/components/walkthrough/walkthrough-provider";
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const ByoaCopilotDrawerLazy = lazy(() =>
  import("@/components/byoa/byoa-copilot-drawer").then((mod) => ({
    default: mod.ByoaCopilotDrawer,
  })),
);

type AppShellProps = {
  children: ReactNode;
};

export function AppShell({ children }: AppShellProps) {
  return (
    <WalkthroughProvider>
      <ByoaCopilotProvider>
        <AppShellFrame>{children}</AppShellFrame>
      </ByoaCopilotProvider>
    </WalkthroughProvider>
  );
}

function AppShellFrame({ children }: AppShellProps) {
  const t = useTranslations("mfaGate");
  const pathname = usePathname();
  const { mfaEnrollmentRequired } = useOperatorSession();
  const { open: byoaOpen, layoutMode } = useByoaCopilotStatus();
  const byoaDocked = byoaOpen && layoutMode === "docked";
  const [byoaEverOpened, setByoaEverOpened] = useState(byoaOpen);
  if (byoaOpen && !byoaEverOpened) setByoaEverOpened(true);
  const { collapsed, toggle, hydrated } = useSidebarState();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleMobileMenuClose = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  const effectiveCollapsed = hydrated ? collapsed : false;

  return (
    <div
      className="grid min-h-screen w-full max-w-full grid-cols-[minmax(0,1fr)] overflow-x-clip bg-muted/35 lg:grid-cols-[var(--sidebar-width)_minmax(0,1fr)]"
      style={
        {
          "--sidebar-width": effectiveCollapsed ? "56px" : "300px",
        } as React.CSSProperties
      }
    >
      <div className="hidden min-w-0 lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-y-auto">
        <Sidebar
          pathname={pathname}
          collapsed={effectiveCollapsed}
          onToggleCollapse={toggle}
        />
      </div>
      <div className="flex min-w-0 max-w-full flex-col">
        <Topbar pathname={pathname} onMobileMenuOpen={() => setMobileMenuOpen(true)} />
        <div
          className={cn("flex min-w-0 flex-1 flex-col", byoaDocked && "lg:pr-[380px] xl:pr-[440px]")}
          data-byoa-docked={byoaDocked ? "true" : "false"}
          data-testid="app-shell-main-region"
        >
          {mfaEnrollmentRequired ? (
            <div
              role="alert"
              data-testid="mfa-enrollment-gate-banner"
              className="mx-3 mt-3 flex flex-col gap-3 rounded-lg border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 sm:mx-5 sm:mt-4 sm:flex-row sm:items-center sm:justify-between dark:text-amber-100"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                <div className="space-y-0.5">
                  <p className="font-medium">{t("bannerTitle")}</p>
                  <p className="text-xs opacity-90">
                    {pathname === "/settings/security"
                      ? t("onSecurityPageHint")
                      : t("bannerDescription")}
                  </p>
                </div>
              </div>
              {pathname !== "/settings/security" ? (
                <Link
                  href="/settings/security"
                  data-testid="mfa-enrollment-gate-cta"
                  className="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-amber-600/40 bg-amber-600 px-3 text-xs font-medium text-white transition-colors hover:bg-amber-700"
                >
                  {t("enrollCta")}
                </Link>
              ) : null}
            </div>
          ) : null}
          <main className="min-w-0 flex-1 px-3 pt-3 pb-20 sm:px-5 sm:pt-5 sm:pb-24">{children}</main>
        </div>
      </div>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" showCloseButton={false} className="w-[300px] max-w-[100vw] p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Sidebar
            pathname={pathname}
            collapsed={false}
            onNavigate={handleMobileMenuClose}
          />
        </SheetContent>
      </Sheet>

      <ByoaFloatingTrigger />

      {byoaEverOpened && (
        <Suspense fallback={null}>
          <ByoaCopilotDrawerLazy />
        </Suspense>
      )}
    </div>
  );
}
