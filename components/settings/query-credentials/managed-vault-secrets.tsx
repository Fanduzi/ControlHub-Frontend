"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KeyRound, Layers, Plus, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  deleteManagedCredentialSecret,
  listManagedCredentialSecrets,
  rewrapManagedCredentialSecrets,
  upsertManagedCredentialSecret,
} from "@/services/query-credentials";
import type { QueryCredentialSecretSummary } from "@/types/query-credential";
import { SecretSourceBadge } from "./secret-source-badge";

const CREDENTIAL_REF_RE = /^[A-Z0-9_]{1,64}$/;

function formatIsoDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toISOString().replace("T", " ").slice(0, 19) + "Z";
}

export function ManagedVaultSecretsSection({
  onSecretsChanged,
}: {
  onSecretsChanged: () => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const tErrors = useTranslations("errors");

  const [items, setItems] = useState<QueryCredentialSecretSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [rotateMode, setRotateMode] = useState(false);
  const [credentialRef, setCredentialRef] = useState("");
  const [dsn, setDsn] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] =
    useState<QueryCredentialSecretSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [rewrapOpen, setRewrapOpen] = useState(false);
  const [rewrapping, setRewrapping] = useState(false);

  const distinctKeyIds = useMemo(
    () => [...new Set(items.map((item) => item.keyId).filter(Boolean))],
    [items],
  );
  const hasMixedKeys = distinctKeyIds.length > 1;

  const fetchControllerRef = useRef<AbortController | null>(null);

  const loadSecrets = useCallback(async () => {
    fetchControllerRef.current?.abort();
    const controller = new AbortController();
    fetchControllerRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const response = await listManagedCredentialSecrets({
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setItems(response?.items ?? []);
    } catch (err) {
      if (controller.signal.aborted) return;
      setLoadError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : t("vault.loadFailed"),
      );
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [t, tErrors]);

  useEffect(() => {
    void loadSecrets();
    return () => {
      fetchControllerRef.current?.abort();
    };
  }, [loadSecrets]);

  function openStoreDialog() {
    setRotateMode(false);
    setCredentialRef("");
    setDsn("");
    setFormError(null);
    setDialogOpen(true);
  }

  function openRotateDialog(summary: QueryCredentialSecretSummary) {
    setRotateMode(true);
    setCredentialRef(summary.credentialRef);
    setDsn("");
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFeedback(null);
    setBannerError(null);

    const normalizedRef = credentialRef.trim();
    if (!CREDENTIAL_REF_RE.test(normalizedRef)) {
      setFormError(t("vault.validation.refInvalid"));
      return;
    }
    if (dsn.trim().length === 0) {
      setFormError(t("vault.validation.dsnRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const saved = await upsertManagedCredentialSecret(normalizedRef, dsn);
      setDsn("");
      setDialogOpen(false);
      setFeedback(
        rotateMode
          ? t("vault.feedback.rotated", { ref: saved.credentialRef })
          : t("vault.feedback.stored", { ref: saved.credentialRef }),
      );
      await loadSecrets();
      onSecretsChanged();
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    setBannerError(null);
    try {
      await deleteManagedCredentialSecret(deleteTarget.credentialRef);
      const removedRef = deleteTarget.credentialRef;
      setDeleteTarget(null);
      setFeedback(t("vault.feedback.deleted", { ref: removedRef }));
      await loadSecrets();
      onSecretsChanged();
    } catch (err) {
      setDeleteTarget(null);
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setDeleting(false);
    }
  }

  async function handleConfirmRewrap() {
    setRewrapping(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const result = await rewrapManagedCredentialSecrets();
      setRewrapOpen(false);
      setFeedback(
        t("vault.feedback.rewrapped", {
          primaryKeyId: result.primaryKeyId,
          rewrappedCount: result.rewrappedCount,
          skippedCount: result.skippedCount,
          totalCount: result.totalCount,
        }),
      );
      await loadSecrets();
      onSecretsChanged();
    } catch (err) {
      setRewrapOpen(false);
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setRewrapping(false);
    }
  }

  return (
    <section
      aria-labelledby="managed-vault-secrets-title"
      data-testid="managed-vault-secrets-section"
      className="rounded-xl border border-border bg-card p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <KeyRound className="size-4 text-primary" aria-hidden />
            <h2
              id="managed-vault-secrets-title"
              className="text-base font-semibold text-foreground"
            >
              {t("vault.title")}
            </h2>
            {hasMixedKeys ? (
              <Badge
                variant="outline"
                data-testid="vault-mixed-keys-badge"
                className="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300"
              >
                {t("vault.mixedKeysBadge", { count: distinctKeyIds.length })}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground max-w-2xl">
            {t("vault.description")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || rewrapping}
            onClick={() => void loadSecrets()}
          >
            <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
            {t("vault.refreshButton")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="vault-rewrap-button"
            disabled={loading || rewrapping}
            onClick={() => setRewrapOpen(true)}
          >
            <Layers className="mr-1.5 size-3.5" aria-hidden />
            <StablePendingLabel
              pending={rewrapping}
              idle={t("vault.rewrapButton")}
              pendingLabel={t("vault.rewrapping")}
            />
          </Button>
          <Button type="button" size="sm" onClick={openStoreDialog}>
            <Plus className="mr-1.5 size-3.5" aria-hidden />
            {t("vault.addButton")}
          </Button>
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-700 dark:text-emerald-300"
        >
          {feedback}
        </p>
      ) : null}

      {bannerError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
        >
          {bannerError}
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          title={t("vault.emptyTitle")}
          description={t("vault.emptyDescription")}
        />
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border bg-background">
          {items.map((item) => (
            <div
              key={item.credentialRef}
              data-testid={`vault-secret-row-${item.credentialRef}`}
              className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-medium text-foreground">
                    {item.credentialRef}
                  </span>
                  <SecretSourceBadge source="managed" />
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {t("vault.keyIdLabel", { keyId: item.keyId })}
                  </Badge>
                  {item.hasEnvFallback ? (
                    <Badge variant="outline" className="text-[11px]">
                      {t("vault.envFallbackBadge")}
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {t("vault.rotatedAt", {
                    date: formatIsoDate(item.rotatedAt),
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openRotateDialog(item)}
                >
                  <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
                  {t("vault.rotateButton")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setDeleteTarget(item)}
                >
                  <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                  {t("vault.deleteButton")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Write-only encrypted secret upsert / rotation dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!submitting) {
            setDialogOpen(open);
            if (!open) {
              setDsn("");
              setFormError(null);
            }
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {rotateMode
                ? t("vault.dialog.rotateTitle")
                : t("vault.dialog.storeTitle")}
            </DialogTitle>
            <DialogDescription>{t("vault.dialog.description")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
            <div className="space-y-1.5">
              <label
                htmlFor="vault-secret-ref"
                className="text-sm font-medium text-foreground"
              >
                {t("vault.dialog.refLabel")}
              </label>
              <Input
                id="vault-secret-ref"
                value={credentialRef}
                onChange={(e) => setCredentialRef(e.target.value)}
                placeholder={t("vault.dialog.refPlaceholder")}
                disabled={submitting || rotateMode}
                maxLength={64}
                className="font-mono"
              />
              <p className="text-xs text-muted-foreground">
                {t("vault.dialog.refHint")}
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="vault-secret-dsn"
                className="text-sm font-medium text-foreground"
              >
                {t("vault.dialog.dsnLabel")}
              </label>
              <Input
                id="vault-secret-dsn"
                type="password"
                autoComplete="new-password"
                value={dsn}
                onChange={(e) => setDsn(e.target.value)}
                placeholder={t("vault.dialog.dsnPlaceholder")}
                disabled={submitting}
              />
              <p className="text-xs text-muted-foreground">
                {t("vault.dialog.dsnHint")}
              </p>
            </div>

            {formError ? (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={submitting}
              >
                {t("vault.dialog.cancel")}
              </Button>
              <Button type="submit" disabled={submitting}>
                <StablePendingLabel
                  pending={submitting}
                  idle={
                    rotateMode
                      ? t("vault.dialog.saveRotate")
                      : t("vault.dialog.saveStore")
                  }
                  pendingLabel={t("vault.dialog.saving")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setDeleteTarget(null);
          }
        }}
      >
        <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("vault.deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? deleteTarget.hasEnvFallback
                  ? t("vault.deleteDialog.descriptionFallback", {
                      ref: deleteTarget.credentialRef,
                    })
                  : t("vault.deleteDialog.descriptionFailClosed", {
                      ref: deleteTarget.credentialRef,
                    })
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("vault.dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                void handleConfirmDelete();
              }}
            >
              <StablePendingLabel
                pending={deleting}
                idle={t("vault.deleteDialog.confirm")}
                pendingLabel={t("vault.deleteDialog.deleting")}
              />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Master-key rewrap confirmation dialog */}
      <AlertDialog
        open={rewrapOpen}
        onOpenChange={(open) => {
          if (!rewrapping) {
            setRewrapOpen(open);
          }
        }}
      >
        <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("vault.rewrapDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("vault.rewrapDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rewrapping}>
              {t("vault.dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rewrapping}
              data-testid="vault-rewrap-confirm"
              onClick={(event) => {
                event.preventDefault();
                void handleConfirmRewrap();
              }}
            >
              <StablePendingLabel
                pending={rewrapping}
                idle={t("vault.rewrapDialog.confirm")}
                pendingLabel={t("vault.rewrapDialog.rewrapping")}
              />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
