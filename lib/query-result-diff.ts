import { isColumnCopyable } from "@/lib/query-result-range";
import type {
  QueryResultCellValue,
  QueryResultColumn,
} from "@/types/query-execution";

export const MAX_RESULT_DIFF_ROWS = 500;

export type ResultDiffSnapshot = {
  readonly id: string;
  readonly label: string;
  readonly columns: readonly QueryResultColumn[];
  readonly rows: readonly (readonly QueryResultCellValue[])[];
  readonly cellTruncated: readonly (readonly boolean[])[];
};

export type ResultDiffRowStatus = "added" | "removed" | "modified" | "unchanged";

export type ResultDiffRowMarker = "+" | "-" | "~" | "=";

export type ResultDiffCellStatus =
  | "added"
  | "removed"
  | "modified"
  | "unchanged"
  | "excluded";

export type ResultDiffExcludedReason = "masked" | "truncated";

export type ResultDiffColumn = {
  readonly key: string;
  readonly name: string;
  readonly displayName: string;
  readonly occurrence: number;
  readonly leftIndex: number | null;
  readonly rightIndex: number | null;
  readonly comparable: boolean;
  readonly excludedReason: "masked" | null;
};

export type ResultDiffCell = {
  readonly status: ResultDiffCellStatus;
  readonly excludedReason: ResultDiffExcludedReason | null;
  readonly leftValue: QueryResultCellValue | undefined;
  readonly rightValue: QueryResultCellValue | undefined;
};

export type ResultDiffRow = {
  readonly key: string;
  readonly rowLabel: string;
  readonly status: ResultDiffRowStatus;
  readonly marker: ResultDiffRowMarker;
  readonly leftRowIndex: number | null;
  readonly rightRowIndex: number | null;
  readonly cells: readonly ResultDiffCell[];
};

export type ResultDiffSummary = {
  readonly added: number;
  readonly removed: number;
  readonly modified: number;
  readonly unchanged: number;
  readonly excludedColumnCount: number;
  readonly hasExcludedTruncatedCells: boolean;
};

export type ResultDiffReport = {
  readonly alignment: "positional" | "key";
  readonly keyColumn: string | null;
  readonly columns: readonly ResultDiffColumn[];
  readonly rows: readonly ResultDiffRow[];
  readonly summary: ResultDiffSummary;
};

const ROW_MARKERS: Record<ResultDiffRowStatus, ResultDiffRowMarker> = {
  added: "+",
  removed: "-",
  modified: "~",
  unchanged: "=",
};

function isCellTruncatedAt(
  snapshot: ResultDiffSnapshot,
  rowIndex: number,
  colIndex: number,
): boolean {
  const flag = snapshot.cellTruncated[rowIndex]?.[colIndex];
  // Fail closed: any missing/non-false truncation flag is treated as truncated.
  return flag !== false;
}

/**
 * Scrubs all non-copyable (masked/blocked) column values and all truncated cell
 * values to `null` before pinning a snapshot in React memory. Column disclosure
 * metadata and `cellTruncated` flags are preserved so the diff UI still labels
 * those cells as excluded without ever retaining masked or truncated values.
 */
export function scrubSnapshotForPin(
  snapshot: ResultDiffSnapshot,
): ResultDiffSnapshot {
  const boundedRows = snapshot.rows.slice(0, MAX_RESULT_DIFF_ROWS);
  const boundedTruncated = snapshot.cellTruncated.slice(0, MAX_RESULT_DIFF_ROWS);
  const copyableFlags = snapshot.columns.map((col) => isColumnCopyable(col));

  const scrubbedRows = boundedRows.map((row, rowIndex) =>
    snapshot.columns.map((_, colIndex) => {
      if (!copyableFlags[colIndex]) return null;
      if (boundedTruncated[rowIndex]?.[colIndex] !== false) return null;
      return row[colIndex] ?? null;
    }),
  );

  const normalizedTruncated = boundedRows.map((_, rowIndex) =>
    snapshot.columns.map((_, colIndex) =>
      boundedTruncated[rowIndex]?.[colIndex] !== false,
    ),
  );

  return {
    id: snapshot.id,
    label: snapshot.label,
    columns: snapshot.columns,
    rows: scrubbedRows,
    cellTruncated: normalizedTruncated,
  };
}

