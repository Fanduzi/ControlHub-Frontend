import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { MFA_ENROLLMENT_REQUIRED_EVENT } from "@/services/api-client";
import { getMySecurityPolicy } from "@/services/security-policy";
import type {
  OperatorSessionFeatures,
  OperatorSessionIdentity,
} from "@/types/operator-session";
import type { SecurityPolicyMeResponse } from "@/types/security-policy";

export type OperatorSessionContextValue = {
  /** True when mounted inside ConsoleLayout's OperatorSessionProvider. */
  provided: boolean;
  /** True while the initial /api/operator-session identity lookup is in flight. */
  loading: boolean;
  identity: OperatorSessionIdentity | null;
  features: OperatorSessionFeatures;
  /** Effective workspace MFA policy and actor compliance from /security-policy/me. */
  securityPolicy: SecurityPolicyMeResponse | null;
  /** True when policy requires TOTP enrollment before accessing normal workspace APIs. */
  mfaEnrollmentRequired: boolean;
  /** Re-fetches /security-policy/me (e.g. immediately after TOTP verification or policy save). */
  refreshSecurityPolicy: () => Promise<void>;
};

const noopRefresh = async () => {};

const OperatorSessionContext = createContext<OperatorSessionContextValue>({
  provided: false,
  loading: false,
  identity: null,
  features: {},
  securityPolicy: null,
  mfaEnrollmentRequired: false,
  refreshSecurityPolicy: noopRefresh,
});

// Ephemeral in-memory handoff between interactive login (POST /api/operator-session)
// and the immediately mounted ConsoleLayout. Holds only presentation identity
// and server feature flags — never credentials, and never touches browser storage.
let pendingLoginIdentity: OperatorSessionIdentity | null = null;

export function parseOperatorIdentity(
  body: unknown,
): OperatorSessionIdentity | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const { email, displayName, role, features, accessMode } = record;
  if (typeof role !== "string" || role.length === 0) return null;
  const rawUserId = record.userId ?? record.id;
  const userId =
    typeof rawUserId === "number" &&
    Number.isInteger(rawUserId) &&
    rawUserId > 0
      ? rawUserId
      : undefined;
  const hasAccessMode = "accessMode" in record && accessMode !== undefined;
  const parsedAccessMode = hasAccessMode
    ? typeof accessMode === "string"
      ? accessMode
      : "scoped"
    : undefined;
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
    ...(userId !== undefined ? { userId } : {}),
    ...(typeof email === "string" && email.length > 0 ? { email } : {}),
    ...(typeof displayName === "string" && displayName.length > 0
      ? { displayName }
      : {}),
    role,
    ...(parsedAccessMode !== undefined ? { accessMode: parsedAccessMode } : {}),
    ...(parsedFeatures ? { features: parsedFeatures } : {}),
  };
}

export function seedOperatorSession(identity: OperatorSessionIdentity | null) {
  pendingLoginIdentity = identity;
}

export function OperatorSessionProvider({
  initialIdentity,
  initialSecurityPolicy,
  children,
}: {
  initialIdentity?: OperatorSessionIdentity | null;
  initialSecurityPolicy?: SecurityPolicyMeResponse | null;
  children: ReactNode;
}) {
  const hasExplicitInitial = initialIdentity !== undefined;
  const hasExplicitPolicy = initialSecurityPolicy !== undefined;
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
  const [securityPolicy, setSecurityPolicy] =
    useState<SecurityPolicyMeResponse | null>(
      hasExplicitPolicy ? initialSecurityPolicy : null,
    );
  const [mfaBlockedByApi, setMfaBlockedByApi] = useState(false);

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

  const refreshSecurityPolicy = useCallback(async () => {
    if (!resolvedIdentity) return;
    try {
      const next = await getMySecurityPolicy();
      setSecurityPolicy(next);
      if (!next.mfaRequiredForActor || next.mfaEnrolled) {
        setMfaBlockedByApi(false);
      }
    } catch {
      // Keep current security policy state on transient error.
    }
  }, [resolvedIdentity]);

  useEffect(() => {
    if (hasExplicitInitial || hasExplicitPolicy || !resolvedIdentity) return;
    const controller = new AbortController();
    void getMySecurityPolicy({ signal: controller.signal })
      .then((policy) => {
        if (controller.signal.aborted) return;
        setSecurityPolicy(policy);
        if (!policy.mfaRequiredForActor || policy.mfaEnrolled) {
          setMfaBlockedByApi(false);
        }
      })
      .catch(() => {
        // Non-fatal: fallback to API-triggered 403 mfa_enrollment_required detection.
      });
    return () => {
      controller.abort();
    };
  }, [hasExplicitInitial, hasExplicitPolicy, resolvedIdentity]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function handleMfaRequired() {
      setMfaBlockedByApi(true);
      if (!hasExplicitInitial && !hasExplicitPolicy && resolvedIdentity) {
        void refreshSecurityPolicy();
      }
    }
    window.addEventListener(MFA_ENROLLMENT_REQUIRED_EVENT, handleMfaRequired);
    return () => {
      window.removeEventListener(
        MFA_ENROLLMENT_REQUIRED_EVENT,
        handleMfaRequired,
      );
    };
  }, [
    hasExplicitInitial,
    hasExplicitPolicy,
    resolvedIdentity,
    refreshSecurityPolicy,
  ]);

  const resolvedPolicy = hasExplicitPolicy
    ? initialSecurityPolicy
    : securityPolicy;
  const mfaEnrollmentRequired = Boolean(
    mfaBlockedByApi ||
      (resolvedPolicy &&
        resolvedPolicy.mfaRequiredForActor &&
        !resolvedPolicy.mfaEnrolled),
  );

  const value = useMemo<OperatorSessionContextValue>(
    () => ({
      provided: true,
      loading: hasSeededIdentity ? false : loading,
      identity: resolvedIdentity,
      features: resolvedIdentity?.features ?? {},
      securityPolicy: resolvedPolicy,
      mfaEnrollmentRequired,
      refreshSecurityPolicy,
    }),
    [
      hasSeededIdentity,
      resolvedIdentity,
      loading,
      resolvedPolicy,
      mfaEnrollmentRequired,
      refreshSecurityPolicy,
    ],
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
