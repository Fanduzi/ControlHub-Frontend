"use client";

import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  Bot, Eye, History, KeyRound, Loader2, PanelRight, PictureInPicture2,
  RotateCcw, Send, Settings2, Sparkles, Square, Terminal, Trash2, Unplug, X, Zap,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { usePathname } from "@/lib/router";

import { byoaStatusDotClass, useByoaCopilot } from "@/components/byoa/byoa-copilot-provider";
import { ByoaPairingPanel, translateBridgeError } from "@/components/byoa/byoa-pairing-panel";
import { ByoaTranscript } from "@/components/byoa/byoa-transcript";
import { useOptionalEnvironment } from "@/components/providers/environment-provider";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useWalkthrough } from "@/components/walkthrough/walkthrough-provider";
import { WALKTHROUGH_GUIDES } from "@/components/walkthrough/walkthrough-registry";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { BridgeAction, BridgeEffortLevel } from "@/lib/agent-bridge-client";
import { isCustomApiConfigReady } from "@/lib/ai-custom-client";
import { resolvePageAiDescriptor } from "@/lib/ai-page-context";
import { cn } from "@/lib/utils";

const ByoaSettingsModalLazy = lazy(() =>
  import("@/components/byoa/byoa-settings-modal").then((mod) => ({
    default: mod.ByoaSettingsModal,
  })),
);

const QUICK_PROMPT_KEYS: Partial<Record<BridgeAction, readonly string[]>> = {
  query_assist: ["explain", "diagnose", "draftSql"],
  investigation_draft: ["correlate", "dependencies"],
  topology_qa: ["blastRadius", "spof"],
  incident_triage: ["triage", "draftPostmortem"],
};

const KNOWN_MCP_ERROR_CODES = new Set([
  "viewer_forbidden",
  "personal_token_forbidden",
  "mfa_enrollment_required",
  "mcp_binary_not_found",
  "https_required",
  "token_mint_failed",
]);

const EFFORT_LEVELS: readonly BridgeEffortLevel[] = ["low", "medium", "high", "xhigh"];

