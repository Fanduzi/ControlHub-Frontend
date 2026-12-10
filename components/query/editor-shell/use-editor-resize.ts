"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  clampEditorHeight,
  DEFAULT_QUERY_EDITOR_HEIGHT,
  parseStoredEditorHeight,
  QUERY_EDITOR_HEIGHT_STORAGE_KEY,
} from "@/lib/query-editor-preferences";

export function useEditorResize() {
  const [editorHeight, setEditorHeight] = useState(DEFAULT_QUERY_EDITOR_HEIGHT);
  const [isResizingEditor, setIsResizingEditor] = useState(false);
  const editorHeightRef = useRef(editorHeight);
  useEffect(() => {
    editorHeightRef.current = editorHeight;
  }, [editorHeight]);

  // Hydration: read persisted editor height after mount (cannot read localStorage during SSR).
  useEffect(() => {
    try {
      const storedHeight = parseStoredEditorHeight(
        window.localStorage.getItem(QUERY_EDITOR_HEIGHT_STORAGE_KEY),
      );
      if (storedHeight !== null) {
        setEditorHeight(storedHeight);
      }
    } catch {
      // ignore storage failure
    }
  }, []);

  const editorDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      editorDragCleanupRef.current?.();
    },
    [],
  );

  const handleEditorResizeHandleRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node) {
      editorDragCleanupRef.current?.();
    }
  }, []);

  function handleEditorResizePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    editorDragCleanupRef.current?.();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    handle.setPointerCapture?.(pointerId);
    setIsResizingEditor(true);
    document.body.classList.add("select-none", "cursor-row-resize");

    const startY = event.clientY;
    const startHeight = editorHeightRef.current;
    let finished = false;

    function handlePointerMove(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== pointerId) return;
      const nextHeight = clampEditorHeight(startHeight + moveEvent.clientY - startY);
      editorHeightRef.current = nextHeight;
      setEditorHeight(nextHeight);
    }

    function cleanup(persist: boolean) {
      if (finished) return;
      finished = true;
      editorDragCleanupRef.current = null;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      handle.removeEventListener("lostpointercapture", handleLostCapture);
      if (handle.hasPointerCapture?.(pointerId)) {
        handle.releasePointerCapture?.(pointerId);
      }
      setIsResizingEditor(false);
      document.body.classList.remove("select-none", "cursor-row-resize");
      if (persist) {
        try {
          window.localStorage.setItem(
            QUERY_EDITOR_HEIGHT_STORAGE_KEY,
            String(editorHeightRef.current),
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

    editorDragCleanupRef.current = () => cleanup(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    handle.addEventListener("lostpointercapture", handleLostCapture);
  }

  function handleEditorResizeCommit(nextHeight: number) {
    const clamped = clampEditorHeight(nextHeight);
    setEditorHeight(clamped);
    try {
      window.localStorage.setItem(QUERY_EDITOR_HEIGHT_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage failure
    }
  }

  return {
    editorHeight,
    isResizingEditor,
    handleEditorResizeHandleRef,
    handleEditorResizePointerDown,
    handleEditorResizeCommit,
  };
}
