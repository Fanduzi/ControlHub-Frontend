import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell/app-shell";
import { EnvironmentProvider } from "@/components/providers/environment-provider";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { readServerOperatorIdentity } from "@/lib/operator-session/server-identity";

export default async function ConsoleLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const initialIdentity = await readServerOperatorIdentity();
  return (
    <OperatorSessionProvider initialIdentity={initialIdentity}>
      <EnvironmentProvider>
        <AppShell>{children}</AppShell>
      </EnvironmentProvider>
    </OperatorSessionProvider>
  );
}
