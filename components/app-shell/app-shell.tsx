"use client";

import { lazy, Suspense, useCallback, useState, type ReactNode } from "react";

import { usePathname } from "@/lib/router";

import { Sidebar } from "@/components/app-shell/sidebar";
import { Topbar } from "@/components/app-shell/topbar";
import { useSidebarState } from "@/components/app-shell/use-sidebar-state";
import { ByoaCopilotProvider, useByoaCopilotStatus } from "@/components/byoa/byoa-copilot-provider";

const ByoaCopilotDrawerLazy = lazy(() =>
  import("@/components/byoa/byoa-copilot-drawer").then((mod) => ({
    default: mod.ByoaCopilotDrawer,
  })),
);
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type AppShellProps = {
  children: ReactNode;
};

export function AppShell({ children }: AppShellProps) {
  return (
    <ByoaCopilotProvider>
      <AppShellFrame>{children}</AppShellFrame>
    </ByoaCopilotProvider>
  );
}

function AppShellFrame({ children }: AppShellProps) {
  const pathname = usePathname();
  const { open: byoaOpen } = useByoaCopilotStatus();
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
      <div className="hidden min-w-0 lg:block">
        <Sidebar
          pathname={pathname}
          collapsed={effectiveCollapsed}
          onToggleCollapse={toggle}
        />
      </div>
      <div className="flex min-w-0 max-w-full flex-col">
        <Topbar pathname={pathname} onMobileMenuOpen={() => setMobileMenuOpen(true)} />
        <div
          className={cn("flex min-w-0 flex-1 flex-col", byoaOpen && "lg:pr-[380px] xl:pr-[440px]")}
          data-byoa-docked={byoaOpen ? "true" : "false"}
          data-testid="app-shell-main-region"
        >
          <main className="min-w-0 flex-1 px-3 py-3 sm:px-5 sm:py-5">{children}</main>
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

      {byoaEverOpened && (
        <Suspense fallback={null}>
          <ByoaCopilotDrawerLazy />
        </Suspense>
      )}
    </div>
  );
}
