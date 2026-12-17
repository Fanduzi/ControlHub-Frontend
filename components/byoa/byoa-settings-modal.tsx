"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Bot,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PanelTop,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { useByoaCopilot } from "@/components/byoa/byoa-copilot-provider";
import { ByoaInstallerCard } from "@/components/byoa/byoa-installer-card";
import { translateBridgeError } from "@/components/byoa/byoa-pairing-panel";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type {
  AiCustomApiConfig,
  AiCustomPreset,
  AiMascotStyle,
} from "@/lib/ai-assistant-prefs";
import {
  CUSTOM_LLM_PRESETS,
  extractEndpointOrigin,
  isCustomApiConfigReady,
  testCustomLlmConnection,
} from "@/lib/ai-custom-client";
import { cn } from "@/lib/utils";

type EngineTab = "local-agent" | "custom-api";

const MASCOT_OPTIONS: readonly {
  id: Exclude<AiMascotStyle, "topbar-only">;
  avatarSrc?: string;
}[] = [
  { id: "dot-capsule" },
  { id: "geo-dots" },
  { id: "shiba", avatarSrc: "/avatars/ip-as-logo/shiba.webp" },
  { id: "penguin", avatarSrc: "/avatars/ip-as-logo/penguin.webp" },
  { id: "particle-ring" },
  { id: "bot-default" },
];

