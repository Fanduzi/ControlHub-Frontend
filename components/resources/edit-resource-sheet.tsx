"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "@/lib/router";
import { useTranslations } from "use-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { getProfileSchema, hasProfileFields } from "@/lib/profile-field-registry";
import {
  deleteProfile,
  getResourceProfileById,
  updateProfile,
  updateResource,
} from "@/services/resources";
import {
  listEnvironments,
  listHealthStatuses,
  listLifecycleStatuses,
  listOwners,
  listResourceSubtypes,
} from "@/services/settings";
import { ApiError } from "@/services/api-client";
import type { UpdateResourceInput } from "@/types/resource";
import type { DictionaryItem, Environment, Owner } from "@/types/settings";
import type { ResourceDetailViewModel } from "@/types/view-models";
import {
  buildEditResourcePatch,
  DEFAULT_EDIT_FORM_VALUES,
  makeEditFormSchema,
  type EditFormValues,
} from "./resource-form/edit-resource-form-helpers";
import {
  ClearProfileDialog,
  EditIdentitySection,
  EditOwnershipSection,
} from "./resource-form/edit-resource-sections";
import { ResourceProfileSection } from "./resource-form/profile-fields-section";
import { UnsavedChangesDialog } from "./resource-form/unsaved-changes-dialog";

type EditResourceSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resource: ResourceDetailViewModel | null;
};

