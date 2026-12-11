import { apiClient } from "@/services/api-client";
import type {
  EscalationPolicy,
  EscalationPolicyCreateRequest,
  EscalationPolicyListResponse,
  EscalationPolicyUpdateRequest,
  OncallCurrentResponse,
  OncallOverride,
  OncallOverrideCreateRequest,
  OncallSchedule,
  OncallScheduleCreateRequest,
  OncallScheduleListResponse,
  OncallScheduleUpdateRequest,
  OncallTimelineResponse,
} from "@/types/oncall";

export function listOncallSchedules(options?: {
  teamId?: number;
  signal?: AbortSignal;
}): Promise<OncallScheduleListResponse> {
  const params = new URLSearchParams();
  if (options?.teamId) params.set("teamId", String(options.teamId));
  const qs = params.toString();
  const path = qs ? `/oncall/schedules?${qs}` : "/oncall/schedules";
  return options?.signal
    ? apiClient<OncallScheduleListResponse>(path, { signal: options.signal })
    : apiClient<OncallScheduleListResponse>(path);
}

export function getOncallSchedule(
  id: number,
  options?: { signal?: AbortSignal },
): Promise<OncallSchedule> {
  const path = `/oncall/schedules/${id}`;
  return options?.signal
    ? apiClient<OncallSchedule>(path, { signal: options.signal })
    : apiClient<OncallSchedule>(path);
}

export function createOncallSchedule(
  input: OncallScheduleCreateRequest,
): Promise<OncallSchedule> {
  return apiClient<OncallSchedule>("/oncall/schedules", {
    method: "POST",
    body: JSON.stringify({
      teamId: input.teamId,
      name: input.name.trim(),
      timezone: input.timezone.trim(),
      rotationStartDate: input.rotationStartDate.trim(),
      handoffTime: input.handoffTime.trim(),
      shiftLengthDays: input.shiftLengthDays,
      ...(input.active !== undefined ? { active: input.active } : {}),
      memberUserIds: input.memberUserIds,
    }),
  });
}

export function updateOncallSchedule(
  id: number,
  input: OncallScheduleUpdateRequest,
): Promise<OncallSchedule> {
  const body: OncallScheduleUpdateRequest = {};
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.timezone !== undefined) body.timezone = input.timezone.trim();
  if (input.rotationStartDate !== undefined) {
    body.rotationStartDate = input.rotationStartDate.trim();
  }
  if (input.handoffTime !== undefined) {
    body.handoffTime = input.handoffTime.trim();
  }
  if (input.shiftLengthDays !== undefined) {
    body.shiftLengthDays = input.shiftLengthDays;
  }
  if (input.active !== undefined) body.active = input.active;
  if (input.memberUserIds !== undefined) {
    body.memberUserIds = input.memberUserIds;
  }
  return apiClient<OncallSchedule>(`/oncall/schedules/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteOncallSchedule(id: number): Promise<void> {
  return apiClient<void>(`/oncall/schedules/${id}`, {
    method: "DELETE",
  });
}

export function getOncallCurrent(
  id: number,
  options?: { at?: string; signal?: AbortSignal },
): Promise<OncallCurrentResponse> {
  const params = new URLSearchParams();
  if (options?.at) params.set("at", options.at);
  const qs = params.toString();
  const path = qs
    ? `/oncall/schedules/${id}/current?${qs}`
    : `/oncall/schedules/${id}/current`;
  return options?.signal
    ? apiClient<OncallCurrentResponse>(path, { signal: options.signal })
    : apiClient<OncallCurrentResponse>(path);
}

export function getOncallTimeline(
  id: number,
  options?: { from?: string; to?: string; signal?: AbortSignal },
): Promise<OncallTimelineResponse> {
  const params = new URLSearchParams();
  if (options?.from) params.set("from", options.from);
  if (options?.to) params.set("to", options.to);
  const qs = params.toString();
  const path = qs
    ? `/oncall/schedules/${id}/timeline?${qs}`
    : `/oncall/schedules/${id}/timeline`;
  return options?.signal
    ? apiClient<OncallTimelineResponse>(path, { signal: options.signal })
    : apiClient<OncallTimelineResponse>(path);
}

export function createOncallOverride(
  scheduleId: number,
  input: OncallOverrideCreateRequest,
): Promise<OncallOverride> {
  return apiClient<OncallOverride>(
    `/oncall/schedules/${scheduleId}/overrides`,
    {
      method: "POST",
      body: JSON.stringify({
        userId: input.userId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      }),
    },
  );
}

export function deleteOncallOverride(
  scheduleId: number,
  overrideId: number,
): Promise<void> {
  return apiClient<void>(
    `/oncall/schedules/${scheduleId}/overrides/${overrideId}`,
    {
      method: "DELETE",
    },
  );
}

export function listEscalationPolicies(options?: {
  teamId?: number;
  signal?: AbortSignal;
}): Promise<EscalationPolicyListResponse> {
  const params = new URLSearchParams();
  if (options?.teamId) params.set("teamId", String(options.teamId));
  const qs = params.toString();
  const path = qs ? `/escalation-policies?${qs}` : "/escalation-policies";
  return options?.signal
    ? apiClient<EscalationPolicyListResponse>(path, { signal: options.signal })
    : apiClient<EscalationPolicyListResponse>(path);
}

export function createEscalationPolicy(
  input: EscalationPolicyCreateRequest,
): Promise<EscalationPolicy> {
  return apiClient<EscalationPolicy>("/escalation-policies", {
    method: "POST",
    body: JSON.stringify({
      teamId: input.teamId,
      name: input.name.trim(),
      ...(input.repeatCount !== undefined
        ? { repeatCount: input.repeatCount }
        : {}),
      ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      ...(input.fallbackWebhookId !== undefined
        ? { fallbackWebhookId: input.fallbackWebhookId }
        : {}),
      steps: input.steps.map((step, index) => ({
        stepOrder: index + 1,
        delayMinutes: step.delayMinutes,
        targetType: step.targetType,
        ...(step.targetId !== undefined ? { targetId: step.targetId } : {}),
      })),
    }),
  });
}

export function updateEscalationPolicy(
  id: number,
  input: EscalationPolicyUpdateRequest,
): Promise<EscalationPolicy> {
  const body: EscalationPolicyUpdateRequest = {};
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.repeatCount !== undefined) body.repeatCount = input.repeatCount;
  if (input.isDefault !== undefined) body.isDefault = input.isDefault;
  if (input.active !== undefined) body.active = input.active;
  if (input.fallbackWebhookId !== undefined) {
    body.fallbackWebhookId = input.fallbackWebhookId;
  }
  if (input.steps !== undefined) {
    body.steps = input.steps.map((step, index) => ({
      stepOrder: index + 1,
      delayMinutes: step.delayMinutes,
      targetType: step.targetType,
      ...(step.targetId !== undefined ? { targetId: step.targetId } : {}),
    }));
  }
  return apiClient<EscalationPolicy>(`/escalation-policies/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteEscalationPolicy(id: number): Promise<void> {
  return apiClient<void>(`/escalation-policies/${id}`, {
    method: "DELETE",
  });
}
