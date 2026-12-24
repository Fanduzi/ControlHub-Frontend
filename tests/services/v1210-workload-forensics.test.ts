import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/services/api-client")>(
    "@/services/api-client",
  );
  return { ...actual, apiClient: vi.fn() };
});

import { apiClient } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  getDatabaseWorkload,
} from "@/services/db-diagnostics";
import {
  captureIncidentForensics,
  getIncidentForensics,
  upsertPostmortemDraft,
} from "@/services/incidents";

const mockApiClient = vi.mocked(apiClient);

describe("v1.21.0 workload & forensics services", () => {
  beforeEach(() => {
    mockApiClient.mockReset();
  });

  it("isolates workload query keys by resourceId and filter tuple", () => {
    const k1 = dbDiagnosticsQueryKeys.workload(42, {
      window: "1h",
      op: "all",
      metric: "rows_affected",
      table: "shop_demo.orders",
    });
    const k2 = dbDiagnosticsQueryKeys.workload(99, {
      window: "1h",
      op: "all",
      metric: "rows_affected",
      table: "shop_demo.orders",
    });
    const k3 = dbDiagnosticsQueryKeys.workload(42, {
      window: "custom",
      from: "2026-12-24T00:00:00Z",
      to: "2026-12-24T00:30:00Z",
      op: "write",
      metric: "qps",
    });
    expect(k1).not.toEqual(k2);
    expect(k1).not.toEqual(k3);
  });

  it("builds GET /databases/{id}/workload query params cleanly and guards from/to on non-custom windows", async () => {
    const controller = new AbortController();
    mockApiClient.mockResolvedValueOnce({ resourceId: 42 });

    await getDatabaseWorkload(
      42,
      {
        window: "6h",
        from: "2026-12-24T00:00:00Z",
        to: "2026-12-24T01:00:00Z",
        op: "write",
        metric: "qps",
        table: "shop_demo.orders",
        limit: 15,
        refresh: true,
      },
      { signal: controller.signal },
    );

    expect(mockApiClient).toHaveBeenCalledWith(
      "/databases/42/workload?window=6h&op=write&metric=qps&table=shop_demo.orders&limit=15&refresh=true",
      { signal: controller.signal },
    );

    mockApiClient.mockResolvedValueOnce({ resourceId: 42 });
    await getDatabaseWorkload(42, {
      window: "custom",
      from: "2026-12-24T00:10:00Z",
      to: "2026-12-24T00:40:00Z",
      op: "update",
      metric: "latency_ms",
    });

    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/databases/42/workload?window=custom&from=2026-12-24T00%3A10%3A00Z&to=2026-12-24T00%3A40%3A00Z&op=update&metric=latency_ms",
      undefined,
    );
  });

  it("rejects non-positive resourceId on getDatabaseWorkload before hitting apiClient", () => {
    expect(() => getDatabaseWorkload(0)).toThrow(/positive safe integer/i);
    expect(() => getDatabaseWorkload(-5)).toThrow(/positive safe integer/i);
    expect(mockApiClient).not.toHaveBeenCalled();
  });

  it("calls GET /incidents/{id}/forensics (latest and snapshotId) and POST /capture", async () => {
    const controller = new AbortController();
    mockApiClient.mockResolvedValueOnce({ incidentId: 12, latest: null });
    await getIncidentForensics(12, undefined, { signal: controller.signal });
    expect(mockApiClient).toHaveBeenCalledWith("/incidents/12/forensics", {
      signal: controller.signal,
    });

    mockApiClient.mockResolvedValueOnce({ incidentId: 12, latest: { id: 101 } });
    await getIncidentForensics(12, 101);
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/incidents/12/forensics?snapshotId=101",
    );

    mockApiClient.mockResolvedValueOnce({
      snapshot: { id: 102 },
      reusedExisting: false,
      cooldownRemainingSec: 90,
    });
    await captureIncidentForensics(12, { signal: controller.signal });
    expect(mockApiClient).toHaveBeenLastCalledWith(
      "/incidents/12/forensics/capture",
      {
        method: "POST",
        body: JSON.stringify({}),
        signal: controller.signal,
      },
    );
  });

  it("passes structured evidence through upsertPostmortemDraft", async () => {
    mockApiClient.mockResolvedValueOnce({ id: 7, status: "draft" });
    await upsertPostmortemDraft(12, {
      summary: "Forensics summary",
      rootCause: "Lock blocking chain",
      actionItems: "- Add index",
      evidence: { source: "alert_auto_forensics", snapshotId: 101 },
    });
    expect(mockApiClient).toHaveBeenCalledWith(
      "/incidents/12/postmortem-draft",
      {
        method: "PUT",
        body: JSON.stringify({
          summary: "Forensics summary",
          rootCause: "Lock blocking chain",
          actionItems: "- Add index",
          evidence: { source: "alert_auto_forensics", snapshotId: 101 },
        }),
      },
    );
  });
});
