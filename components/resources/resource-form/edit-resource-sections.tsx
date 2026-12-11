"use client";

import { useTranslations } from "use-intl";
import type {
  FieldErrors,
  UseFormClearErrors,
  UseFormRegister,
  UseFormSetValue,
  UseFormWatch,
} from "react-hook-form";

import { LabelsEditor } from "@/components/blocks/labels-editor";
import { ResourceIdentityFields } from "@/components/resources/resource-identity-fields";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { DictionaryItem, Environment, Owner } from "@/types/settings";
import type { ResourceDetailViewModel } from "@/types/view-models";
import {
  CLEAR_HEALTH_OVERRIDE_VALUE,
  type EditFormValues,
} from "./edit-resource-form-helpers";

type EditIdentitySectionProps = {
  register: UseFormRegister<EditFormValues>;
  errors: FieldErrors<EditFormValues>;
  setValue: UseFormSetValue<EditFormValues>;
  clearErrors: UseFormClearErrors<EditFormValues>;
  resourceTypeDisplay: string;
  watchResourceSubtype: string;
  optionsLoading: boolean;
  subtypes: DictionaryItem[];
};

export function EditIdentitySection({
  register,
  errors,
  setValue,
  clearErrors,
  resourceTypeDisplay,
  watchResourceSubtype,
  optionsLoading,
  subtypes,
}: EditIdentitySectionProps) {
  const t = useTranslations();

  return (
    <section className="rounded-xl border border-border p-4">
      <h3 className="mb-3 text-sm font-medium text-foreground">
        {t("mutations.create.sections.identity")}
      </h3>
      <div className="space-y-3">
        <div>
          <label
            htmlFor="edit-name"
            className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("common.fields.name")}
          </label>
          <Input
            id="edit-name"
            aria-required="true"
            aria-invalid={Boolean(errors.name)}
            {...register("name")}
            className="h-9 border-border bg-background"
          />
          {errors.name && (
            <p className="mt-1 text-xs text-destructive">{errors.name.message}</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            {t("mutations.nameEditable")}
          </p>
        </div>

        <div>
          <label
            htmlFor="edit-displayName"
            className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("common.fields.displayName")}
          </label>
          <Input
            id="edit-displayName"
            aria-required="true"
            aria-invalid={Boolean(errors.displayName)}
            {...register("displayName")}
            className="h-9 border-border bg-background"
          />
          {errors.displayName && (
            <p className="mt-1 text-xs text-destructive">{errors.displayName.message}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="edit-resourceType"
            className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("common.fields.resourceType")}
          </label>
          <Input
            id="edit-resourceType"
            value={resourceTypeDisplay}
            disabled
            className="h-9 border-border bg-muted text-muted-foreground"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            {t("mutations.edit.immutable")}
          </p>
        </div>

        <div>
          <label
            htmlFor="edit-resourceSubtype"
            className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("common.fields.resourceSubtype")}
          </label>
          {optionsLoading ? (
            <Skeleton className="h-9 w-full" />
          ) : (
            <Select
              value={watchResourceSubtype}
              onValueChange={(v) => {
                if (v !== null) {
                  setValue("resourceSubtype", v, { shouldDirty: true });
                  clearErrors("resourceSubtype");
                }
              }}
            >
              <SelectTrigger
                id="edit-resourceSubtype"
                aria-invalid={Boolean(errors.resourceSubtype)}
                className="h-9 w-full border-border bg-background"
              >
                <SelectValue placeholder={t("common.fields.resourceSubtype")} />
              </SelectTrigger>
              <SelectContent>
                {subtypes.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>
    </section>
  );
}

type EditOwnershipSectionProps = {
  resource: ResourceDetailViewModel | null;
  watch: UseFormWatch<EditFormValues>;
  errors: FieldErrors<EditFormValues>;
  setValue: UseFormSetValue<EditFormValues>;
  clearErrors: UseFormClearErrors<EditFormValues>;
  optionsLoading: boolean;
  environments: Environment[];
  owners: Owner[];
  lifecycleStatuses: DictionaryItem[];
  healthStatuses: DictionaryItem[];
};

export function EditOwnershipSection({
  resource,
  watch,
  errors,
  setValue,
  clearErrors,
  optionsLoading,
  environments,
  owners,
  lifecycleStatuses,
  healthStatuses,
}: EditOwnershipSectionProps) {
  const t = useTranslations();
  const ct = useTranslations("common");

  const watchEnvironmentId = watch("environmentId");
  const watchOwnerId = watch("ownerId");
  const watchLifecycleStatus = watch("lifecycleStatus");
  const watchHealthStatus = watch("healthStatus");

  return (
    <section className="rounded-xl border border-border p-4">
      <h3 className="mb-3 text-sm font-medium text-foreground">
        {t("mutations.create.sections.ownership")}
      </h3>
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="edit-environmentId"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("common.fields.environment")}
            </label>
            {optionsLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : (
              <Select
                value={watchEnvironmentId}
                onValueChange={(v) => {
                  if (v !== null) {
                    setValue("environmentId", v, { shouldDirty: true });
                    clearErrors("environmentId");
                  }
                }}
              >
                <SelectTrigger
                  id="edit-environmentId"
                  aria-required="true"
                  aria-invalid={Boolean(errors.environmentId)}
                  className="h-9 w-full border-border bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {environments.map((env) => (
                    <SelectItem key={env.id} value={String(env.id)}>
                      {env.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {errors.environmentId && (
              <p className="mt-1 text-xs text-destructive">{errors.environmentId.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="edit-ownerId"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("common.fields.owner")}
            </label>
            {optionsLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : (
              <Select
                value={watchOwnerId}
                onValueChange={(v) => {
                  if (v !== null) {
                    setValue("ownerId", v, { shouldDirty: true });
                    clearErrors("ownerId");
                  }
                }}
              >
                <SelectTrigger
                  id="edit-ownerId"
                  aria-required="true"
                  aria-invalid={Boolean(errors.ownerId)}
                  className="h-9 w-full border-border bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {owners.map((own) => (
                    <SelectItem key={own.id} value={String(own.id)}>
                      {own.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {errors.ownerId && (
              <p className="mt-1 text-xs text-destructive">{errors.ownerId.message}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="edit-lifecycleStatus"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("common.fields.lifecycleStatus")}
            </label>
            <Select
              value={watchLifecycleStatus}
              onValueChange={(v) => {
                if (v !== null) {
                  setValue("lifecycleStatus", v, { shouldDirty: true });
                  clearErrors("lifecycleStatus");
                }
              }}
            >
              <SelectTrigger
                id="edit-lifecycleStatus"
                aria-required="true"
                aria-invalid={Boolean(errors.lifecycleStatus)}
                className="h-9 w-full border-border bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {lifecycleStatuses.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.lifecycleStatus && (
              <p className="mt-1 text-xs text-destructive">{errors.lifecycleStatus.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="edit-healthStatus"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("common.fields.healthStatus")}
            </label>
            <Select
              value={watchHealthStatus}
              onValueChange={(v) => {
                if (v !== null) {
                  setValue("healthStatus", v, { shouldDirty: true });
                  clearErrors("healthStatus");
                }
              }}
            >
              <SelectTrigger
                id="edit-healthStatus"
                aria-required="true"
                aria-invalid={Boolean(errors.healthStatus)}
                className="h-9 w-full border-border bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={CLEAR_HEALTH_OVERRIDE_VALUE}>
                  {ct("healthEvidence.clearOverride")}
                </SelectItem>
                {healthStatuses.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.healthStatus && (
              <p className="mt-1 text-xs text-destructive">{errors.healthStatus.message}</p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="edit-origin"
            className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("common.fields.origin")}
          </label>
          <Input
            id="edit-origin"
            value={t(`common.origins.${resource?.origin ?? resource?.source ?? "manual"}`)}
            disabled
            className="h-9 border-border bg-background"
          />
        </div>

        <ResourceIdentityFields
          aliases={watch("aliases")}
          externalIdentifiers={watch("externalIdentifiers")}
          onAliasesChange={(aliases) => setValue("aliases", aliases, { shouldDirty: true })}
          onExternalIdentifiersChange={(identifiers) =>
            setValue("externalIdentifiers", identifiers, { shouldDirty: true })
          }
        />

        <div>
          <label className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
            {t("common.fields.labels")}
          </label>
          <LabelsEditor
            value={watch("labels") ?? {}}
            onChange={(labels) => {
              setValue("labels", labels, { shouldDirty: true });
            }}
          />
        </div>
      </div>
    </section>
  );
}

type ClearProfileDialogProps = {
  open: boolean;
  clearing: boolean;
  isDirty: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

export function ClearProfileDialog({
  open,
  clearing,
  isDirty,
  onClose,
  onConfirm,
}: ClearProfileDialogProps) {
  const t = useTranslations();

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !clearing) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("mutations.profileClear.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {isDirty
              ? t("mutations.profileClear.dirtyDescription")
              : t("mutations.profileClear.description")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={clearing}>
            {t("common.actions.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            type="button"
            disabled={clearing}
            onClick={onConfirm}
          >
            {clearing
              ? t("mutations.profileClear.clearing")
              : t("mutations.profileClear.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
