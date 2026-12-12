"use client";

import { useEffect, useRef } from "react";

export type WorksheetTabShortcutHandlers = {
  readonly enabled?: boolean;
  readonly onNewTab: () => void;
  readonly onDuplicateTab: () => void;
  readonly onPreviousTab: () => void;
  readonly onNextTab: () => void;
};

function isEditableFormControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"], .cm-content'));
}

function hasBlockingModalOpen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector('[role="dialog"], [role="alertdialog"], [data-byoa-modal-open="true"]'),
  );
}

/**
 * Non-conflicting multi-tab worksheet keyboard shortcuts:
 * - `Alt+Shift+N`: New worksheet tab
 * - `Alt+Shift+D`: Duplicate active worksheet tab
 * - `Alt+Shift+[`: Switch to previous worksheet tab
 * - `Alt+Shift+]`: Switch to next worksheet tab
 *
 * Ignores IME composition, open modal dialogs, and plain form inputs so typing
 * or modal interactions are never hijacked.
 */
export function useWorksheetTabShortcuts({
  enabled = true,
  onNewTab,
  onDuplicateTab,
  onPreviousTab,
  onNextTab,
}: WorksheetTabShortcutHandlers) {
  const handlersRef = useRef({
    onNewTab,
    onDuplicateTab,
    onPreviousTab,
    onNextTab,
  });
  handlersRef.current = {
    onNewTab,
    onDuplicateTab,
    onPreviousTab,
    onNextTab,
  };

  useEffect(() => {
    if (!enabled) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented) return;
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) {
        return;
      }
      if (isEditableFormControl(event.target) || hasBlockingModalOpen()) {
        return;
      }

      const code = event.code;
      const key = event.key.toLowerCase();

      if (code === "KeyN" || key === "n") {
        event.preventDefault();
        handlersRef.current.onNewTab();
        return;
      }
      if (code === "KeyD" || key === "d") {
        event.preventDefault();
        handlersRef.current.onDuplicateTab();
        return;
      }
      if (code === "BracketLeft" || event.key === "[" || event.key === "{") {
        event.preventDefault();
        handlersRef.current.onPreviousTab();
        return;
      }
      if (code === "BracketRight" || event.key === "]" || event.key === "}") {
        event.preventDefault();
        handlersRef.current.onNextTab();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}
