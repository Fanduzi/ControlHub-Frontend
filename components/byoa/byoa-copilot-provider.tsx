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
  isBridgeAuthError,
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
import {
  containsSecretLikePattern,
  type AgentContextEnvelopeV1,
} from "@/lib/agent-context";

export type ByoaConnectionStatus = "disconnected" | "pairing" | "connected";
export type ByoaTurnStatus = "idle" | "starting" | "streaming" | "canceling" | "error";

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

export type QueryInsertResult =
  | { ok: true }
  | { ok: false; reason: "limit" | "capacity" | "unavailable" };

export type QueryInsertHandler = (sql: string) => QueryInsertResult;

export interface OpenWithContextInput {
  action: BridgeAction;
  envelope: AgentContextEnvelopeV1;
  initialPrompt?: string;
}

export interface PairResult {
  ok: boolean;
  errorCode?: string;
}

export interface ByoaCopilotContextValue {
  available: boolean;
  open: boolean;
  setOpen: (next: boolean) => void;
  toggleOpen: () => void;

  bridgeUrl: string;
  setBridgeUrl: (next: string) => void;
  connectionStatus: ByoaConnectionStatus;
  connectionErrorCode: string | null;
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
  turnErrorCode: string | null;
  messages: ByoaTranscriptMessage[];
  pendingApprovals: ByoaPendingApproval[];

  canInsertSql: boolean;
  insertSqlIntoWorksheet: (sql: string) => QueryInsertResult;
  registerQueryInsertHandler: (handler: QueryInsertHandler) => () => void;

  openWithContext: (input: OpenWithContextInput) => void;
  pair: (bridgeUrlInput: string, pairingCode: string) => Promise<PairResult>;
  disconnect: () => Promise<void>;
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
  bridgeUrl: DEFAULT_BRIDGE_URL,
  setBridgeUrl: () => {},
  connectionStatus: "disconnected",
  connectionErrorCode: null,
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
  turnErrorCode: null,
  messages: [],
  pendingApprovals: [],
  canInsertSql: false,
  insertSqlIntoWorksheet: () => ({ ok: false, reason: "unavailable" }),
  registerQueryInsertHandler: () => () => {},
  openWithContext: () => {},
  pair: async () => ({ ok: false, errorCode: "unavailable" }),
  disconnect: NOOP_ASYNC,
  sendTurn: NOOP_ASYNC,
  cancelTurn: NOOP_ASYNC,
  resolveApproval: NOOP_ASYNC,
  resetSession: NOOP_ASYNC,
};

const ByoaCopilotContext = createContext<ByoaCopilotContextValue>(DEFAULT_BYOA_CONTEXT);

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
  if (error instanceof BridgeClientError) {
    return error.code;
  }
  return "network_error";
}

let messageCounter = 0;
function nextMessageId(prefix: string): string {
  messageCounter += 1;
  return `${prefix}-${Date.now()}-${messageCounter}`;
}

