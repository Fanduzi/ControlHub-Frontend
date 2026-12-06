"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type TransitionEvent,
} from "react";
import {
  AlertCircle,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  Loader2,
  PlugZap,
  RotateCcw,
  Send,
  Square,
  Terminal,
  Unplug,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";

import { ByoaApprovalCard } from "@/components/byoa/byoa-approval-card";
import {
  useByoaCopilot,
  type ByoaCopilotContextValue,
  type ByoaTranscriptMessage,
  type QueryInsertHandler,
  type QueryInsertResult,
  type QueryLocalBinding,
} from "@/components/byoa/byoa-copilot-provider";
import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  BRIDGE_ACTION_ALLOWED_MCP_TOOLS,
  filterBridgeMcpTools,
  normalizeBridgeErrorCode,
  normalizeLoopbackBridgeUrl,
  type BridgeAction,
} from "@/lib/agent-bridge-client";
import {
  DEFAULT_MCP_TOKEN_PLACEHOLDER,
  resolveConfiguredControlHubMcpUrl,
  type AgentContextEnvelopeV1,
} from "@/lib/agent-context";
import { extractSqlProposals, type ByoaSqlDialect } from "@/lib/byoa-sql-extract";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

const QUICK_PROMPT_KEYS: Record<BridgeAction, readonly string[]> = {
  query_assist: ["explain", "diagnose", "draftSql"],
  investigation_draft: ["correlate", "dependencies"],
  topology_qa: ["blastRadius", "spof"],
};

function resolveCurrentOriginForSnippet(): string {
  if (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null") {
    return window.location.origin;
  }
  return "http://localhost:3000";
}

function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function buildBridgeSetupSnippet(consoleOrigin: string): string {
  const mcpUrl = resolveConfiguredControlHubMcpUrl();
  return [
    `export CONTROLHUB_MCP_URL=${shellSingleQuote(mcpUrl)}`,
    `export CONTROLHUB_PERSONAL_TOKEN=${shellSingleQuote(DEFAULT_MCP_TOKEN_PLACEHOLDER)}`,
    `controlhub-agent-bridge --allow-origin ${shellSingleQuote(consoleOrigin)} --workspace /path/to/your-repo`,
  ].join("\n");
}

function summarizeContextChips(
  envelope: AgentContextEnvelopeV1,
  t: ReturnType<typeof useTranslations<"byoa">>,
): string[] {
  const chips: string[] = [];
  const s = envelope.subject;
  const push = (key: string, value: unknown) => {
    if (typeof value === "string" || typeof value === "number") {
      chips.push(`${t(`context.chips.${key}`)}: ${String(value)}`);
    }
  };
  push("target", s.targetId);
  push("engine", s.engine);
  push("db", s.database);
  push("schema", s.schema);
  push("error", s.errorCode);
  push("exec", s.executionId);
  push("service", s.serviceId);
  push("run", s.runId);
  push("root", s.rootResourceId);
  push("node", s.focusedNodeId);
  push("env", s.environmentId ?? envelope.environment?.id);
  push("depth", s.depth);
  return chips;
}

function toSqlDialect(engine?: string | null): ByoaSqlDialect {
  if (engine === "mysql" || engine === "tidb" || engine === "postgresql" || engine === "clickhouse") {
    return engine;
  }
  return "generic";
}

function translateBridgeError(
  t: ReturnType<typeof useTranslations<"byoa">>,
  code: string | null,
): string | null {
  if (!code) return null;
  if (code === "no_adapter_available") {
    return t("composer.noAdapterAvailable");
  }
  if (code === "session_expired" || code === "turn_interrupted") return t(`errors.${code}`);
  return t(`errors.${normalizeBridgeErrorCode(code)}`);
}

