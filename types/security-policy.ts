export type SecurityPolicy = {
  requireMfaForAdmins: boolean;
  requireMfaForProductionAccess: boolean;
  requireMfaForAllUsers: boolean;
  appliesToLocalPasswordLogins: boolean;
  updatedByUserId?: number | null;
  updatedAt?: string | null;
};

export type SecurityPolicyMeResponse = {
  requireMfaForAdmins: boolean;
  requireMfaForProductionAccess: boolean;
  requireMfaForAllUsers: boolean;
  appliesToLocalPasswordLogins: boolean;
  mfaEnrolled: boolean;
  mfaRequiredForActor: boolean;
  productionAccessRequiresMfa: boolean;
};

export type UpdateSecurityPolicyRequest = {
  requireMfaForAdmins: boolean;
  requireMfaForProductionAccess: boolean;
  requireMfaForAllUsers: boolean;
};
