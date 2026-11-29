"use client";

import { useAdminRole } from "@/lib/auth-role";
import { MachinePersonalTokens } from "@/components/settings/machine-personal-tokens";
import { MachinePrincipalSettings } from "@/components/settings/machine-principal-settings";

/**
 * One route, two surfaces: every person manages their own AI tokens; only
 * administrators also see the shared service-principal lifecycle.
 */
export function MachinePrincipalSettingsPage() {
  const isAdmin = useAdminRole();
  if (isAdmin === null) {
    return <div aria-busy="true" className="min-h-24 rounded-lg border border-border" />;
  }
  return (
    <div className="space-y-10">
      <MachinePersonalTokens />
      {isAdmin ? <MachinePrincipalSettings /> : null}
    </div>
  );
}
