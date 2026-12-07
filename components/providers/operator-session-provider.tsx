"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

import type { OperatorSessionIdentity } from "@/lib/operator-session/server-identity";

export type OperatorSessionContextValue = {
  /** True when mounted inside the server-seeded ConsoleLayout provider. */
  provided: boolean;
  identity: OperatorSessionIdentity | null;
};

const OperatorSessionContext = createContext<OperatorSessionContextValue>({
  provided: false,
  identity: null,
});

export function OperatorSessionProvider({
  initialIdentity,
  children,
}: {
  initialIdentity: OperatorSessionIdentity | null;
  children: ReactNode;
}) {
  const value = useMemo<OperatorSessionContextValue>(
    () => ({ provided: true, identity: initialIdentity }),
    [initialIdentity],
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
