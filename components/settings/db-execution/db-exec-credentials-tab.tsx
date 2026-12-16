"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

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
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import { listAllResources } from "@/services/resources";
import {
  deleteDBExecutionCredential,
  sqlExecutionQueryKeys,
  testDBExecutionCredential,
} from "@/services/sql-execution";
import type {
  DBExecCredential,
  DBExecCredentialTestResult,
} from "@/types/sql-execution";
import { DBExecCredentialDialog } from "./db-exec-credential-dialog";

export type DBExecCredentialsTabProps = {
  credentials: readonly DBExecCredential[];
  loading: boolean;
  errorMessage: string | null;
  onFeedback: (message: string) => void;
  onError: (message: string) => void;
};

export function DBExecCredentialsTab({
  credentials,
  loading,
  errorMessage,
  onFeedback,
  onError,
}: DBExecCredentialsTabProps) {
  const t = useTranslations("sqlExecution.settings.credentials");
  const tEngines = useTranslations("sqlExecution.engines");
  const tModes = useTranslations("sqlExecution.modes");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DBExecCredential | null>(null);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [probeResults, setProbeResults] = useState<
    Record<number, { version: number; result: DBExecCredentialTestResult }>
  >({});
  const probeSeqRef = useRef<Record<number, number>>({});

  const [deleteTarget, setDeleteTarget] = useState<DBExecCredential | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const deleteTokenRef = useRef(0);

  useEffect(() => {
    return () => {
      deleteTokenRef.current += 1;
    };
  }, []);

  const instancesQuery = useQuery({
    queryKey: ["sql-execution", "admin", "database-instances"],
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

  async function handleTest(cred: DBExecCredential) {
    const seq = (probeSeqRef.current[cred.id] ?? 0) + 1;
    probeSeqRef.current[cred.id] = seq;
    setTestingId(cred.id);
    setProbeResults((prev) => {
      if (!(cred.id in prev)) return prev;
      const next = { ...prev };
      delete next[cred.id];
      return next;
    });
    try {
      const result = await testDBExecutionCredential(cred.id);
      if (probeSeqRef.current[cred.id] !== seq) return;
      setProbeResults((prev) => ({
        ...prev,
        [cred.id]: { version: cred.version, result },
      }));
      onFeedback(
        t("feedback.tested", {
          name: cred.name,
          flavor: result.serverFlavor,
          version: result.engineVersion,
        }),
      );
    } catch (err) {
      if (probeSeqRef.current[cred.id] !== seq) return;
      onError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setTestingId((prev) => (prev === cred.id ? null : prev));
    }
  }

  function openDeleteDialog(cred: DBExecCredential) {
    deleteTokenRef.current += 1;
    setDeleteTarget(cred);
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
      await deleteDBExecutionCredential(target.id);
      if (deleteTokenRef.current !== attemptToken) return;
      closeDeleteDialog(true);
      onFeedback(t("feedback.deleted", { name: target.name }));
      await queryClient.invalidateQueries({
        queryKey: sqlExecutionQueryKeys.adminCredentials(),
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
          data-testid="db-exec-cred-create-button"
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
      ) : credentials.length === 0 ? (
        <EmptyState
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : (
        <div
          className="divide-y divide-border"
          data-testid="db-exec-credentials-list"
        >
          {credentials.map((cred) => {
            const cachedProbe = probeResults[cred.id];
            const probe =
              cachedProbe && cachedProbe.version === cred.version
                ? cachedProbe.result
                : undefined;
            return (
              <div
                key={cred.id}
                data-testid={`db-exec-cred-row-${cred.id}`}
                className="space-y-2.5 py-4 first:pt-0 last:pb-0"
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <KeyRound
                        className="size-4 text-muted-foreground"
                        aria-hidden
                      />
                      <span className="font-medium text-foreground">
                        {cred.name}
                      </span>
                      <Badge variant="outline">{tEngines(cred.engine)}</Badge>
                      <Badge variant={cred.enabled ? "secondary" : "outline"}>
                        {cred.enabled ? t("enabledBadge") : t("disabledBadge")}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {cred.policyVersion === cred.version
                          ? t("policyVersionLabel", {
                              version: cred.policyVersion,
                            })
                          : `${t("policyVersionLabel", {
                              version: cred.policyVersion,
                            })} · ${t("versionLabel", { version: cred.version })}`}
                      </Badge>
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      {cred.resourceName || `Resource #${cred.resourceId}`} ·{" "}
                      {cred.boundHost}:{cred.boundPort} ·{" "}
                      {t("maxRowsLabel", { count: cred.maxDmlRowsPerChange })} ·{" "}
                      {t("keyIdLabel", { keyId: cred.keyId })} ·{" "}
                      {t("rotatedAt", {
                        time: formatDateTime(cred.rotatedAt, locale),
                      })}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-muted-foreground">
                        {t("allowedDatabasesLabel")}:
                      </span>
                      {cred.allowedDatabases.map((db) => (
                        <Badge
                          key={db}
                          variant="secondary"
                          className="font-mono text-[10px]"
                        >
                          {db}
                        </Badge>
                      ))}
                      <span className="ml-2 text-muted-foreground">
                        {t("allowedModesLabel")}:
                      </span>
                      {cred.allowedModes.map((mode) => (
                        <Badge
                          key={mode}
                          variant="outline"
                          className="font-mono text-[10px]"
                        >
                          {tModes(mode)}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`db-exec-cred-test-${cred.id}`}
                      disabled={testingId === cred.id}
                      onClick={() => void handleTest(cred)}
                    >
                      <Play className="mr-1.5 size-3.5" aria-hidden />
                      {testingId === cred.id
                        ? t("testingButton")
                        : t("testButton")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`db-exec-cred-edit-${cred.id}`}
                      onClick={() => {
                        setEditing(cred);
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
                      data-testid={`db-exec-cred-delete-${cred.id}`}
                      onClick={() => openDeleteDialog(cred)}
                    >
                      <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                      {t("deleteButton")}
                    </Button>
                  </div>
                </div>

                {probe ? (
                  <div
                    data-testid={`db-exec-cred-probe-result-${cred.id}`}
                    className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/25 px-3 py-2 text-xs"
                  >
                    <Badge
                      variant={probe.reachable ? "secondary" : "destructive"}
                    >
                      {probe.reachable
                        ? t("probeReachable")
                        : t("probeUnreachable")}
                    </Badge>
                    <span className="font-mono">
                      {probe.serverFlavor} {probe.engineVersion} (
                      {probe.boundHost}:{probe.boundPort})
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <DBExecCredentialDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        databaseInstances={instancesQuery.data ?? []}
        instancesLoading={instancesQuery.isPending}
        onSaved={(saved, isEdit) => {
          probeSeqRef.current[saved.id] =
            (probeSeqRef.current[saved.id] ?? 0) + 1;
          setProbeResults((prev) => {
            if (!(saved.id in prev)) return prev;
            const next = { ...prev };
            delete next[saved.id];
            return next;
          });
          onFeedback(
            isEdit
              ? t("feedback.updated", { name: saved.name })
              : t("feedback.created", { name: saved.name }),
          );
          void queryClient.invalidateQueries({
            queryKey: sqlExecutionQueryKeys.adminCredentials(),
          });
        }}
      />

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
        <AlertDialogContent data-testid="db-exec-cred-delete-dialog">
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
              data-testid="db-exec-cred-delete-confirm"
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
