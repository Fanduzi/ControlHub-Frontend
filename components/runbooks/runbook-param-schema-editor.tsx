"use client";

import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  BackendRunbookParamSchema,
  RunbookParamFormat,
} from "@/types/runbook";

const PARAM_FORMATS: readonly RunbookParamFormat[] = [
  "plain_text",
  "k8s_dns_label",
  "k8s_dns_subdomain",
  "git_ref",
  "alnum_slug",
  "int_range",
  "enum",
  "bool",
];

export type EditableParamRow = {
  name: string;
  format: RunbookParamFormat;
  required: boolean;
  description: string;
  defaultRaw: string;
  minIntRaw: string;
  maxIntRaw: string;
  enumValuesRaw: string;
};

export function createEmptyParamRow(): EditableParamRow {
  return {
    name: "",
    format: "plain_text",
    required: true,
    description: "",
    defaultRaw: "",
    minIntRaw: "",
    maxIntRaw: "",
    enumValuesRaw: "",
  };
}

export function fromBackendParamSchema(
  schema: readonly BackendRunbookParamSchema[] | undefined,
): EditableParamRow[] {
  if (!schema || schema.length === 0) return [];
  return schema.map((p) => ({
    name: p.name,
    format: p.format,
    required: Boolean(p.required),
    description: p.description ?? "",
    defaultRaw:
      p.default === undefined || p.default === null ? "" : String(p.default),
    minIntRaw: p.minInt === undefined || p.minInt === null ? "" : String(p.minInt),
    maxIntRaw: p.maxInt === undefined || p.maxInt === null ? "" : String(p.maxInt),
    enumValuesRaw: (p.enumValues ?? []).join(", "),
  }));
}

export function toBackendParamSchema(
  rows: readonly EditableParamRow[],
): BackendRunbookParamSchema[] {
  const out: BackendRunbookParamSchema[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    if (!name) continue;
    const item: BackendRunbookParamSchema = {
      name,
      format: row.format,
      required: row.required,
      ...(row.description.trim() ? { description: row.description.trim() } : {}),
    };

    if (row.format === "int_range") {
      const minInt = row.minIntRaw.trim()
        ? Number.parseInt(row.minIntRaw.trim(), 10)
        : undefined;
      const maxInt = row.maxIntRaw.trim()
        ? Number.parseInt(row.maxIntRaw.trim(), 10)
        : undefined;
      if (minInt !== undefined && Number.isSafeInteger(minInt)) {
        item.minInt = minInt;
      }
      if (maxInt !== undefined && Number.isSafeInteger(maxInt)) {
        item.maxInt = maxInt;
      }
      if (row.defaultRaw.trim()) {
        const def = Number.parseInt(row.defaultRaw.trim(), 10);
        if (Number.isSafeInteger(def)) item.default = def;
      }
    } else if (row.format === "bool") {
      if (row.defaultRaw === "true") item.default = true;
      else if (row.defaultRaw === "false") item.default = false;
    } else if (row.format === "enum") {
      const values = row.enumValuesRaw
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
      if (values.length > 0) item.enumValues = values;
      if (row.defaultRaw.trim()) item.default = row.defaultRaw.trim();
    } else if (row.defaultRaw.trim()) {
      item.default = row.defaultRaw.trim();
    }

    out.push(item);
  }
  return out;
}

export function RunbookParamSchemaEditor({
  rows,
  onChange,
  disabled,
}: {
  rows: readonly EditableParamRow[];
  onChange: (next: EditableParamRow[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("runbooks.paramEditor");

  function updateRow(idx: number, patch: Partial<EditableParamRow>) {
    onChange(rows.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">
          {t("title")}
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-testid="runbook-param-add-button"
          disabled={disabled || rows.length >= 16}
          onClick={() => onChange([...rows, createEmptyParamRow()])}
        >
          <Plus className="mr-1 size-3" aria-hidden />
          {t("addParameter")}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="space-y-2.5">
          {rows.map((row, idx) => (
            <div
              key={idx}
              data-testid={`runbook-param-row-${idx}`}
              className="space-y-2 rounded-md border border-border bg-background p-2.5"
            >
              <div className="grid gap-2 sm:grid-cols-3">
                <Input
                  aria-label={t("name")}
                  data-testid={`runbook-param-name-${idx}`}
                  value={row.name}
                  onChange={(e) => updateRow(idx, { name: e.target.value })}
                  placeholder={t("namePlaceholder")}
                  className="h-8 text-xs font-mono"
                  disabled={disabled}
                />
                <select
                  aria-label={t("format")}
                  data-testid={`runbook-param-format-${idx}`}
                  value={row.format}
                  onChange={(e) =>
                    updateRow(idx, {
                      format: e.target.value as RunbookParamFormat,
                    })
                  }
                  disabled={disabled}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  {PARAM_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={row.required}
                      onChange={(e) =>
                        updateRow(idx, { required: e.target.checked })
                      }
                      disabled={disabled}
                    />
                    <span>{t("required")}</span>
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("removeParameter")}
                    disabled={disabled}
                    onClick={() =>
                      onChange(rows.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  aria-label={t("description")}
                  value={row.description}
                  onChange={(e) =>
                    updateRow(idx, { description: e.target.value })
                  }
                  placeholder={t("descriptionPlaceholder")}
                  className="h-8 text-xs"
                  disabled={disabled}
                />
                <Input
                  aria-label={t("defaultValue")}
                  data-testid={`runbook-param-default-${idx}`}
                  value={row.defaultRaw}
                  onChange={(e) =>
                    updateRow(idx, { defaultRaw: e.target.value })
                  }
                  placeholder={t("defaultPlaceholder")}
                  className="h-8 text-xs font-mono"
                  disabled={disabled}
                />
              </div>

              {row.format === "int_range" ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    type="number"
                    aria-label={t("minInt")}
                    value={row.minIntRaw}
                    onChange={(e) =>
                      updateRow(idx, { minIntRaw: e.target.value })
                    }
                    placeholder={t("minPlaceholder")}
                    className="h-8 text-xs"
                    disabled={disabled}
                  />
                  <Input
                    type="number"
                    aria-label={t("maxInt")}
                    value={row.maxIntRaw}
                    onChange={(e) =>
                      updateRow(idx, { maxIntRaw: e.target.value })
                    }
                    placeholder={t("maxPlaceholder")}
                    className="h-8 text-xs"
                    disabled={disabled}
                  />
                </div>
              ) : null}

              {row.format === "enum" ? (
                <Input
                  aria-label={t("enumValues")}
                  data-testid={`runbook-param-enum-${idx}`}
                  value={row.enumValuesRaw}
                  onChange={(e) =>
                    updateRow(idx, { enumValuesRaw: e.target.value })
                  }
                  placeholder={t("enumPlaceholder")}
                  className="h-8 text-xs font-mono"
                  disabled={disabled}
                />
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
