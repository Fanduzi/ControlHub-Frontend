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
  deliveredTruncation,
  pageViewEnabled,
  nullMarkerLabel,
  scrollportWidth,
  freezeFirst,
}: {
  targetId?: number;
  columns: QueryExecuteResponse["columns"];
  columnNames: readonly string[];
  deliveredRows: QueryExecuteResponse["rows"];
  deliveredTruncation: readonly (readonly boolean[])[];
  pageViewEnabled: boolean;
  nullMarkerLabel: string;
  scrollportWidth: number;
  freezeFirst: boolean;
}) {
  const canPersistLayout =
    pageViewEnabled && typeof targetId === "number" && Number.isInteger(targetId) && targetId > 0;

  const [initialState] = useState(() => {
    const saved = canPersistLayout ? loadResultColumnLayout(targetId, columnNames) : null;
    const applied = applyPersistedColumnLayout(columnNames, saved, {
      defaultWidth: RESULT_COLUMN_DEFAULT_WIDTH,
      minWidth: RESULT_COLUMN_MIN_WIDTH,
      maxWidth: RESULT_COLUMN_MAX_WIDTH,
    });
    return {
      savedSnapshot:
        saved !== null
          ? {
              widths: [...applied.widths] as readonly number[],
              hiddenColumns: new Set(applied.hiddenColumns) as ReadonlySet<number>,
            }
          : null,
      widths: applied.widths,
      hiddenColumns: applied.hiddenColumns,
    };
  });

  const [savedSnapshot, setSavedSnapshot] = useState<{
    readonly widths: readonly number[];
    readonly hiddenColumns: ReadonlySet<number>;
  } | null>(() => initialState.savedSnapshot);
  const [manualHiddenColumns, setManualHiddenColumns] = useState<ReadonlySet<number>>(
    () => initialState.hiddenColumns,
  );
  const [hideAllNullActive, setHideAllNullActive] = useState(false);
  const [resultDataRef, setResultDataRef] = useState({ columns, deliveredRows });
  if (resultDataRef.columns !== columns || resultDataRef.deliveredRows !== deliveredRows) {
    setResultDataRef({ columns, deliveredRows });
    if (hideAllNullActive) setHideAllNullActive(false);
  }

  const allNullColumns = useMemo(
    () => (pageViewEnabled ? findAllNullHideableColumns(columns, deliveredRows, deliveredTruncation) : []),
    [pageViewEnabled, columns, deliveredRows, deliveredTruncation],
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

  const [columnWidths, setColumnWidths] = useState<number[]>(() => initialState.widths);
  const columnWidthsRef = useRef(columnWidths);
  columnWidthsRef.current = columnWidths;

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
  }

  function computeAutoFitWidth(
    column: number,
    sourceRows: QueryExecuteResponse["rows"] = deliveredRows,
    sourceTruncated: readonly (readonly boolean[])[] = deliveredTruncation,
  ): number {
    const maxWidth = column === frozenColumn ? frozenMaxWidth : RESULT_COLUMN_MAX_WIDTH;
    const values = sourceRows.map((row) => row[column] ?? null);
    const flags = sourceTruncated.map((row) => row[column] === true);
    return estimateAutoFitColumnWidth(
      columns[column]?.name ?? "",
      values,
      nullMarkerLabel,
      flags,
      RESULT_COLUMN_MIN_WIDTH,
      maxWidth,
    );
  }

  function autoFitColumn(
    column: number,
    sourceRows?: QueryExecuteResponse["rows"],
    sourceTruncated?: readonly (readonly boolean[])[],
  ) {
    const nextWidth = computeAutoFitWidth(column, sourceRows, sourceTruncated);
    const nextWidths = columnWidthsRef.current.map((width, index) =>
      index === column ? nextWidth : width,
    );
    setColumnWidths(nextWidths);
  }

  function autoFitVisibleColumns(
    sourceRows?: QueryExecuteResponse["rows"],
    sourceTruncated?: readonly (readonly boolean[])[],
  ) {
    const nextWidths = columnWidthsRef.current.map((width, index) =>
      hiddenColumns.has(index) ? width : computeAutoFitWidth(index, sourceRows, sourceTruncated),
    );
    setColumnWidths(nextWidths);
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
      const next = new Set(manualHiddenColumns);
      for (const nullIndex of toggleableAllNullColumns) {
        if (nullIndex !== index) next.add(nullIndex);
      }
      setManualHiddenColumns(next);
      setHideAllNullActive(false);
      return { changed: true, firstVisible: firstVisibleIndex(next) };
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
    if (hideableAllNullColumns.length === 0 || toggleableAllNullColumns.length === 0) {
      return { changed: false, nextHidden: hiddenColumns, firstVisible: firstVisibleIndex(hiddenColumns) };
    }
    setHideAllNullActive(true);
    const nextEffective = new Set(manualHiddenColumns);
    for (const index of toggleableAllNullColumns) {
      nextEffective.add(index);
    }
    return {
      changed: true,
      nextHidden: nextEffective,
      firstVisible: firstVisibleIndex(nextEffective),
    };
  }

  function showAllColumns(): void {
    setManualHiddenColumns(new Set());
    setHideAllNullActive(false);
  }

  function saveColumnLayout(): void {
    if (!canPersistLayout) return;
    const widthsToSave = [...columnWidthsRef.current];
    const hiddenToSave = new Set(hiddenColumns);
    if (hiddenToSave.size >= columns.length) {
      hiddenToSave.delete(0);
    }
    const hasChanges =
      hiddenToSave.size > 0 ||
      widthsToSave.some((width) => width !== RESULT_COLUMN_DEFAULT_WIDTH);
    saveResultColumnLayout(targetId, columnNames, {
      widths: widthsToSave,
      hiddenColumns: hiddenToSave,
      defaultWidth: RESULT_COLUMN_DEFAULT_WIDTH,
      minWidth: RESULT_COLUMN_MIN_WIDTH,
      maxWidth: RESULT_COLUMN_MAX_WIDTH,
    });
    if (hideAllNullActive) {
      setManualHiddenColumns(hiddenToSave);
      setHideAllNullActive(false);
    }
    setSavedSnapshot(
      hasChanges
        ? { widths: widthsToSave, hiddenColumns: hiddenToSave }
        : null,
    );
  }

  function resetColumnLayout(): void {
    setColumnWidths(columns.map(() => RESULT_COLUMN_DEFAULT_WIDTH));
    setManualHiddenColumns(new Set());
    setHideAllNullActive(false);
    setSavedSnapshot(null);
    if (canPersistLayout) {
      clearResultColumnLayout(targetId, columnNames);
    }
  }

  const hasCustomLayout =
    hiddenColumns.size > 0 ||
    columnWidths.some((width) => width !== RESULT_COLUMN_DEFAULT_WIDTH);
  const hasSavedLayout = savedSnapshot !== null;
  const isLayoutDirty = useMemo(() => {
    if (!savedSnapshot) {
      return hasCustomLayout;
    }
    if (savedSnapshot.hiddenColumns.size !== hiddenColumns.size) {
      return true;
    }
    for (const index of hiddenColumns) {
      if (!savedSnapshot.hiddenColumns.has(index)) {
        return true;
      }
    }
    return columnWidths.some((width, index) => width !== savedSnapshot.widths[index]);
  }, [savedSnapshot, hasCustomLayout, hiddenColumns, columnWidths]);

  return {
    initialFirstVisibleCol: firstVisibleIndex(initialState.hiddenColumns),
    canPersistLayout,
    hiddenColumns,
    visibleColumns,
    frozenColumn,
    hideableAllNullColumns,
    toggleableAllNullCount: toggleableAllNullColumns.length,
    hideAllNullActive,
    hasCustomLayout,
    hasSavedLayout,
    isLayoutDirty,
    displayedWidth,
    adjustColumnWidth,
    autoFitColumn,
    autoFitVisibleColumns,
    toggleColumn,
    toggleHideAllNull,
    hideAllNullColumns,
    showAllColumns,
    saveColumnLayout,
    resetColumnLayout,
  };
}