function SqlProposalCard({
  sql,
  queryBinding,
  canInsertSql,
  isOnQueryWorkbench,
  alreadyInserted,
  onInsert,
  onInserted,
}: {
  sql: string;
  queryBinding: QueryLocalBinding | null;
  canInsertSql: boolean;
  isOnQueryWorkbench: boolean;
  alreadyInserted: boolean;
  onInsert: QueryInsertHandler;
  onInserted: (worksheetId?: string, localOnly?: boolean) => void;
}) {
  const t = useTranslations("byoa");
  const insertHelperKey = canInsertSql
    ? "sqlProposal.insertHelper"
    : isOnQueryWorkbench ? "sqlProposal.sqlWorksheetRequired" : "sqlProposal.openWorkbenchHint";
  const [insertFeedback, setInsertFeedback] = useState<
    "idle" | Exclude<QueryInsertResult, { ok: true }>["reason"]
  >("idle");
  const [copied, setCopied] = useState(false);
  // The provider map owns success so a lost draft can re-enable this button.
  const inserted = alreadyInserted;

  function handleInsert() {
    if (inserted) return;
    if (!queryBinding) {
      setInsertFeedback("target_mismatch");
      return;
    }
    const result = onInsert({ ...queryBinding, sql });
    if (result.ok) {
      setInsertFeedback("idle");
      onInserted(result.worksheetId, result.localOnly);
      return;
    }
    setInsertFeedback(result.reason);
  }

  async function handleCopySql() {
    const ok = await copyToClipboard(sql);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div
      data-testid="byoa-sql-proposal-card"
      className="mt-2 overflow-hidden rounded-lg border border-border bg-background/90"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-2.5 py-1.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <FileCode2 className="size-3.5 text-primary" aria-hidden="true" />
          {t("sqlProposal.badge")}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-6 gap-1 px-1.5 text-[11px]"
          onClick={() => void handleCopySql()}
        >
          {copied ? <Check className="size-3 text-[var(--status-success)]" /> : <Copy className="size-3" />}
          {copied ? t("sqlProposal.copied") : t("sqlProposal.copyButton")}
        </Button>
      </div>
      <pre className="max-h-44 overflow-auto px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground">
        <code>{sql}</code>
      </pre>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/25 px-2.5 py-2">
        <span className="text-[11px] text-muted-foreground">
          {t(insertHelperKey)}
        </span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={!canInsertSql || inserted}
          data-testid="byoa-insert-sql-button"
          onClick={handleInsert}
          className="gap-1.5"
        >
          {inserted ? (
            <Check className="size-3 text-[var(--status-success)]" aria-hidden="true" />
          ) : null}
          {inserted ? t("sqlProposal.inserted") : t("sqlProposal.insertButton")}
        </Button>
      </div>
      {insertFeedback === "limit" ||
      insertFeedback === "capacity" ||
      insertFeedback === "unavailable" ||
      insertFeedback === "target_mismatch" ? (
        <p
          role="alert"
          data-testid="byoa-sql-insert-error"
          className="border-t border-border bg-[var(--status-warning-subtle)] px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300"
        >
          {insertFeedback === "limit"
            ? t("sqlProposal.limitReached")
            : insertFeedback === "capacity"
              ? t("sqlProposal.capacityReached")
              : insertFeedback === "target_mismatch"
                ? t("sqlProposal.targetMismatch")
                : t("sqlProposal.unavailable")}
        </p>
      ) : null}
    </div>
  );
}

function TranscriptMessageCard({
  message,
  canInsertSql,
  isOnQueryWorkbench,
  onInsertSql,
  insertedProposalKeys,
  markProposalInserted,
}: {
  message: ByoaTranscriptMessage;
  canInsertSql: boolean;
  isOnQueryWorkbench: boolean;
  onInsertSql: QueryInsertHandler;
} & Pick<ByoaCopilotContextValue, "insertedProposalKeys" | "markProposalInserted">) {
  const t = useTranslations("byoa");
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const { queryBinding } = message;
  const sqlProposals = useMemo(() => {
    if (message.role !== "assistant" || queryBinding === undefined) return [];
    return extractSqlProposals(message.content, toSqlDialect(queryBinding?.engine));
  }, [message.content, message.role, queryBinding]);

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[88%] rounded-xl border border-primary/20 bg-primary/10 px-3 py-2 text-sm text-foreground">
          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
            {t("transcript.you")}
          </p>
          <p className="whitespace-pre-wrap break-words leading-relaxed">{message.content}</p>
        </div>
      </div>
    );
  }

  const errorText = message.errorCode ? translateBridgeError(t, message.errorCode) : null;

  return (
    <div
      data-testid="byoa-assistant-message"
      className="space-y-2 rounded-xl border border-border bg-muted/30 p-3 text-sm text-foreground"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <Bot className="size-3.5 text-primary" aria-hidden="true" />
          {t("transcript.assistant")}
        </span>
        {message.status === "streaming" ? (
          <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
        ) : message.status === "canceled" ? (
          <Badge variant="outline" className="text-[10px]">
            {t("transcript.statusCanceled")}
          </Badge>
        ) : message.status === "failed" ? (
          <Badge
            variant="outline"
            className="border-destructive/40 text-[10px] text-destructive"
          >
            {t("transcript.statusFailed")}
          </Badge>
        ) : null}
      </div>

      {message.reasoning ? (
        <div className="rounded-md border border-border/80 bg-background/60">
          <button
            type="button"
            aria-expanded={reasoningOpen}
            onClick={() => setReasoningOpen((prev) => !prev)}
            className="flex w-full items-center gap-1.5 px-2 py-1 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            {reasoningOpen ? (
              <ChevronDown className="size-3" aria-hidden="true" />
            ) : (
              <ChevronRight className="size-3" aria-hidden="true" />
            )}
            {t("transcript.reasoningToggle")}
          </button>
          <CollapsibleMotion open={reasoningOpen}>
            <p className="border-t border-border/60 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
              {message.reasoning}
            </p>
          </CollapsibleMotion>
        </div>
      ) : null}

      {message.toolCalls && message.toolCalls.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" data-testid="byoa-tool-calls">
          {message.toolCalls.map((tool) => (
            <span
              key={tool.toolCallId}
              data-testid={`byoa-tool-pill-${tool.toolCallId}`}
              data-tool-status={tool.status}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]",
                tool.status === "running" &&
                  "border-primary/35 bg-primary/8 text-foreground",
                tool.status === "completed" &&
                  "border-[var(--status-success-border)] bg-[var(--status-success-subtle)] text-foreground",
                tool.status === "failed" &&
                  "border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] text-destructive",
              )}
            >
              {tool.status === "running" ? (
                <Loader2 className="size-3 animate-spin text-primary" aria-hidden="true" />
              ) : tool.status === "completed" ? (
                <Check className="size-3 text-[var(--status-success)]" aria-hidden="true" />
              ) : (
                <AlertCircle className="size-3 text-destructive" aria-hidden="true" />
              )}
              <span className="font-mono">{tool.title || tool.name}</span>
              <span className="text-[10px] text-muted-foreground">
                {tool.status === "running"
                  ? tool.progressMessage || t("transcript.toolRunning")
                  : tool.status === "completed"
                    ? tool.summary || t("transcript.toolCompleted")
                    : tool.summary || t("transcript.toolFailed")}
              </span>
            </span>
          ))}
        </div>
      ) : null}

      {message.content ? (
        <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
          {message.content}
        </div>
      ) : null}

      {errorText ? (
        <p role="alert" className="text-xs text-destructive">
          {errorText}
        </p>
      ) : null}

      {sqlProposals.map((sql) => {
        const proposalKey = `${message.id}:${sql}`;
        return (
          <SqlProposalCard
            key={proposalKey}
            sql={sql}
            queryBinding={queryBinding ?? null}
            canInsertSql={canInsertSql && Boolean(queryBinding)}
            isOnQueryWorkbench={isOnQueryWorkbench}
            alreadyInserted={insertedProposalKeys.has(proposalKey)}
            onInsert={onInsertSql}
            onInserted={(worksheetId, localOnly) => markProposalInserted(proposalKey, worksheetId, { localOnly })}
          />
        );
      })}
    </div>
  );
}

