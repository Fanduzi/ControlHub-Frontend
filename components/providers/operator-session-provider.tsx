import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { OperatorSessionIdentity } from "@/types/operator-session";

export type OperatorSessionContextValue = {
  /** True when mounted inside ConsoleLayout's OperatorSessionProvider. */
  provided: boolean;
  /** True while the initial /api/operator-session identity lookup is in flight. */
  loading: boolean;
  identity: OperatorSessionIdentity | null;
};

const OperatorSessionContext = createContext<OperatorSessionContextValue>({
  provided: false,
  loading: false,
  identity: null,
});

function parseOperatorIdentity(body: unknown): OperatorSessionIdentity | null {
  if (!body || typeof body !== "object") return null;
  const { email, displayName, role } = body as Record<string, unknown>;
  if (typeof role !== "string" || role.length === 0) return null;
  return {
    ...(typeof email === "string" && email.length > 0 ? { email } : {}),
    ...(typeof displayName === "string" && displayName.length > 0
      ? { displayName }
      : {}),
    role,
  };
}

export function OperatorSessionProvider({
  initialIdentity,
  children,
}: {
  initialIdentity?: OperatorSessionIdentity | null;
  children: ReactNode;
}) {
  const hasSeededIdentity = initialIdentity !== undefined;
  const [identity, setIdentity] = useState<OperatorSessionIdentity | null>(
    hasSeededIdentity ? initialIdentity : null,
  );
  const [loading, setLoading] = useState<boolean>(!hasSeededIdentity);

  useEffect(() => {
    if (hasSeededIdentity) return;
    let active = true;
    void fetch("/api/operator-session", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return parseOperatorIdentity(await response.json());
      })
      .then((resolved) => {
        if (active) {
          setIdentity(resolved);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setIdentity(null);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [hasSeededIdentity]);

  const value = useMemo<OperatorSessionContextValue>(
    () => ({
      provided: true,
      loading: hasSeededIdentity ? false : loading,
      identity: hasSeededIdentity ? initialIdentity : identity,
    }),
    [hasSeededIdentity, initialIdentity, identity, loading],
  );

  return (
    <OperatorSessionContext.Provider value={value}>
      {children}
    </OperatorSessionContext.Provider>
  );
}

export function useOperatorSession(): OperatorSessionContextValue {
  return useContext(OperatorSessionContext);
}
