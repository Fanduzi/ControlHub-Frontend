"use client";

import { type FormEvent, useMemo, useState } from "react";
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
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { CiProviderBadge } from "@/components/ops/integration-provider-badges";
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
  createCIIntegration,
  deleteCIIntegration,
  listCIIntegrations,
  rewrapCIIntegrations,
  updateCIIntegration,
} from "@/services/ci-integrations";
import { listEnvironments } from "@/services/settings";
import { listPublicTeams } from "@/services/teams";
import type {
  CIIntegration,
  CIIntegrationWithSecret,
} from "@/types/ci-integration";
import {
  INITIAL_CI_INTEGRATION_FORM,
  CiIntegrationFormDialog,
  type CIIntegrationFormState,
} from "./ci-integration-form-dialog";
import { CiIntegrationSecretDialog } from "./ci-integration-secret-dialog";

function parseOptionalId(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function CiIntegrationsPage() {
  const t = useTranslations("ciIntegrations");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CIIntegration | null>(null);
  const [form, setForm] = useState<CIIntegrationFormState>(
    INITIAL_CI_INTEGRATION_FORM,
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [revealedSecret, setRevealedSecret] =
    useState<CIIntegrationWithSecret | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CIIntegration | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [rewrapOpen, setRewrapOpen] = useState(false);
  const [rewrapping, setRewrapping] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const query = useQuery({
    queryKey: ["ci-integrations"],
    queryFn: ({ signal }) => listCIIntegrations({ signal }),
    enabled: isAdmin === true,
    retry: false,
  });

  const refsQuery = useQuery({
    queryKey: ["ci-integrations-refs"],
    enabled: isAdmin === true,
    queryFn: async () => {
      const [environments, teamsRes] = await Promise.all([
        listEnvironments().catch(() => []),
        listPublicTeams().catch(() => ({ items: [] })),
      ]);
      return { environments, teams: teamsRes.items };
    },
  });

  const environments = useMemo(
    () => refsQuery.data?.environments ?? [],
    [refsQuery.data?.environments],
  );
  const teams = useMemo(
    () => refsQuery.data?.teams ?? [],
    [refsQuery.data?.teams],
  );
  const envNameMap = useMemo(
    () => new Map(environments.map((e) => [e.id, e.name])),
    [environments],
  );
  const teamNameMap = useMemo(
    () => new Map(teams.map((tm) => [tm.id, tm.name])),
    [teams],
  );

  function openCreateDialog() {
    setEditing(null);
    setForm(INITIAL_CI_INTEGRATION_FORM);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEditDialog(item: CIIntegration) {
    setEditing(item);
    setForm({
      name: item.name,
      provider: item.provider,
      allowedEnvironmentId: item.allowedEnvironmentId
        ? String(item.allowedEnvironmentId)
        : "",
      defaultEnvironmentId: item.defaultEnvironmentId
        ? String(item.defaultEnvironmentId)
        : "",
      defaultTeamId: item.defaultTeamId ? String(item.defaultTeamId) : "",
      allowedSourceUrlPrefix: item.allowedSourceUrlPrefix ?? "",
      autoCreateIncidentOnFailure: item.autoCreateIncidentOnFailure,
      isActive: item.isActive,
    });
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleCopyUrl(item: CIIntegration) {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/api/v1/ci-webhooks/${item.integrationKey}`;
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedId(item.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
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

    setSubmitting(true);
    try {
      const common = {
        name: form.name.trim(),
        allowedEnvironmentId: parseOptionalId(form.allowedEnvironmentId),
        defaultEnvironmentId: parseOptionalId(form.defaultEnvironmentId),
        defaultTeamId: parseOptionalId(form.defaultTeamId),
        allowedSourceUrlPrefix: form.allowedSourceUrlPrefix.trim() || null,
        autoCreateIncidentOnFailure: form.autoCreateIncidentOnFailure,
        isActive: form.isActive,
      };
      if (editing) {
        const updated = await updateCIIntegration(editing.id, {
          ...common,
          version: editing.version,
        });
        setFeedback(t("feedback.updated", { name: updated.name }));
        setDialogOpen(false);
      } else {
        const created = await createCIIntegration({
          ...common,
          provider: form.provider,
        });
        setFeedback(t("feedback.created", { name: created.integration.name }));
        setDialogOpen(false);
        setRevealedSecret(created);
      }
      await queryClient.invalidateQueries({ queryKey: ["ci-integrations"] });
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

  async function handleToggleActive(item: CIIntegration) {
    setTogglingId(item.id);
    setFeedback(null);
    setBannerError(null);
    try {
      const updated = await updateCIIntegration(item.id, {
        isActive: !item.isActive,
        version: item.version,
      });
      setFeedback(
        updated.isActive
          ? t("feedback.enabled", { name: updated.name })
          : t("feedback.disabled", { name: updated.name }),
      );
      await queryClient.invalidateQueries({ queryKey: ["ci-integrations"] });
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
      await deleteCIIntegration(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback(t("feedback.deleted", { name }));
      await queryClient.invalidateQueries({ queryKey: ["ci-integrations"] });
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
      const res = await rewrapCIIntegrations();
      setRewrapOpen(false);
      setFeedback(
        t("feedback.rewrapped", {
          keyId: res.primaryKeyId,
          rewrapped: res.rewrappedCount,
          skipped: res.skippedCount,
          total: res.totalCount,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: ["ci-integrations"] });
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
    <div className="space-y-6" data-testid="ci-integrations-page">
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
              data-testid="ci-integrations-rewrap-button"
              disabled={rewrapping}
              onClick={() => setRewrapOpen(true)}
            >
              <KeyRound className="mr-1.5 size-3.5" aria-hidden />
              {t("rewrapButton")}
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="ci-integration-create-button"
              onClick={openCreateDialog}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("createButton")}
            </Button>
          </div>
        }
      />

      <div
        data-testid="ci-integrations-security-note"
        className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs text-foreground"
      >
        <ShieldCheck
          className="mt-0.5 size-4 shrink-0 text-primary"
          aria-hidden
        />
        <div>
          <p className="font-semibold">{t("securityNoteTitle")}</p>
          <p className="mt-0.5 text-muted-foreground">
            {t("securityNoteDescription")}
          </p>
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="ci-integrations-feedback"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {bannerError ? (
        <p
          role="alert"
          data-testid="ci-integrations-error"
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
            {items.map((item) => (
              <div
                key={item.id}
                data-testid={`ci-integration-row-${item.id}`}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">
                      {item.name}
                    </span>
                    <CiProviderBadge provider={item.provider} />
                    <Badge
                      variant={item.isActive ? "secondary" : "outline"}
                      data-testid={`ci-integration-status-${item.id}`}
                    >
                      {item.isActive
                        ? t("status.enabled")
                        : t("status.disabled")}
                    </Badge>
                    {item.autoCreateIncidentOnFailure ? (
                      <Badge variant="outline">
                        {t("badges.autoIncident")}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="truncate rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                      /api/v1/ci-webhooks/{item.integrationKey}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      data-testid={`ci-integration-copy-url-${item.id}`}
                      onClick={() => void handleCopyUrl(item)}
                    >
                      {copiedId === item.id ? (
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
                      {t("meta.allowedEnv")}:{" "}
                      <strong className="font-medium text-foreground">
                        {item.allowedEnvironmentId
                          ? (envNameMap.get(item.allowedEnvironmentId) ??
                            `#${item.allowedEnvironmentId}`)
                          : t("dialog.anyOption")}
                      </strong>
                    </span>
                    <span>
                      {t("meta.defaultEnv")}:{" "}
                      <strong className="font-medium text-foreground">
                        {item.defaultEnvironmentId
                          ? (envNameMap.get(item.defaultEnvironmentId) ??
                            `#${item.defaultEnvironmentId}`)
                          : t("dialog.noneOption")}
                      </strong>
                    </span>
                    <span>
                      {t("meta.defaultTeam")}:{" "}
                      <strong className="font-medium text-foreground">
                        {item.defaultTeamId
                          ? (teamNameMap.get(item.defaultTeamId) ??
                            `#${item.defaultTeamId}`)
                          : t("dialog.noneOption")}
                      </strong>
                    </span>
                    {item.allowedSourceUrlPrefix ? (
                      <span>
                        {t("meta.sourcePrefix")}:{" "}
                        <strong className="font-mono font-medium text-foreground">
                          {item.allowedSourceUrlPrefix}
                        </strong>
                      </span>
                    ) : null}
                    <span>
                      {t("meta.lastReceived")}:{" "}
                      <strong className="font-medium text-foreground">
                        {item.lastIngestedAt
                          ? formatDateTime(item.lastIngestedAt, locale)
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
                    disabled={togglingId === item.id}
                    data-testid={`ci-integration-toggle-${item.id}`}
                    onClick={() => void handleToggleActive(item)}
                  >
                    <Power className="mr-1.5 size-3.5" aria-hidden />
                    {item.isActive
                      ? t("actions.disable")
                      : t("actions.enable")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`ci-integration-edit-${item.id}`}
                    onClick={() => openEditDialog(item)}
                  >
                    <Pencil className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.edit")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`ci-integration-delete-${item.id}`}
                    onClick={() => setDeleteTarget(item)}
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

      <CiIntegrationFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        form={form}
        onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        environments={environments}
        teams={teams}
        formError={formError}
        submitting={submitting}
        onSubmit={(e) => void handleSubmit(e)}
      />

      <CiIntegrationSecretDialog
        revealed={revealedSecret}
        onClose={() => setRevealedSecret(null)}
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
              data-testid="ci-integration-delete-confirm"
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
              data-testid="ci-integrations-rewrap-confirm"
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
