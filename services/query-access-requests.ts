import { apiClient } from "@/services/api-client";
import type {
  ApproveQueryAccessRequestInput,
  CreateQueryAccessRequestInput,
  QueryAccessRequest,
  QueryAccessRequestListParams,
  QueryAccessRequestListResponse,
  RejectQueryAccessRequestInput,
  RevokeQueryAccessRequestInput,
} from "@/types/query-access-request";

export const MAX_QUERY_ACCESS_REASON_LENGTH = 500;
export const MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH = 500;
export const MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH = 128;
export const MAX_QUERY_ACCESS_IDENTIFIER_LENGTH = 128;

type RequestOptions = {
  readonly signal?: AbortSignal;
};

function normalizeBoundedText(
  value: string | undefined,
  maxLength: number,
): string {
  if (!value) return "";
  return Array.from(value.trim()).slice(0, maxLength).join("");
}

/**
 * Bound a SQL identifier to max runes without trimming leading or trailing
 * whitespace, preserving verbatim quoted identifiers such as PostgreSQL
 * `" phone "`.
 */
function boundVerbatimIdentifier(
  value: string | undefined,
  maxLength: number,
): string {
  if (!value) return "";
  return Array.from(value).slice(0, maxLength).join("");
}

function buildListPath(params: QueryAccessRequestListParams = {}): string {
  const searchParams = new URLSearchParams();
  if (params.scope) {
    searchParams.set("scope", params.scope);
  }
  if (params.status) {
    searchParams.set("status", params.status);
  }
  if (params.kind) {
    searchParams.set("kind", params.kind);
  }
  if (
    params.targetResourceId !== undefined &&
    Number.isSafeInteger(params.targetResourceId) &&
    params.targetResourceId > 0
  ) {
    searchParams.set("targetResourceId", String(params.targetResourceId));
  }
  const query = searchParams.toString();
  return query ? `/query-access-requests?${query}` : "/query-access-requests";
}

export function listQueryAccessRequests(
  params: QueryAccessRequestListParams = {},
  options?: RequestOptions,
): Promise<QueryAccessRequestListResponse> {
  return apiClient<QueryAccessRequestListResponse>(
    buildListPath(params),
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function getQueryAccessRequest(
  id: number,
  options?: RequestOptions,
): Promise<QueryAccessRequest> {
  return apiClient<QueryAccessRequest>(
    `/query-access-requests/${encodeURIComponent(String(id))}`,
    options?.signal ? { signal: options.signal } : undefined,
  );
}

export function createQueryAccessRequest(
  input: CreateQueryAccessRequestInput,
  options?: RequestOptions,
): Promise<QueryAccessRequest> {
  const reason = normalizeBoundedText(
    input.reason,
    MAX_QUERY_ACCESS_REASON_LENGTH,
  );

  if (input.kind === "disclosure_reveal") {
    const databaseName = boundVerbatimIdentifier(
      input.databaseName,
      MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH,
    );
    const schemaName = boundVerbatimIdentifier(
      input.schemaName,
      MAX_QUERY_ACCESS_IDENTIFIER_LENGTH,
    );
    const objectName = boundVerbatimIdentifier(
      input.objectName,
      MAX_QUERY_ACCESS_IDENTIFIER_LENGTH,
    );
    const columnName = boundVerbatimIdentifier(
      input.columnName,
      MAX_QUERY_ACCESS_IDENTIFIER_LENGTH,
    );

    const body: Record<string, unknown> = {
      targetResourceId: input.targetResourceId,
      kind: input.kind,
      databaseName,
      schemaName,
      objectName,
      columnName,
      reason,
      requestedDurationMinutes: input.requestedDurationMinutes,
    };

    return apiClient<QueryAccessRequest>("/query-access-requests", {
      method: "POST",
      body: JSON.stringify(body),
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  }

  const databaseName = normalizeBoundedText(
    input.databaseName,
    MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH,
  );

  const body: Record<string, unknown> = {
    targetResourceId: input.targetResourceId,
    kind: input.kind,
    reason,
    requestedDurationMinutes: input.requestedDurationMinutes,
  };
  if (databaseName) {
    body.databaseName = databaseName;
  }

  return apiClient<QueryAccessRequest>("/query-access-requests", {
    method: "POST",
    body: JSON.stringify(body),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export function cancelQueryAccessRequest(
  id: number,
  options?: RequestOptions,
): Promise<QueryAccessRequest> {
  return apiClient<QueryAccessRequest>(
    `/query-access-requests/${encodeURIComponent(String(id))}/cancel`,
    {
      method: "POST",
      body: JSON.stringify({}),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

export function approveQueryAccessRequest(
  id: number,
  input: ApproveQueryAccessRequestInput = {},
  options?: RequestOptions,
): Promise<QueryAccessRequest> {
  const decisionNote = normalizeBoundedText(
    input.decisionNote,
    MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH,
  );
  const body: Record<string, unknown> = {};
  if (input.approvedDurationMinutes !== undefined) {
    body.approvedDurationMinutes = input.approvedDurationMinutes;
  }
  if (decisionNote) {
    body.decisionNote = decisionNote;
  }
  if (
    typeof input.expectedStageOrder === "number" &&
    Number.isInteger(input.expectedStageOrder) &&
    input.expectedStageOrder > 0
  ) {
    body.expectedStageOrder = input.expectedStageOrder;
  }
  if (
    typeof input.expectedWorkflowRound === "number" &&
    Number.isInteger(input.expectedWorkflowRound) &&
    input.expectedWorkflowRound > 0
  ) {
    body.expectedWorkflowRound = input.expectedWorkflowRound;
  }

  return apiClient<QueryAccessRequest>(
    `/query-access-requests/${encodeURIComponent(String(id))}/approve`,
    {
      method: "POST",
      body: JSON.stringify(body),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

export function rejectQueryAccessRequest(
  id: number,
  input: RejectQueryAccessRequestInput,
  options?: RequestOptions,
): Promise<QueryAccessRequest> {
  const body: Record<string, unknown> = {
    decisionNote: normalizeBoundedText(
      input.decisionNote,
      MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH,
    ),
  };
  if (
    typeof input.expectedStageOrder === "number" &&
    Number.isInteger(input.expectedStageOrder) &&
    input.expectedStageOrder > 0
  ) {
    body.expectedStageOrder = input.expectedStageOrder;
  }
  if (
    typeof input.expectedWorkflowRound === "number" &&
    Number.isInteger(input.expectedWorkflowRound) &&
    input.expectedWorkflowRound > 0
  ) {
    body.expectedWorkflowRound = input.expectedWorkflowRound;
  }

  return apiClient<QueryAccessRequest>(
    `/query-access-requests/${encodeURIComponent(String(id))}/reject`,
    {
      method: "POST",
      body: JSON.stringify(body),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}

export function revokeQueryAccessRequest(
  id: number,
  input: RevokeQueryAccessRequestInput = {},
  options?: RequestOptions,
): Promise<QueryAccessRequest> {
  const decisionNote = normalizeBoundedText(
    input.decisionNote,
    MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH,
  );
  const body: Record<string, unknown> = decisionNote ? { decisionNote } : {};

  return apiClient<QueryAccessRequest>(
    `/query-access-requests/${encodeURIComponent(String(id))}/revoke`,
    {
      method: "POST",
      body: JSON.stringify(body),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );
}
