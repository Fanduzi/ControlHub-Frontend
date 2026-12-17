import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { completionStatus, startCompletion } from "@codemirror/autocomplete";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import {
  jumpToAdjacentSqlStatement,
  SqlCodeEditorClient,
  type SqlStatementPosition,
} from "@/components/query/sql-code-editor-client";
import type { WorksheetRunScope } from "@/lib/sql-run-scope";

function renderEditor(doc: string, engine = "mysql") {
  const onScopeChange = vi.fn();
  const onStatementPositionChange = vi.fn();
  const viewHolder: { view: EditorView | null } = { view: null };
  const utils = render(
    <SqlCodeEditorClient
      value={doc}
      onChange={() => {}}
      engine={engine}
      onEditorView={(view) => {
        viewHolder.view = view;
      }}
      onRunScopeChange={onScopeChange}
      onStatementPositionChange={onStatementPositionChange}
    />,
  );
  return { ...utils, onScopeChange, onStatementPositionChange, viewHolder };
}

async function select(view: EditorView, anchor: number, head: number) {
  await act(async () => {
    view.dispatch({ selection: EditorSelection.range(anchor, head) });
  });
}

// Scope reports are queued with queueMicrotask so they never fire React
// updates inside a CodeMirror transaction; flush one tick to observe them.
async function flushScopeReport() {
  await act(async () => {
    await Promise.resolve();
  });
}

const lastScope = (onScopeChange: ReturnType<typeof vi.fn>): WorksheetRunScope | undefined =>
  onScopeChange.mock.calls.at(-1)?.[0];

