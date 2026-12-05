"use client";

import { useLocale } from "next-intl";
import { FormEvent, useEffect, useRef, useState } from "react";

import { CopyMorphIcon } from "@/components/motion/icon-morph";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminRole } from "@/lib/auth-role";
import { copyToClipboard } from "@/lib/clipboard";
import { getMachinePrincipalCopy, machineCredentialStatus } from "@/lib/machine-principal-copy";
import {
  createMachinePrincipal,
  listMachinePrincipals,
  revokeMachineCredential,
  rotateMachineCredential,
} from "@/services/machine-principals";
import {
  MACHINE_PRINCIPAL_SCOPES,
  type MachineCredential,
  type MachineCredentialLifecycle,
  type MachinePrincipal,
  type MachinePrincipalListItem,
  type MachineScope,
} from "@/types/machine-principal";

const DAY_MS = 24 * 60 * 60 * 1000;

export function MachinePrincipalSettings() {
  const isAdmin = useAdminRole();
  const copy = getMachinePrincipalCopy(useLocale());
  const [items, setItems] = useState<MachinePrincipalListItem[]>([]);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<MachineScope[]>(["inventory:read"]);
  const [lifetimeDays, setLifetimeDays] = useState("30");
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingActionById, setPendingActionById] = useState<Map<number, "rotate" | "revoke">>(new Map());

  function clearCopyTimer() {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  useEffect(() => () => clearCopyTimer(), []);
  const [rotation, setRotation] = useState<{
    item: MachinePrincipalListItem;
    credential: MachineCredentialLifecycle;
  } | null>(null);
  const [rotationScopes, setRotationScopes] = useState<MachineScope[]>([]);

  useEffect(() => {
    if (isAdmin !== true) return;
    let active = true;
    setLoading(true);
    listMachinePrincipals()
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
  }, [isAdmin]);

  if (isAdmin === null) {
    return (
      <div aria-busy="true" className="space-y-4 rounded-lg border border-border bg-background p-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-7 w-56" />
        <div className="space-y-2.5 pt-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <section className="space-y-2">
        <h1 className="text-xl font-semibold text-foreground">{copy.title}</h1>
        <p className="rounded-lg border border-border bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
          {copy.restricted}
        </p>
      </section>
    );
  }

  function expiryFor(days: number) {
    return new Date(Date.now() + days * DAY_MS).toISOString();
  }

  function toggleScope(scope: MachineScope) {
    setScopes((current) =>
      current.includes(scope)
        ? current.filter((value) => value !== scope)
        : [...current, scope],
    );
  }

  function toggleRotationScope(scope: MachineScope) {
    setRotationScopes((current) =>
      current.includes(scope)
        ? current.filter((value) => value !== scope)
        : [...current, scope],
    );
  }

  function lifecycleOf(credential: MachineCredential): MachineCredentialLifecycle {
    const { id, createdAt, expiresAt, lastUsedAt, revokedAt, scopes: credentialScopes } = credential;
    return {
      id,
      createdAt,
      expiresAt,
      lastUsedAt,
      revokedAt,
      ...(credentialScopes?.length ? { scopes: credentialScopes } : {}),
    };
  }

  function addIssuedCredential(principal: MachinePrincipal, credential: MachineCredential) {
    const lifecycle = lifecycleOf(credential);
    setItems((current) => {
      const found = current.find((item) => item.id === principal.id);
      if (!found) return [{ ...principal, credentials: [lifecycle] }, ...current];
      return current.map((item) =>
        item.id === principal.id
          ? { ...item, credentials: [...item.credentials.filter(({ id }) => id !== lifecycle.id), lifecycle] }
          : item,
      );
    });
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || submitting) return;
    const days = Number(lifetimeDays);
    if (!name.trim() || scopes.length === 0 || !Number.isInteger(days) || days < 1 || days > 90) {
      setError(copy.invalidForm);
      return;
    }
    setError(null);
    setOneTimeSecret(null);
    clearCopyTimer();
    setCopied(false);
    setCopyError(false);
    setSubmitting(true);
    try {
      const issue = await createMachinePrincipal({
        name: name.trim(),
        scopes,
        expiresAt: expiryFor(days),
      });
      addIssuedCredential(issue.principal, issue.credential);
      setName("");
      setOneTimeSecret(issue.secret);
    } catch {
      setError(copy.requestFailed);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRotate(
    item: MachinePrincipalListItem,
    credential: MachineCredentialLifecycle,
    replacementScopes: MachineScope[],
  ) {
    if (
      item.ownerUserId != null ||
      machineCredentialStatus(item, credential) !== "active" ||
      pendingActionById.has(credential.id) ||
      replacementScopes.length === 0
    ) {
      return;
    }
    setError(null);
    setOneTimeSecret(null);
    clearCopyTimer();
    setCopied(false);
    setCopyError(false);
    setPendingActionById((current) => new Map(current).set(credential.id, "rotate"));
    try {
      const issue = await rotateMachineCredential(credential.id, {
        scopes: replacementScopes,
        expiresAt: expiryFor(30),
      });
      addIssuedCredential(issue.principal, issue.credential);
      setOneTimeSecret(issue.secret);
    } catch {
      setError(copy.requestFailed);
    } finally {
      setPendingActionById((current) => {
        const next = new Map(current);
        next.delete(credential.id);
        return next;
      });
    }
  }

  async function confirmRotation() {
    if (!rotation || rotationScopes.length === 0) return;
    const selectedRotation = rotation;
    setRotation(null);
    await handleRotate(
      selectedRotation.item,
      selectedRotation.credential,
      rotationScopes,
    );
  }

  async function handleRevoke(item: MachinePrincipalListItem, credential: MachineCredentialLifecycle) {
    const status = machineCredentialStatus(item, credential);
    if (status === "revoked" || status === "expired" || pendingActionById.has(credential.id) || !window.confirm(copy.revokeConfirm)) return;
    setError(null);
    setPendingActionById((current) => new Map(current).set(credential.id, "revoke"));
    try {
      await revokeMachineCredential(credential.id);
      setItems((current) =>
        current.map((currentItem) =>
          currentItem.id === item.id
            ? { ...currentItem, credentials: currentItem.credentials.map((currentCredential) =>
              currentCredential.id === credential.id
                ? { ...currentCredential, revokedAt: new Date().toISOString() }
                : currentCredential,
            ) }
            : currentItem,
        ),
      );
    } catch {
      setError(copy.requestFailed);
    } finally {
      setPendingActionById((current) => {
        const next = new Map(current);
        next.delete(credential.id);
        return next;
      });
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
          {copy.eyebrow}
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-foreground">{copy.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{copy.description}</p>
      </header>

      {oneTimeSecret !== null && (
        <section role="alert" className="ch-arrival rounded-lg border border-amber-500/50 bg-amber-500/10 p-4">
          <h2 className="font-semibold text-foreground">{copy.secretTitle}</h2>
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
        </section>
      )}

      <section className="rounded-lg border border-border bg-background p-4">
        <h2 className="font-semibold text-foreground">{copy.formTitle}</h2>
        <form className="mt-4 space-y-4" onSubmit={handleCreate}>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-1 text-sm font-medium text-foreground">
              {copy.nameLabel}
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={copy.namePlaceholder}
                aria-label={copy.nameLabel}
                className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
              />
            </label>
            <label className="space-y-1 text-sm font-medium text-foreground">
              {copy.lifetimeLabel}
              <input
                type="number"
                min={1}
                max={90}
                value={lifetimeDays}
                onChange={(event) => setLifetimeDays(event.target.value)}
                aria-label={copy.lifetimeLabel}
                className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 font-normal"
              />
              <span className="block text-xs font-normal text-muted-foreground">{copy.lifetimeHelp}</span>
            </label>
          </div>
          <fieldset>
            <legend className="text-sm font-medium text-foreground">{copy.scopesLabel}</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {MACHINE_PRINCIPAL_SCOPES.map((scope) => (
                <label key={scope.value} className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={scopes.includes(scope.value)}
                    onChange={() => toggleScope(scope.value)}
                  />
                  {scope.value}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="submit"
            disabled={loading || submitting}
            className="ch-interactive inline-flex items-center justify-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 active:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
          >
            <StablePendingLabel
              pending={submitting}
              idle={copy.create}
              pendingLabel={copy.creating}
            />
          </button>
        </form>
      </section>

      {rotation && (
        <section className="ch-arrival rounded-lg border border-border bg-background p-4">
          <h2 className="font-semibold text-foreground">{copy.rotate} {copy.credential} #{rotation.credential.id}</h2>
          <fieldset className="mt-4">
            <legend className="text-sm font-medium text-foreground">{copy.replacementScopes}</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {MACHINE_PRINCIPAL_SCOPES.map((scope) => (
                <label key={scope.value} className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={rotationScopes.includes(scope.value)}
                    onChange={() => toggleRotationScope(scope.value)}
                  />
                  {scope.value}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              disabled={rotationScopes.length === 0}
              onClick={() => void confirmRotation()}
              className="ch-interactive rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 active:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
            >
              {copy.confirmRotation}
            </button>
            <button
              type="button"
              onClick={() => setRotation(null)}
              className="ch-interactive rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {copy.cancelRotation}
            </button>
          </div>
        </section>
      )}

      {(error || listFailed) && <p role="alert" className="ch-arrival text-sm text-destructive">{error ?? copy.requestFailed}</p>}

      <section className="rounded-lg border border-border bg-background p-4">
        <h2 className="font-semibold text-foreground">{copy.listTitle}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{copy.overlapNotice}</p>
        {loading ? (
          <div role="status" aria-busy="true" className="mt-4 space-y-2.5">
            <span className="sr-only">{copy.loading}</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : items.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <caption className="sr-only">{copy.listTitle}</caption>
              <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-2 py-2">{copy.nameLabel}</th>
                  <th scope="col" className="px-2 py-2">{copy.credential}</th>
                  <th scope="col" className="px-2 py-2">{copy.expires}</th>
                  <th scope="col" className="px-2 py-2">{copy.owner}</th>
                  <th scope="col" className="px-2 py-2">{copy.personalLastUsed}</th>
                  <th scope="col" className="px-2 py-2">{copy.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.flatMap((item) => item.credentials.map((credential) => {
                  const status = machineCredentialStatus(item, credential);
                  const pendingAction = pendingActionById.get(credential.id);
                  const pending = pendingAction !== undefined;
                  return (
                    <tr
                      key={credential.id}
                      className="transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45"
                    >
                      <th scope="row" className="px-2 py-3 font-medium text-foreground">{item.name}</th>
                      <td className="ch-num px-2 py-3 text-muted-foreground">
                        <div>{copy.credential} #{credential.id}</div>
                        {credential.scopes && credential.scopes.length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1" aria-label={copy.scopesLabel}>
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
                      </td>
                      <td className="ch-num px-2 py-3 text-muted-foreground">
                        {new Date(credential.expiresAt).toLocaleDateString()}
                        <span className="ml-2 text-xs">{copy[status]}</span>
                      </td>
                      <td className="ch-num px-2 py-3 text-muted-foreground">{item.ownerUserId ? `#${item.ownerUserId}` : copy.servicePrincipal}</td>
                      <td className="ch-num px-2 py-3 text-muted-foreground">{credential.lastUsedAt ? new Date(credential.lastUsedAt).toLocaleString() : copy.personalNeverUsed}</td>
                      <td className="px-2 py-3">
                        <div className="flex gap-2">
                          {item.ownerUserId == null ? (
                            <button
                              type="button"
                              disabled={status !== "active" || pending}
                              onClick={() => {
                                setRotation({ item, credential });
                                setRotationScopes([]);
                              }}
                              className="ch-interactive inline-flex items-center justify-center rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <StablePendingLabel
                                pending={pendingAction === "rotate"}
                                idle={copy.rotate}
                                pendingLabel={copy.rotating}
                              />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            disabled={status === "revoked" || status === "expired" || pending}
                            onClick={() => void handleRevoke(item, credential)}
                            className="ch-interactive inline-flex items-center justify-center rounded-md border border-destructive/50 px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/40 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <StablePendingLabel
                              pending={pendingAction === "revoke"}
                              idle={copy.revoke}
                              pendingLabel={copy.revoking}
                            />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
