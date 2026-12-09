"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/lib/link";
import { useTranslations } from "use-intl";
import { AlertTriangle, CheckCircle2, Loader2, Unlink, XCircle } from "lucide-react";

import type { QueryTarget } from "@/types/query-target";
import type {
  QueryConnectionTestResult,
  QueryCredentialStatusResponse,
  QueryCredentialWritableEnvironmentPolicy,
} from "@/types/query-credential";
import {
  deleteQueryCredential,
  getQueryCredential,
  saveQueryCredential,
  testQueryConnection,
} from "@/services/query-credentials";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { formatHostPortLabel } from "@/lib/query-target-display";
import { cn } from "@/lib/utils";
import {
  buildCredentialPutBody,
  isCompositeCredentialTarget,
} from "@/lib/query-credential-operations";
import { canOnboard, getRuntimeTone, toWritablePolicy } from "./helpers";
import { SecretSourceBadge } from "./secret-source-badge";

// ---------------------------------------------------------------------------
// Credential Detail Panel (preserved from Phase 38A)
// ---------------------------------------------------------------------------


export function CredentialDetailPanel({
  target,
  database,
  onCredentialChanged,
  onClose,
}: {
  target: QueryTarget;
  /** Composite connection segment — required for PostgreSQL rows, "" otherwise. */
  database: string;
  onCredentialChanged: (database: string | undefined, saved?: QueryCredentialStatusResponse) => void;
  onClose: () => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const tWorkbench = useTranslations("queryWorkbench");
  const isPostgres = isCompositeCredentialTarget(target);
  const newPostgresConnection = isPostgres && database === "";
  const [draftDatabase, setDraftDatabase] = useState("");
  const [draftSchema, setDraftSchema] = useState(() => target.connections?.find((c) => c.database === database)?.defaultSchema ?? "");
  const [probing, setProbing] = useState(false);
  const [probeStatus, setProbeStatus] = useState<QueryConnectionTestResult["status"] | null>(null);
  const probeController = useRef<AbortController | null>(null);
  const [credential, setCredential] =
    useState<QueryCredentialStatusResponse | null>(null);
  const [loading, setLoading] = useState(!newPostgresConnection);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [credentialRef, setCredentialRef] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [environmentPolicy, setEnvironmentPolicy] =
    useState<QueryCredentialWritableEnvironmentPolicy>("non_prod_only");
  const [confirmAllEnvironments, setConfirmAllEnvironments] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const activeTargetIdRef = useRef(target.resourceId);

  const isConfigured = credential?.configured ?? false;
  const isAllEnvironments = environmentPolicy === "all_environments";
  const canSave = credentialRef.trim() !== "" &&
    (!isPostgres || Boolean((database || credential?.database || draftDatabase) && draftSchema)) &&
    (!isAllEnvironments || confirmAllEnvironments);

  // The selected database becomes immutable after the first save.
  const connectionDatabase = database || credential?.database || undefined;
  const connectionDefaultSchema = isPostgres ? draftSchema : undefined;
  const canProbe = canOnboard(target.connectionContext) && isConfigured && !isDirty;

  useEffect(() => () => probeController.current?.abort(), []);

  async function handleProbe() {
    if (!canProbe || probeController.current) return;
    const controller = new AbortController();
    probeController.current = controller;
    setProbing(true);
    setError(null);
    setProbeStatus(null);
    try {
      const result = await testQueryConnection(target.resourceId, connectionDatabase, controller.signal);
      if (!controller.signal.aborted) setProbeStatus(result.status);
    } catch {
      if (!controller.signal.aborted) setError(t("connectionTest.requestFailed"));
    } finally {
      if (!controller.signal.aborted) {
        probeController.current = null;
        setProbing(false);
      }
    }
  }

  const loadCredential = useCallback(async (targetId: number, database?: string) => {
    activeTargetIdRef.current = targetId;
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const data = await getQueryCredential(targetId, database);
      if (activeTargetIdRef.current !== targetId) return;
      setCredential(data);
      setCredentialRef(data.credentialRef);
      setDraftSchema(data.defaultSchema ?? "");
      setEnabled(data.enabled);
      setEnvironmentPolicy(toWritablePolicy(data.environmentPolicy));
      setConfirmAllEnvironments(false);
      setIsDirty(false);
    } catch {
      if (activeTargetIdRef.current !== targetId) return;
      setError(t("operations.fetchErrorLabel"));
    } finally {
      if (activeTargetIdRef.current === targetId) {
        setLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    activeTargetIdRef.current = target.resourceId;
    if (!newPostgresConnection) {
      let active = true;
      queueMicrotask(() => {
        if (active) void loadCredential(target.resourceId, connectionDatabase);
      });
      return () => {
        active = false;
        activeTargetIdRef.current = -1;
      };
    }
    return () => {
      activeTargetIdRef.current = -1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- connectionDatabase is fixed for the panel's mounted identity
  }, [target.resourceId, loadCredential, newPostgresConnection]);

  function markDirty() {
    probeController.current?.abort();
    probeController.current = null;
    setProbing(false);
    setProbeStatus(null);
    setIsDirty(true);
  }

  function handleClose() {
    if (isDirty) {
      setShowUnsavedConfirm(true);
    } else {
      onClose();
    }
  }

  async function handleSave() {
    if (!canSave || probing) return;
    const targetId = target.resourceId;
    setSaving(true);
    setProbeStatus(null);
    setError(null);
    setSuccess(null);
    try {
      const body = buildCredentialPutBody({
        credentialRef: credentialRef.trim(),
        enabled,
        environmentPolicy,
        confirmAllEnvironments: isAllEnvironments ? true : undefined,
        defaultSchema: connectionDefaultSchema,
      });
      const result = await saveQueryCredential(
        targetId,
        body,
        connectionDatabase ?? (newPostgresConnection ? draftDatabase : undefined),
      );
      if (activeTargetIdRef.current !== targetId) return;
      setCredential(result);
      setSuccess(t("detail.saved"));
      setIsDirty(false);
      onCredentialChanged(result.database, result);
    } catch {
      if (activeTargetIdRef.current !== targetId) return;
      setError(t("errors.saveFailed"));
    } finally {
      if (activeTargetIdRef.current === targetId) {
        setSaving(false);
      }
    }
  }

  async function handleDelete() {
    const targetId = target.resourceId;
    setRemoving(true);
    setProbeStatus(null);
    setError(null);
    setSuccess(null);
    try {
      await deleteQueryCredential(targetId, connectionDatabase);
      if (activeTargetIdRef.current !== targetId) return;
      await loadCredential(targetId, connectionDatabase);
      if (activeTargetIdRef.current !== targetId) return;
      setSuccess(t("detail.removed"));
      setShowRemoveConfirm(false);
      onCredentialChanged(connectionDatabase);
    } catch {
      if (activeTargetIdRef.current !== targetId) return;
      setError(t("errors.removeFailed"));
    } finally {
      if (activeTargetIdRef.current === targetId) {
        setRemoving(false);
      }
    }
  }

  const runtimeStatus = credential?.runtimeStatus ?? "missing_metadata";
  const runtimeTone = getRuntimeTone(runtimeStatus);

  return (
    <div className="flex flex-col h-full">
      {/* Header: target identity and runtime status */}
      <div className="space-y-3 pb-4 border-b border-border">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {t("detail.targetLabel")}
          </span>
          <span className="text-sm font-medium text-foreground">
            {target.displayName}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{target.connectionContext.engine}</span>
          <span>·</span>
          <span>{target.connectionContext.environment}</span>
          <span>·</span>
          <span>
            {formatHostPortLabel(
              target.connectionContext.host,
              target.connectionContext.port,
              tWorkbench("connection.incomplete"),
            )}
          </span>
        </div>
        {/* Runtime status badge */}
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {t("detail.runtimeLabel")}…
          </div>
        ) : (
          <div
            className={cn(
              "flex items-start gap-3 rounded-lg border p-3",
              runtimeTone === "green" &&
                "border-emerald-500/40 bg-emerald-500/10",
              runtimeTone === "amber" &&
                "border-amber-500/40 bg-amber-500/10",
              runtimeTone === "red" && "border-rose-500/40 bg-rose-500/10",
            )}
          >
            {runtimeTone === "green" ? (
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden
              />
            ) : runtimeTone === "red" ? (
              <XCircle
                className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-400"
                aria-hidden
              />
            ) : (
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden
              />
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p
                  className={cn(
                    "text-sm font-semibold",
                    runtimeTone === "green" &&
                      "text-emerald-700 dark:text-emerald-300",
                    runtimeTone === "amber" &&
                      "text-amber-700 dark:text-amber-300",
                    runtimeTone === "red" &&
                      "text-rose-700 dark:text-rose-300",
                  )}
                >
                  {t(`runtimeStatus.${runtimeStatus}`)}
                </p>
                {credential?.configured && credential.credentialRef ? (
                  <SecretSourceBadge source={credential.secretSource} />
                ) : null}
              </div>
              {credential?.message && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {credential.message}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Error display */}
      {error && (
        <div
          role="alert"
          className="ch-arrival mt-4 rounded-lg border border-rose-500/40 bg-rose-500/5 p-3 text-sm text-rose-700 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      {/* Success display */}
      {success && (
        <div
          role="status"
          className="ch-arrival mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300"
        >
          {success}
        </div>
      )}

      {probeStatus !== null && (
        <div className={cn("ch-arrival mt-4 space-y-2 rounded-lg border p-3 text-sm", probeStatus === "connected" ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300" : "border-destructive/40 text-destructive")}>
          <p role={probeStatus === "connected" ? "status" : "alert"}>
            {t.has(`connectionTest.outcomes.${probeStatus}`) ? t(`connectionTest.outcomes.${probeStatus}`) : t("connectionTest.requestFailed")}
          </p>
          {probeStatus === "connected" && <Link className="underline underline-offset-4" href={{
            pathname: "/settings/query-disclosure-policies",
            query: { targetId: target.resourceId, catalog: "1", ...(connectionDatabase !== undefined && { database: connectionDatabase }) },
          }}>{t("connectionTest.configureDisclosure")}</Link>}
        </div>
      )}

      <fieldset disabled={probing || saving || removing} className="flex-1 overflow-y-auto py-4 space-y-4">
        {isPostgres && (
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-sm">
              <span>{t("connectionTest.databaseLabel")}</span>
              <Input value={connectionDatabase ?? draftDatabase} disabled={connectionDatabase !== undefined || loading} maxLength={128} onChange={(event) => { setDraftDatabase(event.target.value); markDirty(); }} />
            </label>
            <label className="space-y-1 text-sm">
              <span>{t("connectionTest.schemaLabel")}</span>
              <Input value={draftSchema} disabled={loading || !canOnboard(target.connectionContext)} maxLength={128} onChange={(event) => { setDraftSchema(event.target.value); markDirty(); }} />
            </label>
          </div>
        )}
        {/* Credential ref */}
        <div>
          <label
            htmlFor="credential-ref"
            className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("detail.credentialRefLabel")}
          </label>
          <Input
            id="credential-ref"
            value={credentialRef}
            onChange={(e) => {
              setCredentialRef(e.target.value);
              markDirty();
            }}
            placeholder={t("detail.credentialRefPlaceholder")}
            disabled={loading}
            className="mt-1"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            {t("detail.credentialRefHint")}
          </p>
          {credentialRef.trim() !== "" && (
            <div className="mt-2 rounded-md border border-border bg-muted/20 p-2">
              <p className="text-xs font-medium text-muted-foreground">
                {t("detail.derivedEnvVarLabel")}
              </p>
              <code className="mt-0.5 block font-mono text-xs text-foreground">
                CONTROLHUB_QUERY_CREDENTIAL_{credentialRef.trim()}
              </code>
            </div>
          )}
        </div>

        {/* Enabled */}
        <div className="flex items-center gap-2">
          <input
            id="credential-enabled"
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              setEnabled(e.target.checked);
              markDirty();
            }}
            disabled={loading}
            className="size-4 rounded border-border"
          />
          <label
            htmlFor="credential-enabled"
            className="text-sm text-foreground"
          >
            {t("detail.enabledLabel")}
          </label>
        </div>

        {/* Environment policy */}
        <div>
          <label
            htmlFor="environment-policy"
            className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("detail.environmentPolicyLabel")}
          </label>
          <Select
            value={environmentPolicy}
            onValueChange={(v) => {
              setEnvironmentPolicy(
                v as QueryCredentialWritableEnvironmentPolicy,
              );
              if (v !== "all_environments") {
                setConfirmAllEnvironments(false);
              }
              markDirty();
            }}
            disabled={loading}
          >
            <SelectTrigger id="environment-policy" className="mt-1">
              <span>{t(`environmentPolicies.${environmentPolicy}`)}</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="non_prod_only">
                {t("environmentPolicies.non_prod_only")}
              </SelectItem>
              <SelectItem value="all_environments">
                {t("environmentPolicies.all_environments")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {isAllEnvironments && (
          <div className="ch-arrival rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
            <div className="flex items-start gap-2">
              <input
                id="confirm-all-environments"
                type="checkbox"
                checked={confirmAllEnvironments}
                onChange={(e) => {
                  setConfirmAllEnvironments(e.target.checked);
                  markDirty();
                }}
                className="mt-0.5 size-4 rounded border-border"
              />
              <label
                htmlFor="confirm-all-environments"
                className="text-xs leading-relaxed text-amber-800 dark:text-amber-200"
              >
                {t("confirmAllEnvironments.label")}
              </label>
            </div>
            {!confirmAllEnvironments && (
              <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                {t("confirmAllEnvironments.required")}
              </p>
            )}
          </div>
        )}

        {/* Boundary note */}
        <div className="rounded-lg border border-border bg-muted/20 p-3">
          <p className="text-xs text-muted-foreground">
            {t("detail.boundaryNote")}
          </p>
        </div>
      </fieldset>

      {/* Sticky footer: Cancel/Save + Remove */}
      <div className="sticky bottom-0 bg-popover border-t border-border pt-4 pb-2 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={!canSave || saving || loading || probing || removing}
            onClick={() => void handleSave()}
          >
            <StablePendingLabel
              pending={saving}
              idle={t("detail.saveButton")}
              pendingLabel={t("detail.saving")}
            />
          </Button>
          {canOnboard(target.connectionContext) && isConfigured && (
            <Button type="button" variant="outline" disabled={!canProbe || loading || saving || removing || probing} onClick={() => void handleProbe()}>
              <StablePendingLabel
                pending={probing}
                idle={t("connectionTest.button")}
                pendingLabel={t("connectionTest.testing")}
              />
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
          >
            {t("common.actions.cancel")}
          </Button>
        </div>

        {/* Remove button */}
        {isConfigured && !showRemoveConfirm && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            disabled={removing || probing || saving}
            onClick={() => setShowRemoveConfirm(true)}
          >
            <Unlink className="size-3.5 mr-1.5" aria-hidden />
            {t("detail.removeButton")}
          </Button>
        )}

        {isConfigured && showRemoveConfirm && (
          <div className="ch-arrival rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-2">
            <p className="text-xs text-destructive">
              {t("detail.removeConfirmDescription")}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={removing}
                onClick={() => void handleDelete()}
              >
                <StablePendingLabel
                  pending={removing}
                  idle={t("detail.removeConfirmTitle")}
                  pendingLabel={t("detail.removing")}
                />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowRemoveConfirm(false)}
              >
                {t("common.actions.cancel")}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Unsaved changes confirmation dialog */}
      {showUnsavedConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/24 dark:bg-black/58 supports-backdrop-filter:backdrop-blur-[2px]">
          <div className="ch-arrival rounded-xl bg-popover p-4 max-w-sm mx-4 space-y-3 shadow-lg ring-1 ring-foreground/10 dark:shadow-black/50 dark:ring-white/12">
            <h3 className="text-sm font-semibold text-foreground">
              {t("detail.unsavedChangesTitle")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t("detail.unsavedChangesDescription")}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setShowUnsavedConfirm(false);
                  onClose();
                }}
              >
                {t("detail.unsavedChangesDiscard")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowUnsavedConfirm(false)}
              >
                {t("detail.unsavedChangesCancel")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
