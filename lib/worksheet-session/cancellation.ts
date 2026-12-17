import { sleepOrAbort } from "./state";
import {
  PROBE_BACKOFF_MS,
  PROBE_TOTAL_BUDGET_MS,
  type CancellationOutcome,
  type ProbeAttempt,
  type SessionRuntime,
  type Worksheet,
} from "./types";

export function discardWorksheetBatch(rt: SessionRuntime, worksheetId: string): boolean {
  const batch = rt.getBatch();
  if (batch?.worksheetId !== worksheetId) return false;
  rt.setBatch(null);
  batch.controller.abort();
  if (rt.inflight.get(worksheetId)?.requestId === batch.state.id) {
    rt.inflight.delete(worksheetId);
  }
  const probe = rt.probes.get(worksheetId);
  if (probe?.requestId === batch.state.id) {
    rt.probes.delete(worksheetId);
    probe.controller.abort();
  }
  return true;
}

/**
 * Abort the worksheet's in-flight navigation attempt, if any. `readBack`
 * asks a keyed attempt for its server-side state under the pinned
 * key/database — used for user-intent aborts (supersede, panel close) so a
 * cancelled navigation is never pretended never to have run. Context
 * teardown aborts without it: the reset patch clears the cancellation
 * surface anyway.
 */
export function abortWorksheetNavAttempt(
  rt: SessionRuntime,
  worksheetId: string,
  readBack = false,
): void {
  const attempt = rt.navInflight.get(worksheetId);
  if (!attempt) return;
  rt.navInflight.delete(worksheetId);
  attempt.controller.abort();
  if (!readBack || attempt.key === null) return;
  const ws = rt.getWorksheet(worksheetId);
  if (!ws) return;
  rt.patch(worksheetId, {
    cancellation: { phase: "requested", key: attempt.key, database: attempt.database },
  });
  void probeWorksheetExecutionState(
    rt,
    worksheetId,
    null,
    attempt.targetId,
    attempt.database,
    attempt.key,
  );
}

/** Abort and forget every request a worksheet owns: run, navigation, probe. */
export function abortWorksheetInflight(rt: SessionRuntime, worksheetId: string): void {
  const inflight = rt.inflight.get(worksheetId);
  if (inflight) {
    rt.inflight.delete(worksheetId);
    inflight.controller.abort();
  }
  abortWorksheetNavAttempt(rt, worksheetId);
  const probe = rt.probes.get(worksheetId);
  if (probe) {
    rt.probes.delete(worksheetId);
    probe.controller.abort();
  }
}

/**
 * User cancel: abort the in-flight HTTP request, then read the attempt's
 * server-side state back through history using the same clientExecutionId.
 * Local abort alone never produces a "stopped" claim — only the bounded
 * probe's outcome is rendered.
 */
export function cancelActiveWorksheet(rt: SessionRuntime): void {
  const worksheet = rt.getActive();
  if (!worksheet.isExecuting) return;
  const inflight = rt.inflight.get(worksheet.id);
  if (!inflight) {
    const batch = rt.getBatch();
    if (batch?.worksheetId === worksheet.id && batch.state.phase === "running") {
      batch.controller.abort();
    }
    return;
  }
  if (worksheet.cancellation.phase !== "idle") return;
  if (inflight.key === null) {
    // Keyless attempts: the local abort ends the request; the
    // backend records its own terminal status and no keyed read-back exists.
    inflight.controller.abort();
    return;
  }
  rt.patch(worksheet.id, {
    cancellation: {
      phase: "requested",
      key: inflight.key,
      database: inflight.database,
    },
  });
  inflight.controller.abort();
  void probeWorksheetExecutionState(
    rt,
    worksheet.id,
    inflight.requestId,
    inflight.targetId,
    inflight.database,
    inflight.key,
  );
}

/**
 * Explicit user re-read of a resolved non-terminal cancellation outcome
 * (`running`/`unknown`). Re-probes only while the owning attempt still
 * owns the worksheet; otherwise a no-op — never a re-POST, never a new key.
 */
export function refreshActiveCancellation(rt: SessionRuntime): void {
  const worksheet = rt.getActive();
  const state = worksheet.cancellation;
  if (state.phase !== "resolved" || state.outcome.kind === "terminal") return;
  if (state.requestId !== null && worksheet.requestId !== state.requestId) return;
  rt.patch(worksheet.id, {
    cancellation: {
      phase: "requested",
      key: state.key,
      database: state.database,
      ...(state.reason ? { reason: state.reason } : {}),
    },
  });
  void probeWorksheetExecutionState(
    rt,
    worksheet.id,
    state.requestId,
    worksheet.targetResourceId,
    state.database,
    state.key,
  );
}

/** Abort every request the session still owns: unmount, logout, teardown. */
export function disposeSessionRequests(rt: SessionRuntime): void {
  const activeId = rt.getActiveId();
  if (discardWorksheetBatch(rt, activeId)) {
    rt.patch(activeId, { isExecuting: false, cancellation: { phase: "idle" } });
  }
  for (const worksheetId of new Set([
    ...rt.inflight.keys(),
    ...rt.navInflight.keys(),
    ...rt.probes.keys(),
  ])) {
    abortWorksheetInflight(rt, worksheetId);
  }
}

