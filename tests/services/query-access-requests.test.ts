import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual("@/services/api-client");
  return { ...actual, apiClient: vi.fn() };
});

import { apiClient, ApiError } from "@/services/api-client";
import {
  approveQueryAccessRequest,
  cancelQueryAccessRequest,
  createQueryAccessRequest,
  listQueryAccessRequests,
  MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH,
  MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH,
  MAX_QUERY_ACCESS_REASON_LENGTH,
  rejectQueryAccessRequest,
  revokeQueryAccessRequest,
} from "@/services/query-access-requests";
import type { QueryAccessRequest } from "@/types/query-access-request";

const mockApiClient = vi.mocked(apiClient);

function makeRequest(
  overrides: Partial<QueryAccessRequest> = {},
): QueryAccessRequest {
  return {
    id: 42,
    kind: "target_access",
    targetResourceId: 22,
    targetDisplayName: "Local MySQL Query Dev",
    targetEngine: "mysql",
    databaseName: "",
    schemaName: "",
    objectName: "",
    columnName: "",
    requesterUserId: 3,
    requesterEmail: "editor@example.invalid",
    reason: "Inspect order anomalies",
    requestedDurationMinutes: 60,
    status: "pending",
    effectiveStatus: "pending",
    reviewerUserId: null,
    reviewerEmail: null,
    decisionNote: "",
    approvedDurationMinutes: null,
    approvedAt: null,
    expiresAt: null,
    revokedAt: null,
    createdAt: "2026-12-06T12:00:00Z",
    updatedAt: "2026-12-06T12:00:00Z",
    ...overrides,
  };
}

