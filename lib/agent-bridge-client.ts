import { containsSecretLikePattern, type AgentContextEnvelopeV1 } from "@/lib/agent-context";

export const AGENT_BRIDGE_PROTOCOL_VERSION = "controlhub.agent-bridge/v1" as const;
export const DEFAULT_BRIDGE_URL = "http://127.0.0.1:4318" as const;

export type BridgeAction = "query_assist" | "investigation_draft" | "topology_qa";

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
}

export type BridgeEventType =
  | "session.ready"
  | "turn.started"
  | "message.delta"
  | "reasoning.delta"
  | "tool.started"
  | "tool.progress"
  | "tool.completed"
  | "approval.requested"
  | "approval.resolved"
  | "turn.completed"
  | "turn.failed"
  | "session.closed";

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
  onEvent: (event: BridgeEvent) => void;
  onOpen?: () => void;
}

const ALLOWED_LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const MAX_ERROR_BODY_CHARS = 2048;
const MAX_ERROR_MESSAGE_CHARS = 240;

const SECRET_REDACTION_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+\S+/gi,
  /\bBasic\s+[A-Za-z0-9+/=]{4,}/gi,
  /\bchmp_[A-Za-z0-9._-]+/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi,
  /([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi,
  /((?:password|passwd|pwd|secret|token|pairing[_-]?code|api[_-]?key|access[_-]?token|authorization)\s*[:=]\s*)\S+/gi,
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sanitizeBridgeErrorMessage(
  raw: string | null | undefined,
  fallbackCode: string,
  secrets: readonly (string | null | undefined)[] = [],
): string {
  if (typeof raw !== "string") return fallbackCode;
  let cleaned = raw.replace(/[\r\n\0]+/g, " ").trim();
  if (!cleaned) return fallbackCode;

  for (const secret of secrets) {
    if (typeof secret === "string" && secret.trim().length >= 4) {
      cleaned = cleaned.replace(new RegExp(escapeRegExp(secret.trim()), "g"), "[redacted]");
    }
  }

  for (const pattern of SECRET_REDACTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, (_match, prefix?: string) =>
      typeof prefix === "string" ? `${prefix}[redacted]` : "[redacted]",
    );
  }

  cleaned = cleaned.trim();
  if (!cleaned || containsSecretLikePattern(cleaned)) {
    return fallbackCode;
  }
  if (cleaned.length > MAX_ERROR_MESSAGE_CHARS) {
    return `${cleaned.slice(0, MAX_ERROR_MESSAGE_CHARS - 1)}…`;
  }
  return cleaned;
}

export class BridgeClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(
    code: string,
    status: number,
    message?: string,
    secrets: readonly (string | null | undefined)[] = [],
  ) {
    super(sanitizeBridgeErrorMessage(message, code, secrets));
    this.name = "BridgeClientError";
    this.code = code;
    this.status = status;
  }
}

export function isBridgeAuthError(error: unknown): boolean {
  return (
    error instanceof BridgeClientError &&
    (error.status === 401 || error.code === "unauthorized")
  );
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
    throw new BridgeClientError(
      "invalid_bridge_url",
      0,
      "Bridge URL must be a local loopback origin (127.0.0.1, localhost, or [::1]).",
    );
  }
  return origin;
}

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case 400:
      return "bad_request";
    case 401:
      return "unauthorized";
    case 403:
      return "origin_forbidden";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 429:
      return "rate_limited";
    default:
      return status >= 500 ? "bridge_internal_error" : "bridge_error";
  }
}

function sanitizeMachineCode(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!/^[a-z0-9._-]{1,64}$/i.test(trimmed)) return fallback;
  return trimmed;
}