function columnOccurrences(
  columns: readonly QueryResultColumn[],
): {
  readonly keyToIndex: Map<string, number>;
  readonly nameCounts: Map<string, number>;
  readonly orderedKeys: Array<{ key: string; name: string; occurrence: number }>;
} {
  const keyToIndex = new Map<string, number>();
  const nameCounts = new Map<string, number>();
  const orderedKeys: Array<{ key: string; name: string; occurrence: number }> = [];

  for (let i = 0; i < columns.length; i++) {
    const name = columns[i]!.name;
    const occ = nameCounts.get(name) ?? 0;
    nameCounts.set(name, occ + 1);
    const key = `${name}\u0000${occ}`;
    keyToIndex.set(key, i);
    orderedKeys.push({ key, name, occurrence: occ });
  }
  return { keyToIndex, nameCounts, orderedKeys };
}

/**
 * Returns unambiguous column names that appear exactly once on both snapshots
 * AND are copyable on both sides. Masked, disclosure-blocked, or repeated
 * duplicate column names are never offered as join keys.
 */
export function getComparableKeyColumns(
  left: ResultDiffSnapshot,
  right: ResultDiffSnapshot,
): string[] {
  const leftOcc = columnOccurrences(left.columns);
  const rightOcc = columnOccurrences(right.columns);
  const result: string[] = [];

  for (const { name, occurrence } of leftOcc.orderedKeys) {
    if (occurrence !== 0) continue;
    if (leftOcc.nameCounts.get(name) !== 1) continue;
    if (rightOcc.nameCounts.get(name) !== 1) continue;
    const leftIdx = leftOcc.keyToIndex.get(`${name}\u00000`);
    const rightIdx = rightOcc.keyToIndex.get(`${name}\u00000`);
    if (leftIdx === undefined || rightIdx === undefined) continue;
    if (
      isColumnCopyable(left.columns[leftIdx]) &&
      isColumnCopyable(right.columns[rightIdx])
    ) {
      result.push(name);
    }
  }
  return result;
}

function buildAlignedColumns(
  left: ResultDiffSnapshot,
  right: ResultDiffSnapshot,
): ResultDiffColumn[] {
  const leftOcc = columnOccurrences(left.columns);
  const rightOcc = columnOccurrences(right.columns);
  const combined: Array<{ key: string; name: string; occurrence: number }> = [];
  const seen = new Set<string>();
  const maxCounts = new Map<string, number>();

  for (const entry of [...leftOcc.orderedKeys, ...rightOcc.orderedKeys]) {
    if (!seen.has(entry.key)) {
      seen.add(entry.key);
      combined.push(entry);
    }
    maxCounts.set(
      entry.name,
      Math.max(maxCounts.get(entry.name) ?? 0, entry.occurrence + 1),
    );
  }

  return combined.map(({ key, name, occurrence }) => {
    const leftIndex = leftOcc.keyToIndex.get(key) ?? null;
    const rightIndex = rightOcc.keyToIndex.get(key) ?? null;
    const leftAllowed =
      leftIndex === null || isColumnCopyable(left.columns[leftIndex]);
    const rightAllowed =
      rightIndex === null || isColumnCopyable(right.columns[rightIndex]);
    const comparable = leftAllowed && rightAllowed;
    const isDuplicated = (maxCounts.get(name) ?? 1) > 1;
    return {
      key,
      name,
      displayName: isDuplicated ? `${name} (${occurrence + 1})` : name,
      occurrence,
      leftIndex,
      rightIndex,
      comparable,
      excludedReason: comparable ? null : "masked",
    };
  });
}

