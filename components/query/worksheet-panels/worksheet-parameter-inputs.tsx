"use client";

import { Input } from "@/components/ui/input";
import type { QuerySavedStatementParameterDefinition } from "@/types/query-saved-statement";

export function WorksheetParameterInputs({
  worksheetId,
  parameters,
  parameterValues,
  fieldErrors,
  onParameterValueChange,
  t,
}: {
  worksheetId: string;
  parameters: readonly QuerySavedStatementParameterDefinition[];
  parameterValues: Record<string, string>;
  fieldErrors: Record<string, string>;
  onParameterValueChange: (name: string, value: string) => void;
  t: (key: string, values?: Record<string, string>) => string;
}) {
  if (parameters.length === 0) return null;

  function fieldErrorText(name: string): string | null {
    const code = fieldErrors[name];
    if (!code) return null;
    switch (code) {
      case "missing":
        return t("savedStatements.templateValueMissing");
      case "unknown":
        return t("savedStatements.templateValueUnknown");
      case "oversized":
        return t("savedStatements.templateValueOversized");
      default:
        return t("savedStatements.templateValueInvalid");
    }
  }

  return (
    <div className="border-b border-border bg-muted/20 p-3">
      <label className="mb-2 block font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {t("savedStatements.parametersLabel")}
      </label>
      <div className="space-y-2">
        {parameters.map((param) => {
          const errorText = fieldErrorText(param.name);
          const errorId = `param-error-${worksheetId}-${param.name}`;
          return (
            <div key={param.name} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <label
                  htmlFor={`param-value-${worksheetId}-${param.name}`}
                  className="w-32 shrink-0 truncate text-xs font-medium text-foreground"
                >
                  {param.name}
                  <span className="ml-1 text-muted-foreground">
                    ({t(`savedStatements.parameterType${param.type.charAt(0).toUpperCase()}${param.type.slice(1)}`)})
                  </span>
                </label>
                {param.type === "boolean" ? (
                  <select
                    id={`param-value-${worksheetId}-${param.name}`}
                    value={parameterValues[param.name] ?? ""}
                    onChange={(e) => onParameterValueChange(param.name, e.target.value)}
                    aria-label={t("savedStatements.parameterValueAriaLabel", { name: param.name })}
                    aria-invalid={errorText ? true : undefined}
                    aria-describedby={errorText ? errorId : undefined}
                    className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-xs ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">—</option>
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </select>
                ) : (
                  <Input
                    id={`param-value-${worksheetId}-${param.name}`}
                    type={param.type === "integer" || param.type === "decimal" ? "number" : "text"}
                    step={param.type === "integer" ? "1" : param.type === "decimal" ? "any" : undefined}
                    value={parameterValues[param.name] ?? ""}
                    onChange={(e) => onParameterValueChange(param.name, e.target.value)}
                    placeholder={param.type === "string" ? "" : param.type === "integer" ? "0" : "0.0"}
                    aria-label={t("savedStatements.parameterValueAriaLabel", { name: param.name })}
                    aria-invalid={errorText ? true : undefined}
                    aria-describedby={errorText ? errorId : undefined}
                    className="h-8 flex-1 text-xs"
                  />
                )}
              </div>
              {errorText ? (
                <p id={errorId} role="alert" className="pl-[8.5rem] text-xs text-rose-800 dark:text-rose-300">
                  {errorText}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
