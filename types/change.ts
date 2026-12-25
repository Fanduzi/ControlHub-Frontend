import type { ApprovalWorkflowProgress } from "@/types/approval-workflow";
import type {
  ChangeSQLExecutionPlanSummary,
  ChangeSQLPrecheckCreateRequest,
  ChangeSQLPrecheckSummary,
} from "@/types/change-sql-precheck";
import type { PageInfo } from "@/types/resource";

export type GovernanceWindowKind = "maintenance_window" | "change_freeze";

export type GovernanceWindow = {
  id: number;
  windowKind: GovernanceWindowKind;
  name: string;
  reason: string;
  suppressAlerts: boolean;
  blockChanges: boolean;
  allowEmergencyOverride: boolean;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  teamId: number | null;
  resourceId: number | null;
  startsAt: string;
  endsAt: string;
  createdByUserId: number;
  cancelledByUserId: number | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  environmentName?: string | null;
  environmentTier?: string | null;
  teamName?: string | null;
};

export type GovernanceWindowListResponse = {
  items: GovernanceWindow[];
};

export type GovernanceWindowSummary = {
  id: number;
  windowKind: GovernanceWindowKind;
  name: string;
  reason: string;
  allowEmergencyOverride: boolean;
  startsAt: string;
  endsAt: string;
};

export type GovernanceWindowListParams = {
  windowKind?: GovernanceWindowKind;
  activeOnly?: boolean;
  environmentId?: number;
  teamId?: number;
  resourceId?: number;
};

export type GovernanceWindowCreateRequest = {
  windowKind: GovernanceWindowKind;
  name: string;
  reason?: string;
  suppressAlerts?: boolean;
  blockChanges?: boolean;
  allowEmergencyOverride?: boolean;
  scopeEnvironmentId?: number | null;
  scopeOwnerId?: number | null;
  teamId?: number | null;
  resourceId?: number | null;
  startsAt: string;
  endsAt: string;
};

export type GovernanceWindowCancelRequest = {
  reason?: string;
};

export type ChangeType =
  | "deployment"
  | "config"
  | "database_ddl"
  | "database_dml"
  | "infrastructure"
  | "runbook"
  | "other";

export type ChangeExecutionKind = "manual" | "managed_sql";

export type ChangeRiskLevel = "low" | "medium" | "high" | "critical";

export type ChangeRequestStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "executing"
  | "completed"
  | "failed"
  | "rolled_back"
  | "rejected"
  | "cancelled";

export type ChangeCompleteOutcome = "completed" | "failed" | "rolled_back";

export type ChangeScheduleStatus =
  | "none"
  | "armed"
  | "held_freeze"
  | "held_lag"
  | "held_busy"
  | "dispatched"
  | "cancelled";

export type ChangeScheduledExecutionSummary = {
  status: ChangeScheduleStatus;
  scheduledExecuteAt: string | null;
  scheduledWindowId?: number | null;
  scheduledWindowName?: string | null;
  statusReason?: string | null;
  scheduledByUserId?: number | null;
  scheduledByDisplayName?: string | null;
  scheduledByEmail?: string | null;
  expectedPlanSha256?: string | null;
};

export type ChangeRequest = {
  id: number;
  changeKey: string;
  title: string;
  description: string;
  changeType: ChangeType;
  riskLevel: ChangeRiskLevel;
  status: ChangeRequestStatus;
  resourceId: number | null;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  owningTeamId: number | null;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  rollbackPlan: string | null;
  specSha256: string;
  executionKind?: ChangeExecutionKind;
  approvedSqlPrecheckId?: number | null;
  approvedSqlExecutionPlanId?: number | null;
  latestSqlPrecheck?: ChangeSQLPrecheckSummary | null;
  latestSqlExecutionPlan?: ChangeSQLExecutionPlanSummary | null;
  requesterUserId: number;
  actorMachinePrincipalId?: number | null;
  approvedByUserId: number | null;
  approvedAt: string | null;
  approvalExpiresAt: string | null;
  rejectedByUserId: number | null;
  rejectionReason: string | null;
  freezeOverride: boolean;
  freezeOverrideWindowId: number | null;
  freezeOverrideByUserId: number | null;
  freezeOverrideReason: string | null;
  freezeOverrideAt: string | null;
  linkedIncidentId: number | null;
  startedAt: string | null;
  completedAt: string | null;
  outcomeSummary: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  environmentName?: string | null;
  environmentTier?: string | null;
  owningTeamSlug?: string | null;
  owningTeamName?: string | null;
  requesterEmail?: string | null;
  requesterDisplayName?: string | null;
  approverEmail?: string | null;
  approverDisplayName?: string | null;
  rejectedByDisplayName?: string | null;
  rejectedByEmail?: string | null;
  resourceName?: string | null;
  resourceDisplayName?: string | null;
  rolloutRunId?: number | null;
  approvalWorkflow?: ApprovalWorkflowProgress | null;
  scheduledExecution?: ChangeScheduledExecutionSummary | null;
};

export type ChangeRequestListParams = {
  status?: ChangeRequestStatus;
  riskLevel?: ChangeRiskLevel;
  changeType?: ChangeType;
  teamId?: number;
  environmentId?: number;
  resourceId?: number;
  incidentId?: number;
  q?: string;
  page?: number;
  pageSize?: number;
};

export type ChangeRequestListResponse = {
  items: ChangeRequest[];
  pageInfo: PageInfo;
};

export type ChangeRequestCreateRequest = {
  title: string;
  description: string;
  changeType: ChangeType;
  executionKind?: ChangeExecutionKind;
  riskLevel: ChangeRiskLevel;
  resourceId?: number | null;
  scopeEnvironmentId?: number | null;
  scopeOwnerId?: number | null;
  owningTeamId?: number | null;
  plannedStartAt?: string | null;
  plannedEndAt?: string | null;
  rollbackPlan?: string | null;
  linkedIncidentId?: number | null;
  sqlPrecheck?: ChangeSQLPrecheckCreateRequest | null;
};

export type ChangeRequestPatchRequest = {
  title?: string;
  description?: string;
  changeType?: ChangeType;
  riskLevel?: ChangeRiskLevel;
  executionKind?: ChangeExecutionKind;
  resourceId?: number | null;
  clearResourceId?: boolean;
  plannedStartAt?: string | null;
  plannedEndAt?: string | null;
  rollbackPlan?: string | null;
};

export type ChangeRequestApproveRequest = {
  approvalTtlHours?: number;
  acknowledgeCriticalSql?: boolean;
  criticalPrecheckId?: number;
  expectedPrecheckId?: number;
  expectedPlanSha256?: string;
  expectedStageOrder?: number;
  expectedWorkflowRound?: number;
};

export type ChangeRequestRejectRequest = {
  reason?: string;
  expectedStageOrder?: number;
  expectedWorkflowRound?: number;
};

export type ChangeRequestStartRequest = {
  freezeOverride?: boolean;
  freezeOverrideReason?: string;
};

export type ChangeRequestCompleteRequest = {
  outcome: ChangeCompleteOutcome;
  outcomeSummary?: string;
};

export type ChangeRequestCancelRequest = {
  reason?: string;
};
