import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/services/api-client")>(
    "@/services/api-client",
  );
  return { ...actual, apiClient: vi.fn() };
});

import { apiClient } from "@/services/api-client";
import {
  createDBDiagnosticCredential,
  createDBDiagnosticTarget,
  dbDiagnosticsQueryKeys,
  deleteDBDiagnosticCredential,
  deleteDBDiagnosticTarget,
  executeDatabaseRemediation,
  getDatabaseDiagnosticsHistory,
  getDatabaseDiagnosticsOverview,
  listDatabaseRemediations,
  listDBDiagnosticCredentials,
  listDBDiagnosticTargets,
  testDBDiagnosticCredential,
  updateDBDiagnosticCredential,
  updateDBDiagnosticTarget,
} from "@/services/db-diagnostics";
import {
  DEFAULT_DB_DIAG_THRESHOLDS,
  getRemediationActionsForEngine,
  isHardTerminationAction,
  isSupportedDBDiagEngine,
} from "@/types/db-diagnostics";

const mockApiClient = vi.mocked(apiClient);

describe("v1.8.0 services/db-diagnostics", () => {
  beforeEach(() => {
    mockApiClient.mockReset();
  });

  it("isolates per-target query keys so switching databases never shares handles", () => {
    expect(dbDiagnosticsQueryKeys.overview(10)).not.toEqual(
      dbDiagnosticsQueryKeys.overview(20),
    );
    expect(dbDiagnosticsQueryKeys.history(10, 1, 20)).not.toEqual(
      dbDiagnosticsQueryKeys.history(20, 1, 20),
    );
    expect(dbDiagnosticsQueryKeys.remediations(10, 1, 20)).not.toEqual(
      dbDiagnosticsQueryKeys.remediations(20, 1, 20),
    );
  });

  it("handles admin credential CRUD and capability probe calls", async () => {
    const controller = new AbortController();
    mockApiClient.mockResolvedValueOnce({ items: [] });
    await listDBDiagnosticCredentials({ signal: controller.signal });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-credentials",
      { signal: controller.signal },
    );

    mockApiClient.mockResolvedValueOnce({ id: 5, name: "prod-ro" });
    await createDBDiagnosticCredential({
      name: "prod-ro",
      engine: "mysql",
      credentialKind: "diagnostic_ro",
      dsn: "ro:pw@tcp(10.0.0.5:3306)/?tls=true",
    });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-credentials",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          name: "prod-ro",
          engine: "mysql",
          credentialKind: "diagnostic_ro",
          dsn: "ro:pw@tcp(10.0.0.5:3306)/?tls=true",
        }),
      }),
    );

    mockApiClient.mockResolvedValueOnce({ id: 5, version: 2 });
    await updateDBDiagnosticCredential(5, {
      name: "prod-ro-v2",
      expectedVersion: 1,
    });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-credentials/5",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ name: "prod-ro-v2", expectedVersion: 1 }),
      }),
    );

    mockApiClient.mockResolvedValueOnce({ credentialId: 5, reachable: true });
    await testDBDiagnosticCredential(5);
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-credentials/5/test",
      { method: "POST" },
    );

    mockApiClient.mockResolvedValueOnce(undefined);
    await deleteDBDiagnosticCredential(5);
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-credentials/5",
      { method: "DELETE" },
    );
  });

  it("handles admin target CRUD with strict 10-field thresholds and rebindEndpoint", async () => {
    mockApiClient.mockResolvedValueOnce({ items: [] });
    await listDBDiagnosticTargets();
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-targets",
      undefined,
    );

    mockApiClient.mockResolvedValueOnce({ id: 9, resourceId: 42 });
    await createDBDiagnosticTarget({
      resourceId: 42,
      engine: "postgresql",
      diagCredentialId: 5,
      remediationCredentialId: 6,
      thresholds: DEFAULT_DB_DIAG_THRESHOLDS,
      autoIncidentEnabled: true,
      enabled: true,
    });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-targets",
      expect.objectContaining({ method: "POST" }),
    );

    mockApiClient.mockResolvedValueOnce({ id: 9, targetGeneration: 2 });
    await updateDBDiagnosticTarget(9, {
      rebindEndpoint: true,
      expectedVersion: 1,
    });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-targets/9",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ rebindEndpoint: true, expectedVersion: 1 }),
      }),
    );

    mockApiClient.mockResolvedValueOnce(undefined);
    await deleteDBDiagnosticTarget(9);
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/db-diagnostic-targets/9",
      { method: "DELETE" },
    );
  });

  it("reads overview, history, remediations, and executes governed remediation with opaque session IDs", async () => {
    const controller = new AbortController();
    const tidbSessionId = "18446744073709551615";
    mockApiClient.mockResolvedValueOnce({
      resourceId: 42,
      locks: { sessions: [{ sessionId: tidbSessionId }] },
    });
    const overview = await getDatabaseDiagnosticsOverview(42, {
      signal: controller.signal,
    });
    expect(overview.locks.sessions[0]?.sessionId).toBe(tidbSessionId);
    expect(mockApiClient).toHaveBeenCalledWith(
      "/databases/42/diagnostics/overview",
      { signal: controller.signal },
    );

    mockApiClient.mockResolvedValueOnce({ items: [] });
    await getDatabaseDiagnosticsHistory(
      42,
      { page: 2, pageSize: 25 },
      { signal: controller.signal },
    );
    expect(mockApiClient).toHaveBeenCalledWith(
      "/databases/42/diagnostics/history?page=2&pageSize=25",
      { signal: controller.signal },
    );

    mockApiClient.mockResolvedValueOnce({ items: [] });
    await listDatabaseRemediations(42, { page: 1, pageSize: 20 });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/databases/42/remediations?page=1&pageSize=20",
      undefined,
    );

    mockApiClient.mockResolvedValueOnce({ id: 99, status: "delivered" });
    await executeDatabaseRemediation(42, {
      actionKind: "tidb_kill_query",
      observationHandle: "sealed-handle-v1",
      reason: "Cancel runaway report query blocking checkout",
      idempotencyKey: "rem-42-abc",
      totpCode: "123456",
    });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/databases/42/remediations",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          actionKind: "tidb_kill_query",
          observationHandle: "sealed-handle-v1",
          reason: "Cancel runaway report query blocking checkout",
          idempotencyKey: "rem-42-abc",
          totpCode: "123456",
        }),
      }),
    );
  });

  it("rejects non-positive or unsafe resource/credential/target IDs before hitting apiClient", () => {
    expect(() => getDatabaseDiagnosticsOverview(0)).toThrow(
      /positive safe integer/i,
    );
    expect(() => deleteDBDiagnosticCredential(-1)).toThrow(
      /positive safe integer/i,
    );
    expect(() =>
      updateDBDiagnosticTarget(Number.MAX_SAFE_INTEGER + 1, { enabled: false }),
    ).toThrow(/positive safe integer/i);
    expect(mockApiClient).not.toHaveBeenCalled();
  });

  it("maps supported engines and engine-specific remediation action kinds accurately", () => {
    expect(isSupportedDBDiagEngine("mysql")).toBe(true);
    expect(isSupportedDBDiagEngine("tidb")).toBe(true);
    expect(isSupportedDBDiagEngine("postgresql")).toBe(true);
    expect(isSupportedDBDiagEngine("redis")).toBe(false);
    expect(isSupportedDBDiagEngine("clickhouse")).toBe(false);

    expect(getRemediationActionsForEngine("mysql")).toEqual({
      soft: "mysql_kill_query",
      hard: "mysql_kill_connection",
    });
    expect(getRemediationActionsForEngine("tidb")).toEqual({
      soft: "tidb_kill_query",
      hard: "tidb_kill_connection",
    });
    expect(getRemediationActionsForEngine("postgresql")).toEqual({
      soft: "pg_cancel_backend",
      hard: "pg_terminate_backend",
    });
    expect(isHardTerminationAction("pg_terminate_backend")).toBe(true);
    expect(isHardTerminationAction("pg_cancel_backend")).toBe(false);
  });
});
