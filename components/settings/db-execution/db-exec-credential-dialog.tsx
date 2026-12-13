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
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  createDBExecutionCredential,
  updateDBExecutionCredential,
} from "@/services/sql-execution";
import type { Resource } from "@/types/resource";
import {
  DB_EXEC_ENGINES,
  getCompatibleModesForEngine,
  isSupportedDBExecEngine,
  type DBExecCredential,
  type DBExecEngine,
  type SQLExecMode,
} from "@/types/sql-execution";

export type DBExecCredentialDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: DBExecCredential | null;
  databaseInstances: readonly Resource[];
  instancesLoading?: boolean;
  onSaved: (credential: DBExecCredential, isEdit: boolean) => void;
};

function parseDatabaseList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n,]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

export function DBExecCredentialDialog({
  open,
  onOpenChange,
  editing,
  databaseInstances,
  instancesLoading = false,
  onSaved,
}: DBExecCredentialDialogProps) {
  const t = useTranslations("sqlExecution.settings.credentials");
  const tEngines = useTranslations("sqlExecution.engines");
  const tModes = useTranslations("sqlExecution.modes");
  const tErrors = useTranslations("errors");

  const supportedInstances = useMemo(
    () =>
      databaseInstances.filter(
        (res) =>
          res.resourceType === "database_instance" &&
          !res.archivedAt &&
          isSupportedDBExecEngine(res.resourceSubtype),
      ),
    [databaseInstances],
  );

  const [name, setName] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [engine, setEngine] = useState<DBExecEngine>("mysql");
  const [allowedDatabasesText, setAllowedDatabasesText] = useState("");
  const [allowedModes, setAllowedModes] = useState<SQLExecMode[]>([
    "dml_single_tx",
  ]);
  const [maxDmlRows, setMaxDmlRows] = useState("10000");
  const [dsn, setDsn] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [rebindEndpoint, setRebindEndpoint] = useState(false);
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
      setDsn("");
      return;
    }
    const nextKey = editing ? `edit:${editing.id}` : "create";
    if (initializedKeyRef.current === nextKey) return;
    openTokenRef.current += 1;
    initializedKeyRef.current = nextKey;
    resourceTouchedRef.current = false;
    setSubmitting(false);
    setFormError(null);
    setDsn("");
    if (editing) {
      setName(editing.name);
      setResourceId(String(editing.resourceId));
      setEngine(editing.engine);
      setAllowedDatabasesText(editing.allowedDatabases.join(", "));
      setAllowedModes([...editing.allowedModes]);
      setMaxDmlRows(String(editing.maxDmlRowsPerChange));
      setEnabled(editing.enabled);
      setRebindEndpoint(false);
    } else {
      const first = supportedInstances[0];
      const nextEngine: DBExecEngine =
        first && isSupportedDBExecEngine(first.resourceSubtype)
          ? first.resourceSubtype
          : "mysql";
      setName("");
      setResourceId(first ? String(first.id) : "");
      setEngine(nextEngine);
      setAllowedDatabasesText("");
      setAllowedModes(["dml_single_tx"]);
      setMaxDmlRows("10000");
      setEnabled(true);
      setRebindEndpoint(false);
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
        ? (supportedInstances.find((r) => String(r.id) === resourceId.trim()) ??
          null)
        : null,
    [editing, resourceId, supportedInstances],
  );

  // Fill untouched empty resourceId once paginated instances arrive.
  useEffect(() => {
    if (!open || editing || resourceTouchedRef.current || resourceId !== "") {
      return;
    }
    const first = supportedInstances[0];
    if (first && isSupportedDBExecEngine(first.resourceSubtype)) {
      setResourceId(String(first.id));
      setEngine(first.resourceSubtype);
    }
  }, [open, editing, resourceId, supportedInstances]);

  // Derive authoritative engine from matched resource and prune incompatible modes.
  useEffect(() => {
    if (!open || editing || !matchedInstance) return;
    if (
      isSupportedDBExecEngine(matchedInstance.resourceSubtype) &&
      matchedInstance.resourceSubtype !== engine
    ) {
      const nextEngine = matchedInstance.resourceSubtype;
      const compatible = getCompatibleModesForEngine(nextEngine);
      setEngine(nextEngine);
      setAllowedModes((prev) => {
        const filtered = prev.filter((m) => compatible.includes(m));
        return filtered.length > 0 ? filtered : ["dml_single_tx"];
      });
    }
  }, [open, editing, matchedInstance, engine]);

  const compatibleModes = useMemo(
    () => getCompatibleModesForEngine(engine),
    [engine],
  );

  function toggleMode(mode: SQLExecMode) {
    setAllowedModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode],
    );
  }

  function handleDialogOpenChange(
    nextOpen: boolean,
    eventDetails?: { cancel?: () => void },
  ) {
    if (!nextOpen && submitting) {
      eventDetails?.cancel?.();
      return;
    }
    if (!nextOpen) {
      setDsn("");
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError(t("validation.nameRequired"));
      return;
    }
    const parsedDbs = parseDatabaseList(allowedDatabasesText);
    if (parsedDbs.length === 0) {
      setFormError(t("validation.databasesRequired"));
      return;
    }
    const validModes = allowedModes.filter((m) => compatibleModes.includes(m));
    if (validModes.length === 0) {
      setFormError(t("validation.modesRequired"));
      return;
    }
    const parsedMaxRows = Number(maxDmlRows.trim());
    if (
      !Number.isSafeInteger(parsedMaxRows) ||
      parsedMaxRows < 1 ||
      parsedMaxRows > 500000
    ) {
      setFormError(t("validation.maxRowsInvalid"));
      return;
    }
    const trimmedDsn = dsn.trim();
    if (!editing && !trimmedDsn) {
      setFormError(t("validation.dsnRequired"));
      return;
    }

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
        const created = await createDBExecutionCredential({
          name: trimmedName,
          resourceId: parsedResourceId,
          engine,
          allowedDatabases: parsedDbs,
          allowedModes: validModes,
          maxDmlRowsPerChange: parsedMaxRows,
          dsn: trimmedDsn,
          enabled,
        });
        if (openTokenRef.current !== attemptToken) return;
        setDsn("");
        onSaved(created, false);
        onOpenChange(false);
      } else {
        const updated = await updateDBExecutionCredential(editing.id, {
          name: trimmedName,
          allowedDatabases: parsedDbs,
          allowedModes: validModes,
          maxDmlRowsPerChange: parsedMaxRows,
          ...(trimmedDsn ? { dsn: trimmedDsn } : {}),
          enabled,
          ...(rebindEndpoint ? { rebindEndpoint: true } : {}),
          expectedVersion: editing.version,
        });
        if (openTokenRef.current !== attemptToken) return;
        setDsn("");
        onSaved(updated, true);
        onOpenChange(false);
      }
    } catch (err) {
      if (openTokenRef.current !== attemptToken) return;
      setDsn("");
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
        data-testid="db-exec-cred-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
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
              htmlFor="db-exec-cred-name"
              className="text-sm font-medium text-foreground"
            >
              {t("dialog.nameLabel")}
            </label>
            <Input
              id="db-exec-cred-name"
              data-testid="db-exec-cred-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={128}
              placeholder={t("dialog.namePlaceholder")}
              disabled={submitting}
            />
          </div>

          {!editing ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="db-exec-cred-resource"
                  className="text-sm font-medium text-foreground"
                >
                  {t("dialog.resourceLabel")}
                </label>
                {supportedInstances.length > 0 ? (
                  <select
                    id="db-exec-cred-resource"
                    data-testid="db-exec-cred-resource-select"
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
                        isSupportedDBExecEngine(found.resourceSubtype) &&
                        found.resourceSubtype !== engine
                      ) {
                        const nextEngine = found.resourceSubtype;
                        const compatible =
                          getCompatibleModesForEngine(nextEngine);
                        setEngine(nextEngine);
                        setAllowedModes((prev) => {
                          const filtered = prev.filter((m) =>
                            compatible.includes(m),
                          );
                          return filtered.length > 0
                            ? filtered
                            : ["dml_single_tx"];
                        });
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
                    id="db-exec-cred-resource"
                    data-testid="db-exec-cred-resource-input"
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
                  htmlFor="db-exec-cred-engine"
                  className="text-sm font-medium text-foreground"
                >
                  {t("dialog.engineLabel")}
                </label>
                <select
                  id="db-exec-cred-engine"
                  data-testid="db-exec-cred-engine-select"
                  value={engine}
                  onChange={(e) => {
                    const nextEngine = e.target.value as DBExecEngine;
                    const compatible = getCompatibleModesForEngine(nextEngine);
                    setEngine(nextEngine);
                    setAllowedModes((prev) => {
                      const filtered = prev.filter((m) =>
                        compatible.includes(m),
                      );
                      return filtered.length > 0 ? filtered : ["dml_single_tx"];
                    });
                  }}
                  disabled={submitting || matchedInstance !== null}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  {DB_EXEC_ENGINES.map((eng) => (
                    <option key={eng} value={eng}>
                      {tEngines(eng)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs">
              <span className="font-semibold text-foreground">
                {editing.resourceName || `#${editing.resourceId}`}
              </span>{" "}
              · {tEngines(editing.engine)} ·{" "}
              <code className="font-mono">
                {editing.boundHost}:{editing.boundPort}
              </code>{" "}
              · {t("policyVersionLabel", { version: editing.policyVersion })}
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="db-exec-cred-dbs"
              className="text-sm font-medium text-foreground"
            >
              {t("dialog.allowedDatabasesLabel")}
            </label>
            <Textarea
              id="db-exec-cred-dbs"
              data-testid="db-exec-cred-dbs-input"
              rows={2}
              value={allowedDatabasesText}
              onChange={(e) => setAllowedDatabasesText(e.target.value)}
              placeholder={t("dialog.allowedDatabasesPlaceholder")}
              disabled={submitting}
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">
              {t("dialog.allowedModesLabel")}
            </legend>
            <div className="flex flex-wrap gap-3">
              {compatibleModes.map((mode) => (
                <label
                  key={mode}
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <input
                    type="checkbox"
                    data-testid={`db-exec-cred-mode-${mode}`}
                    checked={allowedModes.includes(mode)}
                    onChange={() => toggleMode(mode)}
                    disabled={submitting}
                  />
                  <span>{tModes(mode)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <label
              htmlFor="db-exec-cred-max-rows"
              className="text-sm font-medium text-foreground"
            >
              {t("dialog.maxDmlRowsLabel")}
            </label>
            <Input
              id="db-exec-cred-max-rows"
              data-testid="db-exec-cred-max-rows-input"
              type="number"
              min={1}
              max={500000}
              value={maxDmlRows}
              onChange={(e) => setMaxDmlRows(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="db-exec-cred-dsn"
              className="text-sm font-medium text-foreground"
            >
              {editing ? t("dialog.dsnRotateLabel") : t("dialog.dsnLabel")}
            </label>
            <Input
              id="db-exec-cred-dsn"
              data-testid="db-exec-cred-dsn-input"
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

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="db-exec-cred-enabled-checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={submitting}
              />
              <span>{t("dialog.enabledLabel")}</span>
            </label>
            {editing ? (
              <label className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
                <input
                  type="checkbox"
                  data-testid="db-exec-cred-rebind-checkbox"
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
              data-testid="db-exec-cred-form-error"
              className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDialogOpenChange(false)}
              disabled={submitting}
            >
              {t("dialog.cancel")}
            </Button>
            <Button
              type="submit"
              data-testid="db-exec-cred-submit"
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
