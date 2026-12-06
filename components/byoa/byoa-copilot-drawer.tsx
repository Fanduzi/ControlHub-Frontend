"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Bot, Loader2, RotateCcw, Send, Square, Unplug, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";

import { byoaStatusDotClass, useByoaCopilot } from "@/components/byoa/byoa-copilot-provider";
import { ByoaPairingPanel, translateBridgeError } from "@/components/byoa/byoa-pairing-panel";
import { ByoaTranscript } from "@/components/byoa/byoa-transcript";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import type { BridgeAction } from "@/lib/agent-bridge-client";
import { cn } from "@/lib/utils";

const QUICK_PROMPT_KEYS: Record<BridgeAction, readonly string[]> = {
  query_assist: ["explain", "diagnose", "draftSql"],
  investigation_draft: ["correlate", "dependencies"],
  topology_qa: ["blastRadius", "spof"],
};

export function ByoaCopilotDrawer() {
  const t = useTranslations("byoa");
  const {
    open, setOpen, pairedBridgeUrl, connectionStatus, capabilities, action, contextEnvelope,
    selectedAdapter, setSelectedAdapter, selectedWorkspaceId, setSelectedWorkspaceId,
    draftPrompt, setDraftPrompt, turnStatus, streamReconnecting, turnErrorCode,
    messages, pendingApprovals, isOnQueryWorkbench, disconnect, sendTurn, cancelTurn, resetSession,
  } = useByoaCopilot();

  const pathname = usePathname();
  const onQueryWorkbench = isOnQueryWorkbench || pathname === "/query" || Boolean(pathname?.startsWith("/query/"));
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(width < 64rem)");
    const update = () => setIsMobileViewport(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (open || !mounted || isMobileViewport) return;
    const timer = window.setTimeout(() => setMounted(false), 180);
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

  const isConnected = connectionStatus === "connected";
  const isStreaming = turnStatus === "starting" || turnStatus === "streaming";
  const isCanceling = turnStatus === "canceling";
  const composerBusy = isStreaming || isCanceling;
  const canSubmitPrompt = !composerBusy && Boolean(draftPrompt.trim());
  const hasPendingApprovals = pendingApprovals.length > 0;
  const hasAvailableAdapter = Boolean(capabilities?.adapters.some((a) => a.available));
  const turnErrorText = translateBridgeError(t, turnErrorCode);

  const streamStatus = streamReconnecting ? "reconnecting" : turnStatus === "idle" ? connectionStatus : turnStatus;
  const statusKey = hasPendingApprovals ? "approvalRequired" : streamStatus;
  const lastStatus = messages.at(-1)?.status;
  const liveStatus = streamStatus === "connected" && (lastStatus === "completed" || lastStatus === "canceled") ? lastStatus : streamStatus;
  const announcement = liveStatus === "error" && turnErrorText ? turnErrorText : t(`status.${liveStatus}`);
  const dotStatus = hasPendingApprovals ? "approval" : isStreaming ? "streaming" : isConnected ? "connected" : "idle";

  async function handlePromptSubmit(event: FormEvent) {
    event.preventDefault();
    if (canSubmitPrompt) await sendTurn(draftPrompt);
  }

  function handlePromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canSubmitPrompt) void sendTurn(draftPrompt);
    }
  }

  const drawerInner = (
    <>
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Bot className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="truncate font-heading text-sm font-semibold text-foreground">{t("drawerTitle")}</h2>
          <span data-testid="byoa-status-pill" className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            <span className={cn("size-1.5 rounded-full", byoaStatusDotClass(dotStatus))} aria-hidden="true" />
            {t(`status.${statusKey}`)}
          </span>
          <span className="sr-only" role="status" aria-live="polite" data-testid="byoa-status-live">{announcement}</span>
          <span className="sr-only" aria-live="polite" aria-relevant="additions" data-testid="byoa-approval-live">
            {pendingApprovals.map(({ approvalId }) => <span key={approvalId}>{t("status.approvalRequired")}</span>)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isConnected && messages.length > 0 ? (
            <Button type="button" variant="ghost" size="icon-sm" title={t("controls.resetSession")} aria-label={t("controls.resetSession")} data-testid="byoa-reset-session" onClick={() => void resetSession()}>
              <RotateCcw className="size-3.5" />
            </Button>
          ) : null}
          {isConnected ? (
            <Button type="button" variant="ghost" size="xs" className="gap-1 text-xs text-muted-foreground hover:text-destructive" data-testid="byoa-disconnect-button" onClick={() => void disconnect()}>
              <Unplug className="size-3.5" aria-hidden="true" />
              {t("controls.disconnect")}
            </Button>
          ) : null}
          <Button ref={closeButtonRef} type="button" variant="ghost" size="icon-sm" aria-label={t("closeDrawer")} id="byoa-drawer-close" data-testid="byoa-drawer-close" onClick={() => setOpen(false)}>
            <X className="size-4" />
          </Button>
        </div>
      </header>

      {!isConnected ? (
        <ByoaPairingPanel />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          <div className="shrink-0 space-y-2 border-b border-border bg-muted/25 px-4 py-2.5">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">{t("controls.adapterLabel")}</span>
                <select aria-label={t("controls.adapterLabel")} data-testid="byoa-adapter-select" value={selectedAdapter} disabled={isStreaming} onChange={(e) => setSelectedAdapter(e.target.value)} className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60">
                  {(capabilities?.adapters ?? []).map((a) => (
                    <option key={a.id} value={a.id} disabled={!a.available}>
                      {a.available ? a.displayName : t("controls.adapterUnavailable", { name: a.displayName })}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-muted-foreground">{t("controls.workspaceLabel")}</span>
                <select aria-label={t("controls.workspaceLabel")} data-testid="byoa-workspace-select" value={selectedWorkspaceId} disabled={isStreaming || (capabilities?.workspaces.length ?? 0) === 0} onChange={(e) => setSelectedWorkspaceId(e.target.value)} className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60">
                  {(capabilities?.workspaces.length ?? 0) === 0 ? (
                    <option value="">{selectedAdapter === "codex" ? t("controls.workspaceSandboxOnly") : t("controls.workspaceScratchOnly")}</option>
                  ) : capabilities!.workspaces.map((ws) => <option key={ws.id} value={ws.id}>{ws.label}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="truncate font-mono text-muted-foreground">{pairedBridgeUrl}</span>
              <Badge variant="outline" data-testid="byoa-mcp-badge" className={cn("text-[10px]", capabilities?.mcpConfigured ? "border-[var(--status-success-border)] bg-[var(--status-success-subtle)] text-foreground" : "border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] text-foreground")}>
                {capabilities?.mcpConfigured ? t("controls.mcpReady") : t("controls.mcpNotConfigured")}
              </Badge>
            </div>
          </div>

          <ByoaTranscript onQueryWorkbench={onQueryWorkbench} />

          {action && contextEnvelope ? (
            <form onSubmit={(e) => void handlePromptSubmit(e)} className="shrink-0 space-y-2 border-t border-border bg-background/80 p-3">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPT_KEYS[action].map((chipKey) => {
                  const chipPrompt = t(`quickPrompts.${action}.${chipKey}`);
                  return (
                    <button key={chipKey} type="button" disabled={composerBusy} data-testid={`byoa-quick-prompt-${chipKey}`} onClick={() => { setDraftPrompt(chipPrompt); promptInputRef.current?.focus(); }} className="ch-interactive rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11px] text-foreground hover:border-primary/40 hover:bg-primary/10 disabled:opacity-50">
                      {chipPrompt}
                    </button>
                  );
                })}
              </div>
              {!hasAvailableAdapter ? <p role="alert" className="text-xs text-destructive">{t("composer.noAdapterAvailable")}</p> : null}
              {turnErrorText ? <p role="alert" data-testid="byoa-turn-error" className="text-xs text-destructive">{turnErrorText}</p> : null}
              <div className="space-y-2">
                <Textarea
                  ref={promptInputRef} rows={2} aria-label={t("composer.promptLabel")} data-testid="byoa-prompt-input"
                  value={draftPrompt} disabled={composerBusy || !hasAvailableAdapter}
                  onChange={(e) => setDraftPrompt(e.target.value)} onKeyDown={handlePromptKeyDown}
                  placeholder={t("composer.promptPlaceholder")} className="min-h-[60px] resize-none text-xs"
                />
                <div className="flex items-center justify-end gap-2">
                  {composerBusy ? (
                    <Button type="button" size="sm" variant="destructive" disabled={isCanceling} data-testid="byoa-stop-button" onClick={() => void cancelTurn()} className="gap-1.5">
                      {isCanceling ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Square className="size-3 fill-current" aria-hidden="true" />}
                      {isCanceling ? t("composer.stopping") : t("composer.stop")}
                    </Button>
                  ) : (
                    <Button type="submit" size="sm" data-testid="byoa-send-button" disabled={!canSubmitPrompt || !hasAvailableAdapter} className="gap-1.5">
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

  return (
    <aside
      ref={drawerRef} role={open ? "complementary" : undefined} aria-label={t("drawerAriaLabel")}
      aria-hidden={!open || undefined} inert={!open || undefined}
      data-testid="byoa-copilot-drawer" data-connection-status={connectionStatus} data-state={open ? "open" : "closed"}
      className={cn(
        "fixed inset-y-0 right-0 top-16 z-40 flex w-[380px] xl:w-[440px] flex-col border-l border-border bg-card text-card-foreground shadow-2xl transition-[opacity,transform] duration-[var(--motion-spatial)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none dark:shadow-black/60",
        !open && "pointer-events-none translate-x-4 opacity-0",
      )}
    >
      {drawerInner}
    </aside>
  );
}
