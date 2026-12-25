import { apiClient } from "@/services/api-client";
import type {
  ApprovalWorkflowPolicy,
  ApprovalWorkflowPolicyListResponse,
  ApprovalWorkflowPolicyUpsertRequest,
  ApprovalWorkflowTicketKind,
} from "@/types/approval-workflow";

type RequestOptions = {
  signal?: AbortSignal;
};

function assertPositiveSafeId(id: number, label: string): number {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${label} must be a positive safe integer`);
  }
  return id;
}

export const approvalWorkflowQueryKeys = {
  all: ["approval-workflows"] as const,
  list: (ticketKind?: ApprovalWorkflowTicketKind | "all") =>
    ["approval-workflows", "list", ticketKind ?? "all"] as const,
};

export function listApprovalWorkflows(
  params?: { ticketKind?: ApprovalWorkflowTicketKind },
  options?: RequestOptions,
): Promise<ApprovalWorkflowPolicyListResponse> {
  const search = new URLSearchParams();
  if (params?.ticketKind) {
    search.set("ticketKind", params.ticketKind);
  }
  const qs = search.toString();
  const path = qs
    ? `/admin/approval-workflows?${qs}`
    : "/admin/approval-workflows";
  return apiClient<ApprovalWorkflowPolicyListResponse>(
    path,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

function buildPolicyPayload(
  input: ApprovalWorkflowPolicyUpsertRequest,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: input.name.trim(),
    description: (input.description ?? "").trim(),
    ticketKind: input.ticketKind,
    enabled: input.enabled,
    priority: input.priority,
    environmentTier: input.environmentTier ?? null,
    minRiskLevel:
      input.ticketKind === "change_request" ? (input.minRiskLevel ?? null) : null,
    requireCriticalSql:
      input.ticketKind === "change_request"
        ? Boolean(input.requireCriticalSql)
        : false,
    requirePii:
      input.ticketKind !== "change_request" ? Boolean(input.requirePii) : false,
    changeType:
      input.ticketKind === "change_request" ? (input.changeType ?? null) : null,
    autoApprove: Boolean(input.autoApprove),
    stages: input.autoApprove
      ? []
      : input.stages.map((stage, idx) => ({
          stageOrder: idx + 1,
          label: stage.label.trim(),
          approverKind: stage.approverKind,
          approverTeamId:
            stage.approverKind === "admin"
              ? null
              : (stage.approverTeamId ?? null),
          allowAdminFallback:
            stage.approverKind === "admin"
              ? true
              : Boolean(stage.allowAdminFallback),
          requireDistinctApprover: Boolean(stage.requireDistinctApprover),
        })),
  };
  if (
    typeof input.expectedVersion === "number" &&
    Number.isInteger(input.expectedVersion) &&
    input.expectedVersion > 0
  ) {
    body.expectedVersion = input.expectedVersion;
  }
  return body;
}

export function createApprovalWorkflow(
  input: ApprovalWorkflowPolicyUpsertRequest,
  options?: RequestOptions,
): Promise<ApprovalWorkflowPolicy> {
  return apiClient<ApprovalWorkflowPolicy>("/admin/approval-workflows", {
    method: "POST",
    body: JSON.stringify(buildPolicyPayload(input)),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export function updateApprovalWorkflow(
  id: number,
  input: ApprovalWorkflowPolicyUpsertRequest,
  options?: RequestOptions,
): Promise<ApprovalWorkflowPolicy> {
  const validId = assertPositiveSafeId(id, "policyId");
  return apiClient<ApprovalWorkflowPolicy>(
    `/admin/approval-workflows/${validId}`,
    {
      method: "PUT",
      body: JSON.stringify(buildPolicyPayload(input)),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

export function deleteApprovalWorkflow(
  id: number,
  options?: RequestOptions,
): Promise<void> {
  const validId = assertPositiveSafeId(id, "policyId");
  return apiClient<void>(`/admin/approval-workflows/${validId}`, {
    method: "DELETE",
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}
