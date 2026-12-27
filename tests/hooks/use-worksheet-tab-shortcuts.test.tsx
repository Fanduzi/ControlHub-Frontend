import { act, render, renderHook } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import { useWorksheetTabOperations } from "@/components/query/editor-shell/use-worksheet-tab-operations";
import { useWorksheetTabShortcuts } from "@/hooks/use-worksheet-tab-shortcuts";
import { MAX_WORKSHEETS, WorksheetSession } from "@/lib/worksheet-session";
import { workspaceSnapshotFits } from "@/lib/worksheet-sql-file";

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

  it("rejects openSnippetInNewTab when final 120-char snippet name pushes workspace past 262,144 bytes and leaves existing tabs untouched", () => {
    let counter = 0;
    const session = new WorksheetSession({
      initialTargetId: 10,
      createId: () => `b-${++counter}`,
    });
    // Fill 16 worksheets near the 262,144-byte workspace ceiling
    const chunkSql = "SELECT '" + "a".repeat(16_300) + "'";
    session.editStatement(chunkSql);
    for (let i = 0; i < 15; i += 1) {
      expect(session.add(10)).not.toBeNull();
      session.editStatement(chunkSql);
    }

    // Calibrate the 16th worksheet to the exact byte where a short default name
    // ("Worksheet 17") fits within 262,144 B, so a 120-char snippet name overflows.
    const fitsWithShortTab = (repeatCount: number) => {
      session.editStatement("SELECT '" + "a".repeat(repeatCount) + "'");
      return workspaceSnapshotFits([
        ...session.persistedSnapshot(),
        {
          id: "worksheet-17-b-17",
          name: "Worksheet 17",
          targetResourceId: 10,
          statement: "SELECT 1;",
          activeDatabase: null,
          activeSchema: null,
        },
      ]);
    };

    let lo = 0;
    let hi = 16_370;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fitsWithShortTab(mid)) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    expect(lo).toBeGreaterThan(0);
    expect(fitsWithShortTab(lo)).toBe(true);
    expect(fitsWithShortTab(lo + 1)).toBe(false);
    // Leave session at the exact calibrated repeat count (`lo`)
    session.editStatement("SELECT '" + "a".repeat(lo) + "'");

    const markLocalWorkspaceChanged = vi.fn();
    const setWorksheetLimitReached = vi.fn();
    const setActiveTab = vi.fn();
    const { result } = renderHook(() =>
      useWorksheetTabOperations({
        session,
        targetsById: new Map(),
        editorViewRef: { current: null },
        markLocalWorkspaceChanged,
        setWorksheetLimitReached,
        setActiveTab,
        setRenamingWorksheetId: vi.fn(),
        onAddWorksheet: vi.fn(),
        onFocusActiveTabAfterClose: vi.fn(),
      }),
    );

    const tabsBefore = session.list.map((ws) => ({
      id: ws.id,
      name: ws.name,
      statement: ws.statement,
    }));
    const activeBefore = session.activeId;

    let opened = true;
    act(() => {
      opened = result.current.openSnippetInNewTab({
        id: 77,
        name: "N".repeat(120),
        description: "",
        engineType: "mysql",
        statement: "SELECT 1;",
        tags: [],
        isGlobal: true,
        owningTeamId: null,
        scopeEnvironmentId: null,
        scopeOwnerId: null,
        teamName: null,
        environmentName: null,
        version: 1,
        createdByUserId: 1,
        updatedByUserId: 1,
        createdAt: "2026-12-12T08:00:00Z",
        updatedAt: "2026-12-12T08:00:00Z",
      });
    });

    expect(opened).toBe(false);
    expect(setWorksheetLimitReached).toHaveBeenCalledWith(true);
    expect(markLocalWorkspaceChanged).not.toHaveBeenCalled();
    expect(
      session.list.map((ws) => ({
        id: ws.id,
        name: ws.name,
        statement: ws.statement,
      })),
    ).toEqual(tabsBefore);
    expect(session.activeId).toBe(activeBefore);
  });

  it("uses quote-aware smart spacing in both snippet budget preflight and live editor insertion", () => {
    const session = new WorksheetSession({
      initialTargetId: 1,
      worksheetName: (i) => `Worksheet ${i}`,
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const snippetText = "events";

    // Calibrate prefix length inside SELECT '<prefix>|' so inserting `events`
    // WITHOUT extra padding spaces fits the exact persisted byte budget while
    // adding 2 phantom padding spaces would overflow it.
    const fitsWithPayload = (payload: string) =>
      workspaceSnapshotFits(
        session.persistedSnapshot().map((item) =>
          item.id === session.activeId ? { ...item, statement: payload } : item,
        ),
      );
    let lo = 0;
    let hi = 20_000;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fitsWithPayload(`SELECT '${"a".repeat(mid)}${snippetText}'`)) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    const baseDoc = `SELECT '${"a".repeat(lo)}'`;
    expect(fitsWithPayload(`SELECT '${"a".repeat(lo)}${snippetText}'`)).toBe(true);
    expect(fitsWithPayload(`SELECT '${"a".repeat(lo)} ${snippetText} '`)).toBe(false);

    session.editStatement(baseDoc);
    const caret = baseDoc.length - 1;
    const view = new EditorView({
      state: EditorState.create({
        doc: baseDoc,
        selection: { anchor: caret },
      }),
      parent: host,
    });

    try {
      const { result } = renderHook(() =>
        useWorksheetTabOperations({
          session,
          targetsById: new Map(),
          editorViewRef: { current: view },
          markLocalWorkspaceChanged: vi.fn(),
          setWorksheetLimitReached: vi.fn(),
          setActiveTab: vi.fn(),
          setRenamingWorksheetId: vi.fn(),
          onAddWorksheet: vi.fn(),
          onFocusActiveTabAfterClose: vi.fn(),
        }),
      );

      let inserted = false;
      act(() => {
        inserted = result.current.insertSnippetAtCursor({
          id: 88,
          name: "Quoted table",
          description: "",
          engineType: "mysql",
          statement: snippetText,
          tags: [],
          isGlobal: true,
          owningTeamId: null,
          scopeEnvironmentId: null,
          scopeOwnerId: null,
          teamName: null,
          environmentName: null,
          version: 1,
          createdByUserId: 1,
          updatedByUserId: 1,
          createdAt: "2026-12-12T08:00:00Z",
          updatedAt: "2026-12-12T08:00:00Z",
        });
      });

      expect(inserted).toBe(true);
      expect(view.state.doc.toString()).toBe(
        `SELECT '${"a".repeat(lo)}${snippetText}'`,
      );
    } finally {
      view.destroy();
      host.remove();
    }
  });
});
