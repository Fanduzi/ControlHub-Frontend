import type { GovernanceWindowSummary } from "@/types/change";
import type { IncidentResourceSummary } from "@/types/incident";
import type { PageInfo } from "@/types/resource";

export type RunbookTargetType = "webhook" | "k8s_api" | "ci_pipeline";
export type WebhookMethod = "POST" | "PUT" | "PATCH";
export type WebhookAuthMode = "none" | "bearer" | "hmac_sha256";
export type CIPipelineProvider = "github_actions" | "gitlab_ci";

export type WebhookTargetConfig = {
  url: string;
  method?: WebhookMethod;
  authMode?: WebhookAuthMode;
  timeoutSeconds?: number;
};

export type K8sAPITargetConfig = {
  serverUrl: string;
  caCertPem: string;
  allowedNamespaces: string[];
  timeoutSeconds?: number;
};

export type CIPipelineTargetConfig = {
  provider: CIPipelineProvider;
  baseUrl: string;
  owner?: string;
  repo?: string;
  projectId?: string;
  allowedWorkflows?: string[];
  allowedRefs?: string[];
  caCertPem?: string;
  timeoutSeconds?: number;
};

export type RunbookTargetConfig = {
  webhook?: WebhookTargetConfig;
  k8sApi?: K8sAPITargetConfig;
  ciPipeline?: CIPipelineTargetConfig;
};

