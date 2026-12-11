"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import {
  AGENT_CONTEXT_SCHEMA_V1,
  containsSecretLikePattern,
} from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import type { IncidentSeverity } from "@/types/incident";

export const DEFAULT_INCIDENT_MCP_TOOLS: readonly string[] = [
  "get_incident",
  "traverse_topology",
  "get_deployment_investigation",
  "dry_run_runbook",
  "save_postmortem_draft",
];

export type IncidentHandoffContextInput = {
  incidentKey: string;
  title: string;
  severity: IncidentSeverity | (string & {});
  serviceName?: string | null;
  environmentName?: string | null;
  blastRadiusCount?: number | null;
  suggestedRunbookSlugs?: readonly string[];
  incidentId?: number | null;
  environmentId?: number | null;
  origin?: string | null;
  recommendedMcpTools?: readonly string[];
};

export type IncidentAgentContextSubject = {
  incidentKey: string;
  title: string;
  severity: string;
  incidentId?: number;
  serviceName?: string;
  environmentName?: string;
  blastRadiusCount?: number;
  suggestedRunbookSlugs?: string[];
};

export type IncidentAgentContextEnvelopeV1 = {
  schema: typeof AGENT_CONTEXT_SCHEMA_V1;
  kind: "incident";
  origin?: string;
  path: string;
  environment?: { id: number };
  subject: IncidentAgentContextSubject;
  recommendedMcpTools: string[];
};

export type IncidentAgentHandoffCardProps = IncidentHandoffContextInput & {
  onOpenBridgeDrawer?: (
    envelope: IncidentAgentContextEnvelopeV1,
    promptSnippet: string,
  ) => void;
  defaultEnvelopeExpanded?: boolean;
  className?: string;
  testId?: string;
};

type CopyFeedback = {
  target: "pack" | "json";
  status: "copied" | "error";
  key: string;
};

const SAFE_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function sanitizeTextField(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || containsSecretLikePattern(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function normalizeOrigin(value: string | null | undefined): string | undefined {
  const trimmed = sanitizeTextField(value);
  if (!trimmed || trimmed === "null") return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    if (parsed.origin === "null") return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

function normalizePositiveInt(value: number | null | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    return undefined;
  }
  return value;
}

function normalizeNonNegativeInt(value: number | null | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.trunc(value);
}

function sanitizeRunbookSlugs(slugs?: readonly string[]): string[] {
  if (!slugs || slugs.length === 0) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of slugs) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (
      trimmed.length > 0 &&
      SAFE_SLUG_RE.test(trimmed) &&
      !containsSecretLikePattern(trimmed) &&
      !seen.has(trimmed)
    ) {
      seen.add(trimmed);
      clean.push(trimmed);
    }
  }
  return clean;
}

function sanitizeSeverity(raw: string): string {
  const normalized = sanitizeTextField(raw)?.toLowerCase();
  if (!normalized || !SAFE_SLUG_RE.test(normalized)) return "p3";
  return normalized;
}

/**
 * Builds a Zero-Trust sanitized `controlhub.agent-context/v1` JSON handoff
 * envelope for SRE incident triage via `controlhub-mcp`.
 */
export function buildIncidentAgentContextEnvelope(
  input: IncidentHandoffContextInput,
): IncidentAgentContextEnvelopeV1 {
  const incidentId = normalizePositiveInt(input.incidentId);
  const environmentId = normalizePositiveInt(input.environmentId);
  const origin = normalizeOrigin(input.origin);
  const incidentKey = sanitizeTextField(input.incidentKey) ?? "INC-UNKNOWN";
  const title = sanitizeTextField(input.title) ?? incidentKey;
  const severity = sanitizeSeverity(input.severity);
  const serviceName = sanitizeTextField(input.serviceName);
  const environmentName = sanitizeTextField(input.environmentName);
  const blastRadiusCount = normalizeNonNegativeInt(input.blastRadiusCount);
  const suggestedRunbookSlugs = sanitizeRunbookSlugs(
    input.suggestedRunbookSlugs,
  );
  const recommendedMcpTools = (
    input.recommendedMcpTools && input.recommendedMcpTools.length > 0
      ? input.recommendedMcpTools
      : DEFAULT_INCIDENT_MCP_TOOLS
  ).filter((tool) => SAFE_SLUG_RE.test(tool));

  const subject: IncidentAgentContextSubject = {
    incidentKey,
    title,
    severity,
    ...(incidentId !== undefined ? { incidentId } : {}),
    ...(serviceName ? { serviceName } : {}),
    ...(environmentName ? { environmentName } : {}),
    ...(blastRadiusCount !== undefined ? { blastRadiusCount } : {}),
    ...(suggestedRunbookSlugs.length > 0 ? { suggestedRunbookSlugs } : {}),
  };

  return {
    schema: AGENT_CONTEXT_SCHEMA_V1,
    kind: "incident",
    ...(origin ? { origin } : {}),
    path: incidentId !== undefined ? `/incidents/${incidentId}` : "/incidents",
    ...(environmentId !== undefined ? { environment: { id: environmentId } } : {}),
    subject,
    recommendedMcpTools:
      recommendedMcpTools.length > 0
        ? [...recommendedMcpTools]
        : [...DEFAULT_INCIDENT_MCP_TOOLS],
  };
}

