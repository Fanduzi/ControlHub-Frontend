"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { useLocale } from "use-intl";

import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { CopyMorphIcon } from "@/components/motion/icon-morph";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Skeleton } from "@/components/ui/skeleton";
import {
  buildControlHubCodexTomlSnippet,
  buildControlHubMcpConfigSnippet,
  buildControlHubShellEnvSnippet,
} from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import {
  getMachinePrincipalCopy,
  localizeMcpHardDeniedReason,
  machineCredentialStatus,
  type MachinePrincipalCopy,
} from "@/lib/machine-principal-copy";
import { cn } from "@/lib/utils";
import {
  createOwnMachinePrincipal,
  listOwnMachinePrincipals,
  revokeOwnMachineCredential,
} from "@/services/machine-principals";
import { getMCPCapabilities } from "@/services/v110-mcp";
import {
  PERSONAL_MACHINE_SCOPES,
  type MachineCredentialLifecycle,
  type MachinePrincipalListItem,
  type PersonalMachineScope,
} from "@/types/machine-principal";
import type { MCPCapabilitiesResponse } from "@/types/v110-mcp";

const PERSONAL_QUERY_ONLY_SCOPES: readonly PersonalMachineScope[] = ["governed-select"];
const PERSONAL_FULL_COPILOT_SCOPES: readonly PersonalMachineScope[] = [
  "governed-select",
  "inventory:read",
  "relations:read",
  "investigations:read",
];
const PERSONAL_SRE_TRIAGE_SCOPES: readonly PersonalMachineScope[] = [
  "inventory:read",
  "relations:read",
  "investigations:read",
  "ops:read",
];
const PERSONAL_SQL_CHANGE_COPILOT_SCOPES: readonly PersonalMachineScope[] = [
  "governed-select",
  "inventory:read",
  "sql_change:draft",
  "query_access:request",
];

type SecretCopyTarget = "secret" | "env" | "json";
type GuideCopyTarget = "codex" | "env" | "json";

function formatDate(value: string, locale: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(locale);
}

function personalScopeDescription(
  copy: MachinePrincipalCopy,
  scope: PersonalMachineScope,
): string {
  switch (scope) {
    case "governed-select":
      return copy.scopeDescGovernedSelect;
    case "inventory:read":
      return copy.scopeDescInventoryRead;
    case "relations:read":
      return copy.scopeDescRelationsRead;
    case "investigations:read":
      return copy.scopeDescInvestigationsRead;
    case "investigations:draft":
      return copy.scopeDescInvestigationsDraft;
    case "ops:read":
      return copy.scopeDescOpsRead;
    case "postmortem:draft":
      return copy.scopeDescPostmortemDraft;
    case "sql_change:draft":
      return copy.scopeDescSqlChangeDraft;
    case "query_access:request":
      return copy.scopeDescQueryAccessRequest;
  }
}

/**
 * Personal AI token self-service. The server owns ownership, scope limits and
 * revocation; this surface only talks to /me and never shows another person's
 * credential or an administrator action.
 */
