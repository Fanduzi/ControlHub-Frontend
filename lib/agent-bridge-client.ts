import {
  DEFAULT_MCP_URL_PLACEHOLDER,
  containsSecretLikePattern,
  resolveConfiguredControlHubMcpUrl,
  type AgentContextEnvelopeV1,
} from "@/lib/agent-context";

export const AGENT_BRIDGE_PROTOCOL_VERSION = "controlhub.agent-bridge/v1" as const;
export const DEFAULT_BRIDGE_URL = "http://127.0.0.1:4318" as const;
export const BRIDGE_PERSISTED_TOKEN_STORAGE_KEY = "controlhub.byoa.bridge-token.v1" as const;
const RPC_TIMEOUT_MS = 15_000;
const SESSION_TURN_TIMEOUT_MS = 45_000;

export type BridgeAction =
  | "query_assist"
  | "investigation_draft"
  | "topology_qa"
  | "incident_triage"
  | "console_assistant";

export type BridgeEffortLevel = "low" | "medium" | "high" | "xhigh";

// Mirrors MCPToolsForAction in the bridge backend.
export const BRIDGE_ACTION_ALLOWED_MCP_TOOLS: Record<BridgeAction, readonly string[]> = {
  query_assist: ["list_targets", "describe_table", "explain_query", "get_pg_lock_evidence"],
  investigation_draft: [
    "list_resources", "get_resource_profile", "traverse_topology", "list_targets",
    "describe_table", "explain_query", "get_pg_lock_evidence", "get_service_investigation",
    "get_deployment_investigation", "list_investigations", "get_investigation", "save_investigation_draft",
  ],
  topology_qa: [
    "list_resources", "get_resource_profile", "traverse_topology", "get_blast_radius",
    "get_service_investigation", "get_deployment_investigation", "list_investigations", "get_investigation",
  ],
  incident_triage: [
    "list_resources", "get_resource_profile", "traverse_topology", "get_blast_radius",
    "list_incidents", "get_incident", "list_changes", "get_change",
    "list_governance_windows", "list_runbooks", "get_runbook", "dry_run_runbook",
    "get_sre_metrics", "list_service_slos", "list_discovery_runs",
    "get_service_investigation", "get_deployment_investigation",
    "list_investigations", "get_investigation",
    "get_postmortem_draft", "save_postmortem_draft",
  ],
  console_assistant: [
    "get_mcp_capabilities",
    "list_targets", "describe_table", "run_readonly_query", "search_redis_keys",
    "get_pg_lock_evidence", "explain_query", "explain_column_masking",
    "list_resources", "get_resource_profile",
    "traverse_topology", "get_blast_radius",
    "get_service_investigation", "get_deployment_investigation",
    "list_investigations", "get_investigation", "save_investigation_draft",
    "list_incidents", "get_incident", "list_changes", "get_change",
    "list_governance_windows", "list_runbooks", "get_runbook", "dry_run_runbook",
    "get_sre_metrics", "list_service_slos", "list_discovery_runs",
    "get_postmortem_draft", "save_postmortem_draft",
    "lint_sql_change", "create_sql_change_draft", "run_sql_change_precheck",
    "diff_database_schema",
    "list_my_query_access_requests", "request_query_access",
  ],
};

export const filterBridgeMcpTools = (action: BridgeAction, tools: readonly string[]): string[] =>
  tools.filter((tool) => BRIDGE_ACTION_ALLOWED_MCP_TOOLS[action].includes(tool));