export function ByoaCopilotDrawer() {
  const t = useTranslations("byoa");
  const tAi = useTranslations("aiAssistant");
  const tWalkthrough = useTranslations("walkthrough");
  const locale = useLocale();
  const {
    open, setOpen, settingsOpen, setSettingsOpen, pairedBridgeUrl, connectionStatus, capabilities,
    mcpBusy, mcpErrorCode, enableRealtimeMcp, disableRealtimeMcp, action, contextEnvelope,
    selectedAdapter, setSelectedAdapter, selectedWorkspaceId, setSelectedWorkspaceId,
    selectedModel, setSelectedModel, selectedEffort, setSelectedEffort,
    engineMode, setEngineMode, layoutMode, setLayoutMode, customConfig,
    threads, activeThreadId, selectThread, deleteThread,
    draftPrompt, setDraftPrompt, turnStatus, streamReconnecting, turnErrorCode,
    messages, pendingApprovals, isOnQueryWorkbench, disconnect, sendTurn, sendCustomTurn, cancelTurn, resetSession,
  } = useByoaCopilot();

  const { identity } = useOperatorSession();
  const envContext = useOptionalEnvironment();
  const { startWalkthrough } = useWalkthrough();
  const pathname = usePathname() || "/overview";
  const onQueryWorkbench = isOnQueryWorkbench || pathname === "/query" || Boolean(pathname?.startsWith("/query/"));
  const isMobileViewport = useMediaQuery("(width < 64rem)", false);
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [walkthroughMenuOpen, setWalkthroughMenuOpen] = useState(false);

  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open || !mounted || isMobileViewport) return;
    const timer = window.setTimeout(() => setMounted(false), 260);
    return () => window.clearTimeout(timer);
  }, [open, mounted, isMobileViewport]);

  useEffect(() => {
    if (!open || isMobileViewport) return;
    const drawer = drawerRef.current;
    const active = document.activeElement;
    previousFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (document.querySelector('[data-testid="walkthrough-overlay"]')) return;
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      const current = document.activeElement;
      if (current && current !== document.body && !drawer?.contains(current)) return;
      const opener = previousFocusRef.current;
      if (opener?.isConnected && !opener.hasAttribute("disabled") && !opener.closest("[inert]")) opener.focus();
      else document.getElementById("topbar-byoa-toggle")?.focus();
    };
  }, [open, isMobileViewport, setOpen]);

  const pageDescriptor = useMemo(() => resolvePageAiDescriptor(pathname), [pathname]);
  const currentPageName = tAi(`pages.${pageDescriptor.pageKey}`);
  const currentEnvironmentName = useMemo(
    () =>
      envContext?.environments.find(
        (env) => env.id === envContext.currentEnvironmentId,
      )?.name ?? null,
    [envContext],
  );

  const isLocalMode = engineMode === "local-agent";
  const isCustomMode = engineMode === "custom-api";
  const isConnected = connectionStatus === "connected";
  const isCustomReady = isCustomApiConfigReady(customConfig);
  const isStreaming = turnStatus === "starting" || turnStatus === "streaming";
  const isCanceling = turnStatus === "canceling";
  const composerBusy = isStreaming || isCanceling;
  const canSubmitPrompt = !composerBusy && Boolean(draftPrompt.trim());
  const hasPendingApprovals = pendingApprovals.length > 0;
  const hasAvailableAdapter = Boolean(capabilities?.adapters.some((a) => a.available));
  const selectedAdapterInfo = useMemo(
    () => capabilities?.adapters.find((a) => a.id === selectedAdapter) ?? null,
    [capabilities?.adapters, selectedAdapter],
  );

  const turnErrorText = isCustomMode && turnErrorCode
    ? tAi(`settings.customErrors.${turnErrorCode}`)
    : translateBridgeError(t, turnErrorCode);

  const streamStatus = streamReconnecting ? "reconnecting" : turnStatus === "idle" ? connectionStatus : turnStatus;
  const statusKey = hasPendingApprovals ? "approvalRequired" : streamStatus;
  const lastStatus = messages.at(-1)?.status;
  const liveStatus = streamStatus === "connected" && (lastStatus === "completed" || lastStatus === "canceled") ? lastStatus : streamStatus;
  const announcement = liveStatus === "error" && turnErrorText ? turnErrorText : t(`status.${liveStatus}`);
  const dotStatus = hasPendingApprovals
    ? "approval"
    : isStreaming
      ? "streaming"
      : (isLocalMode ? isConnected : isCustomReady)
        ? "connected"
        : "idle";

  const showLocalComposer = isLocalMode && isConnected;
  const showCustomComposer = isCustomMode;
  const showComposer = showLocalComposer || showCustomComposer;
  const composerDisabled = isLocalMode ? !hasAvailableAdapter || mcpBusy : !isCustomReady;
  const isViewer = identity?.role === "viewer";
  const mcpBinaryMissing = capabilities?.mcpBinaryAvailable === false;
  const mcpToolCount =
    typeof capabilities?.mcpToolCount === "number" && capabilities.mcpToolCount > 0
      ? capabilities.mcpToolCount
      : null;
  const mcpErrorText = mcpErrorCode
    ? KNOWN_MCP_ERROR_CODES.has(mcpErrorCode)
      ? tAi(`mcp.errors.${mcpErrorCode}`)
      : translateBridgeError(t, mcpErrorCode)
    : null;
  const mcpInlineHint = !capabilities?.mcpConfigured
    ? mcpBinaryMissing
      ? tAi("mcp.errors.mcp_binary_not_found")
      : isViewer
        ? tAi("mcp.errors.viewer_forbidden")
        : null
    : null;
  const entityQuickPromptKeys =
    isLocalMode && action && action !== "console_assistant" && contextEnvelope
      ? QUICK_PROMPT_KEYS[action] ?? null
      : null;

  async function submitCurrentPrompt() {
    if (!canSubmitPrompt || composerDisabled) return;
    if (isCustomMode) {
      await sendCustomTurn(draftPrompt, {
        pathname,
        pageName: currentPageName,
        role: identity?.role,
        environmentName: currentEnvironmentName,
        locale,
      });
      return;
    }
    await sendTurn(draftPrompt, {
      pathname,
      pageTitle: currentPageName,
      environmentId: envContext?.currentEnvironmentId ?? null,
      environmentName: currentEnvironmentName,
    });
  }

  async function handlePromptSubmit(event: FormEvent) {
    event.preventDefault();
    await submitCurrentPrompt();
  }

  function handlePromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitCurrentPrompt();
    }
  }

  const drawerInner = (
    <>
      <header className="flex shrink-0 items-center justify-between gap-1.5 border-b border-border px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Bot className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="truncate font-heading text-sm font-semibold text-foreground">{t("drawerTitle")}</h2>
          <span data-testid="byoa-status-pill" className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            <span className={cn("size-1.5 rounded-full", byoaStatusDotClass(dotStatus))} aria-hidden="true" />
            {isCustomMode
              ? (isCustomReady ? tAi("customReadyStatus") : tAi("customUnconfiguredStatus"))
              : t(`status.${statusKey}`)}
          </span>
          <span className="sr-only" role="status" aria-live="polite" data-testid="byoa-status-live">{announcement}</span>
          <span className="sr-only" aria-live="polite" aria-relevant="additions" data-testid="byoa-approval-live">
            {pendingApprovals.map(({ approvalId }) => <span key={approvalId}>{t("status.approvalRequired")}</span>)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {/* History threads popover */}
          <Popover open={historyOpen} onOpenChange={setHistoryOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  title={tAi("header.historyTooltip", { count: threads.length })}
                  aria-label={tAi("header.historyTooltip", { count: threads.length })}
                  data-testid="byoa-history-toggle"
                  className="relative"
                />
              }
            >
              <History className="size-3.5" />
              {threads.length > 0 ? (
                <span
                  data-testid="byoa-history-count"
                  className="absolute -top-0.5 -right-0.5 inline-flex min-w-3.5 items-center justify-center rounded-full bg-primary px-1 font-mono text-[9px] font-semibold leading-3.5 text-primary-foreground"
                >
                  {threads.length}
                </span>
              ) : null}
            </PopoverTrigger>
            <PopoverContent align="end" side="bottom" sideOffset={6} className="w-72 p-2.5">
              <div className="mb-2 flex items-center justify-between border-b border-border pb-1.5">
                <span className="text-xs font-semibold text-foreground">
                  {tAi("header.historyTitle", { count: threads.length })}
                </span>
              </div>
              {threads.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {tAi("header.historyEmpty")}
                </p>
              ) : (
                <ul className="max-h-64 space-y-1 overflow-y-auto" data-testid="byoa-history-list">
                  {threads.map((thread) => (
                    <li
                      key={thread.id}
                      className={cn(
                        "flex items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-muted/60",
                        activeThreadId === thread.id && "bg-primary/10",
                      )}
                    >
                      <button
                        type="button"
                        data-testid={`byoa-history-item-${thread.id}`}
                        onClick={() => {
                          selectThread(thread.id);
                          setHistoryOpen(false);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium text-foreground"
                      >
                        <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                        <Badge variant="outline" className="shrink-0 px-1 py-0 text-[9px] font-normal text-muted-foreground">
                          {thread.engineMode === "local-agent"
                            ? tAi("header.engineBadgeLocal")
                            : tAi("header.engineBadgeCustom")}
                        </Badge>
                      </button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={tAi("header.deleteThread")}
                        data-testid={`byoa-history-delete-${thread.id}`}
                        onClick={() => deleteThread(thread.id)}
                        className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </PopoverContent>
          </Popover>

          {(isConnected || isCustomMode) && messages.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={t("controls.resetSession")}
              aria-label={t("controls.resetSession")}
              data-testid="byoa-reset-session"
              onClick={() => void resetSession()}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          ) : null}

          {!isMobileViewport ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={
                layoutMode === "docked"
                  ? tAi("header.switchToFloating")
                  : tAi("header.switchToDocked")
              }
              aria-label={
                layoutMode === "docked"
                  ? tAi("header.switchToFloating")
                  : tAi("header.switchToDocked")
              }
              data-testid="byoa-layout-toggle"
              onClick={() =>
                setLayoutMode(layoutMode === "docked" ? "floating" : "docked")
              }
            >
              {layoutMode === "docked" ? (
                <PictureInPicture2 className="size-3.5" />
              ) : (
                <PanelRight className="size-3.5" />
              )}
            </Button>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={tAi("header.settingsTooltip")}
            aria-label={tAi("header.settingsTooltip")}
            data-testid="byoa-settings-trigger"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 className="size-3.5" />
          </Button>

          {isLocalMode && isConnected ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="gap-1 text-xs text-muted-foreground hover:text-destructive"
              data-testid="byoa-disconnect-button"
              onClick={() => void disconnect()}
            >
              <Unplug className="size-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">{t("controls.disconnect")}</span>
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

      {/* Engine switch + Spotlight Walkthrough quick-launch strip */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-border bg-muted/20 px-3.5 py-2">
        <div
          className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
          role="group"
          aria-label={tAi("engineSwitchAria")}
        >
          <button
            type="button"
            data-testid="byoa-engine-local"
            aria-pressed={isLocalMode}
            onClick={() => setEngineMode("local-agent")}
            className={cn(
              "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
              isLocalMode
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Terminal className="size-3" aria-hidden="true" />
            {tAi("engines.localAgent")}
          </button>
          <button
            type="button"
            data-testid="byoa-engine-custom"
            aria-pressed={isCustomMode}
            onClick={() => setEngineMode("custom-api")}
            className={cn(
              "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
              isCustomMode
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <KeyRound className="size-3" aria-hidden="true" />
            {tAi("engines.customApi")}
          </button>
        </div>

        <Popover open={walkthroughMenuOpen} onOpenChange={setWalkthroughMenuOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-testid="byoa-walkthrough-menu-trigger"
                className="h-6 gap-1 border-violet-500/35 bg-violet-500/8 px-2 text-[11px] text-violet-700 hover:bg-violet-500/15 dark:text-violet-300"
              />
            }
          >
            <Sparkles className="size-3" aria-hidden="true" />
            {tAi("walkthroughQuickLaunch")}
          </PopoverTrigger>
          <PopoverContent align="end" side="bottom" sideOffset={6} className="w-72 p-2">
            <p className="mb-1.5 px-2 text-[11px] font-semibold text-muted-foreground">
              {tWalkthrough("menuHeading")}
            </p>
            <ul className="max-h-72 space-y-1 overflow-y-auto" data-testid="byoa-walkthrough-menu-list">
              {WALKTHROUGH_GUIDES.map((guide) => (
                <li key={guide.id}>
                  <button
                    type="button"
                    data-testid={`byoa-launch-walkthrough-${guide.id}`}
                    onClick={() => {
                      setWalkthroughMenuOpen(false);
                      if (
                        guide.id !== "setup-local-agent-bridge" &&
                        (isMobileViewport ||
                          (typeof window !== "undefined" &&
                            window.innerWidth < 1024))
                      ) {
                        setOpen(false);
                      }
                      startWalkthrough(guide.id);
                    }}
                    className="flex w-full items-start justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/70"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">
                        {tWalkthrough(guide.titleKey)}
                      </p>
                      <p className="line-clamp-1 text-[10px] text-muted-foreground">
                        {tWalkthrough(guide.summaryKey)}
                      </p>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      {tWalkthrough("stepsCount", { count: guide.steps.length })}
                    </Badge>
                  </button>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      </div>

      {isLocalMode && !isConnected ? (
        <ByoaPairingPanel />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          {isLocalMode ? (
            <div className="shrink-0 space-y-2 border-b border-border bg-muted/25 px-4 py-2.5">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">{t("controls.adapterLabel")}</span>
                  <select aria-label={t("controls.adapterLabel")} data-testid="byoa-adapter-select" value={selectedAdapter} disabled={composerBusy || mcpBusy} onChange={(e) => setSelectedAdapter(e.target.value)} className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60">
                    {(capabilities?.adapters ?? []).map((a) => (
                      <option key={a.id} value={a.id} disabled={!a.available}>
                        {a.available
                          ? (a.cliVersion ? `${a.displayName} (${a.cliVersion})` : a.displayName)
                          : t("controls.adapterUnavailable", { name: a.displayName })}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">{t("controls.workspaceLabel")}</span>
                  <select aria-label={t("controls.workspaceLabel")} data-testid="byoa-workspace-select" value={selectedWorkspaceId} disabled={composerBusy || mcpBusy || (capabilities?.workspaces.length ?? 0) === 0} onChange={(e) => setSelectedWorkspaceId(e.target.value)} className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60">
                    {(capabilities?.workspaces.length ?? 0) === 0 ? (
                      <option value="">{selectedAdapter === "codex" ? t("controls.workspaceSandboxOnly") : t("controls.workspaceScratchOnly")}</option>
                    ) : capabilities!.workspaces.map((ws) => <option key={ws.id} value={ws.id}>{ws.label}</option>)}
                  </select>
                </label>
              </div>

              {selectedAdapterInfo?.supportsModelSelection || selectedAdapterInfo?.supportsEffort ? (
                <div className="grid grid-cols-2 gap-2">
                  {selectedAdapterInfo?.supportsModelSelection ? (
                    (selectedAdapterInfo.availableModels?.length ?? 0) > 0 ? (
                      <label className="space-y-1">
                        <span className="block text-[11px] font-medium text-muted-foreground">{tAi("controls.modelLabel")}</span>
                        <select
                          aria-label={tAi("controls.modelLabel")}
                          data-testid="byoa-model-select"
                          value={selectedModel || selectedAdapterInfo.defaultModel || ""}
                          disabled={composerBusy || mcpBusy}
                          onChange={(e) => setSelectedModel(e.target.value)}
                          className="h-7 w-full rounded-md border border-input bg-background px-2 text-[11px] text-foreground disabled:opacity-60"
                        >
                          {selectedModel && !selectedAdapterInfo.availableModels!.includes(selectedModel) ? (
                            <option value={selectedModel}>{selectedModel}</option>
                          ) : null}
                          {selectedAdapterInfo.availableModels!.map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <label className="space-y-1">
                        <span className="block text-[11px] font-medium text-muted-foreground">{tAi("controls.modelLabel")}</span>
                        <input
                          type="text"
                          aria-label={tAi("controls.modelLabel")}
                          data-testid="byoa-model-input"
                          value={selectedModel}
                          disabled={composerBusy || mcpBusy}
                          spellCheck={false}
                          autoComplete="off"
                          placeholder={selectedAdapterInfo.defaultModel || tAi("controls.modelDefaultPlaceholder")}
                          onChange={(e) => setSelectedModel(e.target.value)}
                          className="h-7 w-full rounded-md border border-input bg-background px-2 font-mono text-[11px] text-foreground placeholder:font-sans placeholder:text-muted-foreground disabled:opacity-60"
                        />
                      </label>
                    )
                  ) : null}
                  {selectedAdapterInfo?.supportsEffort ? (
                    <label className="space-y-1">
                      <span className="block text-[11px] font-medium text-muted-foreground">{tAi("controls.effortLabel")}</span>
                      <select
                        aria-label={tAi("controls.effortLabel")}
                        data-testid="byoa-effort-select"
                        value={selectedEffort}
                        disabled={composerBusy || mcpBusy}
                        onChange={(e) => setSelectedEffort(e.target.value as BridgeEffortLevel | "")}
                        className="h-7 w-full rounded-md border border-input bg-background px-2 text-[11px] text-foreground disabled:opacity-60"
                      >
                        <option value="">{tAi("controls.effortDefault")}</option>
                        {EFFORT_LEVELS.map((lvl) => (
                          <option key={lvl} value={lvl}>{tAi(`controls.efforts.${lvl}`)}</option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="truncate font-mono text-muted-foreground">{pairedBridgeUrl}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" data-testid="byoa-mcp-badge" className={cn("text-[10px]", capabilities?.mcpConfigured ? "border-[var(--status-success-border)] bg-[var(--status-success-subtle)] text-foreground" : "border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] text-foreground")}>
                      {capabilities?.mcpConfigured
                        ? mcpToolCount
                          ? tAi("mcp.readyWithCount", { count: mcpToolCount })
                          : t("controls.mcpReady")
                        : t("controls.mcpNotConfigured")}
                    </Badge>
                    {capabilities?.mcpConfigured ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={mcpBusy || composerBusy}
                        data-testid="byoa-mcp-disable-button"
                        onClick={() => void disableRealtimeMcp()}
                        className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-destructive"
                      >
                        {mcpBusy ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : null}
                        {tAi("mcp.disableButton")}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={mcpBusy || composerBusy || isViewer || mcpBinaryMissing}
                        data-testid="byoa-mcp-enable-button"
                        onClick={() => void enableRealtimeMcp()}
                        className="h-5 gap-1 border-primary/40 bg-primary/8 px-2 text-[10px] font-medium text-primary hover:bg-primary/15"
                      >
                        {mcpBusy ? (
                          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Zap className="size-3" aria-hidden="true" />
                        )}
                        {mcpBusy ? tAi("mcp.enablingButton") : tAi("mcp.enableButton")}
                      </Button>
                    )}
                  </div>
                </div>
                {mcpInlineHint ? (
                  <p data-testid="byoa-mcp-hint" className="text-[11px] leading-snug text-amber-800 dark:text-amber-300">
                    {mcpInlineHint}
                  </p>
                ) : null}
                {mcpErrorText ? (
                  <p role="alert" data-testid="byoa-mcp-error" className="text-[11px] leading-snug text-destructive">
                    {mcpErrorText}
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/25 px-4 py-2 text-[11px]">
              <span className="truncate font-mono text-muted-foreground">
                {isCustomReady
                  ? `${customConfig.preset} · ${customConfig.model}`
                  : tAi("customConfigMissing")}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-testid="byoa-configure-custom-key-btn"
                onClick={() => setSettingsOpen(true)}
                className="h-6 gap-1 text-[11px]"
              >
                <KeyRound className="size-3" aria-hidden="true" />
                {tAi("configureKeyButton")}
              </Button>
            </div>
          )}

          <ByoaTranscript onQueryWorkbench={onQueryWorkbench} />

          {showComposer ? (
            <form onSubmit={(e) => void handlePromptSubmit(e)} className="shrink-0 space-y-2 border-t border-border bg-background/80 p-3">
              <div className="flex flex-wrap gap-1.5">
                {entityQuickPromptKeys && action
                  ? entityQuickPromptKeys.map((chipKey) => {
                      const chipPrompt = t(`quickPrompts.${action}.${chipKey}`);
                      return (
                        <button
                          key={chipKey}
                          type="button"
                          disabled={composerBusy || (isLocalMode && mcpBusy)}
                          data-testid={`byoa-quick-prompt-${chipKey}`}
                          onClick={() => { setDraftPrompt(chipPrompt); promptInputRef.current?.focus(); }}
                          className="ch-interactive rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11px] text-foreground hover:border-primary/40 hover:bg-primary/10 disabled:opacity-50"
                        >
                          {chipPrompt}
                        </button>
                      );
                    })
                  : pageDescriptor.starterPromptKeys.map((chipKey) => {
                      const chipPrompt = tAi(`starterPrompts.${chipKey}`);
                      return (
                        <button
                          key={chipKey}
                          type="button"
                          disabled={composerBusy || (isLocalMode && mcpBusy)}
                          data-testid={`byoa-page-starter-${chipKey}`}
                          onClick={() => { setDraftPrompt(chipPrompt); promptInputRef.current?.focus(); }}
                          className="ch-interactive rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11px] text-foreground hover:border-primary/40 hover:bg-primary/10 disabled:opacity-50"
                        >
                          {chipPrompt}
                        </button>
                      );
                    })}
              </div>

              {isLocalMode && !hasAvailableAdapter ? (
                <p role="alert" className="text-xs text-destructive">{t("composer.noAdapterAvailable")}</p>
              ) : null}
              {isCustomMode && !isCustomReady ? (
                <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
                  {tAi("customConfigurePromptHint")}
                </p>
              ) : null}
              {turnErrorText ? (
                <p role="alert" data-testid="byoa-turn-error" className="text-xs text-destructive">{turnErrorText}</p>
              ) : null}

              <div className="space-y-2">
                <Textarea
                  ref={promptInputRef} rows={2} aria-label={t("composer.promptLabel")} data-testid="byoa-prompt-input"
                  value={draftPrompt} disabled={composerBusy || composerDisabled}
                  onChange={(e) => setDraftPrompt(e.target.value)} onKeyDown={handlePromptKeyDown}
                  placeholder={t("composer.promptPlaceholder")} className="min-h-[60px] resize-none text-xs"
                />
                <div className="flex items-center justify-between gap-2">
                  <span
                    data-testid="byoa-current-page-pill"
                    className="inline-flex max-w-[60%] items-center gap-1.5 truncate rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                  >
                    <Eye className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {tAi("currentPageLabel", { page: currentPageName })}
                    </span>
                  </span>

                  {composerBusy ? (
                    <Button type="button" size="sm" variant="destructive" disabled={isCanceling} data-testid="byoa-stop-button" onClick={() => void cancelTurn()} className="gap-1.5">
                      {isCanceling ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Square className="size-3 fill-current" aria-hidden="true" />}
                      {isCanceling ? t("composer.stopping") : t("composer.stop")}
                    </Button>
                  ) : (
                    <Button type="submit" size="sm" data-testid="byoa-send-button" disabled={!canSubmitPrompt || composerDisabled} className="gap-1.5">
                      <Send className="size-3.5" aria-hidden="true" />
                      {t("composer.send")}
                    </Button>
                  )}
                </div>
              </div>
            </form>
          ) : (
            <div className="flex shrink-0 items-center justify-between border-t border-border bg-muted/20 px-3.5 py-2">
              <span
                data-testid="byoa-current-page-pill"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
              >
                <Eye className="size-3 shrink-0" aria-hidden="true" />
                <span>{tAi("currentPageLabel", { page: currentPageName })}</span>
              </span>
            </div>
          )}
        </div>
      )}

      {settingsOpen ? (
        <Suspense fallback={null}>
          <ByoaSettingsModalLazy
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
          />
        </Suspense>
      ) : null}
    </>
  );

  if (isMobileViewport) {
    return (
      <Sheet open={open} onOpenChange={(nextOpen, details) => {
        if (!nextOpen && details.reason === "escape-key" && (details.event as globalThis.KeyboardEvent | undefined)?.isComposing) {
          details.cancel();
          return;
        }
        setOpen(nextOpen);
      }}>
        <SheetContent
          side="right" showCloseButton={false} aria-label={t("drawerAriaLabel")}
          data-testid="byoa-copilot-drawer" data-connection-status={connectionStatus}
          data-layout-mode="mobile"
          data-state={open ? "open" : "closed"} data-byoa-modal-open={open ? "true" : undefined}
          style={{ width: "min(440px, 100vw)", maxWidth: "100vw" }}
          className="gap-0 bg-card p-0 text-card-foreground"
        >
          {drawerInner}
        </SheetContent>
      </Sheet>
    );
  }

  if (!mounted) return null;

  const isFloating = layoutMode === "floating";

  return (
    <aside
      ref={drawerRef} role={open ? "complementary" : undefined} aria-label={t("drawerAriaLabel")}
      aria-hidden={!open || undefined} inert={!open || undefined}
      data-testid="byoa-copilot-drawer" data-connection-status={connectionStatus}
      data-layout-mode={layoutMode}
      data-state={open ? "open" : "closed"}
      className={cn(
        "fixed z-40 flex flex-col bg-card text-card-foreground shadow-2xl transition-[opacity,transform] duration-[var(--motion-spatial)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none dark:shadow-black/60",
        isFloating
          ? "right-4 bottom-4 top-20 z-50 w-[400px] xl:w-[440px] overflow-hidden rounded-2xl border border-border ring-1 ring-foreground/10"
          : "inset-y-0 right-0 top-16 w-[380px] xl:w-[440px] border-l border-border",
        !open && "pointer-events-none translate-x-4 opacity-0",
      )}
    >
      {drawerInner}
    </aside>
  );
}
