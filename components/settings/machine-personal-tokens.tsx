"use client";

import { FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown } from "lucide-react";
import { useLocale } from "next-intl";

import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { CopyMorphIcon } from "@/components/motion/icon-morph";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Skeleton } from "@/components/ui/skeleton";
import { buildControlHubMcpConfigSnippet } from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import {
  getMachinePrincipalCopy,
  machineCredentialStatus,
  type MachinePrincipalCopy,
} from "@/lib/machine-principal-copy";
import { cn } from "@/lib/utils";
import {
  createOwnMachinePrincipal,
  listOwnMachinePrincipals,
  revokeOwnMachineCredential,
} from "@/services/machine-principals";
import {
  PERSONAL_MACHINE_SCOPES,
  type MachineCredentialLifecycle,
  type MachinePrincipalListItem,
  type PersonalMachineScope,
} from "@/types/machine-principal";

const PERSONAL_QUERY_ONLY_SCOPES: readonly PersonalMachineScope[] = ["governed-select"];
const PERSONAL_FULL_COPILOT_SCOPES: readonly PersonalMachineScope[] = [
  "governed-select",
  "inventory:read",
  "relations:read",
  "investigations:read",
  "investigations:draft",
];

const emptySubscribe = () => () => {};

function getBrowserOriginSnapshot(): string {
  if (typeof window === "undefined") return "";
  const origin = window.location?.origin;
  return origin && origin !== "null" ? origin : "";
}

