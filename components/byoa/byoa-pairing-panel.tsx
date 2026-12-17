"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Eye, EyeOff, Loader2, PlugZap, Terminal } from "lucide-react";
import { useTranslations } from "use-intl";

import { useByoaCopilot } from "@/components/byoa/byoa-copilot-provider";
import { ByoaInstallerCard } from "@/components/byoa/byoa-installer-card";
import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BRIDGE_ACTION_ALLOWED_MCP_TOOLS, normalizeBridgeErrorCode, normalizeLoopbackBridgeUrl, resolveSafeBrowserOrigin } from "@/lib/agent-bridge-client";
import { DEFAULT_MCP_TOKEN_PLACEHOLDER, resolveConfiguredControlHubMcpUrl } from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

const shellSingleQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

function buildBridgeSetupSnippet(origin: string): string {
  return [
    `export CONTROLHUB_MCP_URL=${shellSingleQuote(resolveConfiguredControlHubMcpUrl())}`,
    `export CONTROLHUB_PERSONAL_TOKEN=${shellSingleQuote(DEFAULT_MCP_TOKEN_PLACEHOLDER)}`,
    `controlhub-agent-bridge --allow-origin ${shellSingleQuote(origin)} --workspace /path/to/your-repo`,
  ].join("\n");
}

export function useTemporaryCopied(durationMs = 1800) {
  const [copied, setCopied] = useState(false);
  async function copy(text: string) {
    if (await copyToClipboard(text)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), durationMs);
    }
  }
  return { copied, copy };
}

export function translateBridgeError(t: ReturnType<typeof useTranslations<"byoa">>, code: string | null): string | null {
  if (!code) return null;
  if (code === "no_adapter_available") return t("composer.noAdapterAvailable");
  if (code === "session_expired") return t("errors.session_expired");
  return t(`errors.${normalizeBridgeErrorCode(code)}`);
}

export function resolveContextKind(envelope: { kind: string; subject: Record<string, unknown> } | null): string | undefined {
  return envelope?.kind === "query_error" && !envelope.subject.errorCode ? "query_worksheet" : envelope?.kind;
}