export interface BridgeAdapterInfo {
  id: string;
  displayName: string;
  available: boolean;
  unavailableReason?: string;
  cliVersion?: string;
  supportsModelSelection?: boolean;
  supportsEffort?: boolean;
  supportsEphemeralToggle?: boolean;
  defaultModel?: string;
  availableModels?: string[];
}
export interface BridgeWorkspaceInfo { id: string; label: string }
export interface BridgeCapabilities {
  protocolVersion: string;
  bridgeVersion: string;
  mcpConfigured: boolean;
  mcpToolCount?: number;
  mcpBinaryAvailable?: boolean;
  mcpUnavailableReason?: string;
  persistentPairing?: boolean;
  adapters: BridgeAdapterInfo[];
  workspaces: BridgeWorkspaceInfo[];
}
export interface BridgeMcpConfigureInput {
  mcpUrl: string;
  personalToken: string;
  allowInsecureLoopback?: boolean;
}
export interface BridgeHealthResponse {
  ok: boolean;
  protocolVersion: string;
  bridgeVersion: string;
  pairingAvailable: boolean;
  persistentPairing?: boolean;
  adapters?: BridgeAdapterInfo[];
}
export interface BridgePairResponse {
  sessionToken: string;
  expiresAt: string;
  idleTimeoutSeconds?: number;
  persistent?: boolean;
  capabilities: BridgeCapabilities;
}
export interface BridgeSessionCreateInput {
  adapter: string;
  workspaceId?: string;
  action: BridgeAction;
  context: AgentContextEnvelopeV1;
  model?: string;
  effort?: BridgeEffortLevel;
  ephemeral?: boolean;
}
export interface BridgeSessionResponse { sessionId: string; adapter: string; action: BridgeAction; workspaceId?: string; createdAt: string }
export interface BridgeTurnStartInput { prompt: string; context?: AgentContextEnvelopeV1 }
export interface BridgeTurnStartResponse { turnId: string }
export interface BridgeTurnCancelResponse { canceled: boolean }
export type BridgeApprovalDecision = "approve" | "decline" | "cancel";
export interface BridgeApprovalOption { optionId: string; name: string; kind?: string }
export interface BridgeApprovalResolveInput { decision: BridgeApprovalDecision; optionId?: string }
export interface BridgeApprovalResolveResponse { approvalId: string; decision: BridgeApprovalDecision; optionId?: string }

export interface PersistedBridgeToken {
  bridgeUrl: string;
  sessionToken: string;
  expiresAt: string;
}

const BRIDGE_EVENT_TYPES = [
  "session.ready", "turn.started", "turn.delta", "message.delta", "assistant.delta", "reasoning.delta",
  "tool.started", "tool.progress", "tool.completed", "approval.requested", "approval.resolved",
  "turn.completed", "turn.failed", "session.closed",
] as const;

export type BridgeEventType = (typeof BRIDGE_EVENT_TYPES)[number];
const bridgeEventTypes = new Set<string>(BRIDGE_EVENT_TYPES);

export interface BridgeEvent<TType extends string = BridgeEventType, TPayload = Record<string, unknown>> {
  seq: number; timestamp: string; sessionId: string; turnId?: string; type: TType; payload: TPayload;
}
export interface BridgeRequestOptions { signal?: AbortSignal; fetchImpl?: typeof fetch }
export interface StreamBridgeEventsOptions extends BridgeRequestOptions {
  afterSeq?: number; connectTimeoutMs?: number; onEvent: (event: BridgeEvent) => void; onOpen?: () => void;
}

const KNOWN_ERROR_CODES = new Set([
  "unauthorized", "forbidden", "rate_limited", "bad_request", "not_found",
  "turn_in_progress", "session_limit_reached", "adapter_unavailable", "payload_too_large",
  "internal_error", "protocol_mismatch", "invalid_response", "invalid_loopback_url", "network_error",
  "stream_disconnected", "turn_failed", "turn_canceled", "approval_failed", "process_exited", "replay_gap",
]);

const HTTP_STATUS_FALLBACK: Record<number, string> = {
  400: "bad_request", 401: "unauthorized", 403: "forbidden", 404: "not_found",
  409: "turn_in_progress", 410: "replay_gap", 413: "payload_too_large", 429: "rate_limited",
};

