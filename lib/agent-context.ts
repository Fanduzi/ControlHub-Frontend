import { CONTROLLED_ERROR_CODES } from "@/lib/controlled-error-codes";
import type { ExplainRisk, ExplainRiskCode, QueryExecutionStatus } from "@/types/query-execution";
import type { InvestigationVisibility } from "@/types/investigation";
import type { InvestigationErrorRate, InvestigationLatency } from "@/types/resource";

export const AGENT_CONTEXT_SCHEMA_V1 = "controlhub.agent-context/v1" as const;

export const DEFAULT_MCP_URL_PLACEHOLDER = "https://<your-controlhub-api-origin>";
export const DEFAULT_MCP_TOKEN_PLACEHOLDER = "<YOUR_PERSONAL_TOKEN>";

export type AgentContextKind =
  | "query_error"
  | "query_explain"
  | "query_execution"
  | "service_investigation"
  | "saved_investigation"
  | "topology"
  | "incident"
  | "page_assistant";

export interface AgentContextEnvironment {
  id?: number | null;
}

export interface AgentContextEnvelopeV1 {
  schema: "controlhub.agent-context/v1";
  kind: AgentContextKind;
  origin?: string;
  path: string;
  environment?: AgentContextEnvironment;
  subject: Record<string, unknown>;
  recommendedMcpTools: string[];
}

export interface QueryErrorContextInput {
  origin?: string | null;
  environment?: AgentContextEnvironment | null;
  targetId: number;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
  errorCode?: string | null;
  templateMode?: boolean;
}

export interface QueryExplainContextInput {
  origin?: string | null;
  environment?: AgentContextEnvironment | null;
  targetId: number;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
  risks: readonly (ExplainRisk | ExplainRiskCode | string)[];
  nodeCount: number;
  truncated: boolean;
}

export interface QueryExecutionContextInput {
  origin?: string | null;
  environment?: AgentContextEnvironment | null;
  targetId: number;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
  executionId: number | string;
  status: string;
  errorCode?: string | null;
  rowCount?: number | null;
  durationMs?: number | null;
}

export interface ServiceInvestigationContextInput {
  origin?: string | null;
  serviceId: number;
  environmentId: number;
  windowStart: string;
  windowEnd: string;
  deploymentEventId?: string | null;
  dependencyIds: readonly number[];
  topologyTruncated: boolean;
  deploymentTruncated: boolean;
  latencyState?: InvestigationLatency["state"] | string | null;
  errorRateState?: InvestigationErrorRate["state"] | string | null;
}

export interface SavedInvestigationContextInput {
  origin?: string | null;
  runId: number;
  serviceId: number;
  environmentId: number;
  visibility?: InvestigationVisibility | string | null;
  windowStart: string;
  windowEnd: string;
  deploymentEventId?: string | null;
  topologyTruncated: boolean;
  deploymentTruncated: boolean;
  executionId?: string | null;
  ownerOnlyRedacted?: boolean;
  ownedByCaller?: boolean;
}

export interface TopologyContextInput {
  origin?: string | null;
  routeScope?: "resource" | "environment";
  environment?: AgentContextEnvironment | null;
  rootResourceId: number;
  environmentId?: number | null;
  depth: number;
  direction?: string | null;
  relationType?: string | null;
  focusedNodeId?: number | null;
  truncated?: boolean;
  problemCount?: number | null;
}

export interface PageAssistantContextInput {
  origin?: string | null;
  path: string;
  environment?: AgentContextEnvironment | null;
  pageTitle?: string | null;
  environmentName?: string | null;
  summary?: string | null;
  recommendedMcpTools?: readonly string[];
}

export interface ControlHubMcpConfigInput {
  origin?: string | null;
  tokenPlaceholderOrSecret?: string | null;
}

const CONTROLLED_ERROR_CODE_SET = new Set<string>(CONTROLLED_ERROR_CODES);

const EXPLAIN_RISK_CODE_SET = new Set<ExplainRiskCode>([
  "full_table_scan",
  "filesort",
  "temporary_table",
  "high_estimated_rows",
  "unknown_plan_shape",
]);

const ALLOWED_ENGINES = new Set<string>([
  "mysql",
  "postgresql",
  "tidb",
  "clickhouse",
  "redis",
  "mongo",
  "mongodb",
]);

