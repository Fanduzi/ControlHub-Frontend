import type { AgentContextEnvelopeV1 } from "@/lib/agent-context";

export const AGENT_BRIDGE_PROTOCOL_VERSION = "controlhub.agent-bridge/v1" as const;
export const DEFAULT_BRIDGE_URL = "http://127.0.0.1:4318" as const;
const SESSION_CREATE_TIMEOUT_MS = 45_000;
const SESSION_CREATE_BODY_TIMEOUT_MS = 10_000;
const CLOSE_SESSION_TIMEOUT_MS = 10_000;
const APPROVAL_RESOLVE_TIMEOUT_MS = 15_000;
const PAIR_TIMEOUT_MS = 15_000;
const PAIR_BODY_TIMEOUT_MS = 10_000;
const CAPABILITIES_TIMEOUT_MS = 10_000;
const TURN_START_HEADER_TIMEOUT_MS = 35_000;
const TURN_START_BODY_TIMEOUT_MS = 10_000;
const TURN_CANCEL_TIMEOUT_MS = 8_000;
// Backend sends `: keepalive` every 15s; three missed intervals mean the stream is dead.
const DEFAULT_SSE_READ_TIMEOUT_MS = 45_000;
export const DISCONNECT_TIMEOUT_MS = 8_000;

export type BridgeAction = "query_assist" | "investigation_draft" | "topology_qa";

// Mirrors MCPToolsForAction in the bridge backend.
export const BRIDGE_ACTION_ALLOWED_MCP_TOOLS: Record<BridgeAction, readonly string[]> = {
  query_assist: ["list_targets", "describe_table", "explain_query", "get_pg_lock_evidence"],
  investigation_draft: [
    "list_resources", "get_resource_profile", "traverse_topology", "list_targets",
    "describe_table", "explain_query", "get_pg_lock_evidence", "get_service_investigation",
    "get_deployment_investigation", "list_investigations", "get_investigation", "save_investigation_draft",
  ],
  topology_qa: [
    "list_resources", "get_resource_profile", "traverse_topology", "get_service_investigation",
    "get_deployment_investigation", "list_investigations", "get_investigation",
  ],
};

export function filterBridgeMcpTools(action: BridgeAction, tools: readonly string[]): string[] {
  return tools.filter((tool) => BRIDGE_ACTION_ALLOWED_MCP_TOOLS[action].includes(tool));
}

export interface BridgeAdapterInfo {
  id: string;
  displayName: string;
  available: boolean;
  unavailableReason?: string;
}

export interface BridgeWorkspaceInfo {
  id: string;
  label: string;
}

export interface BridgeCapabilities {
  protocolVersion: string;
  bridgeVersion: string;
  mcpConfigured: boolean;
  adapters: BridgeAdapterInfo[];
  workspaces: BridgeWorkspaceInfo[];
}

export interface BridgeHealthResponse {
  ok: boolean;
  protocolVersion: string;
  bridgeVersion: string;
  pairingAvailable: boolean;
}

export interface BridgePairResponse {
  sessionToken: string;
  expiresAt: string;
  capabilities: BridgeCapabilities;
}

export interface BridgeSessionCreateInput {
  adapter: string;
  workspaceId?: string;
  action: BridgeAction;
  context: AgentContextEnvelopeV1;
}

export interface BridgeSessionResponse {
  sessionId: string;
  adapter: string;
  action: BridgeAction;
  workspaceId?: string;
  createdAt: string;
}

export interface BridgeTurnStartInput {
  prompt: string;
  context?: AgentContextEnvelopeV1;
}

export interface BridgeTurnStartResponse {
  turnId: string;
}

export interface BridgeTurnCancelResponse {
  canceled: boolean;
}

export type BridgeApprovalDecision = "approve" | "decline" | "cancel";

export interface BridgeApprovalOption {
  optionId: string;
  name: string;
  kind?: string;
}

export interface BridgeApprovalResolveInput {
  decision: BridgeApprovalDecision;
  optionId?: string;
}

export interface BridgeApprovalResolveResponse {
  approvalId: string;
  decision: BridgeApprovalDecision;
  optionId?: string;
}

