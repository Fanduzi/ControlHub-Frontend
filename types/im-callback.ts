export type IMProvider = "slack" | "feishu" | "wecom" | "dingtalk";

export type IMCallbackConfig = {
  id: number;
  callbackKey: string;
  name: string;
  provider: IMProvider;
  expectedTenantId: string;
  hasSigningSecret: boolean;
  hasVerificationToken: boolean;
  isActive: boolean;
  version: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  lastReceivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type IMCallbackConfigListResponse = {
  items: IMCallbackConfig[];
};

export type IMCallbackConfigCreateRequest = {
  name: string;
  provider: IMProvider;
  expectedTenantId: string;
  signingSecret: string;
  verificationToken?: string | null;
  isActive?: boolean;
};

export type IMCallbackConfigUpdateRequest = {
  name?: string;
  expectedTenantId?: string;
  signingSecret?: string;
  verificationToken?: string | null;
  isActive?: boolean;
  version?: number;
};

export type UserIMIdentity = {
  id: number;
  userId: number;
  userEmail?: string;
  userDisplayName?: string;
  provider: IMProvider;
  externalTenantId: string;
  externalUserId: string;
  displayHandle: string;
  verifiedByUserId: number;
  createdAt: string;
  updatedAt: string;
};

export type UserIMIdentityListResponse = {
  items: UserIMIdentity[];
};

export type UserIMIdentityListParams = {
  userId?: number;
  provider?: IMProvider;
};

export type UserIMIdentityCreateRequest = {
  userId: number;
  provider: IMProvider;
  externalTenantId: string;
  externalUserId: string;
  displayHandle?: string;
};
