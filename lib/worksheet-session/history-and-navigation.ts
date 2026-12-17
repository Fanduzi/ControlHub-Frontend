import { isAbortError, QueryExecuteError } from "@/services/query-executions";
import type {
  QueryExecutionCursorPage,
  QueryExecutionFilter,
  RelatedRecordNavigationRequest,
} from "@/types/query-execution";
import { queryExecutionRecordKey as recordKey } from "@/types/query-execution";

import { toRFC3339From, toRFC3339To } from "./state";
import type { NavAttempt, SessionRuntime } from "./types";

/**
 * One navigation intent = one attempt: target + source scope + FK + the
 * ordered local values + one key + one controller. An identical call while
 * the intent is in flight reuses it (never a second key, never a second
 * POST); a different intent supersedes — the old request is aborted under
 * its own key with a keyed state read-back, so the old SQL is never
 * pretended never to have run.
 */
export function navigateWorksheetRelated(
  rt: SessionRuntime,
  foreignKey: string,
  localValues: readonly string[],
): void {
  const worksheet = rt.getActive();
  const provenance = worksheet.previewProvenance;
  if (!provenance) return;
  const targetId = worksheet.targetResourceId;
  const worksheetId = worksheet.id;
  const pg = rt.isPostgres(targetId);
  const identity = JSON.stringify([
    targetId,
    provenance.database,
    provenance.schema ?? null,
    provenance.table,
    foreignKey,
    localValues,
  ]);
  if (rt.navInflight.get(worksheetId)?.identity === identity) return;
  rt.abortNavAttempt(worksheetId, true);

  const generation = worksheet.relatedRecords.generation + 1;
  const navId = rt.createId();
  const key = pg ? rt.createId() : null;
  const controller = new AbortController();
  const attempt: NavAttempt = {
    worksheetId,
    navId,
    identity,
    key,
    targetId,
    // The read-back scope is pinned at intent time — never re-read from the
    // current selectors, which the user may have switched since.
    database: pg ? provenance.database : null,
    controller,
  };
  rt.navInflight.set(worksheetId, attempt);
  rt.patch(worksheetId, { relatedRecords: { status: "loading", generation, foreignKey } });
  const request: RelatedRecordNavigationRequest = {
    source: {
      database: provenance.database,
      ...(provenance.schema !== undefined ? { schema: provenance.schema } : {}),
      object: provenance.table,
      kind: "table",
      foreignKey,
    },
    localValues: [...localValues],
    ...(key !== null ? { clientExecutionId: key } : {}),
  };
  void rt.ports
    .navigateRelated(targetId, request, { signal: controller.signal })
    .then(
      (response) => {
        const ws = rt.getWorksheet(worksheetId);
        if (
          !ws ||
          ws.targetResourceId !== targetId ||
          ws.relatedRecords.generation !== generation ||
          ws.previewProvenance?.statement !== provenance.statement
        ) {
          return;
        }
        // Fail closed on a context echo that mismatches the request binding —
        // the same guard applyPage applies to ordinary executions. PostgreSQL
        // related-record responses always echo context; its absence is a
        // mismatch.
        if (
          pg &&
          (!response.context ||
            response.context.database !== provenance.database ||
            (provenance.schema !== undefined && response.context.schema !== provenance.schema))
        ) {
          rt.patch(worksheetId, {
            relatedRecords: { status: "error", generation, code: "internal_error" },
          });
          return;
        }
        rt.patch(worksheetId, { relatedRecords: { status: "ready", generation, response } });
      },
      (error: unknown) => {
        const ws = rt.getWorksheet(worksheetId);
        if (!ws || ws.targetResourceId !== targetId || ws.relatedRecords.generation !== generation) {
          return;
        }
        if (isAbortError(error) || controller.signal.aborted) {
          // Superseded or closed navigation: the owning policy already
          // decided the outcome — never a synthesized error row.
          return;
        }
        const code = error instanceof QueryExecuteError ? error.code : ("internal_error" as const);
        rt.patch(worksheetId, { relatedRecords: { status: "error", generation, code } });
        if (code === "execution_already_exists" && attempt.key !== null) {
          // The backend already holds this exact keyed request: convert the
          // rejection into a keyed state read under the pinned identity —
          // never a re-POST, never a fresh key. A client_execution_id_conflict
          // instead stops right here as the explicit error above.
          rt.patch(worksheetId, {
            cancellation: {
              phase: "requested",
              key: attempt.key,
              database: attempt.database,
              reason: "duplicate_submission",
            },
          });
          void rt.probeExecutionState(
            worksheetId,
            null,
            targetId,
            attempt.database,
            attempt.key,
          );
        }
      },
    )
    .finally(() => {
      // Release only this attempt's registration — a newer intent may
      // already own the slot.
      if (rt.navInflight.get(worksheetId)?.navId === navId) {
        rt.navInflight.delete(worksheetId);
      }
    });
}

export function closeWorksheetRelatedRecords(rt: SessionRuntime): void {
  const worksheet = rt.getActive();
  // Closing the panel while a navigation is in flight is the defined
  // user-intent abort: the keyed attempt is read back under its own key.
  rt.abortNavAttempt(worksheet.id, true);
  rt.patch(worksheet.id, {
    relatedRecords: { status: "idle", generation: worksheet.relatedRecords.generation + 1 },
  });
}

