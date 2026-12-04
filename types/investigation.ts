import type { ServiceInvestigation } from "@/types/resource";

export type InvestigationVisibility = "personal" | "shared";
export type InvestigationScope = "all" | "personal" | "shared";

export type InvestigationExecutionSummary = {
  targetId: number;
  targetName?: string;
  engine: string;
  status: string;
  rowCount: number;
  recordedAt: string;
};

export type SavedInvestigationRun = {
  id: number;
  serviceId: number;
  environmentId: number;
  visibility?: InvestigationVisibility;
  ownedByCaller?: boolean;
  authorLabel?: string;
  parentRunId?: number | null;
  conclusion: string;
  evidence: ServiceInvestigation;
  execution?: {
    executionId?: string;
    summary?: InvestigationExecutionSummary;
    lockEvidence?: {
      targetId: number;
      recordedAt: string;
      status: "lock_wait_observed" | "not_observed";
      wait?: { observedAt: string; blockingSessions: number };
    };
    ownerOnlyRedacted?: boolean;
  };
  capturedAt: string;
};

export type SaveInvestigationRequest = {
  deployment: string;
  conclusion: string;
  visibility?: InvestigationVisibility;
  executionId?: string;
  evidence: unknown;
  captureToken: string;
};

export type RerunInvestigationRequest = {
  conclusion?: string;
  visibility?: InvestigationVisibility;
};