describe("SqlCodeEditorClient run scope", () => {
  const originalGetClientRects = Range.prototype.getClientRects;
  const originalGetBoundingClientRect = Range.prototype.getBoundingClientRect;

  beforeAll(() => {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as DOMRectList;
    }
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    }
  });

  afterAll(() => {
    Range.prototype.getClientRects = originalGetClientRects;
    Range.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it("marks the cursor statement and reports 'statement' for a multi-statement doc", async () => {
    const doc = "SELECT 1 AS a;\nSELECT 2 AS b;";
    const { container, onScopeChange } = renderEditor(doc);
    await flushScopeReport();
    const marked = container.querySelectorAll(".cm-runscope");
    expect(marked.length).toBeGreaterThan(0);
    expect(marked[0]!.textContent).toBe("SELECT 1 AS a;");
    expect(lastScope(onScopeChange)).toBe("statement");
  });

  it("reports 'document' and marks nothing for a single-statement doc", async () => {
    const { container, onScopeChange } = renderEditor("SELECT 1");
    await flushScopeReport();
    expect(container.querySelector(".cm-runscope")).toBeNull();
    expect(lastScope(onScopeChange)).toBe("document");
  });

  it("moves the mark when the cursor enters another statement", async () => {
    const doc = "SELECT 1 AS a;\nSELECT 2 AS b;";
    const { container, viewHolder } = renderEditor(doc);
    const view = viewHolder.view!;
    await select(view, doc.indexOf("2 AS"), doc.indexOf("2 AS"));
    const marked = container.querySelectorAll(".cm-runscope");
    expect(marked.length).toBeGreaterThan(0);
    expect(marked[0]!.textContent).toBe("SELECT 2 AS b;");
  });

  it("clears the mark and reports 'selection' while text is selected", async () => {
    const doc = "SELECT 1 AS a;\nSELECT 2 AS b;";
    const { container, viewHolder, onScopeChange } = renderEditor(doc);
    await select(viewHolder.view!, 0, 8);
    expect(container.querySelector(".cm-runscope")).toBeNull();
    expect(lastScope(onScopeChange)).toBe("selection");
  });

  it("never marks anything for native engines", async () => {
    const doc = "GET a\nHGET h f";
    const { container, viewHolder, onScopeChange } = renderEditor(doc, "redis");
    await flushScopeReport();
    expect(container.querySelector(".cm-runscope")).toBeNull();
    expect(lastScope(onScopeChange)).toBe("document");
    await select(viewHolder.view!, 0, 5);
    expect(container.querySelector(".cm-runscope")).toBeNull();
    expect(lastScope(onScopeChange)).toBe("selection");
  });

  it("reports 1-based statement positions and jumps between statements via helper", async () => {
    const doc = "SELECT 1 AS a;\nSELECT 2 AS b;\nSELECT 3 AS c;";
    const { container, onStatementPositionChange, viewHolder } = renderEditor(doc);
    await flushScopeReport();
    const lastPosition = (): SqlStatementPosition | null | undefined =>
      onStatementPositionChange.mock.calls.at(-1)?.[0];

    expect(lastPosition()).toEqual({ index: 1, total: 3 });

    const view = viewHolder.view!;
    expect(jumpToAdjacentSqlStatement(view, "mysql", "previous")).toBe(false);

    await act(async () => {
      expect(jumpToAdjacentSqlStatement(view, "mysql", "next")).toBe(true);
    });
    await flushScopeReport();
    expect(lastPosition()).toEqual({ index: 2, total: 3 });
    expect(container.querySelector(".cm-runscope")?.textContent).toBe("SELECT 2 AS b;");

    await act(async () => {
      expect(jumpToAdjacentSqlStatement(view, "mysql", "next")).toBe(true);
    });
    await flushScopeReport();
    expect(lastPosition()).toEqual({ index: 3, total: 3 });
    expect(jumpToAdjacentSqlStatement(view, "mysql", "next")).toBe(false);

    await act(async () => {
      expect(jumpToAdjacentSqlStatement(view, "mysql", "previous")).toBe(true);
    });
    await flushScopeReport();
    expect(lastPosition()).toEqual({ index: 2, total: 3 });
  });

  it("reports null statement position for single-statement and native command docs", async () => {
    const single = renderEditor("SELECT 1;");
    await flushScopeReport();
    expect(single.onStatementPositionChange.mock.calls.at(-1)?.[0]).toBeNull();
    single.unmount();

    const redis = renderEditor("GET a; GET b;", "redis");
    await flushScopeReport();
    expect(redis.onStatementPositionChange.mock.calls.at(-1)?.[0]).toBeNull();
  });

  it("navigates statements via Mod-Alt-ArrowDown and Mod-Alt-ArrowUp keymap", async () => {
    const doc = "SELECT 1 AS a;\nSELECT 2 AS b;";
    const { container, onStatementPositionChange, viewHolder } = renderEditor(doc);
    await flushScopeReport();
    const content = viewHolder.view!.contentDOM;

    await act(async () => {
      fireEvent.keyDown(content, { key: "ArrowDown", ctrlKey: true, altKey: true });
    });
    await flushScopeReport();
    expect(onStatementPositionChange.mock.calls.at(-1)?.[0]).toEqual({ index: 2, total: 2 });
    expect(container.querySelector(".cm-runscope")?.textContent).toBe("SELECT 2 AS b;");

    await act(async () => {
      fireEvent.keyDown(content, { key: "ArrowUp", ctrlKey: true, altKey: true });
    });
    await flushScopeReport();
    expect(onStatementPositionChange.mock.calls.at(-1)?.[0]).toEqual({ index: 1, total: 2 });
    expect(container.querySelector(".cm-runscope")?.textContent).toBe("SELECT 1 AS a;");
  });

  it("closes an active completion popup immediately when completionScopeKey changes", async () => {
    const viewHolder: { view: EditorView | null } = { view: null };
    const nsA = {
      tables: [{ name: "orders", kind: "table" as const }],
      tableNotes: { orders: { businessNote: "Scope A note" } },
    };
    const nsB = {
      tables: [{ name: "orders", kind: "table" as const }],
      tableNotes: { orders: { businessNote: "Scope B note" } },
    };

    const { rerender } = render(
      <SqlCodeEditorClient
        value="SELECT * FROM ord"
        onChange={() => {}}
        engine="postgresql"
        schemaNamespace={nsA}
        completionScopeKey={JSON.stringify([1, "postgresql", "db_a", "public", ""])}
        businessNotePrefix="Business note: "
        onEditorView={(view) => {
          viewHolder.view = view;
        }}
      />,
    );

    const view = viewHolder.view!;
    await act(async () => {
      view.dispatch({ selection: EditorSelection.cursor("SELECT * FROM ord".length) });
      startCompletion(view);
      await Promise.resolve();
    });
    expect(completionStatus(view.state)).not.toBeNull();

    // Switching scope while editor remains mounted must immediately close the popup
    await act(async () => {
      rerender(
        <SqlCodeEditorClient
          value="SELECT * FROM ord"
          onChange={() => {}}
          engine="postgresql"
          schemaNamespace={nsB}
          completionScopeKey={JSON.stringify([1, "postgresql", "db_b", "public", ""])}
          businessNotePrefix="Business note: "
          onEditorView={(nextView) => {
            viewHolder.view = nextView;
          }}
        />,
      );
      await Promise.resolve();
    });

    expect(completionStatus(view.state)).toBeNull();
  });
});