async function parseBridgeHttpError(
  response: Response,
  secrets: readonly (string | null | undefined)[] = [],
): Promise<BridgeClientError> {
  const fallbackCode = defaultCodeForStatus(response.status);
  let rawText = "";
  try {
    rawText = (await response.text()).slice(0, MAX_ERROR_BODY_CHARS);
  } catch {
    return new BridgeClientError(fallbackCode, response.status, fallbackCode, secrets);
  }

  if (!rawText.trim()) {
    return new BridgeClientError(fallbackCode, response.status, fallbackCode, secrets);
  }

  try {
    const parsed = JSON.parse(rawText) as {
      code?: unknown;
      message?: unknown;
      error?: unknown;
    };
    const nestedError =
      parsed.error && typeof parsed.error === "object"
        ? (parsed.error as { code?: unknown; message?: unknown })
        : null;
    const code = sanitizeMachineCode(
      parsed.code ??
        nestedError?.code ??
        (typeof parsed.error === "string" ? parsed.error : undefined),
      fallbackCode,
    );
    const messageCandidate =
      typeof parsed.message === "string"
        ? parsed.message
        : typeof nestedError?.message === "string"
          ? nestedError.message
          : code;
    return new BridgeClientError(code, response.status, messageCandidate, secrets);
  } catch {
    return new BridgeClientError(fallbackCode, response.status, rawText, secrets);
  }
}

async function performBridgeFetch(
  url: string,
  init: RequestInit,
  options: BridgeRequestOptions = {},
  secrets: readonly (string | null | undefined)[] = [],
): Promise<Response> {
  const fetchFn = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(url, {
      ...init,
      cache: "no-store",
      mode: "cors",
      credentials: "omit",
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw new BridgeClientError("aborted", 0, "Request aborted", secrets);
    }
    const rawMessage = error instanceof Error ? error.message : "Network error";
    throw new BridgeClientError("network_error", 0, rawMessage, secrets);
  }

  if (!response.ok) {
    throw await parseBridgeHttpError(response, secrets);
  }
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
    options,
    [code],
  );
  return (await response.json()) as BridgePairResponse;
}

export async function disconnectBridge(
  bridgeUrl: string,
  sessionToken: string,
  options?: BridgeRequestOptions,
): Promise<void> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  await performBridgeFetch(
    `${origin}/v1/auth/session`,
    {
      method: "DELETE",
      headers: authHeaders(sessionToken),
    },
    options,
    [sessionToken],
  );
}

export async function getBridgeCapabilities(
  bridgeUrl: string,
  sessionToken: string,
  options?: BridgeRequestOptions,
): Promise<BridgeCapabilities> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const response = await performBridgeFetch(
    `${origin}/v1/capabilities`,
    {
      method: "GET",
      headers: authHeaders(sessionToken),
    },
    options,
    [sessionToken],
  );
  return (await response.json()) as BridgeCapabilities;
}

