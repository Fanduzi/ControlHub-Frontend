import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api-client")>();
  return {
    ...actual,
    apiClient: vi.fn(),
  };
});

import { apiClient } from "@/services/api-client";
import { upsertResourceProbeConfig } from "@/services/blast-radius";
import { listExpiryRadar } from "@/services/expiry-radar";
import {
  createScheduledJob,
  deleteScheduledJob,
  getDBHealthDigestPreview,
  getScheduledJob,
  listScheduledJobRuns,
  listScheduledJobs,
  triggerScheduledJob,
  updateScheduledJob,
} from "@/services/schedules";
import {
  createIncidentStatusUpdate,
  createStatusPageComponent,
  deleteStatusPageComponent,
  getStatusOverview,
  listIncidentStatusUpdates,
  listStatusPageComponents,
  updateIncidentStatusUpdate,
  updateStatusPageComponent,
} from "@/services/status-page";

const mockApi = vi.mocked(apiClient);

describe("v1.6.0 Scheduler, Expiry Radar, Status Page & Probe targetHost API services", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls /ops/schedules CRUD, trigger, and runs endpoints with exact contracts", async () => {
    mockApi.mockResolvedValueOnce({ items: [], pageInfo: {} });
    await listScheduledJobs({
      jobKind: "tls_cert_scan",
      enabled: true,
      page: 2,
      pageSize: 50,
    });
    expect(mockApi).toHaveBeenCalledWith(
      "/ops/schedules?jobKind=tls_cert_scan&enabled=true&page=2&pageSize=50",
    );

    mockApi.mockResolvedValueOnce({ id: 7 });
    await getScheduledJob(7);
    expect(mockApi).toHaveBeenCalledWith("/ops/schedules/7");

    mockApi.mockResolvedValueOnce({ id: 7 });
    await createScheduledJob({
      name: "  Prod Health Probes ",
      description: "  Every 5 min  ",
      jobKind: "active_health_probe",
      cronExpr: " */5 * * * * ",
      timezone: "Asia/Shanghai",
      enabled: true,
      isGlobal: false,
      scopeEnvironmentId: 1,
      configJson: {
        includeDefaultTargets: true,
        timeoutSeconds: 5,
        maxTargets: 100,
      },
    });
    expect(mockApi).toHaveBeenCalledWith("/ops/schedules", {
      method: "POST",
      body: JSON.stringify({
        name: "Prod Health Probes",
        jobKind: "active_health_probe",
        cronExpr: "*/5 * * * *",
        description: "Every 5 min",
        timezone: "Asia/Shanghai",
        enabled: true,
        isGlobal: false,
        scopeEnvironmentId: 1,
        configJson: {
          includeDefaultTargets: true,
          timeoutSeconds: 5,
          maxTargets: 100,
        },
      }),
    });

    mockApi.mockResolvedValueOnce({ id: 7, version: 2 });
    await updateScheduledJob(7, { version: 1, enabled: false });
    expect(mockApi).toHaveBeenCalledWith("/ops/schedules/7", {
      method: "PATCH",
      body: JSON.stringify({ version: 1, enabled: false }),
    });

    mockApi.mockResolvedValueOnce({ jobId: 7, queued: true, claimableAt: "2026-12-12T00:00:00Z" });
    await triggerScheduledJob(7);
    expect(mockApi).toHaveBeenCalledWith("/ops/schedules/7/trigger", {
      method: "POST",
      body: JSON.stringify({}),
    });

    mockApi.mockResolvedValueOnce({ items: [], pageInfo: {} });
    await listScheduledJobRuns(7, { page: 1, pageSize: 20 });
    expect(mockApi).toHaveBeenCalledWith(
      "/ops/schedules/7/runs?page=1&pageSize=20",
    );

    mockApi.mockResolvedValueOnce(undefined);
    await deleteScheduledJob(7);
    expect(mockApi).toHaveBeenCalledWith("/ops/schedules/7", {
      method: "DELETE",
    });

    const controller = new AbortController();
    mockApi.mockResolvedValueOnce({ generatedAt: "2026-12-17T09:00:00Z" });
    await getDBHealthDigestPreview();
    expect(mockApi).toHaveBeenCalledWith("/ops/db-health-digest/preview");

    mockApi.mockResolvedValueOnce({ generatedAt: "2026-12-17T09:00:00Z" });
    await getDBHealthDigestPreview({ signal: controller.signal });
    expect(mockApi).toHaveBeenCalledWith("/ops/db-health-digest/preview", {
      signal: controller.signal,
    });
  });

  it("queries /ops/expiry-radar with optional filters and AbortSignal", async () => {
    const controller = new AbortController();
    mockApi.mockResolvedValueOnce({ summary: {}, items: [], pageInfo: {} });
    await listExpiryRadar(
      {
        itemKind: "tls_cert",
        bucket: "7d",
        environmentId: 2,
        horizonDays: 60,
        page: 1,
        pageSize: 20,
      },
      { signal: controller.signal },
    );
    expect(mockApi).toHaveBeenCalledWith(
      "/ops/expiry-radar?itemKind=tls_cert&bucket=7d&environmentId=2&horizonDays=60&page=1&pageSize=20",
      { signal: controller.signal },
    );
  });

  it("calls /status/overview, /admin/status-page/components*, and /incidents/{id}/status-updates*", async () => {
    mockApi.mockResolvedValueOnce({ overallStatus: "operational" });
    await getStatusOverview();
    expect(mockApi).toHaveBeenCalledWith("/status/overview");

    mockApi.mockResolvedValueOnce({ items: [] });
    await listStatusPageComponents();
    expect(mockApi).toHaveBeenCalledWith("/admin/status-page/components");

    mockApi.mockResolvedValueOnce({ id: 3 });
    await createStatusPageComponent({
      resourceId: 42,
      displayName: "  Checkout API ",
      componentGroup: "  Core Services ",
      description: "  Order checkout pipeline ",
      displayOrder: 10,
      isPublished: true,
    });
    expect(mockApi).toHaveBeenCalledWith("/admin/status-page/components", {
      method: "POST",
      body: JSON.stringify({
        resourceId: 42,
        displayName: "Checkout API",
        componentGroup: "Core Services",
        description: "Order checkout pipeline",
        displayOrder: 10,
        isPublished: true,
      }),
    });

    mockApi.mockResolvedValueOnce({ id: 3, isPublished: false });
    await updateStatusPageComponent(3, { isPublished: false });
    expect(mockApi).toHaveBeenCalledWith("/admin/status-page/components/3", {
      method: "PATCH",
      body: JSON.stringify({ isPublished: false }),
    });

    mockApi.mockResolvedValueOnce(undefined);
    await deleteStatusPageComponent(3);
    expect(mockApi).toHaveBeenCalledWith("/admin/status-page/components/3", {
      method: "DELETE",
    });

    mockApi.mockResolvedValueOnce({ items: [] });
    await listIncidentStatusUpdates(99);
    expect(mockApi).toHaveBeenCalledWith("/incidents/99/status-updates");

    mockApi.mockResolvedValueOnce({ id: 5 });
    await createIncidentStatusUpdate(99, {
      statusPhase: "investigating",
      impactLevel: "major",
      headline: "  Elevated checkout errors ",
      message: "  Investigating upstream timeouts ",
      isPublished: true,
    });
    expect(mockApi).toHaveBeenCalledWith("/incidents/99/status-updates", {
      method: "POST",
      body: JSON.stringify({
        statusPhase: "investigating",
        impactLevel: "major",
        headline: "Elevated checkout errors",
        message: "Investigating upstream timeouts",
        isPublished: true,
      }),
    });

    mockApi.mockResolvedValueOnce({ id: 5, isPublished: false });
    await updateIncidentStatusUpdate(99, 5, { isPublished: false });
    expect(mockApi).toHaveBeenCalledWith("/incidents/99/status-updates/5", {
      method: "PATCH",
      body: JSON.stringify({ isPublished: false }),
    });
  });

  it("includes trimmed targetHost on PUT /resources/{id}/probe-config when provided", async () => {
    mockApi.mockResolvedValueOnce({ resourceId: 12, protocol: "https" });
    await upsertResourceProbeConfig(12, {
      protocol: "https",
      port: 443,
      path: "/healthz",
      expectedStatus: 200,
      tlsServerName: "api.example.com",
      targetHost: "  api.example.com  ",
      enabled: true,
    });
    expect(mockApi).toHaveBeenCalledWith("/resources/12/probe-config", {
      method: "PUT",
      body: JSON.stringify({
        protocol: "https",
        port: 443,
        path: "/healthz",
        expectedStatus: 200,
        tlsServerName: "api.example.com",
        targetHost: "api.example.com",
        enabled: true,
      }),
    });
  });
});
