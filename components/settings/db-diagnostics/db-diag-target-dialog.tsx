"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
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
  type DBDiagThresholds,
  type DBDiagTiCDCConfig,
} from "@/types/db-diagnostics";
import type { Resource } from "@/types/resource";

const THRESHOLD_PAIRS: ReadonlyArray<{
  warnKey: keyof DBDiagThresholds;
  critKey: keyof DBDiagThresholds;
}> = [
  { warnKey: "lockWaitWarningMs", critKey: "lockWaitCriticalMs" },
  { warnKey: "trxAgeWarningSec", critKey: "trxAgeCriticalSec" },
  { warnKey: "replicationLagWarningMs", critKey: "replicationLagCriticalMs" },
  { warnKey: "blockedSessionsWarning", critKey: "blockedSessionsCritical" },
  { warnKey: "deadlockDeltaWarning", critKey: "deadlockDeltaCritical" },
];

type ThresholdDraft = Record<keyof DBDiagThresholds, string>;

function toThresholdDraft(src: DBDiagThresholds): ThresholdDraft {
  return {
    lockWaitWarningMs: String(src.lockWaitWarningMs),
    lockWaitCriticalMs: String(src.lockWaitCriticalMs),
    trxAgeWarningSec: String(src.trxAgeWarningSec),
    trxAgeCriticalSec: String(src.trxAgeCriticalSec),
    replicationLagWarningMs: String(src.replicationLagWarningMs),
    replicationLagCriticalMs: String(src.replicationLagCriticalMs),
    blockedSessionsWarning: String(src.blockedSessionsWarning),
    blockedSessionsCritical: String(src.blockedSessionsCritical),
    deadlockDeltaWarning: String(src.deadlockDeltaWarning),
    deadlockDeltaCritical: String(src.deadlockDeltaCritical),
  };
}

function parseThresholds(draft: ThresholdDraft): DBDiagThresholds | null {
  const out: Partial<DBDiagThresholds> = {};
  for (const { warnKey, critKey } of THRESHOLD_PAIRS) {
    const warn = Number(draft[warnKey]);
    const crit = Number(draft[critKey]);
    if (
      !Number.isSafeInteger(warn) ||
      !Number.isSafeInteger(crit) ||
      warn < 0 ||
      crit < 0 ||
      warn > crit
    ) {
      return null;
    }
    out[warnKey] = warn;
    out[critKey] = crit;
  }
  return out as DBDiagThresholds;
}

export type DBDiagTargetDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: DBDiagTarget | null;
  credentials: readonly DBDiagCredential[];
  databaseInstances: readonly Resource[];
  onSaved: (target: DBDiagTarget, isEdit: boolean) => void;
};

