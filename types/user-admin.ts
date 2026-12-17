export type ManagedUserRole = "admin" | "editor" | "viewer";

export type UserAccessMode = "global" | "scoped";

export type ManagedUserStatusFilter = "all" | "active" | "disabled";

export type ManagedUser = {
  id: number;
  email: string;
  displayName: string;
  avatarKey?: string;
  role: ManagedUserRole;
  accessMode?: UserAccessMode;
  isActive: boolean;
  mfaEnabled?: boolean;
  createdAt: string;
};

export type ManagedUserListFilter = {
  q?: string;
  role?: ManagedUserRole;
  status?: ManagedUserStatusFilter;
};

export type ManagedUserListResponse = {
  items: ManagedUser[];
};

export type CreateUserRequest = {
  email: string;
  displayName: string;
  role: ManagedUserRole;
  accessMode?: UserAccessMode;
  password: string;
};

export type UpdateUserRequest = {
  displayName?: string;
  role?: ManagedUserRole;
  accessMode?: UserAccessMode;
  isActive?: boolean;
  password?: string;
};

export type ChangeOwnPasswordRequest = {
  currentPassword: string;
  newPassword: string;
};

export type RevokeOwnSessionsRequest = {
  currentPassword: string;
};

export type SessionMutationResponse = {
  status: "revoked" | "password_changed" | "mfa_reset";
  sessionsRevoked: boolean;
};

export type UserMfaTotpStatus = {
  enabled: boolean;
  enrolledAt: string | null;
  verifiedAt: string | null;
  recoveryCodesRemaining?: number;
};

export type UserMfaTotpEnrollResponse = {
  secret: string;
  otpauthUrl: string;
  issuer: string;
  account: string;
  enrolledAt: string;
};

export type UserMfaTotpVerifyRequest = {
  code: string;
};

export type UserMfaTotpVerifyResponse = UserMfaTotpStatus & {
  recoveryCodes?: string[];
};

export type UserMfaTotpRegenerateRecoveryCodesRequest = {
  currentPassword: string;
  code: string;
};

export type UserMfaRecoveryCodesResponse = {
  recoveryCodes: string[];
  recoveryCodesRemaining: number;
};

export type UserMfaTotpDisableRequest = {
  currentPassword: string;
  code: string;
};
