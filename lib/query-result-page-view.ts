import { EXACT_NUMERIC_SQL_TYPE, isColumnCopyable } from "@/lib/query-result-range";
import type { QueryExecuteResponse, QueryResultCellValue, QueryResultColumn } from "@/types/query-execution";

export const RESULT_FILTER_ALL_COLUMNS = "__all__" as const;
export type ResultPageFilterColumn = number | typeof RESULT_FILTER_ALL_COLUMNS;
export type ResultPageFilterOperator = "contains" | "equals" | "is_null" | "is_not_null";
export type ResultPageSort = { column: number; direction: "ascending" | "descending" };
export type ResultPageFilter = {
  column: ResultPageFilterColumn;
  operator?: ResultPageFilterOperator;
  text: string;
};
type ResultPageData = Pick<QueryExecuteResponse, "columns" | "rows"> & {
  cellTruncated: readonly (readonly boolean[])[];
  hiddenColumns?: ReadonlySet<number>;
};

export function isResultPageFilterActive(filter: ResultPageFilter | null): boolean {
  if (!filter) return false;
  const operator = filter.operator ?? "contains";
  if (operator === "is_null" || operator === "is_not_null") return true;
  return filter.text.length > 0;
}

const exactNumericType = EXACT_NUMERIC_SQL_TYPE;

function compare<T extends string | number>(left: T, right: T): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function decimalKey(value: string) {
  // PostgreSQL NUMERIC orders its special values around the finite decimals.
  if (value === "-Infinity") return -1 as const;
  if (value === "Infinity") return 1 as const;
  if (value === "NaN") return 2 as const;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return null;
  const whole = match[2]!.replace(/^0+(?=\d)/, "");
  const digits = match[3] ?? "";
  let end = digits.length;
  while (end > 0 && digits[end - 1] === "0") end--;
  const fraction = digits.slice(0, end);
  return { negative: match[1] === "-" && (whole !== "0" || fraction !== ""), whole, fraction };
}

type DecimalKey = NonNullable<ReturnType<typeof decimalKey>>;

function compareDecimal(left: DecimalKey, right: DecimalKey): number {
  if (typeof left === "number" || typeof right === "number") {
    return compare(typeof left === "number" ? left : 0, typeof right === "number" ? right : 0);
  }
  if (left.negative !== right.negative) return left.negative ? -1 : 1;
  const magnitude = compare(left.whole.length, right.whole.length) ||
    compare(left.whole, right.whole) || compare(left.fraction, right.fraction);
  return left.negative ? -magnitude : magnitude;
}

function isFilterableColumn(
  columns: readonly QueryResultColumn[],
  hiddenColumns: ReadonlySet<number> | undefined,
  colIndex: number,
): boolean {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= columns.length) return false;
  if (hiddenColumns?.has(colIndex)) return false;
  return isColumnCopyable(columns[colIndex]);
}

export function viewQueryResultPage(
  { columns, rows, cellTruncated, hiddenColumns }: ResultPageData,
  sort: ResultPageSort | null,
  filter: ResultPageFilter | null,
): Pick<ResultPageData, "rows" | "cellTruncated"> {
  const activeSort =
    sort && isFilterableColumn(columns, hiddenColumns, sort.column) ? sort : null;

  const filterOperator: ResultPageFilterOperator = filter?.operator ?? "contains";
  const filterEligibleColumns: number[] = (() => {
    if (!filter || !isResultPageFilterActive(filter)) return [];
    if (filter.column === RESULT_FILTER_ALL_COLUMNS) {
      return columns.flatMap((_, index) =>
        isFilterableColumn(columns, hiddenColumns, index) ? [index] : [],
      );
    }
    return isFilterableColumn(columns, hiddenColumns, filter.column)
      ? [filter.column]
      : [];
  })();
  const activeFilter =
    filter && filterEligibleColumns.length > 0
      ? { operator: filterOperator, text: filter.text, columns: filterEligibleColumns }
      : null;

  if (!activeSort && !activeFilter) return { rows, cellTruncated };

  function comparableValue(row: number, column: number) {
    if (cellTruncated[row]?.[column] !== false) return null;
    const value = rows[row]?.[column];
    return typeof value === "string" || typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value)) ? value : null;
  }

  const needle = activeFilter?.text.toLowerCase() ?? "";

  function cellMatchesFilter(row: number, column: number): boolean {
    if (!activeFilter) return true;
    // Fail-closed: never match or inspect truncated cells or cells missing a truncation flag.
    if (cellTruncated[row]?.[column] !== false) return false;
    if (activeFilter.operator === "is_null") {
      return rows[row]?.[column] === null;
    }
    const value = comparableValue(row, column);
    if (activeFilter.operator === "is_not_null") {
      return value !== null;
    }
    if (value === null) return false;
    const normalized = String(value).toLowerCase();
    return activeFilter.operator === "equals"
      ? normalized === needle
      : normalized.includes(needle);
  }

  const visible = rows.map((_, index) => index).filter((index) => {
    if (!activeFilter) return true;
    return activeFilter.columns.some((colIndex) => cellMatchesFilter(index, colIndex));
  });
  if (activeSort) {
    const { column, direction } = activeSort;
    const entries = visible.map((index) => ({ index, value: comparableValue(index, column) }));
    const numberValues = entries.every(({ value }) => value === null || typeof value === "number");
    const databaseType = columns[column]?.databaseType;
    const decimalKeys = !numberValues && typeof databaseType === "string" && exactNumericType.test(databaseType.trim())
      ? entries.map(({ value }) => value === null ? null : decimalKey(String(value)))
      : null;
    const useDecimals = decimalKeys !== null && entries.every(({ value }, index) => value === null || decimalKeys[index] !== null);
    const ordered = entries.map((entry, index) => ({ ...entry, decimal: useDecimals ? decimalKeys?.[index] : null }));
    ordered.sort((left, right) => {
      if (left.value === null) return right.value === null ? 0 : 1;
      if (right.value === null) return -1;
      const order = numberValues ? compare(Number(left.value), Number(right.value))
        : left.decimal && right.decimal ? compareDecimal(left.decimal, right.decimal)
        : compare(String(left.value), String(right.value));
      return direction === "ascending" ? order : -order;
    });
    return {
      rows: ordered.map(({ index }) => rows[index]!),
      cellTruncated: ordered.map(({ index }) => cellTruncated[index]!),
    };
  }
  return { rows: visible.map((index) => rows[index]!), cellTruncated: visible.map((index) => cellTruncated[index]!) };
}