describe("query access requests service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GETs /query-access-requests with optional filters and forwards AbortSignal", async () => {
    mockApiClient.mockResolvedValueOnce({ items: [] });
    await expect(listQueryAccessRequests()).resolves.toEqual({ items: [] });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/query-access-requests",
      undefined,
    );

    const controller = new AbortController();
    mockApiClient.mockResolvedValueOnce({ items: [makeRequest()] });
    await listQueryAccessRequests(
      {
        scope: "all",
        status: "pending",
        kind: "export_exception",
        targetResourceId: 22,
      },
      { signal: controller.signal },
    );
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/query-access-requests?scope=all&status=pending&kind=export_exception&targetResourceId=22",
      { signal: controller.signal },
    );

    // Invalid non-positive targetResourceId is omitted rather than serialized.
    mockApiClient.mockResolvedValueOnce({ items: [] });
    await listQueryAccessRequests({ scope: "mine", targetResourceId: 0 });
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/query-access-requests?scope=mine",
      undefined,
    );
  });

  it("POSTs create with whitelisted fields, bounded text, and omits blank databaseName", async () => {
    const created = makeRequest();
    mockApiClient.mockResolvedValueOnce(created);

    const result = await createQueryAccessRequest({
      targetResourceId: 22,
      kind: "target_access",
      databaseName: "   ",
      reason: "  Investigate order lag  ",
      requestedDurationMinutes: 60,
    });
    expect(result).toBe(created);
    const [path, init] = mockApiClient.mock.calls[0]!;
    expect(path).toBe("/query-access-requests");
    expect((init as RequestInit).method).toBe("POST");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      targetResourceId: 22,
      kind: "target_access",
      reason: "Investigate order lag",
      requestedDurationMinutes: 60,
    });

    mockApiClient.mockResolvedValueOnce(created);
    const controller = new AbortController();
    await createQueryAccessRequest(
      {
        targetResourceId: 22,
        kind: "export_exception",
        databaseName: `  ${"d".repeat(MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH + 10)}  `,
        reason: `  ${"🔒".repeat(MAX_QUERY_ACCESS_REASON_LENGTH + 10)}  `,
        requestedDurationMinutes: 240,
      },
      { signal: controller.signal },
    );

    const [, secondInit] = mockApiClient.mock.calls[1]!;
    expect((secondInit as RequestInit).signal).toBe(controller.signal);
    const secondBody = JSON.parse((secondInit as RequestInit).body as string) as {
      databaseName?: string;
      reason: string;
    };
    expect(Array.from(secondBody.databaseName ?? "")).toHaveLength(
      MAX_QUERY_ACCESS_DATABASE_NAME_LENGTH,
    );
    expect(Array.from(secondBody.reason)).toHaveLength(
      MAX_QUERY_ACCESS_REASON_LENGTH,
    );
  });

  it("POSTs empty JSON object to cancel", async () => {
    const canceled = makeRequest({
      status: "canceled",
      effectiveStatus: "canceled",
    });
    mockApiClient.mockResolvedValueOnce(canceled);
    const controller = new AbortController();

    await expect(
      cancelQueryAccessRequest(42, { signal: controller.signal }),
    ).resolves.toEqual(canceled);

    expect(mockApiClient).toHaveBeenCalledWith(
      "/query-access-requests/42/cancel",
      {
        method: "POST",
        body: "{}",
        signal: controller.signal,
      },
    );
  });

  it("POSTs approvedDurationMinutes and optional decisionNote to approve", async () => {
    const approved = makeRequest({
      status: "approved",
      effectiveStatus: "active",
      approvedDurationMinutes: 240,
    });
    mockApiClient.mockResolvedValueOnce(approved);
    mockApiClient.mockResolvedValueOnce(approved);

    await approveQueryAccessRequest(42);
    expect(mockApiClient).toHaveBeenNthCalledWith(
      1,
      "/query-access-requests/42/approve",
      {
        method: "POST",
        body: "{}",
      },
    );

    await approveQueryAccessRequest(42, {
      approvedDurationMinutes: 240,
      decisionNote: "  Approved for incident  ",
    });
    expect(mockApiClient).toHaveBeenNthCalledWith(
      2,
      "/query-access-requests/42/approve",
      {
        method: "POST",
        body: JSON.stringify({
          approvedDurationMinutes: 240,
          decisionNote: "Approved for incident",
        }),
      },
    );
  });

  it("POSTs bounded decisionNote to reject and optional decisionNote to revoke", async () => {
    mockApiClient.mockResolvedValueOnce(
      makeRequest({ status: "rejected", effectiveStatus: "rejected" }),
    );
    await rejectQueryAccessRequest(42, {
      decisionNote: `  ${"x".repeat(MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH + 20)}  `,
    });
    const [rejectPath, rejectInit] = mockApiClient.mock.calls[0]!;
    expect(rejectPath).toBe("/query-access-requests/42/reject");
    const rejectBody = JSON.parse((rejectInit as RequestInit).body as string) as {
      decisionNote: string;
    };
    expect(Array.from(rejectBody.decisionNote)).toHaveLength(
      MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH,
    );

    mockApiClient.mockResolvedValueOnce(
      makeRequest({ status: "revoked", effectiveStatus: "revoked" }),
    );
    await revokeQueryAccessRequest(42, { decisionNote: "   " });
    expect(mockApiClient).toHaveBeenNthCalledWith(
      2,
      "/query-access-requests/42/revoke",
      {
        method: "POST",
        body: "{}",
      },
    );

    mockApiClient.mockResolvedValueOnce(
      makeRequest({ status: "revoked", effectiveStatus: "revoked" }),
    );
    await revokeQueryAccessRequest(42, { decisionNote: "Incident closed" });
    expect(mockApiClient).toHaveBeenNthCalledWith(
      3,
      "/query-access-requests/42/revoke",
      {
        method: "POST",
        body: JSON.stringify({ decisionNote: "Incident closed" }),
      },
    );
  });

  it("propagates ApiError unchanged including self_approval_forbidden", async () => {
    const selfApproval = new ApiError(
      403,
      "requester cannot approve own request",
      undefined,
      "self_approval_forbidden",
    );
    mockApiClient.mockRejectedValueOnce(selfApproval);

    await expect(approveQueryAccessRequest(42)).rejects.toBe(selfApproval);
  });

  it("POSTs disclosure_reveal preserving verbatim quoted identifiers (including spaces) and explicit empty schemaName", async () => {
    const created = makeRequest({
      id: 77,
      kind: "disclosure_reveal",
      databaseName: " app ",
      schemaName: " public ",
      objectName: " customers ",
      columnName: " phone ",
      requestedDurationMinutes: 30,
    });
    mockApiClient.mockResolvedValueOnce(created);

    const res = await createQueryAccessRequest({
      targetResourceId: 22,
      kind: "disclosure_reveal",
      databaseName: " app ",
      schemaName: " public ",
      objectName: " customers ",
      columnName: " phone ",
      reason: "  Verify customer callback number for incident #99  ",
      requestedDurationMinutes: 30,
    });
    expect(res).toBe(created);
    const [path, init] = mockApiClient.mock.calls[0]!;
    expect(path).toBe("/query-access-requests");
    expect((init as RequestInit).method).toBe("POST");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      targetResourceId: 22,
      kind: "disclosure_reveal",
      databaseName: " app ",
      schemaName: " public ",
      objectName: " customers ",
      columnName: " phone ",
      reason: "Verify customer callback number for incident #99",
      requestedDurationMinutes: 30,
    });

    // MySQL/TiDB disclosure_reveal sends explicit empty string for schemaName
    mockApiClient.mockResolvedValueOnce(
      makeRequest({
        id: 78,
        kind: "disclosure_reveal",
        databaseName: "archive",
        schemaName: "",
        objectName: "customers",
        columnName: "email",
        requestedDurationMinutes: 15,
      }),
    );
    await createQueryAccessRequest({
      targetResourceId: 22,
      kind: "disclosure_reveal",
      databaseName: "archive",
      objectName: "customers",
      columnName: "email",
      reason: "Audit cross-DB email",
      requestedDurationMinutes: 15,
    });
    const [, secondInit] = mockApiClient.mock.calls[1]!;
    expect(JSON.parse((secondInit as RequestInit).body as string)).toEqual({
      targetResourceId: 22,
      kind: "disclosure_reveal",
      databaseName: "archive",
      schemaName: "",
      objectName: "customers",
      columnName: "email",
      reason: "Audit cross-DB email",
      requestedDurationMinutes: 15,
    });
  });
});
