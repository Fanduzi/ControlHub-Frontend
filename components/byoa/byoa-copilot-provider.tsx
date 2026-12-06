"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  BridgeClientError,
  DEFAULT_BRIDGE_URL,
  cancelBridgeTurn,
  closeBridgeSession,
  createBridgeSession,
  disconnectBridge,
  filterBridgeMcpTools,
  isBridgeAuthError,
  normalizeBridgeErrorCode,
  normalizeLoopbackBridgeUrl,
  pairBridge,
  resolveBridgeApproval,
  startBridgeTurn,
  streamBridgeEvents,
  type ApprovalRequestedPayload,
  type ApprovalResolvedPayload,
  type BridgeAction,
  type BridgeApprovalDecision,
  type BridgeApprovalOption,
  type BridgeCapabilities,
  type BridgeEvent,
  type MessageDeltaPayload,
  type ReasoningDeltaPayload,
  type ToolCompletedPayload,
  type ToolProgressPayload,
  type ToolStartedPayload,
  type TurnCompletedPayload,
  type TurnFailedPayload,
  type TurnStartedPayload,
} from "@/lib/agent-bridge-client";
import { containsSecretLikePattern, type AgentContextEnvelopeV1 } from "@/lib/agent-context";

export type ByoaConnectionStatus = "disconnected" | "pairing" | "connected";
export type ByoaTurnStatus = "idle" | "starting" | "streaming" | "canceling" | "error";
export const CANCEL_TERMINAL_TIMEOUT_MS = 10_000;
// Matches MaxSessionBodyBytes in the bridge's internal/agentbridge/types.go.
const MAX_BRIDGE_JSON_BODY_BYTES = 64 * 1024;
// Any of these proves the bridge accepted a turn even if the POST's
// acknowledgment is still in flight.
const TURN_LIFECYCLE_EVENT_TYPES: ReadonlySet<BridgeEvent["type"]> = new Set([
  "turn.started", "message.delta", "assistant.delta", "reasoning.delta", "tool.started", "tool.progress",
  "tool.completed", "approval.requested", "turn.completed", "turn.failed",
]);

export interface ByoaToolCallItem {
  toolCallId: string;
  name: string;
  title?: string;
  kind?: string;
  status: "running" | "completed" | "failed";
  progressMessage?: string;
  summary?: string;
}

export interface ByoaTranscriptMessage {
  id: string;
  role: "user" | "assistant";
  turnId?: string;
  content: string;
  reasoning?: string;
  toolCalls?: ByoaToolCallItem[];
  status?: "streaming" | "completed" | "failed" | "canceled";
  errorCode?: string;
  queryBinding?: QueryLocalBinding | null;
}

export interface ByoaPendingApproval {
  approvalId: string;
  sessionId: string;
  kind: "command" | "file_change" | "permission" | string;
  title: string;
  detail?: string;
  command?: string;
  cwd?: string;
  options?: BridgeApprovalOption[];
  submitting?: boolean;
}

export type QueryLocalBinding = Readonly<{
  targetId: number;
  engine?: string | null;
  database?: string | null;
  schema?: string | null;
}>;

export type QuerySqlDraft = QueryLocalBinding & { sql: string };

export type QueryInsertResult =
  | { ok: true; worksheetId?: string; localOnly?: boolean }
  | { ok: false; reason: "limit" | "capacity" | "unavailable" | "reloading" | "target_mismatch" };

type InsertedWorksheet = { persisted: boolean; presence: "live" | "absent" | "closed" };
type InsertedProposal = {
  // Every worksheet ever created from this proposal, so a reload that restores
  // one still re-marks the proposal even if a later insert reused its key.
  worksheets: Map<string, InsertedWorksheet>;
  untracked?: boolean;
};

export type QueryInsertHandler = (draft: QuerySqlDraft) => QueryInsertResult;

export interface OpenWithContextInput {
  action: BridgeAction;
  envelope: AgentContextEnvelopeV1;
  localQueryBinding?: QueryLocalBinding;
  initialPrompt?: string;
}

export interface PairResult {
  ok: boolean;
  errorCode?: string;
}

type BridgeConnection = Readonly<{
  bridgeUrl: string;
  sessionToken: string;
  expiresAt: string;
  teardownController: AbortController;
}>;

type TurnSubmission = {
  controller: AbortController;
  phase: "preTurnSubmit" | "turnSubmitted";
  draft: string;
  accepted: boolean;
};

export interface ByoaCopilotContextValue {
  available: boolean;
  open: boolean;
  setOpen: (next: boolean) => void;
  toggleOpen: () => void;

  editableBridgeUrl: string;
  setEditableBridgeUrl: (next: string) => void;
  pairedBridgeUrl: string;
  connectionStatus: ByoaConnectionStatus;
  connectionErrorCode: string | null;
  isDisconnecting: boolean;
  isSigningOut: boolean;
  disconnectErrorCode: string | null;
  pendingTeardownCount: number;
  isRetryingTeardown: boolean;
  retryPendingTeardowns: () => Promise<void>;
  sessionExpiresAt: string | null;
  capabilities: BridgeCapabilities | null;

  action: BridgeAction | null;
  contextEnvelope: AgentContextEnvelopeV1 | null;
  selectedAdapter: string;
  setSelectedAdapter: (adapterId: string) => void;
  selectedWorkspaceId: string;
  setSelectedWorkspaceId: (workspaceId: string) => void;

  draftPrompt: string;
  setDraftPrompt: (prompt: string) => void;
  turnStatus: ByoaTurnStatus;
  isCanceling: boolean;
  // True while the start-turn POST is in flight, even after the SSE terminal event.
  isSubmittingTurn: boolean;
  streamReconnecting: boolean;
  turnErrorCode: string | null;
  messages: ByoaTranscriptMessage[];
  pendingApprovals: ByoaPendingApproval[];

  isOnQueryWorkbench: boolean;
  canInsertSql: boolean;
  insertSqlIntoWorksheet: QueryInsertHandler;
  insertedProposalKeys: ReadonlyMap<string, string | null>;
  markProposalInserted: (proposalKey: string, worksheetId?: string, options?: { localOnly?: boolean }) => void;
  registerQueryInsertHandler: (handler: QueryInsertHandler, options?: { sqlSupported?: boolean }) => () => void;
  syncInsertedWorksheets: (
    activeWorksheetIds: ReadonlySet<string> | null,
    options?: { authoritative?: boolean; persistedIds?: ReadonlySet<string>; removedIds?: ReadonlySet<string> },
  ) => void;

  openWithContext: (input: OpenWithContextInput) => void;
  beginSignOut: () => void;
  endSignOut: () => void;
  pair: (bridgeUrlInput: string, pairingCode: string) => Promise<PairResult>;
  cancelPairing: () => void;
  disconnect: () => Promise<void>;
  forceLocalDisconnect: () => void;
  sendTurn: (promptText?: string) => Promise<void>;
  cancelTurn: () => Promise<void>;
  resolveApproval: (
    approvalId: string,
    decision: BridgeApprovalDecision,
    optionId?: string,
  ) => Promise<void>;
  resetSession: () => Promise<void>;
}

const NOOP_ASYNC = async () => {};