const LOOPBACK_URL_RE = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?(?:[/?#]|$)/i;

export const normalizeBridgeErrorCode = (raw: unknown): string =>
  typeof raw === "string" && KNOWN_ERROR_CODES.has(raw) ? raw : "unknown_error";

export class BridgeClientError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(code: unknown, status: number) {
    const safeCode = normalizeBridgeErrorCode(code);
    super(safeCode);
    this.name = "BridgeClientError";
    this.code = safeCode;
    this.status = status;
  }
}

export const isBridgeAuthError = (error: unknown): boolean =>
  error instanceof BridgeClientError && error.status === 401;

export function normalizeLoopbackBridgeUrl(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f\s\\@]/.test(trimmed)) return null;
  const match = LOOPBACK_URL_RE.exec(trimmed);
  if (!match) return null;
  if (match[2] !== undefined) {
    const port = Number(match[2]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  }
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password || parsed.origin === "null") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "::1" ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function resolveSafeBrowserOrigin(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const raw = window.location?.origin;
  if (!raw || raw === "null" || containsSecretLikePattern(raw)) return undefined;
  try {
    const parsed = new URL(raw);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin !== "null" ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
}

export function resolveRealtimeMcpTargetOrigin(
  rawOrigin?: string,
): { mcpUrl: string; allowInsecureLoopback: boolean } | null {
  if (rawOrigin === undefined) {
    const configured = resolveConfiguredControlHubMcpUrl();
    if (configured !== DEFAULT_MCP_URL_PLACEHOLDER) {
      return { mcpUrl: configured, allowInsecureLoopback: false };
    }
  }
  const candidate = rawOrigin ?? resolveSafeBrowserOrigin();
  if (!candidate || candidate === "null" || containsSecretLikePattern(candidate)) {
    return null;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.origin === "null" || parsed.username || parsed.password) {
      return null;
    }
    if (parsed.protocol === "https:") {
      return { mcpUrl: parsed.origin, allowInsecureLoopback: false };
    }
    if (parsed.protocol === "http:") {
      const host = parsed.hostname.toLowerCase();
      if (host === "127.0.0.1" || host === "[::1]" || host === "::1") {
        return { mcpUrl: parsed.origin, allowInsecureLoopback: true };
      }
      if (host === "localhost") {
        const portSuffix = parsed.port ? `:${parsed.port}` : "";
        return { mcpUrl: `http://127.0.0.1${portSuffix}`, allowInsecureLoopback: true };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function savePersistedBridgeToken(entry: PersistedBridgeToken): void {
  if (typeof window === "undefined") return;
  const normalized = normalizeLoopbackBridgeUrl(entry.bridgeUrl);
  if (!normalized || !entry.sessionToken.trim()) return;
  try {
    window.localStorage.setItem(
      BRIDGE_PERSISTED_TOKEN_STORAGE_KEY,
      JSON.stringify({
        bridgeUrl: normalized,
        sessionToken: entry.sessionToken,
        expiresAt: entry.expiresAt,
      }),
    );
  } catch {
    // Ignore storage quota / private browsing errors cleanly.
  }
}

export function loadPersistedBridgeToken(): PersistedBridgeToken | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BRIDGE_PERSISTED_TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedBridgeToken> | null;
    const normalized = parsed?.bridgeUrl ? normalizeLoopbackBridgeUrl(parsed.bridgeUrl) : null;
    if (!normalized || !parsed?.sessionToken || typeof parsed.sessionToken !== "string") {
      return null;
    }
    const expiresAt = typeof parsed.expiresAt === "string" ? parsed.expiresAt : "";
    if (expiresAt) {
      const expMs = Date.parse(expiresAt);
      if (!Number.isNaN(expMs) && expMs <= Date.now()) {
        clearPersistedBridgeToken();
        return null;
      }
    }
    return { bridgeUrl: normalized, sessionToken: parsed.sessionToken, expiresAt };
  } catch {
    return null;
  }
}

export function clearPersistedBridgeToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(BRIDGE_PERSISTED_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage access errors cleanly.
  }
}

const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function validateCapabilities(value: unknown, status: number): BridgeCapabilities {
  const b = value as Partial<BridgeCapabilities> | null;
  if (
    b?.protocolVersion !== AGENT_BRIDGE_PROTOCOL_VERSION ||
    typeof b.bridgeVersion !== "string" || typeof b.mcpConfigured !== "boolean" ||
    !Array.isArray(b.adapters) || !b.adapters.every((a) => isNonEmptyString(a?.id) && isNonEmptyString(a.displayName) && typeof a.available === "boolean") ||
    !Array.isArray(b.workspaces) || !b.workspaces.every((w) => isNonEmptyString(w?.id) && isNonEmptyString(w.label))
  ) throw new BridgeClientError("protocol_mismatch", status);
  return b as BridgeCapabilities;
}

const combineSignals = (callerSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal => {
  const timeout = AbortSignal.timeout(timeoutMs);
  return callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
};

async function parseBridgeHttpError(response: Response): Promise<BridgeClientError> {
  const fallback = HTTP_STATUS_FALLBACK[response.status] ?? (response.status >= 500 ? "internal_error" : "unknown_error");
  try {
    const body = JSON.parse((await response.text()).slice(0, 2048)) as { code?: unknown; error?: string | { code?: unknown } } | null;
    const code = body?.code ?? (typeof body?.error === "string" ? body.error : body?.error?.code);
    return new BridgeClientError(code ?? fallback, response.status);
  } catch {
    return new BridgeClientError(fallback, response.status);
  }
}

const authHeaders = (token: string, extra?: Record<string, string>) =>
  ({ Authorization: `Bearer ${token}`, Accept: "application/json", ...extra });

async function bridgeFetch(
  bridgeUrl: string, path: string, init: RequestInit,
  options: BridgeRequestOptions & { timeoutMs?: number; expectedStatus?: number } = {},
): Promise<Response> {
  const origin = normalizeLoopbackBridgeUrl(bridgeUrl);
  if (!origin) throw new BridgeClientError("invalid_loopback_url", 0);
  const fetchFn = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(`${origin}${path}`, {
      ...init, cache: "no-store", mode: "cors", credentials: "omit", redirect: "error",
      signal: options.timeoutMs === 0 ? options.signal : combineSignals(options.signal, options.timeoutMs ?? RPC_TIMEOUT_MS),
    });
  } catch {
    options.signal?.throwIfAborted();
    throw new BridgeClientError("network_error", 0);
  }
  if (response.status === 401) { void response.body?.cancel().catch(() => {}); throw new BridgeClientError("unauthorized", 401); }
  if (response.status === 410) { void response.body?.cancel().catch(() => {}); throw new BridgeClientError("replay_gap", 410); }
  if (!response.ok) throw await parseBridgeHttpError(response);
  if (options.expectedStatus !== undefined && response.status !== options.expectedStatus) {
    throw new BridgeClientError("invalid_response", response.status);
  }
  return response;
}

async function bridgeJson<T>(
  bridgeUrl: string, path: string, init: RequestInit,
  options?: BridgeRequestOptions & { timeoutMs?: number; expectedStatus?: number },
): Promise<{ status: number; data: T }> {
  const response = await bridgeFetch(bridgeUrl, path, init, options);
  try {
    return { status: response.status, data: (await response.json()) as T };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new BridgeClientError("protocol_mismatch", response.status);
  }
}

export async function checkBridgeHealth(bridgeUrl: string, options?: BridgeRequestOptions): Promise<BridgeHealthResponse> {
  return (await bridgeJson<BridgeHealthResponse>(bridgeUrl, "/v1/health", { method: "GET", headers: { Accept: "application/json" } }, options)).data;
}

export async function pairBridge(bridgeUrl: string, pairingCode: string, options?: BridgeRequestOptions): Promise<BridgePairResponse> {
  type RawPairResponse = Partial<BridgePairResponse> & { token?: string };
  const { status, data } = await bridgeJson<RawPairResponse | null>(bridgeUrl, "/v1/pair", {
    method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ pairingCode: pairingCode.trim() }),
  }, options);
  const resolvedToken = isNonEmptyString(data?.sessionToken)
    ? data.sessionToken
    : isNonEmptyString(data?.token)
      ? data.token
      : null;
  try {
    if (!resolvedToken || !isNonEmptyString(data?.expiresAt)) throw new BridgeClientError("protocol_mismatch", status);
    const capabilities = validateCapabilities(data.capabilities, status);
    // Strict persistence gate: only top-level `data.persistent === true` authorizes persistence.
    const persistent = data.persistent === true;
    return {
      sessionToken: resolvedToken,
      expiresAt: data.expiresAt,
      ...(typeof data.idleTimeoutSeconds === "number" ? { idleTimeoutSeconds: data.idleTimeoutSeconds } : {}),
      persistent,
      capabilities,
    };
  } catch (error) {
    if (resolvedToken) void disconnectBridge(bridgeUrl, resolvedToken, { fetchImpl: options?.fetchImpl }).catch(() => {});
    throw error;
  }
}

