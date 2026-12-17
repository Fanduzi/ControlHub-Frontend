"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  BridgeClientError, DEFAULT_BRIDGE_URL, cancelBridgeTurn, checkBridgeHealth, clearBridgeMcp,
  clearPersistedBridgeToken, closeBridgeSession, configureBridgeMcp, createBridgeSession,
  disconnectBridge, filterBridgeMcpTools, getBridgeCapabilities, isBridgeAuthError,
  loadPersistedBridgeToken, normalizeBridgeErrorCode, normalizeLoopbackBridgeUrl, pairBridge,
  rescanBridgeCapabilities, resolveBridgeApproval, resolveRealtimeMcpTargetOrigin,
  resolveSafeBrowserOrigin, savePersistedBridgeToken, startBridgeTurn, streamBridgeEvents,
  type BridgeAction, type BridgeApprovalDecision, type BridgeApprovalOption, type BridgeCapabilities,
  type BridgeEffortLevel, type BridgeEvent,
} from "@/lib/agent-bridge-client";
import { buildPageAssistantContext, type AgentContextEnvelopeV1 } from "@/lib/agent-context";
import {
  DEFAULT_AI_PREFS,
  DEFAULT_CUSTOM_API_CONFIG,
  OPEN_BYOA_SETTINGS_EVENT,
  deriveOperatorStorageScope,
  loadAiAssistantPrefs, loadAiConversationThreads, loadCustomApiConfig,
  saveAiAssistantPrefs, saveAiConversationThreads, saveCustomApiConfig,
  type AiAssistantPreferences, type AiConversationThread, type AiCustomApiConfig,
  type AiEngineMode, type AiFloatingPosition, type AiLayoutMode, type AiMascotStyle,
} from "@/lib/ai-assistant-prefs";
import { clearPendingSqlHandoffs } from "@/lib/byoa-sql-handoff";
import { ApiError } from "@/services/api-client";
import type { PersonalMachineScope } from "@/types/machine-principal";

export type ByoaConnectionStatus = "disconnected" | "pairing" | "connected";
export type ByoaTurnStatus = "idle" | "starting" | "streaming" | "canceling" | "error";

export interface ByoaToolCallItem {
  toolCallId: string; name: string; title?: string; kind?: string;
  status: "running" | "completed" | "failed"; progressMessage?: string; summary?: string;
}
export interface ByoaTranscriptMessage {
  id: string; role: "user" | "assistant"; turnId?: string; content: string; reasoning?: string;
  toolCalls?: ByoaToolCallItem[]; status?: "streaming" | "completed" | "failed" | "canceled";
  errorCode?: string; queryBinding?: QueryLocalBinding | null; startedAt?: number;
}
export interface ByoaPendingApproval {
  approvalId: string; sessionId: string; kind: "command" | "file_change" | "permission" | string;
  title: string; detail?: string; command?: string; cwd?: string;
  options?: BridgeApprovalOption[]; submitting?: boolean;
}
export type QueryLocalBinding = Readonly<{ targetId: number; engine?: string | null; database?: string | null; schema?: string | null }>;
export type QuerySqlDraft = {
  sql: string;
  targetId?: number;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
};
export type QueryInsertResult = { ok: true } | { ok: false; reason: "limit" | "capacity" | "unavailable" | "target_mismatch" };
export type QueryInsertHandler = (draft: QuerySqlDraft) => QueryInsertResult;
export interface OpenWithContextInput {
  action: BridgeAction; envelope: AgentContextEnvelopeV1; localQueryBinding?: QueryLocalBinding; initialPrompt?: string;
}
export interface PairResult { ok: boolean; errorCode?: string }
export interface McpActionResult { ok: boolean; errorCode?: string }
export interface LocalTurnPageContext {
  pathname: string;
  pageTitle?: string | null;
  environmentId?: number | null;
  environmentName?: string | null;
}
export interface CustomTurnPageContext {
  pathname: string;
  pageName: string;
  role?: string | null;
  environmentName?: string | null;
  locale: string;
}
type BridgeConnection = Readonly<{ bridgeUrl: string; sessionToken: string; persistent: boolean }>;
type SessionRuntimeConfig = Readonly<{
  adapter: string;
  workspaceId: string;
  model?: string;
  effort?: BridgeEffortLevel;
  ephemeral?: boolean;
}>;
const isTurnBusy = (status: ByoaTurnStatus): boolean =>
  status === "starting" || status === "streaming" || status === "canceling";
const sessionConfigsEqual = (a: SessionRuntimeConfig | null, b: SessionRuntimeConfig): boolean =>
  a !== null &&
  a.adapter === b.adapter &&
  a.workspaceId === b.workspaceId &&
  a.model === b.model &&
  a.effort === b.effort &&
  a.ephemeral === b.ephemeral;

const REALTIME_MCP_PRINCIPAL_NAME = "AI Assistant MCP" as const;
const REALTIME_MCP_LIFETIME_DAYS = 30;
const REALTIME_MCP_SCOPES: PersonalMachineScope[] = [
  "governed-select",
  "inventory:read",
  "relations:read",
  "investigations:read",
  "investigations:draft",
  "ops:read",
  "postmortem:draft",
  "sql_change:draft",
  "query_access:request",
];

export const byoaStatusDotClass = (status: "approval" | "streaming" | "connected" | "idle"): string =>
  status === "approval" ? "bg-[var(--status-warning)] animate-pulse motion-reduce:animate-none"
    : status === "streaming" ? "bg-primary animate-pulse motion-reduce:animate-none"
    : status === "connected" ? "bg-[var(--status-success)]" : "bg-muted-foreground/50";

interface ProviderState {
  open: boolean;
  settingsOpen: boolean;
  pairedBridgeUrl: string;
  connectionStatus: ByoaConnectionStatus;
  connectionErrorCode: string | null;
  capabilities: BridgeCapabilities | null;
  rescanning: boolean;
  mcpBusy: boolean;
  mcpErrorCode: string | null;
  action: BridgeAction | null;
  contextEnvelope: AgentContextEnvelopeV1 | null;
  selectedAdapter: string;
  selectedWorkspaceId: string;
  draftPrompt: string;
  turnStatus: ByoaTurnStatus;
  streamReconnecting: boolean;
  turnErrorCode: string | null;
  messages: ByoaTranscriptMessage[];
  pendingApprovals: ByoaPendingApproval[];
  querySqlSupported: boolean | null;
  prefs: AiAssistantPreferences;
  customConfig: AiCustomApiConfig;
  threads: AiConversationThread[];
  activeThreadId: string | null;
}

function createInitialState(operatorScope: string | null = null): ProviderState {
  return {
    open: false,
    settingsOpen: false,
    pairedBridgeUrl: DEFAULT_BRIDGE_URL,
    connectionStatus: "disconnected",
    connectionErrorCode: null,
    capabilities: null,
    rescanning: false,
    mcpBusy: false,
    mcpErrorCode: null,
    action: null,
    contextEnvelope: null,
    selectedAdapter: "",
    selectedWorkspaceId: "",
    draftPrompt: "",
    turnStatus: "idle",
    streamReconnecting: false,
    turnErrorCode: null,
    messages: [],
    pendingApprovals: [],
    querySqlSupported: null,
    prefs: operatorScope ? loadAiAssistantPrefs(operatorScope) : DEFAULT_AI_PREFS,
    customConfig: operatorScope ? loadCustomApiConfig(operatorScope) : DEFAULT_CUSTOM_API_CONFIG,
    threads: operatorScope ? loadAiConversationThreads(operatorScope) : [],
    activeThreadId: null,
  };
}

export interface ByoaCopilotContextValue extends Omit<ProviderState, "querySqlSupported" | "prefs"> {
  available: boolean;
  isOnQueryWorkbench: boolean;
  canInsertSql: boolean;
  engineMode: AiEngineMode;
  layoutMode: AiLayoutMode;
  mascotStyle: AiMascotStyle;
  floatingPosition: AiFloatingPosition | null;
  codexEphemeral: boolean;
  selectedModel: string;
  selectedEffort: BridgeEffortLevel | "";
  setOpen: (next: boolean) => void;
  toggleOpen: () => void;
  setSettingsOpen: (next: boolean) => void;
  setEngineMode: (mode: AiEngineMode) => void;
  setLayoutMode: (mode: AiLayoutMode) => void;
  setMascotStyle: (style: AiMascotStyle) => void;
  setFloatingPosition: (pos: AiFloatingPosition | null) => void;
  setCodexEphemeral: (ephemeral: boolean) => void;
  setSelectedModel: (model: string) => void;
  setSelectedEffort: (effort: BridgeEffortLevel | "") => void;
  updateCustomConfig: (config: AiCustomApiConfig) => void;
  setSelectedAdapter: (adapterId: string) => void;
  setSelectedWorkspaceId: (workspaceId: string) => void;
  setDraftPrompt: (prompt: string) => void;
  insertSqlIntoWorksheet: QueryInsertHandler;
  insertQuerySql: (sql: string, queryBinding?: QueryLocalBinding | null) => QueryInsertResult;
  registerQueryInsertHandler: (handler: QueryInsertHandler, options?: { sqlSupported?: boolean }) => () => void;
  openWithContext: (input: OpenWithContextInput) => void;
  pair: (bridgeUrlInput: string, pairingCode: string) => Promise<PairResult>;
  autoConnectPersisted: () => Promise<boolean>;
  rescanCapabilities: () => Promise<BridgeCapabilities | null>;
  enableRealtimeMcp: () => Promise<McpActionResult>;
  disableRealtimeMcp: () => Promise<McpActionResult>;
  disconnect: () => Promise<void>;
  sendTurn: (promptText?: string, pageContext?: LocalTurnPageContext) => Promise<void>;
  sendCustomTurn: (promptText: string, pageContext: CustomTurnPageContext) => Promise<void>;
  cancelTurn: () => Promise<void>;
  resolveApproval: (approvalId: string, decision: BridgeApprovalDecision, optionId?: string) => Promise<void>;
  resetSession: () => Promise<void>;
  selectThread: (threadId: string) => void;
  deleteThread: (threadId: string) => void;
}

