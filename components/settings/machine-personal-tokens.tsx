"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Skeleton } from "@/components/ui/skeleton";
import { copyToClipboard } from "@/lib/clipboard";
import { getMachinePrincipalCopy, machineCredentialStatus } from "@/lib/machine-principal-copy";
import {
  createOwnMachinePrincipal,
  listOwnMachinePrincipals,
  revokeOwnMachineCredential,
} from "@/services/machine-principals";
import type {
  MachineCredentialLifecycle,
  MachinePrincipalListItem,
} from "@/types/machine-principal";

function formatDate(value: string, locale: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(locale);
}

/**
 * Personal AI token self-service. The server owns ownership, scope limits and
 * revocation; this surface only talks to /me and never shows another person's
 * credential or an administrator action.
 */
export function MachinePersonalTokens() {
  const locale = useLocale();
  const copy = getMachinePrincipalCopy(locale);
  const [items, setItems] = useState<MachinePrincipalListItem[]>([]);
  const [name, setName] = useState("");
  const [lifetimeDays, setLifetimeDays] = useState("30");
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [pending, setPending] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearCopyTimer() {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  useEffect(() => () => clearCopyTimer(), []);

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

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || submitting) return;
    const days = Number(lifetimeDays);
    if (!name.trim() || !Number.isInteger(days) || days < 1 || days > 90) {
      setError(copy.personalInvalidForm);
      return;
    }
    setError(null);
    setOneTimeSecret(null);
    clearCopyTimer();
    setCopied(false);
    setCopyError(false);
    setSubmitting(true);
    try {
      const issue = await createOwnMachinePrincipal({
        name: name.trim(),
        lifetimeDays: days,
      });
      const { id, createdAt, expiresAt, lastUsedAt, revokedAt } = issue.credential;
      const lifecycle: MachineCredentialLifecycle = { id, createdAt, expiresAt, lastUsedAt, revokedAt };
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

  async function handleRevoke(principal: MachinePrincipalListItem, credential: MachineCredentialLifecycle) {
    const status = machineCredentialStatus(principal, credential);
    if (status === "revoked" || status === "expired" || pending.has(credential.id) || !window.confirm(copy.revokeConfirm)) return;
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
        <p role="alert" className="ch-arrival rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error ?? copy.personalLoadFailed}
        </p>
      )}

      {oneTimeSecret !== null && (
        <div role="alert" className="ch-arrival rounded-lg border border-amber-500/50 bg-amber-500/10 p-4">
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
                  setCopied(done);
                  setCopyError(!done);
                  clearCopyTimer();
                  if (done) {
                    copyTimerRef.current = setTimeout(() => {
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
              className="ch-interactive rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => {
                clearCopyTimer();
                setOneTimeSecret(null);
                setCopied(false);
              }}
            >
              {copy.dismissSecret}
            </button>
          </div>
          {copyError && <p role="status" className="ch-arrival mt-2 text-sm text-destructive">{copy.copyFailed}</p>}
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
            <span className="block text-xs font-normal text-muted-foreground">{copy.lifetimeHelp}</span>
          </label>
        </div>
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
                        <li key={credential.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="ch-num font-mono text-foreground">#{credential.id}</span>
                          <span className="ch-num">{copy.personalIssued} {formatDate(credential.createdAt, locale)}</span>
                          <span className="ch-num">{copy.expires} {formatDate(credential.expiresAt, locale)}</span>
                          <span className="ch-num">{credential.lastUsedAt ? `${copy.personalLastUsed} ${formatDate(credential.lastUsedAt, locale)}` : copy.personalNeverUsed}</span>
                          <span className={status === "active" ? "font-medium text-emerald-700 dark:text-emerald-400" : "font-medium text-muted-foreground"}>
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
    </section>
  );
}
