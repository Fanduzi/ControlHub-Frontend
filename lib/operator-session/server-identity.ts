import { cookies } from "next/headers";

import { loadOperatorSessionConfig } from "@/lib/operator-session/config";
import { SESSION_COOKIE_NAME } from "@/lib/operator-session/constants";
import { unsealSession } from "@/lib/operator-session/seal";

export type OperatorSessionIdentity = {
  email?: string;
  displayName?: string;
  role: string;
};

/**
 * Unseal non-secret operator display identity on the server for SSR seeding.
 * Never returns or exposes the Backend Bearer Credential.
 */
export async function readServerOperatorIdentity(): Promise<OperatorSessionIdentity | null> {
  const config = loadOperatorSessionConfig();
  if (!config.ok) return null;

  const store = await cookies();
  const sealed = store.get(SESSION_COOKIE_NAME)?.value;
  if (!sealed) return null;

  const unsealed = unsealSession(sealed, config.value, Date.now());
  if (!unsealed.ok) return null;

  const { email, displayName, role } = unsealed.payload;
  if (typeof role !== "string" || role.length === 0) return null;
  return {
    ...(email ? { email } : {}),
    ...(displayName ? { displayName } : {}),
    role,
  };
}