const NOOP = () => {};
const NOOP_ASYNC = async () => {};
const DEFAULT_CONTEXT_STATE = createInitialState();

const ByoaCopilotContext = createContext<ByoaCopilotContextValue>({
  ...DEFAULT_CONTEXT_STATE,
  available: false,
  isOnQueryWorkbench: false,
  canInsertSql: false,
  engineMode: DEFAULT_CONTEXT_STATE.prefs.engineMode,
  layoutMode: DEFAULT_CONTEXT_STATE.prefs.layoutMode,
  mascotStyle: DEFAULT_CONTEXT_STATE.prefs.mascotStyle,
  floatingPosition: DEFAULT_CONTEXT_STATE.prefs.floatingPosition,
  codexEphemeral: DEFAULT_CONTEXT_STATE.prefs.codexEphemeral,
  selectedModel: DEFAULT_CONTEXT_STATE.prefs.selectedModel,
  selectedEffort: DEFAULT_CONTEXT_STATE.prefs.selectedEffort,
  setOpen: NOOP,
  toggleOpen: NOOP,
  setSettingsOpen: NOOP,
  setEngineMode: NOOP,
  setLayoutMode: NOOP,
  setMascotStyle: NOOP,
  setFloatingPosition: NOOP,
  setCodexEphemeral: NOOP,
  setSelectedModel: NOOP,
  setSelectedEffort: NOOP,
  updateCustomConfig: NOOP,
  setSelectedAdapter: NOOP,
  setSelectedWorkspaceId: NOOP,
  setDraftPrompt: NOOP,
  insertSqlIntoWorksheet: () => ({ ok: false, reason: "unavailable" }),
  insertQuerySql: () => ({ ok: false, reason: "unavailable" }),
  registerQueryInsertHandler: () => NOOP,
  openWithContext: NOOP,
  pair: async () => ({ ok: false, errorCode: "unavailable" }),
  autoConnectPersisted: async () => false,
  rescanCapabilities: async () => null,
  enableRealtimeMcp: async () => ({ ok: false, errorCode: "unavailable" }),
  disableRealtimeMcp: async () => ({ ok: false, errorCode: "unavailable" }),
  disconnect: NOOP_ASYNC,
  sendTurn: NOOP_ASYNC,
  sendCustomTurn: NOOP_ASYNC,
  cancelTurn: NOOP_ASYNC,
  resolveApproval: NOOP_ASYNC,
  resetSession: NOOP_ASYNC,
  selectThread: NOOP,
  deleteThread: NOOP,
});

// Actions-only context keeps stable callbacks so SSE deltas never re-render QueryEditorShell or reset its 250ms autosave timer.
export type ByoaCopilotActions = Readonly<Pick<
  ByoaCopilotContextValue, "setOpen" | "toggleOpen" | "openWithContext" | "registerQueryInsertHandler"
>>;
const ByoaCopilotActionsContext = createContext<ByoaCopilotActions>(Object.freeze({
  setOpen: NOOP, toggleOpen: NOOP, openWithContext: NOOP, registerQueryInsertHandler: () => NOOP,
}));

// Narrow status context isolates shell/topbar/topology chrome from streaming transcript updates.
export type ByoaCopilotStatus = Readonly<
  Pick<
    ByoaCopilotContextValue,
    | "available"
    | "open"
    | "connectionStatus"
    | "turnStatus"
    | "layoutMode"
    | "mascotStyle"
    | "floatingPosition"
    | "setFloatingPosition"
    | "setOpen"
    | "toggleOpen"
    | "disconnect"
  > & {
    hasPendingApprovals: boolean;
  }
>;
const ByoaCopilotStatusContext = createContext<ByoaCopilotStatus>(Object.freeze({
  available: false,
  open: false,
  connectionStatus: "disconnected",
  turnStatus: "idle",
  layoutMode: "docked",
  mascotStyle: "bot-default",
  floatingPosition: null,
  setFloatingPosition: NOOP,
  hasPendingApprovals: false,
  setOpen: NOOP,
  toggleOpen: NOOP,
  disconnect: NOOP_ASYNC,
}));

const mapErrorCode = (error: unknown) => (error instanceof BridgeClientError ? error.code : "unknown_error");
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
let messageCounter = 0;
const nextMessageId = (prefix: string) => `${prefix}-${Date.now()}-${++messageCounter}`;

const contextSubjectSignature = (envelope: AgentContextEnvelopeV1 | null): string =>
  envelope ? JSON.stringify([envelope.kind, envelope.path, Object.fromEntries(Object.keys(envelope.subject).sort().map((k) => [k, envelope.subject[k]]))]) : "";

const bindingsEqual = (a: QueryLocalBinding | null, b: QueryLocalBinding | null): boolean =>
  a === b || (a !== null && b !== null && a.targetId === b.targetId && a.engine === b.engine && a.database === b.database && a.schema === b.schema);

function deriveThreadTitle(messages: ByoaTranscriptMessage[]): string {
  const firstUser = messages.find((m) => m.role === "user")?.content.trim() ?? "";
  if (!firstUser) return "New chat";
  return firstUser.length > 48 ? `${firstUser.slice(0, 48)}…` : firstUser;
}

function upsertThreadList(
  existing: AiConversationThread[],
  threadId: string,
  messages: ByoaTranscriptMessage[],
  engineMode: AiEngineMode,
  pagePath: string,
): AiConversationThread[] {
  if (messages.length === 0) return existing;
  const savedMessages = messages.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    ...(m.reasoning ? { reasoning: m.reasoning } : {}),
    ...(m.status ? { status: m.status } : {}),
    ...(m.errorCode ? { errorCode: m.errorCode } : {}),
    ...(m.queryBinding !== undefined ? { queryBinding: m.queryBinding } : {}),
  }));
  const entry: AiConversationThread = {
    id: threadId,
    title: deriveThreadTitle(messages),
    updatedAt: new Date().toISOString(),
    engineMode,
    pagePath,
    messages: savedMessages,
  };
  return [entry, ...existing.filter((t) => t.id !== threadId)].slice(0, 20);
}

function applyToolEvent(msg: ByoaTranscriptMessage, event: BridgeEvent): ByoaTranscriptMessage {
  const existing = msg.toolCalls ?? [];
  const p = event.payload;
  if (event.type === "tool.started") {
    const toolCallId = str(p.toolCallId) || nextMessageId("tool");
    const next: ByoaToolCallItem = { toolCallId, name: str(p.name) || "tool", title: str(p.title), kind: str(p.kind), status: "running" };
    const idx = existing.findIndex((tc) => tc.toolCallId === toolCallId);
    return { ...msg, toolCalls: idx === -1 ? [...existing, next] : existing.map((tc, i) => (i === idx ? { ...tc, ...next } : tc)) };
  }
  const toolCallId = str(p.toolCallId);
  if (!toolCallId) return msg;
  if (event.type === "tool.progress") {
    return { ...msg, toolCalls: existing.map((tc) => (tc.toolCallId === toolCallId ? { ...tc, progressMessage: str(p.message) } : tc)) };
  }
  const status: ByoaToolCallItem["status"] = p.status === "failed" ? "failed" : "completed";
  const summary = str(p.summary);
  const name = str(p.name) || undefined;
  return {
    ...msg,
    toolCalls: existing.some((tc) => tc.toolCallId === toolCallId)
      ? existing.map((tc) => (tc.toolCallId === toolCallId ? { ...tc, name: name ?? tc.name, status, summary } : tc))
      : [...existing, { toolCallId, name: name ?? "tool", status, summary }],
  };
}

