import { CONTROLLED_ERROR_CODES } from "@/lib/controlled-error-codes";
import type { ExplainRisk, ExplainRiskCode } from "@/types/query-execution";
import type { InvestigationVisibility } from "@/types/investigation";
import type { InvestigationErrorRate, InvestigationLatency } from "@/types/resource";

export const AGENT_CONTEXT_SCHEMA_V1 = "controlhub.agent-context/v1" as const;

export type AgentContextKind =
  | "query_error"
  | "query_explain"
  | "query_execution"
  | "service_investigation"
  | "saved_investigation"
  | "topology";

export interface AgentContextEnvironment {
  id?: number | null;
  name?: string | null;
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
  path?: string | null;
  environment?: AgentContextEnvironment | null;
  targetId: number;
  targetName?: string | null;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
  errorCode?: string | null;
  templateMode?: boolean;
}

export interface QueryExplainContextInput {
  origin?: string | null;
  path?: string | null;
  environment?: AgentContextEnvironment | null;
  targetId: number;
  targetName?: string | null;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
  risks: readonly (ExplainRisk | ExplainRiskCode | string)[];
  nodeCount: number;
  truncated: boolean;
}

export interface QueryExecutionContextInput {
  origin?: string | null;
  path?: string | null;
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
  path?: string | null;
  environmentName?: string | null;
  serviceId: number;
  serviceName: string;
  environmentId: number;
  windowStart: string;
  windowEnd: string;
  deploymentEventId?: string | null;
  dependencyIds: readonly number[];
  topologyTruncated: boolean;
  deploymentTruncated: boolean;
  latencyState?: InvestigationLatency["state"] | null;
  errorRateState?: InvestigationErrorRate["state"] | null;
}

export interface SavedInvestigationContextInput {
  origin?: string | null;
  path?: string | null;
  environmentName?: string | null;
  runId: number;
  serviceId: number;
  serviceName: string;
  environmentId: number;
  visibility?: InvestigationVisibility | null;
  windowStart: string;
  windowEnd: string;
  deploymentEventId?: string | null;
  topologyTruncated: boolean;
  deploymentTruncated: boolean;
  executionId?: string | null;
  hasExecution?: boolean;
  ownerOnlyRedacted?: boolean;
  ownedByCaller?: boolean;
}

export interface TopologyContextInput {
  origin?: string | null;
  path?: string | null;
  environment?: AgentContextEnvironment | null;
  rootResourceId: number;
  environmentId?: number | null;
  depth: number;
  direction?: string | null;
  relationType?: string | null;
  focusedNodeId?: number | null;
  focusedNodeName?: string | null;
  truncated?: boolean;
  problemCount?: number | null;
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

const DEFAULT_MCP_ORIGIN_PLACEHOLDER = "https://controlhub.example.com";
const DEFAULT_MCP_TOKEN_PLACEHOLDER = "<YOUR_PERSONAL_TOKEN>";

function normalizeNonEmptyString(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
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

function normalizePath(value: string | null | undefined, fallback: string): string {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed) return fallback;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function normalizeFiniteNumber(value: number | null | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value;
}

function normalizeControlledErrorCode(value: string | null | undefined): string | undefined {
  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed) return undefined;
  return CONTROLLED_ERROR_CODE_SET.has(trimmed) ? trimmed : undefined;
}

function normalizeEnvironment(
  env: AgentContextEnvironment | null | undefined,
): AgentContextEnvironment | undefined {
  if (!env) return undefined;
  const id = normalizeFiniteNumber(env.id);
  const name = normalizeNonEmptyString(env.name);
  if (id === undefined && name === undefined) return undefined;
  const compact: AgentContextEnvironment = {};
  if (id !== undefined) compact.id = id;
  if (name !== undefined) compact.name = name;
  return compact;
}

function compactSubject(entries: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length === 0) continue;
      result[key] = trimmed;
      continue;
    }
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    result[key] = value;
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
  const envelope: AgentContextEnvelopeV1 = {
    schema: AGENT_CONTEXT_SCHEMA_V1,
    kind: params.kind,
    ...(origin ? { origin } : {}),
    path: params.path,
    ...(environment ? { environment } : {}),
    subject: compactSubject(params.subject),
    recommendedMcpTools: [...params.recommendedMcpTools],
  };
  return envelope;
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
    path: normalizePath(input.path, "/query"),
    environment: input.environment,
    subject: {
      targetId: input.targetId,
      targetName: input.targetName,
      engine: input.engine,
      database: input.database,
      schema: input.schema,
      errorCode: normalizeControlledErrorCode(input.errorCode),
      ...(input.templateMode ? { templateMode: true } : {}),
    },
    recommendedMcpTools: ["describe_table", "explain_query", "run_readonly_query"],
  });
}