const ALLOWED_EXECUTION_STATUSES = new Set<QueryExecutionStatus>([
  "success",
  "rejected",
  "failed",
  "timeout",
  "cancelled",
]);

const ALLOWED_METRIC_STATES = new Set<InvestigationLatency["state"]>([
  "available",
  "no_data",
  "source_unavailable",
  "disabled",
]);

const ALLOWED_TOPOLOGY_DIRECTIONS = new Set<string>([
  "both",
  "upstream",
  "downstream",
]);

const ALLOWED_TOPOLOGY_RELATION_TYPES = new Set<string>([
  "depends_on",
  "member_of",
  "runs_on",
  "points_to",
  "fronts",
  "manages",
  "replicates_to",
]);

const SECRET_LIKE_PATTERNS: readonly RegExp[] = [
  /[\r\n\0]/,
  /\bchmp_/i,
  /\bBearer\s+\S+/i,
  /\bBasic\s+[A-Za-z0-9+/=]{4,}/i,
  /[a-z][a-z0-9+.-]*:\/\/[^/\s@]+@/i,
  /[^\s/:]+:[^\s/@]*@(?:tcp|unix)\(/i,
  /@(?:tcp|unix)\(/i,
  /(?:^|[?&;])parseTime\s*=/i,
  /(?:^|[\s&;?,])(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?token|auth|authorization|cookie|session[_-]?id)\s*[:=]\s*\S/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/,
];

const SAFE_IDENTIFIER_MAX_LEN = 128;
const SAFE_SUMMARY_MAX_LEN = 512;
const SAFE_MCP_TOOL_RE = /^[a-z][a-z0-9_]{0,63}$/;
const DEFAULT_PAGE_ASSISTANT_MCP_TOOLS: readonly string[] = [
  "get_mcp_capabilities",
  "list_targets",
  "list_resources",
  "describe_table",
  "explain_query",
  "list_changes",
  "list_incidents",
];
// Unicode letters/digits match Backend ValidateConnectionName, which only bounds
// rune count; combining marks keep decomposed and Indic names; hyphen sits last so it stays a literal.
const SAFE_DB_IDENTIFIER_RE = /^[\p{L}\p{N}_.$](?:[\p{L}\p{N}\p{M}_.$ -]{0,126}[\p{L}\p{N}\p{M}_.$-])?$/u;
const SAFE_EVENT_IDENTIFIER_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function normalizeSafeInternalPath(value: string | null | undefined): string {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed) return "/overview";
  const withoutQuery = trimmed.split(/[?#]/, 1)[0] ?? "";
  if (
    !withoutQuery.startsWith("/") ||
    withoutQuery.startsWith("//") ||
    withoutQuery.length > 256 ||
    /[\u0000-\u001f\u007f\s\\]/.test(withoutQuery) ||
    containsSecretLikePattern(withoutQuery)
  ) {
    return "/overview";
  }
  return withoutQuery;
}

function normalizeBoundedText(
  value: string | null | undefined,
  maxLen: number,
): string | undefined {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed || containsSecretLikePattern(trimmed)) return undefined;
  return Array.from(trimmed).slice(0, maxLen).join("");
}

export function containsSecretLikePattern(value: string): boolean {
  return SECRET_LIKE_PATTERNS.some((pattern) => pattern.test(value));
}

function normalizeNonEmptyString(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeSafeDbIdentifier(value: string | null | undefined): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  // Code points, matching the backend's utf8.RuneCountInString bound.
  if (Array.from(value).length > SAFE_IDENTIFIER_MAX_LEN) return undefined;
  if (!SAFE_DB_IDENTIFIER_RE.test(value)) return undefined;
  if (containsSecretLikePattern(value)) return undefined;
  return value;
}

function normalizeSafeEventIdentifier(value: string | null | undefined): string | undefined {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed) return undefined;
  if (trimmed.length > SAFE_IDENTIFIER_MAX_LEN) return undefined;
  if (!SAFE_EVENT_IDENTIFIER_RE.test(trimmed)) return undefined;
  if (containsSecretLikePattern(trimmed)) return undefined;
  return trimmed;
}

function normalizeIsoTimestamp(value: string | null | undefined): string | undefined {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed || trimmed.length > SAFE_IDENTIFIER_MAX_LEN || /\s/.test(trimmed)) return undefined;
  if (containsSecretLikePattern(trimmed)) return undefined;
  if (Number.isNaN(Date.parse(trimmed))) return undefined;
  return trimmed;
}