export function ByoaCopilotProvider({ children }: { children: ReactNode }) {
  const { provided: operatorSessionProvided, identity: operatorIdentity } = useOperatorSession();
  const operatorScope = deriveOperatorStorageScope(operatorIdentity);
  const prevOperatorScopeRef = useRef<string | null>(operatorScope);
  const operatorScopeRef = useRef<string | null>(operatorScope);
  operatorScopeRef.current = operatorScope;
  const operatorIdentityRef = useRef(operatorIdentity);
  operatorIdentityRef.current = operatorIdentity;

  const [state, setState] = useState<ProviderState>(() => createInitialState(operatorScope));
  const stateRef = useRef(state);
  // `update` is the sole mutator of `state` and advances `stateRef.current`
  // synchronously. Do NOT mirror `state` back into `stateRef.current` in a
  // `useEffect`: passive effects flush after commit, so an older render's
  // effect would roll `stateRef.current` backwards during rapid SSE bursts and
  // clobber tool calls / text deltas on the next `update()`.
  const update = useCallback((patch: Partial<ProviderState> | ((prev: ProviderState) => ProviderState)) => {
    const next = typeof patch === "function" ? patch(stateRef.current) : { ...stateRef.current, ...patch };
    stateRef.current = next;
    setState(next);
  }, []);

  const updatePrefs = useCallback((patch: Partial<AiAssistantPreferences>) => {
    update((prev) => {
      const nextPrefs = { ...prev.prefs, ...patch };
      saveAiAssistantPrefs(nextPrefs, operatorScopeRef.current);
      return { ...prev, prefs: nextPrefs };
    });
  }, [update]);

  // Ephemeral session token lives strictly in React memory unless the bridge
  // explicitly enables persistent pairing (`persistent === true`).
  const connectionRef = useRef<BridgeConnection | null>(null);
  const connectionGenRef = useRef(0);
  const mcpGenRef = useRef(0);
  const pendingMcpMintRef = useRef<{
    gen: number;
    operatorScope: string | null;
    credentialId: number;
    revokeOnce: () => Promise<void>;
  } | null>(null);
  const ownedMcpConfigRef = useRef<{
    credentialId: number;
    operatorScope: string | null;
    connection: BridgeConnection;
    revokeOnce: () => Promise<void>;
  } | null>(null);
  const activeTurnEngineRef = useRef<"local" | "custom" | null>(null);
  const activeTurnPagePathRef = useRef<string>("/overview");
  const sessionRef = useRef({
    sessionId: null as string | null,
    activeAssistantMsgId: null as string | null,
    activeTurnId: null as string | null,
    lastSeq: 0,
    sessionConfig: null as SessionRuntimeConfig | null,
  });
  const requestIdRef = useRef(0);
  const localQueryBindingRef = useRef<QueryLocalBinding | null>(null);
  const abortsRef = useRef({
    pair: null as AbortController | null,
    connect: null as AbortController | null,
    rescan: null as AbortController | null,
    sse: null as AbortController | null,
    turn: null as AbortController | null,
    custom: null as AbortController | null,
  });
  const queryInsertHandlerRef = useRef<{ handler: QueryInsertHandler; sqlSupported: boolean } | null>(null);
  const resolvingApprovalIdsRef = useRef(new Set<string>());

  const persistActiveMessages = useCallback(
    (messages: ByoaTranscriptMessage[], pagePath: string, engineMode: AiEngineMode) => {
      if (messages.length === 0) return;
      const cur = stateRef.current;
      const threadId = cur.activeThreadId ?? nextMessageId("thread");
      const nextThreads = upsertThreadList(cur.threads, threadId, messages, engineMode, pagePath);
      saveAiConversationThreads(nextThreads, operatorScopeRef.current);
      update({ activeThreadId: threadId, threads: nextThreads });
    },
    [update],
  );

  const detachSession = useCallback(() => {
    requestIdRef.current += 1;
    activeTurnEngineRef.current = null;
    abortsRef.current.turn?.abort();
    abortsRef.current.turn = null;
    abortsRef.current.custom?.abort();
    abortsRef.current.custom = null;
    abortsRef.current.sse?.abort();
    abortsRef.current.sse = null;
    const sessionId = sessionRef.current.sessionId;
    sessionRef.current = {
      sessionId: null,
      activeAssistantMsgId: null,
      activeTurnId: null,
      lastSeq: 0,
      sessionConfig: null,
    };
    resolvingApprovalIdsRef.current.clear();
    return sessionId;
  }, []);

  const clearConnection = useCallback((connectionErrorCode: string | null) => {
    connectionGenRef.current += 1;
    mcpGenRef.current += 1;
    abortsRef.current.pair?.abort();
    abortsRef.current.pair = null;
    abortsRef.current.connect?.abort();
    abortsRef.current.connect = null;
    abortsRef.current.rescan?.abort();
    abortsRef.current.rescan = null;
    detachSession();
    const pendingMint = pendingMcpMintRef.current;
    pendingMcpMintRef.current = null;
    const revokePromise = pendingMint ? pendingMint.revokeOnce() : null;
    const ownedMcp = ownedMcpConfigRef.current;
    ownedMcpConfigRef.current = null;
    const previous = connectionRef.current;
    connectionRef.current = null;
    update({
      connectionStatus: "disconnected", connectionErrorCode, capabilities: null, rescanning: false,
      mcpBusy: false, mcpErrorCode: null, messages: [], activeThreadId: null,
      pendingApprovals: [], turnStatus: "idle", streamReconnecting: false, turnErrorCode: null,
    });
    return { previous, ownedMcp, revokePromise };
  }, [detachSession, update]);

  const handleAuthExpired = useCallback((connection: BridgeConnection) => {
    if (connectionRef.current === connection) {
      clearPersistedBridgeToken();
      clearConnection("session_expired");
    }
  }, [clearConnection]);

  const finishTurn = useCallback((status: "completed" | "canceled" | "failed", errorCode?: string) => {
    const originatingEngine = activeTurnEngineRef.current;
    activeTurnEngineRef.current = null;
    const messageId = sessionRef.current.activeAssistantMsgId;
    sessionRef.current.activeAssistantMsgId = null;
    sessionRef.current.activeTurnId = null;
    const toolStatus = status === "completed" ? "completed" : "failed";
    let finalMessages: ByoaTranscriptMessage[] = [];
    update((prev) => {
      finalMessages = messageId
        ? prev.messages.map((m) => (m.id === messageId
            ? { ...m, status, errorCode, toolCalls: m.toolCalls?.map((tc) => (tc.status === "running" ? { ...tc, status: toolStatus } : tc)) }
            : m))
        : prev.messages;
      return {
        ...prev,
        turnStatus: status === "failed" ? "error" : "idle",
        streamReconnecting: false,
        turnErrorCode: errorCode ?? null,
        pendingApprovals: [],
        messages: finalMessages,
      };
    });
    if (
      status === "completed" &&
      finalMessages.length > 0 &&
      (originatingEngine === "custom" || originatingEngine === "local")
    ) {
      const mode: AiEngineMode =
        originatingEngine === "local" ? "local-agent" : "custom-api";
      const pagePath =
        activeTurnPagePathRef.current ||
        stateRef.current.contextEnvelope?.path ||
        "/overview";
      persistActiveMessages(finalMessages, pagePath, mode);
    }
  }, [persistActiveMessages, update]);

  const closeSessionBestEffort = useCallback((connection: BridgeConnection, sessionId: string) => {
    void closeBridgeSession(connection.bridgeUrl, connection.sessionToken, sessionId).catch((e) => {
      if (isBridgeAuthError(e)) handleAuthExpired(connection);
    });
  }, [handleAuthExpired]);

  const detachAndCloseBridgeSessionOnly = useCallback(() => {
    const connection = connectionRef.current;
    const sessionId = detachSession();
    if (connection && sessionId) {
      closeSessionBestEffort(connection, sessionId);
    }
  }, [closeSessionBestEffort, detachSession]);

  const resetSession = useCallback(async () => {
    const connection = connectionRef.current;
    const sessionId = detachSession();
    update({
      messages: [],
      pendingApprovals: [],
      turnStatus: "idle",
      streamReconnecting: false,
      turnErrorCode: null,
      activeThreadId: null,
    });
    if (connection && sessionId) closeSessionBestEffort(connection, sessionId);
  }, [closeSessionBestEffort, detachSession, update]);

  const autoConnectPersisted = useCallback(async (): Promise<boolean> => {
    if (connectionRef.current || stateRef.current.connectionStatus !== "disconnected") {
      return connectionRef.current !== null;
    }
    const stored = loadPersistedBridgeToken();
    if (!stored) return false;
    const gen = ++connectionGenRef.current;
    abortsRef.current.connect?.abort();
    const controller = new AbortController();
    abortsRef.current.connect = controller;
    try {
      const capabilities = await getBridgeCapabilities(stored.bridgeUrl, stored.sessionToken, {
        signal: controller.signal,
      });
      if (
        connectionGenRef.current !== gen ||
        controller.signal.aborted ||
        connectionRef.current !== null
      ) {
        return false;
      }
      connectionRef.current = {
        bridgeUrl: stored.bridgeUrl,
        sessionToken: stored.sessionToken,
        persistent: true,
      };
      const firstAvail = capabilities.adapters.find((a) => a.available) ?? capabilities.adapters[0];
      update({
        pairedBridgeUrl: stored.bridgeUrl,
        capabilities,
        selectedAdapter: firstAvail?.id ?? "",
        selectedWorkspaceId: capabilities.workspaces[0]?.id ?? "",
        connectionStatus: "connected",
        connectionErrorCode: null,
      });
      return true;
    } catch (error) {
      if (connectionGenRef.current !== gen || controller.signal.aborted) {
        return false;
      }
      if (isBridgeAuthError(error)) {
        clearPersistedBridgeToken();
      }
      return false;
    } finally {
      if (abortsRef.current.connect === controller) {
        abortsRef.current.connect = null;
      }
    }
  }, [update]);

  // Synchronize operator-scoped local storage and clear in-memory state when
  // operator identity changes or clears (sign-out / operator switch).
  useEffect(() => {
    const prevScope = prevOperatorScopeRef.current;
    if (prevScope === operatorScope) return;
    prevOperatorScopeRef.current = operatorScope;

    if (prevScope !== null) {
      // Operator changed or signed out: clear active bridge connection, persisted
      // token, and all in-memory assistant state before loading the next scope.
      clearPersistedBridgeToken();
      clearPendingSqlHandoffs(prevScope);
      const { previous: previousConnection, ownedMcp } = clearConnection(null);
      if (previousConnection) {
        const shouldClearOwnedMcp =
          ownedMcp !== null &&
          ownedMcp.connection === previousConnection &&
          ownedMcp.operatorScope === prevScope;
        void (shouldClearOwnedMcp
          ? clearBridgeMcp(
              previousConnection.bridgeUrl,
              previousConnection.sessionToken,
            ).catch(() => ownedMcp.revokeOnce())
          : Promise.resolve()
        ).finally(() => {
          void disconnectBridge(
            previousConnection.bridgeUrl,
            previousConnection.sessionToken,
          ).catch(() => {});
        });
      }
      localQueryBindingRef.current = null;
      update((prev) => ({
        ...prev,
        action: null,
        contextEnvelope: null,
        draftPrompt: "",
        messages: [],
        pendingApprovals: [],
        turnStatus: "idle",
        streamReconnecting: false,
        turnErrorCode: null,
        activeThreadId: null,
        prefs: operatorScope ? loadAiAssistantPrefs(operatorScope) : DEFAULT_AI_PREFS,
        customConfig: operatorScope ? loadCustomApiConfig(operatorScope) : DEFAULT_CUSTOM_API_CONFIG,
        threads: operatorScope ? loadAiConversationThreads(operatorScope) : [],
      }));
    } else if (operatorScope !== null) {
      // Initial resolution from loading/unauthenticated -> authenticated operator.
      update((prev) => ({
        ...prev,
        prefs: loadAiAssistantPrefs(operatorScope),
        customConfig: loadCustomApiConfig(operatorScope),
        threads: loadAiConversationThreads(operatorScope),
      }));
    }
  }, [clearConnection, operatorScope, update]);

  // Auto-reconnect on mount or after operator auth resolves ONLY when a persisted
  // bridge token already exists in localStorage.
  useEffect(() => {
    if (operatorSessionProvided && operatorScope === null) return;
    if (loadPersistedBridgeToken()) {
      void autoConnectPersisted();
    }
  }, [autoConnectPersisted, operatorScope, operatorSessionProvided]);

  // Listen to walkthrough trigger to open BYOA drawer + settings modal.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOpenSettings = () => {
      update({ open: true, settingsOpen: true });
    };
    window.addEventListener(OPEN_BYOA_SETTINGS_EVENT, handleOpenSettings);
    return () => window.removeEventListener(OPEN_BYOA_SETTINGS_EVENT, handleOpenSettings);
  }, [update]);

  useEffect(() => () => {
    connectionGenRef.current += 1;
    mcpGenRef.current += 1;
    abortsRef.current.pair?.abort();
    abortsRef.current.connect?.abort();
    abortsRef.current.rescan?.abort();
    abortsRef.current.sse?.abort();
    abortsRef.current.turn?.abort();
    abortsRef.current.custom?.abort();
    const pendingMint = pendingMcpMintRef.current;
    pendingMcpMintRef.current = null;
    ownedMcpConfigRef.current = null;
    if (pendingMint) {
      void pendingMint.revokeOnce();
    }
    const connection = connectionRef.current;
    connectionRef.current = null;
    if (connection && !connection.persistent) {
      void disconnectBridge(connection.bridgeUrl, connection.sessionToken).catch(() => {});
    }
  }, []);

  const cancelTurn = useCallback(async () => {
    const status = stateRef.current.turnStatus;
    if (status !== "starting" && status !== "streaming") return;
    const originatingEngine = activeTurnEngineRef.current;
    if (originatingEngine === "custom") {
      requestIdRef.current += 1;
      abortsRef.current.custom?.abort();
      abortsRef.current.custom = null;
      finishTurn("canceled");
      return;
    }
    if (originatingEngine !== "local") return;
    const connection = connectionRef.current;
    if (!connection) {
      finishTurn("canceled");
      return;
    }
    abortsRef.current.turn?.abort();
    abortsRef.current.turn = null;
    const sessionId = sessionRef.current.sessionId;
    if (!sessionId) { requestIdRef.current += 1; finishTurn("canceled"); return; }

    const reqId = requestIdRef.current;
    update({ turnStatus: "canceling" });
    try {
      await cancelBridgeTurn(connection.bridgeUrl, connection.sessionToken, sessionId);
    } catch (error) {
      if (isBridgeAuthError(error)) { handleAuthExpired(connection); return; }
      if (reqId === requestIdRef.current) { detachSession(); closeSessionBestEffort(connection, sessionId); }
    }
    if (reqId === requestIdRef.current && sessionRef.current.activeAssistantMsgId) finishTurn("canceled");
  }, [closeSessionBestEffort, detachSession, finishTurn, handleAuthExpired, update]);

  const handleBridgeEvent = useCallback((event: BridgeEvent, reqId: number) => {
    const session = sessionRef.current;
    if (reqId !== requestIdRef.current || !session.sessionId || event.sessionId !== session.sessionId) return;
    if (!Number.isSafeInteger(event.seq) || event.seq <= session.lastSeq) return;
    session.lastSeq = event.seq;

    if (event.type === "session.closed") {
      if (session.activeAssistantMsgId) finishTurn("failed", "stream_disconnected");
      detachSession();
      return;
    }
    const targetId = session.activeAssistantMsgId;
    if (!targetId || (session.activeTurnId && event.turnId && event.turnId !== session.activeTurnId)) return;

    const patchAssistant = (fn: (m: ByoaTranscriptMessage) => ByoaTranscriptMessage) => update((prev) => ({
      ...prev,
      turnStatus: prev.turnStatus === "starting" ? "streaming" : prev.turnStatus,
      messages: prev.messages.map((m) => (m.id === targetId ? fn(m) : m)),
    }));
    const observeTurn = (turnId = event.turnId) => {
      if (turnId && !session.activeTurnId) { session.activeTurnId = turnId; patchAssistant((m) => (m.turnId ? m : { ...m, turnId })); }
      else if (stateRef.current.turnStatus === "starting") update({ turnStatus: "streaming" });
    };

    const p = event.payload;
    switch (event.type) {
      case "session.ready": break;
      case "turn.started": observeTurn(event.turnId ?? str(p.turnId)); break;
      case "turn.delta":
      case "assistant.delta":
      case "message.delta":
        observeTurn();
        if (str(p.delta)) patchAssistant((m) => ({ ...m, content: m.content + String(p.delta) }));
        break;
      case "reasoning.delta":
        observeTurn();
        if (str(p.delta)) patchAssistant((m) => ({ ...m, reasoning: (m.reasoning ?? "") + String(p.delta) }));
        break;
      case "tool.started":
      case "tool.progress":
      case "tool.completed":
        observeTurn();
        patchAssistant((m) => applyToolEvent(m, event));
        break;
      case "approval.requested": {
        observeTurn();
        const approvalId = str(p.approvalId);
        if (!approvalId) break;
        const options = "options" in p
          ? (Array.isArray(p.options) ? p.options : [])
              .filter((o): o is BridgeApprovalOption => Boolean(str((o as BridgeApprovalOption)?.optionId) && typeof (o as BridgeApprovalOption)?.name === "string"))
              .map(({ optionId, name, kind }) => ({ optionId, name, kind: str(kind) }))
          : undefined;
        const approval: ByoaPendingApproval = {
          approvalId, sessionId: event.sessionId, kind: str(p.kind) ?? "permission",
          title: (str(p.title) ?? "").trim(), detail: str(p.detail), command: str(p.command), cwd: str(p.cwd), options,
        };
        update((prev) => prev.pendingApprovals.some((a) => a.approvalId === approvalId)
          ? prev : { ...prev, pendingApprovals: [...prev.pendingApprovals, approval] });
        break;
      }
      case "approval.resolved": {
        const approvalId = str(p.approvalId);
        if (approvalId) update((prev) => ({ ...prev, pendingApprovals: prev.pendingApprovals.filter((a) => a.approvalId !== approvalId) }));
        break;
      }
      case "turn.completed":
        finishTurn(p.stopReason === "cancelled" || p.stopReason === "interrupted" ? "canceled" : "completed");
        break;
      case "turn.failed": {
        const code = normalizeBridgeErrorCode(p.code);
        finishTurn(code === "turn_canceled" ? "canceled" : "failed", code === "turn_canceled" ? undefined : code);
        break;
      }
    }
  }, [detachSession, finishTurn, update]);

  const ensureEventStream = useCallback((connection: BridgeConnection, sessionId: string, reqId: number): Promise<void> => {
    abortsRef.current.sse?.abort();
    const controller = new AbortController();
    abortsRef.current.sse = controller;
    const { signal } = controller;
    const isCurrent = () =>
      !signal.aborted && connectionRef.current === connection && reqId === requestIdRef.current && sessionRef.current.sessionId === sessionId;

    return new Promise<void>((resolve, reject) => {
      const abortOpen = () => reject(signal.reason);
      signal.addEventListener("abort", abortOpen, { once: true });
      let opened = false;
      const retryDelays = [250, 750, 1500];

      async function pump() {
        let attempt = 0;
        while (isCurrent()) {
          try {
            await streamBridgeEvents(connection.bridgeUrl, connection.sessionToken, sessionId, {
              afterSeq: sessionRef.current.lastSeq, signal,
              onOpen: () => { if (isCurrent()) { attempt = 0; opened = true; update({ streamReconnecting: false }); resolve(); } },
              onEvent: (ev) => { if (isCurrent()) handleBridgeEvent(ev, reqId); },
            });
            if (!opened) throw new BridgeClientError("stream_disconnected", 0);
          } catch (error) {
            if (isBridgeAuthError(error)) throw error;
            if (!isCurrent()) return;
            if (!opened) throw error;
            if (error instanceof BridgeClientError && (error.status === 410 || error.code === "replay_gap")) throw error;
          }
          if (!isCurrent() || !sessionRef.current.activeAssistantMsgId) return;
          const delay = retryDelays[attempt];
          if (delay === undefined) throw new BridgeClientError("stream_disconnected", 0);
          attempt += 1;
          update({ streamReconnecting: true });
          await new Promise((resume) => setTimeout(resume, delay));
        }
      }

      void pump()
        .catch((error: unknown) => {
          if (isBridgeAuthError(error)) { handleAuthExpired(connection); if (!opened) reject(error); return; }
          if (!opened) reject(error);
          else if (isCurrent()) {
            finishTurn("failed", mapErrorCode(error));
            const detached = detachSession();
            if (detached) closeSessionBestEffort(connection, detached);
          }
        })
        .finally(() => {
          signal.removeEventListener("abort", abortOpen);
          if (abortsRef.current.sse === controller) abortsRef.current.sse = null;
        });
    });
  }, [closeSessionBestEffort, detachSession, finishTurn, handleAuthExpired, handleBridgeEvent, update]);

  const setOpen = useCallback((open: boolean) => update((prev) => (prev.open === open ? prev : { ...prev, open })), [update]);
  const toggleOpen = useCallback(() => update((prev) => ({ ...prev, open: !prev.open })), [update]);
  const setSettingsOpen = useCallback((settingsOpen: boolean) => update({ settingsOpen }), [update]);
  const setEngineMode = useCallback((engineMode: AiEngineMode) => {
    const cur = stateRef.current;
    if (cur.prefs.engineMode === engineMode) return;
    const connection = connectionRef.current;
    const activeEngine = activeTurnEngineRef.current;
    const activeSessionId = sessionRef.current.sessionId;
    if (
      activeEngine === "local" &&
      (cur.turnStatus === "starting" || cur.turnStatus === "streaming") &&
      connection &&
      activeSessionId
    ) {
      void cancelBridgeTurn(connection.bridgeUrl, connection.sessionToken, activeSessionId).catch((e) => {
        if (isBridgeAuthError(e)) handleAuthExpired(connection);
      });
    }
    const detachedSessionId = detachSession();
    if (connection && detachedSessionId) {
      closeSessionBestEffort(connection, detachedSessionId);
    }
    localQueryBindingRef.current = null;
    update((prev) => {
      const nextPrefs = { ...prev.prefs, engineMode };
      saveAiAssistantPrefs(nextPrefs, operatorScopeRef.current);
      return {
        ...prev,
        prefs: nextPrefs,
        action: null,
        contextEnvelope: null,
        messages: [],
        activeThreadId: null,
        pendingApprovals: [],
        turnStatus: "idle",
        streamReconnecting: false,
        turnErrorCode: null,
      };
    });
  }, [closeSessionBestEffort, detachSession, handleAuthExpired, update]);
  const setLayoutMode = useCallback((layoutMode: AiLayoutMode) => updatePrefs({ layoutMode }), [updatePrefs]);
  const setMascotStyle = useCallback((mascotStyle: AiMascotStyle) => updatePrefs({ mascotStyle }), [updatePrefs]);
  const setFloatingPosition = useCallback((floatingPosition: AiFloatingPosition | null) => updatePrefs({ floatingPosition }), [updatePrefs]);
  const setCodexEphemeral = useCallback((codexEphemeral: boolean) => {
    if (stateRef.current.prefs.codexEphemeral === codexEphemeral) return;
    updatePrefs({ codexEphemeral });
    if (sessionRef.current.sessionId && !isTurnBusy(stateRef.current.turnStatus)) {
      detachAndCloseBridgeSessionOnly();
    }
  }, [detachAndCloseBridgeSessionOnly, updatePrefs]);
  const setSelectedModel = useCallback((selectedModel: string) => {
    if (stateRef.current.prefs.selectedModel === selectedModel) return;
    updatePrefs({ selectedModel });
    if (sessionRef.current.sessionId && !isTurnBusy(stateRef.current.turnStatus)) {
      detachAndCloseBridgeSessionOnly();
    }
  }, [detachAndCloseBridgeSessionOnly, updatePrefs]);
  const setSelectedEffort = useCallback((selectedEffort: BridgeEffortLevel | "") => {
    if (stateRef.current.prefs.selectedEffort === selectedEffort) return;
    updatePrefs({ selectedEffort });
    if (sessionRef.current.sessionId && !isTurnBusy(stateRef.current.turnStatus)) {
      detachAndCloseBridgeSessionOnly();
    }
  }, [detachAndCloseBridgeSessionOnly, updatePrefs]);
  const updateCustomConfig = useCallback((customConfig: AiCustomApiConfig) => {
    saveCustomApiConfig(customConfig, operatorScopeRef.current);
    update({ customConfig });
  }, [update]);
  const setDraftPrompt = useCallback((draftPrompt: string) => update({ draftPrompt }), [update]);

  const openWithContext = useCallback((input: OpenWithContextInput) => {
    const origin = resolveSafeBrowserOrigin();
    const envelope: AgentContextEnvelopeV1 = input.envelope.origin || !origin ? input.envelope : { ...input.envelope, origin };
    const nextBinding = input.action === "query_assist" && input.localQueryBinding &&
      input.localQueryBinding.targetId === envelope.subject.targetId ? { ...input.localQueryBinding } : null;
    const prev = stateRef.current;
    const switchingFromImplicitSession =
      !prev.action && sessionRef.current.sessionId !== null;
    const switchingExplicitContext = Boolean(
      prev.action &&
        (prev.action !== input.action ||
          contextSubjectSignature(prev.contextEnvelope) !== contextSubjectSignature(envelope) ||
          (input.action === "query_assist" && !bindingsEqual(localQueryBindingRef.current, nextBinding))),
    );
    if (switchingFromImplicitSession || switchingExplicitContext) {
      void resetSession();
    }
    localQueryBindingRef.current = nextBinding;
    update((cur) => ({
      ...cur, open: true, action: input.action, contextEnvelope: envelope,
      draftPrompt: typeof input.initialPrompt === "string" ? input.initialPrompt : cur.draftPrompt,
    }));
  }, [resetSession, update]);

  const registerQueryInsertHandler = useCallback<ByoaCopilotContextValue["registerQueryInsertHandler"]>((handler, options) => {
    const reg = { handler, sqlSupported: options?.sqlSupported !== false };
    queryInsertHandlerRef.current = reg;
    update({ querySqlSupported: reg.sqlSupported });
    return () => { if (queryInsertHandlerRef.current === reg) { queryInsertHandlerRef.current = null; update({ querySqlSupported: null }); } };
  }, [update]);

  const insertSqlIntoWorksheet = useCallback<QueryInsertHandler>((draft) => {
    const reg = queryInsertHandlerRef.current;
    return reg?.sqlSupported ? reg.handler(draft) : { ok: false, reason: "unavailable" };
  }, []);

  const insertQuerySql = useCallback(
    (sql: string, queryBinding?: QueryLocalBinding | null): QueryInsertResult => {
      const reg = queryInsertHandlerRef.current;
      if (!reg?.sqlSupported) return { ok: false, reason: "unavailable" };
      if (queryBinding !== undefined) {
        if (!queryBinding) return { ok: false, reason: "target_mismatch" };
        return reg.handler({ ...queryBinding, sql });
      }
      return reg.handler({ sql });
    },
    [],
  );

  const setSelectedAdapter = useCallback((selectedAdapter: string) => {
    if (selectedAdapter !== stateRef.current.selectedAdapter) {
      update((prev) => {
        const nextPrefs = prev.prefs.selectedModel
          ? { ...prev.prefs, selectedModel: "" }
          : prev.prefs;
        if (nextPrefs !== prev.prefs) {
          saveAiAssistantPrefs(nextPrefs, operatorScopeRef.current);
        }
        return { ...prev, selectedAdapter, prefs: nextPrefs };
      });
      void resetSession();
    }
  }, [resetSession, update]);

  const setSelectedWorkspaceId = useCallback((selectedWorkspaceId: string) => {
    if (selectedWorkspaceId !== stateRef.current.selectedWorkspaceId) { update({ selectedWorkspaceId }); void resetSession(); }
  }, [resetSession, update]);

  const pair = useCallback(async (bridgeUrlInput: string, pairingCode: string): Promise<PairResult> => {
    const normalized = normalizeLoopbackBridgeUrl(bridgeUrlInput);
    if (!normalized) { update({ connectionStatus: "disconnected", connectionErrorCode: "invalid_loopback_url" }); return { ok: false, errorCode: "invalid_loopback_url" }; }
    const { previous } = clearConnection(null);
    if (previous) void disconnectBridge(previous.bridgeUrl, previous.sessionToken).catch(() => {});

    const gen = ++connectionGenRef.current;
    const controller = new AbortController();
    abortsRef.current.pair = controller;
    update({ connectionStatus: "pairing", connectionErrorCode: null });
    try {
      const result = await pairBridge(normalized, pairingCode, { signal: controller.signal });
      if (
        connectionGenRef.current !== gen ||
        abortsRef.current.pair !== controller ||
        controller.signal.aborted
      ) {
        void disconnectBridge(normalized, result.sessionToken).catch(() => {});
        return { ok: false };
      }
      const persistent = result.persistent === true;
      connectionRef.current = { bridgeUrl: normalized, sessionToken: result.sessionToken, persistent };
      if (persistent) {
        savePersistedBridgeToken({
          bridgeUrl: normalized,
          sessionToken: result.sessionToken,
          expiresAt: result.expiresAt,
        });
      } else {
        clearPersistedBridgeToken();
      }
      const defaultAdapter = result.capabilities.adapters.find((a) => a.available) ?? result.capabilities.adapters[0];
      update({
        pairedBridgeUrl: normalized,
        capabilities: result.capabilities,
        selectedAdapter: defaultAdapter?.id ?? "",
        selectedWorkspaceId: result.capabilities.workspaces[0]?.id ?? "",
        connectionStatus: "connected",
        connectionErrorCode: null,
      });
      return { ok: true };
    } catch (error) {
      if (
        connectionGenRef.current !== gen ||
        abortsRef.current.pair !== controller ||
        controller.signal.aborted
      ) {
        return { ok: false };
      }
      const errorCode = mapErrorCode(error);
      update({ connectionStatus: "disconnected", connectionErrorCode: errorCode });
      return { ok: false, errorCode };
    } finally {
      if (abortsRef.current.pair === controller) abortsRef.current.pair = null;
    }
  }, [clearConnection, update]);

  const rescanCapabilities = useCallback(async (): Promise<BridgeCapabilities | null> => {
    const connection = connectionRef.current;
    const gen = connectionGenRef.current;
    abortsRef.current.rescan?.abort();
    const controller = new AbortController();
    abortsRef.current.rescan = controller;
    update({ rescanning: true });
    try {
      if (connection) {
        const fresh = await rescanBridgeCapabilities(connection.bridgeUrl, connection.sessionToken, {
          signal: controller.signal,
        });
        if (
          connectionGenRef.current !== gen ||
          connectionRef.current !== connection ||
          controller.signal.aborted
        ) {
          return null;
        }
        const prevAdapter = stateRef.current.selectedAdapter;
        const currentStillAvail = fresh.adapters.some(
          (a) => a.id === prevAdapter && a.available,
        );
        const fallbackAdapter = fresh.adapters.find((a) => a.available) ?? fresh.adapters[0];
        const nextAdapter = currentStillAvail ? prevAdapter : (fallbackAdapter?.id ?? "");
        const adapterChanged = nextAdapter !== prevAdapter;
        if (adapterChanged && sessionRef.current.sessionId) {
          detachAndCloseBridgeSessionOnly();
        }
        update((prev) => {
          const nextPrefs =
            adapterChanged && prev.prefs.selectedModel
              ? { ...prev.prefs, selectedModel: "" }
              : prev.prefs;
          if (nextPrefs !== prev.prefs) {
            saveAiAssistantPrefs(nextPrefs, operatorScopeRef.current);
          }
          return {
            ...prev,
            capabilities: fresh,
            selectedAdapter: nextAdapter,
            prefs: nextPrefs,
            rescanning: false,
            mcpErrorCode: null,
          };
        });
        return fresh;
      }
      // If disconnected, try persisted reconnect or health probe.
      const reconnected = await autoConnectPersisted();
      if (controller.signal.aborted) return null;
      if (reconnected) {
        if (abortsRef.current.rescan === controller) update({ rescanning: false });
        return stateRef.current.capabilities;
      }
      await checkBridgeHealth(stateRef.current.pairedBridgeUrl, { signal: controller.signal });
      if (abortsRef.current.rescan === controller && !controller.signal.aborted) {
        update({ rescanning: false });
      }
      return null;
    } catch (error) {
      if (
        connection &&
        connectionRef.current === connection &&
        connectionGenRef.current === gen &&
        isBridgeAuthError(error)
      ) {
        handleAuthExpired(connection);
      }
      if (abortsRef.current.rescan === controller) {
        update({ rescanning: false });
      }
      return null;
    } finally {
      if (abortsRef.current.rescan === controller) {
        abortsRef.current.rescan = null;
      }
    }
  }, [autoConnectPersisted, detachAndCloseBridgeSessionOnly, handleAuthExpired, update]);

  const enableRealtimeMcp = useCallback(async (): Promise<McpActionResult> => {
    const connection = connectionRef.current;
    const cur = stateRef.current;
    if (!connection) {
      return { ok: false, errorCode: "disconnected" };
    }
    if (cur.mcpBusy) {
      return { ok: false, errorCode: "in_progress" };
    }
    if (
      cur.turnStatus === "starting" ||
      cur.turnStatus === "streaming" ||
      cur.turnStatus === "canceling"
    ) {
      return { ok: false, errorCode: "turn_in_progress" };
    }
    if (cur.capabilities?.mcpBinaryAvailable === false) {
      update({ mcpErrorCode: "mcp_binary_not_found" });
      return { ok: false, errorCode: "mcp_binary_not_found" };
    }
    if (operatorIdentityRef.current?.role === "viewer") {
      update({ mcpErrorCode: "viewer_forbidden" });
      return { ok: false, errorCode: "viewer_forbidden" };
    }
    const targetOrigin = resolveRealtimeMcpTargetOrigin();
    if (!targetOrigin) {
      update({ mcpErrorCode: "https_required" });
      return { ok: false, errorCode: "https_required" };
    }

    const gen = connectionGenRef.current;
    const attemptScope = operatorScopeRef.current;
    mcpGenRef.current += 1;
    update({ mcpBusy: true, mcpErrorCode: null });

    const isAttemptCurrent = () =>
      connectionGenRef.current === gen &&
      connectionRef.current === connection &&
      operatorScopeRef.current === attemptScope;

    let mintedCredentialId: number | null = null;
    try {
      const { createOwnMachinePrincipal, revokeOwnMachineCredential } = await import(
        "@/services/machine-principals"
      );
      if (!isAttemptCurrent()) {
        return { ok: false };
      }

      let personalToken = "";
      try {
        const issue = await createOwnMachinePrincipal({
          name: REALTIME_MCP_PRINCIPAL_NAME,
          lifetimeDays: REALTIME_MCP_LIFETIME_DAYS,
          scopes: REALTIME_MCP_SCOPES,
        });
        mintedCredentialId = issue.credential.id;
        personalToken = issue.secret;
      } catch (err) {
        if (!isAttemptCurrent()) {
          return { ok: false };
        }
        let code = "token_mint_failed";
        if (err instanceof ApiError) {
          if (err.code === "mfa_enrollment_required") {
            code = "mfa_enrollment_required";
          } else if (err.status === 403 || err.code === "forbidden") {
            code =
              operatorIdentityRef.current?.role === "viewer"
                ? "viewer_forbidden"
                : "personal_token_forbidden";
          }
        }
        update({ mcpBusy: false, mcpErrorCode: code });
        return { ok: false, errorCode: code };
      }

      let revokePromise: Promise<void> | null = null;
      const revokeMintedOnce = () => {
        if (mintedCredentialId === null) return Promise.resolve();
        if (!revokePromise) {
          revokePromise = revokeOwnMachineCredential(mintedCredentialId).catch(() => {});
        }
        return revokePromise;
      };

      if (!personalToken.startsWith("chmp_")) {
        void revokeMintedOnce();
        if (isAttemptCurrent()) {
          update({ mcpBusy: false, mcpErrorCode: "token_mint_failed" });
        }
        return { ok: false, errorCode: "token_mint_failed" };
      }

      if (!isAttemptCurrent()) {
        void revokeMintedOnce();
        return { ok: false };
      }

      const pendingEntry = {
        gen,
        operatorScope: attemptScope,
        credentialId: mintedCredentialId,
        revokeOnce: revokeMintedOnce,
      };
      pendingMcpMintRef.current = pendingEntry;

      try {
        const updatedCaps = await configureBridgeMcp(
          connection.bridgeUrl,
          connection.sessionToken,
          {
            mcpUrl: targetOrigin.mcpUrl,
            personalToken,
            allowInsecureLoopback: targetOrigin.allowInsecureLoopback,
          },
        );
        if (pendingMcpMintRef.current === pendingEntry) {
          pendingMcpMintRef.current = null;
        }
        if (!isAttemptCurrent()) {
          // Disconnect or operator change occurred while POST /v1/mcp/configure was pending:
          // ensure the specific minted credential is revoked without issuing a blind delayed
          // DELETE /v1/mcp/configure that could wipe a newer operator's configuration.
          void revokeMintedOnce();
          return { ok: false };
        }
        ownedMcpConfigRef.current = {
          credentialId: mintedCredentialId,
          operatorScope: attemptScope,
          connection,
          revokeOnce: revokeMintedOnce,
        };
        mcpGenRef.current += 1;
        if (sessionRef.current.sessionId) {
          detachAndCloseBridgeSessionOnly();
        }
        update({
          capabilities: updatedCaps,
          mcpBusy: false,
          mcpErrorCode: null,
        });
        return { ok: true };
      } catch (err) {
        if (pendingMcpMintRef.current === pendingEntry) {
          pendingMcpMintRef.current = null;
        }
        void revokeMintedOnce();
        if (!isAttemptCurrent()) {
          return { ok: false };
        }
        if (isBridgeAuthError(err)) {
          handleAuthExpired(connection);
          return { ok: false, errorCode: "session_expired" };
        }
        const code = mapErrorCode(err);
        update({ mcpBusy: false, mcpErrorCode: code });
        return { ok: false, errorCode: code };
      }
    } catch (err) {
      if (isAttemptCurrent()) {
        const code = mapErrorCode(err);
        update({ mcpBusy: false, mcpErrorCode: code });
        return { ok: false, errorCode: code };
      }
      return { ok: false };
    }
  }, [detachAndCloseBridgeSessionOnly, handleAuthExpired, update]);

  const disableRealtimeMcp = useCallback(async (): Promise<McpActionResult> => {
    const connection = connectionRef.current;
    const cur = stateRef.current;
    if (!connection) {
      return { ok: false, errorCode: "disconnected" };
    }
    if (cur.mcpBusy) {
      return { ok: false, errorCode: "in_progress" };
    }
    if (
      cur.turnStatus === "starting" ||
      cur.turnStatus === "streaming" ||
      cur.turnStatus === "canceling"
    ) {
      return { ok: false, errorCode: "turn_in_progress" };
    }
    const gen = connectionGenRef.current;
    const attemptScope = operatorScopeRef.current;
    const prevMcpConfigured = cur.capabilities?.mcpConfigured ?? false;
    mcpGenRef.current += 1;
    update({ mcpBusy: true, mcpErrorCode: null });

    const isAttemptCurrent = () =>
      connectionGenRef.current === gen &&
      connectionRef.current === connection &&
      operatorScopeRef.current === attemptScope;

    try {
      const updatedCaps = await clearBridgeMcp(
        connection.bridgeUrl,
        connection.sessionToken,
      );
      if (!isAttemptCurrent()) {
        return { ok: false };
      }
      ownedMcpConfigRef.current = null;
      mcpGenRef.current += 1;
      if (sessionRef.current.sessionId) {
        detachAndCloseBridgeSessionOnly();
      }
      update({
        capabilities: updatedCaps,
        mcpBusy: false,
        mcpErrorCode: null,
      });
      return { ok: true };
    } catch (err) {
      if (!isAttemptCurrent()) {
        return { ok: false };
      }
      if (isBridgeAuthError(err)) {
        handleAuthExpired(connection);
        return { ok: false, errorCode: "session_expired" };
      }
      const code = mapErrorCode(err);
      let refreshedCaps: BridgeCapabilities | null = null;
      try {
        const fresh = await getBridgeCapabilities(
          connection.bridgeUrl,
          connection.sessionToken,
        );
        if (!isAttemptCurrent()) {
          return { ok: false };
        }
        refreshedCaps = fresh;
      } catch (refreshErr) {
        if (!isAttemptCurrent()) {
          return { ok: false };
        }
        if (isBridgeAuthError(refreshErr)) {
          handleAuthExpired(connection);
          return { ok: false, errorCode: "session_expired" };
        }
      }
      if (refreshedCaps) {
        if (refreshedCaps.mcpConfigured !== prevMcpConfigured) {
          mcpGenRef.current += 1;
          if (!refreshedCaps.mcpConfigured) {
            ownedMcpConfigRef.current = null;
          }
          if (sessionRef.current.sessionId) {
            detachAndCloseBridgeSessionOnly();
          }
        }
        update({
          capabilities: refreshedCaps,
          mcpBusy: false,
          mcpErrorCode: code,
        });
      } else {
        update({ mcpBusy: false, mcpErrorCode: code });
      }
      return { ok: false, errorCode: code };
    }
  }, [detachAndCloseBridgeSessionOnly, handleAuthExpired, update]);

  const disconnect = useCallback(async () => {
    clearPersistedBridgeToken();
    const { previous, ownedMcp, revokePromise } = clearConnection(null);
    const cleanupTasks: Array<Promise<unknown>> = [];
    if (revokePromise) {
      cleanupTasks.push(revokePromise);
    }
    if (previous) {
      const shouldClearOwnedMcp =
        ownedMcp !== null && ownedMcp.connection === previous;
      cleanupTasks.push(
        (shouldClearOwnedMcp
          ? clearBridgeMcp(previous.bridgeUrl, previous.sessionToken).catch(() =>
              ownedMcp.revokeOnce(),
            )
          : Promise.resolve()
        ).finally(() =>
          disconnectBridge(previous.bridgeUrl, previous.sessionToken).catch(() => {}),
        ),
      );
    }
    if (cleanupTasks.length > 0) {
      await Promise.allSettled(cleanupTasks);
    }
  }, [clearConnection]);

  const sendTurn = useCallback(async (promptText?: string, pageContext?: LocalTurnPageContext) => {
    const connection = connectionRef.current;
    const cur = stateRef.current;
    const draft = promptText ?? cur.draftPrompt;
    const prompt = draft.trim();
    if (!connection || !prompt || cur.mcpBusy) return;
    if (cur.turnStatus === "starting" || cur.turnStatus === "streaming" || cur.turnStatus === "canceling") return;

    const adapterInfo = cur.capabilities?.adapters.find((a) => a.id === cur.selectedAdapter);
    if (!cur.selectedAdapter || (adapterInfo && !adapterInfo.available)) {
      update({ turnStatus: "error", turnErrorCode: "no_adapter_available" });
      return;
    }

    const useExplicitEntityContext = Boolean(
      cur.action && cur.contextEnvelope && cur.action !== "console_assistant",
    );
    const effectiveAction: BridgeAction = useExplicitEntityContext
      ? cur.action!
      : "console_assistant";
    const baseEnvelope: AgentContextEnvelopeV1 = useExplicitEntityContext
      ? cur.contextEnvelope!
      : buildPageAssistantContext({
          origin: resolveSafeBrowserOrigin(),
          path: pageContext?.pathname ?? cur.contextEnvelope?.path ?? "/overview",
          environment:
            typeof pageContext?.environmentId === "number"
              ? { id: pageContext.environmentId }
              : cur.contextEnvelope?.environment ?? undefined,
          pageTitle: pageContext?.pageTitle,
          environmentName: pageContext?.environmentName,
        });
    const context: AgentContextEnvelopeV1 = {
      ...baseEnvelope,
      ...(baseEnvelope.recommendedMcpTools
        ? { recommendedMcpTools: filterBridgeMcpTools(effectiveAction, baseEnvelope.recommendedMcpTools) }
        : {}),
    };

    const effectiveModel = adapterInfo?.supportsModelSelection
      ? (cur.prefs.selectedModel.trim() || adapterInfo.defaultModel || undefined)
      : undefined;
    const effectiveEffort = adapterInfo?.supportsEffort && cur.prefs.selectedEffort
      ? cur.prefs.selectedEffort
      : undefined;
    const effectiveEphemeral = adapterInfo?.supportsEphemeralToggle
      ? cur.prefs.codexEphemeral
      : undefined;
    const desiredSessionConfig: SessionRuntimeConfig = {
      adapter: cur.selectedAdapter,
      workspaceId: cur.selectedWorkspaceId,
      model: effectiveModel,
      effort: effectiveEffort,
      ephemeral: effectiveEphemeral,
    };
    if (
      sessionRef.current.sessionId &&
      !sessionConfigsEqual(sessionRef.current.sessionConfig, desiredSessionConfig)
    ) {
      detachAndCloseBridgeSessionOnly();
    }

    const reqId = ++requestIdRef.current;
    const startMcpGen = mcpGenRef.current;
    activeTurnEngineRef.current = "local";
    activeTurnPagePathRef.current = context.path || "/overview";
    const turnController = new AbortController();
    abortsRef.current.turn = turnController;
    const userMsgId = nextMessageId("user");
    const assistantMsgId = nextMessageId("assistant");
    const startedAt = Date.now();
    sessionRef.current.activeAssistantMsgId = assistantMsgId;
    sessionRef.current.activeTurnId = null;

    update((prev) => ({
      ...prev, draftPrompt: "", turnErrorCode: null, turnStatus: "starting",
      messages: [
        ...prev.messages,
        { id: userMsgId, role: "user", content: prompt },
        { id: assistantMsgId, role: "assistant", content: "", reasoning: "", toolCalls: [], status: "streaming",
          startedAt,
          queryBinding: effectiveAction === "query_assist" ? localQueryBindingRef.current : undefined },
      ],
    }));

    const stillCurrent = () =>
      !turnController.signal.aborted &&
      reqId === requestIdRef.current &&
      connectionRef.current === connection &&
      mcpGenRef.current === startMcpGen;
    try {
      let sessionId = sessionRef.current.sessionId;
      if (!sessionId) {
        const created = await createBridgeSession(connection.bridgeUrl, connection.sessionToken, {
          adapter: cur.selectedAdapter,
          ...(cur.selectedWorkspaceId ? { workspaceId: cur.selectedWorkspaceId } : {}),
          action: effectiveAction,
          context,
          ...(effectiveModel ? { model: effectiveModel } : {}),
          ...(effectiveEffort ? { effort: effectiveEffort } : {}),
          ...(effectiveEphemeral !== undefined ? { ephemeral: effectiveEphemeral } : {}),
        }, { signal: turnController.signal });
        if (!stillCurrent()) {
          closeSessionBestEffort(connection, created.sessionId);
          if (reqId === requestIdRef.current && sessionRef.current.activeAssistantMsgId === assistantMsgId) {
            finishTurn("canceled");
          }
          return;
        }
        sessionId = created.sessionId;
        sessionRef.current.sessionId = sessionId;
        sessionRef.current.lastSeq = 0;
        sessionRef.current.sessionConfig = desiredSessionConfig;
      }
      await ensureEventStream(connection, sessionId, reqId);
      if (!stillCurrent() || sessionRef.current.activeAssistantMsgId !== assistantMsgId) {
        if (reqId === requestIdRef.current && sessionRef.current.activeAssistantMsgId === assistantMsgId) {
          finishTurn("canceled");
        }
        return;
      }

      const started = await startBridgeTurn(connection.bridgeUrl, connection.sessionToken, sessionId, { prompt, context }, { signal: turnController.signal });
      if (!stillCurrent() || sessionRef.current.activeAssistantMsgId !== assistantMsgId) {
        if (reqId === requestIdRef.current && sessionRef.current.activeAssistantMsgId === assistantMsgId) {
          finishTurn("canceled");
        }
        return;
      }
      sessionRef.current.activeTurnId = started.turnId;
      update((prev) => ({
        ...prev,
        turnStatus: prev.turnStatus === "starting" ? "streaming" : prev.turnStatus,
        messages: prev.messages.map((m) => (m.id === assistantMsgId ? { ...m, turnId: started.turnId } : m)),
      }));
    } catch (error) {
      if (isBridgeAuthError(error)) { handleAuthExpired(connection); return; }
      if (!stillCurrent() || turnController.signal.aborted) {
        if (reqId === requestIdRef.current && sessionRef.current.activeAssistantMsgId === assistantMsgId) {
          finishTurn("canceled");
        }
        return;
      }
      const errorCode = mapErrorCode(error);
      if (errorCode === "payload_too_large") {
        update((prev) => ({ ...prev, messages: prev.messages.filter((m) => m.id !== userMsgId && m.id !== assistantMsgId) }));
        finishTurn("failed", errorCode);
      } else {
        finishTurn("failed", errorCode);
        const detached = detachSession();
        if (detached) closeSessionBestEffort(connection, detached);
      }
      if (!stateRef.current.draftPrompt.trim()) update({ draftPrompt: draft });
    } finally {
      if (abortsRef.current.turn === turnController) abortsRef.current.turn = null;
    }
  }, [closeSessionBestEffort, detachAndCloseBridgeSessionOnly, detachSession, ensureEventStream, finishTurn, handleAuthExpired, update]);

  const sendCustomTurn = useCallback(async (promptText: string, pageContext: CustomTurnPageContext) => {
    const cur = stateRef.current;
    const prompt = promptText.trim();
    if (!prompt) return;
    if (cur.turnStatus === "starting" || cur.turnStatus === "streaming" || cur.turnStatus === "canceling") return;

    const reqId = ++requestIdRef.current;
    activeTurnEngineRef.current = "custom";
    const controller = new AbortController();
    abortsRef.current.custom?.abort();
    abortsRef.current.custom = controller;

    const userMsgId = nextMessageId("user");
    const assistantMsgId = nextMessageId("assistant");
    const startedAt = Date.now();
    sessionRef.current.activeAssistantMsgId = assistantMsgId;
    sessionRef.current.activeTurnId = null;
    const historySnapshot = cur.messages.slice(-12);

    update((prev) => ({
      ...prev,
      draftPrompt: "",
      turnErrorCode: null,
      turnStatus: "streaming",
      messages: [
        ...prev.messages,
        { id: userMsgId, role: "user", content: prompt },
        { id: assistantMsgId, role: "assistant", content: "", status: "streaming", startedAt },
      ],
    }));

    const isStillCurrent = () => !controller.signal.aborted && reqId === requestIdRef.current;

    try {
      const [{ sendCustomLlmChat, CustomLlmClientError }, { buildReadOnlyPageSystemPrompt }] = await Promise.all([
        import("@/lib/ai-custom-client"),
        import("@/lib/ai-page-context"),
      ]);
      if (!isStillCurrent()) return;
      const systemPrompt = buildReadOnlyPageSystemPrompt({
        pathname: pageContext.pathname,
        pageName: pageContext.pageName,
        role: pageContext.role,
        environmentName: pageContext.environmentName,
        locale: pageContext.locale,
        attachedEnvelope: cur.contextEnvelope,
      });
      const payloadMessages = [
        { role: "system" as const, content: systemPrompt },
        ...historySnapshot
          .filter((m) => m.content.trim().length > 0)
          .map((m) => ({ role: m.role, content: m.content })),
        { role: "user" as const, content: prompt },
      ];
      try {
        const res = await sendCustomLlmChat(cur.customConfig, payloadMessages, {
          signal: controller.signal,
        });
        if (!isStillCurrent()) return;
        activeTurnEngineRef.current = null;
        sessionRef.current.activeAssistantMsgId = null;
        let nextMessages: ByoaTranscriptMessage[] = [];
        update((prev) => {
          nextMessages = prev.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: res.content, status: "completed" }
              : m,
          );
          return {
            ...prev,
            turnStatus: "idle",
            turnErrorCode: null,
            messages: nextMessages,
          };
        });
        persistActiveMessages(nextMessages, pageContext.pathname, "custom-api");
      } catch (err) {
        if (!isStillCurrent()) return;
        activeTurnEngineRef.current = null;
        sessionRef.current.activeAssistantMsgId = null;
        const code = err instanceof CustomLlmClientError ? err.code : "cors_or_network";
        update((prev) => ({
          ...prev,
          turnStatus: "error",
          turnErrorCode: code,
          messages: prev.messages.map((m) =>
            m.id === assistantMsgId ? { ...m, status: "failed", errorCode: code } : m,
          ),
        }));
      }
    } finally {
      if (abortsRef.current.custom === controller) abortsRef.current.custom = null;
    }
  }, [persistActiveMessages, update]);

  const selectThread = useCallback((threadId: string) => {
    const found = stateRef.current.threads.find((t) => t.id === threadId);
    if (!found) return;
    const connection = connectionRef.current;
    const activeSessionId = sessionRef.current.sessionId;
    if (
      activeTurnEngineRef.current === "local" &&
      connection &&
      activeSessionId
    ) {
      void cancelBridgeTurn(connection.bridgeUrl, connection.sessionToken, activeSessionId).catch((e) => {
        if (isBridgeAuthError(e)) handleAuthExpired(connection);
      });
    }
    const detachedSessionId = detachSession();
    if (connection && detachedSessionId) {
      closeSessionBestEffort(connection, detachedSessionId);
    }
    localQueryBindingRef.current = null;
    const nextEngineMode: AiEngineMode =
      found.engineMode === "local-agent" || (found.engineMode as string) === "local"
        ? "local-agent"
        : "custom-api";
    update((prev) => {
      const nextPrefs =
        prev.prefs.engineMode === nextEngineMode
          ? prev.prefs
          : { ...prev.prefs, engineMode: nextEngineMode };
      if (nextPrefs !== prev.prefs) {
        saveAiAssistantPrefs(nextPrefs, operatorScopeRef.current);
      }
      return {
        ...prev,
        prefs: nextPrefs,
        action: null,
        contextEnvelope: null,
        activeThreadId: found.id,
        messages: found.messages.map((m) => ({ ...m })),
        turnStatus: "idle",
        streamReconnecting: false,
        turnErrorCode: null,
        pendingApprovals: [],
      };
    });
  }, [closeSessionBestEffort, detachSession, handleAuthExpired, update]);

  const deleteThread = useCallback((threadId: string) => {
    const cur = stateRef.current;
    if (cur.activeThreadId === threadId) {
      const connection = connectionRef.current;
      const activeSessionId = sessionRef.current.sessionId;
      if (
        activeTurnEngineRef.current === "local" &&
        (cur.turnStatus === "starting" || cur.turnStatus === "streaming") &&
        connection &&
        activeSessionId
      ) {
        void cancelBridgeTurn(connection.bridgeUrl, connection.sessionToken, activeSessionId).catch((e) => {
          if (isBridgeAuthError(e)) handleAuthExpired(connection);
        });
      }
      const detachedSessionId = detachSession();
      if (connection && detachedSessionId) {
        closeSessionBestEffort(connection, detachedSessionId);
      }
    }
    update((prev) => {
      const nextThreads = prev.threads.filter((t) => t.id !== threadId);
      saveAiConversationThreads(nextThreads, operatorScopeRef.current);
      const clearedCurrent = prev.activeThreadId === threadId;
      return {
        ...prev,
        threads: nextThreads,
        ...(clearedCurrent
          ? {
              activeThreadId: null,
              messages: [],
              pendingApprovals: [],
              turnStatus: "idle" as const,
              streamReconnecting: false,
              turnErrorCode: null,
            }
          : {}),
      };
    });
  }, [closeSessionBestEffort, detachSession, handleAuthExpired, update]);

  const resolveApproval = useCallback(async (approvalId: string, decision: BridgeApprovalDecision, optionId?: string) => {
    const connection = connectionRef.current;
    const sessionId = sessionRef.current.sessionId;
    if (!connection || !sessionId || stateRef.current.turnStatus === "canceling" || resolvingApprovalIdsRef.current.has(approvalId)) return;
    resolvingApprovalIdsRef.current.add(approvalId);
    const reqId = requestIdRef.current;
    const patchApproval = (submitting: boolean) => update((prev) => ({
      ...prev, pendingApprovals: prev.pendingApprovals.map((a) => (a.approvalId === approvalId ? { ...a, submitting } : a)),
    }));
    const removeApproval = () => update((prev) => ({
      ...prev, pendingApprovals: prev.pendingApprovals.filter((a) => a.approvalId !== approvalId),
    }));

    patchApproval(true);
    try {
      const req = resolveBridgeApproval(connection.bridgeUrl, connection.sessionToken, sessionId, approvalId, { decision, ...(optionId ? { optionId } : {}) });
      if (decision === "cancel") void cancelTurn();
      await req;
      if (reqId === requestIdRef.current) removeApproval();
    } catch (error) {
      if (isBridgeAuthError(error)) { handleAuthExpired(connection); return; }
      if (reqId !== requestIdRef.current || stateRef.current.turnStatus === "idle") return;
      if (error instanceof BridgeClientError && error.status === 404) { removeApproval(); return; }
      patchApproval(false);
      update({ turnErrorCode: mapErrorCode(error) });
    } finally {
      resolvingApprovalIdsRef.current.delete(approvalId);
    }
  }, [cancelTurn, handleAuthExpired, update]);

  const value = useMemo<ByoaCopilotContextValue>(() => ({
    open: state.open,
    settingsOpen: state.settingsOpen,
    pairedBridgeUrl: state.pairedBridgeUrl,
    connectionStatus: state.connectionStatus,
    connectionErrorCode: state.connectionErrorCode,
    capabilities: state.capabilities,
    rescanning: state.rescanning,
    mcpBusy: state.mcpBusy,
    mcpErrorCode: state.mcpErrorCode,
    action: state.action,
    contextEnvelope: state.contextEnvelope,
    selectedAdapter: state.selectedAdapter,
    selectedWorkspaceId: state.selectedWorkspaceId,
    draftPrompt: state.draftPrompt,
    turnStatus: state.turnStatus,
    streamReconnecting: state.streamReconnecting,
    turnErrorCode: state.turnErrorCode,
    messages: state.messages,
    pendingApprovals: state.pendingApprovals,
    customConfig: state.customConfig,
    threads: state.threads,
    activeThreadId: state.activeThreadId,
    available: true,
    isOnQueryWorkbench: state.querySqlSupported !== null,
    canInsertSql: state.querySqlSupported === true,
    engineMode: state.prefs.engineMode,
    layoutMode: state.prefs.layoutMode,
    mascotStyle: state.prefs.mascotStyle,
    floatingPosition: state.prefs.floatingPosition,
    codexEphemeral: state.prefs.codexEphemeral,
    selectedModel: state.prefs.selectedModel,
    selectedEffort: state.prefs.selectedEffort,
    setOpen, toggleOpen, setSettingsOpen, setEngineMode, setLayoutMode, setMascotStyle,
    setFloatingPosition, setCodexEphemeral, setSelectedModel, setSelectedEffort,
    updateCustomConfig, setSelectedAdapter, setSelectedWorkspaceId, setDraftPrompt,
    insertSqlIntoWorksheet, insertQuerySql, registerQueryInsertHandler, openWithContext, pair,
    autoConnectPersisted, rescanCapabilities, enableRealtimeMcp, disableRealtimeMcp,
    disconnect, sendTurn, sendCustomTurn,
    cancelTurn, resolveApproval, resetSession, selectThread, deleteThread,
  }), [
    state, setOpen, toggleOpen, setSettingsOpen, setEngineMode, setLayoutMode, setMascotStyle,
    setFloatingPosition, setCodexEphemeral, setSelectedModel, setSelectedEffort,
    updateCustomConfig, setSelectedAdapter, setSelectedWorkspaceId, setDraftPrompt,
    insertSqlIntoWorksheet, insertQuerySql, registerQueryInsertHandler, openWithContext, pair,
    autoConnectPersisted, rescanCapabilities, enableRealtimeMcp, disableRealtimeMcp,
    disconnect, sendTurn, sendCustomTurn,
    cancelTurn, resolveApproval, resetSession, selectThread, deleteThread,
  ]);

  const actions = useMemo<ByoaCopilotActions>(
    () => ({ setOpen, toggleOpen, openWithContext, registerQueryInsertHandler }),
    [setOpen, toggleOpen, openWithContext, registerQueryInsertHandler],
  );

  const hasPendingApprovals = state.pendingApprovals.length > 0;
  const status = useMemo<ByoaCopilotStatus>(
    () => ({
      available: true,
      open: state.open,
      connectionStatus: state.connectionStatus,
      turnStatus: state.turnStatus,
      layoutMode: state.prefs.layoutMode,
      mascotStyle: state.prefs.mascotStyle,
      floatingPosition: state.prefs.floatingPosition,
      setFloatingPosition,
      hasPendingApprovals,
      setOpen,
      toggleOpen,
      disconnect,
    }),
    [
      state.open,
      state.connectionStatus,
      state.turnStatus,
      state.prefs.layoutMode,
      state.prefs.mascotStyle,
      state.prefs.floatingPosition,
      setFloatingPosition,
      hasPendingApprovals,
      setOpen,
      toggleOpen,
      disconnect,
    ],
  );

  return (
    <ByoaCopilotActionsContext.Provider value={actions}>
      <ByoaCopilotStatusContext.Provider value={status}>
        <ByoaCopilotContext.Provider value={value}>{children}</ByoaCopilotContext.Provider>
      </ByoaCopilotStatusContext.Provider>
    </ByoaCopilotActionsContext.Provider>
  );
}

export const useByoaCopilot = (): ByoaCopilotContextValue => useContext(ByoaCopilotContext);
export const useByoaCopilotActions = (): ByoaCopilotActions => useContext(ByoaCopilotActionsContext);
export const useByoaCopilotStatus = (): ByoaCopilotStatus => useContext(ByoaCopilotStatusContext);
