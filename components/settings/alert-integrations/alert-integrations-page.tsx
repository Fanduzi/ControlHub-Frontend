"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BellRing,
  KeyRound,
  Pencil,
  Plus,
  Power,
  Shield,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import {
  createAlertIntegration,
  deleteAlertIntegration,
  listAlertIntegrations,
  rotateAlertIntegrationSecret,
  updateAlertIntegration,
} from "@/services/alert-integrations";
import { ApiError } from "@/services/api-client";
import { listEnvironments, listOwners } from "@/services/settings";
import { listPublicTeams } from "@/services/teams";
import type {
  AlertIntegration,
  AlertIntegrationWithSecret,
} from "@/types/incident";
import {
  AlertIntegrationFormDialog,
  type AlertIntegrationFormState,
} from "./alert-integration-form-dialog";
import { AlertIntegrationSecretDialog } from "./alert-integration-secret-dialog";

const INITIAL_FORM: AlertIntegrationFormState = {
  name: "",
  provider: "alertmanager",
  hmacEnabled: false,
  externalSystem: "",
  allowedEnvironmentId: "",
  allowedOwnerId: "",
  defaultEnvironmentId: "",
  defaultTeamId: "",
  maxPriority: "P1",
  isActive: true,
};

function parseOptionalId(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function AlertIntegrationsPage() {
  const t = useTranslations("alertIntegrations");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AlertIntegration | null>(null);
  const [form, setForm] = useState<AlertIntegrationFormState>(INITIAL_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [revealedSecret, setRevealedSecret] = useState<{
    data: AlertIntegrationWithSecret;
    mode: "created" | "rotated";
  } | null>(null);

  const [rotateTarget, setRotateTarget] = useState<AlertIntegration | null>(null);
  const [rotating, setRotating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AlertIntegration | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const integrationsQuery = useQuery({
    queryKey: ["alert-integrations"],
    queryFn: ({ signal }) => listAlertIntegrations({ signal }),
    enabled: isAdmin === true,
    retry: false,
  });

  const refsQuery = useQuery({
    queryKey: ["alert-integrations-refs"],
    enabled: isAdmin === true,
    queryFn: async () => {
      const [environments, owners, teamsRes] = await Promise.all([
        listEnvironments().catch(() => []),
        listOwners().catch(() => []),
        listPublicTeams().catch(() => ({ items: [] })),
      ]);
      return { environments, owners, teams: teamsRes.items };
    },
  });

  const environments = useMemo(
    () => refsQuery.data?.environments ?? [],
    [refsQuery.data?.environments],
  );
  const owners = useMemo(
    () => refsQuery.data?.owners ?? [],
    [refsQuery.data?.owners],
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
    setForm(INITIAL_FORM);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEditDialog(integration: AlertIntegration) {
    setEditing(integration);
    setForm({
      name: integration.name,
      provider: integration.provider,
      hmacEnabled: integration.hmacEnabled,
      externalSystem: integration.externalSystem ?? "",
      allowedEnvironmentId: integration.allowedEnvironmentId
        ? String(integration.allowedEnvironmentId)
        : "",
      allowedOwnerId: integration.allowedOwnerId
        ? String(integration.allowedOwnerId)
        : "",
      defaultEnvironmentId: integration.defaultEnvironmentId
        ? String(integration.defaultEnvironmentId)
        : "",
      defaultTeamId: integration.defaultTeamId
        ? String(integration.defaultTeamId)
        : "",
      maxPriority: integration.maxPriority,
      isActive: integration.isActive,
    });
    setFormError(null);
    setDialogOpen(true);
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
        hmacEnabled: form.hmacEnabled,
        externalSystem: form.externalSystem.trim() || null,
        allowedEnvironmentId: parseOptionalId(form.allowedEnvironmentId),
        allowedOwnerId: parseOptionalId(form.allowedOwnerId),
        defaultEnvironmentId: parseOptionalId(form.defaultEnvironmentId),
        defaultTeamId: parseOptionalId(form.defaultTeamId),
        maxPriority: form.maxPriority,
        isActive: form.isActive,
      };
      if (editing) {
        const updated = await updateAlertIntegration(editing.id, common);
        setFeedback(t("feedback.updated", { name: updated.name }));
        setDialogOpen(false);
      } else {
        const created = await createAlertIntegration({
          ...common,
          provider: form.provider,
        });
        setFeedback(t("feedback.created", { name: created.integration.name }));
        setDialogOpen(false);
        setRevealedSecret({ data: created, mode: "created" });
      }
      await queryClient.invalidateQueries({ queryKey: ["alert-integrations"] });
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

  async function handleToggleActive(integration: AlertIntegration) {
    setTogglingId(integration.id);
    setFeedback(null);
    setBannerError(null);
    try {
      const updated = await updateAlertIntegration(integration.id, {
        isActive: !integration.isActive,
      });
      setFeedback(
        updated.isActive
          ? t("feedback.enabled", { name: updated.name })
          : t("feedback.disabled", { name: updated.name }),
      );
      await queryClient.invalidateQueries({ queryKey: ["alert-integrations"] });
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

  async function handleRotateConfirm() {
    if (!rotateTarget) return;
    setRotating(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const rotated = await rotateAlertIntegrationSecret(rotateTarget.id);
      setRotateTarget(null);
      setRevealedSecret({ data: rotated, mode: "rotated" });
      setFeedback(t("feedback.rotated", { name: rotated.integration.name }));
      await queryClient.invalidateQueries({ queryKey: ["alert-integrations"] });
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setRotating(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const name = deleteTarget.name;
      await deleteAlertIntegration(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback(t("feedback.deleted", { name }));
      await queryClient.invalidateQueries({ queryKey: ["alert-integrations"] });
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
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

  const items = integrationsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
            <Button
              type="button"
              size="sm"
              data-testid="alert-integration-create-button"
              onClick={openCreateDialog}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("createButton")}
            </Button>
          </div>
        }
      />

      {feedback ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {bannerError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive"
        >
          {bannerError}
        </p>
      ) : null}

      <DetailPanel title={t("listTitle")} description={t("listDescription")}>
        {integrationsQuery.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : integrationsQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {integrationsQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, integrationsQuery.error)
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
                data-testid={`alert-integration-row-${item.id}`}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <BellRing
                      className="size-4 shrink-0 text-primary"
                      aria-hidden
                    />
                    <span className="font-medium text-foreground">
                      {item.name}
                    </span>
                    <Badge variant="outline">
                      {t(`providers.${item.provider}`)}
                    </Badge>
                    <Badge
                      variant={item.isActive ? "secondary" : "outline"}
                      data-testid={`alert-integration-status-${item.id}`}
                    >
                      {item.isActive
                        ? t("status.enabled")
                        : t("status.disabled")}
                    </Badge>
                    <Badge variant="outline">
                      {t("badges.maxPriority", { priority: item.maxPriority })}
                    </Badge>
                    {item.hmacEnabled ? (
                      <Badge variant="secondary">HMAC</Badge>
                    ) : null}
                    {item.externalSystem ? (
                      <Badge variant="outline">{item.externalSystem}</Badge>
                    ) : null}
                  </div>
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {item.intakePath}
                  </p>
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
                    data-testid={`alert-integration-toggle-${item.id}`}
                    onClick={() => void handleToggleActive(item)}
                  >
                    <Power className="mr-1.5 size-3.5" aria-hidden />
                    {item.isActive ? t("actions.disable") : t("actions.enable")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`alert-integration-rotate-${item.id}`}
                    onClick={() => setRotateTarget(item)}
                  >
                    <KeyRound className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.rotateSecret")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`alert-integration-edit-${item.id}`}
                    onClick={() => openEditDialog(item)}
                  >
                    <Pencil className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.edit")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`alert-integration-delete-${item.id}`}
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

      <AlertIntegrationFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        form={form}
        onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        environments={environments}
        owners={owners}
        teams={teams}
        formError={formError}
        submitting={submitting}
        onSubmit={(e) => void handleSubmit(e)}
      />

      <AlertIntegrationSecretDialog
        revealed={revealedSecret}
        onClose={() => setRevealedSecret(null)}
      />

      <AlertDialog
        open={rotateTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRotateTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("rotateDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("rotateDialog.description", {
                name: rotateTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rotating}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rotating}
              data-testid="alert-integration-rotate-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleRotateConfirm();
              }}
            >
              {rotating
                ? t("rotateDialog.rotating")
                : t("rotateDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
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
              data-testid="alert-integration-delete-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteConfirm();
              }}
            >
              {deleting
                ? t("deleteDialog.deleting")
                : t("deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
