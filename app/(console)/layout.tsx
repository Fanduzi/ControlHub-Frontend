import { Suspense, type ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";

import ConsoleLoading from "@/app/(console)/loading";
import { AppShell } from "@/components/app-shell/app-shell";
import { EnvironmentProvider } from "@/components/providers/environment-provider";
import {
  OperatorSessionProvider,
  useOperatorSession,
} from "@/components/providers/operator-session-provider";
import { ConsoleErrorBoundary } from "@/components/providers/page-error-boundary";
import { PendingApprovalsProvider } from "@/components/providers/pending-approvals-provider";
import { TooltipProvider } from "@/components/ui/tooltip";

function ConsoleSessionGate({
  resetKey,
  children,
}: {
  resetKey: string;
  children?: ReactNode;
}) {
  const location = useLocation();
  const session = useOperatorSession();

  if (session.loading) {
    return (
      <div className="min-h-screen bg-muted/35 p-6">
        <ConsoleLoading />
      </div>
    );
  }

  if (session.provided && session.identity === null) {
    const from = `${location.pathname}${location.search}${location.hash}`;
    const loginPath =
      from && from !== "/login"
        ? `/login?from=${encodeURIComponent(from)}`
        : "/login";
    return <Navigate to={loginPath} replace />;
  }

  return (
    <EnvironmentProvider>
      <PendingApprovalsProvider>
        <TooltipProvider delay={300}>
          <AppShell>
            <ConsoleErrorBoundary resetKey={resetKey}>
              <Suspense fallback={<ConsoleLoading />}>
                {children ?? <Outlet />}
              </Suspense>
            </ConsoleErrorBoundary>
          </AppShell>
        </TooltipProvider>
      </PendingApprovalsProvider>
    </EnvironmentProvider>
  );
}

export default function ConsoleLayout({
  children,
}: {
  children?: ReactNode;
} = {}) {
  const location = useLocation();
  const resetKey = `${location.pathname}${location.search}`;

  return (
    <OperatorSessionProvider>
      <ConsoleSessionGate resetKey={resetKey}>{children}</ConsoleSessionGate>
    </OperatorSessionProvider>
  );
}
