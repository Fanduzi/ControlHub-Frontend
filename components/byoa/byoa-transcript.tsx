"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowUpRight, Bot, Check, ChevronDown, ChevronRight, Copy, Database, FileCode2, GitPullRequestArrow, Loader2, Sparkles } from "lucide-react";
import { useTranslations } from "use-intl";

import { ByoaApprovalCard } from "@/components/byoa/byoa-approval-card";
import {
  useByoaCopilot, type ByoaTranscriptMessage, type QueryInsertHandler, type QueryInsertResult, type QueryLocalBinding,
} from "@/components/byoa/byoa-copilot-provider";
import { resolveContextKind, translateBridgeError, useTemporaryCopied } from "@/components/byoa/byoa-pairing-panel";
import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useWalkthrough } from "@/components/walkthrough/walkthrough-provider";
import { getWalkthroughGuide } from "@/components/walkthrough/walkthrough-registry";
import { BRIDGE_ACTION_ALLOWED_MCP_TOOLS, filterBridgeMcpTools } from "@/lib/agent-bridge-client";
import type { AgentContextEnvelopeV1 } from "@/lib/agent-context";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { parseAssistantActionChips } from "@/lib/ai-custom-client";
import { extractSqlDraftBlocks, extractSqlProposals, type ByoaSqlDialect } from "@/lib/byoa-sql-extract";
import { savePendingChangeSql, savePendingQuerySql } from "@/lib/byoa-sql-handoff";
import { useRouter } from "@/lib/router";
import { cn } from "@/lib/utils";

const toSqlDialect = (engine?: string | null): ByoaSqlDialect =>
  engine === "mysql" || engine === "tidb" || engine === "postgresql" || engine === "clickhouse" ? engine : "generic";

function summarizeContextChips(envelope: AgentContextEnvelopeV1, t: ReturnType<typeof useTranslations<"byoa">>): string[] {
  const s = envelope.subject;
  const pairs: Array<[string, unknown]> = [
    ["target", s.targetId], ["engine", s.engine], ["db", s.database], ["schema", s.schema],
    ["error", s.errorCode], ["exec", s.executionId], ["service", s.serviceId], ["run", s.runId],
    ["root", s.rootResourceId], ["node", s.focusedNodeId], ["env", s.environmentId ?? envelope.environment?.id], ["depth", s.depth],
  ];
  return pairs.filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => `${t(`context.chips.${k}`)}: ${String(v)}`);
}

const INSERT_ERROR_KEY: Record<Exclude<QueryInsertResult, { ok: true }>["reason"], string> = {
  limit: "sqlProposal.limitReached", capacity: "sqlProposal.capacityReached",
  unavailable: "sqlProposal.unavailable", target_mismatch: "sqlProposal.targetMismatch",
};

const CUSTOM_ERROR_CODES = new Set([
  "missing_config",
  "cors_or_network",
  "ai_proxy_ssrf_blocked",
  "ai_proxy_auth_failed",
  "ai_proxy_upstream_error",
  "validation_failed",
  "upstream_error",
]);

function SqlProposalCard({
  sql, queryBinding, canInsertSql, isOnQueryWorkbench, onInsert,
}: {
  sql: string; queryBinding: QueryLocalBinding | null; canInsertSql: boolean;
  isOnQueryWorkbench: boolean; onInsert: QueryInsertHandler;
}) {
  const t = useTranslations("byoa");
  const [inserted, setInserted] = useState(false);
  const [insertError, setInsertError] = useState<Exclude<QueryInsertResult, { ok: true }>["reason"] | null>(null);
  const sqlCopy = useTemporaryCopied();
  const helperKey = canInsertSql ? "sqlProposal.insertHelper" : isOnQueryWorkbench ? "sqlProposal.sqlWorksheetRequired" : "sqlProposal.openWorkbenchHint";

  function handleInsert() {
    if (inserted) return;
    if (!queryBinding) { setInsertError("target_mismatch"); return; }
    const result = onInsert({ ...queryBinding, sql });
    if (result.ok) { setInsertError(null); setInserted(true); } else { setInsertError(result.reason); }
  }

  return (
    <div data-testid="byoa-sql-proposal-card" className="mt-2 overflow-hidden rounded-lg border border-border bg-background/90">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-2.5 py-1.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <FileCode2 className="size-3.5 text-primary" aria-hidden="true" />
          {t("sqlProposal.badge")}
        </span>
        <Button type="button" variant="ghost" size="xs" className="h-6 gap-1 px-1.5 text-[11px]" onClick={() => void sqlCopy.copy(sql)}>
          {sqlCopy.copied ? <Check className="size-3 text-[var(--status-success)]" /> : <Copy className="size-3" />}
          {sqlCopy.copied ? t("sqlProposal.copied") : t("sqlProposal.copyButton")}
        </Button>
      </div>
      <pre className="max-h-44 overflow-auto px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground"><code>{sql}</code></pre>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/25 px-2.5 py-2">
        <span className="text-[11px] text-muted-foreground">{t(helperKey)}</span>
        <Button type="button" size="xs" variant="outline" disabled={!canInsertSql || inserted} data-testid="byoa-insert-sql-button" onClick={handleInsert} className="gap-1.5">
          {inserted ? <Check className="size-3 text-[var(--status-success)]" aria-hidden="true" /> : null}
          {inserted ? t("sqlProposal.inserted") : t("sqlProposal.insertButton")}
        </Button>
      </div>
      {insertError ? (
        <p role="alert" data-testid="byoa-sql-insert-error" className="border-t border-border bg-[var(--status-warning-subtle)] px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
          {t(INSERT_ERROR_KEY[insertError])}
        </p>
      ) : null}
    </div>
  );
}