const BRIDGE_EVENT_TYPES = [
  "session.ready",
  "turn.started",
  "message.delta",
  "assistant.delta",
  "reasoning.delta",
  "tool.started",
  "tool.progress",
  "tool.completed",
  "approval.requested",
  "approval.resolved",
  "turn.completed",
  "turn.failed",
  "session.closed",
] as const;

export type BridgeEventType = (typeof BRIDGE_EVENT_TYPES)[number];
const bridgeEventTypes = new Set<string>(BRIDGE_EVENT_TYPES);

export interface SessionReadyPayload {
  adapter?: string;
  workspaceId?: string;
}

export interface TurnStartedPayload {
  turnId?: string;
}

export interface MessageDeltaPayload {
  delta?: string;
}

export interface ReasoningDeltaPayload {
  delta?: string;
}

export interface ToolStartedPayload {
  toolCallId?: string;
  name?: string;
  title?: string;
  kind?: string;
}

export interface ToolProgressPayload {
  toolCallId?: string;
  message?: string;
}

export interface ToolCompletedPayload {
  toolCallId?: string;
  name?: string;
  status?: "completed" | "failed" | string;
  summary?: string;
}

export interface ApprovalRequestedPayload {
  approvalId?: string;
  kind?: "command" | "file_change" | "permission" | string;
  title?: string;
  detail?: string;
  command?: string;
  cwd?: string;
  options?: BridgeApprovalOption[];
}

export interface ApprovalResolvedPayload {
  approvalId?: string;
  decision?: BridgeApprovalDecision | string;
  optionId?: string;
}

export interface TurnCompletedPayload {
  turnId?: string;
  stopReason?: string;
}

export interface TurnFailedPayload {
  turnId?: string;
  code?: string;
  message?: string;
}

export interface SessionClosedPayload {
  reason?: string;
}

export interface BridgeEvent<
  TType extends string = BridgeEventType,
  TPayload = Record<string, unknown>,
> {
  seq: number;
  timestamp: string;
  sessionId: string;
  turnId?: string;
  type: TType;
  payload: TPayload;
}

export interface BridgeRequestOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface StreamBridgeEventsOptions extends BridgeRequestOptions {
  afterSeq?: number;
  connectTimeoutMs?: number;
  readTimeoutMs?: number;
  onEvent: (event: BridgeEvent) => void;
  onOpen?: () => void;
}

const ALLOWED_LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const KNOWN_BRIDGE_ERROR_CODES = new Set([
  "unauthorized", "forbidden", "rate_limited", "bad_request", "not_found",
  "turn_in_progress", "session_limit_reached", "adapter_unavailable", "payload_too_large",
  "internal_error", "protocol_mismatch", "invalid_response", "invalid_loopback_url", "network_error",
  "stream_disconnected", "turn_failed", "turn_canceled", "approval_failed", "process_exited", "replay_gap",
]);

export function normalizeBridgeErrorCode(raw: unknown): string {
  return typeof raw === "string" && KNOWN_BRIDGE_ERROR_CODES.has(raw) ? raw : "unknown_error";
}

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

export function isBridgeAuthError(error: unknown): boolean {
  return error instanceof BridgeClientError && error.status === 401;
}

/**
 * Fail-closed loopback URL validator for `controlhub-agent-bridge`.
 * Only accepts `http:` or `https:` origins whose literal host is
 * `127.0.0.1`, `localhost`, or `[::1]` with no embedded credentials.
 * Any path, query, or hash is normalized down to the bare origin.
 */
