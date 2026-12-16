"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import type { Environment } from "@/types/settings";
import { listEnvironments } from "@/services/settings";
import {
  ENVIRONMENT_STORAGE_KEY,
  readStoredEnvironmentId,
  persistEnvironmentId,
} from "@/lib/preferences";

type EnvironmentContextValue = {
  environments: Environment[];
  currentEnvironmentId: number | null;
  setEnvironmentId: (id: number | null) => void;
  loading: boolean;
};

const EnvironmentContext = createContext<EnvironmentContextValue | null>(null);

export function EnvironmentProvider({ children }: { children: ReactNode }) {
  const session = useOperatorSession();
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentEnvironmentId, setEnvIdState] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    const stored = readStoredEnvironmentId();
    // Keep cookie synchronized with localStorage on mount so a stale cookie
    // never silently overrides "All environments".
    persistEnvironmentId(stored);
    return stored;
  });

  // Gate environment loading on an authenticated session when mounted inside
  // ConsoleLayout so unauthenticated cold visits do not fire premature 401s.
  const canLoadEnvironments =
    !session.provided || (!session.loading && session.identity !== null);

  useEffect(() => {
    if (!canLoadEnvironments) {
      if (session.provided && !session.loading && session.identity === null) {
        setLoading(false);
      }
      return;
    }
    let active = true;
    setLoading(true);
    listEnvironments()
      .then((envs) => {
        if (active) setEnvironments(envs);
      })
      .catch(() => {
        // Keep fallback environments on API failure
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canLoadEnvironments, session.provided, session.loading, session.identity]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === ENVIRONMENT_STORAGE_KEY) {
        const next = readStoredEnvironmentId();
        persistEnvironmentId(next);
        setEnvIdState(next);
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const setEnvironmentId = useCallback((id: number | null) => {
    persistEnvironmentId(id);
    setEnvIdState(id);
  }, []);

  const value = useMemo<EnvironmentContextValue>(
    () => ({
      environments,
      currentEnvironmentId,
      setEnvironmentId,
      loading,
    }),
    [environments, currentEnvironmentId, setEnvironmentId, loading],
  );

  return (
    <EnvironmentContext.Provider value={value}>
      {children}
    </EnvironmentContext.Provider>
  );
}

export function useOptionalEnvironment(): EnvironmentContextValue | null {
  return useContext(EnvironmentContext);
}

export function useEnvironment() {
  const context = useContext(EnvironmentContext);

  if (!context) {
    throw new Error(
      "useEnvironment must be used within an EnvironmentProvider",
    );
  }

  return context;
}