function getServerOriginSnapshot(): string {
  return "";
}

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
  const browserOrigin = useSyncExternalStore(
    emptySubscribe,
    getBrowserOriginSnapshot,
    getServerOriginSnapshot,
  );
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
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [copiedMcpConfig, setCopiedMcpConfig] = useState(false);
  const [mcpConfigCopyError, setMcpConfigCopyError] = useState(false);
  const [mcpGuideOpen, setMcpGuideOpen] = useState(false);
  const [copiedGuideConfig, setCopiedGuideConfig] = useState(false);
  const [guideCopyError, setGuideCopyError] = useState(false);

  const mountedRef = useRef(true);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mcpCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const guideCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearCopyTimer() {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  function clearMcpCopyTimer() {
    if (mcpCopyTimerRef.current) {
      clearTimeout(mcpCopyTimerRef.current);
      mcpCopyTimerRef.current = null;
    }
  }

  function clearGuideCopyTimer() {
    if (guideCopyTimerRef.current) {
      clearTimeout(guideCopyTimerRef.current);
      guideCopyTimerRef.current = null;
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearCopyTimer();
      clearMcpCopyTimer();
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

  const isQueryOnlyPreset =
    selectedScopes.length === PERSONAL_QUERY_ONLY_SCOPES.length &&
    PERSONAL_QUERY_ONLY_SCOPES.every((scope) => selectedScopes.includes(scope));

  const isFullCopilotPreset =
    selectedScopes.length === PERSONAL_FULL_COPILOT_SCOPES.length &&
    PERSONAL_FULL_COPILOT_SCOPES.every((scope) => selectedScopes.includes(scope));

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
    clearCopyTimer();
    clearMcpCopyTimer();
    setCopied(false);
    setCopyError(false);
    setCopiedMcpConfig(false);
    setMcpConfigCopyError(false);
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

  const mcpGuideSnippet = buildControlHubMcpConfigSnippet({
    origin: browserOrigin || undefined,
    tokenPlaceholderOrSecret: "<YOUR_PERSONAL_TOKEN>",
  });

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
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="ch-interactive inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 active:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => {
                void copyToClipboard(oneTimeSecret).then((done) => {
                  if (!mountedRef.current) return;
                  setCopied(done);
                  setCopyError(!done);
                  setMcpConfigCopyError(false);
                  clearCopyTimer();
                  if (done) {
                    copyTimerRef.current = setTimeout(() => {
                      if (!mountedRef.current) return;
                      setCopied(false);
                      copyTimerRef.current = null;
                    }, 2000);
                  }
                });
              }}
            >
              <CopyMorphIcon copied={copied} />
              <StablePendingLabel
                pending={copied}
                idle={copy.copySecret}
                pendingLabel={copy.copied}
                showSpinner={false}
              />
            </button>
            <button
              type="button"
              className="ch-interactive inline-flex items-center gap-1.5 rounded-md border border-border bg-background/80 px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => {
                const snippet = buildControlHubMcpConfigSnippet({
                  origin: getBrowserOriginSnapshot() || undefined,
                  tokenPlaceholderOrSecret: oneTimeSecret,
                });
                void copyToClipboard(snippet).then((done) => {
                  if (!mountedRef.current) return;
                  setCopiedMcpConfig(done);
                  setMcpConfigCopyError(!done);
                  setCopyError(false);
                  clearMcpCopyTimer();
                  if (done) {
                    mcpCopyTimerRef.current = setTimeout(() => {
                      if (!mountedRef.current) return;
                      setCopiedMcpConfig(false);
                      mcpCopyTimerRef.current = null;
                    }, 2000);
                  }
                });
              }}
            >
              <CopyMorphIcon copied={copiedMcpConfig} />
              <StablePendingLabel
                pending={copiedMcpConfig}
                idle={copy.copyMcpConfig}
                pendingLabel={copy.copied}
                showSpinner={false}
              />
            </button>
            <button
              type="button"
              className="ch-interactive rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => {
                clearCopyTimer();
                clearMcpCopyTimer();
                setOneTimeSecret(null);
                setCopied(false);
                setCopyError(false);
                setCopiedMcpConfig(false);
                setMcpConfigCopyError(false);
              }}
            >
              {copy.dismissSecret}
            </button>
          </div>
          {copyError && (
            <p role="status" className="ch-arrival mt-2 text-sm text-destructive">
              {copy.copyFailed}
            </p>
          )}
          {mcpConfigCopyError && (
            <p role="status" className="ch-arrival mt-2 text-sm text-destructive">
              {copy.mcpConfigCopyFailed}
            </p>
          )}
        </div>
      )}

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
          <div className="flex flex-wrap items-center justify-between gap-2">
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
                  "ch-interactive rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--motion-micro)] ease-[var(--ease-tactile)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isQueryOnlyPreset
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {copy.personalPresetQueryOnly}
              </button>
              <button
                type="button"
                aria-pressed={isFullCopilotPreset}
                onClick={() => setSelectedScopes([...PERSONAL_FULL_COPILOT_SCOPES])}
                className={cn(
                  "ch-interactive rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--motion-micro)] ease-[var(--ease-tactile)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isFullCopilotPreset
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {copy.personalPresetFullCopilot}
              </button>
            </div>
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
          <div className="space-y-3 border-t border-border px-4 py-3">
            <p className="text-xs leading-5 text-muted-foreground">{copy.mcpGuideNote}</p>
            <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
              <code>{mcpGuideSnippet}</code>
            </pre>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="mcp-setup-guide-copy"
                className="ch-interactive inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  const snippet = buildControlHubMcpConfigSnippet({
                    origin: getBrowserOriginSnapshot() || undefined,
                    tokenPlaceholderOrSecret: "<YOUR_PERSONAL_TOKEN>",
                  });
                  void copyToClipboard(snippet).then((done) => {
                    if (!mountedRef.current) return;
                    setCopiedGuideConfig(done);
                    setGuideCopyError(!done);
                    clearGuideCopyTimer();
                    if (done) {
                      guideCopyTimerRef.current = setTimeout(() => {
                        if (!mountedRef.current) return;
                        setCopiedGuideConfig(false);
                        guideCopyTimerRef.current = null;
                      }, 2000);
                    }
                  });
                }}
              >
                <CopyMorphIcon copied={copiedGuideConfig} />
                <StablePendingLabel
                  pending={copiedGuideConfig}
                  idle={copy.copyMcpGuideConfig}
                  pendingLabel={copy.copied}
                  showSpinner={false}
                />
              </button>
              {guideCopyError && (
                <span role="status" className="ch-arrival text-xs text-destructive">
                  {copy.mcpConfigCopyFailed}
                </span>
              )}
            </div>
          </div>
        </CollapsibleMotion>
      </div>
    </section>
  );
}
