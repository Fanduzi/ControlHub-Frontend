import type { ServiceInvestigation } from "@/types/resource";

export type SavedInvestigationRun = {
  id: number;
  serviceId: number;
  environmentId: number;
  parentRunId?: number | null;
  conclusion: string;
  evidence: ServiceInvestigation;
  execution?: {
    executionId: string;
    lockEvidence?: {
      targetId: number;
      recordedAt: string;
      status: "lock_wait_observed" | "not_observed";
      wait?: { observedAt: string; blockingSessions: number };
    };
  };
  capturedAt: string;
};

export type SaveInvestigationRequest = {
  deployment: string;
  conclusion: string;
  executionId?: string;
  evidence: unknown;
  captureToken: string;
};