export function normalizeLoopbackBridgeUrl(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\r\n\0\t\s\\@]/.test(trimmed)) return null;

  const schemeMatch = /^(https?):\/\//i.exec(trimmed);
  if (!schemeMatch) return null;

  const afterScheme = trimmed.slice(schemeMatch[0].length);
  if (!afterScheme) return null;

  const authorityEnd = afterScheme.search(/[/?#]/);
  const authority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  if (!authority) return null;

  let rawHost: string;
  let portPart = "";
  if (authority.startsWith("[")) {
    const closeBracket = authority.indexOf("]");
    if (closeBracket === -1) return null;
    rawHost = authority.slice(0, closeBracket + 1).toLowerCase();
    portPart = authority.slice(closeBracket + 1);
  } else {
    const colonIndex = authority.indexOf(":");
    if (colonIndex === -1) {
      rawHost = authority.toLowerCase();
    } else {
      rawHost = authority.slice(0, colonIndex).toLowerCase();
      portPart = authority.slice(colonIndex);
    }
  }

  if (!ALLOWED_LOOPBACK_HOSTS.has(rawHost)) {
    return null;
  }

  if (portPart !== "") {
    if (!/^:\d{1,5}$/.test(portPart)) return null;
    const portNum = Number(portPart.slice(1));
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return null;
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    if (parsed.origin === "null") return null;
    const parsedHost = parsed.hostname.toLowerCase();
    const canonicalHost = parsedHost === "::1" ? "[::1]" : parsedHost;
    if (!ALLOWED_LOOPBACK_HOSTS.has(canonicalHost)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function requireLoopbackOrigin(bridgeUrl: string): string {
  const origin = normalizeLoopbackBridgeUrl(bridgeUrl);
  if (!origin) {
    throw new BridgeClientError("invalid_loopback_url", 0);
  }
  return origin;
}

async function parseBridgeHttpError(response: Response, signal?: AbortSignal): Promise<BridgeClientError> {
  const fallbackCodes: Record<number, string> = {
    400: "bad_request", 401: "unauthorized", 403: "forbidden", 404: "not_found",
    409: "turn_in_progress", 413: "payload_too_large", 429: "rate_limited",
  };
  const fallback = fallbackCodes[response.status] ?? (response.status >= 500 ? "internal_error" : "unknown_error");
  let abortRead: (() => void) | undefined;
  try {
    signal?.throwIfAborted();
    const text = response.text();
    const raw = signal ? await Promise.race([
      text,
      new Promise<never>((_resolve, reject) => {
        abortRead = () => reject(signal.reason);
        if (signal.aborted) abortRead();
        else signal.addEventListener("abort", abortRead, { once: true });
      }),
    ]) : await text;
    const body = JSON.parse(raw.slice(0, 2048)) as {
      code?: unknown;
      error?: string | { code?: unknown };
    } | null;
    const code = body?.code ?? (typeof body?.error === "string" ? body.error : body?.error?.code);
    return new BridgeClientError(code ?? fallback, response.status);
  } catch {
    return new BridgeClientError(fallback, response.status);
  } finally {
    if (abortRead) signal?.removeEventListener("abort", abortRead);
    if (signal?.aborted) void response.body?.cancel().catch(() => {});
  }
}

async function readBridgeJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new BridgeClientError("protocol_mismatch", response.status);
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateCapabilities(value: unknown, status: number): BridgeCapabilities {
  const body = value as Partial<BridgeCapabilities> | null;
  if (
    body?.protocolVersion !== AGENT_BRIDGE_PROTOCOL_VERSION ||
    typeof body.bridgeVersion !== "string" || typeof body.mcpConfigured !== "boolean" ||
    !Array.isArray(body.adapters) || !body.adapters.every((adapter) =>
      isNonEmptyString(adapter?.id) && isNonEmptyString(adapter.displayName) && typeof adapter.available === "boolean",
    ) ||
    !Array.isArray(body.workspaces) || !body.workspaces.every((workspace) =>
      isNonEmptyString(workspace?.id) && isNonEmptyString(workspace.label),
    )
  ) {
    throw new BridgeClientError("protocol_mismatch", status);
  }
  return body as BridgeCapabilities;
}

function withDeadline(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; reset: (nextTimeoutMs: number) => void; pause: () => void; clear: () => void } {
  callerSignal?.throwIfAborted();
  const controller = new AbortController();
  const abortRequest = () => controller.abort(callerSignal?.reason);
  callerSignal?.addEventListener("abort", abortRequest, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reset = (nextTimeoutMs: number) => {
    if (controller.signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(
      () => controller.abort(new BridgeClientError("network_error", 0)),
      nextTimeoutMs,
    );
  };
  reset(timeoutMs);
  return {
    signal: controller.signal,
    reset,
    pause: () => clearTimeout(timer),
    clear: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", abortRequest);
    },
  };
}

async function performBridgeFetch(
  url: string,
  init: RequestInit,
  options: BridgeRequestOptions & { onHeaders?: () => void; onAccepted?: () => void; expectedStatus?: number } = {},
): Promise<Response> {
  const fetchFn = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(url, {
      ...init,
      cache: "no-store",
      mode: "cors",
      credentials: "omit",
      redirect: "error",
      signal: options.signal,
    });
  } catch {
    options.signal?.throwIfAborted();
    throw new BridgeClientError("network_error", 0);
  }

  options.onHeaders?.();
  // Auth expiry is read from the status alone so a stalled or misleading error body cannot delay or relabel it.
  if (response.status === 401) {
    void response.body?.cancel().catch(() => {});
    throw new BridgeClientError("unauthorized", 401);
  }
  if (!response.ok) {
    throw await parseBridgeHttpError(response, options.signal);
  }
  if (options.expectedStatus !== undefined && response.status !== options.expectedStatus) {
    throw new BridgeClientError("invalid_response", response.status);
  }
  if (response.status === 202) options.onAccepted?.();
  return response;
}

function authHeaders(sessionToken: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${sessionToken}`,
    Accept: "application/json",
    ...extra,
  };
}

export async function checkBridgeHealth(
  bridgeUrl: string,
  options?: BridgeRequestOptions,
): Promise<BridgeHealthResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const response = await performBridgeFetch(
    `${origin}/v1/health`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
    },
    options,
  );
  return (await response.json()) as BridgeHealthResponse;
}

export async function pairBridge(
  bridgeUrl: string,
  pairingCode: string,
  options?: BridgeRequestOptions,
): Promise<BridgePairResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const code = pairingCode.trim();
  const deadline = withDeadline(options?.signal, PAIR_TIMEOUT_MS);
  try {
    const response = await performBridgeFetch(
      `${origin}/v1/pair`,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ pairingCode: code }),
      },
      { ...options, signal: deadline.signal, onHeaders: () => deadline.reset(PAIR_BODY_TIMEOUT_MS) },
    );
    const body = await readBridgeJson(response) as Partial<BridgePairResponse> | null;
    try {
      if (!isNonEmptyString(body?.sessionToken) || !isNonEmptyString(body.expiresAt)) {
        throw new BridgeClientError("protocol_mismatch", response.status);
      }
      return {
        sessionToken: body.sessionToken,
        expiresAt: body.expiresAt,
        capabilities: validateCapabilities(body.capabilities, response.status),
      };
    } catch (error) {
      // The bridge already minted this session, so a rejected pairing must not leave it authorized.
      if (isNonEmptyString(body?.sessionToken)) {
        // Revocation has its own deadline and must preserve the pairing error.
        deadline.clear();
        await disconnectBridge(origin, body.sessionToken, { fetchImpl: options?.fetchImpl }).catch(() => {});
      }
      throw error;
    }
  } catch (error) {
    // A body timeout must preserve the 401 already parsed from the HTTP response.
    if (!isBridgeAuthError(error)) deadline.signal.throwIfAborted();
    throw error;
  } finally {
    deadline.clear();
  }
}

export async function disconnectBridge(
  bridgeUrl: string,
  sessionToken: string,
  options?: BridgeRequestOptions,
): Promise<void> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const deadline = withDeadline(options?.signal, DISCONNECT_TIMEOUT_MS);
  try {
    await performBridgeFetch(
      `${origin}/v1/auth/session`,
      {
        method: "DELETE",
        headers: authHeaders(sessionToken),
        keepalive: true,
      },
      { ...options, signal: deadline.signal },
    );
  } catch (error) {
    if (!isBridgeAuthError(error)) deadline.signal.throwIfAborted();
    throw error;
  } finally {
    deadline.clear();
  }
}

export async function getBridgeCapabilities(
  bridgeUrl: string,
  sessionToken: string,
  options?: BridgeRequestOptions,
): Promise<BridgeCapabilities> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const deadline = withDeadline(options?.signal, CAPABILITIES_TIMEOUT_MS);
  try {
    const response = await performBridgeFetch(
      `${origin}/v1/capabilities`,
      {
        method: "GET",
        headers: authHeaders(sessionToken),
      },
      { ...options, signal: deadline.signal },
    );
    return validateCapabilities(await readBridgeJson(response), response.status);
  } catch (error) {
    if (!isBridgeAuthError(error)) deadline.signal.throwIfAborted();
    throw error;
  } finally {
    deadline.clear();
  }
}

export async function createBridgeSession(
  bridgeUrl: string,
  sessionToken: string,
  input: BridgeSessionCreateInput,
  options?: BridgeRequestOptions,
): Promise<BridgeSessionResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const deadline = withDeadline(options?.signal, SESSION_CREATE_TIMEOUT_MS);
  try {
    const response = await performBridgeFetch(
      `${origin}/v1/sessions`,
      {
        method: "POST",
        headers: authHeaders(sessionToken, { "Content-Type": "application/json" }),
        body: JSON.stringify(input),
      },
      {
        ...options,
        signal: deadline.signal,
        onHeaders: () => deadline.reset(SESSION_CREATE_BODY_TIMEOUT_MS),
      },
    );
    const body = await readBridgeJson(response) as Partial<BridgeSessionResponse> | null;
    if (!isNonEmptyString(body?.sessionId)) throw new BridgeClientError("protocol_mismatch", response.status);
    return body as BridgeSessionResponse;
  } catch (error) {
    if (!isBridgeAuthError(error)) deadline.signal.throwIfAborted();
    throw error;
  } finally {
    deadline.clear();
  }
}

export async function startBridgeTurn(
  bridgeUrl: string,
  sessionToken: string,
  sessionId: string,
  input: BridgeTurnStartInput,
  options?: BridgeRequestOptions & { onAccepted?: () => void },
): Promise<BridgeTurnStartResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const deadline = withDeadline(options?.signal, TURN_START_HEADER_TIMEOUT_MS);
  try {
    const response = await performBridgeFetch(
      `${origin}/v1/sessions/${encodeURIComponent(sessionId)}/turns`,
      {
        method: "POST",
        headers: authHeaders(sessionToken, { "Content-Type": "application/json" }),
        body: JSON.stringify(input),
      },
      {
        ...options,
        signal: deadline.signal,
        expectedStatus: 202,
        onAccepted: () => {
          deadline.pause();
          options?.onAccepted?.();
          deadline.reset(TURN_START_BODY_TIMEOUT_MS);
        },
      },
    );
    const body = await readBridgeJson(response) as Partial<BridgeTurnStartResponse> | null;
    if (!isNonEmptyString(body?.turnId)) throw new BridgeClientError("protocol_mismatch", response.status);
    return { turnId: body.turnId };
  } catch (error) {
    if (!isBridgeAuthError(error)) deadline.signal.throwIfAborted();
    throw error;
  } finally {
    deadline.clear();
  }
}

export async function cancelBridgeTurn(
  bridgeUrl: string,
  sessionToken: string,
  sessionId: string,
  options?: BridgeRequestOptions & { timeoutMs?: number },
): Promise<BridgeTurnCancelResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const deadline = withDeadline(options?.signal, options?.timeoutMs ?? TURN_CANCEL_TIMEOUT_MS);
  try {
    const response = await performBridgeFetch(
      `${origin}/v1/sessions/${encodeURIComponent(sessionId)}/cancel`,
      {
        method: "POST",
        headers: authHeaders(sessionToken),
      },
      { ...options, signal: deadline.signal },
    );
    const body = await readBridgeJson(response) as Partial<BridgeTurnCancelResponse> | null;
    if (typeof body?.canceled !== "boolean") {
      throw new BridgeClientError("protocol_mismatch", response.status);
    }
    return { canceled: body.canceled };
  } catch (error) {
    if (!isBridgeAuthError(error)) deadline.signal.throwIfAborted();
    throw error;
  } finally {
    deadline.clear();
  }
}

export async function resolveBridgeApproval(
  bridgeUrl: string,
  sessionToken: string,
  sessionId: string,
  approvalId: string,
  input: BridgeApprovalResolveInput,
  options?: BridgeRequestOptions,
): Promise<BridgeApprovalResolveResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const deadline = withDeadline(options?.signal, APPROVAL_RESOLVE_TIMEOUT_MS);
  try {
    const response = await performBridgeFetch(
      `${origin}/v1/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(approvalId)}`,
      {
        method: "POST",
        headers: authHeaders(sessionToken, { "Content-Type": "application/json" }),
        body: JSON.stringify(input),
      },
      { ...options, signal: deadline.signal },
    );
    return (await readBridgeJson(response)) as BridgeApprovalResolveResponse;
  } catch (error) {
    if (!isBridgeAuthError(error)) deadline.signal.throwIfAborted();
    throw error;
  } finally {
    deadline.clear();
  }
}

export async function closeBridgeSession(
  bridgeUrl: string,
  sessionToken: string,
  sessionId: string,
  options?: BridgeRequestOptions,
): Promise<void> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const deadline = withDeadline(options?.signal, CLOSE_SESSION_TIMEOUT_MS);
  try {
    await performBridgeFetch(
      `${origin}/v1/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: "DELETE",
        headers: authHeaders(sessionToken),
      },
      { ...options, signal: deadline.signal },
    );
  } finally {
    deadline.clear();
  }
}

