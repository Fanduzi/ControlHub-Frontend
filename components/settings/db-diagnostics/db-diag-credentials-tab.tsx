"use client";

import { type FormEvent, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  KeyRound,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import {
  DBDiagCapabilityBadge,
  DBDiagFlavorBadge,
} from "@/components/db-diagnostics/db-diag-badges";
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
import {
  createDBDiagnosticCredential,
  dbDiagnosticsQueryKeys,
  deleteDBDiagnosticCredential,
  testDBDiagnosticCredential,
  updateDBDiagnosticCredential,
} from "@/services/db-diagnostics";
import {
  DB_DIAG_CREDENTIAL_KINDS,
  DB_DIAG_ENGINES,
  type DBDiagCapabilities,
  type DBDiagCredential,
  type DBDiagCredentialKind,
  type DBDiagCredentialTestResult,
  type DBDiagEngine,
} from "@/types/db-diagnostics";

export type DBDiagCredentialsTabProps = {
  credentials: readonly DBDiagCredential[];
  loading: boolean;
  errorMessage: string | null;
  onFeedback: (message: string) => void;
  onError: (message: string) => void;
};

function renderCapabilityList(
  capabilities: DBDiagCapabilities,
  tPanels: (key: string) => string,
) {
  const rows: Array<{ key: string; status: DBDiagCapabilities["sessions"] | NonNullable<DBDiagCapabilities["ticdc"]> }> = [
    { key: "sessions", status: capabilities.sessions },
    { key: "locks", status: capabilities.locks },
    { key: "replication", status: capabilities.replication },
    { key: "deadlocks", status: capabilities.deadlocks },
    { key: "slowDigests", status: capabilities.slowDigests },
    { key: "galera", status: capabilities.galera },
  ];
  if (capabilities.slots) rows.push({ key: "slots", status: capabilities.slots });
  if (capabilities.bloat) rows.push({ key: "bloat", status: capabilities.bloat });
  if (capabilities.ddlJobs) rows.push({ key: "ddlJobs", status: capabilities.ddlJobs });
  if (capabilities.ticdc) rows.push({ key: "ticdc", status: capabilities.ticdc });
  if (capabilities.binlogBackup) {
    rows.push({ key: "binlogBackup", status: capabilities.binlogBackup });
  }
  return rows.map((row) => (
    <DBDiagCapabilityBadge
      key={row.key}
      label={tPanels(row.key)}
      status={row.status}
    />
  ));
}

export function DBDiagCredentialsTab({
  credentials,
  loading,
  errorMessage,
  onFeedback,
  onError,
}: DBDiagCredentialsTabProps) {
  const t = useTranslations("dbDiagnostics.settings.credentials");
  const tEngines = useTranslations("dbDiagnostics.engines");
  const tPanels = useTranslations("dbDiagnostics.capabilityPanels");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DBDiagCredential | null>(null);
  const [name, setName] = useState("");
  const [engine, setEngine] = useState<DBDiagEngine>("mysql");
  const [credentialKind, setCredentialKind] =
    useState<DBDiagCredentialKind>("diagnostic_ro");
  const [dsn, setDsn] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [testingId, setTestingId] = useState<number | null>(null);
  const [probeResults, setProbeResults] = useState<
    Record<number, { version: number; result: DBDiagCredentialTestResult }>
  >({});
  const dialogTokenRef = useRef(0);
  const probeSeqRef = useRef<Record<number, number>>({});

  const [deleteTarget, setDeleteTarget] = useState<DBDiagCredential | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  function closeDialog(force = false) {
    if (submitting && !force) return;
    dialogTokenRef.current += 1;
    setSubmitting(false);
    setDialogOpen(false);
    setDsn("");
    setFormError(null);
  }

  function openCreateDialog() {
    dialogTokenRef.current += 1;
    setSubmitting(false);
    setEditing(null);
    setName("");
    setEngine("mysql");
    setCredentialKind("diagnostic_ro");
    setDsn("");
    setFormError(null);
    setDialogOpen(true);
  }

  function openEditDialog(cred: DBDiagCredential) {
    dialogTokenRef.current += 1;
    setSubmitting(false);
    setEditing(cred);
    setName(cred.name);
    setEngine(cred.engine);
    setCredentialKind(cred.credentialKind);
    setDsn("");
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedName = name.trim();
    const trimmedDsn = dsn.trim();
    if (!trimmedName) {
      setFormError(t("validation.nameRequired"));
      return;
    }

    if (!editing && !trimmedDsn) {
      setFormError(t("validation.dsnRequired"));
      return;
    }

    if (editing && trimmedName === editing.name && !trimmedDsn) {
      setFormError(t("validation.updateFieldsRequired"));
      return;
    }

    const attemptToken = dialogTokenRef.current;
    setSubmitting(true);
    try {
      if (editing) {
        const editedId = editing.id;
        const updated = await updateDBDiagnosticCredential(editedId, {
          ...(trimmedName !== editing.name ? { name: trimmedName } : {}),
          ...(trimmedDsn ? { dsn: trimmedDsn } : {}),
          expectedVersion: editing.version,
        });
        // Always invalidate any cached probe result for this credential version.
        probeSeqRef.current[editedId] = (probeSeqRef.current[editedId] ?? 0) + 1;
        setProbeResults((prev) => {
          if (!(editedId in prev)) return prev;
          const next = { ...prev };
          delete next[editedId];
          return next;
        });
        if (dialogTokenRef.current !== attemptToken) return;
        setDsn("");
        closeDialog(true);
        onFeedback(t("feedback.updated", { name: updated.name }));
      } else {
        const created = await createDBDiagnosticCredential({
          name: trimmedName,
          engine,
          credentialKind,
          dsn: trimmedDsn,
        });
        if (dialogTokenRef.current !== attemptToken) return;
        setDsn("");
        closeDialog(true);
        onFeedback(t("feedback.created", { name: created.name }));
      }
      await queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.adminCredentials(),
      });
    } catch (err) {
      if (dialogTokenRef.current !== attemptToken) return;
      setDsn("");
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (dialogTokenRef.current === attemptToken) {
        setSubmitting(false);
      }
    }
  }

  async function handleTest(cred: DBDiagCredential) {
    const seq = (probeSeqRef.current[cred.id] ?? 0) + 1;
    probeSeqRef.current[cred.id] = seq;
    setTestingId(cred.id);
    // Clear prior probe result before re-probing so a failed reprobe never leaves stale success visible.
    setProbeResults((prev) => {
      if (!(cred.id in prev)) return prev;
      const next = { ...prev };
      delete next[cred.id];
      return next;
    });
    try {
      const result = await testDBDiagnosticCredential(cred.id);
      if (probeSeqRef.current[cred.id] !== seq) return;
      setProbeResults((prev) => ({
        ...prev,
        [cred.id]: { version: cred.version, result },
      }));
      onFeedback(t("feedback.probed", { name: cred.name }));
      await queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.adminCredentials(),
      });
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

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDBDiagnosticCredential(deleteTarget.id);
      const removedName = deleteTarget.name;
      setDeleteTarget(null);
      onFeedback(t("feedback.deleted", { name: removedName }));
      await queryClient.invalidateQueries({
        queryKey: dbDiagnosticsQueryKeys.adminCredentials(),
      });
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
          data-testid="db-diag-cred-create-button"
          onClick={openCreateDialog}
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
          data-testid="db-diag-credentials-list"
        >
          {credentials.map((cred) => {
            const cachedProbe = probeResults[cred.id];
            const probe =
              cachedProbe && cachedProbe.version === cred.version
                ? cachedProbe.result
                : undefined;
            const activeCaps = probe?.capabilities ?? cred.lastCapabilities;
            return (
              <div
                key={cred.id}
                data-testid={`db-diag-cred-row-${cred.id}`}
                className="space-y-3 py-4 first:pt-0 last:pb-0"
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
                      <Badge
                        variant={
                          cred.credentialKind === "remediation_kill"
                            ? "destructive"
                            : "secondary"
                        }
                      >
                        {t(`kinds.${cred.credentialKind}`)}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {t("versionLabel", { version: cred.version })}
                      </Badge>
                      {cred.lastTestFlavor ? (
                        <DBDiagFlavorBadge
                          flavor={cred.lastTestFlavor}
                          version={cred.lastTestVersion ?? ""}
                          engine={cred.engine}
                        />
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("keyIdLabel", { keyId: cred.keyId })} ·{" "}
                      {t("rotatedAt", {
                        time: formatDateTime(cred.rotatedAt, locale),
                      })}{" "}
                      ·{" "}
                      {cred.lastTestedAt
                        ? t("lastTested", {
                            time: formatDateTime(cred.lastTestedAt, locale),
                          })
                        : t("neverTested")}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`db-diag-cred-test-${cred.id}`}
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
                      data-testid={`db-diag-cred-edit-${cred.id}`}
                      onClick={() => openEditDialog(cred)}
                    >
                      <Pencil className="mr-1.5 size-3.5" aria-hidden />
                      {t("editButton")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`db-diag-cred-delete-${cred.id}`}
                      onClick={() => setDeleteTarget(cred)}
                    >
                      <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                      {t("deleteButton")}
                    </Button>
                  </div>
                </div>

                {probe ? (
                  <div
                    data-testid={`db-diag-cred-probe-result-${cred.id}`}
                    className="space-y-2 rounded-lg border border-border bg-muted/25 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {t("probeResultTitle")}
                      </span>
                      <Badge
                        variant={probe.reachable ? "secondary" : "destructive"}
                      >
                        {probe.reachable
                          ? t("probeReachable")
                          : t("probeUnreachable")}
                      </Badge>
                      <DBDiagFlavorBadge
                        flavor={probe.flavor}
                        version={probe.version}
                        engine={cred.engine}
                      />
                      {probe.overprivileged ? (
                        <Badge
                          variant="destructive"
                          data-testid={`db-diag-cred-overprivileged-${cred.id}`}
                        >
                          <AlertTriangle className="mr-1 size-3" aria-hidden />
                          {t("probeOverprivileged")}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {renderCapabilityList(probe.capabilities, tPanels)}
                    </div>
                    {probe.errorSummary ? (
                      <p className="text-destructive">{probe.errorSummary}</p>
                    ) : null}
                    {probe.warnings.length > 0 ? (
                      <div className="space-y-1 text-amber-800 dark:text-amber-300">
                        <p className="font-medium">{t("probeWarningsTitle")}</p>
                        <ul className="list-disc pl-4">
                          {probe.warnings.map((w, idx) => (
                            <li key={idx}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : activeCaps ? (
                  <div className="flex flex-wrap gap-1.5">
                    {renderCapabilityList(activeCaps, tPanels)}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open, eventDetails) => {
          if (!open) {
            if (submitting) {
              eventDetails?.cancel?.();
              return;
            }
            closeDialog();
          }
        }}
      >
        <DialogContent
          data-testid="db-diag-cred-dialog"
          className="sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>
              {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
            </DialogTitle>
            <DialogDescription>{t("dialog.description")}</DialogDescription>
          </DialogHeader>

          <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
            <div className="space-y-1.5">
              <label
                htmlFor="db-diag-cred-name"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.nameLabel")}
              </label>
              <Input
                id="db-diag-cred-name"
                data-testid="db-diag-cred-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={128}
                placeholder={t("dialog.namePlaceholder")}
                disabled={submitting}
              />
            </div>

            {!editing ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="db-diag-cred-engine"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("dialog.engineLabel")}
                  </label>
                  <select
                    id="db-diag-cred-engine"
                    data-testid="db-diag-cred-engine-select"
                    value={engine}
                    onChange={(e) => setEngine(e.target.value as DBDiagEngine)}
                    disabled={submitting}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {DB_DIAG_ENGINES.map((eng) => (
                      <option key={eng} value={eng}>
                        {tEngines(eng)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="db-diag-cred-kind"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("dialog.kindLabel")}
                  </label>
                  <select
                    id="db-diag-cred-kind"
                    data-testid="db-diag-cred-kind-select"
                    value={credentialKind}
                    onChange={(e) =>
                      setCredentialKind(e.target.value as DBDiagCredentialKind)
                    }
                    disabled={submitting}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {DB_DIAG_CREDENTIAL_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {t(`kinds.${kind}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="db-diag-cred-dsn"
                className="text-sm font-medium text-foreground"
              >
                {editing ? t("dialog.dsnRotateLabel") : t("dialog.dsnLabel")}
              </label>
              <Input
                id="db-diag-cred-dsn"
                data-testid="db-diag-cred-dsn-input"
                type="password"
                autoComplete="off"
                value={dsn}
                onChange={(e) => setDsn(e.target.value)}
                placeholder={t("dialog.dsnPlaceholder")}
                disabled={submitting}
              />
              <p className="text-[11px] text-muted-foreground">
                {t("dialog.dsnWarning")}
              </p>
            </div>

            {formError ? (
              <p
                role="alert"
                data-testid="db-diag-cred-form-error"
                className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => closeDialog()}
                disabled={submitting}
              >
                {t("dialog.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="db-diag-cred-submit"
                disabled={submitting}
              >
                <StablePendingLabel
                  pending={submitting}
                  idle={editing ? t("dialog.save") : t("dialog.create")}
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
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent data-testid="db-diag-cred-delete-dialog">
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
              data-testid="db-diag-cred-delete-confirm"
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
