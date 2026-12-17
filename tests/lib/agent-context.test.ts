import { afterEach, describe, expect, it } from "vitest";

import {
  AGENT_CONTEXT_SCHEMA_V1,
  DEFAULT_MCP_TOKEN_PLACEHOLDER,
  DEFAULT_MCP_URL_PLACEHOLDER,
  buildControlHubCodexTomlSnippet,
  buildControlHubMcpConfigSnippet,
  buildControlHubShellEnvSnippet,
  buildPageAssistantContext,
  buildQueryErrorContext,
  buildQueryExecutionContext,
  buildQueryExplainContext,
  buildSavedInvestigationContext,
  buildServiceInvestigationContext,
  buildTopologyContext,
  containsSecretLikePattern,
  formatAgentContextPack,
  normalizeStrictHttpsOrigin,
  resolveConfiguredControlHubMcpUrl,
} from "@/lib/agent-context";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

describe("lib/agent-context", () => {
  const originalMcpUrlEnv = process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL;

  afterEach(() => {
    if (originalMcpUrlEnv === undefined) {
      delete process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL;
    } else {
      process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL = originalMcpUrlEnv;
    }
  });

  it("builds a canonical query_error envelope without free-text names or secrets", () => {
    const envelope = buildQueryErrorContext({
      origin: "https://user:secret@console.example.com/query?token=leaked",
      environment: { id: 2, ...({ name: "Editable Staging chmp_leak" } as Record<string, unknown>) },
      targetId: 42,
      engine: "PostgreSQL",
      database: "orders",
      schema: "public",
      errorCode: "query_timeout",
      templateMode: true,
      ...({
        targetName: "Orders PG Bearer secret",
        path: "/query?token=chmp_123",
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
      environment: { id: 2 },
      subject: {
        targetId: 42,
        engine: "postgresql",
        database: "orders",
        schema: "public",
        errorCode: "query_timeout",
        templateMode: true,
      },
      recommendedMcpTools: ["describe_table", "explain_query", "run_readonly_query"],
    });

    const serialized = JSON.stringify(envelope);
    expect(serialized).not.toContain("targetName");
    expect(serialized).not.toContain("password");
    expect(serialized).not.toContain("ssn-123");
    expect(serialized).not.toContain("chmp_");
    expect(serialized).not.toContain("Bearer");
    expect(serialized).not.toContain("user:secret");
  });

  it("preserves internal spaces in PostgreSQL database and schema names in error and explain envelopes", () => {
    const context = { targetId: 42, engine: "postgresql", database: "sales archive", schema: "sales reports" };
    expect(buildQueryErrorContext(context).subject).toMatchObject(context);
    expect(buildQueryExplainContext({ ...context, risks: [], nodeCount: 0, truncated: false }).subject)
      .toMatchObject(context);
  });

  it("preserves the identifier length limit and rejects control characters and SQL punctuation", () => {
    const database = `sales ${"a".repeat(122)}`;
    const context = { targetId: 42, engine: "postgresql", database };
    expect(buildQueryErrorContext(context).subject.database).toBe(database);
    for (const schema of [`${database}a`, "sales\narchive", "sales archive\n", "sales\tarchive", "sales\0archive", '"sales archive"', "sales;archive"]) {
      expect(buildQueryErrorContext({ ...context, schema }).subject.schema).toBeUndefined();
    }
  });

  it.each([
    ["销售 档案", "ventes été"],
    ["ventes e\u0301te\u0301", "लेखा"],
    ["लेखा", "ventes e\u0301te\u0301"],
  ])("preserves Unicode PostgreSQL database %s and schema %s in every query envelope", (database, schema) => {
    const context = { targetId: 42, engine: "postgresql", database, schema };
    expect(buildQueryErrorContext(context).subject).toMatchObject(context);
    expect(buildQueryExplainContext({ ...context, risks: [], nodeCount: 0, truncated: false }).subject)
      .toMatchObject(context);
    expect(buildQueryExecutionContext({
      ...context, executionId: 505, status: "success", rowCount: 1, durationMs: 4,
    }).subject).toMatchObject(context);
  });

  it("rejects padded, control-character, and over-long Unicode identifiers", () => {
    const context = { targetId: 42, engine: "postgresql", database: "销售 档案" };
    for (const schema of ["\u0301abc", " लेखा", "लेखा ", " 销售 档案 ", "销售\n档案", "销售\t档案", "销售\u00a0档案"]) {
      expect(buildQueryErrorContext({ ...context, schema }).subject.schema).toBeUndefined();
    }
    // Measured in code points, matching the backend's rune count, not UTF-16 units.
    const maxLength = "𠮷".repeat(128);
    expect(buildQueryErrorContext({ ...context, schema: maxLength }).subject.schema).toBe(maxLength);
    expect(buildQueryErrorContext({ ...context, schema: `${maxLength}\u0301` }).subject.schema).toBeUndefined();
  });

  it("rejects space-padded PostgreSQL database and schema names without rewriting them", () => {
    const { subject } = buildQueryErrorContext({
      targetId: 42,
      engine: "postgresql",
      database: " app_db ",
      schema: " public ",
    });
    expect(subject.database).toBeUndefined();
    expect(subject.schema).toBeUndefined();
  });

  it("drops synthetic credentials, Go MySQL DSNs, Bearer tokens, and unvalidated enums from metadata leaves", () => {
    const goMysqlTcpDsn = "controlhub:secret@tcp(127.0.0.1:3306)/controlhub_e2e?parseTime=true";
    const goMysqlUnixDsn = "root:pw@unix(/tmp/mysql.sock)/prod";

    expect(containsSecretLikePattern("chmp_abc123.secret")).toBe(true);
    expect(containsSecretLikePattern("postgres://admin:pw@db.internal:5432/prod")).toBe(true);
    expect(containsSecretLikePattern(goMysqlTcpDsn)).toBe(true);
    expect(containsSecretLikePattern(goMysqlUnixDsn)).toBe(true);
    expect(containsSecretLikePattern("Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig")).toBe(true);
    expect(containsSecretLikePattern("password=supersecret")).toBe(true);
    expect(containsSecretLikePattern("orders_prod")).toBe(false);

    const dsnInQueryErr = buildQueryErrorContext({
      targetId: 6,
      engine: "mysql",
      database: goMysqlTcpDsn,
      schema: goMysqlUnixDsn,
      errorCode: "query_timeout",
    });
    expect(dsnInQueryErr.subject).toEqual({
      targetId: 6,
      engine: "mysql",
      errorCode: "query_timeout",
    });
    expect(JSON.stringify(dsnInQueryErr)).not.toContain("controlhub:secret");
    expect(JSON.stringify(dsnInQueryErr)).not.toContain("@tcp(");
    expect(JSON.stringify(dsnInQueryErr)).not.toContain("@unix(");

    const dsnInInvestigation = buildServiceInvestigationContext({
      serviceId: 101,
      environmentId: 2,
      windowStart: "2026-12-02T22:00:00Z",
      windowEnd: "2026-12-03T22:00:00Z",
      deploymentEventId: goMysqlTcpDsn,
      dependencyIds: [55],
      topologyTruncated: false,
      deploymentTruncated: false,
    });
    expect("deploymentEventId" in dsnInInvestigation.subject).toBe(false);
    expect(JSON.stringify(dsnInInvestigation)).not.toContain("controlhub:secret");

    const dsnInSaved = buildSavedInvestigationContext({
      runId: 12,
      serviceId: 101,
      environmentId: 2,
      windowStart: "2026-12-02T22:00:00Z",
      windowEnd: "2026-12-03T22:00:00Z",
      deploymentEventId: goMysqlUnixDsn,
      executionId: goMysqlTcpDsn,
      ownedByCaller: true,
      ownerOnlyRedacted: false,
      topologyTruncated: false,
      deploymentTruncated: false,
    });
    expect("deploymentEventId" in dsnInSaved.subject).toBe(false);
    expect("executionId" in dsnInSaved.subject).toBe(false);

    const dirtyQueryErr = buildQueryErrorContext({
      targetId: 5,
      engine: "evil_engine;chmp_token",
      database: "postgres://user:pass@host/db",
      schema: "chmp_personal_secret",
      errorCode: "ERROR: relation secret_tokens does not exist (dsn=mysql://root:pw@host)",
    });
    expect(dirtyQueryErr.subject).toEqual({ targetId: 5 });

    const dirtyExec = buildQueryExecutionContext({
      targetId: 5,
      engine: "mysql",
      database: "Bearer secret_header_value",
      schema: "token=abc123",
      executionId: "chmp_123456.secret",
      status: "unknown_unvalidated_status",
      errorCode: "raw driver panic: tcp 10.0.0.1",
      rowCount: 0,
      durationMs: 0,
    });
    expect(dirtyExec.subject).toEqual({
      targetId: 5,
      engine: "mysql",
      rowCount: 0,
      durationMs: 0,
    });
    expect(dirtyExec.recommendedMcpTools).toEqual([
      "describe_table",
      "explain_query",
      "run_readonly_query",
    ]);

    const dirtyTopology = buildTopologyContext({
      routeScope: "resource",
      rootResourceId: 9,
      depth: 2,
      direction: "sideways_injection",
      relationType: "chmp_secret_rel",
      truncated: false,
    });
    expect(dirtyTopology.path).toBe("/resources/9");
    expect(dirtyTopology.subject).toEqual({
      rootResourceId: 9,
      depth: 2,
      truncated: false,
    });

    const dirtyService = buildServiceInvestigationContext({
      serviceId: 101,
      environmentId: 2,
      windowStart: "2026-12-02T22:00:00Z",
      windowEnd: "not-a-timestamp-chmp_secret",
      deploymentEventId: "postgres://user:pass@db/orders",
      dependencyIds: [55, -1, 0],
      topologyTruncated: false,
      deploymentTruncated: false,
      latencyState: "evil_state",
      errorRateState: "available",
    });
    expect(dirtyService.subject).toEqual({
      serviceId: 101,
      environmentId: 2,
      windowStart: "2026-12-02T22:00:00Z",
      dependencyIds: [55],
      topologyTruncated: false,
      deploymentTruncated: false,
      errorRateState: "available",
    });
  });

  it("builds query_explain with closed enum risk codes only and canonical path", () => {
    const envelope = buildQueryExplainContext({
      targetId: 12,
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
        engine: "mysql",
        database: "analytics",
        risks: ["full_table_scan", "filesort"],
        nodeCount: 7,
        truncated: true,
      },
      recommendedMcpTools: ["explain_query", "describe_table", "get_resource_profile"],
    });
    expect("schema" in envelope.subject).toBe(false);
    expect("targetName" in envelope.subject).toBe(false);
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

  it("builds service_investigation with canonical IDs and without display names or capture tokens", () => {
    const envelope = buildServiceInvestigationContext({
      origin: "https://controlhub.internal",
      serviceId: 101,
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
      environment: { id: 2 },
      subject: {
        serviceId: 101,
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
        ownerOnlyRedacted: false,
        ownedByCaller: true,
      });

      expect(envelope.path).toBe("/investigations/12");
      expect(envelope.subject).toMatchObject({
        runId: 12,
        serviceId: 101,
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

    it("sets executionRedacted=true and omits executionId when ownerOnlyRedacted is true alone (with or without executionId)", () => {
      const withExec = buildSavedInvestigationContext({
        ...base,
        executionId: "77",
        ownerOnlyRedacted: true,
        ownedByCaller: true,
      });
      expect("executionId" in withExec.subject).toBe(false);
      expect(withExec.subject.executionRedacted).toBe(true);

      const withoutExec = buildSavedInvestigationContext({
        ...base,
        ownerOnlyRedacted: true,
        ownedByCaller: true,
      });
      expect("executionId" in withoutExec.subject).toBe(false);
      expect(withoutExec.subject.executionRedacted).toBe(true);
    });

    it("sets executionRedacted=true and omits executionId when ownedByCaller is false alone (with or without executionId)", () => {
      const withExec = buildSavedInvestigationContext({
        ...base,
        executionId: "77",
        ownerOnlyRedacted: false,
        ownedByCaller: false,
      });
      expect("executionId" in withExec.subject).toBe(false);
      expect(withExec.subject.executionRedacted).toBe(true);

      const withoutExec = buildSavedInvestigationContext({
        ...base,
        ownerOnlyRedacted: false,
        ownedByCaller: false,
      });
      expect("executionId" in withoutExec.subject).toBe(false);
      expect(withoutExec.subject.executionRedacted).toBe(true);
    });

    it("omits both executionId and executionRedacted when caller owns a run with no execution", () => {
      const envelope = buildSavedInvestigationContext({
        ...base,
        ownerOnlyRedacted: false,
        ownedByCaller: true,
      });

      expect("executionId" in envelope.subject).toBe(false);
      expect("executionRedacted" in envelope.subject).toBe(false);
    });
  });

  it("builds topology context with canonical path, closed enums, and focusedNodeId only", () => {
    const envScoped = buildTopologyContext({
      routeScope: "environment",
      rootResourceId: 1,
      environmentId: 3,
      depth: 2,
      direction: "upstream",
      relationType: "all",
      focusedNodeId: 9,
      truncated: false,
      problemCount: 2,
    });

    expect(envScoped).toEqual({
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
    expect("relationType" in envScoped.subject).toBe(false);
    expect("focusedNodeName" in envScoped.subject).toBe(false);
  });

  it("formats a 2-line instruction header clarifying read-only governance and explicit investigations:draft opt-in", () => {
    const envelope = buildTopologyContext({
      origin: "https://controlhub.example.com",
      rootResourceId: 1,
      depth: 1,
    });

    for (const [locale, expectedGovernance, expectedDraft] of [
      ["en", "read-only governance", "investigations:draft"],
      ["zh-CN", "只读治理边界", "investigations:draft"],
    ] as const) {
      const pack = formatAgentContextPack(envelope, locale);
      const [headerPart, jsonPart] = pack.split("\n\n```json\n");
      expect(headerPart.split("\n")).toHaveLength(2);
      expect(headerPart).toContain("controlhub-mcp");
      expect(headerPart).toContain("recommendedMcpTools");
      expect(headerPart).toContain(expectedGovernance);
      expect(headerPart).toContain(expectedDraft);
      expect(headerPart).toContain("save_investigation_draft");
      expect(jsonPart.endsWith("\n```")).toBe(true);
      const parsed = JSON.parse(jsonPart.slice(0, -4));
      expect(parsed).toEqual(envelope);
    }
  });

  it("enforces strict bare HTTPS origins (including :443 and uppercase hosts) and builds Codex TOML + shell env + JSON snippets", () => {
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com")).toBe(
      "https://api.controlhub.example.com",
    );
    expect(normalizeStrictHttpsOrigin("https://API.Example.COM:443")).toBe(
      "https://api.example.com",
    );
    expect(normalizeStrictHttpsOrigin("HTTPS://API.Example.COM:443/")).toBe(
      "https://api.example.com",
    );
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com:8443/")).toBe(
      "https://api.controlhub.example.com:8443",
    );
    expect(normalizeStrictHttpsOrigin("http://localhost:3000")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://user:pass@api.controlhub.example.com")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://@api.controlhub.example.com")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com\\foo")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com\\")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com/api/proxy")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com//")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com?x=1")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com/?")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com#frag")).toBeUndefined();
    expect(normalizeStrictHttpsOrigin("https://api.controlhub.example.com/#")).toBeUndefined();

    delete process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL;
    expect(resolveConfiguredControlHubMcpUrl()).toBe(DEFAULT_MCP_URL_PLACEHOLDER);

    const defaultSnippet = JSON.parse(buildControlHubMcpConfigSnippet());
    expect(defaultSnippet).toEqual({
      mcpServers: {
        controlhub: {
          command: "controlhub-mcp",
          env: {
            CONTROLHUB_MCP_URL: DEFAULT_MCP_URL_PLACEHOLDER,
            CONTROLHUB_PERSONAL_TOKEN: DEFAULT_MCP_TOKEN_PLACEHOLDER,
          },
        },
      },
    });

    process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL = "https://api.ops.example.com";
    const configuredSnippet = JSON.parse(
      buildControlHubMcpConfigSnippet({ tokenPlaceholderOrSecret: "chmp_fixture.token" }),
    );
    expect(configuredSnippet.mcpServers.controlhub.env).toEqual({
      CONTROLHUB_MCP_URL: "https://api.ops.example.com",
      CONTROLHUB_PERSONAL_TOKEN: "chmp_fixture.token",
    });

    const codexToml = buildControlHubCodexTomlSnippet();
    expect(codexToml).toBe(
      '[mcp_servers.controlhub]\ncommand = "controlhub-mcp"\nenv_vars = ["CONTROLHUB_MCP_URL", "CONTROLHUB_PERSONAL_TOKEN"]',
    );

    const shellEnv = buildControlHubShellEnvSnippet({
      tokenPlaceholderOrSecret: "chmp_fixture.token",
    });
    expect(shellEnv).toBe(
      "export CONTROLHUB_MCP_URL='https://api.ops.example.com'\nexport CONTROLHUB_PERSONAL_TOKEN='chmp_fixture.token'",
    );
  });

  it("builds a bounded page_assistant context envelope and strips secret-like patterns", () => {
    const envelope = buildPageAssistantContext({
      origin: "https://console.example.com",
      path: "/overview?token=chmp_secret#section",
      environment: { id: 3 },
      pageTitle: "Overview",
      environmentName: "Production",
      summary: "password=leaked-value",
      recommendedMcpTools: ["list_targets", "describe_table", "bad tool!", "list_targets"],
    });

    expect(envelope).toEqual({
      schema: AGENT_CONTEXT_SCHEMA_V1,
      kind: "page_assistant",
      origin: "https://console.example.com",
      path: "/overview",
      environment: { id: 3 },
      subject: {
        pageTitle: "Overview",
        environmentName: "Production",
      },
      recommendedMcpTools: ["list_targets", "describe_table"],
    });
    expect("summary" in envelope.subject).toBe(false);

    const fallback = buildPageAssistantContext({
      path: "//evil.example/steal",
      pageTitle: "ControlHub",
    });
    expect(fallback.path).toBe("/overview");
    expect(fallback.recommendedMcpTools).toContain("list_targets");
  });

  it("maintains EN and zh-CN i18n parity for common.agentContext", () => {
    const enKeys = Object.keys(en.common.agentContext).sort();
    const zhKeys = Object.keys(zhCN.common.agentContext).sort();
    expect(zhKeys).toEqual(enKeys);
    expect(en.common.agentContext.packLocale).toBe("en");
    expect(zhCN.common.agentContext.packLocale).toBe("zh-CN");
  });
});
