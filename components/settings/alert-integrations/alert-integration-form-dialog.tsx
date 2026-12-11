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
import type {
  AlertIntegration,
  AlertPriority,
  AlertProvider,
} from "@/types/incident";
import type { Environment, Owner } from "@/types/settings";
import type { TeamSummary } from "@/types/team";

export const ALERT_PROVIDERS: readonly AlertProvider[] = [
  "alertmanager",
  "grafana",
  "cloudmonitor",
  "generic",
];

export const ALERT_PRIORITIES: readonly AlertPriority[] = [
  "P1",
  "P2",
  "P3",
  "P4",
];

export type AlertIntegrationFormState = {
  name: string;
  provider: AlertProvider;
  hmacEnabled: boolean;
  externalSystem: string;
  allowedEnvironmentId: string;
  allowedOwnerId: string;
  defaultEnvironmentId: string;
  defaultTeamId: string;
  maxPriority: AlertPriority;
  isActive: boolean;
};

export type AlertIntegrationFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: AlertIntegration | null;
  form: AlertIntegrationFormState;
  onChange: (patch: Partial<AlertIntegrationFormState>) => void;
  environments: Environment[];
  owners: Owner[];
  teams: TeamSummary[];
  formError: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function AlertIntegrationFormDialog({
  open,
  onOpenChange,
  editing,
  form,
  onChange,
  environments,
  owners,
  teams,
  formError,
  submitting,
  onSubmit,
}: AlertIntegrationFormDialogProps) {
  const t = useTranslations("alertIntegrations");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="alert-integration-form-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>

        <form className="space-y-3.5" onSubmit={onSubmit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="alert-integration-name"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.nameLabel")}
              </label>
              <Input
                id="alert-integration-name"
                data-testid="alert-integration-name-input"
                value={form.name}
                onChange={(e) => onChange({ name: e.target.value })}
                placeholder={t("dialog.namePlaceholder")}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="alert-integration-provider"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.providerLabel")}
              </label>
              <select
                id="alert-integration-provider"
                data-testid="alert-integration-provider-select"
                value={form.provider}
                onChange={(e) =>
                  onChange({ provider: e.target.value as AlertProvider })
                }
                disabled={submitting || editing !== null}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60"
              >
                {ALERT_PROVIDERS.map((provider) => (
                  <option key={provider} value={provider}>
                    {t(`providers.${provider}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="alert-integration-max-priority"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.maxPriorityLabel")}
              </label>
              <select
                id="alert-integration-max-priority"
                data-testid="alert-integration-max-priority-select"
                value={form.maxPriority}
                onChange={(e) =>
                  onChange({ maxPriority: e.target.value as AlertPriority })
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                {ALERT_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="alert-integration-external-system"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.externalSystemLabel")}
              </label>
              <Input
                id="alert-integration-external-system"
                data-testid="alert-integration-external-system-input"
                value={form.externalSystem}
                onChange={(e) => onChange({ externalSystem: e.target.value })}
                placeholder={t("dialog.externalSystemPlaceholder")}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="alert-integration-allowed-env"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.allowedEnvLabel")}
              </label>
              <select
                id="alert-integration-allowed-env"
                data-testid="alert-integration-allowed-env-select"
                value={form.allowedEnvironmentId}
                onChange={(e) =>
                  onChange({ allowedEnvironmentId: e.target.value })
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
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
                htmlFor="alert-integration-default-env"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.defaultEnvLabel")}
              </label>
              <select
                id="alert-integration-default-env"
                data-testid="alert-integration-default-env-select"
                value={form.defaultEnvironmentId}
                onChange={(e) =>
                  onChange({ defaultEnvironmentId: e.target.value })
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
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
                htmlFor="alert-integration-allowed-owner"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.allowedOwnerLabel")}
              </label>
              <select
                id="alert-integration-allowed-owner"
                data-testid="alert-integration-allowed-owner-select"
                value={form.allowedOwnerId}
                onChange={(e) => onChange({ allowedOwnerId: e.target.value })}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("dialog.anyOption")}</option>
                {owners.map((owner) => (
                  <option key={owner.id} value={String(owner.id)}>
                    {owner.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="alert-integration-default-team"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.defaultTeamLabel")}
              </label>
              <select
                id="alert-integration-default-team"
                data-testid="alert-integration-default-team-select"
                value={form.defaultTeamId}
                onChange={(e) => onChange({ defaultTeamId: e.target.value })}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("dialog.noneOption")}</option>
                {teams.map((team) => (
                  <option key={team.id} value={String(team.id)}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="alert-integration-hmac-checkbox"
                checked={form.hmacEnabled}
                onChange={(e) => onChange({ hmacEnabled: e.target.checked })}
                disabled={submitting}
              />
              <span>{t("dialog.hmacLabel")}</span>
            </label>

            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="alert-integration-active-checkbox"
                checked={form.isActive}
                onChange={(e) => onChange({ isActive: e.target.checked })}
                disabled={submitting}
              />
              <span>{t("dialog.activeLabel")}</span>
            </label>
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
              {t("dialog.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="alert-integration-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={t("dialog.save")}
                pendingLabel={t("dialog.saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
