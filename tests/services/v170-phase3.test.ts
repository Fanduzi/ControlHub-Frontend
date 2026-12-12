import { afterEach, describe, expect, it, vi } from "vitest";

import { approveChange } from "@/services/changes";
import {
  attachChangeSqlPrecheck,
  getChangeSqlPrecheck,
  lintChangeSql,
  listChangeSqlPrechecks,
} from "@/services/change-sql-prechecks";
import {
  createTeamSqlSnippet,
  deleteTeamSqlSnippet,
  getTeamSqlSnippet,
  listTeamSqlSnippets,
  updateTeamSqlSnippet,
} from "@/services/team-sql-snippets";

describe("v1.7.0 Phase 3 API service contracts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls SQL change precheck endpoints with exact OpenAPI paths and fields", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            engine: "mysql",
            sqlSha256: "a".repeat(64),
            statementCount: 1,
            riskLevel: "high",
            hasCriticalFindings: false,
            findingsTruncated: false,
            findings: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 9,
            changeRequestId: 42,
            changeSpecSha256: "b".repeat(64),
            engine: "postgresql",
            targetResourceId: 7,
            targetEnvironmentTier: "staging",
            databaseName: "appdb",
            schemaName: "public",
            sqlText: "UPDATE t SET a = 1 WHERE id = 1",
            sqlSha256: "c".repeat(64),
            statementCount: 1,
            riskLevel: "low",
            hasCriticalFindings: false,
            findingsTruncated: false,
            findings: [],
            liveCheckStatus: "succeeded",
            impact: null,
            createdByUserId: 3,
            createdAt: "2026-12-12T00:00:00Z",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [],
            pageInfo: {
              page: 1,
              pageSize: 10,
              totalItems: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: "sql_precheck_not_found", message: "not found" }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        ),
      );

    await lintChangeSql({ engine: "mysql", sql: "SELECT 1" });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/proxy/changes/sql-lint");

    await attachChangeSqlPrecheck(42, {
      engine: "postgresql",
      sql: "UPDATE t SET a = 1 WHERE id = 1",
      targetResourceId: 7,
      database: "appdb",
      schema: "public",
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "/api/proxy/changes/42/sql-prechecks",
    );
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      engine: "postgresql",
      sql: "UPDATE t SET a = 1 WHERE id = 1",
      targetResourceId: 7,
      database: "appdb",
      schema: "public",
    });

    await listChangeSqlPrechecks(42, { page: 1, pageSize: 10 });
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      "/api/proxy/changes/42/sql-prechecks?page=1&pageSize=10",
    );

    const missing = await getChangeSqlPrecheck(42, 999);
    expect(missing).toBeNull();
  });

  it("sends acknowledgeCriticalSql and criticalPrecheckId on approveChange only when acknowledged", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: 12 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await approveChange(12, {
      approvalTtlHours: 12,
      acknowledgeCriticalSql: true,
      criticalPrecheckId: 88,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      approvalTtlHours: 12,
      acknowledgeCriticalSql: true,
      criticalPrecheckId: 88,
    });
  });

  it("calls team SQL snippet endpoints and omits owningTeamId when isGlobal is true", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [],
            pageInfo: {
              page: 1,
              pageSize: 20,
              totalItems: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 5 }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 5, version: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: "team_snippet_not_found", message: "missing" }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        ),
      );

    await listTeamSqlSnippets({
      engine: "mysql",
      teamId: 3,
      tag: "Latency",
      q: "active",
      page: 2,
      pageSize: 20,
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/proxy/query/team-snippets?engine=mysql&teamId=3&tag=latency&q=active&page=2&pageSize=20",
    );

    await createTeamSqlSnippet({
      name: "Global health",
      engineType: "mysql",
      statement: "SELECT 1",
      isGlobal: true,
      owningTeamId: 99,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      name: "Global health",
      engineType: "mysql",
      statement: "SELECT 1",
      isGlobal: true,
    });

    await updateTeamSqlSnippet(5, {
      expectedVersion: 1,
      name: "Renamed",
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/proxy/query/team-snippets/5");
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      expectedVersion: 1,
      name: "Renamed",
    });

    await deleteTeamSqlSnippet(5);
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe("DELETE");

    expect(await getTeamSqlSnippet(404)).toBeNull();
  });
});
