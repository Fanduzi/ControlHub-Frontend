import { z } from "zod";

import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { getProfileSchema, mapControlledFieldPath } from "@/lib/profile-field-registry";
import { ApiError } from "@/services/api-client";
import type {
  CreateResourceInput,
  ResourceExternalIdentifier,
  ResourceOrigin,
} from "@/types/resource";

export type CreateFormValues = {
  resourceType: string;
  resourceSubtype?: string;
  name: string;
  displayName: string;
  origin: ResourceOrigin;
  environmentId: string;
  ownerId: string;
  lifecycleStatus: string;
  healthStatus: string;
  aliases: string[];
  externalIdentifiers: ResourceExternalIdentifier[];
  labels?: Record<string, string>;
  profile?: Record<string, string | number | boolean>;
};

const STORAGE_KEY = "controlhub_create_resource_prefs";

export function loadCreateResourcePrefs(): { environmentId?: string; ownerId?: string } {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore corrupt data
  }
  return {};
}

export function saveCreateResourcePrefs(environmentId: string, ownerId: string) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ environmentId, ownerId }));
  } catch {
    // ignore quota errors
  }
}

export function getCreateResourceDefaultValues(prefs: {
  environmentId?: string;
  ownerId?: string;
}): CreateFormValues {
  return {
    resourceType: "",
    resourceSubtype: "",
    name: "",
    displayName: "",
    origin: "manual",
    environmentId: prefs.environmentId ?? "",
    ownerId: prefs.ownerId ?? "",
    lifecycleStatus: "",
    healthStatus: "",
    aliases: [],
    externalIdentifiers: [],
    labels: {},
    profile: {},
  };
}

export function buildCreateFormSchema(
  profileFields: { key: string; required: boolean; inputType: string }[],
  requiredMessage: string,
) {
  const msg = requiredMessage;
  const profileShape: Record<string, z.ZodTypeAny> = {};
  for (const field of profileFields) {
    if (field.inputType === "number") {
      profileShape[field.key] = field.required
        ? z.coerce.number().min(1, msg).max(65535)
        : z.union([z.coerce.number().min(1, msg).max(65535), z.literal("")]).optional().transform(
            (v) => (v === "" ? undefined : v),
          );
    } else {
      profileShape[field.key] = field.required
        ? z.string().min(1, msg)
        : z.string().optional();
    }
  }

  return z.object({
    resourceType: z.string().min(1, msg),
    resourceSubtype: z.string().optional(),
    name: z.string().min(1, msg),
    displayName: z.string().min(1, msg),
    origin: z.enum(["manual", "imported", "discovered"]),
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
    labels: z.record(z.string(), z.string()).optional(),
    profile: z.object(profileShape).optional(),
  });
}

export function buildCreateResourceInput(values: CreateFormValues): CreateResourceInput {
  const currentSchema = getProfileSchema(values.resourceType);
  const numberFields = new Set(
    currentSchema?.fields.filter((f) => f.inputType === "number").map((f) => f.key) ?? [],
  );
  const profileData = Object.fromEntries(
    Object.entries(values.profile ?? {})
      .filter(([, v]) => v !== "" && v !== undefined)
      .map(([k, v]) => [k, numberFields.has(k) ? Number(v) : v]),
  );

  return {
    resourceType: values.resourceType,
    name: values.name,
    displayName: values.displayName,
    environmentId: Number(values.environmentId),
    ownerId: Number(values.ownerId),
    lifecycleStatus: values.lifecycleStatus,
    healthStatus: values.healthStatus,
    origin: values.origin,
    aliases: values.aliases.map((alias) => alias.trim().toLowerCase()),
    externalIdentifiers: values.externalIdentifiers.map(({ system, value }) => ({
      system: system.trim().toLowerCase(),
      value: value.trim(),
    })),
    ...(values.resourceSubtype && { resourceSubtype: values.resourceSubtype }),
    ...(values.labels && Object.keys(values.labels).length > 0 && { labels: values.labels }),
    ...(Object.keys(profileData).length > 0 && { profile: profileData }),
  };
}

export function applyCreateResourceError({
  err,
  resourceType,
  setFieldError,
  setFormError,
  t,
  tErrors,
}: {
  err: unknown;
  resourceType: string;
  setFieldError: (field: keyof CreateFormValues, message: string) => void;
  setFormError: (message: string) => void;
  t: (key: string) => string;
  tErrors: Parameters<typeof controlledErrorCopy>[0];
}) {
  if (err instanceof ApiError && err.details) {
    for (const [field, message] of Object.entries(err.details)) {
      setFieldError(
        mapControlledFieldPath(resourceType, field) as keyof CreateFormValues,
        message,
      );
    }
    if (err.details._form) {
      setFormError(err.details._form);
    }
    return;
  }

  if (err instanceof ApiError) {
    if (err.code) {
      setFormError(controlledErrorCopy(tErrors, err));
    } else if (err.status === 409) {
      setFormError(t("errors.conflict"));
    } else if (err.status === 401) {
      setFormError(t("errors.unauthorized"));
    } else if (err.status === 400) {
      setFormError(t("errors.validation"));
    } else {
      setFormError(t("errors.backend"));
    }
    return;
  }

  setFormError(t("errors.unknown"));
}