function isWideCodePoint(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    code === 0x2329 ||
    code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    code >= 0x1f300
  );
}

function measureTextUnits(text: string, maxUnits: number): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    units += isWideCodePoint(code) ? 2 : 1;
    if (units >= maxUnits) return maxUnits;
  }
  return units;
}

const HEADER_CHROME_PX = 64;
const HEADER_UNIT_PX = 8.2;
const CELL_CHROME_PX = 28;
const CELL_UNIT_PX = 7.5;
const TRUNCATED_BADGE_PX = 72;

/**
 * Deterministic pixel-width estimate for one delivered column from its header
 * and currently visible page values (which already carry safe backend display
 * strings for masked/blocked columns).
 */
export function estimateAutoFitColumnWidth(
  header: string,
  values: readonly QueryResultCellValue[],
  nullLabel: string,
  truncatedFlags?: readonly boolean[],
  minWidth = 104,
  maxWidth = 640,
): number {
  const effectiveMin = Math.max(0, Math.round(minWidth));
  const effectiveMax = Math.max(effectiveMin, Math.round(maxWidth));
  const maxHeaderUnits = Math.ceil((effectiveMax - HEADER_CHROME_PX) / HEADER_UNIT_PX) + 1;
  let needed = HEADER_CHROME_PX + measureTextUnits(header, Math.max(1, maxHeaderUnits)) * HEADER_UNIT_PX;

  for (let rowIndex = 0; rowIndex < values.length; rowIndex++) {
    if (needed >= effectiveMax) return effectiveMax;
    const value = values[rowIndex];
    const display =
      value === null
        ? nullLabel
        : typeof value === "boolean"
          ? value ? "true" : "false"
          : String(value);
    const chrome = CELL_CHROME_PX + (truncatedFlags?.[rowIndex] === true ? TRUNCATED_BADGE_PX : 0);
    const maxCellUnits = Math.ceil(Math.max(0, effectiveMax - chrome) / CELL_UNIT_PX) + 1;
    const cellWidth = chrome + measureTextUnits(display, Math.max(1, maxCellUnits)) * CELL_UNIT_PX;
    if (cellWidth > needed) needed = cellWidth;
  }

  return Math.min(effectiveMax, Math.max(effectiveMin, Math.ceil(needed)));
}

/**
 * Column indices strictly safe to hide as all-NULL on the delivered page.
 * Masked/blocked/non-copyable columns and any truncated or unflagged cell are
 * never classified as NULL. Never returns every column (preserves index 0).
 */
export function findAllNullHideableColumns(
  columns: readonly QueryResultColumn[],
  rows: readonly (readonly QueryResultCellValue[])[],
  cellTruncated: readonly (readonly boolean[])[],
): number[] {
  if (rows.length === 0 || columns.length <= 1) return [];

  const hideable: number[] = [];
  for (let col = 0; col < columns.length; col++) {
    if (!isColumnCopyable(columns[col])) continue;
    let allNull = true;
    for (let row = 0; row < rows.length; row++) {
      if (rows[row]?.[col] !== null || cellTruncated[row]?.[col] !== false) {
        allNull = false;
        break;
      }
    }
    if (allNull) hideable.push(col);
  }

  if (hideable.length === columns.length) {
    return hideable.slice(1);
  }
  return hideable;
}
