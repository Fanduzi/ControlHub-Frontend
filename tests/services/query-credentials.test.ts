import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual("@/services/api-client");
  return {
    ...actual,
    apiClient: vi.fn(),
  };
});

import { apiClient } from "@/services/api-client";
import {
  deleteManagedCredentialSecret,
  deleteQueryCredential,
  getQueryCredential,
  listManagedCredentialSecrets,
  rewrapManagedCredentialSecrets,
  saveQueryCredential,
  testQueryConnection,
  upsertManagedCredentialSecret,
} from "@/services/query-credentials";
import * as queryCredentialsModule from "@/services/query-credentials";

const mockApiClient = vi.mocked(apiClient);

/** Safely extract the parsed JSON body from the first apiClient PUT call. */
function firstCallBody(): Record<string, unknown> {
  const call = mockApiClient.mock.calls[0];
  expect(call).toBeDefined();
  const init = call![1] as Record<string, unknown> | undefined;
  expect(init).toBeDefined();
  return JSON.parse(init!.body as string);
}

describe("getQueryCredential", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls GET /query-targets/:id/credential", async () => {
    mockApiClient.mockResolvedValueOnce({
      resourceId: 42,
      configured: false,
      engine: "mysql",
      credentialRef: "",
      enabled: false,
      environmentPolicy: "disabled",
      runtimeStatus: "missing_metadata",
      executionEligible: false,
      message: "No read-only credential reference is configured.",
    });

    await getQueryCredential(42);

    expect(mockApiClient).toHaveBeenCalledWith("/query-targets/42/credential");
  });

  it("returns the credential status response unchanged", async () => {
    const response = {
      resourceId: 42,
      configured: true,
      engine: "mysql",
      credentialRef: "ORDER_MYSQL_RO",
      enabled: true,
      environmentPolicy: "non_prod_only" as const,
      runtimeStatus: "secret_resolved" as const,
      executionEligible: true,
      message: "Read-only credential is configured and bound to this target.",
    };
    mockApiClient.mockResolvedValueOnce(response);

    await expect(getQueryCredential(42)).resolves.toEqual(response);
  });

  it("addresses a PostgreSQL connection through the ?database= selector", async () => {
    // WHY: composite (resource, database) addressing is required for
    // PostgreSQL targets — a bare request is a contract violation (400).
    mockApiClient.mockResolvedValueOnce({
      resourceId: 103,
      configured: true,
      engine: "postgresql",
      credentialRef: "PG_LAB_RO",
      enabled: true,
      environmentPolicy: "non_prod_only",
      runtimeStatus: "secret_resolved",
      executionEligible: false,
      message: "ok",
      database: "labdb",
      defaultSchema: "e2e",
    });

    await getQueryCredential(103, "labdb");

    expect(mockApiClient).toHaveBeenCalledWith(
      "/query-targets/103/credential?database=labdb",
    );
  });
});

