import { afterEach, describe, expect, it, vi } from "vitest";

import { lintChangeSql } from "@/services/change-sql-prechecks";
import {
  getSQLAuditRules,
  resetSQLAuditRules,
  updateSQLAuditRules,
} from "@/services/sql-audit-rules";

describe("v1.14.0 SQL audit rule engine service contracts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls GET /sql-audit-rules, PUT /admin/sql-audit-rules, and POST /admin/sql-audit-rules/reset with exact payloads", async () => {
    const policyPayload = {
      environmentId: 2,
      environmentName: "Production",
      isGlobalDefault: false,
      rules: [],
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...policyPayload, environmentId: 0, isGlobalDefault: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(policyPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(policyPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(policyPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    await getSQLAuditRules();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/proxy/sql-audit-rules?environmentId=0",
    );

    const controller = new AbortController();
    await getSQLAuditRules(2, { signal: controller.signal });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "/api/proxy/sql-audit-rules?environmentId=2",
    );
    expect(fetchMock.mock.calls[1]?.[1]?.signal).toBe(controller.signal);

    await updateSQLAuditRules({
      environmentId: 2,
      rules: [
        {
          ruleCode: "DDL_REQUIRE_PRIMARY_KEY",
          enabled: true,
          severity: "critical",
          thresholdInt: null,
        },
        {
          ruleCode: "DDL_MAX_INDEXES_PER_TABLE",
          enabled: true,
          severity: "high",
          thresholdInt: 5,
        },
      ],
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/proxy/admin/sql-audit-rules");
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe("PUT");
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      environmentId: 2,
      rules: [
        {
          ruleCode: "DDL_REQUIRE_PRIMARY_KEY",
          enabled: true,
          severity: "critical",
        },
        {
          ruleCode: "DDL_MAX_INDEXES_PER_TABLE",
          enabled: true,
          severity: "high",
          thresholdInt: 5,
        },
      ],
    });

    await resetSQLAuditRules({
      environmentId: 2,
      preset: "prod_strict",
    });
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      "/api/proxy/admin/sql-audit-rules/reset",
    );
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe("POST");
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      environmentId: 2,
      preset: "prod_strict",
    });
  });

  it("passes optional environmentId to lintChangeSql only when explicitly provided", async () => {
    const lintPayload = {
      engine: "mysql",
      sqlSha256: "a".repeat(64),
      statementCount: 1,
      riskLevel: "high",
      hasCriticalFindings: false,
      findingsTruncated: false,
      findings: [],
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify(lintPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(lintPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    await lintChangeSql({ engine: "mysql", sql: "SELECT 1" });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/proxy/changes/sql-lint");
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      engine: "mysql",
      sql: "SELECT 1",
    });

    await lintChangeSql({
      engine: "postgresql",
      sql: "CREATE TABLE t (a int)",
      environmentId: 2,
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/proxy/changes/sql-lint");
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      engine: "postgresql",
      sql: "CREATE TABLE t (a int)",
      environmentId: 2,
    });
  });
});