export async function disconnectBridge(bridgeUrl: string, sessionToken: string, options?: BridgeRequestOptions): Promise<void> {
  await bridgeFetch(bridgeUrl, "/v1/auth/session", { method: "DELETE", headers: authHeaders(sessionToken), keepalive: true }, options);
}

export async function getBridgeCapabilities(bridgeUrl: string, sessionToken: string, options?: BridgeRequestOptions): Promise<BridgeCapabilities> {
  const { status, data } = await bridgeJson<unknown>(bridgeUrl, "/v1/capabilities", { method: "GET", headers: authHeaders(sessionToken) }, options);
  return validateCapabilities(data, status);
}

export async function rescanBridgeCapabilities(bridgeUrl: string, sessionToken: string, options?: BridgeRequestOptions): Promise<BridgeCapabilities> {
  const { status, data } = await bridgeJson<unknown>(bridgeUrl, "/v1/rescan", { method: "POST", headers: authHeaders(sessionToken) }, options);
  return validateCapabilities(data, status);
}

export async function configureBridgeMcp(
  bridgeUrl: string,
  sessionToken: string,
  input: BridgeMcpConfigureInput,
  options?: BridgeRequestOptions,
): Promise<BridgeCapabilities> {
  const { status, data } = await bridgeJson<unknown>(
    bridgeUrl,
    "/v1/mcp/configure",
    {
      method: "POST",
      headers: authHeaders(sessionToken, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        mcpUrl: input.mcpUrl,
        personalToken: input.personalToken,
        ...(typeof input.allowInsecureLoopback === "boolean"
          ? { allowInsecureLoopback: input.allowInsecureLoopback }
          : {}),
      }),
    },
    options,
  );
  return validateCapabilities(data, status);
}