const DEFAULT_BYOA_CONTEXT: ByoaCopilotContextValue = {
  available: false,
  open: false,
  setOpen: () => {},
  toggleOpen: () => {},
  editableBridgeUrl: DEFAULT_BRIDGE_URL,
  setEditableBridgeUrl: () => {},
  pairedBridgeUrl: DEFAULT_BRIDGE_URL,
  connectionStatus: "disconnected",
  connectionErrorCode: null,
  isDisconnecting: false,
  isSigningOut: false,
  disconnectErrorCode: null,
  pendingTeardownCount: 0,
  isRetryingTeardown: false,
  retryPendingTeardowns: NOOP_ASYNC,
  sessionExpiresAt: null,
  capabilities: null,
  action: null,
  contextEnvelope: null,
  selectedAdapter: "",
  setSelectedAdapter: () => {},
  selectedWorkspaceId: "",
  setSelectedWorkspaceId: () => {},
  draftPrompt: "",
  setDraftPrompt: () => {},
  turnStatus: "idle",
  isCanceling: false,
  isSubmittingTurn: false,
  streamReconnecting: false,
  turnErrorCode: null,
  messages: [],
  pendingApprovals: [],
  isOnQueryWorkbench: false,
  canInsertSql: false,
  insertSqlIntoWorksheet: () => ({ ok: false, reason: "unavailable" }),
  insertedProposalKeys: new Map(),
  markProposalInserted: () => {},
  registerQueryInsertHandler: () => () => {},
  syncInsertedWorksheets: () => {},
  openWithContext: () => {},
  beginSignOut: () => {},
  endSignOut: () => {},
  pair: async () => ({ ok: false, errorCode: "unavailable" }),
  cancelPairing: () => {},
  disconnect: NOOP_ASYNC,
  forceLocalDisconnect: () => {},
  sendTurn: NOOP_ASYNC,
  cancelTurn: NOOP_ASYNC,
  resolveApproval: NOOP_ASYNC,
  resetSession: NOOP_ASYNC,
};

const ByoaCopilotContext = createContext<ByoaCopilotContextValue>(DEFAULT_BYOA_CONTEXT);

// Streaming deltas update live transcript state constantly; consumers that only need control
// actions subscribe here so an SSE delta never re-renders (and re-arms) their autosave timers.
export type ByoaCopilotActions = Readonly<Pick<
  ByoaCopilotContextValue,
  "setOpen" | "toggleOpen" | "openWithContext" | "registerQueryInsertHandler" | "syncInsertedWorksheets"
>>;

const DEFAULT_BYOA_ACTIONS: ByoaCopilotActions = Object.freeze({
  setOpen: DEFAULT_BYOA_CONTEXT.setOpen,
  toggleOpen: DEFAULT_BYOA_CONTEXT.toggleOpen,
  openWithContext: DEFAULT_BYOA_CONTEXT.openWithContext,
  registerQueryInsertHandler: DEFAULT_BYOA_CONTEXT.registerQueryInsertHandler,
  syncInsertedWorksheets: DEFAULT_BYOA_CONTEXT.syncInsertedWorksheets,
});

const ByoaCopilotActionsContext = createContext<ByoaCopilotActions>(DEFAULT_BYOA_ACTIONS);

