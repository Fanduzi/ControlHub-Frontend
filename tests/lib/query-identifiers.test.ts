import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import {
  formatSmartIdentifierInsert,
  insertIdentifierAtSelection,
  objectIdentifier,
  quoteQueryIdentifier,
} from "@/lib/query-identifiers";

function createEditor(doc: string, anchor: number, head = anchor): EditorView {
  const host = document.createElement("div");
  const state = EditorState.create({
    doc,
    selection: { anchor, head },
  });
  return new EditorView({ state, parent: host });
}

describe("query identifiers", () => {
  it("quotes special identifier names", () => {
    expect(quoteQueryIdentifier("order`items")).toBe("`order``items`");
  });

  it("uses an unqualified name for active database objects", () => {
    expect(objectIdentifier({ database: "app", name: "orders", activeDatabase: "app" })).toBe("`orders`");
  });

  it("qualifies objects outside the active database", () => {
    expect(objectIdentifier({ database: "audit", name: "order items", activeDatabase: "app" })).toBe("`audit`.`order items`");
  });

  it("adds smart whitespace when inserting an identifier at position 0 before existing SQL", () => {
    const view = createEditor("SELECT event_date FROM t", 0);
    try {
      insertIdentifierAtSelection(view, "http_events");
      expect(view.state.doc.toString()).toBe("http_events SELECT event_date FROM t");
      expect(view.state.selection.main.anchor).toBe("http_events".length);
    } finally {
      view.destroy();
    }
  });

  it("avoids double spaces in empty editor or after existing trailing whitespace", () => {
    const emptyView = createEditor("", 0);
    try {
      insertIdentifierAtSelection(emptyView, "http_events");
      expect(emptyView.state.doc.toString()).toBe("http_events");
    } finally {
      emptyView.destroy();
    }

    const spacedView = createEditor("SELECT ", 7);
    try {
      insertIdentifierAtSelection(spacedView, "http_events");
      expect(spacedView.state.doc.toString()).toBe("SELECT http_events");
    } finally {
      spacedView.destroy();
    }
  });

  it("inserts surrounding spaces between adjacent tokens without mangling dot/comma prefixes", () => {
    const betweenView = createEditor("SELECTWHERE", 6);
    try {
      insertIdentifierAtSelection(betweenView, "http_events");
      expect(betweenView.state.doc.toString()).toBe("SELECT http_events WHERE");
    } finally {
      betweenView.destroy();
    }

    expect(formatSmartIdentifierInsert("`", "", "`orders`")).toEqual({
      insert: " `orders`",
      cursorOffset: 9,
    });
    expect(formatSmartIdentifierInsert("t", "", ".event_date")).toEqual({
      insert: ".event_date",
      cursorOffset: 11,
    });
  });
});
