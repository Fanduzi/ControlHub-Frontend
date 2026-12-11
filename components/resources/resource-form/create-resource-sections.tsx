"use client";

import { useTranslations } from "use-intl";
import type { UseFormReturn } from "react-hook-form";

import { LabelsEditor } from "@/components/blocks/labels-editor";
import { ResourceIdentityFields } from "@/components/resources/resource-identity-fields";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { ResourceOrigin } from "@/types/resource";
import type {
  DictionaryItem,
  Environment,
  Owner,
  ResourceTypeDefinition,
} from "@/types/settings";
import type { CreateFormValues } from "./create-resource-form-helpers";

type CreateIdentitySectionProps = {
  form: UseFormReturn<CreateFormValues>;
  resourceTypes: ResourceTypeDefinition[];
  resourceSubtypes: DictionaryItem[];
  watchResourceType: string;
  watchResourceSubtype: string | undefined;
};

export function CreateIdentitySection({
  form,
  resourceTypes,
  resourceSubtypes,
  watchResourceType,
  watchResourceSubtype,
}: CreateIdentitySectionProps) {
  const t = useTranslations("mutations");
  const ct = useTranslations("common");

  return (
    <section className="rounded-xl border border-border p-4">
      <h3 className="mb-3 text-sm font-medium text-foreground">
        {t("create.sections.identity")}
      </h3>
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="create-resourceType"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {ct("fields.resourceType")} *
            </label>
            <Select
              value={watchResourceType}
              onValueChange={(v) => {
                if (v !== null) form.setValue("resourceType", v);
              }}
            >
              <SelectTrigger
                id="create-resourceType"
                aria-required="true"
                aria-invalid={Boolean(form.formState.errors.resourceType)}
                className="h-9 w-full border-border bg-background"
              >
                <SelectValue placeholder={ct("fields.resourceType")} />
              </SelectTrigger>
              <SelectContent>
                {resourceTypes.map((rt) => (
                  <SelectItem key={rt.key} value={rt.key}>
                    {rt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label
              htmlFor="create-resourceSubtype"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {ct("fields.resourceSubtype")}
            </label>
            <Select
              value={watchResourceSubtype}
              onValueChange={(v) => {
                if (v !== null) form.setValue("resourceSubtype", v);
              }}
            >
              <SelectTrigger
                id="create-resourceSubtype"
                aria-invalid={Boolean(form.formState.errors.resourceSubtype)}
                className="h-9 w-full border-border bg-background"
              >
                <SelectValue placeholder="--" />
              </SelectTrigger>
              <SelectContent>
                {resourceSubtypes.map((st) => (
                  <SelectItem key={st.key} value={st.key}>
                    {st.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="create-name"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {ct("fields.name")} *
            </label>
            <Input
              id="create-name"
              aria-required="true"
              aria-invalid={Boolean(form.formState.errors.name)}
              {...form.register("name")}
              className="h-9 border-border bg-background"
            />
            {form.formState.errors.name && (
              <p className="mt-1 text-xs text-destructive">
                {form.formState.errors.name.message}
              </p>
            )}
          </div>
          <div>
            <label
              htmlFor="create-displayName"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {ct("fields.displayName")} *
            </label>
            <Input
              id="create-displayName"
              aria-required="true"
              aria-invalid={Boolean(form.formState.errors.displayName)}
              {...form.register("displayName")}
              className="h-9 border-border bg-background"
            />
            {form.formState.errors.displayName && (
              <p className="mt-1 text-xs text-destructive">
                {form.formState.errors.displayName.message}
              </p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="create-source"
            className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
          >
            {ct("fields.source")}
          </label>
          <Input
            id="create-source"
            value="manual"
            disabled
            className="h-9 border-border bg-muted"
          />
        </div>
      </div>
    </section>
  );
}

type CreateOwnershipSectionProps = {
  form: UseFormReturn<CreateFormValues>;
  dictsLoaded: boolean;
  environments: Environment[];
  owners: Owner[];
  lifecycleStatuses: DictionaryItem[];
  healthStatuses: DictionaryItem[];
};

export function CreateOwnershipSection({
  form,
  dictsLoaded,
  environments,
  owners,
  lifecycleStatuses,
  healthStatuses,
}: CreateOwnershipSectionProps) {
  const t = useTranslations("mutations");
  const ct = useTranslations("common");

  return (
    <section className="rounded-xl border border-border p-4">
      <h3 className="mb-3 text-sm font-medium text-foreground">
        {t("create.sections.ownership")}
      </h3>
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="create-environmentId"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {ct("fields.environment")} *
            </label>
            {dictsLoaded ? (
              <Select
                value={form.watch("environmentId")}
                onValueChange={(v) => {
                  if (v !== null) form.setValue("environmentId", v);
                }}
              >
                <SelectTrigger
                  id="create-environmentId"
                  aria-required="true"
                  aria-invalid={Boolean(form.formState.errors.environmentId)}
                  className="h-9 w-full border-border bg-background"
                >
                  <SelectValue placeholder={ct("fields.environment")} />
                </SelectTrigger>
                <SelectContent>
                  {environments.map((env) => (
                    <SelectItem key={env.id} value={String(env.id)}>
                      {env.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Skeleton className="h-9 w-full" />
            )}
          </div>
          <div>
            <label
              htmlFor="create-ownerId"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {ct("fields.owner")} *
            </label>
            {dictsLoaded ? (
              <Select
                value={form.watch("ownerId")}
                onValueChange={(v) => {
                  if (v !== null) form.setValue("ownerId", v);
                }}
              >
                <SelectTrigger
                  id="create-ownerId"
                  aria-required="true"
                  aria-invalid={Boolean(form.formState.errors.ownerId)}
                  className="h-9 w-full border-border bg-background"
                >
                  <SelectValue placeholder={ct("fields.owner")} />
                </SelectTrigger>
                <SelectContent>
                  {owners.map((own) => (
                    <SelectItem key={own.id} value={String(own.id)}>
                      {own.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Skeleton className="h-9 w-full" />
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="create-lifecycleStatus"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {ct("fields.lifecycleStatus")} *
            </label>
            <Select
              value={form.watch("lifecycleStatus")}
              onValueChange={(v) => {
                if (v !== null) form.setValue("lifecycleStatus", v);
              }}
            >
              <SelectTrigger
                id="create-lifecycleStatus"
                aria-required="true"
                aria-invalid={Boolean(form.formState.errors.lifecycleStatus)}
                className="h-9 w-full border-border bg-background"
              >
                <SelectValue placeholder={ct("fields.lifecycleStatus")} />
              </SelectTrigger>
              <SelectContent>
                {lifecycleStatuses.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label
              htmlFor="create-healthStatus"
              className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
            >
              {ct("fields.healthStatus")} *
            </label>
            <Select
              value={form.watch("healthStatus")}
              onValueChange={(v) => {
                if (v !== null) form.setValue("healthStatus", v);
              }}
            >
              <SelectTrigger
                id="create-healthStatus"
                aria-required="true"
                aria-invalid={Boolean(form.formState.errors.healthStatus)}
                className="h-9 w-full border-border bg-background"
              >
                <SelectValue placeholder={ct("fields.healthStatus")} />
              </SelectTrigger>
              <SelectContent>
                {healthStatuses.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div>
          <label
            htmlFor="create-origin"
            className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
          >
            {ct("fields.origin")} *
          </label>
          <Select
            value={form.watch("origin")}
            onValueChange={(value) =>
              value && form.setValue("origin", value as ResourceOrigin, { shouldDirty: true })
            }
          >
            <SelectTrigger
              id="create-origin"
              aria-required="true"
              aria-invalid={Boolean(form.formState.errors.origin)}
              className="h-9 w-full border-border bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="manual">{ct("origins.manual")}</SelectItem>
              <SelectItem value="imported">{ct("origins.imported")}</SelectItem>
              <SelectItem value="discovered">{ct("origins.discovered")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div>
          <ResourceIdentityFields
            aliases={form.watch("aliases")}
            externalIdentifiers={form.watch("externalIdentifiers")}
            onAliasesChange={(aliases) => form.setValue("aliases", aliases, { shouldDirty: true })}
            onExternalIdentifiersChange={(identifiers) =>
              form.setValue("externalIdentifiers", identifiers, { shouldDirty: true })
            }
          />
        </div>

        <div>
          <label className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground">
            {ct("fields.labels")}
          </label>
          <LabelsEditor
            value={form.watch("labels") ?? {}}
            onChange={(labels) => form.setValue("labels", labels)}
          />
        </div>
      </div>
    </section>
  );
}