export async function clearBridgeMcp(
  bridgeUrl: string,
  sessionToken: string,
  options?: BridgeRequestOptions,
): Promise<BridgeCapabilities> {
  const { status, data } = await bridgeJson<unknown>(
    bridgeUrl,
    "/v1/mcp/configure",
    { method: "DELETE", headers: authHeaders(sessionToken) },
    options,
  );
  return validateCapabilities(data, status);
}

export async function createBridgeSession(
  bridgeUrl: string, sessionToken: string, input: BridgeSessionCreateInput, options?: BridgeRequestOptions,
): Promise<BridgeSessionResponse> {
  const { status, data } = await bridgeJson<Partial<BridgeSessionResponse> | null>(bridgeUrl, "/v1/sessions", {
    method: "POST", headers: authHeaders(sessionToken, { "Content-Type": "application/json" }), body: JSON.stringify(input),
  }, { ...options, timeoutMs: SESSION_TURN_TIMEOUT_MS });
  if (!isNonEmptyString(data?.sessionId)) throw new BridgeClientError("protocol_mismatch", status);
  return data as BridgeSessionResponse;
}

export async function startBridgeTurn(
  bridgeUrl: string, sessionToken: string, sessionId: string, input: BridgeTurnStartInput, options?: BridgeRequestOptions,
): Promise<BridgeTurnStartResponse> {
  const { status, data } = await bridgeJson<Partial<BridgeTurnStartResponse> | null>(
    bridgeUrl, `/v1/sessions/${encodeURIComponent(sessionId)}/turns`,
    { method: "POST", headers: authHeaders(sessionToken, { "Content-Type": "application/json" }), body: JSON.stringify(input) },
    { ...options, timeoutMs: SESSION_TURN_TIMEOUT_MS, expectedStatus: 202 },
  );
  if (!isNonEmptyString(data?.turnId)) throw new BridgeClientError("protocol_mismatch", status);
  return { turnId: data.turnId };
}

export async function cancelBridgeTurn(
  bridgeUrl: string, sessionToken: string, sessionId: string, options?: BridgeRequestOptions,
): Promise<BridgeTurnCancelResponse> {
  const { status, data } = await bridgeJson<Partial<BridgeTurnCancelResponse> | null>(
    bridgeUrl, `/v1/sessions/${encodeURIComponent(sessionId)}/cancel`,
    { method: "POST", headers: authHeaders(sessionToken) }, options,
  );
  if (typeof data?.canceled !== "boolean") throw new BridgeClientError("protocol_mismatch", status);
  return { canceled: data.canceled };
}

export async function resolveBridgeApproval(
  bridgeUrl: string, sessionToken: string, sessionId: string, approvalId: string, input: BridgeApprovalResolveInput, options?: BridgeRequestOptions,
): Promise<BridgeApprovalResolveResponse> {
  return (await bridgeJson<BridgeApprovalResolveResponse>(
    bridgeUrl, `/v1/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(approvalId)}`,
    { method: "POST", headers: authHeaders(sessionToken, { "Content-Type": "application/json" }), body: JSON.stringify(input) },
    options,
  )).data;
}