export function EditResourceSheet({
  open,
  onOpenChange,
  resource,
}: EditResourceSheetProps) {
  const t = useTranslations();
  const ct = useTranslations("common");
  const errorsT = useTranslations("errors");
  const router = useRouter();

  const {
    register,
    reset,
    setValue,
    watch,
    handleSubmit,
    formState: { errors, dirtyFields, isDirty },
    setError: setFormError,
    clearErrors,
  } = useForm<EditFormValues>({
    resolver: zodResolver(makeEditFormSchema(ct("fieldRequired"))),
    defaultValues: DEFAULT_EDIT_FORM_VALUES,
  });

  const [submitting, setSubmitting] = useState(false);
  const [clearProfilePending, setClearProfilePending] = useState(false);
  const [clearingProfile, setClearingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [baseError, setBaseError] = useState<string | null>(null);

  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [lifecycleStatuses, setLifecycleStatuses] = useState<DictionaryItem[]>([]);
  const [healthStatuses, setHealthStatuses] = useState<DictionaryItem[]>([]);
  const [subtypes, setSubtypes] = useState<DictionaryItem[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);

  useEffect(() => {
    if (!open || !resource) return;

    let cancelled = false;
    setProfileError(null);
    setBaseError(null);

    const profileSchema = getProfileSchema(resource.resourceType);
    const profileDefaults: Record<string, string | number | boolean | undefined> = {};

    setOptionsLoading(true);

    Promise.all([
      listEnvironments().catch(() => []),
      listOwners().catch(() => []),
      listLifecycleStatuses(),
      listHealthStatuses(),
      listResourceSubtypes(resource.resourceType),
      hasProfileFields(resource.resourceType)
        ? getResourceProfileById(resource.id).catch(() => null)
        : Promise.resolve(null),
    ]).then(([env, own, lc, hs, sub, profileResp]) => {
      if (cancelled) return;

      setEnvironments(env);
      setOwners(own);
      setLifecycleStatuses(lc);
      setHealthStatuses(hs);
      setSubtypes(sub);
      setOptionsLoading(false);

      if (profileResp?.profile) {
        for (const field of profileSchema?.fields ?? []) {
          const raw = profileResp.profile[field.key];
          profileDefaults[field.key] = raw != null ? String(raw) : "";
        }
      }

      reset({
        name: resource.name,
        displayName: resource.displayName,
        resourceSubtype: resource.resourceSubtype ?? "",
        environmentId: String(resource.environmentId),
        ownerId: String(resource.ownerId),
        lifecycleStatus: resource.lifecycleStatus,
        healthStatus: resource.healthStatus,
        aliases: resource.aliases ?? [],
        externalIdentifiers: resource.externalIdentifiers ?? [],
        labels: resource.labels ?? {},
        profile: profileDefaults,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [open, resource, reset]);

  const [pendingClose, setPendingClose] = useState(false);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && isDirty) {
        setPendingClose(true);
        return;
      }
      onOpenChange(nextOpen);
    },
    [isDirty, onOpenChange],
  );

  const handleDiscardConfirm = useCallback(() => {
    setPendingClose(false);
    onOpenChange(false);
  }, [onOpenChange]);

  const handleDiscardCancel = useCallback(() => {
    setPendingClose(false);
  }, []);

  const getProfileErrorMessage = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError) {
        return controlledErrorCopy(errorsT, error);
      }
      return error instanceof Error
        ? t("mutations.errors.backend")
        : t("mutations.errors.unknown");
    },
    [errorsT, t],
  );

  const onSubmit = useCallback(
    async (data: EditFormValues) => {
      if (!resource) return;

      setSubmitting(true);
      setBaseError(null);
      setProfileError(null);

      const {
        changedBaseFields,
        changedProfileFields,
        hasInvalidNumericClear,
        labelsDirty,
        hasBaseChanges,
        hasProfileChanges,
      } = buildEditResourcePatch(data, dirtyFields, resource.resourceType);

      if (hasInvalidNumericClear) {
        setProfileError(t("mutations.numericProfileClearHint"));
        setSubmitting(false);
        return;
      }

      if (!hasBaseChanges && !hasProfileChanges) {
        setSubmitting(false);
        onOpenChange(false);
        return;
      }

      const promises: Promise<unknown>[] = [];
      const promiseLabels: ("base" | "profile")[] = [];

      if (hasBaseChanges) {
        const input: UpdateResourceInput = { ...changedBaseFields };
        if (labelsDirty) {
          input.labels = data.labels;
        }
        promises.push(updateResource(resource.id, input));
        promiseLabels.push("base");
      }

      if (hasProfileChanges) {
        promises.push(updateProfile(resource.id, changedProfileFields));
        promiseLabels.push("profile");
      }

      const results = await Promise.allSettled(promises);

      let hasAnyError = false;

      for (let i = 0; i < results.length; i++) {
        const result = results[i];
        const label = promiseLabels[i];

        if (result.status === "rejected") {
          hasAnyError = true;
          const err = result.reason;

          if (err instanceof ApiError) {
            if (err.details) {
              for (const [field, message] of Object.entries(err.details)) {
                if (label === "profile") {
                  setFormError(`profile.${field}` as keyof EditFormValues, {
                    message,
                  });
                } else {
                  setFormError(field as keyof EditFormValues, { message });
                }
              }
            }

            if (label === "base") {
              setBaseError(controlledErrorCopy(errorsT, err));
            } else {
              setProfileError(getProfileErrorMessage(err));
            }
          } else if (err instanceof Error) {
            if (label === "base") {
              setBaseError(t("mutations.errors.backend"));
            } else {
              setProfileError(t("mutations.errors.backend"));
            }
          } else {
            if (label === "base") {
              setBaseError(t("mutations.errors.unknown"));
            } else {
              setProfileError(t("mutations.errors.unknown"));
            }
          }
        }
      }

      setSubmitting(false);

      if (!hasAnyError) {
        router.refresh();
        onOpenChange(false);
      }
    },
    [resource, dirtyFields, router, onOpenChange, t, errorsT, setFormError, getProfileErrorMessage],
  );

  const handleClearProfile = useCallback(async () => {
    if (!resource) return;

    setClearingProfile(true);
    setProfileError(null);

    try {
      await deleteProfile(resource.id);
      setClearProfilePending(false);
      router.refresh();
      onOpenChange(false);
    } catch (error) {
      setClearProfilePending(false);
      setProfileError(getProfileErrorMessage(error));
    } finally {
      setClearingProfile(false);
    }
  }, [resource, router, onOpenChange, getProfileErrorMessage]);

  const profileSchema = resource ? getProfileSchema(resource.resourceType) : undefined;

  const watchResourceSubtype = watch("resourceSubtype");
  const watchProfile = watch("profile");

  const resourceTypeDisplay = resource
    ? t.has(`dictionaryValues.${resource.resourceType}`)
      ? t(`dictionaryValues.${resource.resourceType}`)
      : resource.resourceType
    : "";

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent className="overflow-y-auto border-l border-border bg-background">
        <SheetHeader className="border-b border-border px-6 py-5">
          <SheetTitle>{t("mutations.edit.title")}</SheetTitle>
          <SheetDescription>{t("mutations.edit.description")}</SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 px-6 py-5">
          <EditIdentitySection
            register={register}
            errors={errors}
            setValue={setValue}
            clearErrors={clearErrors}
            resourceTypeDisplay={resourceTypeDisplay}
            watchResourceSubtype={watchResourceSubtype}
            optionsLoading={optionsLoading}
            subtypes={subtypes}
          />

          {resource && (
            <ResourceProfileSection
              idPrefix="edit"
              resourceType={resource.resourceType}
              profileSchema={profileSchema}
              values={watchProfile}
              errors={errors.profile}
              registerField={(fieldKey) => register(`profile.${fieldKey}` as const)}
              onSelectFieldChange={(fieldKey, value) => {
                if (value) {
                  setValue(`profile.${fieldKey}` as const, value, {
                    shouldDirty: true,
                  });
                }
              }}
              footer={
                profileSchema && profileSchema.fields.length > 0 ? (
                  <div className="mt-4 flex justify-end border-t border-border pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={submitting || clearingProfile}
                      onClick={() => {
                        setProfileError(null);
                        setClearProfilePending(true);
                      }}
                    >
                      {t("mutations.profileClear.button")}
                    </Button>
                  </div>
                ) : undefined
              }
              errorBanner={profileError}
            />
          )}

          <EditOwnershipSection
            resource={resource}
            watch={watch}
            errors={errors}
            setValue={setValue}
            clearErrors={clearErrors}
            optionsLoading={optionsLoading}
            environments={environments}
            owners={owners}
            lifecycleStatuses={lifecycleStatuses}
            healthStatuses={healthStatuses}
          />

          {baseError && (
            <div
              role="alert"
              className="ch-arrival rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            >
              {baseError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleOpenChange(false)}
            >
              {t("common.actions.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? t("mutations.edit.submitting") : t("common.actions.save")}
            </Button>
          </div>
        </form>
      </SheetContent>
      <UnsavedChangesDialog
        open={pendingClose}
        onCancel={handleDiscardCancel}
        onConfirm={handleDiscardConfirm}
      />
      <ClearProfileDialog
        open={clearProfilePending}
        clearing={clearingProfile}
        isDirty={isDirty}
        onClose={() => setClearProfilePending(false)}
        onConfirm={() => {
          void handleClearProfile();
        }}
      />
    </Sheet>
  );
}