function parseSseEventFrame(dataLines: readonly string[]): BridgeEvent | null {
  if (dataLines.length === 0) return null;
  try {
    const parsed = JSON.parse(dataLines.join("\n")) as Partial<BridgeEvent> | null;
    if (
      typeof parsed?.seq !== "number" || !Number.isSafeInteger(parsed.seq) || parsed.seq <= 0 ||
      !isNonEmptyString(parsed.sessionId) || !parsed.type || !bridgeEventTypes.has(parsed.type)
    ) return null;
    let payload = parsed.payload && typeof parsed.payload === "object" ? parsed.payload : {};
    if (parsed.type === "turn.failed") {
      payload = { code: normalizeBridgeErrorCode(payload.code) };
    }
    return {
      seq: parsed.seq,
      timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp : "",
      sessionId: parsed.sessionId,
      ...(typeof parsed.turnId === "string" ? { turnId: parsed.turnId } : {}),
      type: parsed.type,
      payload,
    };
  } catch {
    return null;
  }
}

/**
 * Fetch-based SSE consumer for `GET /v1/sessions/{sessionId}/events`.
 * Supports arbitrary chunk-boundary splitting, CRLF/LF/CR line endings,
 * multi-line `data:` frames, `id:`/`event:` fields, `: keepalive` comments,
 * and deterministic `AbortSignal` cleanup.
 *
 * Ends cleanly on EOF or abort. `onOpen` only runs for a live SSE response.
 */