function normalizePositiveInt(value: number | null | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    return undefined;
  }
  return value;
}

function normalizeNonNegativeInt(value: number | null | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.trunc(value);
}

function normalizeOrigin(value: string | null | undefined): string | undefined {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed || trimmed === "null") return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    if (parsed.origin === "null") return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

/**
 * Validates an explicit MCP API origin: must be a bare HTTPS origin
 * (`https://host[:port]` with no credentials, path, query, or fragment).
 */
export function normalizeStrictHttpsOrigin(
  value: string | null | undefined,
): string | undefined {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed || trimmed === "null") return undefined;
  if (
    trimmed.includes("?") ||
    trimmed.includes("#") ||
    trimmed.includes("@") ||
    trimmed.includes("\\")
  ) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return undefined;
    if (parsed.username !== "" || parsed.password !== "") return undefined;
    if (parsed.search !== "" || parsed.hash !== "") return undefined;
    if (parsed.pathname !== "/" && parsed.pathname !== "") return undefined;
    if (parsed.origin === "null") return undefined;
    const schemeSep = trimmed.indexOf("://");
    if (schemeSep === -1) return undefined;
    const withoutScheme = trimmed.slice(schemeSep + 3);
    const slashIndex = withoutScheme.indexOf("/");
    if (slashIndex !== -1 && slashIndex !== withoutScheme.length - 1) return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

function readConfiguredMcpOriginFromEnv(): string | undefined {
  const viteValue = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.VITE_CONTROLHUB_MCP_URL;
  if (viteValue) return viteValue;
  if (typeof process !== "undefined" && process.env) {
    return (
      process.env.VITE_CONTROLHUB_MCP_URL ??
      process.env.NEXT_PUBLIC_CONTROLHUB_MCP_URL
    );
  }
  return undefined;
}

export function resolveConfiguredControlHubMcpUrl(
  configuredOrigin: string | null | undefined = readConfiguredMcpOriginFromEnv(),
): string {
  return normalizeStrictHttpsOrigin(configuredOrigin) ?? DEFAULT_MCP_URL_PLACEHOLDER;
}

function normalizeControlledErrorCode(value: string | null | undefined): string | undefined {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed) return undefined;
  return CONTROLLED_ERROR_CODE_SET.has(trimmed) ? trimmed : undefined;
}

function normalizeEngine(value: string | null | undefined): string | undefined {
  const trimmed = normalizeNonEmptyString(value)?.toLowerCase();
  if (!trimmed) return undefined;
  return ALLOWED_ENGINES.has(trimmed) ? trimmed : undefined;
}

function normalizeExecutionStatus(
  value: string | null | undefined,
): QueryExecutionStatus | undefined {
  const trimmed = normalizeNonEmptyString(value)?.toLowerCase();
  if (!trimmed) return undefined;
  return ALLOWED_EXECUTION_STATUSES.has(trimmed as QueryExecutionStatus)
    ? (trimmed as QueryExecutionStatus)
    : undefined;
}

function normalizeMetricState(
  value: string | null | undefined,
): InvestigationLatency["state"] | undefined {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed) return undefined;
  return ALLOWED_METRIC_STATES.has(trimmed as InvestigationLatency["state"])
    ? (trimmed as InvestigationLatency["state"])
    : undefined;
}

function normalizeTopologyDirection(value: string | null | undefined): string | undefined {
  const trimmed = normalizeNonEmptyString(value)?.toLowerCase();
  if (!trimmed) return undefined;
  return ALLOWED_TOPOLOGY_DIRECTIONS.has(trimmed) ? trimmed : undefined;
}

function normalizeTopologyRelationType(value: string | null | undefined): string | undefined {
  const trimmed = normalizeNonEmptyString(value)?.toLowerCase();
  if (!trimmed || trimmed === "all") return undefined;
  return ALLOWED_TOPOLOGY_RELATION_TYPES.has(trimmed) ? trimmed : undefined;
}

function normalizeEnvironment(
  env: AgentContextEnvironment | null | undefined,
): AgentContextEnvironment | undefined {
  if (!env) return undefined;
  const id = normalizePositiveInt(env.id);
  if (id === undefined) return undefined;
  return { id };
}

