import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type {
  OperatorSessionFeatures,
  OperatorSessionIdentity,
} from "@/types/operator-session";

export type OperatorSessionContextValue = {
  /** True when mounted inside ConsoleLayout's OperatorSessionProvider. */
  provided: boolean;
  /** True while the initial /api/operator-session identity lookup is in flight. */
  loading: boolean;
  identity: OperatorSessionIdentity | null;
  features: OperatorSessionFeatures;
};

const OperatorSessionContext = createContext<OperatorSessionContextValue>({
  provided: false,
  loading: false,
  identity: null,
  features: {},
});

// Ephemeral in-memory handoff between interactive login (POST /api/operator-session)
// and the immediately mounted ConsoleLayout. Holds only presentation identity
// and server feature flags — never credentials, and never touches browser storage.
let pendingLoginIdentity: OperatorSessionIdentity | null = null;

export function parseOperatorIdentity(
  body: unknown,
): OperatorSessionIdentity | null {
  if (!body || typeof body !== "object") return null;
  const { email, displayName, role, features } = body as Record<
    string,
    unknown
  >;
  if (typeof role !== "string" || role.length === 0) return null;
  const parsedFeatures: OperatorSessionFeatures | undefined =
    features && typeof features === "object"
      ? {
          ...(typeof (features as Record<string, unknown>)
            .deploymentInvestigation === "boolean"
            ? {
                deploymentInvestigation: (features as Record<string, unknown>)
                  .deploymentInvestigation as boolean,
              }
            : {}),
        }
      : undefined;
  return {
    ...(typeof email === "string" && email.length > 0 ? { email } : {}),
    ...(typeof displayName === "string" && displayName.length > 0
      ? { displayName }
      : {}),
    role,
    ...(parsedFeatures ? { features: parsedFeatures } : {}),
  };
}

export function seedOperatorSession(identity: OperatorSessionIdentity | null) {
  pendingLoginIdentity = identity;
}

export function OperatorSessionProvider({
  initialIdentity,
  children,
}: {
  initialIdentity?: OperatorSessionIdentity | null;
  children: ReactNode;
}) {
  const hasExplicitInitial = initialIdentity !== undefined;
  const [seededFromLogin] = useState<OperatorSessionIdentity | null>(() => {
    if (hasExplicitInitial) return null;
    const seeded = pendingLoginIdentity;
    pendingLoginIdentity = null;
    return seeded;
  });
  const hasSeededIdentity = hasExplicitInitial || seededFromLogin !== null;
  const [identity, setIdentity] = useState<OperatorSessionIdentity | null>(
    hasExplicitInitial ? initialIdentity : seededFromLogin,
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

  const resolvedIdentity = hasExplicitInitial ? initialIdentity : identity;
  const value = useMemo<OperatorSessionContextValue>(
    () => ({
      provided: true,
      loading: hasSeededIdentity ? false : loading,
      identity: resolvedIdentity,
      features: resolvedIdentity?.features ?? {},
    }),
    [hasSeededIdentity, resolvedIdentity, loading],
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
