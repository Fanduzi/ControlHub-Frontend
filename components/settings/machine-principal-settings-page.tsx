"use client";

import { useAdminRole } from "@/lib/auth-role";
import { MachinePersonalTokens } from "@/components/settings/machine-personal-tokens";
import { MachinePrincipalSettings } from "@/components/settings/machine-principal-settings";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * One route, two surfaces: every person manages their own AI tokens; only
 * administrators also see the shared service-principal lifecycle.
 */
export function MachinePrincipalSettingsPage() {
  const isAdmin = useAdminRole();
  if (isAdmin === null) {
    return (
      <div aria-busy="true" className="space-y-4 rounded-lg border border-border bg-background p-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-56" />
        <div className="space-y-2.5 pt-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-10">
      <MachinePersonalTokens />
      {isAdmin ? <MachinePrincipalSettings /> : null}
    </div>
  );
}
