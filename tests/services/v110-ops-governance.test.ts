import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", () => ({
  apiClient: vi.fn(),
}));

import { apiClient } from "@/services/api-client";
import {
  getAdminSecurityPolicy,
  getMySecurityPolicy,
  updateAdminSecurityPolicy,
} from "@/services/security-policy";
import {
  archiveAdminTeam,
  createAdminTeam,
  listAdminTeamMembers,
  listAdminTeams,
  listPublicTeams,
  removeAdminTeamMember,
  replaceAdminTeamScopes,
  updateAdminTeam,
  upsertAdminTeamMember,
} from "@/services/teams";
import { createManagedUser, updateManagedUser } from "@/services/users";
import {
  deleteWorkbookEngineConfig,
  getWorkbookEngineConfig,
  listWorkbookEngineConfigs,
  upsertWorkbookEngineConfig,
} from "@/services/workbook-engines";

const mockApiClient = vi.mocked(apiClient);

describe("v1.1.0 ops governance services", () => {
  beforeEach(() => vi.clearAllMocks());

  it("calls DB-managed workbook engine config endpoints with normalized payloads", async () => {
    const controller = new AbortController();
    await listWorkbookEngineConfigs({ signal: controller.signal });
    await getWorkbookEngineConfig(42);
    await upsertWorkbookEngineConfig(42, {
      engine: "clickhouse",
      credentialRef: "  CH_ANALYTICS_RO ",
      environmentPolicy: "non_prod_only",
      enabled: true,
      config: { address: "127.0.0.1:8123", database: "analytics", user: "ro" },
    });
    await deleteWorkbookEngineConfig(42);

    expect(mockApiClient.mock.calls).toEqual([
      ["/admin/workbook-engines", { signal: controller.signal }],
      ["/admin/workbook-engines/42"],
      [
        "/admin/workbook-engines/42",
        {
          method: "PUT",
          body: JSON.stringify({
            engine: "clickhouse",
            credentialRef: "CH_ANALYTICS_RO",
            environmentPolicy: "non_prod_only",
            enabled: true,
            config: {
              address: "127.0.0.1:8123",
              database: "analytics",
              user: "ro",
            },
          }),
        },
      ],
      ["/admin/workbook-engines/42", { method: "DELETE" }],
    ]);
  });

  it("calls public and admin teams, members, and scopes endpoints", async () => {
    await listPublicTeams();
    await listAdminTeams();
    await listAdminTeams({ includeArchived: true });
    await createAdminTeam({
      slug: "  Payments-SRE ",
      name: "  Payments SRE ",
      description: " Core billing ",
      ownerId: 3,
    });
    await updateAdminTeam(5, { name: "Billing SRE", ownerId: null });
    await listAdminTeamMembers(5);
    await upsertAdminTeamMember(5, 9, { role: "lead" });
    await removeAdminTeamMember(5, 9);
    await replaceAdminTeamScopes(5, {
      scopes: [{ environmentId: 1, ownerId: 3 }, { environmentId: 2 }],
    });
    await archiveAdminTeam(5);

    expect(mockApiClient.mock.calls).toEqual([
      ["/teams"],
      ["/admin/teams"],
      ["/admin/teams?includeArchived=true"],
      [
        "/admin/teams",
        {
          method: "POST",
          body: JSON.stringify({
            slug: "payments-sre",
            name: "Payments SRE",
            description: "Core billing",
            ownerId: 3,
          }),
        },
      ],
      [
        "/admin/teams/5",
        {
          method: "PATCH",
          body: JSON.stringify({ name: "Billing SRE", ownerId: null }),
        },
      ],
      ["/admin/teams/5/members"],
      [
        "/admin/teams/5/members/9",
        {
          method: "PUT",
          body: JSON.stringify({ role: "lead" }),
        },
      ],
      ["/admin/teams/5/members/9", { method: "DELETE" }],
      [
        "/admin/teams/5/scopes",
        {
          method: "PUT",
          body: JSON.stringify({
            scopes: [
              { environmentId: 1, ownerId: 3 },
              { environmentId: 2, ownerId: null },
            ],
          }),
        },
      ],
      ["/admin/teams/5", { method: "DELETE" }],
    ]);
  });

  it("calls security policy endpoints and user accessMode payloads", async () => {
    await getMySecurityPolicy();
    await getAdminSecurityPolicy();
    await updateAdminSecurityPolicy({
      requireMfaForAdmins: true,
      requireMfaForProductionAccess: true,
      requireMfaForAllUsers: false,
    });
    await createManagedUser({
      email: "scoped@example.com",
      displayName: "Scoped Editor",
      role: "editor",
      accessMode: "scoped",
      password: "Password123!",
    });
    await updateManagedUser(7, { accessMode: "scoped" });

    expect(mockApiClient.mock.calls).toEqual([
      ["/security-policy/me"],
      ["/admin/security-policy"],
      [
        "/admin/security-policy",
        {
          method: "PUT",
          body: JSON.stringify({
            requireMfaForAdmins: true,
            requireMfaForProductionAccess: true,
            requireMfaForAllUsers: false,
          }),
        },
      ],
      [
        "/admin/users",
        {
          method: "POST",
          body: JSON.stringify({
            email: "scoped@example.com",
            displayName: "Scoped Editor",
            role: "editor",
            accessMode: "scoped",
            password: "Password123!",
          }),
        },
      ],
      [
        "/admin/users/7",
        {
          method: "PATCH",
          body: JSON.stringify({ accessMode: "scoped" }),
        },
      ],
    ]);
  });
});