describe("saveQueryCredential", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls PUT /query-targets/:id/credential with the correct body", async () => {
    mockApiClient.mockResolvedValueOnce({
      resourceId: 42,
      configured: true,
      engine: "mysql",
      credentialRef: "ORDER_MYSQL_RO",
      enabled: true,
      environmentPolicy: "non_prod_only",
      runtimeStatus: "secret_resolved",
      executionEligible: true,
      message: "ok",
    });

    await saveQueryCredential(42, {
      credentialRef: "ORDER_MYSQL_RO",
      enabled: true,
      environmentPolicy: "non_prod_only",
    });

    expect(mockApiClient).toHaveBeenCalledWith("/query-targets/42/credential", {
      method: "PUT",
      body: JSON.stringify({
        credentialRef: "ORDER_MYSQL_RO",
        enabled: true,
        environmentPolicy: "non_prod_only",
      }),
    });
  });

  it("includes confirmAllEnvironments when provided", async () => {
    mockApiClient.mockResolvedValueOnce({
      resourceId: 42,
      configured: true,
      engine: "mysql",
      credentialRef: "ORDER_MYSQL_RO",
      enabled: true,
      environmentPolicy: "all_environments",
      runtimeStatus: "secret_resolved",
      executionEligible: true,
      message: "ok",
    });

    await saveQueryCredential(42, {
      credentialRef: "ORDER_MYSQL_RO",
      enabled: true,
      environmentPolicy: "all_environments",
      confirmAllEnvironments: true,
    });

    const callBody = firstCallBody();
    expect(callBody.confirmAllEnvironments).toBe(true);
  });

  it("request body never contains actorUserId", async () => {
    mockApiClient.mockResolvedValueOnce({});

    await saveQueryCredential(42, {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "non_prod_only",
    });

    const callBody = firstCallBody();
    expect(callBody).not.toHaveProperty("actorUserId");
  });

  it("request body never contains dsn", async () => {
    mockApiClient.mockResolvedValueOnce({});

    await saveQueryCredential(42, {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "non_prod_only",
    });

    const callBody = firstCallBody();
    expect(callBody).not.toHaveProperty("dsn");
  });

  it("request body never contains password", async () => {
    mockApiClient.mockResolvedValueOnce({});

    await saveQueryCredential(42, {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "non_prod_only",
    });

    const callBody = firstCallBody();
    expect(callBody).not.toHaveProperty("password");
  });

  it("request body never contains host", async () => {
    mockApiClient.mockResolvedValueOnce({});

    await saveQueryCredential(42, {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "non_prod_only",
    });

    const callBody = firstCallBody();
    expect(callBody).not.toHaveProperty("host");
  });

  it("request body never contains port", async () => {
    mockApiClient.mockResolvedValueOnce({});

    await saveQueryCredential(42, {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "non_prod_only",
    });

    const callBody = firstCallBody();
    expect(callBody).not.toHaveProperty("port");
  });

  it("request body never contains engine", async () => {
    mockApiClient.mockResolvedValueOnce({});

    await saveQueryCredential(42, {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "non_prod_only",
    });

    const callBody = firstCallBody();
    expect(callBody).not.toHaveProperty("engine");
  });

  it("drops extra fields from the input object (whitelist body)", async () => {
    mockApiClient.mockResolvedValueOnce({});

    const pollutedInput = {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "non_prod_only" as const,
      actorUserId: 999,
      dsn: "mysql://root:secret@db:3306/prod",
      password: "hunter2",
      host: "db.internal",
      port: 3306,
      engine: "mysql",
      unknownField: "should not appear",
    };

    await saveQueryCredential(42, pollutedInput);

    const callBody = firstCallBody();
    // Whitelist: only these four keys may appear.
    expect(Object.keys(callBody).sort()).toEqual([
      "credentialRef",
      "enabled",
      "environmentPolicy",
    ]);
    // Explicitly verify the dangerous fields are stripped.
    expect(callBody).not.toHaveProperty("actorUserId");
    expect(callBody).not.toHaveProperty("dsn");
    expect(callBody).not.toHaveProperty("password");
    expect(callBody).not.toHaveProperty("host");
    expect(callBody).not.toHaveProperty("port");
    expect(callBody).not.toHaveProperty("engine");
    expect(callBody).not.toHaveProperty("unknownField");
  });

  it("includes confirmAllEnvironments in the whitelist body only when explicitly provided", async () => {
    mockApiClient.mockResolvedValueOnce({});

    const pollutedInput = {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "all_environments" as const,
      confirmAllEnvironments: true,
      actorUserId: 42,
      dsn: "mysql://...",
    };

    await saveQueryCredential(42, pollutedInput);

    const callBody = firstCallBody();
    expect(callBody).toHaveProperty("confirmAllEnvironments", true);
    expect(callBody).not.toHaveProperty("actorUserId");
    expect(callBody).not.toHaveProperty("dsn");
    // Only the four allowed keys.
    expect(Object.keys(callBody).sort()).toEqual([
      "confirmAllEnvironments",
      "credentialRef",
      "enabled",
      "environmentPolicy",
    ]);
  });

  it("omits confirmAllEnvironments when input does not provide it", async () => {
    mockApiClient.mockResolvedValueOnce({});

    await saveQueryCredential(42, {
      credentialRef: "TEST_REF",
      enabled: true,
      environmentPolicy: "non_prod_only",
    });

    const callBody = firstCallBody();
    expect(callBody).not.toHaveProperty("confirmAllEnvironments");
  });

  it("sends defaultSchema and the ?database= selector for PostgreSQL connections", async () => {
    // WHY: the backend requires defaultSchema as part of the composite PG
    // identity; omitting it makes the upsert a contract violation (400).
    mockApiClient.mockResolvedValueOnce({});

    await saveQueryCredential(
      103,
      {
        credentialRef: "PG_LAB_RO",
        enabled: true,
        environmentPolicy: "non_prod_only",
        defaultSchema: "e2e",
      },
      "labdb",
    );

    expect(mockApiClient).toHaveBeenCalledWith(
      "/query-targets/103/credential?database=labdb",
      {
        method: "PUT",
        body: JSON.stringify({
          credentialRef: "PG_LAB_RO",
          enabled: true,
          environmentPolicy: "non_prod_only",
          defaultSchema: "e2e",
        }),
      },
    );
  });
});

describe("deleteQueryCredential", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls DELETE /query-targets/:id/credential", async () => {
    mockApiClient.mockResolvedValueOnce(undefined);

    await deleteQueryCredential(42);

    expect(mockApiClient).toHaveBeenCalledWith("/query-targets/42/credential", {
      method: "DELETE",
    });
  });

  it("addresses a PostgreSQL connection through the ?database= selector", async () => {
    mockApiClient.mockResolvedValueOnce(undefined);

    await deleteQueryCredential(103, "labdb");

    expect(mockApiClient).toHaveBeenCalledWith(
      "/query-targets/103/credential?database=labdb",
      { method: "DELETE" },
    );
  });
});

describe("testQueryConnection", () => {
  it("tests the selected PostgreSQL database with an empty POST and abort signal", async () => {
    mockApiClient.mockClear();
    mockApiClient.mockResolvedValueOnce({ status: "authentication_failed" });
    const signal = new AbortController().signal;
    await expect(testQueryConnection(103, "lab db", signal)).resolves.toEqual({ status: "authentication_failed" });
    expect(mockApiClient).toHaveBeenCalledWith("/query-targets/103/credential/test?database=lab%20db", { method: "POST", signal });
  });
});

