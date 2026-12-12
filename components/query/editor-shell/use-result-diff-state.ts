"use client";

import { useEffect, useMemo, useState } from "react";

import type { ResultDiffContext } from "@/components/query/result-table/result-diff-dialog";
import type { ResultDiffSnapshot } from "@/lib/query-result-diff";
import { normalizeExecuteResponse } from "@/lib/query-result-envelope";
import type { Worksheet } from "@/lib/worksheet-session";

function worksheetToDiffSnapshot(ws: Worksheet): ResultDiffSnapshot | null {
  if (!ws.result) return null;
  const normalized = normalizeExecuteResponse(ws.result);
  if (!normalized.ok) return null;
  const safe = normalized.response;
  return {
    id: `${ws.id}:${safe.executionId}`,
    label: ws.name,
    columns: safe.columns,
    rows: safe.rows,
    cellTruncated: safe.cellTruncated,
  };
}

/**
 * Ephemeral in-memory result snapshot state for Side-by-Side Result Diff.
 * Never persists delivered row values to localStorage or sessionStorage, and
 * clears the pinned snapshot whenever the active target changes or on unmount.
 */
export function useResultDiffState(
  worksheets: readonly Worksheet[],
  activeWorksheet: Worksheet,
): ResultDiffContext | undefined {
  const [pinnedEntry, setPinnedEntry] = useState<{
    targetId: number;
    snapshot: ResultDiffSnapshot;
  } | null>(null);

  const activeTargetId = activeWorksheet.targetResourceId;

  useEffect(() => {
    setPinnedEntry((current) =>
      current && current.targetId !== activeTargetId ? null : current,
    );
  }, [activeTargetId]);

  useEffect(() => {
    return () => {
      setPinnedEntry(null);
    };
  }, []);

  const currentSnapshot = useMemo(
    () => worksheetToDiffSnapshot(activeWorksheet),
    [activeWorksheet],
  );

  const otherSnapshots = useMemo(() => {
    const items: ResultDiffSnapshot[] = [];
    for (const ws of worksheets) {
      if (ws.id === activeWorksheet.id) continue;
      const snap = worksheetToDiffSnapshot(ws);
      if (snap) items.push(snap);
    }
    return items;
  }, [worksheets, activeWorksheet.id]);

  const pinnedSnapshot =
    pinnedEntry && pinnedEntry.targetId === activeTargetId
      ? pinnedEntry.snapshot
      : null;

  return useMemo<ResultDiffContext | undefined>(() => {
    if (!currentSnapshot) return undefined;
    return {
      currentSnapshot,
      pinnedSnapshot,
      otherSnapshots,
      onPinSnapshot: (snapshot) =>
        setPinnedEntry({ targetId: activeTargetId, snapshot }),
      onClearPinnedSnapshot: () => setPinnedEntry(null),
    };
  }, [currentSnapshot, pinnedSnapshot, otherSnapshots, activeTargetId]);
}