function resolveSafeBrowserOrigin(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const raw = window.location?.origin;
  if (!raw || raw === "null" || containsSecretLikePattern(raw)) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    if (parsed.origin === "null") return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

function mapErrorCode(error: unknown): string {
  return error instanceof BridgeClientError ? error.code : "unknown_error";
}

let messageCounter = 0;
function nextMessageId(prefix: string): string {
  messageCounter += 1;
  return `${prefix}-${Date.now()}-${messageCounter}`;
}

function contextSubjectSignature(envelope: AgentContextEnvelopeV1 | null): string {
  if (!envelope) return "";
  const subject = Object.fromEntries(Object.keys(envelope.subject).sort().map((key) => [key, envelope.subject[key]]));
  return JSON.stringify([envelope.kind, envelope.path, subject]);
}

export function ByoaCopilotProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Editable pairing form draft. Once paired, requests only use connectionRef.
  const [editableBridgeUrl, setEditableBridgeUrl] = useState<string>(DEFAULT_BRIDGE_URL);
  const [pairedBridgeUrl, setPairedBridgeUrl] = useState<string>(DEFAULT_BRIDGE_URL);
  const [connectionStatus, setConnectionStatus] =
    useState<ByoaConnectionStatus>("disconnected");
  const [connectionErrorCode, setConnectionErrorCode] = useState<string | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [disconnectErrorCode, setDisconnectErrorCode] = useState<string | null>(null);
  const [pendingTeardownCount, setPendingTeardownCount] = useState(0);
  const [isRetryingTeardown, setIsRetryingTeardown] = useState(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<BridgeCapabilities | null>(null);

  const [action, setAction] = useState<BridgeAction | null>(null);
  const [contextEnvelope, setContextEnvelope] = useState<AgentContextEnvelopeV1 | null>(null);
  const [selectedAdapter, setAdapter] = useState("");
  const [selectedWorkspaceId, setWorkspace] = useState("");

  const [draftPrompt, setPrompt] = useState("");
  const [turnStatus, setTurnStatusState] = useState<ByoaTurnStatus>("idle");
  const [isCanceling, setIsCanceling] = useState(false);
  const [isSubmittingTurn, setIsSubmittingTurn] = useState(false);
  const [streamReconnecting, setStreamReconnecting] = useState(false);
  const [turnErrorCode, setTurnErrorCodeState] = useState<string | null>(null);
  const [messages, setMessages] = useState<ByoaTranscriptMessage[]>([]);
  const [insertedProposals, setInsertedProposals] = useState<ReadonlyMap<string, InsertedProposal>>(() => new Map());
  const [workspaceDegraded, setWorkspaceDegraded] = useState(false);
  const insertedProposalKeys = useMemo<ReadonlyMap<string, string | null>>(() => {
    const keys = new Map<string, string | null>();
    for (const [proposalKey, { worksheets, untracked }] of insertedProposals) {
      let activeWorksheetId: string | null = null;
      for (const [worksheetId, { presence, persisted }] of worksheets) {
        if (presence === "live" || (workspaceDegraded && presence === "absent" && persisted)) {
          activeWorksheetId = worksheetId;
          break;
        }
      }
      if (untracked || activeWorksheetId !== null) keys.set(proposalKey, activeWorksheetId);
    }
    return keys;
  }, [insertedProposals, workspaceDegraded]);
  const [pendingApprovals, setPendingApprovalsState] = useState<ByoaPendingApproval[]>([]);
  const [querySqlSupported, setQuerySqlSupported] = useState<boolean | null>(null);
  const isOnQueryWorkbench = querySqlSupported !== null;
  const canInsertSql = querySqlSupported === true;

  // Ephemeral session token lives strictly in React memory — NEVER written to web storage.
  const connectionRef = useRef<BridgeConnection | null>(null);
  // A pair request cannot be aborted: the bridge may already have spent the one-time code,
  // so a late response still has to deliver its session token for revocation.
  const pairingAttemptRef = useRef<symbol | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const activeAssistantMsgIdRef = useRef<string | null>(null);
  const activeTurnIdRef = useRef<string | null>(null);
  // The bridge accepts a turn before its body names it, and cancel is session-scoped.
  const turnAcceptedRef = useRef(false);
  const lastSeqRef = useRef(0);
  const sseAbortRef = useRef<AbortController | null>(null);
  const queryInsertHandlerRef = useRef<{ handler: QueryInsertHandler; sqlSupported: boolean } | null>(null);
  const turnStatusRef = useRef<ByoaTurnStatus>("idle");
  const actionRef = useRef<BridgeAction | null>(null);
  const contextEnvelopeRef = useRef<AgentContextEnvelopeV1 | null>(null);
  const localQueryBindingRef = useRef<QueryLocalBinding | null>(null);
  const selectedAdapterRef = useRef<string>("");
  const selectedWorkspaceIdRef = useRef<string>("");
  const draftPromptRef = useRef<string>("");
  const capabilitiesRef = useRef<BridgeCapabilities | null>(null);
  const connectionGenRef = useRef(0);
  const pendingTeardownSessionIds = useRef<string[]>([]);
  const retryingTeardownRef = useRef(false);
  const sessionGenRef = useRef(0);
  const turnGenRef = useRef(0);
  const sendingTurnRef = useRef<TurnSubmission | null>(null);
  const cancelPendingRef = useRef(false);
  const pendingApprovalsRef = useRef<ByoaPendingApproval[]>([]);
  const resolvingApprovalIdsRef = useRef(new Set<string>());
  const turnErrorApprovalIdRef = useRef<string | null>(null);
  const cancelingSessionRef = useRef<ReturnType<typeof cancelBridgeTurn> | null>(null);
  const cancelTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disconnectingRef = useRef(false);
  const signingOutRef = useRef(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const setTurnStatus = useCallback((next: ByoaTurnStatus) => {
    turnStatusRef.current = next;
    setTurnStatusState(next);
    if (next === "idle" || next === "error") setStreamReconnecting(false);
  }, []);

  const setTurnErrorCode = useCallback((code: string | null, approvalId: string | null = null) => {
    turnErrorApprovalIdRef.current = approvalId;
    setTurnErrorCodeState(code);
  }, []);

  const setPendingApprovals = useCallback((
    update: ByoaPendingApproval[] | ((previous: ByoaPendingApproval[]) => ByoaPendingApproval[]),
  ) => {
    const next = typeof update === "function" ? update(pendingApprovalsRef.current) : update;
    pendingApprovalsRef.current = next;
    setPendingApprovalsState(next);
  }, []);

  const setDraftPrompt = useCallback((prompt: string) => {
    draftPromptRef.current = prompt;
    setPrompt(prompt);
  }, []);

  const clearCancelTimeout = useCallback(() => {
    if (cancelTimeoutRef.current !== null) clearTimeout(cancelTimeoutRef.current);
    cancelTimeoutRef.current = null;
  }, []);

  const detachSession = useCallback(() => {
    sessionGenRef.current += 1;
    turnGenRef.current += 1;
    const sessionId = activeSessionIdRef.current;
    if (sendingTurnRef.current?.phase === "turnSubmitted") sendingTurnRef.current.controller.abort();
    // A detached create remains in flight so its response can identify the session to reclaim.
    sendingTurnRef.current = null;
    setIsSubmittingTurn(false);
    sseAbortRef.current?.abort();
    sseAbortRef.current = null;
    activeSessionIdRef.current = null;
    activeAssistantMsgIdRef.current = null;
    activeTurnIdRef.current = null;
    turnAcceptedRef.current = false;
    lastSeqRef.current = 0;
    resolvingApprovalIdsRef.current = new Set();
    turnErrorApprovalIdRef.current = null;
    cancelPendingRef.current = false;
    cancelingSessionRef.current = null;
    setIsCanceling(false);
    clearCancelTimeout();
    return sessionId;
  }, [clearCancelTimeout]);

  const markProposalInserted = useCallback<ByoaCopilotContextValue["markProposalInserted"]>((
    proposalKey, worksheetId, { localOnly = false } = {},
  ) => {
    setInsertedProposals((previous) => {
      const current = previous.get(proposalKey);
      const worksheets = new Map(current?.worksheets);
      const untracked = current?.untracked === true || !worksheetId;
      if (worksheetId) {
        const worksheet = worksheets.get(worksheetId);
        const persisted = !localOnly || worksheet?.persisted === true;
        if (worksheet?.presence === "live" && worksheet.persisted === persisted) return previous;
        worksheets.set(worksheetId, { persisted, presence: "live" });
      } else if (current?.untracked) {
        return previous;
      }
      return new Map(previous).set(proposalKey, { worksheets, untracked });
    });
  }, []);

  const syncInsertedWorksheets = useCallback<ByoaCopilotContextValue["syncInsertedWorksheets"]>((
    activeWorksheetIds,
    { authoritative = false, persistedIds, removedIds } = {},
  ) => {
    if (activeWorksheetIds) setWorkspaceDegraded(!authoritative);
    setInsertedProposals((previous) => {
      let next: Map<string, InsertedProposal> | undefined;
      for (const [proposalKey, proposal] of previous) {
        let worksheets: Map<string, InsertedWorksheet> | undefined;
        for (const [worksheetId, worksheet] of proposal.worksheets) {
          const removed = removedIds?.has(worksheetId) === true;
          const persisted = worksheet.persisted || (!removed && persistedIds?.has(worksheetId) === true);
          let presence = worksheet.presence;
          if (removed) presence = "closed";
          if (activeWorksheetIds?.has(worksheetId)) {
            presence = "live";
          } else if (activeWorksheetIds && presence === "live") {
            presence = "absent";
          }
          if (presence !== worksheet.presence || persisted !== worksheet.persisted) {
            (worksheets ??= new Map(proposal.worksheets)).set(worksheetId, { persisted, presence });
          }
        }
        if (worksheets) (next ??= new Map(previous)).set(proposalKey, { ...proposal, worksheets });
      }
      return next ?? previous;
    });
  }, []);

  const clearConnection = useCallback((errorCode: string | null) => {
    connectionGenRef.current += 1;
    connectionRef.current?.teardownController.abort();
    pendingTeardownSessionIds.current = [];
    retryingTeardownRef.current = false;
    setPendingTeardownCount(0);
    setIsRetryingTeardown(false);
    detachSession();
    const connection = connectionRef.current;
    connectionRef.current = null;
    capabilitiesRef.current = null;
    setSessionExpiresAt(null);
    setCapabilities(null);
    setPendingApprovals([]);
    setMessages([]);
    setInsertedProposals(new Map());
    setTurnStatus("idle");
    setTurnErrorCode(null);
    setConnectionStatus("disconnected");
    setConnectionErrorCode(errorCode);
    setDisconnectErrorCode(null);
    return connection;
  }, [detachSession, setPendingApprovals, setTurnErrorCode, setTurnStatus]);

  const handleAuthExpired = useCallback((connectionGen: number) => {
    if (connectionGen !== connectionGenRef.current) return;
    const submission = sendingTurnRef.current;
    const pendingDraft = submission && !submission.accepted ? submission.draft : null;
    clearConnection("session_expired");
    if (pendingDraft && !draftPromptRef.current.trim()) setDraftPrompt(pendingDraft);
  }, [clearConnection, setDraftPrompt]);

  const closeDetachedSession = useCallback(async (connection: BridgeConnection, connectionGen: number, sessionId: string) => {
    try {
      // Late creations still need a best-effort close after their connection is gone.
      const signal = connectionGen === connectionGenRef.current ? connection.teardownController.signal : undefined;
      await closeBridgeSession(connection.bridgeUrl, connection.sessionToken, sessionId, { signal });
    } catch (error) {
      if (connectionGen !== connectionGenRef.current) return;
      if (isBridgeAuthError(error)) {
        handleAuthExpired(connectionGen);
        return;
      }
      if (!(error instanceof BridgeClientError && error.status === 404)) {
        if (!pendingTeardownSessionIds.current.includes(sessionId)) {
          pendingTeardownSessionIds.current = [...pendingTeardownSessionIds.current, sessionId].slice(-32);
          setPendingTeardownCount(pendingTeardownSessionIds.current.length);
        }
        return;
      }
    }
    if (connectionGen !== connectionGenRef.current) return;
    if (pendingTeardownSessionIds.current.includes(sessionId)) {
      pendingTeardownSessionIds.current = pendingTeardownSessionIds.current.filter((id) => id !== sessionId);
      setPendingTeardownCount(pendingTeardownSessionIds.current.length);
    }
  }, [handleAuthExpired]);

  const resetSession = useCallback(async () => {
    const connection = connectionRef.current;
    const connectionGen = connectionGenRef.current;
    const sessionId = detachSession();
    setMessages([]);
    setInsertedProposals(new Map());
    setPendingApprovals([]);
    setTurnStatus("idle");
    setTurnErrorCode(null);
    if (connection && sessionId) await closeDetachedSession(connection, connectionGen, sessionId);
  }, [closeDetachedSession, detachSession, setPendingApprovals, setTurnErrorCode, setTurnStatus]);

  const retryPendingTeardowns = useCallback(async () => {
    const connection = connectionRef.current;
    const connectionGen = connectionGenRef.current;
    const pending = pendingTeardownSessionIds.current;
    if (!connection || retryingTeardownRef.current || pending.length === 0) return;
    retryingTeardownRef.current = true;
    setIsRetryingTeardown(true);
    try {
      for (const sessionId of pending) {
        if (connectionGen !== connectionGenRef.current) break;
        await closeDetachedSession(connection, connectionGen, sessionId);
      }
    } finally {
      if (connectionGen === connectionGenRef.current) {
        retryingTeardownRef.current = false;
        setIsRetryingTeardown(false);
      }
    }
  }, [closeDetachedSession]);

  const finishTurn = useCallback((
    status: "completed" | "canceled" | "failed",
    errorCode?: string,
  ) => {
    const messageId = activeAssistantMsgIdRef.current;
    activeAssistantMsgIdRef.current = null;
    activeTurnIdRef.current = null;
    turnAcceptedRef.current = false;
    cancelPendingRef.current = false;
    clearCancelTimeout();
    setIsCanceling(cancelingSessionRef.current !== null);
    if (messageId) {
      const toolStatus = status === "completed" ? "completed" : "failed";
      setMessages((previous) => previous.map((message) =>
        message.id === messageId ? {
          ...message,
          status,
          errorCode,
          toolCalls: message.toolCalls?.map((tool) =>
            tool.status === "running" ? { ...tool, status: toolStatus } : tool,
          ),
        } : message,
      ));
    }
    setTurnStatus(status === "failed" ? "error" : "idle");
    setTurnErrorCode(errorCode ?? null);
    setPendingApprovals([]);
  }, [clearCancelTimeout, setPendingApprovals, setTurnErrorCode, setTurnStatus]);

  useEffect(() => () => {
    connectionGenRef.current += 1;
    detachSession();
    const connection = connectionRef.current;
    connectionRef.current = null;
    if (connection) {
      connection.teardownController.abort();
      void disconnectBridge(connection.bridgeUrl, connection.sessionToken).catch(() => {});
    }
  }, [detachSession]);

  const interruptSession = useCallback((connection: BridgeConnection, connectionGen: number, errorCode: string) => {
    finishTurn("failed", errorCode);
    const sessionId = detachSession();
    if (sessionId) void closeDetachedSession(connection, connectionGen, sessionId);
  }, [closeDetachedSession, detachSession, finishTurn]);

  const requestTurnCancellation = useCallback(async function requestTurnCancellation() {
    const connection = connectionRef.current;
    const sessionId = activeSessionIdRef.current;
    if (!cancelPendingRef.current || cancelingSessionRef.current || !connection || !sessionId) return;
    const accepted = turnAcceptedRef.current || activeTurnIdRef.current !== null;
    if (!accepted && (sendingTurnRef.current?.phase !== "turnSubmitted" || cancelTimeoutRef.current !== null)) return;
    // A cancel sent before acceptance may reach the bridge before the turn itself.
    if (accepted) cancelPendingRef.current = false;
    const connectionGen = connectionGenRef.current;
    const sessionGen = sessionGenRef.current;
    const turnGen = turnGenRef.current;
    const stillCanceling = () =>
      connectionGen === connectionGenRef.current &&
      sessionGen === sessionGenRef.current &&
      turnGen === turnGenRef.current &&
      turnStatusRef.current === "canceling";
    // Cancellation is per session, so a terminal event alone cannot unlock Send.
    const request = cancelBridgeTurn(connection.bridgeUrl, connection.sessionToken, sessionId);
    cancelingSessionRef.current = request;
    // Bound the whole Stop operation, including any follow-up cancel.
    cancelTimeoutRef.current ??= setTimeout(() => {
      if (!stillCanceling()) return;
      finishTurn("canceled", "turn_canceled");
      detachSession();
      void closeDetachedSession(connection, connectionGen, sessionId);
    }, CANCEL_TERMINAL_TIMEOUT_MS);
    try {
      await request;
    } catch (error) {
      // A Reset can clear the canceling request while its 401 still proves the token expired.
      if (isBridgeAuthError(error)) {
        handleAuthExpired(connectionGen);
        return;
      }
      if (cancelingSessionRef.current !== request) return;
      if (!accepted && error instanceof BridgeClientError && [202, 204, 409].includes(error.status)) return;
      // Acceptance may have arrived while this cancel was in flight: the finally
      // block then owns the retry, and only a failed retry retires the session.
      const retryQueued = !accepted && cancelPendingRef.current &&
        (turnAcceptedRef.current || activeTurnIdRef.current !== null);
      if (retryQueued) return;
      // Retire the session before Send can start a turn that the late cancel could interrupt.
      interruptSession(connection, connectionGen, mapErrorCode(error));
    } finally {
      if (cancelingSessionRef.current === request) {
        cancelingSessionRef.current = null;
        setIsCanceling(turnStatusRef.current === "canceling");
        // Acceptance may have arrived while the first cancel was in flight.
        if (cancelPendingRef.current && (turnAcceptedRef.current || activeTurnIdRef.current)) {
          void requestTurnCancellation();
        }
      }
    }
  }, [closeDetachedSession, detachSession, finishTurn, handleAuthExpired, interruptSession]);

  const cancelTurn = useCallback(async () => {
    const connection = connectionRef.current;
    const connectionGen = connectionGenRef.current;
    const status = turnStatusRef.current;
    if (!connection || (status !== "starting" && status !== "streaming")) return;

    const startup = sendingTurnRef.current;
    if (startup?.phase === "preTurnSubmit") {
      finishTurn("canceled");
      const sessionId = detachSession();
      if (sessionId) await closeDetachedSession(connection, connectionGen, sessionId);
      return;
    }

    cancelPendingRef.current = true;
    setIsCanceling(true);
    setTurnStatus("canceling");
    await requestTurnCancellation();
  }, [closeDetachedSession, detachSession, finishTurn, requestTurnCancellation, setTurnStatus]);

  const handleBridgeEvent = useCallback((event: BridgeEvent, sessionGen: number) => {
    if (sessionGen !== sessionGenRef.current) return;
    if (activeSessionIdRef.current === null || event.sessionId !== activeSessionIdRef.current) return;
    if (!Number.isSafeInteger(event.seq) || event.seq <= lastSeqRef.current) return;
    lastSeqRef.current = event.seq;

    if (event.type === "session.closed") {
      const submission = sendingTurnRef.current;
      const unsentDraft = submission && !submission.accepted ? submission.draft : null;
      if (activeAssistantMsgIdRef.current) finishTurn("failed", "stream_disconnected");
      detachSession();
      if (unsentDraft && !draftPromptRef.current.trim()) {
        setDraftPrompt(unsentDraft);
      }
      return;
    }
    const targetId = activeAssistantMsgIdRef.current;
    if (!targetId || (activeTurnIdRef.current && event.turnId && event.turnId !== activeTurnIdRef.current)) return;
    // The bridge may stream the turn before the POST's 202 headers arrive; a
    // reconnect 401 then must not restore a prompt the agent already received.
    if (sendingTurnRef.current && TURN_LIFECYCLE_EVENT_TYPES.has(event.type)) {
      sendingTurnRef.current.accepted = true;
      turnAcceptedRef.current = true;
    }

    const updateActiveAssistant = (
      updater: (message: ByoaTranscriptMessage) => ByoaTranscriptMessage,
    ) => setMessages((previous) => previous.map((message) =>
      message.id === targetId ? updater(message) : message,
    ));
    // SSE can name the turn even when the POST's 202 body was unreadable.
    const observeActiveTurn = (turnId = event.turnId) => {
      if (typeof turnId === "string" && turnId && !activeTurnIdRef.current) {
        activeTurnIdRef.current = turnId;
        updateActiveAssistant((message) => message.turnId ? message : { ...message, turnId });
      }
      if (turnStatusRef.current === "starting") setTurnStatus("streaming");
      void requestTurnCancellation();
    };

    switch (event.type) {
      case "session.ready":
        break;
      case "turn.started": {
        const payload = event.payload as TurnStartedPayload;
        observeActiveTurn(event.turnId ?? payload.turnId);
        break;
      }
      case "assistant.delta":
      case "message.delta": {
        const payload = event.payload as MessageDeltaPayload;
        observeActiveTurn();
        if (typeof payload.delta === "string" && payload.delta.length > 0) {
          updateActiveAssistant((msg) => ({
            ...msg,
            content: msg.content + payload.delta,
          }));
        }
        break;
      }
      case "reasoning.delta": {
        const payload = event.payload as ReasoningDeltaPayload;
        observeActiveTurn();
        if (typeof payload.delta === "string" && payload.delta.length > 0) {
          updateActiveAssistant((msg) => ({
            ...msg,
            reasoning: (msg.reasoning ?? "") + payload.delta,
          }));
        }
        break;
      }
      case "tool.started": {
        const payload = event.payload as ToolStartedPayload;
        observeActiveTurn();
        const toolCallId =
          typeof payload.toolCallId === "string" && payload.toolCallId
            ? payload.toolCallId
            : nextMessageId("tool");
        const name = typeof payload.name === "string" && payload.name ? payload.name : "tool";
        updateActiveAssistant((msg) => {
          const existing = msg.toolCalls ?? [];
          const idx = existing.findIndex((item) => item.toolCallId === toolCallId);
          const nextItem: ByoaToolCallItem = {
            toolCallId,
            name,
            title: typeof payload.title === "string" ? payload.title : undefined,
            kind: typeof payload.kind === "string" ? payload.kind : undefined,
            status: "running",
          };
          const updated =
            idx === -1
              ? [...existing, nextItem]
              : existing.map((item, i) => (i === idx ? { ...item, ...nextItem } : item));
          return { ...msg, toolCalls: updated };
        });
        break;
      }
      case "tool.progress": {
        observeActiveTurn();
        const payload = event.payload as ToolProgressPayload;
        if (typeof payload.toolCallId !== "string" || !payload.toolCallId) break;
        const progressMessage =
          typeof payload.message === "string" ? payload.message : undefined;
        updateActiveAssistant((msg) => ({
          ...msg,
          toolCalls: (msg.toolCalls ?? []).map((item) =>
            item.toolCallId === payload.toolCallId
              ? { ...item, progressMessage }
              : item,
          ),
        }));
        break;
      }
      case "tool.completed": {
        observeActiveTurn();
        const payload = event.payload as ToolCompletedPayload;
        if (typeof payload.toolCallId !== "string" || !payload.toolCallId) break;
        const status: ByoaToolCallItem["status"] =
          payload.status === "failed" ? "failed" : "completed";
        const summary = typeof payload.summary === "string" ? payload.summary : undefined;
        updateActiveAssistant((msg) => {
          const existing = msg.toolCalls ?? [];
          const exists = existing.some((item) => item.toolCallId === payload.toolCallId);
          const nextCalls = exists
            ? existing.map((item) =>
                item.toolCallId === payload.toolCallId
                  ? {
                      ...item,
                      name:
                        typeof payload.name === "string" && payload.name
                          ? payload.name
                          : item.name,
                      status,
                      summary,
                    }
                  : item,
              )
            : [
                ...existing,
                {
                  toolCallId: payload.toolCallId!,
                  name: typeof payload.name === "string" && payload.name ? payload.name : "tool",
                  status,
                  summary,
                },
              ];
          return { ...msg, toolCalls: nextCalls };
        });
        break;
      }
      case "approval.requested": {
        observeActiveTurn();
        const payload = event.payload as ApprovalRequestedPayload;
        if (typeof payload.approvalId !== "string" || !payload.approvalId) break;
        const approval: ByoaPendingApproval = {
          approvalId: payload.approvalId,
          sessionId: event.sessionId,
          kind: typeof payload.kind === "string" ? payload.kind : "permission",
          title: typeof payload.title === "string" ? payload.title.trim() : "",
          detail: typeof payload.detail === "string" ? payload.detail : undefined,
          command: typeof payload.command === "string" ? payload.command : undefined,
          cwd: typeof payload.cwd === "string" ? payload.cwd : undefined,
          options: "options" in payload
            ? (Array.isArray(payload.options) ? payload.options : [])
                .filter((option) =>
                  typeof option?.optionId === "string" && option.optionId && typeof option.name === "string",
                )
                .map(({ optionId, name, kind }) => ({
                  optionId,
                  name,
                  kind: typeof kind === "string" ? kind : undefined,
                }))
            : undefined,
        };
        setPendingApprovals((previous) => {
          if (previous.some((item) => item.approvalId === approval.approvalId)) {
            return previous;
          }
          return [...previous, approval];
        });
        break;
      }
      case "approval.resolved": {
        const payload = event.payload as ApprovalResolvedPayload;
        if (typeof payload.approvalId !== "string" || !payload.approvalId) break;
        if (turnErrorApprovalIdRef.current === payload.approvalId) setTurnErrorCode(null);
        setPendingApprovals((previous) =>
          previous.filter((item) => item.approvalId !== payload.approvalId),
        );
        break;
      }
      case "turn.completed": {
        const { stopReason } = event.payload as TurnCompletedPayload;
        finishTurn(
          stopReason === "cancelled" || stopReason === "interrupted"
            ? "canceled" : "completed",
        );
        break;
      }
      case "turn.failed": {
        const { code } = event.payload as TurnFailedPayload;
        const errorCode = normalizeBridgeErrorCode(code);
        if (errorCode === "turn_canceled") finishTurn("canceled");
        else finishTurn("failed", errorCode);
        break;
      }
    }
  }, [detachSession, finishTurn, requestTurnCancellation, setDraftPrompt, setPendingApprovals, setTurnErrorCode, setTurnStatus]);

  const ensureEventStream = useCallback((
    connection: BridgeConnection,
    sessionId: string,
    connectionGen: number,
    sessionGen: number,
    turnGen: number,
  ): Promise<void> => {
    sseAbortRef.current?.abort();
    const controller = new AbortController();
    sseAbortRef.current = controller;
    const { signal } = controller;
    const isCurrent = () =>
      !signal.aborted &&
      connectionGen === connectionGenRef.current &&
      sessionGen === sessionGenRef.current &&
      turnGen === turnGenRef.current &&
      activeSessionIdRef.current === sessionId;

    return new Promise<void>((resolve, reject) => {
      const abortOpen = () => reject(signal.reason);
      signal.addEventListener("abort", abortOpen, { once: true });
      let opened = false;
      const retryDelays = [250, 750, 1500];

      async function readStream() {
        for (let attempt = 0; isCurrent(); attempt += 1) {
          try {
            await streamBridgeEvents(connection.bridgeUrl, connection.sessionToken, sessionId, {
              afterSeq: lastSeqRef.current,
              signal,
              onOpen: () => {
                if (!isCurrent()) return;
                opened = true;
                setStreamReconnecting(false);
                resolve();
              },
              onEvent: (event) => {
                if (isCurrent()) handleBridgeEvent(event, sessionGen);
              },
            });
            if (!opened) throw new BridgeClientError("stream_disconnected", 0);
          } catch (error) {
            // A late 401 still proves the token expired, even after Reset superseded this stream.
            if (isBridgeAuthError(error)) throw error;
            if (!isCurrent()) return;
            if (!opened) throw error;
            if (error instanceof BridgeClientError &&
              (error.status === 410 || error.code === "replay_gap")) throw error;
          }
          if (!isCurrent() || activeAssistantMsgIdRef.current === null) return;
          const delay = retryDelays[attempt];
          if (delay === undefined) throw new BridgeClientError("stream_disconnected", 0);
          setStreamReconnecting(true);
          await new Promise((resume) => setTimeout(resume, delay));
        }
      }

      void readStream().catch((error: unknown) => {
        if (isBridgeAuthError(error)) {
          handleAuthExpired(connectionGen);
          if (!opened) reject(error);
          return;
        }
        if (!opened) reject(error);
        else if (isCurrent()) interruptSession(connection, connectionGen, mapErrorCode(error));
      }).finally(() => {
        signal.removeEventListener("abort", abortOpen);
        if (sseAbortRef.current === controller) sseAbortRef.current = null;
      });
    });
  }, [handleAuthExpired, handleBridgeEvent, interruptSession]);

  const toggleOpen = useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  const openWithContext = useCallback(
    (input: OpenWithContextInput) => {
      const browserOrigin = resolveSafeBrowserOrigin();
      const resolvedEnvelope: AgentContextEnvelopeV1 =
        input.envelope.origin || !browserOrigin
          ? input.envelope
          : { ...input.envelope, origin: browserOrigin };

      const prevAction = actionRef.current;
      const previous = localQueryBindingRef.current;
      const binding = input.localQueryBinding;
      const next = input.action === "query_assist" && binding &&
        binding.targetId === resolvedEnvelope.subject.targetId ? { ...binding } : null;
      const bindingChanged = input.action === "query_assist" && (
        (previous === null) !== (next === null) ||
        previous?.targetId !== next?.targetId || previous?.engine !== next?.engine ||
        previous?.database !== next?.database || previous?.schema !== next?.schema
      );
      if (prevAction && (prevAction !== input.action || bindingChanged ||
        contextSubjectSignature(contextEnvelopeRef.current) !== contextSubjectSignature(resolvedEnvelope))) {
        void resetSession();
      }
      actionRef.current = input.action;
      contextEnvelopeRef.current = resolvedEnvelope;
      localQueryBindingRef.current = next;
      setAction(input.action);
      setContextEnvelope(resolvedEnvelope);
      if (typeof input.initialPrompt === "string") setDraftPrompt(input.initialPrompt);
      setOpen(true);
    },
    [resetSession, setDraftPrompt],
  );

  const registerQueryInsertHandler = useCallback<ByoaCopilotContextValue["registerQueryInsertHandler"]>((handler, options) => {
    const registration = { handler, sqlSupported: options?.sqlSupported !== false };
    queryInsertHandlerRef.current = registration;
    setQuerySqlSupported(registration.sqlSupported);
    return () => {
      if (queryInsertHandlerRef.current === registration) {
        queryInsertHandlerRef.current = null;
        setQuerySqlSupported(null);
      }
    };
  }, []);

  const insertSqlIntoWorksheet = useCallback<QueryInsertHandler>((draft) => {
    const registration = queryInsertHandlerRef.current;
    return registration?.sqlSupported ? registration.handler(draft) : { ok: false, reason: "unavailable" };
  }, []);

  const selectAdapter = useCallback((adapterId: string) => {
    if (adapterId === selectedAdapterRef.current) return;
    selectedAdapterRef.current = adapterId;
    setAdapter(adapterId);
    void resetSession();
  }, [resetSession]);

  const selectWorkspace = useCallback((workspaceId: string) => {
    if (workspaceId === selectedWorkspaceIdRef.current) return;
    selectedWorkspaceIdRef.current = workspaceId;
    setWorkspace(workspaceId);
    void resetSession();
  }, [resetSession]);

  const isRevokingOrSigningOut = useCallback(() => signingOutRef.current || disconnectingRef.current, []);

  const abortPendingTurnStartup = useCallback(() => {
    const startup = sendingTurnRef.current;
    if (startup?.phase !== "preTurnSubmit") return;
    // Keep a pending create alive so its response can identify the session to reclaim.
    turnGenRef.current += 1;
    startup.controller.abort();
    sendingTurnRef.current = null;
    sseAbortRef.current?.abort();
    finishTurn("canceled");
    if (!draftPromptRef.current.trim()) setDraftPrompt(startup.draft);
  }, [finishTurn, setDraftPrompt]);

  const beginSignOut = useCallback(() => {
    signingOutRef.current = true;
    setIsSigningOut(true);
    abortPendingTurnStartup();
  }, [abortPendingTurnStartup]);

  const endSignOut = useCallback(() => {
    signingOutRef.current = false;
    setIsSigningOut(false);
  }, []);

  const pair = useCallback(
    async (bridgeUrlInput: string, pairingCode: string): Promise<PairResult> => {
      if (signingOutRef.current) return { ok: false };
      const normalized = normalizeLoopbackBridgeUrl(bridgeUrlInput);
      if (!normalized) {
        setConnectionErrorCode("invalid_loopback_url");
        return { ok: false, errorCode: "invalid_loopback_url" };
      }

      const previous = clearConnection(null);
      if (previous) {
        void disconnectBridge(previous.bridgeUrl, previous.sessionToken).catch(() => {});
      }
      const attempt = Symbol("pair");
      pairingAttemptRef.current = attempt;
      const connectionGen = connectionGenRef.current;

      setEditableBridgeUrl(normalized);
      setConnectionStatus("pairing");

      try {
        const result = await pairBridge(normalized, pairingCode);
        if (connectionGen !== connectionGenRef.current) {
          void disconnectBridge(normalized, result.sessionToken).catch(() => {});
          return { ok: false };
        }
        const connection: BridgeConnection = {
          bridgeUrl: normalized,
          sessionToken: result.sessionToken,
          expiresAt: result.expiresAt,
          teardownController: new AbortController(),
        };
        connectionRef.current = connection;
        setPairedBridgeUrl(connection.bridgeUrl);
        setSessionExpiresAt(connection.expiresAt);
        setCapabilities(result.capabilities);
        capabilitiesRef.current = result.capabilities;

        const firstAvailableAdapter =
          result.capabilities.adapters.find((adapter) => adapter.available)?.id ??
          result.capabilities.adapters[0]?.id ??
          "";
        const firstWorkspaceId = result.capabilities.workspaces[0]?.id ?? "";

        setAdapter(firstAvailableAdapter);
        selectedAdapterRef.current = firstAvailableAdapter;
        setWorkspace(firstWorkspaceId);
        selectedWorkspaceIdRef.current = firstWorkspaceId;
        setConnectionStatus("connected");
        setConnectionErrorCode(null);
        setDisconnectErrorCode(null);
        return { ok: true };
      } catch (error) {
        if (connectionGen !== connectionGenRef.current) {
          return { ok: false };
        }
        const errorCode = mapErrorCode(error);
        setConnectionStatus("disconnected");
        setConnectionErrorCode(errorCode);
        return { ok: false, errorCode };
      } finally {
        if (pairingAttemptRef.current === attempt) {
          pairingAttemptRef.current = null;
        }
      }
    },
    [clearConnection],
  );

  const cancelPairing = useCallback(() => {
    if (!pairingAttemptRef.current) return;
    connectionGenRef.current += 1;
    setConnectionStatus("disconnected");
    setConnectionErrorCode(null);
  }, []);

  const disconnect = useCallback(async () => {
    const connection = connectionRef.current;
    const connectionGen = connectionGenRef.current;
    if (!connection) {
      clearConnection(null);
      return;
    }
    if (disconnectingRef.current) return;
    disconnectingRef.current = true;
    abortPendingTurnStartup();
    setIsDisconnecting(true);
    setDisconnectErrorCode(null);
    try {
      await disconnectBridge(connection.bridgeUrl, connection.sessionToken);
      if (connectionGen === connectionGenRef.current) clearConnection(null);
    } catch (error) {
      if (connectionGen !== connectionGenRef.current) return;
      if (error instanceof BridgeClientError && error.status === 401) clearConnection(null);
      else setDisconnectErrorCode(mapErrorCode(error));
    } finally {
      disconnectingRef.current = false;
      setIsDisconnecting(false);
    }
  }, [abortPendingTurnStartup, clearConnection]);

  const forceLocalDisconnect = useCallback(() => {
    clearConnection(null);
  }, [clearConnection]);

  const sendTurn = useCallback(
    async (promptText?: string) => {
      if (isRevokingOrSigningOut()) return;
      const connection = connectionRef.current;
      const currentAction = actionRef.current;
      const currentContext = contextEnvelopeRef.current;
      const currentAdapter = selectedAdapterRef.current;
      const currentWorkspaceId = selectedWorkspaceIdRef.current;
      const draft = promptText ?? draftPromptRef.current;
      const prompt = draft.trim();

      if (!connection || !currentAction || !currentContext || !prompt) {
        return;
      }
      const status = turnStatusRef.current;
      if (
        cancelingSessionRef.current !== null || sendingTurnRef.current ||
        status === "starting" || status === "streaming" || status === "canceling"
      ) return;

      const adapterInfo = capabilitiesRef.current?.adapters.find(
        (item) => item.id === currentAdapter,
      );
      if (!currentAdapter || (adapterInfo && !adapterInfo.available)) {
        setTurnStatus("error");
        setTurnErrorCode("no_adapter_available");
        return;
      }

      const context = { ...currentContext };
      if (context.recommendedMcpTools) {
        context.recommendedMcpTools = filterBridgeMcpTools(currentAction, context.recommendedMcpTools);
      }
      const request = { prompt, context };
      if (new TextEncoder().encode(JSON.stringify(request)).length > MAX_BRIDGE_JSON_BODY_BYTES) {
        setTurnErrorCode("payload_too_large");
        setTurnStatus("error");
        return;
      }

      const startup: TurnSubmission = {
        controller: new AbortController(),
        phase: "preTurnSubmit",
        draft,
        accepted: false,
      };
      sendingTurnRef.current = startup;
      const connectionGen = connectionGenRef.current;
      const sessionGen = sessionGenRef.current;
      const turnGen = ++turnGenRef.current;
      const stillCurrent = () =>
        connectionGen === connectionGenRef.current &&
        sessionGen === sessionGenRef.current && turnGen === turnGenRef.current;
      const queryBinding = currentAction === "query_assist" ? localQueryBindingRef.current : undefined;

      setDraftPrompt("");
      setTurnErrorCode(null);
      setTurnStatus("starting");
      activeTurnIdRef.current = null;
      turnAcceptedRef.current = false;

      const userMsgId = nextMessageId("user");
      const assistantMsgId = nextMessageId("assistant");
      activeAssistantMsgIdRef.current = assistantMsgId;
      setMessages((previous) => [
        ...previous,
        { id: userMsgId, role: "user", content: prompt },
        {
          id: assistantMsgId,
          role: "assistant",
          content: "",
          reasoning: "",
          toolCalls: [],
          status: "streaming",
          queryBinding,
        },
      ]);

      try {
        let sessionId = activeSessionIdRef.current;
        if (!sessionId) {
          const created = await createBridgeSession(
            connection.bridgeUrl,
            connection.sessionToken,
            {
              adapter: currentAdapter,
              ...(currentWorkspaceId ? { workspaceId: currentWorkspaceId } : {}),
              action: currentAction,
              context,
            },
          );
          // A superseded create still needs to be reclaimed.
          if (!stillCurrent() || isRevokingOrSigningOut()) {
            void closeDetachedSession(connection, connectionGen, created.sessionId);
            return;
          }
          sessionId = created.sessionId;
          activeSessionIdRef.current = sessionId;
        }

        await ensureEventStream(connection, sessionId, connectionGen, sessionGen, turnGen);
        if (!stillCurrent() || isRevokingOrSigningOut() || activeAssistantMsgIdRef.current !== assistantMsgId) return;

        startup.phase = "turnSubmitted";
        setIsSubmittingTurn(true);
        const started = await startBridgeTurn(
          connection.bridgeUrl,
          connection.sessionToken,
          sessionId,
          request,
          {
            signal: startup.controller.signal,
            onAccepted: () => {
              startup.accepted = true;
              if (!stillCurrent() || activeAssistantMsgIdRef.current !== assistantMsgId) return;
              turnAcceptedRef.current = true;
              void requestTurnCancellation();
            },
          },
        );
        if (!stillCurrent()) return;

        setMessages((previous) => previous.map((message) =>
          message.id === assistantMsgId ? { ...message, turnId: started.turnId } : message,
        ));
        if (activeAssistantMsgIdRef.current === assistantMsgId) {
          activeTurnIdRef.current = started.turnId;
          if (turnStatusRef.current === "starting") setTurnStatus("streaming");
        }
      } catch (error) {
        if (isBridgeAuthError(error)) {
          handleAuthExpired(connectionGen);
          return;
        }
        if (!stillCurrent()) return;
        if (startup.accepted) {
          // The event stream can finish an accepted turn even if its POST body fails.
          if (turnStatusRef.current === "starting" && activeTurnIdRef.current) {
            setTurnStatus("streaming");
          }
          return;
        }
        const errorCode = mapErrorCode(error);
        const restoreUnsent = errorCode === "payload_too_large" || errorCode === "invalid_response";
        if (activeAssistantMsgIdRef.current === assistantMsgId) {
          if (restoreUnsent) {
            setMessages((previous) => previous.filter(({ id }) => id !== userMsgId && id !== assistantMsgId));
          }
          if (errorCode === "payload_too_large") finishTurn("failed", errorCode);
          else interruptSession(connection, connectionGen, errorCode);
        }
        if ((startup.phase === "preTurnSubmit" || restoreUnsent) && !draftPromptRef.current.trim()) {
          setDraftPrompt(draft);
        }
      } finally {
        if (sendingTurnRef.current === startup) {
          sendingTurnRef.current = null;
          setIsSubmittingTurn(false);
        }
      }
    },
    [closeDetachedSession, ensureEventStream, finishTurn, handleAuthExpired, interruptSession, isRevokingOrSigningOut, requestTurnCancellation, setDraftPrompt, setTurnErrorCode, setTurnStatus],
  );

  const resolveApproval = useCallback(
    async (
      approvalId: string,
      decision: BridgeApprovalDecision,
      optionId?: string,
    ) => {
      if (isRevokingOrSigningOut()) return;
      if (cancelPendingRef.current || cancelingSessionRef.current !== null || turnStatusRef.current === "canceling") return;
      const connection = connectionRef.current;
      const sessionId = activeSessionIdRef.current;
      if (!connection || !sessionId) return;
      const resolving = resolvingApprovalIdsRef.current;
      if (resolving.has(approvalId)) return;
      resolving.add(approvalId);
      const connectionGen = connectionGenRef.current;
      const sessionGen = sessionGenRef.current;
      const turnGen = turnGenRef.current;
      const stillCurrent = () => connectionGen === connectionGenRef.current &&
        sessionGen === sessionGenRef.current && turnGen === turnGenRef.current;

      setPendingApprovals((previous) =>
        previous.map((item) =>
          item.approvalId === approvalId ? { ...item, submitting: true } : item,
        ),
      );

      try {
        const resolution = resolveBridgeApproval(
          connection.bridgeUrl,
          connection.sessionToken,
          sessionId,
          approvalId,
          {
            decision,
            ...(optionId ? { optionId } : {}),
          },
        );
        if (decision === "cancel" && stillCurrent()) void cancelTurn();
        await resolution;
        if (!stillCurrent()) return;
        if (turnErrorApprovalIdRef.current === approvalId) setTurnErrorCode(null);
        setPendingApprovals((previous) =>
          previous.filter((item) => item.approvalId !== approvalId),
        );
      } catch (error) {
        if (isBridgeAuthError(error)) {
          handleAuthExpired(connectionGen);
          return;
        }
        if (!stillCurrent() || turnStatusRef.current === "idle" ||
          !pendingApprovalsRef.current.some((item) => item.approvalId === approvalId)) {
          return;
        }
        if (error instanceof BridgeClientError && error.status === 404) {
          setPendingApprovals((previous) =>
            previous.filter((item) => item.approvalId !== approvalId),
          );
          return;
        }
        setPendingApprovals((previous) =>
          previous.map((item) =>
            item.approvalId === approvalId ? { ...item, submitting: false } : item,
          ),
        );
        setTurnErrorCode(mapErrorCode(error), approvalId);
      } finally {
        resolving.delete(approvalId);
      }
    },
    [cancelTurn, handleAuthExpired, isRevokingOrSigningOut, setPendingApprovals, setTurnErrorCode],
  );

  const value = useMemo<ByoaCopilotContextValue>(
    () => ({
      available: true,
      open,
      setOpen,
      toggleOpen,
      editableBridgeUrl,
      setEditableBridgeUrl,
      pairedBridgeUrl,
      connectionStatus,
      connectionErrorCode,
      isDisconnecting,
      isSigningOut,
      disconnectErrorCode,
      pendingTeardownCount,
      isRetryingTeardown,
      retryPendingTeardowns,
      sessionExpiresAt,
      capabilities,
      action,
      contextEnvelope,
      selectedAdapter,
      setSelectedAdapter: selectAdapter,
      selectedWorkspaceId,
      setSelectedWorkspaceId: selectWorkspace,
      draftPrompt,
      setDraftPrompt,
      turnStatus,
      isCanceling,
      isSubmittingTurn,
      streamReconnecting,
      turnErrorCode,
      messages,
      pendingApprovals,
      isOnQueryWorkbench,
      canInsertSql,
      insertSqlIntoWorksheet,
      insertedProposalKeys,
      markProposalInserted,
      registerQueryInsertHandler,
      openWithContext,
      syncInsertedWorksheets,
      beginSignOut,
      endSignOut,
      pair,
      cancelPairing,
      disconnect,
      forceLocalDisconnect,
      sendTurn,
      cancelTurn,
      resolveApproval,
      resetSession,
    }),
    [
      action,
      editableBridgeUrl,
      canInsertSql,
      cancelTurn,
      capabilities,
      connectionErrorCode,
      connectionStatus,
      contextEnvelope,
      disconnect,
      disconnectErrorCode,
      isDisconnecting,
      isSigningOut,
      isRetryingTeardown,
      pendingTeardownCount,
      retryPendingTeardowns,
      forceLocalDisconnect,
      draftPrompt,
      insertSqlIntoWorksheet,
      insertedProposalKeys,
      isOnQueryWorkbench,
      markProposalInserted,
      messages,
      open,
      openWithContext,
      beginSignOut,
      endSignOut,
      pairedBridgeUrl,
      pair,
      cancelPairing,
      pendingApprovals,
      registerQueryInsertHandler,
      resetSession,
      resolveApproval,
      selectAdapter,
      selectedAdapter,
      selectedWorkspaceId,
      selectWorkspace,
      sendTurn,
      sessionExpiresAt,
      setDraftPrompt,
      streamReconnecting,
      syncInsertedWorksheets,
      toggleOpen,
      turnErrorCode,
      turnStatus,
      isCanceling,
      isSubmittingTurn,
    ],
  );

  const actions = useMemo<ByoaCopilotActions>(
    () => Object.freeze({ setOpen, toggleOpen, openWithContext, registerQueryInsertHandler, syncInsertedWorksheets }),
    [setOpen, toggleOpen, openWithContext, registerQueryInsertHandler, syncInsertedWorksheets],
  );

  return (
    <ByoaCopilotActionsContext.Provider value={actions}>
      <ByoaCopilotContext.Provider value={value}>
        {children}
      </ByoaCopilotContext.Provider>
    </ByoaCopilotActionsContext.Provider>
  );
}

export function useByoaCopilot(): ByoaCopilotContextValue {
  return useContext(ByoaCopilotContext);
}

export function useByoaCopilotActions(): ByoaCopilotActions {
  return useContext(ByoaCopilotActionsContext);
}
