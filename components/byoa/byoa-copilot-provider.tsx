"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  BridgeClientError, DEFAULT_BRIDGE_URL, cancelBridgeTurn, closeBridgeSession, createBridgeSession,
  disconnectBridge, filterBridgeMcpTools, isBridgeAuthError, normalizeBridgeErrorCode, normalizeLoopbackBridgeUrl,
  pairBridge, resolveBridgeApproval, resolveSafeBrowserOrigin, startBridgeTurn, streamBridgeEvents,
  type BridgeAction, type BridgeApprovalDecision, type BridgeApprovalOption, type BridgeCapabilities, type BridgeEvent,
} from "@/lib/agent-bridge-client";
import type { AgentContextEnvelopeV1 } from "@/lib/agent-context";

export type ByoaConnectionStatus = "disconnected" | "pairing" | "connected";
export type ByoaTurnStatus = "idle" | "starting" | "streaming" | "canceling" | "error";

export interface ByoaToolCallItem {
  toolCallId: string; name: string; title?: string; kind?: string;
  status: "running" | "completed" | "failed"; progressMessage?: string; summary?: string;
}
export interface ByoaTranscriptMessage {
  id: string; role: "user" | "assistant"; turnId?: string; content: string; reasoning?: string;
  toolCalls?: ByoaToolCallItem[]; status?: "streaming" | "completed" | "failed" | "canceled";
  errorCode?: string; queryBinding?: QueryLocalBinding | null;
}
export interface ByoaPendingApproval {
  approvalId: string; sessionId: string; kind: "command" | "file_change" | "permission" | string;
  title: string; detail?: string; command?: string; cwd?: string;
  options?: BridgeApprovalOption[]; submitting?: boolean;
}
export type QueryLocalBinding = Readonly<{ targetId: number; engine?: string | null; database?: string | null; schema?: string | null }>;
export type QuerySqlDraft = QueryLocalBinding & { sql: string };
export type QueryInsertResult = { ok: true } | { ok: false; reason: "limit" | "capacity" | "unavailable" | "target_mismatch" };
export type QueryInsertHandler = (draft: QuerySqlDraft) => QueryInsertResult;
export interface OpenWithContextInput {
  action: BridgeAction; envelope: AgentContextEnvelopeV1; localQueryBinding?: QueryLocalBinding; initialPrompt?: string;
}
export interface PairResult { ok: boolean; errorCode?: string }
type BridgeConnection = Readonly<{ bridgeUrl: string; sessionToken: string }>;

export const byoaStatusDotClass = (status: "approval" | "streaming" | "connected" | "idle"): string =>
  status === "approval" ? "bg-[var(--status-warning)] animate-pulse motion-reduce:animate-none"
    : status === "streaming" ? "bg-primary animate-pulse motion-reduce:animate-none"
    : status === "connected" ? "bg-[var(--status-success)]" : "bg-muted-foreground/50";

interface ProviderState {
  open: boolean; pairedBridgeUrl: string; connectionStatus: ByoaConnectionStatus; connectionErrorCode: string | null;
  capabilities: BridgeCapabilities | null; action: BridgeAction | null; contextEnvelope: AgentContextEnvelopeV1 | null;
  selectedAdapter: string; selectedWorkspaceId: string; draftPrompt: string; turnStatus: ByoaTurnStatus;
  streamReconnecting: boolean; turnErrorCode: string | null; messages: ByoaTranscriptMessage[];
  pendingApprovals: ByoaPendingApproval[]; querySqlSupported: boolean | null;
}

const INITIAL_STATE: ProviderState = {
  open: false, pairedBridgeUrl: DEFAULT_BRIDGE_URL, connectionStatus: "disconnected", connectionErrorCode: null,
  capabilities: null, action: null, contextEnvelope: null, selectedAdapter: "", selectedWorkspaceId: "",
  draftPrompt: "", turnStatus: "idle", streamReconnecting: false, turnErrorCode: null, messages: [],
  pendingApprovals: [], querySqlSupported: null,
};

