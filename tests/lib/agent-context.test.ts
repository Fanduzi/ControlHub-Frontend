import { describe, expect, it } from "vitest";

import {
  AGENT_CONTEXT_SCHEMA_V1,
  buildControlHubMcpConfigSnippet,
  buildQueryErrorContext,
  buildQueryExecutionContext,
  buildQueryExplainContext,
  buildSavedInvestigationContext,
  buildServiceInvestigationContext,
  buildTopologyContext,
  formatAgentContextPack,
} from "@/lib/agent-context";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

describe("lib/agent-context", () => {
  it("builds a compact query_error envelope with controlled error code only", () => {
    const envelope = buildQueryErrorContext({
      origin: "https://user:secret@console.example.com/query?token=leaked",
      path: "/query",
      environment: { id: 2, name: "Staging" },
      targetId: 42,
      targetName: "orders-pg",
      engine: "postgresql",
      database: "orders",
      schema: "public",
      errorCode: "query_timeout",
      templateMode: true,
      ...({
        errorMessage: "FATAL: password authentication failed for dsn postgres://admin:pw@db",
        parameterValues: { customer_secret: "ssn-123" },
        statement: "SELECT * FROM secrets WHERE token = 'chmp_abc'",
      } as Record<string, unknown>),
    });

    expect(envelope).toEqual({
      schema: AGENT_CONTEXT_SCHEMA_V1,
      kind: "query_error",
      origin: "https://console.example.com",
      path: "/query",
      environment: { id: 2, name: "Staging" },
      subject: {
        targetId: 42,
        targetName: "orders-pg",
        engine: "postgresql",
        database: "orders",
        schema: "public",
        errorCode: "query_timeout",
        templateMode: true,
      },
      recommendedMcpTools: ["describe_table", "explain_query", "run_readonly_query"],
    });

    const serialized = JSON.stringify(envelope);
    expect(serialized).not.toContain("password");
    expect(serialized).not.toContain("ssn-123");
    expect(serialized).not.toContain("chmp_abc");
    expect(serialized).not.toContain("user:secret");
  });

  it("strips uncontrolled raw backend error strings from query_error and query_execution", () => {
    const errorEnv = buildQueryErrorContext({
      targetId: 5,
      errorCode: "ERROR: relation secret_tokens does not exist (dsn=mysql://root:pw@host)",
    });
    expect(errorEnv.subject).toEqual({ targetId: 5 });
    expect("errorCode" in errorEnv.subject).toBe(false);

    const execEnv = buildQueryExecutionContext({
      targetId: 5,
      engine: "mysql",
      executionId: "99",
      status: "failed",
      errorCode: "raw driver panic: tcp 10.0.0.1",
      rowCount: 0,
      durationMs: 0,
    });
    expect(execEnv.subject).toEqual({
      targetId: 5,
      engine: "mysql",
      executionId: "99",
      status: "failed",
      rowCount: 0,
      durationMs: 0,
    });
    expect(execEnv.recommendedMcpTools).toEqual([
      "describe_table",
      "explain_query",
      "run_readonly_query",
    ]);
  });

  it("builds query_explain with closed enum risk codes only", () => {
    const envelope = buildQueryExplainContext({
      targetId: 12,
      targetName: "analytics-mysql",
      engine: "mysql",
      database: "analytics",
      schema: "",
      risks: [
        { code: "full_table_scan", severity: "warning" },
        { code: "filesort", severity: "info" },
        "full_table_scan",
        "raw_sql_predicate_leak",
      ],
      nodeCount: 7,
      truncated: true,
    });

    expect(envelope).toEqual({
      schema: AGENT_CONTEXT_SCHEMA_V1,
      kind: "query_explain",
      path: "/query",
      subject: {
        targetId: 12,
        targetName: "analytics-mysql",
        engine: "mysql",
        database: "analytics",
        risks: ["full_table_scan", "filesort"],
        nodeCount: 7,
        truncated: true,
      },
      recommendedMcpTools: ["explain_query", "describe_table", "get_resource_profile"],
    });
    expect("schema" in envelope.subject).toBe(false);
  });

  it("recommends get_pg_lock_evidence for PostgreSQL query_execution and omits rows", () => {
    const envelope = buildQueryExecutionContext({
      targetId: 77,
      engine: "postgresql",
      database: "orders",
      schema: "public",
      executionId: 1001,
      status: "timeout",
      errorCode: "query_timeout",
      rowCount: 0,
      durationMs: 15000,
    });

    expect(envelope).toEqual({
      schema: AGENT_CONTEXT_SCHEMA_V1,
      kind: "query_execution",
      path: "/query",
      subject: {
        targetId: 77,
        engine: "postgresql",
        database: "orders",
        schema: "public",
        executionId: 1001,
        status: "timeout",
        errorCode: "query_timeout",
        rowCount: 0,
        durationMs: 15000,
      },
      recommendedMcpTools: ["get_pg_lock_evidence", "describe_table", "explain_query"],
    });
  });

  it("builds service_investigation without leaking capture tokens", () => {
    const envelope = buildServiceInvestigationContext({
      origin: "https://controlhub.internal",
      environmentName: "Staging",
      serviceId: 101,
      serviceName: "orders-api",
      environmentId: 2,
      windowStart: "2026-12-02T22:00:00Z",
      windowEnd: "2026-12-03T22:00:00Z",
      deploymentEventId: "orders-1",
      dependencyIds: [55, 55, 88],
      topologyTruncated: false,
      deploymentTruncated: true,
      latencyState: "available",
      errorRateState: "no_data",
    });

    expect(envelope).toEqual({
      schema: AGENT_CONTEXT_SCHEMA_V1,
      kind: "service_investigation",
      origin: "https://controlhub.internal",
      path: "/resources/101",
      environment: { id: 2, name: "Staging" },
      subject: {
        serviceId: 101,
        serviceName: "orders-api",
        environmentId: 2,
        windowStart: "2026-12-02T22:00:00Z",
        windowEnd: "2026-12-03T22:00:00Z",
        deploymentEventId: "orders-1",
        dependencyIds: [55, 88],
        topologyTruncated: false,
        deploymentTruncated: true,
        latencyState: "available",
        errorRateState: "no_data",
      },
      recommendedMcpTools: [
        "get_service_investigation",
        "traverse_topology",
        "get_resource_profile",
        "get_pg_lock_evidence",
        "save_investigation_draft",
      ],
    });
  });

  describe("buildSavedInvestigationContext owner redaction guardrails", () => {
    const base = {
      runId: 12,
      serviceId: 101,
      serviceName: "orders-api",
      environmentId: 2,
      visibility: "shared" as const,
      windowStart: "2026-12-03T22:00:00Z",
      windowEnd: "2026-12-04T22:00:00Z",
      deploymentEventId: "orders-1",
      topologyTruncated: false,
      deploymentTruncated: false,
    };

    it("includes executionId only when owned by caller and not ownerOnlyRedacted", () => {
      const envelope = buildSavedInvestigationContext({
        ...base,
        executionId: "77",
        hasExecution: true,
        ownerOnlyRedacted: false,
        ownedByCaller: true,
      });

      expect(envelope.subject).toMatchObject({
        runId: 12,
        visibility: "shared",
        executionId: "77",
      });
      expect("executionRedacted" in envelope.subject).toBe(false);
      expect(envelope.recommendedMcpTools).toEqual([
        "get_investigation",
        "get_service_investigation",
        "traverse_topology",
        "get_pg_lock_evidence",
      ]);
    });

    it("omits executionId and sets executionRedacted=true when ownerOnlyRedacted is true", () => {
      const envelope = buildSavedInvestigationContext({
        ...base,
        executionId: "77",
        hasExecution: true,
        ownerOnlyRedacted: true,
        ownedByCaller: true,
      });

      expect("executionId" in envelope.subject).toBe(false);
      expect(envelope.subject.executionRedacted).toBe(true);
    });

    it("omits executionId and sets executionRedacted=true when ownedByCaller is false", () => {
      const envelope = buildSavedInvestigationContext({
        ...base,
        executionId: "77",
        hasExecution: true,
        ownerOnlyRedacted: false,
        ownedByCaller: false,
      });

      expect("executionId" in envelope.subject).toBe(false);
      expect(envelope.subject.executionRedacted).toBe(true);
    });

    it("omits executionRedacted when a shared run has no linked execution", () => {
      const envelope = buildSavedInvestigationContext({
        ...base,
        hasExecution: false,
        ownerOnlyRedacted: false,
        ownedByCaller: false,
      });

      expect("executionId" in envelope.subject).toBe(false);
      expect("executionRedacted" in envelope.subject).toBe(false);
    });
  });

  it("builds topology context and strips 'all' relationType and empty fields", () => {
    const envelope = buildTopologyContext({
      path: "/topology",
      rootResourceId: 1,
      environmentId: 3,
      depth: 2,
      direction: "upstream",
      relationType: "all",
      focusedNodeId: 9,
      focusedNodeName: "orders-mysql-primary",
      truncated: false,
      problemCount: 2,
    });

    expect(envelope).toEqual({
      schema: AGENT_CONTEXT_SCHEMA_V1,
      kind: "topology",
      path: "/topology",
      environment: { id: 3 },
      subject: {
        rootResourceId: 1,
        environmentId: 3,
        depth: 2,
        direction: "upstream",
        focusedNodeId: 9,
        focusedNodeName: "orders-mysql-primary",
        truncated: false,
        problemCount: 2,
      },
      recommendedMcpTools: [
        "traverse_topology",
        "get_resource_profile",
        "get_service_investigation",
        "get_deployment_investigation",
      ],
    });
    expect("relationType" in envelope.subject).toBe(false);
  });

  it("formats a 2-line instruction header + fenced JSON block in EN and zh-CN", () => {
    const envelope = buildTopologyContext({
      origin: "https://controlhub.example.com",
      rootResourceId: 1,
      depth: 1,
    });

    for (const [locale, expectedToken] of [
      ["en", "read-only governance"],
      ["zh-CN", "只读治理边界"],
    ] as const) {
      const pack = formatAgentContextPack(envelope, locale);
      const [headerPart, jsonPart] = pack.split("\n\n```json\n");
      expect(headerPart.split("\n")).toHaveLength(2);
      expect(headerPart).toContain("controlhub-mcp");
      expect(headerPart).toContain("recommendedMcpTools");
      expect(headerPart).toContain(expectedToken);
      expect(jsonPart.endsWith("\n```")).toBe(true);
      const parsed = JSON.parse(jsonPart.slice(0, -4));
      expect(parsed).toEqual(envelope);
    }
  });

  it("builds a clean controlhub-mcp JSON config snippet", () => {
    const defaultSnippet = JSON.parse(buildControlHubMcpConfigSnippet());
    expect(defaultSnippet).toEqual({
      mcpServers: {
        controlhub: {
          command: "controlhub-mcp",
          env: {
            CONTROLHUB_MCP_URL: "https://controlhub.example.com",
            CONTROLHUB_PERSONAL_TOKEN: "<YOUR_PERSONAL_TOKEN>",
          },
        },
      },
    });

    const filledSnippet = JSON.parse(
      buildControlHubMcpConfigSnippet({
        origin: "https://ops.example.com/settings/machine-principals",
        tokenPlaceholderOrSecret: "chmp_fixture.token",
      }),
    );
    expect(filledSnippet.mcpServers.controlhub.env).toEqual({
      CONTROLHUB_MCP_URL: "https://ops.example.com",
      CONTROLHUB_PERSONAL_TOKEN: "chmp_fixture.token",
    });
  });

  it("maintains EN and zh-CN i18n parity for common.agentContext", () => {
    const enKeys = Object.keys(en.common.agentContext).sort();
    const zhKeys = Object.keys(zhCN.common.agentContext).sort();
    expect(zhKeys).toEqual(enKeys);
    expect(en.common.agentContext.packLocale).toBe("en");
    expect(zhCN.common.agentContext.packLocale).toBe("zh-CN");
  });
});