export async function closeBridgeSession(bridgeUrl: string, sessionToken: string, sessionId: string, options?: BridgeRequestOptions): Promise<void> {
  await bridgeFetch(bridgeUrl, `/v1/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE", headers: authHeaders(sessionToken) }, options);
}

function parseSseEventFrame(frame: string): BridgeEvent | null {
  const dataLines = frame.split("\n").filter((l) => l.startsWith("data:")).map((l) => (l.startsWith("data: ") ? l.slice(6) : l.slice(5)));
  if (!dataLines.length) return null;
  try {
    const p = JSON.parse(dataLines.join("\n")) as Partial<BridgeEvent> | null;
    if (typeof p?.seq !== "number" || !Number.isSafeInteger(p.seq) || p.seq <= 0 || !isNonEmptyString(p.sessionId) || !p.type || !bridgeEventTypes.has(p.type)) {
      return null;
    }
    let payload = p.payload && typeof p.payload === "object" ? p.payload : {};
    if (p.type === "turn.failed") payload = { code: normalizeBridgeErrorCode(payload.code) };
    return {
      seq: p.seq, timestamp: typeof p.timestamp === "string" ? p.timestamp : "",
      sessionId: p.sessionId, ...(typeof p.turnId === "string" ? { turnId: p.turnId } : {}),
      type: p.type, payload,
    };
  } catch {
    return null;
  }
}

export async function streamBridgeEvents(
  bridgeUrl: string, sessionToken: string, sessionId: string, options: StreamBridgeEventsOptions,
): Promise<void> {
  if (options.signal?.aborted) return;
  const afterSeq = typeof options.afterSeq === "number" && Number.isFinite(options.afterSeq) && options.afterSeq >= 0 ? Math.trunc(options.afterSeq) : 0;
  const connectController = new AbortController();
  const abortConnect = () => connectController.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", abortConnect, { once: true });
  const connectTimer = setTimeout(() => connectController.abort(), options.connectTimeoutMs ?? RPC_TIMEOUT_MS);
  let response: Response;
  try {
    response = await bridgeFetch(
      bridgeUrl, `/v1/sessions/${encodeURIComponent(sessionId)}/events?afterSeq=${afterSeq}`,
      { method: "GET", headers: { Authorization: `Bearer ${sessionToken}`, Accept: "text/event-stream" } },
      { ...options, signal: connectController.signal, timeoutMs: 0 },
    );
  } catch (error) {
    options.signal?.removeEventListener("abort", abortConnect);
    options.signal?.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(connectTimer);
  }
  if (options.signal?.aborted) {
    options.signal?.removeEventListener("abort", abortConnect);
    void response.body?.cancel().catch(() => {});
    return;
  }
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (!response.body || contentType !== "text/event-stream") {
    options.signal?.removeEventListener("abort", abortConnect);
    void response.body?.cancel().catch(() => {});
    throw new BridgeClientError("protocol_mismatch", response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const onAbort = () => { void reader.cancel().catch(() => {}); };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  let buffer = "";
  let trailingCr = "";
  let lastSeq = afterSeq;

  try {
    options.onOpen?.();
    while (!options.signal?.aborted) {
      const { value, done } = await reader.read();
      if (options.signal?.aborted) return;
      const chunk = trailingCr + (done ? decoder.decode() : decoder.decode(value, { stream: true }));
      if (!done && chunk.endsWith("\r")) {
        trailingCr = "\r";
        buffer += chunk.slice(0, -1).replace(/\r\n?/g, "\n");
      } else {
        trailingCr = "";
        buffer += chunk.replace(/\r\n?/g, "\n");
      }
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        if (options.signal?.aborted) return;
        const event = parseSseEventFrame(frame);
        if (event && event.sessionId === sessionId && event.seq > lastSeq) {
          lastSeq = event.seq;
          options.onEvent(event);
        }
      }
      if (done) break;
    }
  } catch {
    if (options.signal?.aborted) return;
    throw new BridgeClientError("stream_disconnected", 0);
  } finally {
    options.signal?.removeEventListener("abort", abortConnect);
    options.signal?.removeEventListener("abort", onAbort);
    await reader.cancel().catch(() => {});
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
}
