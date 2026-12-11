"use client";

import { useMemo } from "react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type RunbookParamType = "string" | "integer" | "boolean" | "enum";

export type RunbookParamOption =
  | string
  | {
      value: string;
      label?: string;
    };

export type RunbookParamSchemaField = {
  name: string;
  label?: string;
  type: RunbookParamType;
  required?: boolean;
  defaultValue?: string | number | boolean;
  min?: number;
  max?: number;
  pattern?: string;
  options?: readonly RunbookParamOption[];
  description?: string;
  placeholder?: string;
};

export type RunbookParamValues = Record<
  string,
  string | number | boolean | undefined
>;

export type RunbookParamErrorCode =
  | "required"
  | "invalid_integer"
  | "min"
  | "max"
  | "min_length"
  | "max_length"
  | "pattern"
  | "invalid_enum"
  | "invalid_boolean";

export type RunbookParamFieldError = {
  field: string;
  code: RunbookParamErrorCode;
  params?: Record<string, string | number>;
};

export type RunbookParamValidationResult = {
  valid: boolean;
  errors: Record<string, RunbookParamFieldError>;
  normalizedValues: Record<string, string | number | boolean>;
};

export type RunbookParamFormProps = {
  schema: readonly RunbookParamSchemaField[];
  values: RunbookParamValues;
  onChange?: (nextValues: RunbookParamValues) => void;
  errors?: Record<string, RunbookParamFieldError>;
  /** Renders a read-only parameter preview table instead of editable inputs. */
  readOnly?: boolean;
  disabled?: boolean;
  /** When true, runs `validateRunbookParams` live and merges with explicit `errors`. */
  showValidation?: boolean;
  idPrefix?: string;
  className?: string;
  testId?: string;
};

const INTEGER_STRING_REGEX = /^-?\d+$/;

function normalizeOptions(
  options?: readonly RunbookParamOption[],
): { value: string; label: string }[] {
  if (!options) return [];
  return options.map((opt) =>
    typeof opt === "string"
      ? { value: opt, label: opt }
      : { value: opt.value, label: opt.label ?? opt.value },
  );
}

/**
 * Builds initial controlled form state populated from each schema field's
 * `defaultValue` (and `false` for boolean fields without an explicit default).
 */
export function buildDefaultRunbookParams(
  schema: readonly RunbookParamSchemaField[],
): RunbookParamValues {
  const initial: RunbookParamValues = {};
  for (const field of schema) {
    if (field.defaultValue !== undefined) {
      initial[field.name] = field.defaultValue;
    } else if (field.type === "boolean") {
      initial[field.name] = false;
    } else {
      initial[field.name] = "";
    }
  }
  return initial;
}

/**
 * Validates controlled runbook parameter values against a declarative schema
 * and returns structured field errors plus coerced normalized values.
 */
