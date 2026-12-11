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
import { Textarea } from "@/components/ui/textarea";
import type { Resource } from "@/types/resource";
import type { Environment } from "@/types/settings";
import type {
  ServiceSLO,
  ServiceSLOSeverityFilter,
  ServiceSLOSLIKind,
  ServiceSLOWindowDays,
} from "@/types/sre";

export const SLO_SLI_KINDS: readonly ServiceSLOSLIKind[] = [
  "probe_availability",
  "incident_availability",
  "incident_mttr",
  "change_failure_rate",
];

export const SLO_WINDOW_DAYS: readonly ServiceSLOWindowDays[] = [7, 30, 90];

export const SLO_SEVERITY_FILTERS: readonly ServiceSLOSeverityFilter[] = [
  "p1_only",
  "p1_p2",
  "all",
];

export type ServiceSLOFormState = {
  resourceId: string;
  name: string;
  description: string;
  sliKind: ServiceSLOSLIKind;
  targetValue: string;
  windowDays: ServiceSLOWindowDays;
  severityFilter: ServiceSLOSeverityFilter;
  burnRateFastThreshold: string;
  burnRateSlowThreshold: string;
  isActive: boolean;
};

export function defaultTargetForSliKind(kind: ServiceSLOSLIKind): string {
  switch (kind) {
    case "incident_mttr":
      return "1800";
    case "change_failure_rate":
      return "5";
    case "probe_availability":
    case "incident_availability":
    default:
      return "99.9";
  }
}

export const INITIAL_SLO_FORM: ServiceSLOFormState = {
  resourceId: "",
  name: "",
  description: "",
  sliKind: "probe_availability",
  targetValue: "99.9",
  windowDays: 30,
  severityFilter: "p1_p2",
  burnRateFastThreshold: "14.4",
  burnRateSlowThreshold: "6",
  isActive: true,
};

