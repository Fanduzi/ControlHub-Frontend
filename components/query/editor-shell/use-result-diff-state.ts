"use client";

import { useEffect, useMemo, useState } from "react";

import type { ResultDiffContext } from "@/components/query/result-table/result-diff-dialog";
import {
  scrubSnapshotForPin,
  type ResultDiffSnapshot,
} from "@/lib/query-result-diff";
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
 * Scrubs all masked/non-copyable and truncated cell values at pin time, never
 * writes to web storage, and clears the pinned snapshot on unmount, target
 * change, or closure of its source worksheet tab.
 */
export function useResultDiffState(
  worksheets: readonly Worksheet[],
  activeWorksheet: Worksheet,
): ResultDiffContext | undefined {
  const [pinnedEntry, setPinnedEntry] = useState<{
    targetId: number;
    sourceWorksheetId: string;
    snapshot: ResultDiffSnapshot;
  } | null>(null);

  const activeTargetId = activeWorksheet.targetResourceId;
  const activeWorksheetId = activeWorksheet.id;

  const openWorksheetIdsKey = worksheets.map((ws) => ws.id).join("\0");
  const openWorksheetIds = useMemo(
    () => new Set(openWorksheetIdsKey ? openWorksheetIdsKey.split("\0") : []),
    [openWorksheetIdsKey],
  );

  useEffect(() => {
    if (!pinnedEntry) return;
    if (
      pinnedEntry.targetId !== activeTargetId ||
      !openWorksheetIds.has(pinnedEntry.sourceWorksheetId)
    ) {
      setPinnedEntry(null);
    }
  }, [pinnedEntry, activeTargetId, openWorksheetIds]);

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
      if (ws.id === activeWorksheetId) continue;
      const snap = worksheetToDiffSnapshot(ws);
      if (snap) items.push(snap);
    }
    return items;
  }, [worksheets, activeWorksheetId]);

  const pinnedSnapshot =
    pinnedEntry &&
    pinnedEntry.targetId === activeTargetId &&
    openWorksheetIds.has(pinnedEntry.sourceWorksheetId)
      ? pinnedEntry.snapshot
      : null;

  return useMemo<ResultDiffContext | undefined>(() => {
    if (!currentSnapshot) return undefined;
    return {
      currentSnapshot,
      pinnedSnapshot,
      otherSnapshots,
      onPinSnapshot: (snapshot) =>
        setPinnedEntry({
          targetId: activeTargetId,
          sourceWorksheetId: activeWorksheetId,
          snapshot: scrubSnapshotForPin(snapshot),
        }),
      onClearPinnedSnapshot: () => setPinnedEntry(null),
    };
  }, [
    currentSnapshot,
    pinnedSnapshot,
    otherSnapshots,
    activeTargetId,
    activeWorksheetId,
  ]);
}
