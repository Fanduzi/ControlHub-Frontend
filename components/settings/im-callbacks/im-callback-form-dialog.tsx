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
import type { IMCallbackConfig, IMProvider } from "@/types/im-callback";

export const IM_PROVIDERS: readonly IMProvider[] = [
  "slack",
  "feishu",
  "wecom",
  "dingtalk",
];

export type IMCallbackFormState = {
  name: string;
  provider: IMProvider;
  expectedTenantId: string;
  signingSecret: string;
  verificationToken: string;
  clearVerificationToken: boolean;
  isActive: boolean;
};

export const INITIAL_IM_CALLBACK_FORM: IMCallbackFormState = {
  name: "",
  provider: "slack",
  expectedTenantId: "",
  signingSecret: "",
  verificationToken: "",
  clearVerificationToken: false,
  isActive: true,
};

export type ImCallbackFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: IMCallbackConfig | null;
  form: IMCallbackFormState;
  onChange: (patch: Partial<IMCallbackFormState>) => void;
  formError: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function ImCallbackFormDialog({
  open,
  onOpenChange,
  editing,
  form,
  onChange,
  formError,
  submitting,
  onSubmit,
}: ImCallbackFormDialogProps) {
  const t = useTranslations("imCallbacks");
  const tProviders = useTranslations("ops.providers.im");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="im-callback-form-dialog"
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
          <div className="space-y-1.5">
            <label
              htmlFor="im-cb-name-input"
              className="text-xs font-medium text-foreground"
            >
              {t("dialog.nameLabel")}
            </label>
            <Input
              id="im-cb-name-input"
              data-testid="im-cb-name-input"
              value={form.name}
              onChange={(e) => onChange({ name: e.target.value })}
              placeholder={t("dialog.namePlaceholder")}
              maxLength={128}
              disabled={submitting}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="im-cb-provider-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.providerLabel")}
              </label>
              <select
                id="im-cb-provider-select"
                data-testid="im-cb-provider-select"
                value={form.provider}
                disabled={editing !== null || submitting}
                onChange={(e) =>
                  onChange({ provider: e.target.value as IMProvider })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
              >
                {IM_PROVIDERS.map((provider) => (
                  <option key={provider} value={provider}>
                    {tProviders(provider)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="im-cb-tenant-input"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.tenantLabel")}
              </label>
              <Input
                id="im-cb-tenant-input"
                data-testid="im-cb-tenant-input"
                value={form.expectedTenantId}
                onChange={(e) =>
                  onChange({ expectedTenantId: e.target.value })
                }
                placeholder={t("dialog.tenantPlaceholder")}
                maxLength={128}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="im-cb-secret-input"
              className="text-xs font-medium text-foreground"
            >
              {t("dialog.signingSecretLabel")}
            </label>
            <Input
              id="im-cb-secret-input"
              data-testid="im-cb-secret-input"
              type="password"
              autoComplete="new-password"
              value={form.signingSecret}
              onChange={(e) => onChange({ signingSecret: e.target.value })}
              placeholder={
                editing
                  ? t("dialog.signingSecretEditPlaceholder")
                  : t("dialog.signingSecretPlaceholder")
              }
              disabled={submitting}
            />
            <p className="text-[11px] text-muted-foreground">
              {t("dialog.signingSecretHint")}
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="im-cb-ver-token-input"
              className="text-xs font-medium text-foreground"
            >
              {t("dialog.verificationTokenLabel")}
            </label>
            <Input
              id="im-cb-ver-token-input"
              data-testid="im-cb-ver-token-input"
              type="password"
              autoComplete="new-password"
              value={form.verificationToken}
              onChange={(e) =>
                onChange({
                  verificationToken: e.target.value,
                  clearVerificationToken: false,
                })
              }
              placeholder={
                editing?.hasVerificationToken
                  ? t("dialog.verificationTokenEditPlaceholder")
                  : t("dialog.verificationTokenPlaceholder")
              }
              disabled={submitting || form.clearVerificationToken}
            />
            <p className="text-[11px] text-muted-foreground">
              {t("dialog.verificationTokenHint")}
            </p>
            {editing?.hasVerificationToken ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="im-cb-clear-ver-token"
                  checked={form.clearVerificationToken}
                  disabled={submitting}
                  onChange={(e) =>
                    onChange({
                      clearVerificationToken: e.target.checked,
                      ...(e.target.checked ? { verificationToken: "" } : {}),
                    })
                  }
                />
                <span>{t("dialog.clearVerificationToken")}</span>
              </label>
            ) : null}
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <input
              type="checkbox"
              data-testid="im-cb-active-checkbox"
              checked={form.isActive}
              disabled={submitting}
              onChange={(e) => onChange({ isActive: e.target.checked })}
            />
            <span>{t("dialog.activeLabel")}</span>
          </label>

          {formError ? (
            <p
              role="alert"
              data-testid="im-cb-form-error"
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
              data-testid="im-cb-form-submit"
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
