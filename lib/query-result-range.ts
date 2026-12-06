import type { QueryResultCellValue, QueryResultColumn } from "@/types/query-execution";

export type ResultCellPoint = { row: number; col: number };
export type ResultRange = { top: number; bottom: number; left: number; right: number };
type ResultPage = {
  columns: readonly QueryResultColumn[];
  rows: readonly (readonly QueryResultCellValue[])[];
  cellTruncated: readonly (readonly boolean[])[];
  hiddenColumns?: ReadonlySet<number>;
};

// Drivers may preserve integer or decimal values as strings. Only treat them
// as numeric when the database type explicitly says so.
export const EXACT_NUMERIC_SQL_TYPE =
  /^(?:uint(?:32|64)|(?:unsigned )?(?:tinyint|smallint|mediumint|int|integer|bigint|int2|int4|int8|decimal|numeric)(?:\(\d+(?:,\s*\d+)?\))?(?: unsigned)?)$/i;

const PLAIN_DECIMAL_LITERAL = /^-?\d+(?:\.\d+)?$/;

export function isExactNumericColumn(column: QueryResultColumn | undefined): boolean {
  return typeof column?.databaseType === "string" && EXACT_NUMERIC_SQL_TYPE.test(column.databaseType.trim());
}

export function resultRangeBetween(anchor: ResultCellPoint, end: ResultCellPoint): ResultRange {
  return { top: Math.min(anchor.row, end.row), bottom: Math.max(anchor.row, end.row), left: Math.min(anchor.col, end.col), right: Math.max(anchor.col, end.col) };
}

export function isColumnCopyable(column: QueryResultColumn | undefined): boolean {
  return column?.displayMode === "raw_copy_allowed" && column.copyAllowed === true;
}