function applyHistoryReplace(
  rt: SessionRuntime,
  worksheetId: string,
  targetId: number,
  generation: number,
  filters: QueryExecutionFilter,
  response: QueryExecutionCursorPage | null,
  status: "ready" | "error",
): void {
  const current = rt.getWorksheet(worksheetId);
  if (
    !current ||
    current.targetResourceId !== targetId ||
    current.history.generation !== generation ||
    current.history.filters.status !== filters.status ||
    current.history.filters.from !== filters.from ||
    current.history.filters.to !== filters.to
  ) {
    return;
  }
  if (status === "error") {
    rt.patch(worksheetId, {
      history: {
        ...current.history,
        replaceStatus: "error",
        replaceError: "historyLoadFailed",
        appendStatus: "idle",
        appendError: undefined,
        generation,
      },
    });
    return;
  }
  const seenIds = new Set<string>();
  const items = (response?.items ?? []).filter((item) => {
    const key = recordKey(item);
    if (seenIds.has(key)) return false;
    seenIds.add(key);
    return true;
  });
  rt.patch(worksheetId, {
    history: {
      ...current.history,
      replaceStatus: "ready",
      replaceError: undefined,
      items,
      nextCursor: response?.nextCursor ?? null,
      filters,
      appendStatus: "idle",
      appendError: undefined,
      boundTargetId: targetId,
      generation,
    },
  });
}

export async function refreshWorksheetHistory(
  rt: SessionRuntime,
  worksheetId?: string,
  requestedFilters?: QueryExecutionFilter,
): Promise<void> {
  const targetWorksheetId = worksheetId ?? rt.getActiveId();
  const worksheet = rt.getWorksheet(targetWorksheetId);
  if (!worksheet) return;
  const targetId = worksheet.targetResourceId;
  const nextGeneration = worksheet.history.generation + 1;
  const filters = requestedFilters ?? worksheet.history.filters;
  rt.patch(targetWorksheetId, {
    history: {
      ...worksheet.history,
      replaceStatus: "loading",
      replaceError: undefined,
      appendStatus: "idle",
      appendError: undefined,
      items: [],
      nextCursor: null,
      filters,
      pendingFilters: requestedFilters === undefined ? worksheet.history.pendingFilters : filters,
      selectedRecordId: null,
      boundTargetId: targetId,
      generation: nextGeneration,
    },
  });
  try {
    const response = await rt.ports.listExecutions(targetId, {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.from ? { from: toRFC3339From(filters.from) } : {}),
      ...(filters.to ? { to: toRFC3339To(filters.to) } : {}),
      ...(worksheet.history.boundDatabase ? { database: worksheet.history.boundDatabase } : {}),
      pageSize: 20,
    });
    applyHistoryReplace(rt, targetWorksheetId, targetId, nextGeneration, filters, response, "ready");
  } catch {
    applyHistoryReplace(rt, targetWorksheetId, targetId, nextGeneration, filters, null, "error");
  }
}

export async function loadMoreWorksheetHistory(
  rt: SessionRuntime,
  worksheetId?: string,
): Promise<void> {
  const targetWorksheetId = worksheetId ?? rt.getActiveId();
  const worksheet = rt.getWorksheet(targetWorksheetId);
  if (!worksheet) return;
  const targetId = worksheet.targetResourceId;
  const { nextCursor, filters, generation } = worksheet.history;
  if (!nextCursor || worksheet.history.appendStatus === "loading") return;
  rt.patch(targetWorksheetId, {
    history: { ...worksheet.history, appendStatus: "loading", appendError: undefined },
  });
  try {
    const response = await rt.ports.listExecutions(targetId, {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.from ? { from: toRFC3339From(filters.from) } : {}),
      ...(filters.to ? { to: toRFC3339To(filters.to) } : {}),
      ...(worksheet.history.boundDatabase ? { database: worksheet.history.boundDatabase } : {}),
      cursor: nextCursor,
      pageSize: 20,
    });
    const current = rt.getWorksheet(targetWorksheetId);
    if (
      !current ||
      current.targetResourceId !== targetId ||
      current.history.boundTargetId !== targetId ||
      current.history.generation !== generation ||
      current.history.filters.status !== filters.status ||
      current.history.filters.from !== filters.from ||
      current.history.filters.to !== filters.to
    ) {
      return;
    }
    const seenIds = new Set(current.history.items.map((item) => recordKey(item)));
    const newItems = response.items.filter((item) => {
      const key = recordKey(item);
      if (seenIds.has(key)) return false;
      seenIds.add(key);
      return true;
    });
    rt.patch(targetWorksheetId, {
      history: {
        ...current.history,
        items: [...current.history.items, ...newItems],
        nextCursor: response.nextCursor,
        appendStatus: "idle",
        appendError: undefined,
      },
    });
  } catch {
    const current = rt.getWorksheet(targetWorksheetId);
    if (
      !current ||
      current.targetResourceId !== targetId ||
      current.history.boundTargetId !== targetId ||
      current.history.generation !== generation
    ) {
      return;
    }
    rt.patch(targetWorksheetId, {
      history: { ...current.history, appendStatus: "error", appendError: "historyAppendFailed" },
    });
  }
}
