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
import { createDBDDLRunner, updateDBDDLRunner } from "@/services/sql-execution";
import type { Resource } from "@/types/resource";
import {
  DDL_RUNNER_MODES,
  DDL_RUNNER_STATUSES,
  type DBDDLRunner,
  type DBDDLRunnerIssueResponse,
  type DDLRunnerMode,
  type DDLRunnerStatus,
} from "@/types/sql-execution";

export type DBDDLRunnerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: DBDDLRunner | null;
  databaseInstances: readonly Resource[];
  instancesLoading?: boolean;
  onCreated: (issued: DBDDLRunnerIssueResponse) => void;
  onUpdated: (runner: DBDDLRunner) => void;
};

function parsePositiveIds(raw: string): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const part of raw.split(/[\s,]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const num = Number(trimmed);
    if (Number.isSafeInteger(num) && num >= 1 && !seen.has(num)) {
      seen.add(num);
      out.push(num);
    }
  }
  return out;
}

export function DBDDLRunnerDialog({
  open,
  onOpenChange,
  editing,
  databaseInstances,
  instancesLoading = false,
  onCreated,
  onUpdated,
}: DBDDLRunnerDialogProps) {
  const t = useTranslations("sqlExecution.settings.runners");
  const tErrors = useTranslations("errors");

  const activeInstances = useMemo(
    () =>
      databaseInstances.filter(
        (res) =>
          res.resourceType === "database_instance" && !res.archivedAt,
      ),
    [databaseInstances],
  );

  const [name, setName] = useState("");
  const [status, setStatus] = useState<DDLRunnerStatus>("active");
  const [selectedResourceIds, setSelectedResourceIds] = useState<number[]>([]);
  const [fallbackIdsText, setFallbackIdsText] = useState("");
  const [allowedModes, setAllowedModes] = useState<DDLRunnerMode[]>([
    "mysql_ghost",
    "binlogviz_flashback",
  ]);
  const [pinnedImageDigest, setPinnedImageDigest] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const initializedKeyRef = useRef<string | null>(null);
  const resourcesTouchedRef = useRef(false);
  const openTokenRef = useRef(0);

  useEffect(() => {
    if (!open) {
      openTokenRef.current += 1;
      initializedKeyRef.current = null;
      resourcesTouchedRef.current = false;
      setSubmitting(false);
      return;
    }
    const nextKey = editing ? `edit:${editing.id}` : "create";
    if (initializedKeyRef.current === nextKey) return;
    openTokenRef.current += 1;
    initializedKeyRef.current = nextKey;
    resourcesTouchedRef.current = false;
    setSubmitting(false);
    setFormError(null);
    if (editing) {
      setName(editing.name);
      setStatus(editing.status);
      setSelectedResourceIds([...editing.allowedResourceIds]);
      setFallbackIdsText(editing.allowedResourceIds.join(", "));
      setAllowedModes([...editing.allowedModes]);
      setPinnedImageDigest(editing.pinnedImageDigest ?? "");
    } else {
      setName("");
      setStatus("active");
      setSelectedResourceIds(
        activeInstances.length > 0 ? [activeInstances[0]!.id] : [],
      );
      setFallbackIdsText("");
      setAllowedModes(["mysql_ghost", "binlogviz_flashback"]);
      setPinnedImageDigest("");
    }
  }, [open, editing, activeInstances]);

  useEffect(() => {
    return () => {
      openTokenRef.current += 1;
    };
  }, []);

  // Auto-select the first active database instance when instances load asynchronously,
  // unless the operator already typed or toggled resource IDs.
  useEffect(() => {
    if (
      !open ||
      editing ||
      resourcesTouchedRef.current ||
      selectedResourceIds.length > 0 ||
      fallbackIdsText.trim().length > 0 ||
      activeInstances.length === 0
    ) {
      return;
    }
    setSelectedResourceIds([activeInstances[0]!.id]);
  }, [
    open,
    editing,
    selectedResourceIds.length,
    fallbackIdsText,
    activeInstances,
  ]);

  const extraSelectedIds = useMemo(
    () =>
      selectedResourceIds.filter(
        (id) => !activeInstances.some((res) => res.id === id),
      ),
    [selectedResourceIds, activeInstances],
  );

  function toggleResource(id: number) {
    resourcesTouchedRef.current = true;
    setSelectedResourceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleMode(mode: DDLRunnerMode) {
    setAllowedModes((prev) =>
      prev.includes(mode) ? prev.filter((item) => item !== mode) : [...prev, mode],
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
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedName = name.trim();
    if (!editing && !trimmedName) {
      setFormError(t("validation.nameRequired"));
      return;
    }

    const effectiveResourceIds =
      activeInstances.length > 0
        ? selectedResourceIds
        : parsePositiveIds(fallbackIdsText);
    if (effectiveResourceIds.length === 0) {
      setFormError(t("validation.resourcesRequired"));
      return;
    }
    if (allowedModes.length === 0) {
      setFormError(t("validation.modesRequired"));
      return;
    }

    const attemptToken = openTokenRef.current;
    setSubmitting(true);
    try {
      if (!editing) {
        const issued = await createDBDDLRunner({
          name: trimmedName,
          allowedResourceIds: effectiveResourceIds,
          allowedModes,
          ...(pinnedImageDigest.trim()
            ? { pinnedImageDigest: pinnedImageDigest.trim() }
            : {}),
        });
        if (openTokenRef.current !== attemptToken) return;
        onCreated(issued);
        onOpenChange(false);
      } else {
        const updated = await updateDBDDLRunner(editing.id, {
          status,
          allowedResourceIds: effectiveResourceIds,
          allowedModes,
          pinnedImageDigest: pinnedImageDigest.trim(),
          expectedVersion: editing.version,
        });
        if (openTokenRef.current !== attemptToken) return;
        onUpdated(updated);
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
        data-testid="db-ddl-runner-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          {!editing ? (
            <div className="space-y-1.5">
              <label
                htmlFor="db-ddl-runner-name"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.nameLabel")}
              </label>
              <Input
                id="db-ddl-runner-name"
                data-testid="db-ddl-runner-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={128}
                placeholder={t("dialog.namePlaceholder")}
                disabled={submitting}
              />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border bg-muted/25 px-3 py-2 text-xs">
                <p className="font-semibold text-foreground">{editing.name}</p>
                <p className="font-mono text-muted-foreground">
                  {editing.runnerKey} · v{editing.version}
                </p>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="db-ddl-runner-status"
                  className="text-sm font-medium text-foreground"
                >
                  {t("dialog.statusLabel")}
                </label>
                <select
                  id="db-ddl-runner-status"
                  data-testid="db-ddl-runner-status-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as DDLRunnerStatus)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  {DDL_RUNNER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {t(`statuses.${st}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {activeInstances.length > 0 ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">
                {t("dialog.allowedResourcesLabel")}
              </legend>
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-md border border-border p-2.5">
                {activeInstances.map((res) => (
                  <label
                    key={res.id}
                    className="flex items-center gap-2 text-xs text-foreground"
                  >
                    <input
                      type="checkbox"
                      data-testid={`db-ddl-runner-resource-${res.id}`}
                      checked={selectedResourceIds.includes(res.id)}
                      onChange={() => toggleResource(res.id)}
                      disabled={submitting}
                    />
                    <span>
                      {res.displayName} ({res.resourceSubtype}, #{res.id})
                    </span>
                  </label>
                ))}
                {extraSelectedIds.map((id) => (
                  <label
                    key={`extra-${id}`}
                    className="flex items-center gap-2 text-xs text-foreground"
                  >
                    <input
                      type="checkbox"
                      data-testid={`db-ddl-runner-resource-${id}`}
                      checked={selectedResourceIds.includes(id)}
                      onChange={() => toggleResource(id)}
                      disabled={submitting}
                    />
                    <span>{t("dialog.extraResourceLabel", { id })}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <div className="space-y-1.5">
              <label
                htmlFor="db-ddl-runner-resource-ids"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.resourceIdsFallbackLabel")}
              </label>
              {instancesLoading ? (
                <p
                  data-testid="db-ddl-runner-resources-loading"
                  className="text-xs text-muted-foreground"
                >
                  {t("dialog.loadingResources")}
                </p>
              ) : null}
              <Input
                id="db-ddl-runner-resource-ids"
                data-testid="db-ddl-runner-resource-ids-input"
                value={fallbackIdsText}
                onChange={(e) => {
                  const nextText = e.target.value;
                  setFallbackIdsText(nextText);
                  if (nextText.trim().length > 0) {
                    resourcesTouchedRef.current = true;
                  }
                  setSelectedResourceIds(parsePositiveIds(nextText));
                }}
                placeholder={t("dialog.resourceIdsFallbackPlaceholder")}
                disabled={submitting}
              />
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">
              {t("dialog.allowedModesLabel")}
            </legend>
            <div className="flex flex-wrap gap-3">
              {DDL_RUNNER_MODES.map((mode) => (
                <label
                  key={mode}
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <input
                    type="checkbox"
                    data-testid={`db-ddl-runner-mode-${mode}`}
                    checked={allowedModes.includes(mode)}
                    onChange={() => toggleMode(mode)}
                    disabled={submitting}
                  />
                  <span>{t(`modes.${mode}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <label
              htmlFor="db-ddl-runner-digest"
              className="text-sm font-medium text-foreground"
            >
              {t("dialog.pinnedDigestLabel")}
            </label>
            <Input
              id="db-ddl-runner-digest"
              data-testid="db-ddl-runner-digest-input"
              value={pinnedImageDigest}
              onChange={(e) => setPinnedImageDigest(e.target.value)}
              maxLength={128}
              placeholder={t("dialog.pinnedDigestPlaceholder")}
              className="font-mono text-xs"
              disabled={submitting}
            />
          </div>

          {formError ? (
            <p
              role="alert"
              data-testid="db-ddl-runner-form-error"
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
              data-testid="db-ddl-runner-submit"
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
