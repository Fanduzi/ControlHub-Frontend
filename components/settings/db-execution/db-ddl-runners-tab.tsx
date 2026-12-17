"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, RefreshCw, Server, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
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
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import { listAllResources } from "@/services/resources";
import {
  deleteDBDDLRunner,
  rotateDBDDLRunnerToken,
  sqlExecutionQueryKeys,
} from "@/services/sql-execution";
import type {
  DBDDLRunner,
  DBDDLRunnerIssueResponse,
} from "@/types/sql-execution";
import { DBDDLRunnerDialog } from "./db-ddl-runner-dialog";
import { DBDDLRunnerTokenModal } from "./db-ddl-runner-token-modal";

export type DBDDLRunnersTabProps = {
  runners: readonly DBDDLRunner[];
  loading: boolean;
  errorMessage: string | null;
  onFeedback: (message: string) => void;
  onError: (message: string) => void;
};

export function DBDDLRunnersTab({
  runners,
  loading,
  errorMessage,
  onFeedback,
  onError,
}: DBDDLRunnersTabProps) {
  const t = useTranslations("sqlExecution.settings.runners");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DBDDLRunner | null>(null);
  const [issuedToken, setIssuedToken] =
    useState<DBDDLRunnerIssueResponse | null>(null);

  const [rotateTarget, setRotateTarget] = useState<DBDDLRunner | null>(null);
  const [graceMinutes, setGraceMinutes] = useState("15");
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const rotateTokenRef = useRef(0);

  const [deleteTarget, setDeleteTarget] = useState<DBDDLRunner | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deleteTokenRef = useRef(0);

  useEffect(() => {
    return () => {
      rotateTokenRef.current += 1;
      deleteTokenRef.current += 1;
    };
  }, []);

  const instancesQuery = useQuery({
    queryKey: ["sql-execution", "admin", "database-instances"],
    enabled: dialogOpen,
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

  function openRotateDialog(runner: DBDDLRunner) {
    rotateTokenRef.current += 1;
    setRotateTarget(runner);
    setGraceMinutes("15");
    setRotateError(null);
    setRotating(false);
  }

  function closeRotateDialog(force = false) {
    if (rotating && !force) return;
    rotateTokenRef.current += 1;
    setRotating(false);
    setRotateTarget(null);
    setRotateError(null);
  }

  async function handleRotateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rotateTarget || rotating) return;
    setRotateError(null);

    const parsedGrace = Number(graceMinutes.trim());
    if (!Number.isSafeInteger(parsedGrace) || parsedGrace < 1 || parsedGrace > 60) {
      setRotateError(t("validation.graceInvalid"));
      return;
    }

    const attempt = rotateTokenRef.current;
    setRotating(true);
    try {
      const issued = await rotateDBDDLRunnerToken(rotateTarget.id, {
        graceMinutes: parsedGrace,
      });
      if (rotateTokenRef.current !== attempt) return;
      closeRotateDialog(true);
      setIssuedToken(issued);
      onFeedback(t("feedback.rotated", { name: issued.runner.name }));
      await queryClient.invalidateQueries({
        queryKey: sqlExecutionQueryKeys.adminRunners(),
      });
    } catch (err) {
      if (rotateTokenRef.current !== attempt) return;
      setRotateError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (rotateTokenRef.current === attempt) {
        setRotating(false);
      }
    }
  }

  function openDeleteDialog(runner: DBDDLRunner) {
    deleteTokenRef.current += 1;
    setDeleteTarget(runner);
    setDeleting(false);
  }

  function closeDeleteDialog(force = false) {
    if (deleting && !force) return;
    deleteTokenRef.current += 1;
    setDeleting(false);
    setDeleteTarget(null);
  }

  async function handleDeleteConfirm() {
    const target = deleteTarget;
    if (!target || deleting) return;
    const attemptToken = deleteTokenRef.current;
    setDeleting(true);
    try {
      await deleteDBDDLRunner(target.id);
      if (deleteTokenRef.current !== attemptToken) return;
      closeDeleteDialog(true);
      onFeedback(t("feedback.deleted", { name: target.name }));
      await queryClient.invalidateQueries({
        queryKey: sqlExecutionQueryKeys.adminRunners(),
      });
    } catch (err) {
      if (deleteTokenRef.current !== attemptToken) return;
      closeDeleteDialog(true);
      onError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (deleteTokenRef.current === attemptToken) {
        setDeleting(false);
      }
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
          data-testid="db-ddl-runner-create-button"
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
      ) : runners.length === 0 ? (
        <EmptyState
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : (
        <div
          className="divide-y divide-border"
          data-testid="db-ddl-runners-list"
        >
          {runners.map((runner) => (
            <div
              key={runner.id}
              data-testid={`db-ddl-runner-row-${runner.id}`}
              className="space-y-2 py-4 first:pt-0 last:pb-0"
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Server
                      className="size-4 text-muted-foreground"
                      aria-hidden
                    />
                    <span className="font-medium text-foreground">
                      {runner.name}
                    </span>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {runner.runnerKey}
                    </Badge>
                    <Badge
                      variant={
                        runner.status === "revoked"
                          ? "destructive"
                          : runner.status === "draining"
                            ? "outline"
                            : "secondary"
                      }
                    >
                      {t(`statuses.${runner.status}`)}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      v{runner.version}
                    </Badge>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    {runner.lastHeartbeatAt
                      ? t("lastHeartbeat", {
                          time: formatDateTime(runner.lastHeartbeatAt, locale),
                        })
                      : t("neverHeartbeat")}{" "}
                    ·{" "}
                    {t("allowedResourcesCount", {
                      count: runner.allowedResourceIds.length,
                    })}
                    {runner.previousTokenExpiresAt
                      ? ` · ${t("graceExpiresLabel", {
                          time: formatDateTime(
                            runner.previousTokenExpiresAt,
                            locale,
                          ),
                        })}`
                      : ""}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {runner.allowedModes.map((mode) => (
                      <Badge
                        key={mode}
                        variant="secondary"
                        className="font-mono text-[10px]"
                      >
                        {t(`modes.${mode}`)}
                      </Badge>
                    ))}
                    {runner.toolVersions?.ghOstVersion ? (
                      <Badge
                        variant="outline"
                        data-testid={`db-ddl-runner-ghost-${runner.id}`}
                        className="font-mono text-[10px]"
                      >
                        gh-ost {runner.toolVersions.ghOstVersion}
                      </Badge>
                    ) : null}
                    {runner.toolVersions?.binlogvizVersion ? (
                      <Badge
                        variant="outline"
                        data-testid={`db-ddl-runner-binlogviz-${runner.id}`}
                        className="font-mono text-[10px]"
                      >
                        binlogviz {runner.toolVersions.binlogvizVersion}
                      </Badge>
                    ) : null}
                    {runner.toolVersions?.pgRepackVersion ? (
                      <Badge
                        variant="outline"
                        data-testid={`db-ddl-runner-pgrepack-${runner.id}`}
                        className="font-mono text-[10px]"
                      >
                        pg_repack {runner.toolVersions.pgRepackVersion}
                      </Badge>
                    ) : null}
                    {runner.pinnedImageDigest ? (
                      <Badge
                        variant="outline"
                        className="font-mono text-[10px]"
                      >
                        {t("pinnedDigestLabel")}:{" "}
                        {runner.pinnedImageDigest.slice(0, 20)}
                      </Badge>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid={`db-ddl-runner-rotate-${runner.id}`}
                    disabled={runner.status === "revoked"}
                    onClick={() => openRotateDialog(runner)}
                  >
                    <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
                    {t("rotateButton")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid={`db-ddl-runner-edit-${runner.id}`}
                    onClick={() => {
                      setEditing(runner);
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
                    data-testid={`db-ddl-runner-delete-${runner.id}`}
                    onClick={() => openDeleteDialog(runner)}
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

      <DBDDLRunnerDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        databaseInstances={instancesQuery.data ?? []}
        instancesLoading={instancesQuery.isPending}
        onCreated={(issued) => {
          setIssuedToken(issued);
          onFeedback(t("feedback.created", { name: issued.runner.name }));
          void queryClient.invalidateQueries({
            queryKey: sqlExecutionQueryKeys.adminRunners(),
          });
        }}
        onUpdated={(updated) => {
          onFeedback(t("feedback.updated", { name: updated.name }));
          void queryClient.invalidateQueries({
            queryKey: sqlExecutionQueryKeys.adminRunners(),
          });
        }}
      />

      <DBDDLRunnerTokenModal
        issued={issuedToken}
        onClose={() => setIssuedToken(null)}
      />

      <Dialog
        open={rotateTarget !== null}
        onOpenChange={(open, eventDetails) => {
          if (!open) {
            if (rotating) {
              eventDetails?.cancel?.();
              return;
            }
            closeRotateDialog();
          }
        }}
      >
        <DialogContent
          data-testid="db-ddl-runner-rotate-dialog"
          className="sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>{t("rotateDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("rotateDialog.description", {
                name: rotateTarget?.name ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => void handleRotateSubmit(e)}
          >
            <div className="space-y-1.5">
              <label
                htmlFor="db-ddl-runner-grace"
                className="text-sm font-medium text-foreground"
              >
                {t("rotateDialog.graceMinutesLabel")}
              </label>
              <Input
                id="db-ddl-runner-grace"
                data-testid="db-ddl-runner-grace-input"
                type="number"
                min={1}
                max={60}
                value={graceMinutes}
                onChange={(e) => setGraceMinutes(e.target.value)}
                disabled={rotating}
              />
            </div>

            {rotateError ? (
              <p
                role="alert"
                data-testid="db-ddl-runner-rotate-error"
                className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {rotateError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => closeRotateDialog()}
                disabled={rotating}
              >
                {t("rotateDialog.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="db-ddl-runner-rotate-confirm"
                disabled={rotating}
              >
                <StablePendingLabel
                  pending={rotating}
                  idle={t("rotateDialog.confirm")}
                  pendingLabel={t("rotateDialog.rotating")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open, eventDetails) => {
          if (!open) {
            if (deleting) {
              eventDetails?.cancel?.();
              return;
            }
            closeDeleteDialog();
          }
        }}
      >
        <AlertDialogContent data-testid="db-ddl-runner-delete-dialog">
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
              data-testid="db-ddl-runner-delete-confirm"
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
