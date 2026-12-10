"use client";

import type * as React from "react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const OBJECTS_PANE_STORAGE_KEY = "query-objects-pane-open";
export const OBJECTS_WIDTH_STORAGE_KEY = "query-objects-pane-width";
export const MIN_OBJECTS_WIDTH = 260;
const DEFAULT_OBJECTS_WIDTH = 320;
const EDITOR_MIN_WIDTH = 480;
const ABSOLUTE_MAX_OBJECTS_WIDTH = 560;

const emptyWorkbenchSubscribe = () => () => {};

function getMaxObjectsWidth(): number {
  if (typeof window === "undefined") return ABSOLUTE_MAX_OBJECTS_WIDTH;
  return Math.min(ABSOLUTE_MAX_OBJECTS_WIDTH, window.innerWidth - EDITOR_MIN_WIDTH);
}

function readStoredObjectsOpen(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

function readStoredObjectsWidth(
  key: string,
  min: number,
  max: number,
  fallback: number,
): number {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
  } catch {
    return fallback;
  }
}

export function useObjectsPane() {
  const isHydrated = useSyncExternalStore(
    emptyWorkbenchSubscribe,
    () => true,
    () => false,
  );
  const [objectsOpenOverride, setObjectsOpenOverride] = useState<boolean | null>(null);
  const [objectsPaneWidthOverride, setObjectsPaneWidthOverride] = useState<number | null>(null);

  const objectsOpen =
    objectsOpenOverride ?? (isHydrated ? readStoredObjectsOpen(OBJECTS_PANE_STORAGE_KEY) : false);
  const objectsPaneWidth =
    objectsPaneWidthOverride ??
    (isHydrated
      ? readStoredObjectsWidth(
          OBJECTS_WIDTH_STORAGE_KEY,
          MIN_OBJECTS_WIDTH,
          getMaxObjectsWidth(),
          DEFAULT_OBJECTS_WIDTH,
        )
      : DEFAULT_OBJECTS_WIDTH);

  const setObjectsOpen = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setObjectsOpenOverride((prev) => {
      const current = prev ?? readStoredObjectsOpen(OBJECTS_PANE_STORAGE_KEY);
      return typeof next === "function" ? next(current) : next;
    });
  }, []);

  const setObjectsPaneWidth = useCallback((next: number | ((prev: number) => number)) => {
    setObjectsPaneWidthOverride((prev) => {
      const current =
        prev ??
        readStoredObjectsWidth(
          OBJECTS_WIDTH_STORAGE_KEY,
          MIN_OBJECTS_WIDTH,
          getMaxObjectsWidth(),
          DEFAULT_OBJECTS_WIDTH,
        );
      return typeof next === "function" ? next(current) : next;
    });
  }, []);

  const [isResizingObjects, setIsResizingObjects] = useState(false);
  const [mobileObjectsOpen, setMobileObjectsOpen] = useState(false);
  const desktopObjectsTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileObjectsTriggerRef = useRef<HTMLButtonElement>(null);
  const objectsPaneWidthRef = useRef(objectsPaneWidth);
  const workbenchRef = useRef<HTMLDivElement>(null);
  const [workbenchWidth, setWorkbenchWidth] = useState<number | null>(null);

  const compactObjectsLayout = workbenchWidth !== null && workbenchWidth < 720;
  const maxInlineObjectsWidth =
    workbenchWidth === null
      ? getMaxObjectsWidth()
      : Math.max(MIN_OBJECTS_WIDTH, Math.floor(workbenchWidth * 0.4));
  const inlineObjectsWidth =
    workbenchWidth === null ? objectsPaneWidth : Math.min(objectsPaneWidth, maxInlineObjectsWidth);
  const maxObjectsResizeWidth = Math.min(getMaxObjectsWidth(), maxInlineObjectsWidth);

  useEffect(() => {
    const workbench = workbenchRef.current;
    if (!workbench || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWorkbenchWidth(entry.contentRect.width);
    });
    observer.observe(workbench);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    objectsPaneWidthRef.current = objectsPaneWidth;
  }, [objectsPaneWidth]);

  useEffect(() => {
    if (isHydrated && objectsOpenOverride !== null) {
      try {
        window.localStorage.setItem(OBJECTS_PANE_STORAGE_KEY, String(objectsOpen));
      } catch {
        // ignore storage failure
      }
    }
  }, [objectsOpen, objectsOpenOverride, isHydrated]);

  const objectsDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      objectsDragCleanupRef.current?.();
    },
    [],
  );

  const handleObjectsResizeHandleRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node) {
      objectsDragCleanupRef.current?.();
    }
  }, []);

  function handleObjectsResizePointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    objectsDragCleanupRef.current?.();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    handle.setPointerCapture?.(pointerId);
    setIsResizingObjects(true);
    document.body.classList.add("select-none", "cursor-col-resize");

    const startX = event.clientX;
    const startWidth = inlineObjectsWidth;
    let finished = false;

    function handlePointerMove(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== pointerId) return;
      const nextWidth = Math.min(
        maxObjectsResizeWidth,
        Math.max(MIN_OBJECTS_WIDTH, startWidth + moveEvent.clientX - startX),
      );
      objectsPaneWidthRef.current = nextWidth;
      setObjectsPaneWidth(nextWidth);
    }

    function cleanup(persist: boolean) {
      if (finished) return;
      finished = true;
      objectsDragCleanupRef.current = null;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      handle.removeEventListener("lostpointercapture", handleLostCapture);
      if (handle.hasPointerCapture?.(pointerId)) {
        handle.releasePointerCapture?.(pointerId);
      }
      setIsResizingObjects(false);
      document.body.classList.remove("select-none", "cursor-col-resize");
      if (persist) {
        try {
          window.localStorage.setItem(
            OBJECTS_WIDTH_STORAGE_KEY,
            String(objectsPaneWidthRef.current),
          );
        } catch {
          // ignore storage failure
        }
      }
    }

    function handlePointerEnd(endEvent: PointerEvent) {
      if (endEvent.pointerId !== pointerId) return;
      cleanup(true);
    }

    function handleLostCapture(captureEvent: PointerEvent) {
      if (captureEvent.pointerId !== pointerId) return;
      cleanup(true);
    }

    objectsDragCleanupRef.current = () => cleanup(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    handle.addEventListener("lostpointercapture", handleLostCapture);
  }

  function handleObjectsResizeKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const step = event.shiftKey ? 20 : 10;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const delta = event.key === "ArrowLeft" ? -step : step;
    const next = Math.max(
      MIN_OBJECTS_WIDTH,
      Math.min(maxObjectsResizeWidth, inlineObjectsWidth + delta),
    );
    if (next === inlineObjectsWidth) return;
    setObjectsPaneWidth(next);
    window.localStorage.setItem(OBJECTS_WIDTH_STORAGE_KEY, String(next));
  }

  return {
    workbenchRef,
    objectsOpen,
    setObjectsOpen,
    compactObjectsLayout,
    inlineObjectsWidth,
    maxObjectsResizeWidth,
    isResizingObjects,
    mobileObjectsOpen,
    setMobileObjectsOpen,
    desktopObjectsTriggerRef,
    mobileObjectsTriggerRef,
    handleObjectsResizeHandleRef,
    handleObjectsResizePointerDown,
    handleObjectsResizeKeyDown,
  };
}