export interface ByoaCopilotContextValue extends Omit<ProviderState, "querySqlSupported"> {
  available: boolean; isOnQueryWorkbench: boolean; canInsertSql: boolean;
  setOpen: (next: boolean) => void; toggleOpen: () => void;
  setSelectedAdapter: (adapterId: string) => void; setSelectedWorkspaceId: (workspaceId: string) => void;
  setDraftPrompt: (prompt: string) => void;
  insertSqlIntoWorksheet: QueryInsertHandler;
  registerQueryInsertHandler: (handler: QueryInsertHandler, options?: { sqlSupported?: boolean }) => () => void;
  openWithContext: (input: OpenWithContextInput) => void;
  pair: (bridgeUrlInput: string, pairingCode: string) => Promise<PairResult>;
  disconnect: () => Promise<void>; sendTurn: (promptText?: string) => Promise<void>;
  cancelTurn: () => Promise<void>;
  resolveApproval: (approvalId: string, decision: BridgeApprovalDecision, optionId?: string) => Promise<void>;
  resetSession: () => Promise<void>;
}

const NOOP = () => {};
const NOOP_ASYNC = async () => {};
const ByoaCopilotContext = createContext<ByoaCopilotContextValue>({
  ...INITIAL_STATE, available: false, isOnQueryWorkbench: false, canInsertSql: false,
  setOpen: NOOP, toggleOpen: NOOP, setSelectedAdapter: NOOP, setSelectedWorkspaceId: NOOP, setDraftPrompt: NOOP,
  insertSqlIntoWorksheet: () => ({ ok: false, reason: "unavailable" }), registerQueryInsertHandler: () => NOOP,
  openWithContext: NOOP, pair: async () => ({ ok: false, errorCode: "unavailable" }),
  disconnect: NOOP_ASYNC, sendTurn: NOOP_ASYNC, cancelTurn: NOOP_ASYNC, resolveApproval: NOOP_ASYNC, resetSession: NOOP_ASYNC,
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
    "available" | "open" | "connectionStatus" | "turnStatus" | "setOpen" | "toggleOpen" | "disconnect"
  > & {
    hasPendingApprovals: boolean;
  }
>;
const ByoaCopilotStatusContext = createContext<ByoaCopilotStatus>(Object.freeze({
  available: false, open: false, connectionStatus: "disconnected", turnStatus: "idle",
  hasPendingApprovals: false, setOpen: NOOP, toggleOpen: NOOP, disconnect: NOOP_ASYNC,
}));

const mapErrorCode = (error: unknown) => (error instanceof BridgeClientError ? error.code : "unknown_error");
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
let messageCounter = 0;
const nextMessageId = (prefix: string) => `${prefix}-${Date.now()}-${++messageCounter}`;

const contextSubjectSignature = (envelope: AgentContextEnvelopeV1 | null): string =>
  envelope ? JSON.stringify([envelope.kind, envelope.path, Object.fromEntries(Object.keys(envelope.subject).sort().map((k) => [k, envelope.subject[k]]))]) : "";

const bindingsEqual = (a: QueryLocalBinding | null, b: QueryLocalBinding | null): boolean =>
  a === b || (a !== null && b !== null && a.targetId === b.targetId && a.engine === b.engine && a.database === b.database && a.schema === b.schema);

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
  const [state, setState] = useState<ProviderState>(INITIAL_STATE);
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

  // Ephemeral session token lives strictly in React memory — NEVER written to web storage.
  const connectionRef = useRef<BridgeConnection | null>(null);
  const sessionRef = useRef({ sessionId: null as string | null, activeAssistantMsgId: null as string | null, activeTurnId: null as string | null, lastSeq: 0 });
  const requestIdRef = useRef(0);
  const localQueryBindingRef = useRef<QueryLocalBinding | null>(null);
  const abortsRef = useRef({ pair: null as AbortController | null, sse: null as AbortController | null, turn: null as AbortController | null });
  const queryInsertHandlerRef = useRef<{ handler: QueryInsertHandler; sqlSupported: boolean } | null>(null);
  const resolvingApprovalIdsRef = useRef(new Set<string>());

  const detachSession = useCallback(() => {
    requestIdRef.current += 1;
    abortsRef.current.turn?.abort();
    abortsRef.current.turn = null;
    abortsRef.current.sse?.abort();
    abortsRef.current.sse = null;
    const sessionId = sessionRef.current.sessionId;
    sessionRef.current = { sessionId: null, activeAssistantMsgId: null, activeTurnId: null, lastSeq: 0 };
    resolvingApprovalIdsRef.current.clear();
    return sessionId;
  }, []);

  const clearConnection = useCallback((connectionErrorCode: string | null) => {
    abortsRef.current.pair?.abort();
    abortsRef.current.pair = null;
    detachSession();
    const previous = connectionRef.current;
    connectionRef.current = null;
    update({
      connectionStatus: "disconnected", connectionErrorCode, capabilities: null, messages: [],
      pendingApprovals: [], turnStatus: "idle", streamReconnecting: false, turnErrorCode: null,
    });
    return previous;
  }, [detachSession, update]);

  const handleAuthExpired = useCallback((connection: BridgeConnection) => {
    if (connectionRef.current === connection) clearConnection("session_expired");
  }, [clearConnection]);

  const finishTurn = useCallback((status: "completed" | "canceled" | "failed", errorCode?: string) => {
    const messageId = sessionRef.current.activeAssistantMsgId;
    sessionRef.current.activeAssistantMsgId = null;
    sessionRef.current.activeTurnId = null;
    const toolStatus = status === "completed" ? "completed" : "failed";
    update((prev) => ({
      ...prev, turnStatus: status === "failed" ? "error" : "idle", streamReconnecting: false,
      turnErrorCode: errorCode ?? null, pendingApprovals: [],
      messages: messageId
        ? prev.messages.map((m) => (m.id === messageId
            ? { ...m, status, errorCode, toolCalls: m.toolCalls?.map((tc) => (tc.status === "running" ? { ...tc, status: toolStatus } : tc)) }
            : m))
        : prev.messages,
    }));
  }, [update]);

  const closeSessionBestEffort = useCallback((connection: BridgeConnection, sessionId: string) => {
    void closeBridgeSession(connection.bridgeUrl, connection.sessionToken, sessionId).catch((e) => {
      if (isBridgeAuthError(e)) handleAuthExpired(connection);
    });
  }, [handleAuthExpired]);

  const resetSession = useCallback(async () => {
    const connection = connectionRef.current;
    const sessionId = detachSession();
    update({ messages: [], pendingApprovals: [], turnStatus: "idle", streamReconnecting: false, turnErrorCode: null });
    if (connection && sessionId) closeSessionBestEffort(connection, sessionId);
  }, [closeSessionBestEffort, detachSession, update]);

  useEffect(() => () => {
    abortsRef.current.pair?.abort();
    abortsRef.current.sse?.abort();
    abortsRef.current.turn?.abort();
    const connection = connectionRef.current;
    connectionRef.current = null;
    if (connection) void disconnectBridge(connection.bridgeUrl, connection.sessionToken).catch(() => {});
  }, []);

  const cancelTurn = useCallback(async () => {
    const connection = connectionRef.current;
    const status = stateRef.current.turnStatus;
    if (!connection || (status !== "starting" && status !== "streaming")) return;
    abortsRef.current.turn?.abort();
    abortsRef.current.turn = null;
    const sessionId = sessionRef.current.sessionId;
    if (!sessionId) { finishTurn("canceled"); return; }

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
  const setDraftPrompt = useCallback((draftPrompt: string) => update({ draftPrompt }), [update]);

  const openWithContext = useCallback((input: OpenWithContextInput) => {
    const origin = resolveSafeBrowserOrigin();
    const envelope: AgentContextEnvelopeV1 = input.envelope.origin || !origin ? input.envelope : { ...input.envelope, origin };
    const nextBinding = input.action === "query_assist" && input.localQueryBinding &&
      input.localQueryBinding.targetId === envelope.subject.targetId ? { ...input.localQueryBinding } : null;
    const prev = stateRef.current;
    if (prev.action && (prev.action !== input.action ||
      contextSubjectSignature(prev.contextEnvelope) !== contextSubjectSignature(envelope) ||
      (input.action === "query_assist" && !bindingsEqual(localQueryBindingRef.current, nextBinding)))) {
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

  const setSelectedAdapter = useCallback((selectedAdapter: string) => {
    if (selectedAdapter !== stateRef.current.selectedAdapter) { update({ selectedAdapter }); void resetSession(); }
  }, [resetSession, update]);

  const setSelectedWorkspaceId = useCallback((selectedWorkspaceId: string) => {
    if (selectedWorkspaceId !== stateRef.current.selectedWorkspaceId) { update({ selectedWorkspaceId }); void resetSession(); }
  }, [resetSession, update]);

  const pair = useCallback(async (bridgeUrlInput: string, pairingCode: string): Promise<PairResult> => {
    const normalized = normalizeLoopbackBridgeUrl(bridgeUrlInput);
    if (!normalized) { update({ connectionStatus: "disconnected", connectionErrorCode: "invalid_loopback_url" }); return { ok: false, errorCode: "invalid_loopback_url" }; }
    const previous = clearConnection(null);
    if (previous) void disconnectBridge(previous.bridgeUrl, previous.sessionToken).catch(() => {});

    const controller = new AbortController();
    abortsRef.current.pair = controller;
    update({ connectionStatus: "pairing", connectionErrorCode: null });
    try {
      const result = await pairBridge(normalized, pairingCode, { signal: controller.signal });
      if (abortsRef.current.pair !== controller || controller.signal.aborted) {
        void disconnectBridge(normalized, result.sessionToken).catch(() => {});
        return { ok: false };
      }
      connectionRef.current = { bridgeUrl: normalized, sessionToken: result.sessionToken };
      update({
        pairedBridgeUrl: normalized, capabilities: result.capabilities,
        selectedAdapter: result.capabilities.adapters.find((a) => a.available)?.id ?? result.capabilities.adapters[0]?.id ?? "",
        selectedWorkspaceId: result.capabilities.workspaces[0]?.id ?? "",
        connectionStatus: "connected", connectionErrorCode: null,
      });
      return { ok: true };
    } catch (error) {
      if (abortsRef.current.pair !== controller || controller.signal.aborted) return { ok: false };
      const errorCode = mapErrorCode(error);
      update({ connectionStatus: "disconnected", connectionErrorCode: errorCode });
      return { ok: false, errorCode };
    } finally {
      if (abortsRef.current.pair === controller) abortsRef.current.pair = null;
    }
  }, [clearConnection, update]);

  const disconnect = useCallback(async () => {
    const connection = clearConnection(null);
    if (connection) await disconnectBridge(connection.bridgeUrl, connection.sessionToken).catch(() => {});
  }, [clearConnection]);

  const sendTurn = useCallback(async (promptText?: string) => {
    const connection = connectionRef.current;
    const cur = stateRef.current;
    const draft = promptText ?? cur.draftPrompt;
    const prompt = draft.trim();
    if (!connection || !cur.action || !cur.contextEnvelope || !prompt) return;
    if (cur.turnStatus === "starting" || cur.turnStatus === "streaming" || cur.turnStatus === "canceling") return;

    const adapterInfo = cur.capabilities?.adapters.find((a) => a.id === cur.selectedAdapter);
    if (!cur.selectedAdapter || (adapterInfo && !adapterInfo.available)) {
      update({ turnStatus: "error", turnErrorCode: "no_adapter_available" });
      return;
    }
    const context: AgentContextEnvelopeV1 = {
      ...cur.contextEnvelope,
      ...(cur.contextEnvelope.recommendedMcpTools
        ? { recommendedMcpTools: filterBridgeMcpTools(cur.action, cur.contextEnvelope.recommendedMcpTools) } : {}),
    };

    const reqId = ++requestIdRef.current;
    const turnController = new AbortController();
    abortsRef.current.turn = turnController;
    const userMsgId = nextMessageId("user");
    const assistantMsgId = nextMessageId("assistant");
    sessionRef.current.activeAssistantMsgId = assistantMsgId;
    sessionRef.current.activeTurnId = null;

    update((prev) => ({
      ...prev, draftPrompt: "", turnErrorCode: null, turnStatus: "starting",
      messages: [
        ...prev.messages,
        { id: userMsgId, role: "user", content: prompt },
        { id: assistantMsgId, role: "assistant", content: "", reasoning: "", toolCalls: [], status: "streaming",
          queryBinding: cur.action === "query_assist" ? localQueryBindingRef.current : undefined },
      ],
    }));

    const stillCurrent = () => reqId === requestIdRef.current && connectionRef.current === connection;
    try {
      let sessionId = sessionRef.current.sessionId;
      if (!sessionId) {
        const created = await createBridgeSession(connection.bridgeUrl, connection.sessionToken, {
          adapter: cur.selectedAdapter, ...(cur.selectedWorkspaceId ? { workspaceId: cur.selectedWorkspaceId } : {}),
          action: cur.action, context,
        }, { signal: turnController.signal });
        if (!stillCurrent()) { closeSessionBestEffort(connection, created.sessionId); return; }
        sessionId = created.sessionId;
        sessionRef.current.sessionId = sessionId;
        sessionRef.current.lastSeq = 0;
      }
      await ensureEventStream(connection, sessionId, reqId);
      if (!stillCurrent() || sessionRef.current.activeAssistantMsgId !== assistantMsgId) return;

      const started = await startBridgeTurn(connection.bridgeUrl, connection.sessionToken, sessionId, { prompt, context }, { signal: turnController.signal });
      if (!stillCurrent() || sessionRef.current.activeAssistantMsgId !== assistantMsgId) return;
      sessionRef.current.activeTurnId = started.turnId;
      update((prev) => ({
        ...prev,
        turnStatus: prev.turnStatus === "starting" ? "streaming" : prev.turnStatus,
        messages: prev.messages.map((m) => (m.id === assistantMsgId ? { ...m, turnId: started.turnId } : m)),
      }));
    } catch (error) {
      if (isBridgeAuthError(error)) { handleAuthExpired(connection); return; }
      if (!stillCurrent() || turnController.signal.aborted) return;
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
  }, [closeSessionBestEffort, detachSession, ensureEventStream, finishTurn, handleAuthExpired, update]);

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
    ...state, available: true,
    isOnQueryWorkbench: state.querySqlSupported !== null,
    canInsertSql: state.querySqlSupported === true,
    setOpen, toggleOpen, setSelectedAdapter, setSelectedWorkspaceId, setDraftPrompt,
    insertSqlIntoWorksheet, registerQueryInsertHandler, openWithContext, pair, disconnect,
    sendTurn, cancelTurn, resolveApproval, resetSession,
  }), [
    state, setOpen, toggleOpen, setSelectedAdapter, setSelectedWorkspaceId, setDraftPrompt,
    insertSqlIntoWorksheet, registerQueryInsertHandler, openWithContext, pair, disconnect,
    sendTurn, cancelTurn, resolveApproval, resetSession,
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
      hasPendingApprovals,
      setOpen,
      toggleOpen,
      disconnect,
    }),
    [state.open, state.connectionStatus, state.turnStatus, hasPendingApprovals, setOpen, toggleOpen, disconnect],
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