/**
 * Bounded backoff read-back of one keyed attempt, registered as an owned
 * resource of that attempt: context switches, close and dispose reach and
 * abort a pending read, and a newer probe replaces (aborts) an older one.
 * Backoff waits, the in-flight GET and finalization share one total
 * deadline — a hanging read consumes the window and resolves `unknown`,
 * never a "stopped" claim. Late results patch only the owning attempt; a
 * retargeted/closed worksheet or a superseded identity resolves `unknown`
 * rather than leaving `requested` stuck.
 */
export async function probeWorksheetExecutionState(
  rt: SessionRuntime,
  worksheetId: string,
  requestId: string | null,
  targetId: number,
  database: string | null,
  key: string,
): Promise<void> {
  const controller = new AbortController();
  const registration: ProbeAttempt = { worksheetId, requestId, key, controller };
  rt.probes.get(worksheetId)?.controller.abort();
  rt.probes.set(worksheetId, registration);

  const deadline = Date.now() + PROBE_TOTAL_BUDGET_MS;
  // One timer = the whole window: backoff waits, the in-flight GET and the
  // finalization share it. When it fires the controller aborts, so a hanging
  // read consumes the remaining budget and the probe resolves `unknown`.
  let deadlineFired = false;
  const deadlineTimer = setTimeout(() => {
    deadlineFired = true;
    controller.abort();
  }, Math.max(0, deadline - Date.now()));
  const owns = (ws: Worksheet | undefined): boolean =>
    !!ws &&
    (requestId === null || ws.requestId === requestId) &&
    ws.cancellation.phase === "requested" &&
    ws.cancellation.key === key;
  const resolveOutcome = (outcome: CancellationOutcome): void => {
    const ws = rt.getWorksheet(worksheetId);
    const reason =
      ws && ws.cancellation.phase === "requested"
        ? ws.cancellation.reason
        : undefined;
    if (!owns(ws)) {
      // Ownership drifted while the phase is still keyed to this probe
      // (e.g. the requestId moved): resolve unknown rather than leave the
      // cancel surface stuck on "requested" forever.
      if (ws && ws.cancellation.phase === "requested" && ws.cancellation.key === key) {
        rt.patch(worksheetId, {
          cancellation: {
            phase: "resolved",
            key,
            database,
            requestId,
            outcome: { kind: "unknown" },
            ...(reason ? { reason } : {}),
          },
        });
      }
      return;
    }
    rt.patch(worksheetId, {
      cancellation: {
        phase: "resolved",
        key,
        database,
        requestId,
        outcome,
        ...(reason ? { reason } : {}),
      },
    });
  };

  let outcome: CancellationOutcome = { kind: "unknown" };
  try {
    for (const backoff of PROBE_BACKOFF_MS) {
      const budget = deadline - Date.now();
      if (budget <= 0) break;
      if (backoff > 0) {
        try {
          await sleepOrAbort(Math.min(backoff, budget), controller.signal);
        } catch {
          // The shared deadline may abort the wait (resolve below); an owner
          // abort (teardown, newer probe) leaves silently. A killed wait
          // loses no observation — the last completed read still stands.
          if (deadlineFired) break;
          return;
        }
      }
      const ws = rt.getWorksheet(worksheetId);
      if (!owns(ws)) {
        resolveOutcome(outcome);
        return;
      }
      if (deadline - Date.now() <= 0) break;
      try {
        const page = await rt.ports.listExecutions(targetId, {
          ...(database ? { database } : {}),
          clientExecutionId: key,
          pageSize: 5,
          // The remaining budget, not a fresh per-poll budget: the shared
          // deadline aborts a hanging read and the probe resolves `unknown`
          // instead of pretending a bounded window existed.
          signal: controller.signal,
        });
        const record = page.items.find((item) => item.clientExecutionId === key);
        if (record?.kind === "execution") {
          outcome = {
            kind: "terminal",
            status: record.status,
            remoteState: record.remoteState ?? null,
          };
          break;
        }
        // A still-running claim (or nothing yet): keep polling inside the
        // shared window — a late `running` never overwrites a terminal row
        // because terminal exits the loop immediately.
        outcome =
          record?.kind === "claim" && record.status === "running"
            ? { kind: "running" }
            : { kind: "unknown" };
      } catch {
        if (controller.signal.aborted) {
          if (deadlineFired) {
            // The in-flight read was killed by the shared deadline and
            // produced no current state: an earlier `running` is stale and
            // must not be reused as this round's conclusion.
            outcome = { kind: "unknown" };
            break;
          }
          return;
        }
        // Transport/read failure: keep polling while budget remains.
        outcome = { kind: "unknown" };
      }
    }
    resolveOutcome(outcome);
  } finally {
    // Release only this probe's registration and timer — a newer attempt's
    // probe already in the slot is not ours to remove.
    clearTimeout(deadlineTimer);
    if (rt.probes.get(worksheetId) === registration) {
      rt.probes.delete(worksheetId);
    }
    controller.abort();
  }
}
