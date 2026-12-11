"use client";

import { type FormEvent } from "react";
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
import type { CIIntegration, CIProvider } from "@/types/ci-integration";
import type { Environment } from "@/types/settings";
import type { TeamSummary } from "@/types/team";

export const CI_PROVIDERS: readonly CIProvider[] = [
  "github_actions",
  "gitlab_ci",
  "argocd",
  "generic",
];

export type CIIntegrationFormState = {
  name: string;
  provider: CIProvider;
  allowedEnvironmentId: string;
  defaultEnvironmentId: string;
  defaultTeamId: string;
  allowedSourceUrlPrefix: string;
  autoCreateIncidentOnFailure: boolean;
  isActive: boolean;
};

export const INITIAL_CI_INTEGRATION_FORM: CIIntegrationFormState = {
  name: "",
  provider: "github_actions",
  allowedEnvironmentId: "",
  defaultEnvironmentId: "",
  defaultTeamId: "",
  allowedSourceUrlPrefix: "",
  autoCreateIncidentOnFailure: false,
  isActive: true,
};

export type CiIntegrationFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: CIIntegration | null;
  form: CIIntegrationFormState;
  onChange: (patch: Partial<CIIntegrationFormState>) => void;
  environments: readonly Environment[];
  teams: readonly TeamSummary[];
  formError: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function CiIntegrationFormDialog({
  open,
  onOpenChange,
  editing,
  form,
  onChange,
  environments,
  teams,
  formError,
  submitting,
  onSubmit,
}: CiIntegrationFormDialogProps) {
  const t = useTranslations("ciIntegrations");
  const tProviders = useTranslations("ops.providers.ci");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="ci-integration-form-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? t("dialog.editDescription")
              : t("dialog.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="ci-name-input"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.nameLabel")}
              </label>
              <Input
                id="ci-name-input"
                data-testid="ci-name-input"
                value={form.name}
                onChange={(e) => onChange({ name: e.target.value })}
                placeholder={t("dialog.namePlaceholder")}
                maxLength={128}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ci-provider-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.providerLabel")}
              </label>
              <select
                id="ci-provider-select"
                data-testid="ci-provider-select"
                value={form.provider}
                disabled={editing !== null || submitting}
                onChange={(e) =>
                  onChange({ provider: e.target.value as CIProvider })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
              >
                {CI_PROVIDERS.map((provider) => (
                  <option key={provider} value={provider}>
                    {tProviders(provider)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="ci-allowed-env-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.allowedEnvLabel")}
              </label>
              <select
                id="ci-allowed-env-select"
                data-testid="ci-allowed-env-select"
                value={form.allowedEnvironmentId}
                disabled={submitting}
                onChange={(e) =>
                  onChange({ allowedEnvironmentId: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="">{t("dialog.anyOption")}</option>
                {environments.map((env) => (
                  <option key={env.id} value={String(env.id)}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ci-default-env-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.defaultEnvLabel")}
              </label>
              <select
                id="ci-default-env-select"
                data-testid="ci-default-env-select"
                value={form.defaultEnvironmentId}
                disabled={submitting}
                onChange={(e) =>
                  onChange({ defaultEnvironmentId: e.target.value })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="">{t("dialog.noneOption")}</option>
                {environments.map((env) => (
                  <option key={env.id} value={String(env.id)}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="ci-default-team-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.defaultTeamLabel")}
              </label>
              <select
                id="ci-default-team-select"
                data-testid="ci-default-team-select"
                value={form.defaultTeamId}
                disabled={submitting}
                onChange={(e) => onChange({ defaultTeamId: e.target.value })}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="">{t("dialog.noneOption")}</option>
                {teams.map((tm) => (
                  <option key={tm.id} value={String(tm.id)}>
                    {tm.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ci-source-prefix-input"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.sourcePrefixLabel")}
              </label>
              <Input
                id="ci-source-prefix-input"
                data-testid="ci-source-prefix-input"
                value={form.allowedSourceUrlPrefix}
                onChange={(e) =>
                  onChange({ allowedSourceUrlPrefix: e.target.value })
                }
                placeholder={t("dialog.sourcePrefixPlaceholder")}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-muted/25 p-3">
            <label className="flex items-start gap-2 text-xs text-foreground cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                data-testid="ci-auto-incident-checkbox"
                checked={form.autoCreateIncidentOnFailure}
                disabled={submitting}
                onChange={(e) =>
                  onChange({ autoCreateIncidentOnFailure: e.target.checked })
                }
              />
              <span>
                <span className="block font-medium">
                  {t("dialog.autoIncidentLabel")}
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {t("dialog.autoIncidentHint")}
                </span>
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <input
                type="checkbox"
                data-testid="ci-active-checkbox"
                checked={form.isActive}
                disabled={submitting}
                onChange={(e) => onChange({ isActive: e.target.checked })}
              />
              <span>{t("dialog.activeLabel")}</span>
            </label>
          </div>

          {formError ? (
            <p
              role="alert"
              data-testid="ci-form-error"
              className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {t("dialog.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="ci-form-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={editing ? t("dialog.saveChanges") : t("dialog.createSubmit")}
                pendingLabel={t("dialog.saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