export function validateRunbookParams(
  schema: readonly RunbookParamSchemaField[],
  values: RunbookParamValues,
): RunbookParamValidationResult {
  const errors: Record<string, RunbookParamFieldError> = {};
  const normalizedValues: Record<string, string | number | boolean> = {};

  for (const field of schema) {
    const raw = values[field.name];

    if (field.type === "string") {
      const str =
        raw === undefined || raw === null
          ? ""
          : typeof raw === "string"
            ? raw
            : String(raw);
      if (str.trim() === "") {
        if (field.required) {
          errors[field.name] = { field: field.name, code: "required" };
        }
        continue;
      }
      if (typeof field.min === "number" && str.length < field.min) {
        errors[field.name] = {
          field: field.name,
          code: "min_length",
          params: { min: field.min },
        };
        continue;
      }
      if (typeof field.max === "number" && str.length > field.max) {
        errors[field.name] = {
          field: field.name,
          code: "max_length",
          params: { max: field.max },
        };
        continue;
      }
      if (field.pattern) {
        try {
          const regex = new RegExp(field.pattern);
          if (!regex.test(str)) {
            errors[field.name] = {
              field: field.name,
              code: "pattern",
              params: { pattern: field.pattern },
            };
            continue;
          }
        } catch {
          // Ignore malformed schema regex to keep client validation resilient.
        }
      }
      normalizedValues[field.name] = str;
      continue;
    }

    if (field.type === "integer") {
      const isEmpty =
        raw === undefined ||
        raw === null ||
        (typeof raw === "string" && raw.trim() === "");
      if (isEmpty) {
        if (field.required) {
          errors[field.name] = { field: field.name, code: "required" };
        }
        continue;
      }

      let parsed: number | null = null;
      if (typeof raw === "number") {
        if (Number.isSafeInteger(raw)) {
          parsed = raw;
        }
      } else if (
        typeof raw === "string" &&
        INTEGER_STRING_REGEX.test(raw.trim())
      ) {
        const candidate = Number.parseInt(raw.trim(), 10);
        if (Number.isSafeInteger(candidate)) {
          parsed = candidate;
        }
      }

      if (parsed === null) {
        errors[field.name] = { field: field.name, code: "invalid_integer" };
        continue;
      }
      if (typeof field.min === "number" && parsed < field.min) {
        errors[field.name] = {
          field: field.name,
          code: "min",
          params: { min: field.min },
        };
        continue;
      }
      if (typeof field.max === "number" && parsed > field.max) {
        errors[field.name] = {
          field: field.name,
          code: "max",
          params: { max: field.max },
        };
        continue;
      }
      normalizedValues[field.name] = parsed;
      continue;
    }

    if (field.type === "boolean") {
      if (raw === undefined) {
        if (field.required) {
          errors[field.name] = { field: field.name, code: "required" };
        }
        continue;
      }
      if (typeof raw !== "boolean") {
        errors[field.name] = { field: field.name, code: "invalid_boolean" };
        continue;
      }
      normalizedValues[field.name] = raw;
      continue;
    }

    if (field.type === "enum") {
      const str =
        raw === undefined || raw === null
          ? ""
          : typeof raw === "string"
            ? raw
            : String(raw);
      if (str === "") {
        if (field.required) {
          errors[field.name] = { field: field.name, code: "required" };
        }
        continue;
      }
      const allowed = new Set(
        normalizeOptions(field.options).map((opt) => opt.value),
      );
      if (!allowed.has(str)) {
        errors[field.name] = { field: field.name, code: "invalid_enum" };
        continue;
      }
      normalizedValues[field.name] = str;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedValues,
  };
}

function formatErrorMessage(
  error: RunbookParamFieldError,
  t: ReturnType<typeof useTranslations>,
): string {
  switch (error.code) {
    case "min":
      return t("errors.min", { min: String(error.params?.min ?? "") });
    case "max":
      return t("errors.max", { max: String(error.params?.max ?? "") });
    case "min_length":
      return t("errors.min_length", { min: String(error.params?.min ?? "") });
    case "max_length":
      return t("errors.max_length", { max: String(error.params?.max ?? "") });
    case "pattern":
      return t("errors.pattern", {
        pattern: String(error.params?.pattern ?? ""),
      });
    default:
      return t(`errors.${error.code}`);
  }
}

export function RunbookParamForm({
  schema,
  values,
  onChange,
  errors: explicitErrors,
  readOnly = false,
  disabled = false,
  showValidation = false,
  idPrefix = "runbook-param",
  className,
  testId = "runbook-param-form",
}: RunbookParamFormProps) {
  const t = useTranslations("ops.runbookParams");

  const mergedErrors = useMemo(() => {
    const liveErrors = showValidation
      ? validateRunbookParams(schema, values).errors
      : {};
    return { ...liveErrors, ...explicitErrors };
  }, [explicitErrors, schema, showValidation, values]);

  function updateField(
    name: string,
    nextValue: string | number | boolean | undefined,
  ) {
    if (!onChange || readOnly || disabled) return;
    onChange({ ...values, [name]: nextValue });
  }

  if (schema.length === 0) {
    return (
      <div
        data-testid="runbook-param-empty"
        className={cn(
          "rounded-lg border border-dashed border-border bg-muted/25 px-4 py-6 text-center text-sm text-muted-foreground",
          className,
        )}
      >
        {t("empty")}
      </div>
    );
  }

  if (readOnly) {
    return (
      <div
        data-testid={testId}
        data-readonly="true"
        className={cn(
          "overflow-hidden rounded-lg border border-border bg-card",
          className,
        )}
      >
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              <th scope="col" className="px-3 py-2 font-medium">
                {t("preview.parameter")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("preview.type")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("preview.value")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {schema.map((field) => {
              const raw = values[field.name];
              const effective = raw !== undefined ? raw : field.defaultValue;
              const options = normalizeOptions(field.options);

              let displayValue: string;
              if (effective === undefined || effective === "") {
                displayValue = t("unsetValue");
              } else if (field.type === "boolean") {
                displayValue = effective ? t("booleanTrue") : t("booleanFalse");
              } else if (field.type === "enum") {
                const matched = options.find(
                  (opt) => opt.value === String(effective),
                );
                displayValue = matched ? matched.label : String(effective);
              } else {
                displayValue = String(effective);
              }

              return (
                <tr key={field.name} data-testid={`runbook-preview-${field.name}`}>
                  <td className="px-3 py-2 align-top">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-foreground">
                        {field.label ?? field.name}
                      </span>
                      <code className="font-mono text-[11px] text-muted-foreground">
                        {field.name}
                      </code>
                      {field.required ? (
                        <Badge variant="outline" className="text-[10px]">
                          {t("requiredBadge")}
                        </Badge>
                      ) : null}
                    </div>
                    {field.description ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {field.description}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 align-top">
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      {t(`types.${field.type}`)}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 align-top font-mono text-xs text-foreground">
                    {displayValue}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div
      data-testid={testId}
      data-readonly="false"
      className={cn("space-y-4", className)}
    >
      {schema.map((field) => {
        const inputId = `${idPrefix}-${field.name}`;
        const descId = `${inputId}-desc`;
        const errorId = `${inputId}-error`;
        const error = mergedErrors[field.name];
        const raw = values[field.name];
        const options = normalizeOptions(field.options);
        const describedBy = [
          field.description ? descId : null,
          error ? errorId : null,
        ]
          .filter(Boolean)
          .join(" ");

        const constraintHints: string[] = [];
        if (field.min !== undefined && field.max !== undefined) {
          constraintHints.push(
            t("rangeHint", { min: field.min, max: field.max }),
          );
        } else if (field.min !== undefined) {
          constraintHints.push(t("minHint", { min: field.min }));
        } else if (field.max !== undefined) {
          constraintHints.push(t("maxHint", { max: field.max }));
        }
        if (field.pattern) {
          constraintHints.push(t("patternHint", { pattern: field.pattern }));
        }
        if (field.defaultValue !== undefined) {
          const defaultLabel =
            typeof field.defaultValue === "boolean"
              ? field.defaultValue
                ? t("booleanTrue")
                : t("booleanFalse")
              : String(field.defaultValue);
          constraintHints.push(t("defaultHint", { value: defaultLabel }));
        }

        return (
          <div
            key={field.name}
            data-testid={`runbook-field-${field.name}`}
            className="space-y-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={inputId}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground"
              >
                <span>{field.label ?? field.name}</span>
                {field.required ? (
                  <span
                    aria-hidden="true"
                    className="text-destructive"
                  >
                    *
                  </span>
                ) : null}
              </label>
              <div className="flex items-center gap-1.5">
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {t(`types.${field.type}`)}
                </Badge>
                <Badge variant="outline" className="text-[10px]">
                  {field.required ? t("requiredBadge") : t("optionalBadge")}
                </Badge>
              </div>
            </div>

            {field.type === "string" ? (
              <Input
                id={inputId}
                data-testid={`runbook-input-${field.name}`}
                type="text"
                value={typeof raw === "string" ? raw : raw !== undefined ? String(raw) : ""}
                placeholder={field.placeholder}
                required={field.required}
                disabled={disabled}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy || undefined}
                onChange={(e) => updateField(field.name, e.target.value)}
              />
            ) : null}

            {field.type === "integer" ? (
              <Input
                id={inputId}
                data-testid={`runbook-input-${field.name}`}
                type="number"
                inputMode="numeric"
                step={1}
                min={field.min}
                max={field.max}
                value={raw === undefined || raw === null ? "" : String(raw)}
                placeholder={field.placeholder}
                required={field.required}
                disabled={disabled}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy || undefined}
                onChange={(e) => {
                  const text = e.target.value;
                  if (text === "") {
                    updateField(field.name, "");
                  } else if (INTEGER_STRING_REGEX.test(text)) {
                    updateField(field.name, Number.parseInt(text, 10));
                  } else {
                    updateField(field.name, text);
                  }
                }}
              />
            ) : null}

            {field.type === "boolean" ? (
              <div className="flex items-center gap-2.5 rounded-lg border border-input bg-background/60 px-3 py-2">
                <input
                  id={inputId}
                  data-testid={`runbook-input-${field.name}`}
                  type="checkbox"
                  checked={Boolean(raw)}
                  disabled={disabled}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={describedBy || undefined}
                  onChange={(e) => updateField(field.name, e.target.checked)}
                  className="size-4 rounded border-input accent-primary"
                />
                <span className="text-sm text-foreground">
                  {raw ? t("booleanTrue") : t("booleanFalse")}
                </span>
              </div>
            ) : null}

            {field.type === "enum" ? (
              <select
                id={inputId}
                data-testid={`runbook-input-${field.name}`}
                value={typeof raw === "string" ? raw : raw !== undefined ? String(raw) : ""}
                required={field.required}
                disabled={disabled}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy || undefined}
                onChange={(e) => updateField(field.name, e.target.value)}
                className={cn(
                  "h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
                  error && "border-destructive focus-visible:border-destructive",
                )}
              >
                <option value="">{t("selectPlaceholder")}</option>
                {options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ) : null}

            {field.description ? (
              <p id={descId} className="text-xs text-muted-foreground">
                {field.description}
              </p>
            ) : null}

            {constraintHints.length > 0 ? (
              <p className="font-mono text-[11px] text-muted-foreground/90">
                {constraintHints.join(" · ")}
              </p>
            ) : null}

            {error ? (
              <p
                id={errorId}
                role="alert"
                data-testid={`runbook-error-${field.name}`}
                className="text-xs font-medium text-destructive"
              >
                {formatErrorMessage(error, t)}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