/**
 * Builds a concise, read-only `controlhub-mcp` SRE triage prompt snippet aligned
 * with ControlHub's Zero-Trust governance boundaries.
 */
export function buildIncidentSrePromptSnippet(
  envelope: IncidentAgentContextEnvelopeV1,
  locale?: string,
): string {
  const isChinese =
    typeof locale === "string" && locale.toLowerCase().startsWith("zh");
  const { subject } = envelope;
  const scopeParts = [
    subject.serviceName,
    subject.environmentName,
  ].filter(Boolean);
  const scopeText = scopeParts.length > 0 ? ` (${scopeParts.join(" / ")})` : "";
  const blastText =
    subject.blastRadiusCount !== undefined
      ? isChinese
        ? `，当前影响面 ${subject.blastRadiusCount} 项`
        : `, blast radius ${subject.blastRadiusCount}`
      : "";
  const runbookText =
    subject.suggestedRunbookSlugs && subject.suggestedRunbookSlugs.length > 0
      ? isChinese
        ? `仅对建议编排 [${subject.suggestedRunbookSlugs.join(", ")}] 执行只读 Dry-Run 预演。`
        : `Run read-only dry-runs only for suggested runbooks [${subject.suggestedRunbookSlugs.join(", ")}].`
      : "";

  if (isChinese) {
    return [
      `请通过 \`controlhub-mcp\` 只读协查事故 ${subject.incidentKey}（${subject.severity.toUpperCase()}）“${subject.title}”${scopeText}${blastText}。`,
      `调用 \`${envelope.recommendedMcpTools.join("`, `")}\` 关联依赖拓扑、近 24 小时变更/发布与封网状态。${runbookText}`,
      "严守零信任边界：绝不请求凭据/DSN，不执行变更或审批；仅可将复盘结论保存为个人草稿，由人类操作员在控制台复核采纳。",
    ].join(" ");
  }

  return [
    `Triage incident ${subject.incidentKey} (${subject.severity.toUpperCase()}) "${subject.title}"${scopeText}${blastText} via \`controlhub-mcp\`.`,
    `Use \`${envelope.recommendedMcpTools.join("`, `")}\` to correlate topology impact, recent 24h deployments/changes, and freeze posture. ${runbookText}`.trim(),
    "Zero-Trust boundary: read-only inspection only, never request credentials/DSNs, never execute or approve mutations; save findings only as a private postmortem draft for human Console review.",
  ].join(" ");
}

/** Formats the combined prompt snippet + fenced `controlhub.agent-context/v1` JSON payload. */
export function formatIncidentHandoffPayload(
  envelope: IncidentAgentContextEnvelopeV1,
  promptSnippet: string,
): string {
  return `${promptSnippet}\n\n\`\`\`json\n${JSON.stringify(envelope, null, 2)}\n\`\`\``;
}

const SEVERITY_STYLES: Record<string, string> = {
  p1: "border-destructive/50 bg-destructive/15 text-destructive",
  p2: "border-orange-500/50 bg-orange-500/15 text-orange-700 dark:text-orange-300",
  p3: "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300",
  p4: "border-border bg-muted text-muted-foreground",
};

