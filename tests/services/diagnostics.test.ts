import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual("@/services/api-client");
  return {
    ...actual,
    apiClient: vi.fn(),
  };
});

import { ApiError, apiClient } from "@/services/api-client";
import {
  fetchSystemDiagnostics,
  fetchWorkbookEnginesDiagnostics,
} from "@/services/diagnostics";

const mockApiClient = vi.mocked(apiClient);

describe("diagnostics service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fetches /ops/workbook-engines directly", async () => {
    const payload = {
      engines: [
        {
          engine: "redis",
          mode: "multi",
          invalidFileCount: 0,
          configuredTargets: [
            {
              targetId: 101,
              environment: "Staging",
              credentialRef: "REDIS_STAGING_RO",
              capabilities: ["get", "hget"],
            },
          ],
        },
        {
          engine: "mongodb",
          mode: "disabled",
          invalidFileCount: 0,
          configuredTargets: [],
        },
        {
          engine: "clickhouse",
          mode: "single",
          invalidFileCount: 1,
          configuredTargets: [],
        },
      ],
    };
    mockApiClient.mockResolvedValueOnce(payload);

    await expect(fetchWorkbookEnginesDiagnostics()).resolves.toEqual(payload);
    expect(mockApiClient).toHaveBeenCalledWith("/ops/workbook-engines");
  });

  it("aggregates readiness, audit/evidence metrics, legacy hash count, and workbook engines", async () => {
    mockApiClient.mockImplementation(async (path: string) => {
      switch (path) {
        case "/readyz":
          throw new ApiError(503, "not ready", undefined, "service_unavailable");
        case "/ops/auth-audit-metrics":
          return {
            authAuditPersistenceFailures: 0,
            authAuditSuppressedRejections: 2,
          };
        case "/ops/query-evidence-metrics":
          return { queryEvidencePersistenceFailures: 1 };
        case "/admin/legacy-hash-count":
          return { count: 4 };
        case "/ops/workbook-engines":
          return {
            engines: [
              {
                engine: "redis",
                mode: "disabled",
                invalidFileCount: 0,
                configuredTargets: [],
              },
              {
                engine: "mongodb",
                mode: "disabled",
                invalidFileCount: 0,
                configuredTargets: [],
              },
              {
                engine: "clickhouse",
                mode: "disabled",
                invalidFileCount: 0,
                configuredTargets: [],
              },
            ],
          };
        default:
          throw new Error(`unexpected path: ${path}`);
      }
    });

    const snapshot = await fetchSystemDiagnostics();

    expect(snapshot.readiness).toEqual({
      status: "not_ready",
      reason: "service_unavailable",
    });
    expect(snapshot.legacyHashCount).toEqual({ count: 4 });
    expect(snapshot.workbookEngines?.engines).toHaveLength(3);
    expect(mockApiClient.mock.calls.map(([p]) => p)).toEqual([
      "/readyz",
      "/ops/auth-audit-metrics",
      "/ops/query-evidence-metrics",
      "/admin/legacy-hash-count",
      "/ops/workbook-engines",
    ]);
  });
});
