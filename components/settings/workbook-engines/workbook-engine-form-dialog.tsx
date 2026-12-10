"use client";

import { type FormEvent, useMemo, useState } from "react";
import { ShieldAlert, Sparkles } from "lucide-react";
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
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { upsertWorkbookEngineConfig } from "@/services/workbook-engines";
import type { Resource } from "@/types/resource";
import type {
  WorkbookEngineConfigSummary,
  WorkbookEngineEnvironmentPolicy,
  WorkbookEngineType,
} from "@/types/workbook-engine-config";
import {
  buildWorkbookEngineStarterConfig,
  CREDENTIAL_REF_RE,
  parseWorkbookEngineConfigJson,
  WORKBOOK_ENGINE_TYPES,
} from "./workbook-engine-templates";

export type WorkbookEngineFormDialogProps = {
  open: boolean;
  editing: WorkbookEngineConfigSummary | null;
  eligibleResources: readonly Resource[];
  vaultCredentialRefs: readonly string[];
  onOpenChange: (open: boolean) => void;
  onSaved: (saved: WorkbookEngineConfigSummary, created: boolean) => void;
};

function isWorkbookEngineType(value: string): value is WorkbookEngineType {
  return (WORKBOOK_ENGINE_TYPES as readonly string[]).includes(value);
}