export function MachinePersonalTokens() {
  const locale = useLocale();
  const copy = getMachinePrincipalCopy(locale);
  const session = useOperatorSession();
  const isViewer = session.identity?.role === "viewer";
  const [items, setItems] = useState<MachinePrincipalListItem[]>([]);
  const [name, setName] = useState("");
  const [lifetimeDays, setLifetimeDays] = useState("30");
  const [selectedScopes, setSelectedScopes] = useState<PersonalMachineScope[]>([
    ...PERSONAL_QUERY_ONLY_SCOPES,
  ]);
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [pending, setPending] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [copiedSecretTarget, setCopiedSecretTarget] = useState<SecretCopyTarget | null>(null);
  const [secretCopyError, setSecretCopyError] = useState<SecretCopyTarget | null>(null);
  const [mcpGuideOpen, setMcpGuideOpen] = useState(false);
  const [copiedGuideTarget, setCopiedGuideTarget] = useState<GuideCopyTarget | null>(null);
  const [guideCopyError, setGuideCopyError] = useState(false);
  const [capabilities, setCapabilities] = useState<MCPCapabilitiesResponse | null>(null);
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(false);
  const [capabilitiesError, setCapabilitiesError] = useState(false);
  const capabilitiesAttemptRef = useRef(0);

  const mountedRef = useRef(true);
  const secretCopyOpRef = useRef(0);
  const guideCopyOpRef = useRef(0);
  const secretCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const guideCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearSecretCopyTimer() {
    if (secretCopyTimerRef.current) {
      clearTimeout(secretCopyTimerRef.current);
      secretCopyTimerRef.current = null;
    }
  }

  function clearGuideCopyTimer() {
    if (guideCopyTimerRef.current) {
      clearTimeout(guideCopyTimerRef.current);
      guideCopyTimerRef.current = null;
    }
  }

  function resetSecretCopyState() {
    secretCopyOpRef.current += 1;
    clearSecretCopyTimer();
    setCopiedSecretTarget(null);
    setSecretCopyError(null);
  }

  useEffect(() => {
    mountedRef.current = true;
    const secretOp = secretCopyOpRef;
    const guideOp = guideCopyOpRef;
    return () => {
      mountedRef.current = false;
      secretOp.current += 1;
      guideOp.current += 1;
      clearSecretCopyTimer();
      clearGuideCopyTimer();
    };
  }, []);

  useEffect(() => {
    let active = true;
    listOwnMachinePrincipals()
      .then((response) => {
        if (active) setItems(response.items);
      })
      .catch(() => {
        if (active) setListFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function loadCapabilities() {
    const attempt = ++capabilitiesAttemptRef.current;
    setCapabilitiesLoading(true);
    setCapabilitiesError(false);
    void getMCPCapabilities()
      .then((res) => {
        if (mountedRef.current && capabilitiesAttemptRef.current === attempt) {
          setCapabilities(res);
        }
      })
      .catch(() => {
        if (mountedRef.current && capabilitiesAttemptRef.current === attempt) {
          setCapabilitiesError(true);
        }
      })
      .finally(() => {
        if (mountedRef.current && capabilitiesAttemptRef.current === attempt) {
          setCapabilitiesLoading(false);
        }
      });
  }

  useEffect(() => {
    const attempt = ++capabilitiesAttemptRef.current;
    setCapabilitiesLoading(true);
    setCapabilitiesError(false);
    void getMCPCapabilities()
      .then((res) => {
        if (mountedRef.current && capabilitiesAttemptRef.current === attempt) {
          setCapabilities(res);
        }
      })
      .catch(() => {
        if (mountedRef.current && capabilitiesAttemptRef.current === attempt) {
          setCapabilitiesError(true);
        }
      })
      .finally(() => {
        if (mountedRef.current && capabilitiesAttemptRef.current === attempt) {
          setCapabilitiesLoading(false);
        }
      });
  }, []);

  const isQueryOnlyPreset =
    selectedScopes.length === PERSONAL_QUERY_ONLY_SCOPES.length &&
    PERSONAL_QUERY_ONLY_SCOPES.every((scope) => selectedScopes.includes(scope));

  const isFullCopilotPreset =
    selectedScopes.length === PERSONAL_FULL_COPILOT_SCOPES.length &&
    PERSONAL_FULL_COPILOT_SCOPES.every((scope) => selectedScopes.includes(scope));

  const isSreTriagePreset =
    selectedScopes.length === PERSONAL_SRE_TRIAGE_SCOPES.length &&
    PERSONAL_SRE_TRIAGE_SCOPES.every((scope) => selectedScopes.includes(scope));

  const isSqlChangeCopilotPreset =
    selectedScopes.length === PERSONAL_SQL_CHANGE_COPILOT_SCOPES.length &&
    PERSONAL_SQL_CHANGE_COPILOT_SCOPES.every((scope) =>
      selectedScopes.includes(scope),
    );

  function togglePersonalScope(scope: PersonalMachineScope) {
    setSelectedScopes((current) => {
      const next = current.includes(scope)
        ? current.filter((value) => value !== scope)
        : [...current, scope];
      return PERSONAL_MACHINE_SCOPES.map((entry) => entry.value).filter((value) =>
        next.includes(value),
      );
    });
  }

  function copyFromSecretAlert(target: SecretCopyTarget, payload: string) {
    const opId = ++secretCopyOpRef.current;
    void copyToClipboard(payload).then((done) => {
      if (!mountedRef.current || secretCopyOpRef.current !== opId) return;
      clearSecretCopyTimer();
      setCopiedSecretTarget(done ? target : null);
      setSecretCopyError(done ? null : target);
      if (done) {
        secretCopyTimerRef.current = setTimeout(() => {
          if (!mountedRef.current || secretCopyOpRef.current !== opId) return;
          setCopiedSecretTarget(null);
          secretCopyTimerRef.current = null;
        }, 2000);
      }
    });
  }

  function copyFromGuide(target: GuideCopyTarget, payload: string) {
    const opId = ++guideCopyOpRef.current;
    void copyToClipboard(payload).then((done) => {
      if (!mountedRef.current || guideCopyOpRef.current !== opId) return;
      clearGuideCopyTimer();
      setCopiedGuideTarget(done ? target : null);
      setGuideCopyError(!done);
      if (done) {
        guideCopyTimerRef.current = setTimeout(() => {
          if (!mountedRef.current || guideCopyOpRef.current !== opId) return;
          setCopiedGuideTarget(null);
          guideCopyTimerRef.current = null;
        }, 2000);
      }
    });
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || submitting) return;
    const days = Number(lifetimeDays);
    if (!name.trim() || !Number.isInteger(days) || days < 1 || days > 90) {
      setError(copy.personalInvalidForm);
      return;
    }
    if (selectedScopes.length === 0) {
      setError(copy.personalScopeRequired);
      return;
    }
    setError(null);
    setOneTimeSecret(null);
    resetSecretCopyState();
    setSubmitting(true);
    try {
      const issue = await createOwnMachinePrincipal(
        isQueryOnlyPreset
          ? { name: name.trim(), lifetimeDays: days }
          : { name: name.trim(), lifetimeDays: days, scopes: selectedScopes },
      );
      const { id, createdAt, expiresAt, lastUsedAt, revokedAt, scopes } = issue.credential;
      const lifecycle: MachineCredentialLifecycle = {
        id,
        createdAt,
        expiresAt,
        lastUsedAt,
        revokedAt,
        ...(scopes?.length ? { scopes } : {}),
      };
      setItems((current) => [
        { ...issue.principal, credentials: [lifecycle] },
        ...current.filter((item) => item.id !== issue.principal.id),
      ]);
      setName("");
      setOneTimeSecret(issue.secret);
    } catch {
      setError(copy.requestFailed);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(
    principal: MachinePrincipalListItem,
    credential: MachineCredentialLifecycle,
  ) {
    const status = machineCredentialStatus(principal, credential);
    if (
      status === "revoked" ||
      status === "expired" ||
      pending.has(credential.id) ||
      !window.confirm(copy.revokeConfirm)
    ) {
      return;
    }
    setError(null);
    setPending((current) => new Set(current).add(credential.id));
    try {
      await revokeOwnMachineCredential(credential.id);
      const revokedAt = new Date().toISOString();
      setItems((current) =>
        current.map((item) =>
          item.id === principal.id
            ? {
                ...item,
                credentials: item.credentials.map((entry) =>
                  entry.id === credential.id ? { ...entry, revokedAt } : entry,
                ),
              }
            : item,
        ),
      );
    } catch {
      setError(copy.requestFailed);
    } finally {
      setPending((current) => {
        const next = new Set(current);
        next.delete(credential.id);
        return next;
      });
    }
  }

  const codexTomlSnippet = buildControlHubCodexTomlSnippet();
  const shellEnvPlaceholderSnippet = buildControlHubShellEnvSnippet();
  const mcpJsonPlaceholderSnippet = buildControlHubMcpConfigSnippet();

  return (
    <section aria-labelledby="personal-tokens-title" className="space-y-4">
      <header>
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
          {copy.personalEyebrow}
        </p>
        <h2 id="personal-tokens-title" className="mt-2 text-xl font-semibold text-foreground">
          {copy.personalTitle}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{copy.personalDescription}</p>
        <p className="mt-1 text-sm text-muted-foreground">{copy.personalScopeNote}</p>
      </header>

      {(error || listFailed) && (
        <p
          role="alert"
          className="ch-arrival rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {error ?? copy.personalLoadFailed}
        </p>
      )}

      {oneTimeSecret !== null && (
        <div
          role="alert"
          className="ch-arrival rounded-lg border border-amber-500/50 bg-amber-500/10 p-4"
        >
          <p className="font-semibold text-foreground">{copy.secretTitle}</p>
          <p className="mt-1 text-sm text-muted-foreground">{copy.secretWarning}</p>
          <code className="mt-3 block break-all rounded-md border border-border bg-background p-3 text-sm text-foreground">
            {oneTimeSecret}
          </code>
          <p className="mt-2 text-xs text-muted-foreground">{copy.secretDoNotCommitNote}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="ch-interactive inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 active:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => copyFromSecretAlert("secret", oneTimeSecret)}
            >
              <CopyMorphIcon copied={copiedSecretTarget === "secret"} />
              <StablePendingLabel
                pending={copiedSecretTarget === "secret"}
                idle={copy.copySecret}
                pendingLabel={copy.copied}
                showSpinner={false}
              />
            </button>
            <button
              type="button"
              className="ch-interactive inline-flex items-center gap-1.5 rounded-md border border-border bg-background/80 px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() =>
                copyFromSecretAlert(
                  "env",
                  buildControlHubShellEnvSnippet({ tokenPlaceholderOrSecret: oneTimeSecret }),
                )
              }
            >
              <CopyMorphIcon copied={copiedSecretTarget === "env"} />
              <StablePendingLabel
                pending={copiedSecretTarget === "env"}
                idle={copy.copyShellEnv}
                pendingLabel={copy.copied}
                showSpinner={false}
              />
            </button>
            <button
              type="button"
              className="ch-interactive inline-flex items-center gap-1.5 rounded-md border border-border bg-background/80 px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() =>
                copyFromSecretAlert(
                  "json",
                  buildControlHubMcpConfigSnippet({ tokenPlaceholderOrSecret: oneTimeSecret }),
                )
              }
            >
              <CopyMorphIcon copied={copiedSecretTarget === "json"} />
              <StablePendingLabel
                pending={copiedSecretTarget === "json"}
                idle={copy.copyMcpConfig}
                pendingLabel={copy.copied}
                showSpinner={false}
              />
            </button>
            <button
              type="button"
              className="ch-interactive rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => {
                resetSecretCopyState();
                setOneTimeSecret(null);
              }}
            >
              {copy.dismissSecret}
            </button>
          </div>
          {secretCopyError !== null && (
            <p role="status" className="ch-arrival mt-2 text-sm text-destructive">
              {secretCopyError === "secret" ? copy.copyFailed : copy.mcpConfigCopyFailed}
            </p>
          )}
        </div>
      )}

      {isViewer ? (
        <div
          role="status"
          data-testid="personal-tokens-viewer-readonly"
          className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground"
        >
          {copy.personalViewerReadOnly}
        </div>
      ) : (
      <form className="rounded-lg border border-border bg-background p-4" onSubmit={handleCreate}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium text-foreground">
            {copy.personalNameLabel}
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={copy.personalNamePlaceholder}
              aria-label={copy.personalNameLabel}
              className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
            />
          </label>
          <label className="space-y-1 text-sm font-medium text-foreground">
            {copy.lifetimeLabel}
            <input
              // Plain text: a native number input blocks submission before our
              // own range message can explain the refusal.
              type="text"
              inputMode="numeric"
              value={lifetimeDays}
              onChange={(event) => setLifetimeDays(event.target.value)}
              aria-label={copy.lifetimeLabel}
              className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
            />
            <span className="block text-xs font-normal text-muted-foreground">
              {copy.lifetimeHelp}
            </span>
          </label>
        </div>

        <fieldset className="mt-4 space-y-2.5">
          <legend className="text-sm font-medium text-foreground">
            {copy.personalScopesLabel}
          </legend>
          <div
            role="group"
            aria-label={copy.personalScopePresetsLabel}
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              aria-pressed={isQueryOnlyPreset}
              onClick={() => setSelectedScopes([...PERSONAL_QUERY_ONLY_SCOPES])}
              className={cn(
                "ch-interactive inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--motion-micro)] ease-[var(--ease-tactile)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isQueryOnlyPreset
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-foreground hover:bg-muted",
              )}
            >
              {isQueryOnlyPreset ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
              {copy.personalPresetQueryOnly}
            </button>
            <button
              type="button"
              aria-pressed={isFullCopilotPreset}
              onClick={() => setSelectedScopes([...PERSONAL_FULL_COPILOT_SCOPES])}
              className={cn(
                "ch-interactive inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--motion-micro)] ease-[var(--ease-tactile)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isFullCopilotPreset
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-foreground hover:bg-muted",
              )}
            >
              {isFullCopilotPreset ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
              {copy.personalPresetFullCopilot}
            </button>
            <button
              type="button"
              aria-pressed={isSreTriagePreset}
              data-testid="personal-preset-sre-triage"
              onClick={() => setSelectedScopes([...PERSONAL_SRE_TRIAGE_SCOPES])}
              className={cn(
                "ch-interactive inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--motion-micro)] ease-[var(--ease-tactile)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isSreTriagePreset
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-foreground hover:bg-muted",
              )}
            >
              {isSreTriagePreset ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
              {copy.personalPresetSreTriage}
            </button>
            <button
              type="button"
              aria-pressed={isSqlChangeCopilotPreset}
              data-testid="personal-preset-sql-change-copilot"
              onClick={() =>
                setSelectedScopes([...PERSONAL_SQL_CHANGE_COPILOT_SCOPES])
              }
              className={cn(
                "ch-interactive inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--motion-micro)] ease-[var(--ease-tactile)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isSqlChangeCopilotPreset
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-foreground hover:bg-muted",
              )}
            >
              {isSqlChangeCopilotPreset ? (
                <Check className="size-3.5 shrink-0" aria-hidden="true" />
              ) : null}
              {copy.personalPresetSqlChangeCopilot}
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {PERSONAL_MACHINE_SCOPES.map((scope) => (
              <label
                key={scope.value}
                className="flex items-start gap-2 rounded-md border border-border/60 px-2.5 py-2 text-xs text-foreground transition-colors duration-[var(--motion-tactile)] hover:bg-muted/40"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 accent-primary"
                  checked={selectedScopes.includes(scope.value)}
                  onChange={() => togglePersonalScope(scope.value)}
                />
                <span className="min-w-0">
                  <span className="block font-mono font-medium text-foreground">{scope.value}</span>
                  <span className="block text-muted-foreground">
                    {personalScopeDescription(copy, scope.value)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={loading || submitting}
          className="ch-interactive mt-4 inline-flex items-center justify-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 active:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
        >
          <StablePendingLabel
            pending={submitting}
            idle={copy.personalCreate}
            pendingLabel={copy.personalCreating}
          />
        </button>
      </form>
      )}

      <div className="rounded-lg border border-border bg-background p-4">
        <h3 className="font-semibold text-foreground">{copy.personalListTitle}</h3>
        {loading ? (
          <div role="status" aria-busy="true" className="mt-3 space-y-2.5">
            <span className="sr-only">{copy.loading}</span>
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : items.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">{copy.personalEmpty}</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {items.map((item) => (
              <li
                key={item.id}
                className="rounded-md border border-border/60 px-3 py-3 transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45"
              >
                <p className="text-sm font-medium text-foreground">{item.name}</p>
                {item.credentials.length === 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">{copy.noCredential}</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {item.credentials.map((credential) => {
                      const status = machineCredentialStatus(item, credential);
                      const isRevoking = pending.has(credential.id);
                      return (
                        <li
                          key={credential.id}
                          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
                        >
                          <span className="ch-num font-mono text-foreground">#{credential.id}</span>
                          <span className="ch-num">
                            {copy.personalIssued} {formatDate(credential.createdAt, locale)}
                          </span>
                          <span className="ch-num">
                            {copy.expires} {formatDate(credential.expiresAt, locale)}
                          </span>
                          <span className="ch-num">
                            {credential.lastUsedAt
                              ? `${copy.personalLastUsed} ${formatDate(credential.lastUsedAt, locale)}`
                              : copy.personalNeverUsed}
                          </span>
                          <span
                            className={
                              status === "active"
                                ? "font-medium text-emerald-700 dark:text-emerald-400"
                                : "font-medium text-muted-foreground"
                            }
                          >
                            {copy[status]}
                          </span>
                          <button
                            type="button"
                            disabled={status === "expired" || status === "revoked" || isRevoking}
                            onClick={() => void handleRevoke(item, credential)}
                            className="ch-interactive inline-flex items-center justify-center rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                          >
                            <StablePendingLabel
                              pending={isRevoking}
                              idle={copy.revoke}
                              pendingLabel={copy.revoking}
                            />
                          </button>
                          {credential.scopes && credential.scopes.length > 0 ? (
                            <div
                              aria-label={copy.personalScopesLabel}
                              className="flex w-full flex-wrap items-center gap-1 pt-1"
                            >
                              {credential.scopes.map((scope) => (
                                <span
                                  key={scope}
                                  className="rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                                >
                                  {scope}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div
        data-testid="mcp-capabilities-matrix"
        className="rounded-lg border border-border bg-background p-4 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {copy.mcpCapabilitiesTitle}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {copy.mcpCapabilitiesSubtitle}
            </p>
          </div>
          <button
            type="button"
            disabled={capabilitiesLoading}
            onClick={loadCapabilities}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw className="size-3" aria-hidden="true" />
            {copy.mcpCapabilitiesRefresh}
          </button>
        </div>

        {capabilitiesLoading && !capabilities ? (
          <p className="text-xs text-muted-foreground">
            {copy.mcpCapabilitiesLoading}
          </p>
        ) : capabilitiesError && !capabilities ? (
          <p className="text-xs text-muted-foreground">
            {copy.mcpCapabilitiesError}
          </p>
        ) : capabilities ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {capabilities.nonProdSqlOnly ? (
                <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-800 dark:text-amber-200">
                  {copy.mcpCapabilitiesNonProdOnly}
                </span>
              ) : null}
              <span className="text-muted-foreground">
                {locale === "en" && capabilities.disclaimer
                  ? capabilities.disclaimer
                  : copy.mcpCapabilitiesDisclaimer}
              </span>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <div className="rounded-md border border-border/80 bg-muted/20 p-3 space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  {copy.mcpCapabilitiesAllowedTitle} (
                  {capabilities.allowedActions.length})
                </p>
                <ul className="space-y-1.5 text-xs">
                  {capabilities.allowedActions.map((item) => (
                    <li
                      key={`${item.action}-${item.toolName ?? ""}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/60 bg-background px-2 py-1.5"
                    >
                      <span className="font-mono text-foreground">
                        {item.toolName || item.action}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {item.requiredScope ? (
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {item.requiredScope}
                          </span>
                        ) : null}
                        <span
                          className={
                            item.enabled
                              ? "text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
                              : "text-[11px] text-muted-foreground"
                          }
                        >
                          {item.enabled
                            ? copy.mcpCapabilitiesEnabled
                            : copy.mcpCapabilitiesRequiresScope}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
                  <ShieldAlert className="size-3.5" aria-hidden="true" />
                  {copy.mcpCapabilitiesHardDeniedTitle} (
                  {capabilities.hardDeniedActions.length})
                </p>
                <ul className="space-y-1.5 text-xs">
                  {capabilities.hardDeniedActions.map((item) => (
                    <li
                      key={item.action}
                      className="rounded border border-destructive/20 bg-background px-2 py-1.5"
                    >
                      <span className="block font-mono font-medium text-destructive">
                        {item.action}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        {localizeMcpHardDeniedReason(
                          locale,
                          copy,
                          item.action,
                          item.reason,
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="rounded-lg border border-border bg-background">
        <button
          type="button"
          aria-expanded={mcpGuideOpen}
          onClick={() => setMcpGuideOpen((open) => !open)}
          data-testid="mcp-setup-guide-toggle"
          className="flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-left transition-colors duration-[var(--motion-tactile)] hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">
              {copy.mcpGuideTitle}
            </span>
            <span className="block text-xs text-muted-foreground">
              {copy.mcpGuideSummary}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
              mcpGuideOpen && "rotate-180",
            )}
          />
        </button>
        <CollapsibleMotion open={mcpGuideOpen}>
          <div className="space-y-4 border-t border-border px-4 py-3">
            <p className="text-xs leading-5 text-muted-foreground">{copy.mcpGuideNote}</p>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">{copy.mcpGuideCodexTitle}</p>
                <button
                  type="button"
                  data-testid="mcp-setup-guide-copy-codex"
                  className="ch-interactive inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => copyFromGuide("codex", codexTomlSnippet)}
                >
                  <CopyMorphIcon copied={copiedGuideTarget === "codex"} />
                  <StablePendingLabel
                    pending={copiedGuideTarget === "codex"}
                    idle={copy.copyCodexToml}
                    pendingLabel={copy.copied}
                    showSpinner={false}
                  />
                </button>
              </div>
              <p className="text-xs text-muted-foreground">{copy.mcpGuideCodexHint}</p>
              <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
                <code>{codexTomlSnippet}</code>
              </pre>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">{copy.mcpGuideEnvTitle}</p>
                <button
                  type="button"
                  data-testid="mcp-setup-guide-copy-env"
                  className="ch-interactive inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => copyFromGuide("env", shellEnvPlaceholderSnippet)}
                >
                  <CopyMorphIcon copied={copiedGuideTarget === "env"} />
                  <StablePendingLabel
                    pending={copiedGuideTarget === "env"}
                    idle={copy.copyGuideEnv}
                    pendingLabel={copy.copied}
                    showSpinner={false}
                  />
                </button>
              </div>
              <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
                <code>{shellEnvPlaceholderSnippet}</code>
              </pre>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">{copy.mcpGuideJsonTitle}</p>
                <button
                  type="button"
                  data-testid="mcp-setup-guide-copy-json"
                  className="ch-interactive inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => copyFromGuide("json", mcpJsonPlaceholderSnippet)}
                >
                  <CopyMorphIcon copied={copiedGuideTarget === "json"} />
                  <StablePendingLabel
                    pending={copiedGuideTarget === "json"}
                    idle={copy.copyMcpGuideConfig}
                    pendingLabel={copy.copied}
                    showSpinner={false}
                  />
                </button>
              </div>
              <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
                <code>{mcpJsonPlaceholderSnippet}</code>
              </pre>
            </div>

            {guideCopyError && (
              <p role="status" className="ch-arrival text-xs text-destructive">
                {copy.mcpConfigCopyFailed}
              </p>
            )}
          </div>
        </CollapsibleMotion>
      </div>
    </section>
  );
}
