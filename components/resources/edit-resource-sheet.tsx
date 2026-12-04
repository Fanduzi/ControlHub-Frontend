"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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
import { Skeleton } from "@/components/ui/skeleton";
import { LabelsEditor } from "@/components/blocks/labels-editor";
import { ResourceIdentityFields } from "@/components/resources/resource-identity-fields";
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

type EditResourceSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resource: ResourceDetailViewModel | null;
};

function makeEditFormSchema(requiredMessage: string) {
  const msg = requiredMessage;
  return z.object({
    name: z.string().min(1, msg),
    displayName: z.string().min(1, msg),
    resourceSubtype: z.string(),
    environmentId: z.string().min(1, msg),
    ownerId: z.string().min(1, msg),
    lifecycleStatus: z.string().min(1, msg),
    healthStatus: z.string().min(1, msg),
    aliases: z.array(z.string().trim().min(1, msg).max(255)),
    externalIdentifiers: z.array(z.object({
      system: z.string().trim().min(1, msg).max(128),
      value: z.string().trim().min(1, msg).max(255),
    })),
    labels: z.record(z.string(), z.string()),
    profile: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.undefined()])),
  });
}

type EditFormValues = z.infer<ReturnType<typeof makeEditFormSchema>>;

const clearHealthOverrideValue = "__clear_health_override__";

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
    defaultValues: {
      name: "",
      displayName: "",
      resourceSubtype: "",
      environmentId: "",
      ownerId: "",
      lifecycleStatus: "",
      healthStatus: "",
      aliases: [],
      externalIdentifiers: [],
      labels: {},
      profile: {},
    },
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

  // Load data when sheet opens or resource changes
  useEffect(() => {
    if (!open || !resource) return;

    let cancelled = false;
    setProfileError(null);
    setBaseError(null);

    const profileSchema = getProfileSchema(resource.resourceType);
    const profileDefaults: Record<string, string | number | boolean | undefined> = {};

    // Load profile data in parallel with dropdown options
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

    return () => { cancelled = true; };
  }, [open, resource, reset]);

  // Handle close with unsaved changes check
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

      // Determine which base fields changed
      const baseFieldKeys = [
        "name",
        "displayName",
        "resourceSubtype",
        "environmentId",
        "ownerId",
        "lifecycleStatus",
        "healthStatus",
      ] as const;

      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- used for type narrowing in loop body
      type BaseFieldKey = (typeof baseFieldKeys)[number];

      const changedBaseFields: Partial<UpdateResourceInput> = {};
      for (const key of baseFieldKeys) {
        if (!dirtyFields[key]) {
          continue;
        }

        if (key === "environmentId" || key === "ownerId") {
          changedBaseFields[key] = Number(data[key]);
          continue;
        }

        if (key === "healthStatus") {
          changedBaseFields.healthStatus = data.healthStatus === clearHealthOverrideValue
            ? null
            : data.healthStatus;
          continue;
        }

        changedBaseFields[key] = data[key] as string;
      }

      if (dirtyFields.aliases) {
        changedBaseFields.aliases = data.aliases.map((alias) => alias.trim().toLowerCase());
      }
      if (dirtyFields.externalIdentifiers) {
        changedBaseFields.externalIdentifiers = data.externalIdentifiers.map(({ system, value }) => ({
          system: system.trim().toLowerCase(),
          value: value.trim(),
        }));
      }

      // Determine changed profile fields
      const changedProfileFields: Record<string, string | number | boolean> = {};
      const editSchema = resource ? getProfileSchema(resource.resourceType) : undefined;
      const editNumberFields = new Set(
        editSchema?.fields.filter((f) => f.inputType === "number").map((f) => f.key) ?? [],
      );
      let hasInvalidNumericClear = false;
      if (dirtyFields.profile && data.profile) {
        for (const key of Object.keys(dirtyFields.profile)) {
          if (dirtyFields.profile[key]) {
            const rawVal = data.profile[key];
            if (rawVal === undefined) {
              continue;
            }
            if (rawVal === "" && editNumberFields.has(key)) {
              hasInvalidNumericClear = true;
              continue;
            }
            changedProfileFields[key] = editNumberFields.has(key) ? Number(rawVal) : rawVal;
          }
        }
      }

      if (hasInvalidNumericClear) {
        setProfileError(t("mutations.numericProfileClearHint"));
        setSubmitting(false);
        return;
      }

      const labelsDirty = !!dirtyFields.labels;
      const hasBaseChanges = Object.keys(changedBaseFields).length > 0 || labelsDirty;
      const hasProfileChanges = Object.keys(changedProfileFields).length > 0;

      if (!hasBaseChanges && !hasProfileChanges) {
        setSubmitting(false);
        onOpenChange(false);
        return;
      }

      // Build promises for parallel execution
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
              // Map field-level errors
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
  const watchEnvironmentId = watch("environmentId");
  const watchOwnerId = watch("ownerId");
  const watchLifecycleStatus = watch("lifecycleStatus");
  const watchHealthStatus = watch("healthStatus");
  const watchProfile = watch("profile");

  // Friendly resource type name
  const resourceTypeDisplay = resource
    ? (t.has(`dictionaryValues.${resource.resourceType}`)
        ? t(`dictionaryValues.${resource.resourceType}`)
        : resource.resourceType)
    : "";

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent className="overflow-y-auto border-l border-border bg-background">
        <SheetHeader className="border-b border-border px-6 py-5">
          <SheetTitle>{t("mutations.edit.title")}</SheetTitle>
          <SheetDescription>
            {t("mutations.edit.description")}
          </SheetDescription>
        </SheetHeader>

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-6 px-6 py-5"
        >
          {/* Card A — Basic Info */}
          <section className="rounded-xl border border-border p-4">
            <h3 className="mb-3 text-sm font-medium text-foreground">
              {t("mutations.create.sections.identity")}
            </h3>
            <div className="space-y-3">
              <div>
                <label htmlFor="edit-name" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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
                <label htmlFor="edit-displayName" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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
                <label htmlFor="edit-resourceType" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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
                <label htmlFor="edit-resourceSubtype" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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

          {/* Card B — Runtime Profile */}
          {resource && (
            <section
              key={resource.resourceType}
              className="rounded-xl border border-border p-4"
            >
              <h3 className="mb-1 text-sm font-medium text-foreground">
                {t("mutations.profileSection")}
              </h3>
              <p className="mb-3 text-xs text-muted-foreground">
                {t("mutations.profileSectionHint")}
              </p>

              {!profileSchema || profileSchema.fields.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("mutations.noProfileFields")}
                </p>
              ) : (
                <div className="space-y-3">
                  {profileSchema.fields.map((field) => {
                    const currentVal = watchProfile?.[field.key as keyof typeof watchProfile];
                    const stringValue = currentVal != null ? String(currentVal) : "";

                    return (
                      <div key={field.key}>
                        <label htmlFor={`edit-profile-${field.key}`} className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
                          {t(field.labelKey)}
                          {field.required && " *"}
                        </label>
                        {field.inputType === "select" && field.options ? (
                          <Select
                            value={stringValue}
                            onValueChange={(v) => {
                              if (v) {
                                setValue(`profile.${field.key}` as const, v, {
                                  shouldDirty: true,
                                });
                              }
                            }}
                          >
                            <SelectTrigger
                              id={`edit-profile-${field.key}`}
                              aria-required={field.required ? "true" : undefined}
                              aria-invalid={Boolean(errors.profile?.[field.key])}
                              className="h-9 w-full border-border bg-background"
                            >
                              <SelectValue placeholder={field.placeholder ?? ""} />
                            </SelectTrigger>
                            <SelectContent>
                              {field.options.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {t(opt.labelKey)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            id={`edit-profile-${field.key}`}
                            aria-required={field.required ? "true" : undefined}
                            aria-invalid={Boolean(errors.profile?.[field.key])}
                            type={field.inputType === "number" ? "number" : "text"}
                            placeholder={field.placeholder ?? ""}
                            {...register(`profile.${field.key}` as const)}
                            className="h-9 border-border bg-background"
                          />
                        )}
                        {errors.profile?.[field.key] && (
                          <p className="mt-1 text-xs text-destructive">
                            {errors.profile[field.key]?.message}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {profileSchema && profileSchema.fields.length > 0 && (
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
              )}

              {profileError && (
                <div
                  role="alert"
                  className="ch-arrival mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
                >
                  {profileError}
                </div>
              )}
            </section>
          )}

          {/* Card C — Environment & Attributes */}
          <section className="rounded-xl border border-border p-4">
            <h3 className="mb-3 text-sm font-medium text-foreground">
              {t("mutations.create.sections.ownership")}
            </h3>
            <div className="space-y-3">
              {/* Row 1: Environment + Owner */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="edit-environmentId" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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
                          <SelectItem key={env.id} value={env.id}>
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
                  <label htmlFor="edit-ownerId" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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
                          <SelectItem key={own.id} value={own.id}>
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

              {/* Row 2: Lifecycle + Health */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="edit-lifecycleStatus" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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
                  <label htmlFor="edit-healthStatus" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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
                      <SelectItem value={clearHealthOverrideValue}>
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
                <label htmlFor="edit-origin" className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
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
                onExternalIdentifiersChange={(identifiers) => setValue("externalIdentifiers", identifiers, { shouldDirty: true })}
              />

              {/* Labels */}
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

          {/* Error banners */}
          {baseError && (
            <div
              role="alert"
              className="ch-arrival rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            >
              {baseError}
            </div>
          )}

          {/* Actions */}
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
              {submitting
                ? t("mutations.edit.submitting")
                : t("common.actions.save")}
            </Button>
          </div>
        </form>
      </SheetContent>
      <AlertDialog open={pendingClose} onOpenChange={(open) => { if (!open) handleDiscardCancel(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("common.unsavedChanges.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("common.unsavedChanges.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.actions.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDiscardConfirm}>
              {t("common.unsavedChanges.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={clearProfilePending}
        onOpenChange={(open) => {
          if (!open && !clearingProfile) setClearProfilePending(false);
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
            <AlertDialogCancel disabled={clearingProfile}>
              {t("common.actions.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              disabled={clearingProfile}
              onClick={() => { void handleClearProfile(); }}
            >
              {clearingProfile
                ? t("mutations.profileClear.clearing")
                : t("mutations.profileClear.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sheet>
  );
}
