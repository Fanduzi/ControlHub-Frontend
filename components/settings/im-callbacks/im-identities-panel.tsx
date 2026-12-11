"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, UserCheck } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  createIMIdentity,
  deleteIMIdentity,
  listIMIdentities,
} from "@/services/im-callbacks";
import { listManagedUsers } from "@/services/users";
import type { IMProvider, UserIMIdentity } from "@/types/im-callback";
import { IM_PROVIDERS } from "./im-callback-form-dialog";

export function ImIdentitiesPanel() {
  const t = useTranslations("imCallbacks.identities");
  const tProviders = useTranslations("ops.providers.im");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [providerFilter, setProviderFilter] = useState<"" | IMProvider>("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [provider, setProvider] = useState<IMProvider>("slack");
  const [externalTenantId, setExternalTenantId] = useState("");
  const [externalUserId, setExternalUserId] = useState("");
  const [displayHandle, setDisplayHandle] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UserIMIdentity | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const identitiesQuery = useQuery({
    queryKey: ["im-identities", providerFilter],
    queryFn: ({ signal }) =>
      listIMIdentities(
        providerFilter ? { provider: providerFilter } : {},
        { signal },
      ),
    retry: false,
  });

  const usersQuery = useQuery({
    queryKey: ["im-identities-users"],
    queryFn: () => listManagedUsers({ status: "active" }),
    retry: false,
  });

  const items = useMemo(
    () => identitiesQuery.data?.items ?? [],
    [identitiesQuery.data?.items],
  );
  const users = useMemo(
    () => usersQuery.data?.items ?? [],
    [usersQuery.data?.items],
  );

  function openCreateDialog() {
    setUserId(users[0] ? String(users[0].id) : "");
    setProvider("slack");
    setExternalTenantId("");
    setExternalUserId("");
    setDisplayHandle("");
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFeedback(null);
    setBannerError(null);

    const parsedUserId = Number(userId);
    if (!Number.isSafeInteger(parsedUserId) || parsedUserId <= 0) {
      setFormError(t("validation.userRequired"));
      return;
    }
    if (!externalTenantId.trim()) {
      setFormError(t("validation.tenantRequired"));
      return;
    }
    if (!externalUserId.trim()) {
      setFormError(t("validation.externalUserRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createIMIdentity({
        userId: parsedUserId,
        provider,
        externalTenantId: externalTenantId.trim(),
        externalUserId: externalUserId.trim(),
        displayHandle: displayHandle.trim() || undefined,
      });
      setDialogOpen(false);
      setFeedback(
        t("feedback.created", {
          externalUserId: created.externalUserId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: ["im-identities"] });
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

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const extId = deleteTarget.externalUserId;
      await deleteIMIdentity(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback(t("feedback.deleted", { externalUserId: extId }));
      await queryClient.invalidateQueries({ queryKey: ["im-identities"] });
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

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <div className="space-y-4" data-testid="im-identities-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            aria-label={t("filterProvider")}
            data-testid="im-identity-provider-filter"
            value={providerFilter}
            onChange={(e) =>
              setProviderFilter(e.target.value as "" | IMProvider)
            }
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            <option value="">{t("allProviders")}</option>
            {IM_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {tProviders(p)}
              </option>
            ))}
          </select>

          <Button
            type="button"
            size="sm"
            className="h-8"
            data-testid="im-identity-create-button"
            onClick={openCreateDialog}
          >
            <Plus className="mr-1.5 size-3.5" aria-hidden />
            {t("createButton")}
          </Button>
        </div>

        {feedback ? (
          <p
            role="status"
            data-testid="im-identities-feedback"
            className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
          >
            {feedback}
          </p>
        ) : null}

        {bannerError ? (
          <p
            role="alert"
            data-testid="im-identities-error"
            className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {bannerError}
          </p>
        ) : null}

        {identitiesQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : identitiesQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {identitiesQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, identitiesQuery.error)
              : tErrors("unexpected")}
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="im-identities-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("columns.operator")}</TableHead>
                  <TableHead>{t("columns.providerIdentity")}</TableHead>
                  <TableHead>{t("columns.tenant")}</TableHead>
                  <TableHead>{t("columns.externalUserId")}</TableHead>
                  <TableHead>{t("columns.boundAt")}</TableHead>
                  <TableHead className="text-right">
                    {t("columns.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow
                    key={item.id}
                    data-testid={`im-identity-row-${item.id}`}
                  >
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <UserCheck
                          className="size-3.5 shrink-0 text-primary"
                          aria-hidden
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-foreground">
                            {item.userDisplayName || `#${item.userId}`}
                          </p>
                          {item.userEmail ? (
                            <p className="text-[11px] text-muted-foreground">
                              {item.userEmail}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <ImProviderBadge
                        provider={item.provider}
                        identityLabel={
                          item.displayHandle || item.externalUserId
                        }
                        verified
                      />
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {item.externalTenantId}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-foreground">
                      {item.externalUserId}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                      {formatDateTime(item.createdAt, locale)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        data-testid={`im-identity-delete-${item.id}`}
                        onClick={() => setDeleteTarget(item)}
                      >
                        <Trash2
                          className="size-3.5 text-destructive"
                          aria-hidden
                        />
                        <span className="sr-only">{t("deleteAction")}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent
          data-testid="im-identity-form-dialog"
          className="sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>{t("dialog.title")}</DialogTitle>
            <DialogDescription>{t("dialog.description")}</DialogDescription>
          </DialogHeader>

          <form className="space-y-3.5" onSubmit={(e) => void handleSubmit(e)}>
            <div className="space-y-1.5">
              <label
                htmlFor="im-id-user-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.userLabel")}
              </label>
              <select
                id="im-id-user-select"
                data-testid="im-id-user-select"
                value={userId}
                disabled={submitting}
                onChange={(e) => setUserId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="">{t("dialog.userPlaceholder")}</option>
                {users.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.displayName} ({u.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="im-id-provider-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.providerLabel")}
              </label>
              <select
                id="im-id-provider-select"
                data-testid="im-id-provider-select"
                value={provider}
                disabled={submitting}
                onChange={(e) => setProvider(e.target.value as IMProvider)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {IM_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {tProviders(p)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="im-id-tenant-input"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.tenantLabel")}
              </label>
              <Input
                id="im-id-tenant-input"
                data-testid="im-id-tenant-input"
                value={externalTenantId}
                onChange={(e) => setExternalTenantId(e.target.value)}
                placeholder={t("dialog.tenantPlaceholder")}
                maxLength={128}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="im-id-ext-user-input"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.externalUserLabel")}
              </label>
              <Input
                id="im-id-ext-user-input"
                data-testid="im-id-ext-user-input"
                value={externalUserId}
                onChange={(e) => setExternalUserId(e.target.value)}
                placeholder={t("dialog.externalUserPlaceholder")}
                maxLength={191}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="im-id-handle-input"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.displayHandleLabel")}
              </label>
              <Input
                id="im-id-handle-input"
                data-testid="im-id-handle-input"
                value={displayHandle}
                onChange={(e) => setDisplayHandle(e.target.value)}
                placeholder={t("dialog.displayHandlePlaceholder")}
                maxLength={128}
                disabled={submitting}
              />
            </div>

            {formError ? (
              <p
                role="alert"
                data-testid="im-id-form-error"
                className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setDialogOpen(false)}
              >
                {t("dialog.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                data-testid="im-id-form-submit"
              >
                <StablePendingLabel
                  pending={submitting}
                  idle={t("dialog.submit")}
                  pendingLabel={t("dialog.saving")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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
                externalUserId: deleteTarget?.externalUserId ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              data-testid="im-identity-delete-confirm"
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
    </DetailPanel>
  );
}