function sanitizeLeafValue(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0 || containsSecretLikePattern(trimmed)) return undefined;
    return trimmed;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value) {
      const clean = sanitizeLeafValue(item);
      if (clean !== undefined) items.push(clean);
    }
    return items;
  }
  if (typeof value === "object") {
    const nested = compactSubject(value as Record<string, unknown>);
    return Object.keys(nested).length > 0 ? nested : undefined;
  }
  return undefined;
}

function compactSubject(entries: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entries)) {
    const clean = sanitizeLeafValue(value);
    if (clean !== undefined) {
      result[key] = clean;
    }
  }
  return result;
}

function createEnvelope(params: {
  kind: AgentContextKind;
  origin?: string | null;
  path: string;
  environment?: AgentContextEnvironment | null;
  subject: Record<string, unknown>;
  recommendedMcpTools: readonly string[];
}): AgentContextEnvelopeV1 {
  const origin = normalizeOrigin(params.origin);
  const environment = normalizeEnvironment(params.environment);
  return {
    schema: AGENT_CONTEXT_SCHEMA_V1,
    kind: params.kind,
    ...(origin ? { origin } : {}),
    path: params.path,
    ...(environment ? { environment } : {}),
    subject: compactSubject(params.subject),
    recommendedMcpTools: [...params.recommendedMcpTools],
  };
}

function normalizeExplainRisks(
  risks: readonly (ExplainRisk | ExplainRiskCode | string)[],
): ExplainRiskCode[] {
  const seen = new Set<ExplainRiskCode>();
  const normalized: ExplainRiskCode[] = [];
  for (const risk of risks) {
    const rawCode = typeof risk === "string" ? risk : risk?.code;
    if (
      typeof rawCode === "string" &&
      EXPLAIN_RISK_CODE_SET.has(rawCode as ExplainRiskCode) &&
      !seen.has(rawCode as ExplainRiskCode)
    ) {
      const code = rawCode as ExplainRiskCode;
      seen.add(code);
      normalized.push(code);
    }
  }
  return normalized;
}

export function buildQueryErrorContext(input: QueryErrorContextInput): AgentContextEnvelopeV1 {
  return createEnvelope({
    kind: "query_error",
    origin: input.origin,
    path: "/query",
    environment: input.environment,
    subject: {
      targetId: normalizePositiveInt(input.targetId),
      engine: normalizeEngine(input.engine),
      database: normalizeSafeDbIdentifier(input.database),
      schema: normalizeSafeDbIdentifier(input.schema),
      errorCode: normalizeControlledErrorCode(input.errorCode),
      ...(input.templateMode ? { templateMode: true } : {}),
    },
    recommendedMcpTools: ["describe_table", "explain_query", "run_readonly_query"],
  });
}

export function buildQueryExplainContext(input: QueryExplainContextInput): AgentContextEnvelopeV1 {
  return createEnvelope({
    kind: "query_explain",
    origin: input.origin,
    path: "/query",
    environment: input.environment,
    subject: {
      targetId: normalizePositiveInt(input.targetId),
      engine: normalizeEngine(input.engine),
      database: normalizeSafeDbIdentifier(input.database),
      schema: normalizeSafeDbIdentifier(input.schema),
      risks: normalizeExplainRisks(input.risks),
      nodeCount: normalizeNonNegativeInt(input.nodeCount) ?? 0,
      truncated: Boolean(input.truncated),
    },
    recommendedMcpTools: ["explain_query", "describe_table", "get_resource_profile"],
  });
}

export function buildQueryExecutionContext(
  input: QueryExecutionContextInput,
): AgentContextEnvelopeV1 {
  const normalizedEngine = normalizeEngine(input.engine);
  const isPostgres = normalizedEngine === "postgresql";
  const executionId =
    typeof input.executionId === "string"
      ? normalizeSafeEventIdentifier(input.executionId)
      : normalizePositiveInt(input.executionId);

  return createEnvelope({
    kind: "query_execution",
    origin: input.origin,
    path: "/query",
    environment: input.environment,
    subject: {
      targetId: normalizePositiveInt(input.targetId),
      engine: normalizedEngine,
      database: normalizeSafeDbIdentifier(input.database),
      schema: normalizeSafeDbIdentifier(input.schema),
      executionId,
      status: normalizeExecutionStatus(input.status),
      errorCode: normalizeControlledErrorCode(input.errorCode),
      rowCount: normalizeNonNegativeInt(input.rowCount),
      durationMs: normalizeNonNegativeInt(input.durationMs),
    },
    recommendedMcpTools: isPostgres
      ? ["get_pg_lock_evidence", "describe_table", "explain_query"]
      : ["describe_table", "explain_query", "run_readonly_query"],
  });
}

