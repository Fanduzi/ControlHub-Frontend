import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/services/api-client")>(
    "@/services/api-client",
  );
  return { ...actual, apiClient: vi.fn() };
});

import {
  normalizeCustomRangeInputToRFC3339,
  normalizeSafeInternalHref,
  toDateTimeLocalInputValue,
  validateCustomWorkloadRange,
} from "@/components/db-diagnostics/db-workload-utils";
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
import type {
  DBWorkloadAttributionResponse,
  DBWorkloadObservedOp,
  DBWorkloadOpFilter,
} from "@/types/db-diagnostics";
import type {
  IncidentForensicsRCAConclusion,
  IncidentForensicsSnapshot,
} from "@/types/incident";

const mockApiClient = vi.mocked(apiClient);

describe("v1.21.0 workload & forensics services", () => {
  beforeEach(() => {
    mockApiClient.mockReset();
  });

  it("isolates workload query keys by resourceId, targetGeneration, and filter tuple", () => {
    const k1 = dbDiagnosticsQueryKeys.workload(42, {
      targetGeneration: 1,
      window: "1h",
      op: "all",
      metric: "rows_affected",
      table: "shop_demo.orders",
    });
    const kGen2 = dbDiagnosticsQueryKeys.workload(42, {
      targetGeneration: 2,
      window: "1h",
      op: "all",
      metric: "rows_affected",
      table: "shop_demo.orders",
    });
    const kGenNull = dbDiagnosticsQueryKeys.workload(42, {
      targetGeneration: null,
      window: "1h",
      op: "all",
      metric: "rows_affected",
      table: "shop_demo.orders",
    });
    const k2 = dbDiagnosticsQueryKeys.workload(99, {
      targetGeneration: 1,
      window: "1h",
      op: "all",
      metric: "rows_affected",
      table: "shop_demo.orders",
    });
    const k3 = dbDiagnosticsQueryKeys.workload(42, {
      targetGeneration: 1,
      window: "custom",
      from: "2026-12-24T00:00:00Z",
      to: "2026-12-24T00:30:00Z",
      op: "write",
      metric: "qps",
    });
    expect(k1).not.toEqual(kGen2);
    expect(k1).not.toEqual(kGenNull);
    expect(kGen2).not.toEqual(kGenNull);
    expect(k1).not.toEqual(k2);
    expect(k1).not.toEqual(k3);
    expect(dbDiagnosticsQueryKeys.workloadPrefix(42, 1)).not.toEqual(
      dbDiagnosticsQueryKeys.workloadPrefix(42, 2),
    );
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

  // P1 #8 & P1 #10 utility tests
  it("validates custom RFC3339 workload ranges and normalizes safe internal hrefs", () => {
    expect(
      validateCustomWorkloadRange(
        "2026-12-24T00:00:00Z",
        "2026-12-24T01:00:00Z",
      ),
    ).toEqual(
      expect.objectContaining({
        ok: true,
        fromIso: "2026-12-24T00:00:00Z",
        toIso: "2026-12-24T01:00:00Z",
      }),
    );
    expect(validateCustomWorkloadRange("", "2026-12-24T01:00:00Z")).toEqual({
      ok: false,
      reason: "missing",
    });
    expect(
      validateCustomWorkloadRange("invalid", "2026-12-24T01:00:00Z"),
    ).toEqual({
      ok: false,
      reason: "invalid_timestamp",
    });
    expect(
      validateCustomWorkloadRange(
        "2026-02-31T00:00:00Z",
        "2026-03-01T00:00:00Z",
      ),
    ).toEqual({
      ok: false,
      reason: "invalid_timestamp",
    });
    expect(
      validateCustomWorkloadRange(
        "2026-12-24T02:00:00Z",
        "2026-12-24T01:00:00Z",
      ),
    ).toEqual({
      ok: false,
      reason: "invalid_order",
    });
    expect(
      validateCustomWorkloadRange(
        "2026-12-10T00:00:00Z",
        "2026-12-24T00:00:00Z",
      ),
    ).toEqual({
      ok: false,
      reason: "exceeds_max_span",
    });

    expect(normalizeSafeInternalHref("/governance-windows")).toBe(
      "/changes?tab=windows",
    );
    expect(normalizeSafeInternalHref("/governance-windows?env=prod")).toBe(
      "/changes?env=prod&tab=windows",
    );
    expect(normalizeSafeInternalHref("/changes/5")).toBe("/changes/5");
    expect(normalizeSafeInternalHref("//evil.example/path")).toBeNull();
    expect(normalizeSafeInternalHref("https://evil.example/path")).toBeNull();
    expect(normalizeSafeInternalHref("/\\evil")).toBeNull();
  });

  // New P1: UTC formatting/parsing & exact original instant preservation across DST fall-back
  it("formats and parses custom datetime-local values strictly in UTC and preserves unchanged original instants", () => {
    expect(toDateTimeLocalInputValue("2026-11-01T05:15:00Z")).toBe(
      "2026-11-01T05:15:00",
    );
    expect(toDateTimeLocalInputValue("2026-11-01T06:15:00Z")).toBe(
      "2026-11-01T06:15:00",
    );
    expect(toDateTimeLocalInputValue("2026-11-02T06:15:00Z")).toBe(
      "2026-11-02T06:15:00",
    );
    expect(toDateTimeLocalInputValue("invalid")).toBe("");

    // Unchanged values preserve exact original RFC3339 instant (including sub-seconds)
    expect(
      normalizeCustomRangeInputToRFC3339(
        "2026-11-01T06:15:00",
        "2026-11-01T06:15:00Z",
      ),
    ).toBe("2026-11-01T06:15:00Z");
    expect(
      normalizeCustomRangeInputToRFC3339(
        "2026-11-01T06:15:00",
        "2026-11-01T06:15:00.250Z",
      ),
    ).toBe("2026-11-01T06:15:00.250Z");

    // Edited datetime-local values parse strictly in UTC without local DST shift
    expect(normalizeCustomRangeInputToRFC3339("2026-11-01T05:15:00")).toBe(
      "2026-11-01T05:15:00.000Z",
    );
    expect(normalizeCustomRangeInputToRFC3339("2026-11-01T06:15:00")).toBe(
      "2026-11-01T06:15:00.000Z",
    );
    expect(normalizeCustomRangeInputToRFC3339("2026-11-02T06:15:00")).toBe(
      "2026-11-02T06:15:00.000Z",
    );
  });

  // P1 #11: Strict OpenAPI wire-type parity assertions (verified by tsc --noEmit)
  it("enforces strict OpenAPI wire-type contracts for workload and forensics payloads", () => {
    const filterOp: DBWorkloadOpFilter = "all";
    const observedOp: DBWorkloadObservedOp = "update";
    // @ts-expect-error filter-only "all" is not a valid observed op
    const badObservedAll: DBWorkloadObservedOp = "all";
    // @ts-expect-error filter-only "write" is not a valid observed op
    const badObservedWrite: DBWorkloadObservedOp = "write";
    void filterOp;
    void observedOp;
    void badObservedAll;
    void badObservedWrite;

    const mariadbWorkload: DBWorkloadAttributionResponse = {
      resourceId: 42,
      resourceName: "Legacy MariaDB",
      engine: "mariadb",
      targetGeneration: 0,
      window: "1h",
      from: "2026-12-24T00:00:00Z",
      to: "2026-12-24T01:00:00Z",
      op: "write",
      metric: "rows_affected",
      capabilityStatus: "unconfigured",
      capabilityReason: null,
      wholeInstanceRedacted: false,
      counterResetDetected: false,
      truncated: false,
      sampleCount: 0,
      latestCapturedAt: null,
      binlogIntegration: {
        configured: false,
        provider: null,
        recommendedFrom: "2026-12-24T00:00:00Z",
        recommendedTo: "2026-12-24T01:00:00Z",
        focusTable: null,
      },
      series: [
        {
          tableKey: "db.t",
          databaseName: "db",
          tableName: "t",
          dominantOp: "insert",
          totalValue: 0,
          surgeRatio: null,
          points: [],
        },
      ],
      replicationLagSeries: [],
      timelineMarkers: [
        {
          id: "m1",
          kind: "maintenance",
          occurredAt: "2026-12-24T00:30:00Z",
          title: "Window",
          severity: "info",
          status: "active",
          href: "/changes?tab=windows",
        },
      ],
      tables: [],
      replicationLagCulprits: [],
    };
    expect(mariadbWorkload.engine).toBe("mariadb");

    const rca: IncidentForensicsRCAConclusion = {
      code: "lock_blocking_chain",
      severity: "critical",
      confidence: 90,
      title: "Locks",
      summary: "Blocked",
      evidence: [],
      recommendedAction: "Inspect",
      diagnosticsPath: "/databases/42/diagnostics?tab=workload",
    };
    // @ts-expect-error closed RCA code enum rejects unknown string
    const badRcaCode: IncidentForensicsRCAConclusion["code"] = "unknown_rule";
    // @ts-expect-error snapshot engine enum rejects arbitrary strings
    const badSnapshotEngine: IncidentForensicsSnapshot["engine"] = "oracle";
    // @ts-expect-error snapshot engine is required non-null
    const badNullSnapshotEngine: IncidentForensicsSnapshot["engine"] = null;
    // @ts-expect-error diagnosticsPath is required non-null
    const badNullDiagPath: IncidentForensicsRCAConclusion["diagnosticsPath"] =
      null;
    void badRcaCode;
    void badSnapshotEngine;
    void badNullSnapshotEngine;
    void badNullDiagPath;

    expect(rca.code).toBe("lock_blocking_chain");
  });
});
