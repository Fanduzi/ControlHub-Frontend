import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useWorksheetTabShortcuts } from "@/hooks/use-worksheet-tab-shortcuts";
import { MAX_WORKSHEETS, WorksheetSession } from "@/lib/worksheet-session";

function ShortcutHarness({
  onNewTab,
  onDuplicateTab,
  onPreviousTab,
  onNextTab,
}: {
  onNewTab: () => void;
  onDuplicateTab: () => void;
  onPreviousTab: () => void;
  onNextTab: () => void;
}) {
  useWorksheetTabShortcuts({
    onNewTab,
    onDuplicateTab,
    onPreviousTab,
    onNextTab,
  });
  return (
    <div>
      <button type="button" data-testid="neutral-button">
        Focus target
      </button>
      <input data-testid="plain-input" />
      <div
        contentEditable
        suppressContentEditableWarning
        className="cm-content"
        data-testid="cm-editable"
      />
    </div>
  );
}

describe("useWorksheetTabShortcuts", () => {
  it("dispatches Alt+Shift+N, Alt+Shift+D, Alt+Shift+[ and Alt+Shift+] outside plain inputs", () => {
    const onNewTab = vi.fn();
    const onDuplicateTab = vi.fn();
    const onPreviousTab = vi.fn();
    const onNextTab = vi.fn();

    render(
      <ShortcutHarness
        onNewTab={onNewTab}
        onDuplicateTab={onDuplicateTab}
        onPreviousTab={onPreviousTab}
        onNextTab={onNextTab}
      />,
    );

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyN",
        key: "N",
        altKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyD",
        key: "D",
        altKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "BracketLeft",
        key: "{",
        altKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "BracketRight",
        key: "}",
        altKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );

    expect(onNewTab).toHaveBeenCalledTimes(1);
    expect(onDuplicateTab).toHaveBeenCalledTimes(1);
    expect(onPreviousTab).toHaveBeenCalledTimes(1);
    expect(onNextTab).toHaveBeenCalledTimes(1);
  });

  it("ignores shortcuts inside plain inputs, during IME composition, or when a modal dialog is open", () => {
    const onNewTab = vi.fn();
    const onDuplicateTab = vi.fn();
    const onPreviousTab = vi.fn();
    const onNextTab = vi.fn();

    const { getByTestId } = render(
      <div>
        <ShortcutHarness
          onNewTab={onNewTab}
          onDuplicateTab={onDuplicateTab}
          onPreviousTab={onPreviousTab}
          onNextTab={onNextTab}
        />
      </div>,
    );

    const input = getByTestId("plain-input");
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyN",
        key: "N",
        altKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyD",
        key: "D",
        altKey: true,
        shiftKey: true,
        isComposing: true,
        bubbles: true,
      }),
    );

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    try {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          code: "BracketRight",
          key: "}",
          altKey: true,
          shiftKey: true,
          bubbles: true,
        }),
      );
    } finally {
      dialog.remove();
    }

    const cmEditable = getByTestId("cm-editable");
    cmEditable.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyD",
        key: "D",
        altKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );

    expect(onNewTab).not.toHaveBeenCalled();
    expect(onDuplicateTab).not.toHaveBeenCalled();
    expect(onPreviousTab).not.toHaveBeenCalled();
    expect(onNextTab).not.toHaveBeenCalled();
  });
});

describe("WorksheetSession duplicate and closeMany ergonomics", () => {
  it("duplicates tabs respecting MAX_WORKSHEETS and closes others / tabs to right safely", () => {
    let counter = 0;
    const session = new WorksheetSession({
      initialTargetId: 10,
      createId: () => `id-${++counter}`,
    });

    session.editStatement("SELECT 42");
    const dup = session.duplicate(session.activeId);
    expect(dup).not.toBeNull();
    expect(dup?.statement).toBe("SELECT 42");
    expect(dup?.name).toBe("Worksheet 1 (copy)");
    expect(session.list).toHaveLength(2);

    const third = session.add(10);
    expect(third).not.toBeNull();
    expect(session.list).toHaveLength(3);

    // Close tabs to the right of index 0
    const rightIds = session.list.slice(1).map((ws) => ws.id);
    session.closeMany(rightIds);
    expect(session.list).toHaveLength(1);

    // Attempting to close all tabs is a safe no-op
    session.closeMany([session.list[0]!.id]);
    expect(session.list).toHaveLength(1);

    // Fill up to MAX_WORKSHEETS and confirm duplicate respects the ceiling
    while (session.list.length < MAX_WORKSHEETS) {
      expect(session.add(10)).not.toBeNull();
    }
    expect(session.duplicate(session.activeId)).toBeNull();
  });

  it("truncates long Unicode worksheet names to <= 120 code points and enforces workspace autosave budget on duplicate", () => {
    let counter = 0;
    const session = new WorksheetSession({
      initialTargetId: 10,
      createId: () => `u-${++counter}`,
    });
    const longUnicode = "🚀".repeat(120);
    session.rename(session.activeId, longUnicode);
    const dup = session.duplicate(session.activeId, {
      enforceWorkspaceBudget: true,
    });
    expect(dup).not.toBeNull();
    expect(Array.from(dup!.name).length).toBeLessThanOrEqual(120);
    expect(dup!.name.endsWith(" (copy)")).toBe(true);

    // Oversized statement (> 16 KiB) refuses budgeted duplicate
    session.editStatement("SELECT '" + "x".repeat(17_000) + "'");
    expect(
      session.duplicate(session.activeId, { enforceWorkspaceBudget: true }),
    ).toBeNull();
  });
});
