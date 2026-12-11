import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/compliance", () => ({
  getCompliancePosture: vi.fn(),
  listComplianceEvidencePacks: vi.fn(),
  exportComplianceEvidencePack: vi.fn(),
}));

vi.mock("@/services/kms-security", () => ({
  getKmsStatus: vi.fn(),
  runKmsSelfTest: vi.fn(),
  rewrapAllVaultSecrets: vi.fn(),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import { ComplianceCenterPage } from "@/components/settings/compliance/compliance-center-page";
import { ComplianceEntry } from "@/components/settings/compliance/compliance-entry";
import { SecurityKmsPanel } from "@/components/settings/security-kms-panel";
import { copyToClipboard } from "@/lib/clipboard";
import { AppNavigationProvider } from "@/lib/router";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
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
import type { CompliancePostureResponse } from "@/types/compliance";
import type { KmsStatusResponse } from "@/types/kms-security";

const mockGetPosture = vi.mocked(getCompliancePosture);
const mockListPacks = vi.mocked(listComplianceEvidencePacks);
const mockExportPack = vi.mocked(exportComplianceEvidencePack);
const mockGetKmsStatus = vi.mocked(getKmsStatus);
const mockRunKmsSelfTest = vi.mocked(runKmsSelfTest);
const mockRewrapAll = vi.mocked(rewrapAllVaultSecrets);
const mockCopy = vi.mocked(copyToClipboard);

const SAMPLE_POSTURE: CompliancePostureResponse = {
  window: "30d",
  windowFrom: "2026-11-12T00:00:00Z",
  windowTo: "2026-12-12T00:00:00Z",
  generatedAt: "2026-12-12T10:00:00Z",
  attestationNote:
    "Point-in-time technical control posture computed from live ControlHub database state. This is factual operational evidence, not an external SOC2 or ISO/IEC 27001 auditor attestation.",
  summary: {
    passed: 4,
    warned: 2,
    failed: 1,
    insufficientData: 3,
    total: 10,
  },
  controls: [
    {
      id: "mfa_policy_and_enrollment",
      title: "MFA Policy & Administrator Enrollment",
      frameworkRefs: ["SOC2 CC6.1", "ISO27001 A.5.17"],
      status: "fail",
      summary: "0/2 active admins enrolled in TOTP MFA (requireMfaForAdmins=false)",
      evidence: { activeAdmins: 2, enrolledActiveAdmins: 0, requireMfaForAdmins: false },
    },
    {
      id: "password_hash_hygiene",
      title: "Password Hash Hygiene (Argon2id)",
      frameworkRefs: ["SOC2 CC6.1", "ISO27001 A.8.5"],
      status: "pass",
      summary: "All active operator accounts use Argon2id password hashing",
      evidence: { activeUsers: 4, legacyPasswordHashUsers: 0 },
    },
    {
      id: "rbac_and_machine_hygiene",
      title: "RBAC Scope & Machine Credential Hygiene",
      frameworkRefs: ["SOC2 CC6.2", "ISO27001 A.5.15"],
      status: "pass",
      summary: "RBAC role distribution and machine credential expiration bounds are healthy",
      evidence: { activeAdmins: 2, activeEditors: 2, noExpiryMachineCredentials: 0 },
    },
    {
      id: "vault_encryption_hygiene",
      title: "Vault & External KMS Encryption Hygiene",
      frameworkRefs: ["SOC2 CC6.7", "ISO27001 A.8.24"],
      status: "warn",
      summary: "provider=env derivedFallback=true legacySecrets=1/7 across 7 secret tables",
      evidence: {
        kmsProvider: "env",
        derivedFallback: true,
        totalSecrets: 7,
        totalLegacySecrets: 1,
        tables: [
          { table: "governance_webhooks", totalCount: 2, primaryCount: 1, legacyCount: 1 },
        ],
      },
    },
    {
      id: "governed_query_access",
      title: "Governed Production Query Access & Disclosure",
      frameworkRefs: ["SOC2 CC6.3", "ISO27001 A.8.12"],
      status: "insufficient_data",
      summary: "No active production query targets or query access requests in the selected window",
      evidence: { productionQueryTargets: 0, disclosurePolicyCount: 0 },
    },
    {
      id: "audit_durability",
      title: "Audit Log Durability & Export Integrity",
      frameworkRefs: ["SOC2 CC7.2", "ISO27001 A.8.15"],
      status: "pass",
      summary: "42 audit event(s) persisted in window with zero persistence failures",
      evidence: { auditEventsInWindow: 42, authAuditPersistenceFailures: 0 },
    },
    {
      id: "incident_response_governance",
      title: "Incident Response & Postmortem Governance",
      frameworkRefs: ["SOC2 CC7.3", "ISO27001 A.5.24"],
      status: "insufficient_data",
      summary: "No incidents, on-call schedules, or escalation policies present to evaluate",
      evidence: { incidentsInWindow: 0 },
    },
    {
      id: "service_slo_coverage",
      title: "Production Service SLO Coverage",
      frameworkRefs: ["SOC2 CC7.4", "ISO27001 A.8.16"],
      status: "warn",
      summary: "1/2 active production service(s) covered by active SLOs",
      evidence: { activeProductionServices: 2, coveredProductionServicesBySlo: 1 },
    },
    {
      id: "change_and_runbook_governance",
      title: "Change Approval, Freeze & Runbook Governance",
      frameworkRefs: ["SOC2 CC8.1", "ISO27001 A.8.32"],
      status: "pass",
      summary: "Change approvals and governed runbook executions show zero integrity violations or stale leases",
      evidence: { changesInWindow: 3, selfApprovedChanges: 0 },
    },
    {
      id: "external_integration_hardening",
      title: "External Integration Cryptographic & Scope Hardening",
      frameworkRefs: ["SOC2 CC6.6", "ISO27001 A.8.20"],
      status: "insufficient_data",
      summary: "No active external alert, IM callback, CI/CD, or governance webhook integrations configured",
      evidence: { activeWebhooks: 0 },
    },
  ],
};

const SAMPLE_KMS_STATUS: KmsStatusResponse = {
  provider: "vault_transit",
  activeEnvelopeVersion: "ev1",
  primaryKeyId: "vault-transit:controlhub-primary",
  derivedFallback: true,
  localLegacyKeyCount: 1,
  unwrapCacheTtlSeconds: 60,
  healthy: true,
  keyVersion: "v3",
  keyState: "Enabled",
  healthLatencyMs: 9,
  healthMessage: "Vault Transit key ready",
  checkedAt: "2026-12-12T10:05:00Z",
  totalSecrets: 11,
  totalLegacySecrets: 2,
  tables: [
    { table: "query_credential_secrets", totalCount: 3, primaryCount: 2, legacyCount: 1 },
    { table: "governance_webhooks", totalCount: 2, primaryCount: 1, legacyCount: 1 },
    { table: "user_mfa_totp", totalCount: 2, primaryCount: 2, legacyCount: 0 },
    { table: "alert_integrations", totalCount: 1, primaryCount: 1, legacyCount: 0 },
    { table: "runbook_targets", totalCount: 1, primaryCount: 1, legacyCount: 0 },
    { table: "im_callback_configs", totalCount: 1, primaryCount: 1, legacyCount: 0 },
    { table: "ci_integrations", totalCount: 1, primaryCount: 1, legacyCount: 0 },
  ],
};

function stubSession(role: "admin" | "editor" | "viewer") {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/operator-session")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              email: `${role}@controlhub.local`,
              displayName: role,
              role,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (url.includes("/security-policy/me")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              mfaRequired: false,
              mfaEnrolled: true,
              mfaEnrollmentRequired: false,
              appliesToLocalPasswordLogins: true,
              policy: {
                requireMfaForAdmins: false,
                requireMfaForProductionAccess: false,
                requireMfaForAllUsers: false,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    }),
  );
}

function renderWithProviders(ui: React.ReactElement, role: "admin" | "editor" | "viewer" = "admin") {
  stubSession(role);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <IntlProvider locale="en" messages={enMessages}>
        <MemoryRouter>
          <AppNavigationProvider>
            <OperatorSessionProvider>{ui}</OperatorSessionProvider>
          </AppNavigationProvider>
        </MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("v1.5.0 Compliance Audit Center & External KMS Security UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("enforces non-admin RBAC boundary on ComplianceEntry and ComplianceCenterPage without firing admin APIs", async () => {
    renderWithProviders(
      <>
        <ComplianceEntry />
        <ComplianceCenterPage />
      </>,
      "editor",
    );

    await expect(
      screen.findByTestId("settings-compliance-non-admin"),
    ).resolves.toBeVisible();
    expect(screen.queryByTestId("settings-compliance-link")).not.toBeInTheDocument();
    await expect(
      screen.findByTestId("compliance-center-restricted"),
    ).resolves.toBeVisible();
    expect(mockGetPosture).not.toHaveBeenCalled();
    expect(mockListPacks).not.toHaveBeenCalled();
  });

  it("renders all 10 honest posture controls (pass/warn/fail/insufficient_data), framework refs, and zero fake percentage scores", async () => {
    mockGetPosture.mockResolvedValue(SAMPLE_POSTURE);
    mockListPacks.mockResolvedValue({
      items: [],
      pageInfo: {
        page: 1,
        pageSize: 10,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    const user = userEvent.setup();
    renderWithProviders(<ComplianceCenterPage />, "admin");

    await expect(
      screen.findByTestId("compliance-controls-matrix"),
    ).resolves.toBeVisible();

    expect(screen.getByTestId("compliance-summary-total")).toHaveTextContent("10");
    expect(screen.getByTestId("compliance-summary-passed")).toHaveTextContent("4");
    expect(screen.getByTestId("compliance-summary-warned")).toHaveTextContent("2");
    expect(screen.getByTestId("compliance-summary-failed")).toHaveTextContent("1");
    expect(screen.getByTestId("compliance-summary-insufficient")).toHaveTextContent("3");

    expect(screen.getByTestId("compliance-control-mfa_policy_and_enrollment")).toHaveAttribute(
      "data-status",
      "fail",
    );
    expect(screen.getByTestId("compliance-control-vault_encryption_hygiene")).toHaveAttribute(
      "data-status",
      "warn",
    );
    expect(screen.getByTestId("compliance-control-password_hash_hygiene")).toHaveAttribute(
      "data-status",
      "pass",
    );
    expect(screen.getByTestId("compliance-control-governed_query_access")).toHaveAttribute(
      "data-status",
      "insufficient_data",
    );

    // Verify SOC2 CC6/CC7/CC8 & ISO27001 A.5/A.8 framework refs render
    const matrix = screen.getByTestId("compliance-controls-matrix");
    expect(matrix).toHaveTextContent("SOC2 CC6.1");
    expect(matrix).toHaveTextContent("SOC2 CC7.2");
    expect(matrix).toHaveTextContent("SOC2 CC8.1");
    expect(matrix).toHaveTextContent("ISO27001 A.5.17");
    expect(matrix).toHaveTextContent("ISO27001 A.8.12");
    expect(matrix.textContent).not.toContain("100%");

    // Expand evidence metrics including nested tables without raw [object Object]
    await user.click(
      screen.getByTestId("compliance-control-toggle-vault_encryption_hygiene"),
    );
    const evidence = screen.getByTestId(
      "compliance-control-evidence-vault_encryption_hygiene",
    );
    expect(evidence).toHaveTextContent("governance_webhooks");
    expect(evidence).not.toHaveTextContent("[object Object]");

    // Switching rolling window refetches posture with ?window=7d
    await user.click(screen.getByTestId("compliance-window-7d"));
    await waitFor(() => {
      expect(mockGetPosture).toHaveBeenCalledWith(
        expect.objectContaining({ window: "7d" }),
      );
    });
  });

  it("downloads deterministic SHA-256 ZIP with URL.revokeObjectURL cleanup, displays/copies hashes, refreshes ledger, and handles 413 too large", async () => {
    const archiveSha = "a1b2c3d4".repeat(8);
    const manifestSha = "f0e1d2c3".repeat(8);

    mockGetPosture.mockResolvedValue(SAMPLE_POSTURE);
    mockListPacks
      .mockResolvedValueOnce({
        items: [],
        pageInfo: {
          page: 1,
          pageSize: 10,
          totalItems: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: 99,
            exportKey: "CEP-20261212-99aa11",
            exportedByUserId: 1,
            windowFrom: "2026-11-12T00:00:00Z",
            windowTo: "2026-12-12T00:00:00Z",
            artifacts: ["posture_summary", "audit_events"],
            maxRowsPerArtifact: 5000,
            totalRows: 52,
            truncated: false,
            archiveBytes: 4096,
            archiveSha256: archiveSha,
            manifestSha256: manifestSha,
            createdAt: "2026-12-12T10:15:00Z",
          },
        ],
        pageInfo: {
          page: 1,
          pageSize: 10,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    mockExportPack
      .mockResolvedValueOnce({
        blob: new Blob(["PK\x03\x04demo"], { type: "application/zip" }),
        filename: "controlhub-compliance-CEP-20261212-99aa11.zip",
        exportKey: "CEP-20261212-99aa11",
        archiveSha256: archiveSha,
        manifestSha256: manifestSha,
      })
      .mockRejectedValueOnce(
        new ApiError(
          413,
          "archive exceeds 12 MiB cap",
          undefined,
          "compliance_export_too_large",
        ),
      );

    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:http://localhost/test-zip");
    const revokeObjectUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    const user = userEvent.setup();
    renderWithProviders(<ComplianceCenterPage />, "admin");

    await expect(
      screen.findByTestId("compliance-export-submit"),
    ).resolves.toBeVisible();

    await user.click(screen.getByTestId("compliance-export-submit"));

    await expect(
      screen.findByTestId("compliance-export-receipt"),
    ).resolves.toBeVisible();
    expect(screen.getByTestId("compliance-receipt-export-key")).toHaveTextContent(
      "CEP-20261212-99aa11",
    );
    expect(
      screen.getByTestId("compliance-receipt-archive-sha256"),
    ).toHaveTextContent(archiveSha);
    expect(
      screen.getByTestId("compliance-receipt-manifest-sha256"),
    ).toHaveTextContent(manifestSha);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith(
      "blob:http://localhost/test-zip",
    );

    // Copy SHA-256 checksum
    await user.click(screen.getByTestId("compliance-copy-archive-sha256"));
    expect(mockCopy).toHaveBeenCalledWith(archiveSha);

    // Ledger refreshes automatically with new row
    await expect(
      screen.findByTestId("compliance-ledger-row-CEP-20261212-99aa11"),
    ).resolves.toBeVisible();

    // 413 compliance_export_too_large renders clear localized error
    await user.click(screen.getByTestId("compliance-export-submit"));
    const errBanner = await screen.findByTestId("compliance-export-error");
    expect(errBanner).toHaveTextContent("12 MiB");

    // Client-side > 90d date bound blocks invalid export cleanly
    await user.clear(screen.getByTestId("compliance-export-from"));
    await user.type(screen.getByTestId("compliance-export-from"), "2025-01-01");
    await user.click(screen.getByTestId("compliance-export-submit"));
    expect(screen.getByTestId("compliance-export-error")).toHaveTextContent(
      "90 days",
    );
    expect(mockExportPack).toHaveBeenCalledTimes(2);
  });

  it("enforces non-admin RBAC boundary on SecurityKmsPanel without firing KMS APIs", async () => {
    renderWithProviders(<SecurityKmsPanel />, "viewer");

    await expect(
      screen.findByTestId("kms-security-restricted"),
    ).resolves.toBeVisible();
    expect(screen.queryByTestId("kms-self-test-button")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kms-vault-rewrap-button")).not.toBeInTheDocument();
    expect(mockGetKmsStatus).not.toHaveBeenCalled();
  });

  it("renders External KMS status, derivedFallback warning, all 7 secret tables, Self-Test (pass & 503), and unified 7-table Vault rewrap with status refresh", async () => {
    const refreshedStatus: KmsStatusResponse = {
      ...SAMPLE_KMS_STATUS,
      derivedFallback: false,
      totalLegacySecrets: 0,
      tables: SAMPLE_KMS_STATUS.tables.map((row) => ({
        ...row,
        primaryCount: row.totalCount,
        legacyCount: 0,
      })),
    };

    mockGetKmsStatus
      .mockResolvedValueOnce(SAMPLE_KMS_STATUS)
      .mockResolvedValueOnce(refreshedStatus);

    mockRunKmsSelfTest
      .mockResolvedValueOnce({
        provider: "vault_transit",
        keyId: "vault-transit:controlhub-primary",
        passed: true,
        latencyMs: 12,
        message: "ok",
        testedAt: "2026-12-12T10:10:00Z",
      })
      .mockRejectedValueOnce(
        new ApiError(503, "kms unavailable", undefined, "kms_unavailable"),
      );

    mockRewrapAll.mockResolvedValueOnce({
      provider: "vault_transit",
      activeEnvelopeVersion: "ev1",
      primaryKeyId: "vault-transit:controlhub-primary",
      totalCount: 11,
      rewrappedCount: 2,
      skippedCount: 9,
      tables: [
        { table: "query_credential_secrets", totalCount: 3, rewrappedCount: 1, skippedCount: 2 },
        { table: "governance_webhooks", totalCount: 2, rewrappedCount: 1, skippedCount: 1 },
        { table: "user_mfa_totp", totalCount: 2, rewrappedCount: 0, skippedCount: 2 },
        { table: "alert_integrations", totalCount: 1, rewrappedCount: 0, skippedCount: 1 },
        { table: "runbook_targets", totalCount: 1, rewrappedCount: 0, skippedCount: 1 },
        { table: "im_callback_configs", totalCount: 1, rewrappedCount: 0, skippedCount: 1 },
        { table: "ci_integrations", totalCount: 1, rewrappedCount: 0, skippedCount: 1 },
      ],
    });

    const user = userEvent.setup();
    renderWithProviders(<SecurityKmsPanel />, "admin");

    await expect(
      screen.findByTestId("kms-provider-badge"),
    ).resolves.toHaveTextContent("vault_transit");
    expect(screen.getByTestId("kms-primary-key-id")).toHaveTextContent(
      "vault-transit:controlhub-primary",
    );
    expect(screen.getByTestId("kms-derived-fallback-warning")).toBeVisible();
    expect(screen.getByTestId("kms-unwrap-cache-ttl")).toHaveTextContent("60s");
    expect(screen.getByTestId("kms-health-badge")).toHaveAttribute(
      "data-healthy",
      "true",
    );

    // All 7 Vault-sealed secret tables render
    const tableContainer = screen.getByTestId("kms-secret-inventory-table");
    for (const tableName of [
      "query_credential_secrets",
      "governance_webhooks",
      "user_mfa_totp",
      "alert_integrations",
      "runbook_targets",
      "im_callback_configs",
      "ci_integrations",
    ]) {
      expect(
        within(tableContainer).getByTestId(`kms-table-row-${tableName}`),
      ).toBeVisible();
    }

    // Run KMS Self-Test (pass)
    await user.click(screen.getByTestId("kms-self-test-button"));
    const selfTestBanner = await screen.findByTestId("kms-self-test-result");
    expect(selfTestBanner).toHaveAttribute("data-passed", "true");
    expect(selfTestBanner).toHaveTextContent("12 ms");
    expect(selfTestBanner).toHaveTextContent("Non-mutating verification");

    // Run KMS Self-Test (503 kms_unavailable)
    await user.click(screen.getByTestId("kms-self-test-button"));
    await expect(
      screen.findByTestId("kms-self-test-error"),
    ).resolves.toHaveTextContent("External KMS provider is currently unavailable");

    // Rewrap All 7 Secret Tables -> confirm dialog -> per-table result + immediate status refresh
    await user.click(screen.getByTestId("kms-vault-rewrap-button"));
    await expect(
      screen.findByTestId("kms-vault-rewrap-dialog"),
    ).resolves.toBeVisible();
    await user.click(screen.getByTestId("kms-vault-rewrap-confirm"));

    const rewrapBanner = await screen.findByTestId("kms-vault-rewrap-result");
    expect(rewrapBanner).toHaveTextContent("Rewrapped 2 secret(s)");
    expect(
      within(rewrapBanner).getByTestId("kms-rewrap-table-query_credential_secrets"),
    ).toHaveTextContent("1 rewrapped / 2 skipped (3 total)");

    await waitFor(() => {
      expect(mockGetKmsStatus).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(
        screen.queryByTestId("kms-derived-fallback-warning"),
      ).not.toBeInTheDocument();
    });
  });
});
