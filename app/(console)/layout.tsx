import { Suspense, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router";

import ConsoleLoading from "@/app/(console)/loading";
import { AppShell } from "@/components/app-shell/app-shell";
import { EnvironmentProvider } from "@/components/providers/environment-provider";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { ConsoleErrorBoundary } from "@/components/providers/page-error-boundary";

export default function ConsoleLayout({
  children,
}: {
  children?: ReactNode;
} = {}) {
  const location = useLocation();
  const resetKey = `${location.pathname}${location.search}`;

  return (
    <OperatorSessionProvider>
      <EnvironmentProvider>
        <AppShell>
          <ConsoleErrorBoundary resetKey={resetKey}>
            <Suspense fallback={<ConsoleLoading />}>
              {children ?? <Outlet />}
            </Suspense>
          </ConsoleErrorBoundary>
        </AppShell>
      </EnvironmentProvider>
    </OperatorSessionProvider>
  );
}