export function buildServiceInvestigationContext(
  input: ServiceInvestigationContextInput,
): AgentContextEnvelopeV1 {
  const serviceId = normalizePositiveInt(input.serviceId);
  const environmentId = normalizePositiveInt(input.environmentId);
  const dependencyIds = Array.from(
    new Set(input.dependencyIds.filter((id) => Number.isSafeInteger(id) && id > 0)),
  );

  return createEnvelope({
    kind: "service_investigation",
    origin: input.origin,
    path: serviceId !== undefined ? `/resources/${serviceId}` : "/resources",
    environment: environmentId !== undefined ? { id: environmentId } : undefined,
    subject: {
      serviceId,
      environmentId,
      windowStart: normalizeIsoTimestamp(input.windowStart),
      windowEnd: normalizeIsoTimestamp(input.windowEnd),
      deploymentEventId: normalizeSafeEventIdentifier(input.deploymentEventId),
      dependencyIds,
      topologyTruncated: Boolean(input.topologyTruncated),
      deploymentTruncated: Boolean(input.deploymentTruncated),
      latencyState: normalizeMetricState(input.latencyState),
      errorRateState: normalizeMetricState(input.errorRateState),
    },
    recommendedMcpTools: [
      "get_service_investigation",
      "traverse_topology",
      "get_resource_profile",
      "get_pg_lock_evidence",
      "save_investigation_draft",
    ],
  });
}

export function buildSavedInvestigationContext(
  input: SavedInvestigationContextInput,
): AgentContextEnvelopeV1 {
  const runId = normalizePositiveInt(input.runId);
  const serviceId = normalizePositiveInt(input.serviceId);
  const environmentId = normalizePositiveInt(input.environmentId);
  const visibility: InvestigationVisibility =
    input.visibility === "shared" ? "shared" : "personal";
  const isRedacted =
    input.ownerOnlyRedacted === true || input.ownedByCaller === false;
  const executionId = isRedacted
    ? undefined
    : normalizeSafeEventIdentifier(input.executionId);

  return createEnvelope({
    kind: "saved_investigation",
    origin: input.origin,
    path: runId !== undefined ? `/investigations/${runId}` : "/investigations",
    environment: environmentId !== undefined ? { id: environmentId } : undefined,
    subject: {
      runId,
      serviceId,
      environmentId,
      visibility,
      windowStart: normalizeIsoTimestamp(input.windowStart),
      windowEnd: normalizeIsoTimestamp(input.windowEnd),
      deploymentEventId: normalizeSafeEventIdentifier(input.deploymentEventId),
      topologyTruncated: Boolean(input.topologyTruncated),
      deploymentTruncated: Boolean(input.deploymentTruncated),
      ...(executionId ? { executionId } : {}),
      ...(isRedacted ? { executionRedacted: true } : {}),
    },
    recommendedMcpTools: [
      "get_investigation",
      "get_service_investigation",
      "traverse_topology",
      "get_pg_lock_evidence",
    ],
  });
}

export function buildTopologyContext(input: TopologyContextInput): AgentContextEnvelopeV1 {
  const rootResourceId = normalizePositiveInt(input.rootResourceId);
  const environmentId =
    normalizePositiveInt(input.environmentId) ?? normalizePositiveInt(input.environment?.id);
  const canonicalPath =
    input.routeScope === "environment"
      ? "/topology"
      : rootResourceId !== undefined
        ? `/resources/${rootResourceId}`
        : "/topology";

  return createEnvelope({
    kind: "topology",
    origin: input.origin,
    path: canonicalPath,
    environment: environmentId !== undefined ? { id: environmentId } : undefined,
    subject: {
      rootResourceId,
      environmentId,
      depth: normalizePositiveInt(input.depth),
      direction: normalizeTopologyDirection(input.direction),
      relationType: normalizeTopologyRelationType(input.relationType),
      focusedNodeId: normalizePositiveInt(input.focusedNodeId),
      ...(typeof input.truncated === "boolean" ? { truncated: input.truncated } : {}),
      problemCount: normalizeNonNegativeInt(input.problemCount),
    },
    recommendedMcpTools: [
      "traverse_topology",
      "get_resource_profile",
      "get_service_investigation",
      "get_deployment_investigation",
    ],
  });
}

