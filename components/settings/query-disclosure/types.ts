export type PolicyFormData = {
  targetResourceId: number;
  databaseName: string;
  schemaName: string;
  objectName: string;
  columnName: string;
  mode: "raw_copy_allowed" | "masked_no_copy";
};

export const EMPTY_FORM: PolicyFormData = {
  targetResourceId: 0,
  databaseName: "",
  schemaName: "",
  objectName: "",
  columnName: "",
  mode: "raw_copy_allowed",
};

export type ModeOption = {
  readonly value: "raw_copy_allowed" | "masked_no_copy";
  readonly labelKey: string;
};

export const MODE_OPTIONS: ModeOption[] = [
  { value: "raw_copy_allowed", labelKey: "modeRawCopyAllowed" },
  { value: "masked_no_copy", labelKey: "modeMaskedNoCopy" },
];
