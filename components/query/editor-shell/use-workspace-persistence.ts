"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { WorksheetSession } from "@/lib/worksheet-session";
import { ApiError } from "@/services/api-client";
import { QueryExecuteError, isAbortError } from "@/services/query-executions";
import { getQueryWorkspace, putQueryWorkspace } from "@/services/query-workspace";
import type { QueryTarget } from "@/types/query-target";
import type { QueryWorkspaceWorksheet } from "@/types/query-workspace";
import { serializeWorkspaceWorksheets } from "./helpers";

export function useWorkspacePersistence({
  session,
  activeTarget,
  explicitActiveTarget,
}: {
  session: WorksheetSession;
  activeTarget: QueryTarget;
  explicitActiveTarget: boolean;
}) {
  const [workspaceVersion, setWorkspaceVersion] = useState<number | null>(null);
  const [workspaceProblem, setWorkspaceProblem] = useState<"load" | "save" | null>(null);
  const [workspaceConflict, setWorkspaceConflict] = useState(false);

  // Copilot drafts must never land in pre-hydration state a later GET would discard.
  const workspaceHydrated = workspaceVersion !== null || workspaceProblem === "load";
  const workspaceHydratedRef = useRef(workspaceHydrated);
  workspaceHydratedRef.current = workspaceHydrated;

  const savedWorkspaceSignatureRef = useRef<string | null>(null);
  const workspaceSaveInFlightRef = useRef(false);
  const queuedWorkspaceSaveRef = useRef<{
    signature: string;
    worksheets: readonly QueryWorkspaceWorksheet[];
  } | null>(null);
  const localWorkspaceChangedRef = useRef(false);
  const activeTargetRef = useRef(activeTarget);
  activeTargetRef.current = activeTarget;

  // Whether THIS mount was a deep link is fixed at mount time: the URL's
  // targetId param later flips on user-driven target switches (router.replace
  // re-renders the server page), which must not re-arm deep-link hydration.
  const explicitActiveTargetRef = useRef(explicitActiveTarget);

  const workspaceWorksheets = session.persistedSnapshot();
  const workspaceWorksheetsRef = useRef(workspaceWorksheets);
  workspaceWorksheetsRef.current = workspaceWorksheets;
  const workspaceSignature = serializeWorkspaceWorksheets(workspaceWorksheets);

  // Authoritative workspace version: the server only ever increases the OCC
  // version, so a late GET response or a stale debounce closure must never move
  // it backwards — a regressed version is how self-inflicted 409s happen.
  const workspaceVersionRef = useRef<number | null>(null);
  // Only the newest load may publish its snapshot: an older GET settling late
  // would clear a conflict raised by a newer Retry and let autosave overwrite it.
  const loadWorkspaceSeqRef = useRef(0);
  const latestWorkspaceSignatureRef = useRef(workspaceSignature);
  latestWorkspaceSignatureRef.current = workspaceSignature;

  const persistAliveRef = useRef(true);
  const persistAbortRef = useRef<AbortController | null>(null);

  const applyWorkspaceVersion = useCallback((version: number | null) => {
    if (version === null) {
      workspaceVersionRef.current = null;
      setWorkspaceVersion(null);
      return;
    }
    const next = Math.max(workspaceVersionRef.current ?? 0, version);
    workspaceVersionRef.current = next;
    setWorkspaceVersion(next);
  }, []);

  const loadWorkspace = useCallback(
    async (replaceEmpty = false) => {
      const loadSeq = ++loadWorkspaceSeqRef.current;
      try {
        const workspace = await getQueryWorkspace();
        if (!persistAliveRef.current || loadSeq !== loadWorkspaceSeqRef.current) return;
        if (!replaceEmpty && workspace.worksheets.length > 0 && localWorkspaceChangedRef.current) {
          applyWorkspaceVersion(workspace.version);
          setWorkspaceProblem(null);
          setWorkspaceConflict(true);
          return;
        }
        if (workspace.worksheets.length > 0 || replaceEmpty) {
          session.hydrate(
            workspace.worksheets,
            activeTargetRef.current.resourceId,
            explicitActiveTargetRef.current,
          );
          savedWorkspaceSignatureRef.current = serializeWorkspaceWorksheets(
            session.persistedSnapshot(),
          );
          // No restored worksheet binds the deep-linked target: open a fresh one
          // so the explicit pin survives instead of snapping to items[0]'s target.
          if (
            explicitActiveTargetRef.current &&
            session.active.targetResourceId !== activeTargetRef.current.resourceId
          ) {
            session.add(activeTargetRef.current.resourceId);
          }
        } else {
          savedWorkspaceSignatureRef.current = serializeWorkspaceWorksheets(workspace.worksheets);
        }
        applyWorkspaceVersion(workspace.version);
        setWorkspaceProblem(null);
        setWorkspaceConflict(false);
        localWorkspaceChangedRef.current = false;
      } catch {
        if (!persistAliveRef.current || loadSeq !== loadWorkspaceSeqRef.current) return;
        setWorkspaceProblem("load");
      }
    },
    [session, applyWorkspaceVersion],
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    persistAliveRef.current = true;
    const controller = new AbortController();
    persistAbortRef.current = controller;
    return () => {
      persistAliveRef.current = false;
      queuedWorkspaceSaveRef.current = null;
      // Do not abort an in-flight save: the request may already have committed
      // server-side, and dropping the response desyncs the OCC version. Let it
      // settle; persistAliveRef already suppresses state writes on the dead
      // component, and a committed snapshot is the user's own work.
      persistAbortRef.current = null;
      workspaceSaveInFlightRef.current = false;
    };
  }, []);

  // Unmount/logout: release every request the session still owns — in-flight
  // executions, navigation attempts, and pending cancellation probes.
  useEffect(
    () => () => {
      loadWorkspaceSeqRef.current += 1;
      session.dispose();
    },
    [session],
  );

  // A failed persist may still have committed server-side (a dropped response
  // does not roll back the write), and a stale-version 409 tells us the server
  // moved ahead. Re-read the authoritative workspace and reconcile: adopt the
  // server version when our attempted snapshot (or the current local one) is
  // what the server already stores; let the signature effect resend with a
  // fresh version when the server still holds our last save; only surface the
  // conflict UX when the server content is genuinely foreign.
  const reconcileWorkspaceSaveFailure = useCallback(
    async (attemptedSignature: string) => {
      try {
        const workspace = await getQueryWorkspace();
        if (!persistAliveRef.current) return;
        const serverSignature = serializeWorkspaceWorksheets(workspace.worksheets);
        if (
          serverSignature === attemptedSignature ||
          serverSignature === latestWorkspaceSignatureRef.current ||
          serverSignature === savedWorkspaceSignatureRef.current
        ) {
          applyWorkspaceVersion(workspace.version);
          savedWorkspaceSignatureRef.current = serverSignature;
          setWorkspaceProblem(null);
          return;
        }
        // Foreign server content: keep our version stale so any already-
        // scheduled send still 409s instead of overwriting another writer.
        setWorkspaceConflict(true);
      } catch {
        if (persistAliveRef.current) setWorkspaceProblem("save");
      }
    },
    [applyWorkspaceVersion],
  );

  const saveWorkspace = useCallback(
    function persistWorkspace(
      signature: string,
      snapshot: readonly QueryWorkspaceWorksheet[],
    ): void {
      if (!persistAliveRef.current) return;
      const version = workspaceVersionRef.current;
      if (version === null) return;
      if (workspaceSaveInFlightRef.current) {
        queuedWorkspaceSaveRef.current = { signature, worksheets: snapshot };
        return;
      }

      workspaceSaveInFlightRef.current = true;
      void putQueryWorkspace(version, snapshot, persistAbortRef.current?.signal).then(
        (workspace) => {
          // The backend re-reads the workspace after committing, so this response
          // can carry another tab's newer snapshot. Never adopt its OCC version
          // then: a later save against it would overwrite that writer.
          const serverSignature = serializeWorkspaceWorksheets(workspace.worksheets);
          if (serverSignature !== signature) {
            queuedWorkspaceSaveRef.current = null;
            workspaceSaveInFlightRef.current = false;
            if (!persistAliveRef.current) return;
            setWorkspaceConflict(true);
            setWorkspaceProblem(null);
            return;
          }
          if (!persistAliveRef.current) {
            workspaceSaveInFlightRef.current = false;
            queuedWorkspaceSaveRef.current = null;
            return;
          }
          savedWorkspaceSignatureRef.current = signature;
          applyWorkspaceVersion(workspace.version);
          setWorkspaceProblem(null);

          const queued = queuedWorkspaceSaveRef.current;
          queuedWorkspaceSaveRef.current = null;
          workspaceSaveInFlightRef.current = false;
          if (queued && queued.signature !== signature) {
            persistWorkspace(queued.signature, queued.worksheets);
          }
        },
        (error: unknown) => {
          queuedWorkspaceSaveRef.current = null;
          workspaceSaveInFlightRef.current = false;
          if (!persistAliveRef.current) return;
          // A re-read can only help when the outcome is genuinely unknown (a
          // dropped response or a 409). An aborted save was deliberately torn
          // down, and a 401 means the session is gone: the reconcile GET would
          // be a second unauthenticated request failing identically, which the
          // logout race surfaces as a stray 401 before navigation finishes.
          if (isAbortError(error)) return;
          if (
            (error instanceof ApiError || error instanceof QueryExecuteError) &&
            error.status === 401
          ) {
            return;
          }
          void reconcileWorkspaceSaveFailure(signature);
        },
      );
    },
    [applyWorkspaceVersion, reconcileWorkspaceSaveFailure],
  );

  useEffect(() => {
    if (
      workspaceVersion === null ||
      workspaceProblem !== null ||
      workspaceConflict ||
      savedWorkspaceSignatureRef.current === workspaceSignature
    )
      return;

    const timer = window.setTimeout(() => {
      saveWorkspace(workspaceSignature, workspaceWorksheetsRef.current);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [saveWorkspace, workspaceConflict, workspaceProblem, workspaceSignature, workspaceVersion]);

  const markLocalWorkspaceChanged = useCallback(() => {
    localWorkspaceChangedRef.current = true;
  }, []);

  return {
    workspaceVersion,
    workspaceProblem,
    setWorkspaceProblem,
    workspaceConflict,
    workspaceHydrated,
    workspaceHydratedRef,
    persistAliveRef,
    markLocalWorkspaceChanged,
    loadWorkspace,
  };
}