export function buildQueryExplainContext(input: QueryExplainContextInput): AgentContextEnvelopeV1 {
  const nodeCount =
    typeof input.nodeCount === "number" && Number.isFinite(input.nodeCount) && input.nodeCount >= 0
      ? Math.trunc(input.nodeCount)
      : 0;
  return createEnvelope({
    kind: "query_explain",
    origin: input.origin,
    path: normalizePath(input.path, "/query"),
    environment: input.environment,
    subject: {
      targetId: input.targetId,
      targetName: input.targetName,
      engine: input.engine,
      database: input.database,
      schema: input.schema,
      risks: normalizeExplainRisks(input.risks),
      nodeCount,
      truncated: Boolean(input.truncated),
    },
    recommendedMcpTools: ["explain_query", "describe_table", "get_resource_profile"],
  });
}

export function buildQueryExecutionContext(
  input: QueryExecutionContextInput,
): AgentContextEnvelopeV1 {
  const normalizedEngine = normalizeNonEmptyString(input.engine);
  const isPostgres = normalizedEngine?.toLowerCase() === "postgresql";
  const executionId =
    typeof input.executionId === "string"
      ? normalizeNonEmptyString(input.executionId)
      : normalizeFiniteNumber(input.executionId);
  return createEnvelope({
    kind: "query_execution",
    origin: input.origin,
    path: normalizePath(input.path, "/query"),
    environment: input.environment,
    subject: {
      targetId: input.targetId,
      engine: normalizedEngine,
      database: input.database,
      schema: input.schema,
      executionId,
      status: input.status,
      errorCode: normalizeControlledErrorCode(input.errorCode),
      rowCount: normalizeFiniteNumber(input.rowCount),
      durationMs: normalizeFiniteNumber(input.durationMs),
    },
    recommendedMcpTools: isPostgres
      ? ["get_pg_lock_evidence", "describe_table", "explain_query"]
      : ["describe_table", "explain_query", "run_readonly_query"],
  });
}