export async function createBridgeSession(
  bridgeUrl: string,
  sessionToken: string,
  input: BridgeSessionCreateInput,
  options?: BridgeRequestOptions,
): Promise<BridgeSessionResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const response = await performBridgeFetch(
    `${origin}/v1/sessions`,
    {
      method: "POST",
      headers: authHeaders(sessionToken, { "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    },
    options,
    [sessionToken],
  );
  return (await response.json()) as BridgeSessionResponse;
}

export async function startBridgeTurn(
  bridgeUrl: string,
  sessionToken: string,
  sessionId: string,
  input: BridgeTurnStartInput,
  options?: BridgeRequestOptions,
): Promise<BridgeTurnStartResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const response = await performBridgeFetch(
    `${origin}/v1/sessions/${encodeURIComponent(sessionId)}/turns`,
    {
      method: "POST",
      headers: authHeaders(sessionToken, { "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    },
    options,
    [sessionToken],
  );
  return (await response.json()) as BridgeTurnStartResponse;
}

export async function cancelBridgeTurn(
  bridgeUrl: string,
  sessionToken: string,
  sessionId: string,
  options?: BridgeRequestOptions,
): Promise<BridgeTurnCancelResponse> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  const response = await performBridgeFetch(
    `${origin}/v1/sessions/${encodeURIComponent(sessionId)}/cancel`,
    {
      method: "POST",
      headers: authHeaders(sessionToken),
    },
    options,
    [sessionToken],
  );
  return (await response.json()) as BridgeTurnCancelResponse;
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
  const response = await performBridgeFetch(
    `${origin}/v1/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(approvalId)}`,
    {
      method: "POST",
      headers: authHeaders(sessionToken, { "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    },
    options,
    [sessionToken],
  );
  return (await response.json()) as BridgeApprovalResolveResponse;
}

export async function closeBridgeSession(
  bridgeUrl: string,
  sessionToken: string,
  sessionId: string,
  options?: BridgeRequestOptions,
): Promise<void> {
  const origin = requireLoopbackOrigin(bridgeUrl);
  await performBridgeFetch(
    `${origin}/v1/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: "DELETE",
      headers: authHeaders(sessionToken),
    },
    options,
    [sessionToken],
  );
}

function parseSseEventFrame(
  eventId: string | undefined,
  eventType: string | undefined,
  dataLines: readonly string[],
  defaultSessionId: string,
): BridgeEvent | null {
  if (dataLines.length === 0) return null;
  const rawData = dataLines.join("\n");
  try {
    const parsed = JSON.parse(rawData) as Partial<BridgeEvent>;
    if (!parsed || typeof parsed !== "object") return null;
    const seqFromBody = typeof parsed.seq === "number" && Number.isFinite(parsed.seq) ? parsed.seq : undefined;
    const seqFromId = eventId && /^\d+$/.test(eventId.trim()) ? Number(eventId.trim()) : 0;
    const type =
      typeof parsed.type === "string" && parsed.type.length > 0
        ? (parsed.type as BridgeEventType)
        : ((eventType ?? "") as BridgeEventType);
    if (!type) return null;
    const payload =
      parsed.payload && typeof parsed.payload === "object"
        ? (parsed.payload as Record<string, unknown>)
        : {};
    return {
      seq: seqFromBody ?? seqFromId,
      timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp : "",
      sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : defaultSessionId,
      ...(typeof parsed.turnId === "string" ? { turnId: parsed.turnId } : {}),
      type,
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
 * Resolves cleanly when the stream terminates or `signal` aborts; throws
 * `BridgeClientError` on non-2xx responses or unexpected stream failures.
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
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) {
      return;
    }
    const rawMessage = error instanceof Error ? error.message : "Network error";
    throw new BridgeClientError("network_error", 0, rawMessage, [sessionToken]);
  }

  if (!response.ok) {
    throw await parseBridgeHttpError(response, [sessionToken]);
  }

  if (!response.body) {
    throw new BridgeClientError(
      "stream_unavailable",
      response.status,
      "Event stream body unavailable",
      [sessionToken],
    );
  }

  options.onOpen?.();

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");

  let buffer = "";
  let skipLeadingLf = false;
  let eventId: string | undefined;
  let eventType: string | undefined;
  let dataLines: string[] = [];

  const dispatchFrame = () => {
    if (dataLines.length > 0) {
      const event = parseSseEventFrame(eventId, eventType, dataLines, sessionId);
      if (event) {
        options.onEvent(event);
      }
    }
    eventId = undefined;
    eventType = undefined;
    dataLines = [];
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
    if (field === "id") {
      if (!value.includes("\0")) {
        eventId = value;
      }
    } else if (field === "event") {
      eventType = value;
    } else if (field === "data") {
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
    while (!options.signal?.aborted) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        drainBuffer(true);
        break;
      }
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        drainBuffer(false);
      }
    }
  } catch (error) {
    if (options.signal?.aborted) {
      return;
    }
    const rawMessage = error instanceof Error ? error.message : "Stream read failed";
    throw new BridgeClientError("stream_error", 0, rawMessage, [sessionToken]);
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