export function resultRangeCopyRefusal({ columns, rows, cellTruncated, hiddenColumns }: ResultPage, { top, bottom, left, right }: ResultRange): "disclosure" | "truncated" | "unavailable" | null {
  if (![top, bottom, left, right].every(Number.isInteger) || top < 0 || left < 0 || top > bottom || left > right || bottom >= rows.length || right >= columns.length) return "unavailable";
  for (let col = left; col <= right; col++) {
    if (hiddenColumns?.has(col)) return "unavailable";
    if (!isColumnCopyable(columns[col])) return "disclosure";
  }
  for (let row = top; row <= bottom; row++) {
    for (let col = left; col <= right; col++) {
      const value = rows[row]?.[col];
      if (value !== null && typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return "unavailable";
      const truncated = cellTruncated[row]?.[col];
      if (truncated === true) return "truncated";
      if (truncated !== false) return "unavailable";
    }
  }
  return null;
}

function serializeDelimitedRange(page: ResultPage, range: ResultRange, delimiter: "," | "\t"): string | null {
  if (resultRangeCopyRefusal(page, range) !== null) return null;
  function field(value: QueryResultCellValue): string {
    if (value === null) return "";
    const text = typeof value === "string" && /^\s*[=+@-]/u.test(value) ? `'${value}` : String(value);
    return text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }
  return page.rows.slice(range.top, range.bottom + 1)
    .map((row) => row.slice(range.left, range.right + 1).map(field).join(delimiter))
    .join(delimiter === "," ? "\r\n" : "\n");
}

export function serializeResultRangeTsv(page: ResultPage, range: ResultRange): string | null {
  return serializeDelimitedRange(page, range, "\t");
}

export function serializeResultRangeCsv(page: ResultPage, range: ResultRange): string | null {
  return serializeDelimitedRange(page, range, ",");
}

export function serializeResultRangeMarkdown(page: ResultPage, range: ResultRange): string | null {
  if (resultRangeCopyRefusal(page, range) !== null) return null;
  const renderRow = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  const headers = Array.from({ length: range.right - range.left + 1 }, (_, index) => String(index + 1));
  const rows = page.rows.slice(range.top, range.bottom + 1).map((row) =>
    renderRow(row.slice(range.left, range.right + 1).map((value) => {
      if (value === null) return "";
      // Code spans keep markup and bare links inert when pasted into a GFM table.
      return String(value).split(/\r\n?|\n/).map((line) => {
        if (line === "") return "";
        let fenceLength = 1;
        for (const run of line.matchAll(/`+/g)) fenceLength = Math.max(fenceLength, run[0].length + 1);
        const fence = "`".repeat(fenceLength);
        const text = line.replaceAll("|", "\\|");
        return /^ +$/.test(line) ? `${fence}${text}${fence}` : `${fence} ${text} ${fence}`;
      }).join("<br>");
    })),
  );
  return [renderRow(headers), renderRow(headers.map(() => "---")), ...rows].join("\n");
}

export function serializeResultRangeJson(page: ResultPage, range: ResultRange): string | null {
  if (resultRangeCopyRefusal(page, range) !== null) return null;
  const sliceCols = page.columns.slice(range.left, range.right + 1);
  const nameCounts = new Map<string, number>();
  for (const column of sliceCols) {
    nameCounts.set(column.name, (nameCounts.get(column.name) ?? 0) + 1);
  }
  const reserved = new Set(sliceCols.map((column) => column.name));
  const used = new Set<string>();
  const keys = sliceCols.map((column, offset) => {
    const base = column.name;
    if ((nameCounts.get(base) ?? 0) === 1 && !used.has(base)) {
      used.add(base);
      return base;
    }
    let suffix = offset + 1;
    let candidate = `${base} (${suffix})`;
    while (used.has(candidate) || (candidate !== base && reserved.has(candidate))) {
      suffix += 1;
      candidate = `${base} (${suffix})`;
    }
    used.add(candidate);
    return candidate;
  });
  const objects = page.rows.slice(range.top, range.bottom + 1).map((row) => {
    // Null-prototype record ensures columns named "__proto__" serialize as own JSON keys.
    const record: Record<string, QueryResultCellValue> = Object.create(null);
    for (let offset = 0; offset < keys.length; offset++) {
      record[keys[offset]!] = row[range.left + offset]!;
    }
    return record;
  });
  return JSON.stringify(objects, null, 2);
}

export function serializeResultRangeSqlIn(page: ResultPage, range: ResultRange): string | null {
  if (resultRangeCopyRefusal(page, range) !== null) return null;
  if (range.left !== range.right) return null;

  const exactNumeric = isExactNumericColumn(page.columns[range.left]);
  const seen = new Set<string>();
  const formatted: string[] = [];

  for (let row = range.top; row <= range.bottom; row++) {
    const value = page.rows[row]?.[range.left];
    if (value === null || value === undefined) continue;
    let literal: string;
    if (typeof value === "number" && Number.isFinite(value)) {
      literal = String(value);
    } else if (typeof value === "boolean") {
      literal = value ? "TRUE" : "FALSE";
    } else if (typeof value === "string" && exactNumeric && PLAIN_DECIMAL_LITERAL.test(value.trim())) {
      literal = value.trim();
    } else {
      literal = `'${String(value).replaceAll("'", "''")}'`;
    }
    if (!seen.has(literal)) {
      seen.add(literal);
      formatted.push(literal);
    }
  }

  if (formatted.length === 0) return null;
  return `(${formatted.join(", ")})`;
}

export type ResultRangeStats =
  | {
      readonly cellCount: number;
      readonly rowCount: number;
      readonly colCount: number;
      readonly statsEligible: false;
    }
  | {
      readonly cellCount: number;
      readonly rowCount: number;
      readonly colCount: number;
      readonly statsEligible: true;
      readonly nonNullCount: number;
      readonly distinctCount: number;
      readonly numericCount: number;
      readonly sum: number | null;
      readonly avg: number | null;
      readonly min: number | null;
      readonly max: number | null;
    };

function countSignificantDigits(decimalText: string): number {
  const unsigned = decimalText.startsWith("-") ? decimalText.slice(1) : decimalText;
  const digits = unsigned.replace(".", "").replace(/^0+/, "").replace(/0+$/, "");
  return digits.length;
}

type ParsedNumericStat =
  | { readonly kind: "not_numeric" }
  | { readonly kind: "unsafe" }
  | { readonly kind: "ok"; readonly value: number; readonly isInteger: boolean };

function parseSafeNumericStatValue(
  value: QueryResultCellValue,
  column: QueryResultColumn | undefined,
): ParsedNumericStat {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { kind: "unsafe" };
    return { kind: "ok", value, isInteger: Number.isInteger(value) };
  }
  if (typeof value !== "string" || !isExactNumericColumn(column)) {
    return { kind: "not_numeric" };
  }
  const trimmed = value.trim();
  if (!PLAIN_DECIMAL_LITERAL.test(trimmed)) return { kind: "unsafe" };
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return { kind: "unsafe" };
  if (!trimmed.includes(".")) {
    const normalizedInt = trimmed.replace(/^(-?)0+(?=\d)/, "$1").replace(/^-0$/, "0");
    return Number.isSafeInteger(parsed) && String(parsed) === normalizedInt
      ? { kind: "ok", value: parsed, isInteger: true }
      : { kind: "unsafe" };
  }
  // Reject non-zero decimal underflow to 0, unsafe magnitude, or >15 significant digits.
  if (parsed === 0 && /[1-9]/.test(trimmed)) return { kind: "unsafe" };
  if (Math.abs(parsed) > Number.MAX_SAFE_INTEGER) return { kind: "unsafe" };
  return countSignificantDigits(trimmed) <= 15
    ? { kind: "ok", value: parsed, isInteger: false }
    : { kind: "unsafe" };
}

export function computeResultRangeStats(page: ResultPage, range: ResultRange): ResultRangeStats {
  const rowCount = Number.isInteger(range.top) && Number.isInteger(range.bottom) && range.bottom >= range.top
    ? range.bottom - range.top + 1
    : 0;
  const colCount = Number.isInteger(range.left) && Number.isInteger(range.right) && range.right >= range.left
    ? range.right - range.left + 1
    : 0;
  const cellCount = rowCount * colCount;

  // Fail closed: never inspect or summarize masked, blocked, truncated, hidden, or malformed cells.
  if (resultRangeCopyRefusal(page, range) !== null) {
    return { cellCount, rowCount, colCount, statsEligible: false };
  }

  let nonNullCount = 0;
  const distinct = new Set<string>();
  let numericCount = 0;
  let numericInvalid = false;
  let allIntegers = true;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (let row = range.top; row <= range.bottom; row++) {
    for (let col = range.left; col <= range.right; col++) {
      const value = page.rows[row]?.[col];
      if (value === null || value === undefined) continue;
      nonNullCount += 1;
      distinct.add(`${typeof value}:${String(value)}`);
      const parsed = parseSafeNumericStatValue(value, page.columns[col]);
      if (parsed.kind === "unsafe") {
        numericInvalid = true;
      } else if (parsed.kind === "ok") {
        numericCount += 1;
        if (!parsed.isInteger) allIntegers = false;
        sum += parsed.value;
        if (!Number.isFinite(sum) || (allIntegers && !Number.isSafeInteger(sum))) {
          numericInvalid = true;
        }
        if (parsed.value < min) min = parsed.value;
        if (parsed.value > max) max = parsed.value;
      }
    }
  }

  const hasNumericSummary = !numericInvalid && numericCount > 0 && Number.isFinite(sum);
  return {
    cellCount,
    rowCount,
    colCount,
    statsEligible: true,
    nonNullCount,
    distinctCount: distinct.size,
    numericCount: hasNumericSummary ? numericCount : 0,
    sum: hasNumericSummary ? sum : null,
    avg: hasNumericSummary ? sum / numericCount : null,
    min: hasNumericSummary ? min : null,
    max: hasNumericSummary ? max : null,
  };
}
