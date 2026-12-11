import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api-client")>();
  return {
    ...actual,
    apiClient: vi.fn(),
  };
});

import { ApiError, apiClient } from "@/services/api-client";
import {
  createCIIntegration,
  deleteCIIntegration,
  listCIIntegrations,
  rewrapCIIntegrations,
  updateCIIntegration,
} from "@/services/ci-integrations";
import {
  createIMCallback,
  createIMIdentity,
  deleteIMCallback,
  deleteIMIdentity,
  listIMCallbacks,
  listIMIdentities,
  rewrapIMCallbacks,
  updateIMCallback,
} from "@/services/im-callbacks";
import {
  deletePostmortemDraft,
  getPostmortemDraft,
  promotePostmortemDraft,
  upsertPostmortemDraft,
} from "@/services/incidents";
import {
  createServiceSLO,
  deleteServiceSLO,
  listDiscoveryRuns,
  listServiceSLOs,
  updateServiceSLO,
} from "@/services/sre";

const mockApi = vi.mocked(apiClient);

describe("v1.4.0 API services (Service SLOs, Postmortem Drafts, IM Callbacks, CI Integrations)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls /ops/slos CRUD and /ops/discovery-runs?source=cloud with exact contracts", async () => {
    mockApi.mockResolvedValueOnce({ items: [], pageInfo: {} });
    await listServiceSLOs({ environmentId: 2, sliKind: "probe_availability", isActive: true });
    expect(mockApi).toHaveBeenCalledWith(
      "/ops/slos?environmentId=2&sliKind=probe_availability&isActive=true",
    );

    mockApi.mockResolvedValueOnce({ id: 7 });
    await createServiceSLO({
      resourceId: 55,
      name: "  API 99.9%  ",
      sliKind: "probe_availability",
      targetValue: 99.9,
      windowDays: 30,
    });
    expect(mockApi).toHaveBeenCalledWith("/ops/slos", {
      method: "POST",
      body: JSON.stringify({
        resourceId: 55,
        name: "API 99.9%",
        sliKind: "probe_availability",
        targetValue: 99.9,
        windowDays: 30,
      }),
    });

    mockApi.mockResolvedValueOnce({ id: 7 });
    await updateServiceSLO(7, { targetValue: 99.95, isActive: false });
    expect(mockApi).toHaveBeenCalledWith("/ops/slos/7", {
      method: "PATCH",
      body: JSON.stringify({ targetValue: 99.95, isActive: false }),
    });

    mockApi.mockResolvedValueOnce(undefined);
    await deleteServiceSLO(7);
    expect(mockApi).toHaveBeenCalledWith("/ops/slos/7", { method: "DELETE" });

    mockApi.mockResolvedValueOnce({ items: [], pageInfo: {} });
    await listDiscoveryRuns({ source: "cloud", page: 1, pageSize: 10 });
    expect(mockApi).toHaveBeenCalledWith(
      "/ops/discovery-runs?page=1&pageSize=10&source=cloud",
    );
  });

  it("maps 404 postmortem_draft_not_found to null and sends PUT/DELETE/POST promote", async () => {
    mockApi.mockRejectedValueOnce(
      new ApiError(404, "not found", undefined, "postmortem_draft_not_found"),
    );
    expect(await getPostmortemDraft(42)).toBeNull();

    mockApi.mockResolvedValueOnce({ id: 3, incidentId: 42, status: "draft" });
    await upsertPostmortemDraft(42, {
      summary: "Draft summary",
      rootCause: "Pool exhaustion",
      actionItems: "Raise limit",
    });
    expect(mockApi).toHaveBeenCalledWith("/incidents/42/postmortem-draft", {
      method: "PUT",
      body: JSON.stringify({
        summary: "Draft summary",
        rootCause: "Pool exhaustion",
        actionItems: "Raise limit",
      }),
    });

    mockApi.mockResolvedValueOnce({ incident: { id: 42 }, draft: { id: 3, status: "promoted" } });
    await promotePostmortemDraft(42);
    expect(mockApi).toHaveBeenCalledWith("/incidents/42/postmortem-draft/promote", {
      method: "POST",
      body: JSON.stringify({}),
    });

    mockApi.mockResolvedValueOnce(undefined);
    await deletePostmortemDraft(42);
    expect(mockApi).toHaveBeenCalledWith("/incidents/42/postmortem-draft", {
      method: "DELETE",
    });
  });

  it("calls /admin/im-callbacks*, /admin/im-callbacks/rewrap, and /admin/im-identities*", async () => {
    mockApi.mockResolvedValueOnce({ items: [] });
    await listIMCallbacks();
    expect(mockApi).toHaveBeenCalledWith("/admin/im-callbacks");

    mockApi.mockResolvedValueOnce({ id: 10 });
    await createIMCallback({
      name: "  Staging Slack ",
      provider: "slack",
      expectedTenantId: " T123 ",
      signingSecret: " sec-123 ",
    });
    expect(mockApi).toHaveBeenCalledWith("/admin/im-callbacks", {
      method: "POST",
      body: JSON.stringify({
        name: "Staging Slack",
        provider: "slack",
        expectedTenantId: "T123",
        signingSecret: "sec-123",
      }),
    });

    mockApi.mockResolvedValueOnce({ id: 10 });
    await updateIMCallback(10, { isActive: false, version: 2 });
    expect(mockApi).toHaveBeenCalledWith("/admin/im-callbacks/10", {
      method: "PATCH",
      body: JSON.stringify({ isActive: false, version: 2 }),
    });

    mockApi.mockResolvedValueOnce({ primaryKeyId: "k2", totalCount: 1, rewrappedCount: 1, skippedCount: 0 });
    await rewrapIMCallbacks();
    expect(mockApi).toHaveBeenCalledWith("/admin/im-callbacks/rewrap", {
      method: "POST",
      body: JSON.stringify({}),
    });

    mockApi.mockResolvedValueOnce(undefined);
    await deleteIMCallback(10);
    expect(mockApi).toHaveBeenCalledWith("/admin/im-callbacks/10", { method: "DELETE" });

    mockApi.mockResolvedValueOnce({ items: [] });
    await listIMIdentities({ provider: "feishu" });
    expect(mockApi).toHaveBeenCalledWith("/admin/im-identities?provider=feishu");

    mockApi.mockResolvedValueOnce({ id: 9 });
    await createIMIdentity({
      userId: 5,
      provider: "slack",
      externalTenantId: "T123",
      externalUserId: "U999",
      displayHandle: "@alice",
    });
    expect(mockApi).toHaveBeenCalledWith("/admin/im-identities", {
      method: "POST",
      body: JSON.stringify({
        userId: 5,
        provider: "slack",
        externalTenantId: "T123",
        externalUserId: "U999",
        displayHandle: "@alice",
      }),
    });

    mockApi.mockResolvedValueOnce(undefined);
    await deleteIMIdentity(9);
    expect(mockApi).toHaveBeenCalledWith("/admin/im-identities/9", { method: "DELETE" });
  });

  it("calls /admin/ci-integrations* and /admin/ci-integrations/rewrap", async () => {
    mockApi.mockResolvedValueOnce({ items: [] });
    await listCIIntegrations();
    expect(mockApi).toHaveBeenCalledWith("/admin/ci-integrations");

    mockApi.mockResolvedValueOnce({ integration: { id: 12 }, secret: "chci_abc" });
    await createCIIntegration({
      name: "  GH Prod  ",
      provider: "github_actions",
      allowedEnvironmentId: 2,
      allowedSourceUrlPrefix: "https://github.com/acme/",
      autoCreateIncidentOnFailure: true,
    });
    expect(mockApi).toHaveBeenCalledWith("/admin/ci-integrations", {
      method: "POST",
      body: JSON.stringify({
        name: "GH Prod",
        provider: "github_actions",
        allowedEnvironmentId: 2,
        allowedSourceUrlPrefix: "https://github.com/acme/",
        autoCreateIncidentOnFailure: true,
      }),
    });

    mockApi.mockResolvedValueOnce({ id: 12 });
    await updateCIIntegration(12, { isActive: false, version: 1 });
    expect(mockApi).toHaveBeenCalledWith("/admin/ci-integrations/12", {
      method: "PATCH",
      body: JSON.stringify({ isActive: false, version: 1 }),
    });

    mockApi.mockResolvedValueOnce({ primaryKeyId: "k2", totalCount: 1, rewrappedCount: 1, skippedCount: 0 });
    await rewrapCIIntegrations();
    expect(mockApi).toHaveBeenCalledWith("/admin/ci-integrations/rewrap", {
      method: "POST",
      body: JSON.stringify({}),
    });

    mockApi.mockResolvedValueOnce(undefined);
    await deleteCIIntegration(12);
    expect(mockApi).toHaveBeenCalledWith("/admin/ci-integrations/12", { method: "DELETE" });
  });
});
