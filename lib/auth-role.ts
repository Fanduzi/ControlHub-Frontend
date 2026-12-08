/**
 * Presentation-only admin-role detection for the BFF login role state.
 *
 * The Backend Bearer Credential is sealed in an HttpOnly Operator Session and
 * is never readable by this module. The role is only a UI hint; server-side
 * authorization remains authoritative.
 */

"use client";

import { useEffect, useState } from "react";

import { useOperatorSession } from "@/components/providers/operator-session-provider";

/**
 * Resolve the current user's admin status for UI gating from the sealed BFF
 * session. Browser storage and readable cookies are untrusted input.
 *
 * This is a **presentation-only hint**.  The decoded role controls
 * whether admin UI controls (credential edit forms, settings links)
 * are rendered.  It does NOT authorize any action — all protected
 * API calls go through the backend which verifies the token signature
 * and enforces role-based access control server-side.
 *
 * When mounted inside the server-seeded `OperatorSessionProvider`, this hook
 * reads the seeded role directly with zero client round-trips. Standalone
 * mounts (e.g. unit tests) fall back to fetching `/api/operator-session`.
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
    return session.identity?.role === "admin";
  }
  return fetchedAdmin;
}
