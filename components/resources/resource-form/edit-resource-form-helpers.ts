import { z } from "zod";
import type { FormState } from "react-hook-form";

import { getProfileSchema } from "@/lib/profile-field-registry";
import type { UpdateResourceInput } from "@/types/resource";

export const CLEAR_HEALTH_OVERRIDE_VALUE = "__clear_health_override__";

export function makeEditFormSchema(requiredMessage: string) {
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
    externalIdentifiers: z.array(
      z.object({
        system: z.string().trim().min(1, msg).max(128),
        value: z.string().trim().min(1, msg).max(255),
      }),
    ),
    labels: z.record(z.string(), z.string()),
    profile: z.record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.undefined()]),
    ),
  });
}

export type EditFormValues = z.infer<ReturnType<typeof makeEditFormSchema>>;

export const DEFAULT_EDIT_FORM_VALUES: EditFormValues = {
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
};

export function buildEditResourcePatch(
  data: EditFormValues,
  dirtyFields: FormState<EditFormValues>["dirtyFields"],
  resourceType: string,
) {
  const baseFieldKeys = [
    "name",
    "displayName",
    "resourceSubtype",
    "environmentId",
    "ownerId",
    "lifecycleStatus",
    "healthStatus",
  ] as const;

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
      changedBaseFields.healthStatus =
        data.healthStatus === CLEAR_HEALTH_OVERRIDE_VALUE ? null : data.healthStatus;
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

  const changedProfileFields: Record<string, string | number | boolean> = {};
  const editSchema = getProfileSchema(resourceType);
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

  const labelsDirty = !!dirtyFields.labels;
  const hasBaseChanges = Object.keys(changedBaseFields).length > 0 || labelsDirty;
  const hasProfileChanges = Object.keys(changedProfileFields).length > 0;

  return {
    changedBaseFields,
    changedProfileFields,
    hasInvalidNumericClear,
    labelsDirty,
    hasBaseChanges,
    hasProfileChanges,
  };
}
