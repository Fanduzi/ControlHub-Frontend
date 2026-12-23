export type OncallRotationMember = {
  id: number;
  scheduleId: number;
  position: number;
  userId: number;
  displayName?: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type OncallOverride = {
  id: number;
  scheduleId: number;
  userId: number;
  displayName?: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  createdBy: number;
  createdAt: string;
};

export type OncallSchedule = {
  id: number;
  teamId: number;
  teamSlug?: string;
  teamName?: string;
  name: string;
  timezone: string;
  rotationStartDate: string;
  handoffTime: string;
  shiftLengthDays: number;
  active: boolean;
  members: OncallRotationMember[];
  pendingMembers?: OncallRotationMember[];
  overrides?: OncallOverride[];
  createdBy: number;
  createdAt: string;
  updatedAt: string;
};

export type OncallScheduleListResponse = {
  items: OncallSchedule[];
};

export type OncallSegmentSource = "rotation" | "override";

export type OncallTimelineSegment = {
  userId: number;
  displayName?: string;
  source: OncallSegmentSource;
  overrideId: number | null;
  startsAt: string;
  endsAt: string;
};

export type OncallCurrentResponse = {
  scheduleId: number;
  timezone: string;
  evaluatedAt: string;
  nextHandoffAt: string | null;
  onCall: OncallTimelineSegment | null;
};

export type OncallTimelineResponse = {
  scheduleId: number;
  timezone: string;
  from: string;
  to: string;
  segments: OncallTimelineSegment[];
};

export type OncallScheduleCreateRequest = {
  teamId: number;
  name: string;
  timezone: string;
  rotationStartDate: string;
  handoffTime: string;
  shiftLengthDays: number;
  active?: boolean;
  memberUserIds: number[];
};

export type OncallScheduleUpdateRequest = {
  name?: string;
  timezone?: string;
  rotationStartDate?: string;
  handoffTime?: string;
  shiftLengthDays?: number;
  active?: boolean;
  memberUserIds?: number[];
};

export type OncallOverrideCreateRequest = {
  userId: number;
  startsAt: string;
  endsAt: string;
  reason?: string;
};

export type EscalationTargetType = "oncall_schedule" | "user" | "team_webhook";

export type EscalationStep = {
  id: number;
  policyId: number;
  stepOrder: number;
  delayMinutes: number;
  targetType: EscalationTargetType;
  targetId: number | null;
  targetDisplayName?: string | null;
};

export type EscalationStepInput = {
  stepOrder: number;
  delayMinutes: number;
  targetType: EscalationTargetType;
  targetId?: number | null;
};

export type EscalationPolicy = {
  id: number;
  teamId: number;
  teamSlug?: string;
  teamName?: string;
  name: string;
  repeatCount: number;
  isDefault: boolean;
  active: boolean;
  fallbackWebhookId: number | null;
  fallbackWebhookName?: string | null;
  steps: EscalationStep[];
  createdBy: number;
  createdAt: string;
  updatedAt: string;
};

export type EscalationPolicyListResponse = {
  items: EscalationPolicy[];
};

export type EscalationPolicyCreateRequest = {
  teamId: number;
  name: string;
  repeatCount?: number;
  isDefault?: boolean;
  active?: boolean;
  fallbackWebhookId?: number | null;
  steps: EscalationStepInput[];
};

export type EscalationPolicyUpdateRequest = {
  name?: string;
  repeatCount?: number;
  isDefault?: boolean;
  active?: boolean;
  fallbackWebhookId?: number | null;
  steps?: EscalationStepInput[];
};
