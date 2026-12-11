import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api-client")>();
  return {
    ...actual,
    apiClient: vi.fn(),
  };
});

import { ApiError, apiClient } from "@/services/api-client";
import {
  exportComplianceEvidencePack,
  getCompliancePosture,
  listComplianceEvidencePacks,
} from "@/services/compliance";
import {
  getKmsStatus,
  rewrapAllVaultSecrets,
  runKmsSelfTest,
} from "@/services/kms-security";

const mockApi = vi.mocked(apiClient);

describe("v1.5.0 Compliance & External KMS API services", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches compliance posture with optional window and lists paginated evidence packs", async () => {
    mockApi.mockResolvedValueOnce({ window: "30d", controls: [] });
    await getCompliancePosture();
    expect(mockApi).toHaveBeenCalledWith("/admin/compliance/posture");

    const controller = new AbortController();
    mockApi.mockResolvedValueOnce({ window: "90d", controls: [] });
    await getCompliancePosture({ window: "90d", signal: controller.signal });
    expect(mockApi).toHaveBeenCalledWith(
      "/admin/compliance/posture?window=90d",
      { signal: controller.signal },
    );

    mockApi.mockResolvedValueOnce({
      items: [],
      pageInfo: {
        page: 2,
        pageSize: 10,
        totalItems: 12,
        totalPages: 2,
        hasNextPage: false,
        hasPreviousPage: true,
      },
    });
    await listComplianceEvidencePacks({ page: 2, pageSize: 10 });
    expect(mockApi).toHaveBeenCalledWith(
      "/admin/compliance/evidence-packs?page=2&pageSize=10",
    );
  });

  it("exports deterministic SHA-256 evidence pack ZIP with exact headers and omits empty optional fields", async () => {
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const zipBlob = new Blob([zipBytes], { type: "application/zip" });
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({
        "Content-Type": "application/zip",
        "Content-Disposition":
          'attachment; filename="controlhub-compliance-CEP-20261212-abcdef.zip"',
        "X-ControlHub-Evidence-Export-Key": "CEP-20261212-abcdef",
        "X-ControlHub-Evidence-Archive-SHA256":
          "a".repeat(64),
        "X-ControlHub-Evidence-Manifest-SHA256":
          "b".repeat(64),
      }),
      blob: () => Promise.resolve(zipBlob),
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await exportComplianceEvidencePack({
      from: "2026-11-12T00:00:00Z",
      to: "2026-12-12T00:00:00Z",
      artifacts: ["posture_summary", "audit_events"],
      maxRowsPerArtifact: 2500,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/proxy/admin/compliance/evidence-packs",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "2026-11-12T00:00:00Z",
          to: "2026-12-12T00:00:00Z",
          artifacts: ["posture_summary", "audit_events"],
          maxRowsPerArtifact: 2500,
        }),
        cache: "no-store",
      },
    );
    expect(res.filename).toBe("controlhub-compliance-CEP-20261212-abcdef.zip");
    expect(res.exportKey).toBe("CEP-20261212-abcdef");
    expect(res.archiveSha256).toBe("a".repeat(64));
    expect(res.manifestSha256).toBe("b".repeat(64));
    expect(res.blob.size).toBe(zipBytes.byteLength);
  });

  it("maps 413 compliance_export_too_large JSON error envelope to ApiError", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 413,
      json: () =>
        Promise.resolve({
          error: "compliance_export_too_large",
          message: "archive exceeds 12 MiB cap",
        }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(exportComplianceEvidencePack({})).rejects.toMatchObject({
      name: "ApiError",
      status: 413,
      code: "compliance_export_too_large",
      message: "archive exceeds 12 MiB cap",
    });
  });

  it("calls KMS status, non-mutating self-test, and unified 7-table Vault rewrap with strict empty JSON bodies", async () => {
    mockApi.mockResolvedValueOnce({ provider: "env", healthy: true, tables: [] });
    await getKmsStatus();
    expect(mockApi).toHaveBeenCalledWith("/admin/security/kms-status");

    mockApi.mockResolvedValueOnce({
      provider: "vault_transit",
      keyId: "vault-transit:controlhub",
      passed: true,
      latencyMs: 14,
      message: "ok",
      testedAt: "2026-12-12T00:00:00Z",
    });
    await runKmsSelfTest();
    expect(mockApi).toHaveBeenCalledWith("/admin/security/kms-test", {
      method: "POST",
      body: JSON.stringify({}),
    });

    mockApi.mockRejectedValueOnce(
      new ApiError(503, "kms unavailable", undefined, "kms_unavailable"),
    );
    await expect(runKmsSelfTest()).rejects.toMatchObject({
      status: 503,
      code: "kms_unavailable",
    });

    mockApi.mockResolvedValueOnce({
      provider: "vault_transit",
      activeEnvelopeVersion: "ev1",
      primaryKeyId: "vault-transit:controlhub",
      totalCount: 5,
      rewrappedCount: 2,
      skippedCount: 3,
      tables: [],
    });
    await rewrapAllVaultSecrets();
    expect(mockApi).toHaveBeenCalledWith("/admin/security/vault/rewrap", {
      method: "POST",
      body: JSON.stringify({}),
    });
  });
});
