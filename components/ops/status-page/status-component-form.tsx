"use client";

import { type FormEvent, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Resource } from "@/types/resource";
import type { StatusPageComponent } from "@/types/status-page";

export type StatusComponentFormValues = {
  resourceId: string;
  displayName: string;
  componentGroup: string;
  description: string;
  displayOrder: string;
  isPublished: boolean;
};

export type StatusComponentFormProps = {
  editing: StatusPageComponent | null;
  values: StatusComponentFormValues;
  onChange: (patch: Partial<StatusComponentFormValues>) => void;
  serviceResources: readonly Resource[];
  registeredResourceIds: ReadonlySet<number>;
  servicesLoading: boolean;
  servicesError: string | null;
  onRetryServices: () => void;
  formError: string | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function StatusComponentForm({
  editing,
  values,
  onChange,
  serviceResources,
  registeredResourceIds,
  servicesLoading,
  servicesError,
  onRetryServices,
  formError,
  submitting,
  onCancel,
  onSubmit,
}: StatusComponentFormProps) {
  const t = useTranslations("statusPage");
  const [serviceSearch, setServiceSearch] = useState("");

  const filteredServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    if (!q) return serviceResources;
    return serviceResources.filter((svc) => {
      if (String(svc.id) === values.resourceId) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.displayName.toLowerCase().includes(q) ||
        String(svc.id) === q
      );
    });
  }, [serviceResources, serviceSearch, values.resourceId]);

  const hasSelectedInList = useMemo(
    () =>
      !values.resourceId ||
      filteredServices.some((svc) => String(svc.id) === values.resourceId),
    [filteredServices, values.resourceId],
  );

  return (
    <form
      data-testid="status-component-form"
      className="space-y-3 rounded-lg border border-border bg-muted/20 p-4"
      onSubmit={onSubmit}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          {editing ? t("manage.editTitle") : t("manage.createTitle")}
        </h3>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t("manage.cancel")}
        </Button>
      </div>

      {!editing ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="status-comp-resource"
              className="text-xs font-medium text-foreground"
            >
              {t("manage.fields.serviceCi")}
            </label>
            {serviceResources.length > 20 ? (
              <span className="text-[11px] text-muted-foreground">
                {t("manage.fields.serviceCount", {
                  count: serviceResources.length,
                })}
              </span>
            ) : null}
          </div>

          {servicesError ? (
            <div
              role="alert"
              data-testid="status-component-services-error"
              className="flex items-center justify-between gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <span>{servicesError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={onRetryServices}
              >
                <RefreshCw className="mr-1 size-3" aria-hidden />
                {t("actions.refresh")}
              </Button>
            </div>
          ) : null}

          {serviceResources.length > 10 ? (
            <Input
              data-testid="status-component-service-search"
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
              placeholder={t("manage.fields.searchServicesPlaceholder")}
              disabled={submitting || servicesLoading}
              className="h-8 text-xs"
            />
          ) : null}

          <select
            id="status-comp-resource"
            data-testid="status-component-resource-select"
            value={values.resourceId}
            onChange={(e) => {
              // Never copy internal inventory names into displayName, and reset
              // any prior label when switching target service CIs (P1-3).
              onChange({ resourceId: e.target.value, displayName: "" });
            }}
            disabled={submitting || servicesLoading}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
          >
            <option value="">
              {servicesLoading
                ? t("manage.fields.loadingServices")
                : t("manage.fields.selectService")}
            </option>
            {!hasSelectedInList && values.resourceId ? (
              <option value={values.resourceId}>
                #{values.resourceId}
              </option>
            ) : null}
            {filteredServices.map((svc) => {
              const alreadyAdded = registeredResourceIds.has(svc.id);
              return (
                <option key={svc.id} value={String(svc.id)}>
                  {svc.displayName || svc.name} ({svc.name})
                  {alreadyAdded
                    ? ` — ${t("manage.fields.alreadyRegistered")}`
                    : ""}
                </option>
              );
            })}
          </select>
        </div>
      ) : (
        <div className="text-xs text-muted-foreground">
          {t("manage.fields.boundService", {
            name: editing.resourceName,
            env: editing.environmentSlug,
          })}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="status-comp-display-name"
            className="text-xs font-medium text-foreground"
          >
            {t("manage.fields.displayName")}
          </label>
          <Input
            id="status-comp-display-name"
            data-testid="status-component-display-name-input"
            value={values.displayName}
            onChange={(e) => onChange({ displayName: e.target.value })}
            maxLength={120}
            placeholder={t("manage.fields.displayNamePlaceholder")}
            disabled={submitting}
          />
          {!editing ? (
            <p className="text-[11px] text-muted-foreground">
              {t("manage.fields.displayNameCuratedHint")}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <label
            htmlFor="status-comp-group"
            className="text-xs font-medium text-foreground"
          >
            {t("manage.fields.componentGroup")}
          </label>
          <Input
            id="status-comp-group"
            data-testid="status-component-group-input"
            value={values.componentGroup}
            onChange={(e) => onChange({ componentGroup: e.target.value })}
            maxLength={80}
            placeholder="Core Services"
            disabled={submitting}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="status-comp-desc"
          className="text-xs font-medium text-foreground"
        >
          {t("manage.fields.description")}
        </label>
        <Textarea
          id="status-comp-desc"
          data-testid="status-component-description-input"
          rows={2}
          maxLength={500}
          value={values.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder={t("manage.fields.descriptionPlaceholder")}
          disabled={submitting}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="status-comp-order"
            className="text-xs font-medium text-foreground"
          >
            {t("manage.fields.displayOrder")}
          </label>
          <Input
            id="status-comp-order"
            data-testid="status-component-order-input"
            type="number"
            min={-100000}
            max={100000}
            value={values.displayOrder}
            onChange={(e) => onChange({ displayOrder: e.target.value })}
            disabled={submitting}
          />
        </div>
        <label className="mt-5 flex items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            data-testid="status-component-published-checkbox"
            checked={values.isPublished}
            onChange={(e) => onChange({ isPublished: e.target.checked })}
            disabled={submitting}
          />
          <span>{t("manage.fields.isPublished")}</span>
        </label>
      </div>

      {formError ? (
        <p
          role="alert"
          data-testid="status-component-form-error"
          className="text-xs text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex justify-end gap-2 pt-1">
        <Button
          type="submit"
          size="sm"
          disabled={submitting}
          data-testid="status-component-submit"
        >
          <StablePendingLabel
            pending={submitting}
            idle={
              editing ? t("manage.saveChanges") : t("manage.createSubmit")
            }
            pendingLabel={t("manage.saving")}
          />
        </Button>
      </div>
    </form>
  );
}
