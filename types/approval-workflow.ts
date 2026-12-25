import type { ChangeRiskLevel, ChangeType } from "@/types/change";

export const APPROVAL_WORKFLOW_TICKET_KINDS = [
  "change_request",
  "data_export",
  "query_access",
] as const;

export type ApprovalWorkflowTicketKind =
  (typeof APPROVAL_WORKFLOW_TICKET_KINDS)[number];

export const APPROVAL_WORKFLOW_APPROVER_KINDS = [
  "team_lead",
  "team_member",
  "admin",
] as const;

export type ApprovalWorkflowApproverKind =
  (typeof APPROVAL_WORKFLOW_APPROVER_KINDS)[number];

export type ApprovalWorkflowStepStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "skipped";

export const APPROVAL_WORKFLOW_ENVIRONMENT_TIERS = [
  "production",
  "staging",
  "development",
  "test",
] as const;

export type ApprovalWorkflowEnvironmentTier =
  (typeof APPROVAL_WORKFLOW_ENVIRONMENT_TIERS)[number];

export type ApprovalWorkflowStageSpec = {
  stageOrder: number;
  stageLabel: string;
  approverKind: ApprovalWorkflowApproverKind;
  approverTeamId?: number | null;
  approverTeamName?: string | null;
  allowAdminFallback: boolean;
  requireDistinctApprover: boolean;
};

export type ApprovalWorkflowPolicy = {
  id: number;
  name: string;
  description: string;
  ticketKind: ApprovalWorkflowTicketKind;
  enabled: boolean;
  priority: number;
  environmentTier: ApprovalWorkflowEnvironmentTier | null;
  minRiskLevel: ChangeRiskLevel | null;
  requireCriticalSql: boolean;
  requirePii: boolean;
  changeType: ChangeType | null;
  autoApprove: boolean;
  stages: ApprovalWorkflowStageSpec[];
  version: number;
  createdByUserId: number | null;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type ApprovalWorkflowPolicyListResponse = {
  items: ApprovalWorkflowPolicy[];
};

export type ApprovalWorkflowStageInput = {
  stageOrder: number;
  stageLabel: string;
  approverKind: ApprovalWorkflowApproverKind;
  approverTeamId?: number | null;
  allowAdminFallback: boolean;
  requireDistinctApprover: boolean;
};

export type ApprovalWorkflowPolicyUpsertRequest = {
  name: string;
  description?: string;
  ticketKind: ApprovalWorkflowTicketKind;
  enabled: boolean;
  priority: number;
  environmentTier?: ApprovalWorkflowEnvironmentTier | null;
  minRiskLevel?: ChangeRiskLevel | null;
  requireCriticalSql?: boolean;
  requirePii?: boolean;
  changeType?: ChangeType | null;
  autoApprove?: boolean;
  stages: ApprovalWorkflowStageInput[];
  expectedVersion?: number;
};

export type ApprovalWorkflowStepView = {
  id?: number;
  stageOrder: number;
  stageLabel: string;
  approverKind: ApprovalWorkflowApproverKind;
  approverTeamId?: number | null;
  approverTeamName?: string | null;
  allowAdminFallback: boolean;
  requireDistinctApprover: boolean;
  status: ApprovalWorkflowStepStatus;
  decidedByUserId?: number | null;
  decidedByDisplayName?: string | null;
  decidedByEmail?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
};

export type ApprovalWorkflowProgress = {
  policyId?: number | null;
  policyName: string;
  workflowRound?: number;
  autoApproved: boolean;
  currentStageOrder?: number | null;
  totalStages: number;
  completedStages: number;
  canApproveCurrentStage: boolean;
  cannotApproveReason?: string | null;
  steps: ApprovalWorkflowStepView[];
};

/**
 * Mirrors the fail-closed DB & service safety boundary (`chk_awp_auto_approve_safe`):
 * Auto-approve may ONLY be enabled on an explicit non-production tier with low risk
 * (for change requests), no critical SQL, and no PII.
 */
export function isSafeAutoApproveConfig(input: {
  ticketKind: ApprovalWorkflowTicketKind;
  environmentTier: ApprovalWorkflowEnvironmentTier | null | "";
  minRiskLevel: ChangeRiskLevel | null | "";
  requireCriticalSql: boolean;
  requirePii: boolean;
}): boolean {
  const isExplicitNonProd =
    input.environmentTier === "staging" ||
    input.environmentTier === "development" ||
    input.environmentTier === "test";
  if (!isExplicitNonProd) return false;
  if (input.requireCriticalSql) return false;
  if (input.requirePii) return false;
  if (input.ticketKind === "change_request") {
    return input.minRiskLevel === "low";
  }
  return input.minRiskLevel === null || input.minRiskLevel === "" || input.minRiskLevel === "low";
}
