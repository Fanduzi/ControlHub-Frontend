"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";

import type {
  QuerySavedStatementParameterDefinition,
  QuerySavedStatementParameterType,
  QuerySavedStatementScope,
} from "@/types/query-saved-statement";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const PARAMETER_TYPE_OPTIONS: readonly QuerySavedStatementParameterType[] = [
  "string",
  "integer",
  "decimal",
  "boolean",
];

const VALID_PARAM_NAME_RE = /^[a-z][a-z0-9_]*$/;
const MAX_PARAM_NAME_LENGTH = 64;
const MAX_SAVED_STATEMENT_PARAMETERS = 20;

export function hasDeclarationErrors(
  parameters: readonly QuerySavedStatementParameterDefinition[],
): boolean {
  if (parameters.length > MAX_SAVED_STATEMENT_PARAMETERS) return true;
  const names = parameters.map((p) => p.name);
  return (
    names.some(
      (name) =>
        name.length === 0 ||
        !VALID_PARAM_NAME_RE.test(name) ||
        name.length > MAX_PARAM_NAME_LENGTH,
    ) || new Set(names).size !== names.length
  );
}

/** Shared form for create and edit dialogs. */
export function CreateEditForm({
  clickHouse,
  name,
  onNameChange,
  statement,
  onStatementChange,
  parameters,
  onParametersChange,
  scope,
  error,
  t,
}: {
  clickHouse: boolean;
  name: string;
  onNameChange: (value: string) => void;
  statement: string;
  onStatementChange: (value: string) => void;
  parameters: readonly QuerySavedStatementParameterDefinition[];
  onParametersChange: (
    value: readonly QuerySavedStatementParameterDefinition[],
  ) => void;
  scope: QuerySavedStatementScope;
  error: string | null;
  t: (key: string, values?: Record<string, string>) => string;
}) {
  return (
    <div className="space-y-3">
      <div>
        <label className="text-sm font-medium" htmlFor="saved-stmt-name">
          {t("nameLabel")}
        </label>
        <Input
          id="saved-stmt-name"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          maxLength={120}
          placeholder={t("namePlaceholder")}
          aria-label={t("nameAriaLabel")}
        />
      </div>
      <div>
        <label className="text-sm font-medium" htmlFor="saved-stmt-statement">
          {t("statementLabel")}
        </label>
        <textarea
          id="saved-stmt-statement"
          value={statement}
          onChange={(e) => onStatementChange(e.target.value)}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          rows={4}
          maxLength={16 * 1024}
          aria-label={t("statementAriaLabel")}
        />
      </div>
      <ParameterDeclarationsForm
        clickHouse={clickHouse}
        parameters={parameters}
        onParametersChange={onParametersChange}
        t={t}
      />
      <div className="text-xs text-muted-foreground">
        {t("scopeLabel")}:{" "}
        <span className="font-medium">
          {scope === "personal" ? t("scopePersonal") : t("scopeShared")}
        </span>
        <span className="ml-2">{t("scopeImmutable")}</span>
      </div>
      {error && (
        <div className="text-sm text-destructive" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

function ParameterDeclarationsForm({
  clickHouse,
  parameters,
  onParametersChange,
  t,
}: {
  clickHouse: boolean;
  parameters: readonly QuerySavedStatementParameterDefinition[];
  onParametersChange: (
    value: readonly QuerySavedStatementParameterDefinition[],
  ) => void;
  t: (key: string, values?: Record<string, string>) => string;
}) {
  const [rowKeys, setRowKeys] = useState<string[]>(() =>
    parameters.map(() => crypto.randomUUID()),
  );

  // Detect external parameter resets (dialog open with pre-existing params)
  // vs internal changes (add/remove/edit initiated by this component).
  // Refs are safe inside effects; the selfInitiated flag prevents false resets
  // when onParametersChange triggers a re-render with a new parameters array.
  const selfInitiatedRef = useRef(false);
  const prevParamsRef = useRef(parameters);
  useEffect(() => {
    if (prevParamsRef.current !== parameters && !selfInitiatedRef.current) {
      setRowKeys(parameters.map(() => crypto.randomUUID()));
    }
    selfInitiatedRef.current = false;
    prevParamsRef.current = parameters;
  }, [parameters]);

  function handleAdd() {
    selfInitiatedRef.current = true;
    onParametersChange([...parameters, { name: "", type: "string" }]);
    setRowKeys((prev) => [...prev, crypto.randomUUID()]);
  }

  function handleRemove(index: number) {
    selfInitiatedRef.current = true;
    onParametersChange(parameters.filter((_, i) => i !== index));
    setRowKeys((prev) => prev.filter((_, i) => i !== index));
  }

  function handleNameChange(index: number, value: string) {
    selfInitiatedRef.current = true;
    onParametersChange(
      parameters.map((p, i) => (i === index ? { ...p, name: value } : p)),
    );
  }

  function handleTypeChange(
    index: number,
    value: QuerySavedStatementParameterType,
  ) {
    selfInitiatedRef.current = true;
    onParametersChange(
      parameters.map((p, i) => (i === index ? { ...p, type: value } : p)),
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-sm font-medium">
          {t("parametersSectionTitle")}
          <span className="ml-1 text-xs text-muted-foreground">
            ({parameters.length}/{MAX_SAVED_STATEMENT_PARAMETERS})
          </span>
        </label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleAdd}
          disabled={parameters.length >= MAX_SAVED_STATEMENT_PARAMETERS}
          aria-label={t("addParameter")}
        >
          <Plus className="mr-1 h-3 w-3" />
          {t("addParameter")}
        </Button>
      </div>
      {parameters.length > MAX_SAVED_STATEMENT_PARAMETERS && (
        <p className="text-[11px] text-destructive" role="alert">
          {t("parameterTooMany", {
            max: String(MAX_SAVED_STATEMENT_PARAMETERS),
          })}
        </p>
      )}
      {parameters.length === 0 && (
        <p className="text-xs text-muted-foreground">{t("noParameters")}</p>
      )}
      {parameters.map((param, index) => {
        const nameEmpty = param.name.trim().length === 0;
        const nameInvalid =
          !nameEmpty && !VALID_PARAM_NAME_RE.test(param.name);
        const nameTooLong = param.name.length > MAX_PARAM_NAME_LENGTH;
        const duplicateName =
          !nameEmpty &&
          parameters.filter((p) => p.name === param.name).length > 1;
        const hasError =
          nameEmpty || nameInvalid || nameTooLong || duplicateName;

        return (
          <div
            key={rowKeys[index]}
            className="flex items-start gap-2"
            data-testid={`parameter-row-${index}`}
          >
            <div className="flex-1 space-y-0.5">
              <Input
                value={param.name}
                onChange={(e) => handleNameChange(index, e.target.value)}
                placeholder={t("parameterNamePlaceholder")}
                maxLength={MAX_PARAM_NAME_LENGTH}
                aria-label={t("parameterNameLabel")}
                aria-invalid={hasError || undefined}
                className="h-8 text-xs"
              />
              {hasError && (
                <p className="text-[11px] text-destructive" role="alert">
                  {nameEmpty
                    ? t("parameterNameEmpty")
                    : nameInvalid
                      ? t("parameterNameInvalid")
                      : nameTooLong
                        ? t("parameterNameTooLong")
                        : duplicateName
                          ? t("parameterNameDuplicate")
                          : ""}
                </p>
              )}
            </div>
            <select
              value={param.type}
              onChange={(e) =>
                handleTypeChange(
                  index,
                  e.target.value as QuerySavedStatementParameterType,
                )
              }
              aria-label={t("parameterTypeLabel")}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {PARAMETER_TYPE_OPTIONS.filter(
                (type) => !clickHouse || type === "string" || type === "integer",
              ).map((opt) => (
                <option key={opt} value={opt}>
                  {t(
                    `parameterType${opt.charAt(0).toUpperCase()}${opt.slice(1)}`,
                  )}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleRemove(index)}
              aria-label={t("removeParameter")}
              className="h-8 w-8 shrink-0 p-0"
            >
              <X className="h-3 w-3" />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
