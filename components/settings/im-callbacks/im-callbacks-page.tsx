"use client";

import { type FormEvent, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  Power,
  Shield,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { ImProviderBadge } from "@/components/ops/integration-provider-badges";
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
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  createIMCallback,
  deleteIMCallback,
  listIMCallbacks,
  rewrapIMCallbacks,
  updateIMCallback,
} from "@/services/im-callbacks";
import type { IMCallbackConfig } from "@/types/im-callback";
import {
  INITIAL_IM_CALLBACK_FORM,
  ImCallbackFormDialog,
  type IMCallbackFormState,
} from "./im-callback-form-dialog";
import { ImIdentitiesPanel } from "./im-identities-panel";

export function ImCallbacksPage() {
  const t = useTranslations("imCallbacks");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<IMCallbackConfig | null>(null);
  const [form, setForm] = useState<IMCallbackFormState>(
    INITIAL_IM_CALLBACK_FORM,
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<IMCallbackConfig | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [rewrapOpen, setRewrapOpen] = useState(false);
  const [rewrapping, setRewrapping] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const query = useQuery({
    queryKey: ["im-callbacks"],
    queryFn: ({ signal }) => listIMCallbacks({ signal }),
    enabled: isAdmin === true,
    retry: false,
  });

  function openCreateDialog() {
    setEditing(null);
    setForm(INITIAL_IM_CALLBACK_FORM);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEditDialog(cfg: IMCallbackConfig) {
    setEditing(cfg);
    setForm({
      name: cfg.name,
      provider: cfg.provider,
      expectedTenantId: cfg.expectedTenantId,
      signingSecret: "",
      verificationToken: "",
      clearVerificationToken: false,
      isActive: cfg.isActive,
    });
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleCopyUrl(cfg: IMCallbackConfig) {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/api/v1/im-callbacks/${cfg.callbackKey}`;
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedId(cfg.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === cfg.id ? null : prev));
      }, 2000);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFeedback(null);
    setBannerError(null);

    if (!form.name.trim()) {
      setFormError(t("validation.nameRequired"));
      return;
    }
    if (!form.expectedTenantId.trim()) {
      setFormError(t("validation.tenantRequired"));
      return;
    }
    if (!editing && !form.signingSecret.trim()) {
      setFormError(t("validation.signingSecretRequired"));
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        const updated = await updateIMCallback(editing.id, {
          name: form.name.trim(),
          expectedTenantId: form.expectedTenantId.trim(),
          ...(form.signingSecret.trim()
            ? { signingSecret: form.signingSecret.trim() }
            : {}),
          ...(form.clearVerificationToken
            ? { verificationToken: null }
            : form.verificationToken.trim()
              ? { verificationToken: form.verificationToken.trim() }
              : {}),
          isActive: form.isActive,
          version: editing.version,
        });
        setFeedback(t("feedback.updated", { name: updated.name }));
      } else {
        const created = await createIMCallback({
          name: form.name.trim(),
          provider: form.provider,
          expectedTenantId: form.expectedTenantId.trim(),
          signingSecret: form.signingSecret.trim(),
          ...(form.verificationToken.trim()
            ? { verificationToken: form.verificationToken.trim() }
            : {}),
          isActive: form.isActive,
        });
        setFeedback(t("feedback.created", { name: created.name }));
      }
      setDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["im-callbacks"] });
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(cfg: IMCallbackConfig) {
    setTogglingId(cfg.id);
    setFeedback(null);
    setBannerError(null);
    try {
      const updated = await updateIMCallback(cfg.id, {
        isActive: !cfg.isActive,
        version: cfg.version,
      });
      setFeedback(
        updated.isActive
          ? t("feedback.enabled", { name: updated.name })
          : t("feedback.disabled", { name: updated.name }),
      );
      await queryClient.invalidateQueries({ queryKey: ["im-callbacks"] });
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const name = deleteTarget.name;
      await deleteIMCallback(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback(t("feedback.deleted", { name }));
      await queryClient.invalidateQueries({ queryKey: ["im-callbacks"] });
    } catch (err) {
      setDeleteTarget(null);
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setDeleting(false);
    }
  }

  async function handleRewrapConfirm() {
    setRewrapping(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const res = await rewrapIMCallbacks();
      setRewrapOpen(false);
      setFeedback(
        t("feedback.rewrapped", {
          keyId: res.primaryKeyId,
          rewrapped: res.rewrappedCount,
          skipped: res.skippedCount,
          total: res.totalCount,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: ["im-callbacks"] });
    } catch (err) {
      setRewrapOpen(false);
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setRewrapping(false);
    }
  }

  if (isAdmin === null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
          actions={
            <Link
              href="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
          }
        />
        <DetailPanel
          title={t("restrictedTitle")}
          description={t("restrictedDescription")}
        >
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Shield className="size-4 shrink-0" aria-hidden />
            {t("restrictedDescription")}
          </p>
        </DetailPanel>
      </div>
    );
  }

  const items = query.data?.items ?? [];

  return (
    <div className="space-y-6" data-testid="im-callbacks-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="im-callbacks-rewrap-button"
              disabled={rewrapping}
              onClick={() => setRewrapOpen(true)}
            >
              <KeyRound className="mr-1.5 size-3.5" aria-hidden />
              {t("rewrapButton")}
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="im-callback-create-button"
              onClick={openCreateDialog}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("createButton")}
            </Button>
          </div>
        }
      />

      <div
        role="note"
        data-testid="im-callbacks-nonprod-notice"
        className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-foreground"
      >
        <ShieldAlert
          className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
          aria-hidden
        />
        <div>
          <p className="font-semibold">{t("nonProdNoticeTitle")}</p>
          <p className="mt-0.5 text-muted-foreground">
            {t("nonProdNoticeDescription")}
          </p>
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="im-callbacks-feedback"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {bannerError ? (
        <p
          role="alert"
          data-testid="im-callbacks-error"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive"
        >
          {bannerError}
        </p>
      ) : null}

      <DetailPanel title={t("listTitle")} description={t("listDescription")}>
        {query.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {query.error instanceof ApiError
              ? controlledErrorCopy(tErrors, query.error)
              : tErrors("unexpected")}
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        ) : (
          <div className="divide-y divide-border">
            {items.map((cfg) => (
              <div
                key={cfg.id}
                data-testid={`im-callback-row-${cfg.id}`}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">
                      {cfg.name}
                    </span>
                    <ImProviderBadge provider={cfg.provider} />
                    <Badge
                      variant={cfg.isActive ? "secondary" : "outline"}
                      data-testid={`im-callback-status-${cfg.id}`}
                    >
                      {cfg.isActive
                        ? t("status.active")
                        : t("status.paused")}
                    </Badge>
                    {cfg.hasSigningSecret ? (
                      <Badge variant="outline">
                        {t("badges.signingSecretSealed")}
                      </Badge>
                    ) : null}
                    {cfg.hasVerificationToken ? (
                      <Badge variant="outline">
                        {t("badges.verificationTokenSealed")}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="truncate rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                      /api/v1/im-callbacks/{cfg.callbackKey}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      data-testid={`im-callback-copy-url-${cfg.id}`}
                      onClick={() => void handleCopyUrl(cfg)}
                    >
                      {copiedId === cfg.id ? (
                        <>
                          <Check className="mr-1 size-3" aria-hidden />
                          {t("actions.copied")}
                        </>
                      ) : (
                        <>
                          <Copy className="mr-1 size-3" aria-hidden />
                          {t("actions.copyUrl")}
                        </>
                      )}
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {t("meta.tenant")}:{" "}
                      <strong className="font-mono font-medium text-foreground">
                        {cfg.expectedTenantId}
                      </strong>
                    </span>
                    <span>
                      {t("meta.lastReceived")}:{" "}
                      <strong className="font-medium text-foreground">
                        {cfg.lastReceivedAt
                          ? formatDateTime(cfg.lastReceivedAt, locale)
                          : t("meta.never")}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={togglingId === cfg.id}
                    data-testid={`im-callback-toggle-${cfg.id}`}
                    onClick={() => void handleToggleActive(cfg)}
                  >
                    <Power className="mr-1.5 size-3.5" aria-hidden />
                    {cfg.isActive
                      ? t("actions.disable")
                      : t("actions.enable")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`im-callback-edit-${cfg.id}`}
                    onClick={() => openEditDialog(cfg)}
                  >
                    <Pencil className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.edit")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`im-callback-delete-${cfg.id}`}
                    onClick={() => setDeleteTarget(cfg)}
                  >
                    <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.delete")}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </DetailPanel>

      <ImIdentitiesPanel />

      <ImCallbackFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        form={form}
        onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        formError={formError}
        submitting={submitting}
        onSubmit={(e) => void handleSubmit(e)}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDialog.description", {
                name: deleteTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              data-testid="im-callback-delete-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteConfirm();
              }}
            >
              <StablePendingLabel
                pending={deleting}
                idle={t("deleteDialog.confirm")}
                pendingLabel={t("deleteDialog.deleting")}
              />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={rewrapOpen}
        onOpenChange={(open) => {
          if (!rewrapping) setRewrapOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("rewrapDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("rewrapDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rewrapping}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rewrapping}
              data-testid="im-callbacks-rewrap-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleRewrapConfirm();
              }}
            >
              <StablePendingLabel
                pending={rewrapping}
                idle={t("rewrapDialog.confirm")}
                pendingLabel={t("rewrapDialog.rewrapping")}
              />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