export type ServiceSloFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: ServiceSLO | null;
  form: ServiceSLOFormState;
  onChange: (patch: Partial<ServiceSLOFormState>) => void;
  services: readonly Resource[];
  environments?: readonly Environment[];
  formError: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function ServiceSloFormDialog({
  open,
  onOpenChange,
  editing,
  form,
  onChange,
  services,
  environments = [],
  formError,
  submitting,
  onSubmit,
}: ServiceSloFormDialogProps) {
  const t = useTranslations("sreDashboard.slos");
  const isIncidentKind =
    form.sliKind === "incident_availability" || form.sliKind === "incident_mttr";
  const isMttr = form.sliKind === "incident_mttr";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="service-slo-form-dialog"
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
              htmlFor="slo-service-select"
              className="text-xs font-medium text-foreground"
            >
              {t("dialog.serviceLabel")}
            </label>
            <select
              id="slo-service-select"
              data-testid="slo-service-select"
              value={form.resourceId}
              disabled={editing !== null || submitting}
              onChange={(e) => onChange({ resourceId: e.target.value })}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
            >
              <option value="">{t("dialog.selectServicePlaceholder")}</option>
              {services.map((svc) => {
                const envLabel =
                  environments.find((e) => e.id === svc.environmentId)?.name ??
                  `#${svc.environmentId}`;
                return (
                  <option key={svc.id} value={String(svc.id)}>
                    {svc.displayName || svc.name} ({envLabel})
                  </option>
                );
              })}
            </select>
            {editing ? (
              <p className="text-[11px] text-muted-foreground">
                {t("dialog.immutableHint")}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="slo-name-input"
              className="text-xs font-medium text-foreground"
            >
              {t("dialog.nameLabel")}
            </label>
            <Input
              id="slo-name-input"
              data-testid="slo-name-input"
              value={form.name}
              onChange={(e) => onChange({ name: e.target.value })}
              placeholder={t("dialog.namePlaceholder")}
              maxLength={120}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="slo-description-input"
              className="text-xs font-medium text-foreground"
            >
              {t("dialog.descriptionLabel")}
            </label>
            <Textarea
              id="slo-description-input"
              data-testid="slo-description-input"
              rows={2}
              value={form.description}
              onChange={(e) => onChange({ description: e.target.value })}
              placeholder={t("dialog.descriptionPlaceholder")}
              maxLength={500}
              disabled={submitting}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="slo-sli-kind-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.sliKindLabel")}
              </label>
              <select
                id="slo-sli-kind-select"
                data-testid="slo-sli-kind-select"
                value={form.sliKind}
                disabled={editing !== null || submitting}
                onChange={(e) => {
                  const nextKind = e.target.value as ServiceSLOSLIKind;
                  onChange({
                    sliKind: nextKind,
                    targetValue: defaultTargetForSliKind(nextKind),
                  });
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
              >
                {SLO_SLI_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`sliKinds.${kind}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="slo-window-select"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.windowLabel")}
              </label>
              <select
                id="slo-window-select"
                data-testid="slo-window-select"
                value={String(form.windowDays)}
                disabled={editing !== null || submitting}
                onChange={(e) =>
                  onChange({
                    windowDays: Number(e.target.value) as ServiceSLOWindowDays,
                  })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
              >
                {SLO_WINDOW_DAYS.map((days) => (
                  <option key={days} value={String(days)}>
                    {t("dialog.windowOption", { days })}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="slo-target-input"
                className="text-xs font-medium text-foreground"
              >
                {isMttr
                  ? t("dialog.targetSecondsLabel")
                  : t("dialog.targetPercentLabel")}
              </label>
              <Input
                id="slo-target-input"
                data-testid="slo-target-input"
                type="number"
                step={isMttr ? "1" : "0.01"}
                value={form.targetValue}
                onChange={(e) => onChange({ targetValue: e.target.value })}
                disabled={submitting}
              />
              <p className="text-[11px] text-muted-foreground">
                {isMttr
                  ? t("dialog.targetSecondsHint")
                  : t("dialog.targetPercentHint")}
              </p>
            </div>

            {isIncidentKind ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="slo-severity-select"
                  className="text-xs font-medium text-foreground"
                >
                  {t("dialog.severityFilterLabel")}
                </label>
                <select
                  id="slo-severity-select"
                  data-testid="slo-severity-select"
                  value={form.severityFilter}
                  disabled={submitting}
                  onChange={(e) =>
                    onChange({
                      severityFilter: e.target.value as ServiceSLOSeverityFilter,
                    })
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                >
                  {SLO_SEVERITY_FILTERS.map((sev) => (
                    <option key={sev} value={sev}>
                      {t(`severityFilters.${sev}`)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          {!isMttr ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="slo-burn-fast-input"
                  className="text-xs font-medium text-foreground"
                >
                  {t("dialog.burnFastLabel")}
                </label>
                <Input
                  id="slo-burn-fast-input"
                  data-testid="slo-burn-fast-input"
                  type="number"
                  step="0.1"
                  value={form.burnRateFastThreshold}
                  onChange={(e) =>
                    onChange({ burnRateFastThreshold: e.target.value })
                  }
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="slo-burn-slow-input"
                  className="text-xs font-medium text-foreground"
                >
                  {t("dialog.burnSlowLabel")}
                </label>
                <Input
                  id="slo-burn-slow-input"
                  data-testid="slo-burn-slow-input"
                  type="number"
                  step="0.1"
                  value={form.burnRateSlowThreshold}
                  onChange={(e) =>
                    onChange({ burnRateSlowThreshold: e.target.value })
                  }
                  disabled={submitting}
                />
              </div>
            </div>
          ) : null}

          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <input
              type="checkbox"
              data-testid="slo-active-checkbox"
              checked={form.isActive}
              disabled={submitting}
              onChange={(e) => onChange({ isActive: e.target.checked })}
            />
            <span>{t("dialog.activeLabel")}</span>
          </label>

          {formError ? (
            <p
              role="alert"
              data-testid="service-slo-form-error"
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
              data-testid="service-slo-form-submit"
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