export async function streamBridgeEvents(
  bridgeUrl: string,
  sessionToken: string,
  sessionId: string,
  options: StreamBridgeEventsOptions,
): Promise<void> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const afterSeq =
    typeof options.afterSeq === "number" && Number.isFinite(options.afterSeq) && options.afterSeq >= 0
      ? Math.trunc(options.afterSeq)
      : 0;
  const url = `${origin}/v1/sessions/${encodeURIComponent(sessionId)}/events?afterSeq=${afterSeq}`;
  const fetchFn = options.fetchImpl ?? fetch;

  if (options.signal?.aborted) {
    return;
  }

  const connectController = new AbortController();
  const abortFetch = () => connectController.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", abortFetch, { once: true });
  const connectTimer = setTimeout(() => connectController.abort(), options.connectTimeoutMs ?? 5000);
  let body: ReadableStream<Uint8Array>;
  try {
    let response: Response;
    try {
      response = await fetchFn(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          Accept: "text/event-stream",
        },
        cache: "no-store",
        mode: "cors",
        credentials: "omit",
        redirect: "error",
        signal: connectController.signal,
      });
    } catch {
      options.signal?.throwIfAborted();
      throw new BridgeClientError("network_error", 0);
    }

    // Auth expiry outranks the abort guard: Reset may already have superseded this stream.
    if (response.status === 401) {
      void response.body?.cancel().catch(() => {});
      throw new BridgeClientError("unauthorized", 401);
    }
    if (options.signal?.aborted) {
      await response.body?.cancel().catch(() => {});
      return;
    }
    if (response.status === 410) {
      void response.body?.cancel().catch(() => {});
      throw new BridgeClientError("replay_gap", response.status);
    }
    if (!response.ok) throw await parseBridgeHttpError(response, connectController.signal);

    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (!response.body || contentType !== "text/event-stream") {
      void response.body?.cancel().catch(() => {});
      throw new BridgeClientError("protocol_mismatch", response.status);
    }
    body = response.body;
  } finally {
    clearTimeout(connectTimer);
    options.signal?.removeEventListener("abort", abortFetch);
  }

  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  const readTimeoutMs = options.readTimeoutMs ?? DEFAULT_SSE_READ_TIMEOUT_MS;

  let buffer = "";
  let skipLeadingLf = false;
  let lastSeq = afterSeq;
  let dataLines: string[] = [];

  const dispatchFrame = () => {
    if (options.signal?.aborted) return;
    const event = parseSseEventFrame(dataLines);
    dataLines = [];
    if (!event || event.sessionId !== sessionId || event.seq <= lastSeq) return;
    lastSeq = event.seq;
    options.onEvent(event);
  };

  const processLine = (line: string) => {
    if (line === "") {
      dispatchFrame();
      return;
    }
    if (line.startsWith(":")) {
      return;
    }
    const colonIdx = line.indexOf(":");
    let field: string;
    let value: string;
    if (colonIdx === -1) {
      field = line;
      value = "";
    } else {
      field = line.slice(0, colonIdx);
      value = line.slice(colonIdx + 1);
      if (value.startsWith(" ")) {
        value = value.slice(1);
      }
    }
    if (field === "data") {
      dataLines.push(value);
    }
  };

  const drainBuffer = (flush: boolean) => {
    if (skipLeadingLf && buffer.startsWith("\n")) {
      buffer = buffer.slice(1);
    }
    skipLeadingLf = false;

    let start = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      const ch = buffer[i];
      if (ch === "\n") {
        processLine(buffer.slice(start, i));
        start = i + 1;
      } else if (ch === "\r") {
        processLine(buffer.slice(start, i));
        if (i + 1 < buffer.length) {
          if (buffer[i + 1] === "\n") {
            i += 1;
          }
          start = i + 1;
        } else {
          // Trailing CR at chunk boundary: next chunk may begin with LF.
          skipLeadingLf = true;
          start = i + 1;
        }
      }
    }

    buffer = buffer.slice(start);
    if (flush && buffer.length > 0) {
      processLine(buffer);
      buffer = "";
    }
  };

  const handleAbort = () => {
    void reader.cancel().catch(() => {});
  };
  options.signal?.addEventListener("abort", handleAbort, { once: true });

  try {
    options.onOpen?.();
    while (!options.signal?.aborted) {
      let readTimer: ReturnType<typeof setTimeout> | undefined;
      let readTimedOut = false;
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = readTimeoutMs > 0
          ? await Promise.race([
              reader.read(),
              new Promise<never>((_, reject) => {
                readTimer = setTimeout(() => {
                  readTimedOut = true;
                  void reader.cancel().catch(() => {});
                  reject(new BridgeClientError("stream_disconnected", 0));
                }, readTimeoutMs);
              }),
            ])
          : await reader.read();
      } finally {
        clearTimeout(readTimer);
      }
      const { value, done } = result;
      if (options.signal?.aborted) return;
      if (readTimedOut) throw new BridgeClientError("stream_disconnected", 0);
      if (done) {
        buffer += decoder.decode();
        drainBuffer(true);
        break;
      }
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        drainBuffer(false);
        if (options.signal?.aborted) return;
      }
    }
  } catch {
    if (options.signal?.aborted) return;
    throw new BridgeClientError("stream_disconnected", 0);
  } finally {
    options.signal?.removeEventListener("abort", handleAbort);
    try {
      await reader.cancel();
    } catch {
      // ignore cancel errors on already closed streams
    }
    try {
      reader.releaseLock();
    } catch {
      // ignore releaseLock errors
    }
  }
}