export function ByoaPairingPanel() {
  const t = useTranslations("byoa");
  const tAi = useTranslations("aiAssistant");
  const { pairedBridgeUrl, connectionStatus, connectionErrorCode, action, contextEnvelope, pair } = useByoaCopilot();
  const [bridgeUrl, setBridgeUrl] = useState(pairedBridgeUrl);
  const [pairingCode, setPairingCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [manualOpen, setManualOpen] = useState(true);
  const [setupOpen, setSetupOpen] = useState(false);
  const setupCopy = useTemporaryCopied();

  const isPairing = connectionStatus === "pairing";
  const normalizedUrl = useMemo(() => normalizeLoopbackBridgeUrl(bridgeUrl), [bridgeUrl]);
  const urlInvalid = bridgeUrl.trim().length > 0 && normalizedUrl === null;
  const setupSnippet = useMemo(() => buildBridgeSetupSnippet(resolveSafeBrowserOrigin() ?? "http://localhost:3000"), []);
  const connectionErrorText = translateBridgeError(t, connectionErrorCode);
  const showDraftScopeNote = Boolean(action && BRIDGE_ACTION_ALLOWED_MCP_TOOLS[action].includes("save_investigation_draft"));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!normalizedUrl || !pairingCode.trim() || isPairing) return;
    const result = await pair(bridgeUrl, pairingCode);
    if (result.ok) { setPairingCode(""); setShowCode(false); }
  }

  return (
    <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">{t("pairing.heading")}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">{t("pairing.description")}</p>
      </div>

      {action && contextEnvelope ? (
        <div data-testid="byoa-attached-context-card" className="space-y-1.5 rounded-lg border border-border bg-muted/35 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="secondary" className="text-[11px]">{t(`actions.${action}`)}</Badge>
            <span className="font-mono text-[11px] text-muted-foreground">{contextEnvelope.path}</span>
          </div>
          <p className="text-muted-foreground">{t(`context.kinds.${resolveContextKind(contextEnvelope)}`)}</p>
          {showDraftScopeNote ? <p className="text-[11px] leading-relaxed text-muted-foreground">{t("context.draftScopeNote")}</p> : null}
        </div>
      ) : null}

      <ByoaInstallerCard />

      <div className="rounded-lg border border-border bg-background">
        <button
          type="button"
          aria-expanded={manualOpen}
          data-testid="byoa-manual-pair-toggle"
          onClick={() => setManualOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/40"
        >
          <span>{tAi("installer.manualPairingToggle")}</span>
          {manualOpen ? (
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
          )}
        </button>

        <CollapsibleMotion open={manualOpen}>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 border-t border-border p-3">
            <div className="space-y-1.5">
              <label htmlFor="byoa-bridge-url" className="block text-xs font-medium text-foreground">{t("pairing.bridgeUrlLabel")}</label>
              <Input
                id="byoa-bridge-url" data-testid="byoa-bridge-url-input" type="url" inputMode="url"
                autoComplete="off" spellCheck={false} value={bridgeUrl} onChange={(e) => setBridgeUrl(e.target.value)}
                placeholder={t("pairing.bridgeUrlPlaceholder")} disabled={isPairing} aria-invalid={urlInvalid || undefined}
                className={cn("font-mono text-xs", urlInvalid && "border-destructive focus-visible:ring-destructive/40")}
              />
              {urlInvalid ? <p role="alert" data-testid="byoa-bridge-url-error" className="text-xs text-destructive">{t("pairing.bridgeUrlInvalid")}</p> : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="byoa-pairing-code" className="block text-xs font-medium text-foreground">{t("pairing.codeLabel")}</label>
              <div className="relative">
                <Input
                  id="byoa-pairing-code" data-testid="byoa-pairing-code-input" type={showCode ? "text" : "password"}
                  autoComplete="off" spellCheck={false} value={pairingCode} onChange={(e) => setPairingCode(e.target.value)}
                  placeholder={t("pairing.codePlaceholder")} className="pr-9 font-mono text-xs"
                />
                <button
                  type="button" aria-label={showCode ? t("pairing.hideCode") : t("pairing.showCode")} onClick={() => setShowCode((v) => !v)}
                  className="absolute inset-y-0 right-1.5 inline-flex items-center px-1 text-muted-foreground hover:text-foreground"
                >
                  {showCode ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </div>
            </div>

            {connectionErrorText ? (
              <p role="alert" data-testid="byoa-pairing-error" className="ch-arrival rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] px-2.5 py-2 text-xs text-destructive">
                {connectionErrorText}
              </p>
            ) : null}

            <Button type="submit" size="sm" className="w-full gap-1.5" data-testid="byoa-connect-button" disabled={!normalizedUrl || !pairingCode.trim() || isPairing}>
              {isPairing ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <PlugZap className="size-3.5" aria-hidden="true" />}
              {isPairing ? t("pairing.connecting") : t("pairing.connect")}
            </Button>
          </form>
        </CollapsibleMotion>
      </div>

      <div className="rounded-lg border border-border bg-muted/25">
        <button
          type="button" aria-expanded={setupOpen} data-testid="byoa-setup-toggle" onClick={() => setSetupOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/40"
        >
          <span className="inline-flex items-center gap-1.5">
            <Terminal className="size-3.5 text-muted-foreground" aria-hidden="true" />
            {t("pairing.setupToggle")}
          </span>
          {setupOpen ? <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}
        </button>
        <CollapsibleMotion open={setupOpen}>
          <div className="space-y-2 border-t border-border p-3">
            <div className="flex justify-end">
              <Button type="button" size="xs" variant="outline" className="gap-1 text-[11px]" onClick={() => void setupCopy.copy(setupSnippet)}>
                {setupCopy.copied ? <Check className="size-3 text-[var(--status-success)]" /> : <Copy className="size-3" />}
                {setupCopy.copied ? t("pairing.setupCopied") : t("pairing.setupCopy")}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground"><code>{setupSnippet}</code></pre>
            <p className="text-[11px] leading-relaxed text-muted-foreground">{t("pairing.setupSafariNote")}</p>
          </div>
        </CollapsibleMotion>
      </div>
    </div>
  );
}
