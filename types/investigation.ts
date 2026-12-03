import type { ServiceInvestigation } from "@/types/resource";

export type SavedInvestigationRun = {
  id: number;
  serviceId: number;
  environmentId: number;
  parentRunId?: number | null;
  conclusion: string;
  evidence: ServiceInvestigation;
  execution?: {
    executionId: number;
    lockEvidence?: {
      targetId: number;
      recordedAt: string;
      status: "lock_wait_observed" | "not_observed";
    };
  };
  capturedAt: string;
};

export type SaveInvestigationRequest = {
  deployment: string;
  conclusion: string;
  executionId?: string;
};