function hasCompetingOpenDialog(drawerEl: HTMLElement | null): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')).some(
    (dialog) => !drawerEl?.contains(dialog) &&
      !dialog.closest('[inert], [aria-hidden="true"], [hidden], [data-closed], [data-ending-style], [data-state="closed"]') &&
      dialog.getClientRects().length > 0 && window.getComputedStyle(dialog).visibility === "visible",
  );
}

export function ByoaCopilotDrawer() {
  const t = useTranslations("byoa");
  const {
    open,
    setOpen,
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
    isCanceling: cancelRequestPending,
    isSubmittingTurn,
    streamReconnecting,
    turnErrorCode,
    messages,
    pendingApprovals,
    canInsertSql,
    isOnQueryWorkbench,
    insertSqlIntoWorksheet,
    insertedProposalKeys,
    markProposalInserted,
    pair,
    cancelPairing,
    disconnect,
    forceLocalDisconnect,
    sendTurn,
    cancelTurn,
    resolveApproval,
    resetSession,
  } = useByoaCopilot();

  const pathname = usePathname();
  const onQueryWorkbench = isOnQueryWorkbench || pathname === "/query" || Boolean(pathname?.startsWith("/query/"));

  const [pairingCode, setPairingCode] = useState("");
  const [showPairingCode, setShowPairingCode] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupCopied, setSetupCopied] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [hasCompetingDialog, setHasCompetingDialog] = useState(false);
  const mobileModalActive = open && isMobileViewport && !hasCompetingDialog;
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(false);
  const [previousOpen, setPreviousOpen] = useState(open);
  if (open !== previousOpen) {
    setPreviousOpen(open);
    setVisible(open && rendered);
    if (open) setRendered(true);
  }

  const drawerRef = useRef<HTMLElement>(null);
  const exitingDrawerDoneRef = useRef(false);
  const exitingBackdropDoneRef = useRef(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const transcriptScrollRef = useRef<HTMLDivElement>(null);
  const followTailRef = useRef(true);
  const programmaticScrollTopRef = useRef<number | null>(null);
  const previousMessageCountRef = useRef(messages.length);
  const previousTailProgressKeyRef = useRef("");
  const previousApprovalKeyRef = useRef("");
  const previousOpenRef = useRef(false);
  const previousConnectionStatusRef = useRef(connectionStatus);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mobileViewportRef = useRef(false);

  const normalizedUrl = useMemo(() => normalizeLoopbackBridgeUrl(editableBridgeUrl), [editableBridgeUrl]);
  const urlInvalid = editableBridgeUrl.trim().length > 0 && normalizedUrl === null;

  const setupSnippet = useMemo(
    () => buildBridgeSetupSnippet(resolveCurrentOriginForSnippet()),
    [],
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(width < 64rem)");
    const update = () => {
      mobileViewportRef.current = query.matches;
      setIsMobileViewport(query.matches);
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    if (!rendered) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (open) {
      if (visible) return;
      const show = () => setVisible(true);
      if (reduceMotion) {
        show();
        return;
      }
      // Commit the hidden styles so the first animation frame can transition from them.
      void drawerRef.current?.offsetWidth;
      const frame = window.requestAnimationFrame(show);
      return () => window.cancelAnimationFrame(frame);
    }
    exitingDrawerDoneRef.current = false;
    exitingBackdropDoneRef.current = false;
    const finishExit = () => setRendered(false);
    if (reduceMotion) {
      finishExit();
      return;
    }
    const timer = window.setTimeout(finishExit, 260);
    return () => window.clearTimeout(timer);
  }, [open, rendered, visible]);

  useLayoutEffect(() => {
    if (!open || !isMobileViewport) return;
    const update = () => setHasCompetingDialog(hasCompetingOpenDialog(drawerRef.current));
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["role", "aria-modal", "inert", "aria-hidden", "hidden", "data-closed", "data-ending-style"],
    });
    return () => observer.disconnect();
  }, [open, isMobileViewport]);

  useEffect(() => {
    if (!open || !isMobileViewport) return;
    const root = document.documentElement;
    root.classList.add("ch-byoa-scroll-lock");
    return () => root.classList.remove("ch-byoa-scroll-lock");
  }, [open, isMobileViewport]);

  // Manage focus & Escape dismissal cleanly when the drawer opens/closes.
  useEffect(() => {
    if (!open) return;
    const drawer = drawerRef.current;
    const focusDrawer = () => {
      if (!drawer?.contains(document.activeElement) && !hasCompetingOpenDialog(drawer)) {
        closeButtonRef.current?.focus();
      }
    };
    if (!hasCompetingOpenDialog(drawer)) {
      const active = document.activeElement;
      previousFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
      focusDrawer();
    }
    const frame = window.requestAnimationFrame(focusDrawer);

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      // Escape during IME composition dismisses the candidate window, not the drawer.
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (hasCompetingOpenDialog(drawer)) return;
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !mobileViewportRef.current) return;
      const root = drawer;
      if (!root || hasCompetingOpenDialog(root)) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0 &&
        !element.closest('[inert], [hidden], [aria-hidden="true"]'));
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !root.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !root.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    const containFocus = () => {
      if (mobileViewportRef.current && !drawer?.closest('[aria-hidden="true"], [inert]')) {
        focusDrawer();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", containFocus);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", containFocus);
      const activeElement = document.activeElement;
      // Escape typed on an unrelated worksheet control must not yank focus out of it.
      if (!mobileViewportRef.current && activeElement && activeElement !== document.body &&
        !drawer?.contains(activeElement)) return;
      const opener = previousFocusRef.current;
      if (opener?.isConnected && !opener.closest("[inert]") &&
        !opener.hasAttribute("disabled") && opener.getAttribute("aria-disabled") !== "true") {
        opener.focus();
        if (document.activeElement === opener) return;
      }
      document.getElementById("topbar-byoa-toggle")?.focus();
    };
  }, [open, setOpen]);

  useEffect(() => {
    const justConnected = connectionStatus === "connected" && previousConnectionStatusRef.current !== "connected";
    previousConnectionStatusRef.current = connectionStatus;
    if (!open || !justConnected) return;
    const drawer = drawerRef.current;
    const active = document.activeElement;
    if (!drawer || (active !== null && active !== document.body && active !== document.documentElement) ||
      hasCompetingOpenDialog(drawer)) return;
    const prompt = promptInputRef.current;
    if (prompt && !prompt.disabled) prompt.focus();
    else closeButtonRef.current?.focus();
  }, [open, connectionStatus]);

  useEffect(() => {
    if (!mobileModalActive) return;
    const drawer = drawerRef.current;
    const active = document.activeElement;
    if (drawer?.contains(active) || hasCompetingOpenDialog(drawer)) return;
    if (active instanceof HTMLElement && active !== document.body && !active.closest('[role="dialog"], [role="alertdialog"]')) {
      previousFocusRef.current = active;
    }
    closeButtonRef.current?.focus();
  }, [mobileModalActive]);

  const lastMessage = messages.at(-1);
  const tailProgressKey = lastMessage
    ? JSON.stringify([
      lastMessage.id, lastMessage.content.length, lastMessage.reasoning?.length, lastMessage.status,
      lastMessage.toolCalls?.map(({ toolCallId, status, progressMessage, summary }) =>
        [toolCallId, status, progressMessage, summary]),
    ])
    : "";

  const approvalKey = pendingApprovals.map((approval) => approval.approvalId).join("|");

  useEffect(() => {
    const opened = open && !previousOpenRef.current;
    const messageCountChanged = messages.length !== previousMessageCountRef.current;
    const tailProgressed = tailProgressKey !== previousTailProgressKeyRef.current;
    const approvalArrived = approvalKey !== "" && approvalKey !== previousApprovalKeyRef.current;
    if (opened || messages.length > previousMessageCountRef.current) {
      followTailRef.current = true;
    }
    previousOpenRef.current = open;
    previousMessageCountRef.current = messages.length;
    previousTailProgressKeyRef.current = tailProgressKey;
    previousApprovalKeyRef.current = open ? approvalKey : "";

    const container = transcriptScrollRef.current;
    if (open && container && followTailRef.current && (opened || messageCountChanged || tailProgressed || approvalArrived)) {
      const previousTop = container.scrollTop;
      container.scrollTop = container.scrollHeight;
      // Ignore the scroll event for this position without consuming a later manual scroll.
      if (container.scrollTop !== previousTop) programmaticScrollTopRef.current = container.scrollTop;
    }
  }, [open, messages.length, tailProgressKey, approvalKey]);

  if (!rendered) {
    return null;
  }

  const isConnected = connectionStatus === "connected";
  const isPairing = connectionStatus === "pairing";
  const isStreaming = turnStatus === "starting" || turnStatus === "streaming";
  const isStopping = turnStatus === "canceling";
  const isCanceling = isStopping || cancelRequestPending;
  const composerBusy = isStreaming || isCanceling || isSubmittingTurn;
  const canSubmitPrompt = !isSigningOut && !composerBusy && Boolean(draftPrompt.trim());
  const hasPendingApprovals = pendingApprovals.length > 0;
  const hasAvailableAdapter = Boolean(
    capabilities?.adapters.some((adapter) => adapter.available),
  );
  const contextChips = contextEnvelope ? summarizeContextChips(contextEnvelope, t) : [];
  const contextKind = contextEnvelope?.kind === "query_error" && !contextEnvelope.subject.errorCode
    ? "query_worksheet" : contextEnvelope?.kind;
  const allowedTools = action ? BRIDGE_ACTION_ALLOWED_MCP_TOOLS[action] : [];
  const recommendedTools = action ? filterBridgeMcpTools(action, contextEnvelope?.recommendedMcpTools ?? []) : [];
  const recommendedMcpTools = recommendedTools.length ? recommendedTools : allowedTools;
  const draftScopeNote = allowedTools.includes("save_investigation_draft") ? (
    <p className="text-[11px] leading-relaxed text-muted-foreground">
      {t("context.draftScopeNote")}
    </p>
  ) : null;
  const connectionErrorText = translateBridgeError(t, connectionErrorCode);
  const turnErrorText = translateBridgeError(t, turnErrorCode);

  const streamStatus = streamReconnecting ? "reconnecting"
    : turnStatus === "idle" ? connectionStatus : turnStatus;
  const statusKey = hasPendingApprovals ? "approvalRequired" : streamStatus;
  const lastMessageStatus = lastMessage?.status;
  const liveStatus = streamStatus === "connected" && (lastMessageStatus === "completed" || lastMessageStatus === "canceled")
    ? lastMessageStatus : streamStatus;
  const announcement = liveStatus === "error" && turnErrorText
    ? turnErrorText : t(`status.${liveStatus}`);

  const statusDotClass = hasPendingApprovals
    ? "bg-[var(--status-warning)] animate-pulse motion-reduce:animate-none"
    : isStreaming
      ? "bg-primary animate-pulse motion-reduce:animate-none"
      : isConnected
        ? "bg-[var(--status-success)]"
        : "bg-muted-foreground/50";

  async function handlePairSubmit(event: FormEvent) {
    event.preventDefault();
    if (!normalizedUrl || !pairingCode.trim() || isPairing) return;
    const result = await pair(editableBridgeUrl, pairingCode);
    if (result.ok) {
      setPairingCode("");
      setShowPairingCode(false);
    }
  }

  async function handlePromptSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmitPrompt) return;
    await sendTurn(draftPrompt);
  }

  function handlePromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.defaultPrevented
    ) {
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canSubmitPrompt) {
        void sendTurn(draftPrompt);
      }
    }
  }

  async function handleCopySetup() {
    const ok = await copyToClipboard(setupSnippet);
    if (ok) {
      setSetupCopied(true);
      window.setTimeout(() => setSetupCopied(false), 1800);
    }
  }

  function handleExitTransitionEnd(event: TransitionEvent<HTMLElement>) {
    if (open || event.target !== event.currentTarget) return;
    if (event.currentTarget === drawerRef.current) {
      if (event.propertyName !== "opacity" && event.propertyName !== "translate") return;
      exitingDrawerDoneRef.current = true;
    } else {
      if (event.propertyName !== "opacity") return;
      exitingBackdropDoneRef.current = true;
    }
    if (exitingDrawerDoneRef.current && (!isMobileViewport || exitingBackdropDoneRef.current)) {
      setRendered(false);
    }
  }

  return (
    <>
      <div
        aria-hidden="true"
        data-testid="byoa-mobile-backdrop"
        data-state={open ? "open" : "closed"}
        data-visible={visible ? "true" : "false"}
        onClick={open ? () => setOpen(false) : undefined}
        onTransitionEnd={handleExitTransitionEnd}
        className={cn(
          "ch-byoa-backdrop fixed inset-0 z-[44] bg-black/25 backdrop-blur-[1px] lg:hidden overscroll-contain touch-none",
          !open && "pointer-events-none",
        )}
      />
      <aside
        ref={drawerRef}
        role={open ? (isMobileViewport ? "dialog" : "complementary") : undefined}
        aria-label={t("drawerAriaLabel")}
        aria-modal={mobileModalActive ? "true" : undefined}
        aria-hidden={!open || undefined}
        inert={!open || undefined}
        data-testid="byoa-copilot-drawer"
        data-connection-status={connectionStatus}
        data-state={open ? "open" : "closed"}
        data-visible={visible ? "true" : "false"}
        data-byoa-modal-open={mobileModalActive ? "true" : undefined}
        onTransitionEnd={handleExitTransitionEnd}
        className={cn(
          "ch-byoa-drawer fixed inset-y-0 right-0 z-[45] flex w-full max-w-[440px] flex-col border-l border-border bg-card text-card-foreground shadow-2xl lg:top-16 lg:z-40 lg:w-[380px] xl:w-[440px] dark:shadow-black/60",
          !open && "pointer-events-none",
        )}
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Bot className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <h2 className="truncate font-heading text-sm font-semibold text-foreground">
              {t("drawerTitle")}
            </h2>
            <span
              data-testid="byoa-status-pill"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
            >
              <span className={cn("size-1.5 rounded-full", statusDotClass)} aria-hidden="true" />
              {t(`status.${statusKey}`)}
            </span>
            <span className="sr-only" role="status" aria-live="polite" data-testid="byoa-status-live">
              {announcement}
            </span>
            <span className="sr-only" aria-live="polite" aria-relevant="additions" data-testid="byoa-approval-live">
              {pendingApprovals.map(({ approvalId }) => <span key={approvalId}>{t("status.approvalRequired")}</span>)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {isConnected && messages.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title={t("controls.resetSession")}
                aria-label={t("controls.resetSession")}
                data-testid="byoa-reset-session"
                onClick={(event) => {
                  const resetButton = event.currentTarget;
                  void resetSession();
                  // Move focus after Reset removes its button and re-enables the composer.
                  window.requestAnimationFrame(() => {
                    if (!drawerRef.current || drawerRef.current.inert) return;
                    const active = document.activeElement;
                    if (active !== document.body && active !== resetButton) return;
                    const prompt = promptInputRef.current;
                    if (prompt && !prompt.disabled) prompt.focus();
                    else closeButtonRef.current?.focus();
                  });
                }}
              >
                <RotateCcw className="size-3.5" />
              </Button>
            ) : null}
            {isConnected ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="gap-1 text-xs text-muted-foreground hover:text-destructive"
                data-testid="byoa-disconnect-button"
                disabled={isDisconnecting}
                onClick={() => void disconnect()}
              >
                {isDisconnecting ? (
                  <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <Unplug className="size-3.5" aria-hidden="true" />
                )}
                {t("controls.disconnect")}
              </Button>
            ) : null}
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("closeDrawer")}
              id="byoa-drawer-close"
              data-testid="byoa-drawer-close"
              onClick={() => setOpen(false)}
            >
              <X className="size-4" />
            </Button>
          </div>
        </header>

        {/* Body */}
        {!isConnected ? (
          <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">{t("pairing.heading")}</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t("pairing.description")}
              </p>
            </div>

            {action && contextEnvelope ? (
              <div
                data-testid="byoa-attached-context-card"
                className="space-y-1.5 rounded-lg border border-border bg-muted/35 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="secondary" className="text-[11px]">
                    {t(`actions.${action}`)}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {contextEnvelope.path}
                  </span>
                </div>
                <p className="text-muted-foreground">
                  {t(`context.kinds.${contextKind}`)}
                </p>
                {draftScopeNote}
              </div>
            ) : null}

            <form onSubmit={(e) => void handlePairSubmit(e)} className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="byoa-bridge-url"
                  className="block text-xs font-medium text-foreground"
                >
                  {t("pairing.bridgeUrlLabel")}
                </label>
                <Input
                  id="byoa-bridge-url"
                  data-testid="byoa-bridge-url-input"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={editableBridgeUrl}
                  onChange={(event) => setEditableBridgeUrl(event.target.value)}
                  placeholder={t("pairing.bridgeUrlPlaceholder")}
                  disabled={isPairing}
                  aria-invalid={urlInvalid || undefined}
                  className={cn(
                    "font-mono text-xs",
                    urlInvalid && "border-destructive focus-visible:ring-destructive/40",
                  )}
                />
                {urlInvalid ? (
                  <p
                    role="alert"
                    data-testid="byoa-bridge-url-error"
                    className="text-xs text-destructive"
                  >
                    {t("pairing.bridgeUrlInvalid")}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="byoa-pairing-code"
                  className="block text-xs font-medium text-foreground"
                >
                  {t("pairing.codeLabel")}
                </label>
                <div className="relative">
                  <Input
                    id="byoa-pairing-code"
                    data-testid="byoa-pairing-code-input"
                    type={showPairingCode ? "text" : "password"}
                    autoComplete="off"
                    spellCheck={false}
                    value={pairingCode}
                    onChange={(event) => setPairingCode(event.target.value)}
                    placeholder={t("pairing.codePlaceholder")}
                    className="pr-9 font-mono text-xs"
                  />
                  <button
                    type="button"
                    aria-label={showPairingCode ? t("pairing.hideCode") : t("pairing.showCode")}
                    onClick={() => setShowPairingCode((prev) => !prev)}
                    className="absolute inset-y-0 right-1.5 inline-flex items-center px-1 text-muted-foreground hover:text-foreground"
                  >
                    {showPairingCode ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
              </div>

              {connectionErrorText ? (
                <p
                  role="alert"
                  data-testid="byoa-pairing-error"
                  className="ch-arrival rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] px-2.5 py-2 text-xs text-destructive"
                >
                  {connectionErrorText}
                </p>
              ) : null}

              <div className="flex gap-2">
                <Button
                  type="submit"
                  size="sm"
                  className="flex-1 gap-1.5"
                  data-testid="byoa-connect-button"
                  disabled={!normalizedUrl || !pairingCode.trim() || isPairing}
                >
                  {isPairing ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <PlugZap className="size-3.5" aria-hidden="true" />
                  )}
                  {isPairing ? t("pairing.connecting") : t("pairing.connect")}
                </Button>
                {isPairing ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="byoa-cancel-pairing"
                    onClick={cancelPairing}
                  >
                    {t("pairing.cancel")}
                  </Button>
                ) : null}
              </div>
            </form>

            {/* Collapsible Start local bridge snippet */}
            <div className="rounded-lg border border-border bg-muted/25">
              <button
                type="button"
                aria-expanded={setupOpen}
                data-testid="byoa-setup-toggle"
                onClick={() => setSetupOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/40"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Terminal className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  {t("pairing.setupToggle")}
                </span>
                {setupOpen ? (
                  <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                )}
              </button>
              <CollapsibleMotion open={setupOpen}>
                <div className="space-y-2 border-t border-border p-3">
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="gap-1 text-[11px]"
                      onClick={() => void handleCopySetup()}
                    >
                      {setupCopied ? (
                        <Check className="size-3 text-[var(--status-success)]" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      {setupCopied ? t("pairing.setupCopied") : t("pairing.setupCopy")}
                    </Button>
                  </div>
                  <pre className="overflow-x-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
                    <code>{setupSnippet}</code>
                  </pre>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {t("pairing.setupSafariNote")}
                  </p>
                </div>
              </CollapsibleMotion>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
            {/* Runtime capabilities bar */}
            <div className="shrink-0 space-y-2 border-b border-border bg-muted/25 px-4 py-2.5">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    {t("controls.adapterLabel")}
                  </span>
                  <select
                    aria-label={t("controls.adapterLabel")}
                    data-testid="byoa-adapter-select"
                    value={selectedAdapter}
                    disabled={isStreaming}
                    onChange={(event) => setSelectedAdapter(event.target.value)}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60"
                  >
                    {(capabilities?.adapters ?? []).map((adapter) => (
                      <option
                        key={adapter.id}
                        value={adapter.id}
                        disabled={!adapter.available}
                      >
                        {adapter.available
                          ? adapter.displayName
                          : t("controls.adapterUnavailable", { name: adapter.displayName })}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    {t("controls.workspaceLabel")}
                  </span>
                  <select
                    aria-label={t("controls.workspaceLabel")}
                    data-testid="byoa-workspace-select"
                    value={selectedWorkspaceId}
                    disabled={isStreaming || (capabilities?.workspaces.length ?? 0) === 0}
                    onChange={(event) => setSelectedWorkspaceId(event.target.value)}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60"
                  >
                    {(capabilities?.workspaces.length ?? 0) === 0 ? (
                      <option value="">
                        {selectedAdapter === "codex" ? t("controls.workspaceSandboxOnly") : t("controls.workspaceScratchOnly")}
                      </option>
                    ) : (
                      capabilities!.workspaces.map((workspace) => (
                        <option key={workspace.id} value={workspace.id}>
                          {workspace.label}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-mono text-muted-foreground">{pairedBridgeUrl}</span>
                <Badge
                  variant="outline"
                  data-testid="byoa-mcp-badge"
                  className={cn(
                    "text-[10px]",
                    capabilities?.mcpConfigured
                      ? "border-[var(--status-success-border)] bg-[var(--status-success-subtle)] text-foreground"
                      : "border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] text-foreground",
                  )}
                >
                  {capabilities?.mcpConfigured
                    ? t("controls.mcpReady")
                    : t("controls.mcpNotConfigured")}
                </Badge>
              </div>
            </div>

            {/* Revocation is unconfirmed: the bridge stays paired until the operator retries or clears locally. */}
            {disconnectErrorCode ? (
              <div
                role="alert"
                data-testid="byoa-disconnect-error"
                className="shrink-0 space-y-2 border-b border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-4 py-3 text-xs text-foreground"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-medium">{t("errors.disconnectFailed")}</p>
                    <p className="text-muted-foreground">{t("errors.disconnectFailedDetail")}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pl-5">
                  <Button
                    type="button"
                    size="xs"
                    data-testid="byoa-retry-disconnect"
                    disabled={isDisconnecting}
                    onClick={() => void disconnect()}
                  >
                    {t("controls.retryDisconnect")}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="byoa-force-local-disconnect"
                    disabled={isDisconnecting}
                    onClick={forceLocalDisconnect}
                  >
                    {t("controls.clearLocally")}
                  </Button>
                </div>
              </div>
            ) : null}

            {pendingTeardownCount > 0 ? (
              <div
                role="alert"
                data-testid="byoa-teardown-error"
                className="shrink-0 space-y-2 border-b border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-4 py-3 text-xs text-foreground"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <p className="font-medium">{t("teardown.pendingMessage", { count: pendingTeardownCount })}</p>
                </div>
                <div className="flex flex-wrap gap-2 pl-5">
                  <Button
                    type="button"
                    size="xs"
                    data-testid="byoa-retry-teardown"
                    disabled={isRetryingTeardown}
                    onClick={() => void retryPendingTeardowns()}
                  >
                    {isRetryingTeardown ? (
                      <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    ) : null}
                    {t(isRetryingTeardown ? "teardown.retrying" : "teardown.retryClose")}
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Attached context OR scoped-surface guidance (NO ungrounded chatbot!) */}
            <div
              ref={transcriptScrollRef}
              onScroll={(event) => {
                const el = event.currentTarget;
                const programmaticTop = programmaticScrollTopRef.current;
                programmaticScrollTopRef.current = null;
                if (el.scrollTop === programmaticTop) return;
                followTailRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 48;
              }}
              className="flex min-h-[140px] flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4"
            >
              {action && contextEnvelope ? (
                <section
                  data-testid="byoa-attached-context-card"
                  className="shrink-0 space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="default" className="text-[11px]">
                        {t(`actions.${action}`)}
                      </Badge>
                      <span className="text-muted-foreground">
                        {t(`context.kinds.${contextKind}`)}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {contextEnvelope.path}
                    </span>
                  </div>

                  {contextChips.length > 0 || contextEnvelope.subject.executionRedacted === true ? (
                    <div className="flex flex-wrap gap-1">
                      {contextChips.map((chip) => (
                        <span
                          key={chip}
                          className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                        >
                          {chip}
                        </span>
                      ))}
                      {contextEnvelope.subject.executionRedacted === true ? (
                        <span
                          data-testid="byoa-context-redacted-badge"
                          className="rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-foreground"
                        >
                          {t("context.redactedBadge")}
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {recommendedMcpTools.length > 0 ? (
                    <div className="space-y-1 pt-0.5">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        {t("context.mcpToolsLabel")}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {recommendedMcpTools.map((tool) => (
                          <code
                            key={tool}
                            className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                          >
                            {tool}
                          </code>
                        ))}
                      </div>
                      {draftScopeNote}
                    </div>
                  ) : null}
                </section>
              ) : (
                <section
                  data-testid="byoa-unattached-guidance"
                  className="shrink-0 space-y-2.5 rounded-lg border border-dashed border-border bg-muted/25 p-4 text-xs"
                >
                  <h3 className="text-sm font-semibold text-foreground">
                    {t("context.emptyTitle")}
                  </h3>
                  <p className="leading-relaxed text-muted-foreground">
                    {t("context.emptyDescription")}
                  </p>
                  <ul className="list-disc space-y-1.5 pl-4 text-muted-foreground">
                    <li>{t("context.surfaceQuery")}</li>
                    <li>{t("context.surfaceInvestigation")}</li>
                    <li>{t("context.surfaceTopology")}</li>
                  </ul>
                </section>
              )}

              {/* Transcript */}
              <div className="shrink-0 space-y-2.5" data-testid="byoa-transcript">
                {messages.map((message) => (
                  <TranscriptMessageCard
                    key={message.id}
                    message={message}
                    canInsertSql={canInsertSql}
                    isOnQueryWorkbench={onQueryWorkbench}
                    onInsertSql={insertSqlIntoWorksheet}
                    insertedProposalKeys={insertedProposalKeys}
                    markProposalInserted={markProposalInserted}
                  />
                ))}
              </div>

              {hasPendingApprovals ? (
                <div className="shrink-0 space-y-2" data-testid="byoa-approval-section">
                  {pendingApprovals.map((approval) => (
                    <ByoaApprovalCard
                      key={approval.approvalId}
                      approval={approval}
                      disabled={isCanceling || isSigningOut}
                      onResolve={(approvalId, decision, optionId) =>
                        void resolveApproval(approvalId, decision, optionId)
                      }
                    />
                  ))}
                </div>
              ) : null}
            </div>

            {/* Scoped Prompt Composer (only rendered when grounded context is attached) */}
            {action && contextEnvelope ? (
              <form
                onSubmit={(e) => void handlePromptSubmit(e)}
                className="shrink-0 space-y-2 border-t border-border bg-background/80 p-3"
              >
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPT_KEYS[action].map((chipKey) => {
                    const chipPrompt = t(`quickPrompts.${action}.${chipKey}`);
                    return (
                      <button
                        key={chipKey}
                        type="button"
                        disabled={composerBusy}
                        data-testid={`byoa-quick-prompt-${chipKey}`}
                        onClick={() => {
                          setDraftPrompt(chipPrompt);
                          promptInputRef.current?.focus();
                        }}
                        className="ch-interactive rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11px] text-foreground hover:border-primary/40 hover:bg-primary/10 disabled:opacity-50"
                      >
                        {chipPrompt}
                      </button>
                    );
                  })}
                </div>

                {!hasAvailableAdapter ? (
                  <p role="alert" className="text-xs text-destructive">
                    {t("composer.noAdapterAvailable")}
                  </p>
                ) : null}

                {turnErrorText ? (
                  <p role="alert" data-testid="byoa-turn-error" className="text-xs text-destructive">
                    {turnErrorText}
                  </p>
                ) : null}

                <div className="space-y-2">
                  <Textarea
                    ref={promptInputRef}
                    rows={2}
                    aria-label={t("composer.promptLabel")}
                    data-testid="byoa-prompt-input"
                    value={draftPrompt}
                    disabled={composerBusy || !hasAvailableAdapter}
                    onChange={(event) => setDraftPrompt(event.target.value)}
                    onKeyDown={handlePromptKeyDown}
                    placeholder={t("composer.promptPlaceholder")}
                    className="min-h-[60px] resize-none text-xs"
                  />
                  <div className="flex items-center justify-end gap-2">
                    {isStreaming || isStopping ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={isCanceling}
                        data-testid="byoa-stop-button"
                        onClick={() => void cancelTurn()}
                        className="gap-1.5"
                      >
                        {isCanceling ? (
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Square className="size-3 fill-current" aria-hidden="true" />
                        )}
                        {isCanceling ? t("composer.stopping") : t("composer.stop")}
                      </Button>
                    ) : (
                      <Button
                        type="submit"
                        size="sm"
                        data-testid="byoa-send-button"
                        disabled={!canSubmitPrompt || !hasAvailableAdapter}
                        className="gap-1.5"
                      >
                        <Send className="size-3.5" aria-hidden="true" />
                        {t("composer.send")}
                      </Button>
                    )}
                  </div>
                </div>
              </form>
            ) : null}
          </div>
        )}
      </aside>
    </>
  );
}