export function buildServiceInvestigationContext(
  input: ServiceInvestigationContextInput,
): AgentContextEnvelopeV1 {
  const dependencyIds = Array.from(
    new Set(input.dependencyIds.filter((id) => Number.isSafeInteger(id) && id > 0)),
  );
  return createEnvelope({
    kind: "service_investigation",
    origin: input.origin,
    path: normalizePath(input.path, `/resources/${input.serviceId}`),
    environment: {
      id: input.environmentId,
      name: input.environmentName,
    },
    subject: {
      serviceId: input.serviceId,
      serviceName: input.serviceName,
      environmentId: input.environmentId,
      windowStart: input.windowStart,
      windowEnd: input.windowEnd,
      deploymentEventId: input.deploymentEventId,
      dependencyIds,
      topologyTruncated: Boolean(input.topologyTruncated),
      deploymentTruncated: Boolean(input.deploymentTruncated),
      latencyState: input.latencyState,
      errorRateState: input.errorRateState,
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
  const visibility: InvestigationVisibility =
    input.visibility === "shared" ? "shared" : "personal";
  const normalizedExecutionId = normalizeNonEmptyString(input.executionId);
  const canIncludeExecutionId =
    !input.ownerOnlyRedacted && input.ownedByCaller !== false;
  const shouldMarkRedacted =
    Boolean(input.ownerOnlyRedacted) ||
    (!canIncludeExecutionId &&
      (input.hasExecution !== false || normalizedExecutionId !== undefined));

  return createEnvelope({
    kind: "saved_investigation",
    origin: input.origin,
    path: normalizePath(input.path, `/investigations/${input.runId}`),
    environment: {
      id: input.environmentId,
      name: input.environmentName,
    },
    subject: {
      runId: input.runId,
      serviceId: input.serviceId,
      serviceName: input.serviceName,
      environmentId: input.environmentId,
      visibility,
      windowStart: input.windowStart,
      windowEnd: input.windowEnd,
      deploymentEventId: input.deploymentEventId,
      topologyTruncated: Boolean(input.topologyTruncated),
      deploymentTruncated: Boolean(input.deploymentTruncated),
      ...(canIncludeExecutionId && normalizedExecutionId
        ? { executionId: normalizedExecutionId }
        : {}),
      ...(shouldMarkRedacted ? { executionRedacted: true } : {}),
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
  const relationType = normalizeNonEmptyString(input.relationType);
  const normalizedRelationType = relationType === "all" ? undefined : relationType;
  const envId = normalizeFiniteNumber(input.environmentId) ?? normalizeFiniteNumber(input.environment?.id);
  const envName = normalizeNonEmptyString(input.environment?.name);
  const problemCount =
    typeof input.problemCount === "number" &&
    Number.isFinite(input.problemCount) &&
    input.problemCount >= 0
      ? Math.trunc(input.problemCount)
      : undefined;

  return createEnvelope({
    kind: "topology",
    origin: input.origin,
    path: normalizePath(input.path, `/resources/${input.rootResourceId}`),
    environment: envId !== undefined || envName !== undefined ? { id: envId, name: envName } : undefined,
    subject: {
      rootResourceId: input.rootResourceId,
      environmentId: normalizeFiniteNumber(input.environmentId),
      depth: input.depth,
      direction: input.direction,
      relationType: normalizedRelationType,
      focusedNodeId: normalizeFiniteNumber(input.focusedNodeId),
      focusedNodeName: input.focusedNodeName,
      ...(typeof input.truncated === "boolean" ? { truncated: input.truncated } : {}),
      problemCount,
    },
    recommendedMcpTools: [
      "traverse_topology",
      "get_resource_profile",
      "get_service_investigation",
      "get_deployment_investigation",
    ],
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
        "请严格遵守 ControlHub 只读治理边界，不得绕过治理策略或请求明文凭据、DSN 或写操作。",
      ].join("\n")
    : [
        "ControlHub agent context: use your local agent (Codex / Claude Code / Gemini CLI) with `controlhub-mcp` and the tools listed in `recommendedMcpTools`.",
        "Respect ControlHub read-only governance boundaries; never request credentials, DSNs, or write mutations.",
      ].join("\n");

  return `${header}\n\n\`\`\`json\n${JSON.stringify(envelope, null, 2)}\n\`\`\``;
}

export function buildControlHubMcpConfigSnippet(
  input: ControlHubMcpConfigInput = {},
): string {
  const origin = normalizeOrigin(input.origin) ?? DEFAULT_MCP_ORIGIN_PLACEHOLDER;
  const token =
    normalizeNonEmptyString(input.tokenPlaceholderOrSecret) ??
    DEFAULT_MCP_TOKEN_PLACEHOLDER;

  return JSON.stringify(
    {
      mcpServers: {
        controlhub: {
          command: "controlhub-mcp",
          env: {
            CONTROLHUB_MCP_URL: origin,
            CONTROLHUB_PERSONAL_TOKEN: token,
          },
        },
      },
    },
    null,
    2,
  );
}
