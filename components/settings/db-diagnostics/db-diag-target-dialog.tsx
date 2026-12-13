"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  createDBDiagnosticTarget,
  updateDBDiagnosticTarget,
} from "@/services/db-diagnostics";
import {
  DEFAULT_DB_DIAG_THRESHOLDS,
  isSupportedDBDiagEngine,
  type DBDiagBinlogServerConfig,
  type DBDiagCredential,
  type DBDiagEngine,
  type DBDiagTarget,
  type DBDiagTiCDCConfig,
} from "@/types/db-diagnostics";
import type { Resource } from "@/types/resource";
import {
  DBDiagTargetExternalFields,
  DBDiagTargetThresholdsFields,
  parseThresholds,
  toThresholdDraft,
  type ThresholdDraft,
} from "./db-diag-target-dialog-fields";

export type DBDiagTargetDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: DBDiagTarget | null;
  credentials: readonly DBDiagCredential[];
  databaseInstances: readonly Resource[];
  instancesLoading?: boolean;
  onSaved: (target: DBDiagTarget, isEdit: boolean) => void;
};

export function DBDiagTargetDialog({
  open,
  onOpenChange,
  editing,
  credentials,
  databaseInstances,
  instancesLoading = false,
  onSaved,
}: DBDiagTargetDialogProps) {
  const t = useTranslations("dbDiagnostics.settings.targets");
  const tEngines = useTranslations("dbDiagnostics.engines");
  const tErrors = useTranslations("errors");

  const supportedInstances = useMemo(
    () =>
      databaseInstances.filter(
        (res) =>
          res.resourceType === "database_instance" &&
          !res.archivedAt &&
          isSupportedDBDiagEngine(res.resourceSubtype),
      ),
    [databaseInstances],
  );

  const [resourceId, setResourceId] = useState("");
  const [engine, setEngine] = useState<DBDiagEngine>("mysql");
  const [diagCredentialId, setDiagCredentialId] = useState("");
  const [remediationCredentialId, setRemediationCredentialId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [autoIncidentEnabled, setAutoIncidentEnabled] = useState(false);
  const [rebindEndpoint, setRebindEndpoint] = useState(false);
  const [thresholds, setThresholds] = useState<ThresholdDraft>(
    toThresholdDraft(DEFAULT_DB_DIAG_THRESHOLDS),
  );
  const [ticdcBaseUrl, setTicdcBaseUrl] = useState("");
  const [ticdcChangefeedId, setTicdcChangefeedId] = useState("");
  const [ticdcNamespace, setTicdcNamespace] = useState("");
  const [binlogBaseUrl, setBinlogBaseUrl] = useState("");
  const [binlogLookupHost, setBinlogLookupHost] = useState("");
  const [binlogLookupPort, setBinlogLookupPort] = useState("");
  const [binlogTaskId, setBinlogTaskId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const initializedKeyRef = useRef<string | null>(null);
  const resourceTouchedRef = useRef(false);
  const openTokenRef = useRef(0);

  useEffect(() => {
    if (!open) {
      openTokenRef.current += 1;
      initializedKeyRef.current = null;
      resourceTouchedRef.current = false;
      setSubmitting(false);
      return;
    }
    const nextKey = editing ? `edit:${editing.id}` : "create";
    if (initializedKeyRef.current === nextKey) return;
    openTokenRef.current += 1;
    initializedKeyRef.current = nextKey;
    resourceTouchedRef.current = false;
    setSubmitting(false);
    setFormError(null);
    if (editing) {
      setResourceId(String(editing.resourceId));
      setEngine(editing.engine);
      setDiagCredentialId(String(editing.diagCredentialId));
      setRemediationCredentialId(
        editing.remediationCredentialId
          ? String(editing.remediationCredentialId)
          : "",
      );
      setEnabled(editing.enabled);
      setAutoIncidentEnabled(editing.autoIncidentEnabled);
      setRebindEndpoint(false);
      setThresholds(toThresholdDraft(editing.thresholds));
      setTicdcBaseUrl(editing.ticdcConfig?.baseUrl ?? "");
      setTicdcChangefeedId(editing.ticdcConfig?.changefeedId ?? "");
      setTicdcNamespace(editing.ticdcConfig?.namespace ?? "");
      setBinlogBaseUrl(editing.binlogServerConfig?.baseUrl ?? "");
      setBinlogLookupHost(editing.binlogServerConfig?.lookupHost ?? "");
      setBinlogLookupPort(
        editing.binlogServerConfig?.lookupPort !== undefined
          ? String(editing.binlogServerConfig.lookupPort)
          : "",
      );
      setBinlogTaskId(editing.binlogServerConfig?.taskId ?? "");
    } else {
      const first = supportedInstances[0];
      const nextEngine: DBDiagEngine =
        first && isSupportedDBDiagEngine(first.resourceSubtype)
          ? first.resourceSubtype
          : "mysql";
      setResourceId(first ? String(first.id) : "");
      setEngine(nextEngine);
      setDiagCredentialId("");
      setRemediationCredentialId("");
      setEnabled(true);
      setAutoIncidentEnabled(false);
      setRebindEndpoint(false);
      setThresholds(toThresholdDraft(DEFAULT_DB_DIAG_THRESHOLDS));
      setTicdcBaseUrl("");
      setTicdcChangefeedId("");
      setTicdcNamespace("");
      setBinlogBaseUrl("");
      setBinlogLookupHost("");
      setBinlogLookupPort("");
      setBinlogTaskId("");
    }
  }, [open, editing, supportedInstances]);

  useEffect(() => {
    return () => {
      openTokenRef.current += 1;
    };
  }, []);

  const matchedInstance = useMemo(
    () =>
      !editing && resourceId.trim() !== ""
        ? supportedInstances.find((r) => String(r.id) === resourceId.trim()) ??
          null
        : null,
    [editing, resourceId, supportedInstances],
  );

  // Fill only an untouched empty resourceId when databaseInstances arrive asynchronously.
  useEffect(() => {
    if (!open || editing || resourceTouchedRef.current || resourceId !== "") {
      return;
    }
    const first = supportedInstances[0];
    if (first && isSupportedDBDiagEngine(first.resourceSubtype)) {
      setResourceId(String(first.id));
      setEngine(first.resourceSubtype);
    }
  }, [open, editing, resourceId, supportedInstances]);

  // Whenever resourceId resolves to a loaded resource (including one typed while loading),
  // derive its authoritative engine and clear any incompatible credential selections.
  useEffect(() => {
    if (!open || editing || !matchedInstance) return;
    if (
      isSupportedDBDiagEngine(matchedInstance.resourceSubtype) &&
      matchedInstance.resourceSubtype !== engine
    ) {
      setEngine(matchedInstance.resourceSubtype);
      setDiagCredentialId("");
      setRemediationCredentialId("");
    }
  }, [open, editing, matchedInstance, engine]);

  const diagCredOptions = useMemo(
    () =>
      credentials.filter(
        (c) => c.engine === engine && c.credentialKind === "diagnostic_ro",
      ),
    [credentials, engine],
  );

  const remCredOptions = useMemo(
    () =>
      credentials.filter(
        (c) => c.engine === engine && c.credentialKind === "remediation_kill",
      ),
    [credentials, engine],
  );

  function handleDialogOpenChange(
    nextOpen: boolean,
    eventDetails?: { cancel?: () => void },
  ) {
    if (!nextOpen && submitting) {
      eventDetails?.cancel?.();
      return;
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const parsedDiagCred = Number(diagCredentialId);
    if (!Number.isSafeInteger(parsedDiagCred) || parsedDiagCred < 1) {
      setFormError(t("validation.diagCredentialRequired"));
      return;
    }

    const parsedThresholds = parseThresholds(thresholds);
    if (!parsedThresholds) {
      setFormError(t("validation.thresholdsInvalid"));
      return;
    }

    let ticdcConfig: DBDiagTiCDCConfig | null | undefined;
    if (engine === "tidb") {
      if (ticdcBaseUrl.trim()) {
        ticdcConfig = {
          baseUrl: ticdcBaseUrl.trim(),
          ...(ticdcChangefeedId.trim()
            ? { changefeedId: ticdcChangefeedId.trim() }
            : {}),
          ...(ticdcNamespace.trim()
            ? { namespace: ticdcNamespace.trim() }
            : {}),
        };
      } else if (editing && editing.ticdcConfig) {
        ticdcConfig = null;
      }
    }

    let binlogServerConfig: DBDiagBinlogServerConfig | null | undefined;
    if (engine === "mysql") {
      if (binlogBaseUrl.trim()) {
        let parsedPort: number | undefined;
        if (binlogLookupPort.trim()) {
          const p = Number(binlogLookupPort.trim());
          if (!Number.isSafeInteger(p) || p < 0 || p > 65535) {
            setFormError(t("validation.lookupPortInvalid"));
            return;
          }
          parsedPort = p;
        }
        binlogServerConfig = {
          baseUrl: binlogBaseUrl.trim(),
          ...(binlogLookupHost.trim()
            ? { lookupHost: binlogLookupHost.trim() }
            : {}),
          ...(parsedPort !== undefined ? { lookupPort: parsedPort } : {}),
          ...(binlogTaskId.trim() ? { taskId: binlogTaskId.trim() } : {}),
        };
      } else if (editing && editing.binlogServerConfig) {
        binlogServerConfig = null;
      }
    }

    const trimmedRemCred = remediationCredentialId.trim();
    const parsedRemCred = trimmedRemCred ? Number(trimmedRemCred) : undefined;
    const shouldClearRemediation =
      editing !== null &&
      editing.remediationCredentialId !== null &&
      trimmedRemCred === "";

    const attemptToken = openTokenRef.current;
    setSubmitting(true);
    try {
      if (!editing) {
        const parsedResourceId = Number(resourceId.trim());
        if (!Number.isSafeInteger(parsedResourceId) || parsedResourceId < 1) {
          setFormError(t("validation.resourceRequired"));
          setSubmitting(false);
          return;
        }
        const created = await createDBDiagnosticTarget({
          resourceId: parsedResourceId,
          engine,
          diagCredentialId: parsedDiagCred,
          ...(parsedRemCred ? { remediationCredentialId: parsedRemCred } : {}),
          ...(ticdcConfig ? { ticdcConfig } : {}),
          ...(binlogServerConfig ? { binlogServerConfig } : {}),
          thresholds: parsedThresholds,
          autoIncidentEnabled,
          enabled,
        });
        if (openTokenRef.current !== attemptToken) return;
        onSaved(created, false);
        onOpenChange(false);
      } else {
        const updated = await updateDBDiagnosticTarget(editing.id, {
          diagCredentialId: parsedDiagCred,
          ...(shouldClearRemediation
            ? { clearRemediationCredential: true }
            : parsedRemCred !== undefined
              ? { remediationCredentialId: parsedRemCred }
              : {}),
          ...(ticdcConfig !== undefined ? { ticdcConfig } : {}),
          ...(binlogServerConfig !== undefined ? { binlogServerConfig } : {}),
          thresholds: parsedThresholds,
          autoIncidentEnabled,
          enabled,
          ...(rebindEndpoint ? { rebindEndpoint: true } : {}),
          expectedVersion: editing.version,
        });
        if (openTokenRef.current !== attemptToken) return;
        onSaved(updated, true);
        onOpenChange(false);
      }
    } catch (err) {
      if (openTokenRef.current !== attemptToken) return;
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (openTokenRef.current === attemptToken) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        data-testid="db-diag-target-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          {!editing ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="db-diag-target-resource"
                  className="text-sm font-medium text-foreground"
                >
                  {t("dialog.resourceLabel")}
                </label>
                {supportedInstances.length > 0 ? (
                  <select
                    id="db-diag-target-resource"
                    data-testid="db-diag-target-resource-select"
                    value={resourceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      resourceTouchedRef.current = true;
                      setResourceId(nextId);
                      const found = supportedInstances.find(
                        (r) => String(r.id) === nextId,
                      );
                      if (
                        found &&
                        isSupportedDBDiagEngine(found.resourceSubtype) &&
                        found.resourceSubtype !== engine
                      ) {
                        setEngine(found.resourceSubtype);
                        setDiagCredentialId("");
                        setRemediationCredentialId("");
                      }
                    }}
                    disabled={submitting}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    <option value="">{t("dialog.selectResource")}</option>
                    {!matchedInstance && resourceId.trim() !== "" ? (
                      <option value={resourceId.trim()}>
                        #{resourceId.trim()}
                      </option>
                    ) : null}
                    {supportedInstances.map((res) => (
                      <option key={res.id} value={String(res.id)}>
                        {res.displayName} ({res.resourceSubtype}, #{res.id})
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id="db-diag-target-resource"
                    data-testid="db-diag-target-resource-input"
                    type="number"
                    min={1}
                    value={resourceId}
                    onChange={(e) => {
                      resourceTouchedRef.current = true;
                      setResourceId(e.target.value);
                    }}
                    placeholder={
                      instancesLoading
                        ? t("dialog.loadingResources")
                        : t("dialog.resourceIdFallbackPlaceholder")
                    }
                    disabled={submitting}
                  />
                )}
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="db-diag-target-engine"
                  className="text-sm font-medium text-foreground"
                >
                  {t("dialog.engineLabel")}
                </label>
                <select
                  id="db-diag-target-engine"
                  data-testid="db-diag-target-engine-select"
                  value={engine}
                  onChange={(e) => {
                    setEngine(e.target.value as DBDiagEngine);
                    setDiagCredentialId("");
                    setRemediationCredentialId("");
                  }}
                  disabled={submitting || matchedInstance !== null}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="mysql">{tEngines("mysql")}</option>
                  <option value="tidb">{tEngines("tidb")}</option>
                  <option value="postgresql">{tEngines("postgresql")}</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs">
              <span className="font-semibold text-foreground">
                {editing.resourceName}
              </span>{" "}
              · {tEngines(editing.engine)} ·{" "}
              <code className="font-mono">
                {editing.boundHost}:{editing.boundPort}
              </code>{" "}
              · Gen #{editing.targetGeneration}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="db-diag-target-ro-cred"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.diagCredentialLabel")}
              </label>
              <select
                id="db-diag-target-ro-cred"
                data-testid="db-diag-target-diag-cred-select"
                value={diagCredentialId}
                onChange={(e) => setDiagCredentialId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("dialog.selectDiagCredential")}</option>
                {diagCredOptions.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} (#{c.id})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="db-diag-target-kill-cred"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.remediationCredentialLabel")}
              </label>
              <select
                id="db-diag-target-kill-cred"
                data-testid="db-diag-target-rem-cred-select"
                value={remediationCredentialId}
                onChange={(e) => setRemediationCredentialId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("dialog.noRemediationCredential")}</option>
                {remCredOptions.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} (#{c.id})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <DBDiagTargetThresholdsFields
            thresholds={thresholds}
            onChange={(key, value) =>
              setThresholds((prev) => ({ ...prev, [key]: value }))
            }
            disabled={submitting}
          />

          <DBDiagTargetExternalFields
            engine={engine}
            ticdcBaseUrl={ticdcBaseUrl}
            onTicdcBaseUrlChange={setTicdcBaseUrl}
            ticdcChangefeedId={ticdcChangefeedId}
            onTicdcChangefeedIdChange={setTicdcChangefeedId}
            ticdcNamespace={ticdcNamespace}
            onTicdcNamespaceChange={setTicdcNamespace}
            binlogBaseUrl={binlogBaseUrl}
            onBinlogBaseUrlChange={setBinlogBaseUrl}
            binlogLookupHost={binlogLookupHost}
            onBinlogLookupHostChange={setBinlogLookupHost}
            binlogLookupPort={binlogLookupPort}
            onBinlogLookupPortChange={setBinlogLookupPort}
            binlogTaskId={binlogTaskId}
            onBinlogTaskIdChange={setBinlogTaskId}
            disabled={submitting}
          />

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="db-diag-target-enabled-checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={submitting}
              />
              <span>{t("dialog.enabledLabel")}</span>
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="db-diag-target-auto-incident-checkbox"
                checked={autoIncidentEnabled}
                onChange={(e) => setAutoIncidentEnabled(e.target.checked)}
                disabled={submitting}
              />
              <span>{t("dialog.autoIncidentLabel")}</span>
            </label>
            {editing ? (
              <label className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
                <input
                  type="checkbox"
                  data-testid="db-diag-target-rebind-checkbox"
                  checked={rebindEndpoint}
                  onChange={(e) => setRebindEndpoint(e.target.checked)}
                  disabled={submitting}
                />
                <span>{t("dialog.rebindEndpointLabel")}</span>
              </label>
            ) : null}
          </div>

          {formError ? (
            <p
              role="alert"
              data-testid="db-diag-target-form-error"
              className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("dialog.cancel")}
            </Button>
            <Button
              type="submit"
              data-testid="db-diag-target-submit"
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
  );
}