export type RunbookTarget = {
  id: number;
  name: string;
  targetType: RunbookTargetType;
  description: string;
  scopeEnvironmentId: number | null;
  environmentName?: string | null;
  environmentTier?: string | null;
  config: RunbookTargetConfig;
  hasSecret: boolean;
  enabled: boolean;
  version: number;
  createdByUserId: number;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type RunbookTargetListResponse = {
  items: RunbookTarget[];
};

export type RunbookTargetCreateRequest = {
  name: string;
  targetType: RunbookTargetType;
  description?: string;
  scopeEnvironmentId?: number | null;
  config: RunbookTargetConfig;
  authSecret?: string;
  enabled?: boolean;
};

export type RunbookTargetUpdateRequest = {
  name?: string;
  description?: string;
  scopeEnvironmentId?: number | null;
  clearScopeEnvironment?: boolean;
  config?: RunbookTargetConfig;
  authSecret?: string;
  clearSecret?: boolean;
  enabled?: boolean;
};

export type RunbookActionKind =
  | "sop_only"
  | "webhook_call"
  | "k8s_rollout_restart"
  | "k8s_scale_deployment"
  | "k8s_cordon_node"
  | "k8s_uncordon_node"
  | "ci_dispatch";

export type RunbookStatus = "draft" | "published" | "archived";

export type RunbookParamFormat =
  | "plain_text"
  | "k8s_dns_label"
  | "k8s_dns_subdomain"
  | "git_ref"
  | "alnum_slug"
  | "int_range"
  | "enum"
  | "bool";

export type BackendRunbookParamSchema = {
  name: string;
  format: RunbookParamFormat;
  required?: boolean;
  description?: string;
  default?: unknown;
  minInt?: number | null;
  maxInt?: number | null;
  enumValues?: string[];
};

export type RunbookActionConfig = {
  defaultNamespace?: string;
  defaultDeployment?: string;
  defaultNodeName?: string;
  defaultWorkflowId?: string;
  defaultRef?: string;
  staticPayload?: Record<string, string>;
};

export type RunbookVersion = {
  id: number;
  runbookId: number;
  version: number;
  targetId: number | null;
  actionKind: RunbookActionKind;
  sopMarkdown: string;
  parametersSchema: BackendRunbookParamSchema[];
  actionConfig: RunbookActionConfig;
  specSha256: string;
  createdByUserId: number;
  createdAt: string;
};

export type Runbook = {
  id: number;
  slug: string;
  name: string;
  description: string;
  owningTeamId: number | null;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  isGlobal: boolean;
  targetId: number | null;
  actionKind: RunbookActionKind;
  requiresApproval: boolean;
  ruleKey?: string | null;
  resourceType?: string | null;
  latestVersion: number;
  publishedVersion: number | null;
  status: RunbookStatus;
  createdByUserId: number;
  updatedByUserId: number | null;
  createdAt: string;
  updatedAt: string;
  targetName?: string | null;
  targetType?: string | null;
  environmentName?: string | null;
  environmentTier?: string | null;
  owningTeamName?: string | null;
};

export type RunbookDetail = {
  runbook: Runbook;
  versions: RunbookVersion[];
};

export type SuggestedRunbookSummary = {
  id: number;
  slug: string;
  name: string;
  actionKind: RunbookActionKind | string;
  requiresApproval: boolean;
  publishedVersion: number;
  matchReason: string;
  ruleKey?: string | null;
  resourceType?: string | null;
};

export type RunbookListParams = {
  status?: RunbookStatus;
  actionKind?: RunbookActionKind;
  ruleKey?: string;
  resourceType?: string;
  teamId?: number;
  environmentId?: number;
  q?: string;
  page?: number;
  pageSize?: number;
};

export type RunbookListResponse = {
  items: Runbook[];
  pageInfo: PageInfo;
};

export type RunbookCreateRequest = {
  slug: string;
  name: string;
  description?: string;
  owningTeamId?: number | null;
  scopeEnvironmentId?: number | null;
  scopeOwnerId?: number | null;
  isGlobal?: boolean;
  targetId?: number | null;
  actionKind: RunbookActionKind;
  requiresApproval?: boolean;
  ruleKey?: string;
  resourceType?: string;
  sopMarkdown: string;
  parametersSchema?: BackendRunbookParamSchema[];
  actionConfig?: RunbookActionConfig;
};

export type RunbookVersionCreateRequest = {
  targetId?: number | null;
  actionKind?: RunbookActionKind;
  sopMarkdown: string;
  parametersSchema?: BackendRunbookParamSchema[];
  actionConfig?: RunbookActionConfig;
};

export type RunbookPublishRequest = {
  version?: number;
};

export type RunbookDryRunRequest = {
  version?: number;
  resourceId?: number | null;
  scopeEnvironmentId?: number | null;
  scopeOwnerId?: number | null;
  owningTeamId?: number | null;
  params?: Record<string, unknown>;
};

export type RunbookDryRunBlastRadiusSummary = {
  rootResourceId: number;
  hardImpactCount: number;
  degradedImpactCount: number;
  riskImpactCount: number;
  affectedEnvironments: number;
  affectedTeams: number;
  restrictedCount: number;
  hasProductionResources: boolean;
};

export type RunbookDryRunResponse = {
  runbookId: number;
  runbookSlug: string;
  runbookVersion: number;
  actionKind: RunbookActionKind | string;
  targetId: number | null;
  targetName?: string | null;
  targetType?: string | null;
  targetVersion?: number | null;
  validatedParams: Record<string, unknown>;
  paramsSha256: string;
  resolvedResource: IncidentResourceSummary | null;
  blastRadius: RunbookDryRunBlastRadiusSummary | null;
  activeBlockingFreezes: GovernanceWindowSummary[];
  hiddenBlockingFreezeCount: number;
  blockedByFreeze: boolean;
  requiresApproval: boolean;
  approvalPolicy: string;
  requiresProductionMfa: boolean;
  actionPreview: Record<string, unknown>;
};

export type RunbookExecutionStatus =
  | "pending_approval"
  | "approved"
  | "running"
  | "succeeded"
  | "failed"
  | "rejected"
  | "cancelled"
  | "unknown";

export type RunbookExecution = {
  id: number;
  executionKey: string;
  runbookId: number;
  runbookSlug?: string;
  runbookName?: string;
  actionKind?: RunbookActionKind | string;
  runbookVersion: number;
  targetId: number | null;
  targetVersion: number | null;
  resourceId: number | null;
  scopeEnvironmentId: number | null;
  scopeOwnerId: number | null;
  owningTeamId: number | null;
  linkedIncidentId: number | null;
  linkedChangeId: number | null;
  dryRun: boolean;
  params: Record<string, unknown>;
  paramsSha256: string;
  status: RunbookExecutionStatus;
  requestedByUserId: number;
  requestedByDisplayName?: string;
  requestedByEmail?: string;
  approvedByUserId: number | null;
  approvedByDisplayName?: string | null;
  approvedAt: string | null;
  approvalExpiresAt: string | null;
  rejectedByUserId: number | null;
  rejectedByDisplayName?: string | null;
  rejectionReason: string | null;
  executedByUserId: number | null;
  executedByDisplayName?: string | null;
  targetName?: string | null;
  targetType?: string | null;
  resourceName?: string | null;
  resourceDisplayName?: string | null;
  environmentName?: string | null;
  environmentTier?: string | null;
  owningTeamName?: string | null;
  freezeOverride: boolean;
  freezeOverrideWindowId: number | null;
  freezeOverrideByUserId: number | null;
  freezeOverrideReason: string | null;
  freezeOverrideAt: string | null;
  leaseExpiresAt: string | null;
  httpStatus: number | null;
  outputSummary: string | null;
  errorCode: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RunbookExecutionListParams = {
  runbookId?: number;
  incidentId?: number;
  changeId?: number;
  status?: RunbookExecutionStatus;
  page?: number;
  pageSize?: number;
};

export type RunbookExecutionListResponse = {
  items: RunbookExecution[];
  pageInfo: PageInfo;
};

export type RunbookExecutionCreateRequest = {
  resourceId?: number | null;
  scopeEnvironmentId?: number | null;
  scopeOwnerId?: number | null;
  owningTeamId?: number | null;
  linkedIncidentId?: number | null;
  linkedChangeId?: number | null;
  params?: Record<string, unknown>;
};

export type RunbookExecutionApproveRequest = {
  approvalTtlHours?: number;
};

export type RunbookExecutionRejectRequest = {
  reason?: string;
};

export type RunbookExecutionExecuteRequest = {
  freezeOverride?: boolean;
  freezeOverrideReason?: string;
};
