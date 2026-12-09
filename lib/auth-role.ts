/**
 * Presentation-only admin-role detection for the BFF login role state.
 *
 * The Backend Bearer Credential is sealed in an HttpOnly Operator Session and
 * is never readable by this module. The role is only a UI hint; server-side
 * authorization remains authoritative.
 */

import { useEffect, useState } from "react";

import { useOperatorSession } from "@/components/providers/operator-session-provider";

/**
 * Resolve the current user's admin status for UI gating from the sealed BFF
 * session. Browser storage and readable cookies are untrusted input.
 *
 * When mounted inside `OperatorSessionProvider`, this hook reads the shared
 * session identity with zero duplicate client round-trips. Standalone mounts
 * (e.g. unit tests) fall back to fetching `/api/operator-session`.
 */
export function useAdminRole(): boolean | null {
  const session = useOperatorSession();
  const [fetchedAdmin, setFetchedAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    if (session.provided) return;
    let active = true;
    void fetch("/api/operator-session", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return false;
        const body = (await response.json()) as { role?: unknown };
        return body.role === "admin";
      })
      .then((admin) => {
        if (active) setFetchedAdmin(admin);
      })
      .catch(() => {
        if (active) setFetchedAdmin(false);
      });

    return () => {
      active = false;
    };
  }, [session.provided]);

  if (session.provided) {
    if (session.loading) return null;
    return session.identity?.role === "admin";
  }
  return fetchedAdmin;
}