export function DBDiagTargetDialog({
  open,
  onOpenChange,
  editing,
  credentials,
  databaseInstances,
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
  const [clearRemediation, setClearRemediation] = useState(false);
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

  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null;
      return;
    }
    const nextKey = editing ? `edit:${editing.id}` : "create";
    if (initializedKeyRef.current === nextKey) return;
    initializedKeyRef.current = nextKey;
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
      setClearRemediation(false);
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
      setClearRemediation(false);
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

  // Fill only an untouched empty resourceId when databaseInstances arrive asynchronously.
  useEffect(() => {
    if (!open || editing || resourceId !== "") return;
    const first = supportedInstances[0];
    if (first && isSupportedDBDiagEngine(first.resourceSubtype)) {
      setResourceId(String(first.id));
      setEngine(first.resourceSubtype);
    }
  }, [open, editing, resourceId, supportedInstances]);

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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

    const parsedRemCred = remediationCredentialId.trim()
      ? Number(remediationCredentialId.trim())
      : undefined;

    setSubmitting(true);
    try {
      if (!editing) {
        const parsedResourceId = Number(resourceId);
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
        onSaved(created, false);
        onOpenChange(false);
      } else {
        const updated = await updateDBDiagnosticTarget(editing.id, {
          diagCredentialId: parsedDiagCred,
          ...(clearRemediation
            ? { clearRemediationCredential: true }
            : parsedRemCred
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
        onSaved(updated, true);
        onOpenChange(false);
      }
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
                      setResourceId(nextId);
                      const found = supportedInstances.find(
                        (r) => String(r.id) === nextId,
                      );
                      if (found && isSupportedDBDiagEngine(found.resourceSubtype)) {
                        setEngine(found.resourceSubtype);
                        setDiagCredentialId("");
                        setRemediationCredentialId("");
                      }
                    }}
                    disabled={submitting}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    <option value="">{t("dialog.selectResource")}</option>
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
                    onChange={(e) => setResourceId(e.target.value)}
                    placeholder={t("dialog.resourceIdFallbackPlaceholder")}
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
                  disabled={submitting || supportedInstances.length > 0}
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
                onChange={(e) => {
                  setRemediationCredentialId(e.target.value);
                  if (e.target.value) setClearRemediation(false);
                }}
                disabled={submitting || clearRemediation}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("dialog.noRemediationCredential")}</option>
                {remCredOptions.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} (#{c.id})
                  </option>
                ))}
              </select>
              {editing?.remediationCredentialId ? (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    data-testid="db-diag-target-clear-rem-checkbox"
                    checked={clearRemediation}
                    onChange={(e) => {
                      setClearRemediation(e.target.checked);
                      if (e.target.checked) setRemediationCredentialId("");
                    }}
                    disabled={submitting}
                  />
                  <span>{t("dialog.clearRemediationLabel")}</span>
                </label>
              ) : null}
            </div>
          </div>

          <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
            <p className="text-sm font-medium text-foreground">
              {t("dialog.thresholdsTitle")}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {THRESHOLD_PAIRS.flatMap(({ warnKey, critKey }) => [
                warnKey,
                critKey,
              ]).map((key) => (
                <div key={key} className="space-y-1">
                  <label
                    htmlFor={`db-diag-threshold-${key}`}
                    className="text-xs font-medium text-muted-foreground"
                  >
                    {t(`dialog.thresholds.${key}`)}
                  </label>
                  <Input
                    id={`db-diag-threshold-${key}`}
                    data-testid={`db-diag-threshold-${key}`}
                    type="number"
                    min={0}
                    value={thresholds[key]}
                    onChange={(e) =>
                      setThresholds((prev) => ({
                        ...prev,
                        [key]: e.target.value,
                      }))
                    }
                    disabled={submitting}
                  />
                </div>
              ))}
            </div>
          </div>

          {engine === "tidb" || engine === "mysql" ? (
            <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-sm font-medium text-foreground">
                {engine === "tidb"
                  ? t("dialog.ticdcTitle")
                  : t("dialog.binlogTitle")}
              </p>
              <p
                data-testid="db-diag-target-nonsecret-notice"
                className="flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300"
              >
                <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                <span>{t("dialog.externalNonSecretNotice")}</span>
              </p>

              {engine === "tidb" ? (
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1 sm:col-span-3">
                    <label
                      htmlFor="db-diag-ticdc-url"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("dialog.ticdcBaseUrl")}
                    </label>
                    <Input
                      id="db-diag-ticdc-url"
                      data-testid="db-diag-ticdc-url-input"
                      value={ticdcBaseUrl}
                      onChange={(e) => setTicdcBaseUrl(e.target.value)}
                      placeholder="http://ticdc.internal:8300"
                      disabled={submitting}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label
                      htmlFor="db-diag-ticdc-cf"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("dialog.ticdcChangefeedId")}
                    </label>
                    <Input
                      id="db-diag-ticdc-cf"
                      value={ticdcChangefeedId}
                      onChange={(e) => setTicdcChangefeedId(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="db-diag-ticdc-ns"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("dialog.ticdcNamespace")}
                    </label>
                    <Input
                      id="db-diag-ticdc-ns"
                      value={ticdcNamespace}
                      onChange={(e) => setTicdcNamespace(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </div>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1 sm:col-span-3">
                    <label
                      htmlFor="db-diag-binlog-url"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("dialog.binlogBaseUrl")}
                    </label>
                    <Input
                      id="db-diag-binlog-url"
                      data-testid="db-diag-binlog-url-input"
                      value={binlogBaseUrl}
                      onChange={(e) => setBinlogBaseUrl(e.target.value)}
                      placeholder="http://binlog-server.internal:8080"
                      disabled={submitting}
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="db-diag-binlog-host"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("dialog.binlogLookupHost")}
                    </label>
                    <Input
                      id="db-diag-binlog-host"
                      value={binlogLookupHost}
                      onChange={(e) => setBinlogLookupHost(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="db-diag-binlog-port"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("dialog.binlogLookupPort")}
                    </label>
                    <Input
                      id="db-diag-binlog-port"
                      type="number"
                      min={0}
                      max={65535}
                      value={binlogLookupPort}
                      onChange={(e) => setBinlogLookupPort(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="db-diag-binlog-task"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("dialog.binlogTaskId")}
                    </label>
                    <Input
                      id="db-diag-binlog-task"
                      value={binlogTaskId}
                      onChange={(e) => setBinlogTaskId(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : null}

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
