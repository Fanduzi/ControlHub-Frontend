"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "@/lib/router";
import { useTranslations } from "use-intl";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { createResource } from "@/services/resources";
import {
  listEnvironments,
  listHealthStatuses,
  listLifecycleStatuses,
  listOwners,
  listResourceSubtypes,
  listResourceTypes,
} from "@/services/settings";
import { getProfileSchema, hasProfileFields } from "@/lib/profile-field-registry";
import type {
  DictionaryItem,
  Environment,
  Owner,
  ResourceTypeDefinition,
} from "@/types/settings";
import {
  applyCreateResourceError,
  buildCreateFormSchema,
  buildCreateResourceInput,
  getCreateResourceDefaultValues,
  loadCreateResourcePrefs,
  saveCreateResourcePrefs,
  type CreateFormValues,
} from "./resource-form/create-resource-form-helpers";
import {
  CreateIdentitySection,
  CreateOwnershipSection,
} from "./resource-form/create-resource-sections";
import { ResourceProfileSection } from "./resource-form/profile-fields-section";
import { UnsavedChangesDialog } from "./resource-form/unsaved-changes-dialog";

type CreateResourceSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CreateResourceSheet({
  open,
  onOpenChange,
}: CreateResourceSheetProps) {
  const t = useTranslations("mutations");
  const tErrors = useTranslations("errors");
  const ct = useTranslations("common");
  const router = useRouter();

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successState, setSuccessState] = useState<{ id: number } | null>(null);

  const [resourceTypes, setResourceTypes] = useState<ResourceTypeDefinition[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [lifecycleStatuses, setLifecycleStatuses] = useState<DictionaryItem[]>([]);
  const [healthStatuses, setHealthStatuses] = useState<DictionaryItem[]>([]);
  const [resourceSubtypes, setResourceSubtypes] = useState<DictionaryItem[]>([]);
  const [dictsLoaded, setDictsLoaded] = useState(false);
  const [dictError, setDictError] = useState(false);

  const prefs = useMemo(() => loadCreateResourcePrefs(), []);

  const form = useForm<CreateFormValues>({
    resolver: zodResolver(buildCreateFormSchema([], ct("fieldRequired"))) as Resolver<CreateFormValues>,
    defaultValues: getCreateResourceDefaultValues(prefs),
  });

  const {
    formState: { isDirty },
  } = form;

  const [pendingClose, setPendingClose] = useState(false);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && isDirty && !successState) {
        setPendingClose(true);
        return;
      }
      onOpenChange(nextOpen);
    },
    [isDirty, successState, onOpenChange],
  );

  const handleDiscardConfirm = useCallback(() => {
    setPendingClose(false);
    onOpenChange(false);
  }, [onOpenChange]);

  const handleDiscardCancel = useCallback(() => {
    setPendingClose(false);
  }, []);

  const watchResourceType = form.watch("resourceType");
  const watchResourceSubtype = form.watch("resourceSubtype");
  const watchProfile = form.watch("profile");

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setDictsLoaded(false);
    setDictError(false);

    Promise.all([
      listResourceTypes().catch(() => []),
      listEnvironments().catch(() => []),
      listOwners().catch(() => []),
      listLifecycleStatuses(),
      listHealthStatuses(),
    ]).then(([rt, env, own, lc, hs]) => {
      if (cancelled) return;

      setResourceTypes(rt);
      setEnvironments(env);
      setOwners(own);
      setLifecycleStatuses(lc);
      setHealthStatuses(hs);
      setDictError(rt.length === 0 || env.length === 0 || own.length === 0);
      setDictsLoaded(true);
    });

    form.reset(getCreateResourceDefaultValues(loadCreateResourcePrefs()));
    setError(null);
    setSuccessState(null);

    return () => {
      cancelled = true;
    };
  }, [open, form]);

  useEffect(() => {
    if (!watchResourceType) {
      setResourceSubtypes([]);
      return;
    }

    let cancelled = false;
    listResourceSubtypes(watchResourceType).then((subtypes) => {
      if (!cancelled) setResourceSubtypes(subtypes);
    });
    return () => {
      cancelled = true;
    };
  }, [watchResourceType]);

  useEffect(() => {
    form.setValue("resourceSubtype", "");
    form.setValue("profile", {});
  }, [watchResourceType, form]);

  useEffect(() => {
    if (watchResourceType === "database_instance" && watchResourceSubtype) {
      form.setValue("profile.engine", watchResourceSubtype);
    }
  }, [watchResourceType, watchResourceSubtype, form]);

  const dynamicResolver = useMemo((): Resolver<CreateFormValues> => {
    const schema = getProfileSchema(watchResourceType);
    const fields = schema?.fields ?? [];
    return zodResolver(buildCreateFormSchema(fields, ct("fieldRequired"))) as Resolver<CreateFormValues>;
  }, [watchResourceType, ct]);

  const profileSchema = useMemo(() => {
    if (!watchResourceType) return null;
    return getProfileSchema(watchResourceType) ?? null;
  }, [watchResourceType]);

  const showProfileSection = watchResourceType !== "";

  const handleSubmit = useCallback(
    async (values: CreateFormValues) => {
      setSubmitting(true);
      setError(null);

      try {
        const created = await createResource(buildCreateResourceInput(values));
        saveCreateResourcePrefs(values.environmentId, values.ownerId);
        setSuccessState({ id: created.id });
        router.refresh();
      } catch (err) {
        applyCreateResourceError({
          err,
          resourceType: values.resourceType,
          setFieldError: (field, message) => form.setError(field, { message }),
          setFormError: setError,
          t,
          tErrors,
        });
      } finally {
        setSubmitting(false);
      }
    },
    [form, t, tErrors, router],
  );

  const handleResetAndContinue = useCallback(() => {
    form.reset(getCreateResourceDefaultValues(loadCreateResourcePrefs()));
    setError(null);
    setSuccessState(null);
  }, [form]);

  const handleViewDetails = useCallback(() => {
    if (successState?.id) {
      router.push(`/resources/${successState.id}`);
      handleOpenChange(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- handleOpenChange is stable via onOpenChange
  }, [successState, router, onOpenChange]);

  const profileErrors = form.formState.errors.profile as
    | Record<string, { message?: string }>
    | undefined;

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent className="overflow-y-auto border-l border-border bg-background">
        <SheetHeader className="border-b border-border px-6 py-5">
          <SheetTitle>{t("create.title")}</SheetTitle>
          <SheetDescription>{t("create.description")}</SheetDescription>
        </SheetHeader>

        <form
          className="space-y-6 px-6 py-5"
          onSubmit={async (e) => {
            e.preventDefault();
            const values = form.getValues();
            const result = await dynamicResolver(
              values,
              undefined,
              {} as Parameters<Resolver<CreateFormValues>>[2],
            );
            if (result.errors && Object.keys(result.errors).length > 0) {
              for (const [field, err] of Object.entries(result.errors)) {
                const message = (err as { message?: string } | undefined)?.message ?? "Invalid";
                form.setError(field as keyof CreateFormValues, { message });
              }
              return;
            }
            handleSubmit(values);
          }}
        >
          <CreateIdentitySection
            form={form}
            resourceTypes={resourceTypes}
            resourceSubtypes={resourceSubtypes}
            watchResourceType={watchResourceType}
            watchResourceSubtype={watchResourceSubtype}
          />

          {showProfileSection && (
            <ResourceProfileSection
              idPrefix="create"
              resourceType={watchResourceType}
              profileSchema={hasProfileFields(watchResourceType) ? profileSchema : null}
              values={watchProfile}
              errors={profileErrors}
              registerField={(fieldKey) => form.register(`profile.${fieldKey}` as const)}
              onSelectFieldChange={(fieldKey, value) => {
                if (value !== null) {
                  form.setValue(`profile.${fieldKey}` as const, value);
                }
              }}
            />
          )}

          <CreateOwnershipSection
            form={form}
            dictsLoaded={dictsLoaded}
            environments={environments}
            owners={owners}
            lifecycleStatuses={lifecycleStatuses}
            healthStatuses={healthStatuses}
          />

          {error && (
            <div
              role="alert"
              className="ch-arrival rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          {successState && (
            <div
              role="status"
              className="ch-arrival rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-subtle)] px-4 py-3 text-sm text-foreground"
            >
              <p>{t("createdSuccess")}</p>
              <div className="mt-3 flex gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleResetAndContinue}
                >
                  {t("continueCreate")}
                </Button>
                <Button size="sm" onClick={handleViewDetails}>
                  {t("viewDetails")}
                </Button>
              </div>
            </div>
          )}

          {dictError && (
            <div
              role="alert"
              className="ch-arrival rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-4 py-3 text-sm text-foreground"
            >
              {t("errors.capabilityUnavailable")}
            </div>
          )}

          {!successState && (
            <div className="flex justify-end gap-3 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleOpenChange(false)}
              >
                {ct("actions.cancel")}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting || dictError}
              >
                {submitting ? t("create.submitting") : ct("actions.save")}
              </Button>
            </div>
          )}
        </form>
      </SheetContent>
      <UnsavedChangesDialog
        open={pendingClose}
        onCancel={handleDiscardCancel}
        onConfirm={handleDiscardConfirm}
      />
    </Sheet>
  );
}
