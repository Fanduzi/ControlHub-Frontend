export type QueryAccessRequestKind = "target_access" | "export_exception";

export type QueryAccessRequestStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "revoked"
  | "canceled";

export type QueryAccessRequestEffectiveStatus =
  | "pending"
  | "active"
  | "expired"
  | "rejected"
  | "revoked"
  | "canceled";

export type QueryAccessRequestStatusFilter =
  | "pending"
  | "approved"
  | "active"
  | "expired"
  | "rejected"
  | "revoked"
  | "canceled";

export type QueryAccessRequestScope = "mine" | "all";

export type QueryAccessDurationMinutes = 60 | 240 | 1440;

export const QUERY_ACCESS_DURATION_OPTIONS: readonly QueryAccessDurationMinutes[] =
  [60, 240, 1440] as const;

export type QueryAccessGrantSummary = {
  requestId: number;
  kind: QueryAccessRequestKind;
  databaseName: string;
  approvedAt: string;
  expiresAt: string;
};

export type QueryAccessRequest = {
  id: number;
  kind: QueryAccessRequestKind;
  targetResourceId: number;
  targetDisplayName: string;
  targetEngine: string;
  databaseName: string;
  requesterUserId: number;
  requesterEmail: string;
  actorMachinePrincipalId?: number | null;
  reason: string;
  requestedDurationMinutes: QueryAccessDurationMinutes;
  status: QueryAccessRequestStatus;
  effectiveStatus: QueryAccessRequestEffectiveStatus;
  reviewerUserId: number | null;
  reviewerEmail: string | null;
  decisionNote: string;
  approvedDurationMinutes: QueryAccessDurationMinutes | null;
  approvedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type QueryAccessRequestListResponse = {
  items: QueryAccessRequest[];
};

export type QueryAccessRequestListParams = {
  scope?: QueryAccessRequestScope;
  status?: QueryAccessRequestStatusFilter;
  kind?: QueryAccessRequestKind;
  targetResourceId?: number;
};

export type CreateQueryAccessRequestInput = {
  targetResourceId: number;
  kind: QueryAccessRequestKind;
  databaseName?: string;
  reason: string;
  requestedDurationMinutes: QueryAccessDurationMinutes;
};

export type ApproveQueryAccessRequestInput = {
  approvedDurationMinutes?: QueryAccessDurationMinutes;
  decisionNote?: string;
};

export type RejectQueryAccessRequestInput = {
  decisionNote: string;
};

export type RevokeQueryAccessRequestInput = {
  decisionNote?: string;
};