export function WorkbookEngineFormDialog({
  open,
  editing,
  eligibleResources,
  vaultCredentialRefs,
  onOpenChange,
  onSaved,
}: WorkbookEngineFormDialogProps) {
  const t = useTranslations("workbookEngineManagement");
  const tErrors = useTranslations("errors");

  const defaultResource = eligibleResources[0];
  const initialEngine: WorkbookEngineType =
    editing?.engine ??
    (defaultResource && isWorkbookEngineType(defaultResource.resourceSubtype.toLowerCase())
      ? (defaultResource.resourceSubtype.toLowerCase() as WorkbookEngineType)
      : "clickhouse");

  const [resourceIdText, setResourceIdText] = useState<string>(() =>
    editing
      ? String(editing.resourceId)
      : defaultResource
        ? String(defaultResource.id)
        : "",
  );
  const [engine, setEngine] = useState<WorkbookEngineType>(initialEngine);
  const [credentialRef, setCredentialRef] = useState<string>(
    () => editing?.credentialRef ?? "",
  );
  const [environmentPolicy, setEnvironmentPolicy] =
    useState<WorkbookEngineEnvironmentPolicy>(
      () => editing?.environmentPolicy ?? "non_prod_only",
    );
  const [enabled, setEnabled] = useState<boolean>(() =>
    editing ? editing.enabled : true,
  );
  const [configText, setConfigText] = useState<string>(() =>
    editing
      ? JSON.stringify(editing.config, null, 2)
      : JSON.stringify(buildWorkbookEngineStarterConfig(initialEngine), null, 2),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const resourceById = useMemo(
    () => new Map(eligibleResources.map((r) => [String(r.id), r])),
    [eligibleResources],
  );

  function handleResourceSelection(nextId: string) {
    setResourceIdText(nextId);
    const selected = resourceById.get(nextId);
    if (selected) {
      const sub = selected.resourceSubtype.toLowerCase();
      if (isWorkbookEngineType(sub)) {
        setEngine(sub);
      }
    }
  }

  function handleInsertTemplate() {
    setConfigText(
      JSON.stringify(buildWorkbookEngineStarterConfig(engine), null, 2),
    );
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsedResourceId = Number(resourceIdText.trim());
    if (!Number.isSafeInteger(parsedResourceId) || parsedResourceId < 1) {
      setFormError(t("validation.resourceRequired"));
      return;
    }

    const normalizedRef = credentialRef.trim().toUpperCase();
    if (!CREDENTIAL_REF_RE.test(normalizedRef)) {
      setFormError(t("validation.credentialRefInvalid"));
      return;
    }

    const parsedConfig = parseWorkbookEngineConfigJson(configText);
    if (!parsedConfig.ok) {
      if (parsedConfig.reason === "forbidden_secret") {
        setFormError(t("validation.configContainsSecrets"));
      } else {
        setFormError(t("validation.configJsonInvalid"));
      }
      return;
    }

    setSubmitting(true);
    try {
      const saved = await upsertWorkbookEngineConfig(parsedResourceId, {
        engine,
        credentialRef: normalizedRef,
        environmentPolicy,
        enabled,
        config: parsedConfig.value,
      });
      onSaved(saved, editing === null);
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(controlledErrorCopy(tErrors, err));
      } else {
        setFormError(tErrors("unavailable"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!submitting) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent
        data-testid="workbook-engine-form-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2 rounded-md border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
          <div className="space-y-1">
            <p>{t("dialog.vaultGuidance")}</p>
            <Link
              href="/settings/query-credentials"
              className="inline-block font-medium text-primary hover:underline"
            >
              {t("dialog.openVaultLink")}
            </Link>
          </div>
        </div>

        <form
          className="space-y-4"
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="workbook-engine-resource"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.targetResource")}
              </label>
              {editing ? (
                <Input
                  id="workbook-engine-resource"
                  value={`${editing.resourceName} (#${editing.resourceId})`}
                  disabled
                />
              ) : eligibleResources.length > 0 ? (
                <select
                  id="workbook-engine-resource"
                  data-testid="workbook-engine-resource-select"
                  value={resourceIdText}
                  onChange={(e) => handleResourceSelection(e.target.value)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="">{t("fields.selectResourcePlaceholder")}</option>
                  {eligibleResources.map((res) => (
                    <option key={res.id} value={String(res.id)}>
                      {res.displayName || res.name} ({res.resourceSubtype}, #{res.id})
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id="workbook-engine-resource"
                  data-testid="workbook-engine-resource-input"
                  type="number"
                  min={1}
                  placeholder={t("fields.resourceIdPlaceholder")}
                  value={resourceIdText}
                  onChange={(e) => setResourceIdText(e.target.value)}
                  disabled={submitting}
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="workbook-engine-type"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.engine")}
              </label>
              <select
                id="workbook-engine-type"
                data-testid="workbook-engine-type-select"
                value={engine}
                onChange={(e) =>
                  setEngine(e.target.value as WorkbookEngineType)
                }
                disabled={submitting || editing !== null}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60"
              >
                {WORKBOOK_ENGINE_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {t(`engines.${item}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="workbook-engine-credential-ref"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.credentialRef")}
              </label>
              <Input
                id="workbook-engine-credential-ref"
                data-testid="workbook-engine-credential-ref-input"
                list="workbook-vault-credential-refs"
                placeholder={t("fields.credentialRefPlaceholder")}
                value={credentialRef}
                onChange={(e) => setCredentialRef(e.target.value.toUpperCase())}
                disabled={submitting}
                className="font-mono"
              />
              {vaultCredentialRefs.length > 0 ? (
                <datalist id="workbook-vault-credential-refs">
                  {vaultCredentialRefs.map((ref) => (
                    <option key={ref} value={ref} />
                  ))}
                </datalist>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {t("fields.credentialRefHint")}
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="workbook-engine-env-policy"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.environmentPolicy")}
              </label>
              <select
                id="workbook-engine-env-policy"
                data-testid="workbook-engine-policy-select"
                value={environmentPolicy}
                onChange={(e) =>
                  setEnvironmentPolicy(
                    e.target.value as WorkbookEngineEnvironmentPolicy,
                  )
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="disabled">{t("policies.disabled")}</option>
                <option value="non_prod_only">
                  {t("policies.non_prod_only")}
                </option>
                <option value="all_environments">
                  {t("policies.all_environments")}
                </option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-muted/20 px-3 py-2.5 text-sm">
            <input
              type="checkbox"
              data-testid="workbook-engine-enabled-checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={enabled}
              disabled={submitting}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span className="space-y-0.5">
              <span className="block font-medium text-foreground">
                {t("fields.enabledLabel")}
              </span>
              <span className="block text-xs text-muted-foreground">
                {t("fields.enabledOverrideHint")}
              </span>
            </span>
          </label>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="workbook-engine-config-json"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.configJson")}
              </label>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-testid="workbook-engine-insert-template"
                disabled={submitting}
                onClick={handleInsertTemplate}
              >
                <Sparkles className="mr-1 size-3" aria-hidden />
                {t("actions.insertTemplate")}
              </Button>
            </div>
            <Textarea
              id="workbook-engine-config-json"
              data-testid="workbook-engine-config-textarea"
              rows={10}
              value={configText}
              onChange={(e) => setConfigText(e.target.value)}
              disabled={submitting}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              {t("fields.configJsonHint")}
            </p>
          </div>

          {formError ? (
            <p role="alert" className="text-sm text-destructive">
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
              {t("actions.cancel")}
            </Button>
            <Button
              type="submit"
              data-testid="workbook-engine-save-submit"
              disabled={submitting}
            >
              <StablePendingLabel
                pending={submitting}
                idle={t("actions.save")}
                pendingLabel={t("actions.saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