function serializeKeyValue(value: QueryResultCellValue | undefined): string {
  if (value === null) return "null:";
  if (value === undefined) return "undef:";
  return `${typeof value}:${String(value)}`;
}

/**
 * Pure client-side diff over two bounded delivered query result snapshots
 * (`<= 500` rows each). Matches columns by `(name, occurrence)` so repeated
 * headers compare accurately, strictly excludes masked/blocked columns and
 * truncated cells, performs O(N) positional or unambiguous key-column
 * alignment, and never writes to browser storage.
 */
export function computeQueryResultDiff(
  left: ResultDiffSnapshot,
  right: ResultDiffSnapshot,
  options: { keyColumn?: string | null } = {},
): ResultDiffReport {
  const leftRows = left.rows.slice(0, MAX_RESULT_DIFF_ROWS);
  const rightRows = right.rows.slice(0, MAX_RESULT_DIFF_ROWS);
  const columns = buildAlignedColumns(left, right);
  const excludedColumnCount = columns.filter((col) => !col.comparable).length;

  const comparableKeys = getComparableKeyColumns(left, right);
  const resolvedKeyColumn =
    options.keyColumn && comparableKeys.includes(options.keyColumn)
      ? options.keyColumn
      : null;

  const pairs: Array<{
    key: string;
    rowLabel: string;
    leftRowIndex: number | null;
    rightRowIndex: number | null;
  }> = [];

  if (resolvedKeyColumn) {
    const keyColDesc = columns.find(
      (col) => col.name === resolvedKeyColumn && col.occurrence === 0,
    )!;
    const leftKeyIdx = keyColDesc.leftIndex!;
    const rightKeyIdx = keyColDesc.rightIndex!;

    const leftBuckets = new Map<string, number[]>();
    const leftTruncatedKeyIndices = new Set<number>();

    for (let li = 0; li < leftRows.length; li++) {
      if (isCellTruncatedAt(left, li, leftKeyIdx)) {
        leftTruncatedKeyIndices.add(li);
        continue;
      }
      const keyStr = serializeKeyValue(leftRows[li]?.[leftKeyIdx]);
      const bucket = leftBuckets.get(keyStr);
      if (bucket) {
        bucket.push(li);
      } else {
        leftBuckets.set(keyStr, [li]);
      }
    }

    const leftConsumed = new Set<number>();
    const rightBucketsConsumed = new Map<string, number>();

    for (let ri = 0; ri < rightRows.length; ri++) {
      const rightTruncated = isCellTruncatedAt(right, ri, rightKeyIdx);
      const rawKeyVal = rightRows[ri]?.[rightKeyIdx];
      if (rightTruncated) {
        pairs.push({
          key: `right-trunc-${ri}`,
          rowLabel: `#${ri + 1}`,
          leftRowIndex: null,
          rightRowIndex: ri,
        });
        continue;
      }
      const keyStr = serializeKeyValue(rawKeyVal);
      const bucket = leftBuckets.get(keyStr);
      const offset = rightBucketsConsumed.get(keyStr) ?? 0;
      if (bucket && offset < bucket.length) {
        const matchedLeftIdx = bucket[offset]!;
        rightBucketsConsumed.set(keyStr, offset + 1);
        leftConsumed.add(matchedLeftIdx);
        pairs.push({
          key: `key-${keyStr}-${offset}`,
          rowLabel: rawKeyVal === null ? "NULL" : String(rawKeyVal),
          leftRowIndex: matchedLeftIdx,
          rightRowIndex: ri,
        });
      } else {
        pairs.push({
          key: `right-only-${keyStr}-${ri}`,
          rowLabel: rawKeyVal === null ? "NULL" : String(rawKeyVal),
          leftRowIndex: null,
          rightRowIndex: ri,
        });
      }
    }

    for (let li = 0; li < leftRows.length; li++) {
      if (leftConsumed.has(li)) continue;
      const isTrunc = leftTruncatedKeyIndices.has(li);
      const rawKeyVal = isTrunc ? undefined : leftRows[li]?.[leftKeyIdx];
      pairs.push({
        key: `left-only-${li}`,
        rowLabel: isTrunc
          ? `#${li + 1}`
          : rawKeyVal === null
            ? "NULL"
            : String(rawKeyVal ?? `#${li + 1}`),
        leftRowIndex: li,
        rightRowIndex: null,
      });
    }
  } else {
    const maxLen = Math.max(leftRows.length, rightRows.length);
    for (let idx = 0; idx < maxLen; idx++) {
      pairs.push({
        key: `pos-${idx}`,
        rowLabel: `#${idx + 1}`,
        leftRowIndex: idx < leftRows.length ? idx : null,
        rightRowIndex: idx < rightRows.length ? idx : null,
      });
    }
  }

  let added = 0;
  let removed = 0;
  let modified = 0;
  let unchanged = 0;
  let hasExcludedTruncatedCells = false;

  const diffRows: ResultDiffRow[] = pairs.map((pair) => {
    const cells: ResultDiffCell[] = columns.map((col) => {
      if (!col.comparable) {
        return {
          status: "excluded",
          excludedReason: "masked",
          leftValue: undefined,
          rightValue: undefined,
        };
      }

      const hasLeftCell = pair.leftRowIndex !== null && col.leftIndex !== null;
      const hasRightCell =
        pair.rightRowIndex !== null && col.rightIndex !== null;

      const leftTrunc =
        hasLeftCell &&
        isCellTruncatedAt(left, pair.leftRowIndex!, col.leftIndex!);
      const rightTrunc =
        hasRightCell &&
        isCellTruncatedAt(right, pair.rightRowIndex!, col.rightIndex!);

      if (leftTrunc || rightTrunc) {
        hasExcludedTruncatedCells = true;
        return {
          status: "excluded",
          excludedReason: "truncated",
          leftValue: undefined,
          rightValue: undefined,
        };
      }

      const leftValue = hasLeftCell
        ? leftRows[pair.leftRowIndex!]?.[col.leftIndex!]
        : undefined;
      const rightValue = hasRightCell
        ? rightRows[pair.rightRowIndex!]?.[col.rightIndex!]
        : undefined;

      if (pair.leftRowIndex === null) {
        return {
          status: "added",
          excludedReason: null,
          leftValue: undefined,
          rightValue,
        };
      }
      if (pair.rightRowIndex === null) {
        return {
          status: "removed",
          excludedReason: null,
          leftValue,
          rightValue: undefined,
        };
      }
      if (Object.is(leftValue, rightValue)) {
        return {
          status: "unchanged",
          excludedReason: null,
          leftValue,
          rightValue,
        };
      }
      return {
        status: "modified",
        excludedReason: null,
        leftValue,
        rightValue,
      };
    });

    let rowStatus: ResultDiffRowStatus;
    if (pair.leftRowIndex === null) {
      rowStatus = "added";
      added += 1;
    } else if (pair.rightRowIndex === null) {
      rowStatus = "removed";
      removed += 1;
    } else if (cells.some((cell) => cell.status === "modified")) {
      rowStatus = "modified";
      modified += 1;
    } else {
      rowStatus = "unchanged";
      unchanged += 1;
    }

    return {
      key: pair.key,
      rowLabel: pair.rowLabel,
      status: rowStatus,
      marker: ROW_MARKERS[rowStatus],
      leftRowIndex: pair.leftRowIndex,
      rightRowIndex: pair.rightRowIndex,
      cells,
    };
  });

  return {
    alignment: resolvedKeyColumn ? "key" : "positional",
    keyColumn: resolvedKeyColumn,
    columns,
    rows: diffRows,
    summary: {
      added,
      removed,
      modified,
      unchanged,
      excludedColumnCount,
      hasExcludedTruncatedCells,
    },
  };
}
