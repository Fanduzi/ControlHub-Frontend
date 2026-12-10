"use client";

import { useMemo, useRef, useState } from "react";

import {
  applyPersistedColumnLayout,
  clearResultColumnLayout,
  loadResultColumnLayout,
  saveResultColumnLayout,
} from "@/lib/query-result-column-layout";
import {
  estimateAutoFitColumnWidth,
  findAllNullHideableColumns,
} from "@/lib/query-result-page-view";
import type { QueryExecuteResponse } from "@/types/query-execution";
import {
  RESULT_COLUMN_DEFAULT_WIDTH,
  RESULT_COLUMN_MAX_WIDTH,
  RESULT_COLUMN_MIN_WIDTH,
} from "./result-helpers";

export function useResultColumnLayout({
  targetId,
  columns,
  columnNames,
  deliveredRows,
  rows,
  cellTruncated,
  pageViewEnabled,
  nullMarkerLabel,
  scrollportWidth,
  freezeFirst,
}: {
  targetId?: number;
  columns: QueryExecuteResponse["columns"];
  columnNames: readonly string[];
  deliveredRows: QueryExecuteResponse["rows"];
  rows: QueryExecuteResponse["rows"];
  cellTruncated: readonly (readonly boolean[])[];
  pageViewEnabled: boolean;
  nullMarkerLabel: string;
  scrollportWidth: number;
  freezeFirst: boolean;
}) {
  const canPersistLayout =
    pageViewEnabled && typeof targetId === "number" && Number.isInteger(targetId) && targetId > 0;

  const [initialLayout] = useState(() => {
    const saved = canPersistLayout ? loadResultColumnLayout(targetId, columnNames) : null;
    return applyPersistedColumnLayout(columnNames, saved, {
      defaultWidth: RESULT_COLUMN_DEFAULT_WIDTH,
      minWidth: RESULT_COLUMN_MIN_WIDTH,
      maxWidth: RESULT_COLUMN_MAX_WIDTH,
    });
  });

  const [manualHiddenColumns, setManualHiddenColumns] = useState<ReadonlySet<number>>(
    () => initialLayout.hiddenColumns,
  );
  const [hideAllNullActive, setHideAllNullActive] = useState(false);
  const [resultDataRef, setResultDataRef] = useState({ columns, deliveredRows });
  if (resultDataRef.columns !== columns || resultDataRef.deliveredRows !== deliveredRows) {
    setResultDataRef({ columns, deliveredRows });
    if (hideAllNullActive) setHideAllNullActive(false);
  }

  const allNullColumns = useMemo(
    () => (pageViewEnabled ? findAllNullHideableColumns(columns, rows, cellTruncated) : []),
    [pageViewEnabled, columns, rows, cellTruncated],
  );
  const manualVisibleCount = columns.length - manualHiddenColumns.size;
  const candidateToggleAllNull = allNullColumns.filter((index) => !manualHiddenColumns.has(index));
  const toggleableAllNullColumns =
    candidateToggleAllNull.length >= manualVisibleCount
      ? candidateToggleAllNull.slice(1)
      : candidateToggleAllNull;

  const hiddenColumns = useMemo<ReadonlySet<number>>(() => {
    if (!hideAllNullActive || toggleableAllNullColumns.length === 0) {
      return manualHiddenColumns;
    }
    const merged = new Set(manualHiddenColumns);
    for (const index of toggleableAllNullColumns) {
      merged.add(index);
    }
    return merged;
  }, [hideAllNullActive, manualHiddenColumns, toggleableAllNullColumns]);

  const visibleColumns = columns.flatMap((_, index) => (hiddenColumns.has(index) ? [] : [index]));
  const frozenColumn = freezeFirst ? visibleColumns[0] : undefined;
  const visibleAllNull = allNullColumns.filter((index) => !hiddenColumns.has(index));
  const hideableAllNullColumns =
    visibleAllNull.length >= visibleColumns.length ? visibleAllNull.slice(1) : visibleAllNull;

  const [columnWidths, setColumnWidths] = useState<number[]>(() => initialLayout.widths);
  const columnWidthsRef = useRef(columnWidths);
  columnWidthsRef.current = columnWidths;
  const manualHiddenRef = useRef(manualHiddenColumns);
  manualHiddenRef.current = manualHiddenColumns;

  function persistLayout(nextWidths: readonly number[], nextHidden: ReadonlySet<number>) {
    if (!canPersistLayout) return;
    saveResultColumnLayout(targetId, columnNames, {
      widths: nextWidths,
      hiddenColumns: nextHidden,
      defaultWidth: RESULT_COLUMN_DEFAULT_WIDTH,
      minWidth: RESULT_COLUMN_MIN_WIDTH,
      maxWidth: RESULT_COLUMN_MAX_WIDTH,
    });
  }

  const frozenMaxWidth =
    visibleColumns.length > 1 && scrollportWidth > 0
      ? Math.min(
          RESULT_COLUMN_MAX_WIDTH,
          Math.max(RESULT_COLUMN_MIN_WIDTH, scrollportWidth - RESULT_COLUMN_MIN_WIDTH),
        )
      : RESULT_COLUMN_MAX_WIDTH;

  function displayedWidth(index: number) {
    return Math.min(
      columnWidths[index]!,
      index === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH,
    );
  }

  function adjustColumnWidth(column: number, delta: number, startWidth?: number) {
    const maxWidth = column === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH;
    const nextWidths = columnWidthsRef.current.map((width, index) =>
      index === column
        ? Math.min(
            maxWidth,
            Math.max(RESULT_COLUMN_MIN_WIDTH, (startWidth ?? Math.min(width, maxWidth)) + delta),
          )
        : width,
    );
    setColumnWidths(nextWidths);
    persistLayout(nextWidths, manualHiddenRef.current);
  }

  function computeAutoFitWidth(column: number): number {
    const maxWidth = column === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH;
    const values = rows.map((row) => row[column] ?? null);
    const flags = cellTruncated.map((row) => row[column] === true);
    return estimateAutoFitColumnWidth(
      columns[column]?.name ?? "",
      values,
      nullMarkerLabel,
      flags,
      RESULT_COLUMN_MIN_WIDTH,
      maxWidth,
    );
  }

  function autoFitColumn(column: number) {
    const nextWidth = computeAutoFitWidth(column);
    const nextWidths = columnWidthsRef.current.map((width, index) =>
      index === column ? nextWidth : width,
    );
    setColumnWidths(nextWidths);
    persistLayout(nextWidths, manualHiddenRef.current);
  }

  function autoFitVisibleColumns() {
    const nextWidths = columnWidthsRef.current.map((width, index) =>
      hiddenColumns.has(index) ? width : computeAutoFitWidth(index),
    );
    setColumnWidths(nextWidths);
    persistLayout(nextWidths, manualHiddenRef.current);
  }

  function firstVisibleIndex(hidden: ReadonlySet<number>): number {
    const found = columns.findIndex((_, index) => !hidden.has(index));
    return found === -1 ? 0 : found;
  }

  function toggleColumn(index: number): {
    changed: boolean;
    hiddenColumn?: number;
    firstVisible: number;
  } {
    if (hideAllNullActive && !manualHiddenColumns.has(index) && hiddenColumns.has(index)) {
      setHideAllNullActive(false);
      return { changed: true, firstVisible: firstVisibleIndex(manualHiddenColumns) };
    }
    const next = new Set(manualHiddenColumns);
    let newlyHidden: number | undefined;
    if (!next.delete(index)) {
      if (visibleColumns.length === 1) {
        return { changed: false, firstVisible: firstVisibleIndex(hiddenColumns) };
      }
      next.add(index);
      newlyHidden = index;
    }
    setManualHiddenColumns(next);
    persistLayout(columnWidthsRef.current, next);
    return { changed: true, hiddenColumn: newlyHidden, firstVisible: firstVisibleIndex(next) };
  }

  function toggleHideAllNull(): {
    changed: boolean;
    nextHidden: ReadonlySet<number>;
    firstVisible: number;
  } {
    if (toggleableAllNullColumns.length === 0) {
      return { changed: false, nextHidden: hiddenColumns, firstVisible: firstVisibleIndex(hiddenColumns) };
    }
    const nextActive = !hideAllNullActive;
    setHideAllNullActive(nextActive);
    const nextEffective = new Set(manualHiddenColumns);
    if (nextActive) {
      for (const index of toggleableAllNullColumns) {
        nextEffective.add(index);
      }
    }
    return {
      changed: true,
      nextHidden: nextEffective,
      firstVisible: firstVisibleIndex(nextEffective),
    };
  }

  function hideAllNullColumns(): {
    changed: boolean;
    nextHidden: ReadonlySet<number>;
    firstVisible: number;
  } {
    if (hideableAllNullColumns.length === 0) {
      return { changed: false, nextHidden: hiddenColumns, firstVisible: firstVisibleIndex(hiddenColumns) };
    }
    const next = new Set(manualHiddenColumns);
    for (const index of hideableAllNullColumns) {
      next.add(index);
    }
    setManualHiddenColumns(next);
    persistLayout(columnWidthsRef.current, next);
    return { changed: true, nextHidden: next, firstVisible: firstVisibleIndex(next) };
  }

  function showAllColumns(): void {
    const empty = new Set<number>();
    setManualHiddenColumns(empty);
    setHideAllNullActive(false);
    persistLayout(columnWidthsRef.current, empty);
  }

  function resetColumnLayout(): void {
    setColumnWidths(columns.map(() => RESULT_COLUMN_DEFAULT_WIDTH));
    setManualHiddenColumns(new Set());
    setHideAllNullActive(false);
    if (canPersistLayout) {
      clearResultColumnLayout(targetId, columnNames);
    }
  }

  const hasCustomLayout =
    manualHiddenColumns.size > 0 ||
    hideAllNullActive ||
    columnWidths.some((width) => width !== RESULT_COLUMN_DEFAULT_WIDTH);

  return {
    initialFirstVisibleCol: firstVisibleIndex(initialLayout.hiddenColumns),
    hiddenColumns,
    visibleColumns,
    frozenColumn,
    hideableAllNullColumns,
    toggleableAllNullCount: toggleableAllNullColumns.length,
    hideAllNullActive,
    hasCustomLayout,
    displayedWidth,
    adjustColumnWidth,
    autoFitColumn,
    autoFitVisibleColumns,
    toggleColumn,
    toggleHideAllNull,
    hideAllNullColumns,
    showAllColumns,
    resetColumnLayout,
  };
}
