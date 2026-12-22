"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import {
  getWorkspaceForPathname,
  type ConsoleWorkspaceId,
} from "@/lib/navigation";

export const SIDEBAR_WORKSPACE_STORAGE_KEY = "controlhub.sidebar.workspace.v1";
export const DEFAULT_CONSOLE_WORKSPACE: ConsoleWorkspaceId = "database";

type WorkspaceStoreSnapshot = Readonly<{
  workspace: ConsoleWorkspaceId;
  syncedPathname: string | null;
}>;

const SERVER_SNAPSHOT: WorkspaceStoreSnapshot = Object.freeze({
  workspace: DEFAULT_CONSOLE_WORKSPACE,
  syncedPathname: null,
});

const listeners = new Set<() => void>();

let cachedRaw: string | null | undefined = undefined;
let cachedWorkspace: ConsoleWorkspaceId = DEFAULT_CONSOLE_WORKSPACE;
let fallbackWorkspace: ConsoleWorkspaceId = DEFAULT_CONSOLE_WORKSPACE;
let preferFallback = false;
let syncedPathname: string | null = null;
let cachedSnapshot: WorkspaceStoreSnapshot = SERVER_SNAPSHOT;

function parseWorkspace(raw: string | null): ConsoleWorkspaceId {
  if (raw === "database" || raw === "sre") {
    return raw;
  }
  return DEFAULT_CONSOLE_WORKSPACE;
}

function resolveSnapshot(
  workspace: ConsoleWorkspaceId,
  nextSyncedPathname: string | null,
): WorkspaceStoreSnapshot {
  if (
    cachedSnapshot.workspace === workspace &&
    cachedSnapshot.syncedPathname === nextSyncedPathname
  ) {
    return cachedSnapshot;
  }
  cachedSnapshot = Object.freeze({
    workspace,
    syncedPathname: nextSyncedPathname,
  });
  return cachedSnapshot;
}

function getSnapshot(): WorkspaceStoreSnapshot {
  if (preferFallback) {
    return resolveSnapshot(fallbackWorkspace, syncedPathname);
  }
  try {
    const raw = localStorage.getItem(SIDEBAR_WORKSPACE_STORAGE_KEY);
    if (raw !== cachedRaw) {
      const wasPopulated = cachedRaw !== undefined && cachedRaw !== null;
      cachedRaw = raw;
      cachedWorkspace = parseWorkspace(raw);
      if (raw === null && wasPopulated) {
        syncedPathname = null;
      }
    }
    return resolveSnapshot(cachedWorkspace, syncedPathname);
  } catch {
    return resolveSnapshot(fallbackWorkspace, syncedPathname);
  }
}

function getServerSnapshot(): WorkspaceStoreSnapshot {
  return SERVER_SNAPSHOT;
}

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  if (typeof window !== "undefined") {
    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === SIDEBAR_WORKSPACE_STORAGE_KEY
      ) {
        cachedRaw = undefined;
        preferFallback = false;
        listener();
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", handleStorage);
    };
  }

  return () => {
    listeners.delete(listener);
  };
}

function writeWorkspace(
  next: ConsoleWorkspaceId,
  nextSyncedPathname: string | null,
) {
  syncedPathname = nextSyncedPathname;
  try {
    localStorage.setItem(SIDEBAR_WORKSPACE_STORAGE_KEY, next);
    cachedRaw = next;
    cachedWorkspace = next;
    fallbackWorkspace = next;
    preferFallback = false;
  } catch {
    fallbackWorkspace = next;
    preferFallback = true;
  }
  emitChange();
}

function syncWorkspaceForPathname(pathname: string) {
  if (syncedPathname === pathname) return;
  const routeWorkspace = getWorkspaceForPathname(pathname);
  if (routeWorkspace !== null) {
    if (!preferFallback && cachedRaw === routeWorkspace) {
      syncedPathname = pathname;
      emitChange();
      return;
    }
    writeWorkspace(routeWorkspace, pathname);
    return;
  }
  syncedPathname = pathname;
  emitChange();
}

/**
 * Synchronize workspace state for an explicit navigation action (such as Cmd+K)
 * even when the destination resolves to the current pathname.
 */
export function syncWorkspaceForNavigation(href: string) {
  const pathname = href.split(/[?#]/, 1)[0] || href;
  const routeWorkspace = getWorkspaceForPathname(pathname);
  if (routeWorkspace !== null) {
    writeWorkspace(routeWorkspace, pathname);
  }
}

const emptySubscribe = () => () => {};

/**
 * Shared persisted workspace state for desktop and mobile console sidebars.
 *
 * - Initial mount and pathname transitions to workspace-owned routes activate
 *   that route's workspace immediately with zero flash and persist it.
 * - Shared routes (`/overview`, `/settings`, `/audits`, `/settings/onboarding`)
 *   retain the stored/active workspace preference (default `"database"`).
 * - Explicit clicks on the workspace switcher update all mounted sidebars
 *   immediately in place without navigating away from the current page.
 */
export function useWorkspaceState(pathname: string) {
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  useEffect(() => {
    syncWorkspaceForPathname(pathname);
  }, [pathname]);

  const routeWorkspace = getWorkspaceForPathname(pathname);
  const effectiveSnapshot = hydrated ? snapshot : SERVER_SNAPSHOT;
  const workspace: ConsoleWorkspaceId =
    effectiveSnapshot.syncedPathname === pathname
      ? effectiveSnapshot.workspace
      : (routeWorkspace ?? effectiveSnapshot.workspace);

  const setWorkspace = useCallback(
    (next: ConsoleWorkspaceId) => {
      writeWorkspace(next, pathname);
    },
    [pathname],
  );

  return {
    workspace,
    setWorkspace,
    hydrated,
  };
}

/**
 * Test helper to reset module-level snapshot cache when tests swap or clear
 * `localStorage` without firing a browser `StorageEvent`.
 */
export function resetWorkspaceStateCacheForTests() {
  cachedRaw = undefined;
  cachedWorkspace = DEFAULT_CONSOLE_WORKSPACE;
  fallbackWorkspace = DEFAULT_CONSOLE_WORKSPACE;
  preferFallback = false;
  syncedPathname = null;
  cachedSnapshot = SERVER_SNAPSHOT;
}