export function ByoaCopilotProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [bridgeUrl, setBridgeUrl] = useState<string>(DEFAULT_BRIDGE_URL);
  const [connectionStatus, setConnectionStatus] =
    useState<ByoaConnectionStatus>("disconnected");
  const [connectionErrorCode, setConnectionErrorCode] = useState<string | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<BridgeCapabilities | null>(null);

  const [action, setAction] = useState<BridgeAction | null>(null);
  const [contextEnvelope, setContextEnvelope] = useState<AgentContextEnvelopeV1 | null>(null);
  const [selectedAdapter, setSelectedAdapter] = useState<string>("");
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>("");

  const [draftPrompt, setDraftPrompt] = useState<string>("");
  const [turnStatus, setTurnStatus] = useState<ByoaTurnStatus>("idle");
  const [turnErrorCode, setTurnErrorCode] = useState<string | null>(null);
  const [messages, setMessages] = useState<ByoaTranscriptMessage[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<ByoaPendingApproval[]>([]);
  const [canInsertSql, setCanInsertSql] = useState(false);

  // Ephemeral session token lives strictly in React memory — NEVER written to web storage.
  const sessionTokenRef = useRef<string | null>(null);
  const bridgeUrlRef = useRef<string>(DEFAULT_BRIDGE_URL);
  const activeSessionIdRef = useRef<string | null>(null);
  const sessionBoundKeyRef = useRef<string | null>(null);
  const activeAssistantMsgIdRef = useRef<string | null>(null);
  const activeTurnTerminalRef = useRef<boolean>(false);
  const lastSeqRef = useRef<number>(0);
  const sseAbortRef = useRef<AbortController | null>(null);
  const sseActiveRef = useRef<boolean>(false);
  const queryInsertHandlerRef = useRef<QueryInsertHandler | null>(null);
  const turnStatusRef = useRef<ByoaTurnStatus>("idle");
  const actionRef = useRef<BridgeAction | null>(null);
  const contextEnvelopeRef = useRef<AgentContextEnvelopeV1 | null>(null);
  const selectedAdapterRef = useRef<string>("");
  const selectedWorkspaceIdRef = useRef<string>("");
  const draftPromptRef = useRef<string>("");
  const capabilitiesRef = useRef<BridgeCapabilities | null>(null);

  useEffect(() => {
    bridgeUrlRef.current = bridgeUrl;
  }, [bridgeUrl]);

  useEffect(() => {
    turnStatusRef.current = turnStatus;
  }, [turnStatus]);

  useEffect(() => {
    actionRef.current = action;
  }, [action]);

  useEffect(() => {
    contextEnvelopeRef.current = contextEnvelope;
  }, [contextEnvelope]);

  useEffect(() => {
    selectedAdapterRef.current = selectedAdapter;
  }, [selectedAdapter]);

  useEffect(() => {
    selectedWorkspaceIdRef.current = selectedWorkspaceId;
  }, [selectedWorkspaceId]);

  useEffect(() => {
    draftPromptRef.current = draftPrompt;
  }, [draftPrompt]);

  useEffect(() => {
    capabilitiesRef.current = capabilities;
  }, [capabilities]);

  const stopSseStream = useCallback(() => {
    if (sseAbortRef.current) {
      sseAbortRef.current.abort();
      sseAbortRef.current = null;
    }
    sseActiveRef.current = false;
  }, []);

  const teardownBridgeSession = useCallback(
    async (notifyServer: boolean) => {
      stopSseStream();
      const sessionId = activeSessionIdRef.current;
      const token = sessionTokenRef.current;
      const url = bridgeUrlRef.current;
      activeSessionIdRef.current = null;
      sessionBoundKeyRef.current = null;
      activeAssistantMsgIdRef.current = null;
      activeTurnTerminalRef.current = true;
      lastSeqRef.current = 0;

      if (notifyServer && sessionId && token) {
        try {
          await closeBridgeSession(url, token, sessionId);
        } catch {
          // Best-effort cleanup on close/switch.
        }
      }
    },
    [stopSseStream],
  );

  const handleAuthExpired = useCallback(() => {
    stopSseStream();
    sessionTokenRef.current = null;
    activeSessionIdRef.current = null;
    sessionBoundKeyRef.current = null;
    activeAssistantMsgIdRef.current = null;
    activeTurnTerminalRef.current = true;
    lastSeqRef.current = 0;
    setSessionExpiresAt(null);
    setCapabilities(null);
    setPendingApprovals([]);
    setTurnStatus("idle");
    setTurnErrorCode(null);
    setConnectionStatus("disconnected");
    setConnectionErrorCode("session_expired");
  }, [stopSseStream]);

  // Abort any open SSE connection when the AppShell unmounts.
  useEffect(() => {
    return () => {
      if (sseAbortRef.current) {
        sseAbortRef.current.abort();
        sseAbortRef.current = null;
      }
      sseActiveRef.current = false;
    };
  }, []);

  const handleBridgeEvent = useCallback((event: BridgeEvent) => {
    if (
      event.sessionId &&
      activeSessionIdRef.current &&
      event.sessionId !== activeSessionIdRef.current
    ) {
      return;
    }

    if (typeof event.seq === "number" && event.seq > 0) {
      if (event.seq <= lastSeqRef.current) {
        return;
      }
      lastSeqRef.current = event.seq;
    }

    const updateActiveAssistant = (
      updater: (message: ByoaTranscriptMessage) => ByoaTranscriptMessage,
    ) => {
      const targetId = activeAssistantMsgIdRef.current;
      setMessages((previous) => {
        if (targetId) {
          let found = false;
          const next = previous.map((msg) => {
            if (msg.id === targetId) {
              found = true;
              return updater(msg);
            }
            return msg;
          });
          if (found) return next;
        }
        const fallbackId = targetId ?? nextMessageId("assistant");
        activeAssistantMsgIdRef.current = fallbackId;
        return [
          ...previous,
          updater({
            id: fallbackId,
            role: "assistant",
            turnId: event.turnId,
            content: "",
            reasoning: "",
            toolCalls: [],
            status: "streaming",
          }),
        ];
      });
    };

    switch (event.type) {
      case "session.ready":
        break;
      case "turn.started": {
        const payload = event.payload as TurnStartedPayload;
        const turnId = payload.turnId ?? event.turnId;
        activeTurnTerminalRef.current = false;
        setTurnStatus("streaming");
        updateActiveAssistant((msg) => ({
          ...msg,
          turnId: turnId ?? msg.turnId,
          status: "streaming",
        }));
        break;
      }
      case "message.delta": {
        const payload = event.payload as MessageDeltaPayload;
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
        const payload = event.payload as ApprovalRequestedPayload;
        if (typeof payload.approvalId !== "string" || !payload.approvalId) break;
        const approval: ByoaPendingApproval = {
          approvalId: payload.approvalId,
          sessionId: event.sessionId || activeSessionIdRef.current || "",
          kind: typeof payload.kind === "string" ? payload.kind : "permission",
          title: typeof payload.title === "string" && payload.title ? payload.title : "Approval required",
          detail: typeof payload.detail === "string" ? payload.detail : undefined,
          command: typeof payload.command === "string" ? payload.command : undefined,
          cwd: typeof payload.cwd === "string" ? payload.cwd : undefined,
          options: Array.isArray(payload.options) ? payload.options : undefined,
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
        setPendingApprovals((previous) =>
          previous.filter((item) => item.approvalId !== payload.approvalId),
        );
        break;
      }
      case "turn.completed": {
        const payload = event.payload as TurnCompletedPayload;
        const canceled =
          payload.stopReason === "cancelled" || payload.stopReason === "canceled";
        activeTurnTerminalRef.current = true;
        updateActiveAssistant((msg) => ({
          ...msg,
          status: canceled ? "canceled" : "completed",
        }));
        activeAssistantMsgIdRef.current = null;
        setTurnStatus("idle");
        setPendingApprovals([]);
        break;
      }
      case "turn.failed": {
        const payload = event.payload as TurnFailedPayload;
        const errorCode =
          typeof payload.code === "string" && payload.code ? payload.code : "bridge_error";
        activeTurnTerminalRef.current = true;
        updateActiveAssistant((msg) => ({
          ...msg,
          status: "failed",
          errorCode,
        }));
        activeAssistantMsgIdRef.current = null;
        setTurnStatus("error");
        setTurnErrorCode(errorCode);
        setPendingApprovals([]);
        break;
      }
      case "session.closed": {
        activeSessionIdRef.current = null;
        sessionBoundKeyRef.current = null;
        setPendingApprovals([]);
        if (!activeTurnTerminalRef.current && activeAssistantMsgIdRef.current) {
          activeTurnTerminalRef.current = true;
          updateActiveAssistant((msg) => ({
            ...msg,
            status: msg.status === "streaming" ? "canceled" : msg.status,
          }));
          activeAssistantMsgIdRef.current = null;
          setTurnStatus("idle");
        }
        break;
      }
    }
  }, []);

  const ensureEventStream = useCallback(
    async (sessionId: string): Promise<void> => {
      if (sseActiveRef.current && activeSessionIdRef.current === sessionId) {
        return;
      }
      const token = sessionTokenRef.current;
      if (!token) {
        throw new BridgeClientError("unauthorized", 401, "Not paired");
      }

      stopSseStream();
      const controller = new AbortController();
      sseAbortRef.current = controller;
      sseActiveRef.current = true;

      let resolveOpened!: () => void;
      let rejectOpened!: (error: unknown) => void;
      let opened = false;
      const openPromise = new Promise<void>((resolve, reject) => {
        resolveOpened = resolve;
        rejectOpened = reject;
      });

      void streamBridgeEvents(bridgeUrlRef.current, token, sessionId, {
        afterSeq: lastSeqRef.current,
        signal: controller.signal,
        onOpen: () => {
          opened = true;
          resolveOpened();
        },
        onEvent: handleBridgeEvent,
      })
        .then(() => {
          if (!opened) {
            opened = true;
            resolveOpened();
          }
          if (sseAbortRef.current === controller) {
            sseActiveRef.current = false;
          }
        })
        .catch((error) => {
          if (sseAbortRef.current === controller) {
            sseActiveRef.current = false;
          }
          if (!opened) {
            opened = true;
            rejectOpened(error);
            return;
          }
          if (controller.signal.aborted) {
            return;
          }
          if (isBridgeAuthError(error)) {
            handleAuthExpired();
            return;
          }
          if (!activeTurnTerminalRef.current && activeAssistantMsgIdRef.current) {
            activeTurnTerminalRef.current = true;
            const errCode = mapErrorCode(error);
            const targetId = activeAssistantMsgIdRef.current;
            activeAssistantMsgIdRef.current = null;
            setMessages((previous) =>
              previous.map((msg) =>
                msg.id === targetId ? { ...msg, status: "failed", errorCode: errCode } : msg,
              ),
            );
            setTurnStatus("error");
            setTurnErrorCode(errCode);
          }
        });

      await openPromise;
    },
    [handleAuthExpired, handleBridgeEvent, stopSseStream],
  );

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
      actionRef.current = input.action;
      contextEnvelopeRef.current = resolvedEnvelope;
      setAction(input.action);
      setContextEnvelope(resolvedEnvelope);
      setTurnErrorCode(null);
      if (typeof input.initialPrompt === "string") {
        draftPromptRef.current = input.initialPrompt;
        setDraftPrompt(input.initialPrompt);
      }

      if (prevAction && prevAction !== input.action) {
        void teardownBridgeSession(true);
        setMessages([]);
        setPendingApprovals([]);
        setTurnStatus("idle");
      }

      setOpen(true);
    },
    [teardownBridgeSession],
  );

  const registerQueryInsertHandler = useCallback((handler: QueryInsertHandler) => {
    queryInsertHandlerRef.current = handler;
    setCanInsertSql(true);
    return () => {
      if (queryInsertHandlerRef.current === handler) {
        queryInsertHandlerRef.current = null;
        setCanInsertSql(false);
      }
    };
  }, []);

  const insertSqlIntoWorksheet = useCallback((sql: string): QueryInsertResult => {
    const handler = queryInsertHandlerRef.current;
    if (!handler) {
      return { ok: false, reason: "unavailable" };
    }
    return handler(sql);
  }, []);

  const pair = useCallback(
    async (bridgeUrlInput: string, pairingCode: string): Promise<PairResult> => {
      const normalized = normalizeLoopbackBridgeUrl(bridgeUrlInput);
      if (!normalized) {
        setConnectionErrorCode("invalid_bridge_url");
        return { ok: false, errorCode: "invalid_bridge_url" };
      }

      setBridgeUrl(normalized);
      bridgeUrlRef.current = normalized;
      setConnectionStatus("pairing");
      setConnectionErrorCode(null);

      try {
        const result = await pairBridge(normalized, pairingCode);
        sessionTokenRef.current = result.sessionToken;
        setSessionExpiresAt(result.expiresAt);
        setCapabilities(result.capabilities);
        capabilitiesRef.current = result.capabilities;

        const firstAvailableAdapter =
          result.capabilities.adapters.find((adapter) => adapter.available)?.id ??
          result.capabilities.adapters[0]?.id ??
          "";
        const firstWorkspaceId = result.capabilities.workspaces[0]?.id ?? "";

        setSelectedAdapter(firstAvailableAdapter);
        selectedAdapterRef.current = firstAvailableAdapter;
        setSelectedWorkspaceId(firstWorkspaceId);
        selectedWorkspaceIdRef.current = firstWorkspaceId;
        setConnectionStatus("connected");
        setConnectionErrorCode(null);
        return { ok: true };
      } catch (error) {
        const errorCode = mapErrorCode(error);
        sessionTokenRef.current = null;
        setConnectionStatus("disconnected");
        setConnectionErrorCode(errorCode);
        return { ok: false, errorCode };
      }
    },
    [],
  );

  const disconnect = useCallback(async () => {
    stopSseStream();
    const token = sessionTokenRef.current;
    const url = bridgeUrlRef.current;
    sessionTokenRef.current = null;
    activeSessionIdRef.current = null;
    sessionBoundKeyRef.current = null;
    activeAssistantMsgIdRef.current = null;
    activeTurnTerminalRef.current = true;
    lastSeqRef.current = 0;

    setConnectionStatus("disconnected");
    setConnectionErrorCode(null);
    setSessionExpiresAt(null);
    setCapabilities(null);
    setPendingApprovals([]);
    setMessages([]);
    setTurnStatus("idle");
    setTurnErrorCode(null);

    if (token) {
      try {
        await disconnectBridge(url, token);
      } catch {
        // Ignore network/401 errors when clearing client state.
      }
    }
  }, [stopSseStream]);

  const resetSession = useCallback(async () => {
    await teardownBridgeSession(true);
    setMessages([]);
    setPendingApprovals([]);
    setTurnStatus("idle");
    setTurnErrorCode(null);
  }, [teardownBridgeSession]);

  const sendTurn = useCallback(
    async (promptText?: string) => {
      const token = sessionTokenRef.current;
      const currentAction = actionRef.current;
      const currentContext = contextEnvelopeRef.current;
      const currentAdapter = selectedAdapterRef.current;
      const currentWorkspaceId = selectedWorkspaceIdRef.current;
      const prompt = (promptText ?? draftPromptRef.current).trim();

      if (!token || !currentAction || !currentContext || !prompt) {
        return;
      }
      if (
        turnStatusRef.current === "starting" ||
        turnStatusRef.current === "streaming" ||
        turnStatusRef.current === "canceling"
      ) {
        return;
      }

      const adapterInfo = capabilitiesRef.current?.adapters.find(
        (item) => item.id === currentAdapter,
      );
      if (!currentAdapter || (adapterInfo && !adapterInfo.available)) {
        setTurnStatus("error");
        setTurnErrorCode("no_adapter_available");
        return;
      }

      setDraftPrompt("");
      draftPromptRef.current = "";
      setTurnErrorCode(null);
      setTurnStatus("starting");
      activeTurnTerminalRef.current = false;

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
        },
      ]);

      try {
        const desiredKey = `${currentAdapter}:${currentWorkspaceId}:${currentAction}`;
        let sessionId = activeSessionIdRef.current;

        if (!sessionId || sessionBoundKeyRef.current !== desiredKey) {
          if (sessionId) {
            await teardownBridgeSession(true);
            activeAssistantMsgIdRef.current = assistantMsgId;
            activeTurnTerminalRef.current = false;
          }
          const created = await createBridgeSession(bridgeUrlRef.current, token, {
            adapter: currentAdapter,
            ...(currentWorkspaceId ? { workspaceId: currentWorkspaceId } : {}),
            action: currentAction,
            context: currentContext,
          });
          sessionId = created.sessionId;
          activeSessionIdRef.current = sessionId;
          sessionBoundKeyRef.current = desiredKey;
          lastSeqRef.current = 0;
        }

        await ensureEventStream(sessionId);

        const started = await startBridgeTurn(bridgeUrlRef.current, token, sessionId, {
          prompt,
          context: currentContext,
        });

        setMessages((previous) =>
          previous.map((msg) =>
            msg.id === assistantMsgId ? { ...msg, turnId: started.turnId } : msg,
          ),
        );
        if (!activeTurnTerminalRef.current) {
          setTurnStatus("streaming");
        }
      } catch (error) {
        if (isBridgeAuthError(error)) {
          handleAuthExpired();
          return;
        }
        const errorCode = mapErrorCode(error);
        activeTurnTerminalRef.current = true;
        activeAssistantMsgIdRef.current = null;
        setMessages((previous) =>
          previous.map((msg) =>
            msg.id === assistantMsgId
              ? { ...msg, status: "failed", errorCode }
              : msg,
          ),
        );
        setTurnStatus("error");
        setTurnErrorCode(errorCode);
      }
    },
    [ensureEventStream, handleAuthExpired, teardownBridgeSession],
  );

  const cancelTurn = useCallback(async () => {
    const token = sessionTokenRef.current;
    const sessionId = activeSessionIdRef.current;
    if (!token || !sessionId) return;
    if (turnStatusRef.current !== "starting" && turnStatusRef.current !== "streaming") {
      return;
    }

    setTurnStatus("canceling");
    try {
      await cancelBridgeTurn(bridgeUrlRef.current, token, sessionId);
      if (!sseActiveRef.current && !activeTurnTerminalRef.current) {
        activeTurnTerminalRef.current = true;
        const targetId = activeAssistantMsgIdRef.current;
        activeAssistantMsgIdRef.current = null;
        if (targetId) {
          setMessages((previous) =>
            previous.map((msg) =>
              msg.id === targetId ? { ...msg, status: "canceled" } : msg,
            ),
          );
        }
        setTurnStatus("idle");
        setPendingApprovals([]);
      }
    } catch (error) {
      if (isBridgeAuthError(error)) {
        handleAuthExpired();
        return;
      }
      setTurnStatus("streaming");
      setTurnErrorCode(mapErrorCode(error));
    }
  }, [handleAuthExpired]);

  const resolveApproval = useCallback(
    async (
      approvalId: string,
      decision: BridgeApprovalDecision,
      optionId?: string,
    ) => {
      const token = sessionTokenRef.current;
      const sessionId = activeSessionIdRef.current;
      if (!token || !sessionId) return;

      setPendingApprovals((previous) =>
        previous.map((item) =>
          item.approvalId === approvalId ? { ...item, submitting: true } : item,
        ),
      );

      try {
        await resolveBridgeApproval(
          bridgeUrlRef.current,
          token,
          sessionId,
          approvalId,
          {
            decision,
            ...(optionId ? { optionId } : {}),
          },
        );
        setPendingApprovals((previous) =>
          previous.filter((item) => item.approvalId !== approvalId),
        );
      } catch (error) {
        if (isBridgeAuthError(error)) {
          handleAuthExpired();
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
        setTurnErrorCode(mapErrorCode(error));
      }
    },
    [handleAuthExpired],
  );

  const value = useMemo<ByoaCopilotContextValue>(
    () => ({
      available: true,
      open,
      setOpen,
      toggleOpen,
      bridgeUrl,
      setBridgeUrl,
      connectionStatus,
      connectionErrorCode,
      sessionExpiresAt,
      capabilities,
      action,
      contextEnvelope,
      selectedAdapter,
      setSelectedAdapter,
      selectedWorkspaceId,
      setSelectedWorkspaceId,
      draftPrompt,
      setDraftPrompt,
      turnStatus,
      turnErrorCode,
      messages,
      pendingApprovals,
      canInsertSql,
      insertSqlIntoWorksheet,
      registerQueryInsertHandler,
      openWithContext,
      pair,
      disconnect,
      sendTurn,
      cancelTurn,
      resolveApproval,
      resetSession,
    }),
    [
      action,
      bridgeUrl,
      canInsertSql,
      cancelTurn,
      capabilities,
      connectionErrorCode,
      connectionStatus,
      contextEnvelope,
      disconnect,
      draftPrompt,
      insertSqlIntoWorksheet,
      messages,
      open,
      openWithContext,
      pair,
      pendingApprovals,
      registerQueryInsertHandler,
      resetSession,
      resolveApproval,
      selectedAdapter,
      selectedWorkspaceId,
      sendTurn,
      sessionExpiresAt,
      toggleOpen,
      turnErrorCode,
      turnStatus,
    ],
  );

  return (
    <ByoaCopilotContext.Provider value={value}>
      {children}
    </ByoaCopilotContext.Provider>
  );
}

export function useByoaCopilot(): ByoaCopilotContextValue {
  return useContext(ByoaCopilotContext);
}