function TranscriptMessageCard({
  message, canInsertSql, isOnQueryWorkbench, hasQueryWorkbenchHandler, operatorScope, onInsertSql, onInsertQuerySql, onDismissMobileDrawer,
}: {
  message: ByoaTranscriptMessage; canInsertSql: boolean; isOnQueryWorkbench: boolean;
  hasQueryWorkbenchHandler: boolean; operatorScope: string | null; onInsertSql: QueryInsertHandler;
  onInsertQuerySql: (sql: string, queryBinding?: QueryLocalBinding | null) => QueryInsertResult; onDismissMobileDrawer: () => void;
}) {
  const t = useTranslations("byoa");
  const tAi = useTranslations("aiAssistant");
  const router = useRouter();
  const { startWalkthrough } = useWalkthrough();
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [workbenchInserted, setWorkbenchInserted] = useState(false);
  const [workbenchError, setWorkbenchError] = useState<
    Exclude<QueryInsertResult, { ok: true }>["reason"] | "handoff_failed" | null
  >(null);
  const { queryBinding } = message;

  const parsedContent = useMemo(
    () =>
      message.role === "assistant"
        ? parseAssistantActionChips(message.content)
        : { cleanText: message.content, chips: [], sqlDrafts: [] },
    [message.content, message.role],
  );
  const sqlProposals = useMemo(
    () => (message.role === "assistant" && queryBinding !== undefined ? extractSqlProposals(parsedContent.cleanText, toSqlDialect(queryBinding?.engine)) : []),
    [parsedContent.cleanText, message.role, queryBinding],
  );
  const sqlDraftBlocks = useMemo(
    () =>
      message.role === "assistant"
        ? extractSqlDraftBlocks(parsedContent.cleanText, {
            dialect: toSqlDialect(queryBinding?.engine),
            extraSqlDrafts: parsedContent.sqlDrafts,
          })
        : [],
    [parsedContent.cleanText, parsedContent.sqlDrafts, message.role, queryBinding],
  );
  const tagOnlySqlPreviews = useMemo(
    () =>
      parsedContent.sqlDrafts.filter(
        (sql) => !parsedContent.cleanText.includes(sql) && !sqlProposals.includes(sql),
      ),
    [parsedContent.cleanText, parsedContent.sqlDrafts, sqlProposals],
  );
  const firstReadOnlySql = sqlDraftBlocks.find((b) => b.kind === "readonly")?.sql ?? null;
  const firstChangeSql =
    sqlDraftBlocks.find((b) => b.kind === "change")?.sql ??
    sqlDraftBlocks[0]?.sql ??
    null;

  function handleSendToWorkbench(sql: string) {
    if (queryBinding !== undefined) {
      if (!queryBinding) {
        setWorkbenchError("target_mismatch");
        return;
      }
      if (hasQueryWorkbenchHandler) {
        const result = onInsertSql({ ...queryBinding, sql });
        if (result.ok) {
          setWorkbenchError(null);
          setWorkbenchInserted(true);
        } else {
          setWorkbenchError(result.reason);
        }
        return;
      }
      if (!savePendingQuerySql(sql, operatorScope, queryBinding)) {
        setWorkbenchError("handoff_failed");
        return;
      }
      setWorkbenchError(null);
      router.push("/query");
      return;
    }

    if (hasQueryWorkbenchHandler) {
      const result = onInsertQuerySql(sql);
      if (result.ok) {
        setWorkbenchError(null);
        setWorkbenchInserted(true);
      } else {
        setWorkbenchError(result.reason);
      }
      return;
    }
    if (!savePendingQuerySql(sql, operatorScope)) {
      setWorkbenchError("handoff_failed");
      return;
    }
    setWorkbenchError(null);
    router.push("/query");
  }

  function handleDraftChange(sql: string) {
    if (!savePendingChangeSql(sql, operatorScope)) {
      setWorkbenchError("handoff_failed");
      return;
    }
    setWorkbenchError(null);
    router.push("/changes?newChange=1");
  }

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[88%] rounded-xl border border-primary/20 bg-primary/10 px-3 py-2 text-sm text-foreground">
          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">{t("transcript.you")}</p>
          <p className="whitespace-pre-wrap break-words leading-relaxed">{message.content}</p>
        </div>
      </div>
    );
  }

  const errorText = message.errorCode
    ? CUSTOM_ERROR_CODES.has(message.errorCode)
      ? tAi(`settings.customErrors.${message.errorCode}`)
      : translateBridgeError(t, message.errorCode)
    : null;

  return (
    <div data-testid="byoa-assistant-message" className="space-y-2 rounded-xl border border-border bg-muted/30 p-3 text-sm text-foreground">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <Bot className="size-3.5 text-primary" aria-hidden="true" />
          {t("transcript.assistant")}
        </span>
        {message.status === "streaming" ? <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
          : message.status === "canceled" ? <Badge variant="outline" className="text-[10px]">{t("transcript.statusCanceled")}</Badge>
          : message.status === "failed" ? <Badge variant="outline" className="border-destructive/40 text-[10px] text-destructive">{t("transcript.statusFailed")}</Badge> : null}
      </div>

      {message.reasoning ? (
        <div className="rounded-md border border-border/80 bg-background/60">
          <button type="button" aria-expanded={reasoningOpen} onClick={() => setReasoningOpen((v) => !v)} className="flex w-full items-center gap-1.5 px-2 py-1 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground">
            {reasoningOpen ? <ChevronDown className="size-3" aria-hidden="true" /> : <ChevronRight className="size-3" aria-hidden="true" />}
            {t("transcript.reasoningToggle")}
          </button>
          <CollapsibleMotion open={reasoningOpen}>
            <p className="border-t border-border/60 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">{message.reasoning}</p>
          </CollapsibleMotion>
        </div>
      ) : null}

      {message.toolCalls && message.toolCalls.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" data-testid="byoa-tool-calls">
          {message.toolCalls.map((tool) => (
            <span
              key={tool.toolCallId} data-testid={`byoa-tool-pill-${tool.toolCallId}`} data-tool-status={tool.status}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]",
                tool.status === "running" && "border-primary/35 bg-primary/8 text-foreground",
                tool.status === "completed" && "border-[var(--status-success-border)] bg-[var(--status-success-subtle)] text-foreground",
                tool.status === "failed" && "border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] text-destructive",
              )}
            >
              {tool.status === "running" ? <Loader2 className="size-3 animate-spin text-primary" aria-hidden="true" />
                : tool.status === "completed" ? <Check className="size-3 text-[var(--status-success)]" aria-hidden="true" />
                : <AlertCircle className="size-3 text-destructive" aria-hidden="true" />}
              <span className="font-mono">{tool.title || tool.name}</span>
              <span className="text-[10px] text-muted-foreground">
                {tool.status === "running" ? tool.progressMessage || t("transcript.toolRunning")
                  : tool.status === "completed" ? tool.summary || t("transcript.toolCompleted")
                  : tool.summary || t("transcript.toolFailed")}
              </span>
            </span>
          ))}
        </div>
      ) : null}

      {parsedContent.cleanText ? <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{parsedContent.cleanText}</div> : null}

      {parsedContent.chips.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-1" data-testid="byoa-action-chips">
          {parsedContent.chips.map((chip) => {
            if (chip.type === "walkthrough") {
              const guide = getWalkthroughGuide(chip.guideId);
              const stepCount = guide?.steps.length ?? 0;
              return (
                <button
                  key={`walkthrough:${chip.guideId}`}
                  type="button"
                  data-testid={`byoa-action-chip-walkthrough-${chip.guideId}`}
                  onClick={() => {
                    if (
                      chip.guideId !== "setup-local-agent-bridge" &&
                      typeof window !== "undefined" &&
                      window.innerWidth < 1024
                    ) {
                      onDismissMobileDrawer();
                    }
                    startWalkthrough(chip.guideId);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 bg-violet-500/12 px-2.5 py-1 text-[11px] font-medium text-violet-700 transition-colors hover:bg-violet-500/20 dark:text-violet-300"
                >
                  <Sparkles className="size-3 shrink-0" aria-hidden="true" />
                  <span>
                    {stepCount > 0
                      ? tAi("actionChips.walkthroughWithSteps", { label: chip.label, steps: stepCount })
                      : chip.label}
                  </span>
                </button>
              );
            }
            return (
              <button
                key={`navigate:${chip.path}`}
                type="button"
                data-testid="byoa-action-chip-navigate"
                onClick={() => router.push(chip.path)}
                className="inline-flex items-center gap-1 rounded-full border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
              >
                <span>{chip.label}</span>
                <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      ) : null}

      {errorText ? <p role="alert" className="text-xs text-destructive">{errorText}</p> : null}

      {tagOnlySqlPreviews.map((sql) => (
        <div
          key={`${message.id}:tag:${sql}`}
          data-testid="byoa-sql-draft-card"
          className="overflow-hidden rounded-lg border border-border bg-background/90"
        >
          <div className="flex items-center gap-1.5 border-b border-border bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <FileCode2 className="size-3.5 text-primary" aria-hidden="true" />
            {t("sqlProposal.badge")}
          </div>
          <pre className="max-h-40 overflow-auto px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground"><code>{sql}</code></pre>
        </div>
      ))}

      {sqlProposals.map((sql) => (
        <SqlProposalCard
          key={`${message.id}:${sql}`} sql={sql} queryBinding={queryBinding ?? null}
          canInsertSql={canInsertSql && Boolean(queryBinding)} isOnQueryWorkbench={isOnQueryWorkbench} onInsert={onInsertSql}
        />
      ))}

      {firstReadOnlySql || firstChangeSql ? (
        <div className="space-y-1.5 pt-1" data-testid="byoa-sql-handoff-actions">
          <div className="flex flex-wrap items-center gap-1.5">
            {firstReadOnlySql ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="byoa-insert-sql-workbench"
                onClick={() => handleSendToWorkbench(firstReadOnlySql)}
                className="h-6 gap-1 border-primary/35 bg-primary/8 px-2 text-[11px] font-medium text-primary hover:bg-primary/15"
              >
                {workbenchInserted ? (
                  <Check className="size-3 text-[var(--status-success)]" aria-hidden="true" />
                ) : (
                  <Database className="size-3" aria-hidden="true" />
                )}
                {workbenchInserted
                  ? tAi("sqlHandoff.insertedWorkbench")
                  : tAi("sqlHandoff.insertWorkbench")}
              </Button>
            ) : null}
            {firstChangeSql ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="byoa-draft-change-sql"
                onClick={() => handleDraftChange(firstChangeSql)}
                className="h-6 gap-1 border-amber-500/35 bg-amber-500/8 px-2 text-[11px] font-medium text-amber-800 hover:bg-amber-500/15 dark:text-amber-300"
              >
                <GitPullRequestArrow className="size-3" aria-hidden="true" />
                {tAi("sqlHandoff.draftChange")}
              </Button>
            ) : null}
          </div>
          {workbenchError ? (
            <p role="alert" data-testid="byoa-sql-workbench-error" className="text-[11px] text-amber-800 dark:text-amber-300">
              {workbenchError === "handoff_failed"
                ? tAi("sqlHandoff.saveFailed")
                : t(INSERT_ERROR_KEY[workbenchError])}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ByoaTranscript({ onQueryWorkbench }: { onQueryWorkbench: boolean }) {
  const t = useTranslations("byoa");
  const tAi = useTranslations("aiAssistant");
  const { identity } = useOperatorSession();
  const operatorScope = deriveOperatorStorageScope(identity);
  const { open, setOpen, engineMode, action, contextEnvelope, messages, pendingApprovals, turnStatus, isOnQueryWorkbench: hasQueryWorkbenchHandler, canInsertSql, insertSqlIntoWorksheet, insertQuerySql, resolveApproval } = useByoaCopilot();
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const last = messages.at(-1);
  const scrollTick = `${messages.length}:${last?.content.length ?? 0}:${last?.reasoning?.length ?? 0}:${last?.toolCalls?.length ?? 0}:${pendingApprovals.length}`;

  useEffect(() => {
    const el = scrollRef.current;
    if (open && el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [open, scrollTick]);

  const contextChips = contextEnvelope ? summarizeContextChips(contextEnvelope, t) : [];
  const allowedTools = action ? BRIDGE_ACTION_ALLOWED_MCP_TOOLS[action] : [];
  const filteredTools = action ? filterBridgeMcpTools(action, contextEnvelope?.recommendedMcpTools ?? []) : [];
  const recommendedMcpTools = filteredTools.length > 0 ? filteredTools : allowedTools;

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => { const el = e.currentTarget; nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 48; }}
      className="flex min-h-[140px] flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4"
    >
      {action && contextEnvelope && action !== "console_assistant" ? (
        <section data-testid="byoa-attached-context-card" className="shrink-0 space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Badge variant="default" className="text-[11px]">{t(`actions.${action}`)}</Badge>
              <span className="text-muted-foreground">{t(`context.kinds.${resolveContextKind(contextEnvelope)}`)}</span>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">{contextEnvelope.path}</span>
          </div>
          {contextChips.length > 0 || contextEnvelope.subject.executionRedacted === true ? (
            <div className="flex flex-wrap gap-1">
              {contextChips.map((chip) => (
                <span key={chip} className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground">{chip}</span>
              ))}
              {contextEnvelope.subject.executionRedacted === true ? (
                <span data-testid="byoa-context-redacted-badge" className="rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                  {t("context.redactedBadge")}
                </span>
              ) : null}
            </div>
          ) : null}
          {recommendedMcpTools.length > 0 ? (
            <div className="space-y-1 pt-0.5">
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t("context.mcpToolsLabel")}</p>
              <div className="flex flex-wrap gap-1">
                {recommendedMcpTools.map((tool) => <code key={tool} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{tool}</code>)}
              </div>
              {allowedTools.includes("save_investigation_draft") ? <p className="text-[11px] leading-relaxed text-muted-foreground">{t("context.draftScopeNote")}</p> : null}
            </div>
          ) : null}
        </section>
      ) : engineMode === "local-agent" && messages.length === 0 ? (
        <section data-testid="byoa-local-welcome" className="shrink-0 space-y-2 rounded-lg border border-dashed border-primary/30 bg-primary/5 p-4 text-xs">
          <h3 className="text-sm font-semibold text-foreground">{tAi("localWelcomeTitle")}</h3>
          <p className="leading-relaxed text-muted-foreground">{tAi("localWelcomeDescription")}</p>
        </section>
      ) : engineMode === "custom-api" && messages.length === 0 ? (
        <section data-testid="byoa-custom-welcome" className="shrink-0 space-y-2 rounded-lg border border-dashed border-primary/30 bg-primary/5 p-4 text-xs">
          <h3 className="text-sm font-semibold text-foreground">{tAi("customWelcomeTitle")}</h3>
          <p className="leading-relaxed text-muted-foreground">{tAi("customWelcomeDescription")}</p>
        </section>
      ) : null}

      <div className="shrink-0 space-y-2.5" data-testid="byoa-transcript">
        {messages.map((message) => (
          <TranscriptMessageCard
            key={message.id}
            message={message}
            canInsertSql={canInsertSql}
            isOnQueryWorkbench={onQueryWorkbench}
            hasQueryWorkbenchHandler={hasQueryWorkbenchHandler}
            operatorScope={operatorScope}
            onInsertSql={insertSqlIntoWorksheet}
            onInsertQuerySql={insertQuerySql}
            onDismissMobileDrawer={() => setOpen(false)}
          />
        ))}
      </div>

      {pendingApprovals.length > 0 ? (
        <div className="shrink-0 space-y-2" data-testid="byoa-approval-section">
          {pendingApprovals.map((approval) => (
            <ByoaApprovalCard key={approval.approvalId} approval={approval} disabled={turnStatus === "canceling"} onResolve={(id, decision, optionId) => void resolveApproval(id, decision, optionId)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