describe("getQueryCredentialsBatch", () => {
  it("batches unique positive target ids into one GET /query-targets/credentials request", async () => {
    mockApiClient.mockClear();
    const signal = new AbortController().signal;
    const expected = {
      items: [
        {
          resourceId: 42,
          configured: true,
          engine: "mysql",
          credentialRef: "ORDER_MYSQL_RO",
          enabled: true,
          environmentPolicy: "non_prod_only" as const,
          runtimeStatus: "secret_resolved" as const,
          executionEligible: true,
          message: "ok",
        },
      ],
    };
    mockApiClient.mockResolvedValueOnce(expected);

    const result = await queryCredentialsModule.getQueryCredentialsBatch(
      [42, 43, 42],
      { signal },
    );

    expect(result).toEqual(expected);
    expect(mockApiClient).toHaveBeenCalledTimes(1);
    expect(mockApiClient).toHaveBeenCalledWith(
      "/query-targets/credentials?targetId=42&targetId=43",
      { signal },
    );
  });

  it("returns empty items without issuing a request when ids are empty", async () => {
    mockApiClient.mockClear();
    await expect(
      queryCredentialsModule.getQueryCredentialsBatch([]),
    ).resolves.toEqual({ items: [] });
    expect(mockApiClient).not.toHaveBeenCalled();
  });
});

describe("managed credential secrets vault API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists managed credential secret metadata via GET /admin/query-credential-secrets", async () => {
    const signal = new AbortController().signal;
    const response = {
      items: [
        {
          credentialRef: "ORDER_MYSQL_RO",
          keyId: "v1",
          updatedByUserId: 1,
          rotatedAt: "2026-12-10T12:00:00Z",
          createdAt: "2026-12-10T10:00:00Z",
          updatedAt: "2026-12-10T12:00:00Z",
          hasEnvFallback: true,
        },
      ],
    };
    mockApiClient.mockResolvedValueOnce(response);

    await expect(listManagedCredentialSecrets({ signal })).resolves.toEqual(
      response,
    );
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/query-credential-secrets",
      { signal },
    );
  });

  it("stores or rotates a write-only DSN via PUT /admin/query-credential-secrets/:ref", async () => {
    const summary = {
      credentialRef: "ORDER_MYSQL_RO",
      keyId: "v1",
      updatedByUserId: 1,
      rotatedAt: "2026-12-10T12:00:00Z",
      createdAt: "2026-12-10T12:00:00Z",
      updatedAt: "2026-12-10T12:00:00Z",
      hasEnvFallback: false,
    };
    mockApiClient.mockResolvedValueOnce(summary);

    await expect(
      upsertManagedCredentialSecret(
        " ORDER_MYSQL_RO ",
        "mysql://ro:secret@db.internal:3306/orders",
      ),
    ).resolves.toEqual(summary);

    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/query-credential-secrets/ORDER_MYSQL_RO",
      {
        method: "PUT",
        body: JSON.stringify({
          dsn: "mysql://ro:secret@db.internal:3306/orders",
        }),
      },
    );
  });

  it("deletes a managed credential secret via DELETE /admin/query-credential-secrets/:ref", async () => {
    mockApiClient.mockResolvedValueOnce(undefined);

    await deleteManagedCredentialSecret(" ORDER_MYSQL_RO ");

    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/query-credential-secrets/ORDER_MYSQL_RO",
      { method: "DELETE" },
    );
  });

  it("rewraps managed credential secrets via POST /admin/query-credential-secrets/rewrap", async () => {
    const summary = {
      primaryKeyId: "k2",
      totalCount: 4,
      rewrappedCount: 3,
      skippedCount: 1,
    };
    mockApiClient.mockResolvedValueOnce(summary);

    await expect(rewrapManagedCredentialSecrets()).resolves.toEqual(summary);
    expect(mockApiClient).toHaveBeenCalledWith(
      "/admin/query-credential-secrets/rewrap",
      { method: "POST", body: JSON.stringify({}) },
    );
  });
});

describe("query-credentials module exports", () => {
  it("exports only the metadata, connection test, and write-only vault operations", () => {
    const exportedKeys = Object.keys(queryCredentialsModule).sort();
    expect(exportedKeys).toEqual([
      "deleteManagedCredentialSecret",
      "deleteQueryCredential",
      "getQueryCredential",
      "getQueryCredentialsBatch",
      "listManagedCredentialSecrets",
      "rewrapManagedCredentialSecrets",
      "saveQueryCredential",
      "testQueryConnection",
      "upsertManagedCredentialSecret",
    ]);
  });

  it("never exports a plaintext DSN or password getter", () => {
    expect(queryCredentialsModule).not.toHaveProperty("getDSN");
    expect(queryCredentialsModule).not.toHaveProperty("getPassword");
    expect(queryCredentialsModule).not.toHaveProperty("dsn");
    expect(queryCredentialsModule).not.toHaveProperty("password");
  });
});