function MascotPreviewGlyph({
  id,
  avatarSrc,
}: {
  id: Exclude<AiMascotStyle, "topbar-only">;
  avatarSrc?: string;
}) {
  if (avatarSrc) {
    return (
      <img
        src={avatarSrc}
        alt=""
        className="size-8 rounded-full object-cover ring-1 ring-border"
      />
    );
  }
  if (id === "dot-capsule") {
    return (
      <span className="inline-flex h-7 items-center gap-1 rounded-full bg-primary/15 px-2.5 text-primary">
        <span className="size-1.5 rounded-full bg-current" />
        <span className="size-1.5 rounded-full bg-current opacity-70" />
        <span className="size-1.5 rounded-full bg-current opacity-40" />
      </span>
    );
  }
  if (id === "geo-dots") {
    return (
      <span className="grid size-7 grid-cols-2 gap-1 rounded-lg bg-violet-500/15 p-1.5">
        <span className="rounded-full bg-violet-500" />
        <span className="rounded-full bg-indigo-400" />
        <span className="rounded-full bg-indigo-400" />
        <span className="rounded-full bg-violet-600" />
      </span>
    );
  }
  if (id === "particle-ring") {
    return (
      <span className="relative flex size-8 items-center justify-center rounded-full border-2 border-dashed border-violet-500/70 bg-violet-500/10 text-violet-600 dark:text-violet-300">
        <Sparkles className="size-3.5" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs">
      <Bot className="size-4" aria-hidden="true" />
    </span>
  );
}

const KNOWN_MCP_ERROR_CODES = new Set([
  "viewer_forbidden",
  "personal_token_forbidden",
  "mfa_enrollment_required",
  "mcp_binary_not_found",
  "https_required",
  "token_mint_failed",
]);

export function ByoaSettingsModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("aiAssistant.settings");
  const tAi = useTranslations("aiAssistant");
  const tByoa = useTranslations("byoa");
  const { identity } = useOperatorSession();
  const idPrefix = useId();
  const {
    engineMode,
    setEngineMode,
    mascotStyle,
    setMascotStyle,
    setFloatingPosition,
    codexEphemeral,
    setCodexEphemeral,
    connectionStatus,
    capabilities,
    rescanning,
    rescanCapabilities,
    mcpBusy,
    mcpErrorCode,
    enableRealtimeMcp,
    disableRealtimeMcp,
    turnStatus,
    customConfig,
    updateCustomConfig,
  } = useByoaCopilot();

  const [engineTab, setEngineTab] = useState<EngineTab>(engineMode);
  const [draftConfig, setDraftConfig] =
    useState<AiCustomApiConfig>(customConfig);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    { ok: true; model: string; latencyMs: number } | { ok: false; errorCode: string } | null
  >(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const keyOriginRef = useRef<string | null>(
    customConfig.apiKey.trim()
      ? extractEndpointOrigin(customConfig.baseUrl)
      : null,
  );
  const testAbortRef = useRef<AbortController | null>(null);
  const testRequestIdRef = useRef(0);

  const invalidateTest = useCallback(() => {
    testRequestIdRef.current += 1;
    testAbortRef.current?.abort();
    testAbortRef.current = null;
    setTesting(false);
    setTestResult(null);
    setSavedNotice(false);
  }, []);

  useEffect(() => {
    invalidateTest();
    setDraftConfig(customConfig);
    keyOriginRef.current = customConfig.apiKey.trim()
      ? extractEndpointOrigin(customConfig.baseUrl)
      : null;
  }, [customConfig, invalidateTest]);

  useEffect(() => {
    if (!open) {
      invalidateTest();
    } else {
      setEngineTab(engineMode);
    }
  }, [open, engineMode, invalidateTest]);

  useEffect(() => () => {
    testRequestIdRef.current += 1;
    testAbortRef.current?.abort();
    testAbortRef.current = null;
  }, []);

  const isConnected = connectionStatus === "connected";
  const isViewer = identity?.role === "viewer";
  const mcpBinaryMissing = capabilities?.mcpBinaryAvailable === false;
  const mcpToolCount =
    typeof capabilities?.mcpToolCount === "number" && capabilities.mcpToolCount > 0
      ? capabilities.mcpToolCount
      : 36;
  const mcpActionBusy =
    mcpBusy || turnStatus === "starting" || turnStatus === "streaming" || turnStatus === "canceling";
  const mcpErrorText = mcpErrorCode
    ? KNOWN_MCP_ERROR_CODES.has(mcpErrorCode)
      ? tAi(`mcp.errors.${mcpErrorCode}`)
      : translateBridgeError(tByoa, mcpErrorCode)
    : null;
  const mcpInlineHint = !capabilities?.mcpConfigured
    ? mcpBinaryMissing
      ? tAi("mcp.errors.mcp_binary_not_found")
      : isViewer
        ? tAi("mcp.errors.viewer_forbidden")
        : null
    : null;
  const availableAdapters = (capabilities?.adapters ?? []).filter(
    (a) => a.available,
  );
  const adapterSummary = availableAdapters
    .map((a) => (a.cliVersion ? `${a.id} ${a.cliVersion}` : a.id))
    .join(" / ");

  function handleSelectPreset(presetId: AiCustomPreset) {
    const found = CUSTOM_LLM_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    invalidateTest();
    setDraftConfig((prev) => {
      if (prev.preset === found.id) return prev;
      keyOriginRef.current = null;
      return {
        ...prev,
        preset: found.id,
        provider: found.provider,
        baseUrl: found.baseUrl,
        apiKey: "",
        model: found.defaultModel,
        useServerProxy: found.id === "ollama" ? false : prev.useServerProxy,
      };
    });
  }

  function handleBaseUrlChange(nextBaseUrl: string) {
    invalidateTest();
    const nextOrigin = extractEndpointOrigin(nextBaseUrl);
    const originChanged =
      keyOriginRef.current !== null && nextOrigin !== keyOriginRef.current;
    if (originChanged) {
      keyOriginRef.current = null;
    }
    setDraftConfig((prev) => ({
      ...prev,
      baseUrl: nextBaseUrl,
      ...(originChanged ? { apiKey: "" } : {}),
    }));
  }

  function handleApiKeyChange(nextApiKey: string) {
    invalidateTest();
    setDraftConfig((prev) => {
      keyOriginRef.current = nextApiKey.trim()
        ? extractEndpointOrigin(prev.baseUrl)
        : null;
      return {
        ...prev,
        apiKey: nextApiKey,
      };
    });
  }

  async function handleTestConnection() {
    if (!isCustomApiConfigReady(draftConfig)) return;
    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    const reqId = ++testRequestIdRef.current;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testCustomLlmConnection(draftConfig, {
        signal: controller.signal,
      });
      if (testRequestIdRef.current !== reqId || controller.signal.aborted) {
        return;
      }
      setTestResult(res);
    } finally {
      if (testRequestIdRef.current === reqId) {
        setTesting(false);
        if (testAbortRef.current === controller) {
          testAbortRef.current = null;
        }
      }
    }
  }

  function handleSaveCustomConfig() {
    if (!isCustomApiConfigReady(draftConfig)) return;
    updateCustomConfig(draftConfig);
    setEngineMode("custom-api");
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  }

  const proxyRequiresKeyWarning =
    draftConfig.useServerProxy && draftConfig.apiKey.trim().length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="byoa-settings-modal"
        className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <DialogHeader className="border-b border-border bg-muted/30 px-5 pt-5 pb-4 pr-11">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            {t("title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("description")}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Launcher Appearance Section */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-foreground">
                  {t("appearanceHeading")}
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  {t("appearanceDescription")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant={mascotStyle === "topbar-only" ? "secondary" : "outline"}
                  size="xs"
                  data-testid="byoa-mascot-topbar-only"
                  onClick={() =>
                    setMascotStyle(
                      mascotStyle === "topbar-only"
                        ? "bot-default"
                        : "topbar-only",
                    )
                  }
                  className="gap-1 text-[11px]"
                >
                  <PanelTop className="size-3" aria-hidden="true" />
                  {t("hideFloatingLauncher")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  data-testid="byoa-mascot-reset-pos"
                  onClick={() => setFloatingPosition(null)}
                  className="gap-1 text-[11px] text-muted-foreground"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  {t("resetPosition")}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {MASCOT_OPTIONS.map((option) => {
                const selected = mascotStyle === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`byoa-mascot-style-${option.id}`}
                    onClick={() => setMascotStyle(option.id)}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all hover:border-primary/50 hover:bg-primary/5",
                      selected
                        ? "border-primary bg-primary/10 ring-2 ring-primary/40"
                        : "border-border bg-card",
                    )}
                  >
                    <MascotPreviewGlyph
                      id={option.id}
                      avatarSrc={option.avatarSrc}
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                      {t(`mascots.${option.id}`)}
                    </span>
                    {selected ? (
                      <Check
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          {/* AI Engine Switcher Section */}
          <section className="space-y-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">
                {t("engineHeading")}
              </h3>
              <div
                role="tablist"
                aria-label={t("engineTabsAria")}
                className="inline-flex items-center gap-1 rounded-lg bg-muted/60 p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  id={`${idPrefix}-tab-local`}
                  aria-selected={engineTab === "local-agent"}
                  aria-controls={
                    engineTab === "local-agent"
                      ? `${idPrefix}-panel-local`
                      : undefined
                  }
                  data-testid="byoa-settings-tab-local"
                  onClick={() => setEngineTab("local-agent")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    engineTab === "local-agent"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Terminal className="size-3.5" aria-hidden="true" />
                  {t("tabs.localAgent")}
                </button>
                <button
                  type="button"
                  role="tab"
                  id={`${idPrefix}-tab-custom`}
                  aria-selected={engineTab === "custom-api"}
                  aria-controls={
                    engineTab === "custom-api"
                      ? `${idPrefix}-panel-custom`
                      : undefined
                  }
                  data-testid="byoa-settings-tab-custom"
                  onClick={() => setEngineTab("custom-api")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    engineTab === "custom-api"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <KeyRound className="size-3.5" aria-hidden="true" />
                  {t("tabs.customApi")}
                </button>
              </div>
            </div>

            {engineTab === "local-agent" ? (
              <div
                role="tabpanel"
                id={`${idPrefix}-panel-local`}
                aria-labelledby={`${idPrefix}-tab-local`}
                className="space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/25 p-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        isConnected
                          ? "bg-emerald-500"
                          : "bg-muted-foreground/50",
                      )}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p
                        data-testid="byoa-local-readiness"
                        className="truncate text-xs font-medium text-foreground"
                      >
                        {isConnected
                          ? t("localReady", {
                              adapters:
                                adapterSummary || t("noAdaptersDetected"),
                            })
                          : t("localNotConnected")}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {t("localReadinessHint")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {engineMode !== "local-agent" ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        data-testid="byoa-use-local-engine"
                        onClick={() => setEngineMode("local-agent")}
                        className="text-xs"
                      >
                        {t("useThisEngine")}
                      </Button>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        {t("activeEngineBadge")}
                      </Badge>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={rescanning}
                      data-testid="byoa-rescan-button"
                      onClick={() => void rescanCapabilities()}
                      className="gap-1 text-xs"
                    >
                      <RefreshCw
                        className={cn(
                          "size-3",
                          rescanning && "animate-spin",
                        )}
                        aria-hidden="true"
                      />
                      {t("rescanButton")}
                    </Button>
                  </div>
                </div>

                {!isConnected ? <ByoaInstallerCard compact /> : null}

                {isConnected ? (
                  <div
                    data-testid="byoa-settings-mcp-card"
                    className="space-y-2.5 rounded-xl border border-border bg-card p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-medium text-foreground">
                            {tAi("mcp.settingsTitle")}
                          </p>
                          <Badge
                            variant="outline"
                            data-testid="byoa-settings-mcp-badge"
                            className={cn(
                              "text-[10px]",
                              capabilities?.mcpConfigured
                                ? "border-[var(--status-success-border)] bg-[var(--status-success-subtle)] text-foreground"
                                : "border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] text-foreground",
                            )}
                          >
                            {capabilities?.mcpConfigured
                              ? tAi("mcp.readyWithCount", { count: mcpToolCount })
                              : tByoa("controls.mcpNotConfigured")}
                          </Badge>
                        </div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          {tAi("mcp.settingsDescription")}
                        </p>
                      </div>
                      <div className="shrink-0">
                        {capabilities?.mcpConfigured ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={mcpActionBusy}
                            data-testid="byoa-settings-mcp-disable"
                            onClick={() => void disableRealtimeMcp()}
                            className="gap-1 text-xs text-muted-foreground hover:text-destructive"
                          >
                            {mcpBusy ? (
                              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                            ) : null}
                            {tAi("mcp.disableButton")}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="xs"
                            disabled={mcpActionBusy || isViewer || mcpBinaryMissing}
                            data-testid="byoa-settings-mcp-enable"
                            onClick={() => void enableRealtimeMcp()}
                            className="gap-1 text-xs"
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
                      <p
                        data-testid="byoa-settings-mcp-hint"
                        className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300"
                      >
                        {mcpInlineHint}
                      </p>
                    ) : null}
                    {mcpErrorText ? (
                      <p
                        role="alert"
                        data-testid="byoa-settings-mcp-error"
                        className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] px-2.5 py-1.5 text-[11px] text-destructive"
                      >
                        {mcpErrorText}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-2 rounded-xl border border-border bg-card p-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-foreground">
                      {t("codexSidebarHeading")}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("codexSidebarDescription")}
                    </p>
                  </div>
                  <div
                    data-testid="byoa-codex-ephemeral-toggle"
                    className="grid grid-cols-2 gap-2"
                  >
                    <button
                      type="button"
                      aria-pressed={codexEphemeral}
                      data-testid="byoa-codex-ephemeral-true"
                      onClick={() => setCodexEphemeral(true)}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                        codexEphemeral
                          ? "border-primary bg-primary/10 font-medium text-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t("codexEphemeralHide")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={!codexEphemeral}
                      data-testid="byoa-codex-ephemeral-false"
                      onClick={() => setCodexEphemeral(false)}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                        !codexEphemeral
                          ? "border-primary bg-primary/10 font-medium text-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t("codexEphemeralKeep")}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                role="tabpanel"
                id={`${idPrefix}-panel-custom`}
                aria-labelledby={`${idPrefix}-tab-custom`}
                className="space-y-3"
              >
                <div className="flex flex-wrap gap-1.5">
                  {CUSTOM_LLM_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`ai-custom-preset-${preset.id}`}
                      aria-pressed={draftConfig.preset === preset.id}
                      onClick={() => handleSelectPreset(preset.id)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                        draftConfig.preset === preset.id
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t(`presets.${preset.id}`)}
                    </button>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor={`${idPrefix}-base-url`}
                      className="block text-xs font-medium text-foreground"
                    >
                      {t("baseUrlLabel")}
                    </label>
                    <Input
                      id={`${idPrefix}-base-url`}
                      data-testid="ai-custom-base-url"
                      value={draftConfig.baseUrl}
                      onChange={(e) => handleBaseUrlChange(e.target.value)}
                      placeholder="https://api.openai.com/v1"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor={`${idPrefix}-model`}
                      className="block text-xs font-medium text-foreground"
                    >
                      {t("modelLabel")}
                    </label>
                    <Input
                      id={`${idPrefix}-model`}
                      data-testid="ai-custom-model"
                      value={draftConfig.model}
                      onChange={(e) => {
                        invalidateTest();
                        setDraftConfig((prev) => ({
                          ...prev,
                          model: e.target.value,
                        }));
                      }}
                      placeholder="gpt-4o-mini"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${idPrefix}-api-key`}
                    className="block text-xs font-medium text-foreground"
                  >
                    {t("apiKeyLabel")}
                  </label>
                  <div className="relative">
                    <Input
                      id={`${idPrefix}-api-key`}
                      data-testid="ai-custom-api-key"
                      type={showKey ? "text" : "password"}
                      autoComplete="off"
                      spellCheck={false}
                      value={draftConfig.apiKey}
                      onChange={(e) => handleApiKeyChange(e.target.value)}
                      placeholder={t("apiKeyPlaceholder")}
                      className="h-8 pr-9 font-mono text-xs"
                    />
                    <button
                      type="button"
                      aria-label={showKey ? t("hideKey") : t("showKey")}
                      onClick={() => setShowKey((v) => !v)}
                      className="absolute inset-y-0 right-1.5 inline-flex items-center px-1 text-muted-foreground hover:text-foreground"
                    >
                      {showKey ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-muted/20 p-2.5 text-xs">
                  <input
                    type="checkbox"
                    data-testid="ai-custom-proxy-toggle"
                    checked={draftConfig.useServerProxy}
                    onChange={(e) => {
                      invalidateTest();
                      setDraftConfig((prev) => ({
                        ...prev,
                        useServerProxy: e.target.checked,
                      }));
                    }}
                    className="mt-0.5 rounded border-border"
                  />
                  <span className="space-y-0.5">
                    <span className="block font-medium text-foreground">
                      {t("corsProxyToggle")}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {t("corsProxyHint")}
                    </span>
                  </span>
                </label>

                {proxyRequiresKeyWarning ? (
                  <p
                    role="status"
                    data-testid="ai-custom-proxy-key-hint"
                    className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300"
                  >
                    {t("corsProxyRequiresKeyHint")}
                  </p>
                ) : null}

                {testResult ? (
                  <p
                    role={testResult.ok ? "status" : "alert"}
                    data-testid="ai-custom-test-result"
                    className={cn(
                      "rounded-md border px-2.5 py-1.5 text-xs",
                      testResult.ok
                        ? "border-[var(--status-success-border)] bg-[var(--status-success-subtle)] text-foreground"
                        : "border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] text-destructive",
                    )}
                  >
                    {testResult.ok
                      ? t("testSuccess", {
                          model: testResult.model,
                          ms: testResult.latencyMs,
                        })
                      : t(`customErrors.${testResult.errorCode}`)}
                  </p>
                ) : null}

                {savedNotice ? (
                  <p
                    role="status"
                    data-testid="ai-custom-saved"
                    className="inline-flex items-center gap-1.5 text-xs text-[var(--status-success)]"
                  >
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    {t("customSaved")}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={testing || !isCustomApiConfigReady(draftConfig)}
                    data-testid="ai-custom-test-button"
                    onClick={() => void handleTestConnection()}
                    className="gap-1.5 text-xs"
                  >
                    {testing ? (
                      <Loader2
                        className="size-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : null}
                    {t("testConnection")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!isCustomApiConfigReady(draftConfig)}
                    data-testid="ai-custom-save-button"
                    onClick={handleSaveCustomConfig}
                    className="gap-1.5 text-xs"
                  >
                    {t("saveAndUseCustom")}
                  </Button>
                </div>

                <p className="flex items-start gap-1.5 rounded-md bg-muted/40 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
                  <ShieldCheck
                    className="mt-0.5 size-3.5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span>{t("localStorageDisclaimer")}</span>
                </p>
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
