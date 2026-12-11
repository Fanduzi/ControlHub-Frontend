"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  deleteRunbookTarget,
  listRunbookTargets,
  rewrapRunbookTargets,
} from "@/services/runbooks";
import type { RunbookTarget } from "@/types/runbook";
import type { Environment } from "@/types/settings";
import { TargetTypeBadge } from "./runbook-helpers";
import { RunbookTargetFormDialog } from "./runbook-target-form-dialog";

export type RunbookTargetsPanelProps = {
  environments: Environment[];
};

export function RunbookTargetsPanel({
  environments,
}: RunbookTargetsPanelProps) {
  const t = useTranslations("runbooks.targets");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RunbookTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RunbookTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [rewrapOpen, setRewrapOpen] = useState(false);
  const [rewrapping, setRewrapping] = useState(false);

  const query = useQuery({
    queryKey: ["admin-runbook-targets"],
    queryFn: ({ signal }) => listRunbookTargets({ signal }),
  });

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setBannerError(null);
    try {
      const targetName = deleteTarget.name;
      await deleteRunbookTarget(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback(t("feedback.deleted", { name: targetName }));
      await queryClient.invalidateQueries({
        queryKey: ["admin-runbook-targets"],
      });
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

  async function handleRewrapConfirm() {
    setRewrapping(true);
    setBannerError(null);
    try {
      const result = await rewrapRunbookTargets();
      setRewrapOpen(false);
      setFeedback(
        t("feedback.rewrapped", {
          keyId: result.primaryKeyId,
          rewrapped: result.rewrappedCount,
          skipped: result.skippedCount,
          total: result.totalCount,
        }),
      );
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
      setRewrapOpen(false);
    } finally {
      setRewrapping(false);
    }
  }

  const items = query.data?.items ?? [];

  return (
    <div className="space-y-4" data-testid="runbook-targets-panel">
      <div
        data-testid="runbook-targets-zero-ssh-notice"
        className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs text-foreground"
      >
        <ShieldCheck
          className="mt-0.5 size-4 shrink-0 text-primary"
          aria-hidden
        />
        <div>
          <p className="font-semibold">{t("zeroSshTitle")}</p>
          <p className="mt-0.5 text-muted-foreground">
            {t("zeroSshDescription")}
          </p>
        </div>
      </div>

      <DetailPanel title={t("title")} description={t("description")}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="runbook-targets-rewrap-button"
              onClick={() => setRewrapOpen(true)}
            >
              <KeyRound className="mr-1.5 size-3.5" aria-hidden />
              {t("rewrapButton")}
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="runbook-target-create-button"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("createButton")}
            </Button>
          </div>

          {feedback ? (
            <p
              role="status"
              data-testid="runbook-targets-feedback"
              className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
            >
              {feedback}
            </p>
          ) : null}

          {bannerError ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {bannerError}
            </p>
          ) : null}

          {query.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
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
            <div className="overflow-x-auto">
              <Table data-testid="runbook-targets-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("columns.target")}</TableHead>
                    <TableHead>{t("columns.type")}</TableHead>
                    <TableHead>{t("columns.environment")}</TableHead>
                    <TableHead>{t("columns.version")}</TableHead>
                    <TableHead>{t("columns.vault")}</TableHead>
                    <TableHead>{t("columns.status")}</TableHead>
                    <TableHead className="text-right">
                      {t("columns.actions")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow
                      key={item.id}
                      data-testid={`runbook-target-row-${item.id}`}
                    >
                      <TableCell>
                        <div className="font-medium text-foreground">
                          {item.name}
                        </div>
                        {item.description ? (
                          <div className="line-clamp-1 text-xs text-muted-foreground">
                            {item.description}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <TargetTypeBadge targetType={item.targetType} />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {item.environmentName ? (
                          <Badge variant="outline" className="text-[10px]">
                            {item.environmentName}
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[10px]">
                            {t("globalScopeBadge")}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        v{item.version}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge
                          variant={item.hasSecret ? "secondary" : "outline"}
                          className="text-[10px]"
                        >
                          {item.hasSecret ? t("secretSealed") : t("noSecret")}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={item.enabled ? "secondary" : "outline"}
                          className="text-[10px]"
                        >
                          {item.enabled ? t("enabled") : t("disabled")}
                        </Badge>
                      </TableCell>
                      <TableCell className="space-x-1.5 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            setEditing(item);
                            setDialogOpen(true);
                          }}
                        >
                          <Pencil className="mr-1 size-3" aria-hidden />
                          {t("edit")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 className="mr-1 size-3" aria-hidden />
                          {t("delete")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </DetailPanel>

      <RunbookTargetFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        environments={environments}
        onSaved={(saved, mode) => {
          setBannerError(null);
          setFeedback(
            mode === "created"
              ? t("feedback.created", { name: saved.name })
              : t("feedback.updated", {
                  name: saved.name,
                  version: saved.version,
                }),
          );
          void queryClient.invalidateQueries({
            queryKey: ["admin-runbook-targets"],
          });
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
              data-testid="runbook-targets-rewrap-confirm"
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