/**
 * Restrained BYOA SRE handoff card for an Incident.
 * Emits a sanitized `controlhub.agent-context/v1` JSON envelope + recommended
 * `controlhub-mcp` read-only prompt snippet with Zero-Trust security guardrails.
 */
export function IncidentAgentHandoffCard({
  incidentKey,
  title,
  severity,
  serviceName,
  environmentName,
  blastRadiusCount,
  suggestedRunbookSlugs,
  incidentId,
  environmentId,
  origin,
  recommendedMcpTools,
  onOpenBridgeDrawer,
  defaultEnvelopeExpanded = false,
  className,
  testId = "incident-agent-handoff-card",
}: IncidentAgentHandoffCardProps) {
  const t = useTranslations("ops.incidentHandoff");
  const locale = useLocale();

  const [envelopeExpanded, setEnvelopeExpanded] = useState(
    defaultEnvelopeExpanded,
  );
  const [feedback, setFeedback] = useState<CopyFeedback | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const envelope = useMemo(
    () =>
      buildIncidentAgentContextEnvelope({
        incidentKey,
        title,
        severity,
        serviceName,
        environmentName,
        blastRadiusCount,
        suggestedRunbookSlugs,
        incidentId,
        environmentId,
        origin,
        recommendedMcpTools,
      }),
    [
      incidentKey,
      title,
      severity,
      serviceName,
      environmentName,
      blastRadiusCount,
      suggestedRunbookSlugs,
      incidentId,
      environmentId,
      origin,
      recommendedMcpTools,
    ],
  );

  const promptSnippet = useMemo(
    () => buildIncidentSrePromptSnippet(envelope, locale),
    [envelope, locale],
  );

  const envelopeJson = useMemo(
    () => JSON.stringify(envelope, null, 2),
    [envelope],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy(target: "pack" | "json") {
    const copyKey = envelopeJson;
    const text =
      target === "pack"
        ? formatIncidentHandoffPayload(envelope, promptSnippet)
        : envelopeJson;

    const ok = await copyToClipboard(text);
    if (!mountedRef.current) return;

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    setFeedback({ target, status: ok ? "copied" : "error", key: copyKey });
    if (ok) {
      timerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        setFeedback((current) => (current?.key === copyKey ? null : current));
        timerRef.current = null;
      }, 2000);
    }
  }

  const activeFeedback =
    feedback && feedback.key === envelopeJson ? feedback : null;
  const normalizedSeverity = envelope.subject.severity;
  const severityStyle =
    SEVERITY_STYLES[normalizedSeverity] ?? SEVERITY_STYLES.p4;
  const packCopied =
    activeFeedback?.target === "pack" && activeFeedback.status === "copied";
  const packError =
    activeFeedback?.target === "pack" && activeFeedback.status === "error";
  const jsonCopied =
    activeFeedback?.target === "json" && activeFeedback.status === "copied";
  const jsonError =
    activeFeedback?.target === "json" && activeFeedback.status === "error";

  const liveAnnouncement =
    activeFeedback?.status === "copied"
      ? t("copiedAnnouncement")
      : activeFeedback?.status === "error"
        ? t("copyFailedAnnouncement")
        : "";

  return (
    <section
      data-testid={testId}
      data-incident-key={envelope.subject.incidentKey}
      aria-label={t("title")}
      className={cn(
        "space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-2xs",
        className,
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Bot
              className="size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <h3 className="text-sm font-semibold text-foreground">
              {t("title")}
            </h3>
            <span className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
              {envelope.subject.incidentKey}
            </span>
            <span
              data-severity={normalizedSeverity}
              className={cn(
                "inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase",
                severityStyle,
              )}
            >
              {normalizedSeverity.toUpperCase()}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{t("subtitle")}</p>
        </div>

        <span
          data-testid="incident-handoff-guardrail"
          className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
        >
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t("guardrailBadge")}</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {envelope.subject.serviceName ? (
          <span
            data-testid="incident-handoff-service"
            className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-foreground"
          >
            <span className="text-muted-foreground">{t("serviceLabel")}:</span>
            <span className="font-mono font-medium">
              {envelope.subject.serviceName}
            </span>
          </span>
        ) : null}

        {envelope.subject.environmentName ? (
          <span
            data-testid="incident-handoff-environment"
            className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-foreground"
          >
            <span className="text-muted-foreground">
              {t("environmentLabel")}:
            </span>
            <span className="font-mono font-medium">
              {envelope.subject.environmentName}
            </span>
          </span>
        ) : null}

        {envelope.subject.blastRadiusCount !== undefined ? (
          <span
            data-testid="incident-handoff-blast-radius"
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-amber-800 dark:text-amber-300"
          >
            <span>{t("blastRadiusLabel")}:</span>
            <span className="font-semibold">
              {t("blastRadiusCount", {
                count: envelope.subject.blastRadiusCount,
              })}
            </span>
          </span>
        ) : null}
      </div>

      {envelope.subject.suggestedRunbookSlugs &&
      envelope.subject.suggestedRunbookSlugs.length > 0 ? (
        <div
          data-testid="incident-handoff-runbooks"
          className="flex flex-wrap items-center gap-1.5 text-xs"
        >
          <span className="text-muted-foreground">
            {t("suggestedRunbooksLabel")}:
          </span>
          {envelope.subject.suggestedRunbookSlugs.map((slug) => (
            <code
              key={slug}
              className="rounded border border-border/80 bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground"
            >
              {slug}
            </code>
          ))}
        </div>
      ) : null}

      <div className="space-y-1.5 rounded-lg border border-border/80 bg-muted/30 p-3">
        <p className="text-[11px] font-medium text-muted-foreground">
          {t("promptSnippetLabel")}
        </p>
        <p
          data-testid="incident-handoff-prompt-snippet"
          className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground"
        >
          {promptSnippet}
        </p>
      </div>

      {envelopeExpanded ? (
        <pre
          data-testid="incident-handoff-json-preview"
          className="max-h-56 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-foreground"
        >
          <code>{envelopeJson}</code>
        </pre>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={envelopeExpanded}
          data-testid="incident-handoff-toggle-json"
          onClick={() => setEnvelopeExpanded((prev) => !prev)}
          className="text-muted-foreground hover:text-foreground"
        >
          {envelopeExpanded ? (
            <>
              <ChevronUp className="size-3.5" aria-hidden="true" />
              <span>{t("hideEnvelope")}</span>
            </>
          ) : (
            <>
              <ChevronDown className="size-3.5" aria-hidden="true" />
              <span>{t("inspectEnvelope")}</span>
            </>
          )}
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="incident-handoff-copy-json"
            data-copy-state={
              jsonCopied ? "copied" : jsonError ? "error" : "idle"
            }
            onClick={() => void handleCopy("json")}
            className={cn(
              "gap-1.5",
              jsonError && "border-destructive/50 text-destructive",
            )}
          >
            {jsonCopied ? (
              <>
                <Check
                  className="size-3.5 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>{t("copied")}</span>
              </>
            ) : jsonError ? (
              <>
                <AlertCircle className="size-3.5" aria-hidden="true" />
                <span>{t("copyFailed")}</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{t("copyJson")}</span>
              </>
            )}
          </Button>

          <Button
            type="button"
            variant={onOpenBridgeDrawer ? "outline" : "default"}
            size="sm"
            data-testid="incident-handoff-copy-pack"
            data-copy-state={
              packCopied ? "copied" : packError ? "error" : "idle"
            }
            onClick={() => void handleCopy("pack")}
            className={cn(
              "gap-1.5",
              packError && "border-destructive/50 text-destructive",
            )}
          >
            {packCopied ? (
              <>
                <Check
                  className="size-3.5 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>{t("copied")}</span>
              </>
            ) : packError ? (
              <>
                <AlertCircle className="size-3.5" aria-hidden="true" />
                <span>{t("copyFailed")}</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{t("copyPack")}</span>
              </>
            )}
          </Button>

          {onOpenBridgeDrawer ? (
            <Button
              type="button"
              variant="default"
              size="sm"
              data-testid="incident-handoff-open-bridge"
              onClick={() => onOpenBridgeDrawer(envelope, promptSnippet)}
              className="gap-1.5"
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
              <span>{t("openBridgeDrawer")}</span>
            </Button>
          ) : null}
        </div>
      </div>

      <span
        role="status"
        aria-live="polite"
        data-testid="incident-handoff-live"
        className="sr-only"
      >
        {liveAnnouncement}
      </span>
    </section>
  );
}
