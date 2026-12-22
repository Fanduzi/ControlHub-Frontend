"use client";

import { useCallback, useSyncExternalStore } from "react";

import type {
  ConsoleNavigationGroup,
  ConsoleNavigationGroupId,
} from "@/lib/navigation";

export const SIDEBAR_GROUPS_STORAGE_KEY = "controlhub.sidebar.groups.v1";

/**
 * Explicit user overrides keyed by group ID (`true` = collapsed, `false` = expanded).
 * Groups omitted from this map fall back to role-aware defaults.
 */
export type SidebarGroupOverrides = Partial<
  Record<ConsoleNavigationGroupId, boolean>
>;

const VALID_GROUP_IDS = new Set<ConsoleNavigationGroupId>([
  "pinned",
  "workbench",
  "dataGovernance",
  "inventory",
  "operations",
  "opsTools",
  "governance",
]);

const EMPTY_OVERRIDES: SidebarGroupOverrides = Object.freeze({});
const listeners = new Set<() => void>();

let cachedRaw: string | null | undefined = undefined;
let cachedOverrides: SidebarGroupOverrides = EMPTY_OVERRIDES;
let fallbackOverrides: SidebarGroupOverrides = EMPTY_OVERRIDES;
let preferFallback = false;

function parseOverrides(raw: string | null): SidebarGroupOverrides {
  if (!raw) return EMPTY_OVERRIDES;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return EMPTY_OVERRIDES;
    }
    const next: SidebarGroupOverrides = {};
    let count = 0;
    for (const [key, value] of Object.entries(parsed)) {
      if (
        VALID_GROUP_IDS.has(key as ConsoleNavigationGroupId) &&
        typeof value === "boolean"
      ) {
        next[key as ConsoleNavigationGroupId] = value;
        count += 1;
      }
    }
    return count > 0 ? Object.freeze(next) : EMPTY_OVERRIDES;
  } catch {
    return EMPTY_OVERRIDES;
  }
}

function getSnapshot(): SidebarGroupOverrides {
  if (preferFallback) {
    return fallbackOverrides;
  }
  try {
    const raw = localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cachedOverrides = parseOverrides(raw);
    }
    return cachedOverrides;
  } catch {
    return fallbackOverrides;
  }
}

function getServerSnapshot(): SidebarGroupOverrides {
  return EMPTY_OVERRIDES;
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  if (typeof window !== "undefined") {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SIDEBAR_GROUPS_STORAGE_KEY) {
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

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function writeOverrides(next: SidebarGroupOverrides) {
  const frozen = Object.freeze({ ...next });
  const serialized = JSON.stringify(frozen);
  try {
    localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY, serialized);
    cachedRaw = serialized;
    cachedOverrides = frozen;
    fallbackOverrides = frozen;
    preferFallback = false;
  } catch {
    fallbackOverrides = frozen;
    preferFallback = true;
  }
  emitChange();
}

export function getDefaultCollapsedGroups(
  _isAdmin: boolean | null,
): ReadonlySet<ConsoleNavigationGroupId> {
  void _isAdmin;
  return new Set<ConsoleNavigationGroupId>(["opsTools"]);
}

export function isSidebarGroupExpanded(params: {
  group: Pick<
    ConsoleNavigationGroup,
    "id" | "collapsible" | "defaultCollapsed"
  >;
  overrides: SidebarGroupOverrides;
  isAdmin: boolean | null;
  activeGroupId?: ConsoleNavigationGroupId;
}): boolean {
  const { group, overrides, isAdmin, activeGroupId } = params;
  if (!group.collapsible) return true;
  if (activeGroupId === group.id) return true;
  const override = overrides[group.id];
  if (typeof override === "boolean") {
    return !override;
  }
  if (typeof group.defaultCollapsed === "boolean") {
    return !group.defaultCollapsed;
  }
  return !getDefaultCollapsedGroups(isAdmin).has(group.id);
}

const emptySubscribe = () => () => {};

/**
 * Persisted collapsible-group preferences for the desktop and mobile console
 * sidebars. Active groups auto-expand without mutating saved preferences.
 */
export function useSidebarGroupsState(
  isAdmin: boolean | null,
  activeGroupId?: ConsoleNavigationGroupId,
) {
  const overrides = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const effectiveOverrides = hydrated ? overrides : EMPTY_OVERRIDES;

  const isGroupExpanded = useCallback(
    (
      group: Pick<
        ConsoleNavigationGroup,
        "id" | "collapsible" | "defaultCollapsed"
      >,
    ) =>
      isSidebarGroupExpanded({
        group,
        overrides: effectiveOverrides,
        isAdmin,
        activeGroupId,
      }),
    [effectiveOverrides, isAdmin, activeGroupId],
  );

  const setGroupCollapsed = useCallback(
    (groupId: ConsoleNavigationGroupId, collapsed: boolean) => {
      const current = getSnapshot();
      writeOverrides({
        ...current,
        [groupId]: collapsed,
      });
    },
    [],
  );

  const toggleGroup = useCallback(
    (
      group: Pick<
        ConsoleNavigationGroup,
        "id" | "collapsible" | "defaultCollapsed"
      >,
    ) => {
      if (!group.collapsible || activeGroupId === group.id) return;
      const currentlyExpanded = isSidebarGroupExpanded({
        group,
        overrides: getSnapshot(),
        isAdmin,
        activeGroupId,
      });
      setGroupCollapsed(group.id, currentlyExpanded);
    },
    [isAdmin, activeGroupId, setGroupCollapsed],
  );

  return {
    overrides: effectiveOverrides,
    hydrated,
    isGroupExpanded,
    toggleGroup,
    setGroupCollapsed,
  };
}

/**
 * Test helper to reset module-level snapshot cache when tests swap or clear
 * `localStorage` without firing a browser `StorageEvent`.
 */
export function resetSidebarGroupsStateCacheForTests() {
  cachedRaw = undefined;
  cachedOverrides = EMPTY_OVERRIDES;
  fallbackOverrides = EMPTY_OVERRIDES;
  preferFallback = false;
}
