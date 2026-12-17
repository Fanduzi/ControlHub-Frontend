export type OperatorSessionFeatures = {
  deploymentInvestigation?: boolean;
};

export type OperatorSessionIdentity = {
  userId?: number;
  email?: string;
  displayName?: string;
  avatarKey?: string;
  role: string;
  accessMode?: string;
  features?: OperatorSessionFeatures;
};

/**
 * Fail-closed global administrator check for UI controls restricted to
 * unrestricted global administrators (for example, global team SQL snippets).
 *
 * Scoped admins (`accessMode !== "global"`), editors, viewers, and unknown
 * sessions are strictly rejected. When the Console BFF omits `accessMode` on
 * `/api/operator-session`, admins are globally scoped by server invariant
 * (`auth_service.go`).
 */
export function isGlobalAdminIdentity(
  identity: OperatorSessionIdentity | null | undefined,
): boolean {
  if (!identity || identity.role !== "admin") return false;
  if (identity.accessMode !== undefined) {
    return identity.accessMode === "global";
  }
  return true;
}
