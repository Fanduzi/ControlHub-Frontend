import type { QueryResultDensity } from "@/lib/query-editor-preferences";
import { isColumnCopyable, type ResultCellPoint } from "@/lib/query-result-range";
import type {
  QueryExecuteResponse,
  QueryResultCellValue,
  QueryResultColumn,
} from "@/types/query-execution";
import type { ForeignKeyDetail } from "@/types/query-schema";

export function downloadTextFile(text: string, filename: string, mime: string): void {
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  try {
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}

export type NavigationCapability = {
  readonly sourceDatabase: string;
  readonly sourceObject: string;
  readonly foreignKeys: readonly ForeignKeyDetail[];
  readonly foreignKeysTruncated: boolean;
  readonly onNavigate: (foreignKey: string, localValues: readonly string[]) => void;
};

export type EligibleForeignKey = {
  readonly foreignKey: string;
  readonly localValues: readonly string[];
  readonly referencedDatabase: string;
  readonly referencedObject: string;
  readonly referencedColumns: readonly string[];
};

export type ResultCopyFormat = "tsv" | "markdown" | "csv" | "json" | "sqlIn";

export type ResultCopyFeedback = {
  message: string;
  type: "success" | "error";
};

export type DisclosureRevealTarget = {
  readonly targetResourceId?: number;
  readonly databaseName?: string;
  readonly schemaName?: string;
  readonly objectName: string;
  readonly columnName: string;
};

/**
 * Extract verbatim disclosure reveal provenance from a masked column without
 * trimming whitespace, preserving quoted identifiers (e.g. PostgreSQL `" phone "`)
 * and canonical `sourceDatabase` for cross-database queries.
 */
export function extractDisclosureRevealTarget(
  column: QueryResultColumn | undefined,
): DisclosureRevealTarget | null {
  if (!column || column.displayMode !== "masked_no_copy") return null;
  const objectName = column.sourceTable;
  const columnName = column.sourceColumn;
  if (
    objectName === undefined ||
    objectName.length === 0 ||
    columnName === undefined ||
    columnName.length === 0
  ) {
    return null;
  }
  return {
    ...(column.sourceDatabase !== undefined && column.sourceDatabase.length > 0
      ? { databaseName: column.sourceDatabase }
      : {}),
    ...(column.sourceSchema !== undefined && column.sourceSchema.length > 0
      ? { schemaName: column.sourceSchema }
      : {}),
    objectName,
    columnName,
  };
}

export function isColumnRevealGranted(
  column: QueryResultColumn | undefined,
): boolean {
  return typeof column?.revealGrantId === "number" && column.revealGrantId > 0;
}

const QUERY_EXECUTE_ERROR_COPY_CODES = new Set([
  "validation_failed",
  "query_not_allowed",
  "query_target_not_found",
  "query_explain_not_supported",
  "query_index_required",
  "query_result_disclosure_blocked",
  "query_binding_mismatch",
  "query_dependency_not_approved",
  "result_contract_upgrade_required",
  "query_timeout",
  "query_backend_error",
  "query_rate_limited",
  "query_connection_disabled",
  "query_connection_not_found",
  "query_execution_not_found",
  "execution_already_exists",
  "client_execution_id_conflict",
  "dsn_binding_mismatch",
  "schema_not_allowed",
  "schema_backend_error",
  "schema_timeout",
  "page_out_of_range",
  "unsupported_limit_offset_form",
  "internal_error",
  "service_unavailable",
  "forbidden",
  "not_found",
  "saved_statement_not_found",
]);

export function executeErrorCopyCode(code: string): string {
  return QUERY_EXECUTE_ERROR_COPY_CODES.has(code) ? code : "unavailable";
}

export const RESULT_COLUMN_MIN_WIDTH = 104;
export const RESULT_COLUMN_MAX_WIDTH = 640;
export const RESULT_COLUMN_DEFAULT_WIDTH = 160;
export const RESULT_COLUMN_KEY_STEP = 16;

export const RESULT_TABLE_VIRTUALIZATION_THRESHOLD = 60;
export const RESULT_ROW_ESTIMATED_HEIGHT: Record<QueryResultDensity, number> = {
  compact: 28,
  default: 36,
  comfortable: 44,
};
export const RESULT_VIRTUAL_DEFAULT_VIEWPORT_HEIGHT = 480;
export const RESULT_VIRTUAL_OVERSCAN = 10;

export function formatStatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  if (Math.abs(value) < 1e-6 && value !== 0) {
    return String(Number(value.toPrecision(6)));
  }
  return String(Number(value.toFixed(6)));
}

export function getCellCopyText(value: QueryResultCellValue, nullMarkerLabel: string): string {
  if (value === null) return nullMarkerLabel;
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

/**
 * Compute eligible foreign-key navigation targets for the currently selected
 * single data cell. Excludes masked/non-copyable, hidden, duplicate, or NULL
 * FK columns.
 */
export function computeEligibleForeignKeys(
  navigationCapability: NavigationCapability | undefined,
  selectedCell: ResultCellPoint | null,
  hasSelectedHeader: boolean,
  columns: QueryExecuteResponse["columns"],
  rows: QueryExecuteResponse["rows"],
  hiddenColumns: ReadonlySet<number>,
): EligibleForeignKey[] {
  if (!navigationCapability || !selectedCell || hasSelectedHeader) {
    return [];
  }
  if (navigationCapability.foreignKeysTruncated) {
    return [];
  }
  const columnNames = columns.map((col) => col.name);
  const result: EligibleForeignKey[] = [];
  for (const fk of navigationCapability.foreignKeys) {
    // Fail-closed: skip empty or duplicate FK column lists.
    if (fk.columns.length === 0) continue;
    if (new Set(fk.columns).size !== fk.columns.length) continue;

    const localValues: string[] = [];
    let eligible = true;
    for (const fkCol of fk.columns) {
      const colIndex = columnNames.indexOf(fkCol);
      if (
        colIndex === -1 ||
        hiddenColumns.has(colIndex) ||
        columnNames.filter((n) => n === fkCol).length !== 1
      ) {
        eligible = false;
        break;
      }
      // Exclude FK columns whose values are masked — never send masked
      // raw-protected values to construct a related-record request.
      if (!isColumnCopyable(columns[colIndex]!)) {
        eligible = false;
        break;
      }
      const cellValue = rows[selectedCell.row]?.[colIndex];
      if (cellValue === null || cellValue === undefined) {
        eligible = false;
        break;
      }
      localValues.push(String(cellValue));
    }
    if (eligible && localValues.length === fk.columns.length) {
      result.push({
        foreignKey: fk.name,
        localValues,
        referencedDatabase: fk.referencedDatabase,
        referencedObject: fk.referencedObject,
        referencedColumns: fk.referencedColumns,
      });
    }
  }
  return result;
}