export function buildPageAssistantContext(
  input: PageAssistantContextInput,
): AgentContextEnvelopeV1 {
  const safeTools = Array.from(
    new Set(
      (input.recommendedMcpTools ?? []).filter(
        (tool): tool is string =>
          typeof tool === "string" &&
          SAFE_MCP_TOOL_RE.test(tool) &&
          !containsSecretLikePattern(tool),
      ),
    ),
  );
  return createEnvelope({
    kind: "page_assistant",
    origin: input.origin,
    path: normalizeSafeInternalPath(input.path),
    environment: input.environment,
    subject: {
      pageTitle: normalizeBoundedText(input.pageTitle, SAFE_IDENTIFIER_MAX_LEN),
      environmentName: normalizeBoundedText(
        input.environmentName,
        SAFE_IDENTIFIER_MAX_LEN,
      ),
      summary: normalizeBoundedText(input.summary, SAFE_SUMMARY_MAX_LEN),
    },
    recommendedMcpTools:
      safeTools.length > 0 ? safeTools : DEFAULT_PAGE_ASSISTANT_MCP_TOOLS,
  });
}

export function formatAgentContextPack(
  envelope: AgentContextEnvelopeV1,
  locale?: string,
): string {
  const isChinese = typeof locale === "string" && locale.toLowerCase().startsWith("zh");
  const header = isChinese
    ? [
        "ControlHub 智能体上下文：请使用本地智能体（Codex / Claude Code / Gemini CLI）通过 `controlhub-mcp` 调用 `recommendedMcpTools` 中的工具继续排查。",
        "请严格遵守只读治理边界（勿请求凭据或 DSN）；仅当操作员显式授予 `investigations:draft` 时，才可调用 `save_investigation_draft` 保存个人草稿。",
      ].join("\n")
    : [
        "ControlHub agent context: use your local agent (Codex / Claude Code / Gemini CLI) with `controlhub-mcp` and `recommendedMcpTools`.",
        "Stay within read-only governance (never request credentials or DSNs); only call `save_investigation_draft` for a personal draft if `investigations:draft` was explicitly granted.",
      ].join("\n");

  return `${header}\n\n\`\`\`json\n${JSON.stringify(envelope, null, 2)}\n\`\`\``;
}

export function buildControlHubCodexTomlSnippet(): string {
  return [
    "[mcp_servers.controlhub]",
    'command = "controlhub-mcp"',
    'env_vars = ["CONTROLHUB_MCP_URL", "CONTROLHUB_PERSONAL_TOKEN"]',
  ].join("\n");
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function buildControlHubShellEnvSnippet(
  input: ControlHubMcpConfigInput = {},
): string {
  const mcpUrl = resolveConfiguredControlHubMcpUrl(input.origin);
  const token =
    normalizeNonEmptyString(input.tokenPlaceholderOrSecret) ??
    DEFAULT_MCP_TOKEN_PLACEHOLDER;
  return [
    `export CONTROLHUB_MCP_URL=${shellSingleQuote(mcpUrl)}`,
    `export CONTROLHUB_PERSONAL_TOKEN=${shellSingleQuote(token)}`,
  ].join("\n");
}

export function buildControlHubMcpConfigSnippet(
  input: ControlHubMcpConfigInput = {},
): string {
  const mcpUrl = resolveConfiguredControlHubMcpUrl(input.origin);
  const token =
    normalizeNonEmptyString(input.tokenPlaceholderOrSecret) ??
    DEFAULT_MCP_TOKEN_PLACEHOLDER;

  return JSON.stringify(
    {
      mcpServers: {
        controlhub: {
          command: "controlhub-mcp",
          env: {
            CONTROLHUB_MCP_URL: mcpUrl,
            CONTROLHUB_PERSONAL_TOKEN: token,
          },
        },
      },
    },
    null,
    2,
  );
}
