"use client";

import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import type { UseFormRegisterReturn } from "react-hook-form";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ProfileSchema } from "@/lib/profile-field-registry";

type ResourceProfileSectionProps = {
  idPrefix: "create" | "edit";
  resourceType: string;
  profileSchema: ProfileSchema | null | undefined;
  values: Record<string, string | number | boolean | undefined> | undefined;
  errors: Record<string, { message?: string } | undefined> | undefined;
  registerField: (fieldKey: string) => UseFormRegisterReturn;
  onSelectFieldChange: (fieldKey: string, value: string | null) => void;
  footer?: ReactNode;
  errorBanner?: string | null;
};

export function ResourceProfileSection({
  idPrefix,
  resourceType,
  profileSchema,
  values,
  errors,
  registerField,
  onSelectFieldChange,
  footer,
  errorBanner,
}: ResourceProfileSectionProps) {
  const t = useTranslations("mutations");
  const hasFields = Boolean(profileSchema && profileSchema.fields.length > 0);

  return (
    <section
      key={resourceType}
      className="rounded-xl border border-border p-4"
    >
      <h3 className="mb-1 text-sm font-medium text-foreground">
        {t("profileSection")}
      </h3>
      <p className="mb-3 text-xs text-muted-foreground">
        {t("profileSectionHint")}
      </p>

      {!hasFields ? (
        <p className="text-sm text-muted-foreground">
          {t("noProfileFields")}
        </p>
      ) : (
        <div className="space-y-3">
          {profileSchema!.fields.map((field) => {
            const currentVal = values?.[field.key];
            const stringValue = currentVal != null ? String(currentVal) : "";
            const fieldError = errors?.[field.key];
            const fieldId = `${idPrefix}-profile-${field.key}`;

            return (
              <div key={field.key}>
                <label
                  htmlFor={fieldId}
                  className="mb-1 block text-xs uppercase tracking-[0.14em] text-muted-foreground"
                >
                  {t(field.labelKey)}
                  {field.required && " *"}
                </label>
                {field.inputType === "select" && field.options ? (
                  <Select
                    value={stringValue}
                    onValueChange={(v) => onSelectFieldChange(field.key, v)}
                  >
                    <SelectTrigger
                      id={fieldId}
                      aria-required={field.required ? "true" : undefined}
                      aria-invalid={Boolean(fieldError)}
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
                    id={fieldId}
                    aria-required={field.required ? "true" : undefined}
                    aria-invalid={Boolean(fieldError)}
                    type={field.inputType === "number" ? "number" : "text"}
                    placeholder={field.placeholder ?? ""}
                    {...registerField(field.key)}
                    className="h-9 border-border bg-background"
                  />
                )}
                {fieldError && (
                  <p className="mt-1 text-xs text-destructive">
                    {fieldError.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {footer}

      {errorBanner && (
        <div
          role="alert"
          className="ch-arrival mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {errorBanner}
        </div>
      )}
    </section>
  );
}
