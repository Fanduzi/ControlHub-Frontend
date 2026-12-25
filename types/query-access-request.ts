import type { ApprovalWorkflowProgress } from "@/types/approval-workflow";

export type QueryAccessRequestKind =
  | "target_access"
  | "export_exception"
  | "disclosure_reveal";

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

export type QueryAccessRequestScope = "mine" | "all" | "approvable";

export type QueryAccessStandardDurationMinutes = 60 | 240 | 1440;
export type QueryDisclosureRevealDurationMinutes = 15 | 30 | 60 | 240;
export type QueryAccessDurationMinutes =
  | QueryAccessStandardDurationMinutes
  | QueryDisclosureRevealDurationMinutes;

export const QUERY_ACCESS_DURATION_OPTIONS: readonly QueryAccessStandardDurationMinutes[] =
  [60, 240, 1440] as const;

export const QUERY_DISCLOSURE_REVEAL_DURATION_OPTIONS: readonly QueryDisclosureRevealDurationMinutes[] =
  [15, 30, 60, 240] as const;

export function durationOptionsForKind(
  kind: QueryAccessRequestKind,
): readonly QueryAccessDurationMinutes[] {
  return kind === "disclosure_reveal"
    ? QUERY_DISCLOSURE_REVEAL_DURATION_OPTIONS
    : QUERY_ACCESS_DURATION_OPTIONS;
}

export type AccessRequestScopeSegmentKind =
  | "database"
  | "schema"
  | "object"
  | "column";

export type AccessRequestScopeSegment = {
  readonly kind: AccessRequestScopeSegmentKind;
  readonly value: string;
};

/**
 * Return ordered non-empty scope segments preserving exact verbatim identifier
 * values (including leading/trailing whitespace and dots).
 */
export function getAccessRequestScopeSegments(scope: {
  readonly databaseName?: string;
  readonly schemaName?: string;
  readonly objectName?: string;
  readonly columnName?: string;
}): AccessRequestScopeSegment[] {
  const segments: AccessRequestScopeSegment[] = [];
  if (scope.databaseName !== undefined && scope.databaseName.length > 0) {
    segments.push({ kind: "database", value: scope.databaseName });
  }
  if (scope.schemaName !== undefined && scope.schemaName.length > 0) {
    segments.push({ kind: "schema", value: scope.schemaName });
  }
  if (scope.objectName !== undefined && scope.objectName.length > 0) {
    segments.push({ kind: "object", value: scope.objectName });
  }
  if (scope.columnName !== undefined && scope.columnName.length > 0) {
    segments.push({ kind: "column", value: scope.columnName });
  }
  return segments;
}

export function formatAccessRequestScope(scope: {
  readonly databaseName?: string;
  readonly schemaName?: string;
  readonly objectName?: string;
  readonly columnName?: string;
}): string {
  return getAccessRequestScopeSegments(scope)
    .map((segment) => segment.value)
    .join(".");
}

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
  targetEnvironment?: string;
  targetTier?: string;
  databaseName: string;
  schemaName: string;
  objectName: string;
  columnName: string;
  requesterUserId: number;
  requesterEmail: string;
  requesterDisplayName?: string;
  actorMachinePrincipalId?: number | null;
  reason: string;
  requestedDurationMinutes: QueryAccessDurationMinutes;
  status: QueryAccessRequestStatus;
  effectiveStatus: QueryAccessRequestEffectiveStatus;
  reviewerUserId: number | null;
  reviewerEmail: string | null;
  reviewerDisplayName?: string | null;
  decisionNote: string;
  approvedDurationMinutes: QueryAccessDurationMinutes | null;
  approvedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
  approvalWorkflow?: ApprovalWorkflowProgress | null;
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

export type CreateStandardQueryAccessRequestInput = {
  targetResourceId: number;
  kind: "target_access" | "export_exception";
  databaseName?: string;
  reason: string;
  requestedDurationMinutes: QueryAccessStandardDurationMinutes;
};

export type CreateDisclosureRevealRequestInput = {
  targetResourceId: number;
  kind: "disclosure_reveal";
  databaseName: string;
  schemaName?: string;
  objectName: string;
  columnName: string;
  reason: string;
  requestedDurationMinutes: QueryDisclosureRevealDurationMinutes;
};

export type CreateQueryAccessRequestInput =
  | CreateStandardQueryAccessRequestInput
  | CreateDisclosureRevealRequestInput;

export type ApproveQueryAccessRequestInput = {
  approvedDurationMinutes?: QueryAccessDurationMinutes;
  decisionNote?: string;
  expectedStageOrder?: number;
  expectedWorkflowRound?: number;
};

export type RejectQueryAccessRequestInput = {
  decisionNote: string;
  expectedStageOrder?: number;
  expectedWorkflowRound?: number;
};

export type RevokeQueryAccessRequestInput = {
  decisionNote?: string;
};
