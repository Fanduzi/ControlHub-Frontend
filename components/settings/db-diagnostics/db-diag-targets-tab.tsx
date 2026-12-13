"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Database,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  deleteDBDiagnosticTarget,
  updateDBDiagnosticTarget,
} from "@/services/db-diagnostics";
import { listAllResources } from "@/services/resources";
import type { DBDiagCredential, DBDiagTarget } from "@/types/db-diagnostics";
import { DBDiagTargetDialog } from "./db-diag-target-dialog";

export type DBDiagTargetsTabProps = {
  targets: readonly DBDiagTarget[];
  credentials: readonly DBDiagCredential[];
  loading: boolean;
  errorMessage: string | null;
  onFeedback: (message: string) => void;
  onError: (message: string) => void;
};

export function DBDiagTargetsTab({
  targets,
  credentials,
  loading,
  errorMessage,
  onFeedback,
  onError,
}: DBDiagTargetsTabProps) {
  const t = useTranslations("dbDiagnostics.settings.targets");
  const tEngines = useTranslations("dbDiagnostics.engines");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DBDiagTarget | null>(null);
  const [rebindingId, setRebindingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DBDiagTarget | null>(null);
  const [deleting, setDeleting] = useState(false);

  const instancesQuery = useQuery({
    queryKey: ["db-diagnostics", "admin", "database-instances"],
    enabled: dialogOpen && !editing,
    queryFn: async () => {
      try {
        return await listAllResources({
          resourceType: "database_instance",
          pageSize: 100,
        });
      } catch {
        return [];
      }
    },
    retry: false,
  });

  async function invalidateTargets(evictResourceId?: number) {
    if (evictResourceId !== undefined) {
      queryClient.removeQueries({
        queryKey: dbDiagnosticsQueryKeys.targetAll(evictResourceId),
      });
    }
    await queryClient.invalidateQueries({
      queryKey: dbDiagnosticsQueryKeys.adminTargets(),
    });
  }

  async function handleRebindEndpoint(target: DBDiagTarget) {
    setRebindingId(target.id);
    try {
      const updated = await updateDBDiagnosticTarget(target.id, {
        rebindEndpoint: true,
        expectedVersion: target.version,
      });
      onFeedback(
        t("feedback.rebound", {
          name: updated.resourceName,
          generation: updated.targetGeneration,
        }),
      );
      await invalidateTargets(updated.resourceId);
    } catch (err) {
      onError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setRebindingId(null);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const deletedResourceId = deleteTarget.resourceId;
      await deleteDBDiagnosticTarget(deleteTarget.id);
      const removedName = deleteTarget.resourceName;
      setDeleteTarget(null);
      onFeedback(t("feedback.deleted", { name: removedName }));
      await invalidateTargets(deletedResourceId);
    } catch (err) {
      setDeleteTarget(null);
      onError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <DetailPanel
      title={t("title")}
      description={t("description")}
      actions={
        <Button
          type="button"
          size="sm"
          data-testid="db-diag-target-create-button"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="mr-1.5 size-3.5" aria-hidden />
          {t("createButton")}
        </Button>
      }
    >
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : errorMessage ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      ) : targets.length === 0 ? (
        <EmptyState
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : (
        <div
          className="divide-y divide-border"
          data-testid="db-diag-targets-list"
        >
          {targets.map((target) => (
            <div
              key={target.id}
              data-testid={`db-diag-target-row-${target.id}`}
              className="space-y-2 py-4 first:pt-0 last:pb-0"
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Database
                      className="size-4 text-muted-foreground"
                      aria-hidden
                    />
                    <span className="font-medium text-foreground">
                      {target.resourceName}
                    </span>
                    <Badge variant="outline">{tEngines(target.engine)}</Badge>
                    <Badge
                      variant={
                        target.environmentTier === "production"
                          ? "destructive"
                          : "secondary"
                      }
                    >
                      {target.environmentName}
                    </Badge>
                    <Badge variant={target.enabled ? "secondary" : "outline"}>
                      {target.enabled ? t("enabledBadge") : t("disabledBadge")}
                    </Badge>
                    {target.autoIncidentEnabled ? (
                      <Badge variant="outline">{t("autoIncidentBadge")}</Badge>
                    ) : null}
                    {target.ticdcConfig ? (
                      <Badge variant="outline">{t("ticdcBadge")}</Badge>
                    ) : null}
                    {target.binlogServerConfig ? (
                      <Badge variant="outline">{t("binlogBadge")}</Badge>
                    ) : null}
                  </div>
                  <p className="font-mono text-xs text-muted-foreground">
                    {target.boundHost}:{target.boundPort} · Gen #
                    {target.targetGeneration} · v{target.version} ·{" "}
                    {t("diagCredLabel", { name: target.diagCredentialName })} ·{" "}
                    {target.remediationCredentialName
                      ? t("remediationBound", {
                          name: target.remediationCredentialName,
                        })
                      : t("remediationUnbound")}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {t("thresholdsSummary", {
                      lockWarn: target.thresholds.lockWaitWarningMs,
                      lockCrit: target.thresholds.lockWaitCriticalMs,
                      trxWarn: target.thresholds.trxAgeWarningSec,
                      trxCrit: target.thresholds.trxAgeCriticalSec,
                      lagWarn: target.thresholds.replicationLagWarningMs,
                      lagCrit: target.thresholds.replicationLagCriticalMs,
                      blkWarn: target.thresholds.blockedSessionsWarning,
                      blkCrit: target.thresholds.blockedSessionsCritical,
                      dlWarn: target.thresholds.deadlockDeltaWarning,
                      dlCrit: target.thresholds.deadlockDeltaCritical,
                    })}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    href={`/databases/${target.resourceId}/diagnostics`}
                    data-testid={`db-diag-target-open-${target.id}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    <Activity className="size-3.5" aria-hidden />
                    {t("openDiagnostics")}
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid={`db-diag-target-rebind-${target.id}`}
                    disabled={rebindingId === target.id}
                    onClick={() => void handleRebindEndpoint(target)}
                  >
                    <RefreshCw
                      className={`mr-1.5 size-3.5 ${rebindingId === target.id ? "animate-spin" : ""}`}
                      aria-hidden
                    />
                    {rebindingId === target.id
                      ? t("rebinding")
                      : t("rebindButton")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid={`db-diag-target-edit-${target.id}`}
                    onClick={() => {
                      setEditing(target);
                      setDialogOpen(true);
                    }}
                  >
                    <Pencil className="mr-1.5 size-3.5" aria-hidden />
                    {t("editButton")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid={`db-diag-target-delete-${target.id}`}
                    onClick={() => setDeleteTarget(target)}
                  >
                    <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                    {t("deleteButton")}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <DBDiagTargetDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        credentials={credentials}
        databaseInstances={instancesQuery.data ?? []}
        instancesLoading={instancesQuery.isPending}
        onSaved={(saved, isEdit) => {
          onFeedback(
            isEdit
              ? t("feedback.updated", { name: saved.resourceName })
              : t("feedback.created", { name: saved.resourceName }),
          );
          void invalidateTargets(saved.resourceId);
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent data-testid="db-diag-target-delete-dialog">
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
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              data-testid="db-diag-target-delete-confirm"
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
    </DetailPanel>
  );
}
