"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Database,
  Pencil,
  Plus,
  Power,
  Shield,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useTranslations } from "use-intl";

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
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { listManagedCredentialSecrets } from "@/services/query-credentials";
import { listResources } from "@/services/resources";
import {
  deleteWorkbookEngineConfig,
  listWorkbookEngineConfigs,
  upsertWorkbookEngineConfig,
} from "@/services/workbook-engines";
import type {
  WorkbookEngineConfigSummary,
  WorkbookEngineSecretSource,
} from "@/types/workbook-engine-config";
import { WorkbookEngineFormDialog } from "./workbook-engine-form-dialog";
import { WORKBOOK_ENGINE_TYPES } from "./workbook-engine-templates";

function secretSourceVariant(
  source: WorkbookEngineSecretSource,
): "secondary" | "outline" | "destructive" {
  if (source === "managed") return "secondary";
  if (source === "env") return "outline";
  return "destructive";
}

/**
 * Administrator DB-Managed Multi-Engine Workbook Targets console at
 * `/settings/workbook-engines`. Non-administrators receive a clean restricted
 * state and never issue `/admin/workbook-engines` calls.
 */
export function WorkbookEnginesPage() {
  const t = useTranslations("workbookEngineManagement");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [editing, setEditing] = useState<WorkbookEngineConfigSummary | null>(
    null,
  );
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<WorkbookEngineConfigSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const configsQuery = useQuery({
    queryKey: ["admin-workbook-engines"],
    queryFn: ({ signal }) => listWorkbookEngineConfigs({ signal }),
    enabled: isAdmin === true,
    retry: false,
  });

  const resourcesQuery = useQuery({
    queryKey: ["workbook-engine-eligible-resources"],
    queryFn: () =>
      listResources({ resourceType: "database_instance", pageSize: 100 }),
    enabled: isAdmin === true,
    retry: false,
  });

  const vaultSecretsQuery = useQuery({
    queryKey: ["managed-credential-secrets"],
    queryFn: ({ signal }) => listManagedCredentialSecrets({ signal }),
    enabled: isAdmin === true,
    retry: false,
  });

  const items = useMemo(
    () => configsQuery.data?.items ?? [],
    [configsQuery.data],
  );

  const eligibleResources = useMemo(() => {
    const configuredIds = new Set(items.map((item) => item.resourceId));
    return (resourcesQuery.data?.items ?? []).filter((res) => {
      if (res.archivedAt) return false;
      const subtype = res.resourceSubtype.toLowerCase();
      if (!(WORKBOOK_ENGINE_TYPES as readonly string[]).includes(subtype)) {
        return false;
      }
      return !configuredIds.has(res.id);
    });
  }, [items, resourcesQuery.data]);

  const vaultCredentialRefs = useMemo(
    () =>
      (vaultSecretsQuery.data?.items ?? []).map((item) => item.credentialRef),
    [vaultSecretsQuery.data],
  );

  function openCreateDialog() {
    setEditing(null);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }

  function openEditDialog(item: WorkbookEngineConfigSummary) {
    setEditing(item);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }

  async function refreshConfigs() {
    await queryClient.invalidateQueries({ queryKey: ["admin-workbook-engines"] });
  }

  async function handleToggleEnabled(item: WorkbookEngineConfigSummary) {
    setTogglingId(item.resourceId);
    setFeedback(null);
    setBannerError(null);
    try {
      const updated = await upsertWorkbookEngineConfig(item.resourceId, {
        engine: item.engine,
        credentialRef: item.credentialRef,
        environmentPolicy: item.environmentPolicy,
        enabled: !item.enabled,
        config: item.config,
      });
      setFeedback(
        updated.enabled
          ? t("feedback.enabled", { name: updated.resourceName })
          : t("feedback.disabled", { name: updated.resourceName }),
      );
      await refreshConfigs();
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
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
      await deleteWorkbookEngineConfig(deleteTarget.resourceId);
      setFeedback(t("feedback.deleted", { name: deleteTarget.resourceName }));
      setDeleteTarget(null);
      await refreshConfigs();
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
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
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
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

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
            <Button
              type="button"
              size="sm"
              data-testid="workbook-engine-add-button"
              onClick={openCreateDialog}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.addTarget")}
            </Button>
          </div>
        }
      />

      <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/25 px-4 py-3 text-xs text-muted-foreground">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
        <div className="space-y-1">
          <p>{t("guidance.vaultOnly")}</p>
          <p>{t("guidance.killSwitchOverride")}</p>
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="workbook-engines-feedback"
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
        {configsQuery.isPending ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : configsQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {configsQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, configsQuery.error)
              : tErrors("unavailable")}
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
                key={item.resourceId}
                data-testid={`workbook-engine-config-row-${item.resourceId}`}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Database className="size-4 text-muted-foreground" aria-hidden />
                    <span className="font-medium text-foreground">
                      {item.resourceName}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      #{item.resourceId}
                    </span>
                    <Badge variant="outline">{t(`engines.${item.engine}`)}</Badge>
                    <Badge
                      variant={item.enabled ? "secondary" : "outline"}
                      data-testid={`workbook-engine-enabled-badge-${item.resourceId}`}
                    >
                      {item.enabled ? t("status.enabled") : t("status.disabled")}
                    </Badge>
                    <Badge
                      variant={secretSourceVariant(item.secretSource)}
                      data-testid={`workbook-engine-secret-source-${item.resourceId}`}
                    >
                      {t(`secretSource.${item.secretSource}`)}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      v{item.version}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {t("meta.credentialRef")}:{" "}
                      <code className="font-mono text-foreground">
                        {item.credentialRef}
                      </code>
                    </span>
                    <span>·</span>
                    <span>
                      {t("meta.environment")}:{" "}
                      <code className="font-mono text-foreground">
                        {item.environmentSlug}
                      </code>
                    </span>
                    <span>·</span>
                    <span>
                      {t("meta.environmentPolicy")}:{" "}
                      <span className="font-medium text-foreground">
                        {t(`policies.${item.environmentPolicy}`)}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`workbook-engine-toggle-${item.resourceId}`}
                    disabled={togglingId === item.resourceId}
                    onClick={() => void handleToggleEnabled(item)}
                  >
                    <Power className="mr-1.5 size-3.5" aria-hidden />
                    {item.enabled ? t("actions.disable") : t("actions.enable")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`workbook-engine-edit-${item.resourceId}`}
                    onClick={() => openEditDialog(item)}
                  >
                    <Pencil className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.edit")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`workbook-engine-delete-${item.resourceId}`}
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

      <WorkbookEngineFormDialog
        key={`workbook-engine-form-${dialogKey}`}
        open={dialogOpen}
        editing={editing}
        eligibleResources={eligibleResources}
        vaultCredentialRefs={vaultCredentialRefs}
        onOpenChange={setDialogOpen}
        onSaved={(saved, created) => {
          setBannerError(null);
          setFeedback(
            created
              ? t("feedback.created", { name: saved.resourceName })
              : t("feedback.updated", { name: saved.resourceName }),
          );
          void refreshConfigs();
        }}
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
                name: deleteTarget?.resourceName ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("actions.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              data-testid="workbook-engine-delete-confirm"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteConfirm();
              }}
            >
              {deleting ? t("deleteDialog.deleting") : t("deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
